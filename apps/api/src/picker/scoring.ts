import type { PickerAnswers } from '@lummi/contracts';

/**
 * «Подобрать аромат» (ADR 0066): the SERVER picks. This module is pure: candidates in (already
 * limited to fragrances with an available sold volume), three ids out, no clock, no database.
 *
 * Criteria, strongest first: audience (type), taste groups (family and notes), season, budget,
 * sillage. Audience and taste are required; season and budget are required first but relaxed (budget
 * first, then season) when fewer than three fragrances match; sillage only ranks. Even while relaxed,
 * a fragrance that fits season and budget outranks one that does not. Ties break by the fragrance id,
 * so the same answers always give the same three.
 */

export const PICK_COUNT = 3;

/** The shop's lowest sillage word is «medium» (Средний), the guide's strongest «strong» (Сильный). */
export type Sillage = 'medium' | 'noticeable' | 'strong';
export type SeasonValue = 'spring_summer' | 'autumn_winter' | 'all_year' | 'spring_autumn';
export type TypeValue = 'homme' | 'femme' | 'unisex';

export interface ScoringCandidate {
  id: number;
  type: TypeValue;
  season: SeasonValue;
  sillage: Sillage;
  /** The LUMMI name and the original's brand: «похожее на Aventus», «люблю Tom Ford». */
  name?: string;
  brand?: string;
  familyRu: string | null;
  familyUz: string | null;
  /** Every note of every level, in the dictionary's names. */
  notesRu: string[];
  notesUz: string[];
  /** The 30 ml effective price (the budget is judged by it), else the from-price; null: no price. */
  price30: number | null;
}

export interface BudgetBands {
  lowMax: number;
  midMax: number;
}

export interface PickerMods {
  /** «Свежее» pressed this many times. */
  fresher: number;
  /** «Дешевле» pressed this many times: the price cap is lowered one band each time. */
  cheaper: number;
  /** The last free text (a «text» refinement); read by the server too. */
  text: string | null;
  /** Set by «дешевле»: only fragrances below this 30 ml price, the cheapest one shown then. */
  below?: number | null;
}

export const NO_MODS: PickerMods = { fresher: 0, cheaper: 0, text: null };

export interface PickInput {
  answers: PickerAnswers;
  mods: PickerMods;
  /** The question typed after the survey, read like a refinement text. */
  question: string | null;
  /** Every fragrance already shown in this session: never repeated. */
  shown: readonly number[];
  budget: BudgetBands;
  /** Orders equal scores differently per customer, so not everyone is shown the same three. */
  seed?: number;
}

export interface PickResult {
  ids: number[];
  /** Fewer than three fragrances can be shown even after relaxing. */
  fewMatches: boolean;
}

