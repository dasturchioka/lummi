import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CreateOrderBody } from '@lummi/contracts';
import { eq, orders, pointsEntries, pointsLots, settings } from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { pointsBalances } from '../src/club/points';
import { samarkandPoint, shopper, slugs as slugsOf } from './harness/orders';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/**
 * Seam 1 (ADR 0028): paying with Club points (ADR 0050, 0051; TZ Etap 2 §2.4). Seed prices: 10 ml
 * 69 000, 30 ml 149 000, 50 ml 219 000. The lots that expire first are spent first, a cancel gives
 * each lot back what it took, and a lot that has ended is not revived.
 */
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
  await t.db
    .insert(settings)
    .values({ key: 'club.enabled', value: true, updatedAt: new Date('2026-12-01T00:00:00Z') })
    .onConflictDoUpdate({ target: settings.key, set: { value: true } });
  // the welcome gift is tested on its own (club-bonus); here the balance is what each test sets
  await t.db
    .insert(settings)
    .values({ key: 'club.welcome.points', value: 0, updatedAt: new Date('2026-12-01T00:00:00Z') });
});

const ali: TestUser = { id: 96, first_name: 'Ali', language_code: 'ru' };
type Client = Awaited<ReturnType<typeof shopper>>;
const DAY = 86_400_000;
const inDays = (n: number) => new Date(t.edges.clock.now().getTime() + n * DAY);

