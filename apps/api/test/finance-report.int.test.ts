import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { customers, eq, orders, promoCodes, uzumSales } from '@lummi/db';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { ReceiptsService } from '../src/receipts/receipts.service';
import { giftSampleOff } from './harness/gift-sample';
import { orderBody, samarkandPoint, shopper } from './harness/orders';
import { payWithCredit, uniqueReceiptImage } from './harness/payments';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/** Seam 1 (ADR 0028): the owner's «Финансы» report (TZ Etap 2 §2.12 Б, ADR 0065). */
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

async function finance(query: { from?: string; to?: string } = {}) {
  const owner = await t.ownerSession();
  const res = await owner.client.admin.finance.report({ query });
  if (res.status !== 200) throw new Error(`finance report ${res.status}`);
  return res.body;
}
const net = (o: { itemsSubtotal: number; discountAmount: number }) =>
  o.itemsSubtotal - o.discountAmount;

describe('the report by day', () => {
  it('splits payments by the Tashkent day they were confirmed, oldest first, and the totals add up', async () => {
    const a = await buyer();
    const o1 = await paidOrder(a);
    t.edges.clock.set(new Date(NOON.getTime() + DAY));
    // a session is short-lived: the second customer signs in on the second day
    const b = await buyer();
    const o2 = await paidOrder(b);
    const r = await finance({ from: '2026-12-09', to: '2026-12-11' });
    expect(r.days.map((d) => d.day)).toEqual(['2026-12-10', '2026-12-11']);
    expect(r.days[0]!.figures.turnover.total).toBe(net(o1));
    expect(r.days[1]!.figures.turnover.total).toBe(net(o2));
    expect(r.totals.turnover.total).toBe(net(o1) + net(o2));
    expect(r.totals.orders.count).toBe(2);
    const sum = <T>(pick: (d: (typeof r.days)[number]) => T extends number ? T : number) =>
      r.days.reduce((s, d) => s + (pick(d) as number), 0);
    expect(sum((d) => d.figures.profit.total)).toBe(r.totals.profit.total);
    for (const key of ['goods', 'freeDelivery', 'commission', 'tax', 'ad'] as const)
      expect(sum((d) => d.costs[key])).toBe(r.totalCosts[key]);
  });

  it('agrees with the Home «Деньги» block over the same days', async () => {
    const a = await buyer();
    await paidOrder(a);
    await paidOrder(a);
    const owner = await t.ownerSession();
    const home = await owner.client.admin.finance.money({ query: { period: 'today' } });
    if (home.status !== 200) throw new Error('money');
    const r = await finance({ from: '2026-12-10', to: '2026-12-10' });
    expect(r.totals).toEqual(home.body.current);
  });

  it('has no days for a range without payments, and a Uzum sale makes its own day', async () => {
    expect((await finance({ from: '2026-12-01', to: '2026-12-09' })).days).toEqual([]);
    const owner = await t.ownerSession();
    await t.db.insert(uzumSales).values({
      soldOn: '2026-12-08',
      uzumOrder: 'U1',
      commissionPercent: 10,
      revenue: 120_000,
      costs: { at: NOON.toISOString(), profit: null, missing: [] },
      source: 'form',
      createdBy: owner.staff.id,
    });
    const r = await finance({ from: '2026-12-01', to: '2026-12-10' });
    expect(r.days.map((d) => d.day)).toEqual(['2026-12-08']);
    expect(r.totals.turnover.uzum).toBe(120_000);
  });

  it('defaults to the last 30 days and refuses a backwards or too long range', async () => {
    const r = await finance();
    expect(r).toMatchObject({ from: '2026-11-11', to: '2026-12-10' });
    const owner = await t.ownerSession();
    const back = await owner.client.admin.finance.report({
      query: { from: '2026-12-10', to: '2026-12-01' },
    });
    expect(back.status).toBe(400);
    const long = await owner.client.admin.finance.report({
      query: { from: '2025-01-01', to: '2026-12-10' },
    });
    expect(long.status).toBe(400);
  });
});