/** Folded case: lower case, «ё» as «е», every apostrophe as ʻ (Uzbek oʻ, gʻ), single spaces. */
export function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/['’‘`´ʼ]/g, 'ʻ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---- taste groups -> families and notes
//
// Built from the real guide (`materials/catalog/lummi_aromatlar.json`, 67 fragrances, 29 composite
// families such as «Цитрусово-древесный», 145 notes). A family matches by a word stem of its
// folded Russian name, so «Цветочно-мускусный» counts for floral AND musky; a note matches by its
// exact folded Russian name. A family hit is worth FAMILY_WEIGHT, each note hit NOTE_WEIGHT (at
// most NOTE_CAP per group). The test `picker-taste-map` checks every group on the seeded guide.

export interface TasteMap {
  /** Stems of the folded family name. */
  families: readonly string[];
  /** Folded note names. */
  notes: readonly string[];
}

export const TASTE_MAP: Record<PickerAnswers['tastes'][number], TasteMap> = {
  // fresh: citrus and green families, «Ароматический» (lavender, mint, herbs), citrus/mint/marine notes
  fresh: {
    families: ['цитрус', 'зелен', 'ароматич'],
    notes: [
      'бергамот',
      'лимон',
      'мандарин',
      'грейпфрут',
      'лайм',
      'апельсин',
      'горький апельсин',
      'петитгрейн',
      'нероли',
      'мята',
      'лаванда',
      'морские ноты',
      'зеленые ноты',
      'зеленое яблоко',
      'яблоко',
      'лемонграсс',
      'розмарин',
      'базилик',
      'шалфей',
      'минеральные ноты',
      'зеленый чай',
      'белый чай',
      'элеми',
      'тимьян',
      'можжевельник',
      'травы',
      'мате',
      'дыня',
      'ананас',
    ],
  },
  // floral: every flowery family (white flowers, floral-fruity, floral-musky ...) and flower notes
  floral: {
    families: ['цветоч', 'белоцвет'],
    notes: [
      'роза',
      'жасмин',
      'пион',
      'магнолия',
      'ландыш',
      'фиалка',
      'лист фиалки',
      'тубероза',
      'османтус',
      'цветок апельсина',
      'ирис',
      'франжипани',
      'гардения',
      'лилия',
      'гелиотроп',
      'нарцисс',
      'цикламен',
      'гибискус',
      'липовый цвет',
      'цветы бузины',
      'черная орхидея',
      'цветок груши',
      'ромашка',
      'бархатцы',
      'бессмертник',
    ],
  },
  // woody: wood/oriental-wood/chypre families and wood, vetiver, patchouli, oud notes
  woody: {
    families: ['древесн', 'шипров'],
    notes: [
      'сандал',
      'кедр',
      'ветивер',
      'пачули',
      'уд',
      'дуб',
      'дубовый мох',
      'мох',
      'гваяковое дерево',
      'акигалавуд',
      'амбровое дерево',
      'береза',
      'красное дерево',
      'древесные ноты',
      'смола пихты',
      'мирра',
      'ладан',
      'смолы',
    ],
  },
  // sweet: vanilla, gourmand and fruity families; vanilla, tonka, caramel, honey, fruit notes
  sweet: {
    families: ['ванильн', 'гурманск', 'фруктов'],
    notes: [
      'ваниль',
      'бобы тонка',
      'карамель',
      'пралине',
      'мед',
      'бензоин',
      'темный шоколад',
      'какао',
      'кофе',
      'коричневый сахар',
      'сахарный тростник',
      'сливки',
      'рисовое молоко',
      'миндаль',
      'горький миндаль',
      'фундук',
      'жареный каштан',
      'сухофрукты',
      'персик',
      'белый персик',
      'абрикос',
      'малина',
      'красные ягоды',
      'черная смородина',
      'груша',
      'маракуйя',
      'личи',
      'вишня',
      'вишневый ликер',
      'кокос',
      'инжир',
      'сочные фрукты',
      'гранат',
      'ром',
      'коньяк',
      'розовое шампанское',
      'лакрица',
    ],
  },
  // spicy: spicy and leather families; spices, peppers, tobacco, leather notes
  spicy: {
    families: ['прян', 'кожан'],
    notes: [
      'кардамон',
      'имбирь',
      'корица',
      'шафран',
      'розовый перец',
      'черный перец',
      'мускатный орех',
      'сычуаньский перец',
      'перец тимут',
      'специи',
      'кориандр',
      'семена моркови',
      'табак',
      'табачный лист',
      'светлый табак',
      'кальянный табак',
      'кожа',
      'замша',
      'конопля',
      'сено',
      'перуанский бальзам',
    ],
  },
  // musky: musk/amber families (amber, amber-woody, citrus-amber ...) and musk, amber, ambroxan notes
  musky: {
    families: ['мускус', 'амбр'],
    notes: [
      'мускус',
      'белый мускус',
      'амбра',
      'серая амбра',
      'белая амбра',
      'амброксан',
      'кашмеран',
      'амбретта',
      'лабданум',
      'гальбанум',
      'аккорд «розовой молекулы»',
      'альдегиды',
    ],
  },
};

export type TasteGroup = keyof typeof TASTE_MAP;

const FAMILY_WEIGHT = 3;
const NOTE_WEIGHT = 1;
const NOTE_CAP = 3;

/** How strongly the fragrance belongs to a taste group; 0 = not at all. */
export function tasteScore(c: ScoringCandidate, group: TasteGroup): number {
  const map = TASTE_MAP[group];
  const family = c.familyRu ? fold(c.familyRu) : '';
  const familyHit = family !== '' && map.families.some((stem) => family.includes(stem));
  const notes = new Set(c.notesRu.map(fold));
  const noteHits = map.notes.filter((n) => notes.has(n)).length;
  return (familyHit ? FAMILY_WEIGHT : 0) + Math.min(noteHits, NOTE_CAP) * NOTE_WEIGHT;
}

// ---- free text read by the server

/** Russian «not this»: it covers what follows, to the end of its clause. */
const NEGATORS = new Set(['без', 'не', 'менее', 'меньше', 'кроме']);
/** Said after the thing («ваниль не нужна»): the whole clause is a «not this». */
const AFTER_THE_THING = /^(нужн|надо|нрав|подход|хоч|люб)/;
/** Uzbek «not this» comes last and covers its clause («vanil hidi kerak emas»). */
const UZ_AFTER = /^(boʻlmasin|kerakmas|emas|(yoq|yoqtir|xohla|hohla|ista)may\p{L}*)$/u;
/** Where a clause ends: punctuation, «but», «with». */
const CLAUSE_END = /[,.;:!?\n]+|(?<![\p{L}ʻ])(?:но|а|с|со|lekin|ammo|biroq)(?![\p{L}ʻ])/u;

/** The text split into what the customer asks for and what they ask to leave out. */
export function splitNegated(text: string): { wanted: string; unwanted: string } {
  const wanted: string[] = [];
  const unwanted: string[] = [];
  for (const clause of fold(text).split(CLAUSE_END)) {
    const words = clause.split(/[^\p{L}\p{N}ʻ-]+/u).filter(Boolean);
    const at = words.findIndex((w) => NEGATORS.has(w));
    let from = words.length;
    if (words.some((w) => UZ_AFTER.test(w))) from = 0;
    else if (at >= 0) {
      const last = words.slice(at + 1);
      from = at > 0 && last.length === 1 && AFTER_THE_THING.test(last[0]!) ? 0 : at;
    } else {
      const less = words.indexOf('kamroq');
      // «kamroq shirin» and «shirin kamroq» alike
      if (less >= 0) from = less > 0 && less === words.length - 1 ? less - 1 : less;
    }
    words.forEach((word, i) => {
      if (i >= from) unwanted.push(word);
      else if (word.length > 5 && word.endsWith('siz'))
        unwanted.push(word.slice(0, -3).replace(/-$/, ''));
      else wanted.push(word);
    });
  }
  return { wanted: wanted.join(' '), unwanted: unwanted.join(' ') };
}

/**
 * A word stem: names of four letters and more lose a final vowel or soft sign («розу» finds
 * «роза»), longer ones their last letter («ванилью» finds «ваниль»).
 */
function matchesWord(word: string, t: string): boolean {
  if (word.length < 4) return new RegExp(`^${word}(а|у|ом|е|ы)?$`, 'u').test(t);
  if (word.length === 4)
    return /[аяыиоеьй]$/u.test(word)
      ? t.startsWith(word.slice(0, -1)) && t.length <= 6
      : t.startsWith(word);
  return t.startsWith(word.slice(0, -1));
}

const wordsOf = (text: string) => text.split(/[^\p{L}\p{N}ʻ]+/u).filter(Boolean);

function nameInText(name: string, textWords: readonly string[]): boolean {
  return fold(name)
    .split(' ')
    .every((w) => textWords.some((t) => matchesWord(w, t)));
}

const CYRILLIC_AS_LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'sh',
  ш: 'sh',
  щ: 'sh',
  ы: 'i',
  э: 'e',
  ю: 'u',
  я: 'a',
  ъ: '',
  ь: '',
};

