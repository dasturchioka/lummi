import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  asc,
  certificateCodes,
  certificates,
  customers,
  eq,
  marketingMessages,
  outbox,
  pointsLots,
  settings,
} from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { WorkerRuntime } from '../src/worker/runtime';
import { shopper } from './harness/orders';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/** The Club's own bot messages (TZ Etap 2 §2.2–2.3): certificate reminders, points arrived, points ending. */
const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/bts/bts-points.snapshot.json'), 'utf8'),
) as Snapshot;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** 10:00 Tashkent, the default reminder hour. */
const AT_HOUR = new Date('2026-12-10T05:00:00Z');
beforeEach(async () => {
  t.edges.clock.set(AT_HOUR);
  await t.reset();
  await t.seedCatalog();
  await importBtsPoints(t.db, snapshot);
  await t.db
    .insert(settings)
    .values({ key: 'club.enabled', value: true, updatedAt: new Date('2026-12-01T00:00:00Z') })
    .onConflictDoUpdate({ target: settings.key, set: { value: true } });
});

const tick = () => t.app.get(WorkerRuntime).tick();
const sent = async (re: RegExp) =>
  (await t.db.select().from(outbox).orderBy(asc(outbox.id))).filter((r) => re.test(r.text));

let next = 400;
async function customer() {
  const user: TestUser = { id: next++, first_name: 'C', language_code: 'ru' };
  const c = await shopper(t, user, `99890333${String(next).padStart(4, '0')}`);
  const me = await c.me.get();
  if (me.status !== 200) throw new Error('me');
  return { id: me.body.id, telegramId: user.id };
}
const lot = (
  customerId: number,
  o: { kind?: 'purchase' | 'manual'; amount: number; at: string; ends: string },
) =>
  t.db.insert(pointsLots).values({
    customerId,
    kind: o.kind ?? 'purchase',
    amount: o.amount,
    remaining: o.amount,
    availableAt: new Date(o.at),
    expiresAt: new Date(o.ends),
  });

const certificate = async (customerId: number, lastDay: 'dec17') => {
  const [code] = await t.db
    .insert(certificateCodes)
    .values({ code: 'LUMMI50', amount: 50_000, validDays: 30, activationLimit: 5 })
    .returning();
  // ends at 00:00 Tashkent after the last day (the 17th)
  await t.db.insert(certificates).values({
    customerId,
    source: 'uzum_code',
    codeId: code!.id,
    amount: 50_000,
    issuedAt: new Date('2026-12-01T00:00:00Z'),
    expiresAt: new Date(lastDay === 'dec17' ? '2026-12-17T19:00:00Z' : ''),
  });
};

describe('points ending', () => {
  const ending = (id: number) =>
    lot(id, {
      kind: 'manual',
      amount: 4_000,
      at: '2026-12-01T00:00:00Z',
      ends: '2026-12-14T12:00:00Z',
    });

  it('waits for the reminder hour, and says nothing while the Club is off', async () => {
    const { id } = await customer();
    await ending(id);
    t.edges.clock.set(new Date('2026-12-10T22:00:00Z'));
    await tick();
    expect(await sent(/сгорят/)).toHaveLength(0);
    await t.db.update(settings).set({ value: false }).where(eq(settings.key, 'club.enabled'));
    t.edges.clock.set(new Date('2026-12-11T05:00:00Z'));
    await tick();
    expect(await sent(/сгорят/)).toHaveLength(0);
    await t.db.update(settings).set({ value: true }).where(eq(settings.key, 'club.enabled'));
    await tick();
    expect(await sent(/сгорят/)).toHaveLength(1);
  });

  it('warns once with the total of the lots ending within the window, and the last day of the soonest', async () => {
    const { id, telegramId } = await customer();
    await lot(id, {
      kind: 'manual',
      amount: 4_000,
      at: '2026-12-01T00:00:00Z',
      ends: '2026-12-14T12:00:00Z',
    });
    await lot(id, {
      kind: 'manual',
      amount: 6_000,
      at: '2026-12-01T00:00:00Z',
      ends: '2026-12-16T12:00:00Z',
    });
    await lot(id, {
      kind: 'manual',
      amount: 9_000,
      at: '2026-12-01T00:00:00Z',
      ends: '2027-03-01T12:00:00Z',
    });
    await tick();
    const found = await sent(/сгорят/);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ chatId: telegramId });
    expect(found[0]!.text).toMatch(/10\D000/);
    expect(found[0]!.text).toContain('14 декабря');
    await tick();
    expect(await sent(/сгорят/)).toHaveLength(1);
  });
});

