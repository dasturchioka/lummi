import { isSetComplete, SET_SIZE, SET_VIAL_ML } from '@lummi/contracts/constants';
import {
  and,
  asc,
  discoverySet,
  discoverySetItems,
  eq,
  fragrances,
  inArray,
  RESERVING_STATUSES,
  sql,
  volumes,
  type DbOrTx,
  type DiscoverySetRow,
} from '@lummi/db';
import { available, readLiquidStock } from '../catalog/catalog.service';

/**
 * What is held back of a Discovery set's own stock: the units on its lines (by `set_key`, ADR 0044)
 * of orders that are neither handed to BTS nor cancelled
 * (`RESERVING_STATUSES`, ADR 0010). Like `reservedLiquid` for the fragrances (ADR 0043), the one place that knows, so
 * "available" is on hand minus reserve.
 */
export async function reservedDiscovery(db: DbOrTx, key: string): Promise<number> {
  const statuses = sql.join(
    RESERVING_STATUSES.map((s) => sql`${s}`),
    sql`, `,
  );
  const { rows } = await db.execute<{ reserved: string | null }>(sql`
    select sum(ol.qty) as reserved
    from order_lines ol join orders o on o.id = ol.order_id
    where o.status in (${statuses}) and ol.kind = 'discovery_set' and ol.set_key = ${key}
      -- a line filled from the bottles' concentrate holds no box (a full-volume set)
      and ol.set_volume_ids is null`);
  return Number(rows[0]?.reserved ?? 0);
}

/** A Discovery set's row, hidden or not; null for a key no set has. */
export async function findDiscoverySet(
  db: DbOrTx,
  key: string,
  lock = false,
): Promise<DiscoverySetRow | null> {
  const q = db.select().from(discoverySet).where(eq(discoverySet.key, key));
  const [row] = await (lock ? q.for('update') : q);
  return row ?? null;
}

/** A Discovery set's row that must exist (a stored line's, or the main one the migrations insert). */
export async function readDiscoverySet(
  db: DbOrTx,
  key: string,
  lock = false,
): Promise<DiscoverySetRow> {
  const row = await findDiscoverySet(db, key, lock);
  if (!row) throw new Error(`discovery_set ${key} row missing`);
  return row;
}

/** Every Discovery set, hidden ones too, in the owner's order (ADR 0044). */
export async function listDiscoverySets(db: DbOrTx): Promise<DiscoverySetRow[]> {
  return db.select().from(discoverySet).orderBy(asc(discoverySet.position), asc(discoverySet.key));
}

/**
 * The Discovery sets that are boxes: the ones with a composition and assembled stock of their own,
 * which the stock page, the assembly and the Uzum sales work on. Neither a constructor set
 * (2026-12-08) nor a full-volume set has any.
 */
export async function listBoxSets(db: DbOrTx): Promise<DiscoverySetRow[]> {
  return (await listDiscoverySets(db)).filter((r) => !isConstructor(r) && !isFullVolumeSet(r));
}

/** The smallest vial that makes a fixed set a full-volume one. */
const FULL_VOLUME_ML = 30;

/**
 * TZ Etap 2 §2.2: a fixed set of full-size bottles has no boxes assembled ahead. It is on sale while
 * every one of its fragrances fills a bottle, and each order line takes those bottles from the
 * concentrate like a builder line (`order_lines.set_volume_ids`), each at its own density.
 */
export const isFullVolumeSet = (row: Pick<DiscoverySetRow, 'builderSize' | 'vialMl'>): boolean =>
  row.builderSize === null && row.vialMl >= FULL_VOLUME_ML;

/** The fragrances the full-volume sets among `keys` are filled from: checkout locks them first. */
export async function fullVolumeSetFragrances(
  db: DbOrTx,
  keys: readonly string[],
): Promise<number[]> {
  const out: number[] = [];
  for (const key of new Set(keys)) {
    const row = await findDiscoverySet(db, key);
    if (row && isFullVolumeSet(row)) out.push(...(await readComposition(db, key)).map((f) => f.id));
  }
  return out;
}

