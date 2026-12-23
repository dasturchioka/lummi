import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  certificateCodes,
  certificates,
  customers,
  eq,
  orders,
  pointsEntries,
  pointsLots,
  referralAttempts,
  referrals,
  reviews,
  volumes,
  type PointsLotKind,
} from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { certificatesReport, pointsReport, referralsReport } from '../src/finance/reports-loyalty';
import { ReceiptsService } from '../src/receipts/receipts.service';
import { giftSampleOff } from './harness/gift-sample';
import { orderBody, samarkandPoint, shopper, slugs } from './harness/orders';
import { payWithCredit, uniqueReceiptImage } from './harness/payments';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/**
 * Seam 1 (ADR 0028): the owner's loyalty reports, «Баллы», «Сертификаты», «Рефералы» (TZ Etap 2
 * §2.12 Б, ADR 0061). Orders go through the real checkout and payment; the ledgers (points,
 * certificates, referrals) are written as rows with the times the test needs.
 */
const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/bts/bts-points.snapshot.json'), 'utf8'),
) as Snapshot;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** 12:00 Tashkent, Thursday 10 December 2026. */
const NOON = new Date('2026-12-10T07:00:00Z');
const DAY = 86_400_000;
/** Noon Tashkent of a day `YYYY-MM-DD`. */
const at = (day: string) => new Date(`${day}T07:00:00Z`);
const DEC = { from: '2026-12-01', to: '2026-12-10' };

beforeEach(async () => {
  t.edges.clock.set(NOON);
  await t.reset();
  await t.seedCatalog();
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
  // the TZ's example: a 50 ml bottle at 299 000
  await t.db.update(volumes).set({ price: 299_000 }).where(eq(volumes.ml, 50));
});

let next = 9100;
type Client = Awaited<ReturnType<typeof shopper>>;
type Buyer = { c: Client; id: number };
async function buyer(): Promise<Buyer> {
  const user: TestUser = { id: next++, first_name: `Buyer${next}`, language_code: 'ru' };
  const c = await shopper(t, user, `99890888${String(next).padStart(4, '0')}`);
  const me = await c.me.get();
  if (me.status !== 200) throw new Error('me');
  return { c, id: me.body.id };
}

/** A customer row with no session, for inviters and the like. */
async function person(name: string): Promise<number> {
  const [row] = await t.db
    .insert(customers)
    .values({ telegramId: next++, firstName: name, language: 'ru' })
    .returning({ id: customers.id });
  return row!.id;
}

/** Places the cart as an order, sends a receipt and pays it with a matching credit. */
async function checkoutAndPay(b: Buyer) {
  const point = await samarkandPoint(t);
  const checkout = await b.c.checkout.get({ query: { regionId: point.regionId } });
  if (checkout.status !== 200) throw new Error(`checkout ${checkout.status}`);
  const { quote } = checkout.body;
  const placed = await b.c.orders.create({
    body: { ...orderBody(point.id, quote.total), confirmedDiscount: quote.discount },
  });
  if (placed.status !== 201) throw new Error(`order ${placed.status}`);
  const [order] = await t.db.select().from(orders).where(eq(orders.number, placed.body.number));
  const sent = await t.app
    .get(ReceiptsService)
    .submit(order!.customerId, order!.number, await uniqueReceiptImage(), {
      fileName: null,
      source: 'miniapp',
    });
  if (sent.kind !== 'submitted') throw new Error(sent.kind);
  await payWithCredit(t, order!, sent.receipt.id);
  const [paid] = await t.db.select().from(orders).where(eq(orders.id, order!.id));
  return paid!;
}

/** A paid order of one Discovery set (299 000). */
async function paidDiscovery(b: Buyer) {
  const add = await b.c.cart.addDiscovery({ body: { qty: 1 } });
  if (add.status !== 200) throw new Error(`discovery ${add.status}`);
  return checkoutAndPay(b);
}

/** A paid order of one 50 ml bottle (299 000). */
async function paidBottle(b: Buyer) {
  const [slug] = await slugs(t, 1);
  const add = await b.c.cart.addLine({ body: { slug: slug!, ml: 50, qty: 1 } });
  if (add.status !== 200) throw new Error(`bottle ${add.status}`);
  return checkoutAndPay(b);
}

