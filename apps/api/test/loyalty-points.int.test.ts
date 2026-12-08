import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CreateOrderBody } from '@lummi/contracts';
import { eq, orderEvents, orders, settings as settingsTable } from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { balanceOf, grantLot } from '../src/loyalty/ledger';
import { WorkerRuntime } from '../src/worker/runtime';
import { returnWhole } from './harness/fulfilment';
import { payWithCredit, uniqueReceiptImage } from './harness/payments';
import { ReceiptsService } from '../src/receipts/receipts.service';
import { samarkandPoint, shopper, slugs as slugsOf } from './harness/orders';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/**
 * Seam 4 (ADR 0050): paying part of an order with LUMMI Club points, over HTTP. Seed prices:
 * 50 ml 219 000; delivery 25 000 below 250 000. The shop turns the Club on with `loyalty.enabled`
 * (off by default: a release changes nothing until the owner switches it on).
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
  t.edges.clock.set(new Date('2026-11-11T10:00:00Z')); // 15:00 in Tashkent
  await t.reset();
  await t.seedCatalog();
  await importBtsPoints(t.db, snapshot);
});

const ali: TestUser = { id: 91, first_name: 'Ali', language_code: 'ru' };
type Client = Awaited<ReturnType<typeof shopper>>;

const DAY = 86_400_000;
const HOUR = 3_600_000;

async function customerIdOf(c: Client) {
  const me = await c.me.get();
  if (me.status !== 200) throw new Error(`me: ${me.status}`);
  return me.body.id;
}

async function turnOn() {
  await t.db.insert(settingsTable).values({ key: 'loyalty.enabled', value: true });
}

/** Points the shopper can spend now, as the sweep leaves them. */
async function holdPoints(customerId: number, amount: number) {
  const now = t.edges.clock.now();
  await grantLot(t.db, {
    customerId,
    kind: 'cashback',
    amount,
    availableAt: new Date(now.getTime() - DAY),
    expiresAt: new Date(now.getTime() + 60 * DAY),
    now,
  });
}

async function orderBody(c: Client, item: string): Promise<CreateOrderBody> {
  const point = await samarkandPoint(t);
  const checkout = await c.checkout.get({ query: { regionId: point.regionId, item } });
  if (checkout.status !== 200) throw new Error(`checkout ${checkout.status}`);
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
}

describe('paying with points', () => {
  it('takes them off the order, and a cancel gives them back', async () => {
    await turnOn();
    const c = await shopper(t, ali, '+998901234567');
    const customerId = await customerIdOf(c);
    await holdPoints(customerId, 20_000);
    const [x] = await slugsOf(t, 1);

    // 219 000 for a 50 ml bottle: 20 000 points (below the 30 % cap of 65 700) and 25 000 delivery
    const body = await orderBody(c, `volume:${x}:50`);
    expect(body.confirmedDiscount).toEqual({ type: 'points', amount: 20_000 });
    const res = await c.orders.create({ body });
    if (res.status !== 201) throw new Error(`order ${res.status} ${JSON.stringify(res.body)}`);
    expect(res.body.total).toBe(224_000);
    expect(await balanceOf(t.db, customerId, t.edges.clock.now())).toEqual({
      available: 0,
      pending: 0,
    });

    const cancel = await c.orders.cancel({
      params: { number: res.body.number },
      body: { expectedStatus: 'awaiting_payment' },
    });
    expect(cancel.status).toBe(200);
    expect(await balanceOf(t.db, customerId, t.edges.clock.now())).toEqual({
      available: 20_000,
      pending: 0,
    });
  });

  it('offers nothing while the Club is off', async () => {
    const c = await shopper(t, ali, '+998901234567');
    await holdPoints(await customerIdOf(c), 20_000);
    const [x] = await slugsOf(t, 1);

    expect((await orderBody(c, `volume:${x}:50`)).confirmedDiscount).toBeNull();
  });
});

