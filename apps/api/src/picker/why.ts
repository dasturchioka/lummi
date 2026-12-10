/**
 * What the AI wrote, checked before a customer sees it (ADR 0066 §4). Anything that does not fit is
 * dropped for that fragrance, which then shows no text: a wrong sentence must never reach a screen.
 */

/** Brand-law words (CLAUDE.md): copy, replica, original, oil perfume, fragrance numbers, concentration. */
const BANNED: RegExp[] = [
  /копи[яийюе]/i,
  /реплик/i,
  /оригинал/i,
  /oil\s*perfume/i,
  /маслян/i,
  /yog.?li\s*atir/i,
  /nusxa/i,
  /replika/i,
  /original/i,
  /asl\b/i,
  /moy(li|ли)/i,
  /№/,
  // the AI never promises a price, a discount or a gift, and never sends anywhere
  /(?<!\p{L})(сум(ов|а)?|so.?m)(?!\p{L})/iu,
  /скидк|бесплат|подар(им|ок за)|chegirma|bepul|tekin/i,
  /https?:|www\.|t\.me|@\w/i,
  /\bno\.?\s*\d/i,
  /#\s*\d/,
  /\d\s*%/,
  /%/,
  /процент/i,
  /foiz/i,
  /концентрац/i,
  /konsentratsiya/i,
];

export const WHY_MAX_CHARS = 400;

export function hasBannedWord(text: string): boolean {
  return BANNED.some((re) => re.test(text));
}

const CYRILLIC = /[Ѐ-ӿ]/g;
const LETTERS = /\p{L}/gu;

/** Russian must be Cyrillic, Uzbek (Latin) must be mostly not. */
function inLanguage(text: string, lang: 'ru' | 'uz'): boolean {
  const letters = text.match(LETTERS)?.length ?? 0;
  if (letters === 0) return false;
  const cyr = text.match(CYRILLIC)?.length ?? 0;
  return lang === 'ru' ? cyr / letters > 0.6 : cyr / letters < 0.1;
}

/**
 * The texts that survive, by fragrance id. `raw` is the provider's parsed JSON: it must be
 * `{why: {<id>: "<text>"}}`; a malformed structure gives nothing, a bad text only drops its own id.
 */
export function sanitizeWhy(
  raw: unknown,
  ids: readonly number[],
  lang: 'ru' | 'uz',
): Map<number, string> {
  const out = new Map<number, string>();
  if (typeof raw !== 'object' || raw === null) return out;
  const why = (raw as { why?: unknown }).why;
  if (typeof why !== 'object' || why === null || Array.isArray(why)) return out;
  for (const id of ids) {
    const value = (why as Record<string, unknown>)[String(id)];
    if (typeof value !== 'string') continue;
    const text = value.replace(/\s+/g, ' ').trim();
    if (text === '' || text.length > WHY_MAX_CHARS) continue;
    if (hasBannedWord(text) || !inLanguage(text, lang)) continue;
    out.set(id, text);
  }
  return out;
}