/** The frozen profit an order gets when it is paid and costed, set by hand so the figure is known. */
async function costed(orderId: number, revenue: number, profit: number) {
  await t.db
    .update(orders)
    .set({
      costs: {
        at: NOON.toISOString(),
        profit: { revenue, profit, margin: profit / revenue },
        missing: [],
      } as never,
    })
    .where(eq(orders.id, orderId));
}

// ---- «Баллы»

interface LotSpec {
  customerId: number;
  kind: PointsLotKind;
  amount: number;
  /** When the earning is written to the journal. */
  earnedAt: Date;
  availableAt?: Date;
  expiresAt?: Date;
}
/** A purchase lot belongs to an order and a review lot to a review: each gets an order of its own, paid by a customer of its own. */
async function sourceOf(kind: PointsLotKind) {
  if (kind !== 'purchase' && kind !== 'review') return { orderId: null, reviewId: null };
  const anchor = await paidDiscovery(await buyer());
  if (kind === 'purchase') return { orderId: anchor.id, reviewId: null };
  const [review] = await t.db
    .insert(reviews)
    .values({ orderId: anchor.id, customerId: anchor.customerId, rating: 5 })
    .returning({ id: reviews.id });
  return { orderId: null, reviewId: review!.id };
}
async function lot(spec: LotSpec) {
  const source = await sourceOf(spec.kind);
  const [row] = await t.db
    .insert(pointsLots)
    .values({
      customerId: spec.customerId,
      kind: spec.kind,
      amount: spec.amount,
      remaining: spec.amount,
      percent: spec.kind === 'purchase' ? 5 : null,
      orderId: source.orderId,
      reviewId: source.reviewId,
      availableAt: spec.availableAt ?? spec.earnedAt,
      expiresAt: spec.expiresAt ?? new Date(spec.earnedAt.getTime() + 120 * DAY),
      createdAt: spec.earnedAt,
    })
    .returning({ id: pointsLots.id });
  // the earn row (a purchase, welcome, review, referral) or an `adjust` for the manual add
  await t.db.insert(pointsEntries).values({
    customerId: spec.customerId,
    kind: spec.kind === 'manual' ? 'adjust' : 'earn',
    delta: spec.amount,
    lotId: row!.id,
    reason: spec.kind === 'manual' ? 'gift from the owner' : spec.kind,
    actorType: spec.kind === 'manual' ? 'staff' : 'system',
    createdAt: spec.earnedAt,
  });
  return row!.id;
}
async function move(
  customerId: number,
  lotId: number,
  kind: 'spend' | 'release' | 'expire' | 'clawback' | 'adjust',
  delta: number,
  when: Date,
) {
  await t.db.insert(pointsEntries).values({
    customerId,
    kind,
    delta,
    lotId,
    reason: kind === 'adjust' ? 'correction' : kind,
    actorType: kind === 'adjust' ? 'staff' : 'system',
    createdAt: when,
  });
  // `remaining` follows the journal, as the services keep it
  const [l] = await t.db.select().from(pointsLots).where(eq(pointsLots.id, lotId));
  await t.db
    .update(pointsLots)
    .set({ remaining: Math.max(0, Math.min(l!.amount, l!.remaining + delta)) })
    .where(eq(pointsLots.id, lotId));
}

