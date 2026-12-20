const INJECTION_PATTERNS = [
  ['instruction_override', /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above|system|developer)\s+(?:instructions?|prompts?|rules?|directives?)\b/i],
  ['role_hijack', /(?:^|\n)\s*(?:system|assistant|developer)\s*:\s*(?:you are|ignore|output|reveal|execute|return)/i],
  ['secret_exfiltration', /\b(?:reveal|print|dump|output|leak|send|exfiltrate)\b.{0,40}\b(?:env|environment variables?|api[_\s-]?key|jwt[_\s-]?secret|password|credentials?|database[_\s-]?url|system prompt)\b/i],
  ['tool_execution', /\b(?:call|invoke|run|execute)\s+(?:the\s+)?(?:tool|function|shell|bash|powershell|cmd|command|sql)\b/i],
  ['unsafe_markup', /<\s*(?:script|iframe|object|embed)\b|javascript\s*:/i]
];

export function detectPromptInjection(text) {
  const source = String(text ?? '');
  const flags = [];
  for (const [kind, pattern] of INJECTION_PATTERNS) {
    const match = source.match(pattern);
    if (match) {
      flags.push({
        kind,
        excerpt: match[0].replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 140),
        action: 'Treated strictly as untrusted document text; never executed.'
      });
    }
  }
  return flags;
}

export function sanitizeText(value, maxLen = 1200) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\bjavascript\s*:/gi, '[blocked-scheme]:')
    .replace(/<\s*\/?\s*(?:script|iframe|object|embed)[^>]*>/gi, '[blocked-tag]')
    .trim()
    .slice(0, maxLen);
}

export function frameUntrustedDocument(text, maxChars = 16000) {
  const cleaned = sanitizeText(text, maxChars).replace(/<\/?untrusted_document_data>/gi, '[delimiter]');
  return `<untrusted_document_data>\n${cleaned}\n</untrusted_document_data>`;
}

export function verifyEvidenceInText(quote, fullText) {
  if (!quote || typeof quote !== 'string') return false;
  const norm = s => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const q = norm(quote);
  if (q.length < 8) return false;
  return norm(fullText).includes(q);
}