describe('cashback on delivery (TZ 2.4)', () => {
  /** An unpaid-for shortcut: the order stands at «Передан в BTS» and a manager delivers it. */
  async function deliver(number: number) {
    await t.db.update(orders).set({ status: 'handed_to_bts' }).where(eq(orders.number, number));
    const manager = await t.managerSession();
    const res = await manager.client.admin.orders.fulfil({
      params: { number },
      body: { action: 'deliver', expectedStatus: 'handed_to_bts' },
    });
    if (res.status !== 200) throw new Error(`deliver ${number}: ${res.status}`);
  }

  async function ordered() {
    await turnOn();
    const c = await shopper(t, ali, '+998901234567');
    const customerId = await customerIdOf(c);
    const [x] = await slugsOf(t, 1);
    const res = await c.orders.create({ body: await orderBody(c, `volume:${x}:50`) });
    if (res.status !== 201) throw new Error(`order ${res.status}`);
    return { customerId, number: res.body.number };
  }

  const at = (days: number) => new Date(new Date('2026-11-11T10:00:00Z').getTime() + days * DAY);
  const tick = () => t.app.get(WorkerRuntime).tick();

  it('5 % of the items waits seven days, then becomes spendable', async () => {
    const { customerId, number } = await ordered();
    await deliver(number);

    // 219 000 x 5 % = 10 950
    expect(await balanceOf(t.db, customerId, t.edges.clock.now())).toEqual({
      available: 0,
      pending: 10_950,
    });

    t.edges.clock.set(at(6));
    await tick();
    expect((await balanceOf(t.db, customerId, at(6))).available).toBe(0);
    t.edges.clock.set(at(7));
    await tick();
    expect(await balanceOf(t.db, customerId, at(7))).toEqual({ available: 10_950, pending: 0 });
  });

  it('the system delivering a parcel 72 h after the handover earns the same cashback as a click', async () => {
    const { customerId, number } = await ordered();
    const now = t.edges.clock.now();
    // the owner switched automatic delivery on an hour ago; the parcel was handed over just now
    await t.db
      .insert(settingsTable)
      .values({ key: 'orders.autoDeliver', value: true, updatedAt: new Date(now.getTime() - HOUR) })
      .onConflictDoUpdate({ target: settingsTable.key, set: { value: true } });
    const [row] = await t.db.select().from(orders).where(eq(orders.number, number));
    await t.db.update(orders).set({ status: 'handed_to_bts' }).where(eq(orders.id, row!.id));
    await t.db.insert(orderEvents).values({
      orderId: row!.id,
      fromStatus: 'assembling',
      toStatus: 'handed_to_bts',
      action: 'hand_to_bts',
      actorType: 'staff',
      createdAt: now,
    });

    t.edges.clock.set(new Date(now.getTime() + 72 * HOUR));
    await tick();
    await tick();

    const after = await t.db.select().from(orders).where(eq(orders.id, row!.id));
    expect(after[0]!.status).toBe('delivered');
    expect(await balanceOf(t.db, customerId, t.edges.clock.now())).toEqual({
      available: 0,
      pending: 10_950,
    });
  });

  it('a return before the seventh day leaves nothing, after it takes the unspent points back', async () => {
    const early = await ordered();
    await deliver(early.number);
    await returnWhole(t, early.number, 'не подошёл');
    expect(await balanceOf(t.db, early.customerId, t.edges.clock.now())).toEqual({
      available: 0,
      pending: 0,
    });
  });

  it('a return after the seventh day takes the points back, and the sweep burns them nowhere twice', async () => {
    const { customerId, number } = await ordered();
    await deliver(number);
    t.edges.clock.set(at(8));
    await tick();
    expect((await balanceOf(t.db, customerId, at(8))).available).toBe(10_950);

    await returnWhole(t, number, 'не подошёл');

    expect(await balanceOf(t.db, customerId, at(8))).toEqual({ available: 0, pending: 0 });
    await tick();
    expect(await balanceOf(t.db, customerId, at(8))).toEqual({ available: 0, pending: 0 });
  });

  it('gives nothing while the Club is off', async () => {
    const c = await shopper(t, ali, '+998901234567');
    const customerId = await customerIdOf(c);
    const [x] = await slugsOf(t, 1);
    const res = await c.orders.create({ body: await orderBody(c, `volume:${x}:50`) });
    if (res.status !== 201) throw new Error(`order ${res.status}`);
    await deliver(res.body.number);

    expect(await balanceOf(t.db, customerId, t.edges.clock.now())).toEqual({
      available: 0,
      pending: 0,
    });
  });
});