/**
 * How a name sounds, roughly, whatever it is typed in: «авентус» is «Aventus», «шанель» is
 * «Chanel», «Impérial» is «imperial».
 */
export function sound(word: string): string {
  return word
    .toLowerCase()
    .replace(/[а-яё]/g, (l) => CYRILLIC_AS_LATIN[l] ?? 'e')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]+/g, '')
    .replace(/ch/g, 'sh')
    .replace(/ph/g, 'f')
    .replace(/ck|c/g, 'k')
    .replace(/ee/g, 'i')
    .replace(/ou/g, 'u')
    .replace(/ge$/, 'zh')
    .replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1');
}

const GENERIC_BRAND = new Set(['maison', 'parfums', 'parfum', 'paris', 'london', 'fragrances']);

/** The fragrance itself or the original's brand named in the text. */
function named(c: ScoringCandidate, textWords: readonly string[]): number {
  const said = textWords.map(sound);
  // a long word may lack its last letter («баккара» for Baccarat)
  const has = (word: string) => {
    const w = sound(word);
    return said.some(
      (t) => t === w || (t.length >= 5 && t.length === w.length - 1 && w.startsWith(t)),
    );
  };
  const parts = (value: string) =>
    value.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2 && !/^\d+$/.test(w));
  let score = 0;
  const name = c.name ? parts(c.name) : [];
  if (name.join('').length >= 4 && name.every(has)) score += 30;
  const brand = c.brand ? parts(c.brand) : [];
  if (
    brand.length > 0 &&
    (brand.every(has) ||
      brand.some((w) => w.length >= 6 && !GENERIC_BRAND.has(w.toLowerCase()) && has(w)))
  )
    score += 12;
  return score;
}

