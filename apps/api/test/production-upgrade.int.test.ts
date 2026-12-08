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
const PRODUCTION = '0058_points_lot_notices'; // v1.0.17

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
  it('keeps every row and takes the set descriptions and 30 ml vials', async () => {
    const { url, pool } = await productionDb();
    try {
      // what a running shop holds
      await pool.query(
        `INSERT INTO fragrances (${COLUMNS}) VALUES ${fragrance('nuit', '901')}, ${fragrance('rain', '902')}`,
      );
      await pool.query(`UPDATE fragrances SET concentrate_mg = 250000 WHERE slug = 'nuit'`);
      await pool.query(`UPDATE consumables SET on_hand = 4035 WHERE use = 'ethanol'`);
      await pool.query(
        `INSERT INTO discovery_set (key, vial_ml, name_ru, name_uz, price, position)
         VALUES ('set-3', 10, 'Вечерний', 'Kechki', 350000, 2)`,
      );
      const setsBefore = (
        await pool.query(`SELECT key, vial_ml, price FROM discovery_set ORDER BY key`)
      ).rows;

      await migrateDb(url); // every migration after the released one

      // nothing lost
      expect(
        (await pool.query(`SELECT key, vial_ml, price FROM discovery_set ORDER BY key`)).rows,
      ).toEqual(setsBefore);
      expect((await pool.query(`SELECT count(*)::int AS n FROM fragrances`)).rows[0].n).toBe(2);
      expect(
        (await pool.query(`SELECT concentrate_mg FROM fragrances WHERE slug = 'nuit'`)).rows[0]
          .concentrate_mg,
      ).toBe('250000');
      expect(
        (await pool.query(`SELECT unit, on_hand FROM consumables WHERE use = 'ethanol'`)).rows[0],
      ).toEqual({ unit: 'g', on_hand: 4035 });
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
