import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  auditLog,
  certificates,
  customers,
  discoverySet,
  eq,
  asc,
  orderEvents,
  orders,
  outbox,
  pointsEntries,
  pointsLots,
  settings,
  volumes,
  fragrances,
  and,
} from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { pointsBalances } from '../src/club/points';
import { WorkerRuntime } from '../src/worker/runtime';
import { giftSampleOff } from './harness/gift-sample';
import { cancelByStaff, fulfilTo, orderRow, pay, placeOrder, returnWhole } from './harness/fulfilment';
import { samarkandPoint, shopper, slugs as slugsOf } from './harness/orders';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type StaffSession, type TestApp } from './harness/test-app';

/* QA, Etap 2 blocks 1 and 2, hand-computed so'm figures. Seed prices: 10 ml 69 000, 30 ml 149 000,
 * 50 ml 219 000, main Discovery set 299 000, delivery 25 000, free from 250 000. */
const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/bts/bts-points.snapshot.json'), 'utf8'),
) as Snapshot;

let t: TestApp;
let owner: StaffSession;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const tick = () => t.app.get(WorkerRuntime).tick();
const T0 = new Date('2026-12-08T10:00:00Z');
beforeEach(async () => {
  t.edges.clock.set(T0);
  await t.reset();
  await t.seedCatalog();
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
  owner = await t.ownerSession();
  await t.db.insert(settings).values({ key: 'club.welcome.points', value: 0, updatedAt: new Date('2026-12-01T00:00:00Z') });
});

let nextId = 5000;
async function newShopper() {
  const id = nextId++;
  const user: TestUser = { id, first_name: 'Q', language_code: 'ru' };
  const c = await shopper(t, user, `9989011${String(id).padStart(5, '0')}`);
  const me = await c.me.get();
  if (me.status !== 200) throw new Error('me');
  return { c, id: me.body.id, user };
}
type Sh = Awaited<ReturnType<typeof newShopper>>;
const slug = async (n = 0) => (await slugsOf(t, n + 1))[n]!;
async function setSetting(key: string, value: unknown) {
  const res = await owner.client.admin.settings.update({ params: { key } as never, body: { value } as never });
  if (res.status !== 200) throw new Error(`setting ${key}: ${res.status} ${JSON.stringify(res.body)}`);
}
async function lot(customerId: number, amount: number, expiresInDays = 100, kind: 'manual' | 'welcome' = 'manual') {
  const [row] = await t.db
    .insert(pointsLots)
    .values({
      customerId,
      kind,
      amount,
      remaining: amount,
      availableAt: new Date(t.edges.clock.now().getTime() - DAY),
      expiresAt: new Date(t.edges.clock.now().getTime() + expiresInDays * DAY),
    })
    .returning();
  return row!;
}
const cart = async (s: Sh) => {
  const r = await s.c.cart.get();
  if (r.status !== 200) throw new Error('cart');
  return r.body;
};
async function add(s: Sh, sl: string, ml: 10 | 30 | 50, qty = 1) {
  const r = await s.c.cart.addLine({ body: { slug: sl, ml, qty } });
  if (r.status !== 200) throw new Error(`add ${r.status}`);
}
async function uzumCert(customerId: number) {
  const { certificateCodes } = await import('@lummi/db');
  const [code] = await t.db.insert(certificateCodes).values({ code: `C${customerId}`, amount: 50_000, validDays: 30, activationLimit: 5 }).returning();
  await t.db.insert(certificates).values({ customerId, source: 'uzum_code', codeId: code!.id, amount: 50_000, issuedAt: T0, expiresAt: new Date(T0.getTime() + 30 * DAY) });
}
async function clubOn(at = T0) {
  await t.db
    .insert(settings)
    .values({ key: 'club.enabled', value: true, updatedAt: at })
    .onConflictDoUpdate({ target: settings.key, set: { value: true, updatedAt: at } });
}
async function autoDeliverOn(at: Date) {
  await t.db
    .insert(settings)
    .values({ key: 'orders.autoDeliver', value: true, updatedAt: at })
    .onConflictDoUpdate({ target: settings.key, set: { value: true, updatedAt: at } });
}
async function lotsOf(customerId: number) {
  return t.db.select().from(pointsLots).where(eq(pointsLots.customerId, customerId)).orderBy(asc(pointsLots.id));
}

