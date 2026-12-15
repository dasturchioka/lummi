import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  eq,
  fragrances,
  inArray,
  orderLines,
  orders,
  stockMoves,
  type StockMoveRow,
} from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { defaultCostSettings, setCost } from '../src/cost/unit-cost';
import { fulfilTo, orderRow, pay, placeOrder } from './harness/fulfilment';
import { giftSampleOff } from './harness/gift-sample';
import { shopper, slugs as slugsOf } from './harness/orders';
import type { TestUser } from './harness/sign-init-data';
import { concentrateMg, FILL_MG, fragranceIdOf, setConcentrateMg } from './harness/stock';
import type { StaffSession, TestApp } from './harness/test-app';
import { createTestApp } from './harness/test-app';

/**
 * Constructor sets of 5 and 30 ml (ADR 0052), past the cart and the cancel: the order's frozen
 * cost (`setCost` at the line's own vial size over the picked fragrances), the BTS handover
 * (on hand moves by exactly those fragrances' fill of the set's ml, and by nothing else), and the
 * return of the set's line.
 */
const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/bts/bts-points.snapshot.json'), 'utf8'),
) as Snapshot;

let t: TestApp;
let owner: StaffSession;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  t.edges.clock.set(new Date('2026-11-09T10:00:00Z'));
  await t.reset();
  await t.seedCatalog();
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
  owner = await t.ownerSession();
});

const ali: TestUser = { id: 72, first_name: 'Ali', language_code: 'ru' };
const OILS = [3950, 2150, 3100];
const START = 10 * FILL_MG[30]; // plenty of every size

async function movesOf(fragranceId: number): Promise<StockMoveRow[]> {
  return t.db.select().from(stockMoves).where(eq(stockMoves.fragranceId, fragranceId));
}

/** A constructor set of `ml` with three picks, ordered and paid; the picks hold `START` of liquid. */
async function paidSetOrder(ml: 5 | 30) {
  const res = await owner.client.admin.sets.create({
    body: {
      name: { ru: 'Соберите сами', uz: 'Oʻzingiz yigʻing' },
      price: 300_000,
      vialMl: ml,
      builderSize: 3,
    },
  });
  if (res.status !== 201) throw new Error(`create: ${res.status}`);
  const all = await slugsOf(t, 200);
  const picks = all.slice(0, 3);
  const ids: number[] = [];
  for (const slug of all) await setConcentrateMg(t, slug, START);
  for (const [i, slug] of picks.entries()) {
    const id = await fragranceIdOf(t, slug);
    ids.push(id);
    await t.db.update(fragrances).set({ oilPrice: OILS[i]! }).where(eq(fragrances.id, id));
  }
  const buyer = await shopper(t, ali, '998901234567');
  const add = await buyer.cart.addBuilder({ body: { slugs: picks, key: 'set-3', qty: 1 } });
  expect(add.status).toBe(200);
  const order = await placeOrder(t, buyer);
  await pay(t, order.number);
  const [line] = await t.db.select().from(orderLines);
  return { number: order.number, id: order.id, ids, picks, line: line! };
}

