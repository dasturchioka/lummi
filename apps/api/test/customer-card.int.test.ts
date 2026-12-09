import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { OrderCostSnapshot } from '@lummi/contracts';
import {
  certificateCodes,
  certificates,
  customers,
  eq,
  orderEvents,
  orders,
  pointsEntries,
  pointsLots,
  referrals,
  refunds,
  settings,
} from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { certificateEnd } from '../src/club/certificates';
import { recalculateTiers } from '../src/club/tiers';
import { ReceiptsService } from '../src/receipts/receipts.service';
import { giftSampleOff } from './harness/gift-sample';
import { orderBody, samarkandPoint, shopper } from './harness/orders';
import { payWithCredit, uniqueReceiptImage } from './harness/payments';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/**
 * Seam 1 (ADR 0028): the admin customer card's club, referral and finance block (TZ Etap 2 §2.12 В,
 * ADR 0062). Owner sees purchases and profit; a manager sees the rest and none of the money.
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
const daysAgo = (n: number) => new Date(NOON.getTime() - n * DAY);
beforeEach(async () => {
  t.edges.clock.set(NOON);
  await t.reset();
  await t.seedCatalog();
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
});

let next = 9100;
type Client = Awaited<ReturnType<typeof shopper>>;
async function buyer(): Promise<{ c: Client; id: number }> {
  const user: TestUser = {
    id: next++,
    first_name: 'Ali',
    last_name: 'Valiyev',
    language_code: 'ru',
  };
  const c = await shopper(t, user, `99890666${String(next).padStart(4, '0')}`);
  const me = await c.me.get();
  if (me.status !== 200) throw new Error('me');
  return { c, id: me.body.id };
}

/** A paid order of one Discovery set; returns its row. */
async function paidOrder(b: { c: Client }) {
  const add = await b.c.cart.addDiscovery({ body: { qty: 1 } });
  if (add.status !== 200) throw new Error(`discovery ${add.status}`);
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
  return order!;
}

/** The order as the test needs it: its goods and discount, its frozen profit, when it was paid. */
async function shape(
  id: number,
  o: {
    items: number;
    discount?: number;
    profit: number | null;
    paidDaysAgo?: number;
    status?: 'delivered' | 'cancelled' | 'returned';
    clubPercent?: number;
    deliveredDaysAgo?: number;
  },
) {
  const discount = o.discount ?? 0;
  const costs = (o.profit === null
    ? null
    : {
        at: NOON.toISOString(),
        profit: { profit: o.profit },
        missing: [],
      }) as unknown as OrderCostSnapshot | null;
  await t.db
    .update(orders)
    .set({
      itemsSubtotal: o.items,
      discountAmount: discount,
      deliveryFee: 0,
      total: o.items - discount,
      amountDue: o.items - discount,
      costs,
      ...(o.status ? { status: o.status } : {}),
      ...(o.clubPercent ? { clubPercent: o.clubPercent } : {}),
    })
    .where(eq(orders.id, id));
  if (o.paidDaysAgo !== undefined)
    await t.db
      .update(orderEvents)
      .set({ createdAt: daysAgo(o.paidDaysAgo) })
      .where(eq(orderEvents.orderId, id));
  if (o.status === 'delivered')
    await t.db.insert(orderEvents).values({
      orderId: id,
      fromStatus: 'handed_to_bts',
      toStatus: 'delivered',
      action: 'deliver',
      actorType: 'system',
      createdAt: daysAgo(o.deliveredDaysAgo ?? 3),
    });
}

const on = (key: string, value: unknown) =>
  t.db
    .insert(settings)
    .values({ key, value, updatedAt: new Date('2026-12-01T00:00:00Z') })
    .onConflictDoUpdate({ target: settings.key, set: { value } });

async function card(id: number, as: 'owner' | 'manager') {
  const s = as === 'owner' ? await t.ownerSession() : await t.managerSession();
  const res = await s.client.admin.customers.get({ params: { id } });
  if (res.status !== 200) throw new Error(`customer ${res.status}`);
  return res.body;
}