describe('1. auto Доставлен (ADR 0049)', () => {
  async function handed(s: Sh, sl: string) {
    const o = await (async () => {
      await add(s, sl, 10);
      return placeOrder(t, s.c);
    })();
    await pay(t, o.number);
    await fulfilTo(t, o.number, 'handed_to_bts');
    return o.number;
  }
  it('A1 off by default: 200 h later still handed_to_bts', async () => {
    const s = await newShopper();
    const n = await handed(s, await slug());
    t.edges.clock.advance(200 * HOUR);
    await tick();
    expect((await orderRow(t, n)).status).toBe('handed_to_bts');
  });
  it('A2 via real settings API: on; 71h59 no, 72h yes, system actor, audit, history once', async () => {
    const s = await newShopper();
    await autoDeliverOn(t.edges.clock.now());
    const n = await handed(s, await slug());
    t.edges.clock.advance(72 * HOUR - 60_000);
    await tick();
    expect((await orderRow(t, n)).status).toBe('handed_to_bts');
    t.edges.clock.advance(60_000);
    await tick();
    await tick();
    const o = await orderRow(t, n);
    expect(o.status).toBe('delivered');
    const ev = (await t.db.select().from(orderEvents).where(eq(orderEvents.orderId, o.id))).filter((e) => e.toStatus === 'delivered');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ actorType: 'system', actorId: null });
    const a = await t.db.select().from(auditLog).where(eq(auditLog.action, 'order.delivered'));
    expect(a.map((x) => [x.actorType, x.actorId])).toEqual([['system', null]]);
    // the customer was told (outbox message for this chat)
    const msgs = await t.db.select().from(outbox);
    expect(msgs.some((m) => m.chatId === s.user.id)).toBe(true);
  });
  it('A3 a parcel handed over before the switch is never auto-delivered; off/on moves cutoff forward', async () => {
    const s = await newShopper();
    const before = await handed(s, await slug());
    t.edges.clock.advance(5 * HOUR);
    await autoDeliverOn(t.edges.clock.now());
    const s2 = await newShopper();
    const after = await handed(s2, await slug(1));
    t.edges.clock.advance(HOUR);
    await t.db.update(settings).set({ value: false }).where(eq(settings.key, 'orders.autoDeliver'));
    t.edges.clock.advance(HOUR);
    await autoDeliverOn(t.edges.clock.now()); // cutoff now later than `after`'s handover
    t.edges.clock.advance(300 * HOUR);
    await tick();
    expect((await orderRow(t, before)).status).toBe('handed_to_bts');
    expect((await orderRow(t, after)).status).toBe('handed_to_bts');
  });
  it('A4 «не получил» manual return: is there any delivered -> handed_to_bts move?', async () => {
    const s = await newShopper();
    const n = await handed(s, await slug());
    await fulfilTo(t, n, 'delivered');
    const m = await t.managerSession();
    const res = await fetch(`${t.baseUrl}/admin/orders/${n}/fulfil`, {
      method: 'POST',
      headers: { cookie: m.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'return_to_bts', expectedStatus: 'delivered' }),
    });
    console.log('A4 revert action status', res.status);
    expect(res.status).toBe(400); // documented gap: no such move (ADR 0049)
  });
});

