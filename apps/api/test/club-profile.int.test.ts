import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  certificates,
  certificateCodes,
  customers,
  eq,
  pointsEntries,
  pointsLots,
  settings,
  sql,
} from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { certificateEnd } from '../src/club/certificates';
import { shopper } from './harness/orders';
import { createTestApp, type TestApp } from './harness/test-app';

/** Profile «LUMMI Club» (GET /me/club): the ledger as the customer reads it. */
const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/bts/bts-points.snapshot.json'), 'utf8'),
) as Snapshot;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  t.edges.clock.set(new Date('2026-12-08T10:00:00Z'));
  await t.reset();
  await t.seedCatalog();
  await importBtsPoints(t.db, snapshot);
});

const DAY = 86_400_000;
const inDays = (n: number) => new Date(t.edges.clock.now().getTime() + n * DAY);
const on = (key: string, value: unknown) =>
  t.db
    .insert(settings)
    .values({ key, value, updatedAt: new Date('2026-12-01T00:00:00Z') })
    .onConflictDoUpdate({ target: settings.key, set: { value } });

async function me() {
  const c = await shopper(t, { id: 401, first_name: 'Ali', language_code: 'ru' }, '998903334455');
  const who = await c.me.get();
  if (who.status !== 200) throw new Error('me');
  return { c, id: who.body.id };
}
async function club(c: Awaited<ReturnType<typeof me>>['c']) {
  const res = await c.me.club();
  if (res.status !== 200) throw new Error(`club ${res.status}`);
  return res.body;
}

describe('GET /me/club', () => {
  it('says the Club is off and shows nothing of it', async () => {
    const { c } = await me();
    expect(await club(c)).toMatchObject({
      enabled: false,
      tier: null,
      history: [],
      certificate: null,
    });
  });

  it('shows the balance, what is on its way, what ends soon, and the history', async () => {
    await on('club.enabled', true);
    const { c, id } = await me(); // registered with the Club on: the welcome lot
    const [soon] = await t.db
      .insert(pointsLots)
      .values({
        customerId: id,
        kind: 'manual',
        amount: 10_000,
        remaining: 10_000,
        availableAt: inDays(-1),
        expiresAt: inDays(10),
      })
      .returning();
    await t.db.insert(pointsEntries).values({
      customerId: id,
      kind: 'earn',
      delta: 10_000,
      lotId: soon!.id,
      reason: 'manual',
      actorType: 'system',
    });
    await t.db.insert(pointsLots).values({
      customerId: id,
      kind: 'manual',
      amount: 7_000,
      remaining: 7_000,
      availableAt: inDays(5),
      expiresAt: inDays(125),
    });
    const out = await club(c);
    expect(out.enabled).toBe(true);
    expect(out.balance).toMatchObject({
      usable: 15_000, // 5 000 welcome + 10 000
      welcome: 5_000,
      pending: 7_000,
      pendingOn: '2026-12-13',
      endingSoon: { amount: 10_000, lastDay: '2026-12-18' },
    });
    expect(out.history.map((h) => [h.kind, h.delta])).toEqual([
      ['earn', 10_000],
      ['earn', 5_000],
    ]);
    expect(out.next).toMatchObject({ key: 'club', remaining: 0 });
  });

  it('shows the tier held, what is left to the next, and a warned fall', async () => {
    await on('club.enabled', true);
    const { c, id } = await me();
    await t.db
      .update(customers)
      .set({ clubTier: 'club', clubTierSince: inDays(-40), clubTierDowngradeNoticeAt: inDays(-1) })
      .where(eq(customers.id, id));
    const out = await club(c);
    expect(out.tier).toMatchObject({ key: 'club', percent: 5 });
    expect(out.next).toMatchObject({
      key: 'gold',
      percent: 7,
      minSpend: 500_000,
      remaining: 500_000,
    });
    expect(out.downgradeOn).toBe('2026-12-21');
  });

  it('shows only a certificate that is still usable', async () => {
    await on('club.enabled', true);
    const { c, id } = await me();
    const [code] = await t.db
      .insert(certificateCodes)
      .values({ code: 'LUMMI50', amount: 50_000, validDays: 30, activationLimit: 5 })
      .returning();
    await t.db.insert(certificates).values({
      customerId: id,
      source: 'uzum_code',
      codeId: code!.id,
      amount: 50_000,
      issuedAt: t.edges.clock.now(),
      expiresAt: certificateEnd(t.edges.clock.now(), 30),
    });
    expect((await club(c)).certificate).toEqual({
      amount: 50_000,
      lastDay: '2027-01-07',
      daysLeft: 30,
    });
    t.edges.clock.advance(31 * DAY);
    const again = (await t.signIn({ id: 401, first_name: 'Ali', language_code: 'ru' })).client;
    expect((await club(again)).certificate).toBeNull();
  });
});

describe('GET /me/club: a lot ending with microseconds', () => {
  it('counts the soonest lot in what ends soon (the database keeps more than a Date does)', async () => {
    await on('club.enabled', true);
    t.edges.clock.set(new Date('2026-12-08T10:00:00Z'));
    const { c, id } = await me();
    await t.db.execute(sql`
      insert into points_lots (customer_id, kind, amount, remaining, available_at, expires_at)
      values (${id}, 'manual', 12000, 12000, '2026-12-01 00:00:00+00', '2026-12-13 10:00:00.123456+00')`);
    expect((await club(c)).balance.endingSoon).toMatchObject({ amount: 12_000 });
  });
});