async function customerIdOf(c: Client) {
  const me = await c.me.get();
  if (me.status !== 200) throw new Error(`me: ${me.status}`);
  return me.body.id;
}
async function lot(
  customerId: number,
  o: {
    kind?: 'manual' | 'welcome';
    amount: number;
    expiresInDays: number;
    availableInDays?: number;
  },
) {
  const [row] = await t.db
    .insert(pointsLots)
    .values({
      customerId,
      kind: o.kind ?? 'manual',
      amount: o.amount,
      remaining: o.amount,
      availableAt: inDays(o.availableInDays ?? -1),
      expiresAt: inDays(o.expiresInDays),
    })
    .returning();
  return row!;
}
async function lotRow(id: number) {
  const [row] = await t.db.select().from(pointsLots).where(eq(pointsLots.id, id));
  return row!;
}
async function cartOf(c: Client) {
  const res = await c.cart.get();
  if (res.status !== 200) throw new Error(`cart ${res.status}`);
  return res.body;
}
async function orderBody(c: Client): Promise<CreateOrderBody> {
  const point = await samarkandPoint(t);
  const checkout = await c.checkout.get({ query: { regionId: point.regionId } });
  if (checkout.status !== 200) throw new Error(`checkout ${checkout.status}`);
  return {
    recipientName: 'Ali Valiyev',
    recipientPhone: '+998901234567',
    delivery: { kind: 'point', pointId: point.id },
    consent: true,
    confirmedTotal: checkout.body.quote.total,
    confirmedDiscount: checkout.body.quote.discount,
    idempotencyKey: crypto.randomUUID(),
  };
}
async function ali50() {
  const c = await shopper(t, ali, '998901112233');
  const customerId = await customerIdOf(c);
  const [slug] = await slugsOf(t, 1);
  const added = await c.cart.addLine({ body: { slug: slug!, ml: 50, qty: 1 } });
  if (added.status !== 200) throw new Error(`add ${added.status}`);
  return { c, customerId };
}
async function place(c: Client) {
  const res = await c.orders.create({ body: await orderBody(c) });
  if (res.status !== 201) throw new Error(`order ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

describe('points in the cart', () => {
  it('are offered up to 30 % of the goods, counted after them for the threshold', async () => {
    const { c, customerId } = await ali50();
    await lot(customerId, { amount: 500_000, expiresInDays: 100 });
    const cart = await cartOf(c);
    // 30 % of 219 000 = 65 700; 153 300 is under the threshold, so delivery is paid
    expect(cart.quote).toMatchObject({
      discount: { type: 'points', amount: 65_700 },
      thresholdBase: 'after',
      deliveryFee: 25_000,
      total: 219_000 - 65_700 + 25_000,
    });
  });

  it('are not offered while the Club is off, or for points that have not arrived yet', async () => {
    const { c, customerId } = await ali50();
    await lot(customerId, { amount: 50_000, expiresInDays: 100, availableInDays: 3 });
    expect((await cartOf(c)).quote.discount).toBeNull();
    await lot(customerId, { amount: 50_000, expiresInDays: 100 });
    expect((await cartOf(c)).quote.discount).toMatchObject({ type: 'points', amount: 50_000 });
    await t.db.update(settings).set({ value: false }).where(eq(settings.key, 'club.enabled'));
    expect((await cartOf(c)).quote.discount).toBeNull();
  });
});

describe('the switch with points only', () => {
  it('offers «Не применять» when points are the only discount, so they can be kept', async () => {
    const { c, customerId } = await ali50();
    await lot(customerId, { amount: 50_000, expiresInDays: 100 });
    const cart = await cartOf(c);
    expect(cart.quote.discount).toMatchObject({ type: 'points' });
    expect(cart.discountOptions.map((o) => o.discount?.type ?? null)).toEqual(['points', null]);
  });
});

describe('an order paid with points', () => {
  it('spends the lot that expires first, one entry per lot, and the balance drops', async () => {
    const { c, customerId } = await ali50();
    const soon = await lot(customerId, { amount: 20_000, expiresInDays: 10 });
    const later = await lot(customerId, { amount: 100_000, expiresInDays: 90 });
    const created = await place(c);
    expect(created.discount).toMatchObject({ type: 'points', amount: 65_700 });
    expect((await lotRow(soon.id)).remaining).toBe(0);
    expect((await lotRow(later.id)).remaining).toBe(100_000 - 45_700);
    const entries = await t.db.select().from(pointsEntries).where(eq(pointsEntries.kind, 'spend'));
    expect(entries.map((e) => [e.lotId, e.delta]).sort()).toEqual(
      [
        [soon.id, -20_000],
        [later.id, -45_700],
      ].sort(),
    );
    expect(await pointsBalances(t.db, customerId, t.edges.clock.now())).toEqual({
      regular: 54_300,
      welcome: 0,
    });
  });

  it('earns and counts toward the tier only on what was paid in money (the customer’s rule, 8 Dec)', async () => {
    const { c, customerId } = await ali50();
    await lot(customerId, { amount: 50_000, expiresInDays: 100 });
    const created = await place(c);
    expect(created.discount).toMatchObject({ type: 'points', amount: 50_000 });
    const [o] = await t.db.select().from(orders).where(eq(orders.number, created.number));
    // the base of both the points and the tier: goods minus the discount, the points-paid part
    // included in it, and never the delivery (299 000 with 50 000 points: 249 000, here 169 000)
    expect(o!.itemsSubtotal - o!.discountAmount).toBe(219_000 - 50_000);
  });

  it('give every lot back its share when the unpaid order is cancelled', async () => {
    const { c, customerId } = await ali50();
    const soon = await lot(customerId, { amount: 20_000, expiresInDays: 10 });
    const later = await lot(customerId, { amount: 100_000, expiresInDays: 90 });
    const created = await place(c);
    const cancelled = await c.orders.cancel({
      params: { number: created.number },
      body: { expectedStatus: 'awaiting_payment' },
    });
    expect(cancelled.status).toBe(200);
    expect((await lotRow(soon.id)).remaining).toBe(20_000);
    expect((await lotRow(later.id)).remaining).toBe(100_000);
  });

  it('do not revive a lot that expired before the cancel', async () => {
    const { c, customerId } = await ali50();
    const soon = await lot(customerId, { amount: 20_000, expiresInDays: 1 });
    const later = await lot(customerId, { amount: 100_000, expiresInDays: 90 });
    const created = await place(c);
    t.edges.clock.advance(2 * DAY);
    const again = (await t.signIn(ali)).client;
    const cancelled = await again.orders.cancel({
      params: { number: created.number },
      body: { expectedStatus: 'awaiting_payment' },
    });
    expect(cancelled.status).toBe(200);
    expect((await lotRow(soon.id)).remaining).toBe(0);
    expect((await lotRow(later.id)).remaining).toBe(100_000);
  });

  it('do not come back into a lot its earning order has had taken back by a return', async () => {
    const { c, customerId } = await ali50();
    const l = await lot(customerId, { amount: 100_000, expiresInDays: 90 });
    const created = await place(c);
    const left = (await lotRow(l.id)).remaining;
    expect(left).toBeLessThan(100_000);
    // the order that earned this lot is returned meanwhile: what is left of it is taken back
    await t.db.update(pointsLots).set({ remaining: 0 }).where(eq(pointsLots.id, l.id));
    await t.db.insert(pointsEntries).values({
      customerId,
      kind: 'clawback',
      delta: -left,
      lotId: l.id,
      reason: 'order_returned',
      actorType: 'system',
    });
    const cancelled = await c.orders.cancel({
      params: { number: created.number },
      body: { expectedStatus: 'awaiting_payment' },
    });
    expect(cancelled.status).toBe(200);
    expect((await lotRow(l.id)).remaining).toBe(0);
  });

  it('cannot spend the same points twice: the second cart sees only what is left', async () => {
    const { c, customerId } = await ali50();
    await lot(customerId, { amount: 70_000, expiresInDays: 90 });
    await place(c); // takes 65 700
    const added = await c.cart.addLine({
      body: { slug: (await slugsOf(t, 1))[0]!, ml: 50, qty: 1 },
    });
    expect(added.status).toBe(200);
    expect((await cartOf(c)).quote.discount).toMatchObject({ type: 'points', amount: 4_300 });
  });

  it('record the order total net of the points, and the order keeps its discount snapshot', async () => {
    const { c, customerId } = await ali50();
    await lot(customerId, { amount: 30_000, expiresInDays: 90 });
    const created = await place(c);
    const [row] = await t.db.select().from(orders).where(eq(orders.number, created.number));
    expect(row!.discount).toEqual({ type: 'points', amount: 30_000 });
    expect(row!.discountAmount).toBe(30_000);
    expect(created.total).toBe(219_000 - 30_000 + 25_000);
  });
});

describe('choosing points in the cart, and a race', () => {
  it('can be chosen over a certificate-free default and refused when there are none', async () => {
    const { c, customerId } = await ali50();
    const none = await c.cart.chooseDiscount({ body: { type: 'points' } });
    expect(none.status).toBe(409);
    await lot(customerId, { amount: 10_000, expiresInDays: 90 });
    expect((await c.cart.chooseDiscount({ body: { type: 'none' } })).status).toBe(200);
    expect((await cartOf(c)).quote.discount).toBeNull();
    expect((await c.cart.chooseDiscount({ body: { type: 'points' } })).status).toBe(200);
    expect((await cartOf(c)).quote.discount).toMatchObject({ type: 'points', amount: 10_000 });
  });

  it('two orders placed at once never spend more than the balance', async () => {
    const { c, customerId } = await ali50();
    const l = await lot(customerId, { amount: 70_000, expiresInDays: 90 });
    const [slug] = await slugsOf(t, 1);
    const item = `volume:${slug}:50`;
    const point = await samarkandPoint(t);
    const body = async (): Promise<CreateOrderBody> => {
      const checkout = await c.checkout.get({ query: { regionId: point.regionId, item } });
      if (checkout.status !== 200) throw new Error('checkout');
      return {
        recipientName: 'Ali Valiyev',
        recipientPhone: '+998901234567',
        delivery: { kind: 'point', pointId: point.id },
        consent: true,
        confirmedTotal: checkout.body.quote.total,
        confirmedDiscount: checkout.body.quote.discount,
        idempotencyKey: crypto.randomUUID(),
        item,
      };
    };
    const [a, b] = [await body(), await body()];
    const results = await Promise.all([c.orders.create({ body: a }), c.orders.create({ body: b })]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    const spent = await t.db.select().from(pointsEntries).where(eq(pointsEntries.kind, 'spend'));
    expect(spent.reduce((n, e) => n - e.delta, 0)).toBe(65_700);
    expect((await lotRow(l.id)).remaining).toBe(70_000 - 65_700);
  });
});
