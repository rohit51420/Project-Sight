import { detectPromptInjection, sanitizeText } from './security.js';

export const ANALYSIS_VERSION = '2.0.0';

const SECTION_PATTERNS = {
  Eligibility: /eligib|pre-?qualif|similar\s+work|comparable\s+work|registration|turnover|capacity/i,
  'Required documents': /certificate|attach|document|affidavit|form\s+\d+|packet\s+[a-z]|declaration|proof\s+of/i,
  Technical: /technical|specification|material|standard|drawing|vitrified|ceiling|led|grade|is\s*[:\s-]?\d{3,5}/i,
  Financial: /financial|turnover|deposit|emd|earnest\s+money|security\s+deposit|performance\s+guarantee|payment|running\s+bill|retention/i,
  Submission: /submit|submission|upload|envelope|portal|online|bid\s+due|opening\s+date/i,
  'Contract conditions': /penalt|liquidated|damage|retention|termination|defect|warranty|arbitrat|duration|completion|contractual|force\s+majeure|ld\s+clause/i
};

const FIELD_DEFINITIONS = [
  ['Title', 'tender title|title|name of work|project title'],
  ['Reference', 'tender reference|reference|tender id|nit no|ref no|e-?tender no'],
  ['Authority', 'authority|client|issuing organization|department|corporation|commission'],
  ['Deadline', 'submission deadline|deadline|last date(?: of submission)?|bid end date|due date'],
  ['Opening date', 'opening date|bid opening|technical bid opening'],
  ['Value', 'estimated value|tender value|estimated cost|contract value|estimated amount'],
  ['Project duration', 'work duration|project duration|completion period|period of completion|time allowed'],
  ['EMD', 'earnest money deposit|earnest money|emd'],
  ['Performance guarantee', 'performance guarantee|performance security|performance bond'],
  ['Security deposit', 'security deposit|retention money|retention'],
  ['Payment terms', 'payment terms|running bills?|billing cycle|payment schedule|advance payment'],
  ['Scope', 'scope of work|scope|work description|description of work']
];

const INLINE_MONEY_RE = /(?:INR|Rs\.?|₹)\s*[\d,]+(?:\.\d{1,2})?(?:\s*(?:crore|lakh|lakhs|cr|k))?/gi;
const INLINE_DATE_RE = /\b(?:\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{4})\b/gi;
const CERT_RE = /\b(?:GST(?:\s+registration)?|PAN|ISO\s*\d{4,5}|EPF|ESIC|MSME|Udyam|PWD|CPWD|electrical\s+license|incorporation\s+certificate|affidavit|solvency\s+certificate|audited\s+(?:balance\s+sheet|financials?))\b/gi;

function buildLines(text, pages) {
  if (Array.isArray(pages) && pages.length > 0) {
    const out = [];
    for (const p of pages) {
      const pageLines = String(p.text ?? '').split(/\r?\n/);
      pageLines.forEach((raw, idx) => {
        const clean = raw.trim();
        if (clean) out.push({ text: clean, page: p.page, line: idx + 1 });
      });
    }
    return out;
  }
  const out = [];
  String(text ?? '').split(/\r?\n/).forEach((raw, idx) => {
    const clean = raw.trim();
    if (clean) out.push({ text: clean, page: null, line: idx + 1 });
  });
  return out;
}

function makeEvidence(entry) {
  if (!entry) return null;
  return {
    quote: sanitizeText(entry.text, 260),
    page: entry.page ?? null,
    line: entry.line ?? null
  };
}

function classifyDocument(text, lines) {
  const sample = text.slice(0, 12000);
  const scores = {
    'Bill of Quantities (BOQ)': (/boq|bill of quantities|unit rate|quantity\s*\|\s*unit|subtotal/i.test(sample) ? 3 : 0) + (lines.filter(l => /\|/.test(l.text)).length >= 3 ? 2 : 0),
    'Notice Inviting Tender (NIT)': (/notice inviting tender|nit no|earnest money|bid opening/i.test(sample) ? 3 : 0) + (/submission deadline|last date/i.test(sample) ? 1 : 0),
    'Contract Conditions': (/liquidated damages|termination|arbitration|defect liability|force majeure|performance guarantee/i.test(sample) ? 3 : 0),
    'Technical Specification': (/technical specification|is\s*\d{3,5}|drawing|material specification/i.test(sample) ? 3 : 0),
    'Tender Brief / Summary': (/tender brief|practice brief|summary/i.test(sample) ? 3 : 0)
  };
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (ranked[0][1] >= 2) {
    return { category: ranked[0][0], confidence: ranked[0][1] >= 4 ? 'high' : 'medium' };
  }
  return { category: 'General Attachment', confidence: 'low' };
}

function extractField(lines, labelPattern) {
  const re = new RegExp('^\\s*(?:' + labelPattern + ')\\s*[:–-]\\s*(.+)$', 'i');
  for (const entry of lines) {
    const match = entry.text.match(re);
    if (match?.[1]?.trim()) {
      return {
        value: sanitizeText(match[1].trim(), 400),
        confidence: 'high',
        evidence: makeEvidence(entry)
      };
    }
  }
  return null;
}

