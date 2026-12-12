import {
  PICKER_AUDIENCES,
  PICKER_BUDGETS,
  PICKER_INTENSITIES,
  PICKER_SEASONS,
  PICKER_TASTES,
  type PickerAnswers,
} from '@lummi/contracts';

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
 * The language a chat message is written in, so the advisor answers in kind (a customer whose
 * profile says Russian may write Uzbek, and the other way round). Cyrillic means Russian. Latin
 * means Uzbek, except one short unknown word («Sauvage», «iPhone»), which says nothing: the
 * customer's saved language then stands.
 */
const UZ_WORDS =
  /\b(salom|assalomu|rahmat|atir|hid|kerak|bormi|qancha|narx|yoqadi|sovg|erkak|ayol|qiz|yigit|yozgi|qishki|yengil|kuchli|menga|uchun|tavsiya|bering|ber|nima|qanday|yetkazib|buyurtma)/i;
export function chatLanguage(text: string, saved: 'ru' | 'uz'): 'ru' | 'uz' {
  const letters = text.match(LETTERS)?.length ?? 0;
  if (letters === 0) return saved;
  const cyr = text.match(CYRILLIC)?.length ?? 0;
  if (cyr / letters > 0.5) return 'ru';
  if (cyr > 0) return saved;
  const words = text.trim().split(/\s+/).length;
  return words >= 2 || UZ_WORDS.test(text) ? 'uz' : saved;
}

export const CHAT_MAX_CHARS = 300;
const SEEN_MAX_CHARS = 80;

export interface ChatTurn {
  /** The AI's own words; null when they did not pass, then the server asks its own question. */
  reply: string | null;
  intent: 'pick' | 'manager' | 'other';
  ready: boolean;
  freshSearch: boolean;
  slots: Partial<PickerAnswers>;
  /** The perfume read off a photo («Dior Sauvage»), matched against the catalog by the server. */
  seen: string | null;
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
  list.includes(v as T) ? (v as T) : undefined;

/** One chat turn as the AI answered it, checked field by field; null when it is no object. */
export function sanitizeChat(raw: unknown, lang: 'ru' | 'uz'): ChatTurn | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const text = typeof r['reply'] === 'string' ? r['reply'].replace(/\s+/g, ' ').trim() : '';
  const reply =
    text !== '' &&
    text.length <= CHAT_MAX_CHARS &&
    !/\d/.test(text) &&
    !hasBannedWord(text) &&
    inLanguage(text, lang)
      ? text
      : null;
  const audience = oneOf(PICKER_AUDIENCES, r['audience']);
  const season = oneOf(PICKER_SEASONS, r['season']);
  const intensity = oneOf(PICKER_INTENSITIES, r['intensity']);
  const budget = oneOf(PICKER_BUDGETS, r['budget']);
  const tastes = Array.isArray(r['tastes'])
    ? PICKER_TASTES.filter((t) => (r['tastes'] as unknown[]).includes(t)).slice(0, 3)
    : [];
  const label = typeof r['seen'] === 'string' ? r['seen'].replace(/\s+/g, ' ').trim() : '';
  return {
    reply,
    seen: label && label.length <= SEEN_MAX_CHARS && !/https?:|@/i.test(label) ? label : null,
    intent: oneOf(['pick', 'manager', 'other'] as const, r['intent']) ?? 'pick',
    ready: r['ready'] === true,
    freshSearch: r['fresh_search'] === true,
    slots: {
      ...(audience ? { audience } : {}),
      ...(season ? { season } : {}),
      ...(tastes.length ? { tastes } : {}),
      ...(intensity ? { intensity } : {}),
      ...(budget ? { budget } : {}),
    },
  };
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
