import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  certificates,
  customers,
  eq,
  orders,
  pointsLots,
  promoCodes,
  refunds,
  uzumSales,
} from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { ReceiptsService } from '../src/receipts/receipts.service';
import { giftSampleOff } from './harness/gift-sample';
import { orderBody, samarkandPoint, shopper } from './harness/orders';
import { payWithCredit, uniqueReceiptImage } from './harness/payments';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/** Seam 1 (ADR 0028): the owner's money, the Home «Деньги» block (TZ Etap 2 §2.12, ADR 0057). */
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
beforeEach(async () => {
  t.edges.clock.set(NOON);
  await t.reset();
  await t.seedCatalog();
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
});

let next = 8100;
type Client = Awaited<ReturnType<typeof shopper>>;
async function buyer(): Promise<{ c: Client; id: number }> {
  const user: TestUser = { id: next++, first_name: 'M', language_code: 'ru' };
  const c = await shopper(t, user, `99890777${String(next).padStart(4, '0')}`);
  const me = await c.me.get();
  if (me.status !== 200) throw new Error('me');
  return { c, id: me.body.id };
}

/** A paid order of one Discovery set (optionally with a promo code); returns its row. */
async function paidOrder(b: { c: Client }, code?: string) {
  const add = await b.c.cart.addDiscovery({ body: { qty: 1 } });
  if (add.status !== 200) throw new Error(`discovery ${add.status}`);
  if (code) {
    const applied = await b.c.cart.applyPromoCode({ body: { code } });
    if (applied.status !== 200) throw new Error(`promo ${applied.status}`);
  }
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

async function money(query: {
  period: 'today' | '7d' | 'month' | 'custom';
  from?: string;
  to?: string;
}) {
  const owner = await t.ownerSession();
  const res = await owner.client.admin.finance.money({ query });
  return res;
}
async function report(query: Parameters<typeof money>[0] = { period: 'today' }) {
  const res = await money(query);
  if (res.status !== 200) throw new Error(`money ${res.status}`);
  return res.body;
}
const net = (o: { itemsSubtotal: number; discountAmount: number }) =>
  o.itemsSubtotal - o.discountAmount;

describe('turnover and orders', () => {
  it('counts paid orders on the day the payment was confirmed: items less the discount, no delivery', async () => {
    const a = await buyer();
    const b = await buyer();
    const o1 = await paidOrder(a);
    const o2 = await paidOrder(b);
    const r = await report();
    expect(r.range).toEqual({ from: '2026-12-10', to: '2026-12-10' });
    expect(r.current.turnover.miniapp).toBe(net(o1) + net(o2));
    expect(r.current.turnover.total).toBe(net(o1) + net(o2));
    expect(r.current.orders).toMatchObject({ count: 2, new: 2, repeat: 0 });
    expect(r.current.orders.averageCheck).toBe(Math.round((net(o1) + net(o2)) / 2));
  });

  it('tells a first order from a repeat one', async () => {
    const a = await buyer();
    await paidOrder(a);
    await paidOrder(a);
    const r = await report();
    expect(r.current.orders).toMatchObject({ count: 2, new: 1, repeat: 1 });
  });

  it('leaves out an order that was cancelled or returned, and takes refunds off the turnover', async () => {
    const a = await buyer();
    const b = await buyer();
    const c = await buyer();
    const kept = await paidOrder(a);
    const cancelled = await paidOrder(b);
    const refunded = await paidOrder(c);
    await t.db.update(orders).set({ status: 'cancelled' }).where(eq(orders.id, cancelled.id));
    await t.db.insert(refunds).values({
      orderId: refunded.id,
      amount: 10_000,
      refundedOn: '2026-12-10',
      reason: 'test',
      staffId: (await t.ownerSession()).staff.id,
    });
    const r = await report();
    expect(r.current.orders.count).toBe(2);
    expect(r.current.turnover.miniapp).toBe(net(kept) + net(refunded) - 10_000);
  });

  it('has nothing for a day without payments', async () => {
    const r = await report();
    expect(r.current.turnover.total).toBe(0);
    expect(r.current.orders).toMatchObject({ count: 0, averageCheck: null });
    expect(r.current.bonuses.share).toBeNull();
    expect(r.current.profit.margin).toBeNull();
  });

  it('adds the Uzum sales of the days, voided ones left out', async () => {
    const owner = await t.ownerSession();
    const costs = { at: NOON.toISOString(), profit: null, missing: [] };
    await t.db.insert(uzumSales).values([
      {
        soldOn: '2026-12-10',
        uzumOrder: 'U1',
        commissionPercent: 10,
        revenue: 100_000,
        costs,
        source: 'form',
        createdBy: owner.staff.id,
      },
      {
        soldOn: '2026-12-10',
        uzumOrder: 'U2',
        commissionPercent: 10,
        revenue: 50_000,
        costs,
        source: 'form',
        createdBy: owner.staff.id,
        voidedAt: NOON,
        voidReason: 'x',
        voidedBy: owner.staff.id,
      },
    ]);
    const r = await report();
    expect(r.current.turnover).toMatchObject({ uzum: 100_000, miniapp: 0, total: 100_000 });
    expect(r.current.profit.uncosted).toBe(1);
  });
});

describe('what was given away', () => {
  it('counts a promo code as a bonus of its type, at what it took off, and its share of turnover', async () => {
    await t.db.insert(promoCodes).values({
      code: 'MONEY10',
      kind: 'percent',
      percent: 10,
      totalLimit: 100,
      perCustomerLimit: 5,
    });
    const a = await buyer();
    const o = await paidOrder(a, 'MONEY10');
    expect(o.discountAmount).toBeGreaterThan(0);
    const r = await report();
    expect(r.current.bonuses.promo).toEqual({ count: 1, amount: o.discountAmount });
    expect(r.current.bonuses.certificates).toEqual({ count: 0, amount: 0 });
    expect(r.current.bonuses.total).toBe(o.discountAmount);
    expect(r.current.bonuses.share).toBeCloseTo(o.discountAmount / net(o), 6);
  });
});

describe('the period before', () => {
  it('is the same number of days right before, for the ▲ ▼ comparison', async () => {
    const a = await buyer();
    t.edges.clock.set(new Date(NOON.getTime() - DAY));
    const yesterday = await paidOrder(a);
    t.edges.clock.set(NOON);
    const r = await report({ period: 'today' });
    expect(r.previousRange).toEqual({ from: '2026-12-09', to: '2026-12-09' });
    expect(r.previous.turnover.total).toBe(net(yesterday));
    expect(r.current.turnover.total).toBe(0);
    const week = await report({ period: '7d' });
    expect(week.range).toEqual({ from: '2026-12-04', to: '2026-12-10' });
    expect(week.previousRange).toEqual({ from: '2026-11-27', to: '2026-12-03' });
    expect(week.current.turnover.total).toBe(net(yesterday));
    const month = await report({ period: 'month' });
    expect(month.range).toEqual({ from: '2026-12-01', to: '2026-12-10' });
  });

  it('takes a custom range, and refuses a missing or reversed one', async () => {
    const ok = await report({ period: 'custom', from: '2026-12-01', to: '2026-12-05' });
    expect(ok.previousRange).toEqual({ from: '2026-11-26', to: '2026-11-30' });
    expect((await money({ period: 'custom' })).status).toBe(400);
    expect((await money({ period: 'custom', from: '2026-12-05', to: '2026-12-01' })).status).toBe(
      400,
    );
  });
});

describe('what is owed', () => {
  it('sums points on accounts, those expiring soon and those still to come, and live certificates', async () => {
    const a = await buyer();
    const base = { customerId: a.id, kind: 'manual' as const, percent: null };
    await t.db.insert(pointsLots).values([
      // on the account, burns in 10 days
      {
        ...base,
        amount: 100_000,
        remaining: 40_000,
        availableAt: new Date(NOON.getTime() - DAY),
        expiresAt: new Date(NOON.getTime() + 10 * DAY),
      },
      // on the account, burns in 90 days
      {
        ...base,
        amount: 20_000,
        remaining: 20_000,
        availableAt: new Date(NOON.getTime() - DAY),
        expiresAt: new Date(NOON.getTime() + 90 * DAY),
      },
      // earned, arrives in 3 days
      {
        ...base,
        amount: 7_000,
        remaining: 7_000,
        availableAt: new Date(NOON.getTime() + 3 * DAY),
        expiresAt: new Date(NOON.getTime() + 123 * DAY),
      },
      // already burnt
      {
        ...base,
        amount: 9_000,
        remaining: 9_000,
        availableAt: new Date(NOON.getTime() - 130 * DAY),
        expiresAt: new Date(NOON.getTime() - DAY),
      },
    ]);
    const b = await buyer();
    const source = await paidOrder(b);
    await t.db.insert(certificates).values({
      customerId: b.id,
      source: 'discovery_order',
      sourceOrderId: source.id,
      amount: 50_000,
      issuedAt: new Date(NOON.getTime() - 23 * DAY),
      expiresAt: new Date(NOON.getTime() + 5 * DAY),
    });
    const r = await report();
    expect(r.debt.points).toEqual({ balance: 60_000, expiringIn30Days: 40_000, coming: 7_000 });
    expect(r.debt.certificates).toEqual({ active: 1, amount: 50_000, expiringIn7Days: 1 });
  });
});

describe('who may read it', () => {
  it('is the owner only: a manager gets 403', async () => {
    const m = await t.managerSession();
    const res = await m.client.admin.finance.money({ query: { period: 'today' } });
    expect(res.status).toBe(403);
  });
});

describe('marketing ranking (ADR 0060)', () => {
  async function campaign(name: string) {
    const owner = await t.ownerSession();
    const res = await owner.client.admin.marketing.createCampaign({
      body: {
        name,
        channel: 'blogger',
        startsOn: null,
        endsOn: null,
        plannedBudget: 0,
        comment: null,
        promoCodeId: null,
        linkIds: [],
        archived: false,
      },
    });
    if (res.status !== 201) throw new Error('campaign');
    return { id: res.body.id, owner };
  }
  async function expense(
    owner: Awaited<ReturnType<typeof t.ownerSession>>,
    amount: number,
    campaignId: number | null,
  ) {
    const r = await owner.client.admin.marketing.createExpense({
      body: { spentOn: '2026-12-10', amount, campaignId, type: 'ads', comment: null },
    });
    if (r.status !== 201) throw new Error('expense');
  }
  /** Ties the customer and the order to the campaign and gives the order a frozen profit. */
  async function tie(customerId: number, orderId: number, campaignId: number, profit: number) {
    await t.db
      .update(customers)
      .set({ firstCampaignId: campaignId })
      .where(eq(customers.id, customerId));
    await t.db
      .update(orders)
      .set({
        marketingCampaignId: campaignId,
        costs: { profit: { profit, revenue: 100_000 } } as never,
      })
      .where(eq(orders.id, orderId));
  }
  const ranking = async (from = '2026-12-01') => {
    const owner = await t.ownerSession();
    const r = await owner.client.admin.finance.marketingRanking({
      query: { from, to: '2026-12-31' },
    });
    if (r.status !== 200) throw new Error(`ranking ${r.status}`);
    return r.body;
  };

  it('ranks by payback, with price per customer and the verdict colours', async () => {
    const good = await campaign('Хороший');
    const bad = await campaign('Плохой');
    await expense(good.owner, 100_000, good.id);
    await expense(bad.owner, 100_000, bad.id);
    await expense(good.owner, 50_000, null); // general marketing
    const a = await buyer();
    const b = await buyer();
    const oa = await paidOrder(a);
    const ob = await paidOrder(b);
    await tie(a.id, oa.id, good.id, 200_000);
    await tie(b.id, ob.id, bad.id, 40_000);
    const r = await ranking();
    expect(r.rows.map((x) => x.name)).toEqual(['Хороший', 'Плохой']);
    expect(r.rows[0]).toMatchObject({
      spent: 100_000,
      newCustomers: 1,
      cac: 100_000,
      profit90: 200_000,
      payback: 2,
      verdict: 'green',
    });
    expect(r.rows[1]).toMatchObject({ payback: 0.4, verdict: 'red' });
    expect(r.generalSpent).toBe(50_000);
    expect(r.totalSpent).toBe(250_000);
    expect(r.newCustomers).toBe(2);
    expect(r.overallCac).toBe(125_000);
  });

  it('counts only the 30 and 90 days after the first order', async () => {
    const c = await campaign('Кампания');
    await expense(c.owner, 100_000, c.id);
    const a = await buyer();
    const first = await paidOrder(a);
    await tie(a.id, first.id, c.id, 10_000);
    const later = await paidOrder(a);
    await t.db
      .update(orders)
      .set({ costs: { profit: { profit: 70_000, revenue: 100_000 } } as never })
      .where(eq(orders.id, later.id));
    // the first order was placed 40 days earlier (45 days before the range's end)
    await t.db
      .update(orders)
      .set({ createdAt: new Date(NOON.getTime() - 40 * DAY) })
      .where(eq(orders.id, first.id));
    const r = await ranking('2026-10-01');
    // the later order is 40 days after the first: in the 90 days, not in the 30
    expect(r.rows[0]).toMatchObject({ profit30: 10_000, profit90: 80_000 });
  });

  it('leaves a campaign with nothing in the range out, and says none for no spend', async () => {
    const c = await campaign('Пустая');
    const r = await ranking();
    expect(r.rows).toEqual([]);
    const a = await buyer();
    const o = await paidOrder(a);
    await tie(a.id, o.id, c.id, 5_000);
    const r2 = await ranking();
    expect(r2.rows[0]).toMatchObject({ spent: 0, cac: null, payback: null, verdict: 'none' });
  });

  it('refuses a range that is not real', async () => {
    const owner = await t.ownerSession();
    const r = await owner.client.admin.finance.marketingRanking({
      query: { from: '2026-12-31', to: '2026-12-01' },
    });
    expect(r.status).toBe(400);
  });
});