function extractInlinePattern(lines, keywordsRe, valueRe, fallbackLabel = null) {
  for (const entry of lines) {
    if (!keywordsRe.test(entry.text)) continue;
    const match = entry.text.match(valueRe);
    if (match?.[0]) {
      return {
        value: sanitizeText(match[0].trim(), 240),
        confidence: 'medium',
        evidence: makeEvidence(entry)
      };
    }
    if (fallbackLabel) {
      return {
        value: sanitizeText(entry.text, 280),
        confidence: 'medium',
        evidence: makeEvidence(entry)
      };
    }
  }
  return null;
}

function detectConflicts(lines) {
  const conflicts = [];
  const deadlines = [];
  const values = [];

  for (const entry of lines) {
    if (/\b(?:submission\s+deadline|last\s+date|bid\s+due)\b/i.test(entry.text)) {
      const dates = entry.text.match(INLINE_DATE_RE);
      if (dates) {
        for (const d of dates) deadlines.push({ value: d.trim(), entry });
      }
    }
    if (/\b(?:estimated\s+value|tender\s+value|estimated\s+cost)\b/i.test(entry.text)) {
      const monies = entry.text.match(INLINE_MONEY_RE);
      if (monies) {
        for (const m of monies) values.push({ value: m.replace(/\s+/g, ' ').trim(), entry });
      }
    }
  }

  const distinctDeadlines = [...new Set(deadlines.map(d => d.value.toLowerCase()))];
  if (distinctDeadlines.length > 1) {
    conflicts.push({
      field: 'Deadline',
      message: `Multiple submission deadlines detected (${distinctDeadlines.join(' vs ')}). Verify which corrigendum or schedule governs.`,
      evidence: deadlines.slice(0, 4).map(d => makeEvidence(d.entry))
    });
  }

  const distinctValues = [...new Set(values.map(v => v.value.toLowerCase()))];
  if (distinctValues.length > 1) {
    conflicts.push({
      field: 'Estimated value',
      message: `Multiple estimated tender values detected (${distinctValues.join(' vs ')}). Verify GST inclusion and latest addendum.`,
      evidence: values.slice(0, 4).map(v => makeEvidence(v.entry))
    });
  }

  return conflicts;
}

function buildComplianceSuggestions(lines, extractedFields) {
  const suggestions = [];
  const seen = new Set();

  function addSuggestion(name, category, priority, requiredDoc, entry) {
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    suggestions.push({
      id: 'sug-' + (suggestions.length + 1),
      name: sanitizeText(name, 180),
      category,
      priority,
      document: sanitizeText(requiredDoc, 200),
      remarks: 'Extracted from document — review before adding to workspace checklist.',
      evidence: makeEvidence(entry)
    });
  }

  for (const entry of lines) {
    const certs = entry.text.match(CERT_RE);
    if (certs) {
      for (const c of certs) {
        const clean = c.trim();
        const cat = /gst|pan|epf|esic|msme|udyam|incorporation|pwd|cpwd|license/i.test(clean)
          ? 'Registration'
          : /audited|solvency/i.test(clean)
            ? 'Financial'
            : 'Certificates';
        addSuggestion(`${clean} verification`, cat, cat === 'Financial' ? 'High' : 'Medium', clean, entry);
      }
    }
    if (/\b(?:similar\s+work|comparable\s+work|experience\s+criteria)\b/i.test(entry.text)) {
      addSuggestion('Similar works experience evidence', 'Experience', 'High', 'Work completion certificates', entry);
    }
    if (/\b(?:form\s+\d+|eligibility\s+declaration|affidavit)\b/i.test(entry.text)) {
      const m = entry.text.match(/\b(?:Form\s+\d+|eligibility\s+declaration|affidavit)\b/i);
      addSuggestion(`Submit ${m[0]}`, 'Documentation', 'Medium', m[0], entry);
    }
    if (/\b(?:emd|earnest\s+money)\b/i.test(entry.text)) {
      addSuggestion('EMD payment proof', 'Financial', 'High', 'Earnest money deposit receipt', entry);
    }
    if (/\b(?:online|portal|packet\s+[a-z]|envelope)\b/i.test(entry.text) && /\b(?:submit|upload|boq)\b/i.test(entry.text)) {
      addSuggestion('Portal submission package check', 'Submission', 'High', 'Signed technical & priced bid pack', entry);
    }
  }

  if (extractedFields['Performance guarantee'] && !seen.has('performance guarantee readiness')) {
    addSuggestion(
      'Performance guarantee readiness',
      'Financial',
      'Medium',
      extractedFields['Performance guarantee'].value,
      { text: extractedFields['Performance guarantee'].evidence?.quote ?? '', page: extractedFields['Performance guarantee'].evidence?.page, line: extractedFields['Performance guarantee'].evidence?.line }
    );
  }

  return suggestions.slice(0, 15);
}