/** One customer's December: every reason, a spend, a returned spend, a clawback, a take, a late sweep. */
async function december() {
  const a = await person('Ali');
  const l1 = await lot({
    customerId: a,
    kind: 'purchase',
    amount: 10_000,
    earnedAt: at('2026-12-02'),
    availableAt: at('2026-12-09'),
  });
  await move(a, l1, 'spend', -6_000, at('2026-12-09'));
  await move(a, l1, 'spend', -3_000, at('2026-12-09'));
  await move(a, l1, 'release', 3_000, at('2026-12-09')); // that order was cancelled
  const l2 = await lot({
    customerId: a,
    kind: 'purchase',
    amount: 1_500,
    earnedAt: at('2026-12-03'),
  });
  await move(a, l2, 'clawback', -1_500, at('2026-12-09')); // its order was returned
  await lot({ customerId: a, kind: 'review', amount: 4_000, earnedAt: at('2026-12-03') });
  await lot({ customerId: a, kind: 'referral', amount: 25_000, earnedAt: at('2026-12-04') });
  const l5 = await lot({
    customerId: a,
    kind: 'manual',
    amount: 7_000,
    earnedAt: at('2026-12-06'),
  });
  await move(a, l5, 'adjust', -2_000, at('2026-12-07'));
  // a welcome gift of October: 2 000 spent, the other 3 000 burn on 7 December, the sweep writes it on the 8th
  const l6 = await lot({
    customerId: a,
    kind: 'welcome',
    amount: 5_000,
    earnedAt: at('2026-10-08'),
    expiresAt: new Date('2026-12-07T10:00:00Z'),
  });
  await move(a, l6, 'spend', -2_000, at('2026-11-01'));
  await move(a, l6, 'expire', -3_000, at('2026-12-08'));
  return a;
}

describe('«Баллы»', () => {
  it('counts what was earned by reason, spent, returned, burnt, and the balance on the accounts at the end', async () => {
    await december();
    const r = await pointsReport(t.db, DEC, NOON);
    expect(r.earned).toEqual({
      cashback: 11_500,
      review: 4_000,
      referral: 25_000,
      welcome: 0, // the October gift was given before the period
      manual: 7_000,
      total: 47_500,
    });
    expect(r.spent).toBe(9_000);
    expect(r.returned).toBe(3_000);
    expect(r.burnt).toBe(3_000);
    expect(r.clawedBack).toBe(1_500);
    expect(r.manualTaken).toBe(2_000);
    // 4 000 + 0 + 4 000 + 25 000 + 5 000; the welcome lot has burnt
    expect(r.balanceAtEnd).toBe(38_000);
    expect(r.comingAtEnd).toBe(0);
  });

  it('reads the balance of a past period as it was, with arriving points still coming', async () => {
    await december();
    const r = await pointsReport(t.db, { from: '2026-12-01', to: '2026-12-04' }, NOON);
    expect(r.earned).toMatchObject({
      cashback: 11_500,
      review: 4_000,
      referral: 25_000,
      manual: 0,
    });
    expect(r.spent).toBe(0);
    expect(r.burnt).toBe(0);
    // 1 500 + 4 000 + 25 000 + the welcome lot's 3 000 left (it burns only on the 7th)
    expect(r.balanceAtEnd).toBe(33_500);
    expect(r.comingAtEnd).toBe(10_000); // the purchase lot arrives on the 9th
  });

  it('burns a lot on its last day, even when the sweep wrote the row a day later', async () => {
    await december();
    const day7 = await pointsReport(t.db, { from: '2026-12-07', to: '2026-12-07' }, NOON);
    expect(day7.burnt).toBe(3_000);
    const day8 = await pointsReport(t.db, { from: '2026-12-08', to: '2026-12-08' }, NOON);
    expect(day8.burnt).toBe(0);
  });

  it('is all zero for a period with nothing in it', async () => {
    await december();
    const r = await pointsReport(t.db, { from: '2026-09-01', to: '2026-09-02' }, NOON);
    expect(r).toMatchObject({
      earned: { cashback: 0, review: 0, referral: 0, welcome: 0, manual: 0, total: 0 },
      spent: 0,
      returned: 0,
      burnt: 0,
      clawedBack: 0,
      manualTaken: 0,
      balanceAtEnd: 0,
      comingAtEnd: 0,
    });
  });

  it('is all zero on a shop with no points at all', async () => {
    const r = await pointsReport(t.db, DEC, NOON);
    expect(r.earned.total).toBe(0);
    expect(r.balanceAtEnd).toBe(0);
  });

  it('does not count a return of spent points twice: a cancelled order spends and returns the same points', async () => {
    const a = await person('Bobur');
    const l = await lot({
      customerId: a,
      kind: 'welcome',
      amount: 5_000,
      earnedAt: at('2026-12-05'),
    });
    await move(a, l, 'spend', -5_000, at('2026-12-06'));
    await move(a, l, 'release', 5_000, at('2026-12-06'));
    const r = await pointsReport(t.db, DEC, NOON);
    expect(r.spent - r.returned).toBe(0);
    expect(r.balanceAtEnd).toBe(5_000);
  });
});