describe.each([5, 30] as const)('a %s ml constructor order: cost and handover', (ml) => {
  it('freezes the set cost at its own vial size over the three picks', async () => {
    const { id, ids, line } = await paidSetOrder(ml);
    expect(line.ml).toBe(ml);
    const byId = new Map(
      (await t.db.select().from(fragrances).where(inArray(fragrances.id, ids))).map((f) => [
        f.id,
        f,
      ]),
    );
    const expected = setCost(
      ids.map((i) => byId.get(i)!.oilPrice!),
      ml,
      defaultCostSettings(),
      ids.map((i) => byId.get(i)!.densityMgPerMl),
    ).total;
    expect(expected).toBeGreaterThan(0);
    const [stored] = await t.db.select().from(orderLines).where(eq(orderLines.orderId, id));
    expect(stored!.unitCost).toBe(Math.round(expected));
    const [o] = await t.db.select().from(orders).where(eq(orders.id, id));
    expect(o!.costs).toMatchObject({ missing: [] });
    expect(o!.costs!.profit).toMatchObject({ goods: Math.round(expected), revenue: 300_000 });
    // the vial size changes the cost: the same picks at the other size cost differently
    const other = ml === 5 ? 30 : 5;
    const otherCost = setCost(
      ids.map((i) => byId.get(i)!.oilPrice!),
      other,
      defaultCostSettings(),
      ids.map((i) => byId.get(i)!.densityMgPerMl),
    ).total;
    expect(Math.round(otherCost)).not.toBe(Math.round(expected));
  });

  it('has no cost, and names the fragrance, when a pick has no oil price', async () => {
    const { number, ids } = await paidSetOrderWithoutOil(ml);
    const o = await orderRow(t, number);
    expect(o.costs!.profit).toBeNull();
    expect(o.costs!.missing).toHaveLength(1);
    const [line] = await t.db.select().from(orderLines).where(eq(orderLines.orderId, o.id));
    expect(line!.unitCost).toBeNull();
    expect(ids).toHaveLength(3);
  });

  it('hands over only the picks, only the set size, and moves nothing else', async () => {
    const { number, id, ids } = await paidSetOrder(ml);
    const all = await t.db
      .select({ id: fragrances.id, mg: fragrances.concentrateMg })
      .from(fragrances);
    const before = new Map(all.map((f) => [f.id, f.mg]));
    await fulfilTo(t, number, 'handed_to_bts');
    let total = 0;
    for (const f of await t.db
      .select({ id: fragrances.id, mg: fragrances.concentrateMg })
      .from(fragrances)) {
      const drop = before.get(f.id)! - f.mg;
      if (ids.includes(f.id)) {
        expect(drop).toBe(FILL_MG[ml]);
        total += drop;
      } else expect(drop).toBe(0);
    }
    expect(total).toBe(3 * FILL_MG[ml]);
    // each pick has one sale move of exactly one bottle of the set's size
    for (const fid of ids) {
      const sales = (await movesOf(fid)).filter((m) => m.kind === 'sale');
      expect(sales).toHaveLength(1);
      expect(sales[0]).toMatchObject({
        concentrateMg: -FILL_MG[ml],
        bottles: { [ml]: -1 },
        orderId: id,
      });
    }
    // no other fragrance has a move at all
    const moved = await t.db.select({ f: stockMoves.fragranceId }).from(stockMoves);
    expect(new Set(moved.map((m) => m.f))).toEqual(new Set(ids));
    // the ledger's sum is the concentrate drop
    const sum = (await Promise.all(ids.map(movesOf)))
      .flat()
      .reduce((a, m) => a + m.concentrateMg, 0);
    expect(sum).toBe(-3 * FILL_MG[ml]);
  });

  it('a parcel back from BTS gives the picks their liquid again', async () => {
    const { number, ids } = await paidSetOrder(ml);
    await fulfilTo(t, number, 'handed_to_bts');
    const manager = await t.managerSession();
    const res = await manager.client.admin.orders.cancel({
      params: { number },
      body: { expectedStatus: 'handed_to_bts', reason: 'not_collected_at_bts' },
    });
    expect(res.status).toBe(200);
    for (const fid of ids) expect(await concentrateMg(t, fid)).toBe(START);
  });

  it('a return flagged back to stock restores the picks; unflagged leaves them off', async () => {
    for (const back of [true, false]) {
      await t.reset();
      await t.seedCatalog();
      await giftSampleOff(t);
      await importBtsPoints(t.db, snapshot);
      owner = await t.ownerSession();
      const { number, ids } = await paidSetOrder(ml);
      await fulfilTo(t, number, 'delivered');
      const manager = await t.managerSession();
      const page = await manager.client.admin.orders.get({ params: { number } });
      if (page.status !== 200 || !page.body.returnPreview) throw new Error('order page');
      expect(page.body.returnPreview.lines).toHaveLength(1);
      const res = await manager.client.admin.orders.return({
        params: { number },
        body: {
          expectedStatus: 'delivered',
          reason: 'Не подошёл',
          lines: page.body.returnPreview.lines.map((l) => ({
            position: l.position,
            backToStock: back,
          })),
        },
      });
      expect(res.status).toBe(200);
      for (const fid of ids)
        expect(await concentrateMg(t, fid)).toBe(back ? START : START - FILL_MG[ml]);
    }
  });
});

/** The same order, but the last pick has no oil price. */
async function paidSetOrderWithoutOil(ml: 5 | 30) {
  const res = await owner.client.admin.sets.create({
    body: {
      name: { ru: 'Соберите сами', uz: 'Oʻzingiz yigʻing' },
      price: 300_000,
      vialMl: ml,
      builderSize: 3,
    },
  });
  if (res.status !== 201) throw new Error(`create: ${res.status}`);
  const all = await slugsOf(t, 200);
  const picks = all.slice(0, 3);
  const ids: number[] = [];
  for (const slug of all) await setConcentrateMg(t, slug, START);
  for (const [i, slug] of picks.entries()) {
    const id = await fragranceIdOf(t, slug);
    ids.push(id);
    await t.db
      .update(fragrances)
      .set({ oilPrice: i === 2 ? null : OILS[i]! })
      .where(eq(fragrances.id, id));
  }
  const buyer = await shopper(t, ali, '998901234567');
  await buyer.cart.addBuilder({ body: { slugs: picks, key: 'set-3', qty: 1 } });
  const order = await placeOrder(t, buyer);
  await pay(t, order.number);
  return { number: order.number, ids };
}