describe('finance: owner only', () => {
  it('sums purchases (all time and 365 days) and the frozen profit of paid, standing orders', async () => {
    const b = await buyer();
    const recent = await paidOrder(b);
    const old = await paidOrder(b);
    const uncosted = await paidOrder(b);
    const cancelled = await paidOrder(b);
    const returned = await paidOrder(b);
    await shape(recent.id, { items: 300_000, discount: 50_000, profit: 90_000, paidDaysAgo: 5 });
    await shape(old.id, { items: 200_000, profit: 60_000, paidDaysAgo: 400 });
    await shape(uncosted.id, { items: 100_000, profit: null, paidDaysAgo: 2 });
    await shape(cancelled.id, { items: 900_000, profit: 500_000, status: 'cancelled' });
    await shape(returned.id, { items: 800_000, profit: 400_000, status: 'returned' });
    // a refund of 20 000 on the recent order takes it off the purchase, not off the frozen profit
    await t.db.insert(refunds).values({
      orderId: recent.id,
      amount: 20_000,
      refundedOn: '2026-12-09',
      reason: 'test',
      staffId: (await t.ownerSession()).staff.id,
    });

    const detail = await card(b.id, 'owner');
    expect(detail.card?.finance).toEqual({
      purchases: {
        // recent 300 000 - 50 000 discount - 20 000 refund, + old 200 000 + uncosted 100 000
        allTime: 530_000,
        lastWindow: 330_000,
        windowDays: 365,
        orders: 3,
      },
      profit: { total: 150_000, costedOrders: 2, uncostedOrders: 1 },
    });
  });

  it('is all zeros for a customer who has not paid anything', async () => {
    const b = await buyer();
    const detail = await card(b.id, 'owner');
    expect(detail.card?.finance).toMatchObject({
      purchases: { allTime: 0, lastWindow: 0, orders: 0 },
      profit: { total: 0, costedOrders: 0, uncostedOrders: 0 },
    });
  });

  it('a manager gets no finance: the field is null and no money figure is in the body', async () => {
    const b = await buyer();
    const o = await paidOrder(b);
    await shape(o.id, { items: 300_000, profit: 123_457, paidDaysAgo: 1 });
    const detail = await card(b.id, 'manager');
    expect(detail.card?.finance).toBeNull();
    const text = JSON.stringify(detail.card);
    expect(text).not.toContain('123457');
    expect(text).not.toMatch(/purchases|profit/);
    // and not through the owner-only club read either
    const manager = await t.managerSession();
    expect((await manager.client.admin.club.customer({ params: { id: b.id } })).status).toBe(403);
  });
});