describe('2. one discount OR points (ADR 0051)', () => {
  it('B1 cap 30 %: 10 ml 69 000, balance 100 000 -> points 20 700, delivery 25 000, total 73 300; spend entry; cancel gives back', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    const l = await lot(s.id, 100_000);
    await add(s, await slug(), 10);
    const q = (await cart(s)).quote;
    expect(q).toMatchObject({ discount: { type: 'points', amount: 20_700 }, deliveryFee: 25_000, total: 73_300 });
    const o = await placeOrder(t, s.c);
    expect([o.discountAmount, o.total]).toEqual([20_700, 73_300]);
    expect((await t.db.select().from(pointsLots).where(eq(pointsLots.id, l.id)))[0]!.remaining).toBe(79_300);
    const e = await t.db.select().from(pointsEntries).where(eq(pointsEntries.orderId, o.id));
    expect(e.map((x) => [x.kind, x.delta, x.lotId, x.actorType])).toEqual([['spend', -20_700, l.id, 'customer']]);
    await cancelByStaff(t, o.number);
    expect((await t.db.select().from(pointsLots).where(eq(pointsLots.id, l.id)))[0]!.remaining).toBe(100_000);
    const e2 = await t.db.select().from(pointsEntries).where(eq(pointsEntries.orderId, o.id));
    expect(e2.map((x) => [x.kind, x.delta])).toContainEqual(['release', 20_700]);
  });
  it('B2 welcome points need an order >= 150 000: 69 000 -> none; 3x10 ml = 207 000 -> 5 000 off, total 227 000', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await lot(s.id, 5_000, 60, 'welcome');
    await add(s, await slug(), 10, 1);
    expect((await cart(s)).quote.discount).toBeNull();
    await add(s, await slug(), 10, 2);
    const q = (await cart(s)).quote;
    expect(q).toMatchObject({ itemsSubtotal: 207_000, discount: { type: 'points', amount: 5_000 }, deliveryFee: 25_000, total: 227_000 });
  });
  it('B3 welcome + regular on a small order: only regular counts (10 000 of 20 700 cap)', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await lot(s.id, 5_000, 60, 'welcome');
    await lot(s.id, 10_000, 100);
    await add(s, await slug(), 10);
    expect((await cart(s)).quote).toMatchObject({ discount: { type: 'points', amount: 10_000 }, total: 69_000 - 10_000 + 25_000 });
  });
  it('B4 expired lot not revived on cancel; unexpired lot restored', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    const a = await lot(s.id, 20_700, 2); // expires first
    const b = await lot(s.id, 100_000, 100);
    await add(s, await slug(), 10);
    const o = await placeOrder(t, s.c);
    expect(o.discountAmount).toBe(20_700);
    expect((await lotsOf(s.id)).map((x) => [x.id, x.remaining])).toEqual([[a.id, 0], [b.id, 100_000]]);
    t.edges.clock.advance(3 * DAY);
    await cancelByStaff(t, o.number);
    const after = await lotsOf(s.id);
    expect(after.map((x) => [x.id, x.remaining])).toEqual([[a.id, 0], [b.id, 100_000]]);
    expect((await pointsBalances(t.db, s.id, t.edges.clock.now())).regular).toBe(100_000);
  });
  it('B5 promo wins over cheaper points; switch to points then only points count', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await lot(s.id, 100_000);
    const pr = await owner.client.admin.promoCodes.create({
      body: { code: 'QA10', kind: 'percent', percent: 10, amount: null, maxDiscount: null, expiresOn: null, minOrderTotal: null, totalLimit: null, perCustomerLimit: null, newCustomersOnly: false, appliesToMarkedDown: false, active: true },
    });
    expect(pr.status).toBe(201);
    await add(s, await slug(), 50);
    expect((await cart(s)).quote).toMatchObject({ discount: { type: 'points', amount: 65_700 }, total: 178_300 });
    const ap = await s.c.cart.applyPromoCode({ body: { code: 'QA10' } as never });
    expect(ap.status).toBe(200);
    expect((await cart(s)).quote).toMatchObject({ discount: { type: 'promo_code', amount: 21_900 }, total: 197_100 + 25_000 });
    const ch = await s.c.cart.chooseDiscount({ body: { type: 'points' } });
    expect(ch.status).toBe(200);
    expect((await cart(s)).quote).toMatchObject({ discount: { type: 'points', amount: 65_700 }, total: 178_300 });
    const o = await placeOrder(t, s.c);
    expect([o.discountAmount, o.total]).toEqual([65_700, 178_300]);
  });
  it('B6 certificate vs points: balance 20 000 -> certificate (194 000) beats points (224 000); balance 100 000 -> points; certificate never on 10 ml', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await uzumCert(s.id);
    const small = await lot(s.id, 20_000);
    await add(s, await slug(), 50);
    expect((await cart(s)).quote).toMatchObject({ discount: { type: 'certificate', amount: 50_000 }, total: 194_000 });
    await t.db.update(pointsLots).set({ amount: 100_000, remaining: 100_000 }).where(eq(pointsLots.id, small.id));
    expect((await cart(s)).quote).toMatchObject({ discount: { type: 'points', amount: 65_700 }, total: 178_300 });
  });
  it('B7 certificate not on a 10 ml or set; TZ example 50 ml at 299 000 -> 249 000, delivery free', async () => {
    const s = await newShopper();
    await uzumCert(s.id);
    await add(s, await slug(), 10);
    expect((await cart(s)).quote.discount).toBeNull();
    const [f] = await t.db.select().from(fragrances).where(eq(fragrances.slug, await slug(1)));
    await t.db.update(volumes).set({ price: 299_000 }).where(and(eq(volumes.fragranceId, f!.id), eq(volumes.ml, 50)));
    await add(s, await slug(1), 50);
    const q = (await cart(s)).quote;
    expect(q).toMatchObject({ discount: { type: 'certificate', amount: 50_000 }, deliveryFee: 0 });
    // 10 ml (69 000) + 50 ml (299 000) = 368 000 - 50 000 = 318 000
    expect(q.total).toBe(318_000);
  });
  it('B8 tampered confirmedTotal / confirmedDiscount is refused', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await lot(s.id, 100_000);
    await add(s, await slug(), 10);
    const point = await samarkandPoint(t);
    const res = await s.c.orders.create({
      body: { recipientName: 'A B', recipientPhone: '+998901234567', delivery: { kind: 'point', pointId: point.id }, consent: true, confirmedTotal: 1_000, confirmedDiscount: { type: 'points', amount: 68_000 } as never, idempotencyKey: crypto.randomUUID() },
    });
    console.log('B8 status', res.status);
    expect(res.status).not.toBe(201);
    expect((await orders_count()) ).toBe(0);
  });
});
async function orders_count() {
  return (await t.db.select().from(orders)).length;
}

