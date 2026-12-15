import { FIVE_ML_SET_KEY, MAIN_SET_KEY, SET_KEY, SET_MAX_SIZE, SET_MIN_SIZE } from './constants';

/**
 * «Купить сейчас»: the one item a one-line checkout buys, without touching the cart (spec Changes
 * 2026-11-07 cart, 2026-11-11). Zod-free, so the Mini App builds and reads the same text it sends
 * as `item` (the checkout query and the order body) without the schema runtime (ADR 0030); it
 * imports `@lummi/contracts/buy-now`.
 *
 * As text: `volume:<slug>:<ml>`, `discovery_set:<key>` (a Discovery set, ADR 0044; the older
 * `discovery_set` and `discovery_set:5` still name the main and the 5 × 5 ml one), or
 * `builder_set:<slug>,<slug>,<slug>,<slug>,<slug>`
 * (five different fragrances, ADR 0009), or `builder_set:<key>:<slug>,…` for the picks of a
 * constructor set (2026-12-08; its own count, 2 to 10). Slugs are ASCII kebab case (ADR 0016), so
 * `:` and `,` never occur inside one.
 */
export type BuyNowItem =
  | { kind: 'volume'; slug: string; ml: 10 | 30 | 50 }
  | { kind: 'discovery_set'; key: string }
  | { kind: 'builder_set'; slugs: string[]; key?: string };

/** The longest `item` text: ten slugs of the 100 characters a slug may have, a set key and the separators. */
export const BUY_NOW_ITEM_MAX = 1100;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The item as the `item` text the checkout and the order take. */
export function buyNowParam(item: BuyNowItem): string {
  switch (item.kind) {
    case 'volume':
      return `volume:${item.slug}:${item.ml}`;
    case 'discovery_set':
      return `discovery_set:${item.key}`;
    case 'builder_set':
      return `builder_set:${item.key ? `${item.key}:` : ''}${item.slugs.join(',')}`;
  }
}

/** The item an `item` text names; null when it is not one (a builder needs 2 to 10 different slugs; the count the set wants is the server's to judge). */
export function parseBuyNowParam(text: string): BuyNowItem | null {
  if (text.length > BUY_NOW_ITEM_MAX) return null;
  if (text === 'discovery_set') return { kind: 'discovery_set', key: MAIN_SET_KEY };
  if (text === 'discovery_set:5') return { kind: 'discovery_set', key: FIVE_ML_SET_KEY };
  const [kind, ...rest] = text.split(':');
  if (kind === 'discovery_set' && rest.length === 1) {
    const key = rest[0]!;
    return SET_KEY.test(key) && key.length <= 40 ? { kind: 'discovery_set', key } : null;
  }
  if (kind === 'volume' && rest.length === 2) {
    const [slug, ml] = rest as [string, string];
    if (!SLUG.test(slug) || (ml !== '10' && ml !== '30' && ml !== '50')) return null;
    return { kind: 'volume', slug, ml: Number(ml) as 10 | 30 | 50 };
  }
  if (kind === 'builder_set' && (rest.length === 1 || rest.length === 2)) {
    const key = rest.length === 2 ? rest[0]! : undefined;
    if (key !== undefined && !(SET_KEY.test(key) && key.length <= 40)) return null;
    const slugs = rest[rest.length - 1]!.split(',');
    if (
      slugs.length < SET_MIN_SIZE ||
      slugs.length > SET_MAX_SIZE ||
      new Set(slugs).size !== slugs.length ||
      !slugs.every((s) => SLUG.test(s))
    )
      return null;
    return key === undefined ? { kind: 'builder_set', slugs } : { kind: 'builder_set', slugs, key };
  }
  return null;
}
