import { eq, families, fragranceNotes, fragrances, notes, type Db } from '@lummi/db';
import { fill, formatMoney, type Language } from '@lummi/i18n';
import { dictionaries } from '@lummi/i18n/all';
import type { DiscoverySet, FragranceListItem } from '@lummi/contracts';
import { sound } from './scoring';

/**
 * What the chat's consultant knows about the catalog (ADR 0066, «The consultant knows the cards»):
 * which fragrances the customer's words name, and the facts of those cards as the server holds
 * them. Nothing about a customer is in here.
 */
export interface Known {
  id: number;
  slug: string;
  name: string;
  brand: string;
  aliases: string[];
  type: string;
  family: { ru: string; uz: string } | null;
  season: string;
  timeOfDay: string;
  sillage: string;
  longevity: { ru: string; uz: string };
  description: { ru: string; uz: string };
  whenToWear: { ru: string; uz: string };
  keyNotes: { ru: string[]; uz: string[] };
  notes: { level: string; ru: string; uz: string }[];
  item: FragranceListItem;
}

export async function loadKnown(
  db: Db,
  listItems: (ids: number[]) => Promise<FragranceListItem[]>,
): Promise<Known[]> {
  const rows = await db
    .select({ f: fragrances, familyRu: families.nameRu, familyUz: families.nameUz })
    .from(fragrances)
    .leftJoin(families, eq(families.id, fragrances.familyId))
    .where(eq(fragrances.hidden, false))
    .orderBy(fragrances.id);
  const noteRows = await db
    .select({
      fragranceId: fragranceNotes.fragranceId,
      level: fragranceNotes.level,
      ru: notes.nameRu,
      uz: notes.nameUz,
    })
    .from(fragranceNotes)
    .innerJoin(notes, eq(notes.id, fragranceNotes.noteId))
    .orderBy(fragranceNotes.fragranceId, fragranceNotes.level, fragranceNotes.position);
  const items = new Map(
    (await listItems(rows.map((r) => r.f.id))).map((i) => [i.slug, i] as const),
  );
  return rows.flatMap(({ f, familyRu, familyUz }) => {
    const item = items.get(f.slug);
    if (!item) return [];
    return [
      {
        id: f.id,
        slug: f.slug,
        name: f.name,
        brand: f.originalBrand,
        aliases: f.aliases,
        type: f.type,
        family: familyRu && familyUz ? { ru: familyRu, uz: familyUz } : null,
        season: f.season,
        timeOfDay: f.timeOfDay,
        sillage: f.sillage,
        longevity: { ru: f.longevityRu, uz: f.longevityUz },
        description: { ru: f.descriptionRu, uz: f.descriptionUz },
        whenToWear: { ru: f.whenToWearRu, uz: f.whenToWearUz },
        keyNotes: { ru: f.keyNotesRu, uz: f.keyNotesUz },
        notes: noteRows.filter((n) => n.fragranceId === f.id),
        item,
      },
    ];
  });
}