describe('3. sets', () => {
  it('C1 main Discovery set 299 000 delivered issues a 50 000 certificate once; returning source closes it', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    const r = await s.c.cart.addDiscovery({ body: { qty: 1 } });
    expect(r.status).toBe(200);
    expect((await cart(s)).quote).toMatchObject({ itemsSubtotal: 299_000, deliveryFee: 0, total: 299_000, discount: null });
    const o = await placeOrder(t, s.c);
    await pay(t, o.number);
    await fulfilTo(t, o.number, 'delivered');
    const certs = await t.db.select().from(certificates).where(eq(certificates.customerId, s.id));
    expect(certs).toHaveLength(1);
    expect(certs[0]).toMatchObject({ amount: 50_000, source: 'discovery_order' });
    console.log('C1 cert', certs[0]!.issuedAt, certs[0]!.expiresAt);
    // second discovery delivered -> still one
    await s.c.cart.addDiscovery({ body: { qty: 1 } });
    const o2 = await placeOrder(t, s.c);
    await pay(t, o2.number);
    await fulfilTo(t, o2.number, 'delivered');
    expect(await t.db.select().from(certificates).where(eq(certificates.customerId, s.id))).toHaveLength(1);
    await returnWhole(t, o.number, 'qa');
    const c2 = await t.db.select().from(certificates).where(eq(certificates.customerId, s.id));
    expect(c2[0]!.closedAt).not.toBeNull();
  });
  it('C2 owner pair of 30 ml bottles: price 250 000; order reserves/ships it; ADR 0048', async () => {
    const [a, b] = await slugsOf(t, 2);
    const ids = await t.db.select({ id: fragrances.id, slug: fragrances.slug }).from(fragrances);
    const comp = ids.filter((x) => x.slug === a || x.slug === b).map((x) => x.id);
    const res = await owner.client.admin.sets.create({ body: { name: { ru: 'His & Hers', uz: 'His & Hers' }, price: 250_000, vialMl: 30, composition: comp } });
    expect(res.status).toBe(201);
    const key = res.status === 201 ? res.body.key : '';
    await t.db.update(discoverySet).set({ onHand: 3 }).where(eq(discoverySet.key, key));
    const s = await newShopper();
    const add1 = await s.c.cart.addDiscovery({ body: { qty: 2, key } });
    expect(add1.status).toBe(200);
    // 2 x 250 000 = 500 000, free delivery
    expect((await cart(s)).quote).toMatchObject({ itemsSubtotal: 500_000, deliveryFee: 0, total: 500_000 });
    const o = await placeOrder(t, s.c);
    expect(o.total).toBe(500_000);
    const [set] = await t.db.select().from(discoverySet).where(eq(discoverySet.key, key));
    expect(set!.onHand).toBe(3);
    // a third box is not for sale
    const more = await s.c.cart.addDiscovery({ body: { qty: 5, key } });
    console.log('C2 add more status', more.status);
    await cancelByStaff(t, o.number);
    const [set2] = await t.db.select().from(discoverySet).where(eq(discoverySet.key, key));
    expect(set2!.onHand).toBe(3);
  });
  it('C3 constructor of 3 x 10 ml at 300 000: order total 300 000 free delivery; wrong count / duplicates refused; 30 ml pick without liquid refused', async () => {
    const mk = await owner.client.admin.sets.create({ body: { name: { ru: 'Сами', uz: 'Oʻzi' }, price: 300_000, vialMl: 10, builderSize: 3 } });
    expect(mk.status).toBe(201);
    const key = mk.status === 201 ? mk.body.key : '';
    const [a, b, c3] = await slugsOf(t, 3);
    const s = await newShopper();
    const bad = await s.c.cart.addBuilder({ body: { slugs: [a!, b!], key, qty: 1 } });
    console.log('C3 two picks status', bad.status);
    expect(bad.status).not.toBe(200);
    const good = await s.c.cart.addBuilder({ body: { slugs: [a!, b!, c3!], key, qty: 1 } });
    expect(good.status).toBe(200);
    expect((await cart(s)).quote).toMatchObject({ itemsSubtotal: 300_000, deliveryFee: 0, total: 300_000 });
    const o = await placeOrder(t, s.c);
    expect(o.total).toBe(300_000);
    // 30 ml constructor, one pick has no 30 ml liquid
    const mk30 = await owner.client.admin.sets.create({ body: { name: { ru: 'Сами30', uz: 'Oʻzi30' }, price: 400_000, vialMl: 30, builderSize: 2 } });
    const key30 = mk30.status === 201 ? mk30.body.key : '';
    const { setConcentrateMg } = await import('./harness/stock');
    await setConcentrateMg(t, a!, 100);
    const s2 = await newShopper();
    const r30 = await s2.c.cart.addBuilder({ body: { slugs: [a!, b!], key: key30, qty: 1 } });
    console.log('C3 30ml w/o liquid status', r30.status);
    expect(r30.status).not.toBe(200);
  });
});