/** Everyday words of a wish, by the start of a word. */
const TASTE_CUES: [TasteGroup, RegExp][] = [
  ['sweet', /^(по)?(слад|слащ)|^shirin/u],
  ['fresh', /^(по|о)?свеж|^освежа|^salqin|^tetik|^yangi(roq)?$/u],
  ['floral', /^цвето(ч|в)|^цветы$|^gul(li|lar|iy)?$/u],
  ['woody', /^древес|^yogʻoch/u],
  ['spicy', /^прян|^остр(ый|ее|ое)?$|^специ|^ziravor|^achchiq/u],
  ['musky', /^мускус|^чист(ый|ое|ота|оты)|^mushk/u],
];
const SILLAGE_CUES: [Sillage, RegExp][] = [
  ['medium', /^легк|^полегче|^ненавязчив|^нежн|^мягк|^офис|^работ|^yengil|^mayin|^ofis|^ishxona/u],
  ['strong', /^стойк|^ярк|^насыщен|^шлейф|^вечер|^свидан|^kuchli|^oqshom|^uchrashuv|^kechki/u],
];
const SEASON_CUES: ['warm' | 'cold', RegExp][] = [
  ['warm', /^лет(о|а|ом|ний|няя|нее)?$|^жар|^yoz(gi|da|ga)?$|^issiq/u],
  ['cold', /^зим|^холод|^qish|^sovuq/u],
];

/** Notes (both languages) the words name, folded. */
function notesNamed(c: ScoringCandidate, textWords: readonly string[]): string[] {
  return [...c.notesRu, ...c.notesUz].filter((n) => nameInText(n, textWords)).map(fold);
}

function mentions(c: ScoringCandidate, text: string): number {
  if (text === '') return 0;
  const textWords = wordsOf(text);
  const says = (re: RegExp) => textWords.some((t) => re.test(t));
  const family = [c.familyRu, c.familyUz].filter((f): f is string => !!f);
  const familyWords = family.flatMap((f) => fold(f).split(/[\s-]+/)).filter((w) => w.length >= 6);
  let score = familyWords.some((w) => textWords.some((t) => t.startsWith(w.slice(0, 5))))
    ? FAMILY_WEIGHT
    : 0;
  score += Math.min(new Set(notesNamed(c, textWords)).size, 4) * 5;
  for (const [group, re] of TASTE_CUES) if (says(re)) score += 2 * tasteScore(c, group);
  for (const [sillage, re] of SILLAGE_CUES) if (says(re) && c.sillage === sillage) score += 4;
  for (const [season, re] of SEASON_CUES) if (says(re) && seasonFit(c, season) === 2) score += 4;
  return score + named(c, textWords);
}