describe('what new customers cost', () => {
  it('counts the bonuses taken by first orders only, and divides them by the new customers', async () => {
    await t.db.insert(promoCodes).values({
      code: 'FIN10',
      kind: 'percent',
      percent: 10,
      totalLimit: 100,
      perCustomerLimit: 5,
    });
    const a = await buyer();
    const first = await paidOrder(a, 'FIN10');
    const b = await buyer();
    await paidOrder(b);
    await paidOrder(a, 'FIN10'); // a repeat order: its bonus is not a new customer's
    const r = await finance({ from: '2026-12-10', to: '2026-12-10' });
    expect(first.discountAmount).toBeGreaterThan(0);
    expect(r.totalNewCustomerBonuses).toBe(first.discountAmount);
    expect(r.totals.orders.new).toBe(2);
    expect(r.newCustomerCost).toBe(Math.floor((2 * first.discountAmount + 2) / 4));
  });

  it('says nothing for no new customers', async () => {
    expect((await finance()).newCustomerCost).toBeNull();
  });
});

describe('the loyalty reports ride along (ADR 0061)', () => {
  it('carries points, certificates and referrals for the same range', async () => {
    const a = await buyer();
    await paidOrder(a);
    const r = await finance({ from: '2026-12-10', to: '2026-12-10' });
    expect(r.points.range).toEqual({ from: '2026-12-10', to: '2026-12-10' });
    expect(r.certificates.issued.total).toBe(0);
    expect(r.referrals.topInviters).toEqual([]);
    expect(r.referrals.friendsWithFirstOrder).toBe(0);
  });
});

describe('customers by level', () => {
  it('counts the customers each level holds now, and those with none', async () => {
    const a = await buyer();
    await buyer();
    await t.db.update(customers).set({ clubTier: 'gold' }).where(eq(customers.id, a.id));
    const r = await finance();
    expect(r.tiers.map((x) => x.key)).toEqual(['club', 'gold', 'signature', null]);
    expect(r.tiers.find((x) => x.key === 'gold')?.count).toBe(1);
    expect(r.tiers.find((x) => x.key === null)).toMatchObject({
      count: 1,
      nameRu: null,
      nameUz: null,
    });
  });
});

describe('the Excel file and who may read it', () => {
  it('lays out the same days on three sheets, in the asked language', async () => {
    const a = await buyer();
    const o = await paidOrder(a);
    const owner = await t.ownerSession();
    const res = await fetch(
      `${t.baseUrl}/admin/finance/report/export?from=2026-12-10&to=2026-12-10&lang=uz`,
      { headers: { cookie: owner.cookie } },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('spreadsheetml');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Savdo va foyda',
      'Bonuslar',
      'Mijozlar',
      'Ballar',
      'Sertifikatlar',
      'Referrallar',
    ]);
    const sales = wb.worksheets[0]!;
    // header + the day + the total
    expect(sales.getRow(2).getCell(3).value).toBe(net(o));
    expect(sales.getRow(3).getCell(3).value).toBe(net(o));
  });

  it('is the owner only: a manager gets 403 on the report and on the file', async () => {
    const m = await t.managerSession();
    expect((await m.client.admin.finance.report({ query: {} })).status).toBe(403);
    const file = await fetch(`${t.baseUrl}/admin/finance/report/export`, {
      headers: { cookie: m.cookie },
    });
    expect(file.status).toBe(403);
  });

  it('refuses a file for a range that is no report range', async () => {
    const owner = await t.ownerSession();
    const res = await fetch(
      `${t.baseUrl}/admin/finance/report/export?from=2026-12-10&to=2026-12-01`,
      {
        headers: { cookie: owner.cookie },
      },
    );
    expect(res.status).toBe(422);
  });
});