describe('4. LUMMI Club', () => {
  it('D1 accrual: 3x50 ml = 657 000 delivered -> lot floor(5 %) = 32 850 arriving in 7 d; gated before; tier -> gold; next order 7 %', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await add(s, await slug(), 50, 3);
    const o = await placeOrder(t, s.c);
    expect(o.total).toBe(657_000);
    await pay(t, o.number);
    await fulfilTo(t, o.number, 'delivered');
    await tick();
    const lots = (await lotsOf(s.id)).filter((l) => l.kind === 'purchase');
    expect(lots).toHaveLength(1);
    expect(lots[0]).toMatchObject({ amount: 32_850, percent: 5 });
    expect(lots[0]!.availableAt.getTime() - t.edges.clock.now().getTime()).toBe(7 * DAY);
    expect((await pointsBalances(t.db, s.id, new Date(t.edges.clock.now().getTime() + 6 * DAY))).regular).toBe(0);
    expect((await pointsBalances(t.db, s.id, new Date(t.edges.clock.now().getTime() + 7 * DAY))).regular).toBe(32_850);
    // tier sweep next day
    t.edges.clock.set(new Date('2026-12-09T22:02:00Z')); // 03:05 Tashkent, club.tierHour = 3
    await tick();
    await tick();
    s.c = (await t.signIn(s.user)).client;
    const [cu] = await t.db.select().from(customers).where(eq(customers.id, s.id));
    console.log('D1 tier', cu!.clubTier);
    expect(cu!.clubTier).toBe('gold');
    // 30 ml (149 000) -> 7 % = 10 430; (points on balance maybe) so check order's clubPercent
    await add(s, await slug(), 30, 1);
    const o2 = await placeOrder(t, s.c);
    expect(o2.clubPercent).toBe(7);
  });
  it('D1b percent frozen at placement; 7 x 50 ml = 1 533 000 -> signature 10 %', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await add(s, await slug(), 50, 7);
    const o1 = await placeOrder(t, s.c);
    expect(o1.total).toBe(1_533_000);
    await add(s, await slug(1), 10, 1);
    const o2 = await placeOrder(t, s.c); // placed while still tier club
    await pay(t, o1.number);
    await fulfilTo(t, o1.number, 'delivered');
    await pay(t, o2.number);
    await fulfilTo(t, o2.number, 'delivered');
    t.edges.clock.set(new Date('2026-12-09T22:02:00Z'));
    await tick();
    await tick();
    s.c = (await t.signIn(s.user)).client;
    const [cu] = await t.db.select().from(customers).where(eq(customers.id, s.id));
    expect(cu!.clubTier).toBe('signature');
    expect((await orderRow(t, o2.number)).clubPercent).toBe(5);
    const lots = (await lotsOf(s.id)).filter((l) => l.kind === 'purchase');
    expect(lots.map((l) => [l.amount, l.percent]).sort()).toEqual([[3_450, 5], [76_650, 5]].sort());
    await add(s, await slug(2), 10, 1);
    const o3 = await placeOrder(t, s.c);
    expect(o3.clubPercent).toBe(10);
  });
  it('D2 orders delivered before the Club switch earn nothing', async () => {
    const s = await newShopper();
    await add(s, await slug(), 10);
    const o = await placeOrder(t, s.c);
    await pay(t, o.number);
    await fulfilTo(t, o.number, 'delivered');
    await clubOn(new Date(t.edges.clock.now().getTime() + HOUR));
    t.edges.clock.advance(2 * HOUR);
    await tick();
    expect((await lotsOf(s.id)).filter((l) => l.kind === 'purchase')).toHaveLength(0);
  });
  it('D3 points earned on goods after discount: 50 ml with points 65 700 -> base 153 300 -> 7 665', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await lot(s.id, 100_000);
    await add(s, await slug(), 50);
    const o = await placeOrder(t, s.c);
    expect(o.discountAmount).toBe(65_700);
    await pay(t, o.number);
    await fulfilTo(t, o.number, 'delivered');
    await tick();
    const p = (await lotsOf(s.id)).filter((l) => l.kind === 'purchase');
    expect(p[0]!.amount).toBe(7_665);
  });
  it('D4 return of delivered order takes its points back / never negative', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await add(s, await slug(), 50);
    const o = await placeOrder(t, s.c);
    await pay(t, o.number);
    await fulfilTo(t, o.number, 'delivered');
    await tick();
    t.edges.clock.advance(8 * DAY);
    await returnWhole(t, o.number, 'qa');
    const all = await lotsOf(s.id);
    const ent = await t.db.select().from(pointsEntries).where(eq(pointsEntries.customerId, s.id));
    console.log('D4 lots', all.map((l) => [l.kind, l.amount, l.remaining]), ent.map((e) => [e.kind, e.delta, e.actorType]));
    expect((await pointsBalances(t.db, s.id, t.edges.clock.now())).regular).toBe(0);
  });
  it('D5 review bonus 5 000 once; rating alone nothing', async () => {
    const { grantReviewPoints } = await import('../src/club/bonus');
    const { reviews } = await import('@lummi/db');
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await add(s, await slug(), 10);
    const o = await placeOrder(t, s.c);
    await pay(t, o.number);
    await fulfilTo(t, o.number, 'delivered');
    const [r] = await t.db.insert(reviews).values({ orderId: o.id, customerId: s.id, rating: 5, comment: 'ok', step: 'done', published: true } as never).returning();
    const mgr = await t.managerSession();
    expect(await t.db.transaction((tx) => grantReviewPoints(tx, r!.id, mgr.staff.id, t.edges.clock.now()))).toBe(true);
    const rl = (await lotsOf(s.id)).filter((l) => l.kind === 'review');
    expect(rl[0]).toMatchObject({ amount: 5_000 });
  });
  it('D6 Uzum LUMMI50: new customer yes, customer with an order no, limit', async () => {
    const { certificateCodes } = await import('@lummi/db');
    const { redeemCertificateCode } = await import('../src/club/certificate-codes');
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    await t.db.insert(certificateCodes).values({ code: 'LUMMI50', amount: 50_000, validDays: 30, activationLimit: 1 });
    const a = await newShopper();
    const b = await newShopper();
    const c = await newShopper();
    await add(c, await slug(), 10);
    await placeOrder(t, c.c);
    const rc = await redeemCertificateCode(t.db, c.id, 'LUMMI50', T0);
    console.log('D6 with order', JSON.stringify(rc));
    expect(rc.result).not.toBe('issued');
    const ra = await redeemCertificateCode(t.db, a.id, 'lummi50', T0);
    expect(ra.result).toBe('issued');
    const rb = await redeemCertificateCode(t.db, b.id, 'LUMMI50', T0);
    console.log('D6 over limit', JSON.stringify(rb));
    expect(rb.result).not.toBe('issued');
    const [ce] = await t.db.select().from(certificates).where(eq(certificates.customerId, a.id));
    expect(ce!.expiresAt.getTime() - T0.getTime()).toBeGreaterThanOrEqual(30 * DAY - 1);
  });
  it('E1 no owner-only data in customer responses', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await lot(s.id, 50_000);
    await add(s, await slug(), 10);
    const o = await placeOrder(t, s.c);
    const bodies = [
      JSON.stringify((await s.c.orders.get({ params: { number: o.number } })).body),
      JSON.stringify((await s.c.orders.list({ query: {} as never })).body),
      JSON.stringify((await s.c.cart.get()).body),
      JSON.stringify((await s.c.me.club()).body),
      JSON.stringify((await s.c.me.get()).body),
    ].join('\n');
    const bad = bodies.match(/"[A-Za-z_]*(cost|profit|margin|actor|auditLog|concentrate|costPrice)[A-Za-z_]*"/gi);
    console.log('E1 suspicious keys', bad);
    expect(bad).toBeNull();
  });
});

