import { and, consumables, eq, fragrances, isNull, type ConsumableRow } from '@lummi/db';
import type { TestApp } from './test-app';

/*
 * Stock in liquid (ADR 0043) for tests: a fragrance's ready concentrate, the bottles it fills, the
 * seeded consumables. Fills are worked out at the cost settings' defaults (filling loss 3 %).
 */

/**
 * One bottle's fill in mg at the default density (853 mg/ml) and filling loss (3 %): ml × 1.03 ×
 * 853, half up (ADR 0046).
 */
export const DENSITY = 853;
export const FILL_MG = { 5: 4_393, 10: 8_786, 30: 26_358, 50: 43_930 } as const;
export type FillMl = keyof typeof FILL_MG;

/** The fragrance's id by slug. */
export async function fragranceIdOf(t: TestApp, slug: string): Promise<number> {
  const [f] = await t.db
    .select({ id: fragrances.id })
    .from(fragrances)
    .where(eq(fragrances.slug, slug));
  if (!f) throw new Error(`no fragrance ${slug}`);
  return f.id;
}

/** Sets a fragrance's ready concentrate, in mg (by slug or id); the previous release's µl column follows. */
export async function setConcentrateMg(
  t: TestApp,
  fragrance: string | number,
  mg: number,
): Promise<void> {
  const id = typeof fragrance === 'number' ? fragrance : await fragranceIdOf(t, fragrance);
  await t.db
    .update(fragrances)
    .set({ concentrateMg: mg, concentrateUl: Math.round((mg * 1000) / DENSITY) })
    .where(eq(fragrances.id, id));
}

/** Sets a fragrance's ready concentrate to `ml` of finished perfume at the default density. */
export async function setConcentrateMl(
  t: TestApp,
  fragrance: string | number,
  ml: number,
): Promise<void> {
  await setConcentrateMg(t, fragrance, Math.round(ml * DENSITY));
}

/**
 * Leaves the fragrance exactly `bottles` fills of `ml` of concentrate: the new model's «on hand =
 * N» for one volume. Its other volumes then share that liquid (a 50 ml fill makes four 10 ml).
 */
export async function stockBottles(
  t: TestApp,
  fragrance: string | number,
  ml: FillMl,
  bottles: number,
): Promise<void> {
  await setConcentrateMg(t, fragrance, bottles * FILL_MG[ml]);
}

/** The fragrance's ready concentrate, mg. */
export async function concentrateMg(t: TestApp, fragrance: string | number): Promise<number> {
  const id = typeof fragrance === 'number' ? fragrance : await fragranceIdOf(t, fragrance);
  const [f] = await t.db
    .select({ mg: fragrances.concentrateMg })
    .from(fragrances)
    .where(eq(fragrances.id, id));
  return f!.mg;
}

/** The active consumable with this use (and ml): the seeded flacons, boxes and ethanol. */
export async function consumable(
  t: TestApp,
  use: 'flacon' | 'box' | 'ethanol',
  ml: number | null = null,
): Promise<ConsumableRow> {
  const [row] = await t.db
    .select()
    .from(consumables)
    .where(
      and(
        eq(consumables.use, use),
        ml === null ? isNull(consumables.ml) : eq(consumables.ml, ml),
        eq(consumables.archived, false),
      ),
    );
  if (!row) throw new Error(`no ${use} ${ml ?? ''}`);
  return row;
}

export async function setConsumable(t: TestApp, id: number, onHand: number): Promise<void> {
  await t.db.update(consumables).set({ onHand }).where(eq(consumables.id, id));
}