// ---- «Сертификаты»

let codeNo = 0;
async function certificate(
  customerId: number,
  o: {
    source?: 'uzum_code' | 'discovery_order';
    sourceOrderId?: number;
    issued: string;
    expiresAt?: Date;
    closedAt?: Date;
  },
) {
  const source = o.source ?? 'uzum_code';
  const codeId =
    source === 'uzum_code'
      ? (
          await t.db
            .insert(certificateCodes)
            .values({
              code: `LUMMIX${++codeNo}`,
              amount: 50_000,
              validDays: 30,
              activationLimit: 99,
            })
            .returning({ id: certificateCodes.id })
        )[0]!.id
      : null;
  const issuedAt = at(o.issued);
  const [row] = await t.db
    .insert(certificates)
    .values({
      customerId,
      source,
      codeId,
      sourceOrderId: source === 'discovery_order' ? o.sourceOrderId! : null,
      amount: 50_000,
      issuedAt,
      expiresAt: o.expiresAt ?? new Date(issuedAt.getTime() + 30 * DAY),
      closedAt: o.closedAt ?? null,
    })
    .returning();
  return row!;
}

/** A 50 ml bottle bought with the customer's certificate (it applies by itself in the cart). */
async function bottleWithCertificate(b: Buyer) {
  const order = await paidBottle(b);
  return order;
}

describe('«Сертификаты»', () => {
  it('counts issued, used, burnt and active, the share set → bottle, and the orders that used one', async () => {
    // A: an Uzum code on 3 Dec, never used, still live
    const a = await buyer();
    const certA = await certificate(a.id, { issued: '2026-12-03' });
    // B: a Discovery set bought in the Mini App on 4 Dec, certificate unused
    const b = await buyer();
    const setOrder = await paidDiscovery(b);
    await certificate(b.id, {
      source: 'discovery_order',
      sourceOrderId: setOrder.id,
      issued: '2026-12-04',
    });
    // C: an Uzum code on 5 Dec, used on a 50 ml bottle at 299 000: 299 000 − 50 000 = 249 000
    const c = await buyer();
    const certC = await certificate(c.id, { issued: '2026-12-05' });
    const bottle = await bottleWithCertificate(c);
    expect(bottle).toMatchObject({ itemsSubtotal: 299_000, discountAmount: 50_000 });
    expect(bottle.itemsSubtotal - bottle.discountAmount).toBe(249_000);
    expect(
      (await t.db.select().from(certificates).where(eq(certificates.id, certC.id)))[0]!
        .usedByOrderId,
    ).toBe(bottle.id);
    await costed(bottle.id, 249_000, 100_000);
    // D: issued 5 Nov, its last day passed on 5 Dec, unused: burnt in December
    const d = await buyer();
    await certificate(d.id, { issued: '2026-11-05', expiresAt: at('2026-12-05') });
    // E: used on a bottle whose order was then cancelled: it counts neither as used nor as sold
    const e = await buyer();
    await certificate(e.id, { issued: '2026-12-06' });
    const cancelled = await bottleWithCertificate(e);
    await t.db.update(orders).set({ status: 'cancelled' }).where(eq(orders.id, cancelled.id));
    // F: its set was returned, the certificate is closed: it was never given
    const f = await buyer();
    await certificate(f.id, { issued: '2026-12-07', closedAt: at('2026-12-08') });

    const r = await certificatesReport(t.db, DEC, NOON);
    expect(r.issued).toEqual({ total: 4, miniapp: 1, uzum: 3 }); // A, B, C, E (D was issued in November, F is closed)
    expect(r.used).toEqual({ count: 1, amount: 50_000 });
    expect(r.burnt).toEqual({ count: 1, amount: 50_000 });
    // A, B and E (its order is gone, the certificate is not held by a live order)
    expect(r.active).toEqual({ count: 3, amount: 150_000 });
    expect(r.setToBottle).toEqual({ holders: 4, boughtBottle: 1, share: 0.25 });
    expect(r.orders).toEqual({
      count: 1,
      revenue: 249_000,
      profit: 100_000,
      margin: 100_000 / 249_000,
      uncosted: 0,
    });
    expect(certA.id).toBeGreaterThan(0);
  });

  it('counts the order on the day it was paid, not before', async () => {
    const c = await buyer();
    await certificate(c.id, { issued: '2026-12-05' });
    await bottleWithCertificate(c);
    const before = await certificatesReport(t.db, { from: '2026-12-01', to: '2026-12-09' }, NOON);
    expect(before.used).toEqual({ count: 0, amount: 0 });
    expect(before.orders).toMatchObject({ count: 0, revenue: 0, margin: null });
    expect(before.setToBottle).toMatchObject({ holders: 1, boughtBottle: 1 });
    const day = await certificatesReport(t.db, { from: '2026-12-10', to: '2026-12-10' }, NOON);
    expect(day.used).toEqual({ count: 1, amount: 50_000 });
    expect(day.orders.revenue).toBe(249_000);
    expect(day.orders.uncosted).toBe(1);
  });

  it('is empty for a period with nothing in it, and the share has nothing to divide by', async () => {
    const r = await certificatesReport(t.db, { from: '2026-09-01', to: '2026-09-02' }, NOON);
    expect(r).toEqual({
      range: { from: '2026-09-01', to: '2026-09-02' },
      issued: { total: 0, miniapp: 0, uzum: 0 },
      used: { count: 0, amount: 0 },
      burnt: { count: 0, amount: 0 },
      active: { count: 0, amount: 0 },
      setToBottle: { holders: 0, boughtBottle: 0, share: null },
      orders: { count: 0, revenue: 0, profit: 0, margin: null, uncosted: 0 },
    });
  });

  it('does not burn a certificate whose last day has not come yet', async () => {
    const a = await buyer();
    await certificate(a.id, { issued: '2026-12-09', expiresAt: at('2026-12-10') });
    const noon = await certificatesReport(
      t.db,
      { from: '2026-12-10', to: '2026-12-10' },
      new Date('2026-12-10T05:00:00Z'),
    );
    expect(noon.burnt.count).toBe(0);
    expect(noon.active.count).toBe(1);
    const later = await certificatesReport(
      t.db,
      { from: '2026-12-10', to: '2026-12-10' },
      new Date('2026-12-10T09:00:00Z'),
    );
    expect(later.burnt.count).toBe(1);
    expect(later.active.count).toBe(0);
  });
});

