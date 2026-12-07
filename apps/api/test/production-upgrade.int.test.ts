import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateDb } from '@lummi/db';
import pg from 'pg';
import { describe, expect, it, inject } from 'vitest';

/**
 * The release rehearsal: the database as production holds it now (the last migration of the
 * released tag), filled with the kinds of rows a running shop has, then every migration after it.
 * Nothing may be lost, converted wrongly or refused. Move `PRODUCTION` to the new tag's last
 * migration after each release; until then it guards the deploy of the next one (CLAUDE.md:
 * migrations stay backward compatible for one release).
 */
const PRODUCTION = '0046_mcp_file_links'; // v1.0.9

const drizzleDir = fileURLToPath(new URL('../../../packages/db/drizzle', import.meta.url));
const COLUMNS = `slug, code, name, original_brand, type, season, time_of_day, longevity_ru,
  longevity_uz, sillage, description_ru, description_uz, when_to_wear_ru, when_to_wear_uz,
  key_notes_ru, key_notes_uz`;
const fragrance = (slug: string, code: string) =>
  `('${slug}', '${code}', '${slug}', 'Maison', 'unisex', 'all_year', 'evening', 'до 24 часов',
    '24 soatgacha', 'strong', 'Тёплый', 'Iliq', 'Вечером', 'Kechqurun',
    ARRAY['a','b','c'], ARRAY['a','b','c'])`;

async function productionDb() {
  const adminUrl = inject('pgAdminUrl');
  const dbName = `upgrade_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const url = new URL(adminUrl);
  url.pathname = `/${dbName}`;
  const before = mkdtempSync(join(tmpdir(), 'lummi-drizzle-prod-'));
  cpSync(drizzleDir, before, { recursive: true });
  const journalPath = join(before, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
    entries: { idx: number; tag: string }[];
  };
  const cut = journal.entries.findIndex((e) => e.tag === PRODUCTION);
  expect(cut).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, cut + 1);
  writeFileSync(journalPath, JSON.stringify(journal));
  await migrateDb(url.toString(), before);
  return { url: url.toString(), pool: new pg.Pool({ connectionString: url.toString(), max: 1 }) };
}

describe('upgrading the production database to this release', () => {
  it('keeps every row, converts the stock to grams, and takes the new sets and descriptions', async () => {
    const { url, pool } = await productionDb();
    try {
      // what a running shop holds
      await pool.query(
        `INSERT INTO settings (key, value) VALUES ('cost.liquid.oilDensity', '1'),
           ('cost.liquid.ethanolDensity', '0.789'), ('cost.liquid.oilPercent', '26.1'),
           ('cost.liquid.ethanolPercent', '73.9'), ('stock.lowOilMl', '500'),
           ('mcp.refreshTokenTtlDays', '14')`,
      );
      const f = await pool.query<{ id: string }>(
        `INSERT INTO fragrances (${COLUMNS}) VALUES ${fragrance('nuit', '901')}, ${fragrance('rain', '902')} RETURNING id`,
      );
      const [nuit] = f.rows.map((r) => Number(r.id));
      await pool.query(`UPDATE fragrances SET concentrate_ul = 250000 WHERE id = $1`, [nuit]);
      // the shop already has its spirit and flacons (the seed's rows): the owner's counts
      const eth = await pool.query<{ id: string }>(
        `UPDATE consumables SET on_hand = 5000, low_threshold = 1000 WHERE use = 'ethanol' RETURNING id`,
      );
      expect(eth.rows).toHaveLength(1);
      const ethId = Number(eth.rows[0]!.id);
      await pool.query(`UPDATE consumables SET on_hand = 20 WHERE use = 'flacon' AND ml = 10`);
      await pool.query(
        `INSERT INTO stock_moves (fragrance_id, kind, concentrate_ul, consumables, details, actor_type)
         VALUES ($1, 'mixing', 250000, $2::jsonb, '{}', 'system')`,
        [nuit, JSON.stringify({ [ethId]: -700 })],
      );
      await pool.query(
        `INSERT INTO discovery_set (key, vial_ml, name_ru, name_uz, price, position)
         VALUES ('set-3', 10, 'Вечерний', 'Kechki', 350000, 2)`,
      );
      const setsBefore = (await pool.query(`SELECT key FROM discovery_set ORDER BY key`)).rows;

      await migrateDb(url); // every migration after the released one

      // nothing lost
      expect((await pool.query(`SELECT key FROM discovery_set ORDER BY key`)).rows).toEqual(
        setsBefore,
      );
      expect((await pool.query(`SELECT count(*)::int AS n FROM fragrances`)).rows[0].n).toBe(2);
      expect(
        (await pool.query(`SELECT value FROM settings WHERE key = 'mcp.refreshTokenTtlDays'`))
          .rows[0].value,
      ).toBe(14);
      // the ethanol is kept in grams at 0.807 g/ml: 5 l -> 4 035 g, threshold 1 l -> 807 g
      const e = (
        await pool.query(`SELECT unit, on_hand, low_threshold FROM consumables WHERE id = $1`, [
          ethId,
        ])
      ).rows[0];
      expect(e).toEqual({ unit: 'g', on_hand: 4035, low_threshold: 807 });
      const mv = (
        await pool.query(`SELECT consumables ->> $1 AS g FROM stock_moves WHERE consumables ? $1`, [
          String(ethId),
        ])
      ).rows[0];
      expect(Number(mv.g)).toBe(-565); // -700 ml × 0.807
      // the flacons stay pieces
      expect(
        (await pool.query(`SELECT unit, on_hand FROM consumables WHERE use = 'flacon' AND ml = 10`))
          .rows[0],
      ).toEqual({ unit: 'pcs', on_hand: 20 });
      // the oil's old settings are gone, the old low threshold became grams, the shares are 30 / 70
      const keys = (await pool.query(`SELECT key, value FROM settings`)).rows as {
        key: string;
        value: unknown;
      }[];
      const has = (k: string) => keys.find((r) => r.key === k)?.value;
      expect(has('cost.liquid.oilDensity')).toBeUndefined();
      expect(has('stock.lowOilMl')).toBeUndefined();
      expect(has('stock.lowOilGrams')).toBe(500);
      expect([has('cost.liquid.oilPercent'), has('cost.liquid.ethanolPercent')]).toEqual([30, 70]);
      // every count is flagged to be weighed again on the transition day, an empty one is not
      const flagged = (
        await pool.query(`SELECT slug, needs_weighing FROM fragrances ORDER BY slug`)
      ).rows;
      expect(flagged).toEqual([
        { slug: 'nuit', needs_weighing: true },
        { slug: 'rain', needs_weighing: false },
      ]);
      // the old sets read no description; 30 ml vials are allowed now, 20 ml are not
      const d = (await pool.query(`SELECT description_ru, description_uz FROM discovery_set`)).rows;
      expect(d.every((r) => r.description_ru === null && r.description_uz === null)).toBe(true);
      await pool.query(
        `INSERT INTO discovery_set (key, vial_ml, name_ru, name_uz, price, position)
         VALUES ('set-4', 30, 'His & Hers', 'His & Hers', 199000, 3)`,
      );
      await expect(
        pool.query(
          `INSERT INTO discovery_set (key, vial_ml, name_ru, name_uz, price, position)
           VALUES ('set-5', 20, 'X', 'X', 1, 4)`,
        ),
      ).rejects.toThrow(/discovery_set_vial_ml_check/);
      // running the migrations again changes nothing
      await migrateDb(url);
    } finally {
      await pool.end();
    }
  });
});