describe('two warnings before the points end (TZ Etap 2 §2.4)', () => {
  it('warns 14 days before and again 3 days before, in so’m, with «Заказать снова»', async () => {
    const { id } = await customer();
    // ends on 20 December: 10 days away, inside the first warning only
    await lot(id, {
      kind: 'manual',
      amount: 12_450,
      at: '2026-12-01T00:00:00Z',
      ends: '2026-12-20T12:00:00Z',
    });
    await tick();
    const first = await sent(/сгорят/);
    expect(first).toHaveLength(1);
    expect(first[0]!.text).toContain('12\u202f450\u202fсум');
    expect(JSON.stringify(first[0])).toContain('Заказать снова');
    t.edges.clock.set(new Date('2026-12-16T05:00:00Z'));
    await tick();
    expect(await sent(/сгорят/)).toHaveLength(1);
    t.edges.clock.set(new Date('2026-12-18T05:00:00Z'));
    await tick();
    expect(await sent(/сгорят/)).toHaveLength(2);
    t.edges.clock.set(new Date('2026-12-19T05:00:00Z'));
    await tick();
    expect(await sent(/сгорят/)).toHaveLength(2);
  });

  it('a lot already inside the last window gets one warning, not two', async () => {
    const { id } = await customer();
    await lot(id, {
      kind: 'manual',
      amount: 5_000,
      at: '2026-12-01T00:00:00Z',
      ends: '2026-12-12T12:00:00Z',
    });
    await tick();
    t.edges.clock.set(new Date('2026-12-11T05:00:00Z'));
    await tick();
    expect(await sent(/сгорят/)).toHaveLength(1);
  });
});

describe('certificate reminders', () => {
  it('reminds 7 days before the last day, then 1 day before, once each, and not once it is used up', async () => {
    const { id } = await customer();
    await certificate(id, 'dec17');
    await tick();
    expect(await sent(/сертификат/i)).toHaveLength(1);
    await tick();
    expect(await sent(/сертификат/i)).toHaveLength(1);
    t.edges.clock.set(new Date('2026-12-16T05:00:00Z'));
    await tick();
    expect(await sent(/сертификат/i)).toHaveLength(2);
    t.edges.clock.set(new Date('2026-12-16T06:00:00Z'));
    await tick();
    expect(await sent(/сертификат/i)).toHaveLength(2);
  });
});

describe('through the marketing queue (TZ Etap 2 §2.8)', () => {
  it('a certificate reminder and a points warning share the day’s limit: the certificate goes first, the points the next day', async () => {
    const { id } = await customer();
    await certificate(id, 'dec17');
    await lot(id, {
      kind: 'manual',
      amount: 4_000,
      at: '2026-12-01T00:00:00Z',
      ends: '2026-12-14T12:00:00Z',
    });
    await tick();
    expect(await sent(/сертификат/i)).toHaveLength(1);
    expect(await sent(/сгорят/i)).toHaveLength(0);
    const queued = await t.db.select().from(marketingMessages).orderBy(asc(marketingMessages.id));
    expect(queued.map((m) => [m.scenario, m.status])).toEqual([
      ['certificate_expiring', 'sent'],
      ['points_expiring', 'pending'],
    ]);
    // the next day the waiting one goes, and nothing is sent twice
    t.edges.clock.set(new Date('2026-12-11T05:00:00Z'));
    await tick();
    expect(await sent(/сгорят/i)).toHaveLength(1);
    await tick();
    expect(await sent(/сгорят/i)).toHaveLength(1);
  });

  it('a customer who stopped the offers gets neither reminder', async () => {
    const { id } = await customer();
    await t.db
      .update(customers)
      .set({ marketingOptOutAt: t.edges.clock.now() })
      .where(eq(customers.id, id));
    await certificate(id, 'dec17');
    await tick();
    expect(await sent(/сертификат/i)).toHaveLength(0);
    const queued = await t.db.select().from(marketingMessages);
    expect(queued.map((m) => [m.status, m.droppedReason])).toEqual([['dropped', 'opted_out']]);
  });
});