export function deterministicAnalyze(input) {
  const isObj = input && typeof input === 'object';
  const text = String(isObj ? input.text ?? '' : input ?? '');
  const pages = isObj && Array.isArray(input.pages) ? input.pages : null;
  const lines = buildLines(text, pages);

  const structuredFields = {};
  for (const [key, pattern] of FIELD_DEFINITIONS) {
    let found = extractField(lines, pattern);
    if (!found && key === 'EMD') {
      found = extractInlinePattern(lines, /\b(?:earnest\s+money|emd)\b/i, INLINE_MONEY_RE);
    }
    if (!found && key === 'Performance guarantee') {
      found = extractInlinePattern(lines, /performance\s+(?:guarantee|security|bond)/i, /\d+(?:\.\d+)?%\s*(?:of\s+[^.,;]+)?/i, true);
    }
    if (!found && key === 'Security deposit') {
      found = extractInlinePattern(lines, /security\s+deposit|retention/i, /\d+(?:\.\d+)?%\s*(?:[^.,;]+)?/i, true);
    }
    if (!found && key === 'Project duration') {
      found = extractInlinePattern(lines, /\b(?:duration|completion|complete\s+the\s+work)\b/i, /\b\d+\s*(?:days?|weeks?|months?|years?)\b/i);
    }
    if (!found && key === 'Payment terms') {
      found = extractInlinePattern(lines, /payment\s+terms|running\s+bills?|billing/i, /.+/, true);
    }
    structuredFields[key] = found; // explicit null when absent — never invented!
  }

  // Backward-compatible summary map used by PS-01..PS-04 callers and tests
  const summary = {
    Title: structuredFields.Title?.value ?? '',
    Authority: structuredFields.Authority?.value ?? '',
    Deadline: structuredFields.Deadline?.value ?? '',
    Value: structuredFields.Value?.value ?? '',
    Scope: structuredFields.Scope?.value ?? ''
  };

  // Requirements by category + evidence citations
  const requirements = {};
  const requirementEvidence = {};
  for (const [cat, pattern] of Object.entries(SECTION_PATTERNS)) {
    const matches = lines.filter(l => pattern.test(l.text)).slice(0, 10);
    requirements[cat] = matches.map(m => sanitizeText(m.text, 400));
    requirementEvidence[cat] = matches.map(m => makeEvidence(m));
  }

  // Penalty / liquidated damages clauses
  const penaltyClauses = lines
    .filter(l => /penalt|liquidated\s+damage|\bld\s+clause|forfeit|default\s+interest/i.test(l.text))
    .slice(0, 8)
    .map(l => ({ clause: sanitizeText(l.text, 320), evidence: makeEvidence(l) }));

  // Important dates
  const importantDates = [];
  for (const l of lines) {
    const matches = l.text.match(INLINE_DATE_RE);
    if (matches) {
      for (const d of matches) {
        if (importantDates.length < 15) {
          importantDates.push({ date: d.trim(), context: sanitizeText(l.text, 180), evidence: makeEvidence(l) });
        }
      }
    }
  }

  // Unique certifications found
  const certs = new Set();
  for (const l of lines) {
    const m = l.text.match(CERT_RE);
    if (m) m.forEach(c => certs.add(c.trim()));
  }

  const missingFields = ['Title', 'Reference', 'Authority', 'Deadline', 'Value', 'Scope'].filter(k => !structuredFields[k]);
  const conflicts = detectConflicts(lines);
  const promptInjectionWarnings = detectPromptInjection(text);
  const classification = classifyDocument(text, lines);
  const suggestedCompliance = buildComplianceSuggestions(lines, structuredFields);

  // Build searchable chunks for grounded Q&A (real page/line provenance)
  const chunks = [];
  for (let i = 0; i < lines.length; i += 3) {
    const slice = lines.slice(i, i + 3);
    chunks.push({
      text: sanitizeText(slice.map(s => s.text).join('\n'), 900),
      page: slice[0].page,
      lineStart: slice[0].line,
      lineEnd: slice.at(-1).line
    });
    if (chunks.length >= 120) break;
  }

  return {
    mode: 'deterministic',
    provider: 'local-deterministic',
    model: 'none',
    analysisVersion: ANALYSIS_VERSION,
    analyzedAt: new Date().toISOString(),
    classification,
    pageCount: pages ? pages.length : null,
    summary,
    fields: structuredFields,
    missingFields,
    certifications: [...certs].slice(0, 20),
    requirements,
    requirementEvidence,
    penaltyClauses,
    importantDates,
    conflicts,
    suggestedCompliance,
    promptInjectionWarnings,
    chunks,
    excerpt: sanitizeText(text, 20000),
    note: promptInjectionWarnings.length
      ? 'Deterministic extraction complete. Warning: document contains instruction-like text that was neutralized and treated strictly as untrusted data. Verify findings against the original document.'
      : 'Deterministic evidence-backed extraction (local offline mode). No external AI model was called. Verify all findings against the original tender document.'
  };
}