/** How well the fragrance answers a wish in the customer's own words; passed on to nobody. */
export function textScore(c: ScoringCandidate, rawText: string | null): number {
  if (!rawText) return 0;
  const { wanted, unwanted } = splitNegated(rawText);
  // a left-out thing weighs more than a wanted one, so it sinks below plain matches
  return mentions(c, wanted) - 2 * mentions(c, unwanted);
}

/** A note, name or brand the customer asked to leave out: such a fragrance is never offered. */
export function isLeftOut(c: ScoringCandidate, rawText: string | null): boolean {
  if (!rawText) return false;
  const words = wordsOf(splitNegated(rawText).unwanted);
  return notesNamed(c, words).length > 0 || named(c, words) > 0;
}

// ---- the other criteria

/** The start band of a budget answer: `any` and `high` have no cap. */
function startBand(budget: PickerAnswers['budget']): number {
  return budget === 'low' ? 0 : budget === 'mid' ? 1 : 2;
}

/** The price cap of a band; the top band has none. */
function capOfBand(band: number, b: BudgetBands): number {
  return band <= 0 ? b.lowMax : band === 1 ? b.midMax : Number.POSITIVE_INFINITY;
}

/** The cap the answers give, before any «дешевле». */
export function originalCap(answers: PickerAnswers, b: BudgetBands): number {
  return capOfBand(startBand(answers.budget), b);
}

/** The cap after the «дешевле» presses: one band lower each, never below the lowest band. */
export function effectiveCap(answers: PickerAnswers, mods: PickerMods, b: BudgetBands): number {
  return capOfBand(Math.max(0, startBand(answers.budget) - mods.cheaper), b);
}

function seasonFit(c: ScoringCandidate, season: PickerAnswers['season']): 0 | 1 | 2 | null {
  if (season === 'any') return 0;
  const exact = season === 'warm' ? 'spring_summer' : 'autumn_winter';
  if (c.season === exact) return 2;
  if (c.season === 'all_year' || c.season === 'spring_autumn') return 1;
  return null;
}

function audienceFit(c: ScoringCandidate, audience: PickerAnswers['audience']): number | null {
  if (audience === 'unisex') return c.type === 'unisex' ? 3 : 1;
  if (c.type === audience) return 3;
  if (c.type === 'unisex') return 1;
  return null;
}

const SILLAGE_OF: Record<PickerAnswers['intensity'], Sillage> = {
  light: 'medium',
  medium: 'noticeable',
  strong: 'strong',
};
const SILLAGE_ORDER: Sillage[] = ['medium', 'noticeable', 'strong'];

function sillageFit(c: ScoringCandidate, intensity: PickerAnswers['intensity']): number {
  const gap = Math.abs(
    SILLAGE_ORDER.indexOf(c.sillage) - SILLAGE_ORDER.indexOf(SILLAGE_OF[intensity]),
  );
  return gap === 0 ? 2 : gap === 1 ? 1 : 0;
}

interface Level {
  /** strict: within the cap now; original: within the cap of the answers; none: any price. */
  budget: 'strict' | 'original' | 'none';
  season: 'strict' | 'none';
}

/** The relaxation ladder: budget first, then season (ADR 0066 §2); «дешевле» keeps its cap as long as it can. */
function ladder(mods: PickerMods): Level[] {
  return mods.cheaper > 0
    ? [
        { budget: 'strict', season: 'strict' },
        { budget: 'strict', season: 'none' },
        { budget: 'original', season: 'none' },
      ]
    : [
        { budget: 'strict', season: 'strict' },
        { budget: 'none', season: 'strict' },
        { budget: 'none', season: 'none' },
      ];
}

