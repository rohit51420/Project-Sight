import { sanitizeText } from './security.js';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'has', 'her', 'was', 'one', 'our', 'out',
  'what', 'when', 'where', 'who', 'why', 'how', 'is', 'in', 'to', 'of', 'on', 'at', 'by', 'or', 'as', 'an',
  'it', 'be', 'do', 'if', 'this', 'that', 'with', 'from', 'have', 'does', 'there', 'about', 'which', 'will',
  'tender', 'document', 'please', 'tell', 'give', 'find', 'show', 'list'
]);

const SYNONYMS = {
  emd: ['earnest', 'money', 'deposit'],
  deadline: ['submission', 'last', 'date', 'due', 'cutoff'],
  penalty: ['liquidated', 'damages', 'delay', 'ld', 'forfeit'],
  guarantee: ['performance', 'security', 'bond', 'deposit'],
  value: ['estimated', 'cost', 'budget', 'amount', 'price'],
  duration: ['period', 'completion', 'days', 'months', 'timeline'],
  eligibility: ['experience', 'comparable', 'similar', 'qualification', 'turnover']
};

function tokenize(str) {
  const words = String(str ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s₹]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 2 && !STOP_WORDS.has(w));
  const expanded = new Set(words);
  for (const w of words) {
    if (SYNONYMS[w]) SYNONYMS[w].forEach(s => expanded.add(s));
  }
  return [...expanded];
}

export function answerDocumentQuestion(question, analyzedDocuments) {
  const cleanQuestion = sanitizeText(question, 400);
  const queryTerms = tokenize(cleanQuestion);

  if (!queryTerms.length) {
    return {
      question: cleanQuestion,
      answered: false,
      mode: 'deterministic-retrieval',
      answer: 'Enter a specific question containing keywords such as deadline, EMD, performance guarantee, scope, eligibility, or penalty.',
      citations: [],
      note: 'No external AI model called. Retrieval runs strictly over analyzed documents owned by this tender.'
    };
  }

  const candidates = [];
  for (const doc of analyzedDocuments) {
    const chunks = Array.isArray(doc.analysis?.chunks) && doc.analysis.chunks.length
      ? doc.analysis.chunks
      : doc.analysis?.excerpt
        ? [{ text: doc.analysis.excerpt.slice(0, 900), page: null, lineStart: null, lineEnd: null }]
        : [];

    for (const chunk of chunks) {
      const lower = chunk.text.toLowerCase();
      let score = 0;
      let matchedTerms = 0;
      for (const term of queryTerms) {
        const occurrences = lower.split(term).length - 1;
        if (occurrences > 0) {
          matchedTerms++;
          score += Math.min(3, occurrences) * (term.length >= 5 ? 1.5 : 1);
        }
      }
      if (score > 0) {
        candidates.push({
          documentId: doc.id,
          documentName: doc.name,
          page: chunk.page ?? null,
          lineStart: chunk.lineStart ?? null,
          lineEnd: chunk.lineEnd ?? null,
          quote: sanitizeText(chunk.text, 500),
          matchedTerms,
          score: Math.round(score * 100) / 100
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score || b.matchedTerms - a.matchedTerms);
  const top = candidates.slice(0, 4);

  if (!top.length || top[0].score < 1) {
    return {
      question: cleanQuestion,
      answered: false,
      mode: 'deterministic-retrieval',
      answer: 'Insufficient evidence found in the analyzed documents for this tender. Upload or analyze the relevant attachment, or verify manually.',
      citations: [],
      note: 'Grounded local retrieval strictly avoids fabricating contractual details when supporting text is absent.'
    };
  }

  const leadLines = top
    .slice(0, 2)
    .map(c => {
      const loc = c.page ? `p.${c.page}` : c.lineStart ? `L${c.lineStart}` : 'excerpt';
      return `[${c.documentName}, ${loc}] ${c.quote}`;
    })
    .join('\n\n');

  return {
    question: cleanQuestion,
    answered: true,
    mode: 'deterministic-retrieval',
    answer: leadLines,
    citations: top,
    note: 'Source evidence retrieved strictly from this tender’s analyzed documents (local deterministic retrieval). Verify interpretation against the full document.'
  };
}