/**
 * Locks the rows of the given Discovery sets `FOR UPDATE` in ascending key, after the fragrances
 * (ADR 0043): the order every checkout, handover, Uzum sale and assembly takes them in, so none
 * waits on another. The rows as they are under the lock. The one place that takes it.
 */
export async function lockDiscoverySets(
  db: DbOrTx,
  keys: Iterable<string>,
): Promise<Map<string, DiscoverySetRow>> {
  const wanted = [...new Set(keys)].sort();
  const out = new Map<string, DiscoverySetRow>();
  for (const key of wanted) out.set(key, await readDiscoverySet(db, key, true));
  return out;
}

export interface SetFragranceRow {
  id: number;
  slug: string;
  name: string;
  brand: string;
  keyNotesRu: string[];
  keyNotesUz: string[];
  hidden: boolean;
}

/** A Discovery set's composition in the owner's order. */
export async function readComposition(db: DbOrTx, key: string): Promise<SetFragranceRow[]> {
  return db
    .select({
      id: fragrances.id,
      slug: fragrances.slug,
      name: fragrances.name,
      brand: fragrances.originalBrand,
      keyNotesRu: fragrances.keyNotesRu,
      keyNotesUz: fragrances.keyNotesUz,
      hidden: fragrances.hidden,
    })
    .from(discoverySetItems)
    .innerJoin(fragrances, eq(fragrances.id, discoverySetItems.fragranceId))
    .where(eq(discoverySetItems.setKey, key))
    .orderBy(asc(discoverySetItems.position));
}

/**
 * The Discovery set's available count: its own on hand minus its own reserve, never touching 10 ml
 * stock (ADR 0009). A composition short of its size (`isSetComplete`, ADR 0047) is not for sale.
 */
export function discoveryAvailable(
  row: DiscoverySetRow,
  reserved: number,
  composed: number,
): number {
  // a constructor set has no boxes of its own: what is available depends on the customer's picks
  if (isConstructor(row)) return 0;
  return isSetComplete(row.key, composed) ? available(row.onHand, reserved) : 0;
}

/** A constructor set (2026-12-08): the customer picks its fragrances, so it has no composition and no boxes. */
export const isConstructor = (row: Pick<DiscoverySetRow, 'builderSize'>): boolean =>
  row.builderSize !== null;

/** How many fragrances a builder pick holds: the constructor set's own count, five for the main set's builder. */
export const builderSizeOf = (
  row: Pick<DiscoverySetRow, 'builderSize'> | null | undefined,
): number => row?.builderSize ?? SET_SIZE;

export interface DiscoveryState {
  key: string;
  row: DiscoverySetRow;
  composition: SetFragranceRow[];
  reserved: number;
  /** Own on hand minus own reserve (a full-volume set: what its bottles allow); 0 while the composition is short of its size. A hidden set's boxes still count here (Uzum, the stock page); the shop refuses it on its own. */
  available: number;
}

/**
 * The one read of a Discovery set: row, composition, reserve and what is available. The shop,
 * the cart, the admin and (with `lock`) order creation all go through it, so "available" is
 * judged in one place.
 */
export async function loadDiscovery(
  db: DbOrTx,
  key: string,
  opts: { lock?: boolean } = {},
): Promise<DiscoveryState> {
  const row = await readDiscoverySet(db, key, opts.lock);
  return withState(db, row);
}

/** `loadDiscovery` for a row in hand. */
export async function withState(db: DbOrTx, row: DiscoverySetRow): Promise<DiscoveryState> {
  const [composition, reserved] = await Promise.all([
    readComposition(db, row.key),
    reservedDiscovery(db, row.key),
  ]);
  return {
    key: row.key,
    row,
    composition,
    reserved,
    available: isFullVolumeSet(row)
      ? await fullVolumeAvailable(db, row, composition)
      : discoveryAvailable(row, reserved, composition.length),
  };
}

