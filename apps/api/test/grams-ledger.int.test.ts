import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DENSITY_DEFAULTS, migrateDb, resyncConcentrate } from '@lummi/db';
import pg from 'pg';
import { describe, expect, inject, it } from 'vitest';

/**
 * ADR 0046, migration 0047 and the resync the deploy runs after it: the ready concentrate becomes
 * milligrams, every non-zero count is flagged for weighing, the history adds up, and a rollback's
 * stray µl writes come back in line.
 */
const drizzleDir = fileURLToPath(new URL('../../../packages/db/drizzle', import.meta.url));
const LAST_BEFORE = '0046_mcp_file_links';

const fragrance = (slug: string, code: string) =>
  `('${slug}', '${code}', '${slug}', 'Maison', 'unisex', 'all_year', 'evening', 'до 24 часов',
    '24 soatgacha', 'strong', 'Тёплый', 'Iliq', 'Вечером', 'Kechqurun',
    ARRAY['a','b','c'], ARRAY['a','b','c'])`;
const COLUMNS = `slug, code, name, original_brand, type, season, time_of_day, longevity_ru,
  longevity_uz, sillage, description_ru, description_uz, when_to_wear_ru, when_to_wear_uz,
  key_notes_ru, key_notes_uz`;

async function freshDb() {
  const adminUrl = inject('pgAdminUrl');
  const dbName = `ledger_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const url = new URL(adminUrl);
  url.pathname = `/${dbName}`;
  const before = mkdtempSync(join(tmpdir(), 'lummi-drizzle-'));
  cpSync(drizzleDir, before, { recursive: true });
  const journalPath = join(before, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
    entries: { idx: number; tag: string }[];
  };
  const cut = journal.entries.findIndex((e) => e.tag === LAST_BEFORE);
  expect(cut).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, cut + 1);
  writeFileSync(journalPath, JSON.stringify(journal));
  await migrateDb(url.toString(), before);
  return { url: url.toString(), pool: new pg.Pool({ connectionString: url.toString(), max: 1 }) };
}

describe('migration 0047: the concentrate in milligrams', () => {
  it('converts at the settings of now, flags every count, keeps the history summing to the balance and sets the spirit to 0.807', async () => {
    const { url, pool } = await freshDb();
    try {
      await pool.query(
        `INSERT INTO settings (key, value) VALUES ('cost.liquid.oilDensity', '1'),
           ('cost.liquid.ethanolDensity', '0.789'), ('cost.liquid.oilPercent', '30'),
           ('cost.liquid.ethanolPercent', '70')`,
      );
      const { rows } = await pool.query<{ id: string }>(
        `INSERT INTO fragrances (${COLUMNS}) VALUES ${fragrance('nuit', '901')}, ${fragrance('empty', '902')} RETURNING id`,
      );
      const [nuit, empty] = rows.map((r) => Number(r.id));
      // 100 ml in µl, and a history that does not quite add up (a count of 100 from a move of 60)
      await pool.query(`UPDATE fragrances SET concentrate_ul = 100000 WHERE id = $1`, [nuit]);
      await pool.query(
        `INSERT INTO stock_moves (fragrance_id, kind, concentrate_ul, details, actor_type)
         VALUES ($1, 'correction', 60000, '{}', 'system')`,
        [nuit],
      );

      await migrateDb(url);

      // factor = 0.3 × 1 + 0.7 × 0.789 = 0.8523 mg per µl → 100 000 µl = 85 230 mg
      const f = await pool.query<{ id: string; mg: string; nw: boolean; d: number; s: string }>(
        `SELECT id, concentrate_mg AS mg, needs_weighing AS nw, density_mg_per_ml AS d,
                density_source AS s FROM fragrances ORDER BY id`,
      );
      expect(f.rows.map((r) => [Number(r.id), Number(r.mg), r.nw, r.d, r.s])).toEqual([
        [nuit, 85_230, true, 853, 'estimate'],
        [empty, 0, false, 853, 'estimate'],
      ]);
      // the history adds up: the converted move and the residue make the balance
      const m = await pool.query<{ sum: string; kind: string }>(
        `SELECT sum(concentrate_mg) AS sum, count(*)::text AS kind FROM stock_moves WHERE fragrance_id = $1`,
        [nuit],
      );
      expect(Number(m.rows[0]!.sum)).toBe(85_230);
      expect(m.rows[0]!.kind).toBe('2');
      const eth = await pool.query<{ value: number }>(
        `SELECT value FROM settings WHERE key = 'cost.liquid.ethanolDensity'`,
      );
      expect(Number(eth.rows[0]!.value)).toBe(0.807);
    } finally {
      await pool.end();
    }
  });

  it('refuses to run on a density setting that is zero', async () => {
    const { url, pool } = await freshDb();
    try {
      await pool.query(`INSERT INTO settings (key, value) VALUES ('cost.liquid.oilDensity', '0')`);
      await expect(migrateDb(url)).rejects.toThrow();
    } finally {
      await pool.end();
    }
  });
});

describe('the resync after a deploy or a rollback', () => {
  it('follows µl written by the old release, fills its moves, sets the TZ densities on estimates only, and mirrors µl', async () => {
    const { url, pool } = await freshDb();
    try {
      await pool.query(
        `INSERT INTO fragrances (${COLUMNS}) VALUES ${fragrance('a', '001')}, ${fragrance('b', '002')}, ${fragrance('c', '003')}`,
      );
      await migrateDb(url);
      await pool.query(`UPDATE fragrances SET concentrate_mg = 85300, concentrate_ul = 100000`);
      // 002's density was measured by staff (the API keeps its µl mirror in step): the table never
      // overwrites it
      await pool.query(
        `UPDATE fragrances SET density_source = 'measured', density_mg_per_ml = 900,
           concentrate_ul = round(85300 * 1000 / 900.0) WHERE code = '002'`,
      );
      // a rollback: the old release counted 001 at 120 ml (µl only) and wrote a move with µl only
      await pool.query(`UPDATE fragrances SET concentrate_ul = 120000 WHERE code = '001'`);
      await pool.query(
        `INSERT INTO stock_moves (fragrance_id, kind, concentrate_ul, details, actor_type)
         SELECT id, 'correction', 20000, '{}', 'system' FROM fragrances WHERE code = '001'`,
      );

      const done = await resyncConcentrate(url);
      expect(done).toMatchObject({ followedUl: 1, movesFilled: 1 });

      const f = await pool.query<{ code: string; mg: string; ul: string; d: number }>(
        `SELECT code, concentrate_mg AS mg, concentrate_ul AS ul, density_mg_per_ml AS d
         FROM fragrances ORDER BY code`,
      );
      // 001: 120 000 µl at the density it had (853) = 102 360 mg; then its table density 859;
      // 002 stays measured at 900; 003 is an estimate and takes its table density
      expect(f.rows.map((r) => [r.code, Number(r.mg), r.d])).toEqual([
        ['001', 102_360, DENSITY_DEFAULTS['001']],
        ['002', 85_300, 900],
        ['003', 85_300, DENSITY_DEFAULTS['003']],
      ]);
      // the mirror follows the density: mg ÷ density in µl
      expect(f.rows.map((r) => Number(r.ul))).toEqual([
        Math.round((102_360 * 1000) / 859),
        Math.round((85_300 * 1000) / 900),
        Math.round((85_300 * 1000) / DENSITY_DEFAULTS['003']!),
      ]);
      const mv = await pool.query<{ mg: string }>(
        `SELECT concentrate_mg AS mg FROM stock_moves WHERE concentrate_ul = 20000`,
      );
      expect(Number(mv.rows[0]!.mg)).toBe(17_060);

      // a second run finds nothing to do
      expect(await resyncConcentrate(url)).toEqual({ followedUl: 0, densities: 0, movesFilled: 0 });
    } finally {
      await pool.end();
    }
  });
});

describe('the first resync after the backfill', () => {
  it('leaves the grams the migration converted exactly as they are (it is no rollback)', async () => {
    const { url, pool } = await freshDb();
    try {
      // production's temporary settings: factor 0.261 × 0.98 + 0.739 × 0.789 = 0.838851 mg per µl
      await pool.query(
        `INSERT INTO settings (key, value) VALUES ('cost.liquid.oilDensity', '0.98'),
           ('cost.liquid.ethanolDensity', '0.789'), ('cost.liquid.oilPercent', '26.1'),
           ('cost.liquid.ethanolPercent', '73.9')`,
      );
      await pool.query(`INSERT INTO fragrances (${COLUMNS}) VALUES ${fragrance('nuit', '901')}`);
      await pool.query(`UPDATE fragrances SET concentrate_ul = 100000 WHERE code = '901'`);

      await migrateDb(url);
      const grams = async () =>
        Number(
          (await pool.query<{ mg: string }>(`SELECT concentrate_mg AS mg FROM fragrances`)).rows[0]!
            .mg,
        );
      // the backfill: 100 000 µl × 0.8389 = 83 885 mg (0.838851 mg per µl)
      expect(await grams()).toBe(83_885);

      const done = await resyncConcentrate(url);

      expect(await grams()).toBe(83_885);
      expect(done.followedUl).toBe(0);
    } finally {
      await pool.end();
    }
  });
});

describe('migration 0048: the spirit in grams', () => {
  it('turns the balance, the threshold and the history deltas from ml into grams at 0.807 and leaves pieces alone', async () => {
    const { url, pool } = await freshDb();
    try {
      // migration 0043 already seeded the items: set the spirit and one flacon to known counts
      await pool.query(
        `UPDATE consumables SET on_hand = 1000, low_threshold = 500 WHERE use = 'ethanol'`,
      );
      await pool.query(
        `UPDATE consumables SET on_hand = 20, low_threshold = 5 WHERE use = 'flacon' AND ml = 10`,
      );
      const { rows } = await pool.query<{ id: string }>(
        `SELECT id FROM consumables WHERE (use = 'ethanol') OR (use = 'flacon' AND ml = 10) ORDER BY id`,
      );
      const [flacon, spirit] = rows.map((r) => Number(r.id));
      // a mixing took 70 ml of spirit and 3 flacons were used, in one history line each
      await pool.query(
        `INSERT INTO stock_moves (kind, consumables, details, actor_type)
         VALUES ('mixing', $1::jsonb, '{}', 'system'), ('correction', $2::jsonb, '{}', 'system')`,
        [JSON.stringify({ [spirit!]: -70 }), JSON.stringify({ [flacon!]: -3 })],
      );
      // a sale that found the spirit 100 ml short and a flacon 2 short: the short is recorded on the move
      await pool.query(
        `INSERT INTO stock_moves (kind, consumables, details, actor_type)
         VALUES ('sale', $1::jsonb, $2::jsonb, 'system')`,
        [
          JSON.stringify({ [flacon!]: -1 }),
          JSON.stringify({ short: { consumables: { [spirit!]: 100, [flacon!]: 2 } } }),
        ],
      );

      await migrateDb(url);

      // 1 000 ml × 0.807 = 807 g; 500 ml → 404 g (403.5 rounds up); −70 ml → −56 g (56.49)
      const c = await pool.query<{ use: string; unit: string; on_hand: number; low: number }>(
        `SELECT use, unit, on_hand, low_threshold AS low FROM consumables
         WHERE use = 'ethanol' OR (use = 'flacon' AND ml = 10) ORDER BY id`,
      );
      expect(c.rows).toEqual([
        { use: 'flacon', unit: 'pcs', on_hand: 20, low: 5 },
        { use: 'ethanol', unit: 'g', on_hand: 807, low: 404 },
      ]);
      const m = await pool.query<{ kind: string; consumables: Record<string, number> }>(
        `SELECT kind, consumables FROM stock_moves WHERE kind <> 'sale' ORDER BY id`,
      );
      expect(m.rows).toEqual([
        { kind: 'mixing', consumables: { [spirit!]: -56 } },
        { kind: 'correction', consumables: { [flacon!]: -3 } },
      ]);
      // the short too: 100 ml of spirit → 81 g (80.7), the flacons stay 2
      const h = await pool.query<{ details: { short: { consumables: Record<string, number> } } }>(
        `SELECT details FROM stock_moves WHERE kind = 'sale'`,
      );
      expect(h.rows[0]!.details.short.consumables).toEqual({ [spirit!]: 81, [flacon!]: 2 });
    } finally {
      await pool.end();
    }
  });
});

describe('migration 0049: the settings by weight', () => {
  it('puts the shares at 30 / 70 by weight, drops the oil density and the ml threshold, leaves the rest', async () => {
    const { url, pool } = await freshDb();
    try {
      // the temporary settings of 2026-12-03 and an owner's oil threshold in ml
      await pool.query(
        `INSERT INTO settings (key, value) VALUES ('cost.liquid.oilPercent', '26.1'),
           ('cost.liquid.ethanolPercent', '73.9'), ('cost.liquid.oilDensity', '0.98'),
           ('stock.lowOilMl', '500'), ('cost.liquid.fillingLossPercent', '4')`,
      );

      await migrateDb(url);

      const { rows } = await pool.query<{ key: string; value: unknown }>(
        `SELECT key, value FROM settings WHERE key LIKE 'cost.liquid.%' OR key LIKE 'stock.lowOil%'
         ORDER BY key`,
      );
      expect(rows.map((r) => [r.key, Number(r.value)])).toEqual([
        ['cost.liquid.ethanolDensity', 0.807], // set by 0047
        ['cost.liquid.ethanolPercent', 70],
        ['cost.liquid.fillingLossPercent', 4], // not touched
        ['cost.liquid.oilPercent', 30],
        ['stock.lowOilGrams', 490], // the owner's 500 ml at the oil density 0.98 he had set
      ]);
    } finally {
      await pool.end();
    }
  });
});