interface Scored {
  c: ScoringCandidate;
  score: number;
}

function scoreOf(c: ScoringCandidate, input: PickInput): number | null {
  const { answers, mods } = input;
  const audience = audienceFit(c, answers.audience);
  if (audience === null) return null;
  const taste = answers.tastes.reduce((sum, g) => sum + tasteScore(c, g), 0);
  // asked for by name: shown even outside the survey's tastes
  const asked = textScore(c, mods.text) + textScore(c, input.question);
  if (taste === 0 && asked < 12) return null;
  let score = taste + audience;
  const season = seasonFit(c, answers.season);
  score += season ?? 0;
  score += sillageFit(c, answers.intensity);
  const cap = effectiveCap(answers, mods, input.budget);
  if (c.price30 !== null) {
    if (c.price30 <= cap) score += 1.5;
    if (answers.budget === 'high' && mods.cheaper === 0 && c.price30 > input.budget.midMax)
      score += 1;
    if (mods.cheaper > 0) score -= (c.price30 / 50_000) * mods.cheaper;
  }
  if (mods.fresher > 0) score += mods.fresher * 2 * tasteScore(c, 'fresh');
  return score + asked;
}

function passes(c: ScoringCandidate, level: Level, input: PickInput): boolean {
  if (level.season === 'strict' && seasonFit(c, input.answers.season) === null) return false;
  // «дешевле» is a promise about the screen: no level relaxes it
  const below = input.mods.below ?? null;
  if (below !== null && (c.price30 === null || c.price30 >= below)) return false;
  if (c.price30 === null || level.budget === 'none') return true;
  const cap =
    level.budget === 'original'
      ? originalCap(input.answers, input.budget)
      : effectiveCap(input.answers, input.mods, input.budget);
  return c.price30 <= cap;
}

/** The best three, but not all of one brand while another one fits. */
function varied(ranked: readonly Scored[]): Scored[] {
  const top = ranked.slice(0, PICK_COUNT);
  const brand = top[0]?.c.brand;
  if (brand && top.length === PICK_COUNT && top.every((s) => s.c.brand === brand)) {
    const other = ranked.find((s) => s.c.brand !== brand);
    if (other) top[PICK_COUNT - 1] = other;
  }
  return top;
}

/** Three fragrances for the answers, never one already shown. */
export function pickFragrances(
  candidates: readonly ScoringCandidate[],
  input: PickInput,
): PickResult {
  const shown = new Set(input.shown);
  const scored: Scored[] = [];
  for (const c of candidates) {
    if (shown.has(c.id) || isLeftOut(c, input.mods.text) || isLeftOut(c, input.question)) continue;
    const score = scoreOf(c, input);
    if (score !== null) scored.push({ c, score });
  }
  const seed = input.seed;
  const tie = (id: number) => (seed === undefined ? id : Math.imul(id ^ seed, 2654435761) >>> 0);
  const ranked = (list: Scored[]) =>
    [...list].sort((a, b) => b.score - a.score || tie(a.c.id) - tie(b.c.id));
  const levels = ladder(input.mods);
  let chosen: Scored[] = [];
  for (const level of levels) {
    chosen = ranked(scored.filter((s) => passes(s.c, level, input)));
    if (chosen.length >= PICK_COUNT) break;
  }
  const ids = varied(chosen).map((s) => s.c.id);
  return { ids, fewMatches: ids.length < PICK_COUNT };
}

/** The state after a refinement; `more` changes nothing (the same set, the next three). */
export function refine(
  mods: PickerMods,
  kind: 'fresher' | 'cheaper' | 'more' | 'text',
  text?: string,
): PickerMods {
  if (kind === 'fresher') return { ...mods, fresher: mods.fresher + 1 };
  if (kind === 'cheaper') return { ...mods, cheaper: mods.cheaper + 1 };
  if (kind === 'text') return { ...mods, text: text ?? null };
  return mods;
}