describe('club: what a manager needs, what the owner adds', () => {
  it('shows the tier, balance, certificate and history to both, with no spend or next level for a manager', async () => {
    await on('club.enabled', true);
    const b = await buyer();
    await t.db.delete(pointsEntries);
    await t.db.delete(pointsLots);
    const [lot] = await t.db
      .insert(pointsLots)
      .values({
        customerId: b.id,
        kind: 'manual',
        amount: 12_000,
        remaining: 12_000,
        availableAt: daysAgo(1),
        expiresAt: new Date(NOON.getTime() + 100 * DAY),
      })
      .returning();
    await t.db.insert(pointsEntries).values({
      customerId: b.id,
      kind: 'adjust',
      delta: 12_000,
      lotId: lot!.id,
      reason: 'compensation',
      actorType: 'system',
    });
    const [code] = await t.db
      .insert(certificateCodes)
      .values({ code: 'LUMMI50', amount: 50_000, validDays: 30, activationLimit: 5 })
      .returning();
    await t.db.insert(certificates).values({
      customerId: b.id,
      source: 'uzum_code',
      codeId: code!.id,
      amount: 50_000,
      issuedAt: NOON,
      expiresAt: certificateEnd(NOON, 30),
    });
    await t.db.update(customers).set({ clubTier: 'gold' }).where(eq(customers.id, b.id));

    for (const as of ['owner', 'manager'] as const) {
      const { card: c } = await card(b.id, as);
      expect(c?.club.enabled).toBe(true);
      expect(c?.club.tier).toMatchObject({ key: 'gold', percent: 7 });
      expect(c?.club.balance.usable).toBe(12_000);
      expect(c?.club.certificate).toMatchObject({ amount: 50_000, daysLeft: 30 });
      expect(c?.club.history).toMatchObject([{ kind: 'adjust', delta: 12_000 }]);
      expect(c?.club).not.toHaveProperty('next');
      expect(c?.club).not.toHaveProperty('spent');
    }
  });

  it('follows the TZ levels: Gold from 500 000 in 365 days, Signature from 1 500 000', async () => {
    await on('club.enabled', true);
    const b = await buyer();
    const owner = await t.ownerSession();
    const o = await paidOrder(b);
    const tierNow = async () => {
      await recalculateTiers(t.db, NOON);
      return (await card(b.id, 'manager')).card?.club.tier?.key ?? null;
    };
    const toNext = async () => {
      const res = await owner.client.admin.club.customer({ params: { id: b.id } });
      if (res.status !== 200) throw new Error(`club ${res.status}`);
      return res.body.club.next;
    };

    await shape(o.id, { items: 100_000, profit: 1, status: 'delivered', clubPercent: 5 });
    expect(await tierNow()).toBe('club');
    expect(await toNext()).toMatchObject({ key: 'gold', remaining: 400_000 });

    await shape(o.id, { items: 499_999, profit: 1 });
    expect(await tierNow()).toBe('club');
    expect(await toNext()).toMatchObject({ key: 'gold', remaining: 1 });

    await shape(o.id, { items: 500_000, profit: 1 });
    expect(await tierNow()).toBe('gold');
    expect(await toNext()).toMatchObject({ key: 'signature', remaining: 1_000_000 });

    await shape(o.id, { items: 1_500_000, profit: 1 });
    expect(await tierNow()).toBe('signature');
    expect(await toNext()).toBeNull();
    // the owner's card reads the same level
    expect((await card(b.id, 'owner')).card?.club.tier).toMatchObject({
      key: 'signature',
      percent: 10,
    });
  });

  it('counts only purchases inside the 365 days for the level', async () => {
    await on('club.enabled', true);
    const b = await buyer();
    const o = await paidOrder(b);
    // delivered 400 days ago: outside the window, so no level from it
    await shape(o.id, {
      items: 600_000,
      profit: 1,
      status: 'delivered',
      clubPercent: 5,
      deliveredDaysAgo: 400,
    });
    await recalculateTiers(t.db, NOON);
    expect((await card(b.id, 'manager')).card?.club.tier).toBeNull();
  });
});

describe('referral', () => {
  it('shows who invited the customer and how many friends they brought', async () => {
    const inviter = await buyer();
    const friend = await buyer();
    const other = await buyer();
    await paidOrder(friend);
    const row = (inviteeId: number) => ({
      inviterId: inviter.id,
      inviteeId,
      openedAt: NOON,
      giftAmount: 25_000,
      giftMinOrder: 99_000,
      giftExpiresAt: new Date(NOON.getTime() + 30 * DAY),
    });
    await t.db.insert(referrals).values([row(friend.id), row(other.id)]);

    for (const as of ['owner', 'manager'] as const) {
      expect((await card(friend.id, as)).card?.referral).toEqual({
        invitedBy: { id: inviter.id, name: 'Ali Valiyev' },
        invited: 0,
        invitedWithOrder: 0,
      });
      expect((await card(inviter.id, as)).card?.referral).toEqual({
        invitedBy: null,
        invited: 2,
        invitedWithOrder: 1,
      });
    }
  });
});

describe('the card with the Club off', () => {
  it('still answers: no level, zero points, no certificate', async () => {
    const b = await buyer();
    const detail = await card(b.id, 'manager');
    expect(detail.card?.club).toMatchObject({
      enabled: false,
      tier: null,
      certificate: null,
      history: [],
    });
  });
});