describe('5. cross-block', () => {
  it('F1 auto-delivered Discovery order (club on): certificate + points lot start from the system delivery', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await autoDeliverOn(t.edges.clock.now());
    await s.c.cart.addDiscovery({ body: { qty: 1 } });
    const o = await placeOrder(t, s.c);
    await pay(t, o.number);
    await fulfilTo(t, o.number, 'handed_to_bts');
    t.edges.clock.advance(72 * HOUR);
    await tick();
    await tick();
    expect((await orderRow(t, o.number)).status).toBe('delivered');
    const certs = await t.db.select().from(certificates).where(eq(certificates.customerId, s.id));
    expect(certs).toHaveLength(1);
    expect(certs[0]!.issuedAt.getTime()).toBe(t.edges.clock.now().getTime());
    const p = (await lotsOf(s.id)).filter((l) => l.kind === 'purchase');
    // 299 000 x 5 % = 14 950, 7 days from the auto delivery
    expect(p[0]).toMatchObject({ amount: 14_950 });
    expect(p[0]!.availableAt.getTime() - t.edges.clock.now().getTime()).toBe(7 * DAY);
  });
  it('F2 return of an order paid with points: spent points go back, earned ones are clawed back', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    const l = await lot(s.id, 100_000);
    await add(s, await slug(), 50);
    const o = await placeOrder(t, s.c);
    expect(o.discountAmount).toBe(65_700);
    await pay(t, o.number);
    await fulfilTo(t, o.number, 'delivered');
    await tick();
    await returnWhole(t, o.number, 'qa');
    const ls = await lotsOf(s.id);
    console.log('F2', ls.map((x) => [x.kind, x.amount, x.remaining]));
    expect(ls.find((x) => x.id === l.id)!.remaining).toBe(100_000);
    expect((await pointsBalances(t.db, s.id, new Date(t.edges.clock.now().getTime() + 8 * DAY))).regular).toBe(100_000);
    const ent = await t.db.select().from(pointsEntries).where(eq(pointsEntries.customerId, s.id));
    expect(ent.every((e) => e.actorType)).toBe(true);
  });
  it('F3 two orders cannot spend the same points: balance 25 000 -> 20 700 then 4 300', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await lot(s.id, 25_000);
    await add(s, await slug(), 10);
    const o1 = await placeOrder(t, s.c);
    await add(s, await slug(1), 10);
    expect((await cart(s)).quote.discount).toMatchObject({ type: 'points', amount: 4_300 });
    const o2 = await placeOrder(t, s.c);
    expect([o1.discountAmount, o2.discountAmount]).toEqual([20_700, 4_300]);
    expect((await lotsOf(s.id))[0]!.remaining).toBe(0);
  });
  it('F4 welcome points via the real registration: 5 000 for 60 days, only after the switch', async () => {
    await t.db.update(settings).set({ value: 5000 }).where(eq(settings.key, 'club.welcome.points'));
    await clubOn(T0);
    const s = await newShopper();
    const l = await lotsOf(s.id);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ kind: 'welcome', amount: 5_000 });
    expect(l[0]!.expiresAt.getTime() - T0.getTime()).toBe(60 * DAY);
  });
  it('F5 a delivered points order cannot be cancelled by staff', async () => {
    await clubOn(new Date('2026-12-01T00:00:00Z'));
    const s = await newShopper();
    await lot(s.id, 50_000);
    await add(s, await slug(), 10);
    const o = await placeOrder(t, s.c);
    await pay(t, o.number);
    await fulfilTo(t, o.number, 'delivered');
    const m = await t.managerSession();
    const res = await m.client.admin.orders.cancel({ params: { number: o.number }, body: { expectedStatus: 'delivered', reason: 'customer_refused' } });
    console.log('F5 cancel delivered status', res.status);
    expect(res.status).not.toBe(200);
  });
});