describe('the shopper can decline points', () => {
  it('offers «Не применять» beside the points, and keeps the points when it is chosen', async () => {
    await turnOn();
    const c = await shopper(t, ali, '+998901234567');
    const customerId = await customerIdOf(c);
    await holdPoints(customerId, 20_000);
    const [x] = await slugsOf(t, 1);
    const added = await c.cart.addLine({ body: { slug: x!, ml: 50, qty: 1 } });
    if (added.status !== 200) throw new Error(`add ${added.status}`);

    const before = await c.cart.get();
    if (before.status !== 200) throw new Error(`cart ${before.status}`);
    expect(before.body.discountOptions.map((o) => o.discount?.type ?? 'none')).toEqual([
      'points',
      'none',
    ]);

    const chosen = await c.cart.chooseDiscount({ body: { type: 'none' } });
    expect(chosen.status).toBe(200);
    const after = await c.cart.get();
    if (after.status !== 200) throw new Error(`cart ${after.status}`);
    expect(after.body.quote.discount).toBeNull();
    expect(after.body.quote.total).toBe(244_000);
    // and back to the points
    await c.cart.chooseDiscount({ body: { type: 'points' } });
    const again = await c.cart.get();
    if (again.status !== 200) throw new Error(`cart ${again.status}`);
    expect(again.body.quote.discount).toEqual({ type: 'points', amount: 20_000 });
  });
});

describe('a refund holds back the cashback the customer already spent (TZ 2.4)', () => {
  const at = (days: number) => new Date(new Date('2026-11-11T10:00:00Z').getTime() + days * DAY);

  it('takes the spent points out of what goes back, and the rest is still owed', async () => {
    await turnOn();
    const c = await shopper(t, ali, '+998901234567');
    const customerId = await customerIdOf(c);
    const [x] = await slugsOf(t, 1);

    // order 1: 219 000 + 25 000 delivery, paid in full, delivered: cashback 10 950
    const first = await c.orders.create({ body: await orderBody(c, `volume:${x}:50`) });
    if (first.status !== 201) throw new Error(`order ${first.status}`);
    const [row] = await t.db.select().from(orders).where(eq(orders.number, first.body.number));
    const sent = await t.app
      .get(ReceiptsService)
      .submit(row!.customerId, first.body.number, await uniqueReceiptImage(), {
        fileName: 'chek.png',
        source: 'miniapp',
      });
    if (sent.kind !== 'submitted') throw new Error(`receipt ${sent.kind}`);
    await payWithCredit(t, row!, sent.receipt.id);
    await t.db.update(orders).set({ status: 'handed_to_bts' }).where(eq(orders.id, row!.id));
    const manager = await t.managerSession();
    const delivered = await manager.client.admin.orders.fulfil({
      params: { number: first.body.number },
      body: { action: 'deliver', expectedStatus: 'handed_to_bts' },
    });
    expect(delivered.status).toBe(200);

    // the seventh day passes; the shopper spends all 10 950 on a second order
    t.edges.clock.set(at(8));
    await t.app.get(WorkerRuntime).tick();
    // a week later the session has ended: the same customer signs in again
    const c2 = await shopper(t, ali, '+998901234567');
    const second = await c2.orders.create({ body: await orderBody(c2, `volume:${x}:50`) });
    if (second.status !== 201) throw new Error(`order 2 ${second.status}`);
    expect((await balanceOf(t.db, customerId, at(8))).available).toBe(0);

    // order 1 comes back: nothing is left to take back, so 10 950 is held out of the money
    await returnWhole(t, first.body.number, 'не подошёл');
    const manager2 = await t.managerSession();
    const page = await manager2.client.admin.orders.get({ params: { number: first.body.number } });
    if (page.status !== 200) throw new Error(`page ${page.status}`);
    expect(page.body.money).toMatchObject({
      paid: 244_000,
      heldBack: 10_950,
      refundable: 233_050,
      owed: 233_050,
    });
  });
});