/** Apostrophes go first: «devils intrigue» is «Devil's Intrigue», «immensite» is «L'Immensité». */
const words = (text: string) =>
  text
    .replace(/['’‘`´ʼʻ]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(sound);

/** One letter added, missing or changed. */
function oneOff(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const tail = (s: string, from: number) => s.slice(from);
  return (
    tail(a, i + 1) === tail(b, i + 1) ||
    tail(a, i + 1) === tail(b, i) ||
    tail(a, i) === tail(b, i + 1)
  );
}

/**
 * Whether every word of `phrase` is said: a long word may carry one typo («imadination»), and a
 * number may stick to it («aventusning» is matched by its start).
 */
function says(said: readonly string[], phrase: string): boolean {
  const wanted = words(phrase);
  if (wanted.join('').length < 3) return false;
  return wanted.every((w) =>
    said.some(
      (t) =>
        t === w ||
        // «Imaginationning», «авентуса»
        (w.length >= 5 && t.startsWith(w)) ||
        (w.length >= 6 && oneOff(t, w)),
    ),
  );
}

/**
 * The fragrances `text` names, by their name or an alias. Of «Aventus» and «Absolu Aventus» only
 * the longer one is meant when both fit.
 */
export function mentioned(catalog: readonly Known[], text: string): Known[] {
  const said = words(text);
  const hits = catalog.flatMap((f) => {
    const by = [f.name, ...f.aliases].filter((p) => says(said, p));
    return by.length ? [{ f, by: new Set(by.flatMap(words)) }] : [];
  });
  return hits
    .filter(
      (h) =>
        !hits.some((o) => o !== h && o.by.size > h.by.size && [...h.by].every((w) => o.by.has(w))),
    )
    .map((h) => h.f);
}

/** The catalog's own entry for a name the AI gave back, exactly. */
export function byName(catalog: readonly Known[], name: string): Known | undefined {
  const key = words(name).join(' ');
  return catalog.find(
    (f) => words(f.name).join(' ') === key || words(`${f.brand} ${f.name}`).join(' ') === key,
  );
}

function card(f: Known, lang: Language, onScreen: number): string {
  const level = (l: string) =>
    f.notes
      .filter((n) => n.level === l)
      .map((n) => n[lang])
      .join(', ');
  const sizes = f.item.volumes.map((v) => `${v.ml} ml${v.available ? '' : ' sold out'}`);
  return [
    `### ${f.name} (${lang === 'ru' ? 'по мотивам' : 'asosida'} ${f.brand})`,
    ...(onScreen >= 0 ? [`on screen: card number ${onScreen + 1}`] : []),
    `for=${f.type}; family=${f.family?.[lang] ?? 'n/a'}; season=${f.season}; time of day=${f.timeOfDay}; sillage=${f.sillage}; longevity=${f.longevity[lang]}`,
    `key notes: ${f.keyNotes[lang].join(', ')}`,
    `top notes: ${level('top')}; heart notes: ${level('heart')}; base notes: ${level('base')}`,
    `description: ${f.description[lang]}`,
    `when to wear: ${f.whenToWear[lang]}`,
    `sizes: ${sizes.join(', ') || 'sold out'}${f.item.soldOut ? ' (SOLD OUT now)' : ''}`,
  ].join('\n');
}

export interface ShopNumbers {
  sets: DiscoverySet[];
  deliveryFee: number;
  freeFrom: number;
}

/** The facts block sent with a turn: sets and cards, with no price: money never goes through the AI. */
export function factsBlock(
  cards: readonly Known[],
  shown: readonly Known[],
  shop: ShopNumbers,
  lang: Language,
): string {
  return [
    'Sets on sale:',
    ...shop.sets.map((s) => {
      const inside = s.builderSize
        ? `the customer picks ${s.builderSize} fragrances`
        : s.fragrances.map((f) => f.name).join(', ');
      return `- «${s.name[lang]}»: ${s.vialMl} ml bottles; ${inside}${s.soldOut ? ' (SOLD OUT now)' : ''}`;
    }),
    cards.length ? 'Fragrance cards:' : 'No fragrance card matches this message.',
    ...cards.map((f) => card(f, lang, shown.indexOf(f))),
  ].join('\n');
}

/**
 * The money an answer needs, written by the server from today's prices (the server owns money):
 * the asked fragrances' sizes, the sets, delivery and its free threshold.
 */
export function moneyLines(
  ask: readonly ('price' | 'sets' | 'delivery')[],
  about: readonly Known[],
  shop: ShopNumbers,
  lang: Language,
): string[] {
  const t = dictionaries[lang].bot.picker;
  const out: string[] = [];
  if (ask.includes('price')) {
    for (const f of about.slice(0, 3)) {
      const sizes = f.item.volumes
        .filter((v) => v.available)
        .map((v) =>
          fill(t.sizeLine, { ml: String(v.ml), price: formatMoney(v.effectivePrice, lang) }),
        );
      out.push(fill(t.priceLine, { name: f.name, sizes: sizes.join(' · ') || t.soldOutNow }));
    }
  }
  // a price question with no fragrance in it is about the sets as much as anything
  if (ask.includes('sets') || (ask.includes('price') && about.length === 0)) {
    for (const s of shop.sets) {
      const price = s.soldOut ? t.soldOutNow : formatMoney(s.price, lang);
      out.push(fill(t.setLine, { name: s.name[lang], price }));
    }
  }
  if (ask.includes('delivery'))
    out.push(
      fill(t.deliveryLine, {
        fee: formatMoney(shop.deliveryFee, lang),
        from: formatMoney(shop.freeFrom, lang),
      }),
    );
  return out;
}
