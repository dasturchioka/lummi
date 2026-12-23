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
/** An answer from the cards (notes, longevity, prices) is longer than a line of talk. */
export const CHAT_INFO_MAX_CHARS = 700;
const SEEN_MAX_CHARS = 80;
const ABOUT_MAX = 3;

const numbers = (text: string): string[] => text.match(/\d+/g) ?? [];

/** «30 ming», «30 тысяч», «85 000»: money, which the chat never writes (the server adds it). */
const AMOUNT = /\d[\s\u00a0\u202f]*(ming|тыс|\d{3})/i;
/** An original's brand in an answer needs the brand's line: «по мотивам» / «asosida». */
const INSPIRED = /по мотивам|мотивам|asosida|ilhom|вдохнов/i;

/**
 * The text as the checks see it: the fragrances' own names taken out («No.4», «Molecule 02»,
 * Latin names in a Russian line). Null when it carries money or a number the facts do not hold.
 */
function grounded(text: string, facts: string, names: readonly string[]): string | null {
  let bare = text;
  for (const name of [...names].sort((a, b) => b.length - a.length))
    bare = bare.split(name).join(' ');
  if (AMOUNT.test(bare)) return null;
  const known = new Set(numbers(facts));
  return numbers(bare).every((n) => known.has(n)) ? bare : null;
}

export interface ChatTurn {
  /** The AI's own words; null when they did not pass, then the server asks its own question. */
  reply: string | null;
  /** `info`: a question about a fragrance, a price, a set or delivery, answered in `reply`. */
  intent: 'pick' | 'info' | 'manager' | 'other';
  /** The catalog fragrances the customer asks about, by name, as the AI read them. */
  about: string[];
  /** Which money lines the server must add under the reply; the AI never writes them itself. */
  money: ('price' | 'sets' | 'delivery')[];
  ready: boolean;
  freshSearch: boolean;
  slots: Partial<PickerAnswers>;
  /** The perfume read off a photo («Dior Sauvage»), matched against the catalog by the server. */
  seen: string | null;
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
  list.includes(v as T) ? (v as T) : undefined;

/** One chat turn as the AI answered it, checked field by field; null when it is no object. */
export function sanitizeChat(
  raw: unknown,
  lang: 'ru' | 'uz',
  facts = '',
  names: readonly string[] = [],
  brands: readonly string[] = [],
): ChatTurn | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const text = typeof r['reply'] === 'string' ? r['reply'].replace(/\s+/g, ' ').trim() : '';
  const intent = oneOf(['pick', 'info', 'manager', 'other'] as const, r['intent']) ?? 'pick';
  const max = intent === 'info' || intent === 'other' ? CHAT_INFO_MAX_CHARS : CHAT_MAX_CHARS;
  const bare = text !== '' && text.length <= max ? grounded(text, facts, names) : null;
  const unattributed =
    intent === 'info' && !INSPIRED.test(text) && brands.some((b) => text.includes(b));
  const reply =
    bare !== null && !unattributed && !hasBannedWord(bare) && inLanguage(bare, lang) ? text : null;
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
    intent,
    about: Array.isArray(r['about'])
      ? r['about'].filter((n): n is string => typeof n === 'string').slice(0, ABOUT_MAX)
      : [],
    money: (['price', 'sets', 'delivery'] as const).filter(
      (k) => Array.isArray(r['money']) && (r['money'] as unknown[]).includes(k),
    ),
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
