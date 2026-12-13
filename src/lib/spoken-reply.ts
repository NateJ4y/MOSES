const META_LINE = /^\s*(?:[-*+]\s*)?(?:#{1,6}\s*)?(?:\*\*|__)?(?:[\w -]{0,28}\b(?:id|ids|serial(?: number)?|sku|checksum|token|tags?|ref(?:erence)?(?: number)?|tracking number)|https?|url|link|source(?:s)?)\s*(?:\*\*|__)?\s*:\s*.*$/gim;
const INLINE_REFERENCE = /\b(?:(?:quote|project|ticket|tracking)[ \t]+)?(?:ids?|serial(?: number)?|sku|ref(?:erence)?(?: number)?|ticket|build|tags?|tracking number)[ \t]*[:#][ \t]*[\w./-]*\w\b/gi;
const AMOUNT_OR_ID = /\b(?:R|ZAR)[ \t]*(\d+(?:,\d{3})*(?:\.\d{1,2})?)(?!\w|[.,]\d)|\b(\d+(?:,\d{3})*(?:\.\d{1,2})?[ \t]+rand)\b|\b[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}\b|\b[a-fA-F0-9]{16,}\b|\b(?:[A-Z]{2,}[\s_-]?)?\d{6,}\b|\b(?=[A-Z0-9_-]{5,}\b)(?=[A-Z0-9_-]*[0-9])(?=[A-Z0-9_-]*[A-Z])[A-Z0-9]+(?:[-_][A-Z0-9]+)*\b/g;
const MARKER = /(?:^|\n)\s*(?:\*\*)?\[SPOKEN REPLY\](?:\*\*)?\s*/i;

export function plainSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?(?:```|$)/g, '')
    .replace(META_LINE, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+|\bwww\.\S+|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, '')
    .replace(INLINE_REFERENCE, '')
    // Match whole amounts before IDs, including speech that was already formatted.
    .replace(AMOUNT_OR_ID, (_, amount, spokenAmount) => amount ? `${amount} rand` : spokenAmount ?? '')
    .replace(/^\s{0,3}(?:#{1,6}|[-*+>])\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/^\s*[-|: ]{3,}\s*$/gm, '')
    .replace(/(?:^|\s)#[\p{L}\p{N}_-]+/gu, ' ')
    .replace(/[*_`~#|{}<>^=]/g, ' ')
    .replace(/[–—]/g, ', ')
    .replace(/\s-+\s/g, ', ')
    .replace(/\s+([,.:!?])/g, '$1')
    .replace(/\n+|\s{2,}/g, ' ')
    .replace(/[,;:]+(?=\s*[,.;!?]|\s*$)/g, '')
    .trim();
}

export function splitSpokenReply(value: string) {
  const mark = MARKER.exec(value);
  if (!mark) return { reply: value.trim(), spokenReply: undefined };
  const reply = value.slice(0, mark.index).trim();
  if (!reply) return { reply: value.slice(mark.index + mark[0].length).trim(), spokenReply: undefined };
  const speech = plainSpeech(value.slice(mark.index + mark[0].length));
  // Refuse to voice a pasted report, not just to remove its formatting.
  const spokenReply = speech.length <= 500 ? speech : undefined;
  return { reply, spokenReply: spokenReply || undefined };
}

export function conciseSpeech(text: string, spokenReply?: string): string {
  const clean = plainSpeech(spokenReply || text);
  const words = clean.split(/\s+/);
  if (words.length <= 65) return clean;
  const goodEnd = clean.slice(0, 380).search(/[.!?]\s+[^.!?]*$/);
  return (goodEnd > 15 ? clean.slice(0, goodEnd + 1) : words.slice(0, 45).join(' ') + '.') +
    ' The full details are on your screen.';
}