/** As many full-volume sets as the scarcest of its bottles allows; 0 while short of its size. */
async function fullVolumeAvailable(
  db: DbOrTx,
  row: DiscoverySetRow,
  composition: readonly SetFragranceRow[],
): Promise<number> {
  if (!isSetComplete(row.key, composition.length)) return 0;
  const bottles = await tenMlOf(db, { ids: composition.map((f) => f.id) }, row.vialMl);
  return builderAvailable(bottles, composition.length);
}

export interface TenMl {
  fragranceId: number;
  volumeId: number;
  slug: string;
  name: string;
  brand: string;
  /** Hidden from the catalog: not for sale and not offered to the builder. */
  hidden: boolean;
  /** The 10 ml fills its free concentrate makes (ADR 0043); 0 for a hidden fragrance (not for sale). */
  available: number;
}

/**
 * The `ml` bottle (10 ml unless a constructor set of another vial size asks, 2026-12-08) of each
 * fragrance (by id or slug) with what is available now.
 */
export async function tenMlOf(
  db: DbOrTx,
  by: { ids: readonly number[] } | { slugs: readonly string[] } | { all: true },
  ml: number = SET_VIAL_ML,
): Promise<TenMl[]> {
  if (!('all' in by) && ('ids' in by ? by.ids : by.slugs).length === 0) return [];
  const q = db
    .select({
      fragranceId: fragrances.id,
      volumeId: volumes.id,
      slug: fragrances.slug,
      name: fragrances.name,
      brand: fragrances.originalBrand,
      hidden: fragrances.hidden,
    })
    .from(volumes)
    .innerJoin(fragrances, eq(fragrances.id, volumes.fragranceId))
    .where(
      and(
        eq(volumes.ml, ml),
        'all' in by
          ? undefined
          : 'ids' in by
            ? inArray(fragrances.id, [...by.ids])
            : inArray(fragrances.slug, [...by.slugs]),
      ),
    )
    .orderBy(asc(volumes.id));
  const rows = await q;
  const stock = await readLiquidStock(
    db,
    rows.map((r) => r.fragranceId),
  );
  return rows.map((r) => ({
    ...r,
    available: r.hidden ? 0 : stock.bottles(r.fragranceId, ml),
  }));
}

/** A builder set takes one 10 ml fill of each of its picks (`size`): as many sets as the scarcest allows. */
export const builderAvailable = (
  tenMl: readonly { available: number }[],
  size: number = SET_SIZE,
): number => (tenMl.length === size ? Math.min(...tenMl.map((t) => t.available)) : 0);

export type BuilderPick =
  | { ok: true; tenMl: TenMl[] }
  | { ok: false; reason: 'invalid' | 'not_found' }
  | { ok: false; reason: 'unavailable'; slugs: string[] };

/**
 * Judges a builder choice: exactly `size` different slugs (five for the main set's builder), all
 * existing and visible, each with a 10 ml available. The order of `tenMl` follows `slugs`. The API
 * checks this again on the request's own transaction; the body schema already refuses a repeat.
 */
export function judgeBuilderPick(
  slugs: readonly string[],
  found: readonly TenMl[],
  size: number = SET_SIZE,
): BuilderPick {
  if (slugs.length !== size || new Set(slugs).size !== size) {
    return { ok: false, reason: 'invalid' };
  }
  // a hidden fragrance answers like an unknown one: the builder never confirms it exists
  const bySlug = new Map(found.filter((f) => !f.hidden).map((f) => [f.slug, f]));
  const picked = slugs.map((s) => bySlug.get(s));
  if (picked.some((p) => p === undefined)) return { ok: false, reason: 'not_found' };
  const all = picked as TenMl[];
  const gone = all.filter((p) => p.available === 0).map((p) => p.slug);
  if (gone.length > 0) return { ok: false, reason: 'unavailable', slugs: gone };
  return { ok: true, tenMl: all };
}
