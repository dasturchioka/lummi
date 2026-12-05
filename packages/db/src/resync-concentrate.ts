import { DENSITY_DEFAULTS } from './density-defaults';
import { createDb } from './client';
import { sql } from 'drizzle-orm';

/*
 * Brings the gram ledger and the previous release's µl column back in line (ADR 0046). Run by the
 * deploy after the new API is healthy, every time:
 *
 *  1. A rollback to the release before the ledger left the old API writing only `concentrate_ul`,
 *     so a fragrance whose µl no longer matches its mg (at its density) was changed meanwhile:
 *     its mg follows the µl. Moves written then carry µl only: their mg is filled in.
 *  2. The TZ's density table is applied where the density is still an estimate (never over a
 *     measured one), by the fragrance's code.
 *  3. µl is rewritten from mg at the (new) density, so a rollback finds the ml the panel shows.
 *
 * Safe to run any number of times: with nothing drifted it only repeats step 3.
 */
export async function resyncConcentrate(connectionString: string): Promise<{
  followedUl: number;
  densities: number;
  movesFilled: number;
}> {
  const { db, pool } = createDb(connectionString, 1);
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`lock table fragrances in share row exclusive mode`);
      const drift = await tx.execute(sql`
        update fragrances
        set concentrate_mg = round(concentrate_ul::numeric * density_mg_per_ml / 1000)::bigint
        where concentrate_ul <> round(concentrate_mg::numeric * 1000 / density_mg_per_ml)::bigint`);
      const moves = await tx.execute(sql`
        update stock_moves m
        set concentrate_mg = round(m.concentrate_ul::numeric * f.density_mg_per_ml / 1000)::bigint
        from fragrances f
        where m.fragrance_id = f.id and m.concentrate_ul <> 0 and m.concentrate_mg = 0`);
      let densities = 0;
      for (const [code, mgPerMl] of Object.entries(DENSITY_DEFAULTS)) {
        const r = await tx.execute(sql`
          update fragrances set density_mg_per_ml = ${mgPerMl}
          where code = ${code} and density_source = 'estimate' and density_mg_per_ml <> ${mgPerMl}`);
        densities += r.rowCount ?? 0;
      }
      await tx.execute(sql`
        update fragrances
        set concentrate_ul = round(concentrate_mg::numeric * 1000 / density_mg_per_ml)::bigint
        where concentrate_ul <> round(concentrate_mg::numeric * 1000 / density_mg_per_ml)::bigint`);
      return {
        followedUl: drift.rowCount ?? 0,
        densities,
        movesFilled: moves.rowCount ?? 0,
      };
    });
  } finally {
    await pool.end();
  }
}