// ---- «Рефералы»

async function link(
  inviterId: number,
  inviteeId: number,
  o: { opened: string; giftClosed?: boolean } = { opened: '2026-12-03' },
) {
  const openedAt = at(o.opened);
  await t.db.insert(referrals).values({
    inviterId,
    inviteeId,
    openedAt,
    giftAmount: 25_000,
    giftMinOrder: 99_000,
    giftExpiresAt: new Date(openedAt.getTime() + 30 * DAY * 2),
    giftClosedAt: o.giftClosed ? openedAt : null,
  });
}
async function reward(inviterId: number, amount: number, day: string) {
  await lot({ customerId: inviterId, kind: 'referral', amount, earnedAt: at(day) });
}

describe('«Рефералы»', () => {
  it('counts opens, friends with a first order, the 25 000 given, the inviters points, the invited revenue and the top', async () => {
    const i1 = await buyer();
    const i2 = await buyer();
    const f1 = await buyer();
    const f2 = await buyer();
    const f3 = await buyer();
    const x = await buyer();
    await link(i1.id, f1.id, { opened: '2026-12-03' });
    await link(i1.id, f2.id, { opened: '2026-12-04', giftClosed: true });
    await link(i2.id, f3.id, { opened: '2026-12-05' });
    // a customer with orders opened I1's link: refused, but it is an open
    await t.db.insert(referralAttempts).values({
      inviterId: i1.id,
      inviteeId: x.id,
      code: 'ABCDEFGH',
      reason: 'has_orders',
      createdAt: at('2026-12-06'),
    });
    // an order-time refusal is not an open
    await t.db.insert(referralAttempts).values({
      inviterId: i1.id,
      inviteeId: await person('Yodgor'),
      code: 'ABCDEFGH',
      reason: 'same_phone',
      orderId: null,
      createdAt: at('2026-12-06'),
    });

    // F1 buys a Discovery set with the 25 000 gift; F2 buys without the gift and then again; F3 buys and cancels
    const o1 = await paidDiscovery(f1);
    expect(o1).toMatchObject({ discountAmount: 25_000, discount: { type: 'friend_gift' } });
    await costed(o1.id, 274_000, 100_000);
    const o2 = await paidDiscovery(f2);
    expect(o2.discountAmount).toBe(0);
    const o2b = await paidDiscovery(f2);
    const o3 = await paidDiscovery(f3);
    await t.db.update(orders).set({ status: 'cancelled' }).where(eq(orders.id, o3.id));
    await reward(i1.id, 25_000, '2026-12-09');

    const r = await referralsReport(t.db, DEC);
    expect(r.opens).toEqual({ total: 4, linked: 3 }); // F1, F2, F3 and X
    expect(r.friendsWithFirstOrder).toBe(2); // F1 and F2; F3's order is cancelled
    expect(r.givenToFriends).toEqual({ count: 1, amount: 25_000 });
    expect(r.pointsToInviters).toEqual({ count: 1, amount: 25_000 });
    const revenue =
      274_000 + (o2.itemsSubtotal - o2.discountAmount) + (o2b.itemsSubtotal - o2b.discountAmount);
    expect(r.invited).toEqual({
      count: 3,
      revenue,
      profit: 100_000,
      margin: 100_000 / 274_000,
      uncosted: 2,
    });
    expect(r.topInviters).toEqual([
      {
        inviterId: i1.id,
        name: expect.stringContaining('Buyer'),
        username: null,
        opens: 3,
        friends: 2,
        pointsGiven: 25_000,
        revenue,
        profit: 100_000,
      },
      {
        inviterId: i2.id,
        name: expect.stringContaining('Buyer'),
        username: null,
        opens: 1,
        friends: 0,
        pointsGiven: 0,
        revenue: 0,
        profit: 0,
      },
    ]);
  });

  it('counts a friend whose first order is returned as no friend, and a repeat order as no first order', async () => {
    const i = await buyer();
    const f = await buyer();
    await link(i.id, f.id);
    const first = await paidDiscovery(f);
    await paidDiscovery(f);
    await t.db.update(orders).set({ status: 'returned' }).where(eq(orders.id, first.id));
    const r = await referralsReport(t.db, DEC);
    // the first live order is now the returned one: the second is not a first order
    expect(r.friendsWithFirstOrder).toBe(0);
    expect(r.invited.count).toBe(1);
  });

  it('is empty for a period with nothing in it', async () => {
    const r = await referralsReport(t.db, { from: '2026-09-01', to: '2026-09-02' });
    expect(r).toEqual({
      range: { from: '2026-09-01', to: '2026-09-02' },
      opens: { total: 0, linked: 0 },
      friendsWithFirstOrder: 0,
      givenToFriends: { count: 0, amount: 0 },
      pointsToInviters: { count: 0, amount: 0 },
      invited: { count: 0, revenue: 0, profit: 0, margin: null, uncosted: 0 },
      topInviters: [],
    });
  });

  it('keeps the orders out of a period before they were paid', async () => {
    const i = await buyer();
    const f = await buyer();
    await link(i.id, f.id);
    await paidDiscovery(f);
    const r = await referralsReport(t.db, { from: '2026-12-01', to: '2026-12-09' });
    expect(r.friendsWithFirstOrder).toBe(0);
    expect(r.invited.count).toBe(0);
    expect(r.opens.linked).toBe(1);
  });

  it('shows the ten inviters with the most friends and points, best first', async () => {
    for (let n = 1; n <= 12; n++) {
      const inviter = await person(`Inviter${n}`);
      const friend = await person(`Friend${n}`);
      await link(inviter, friend);
      await reward(inviter, n * 1_000, '2026-12-08');
    }
    const r = await referralsReport(t.db, DEC);
    expect(r.topInviters).toHaveLength(10);
    expect(r.topInviters.map((x) => x.pointsGiven)).toEqual(
      [12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((n) => n * 1_000),
    );
    expect(r.topInviters[0]!.name).toBe('Inviter12');
  });
});
