import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { OrderStatus } from '@lummi/contracts';
import { certificates, eq, orders, outbox, settings, upgradeRights } from '@lummi/db';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { OrderStatusService, type TransitionActor } from '../src/order-status/order-status.service';
import { ReceiptsService } from '../src/receipts/receipts.service';
import { orderBody, samarkandPoint, shopper } from './harness/orders';
import { payWithCredit } from './harness/payments';
import { fragranceIdOf } from './harness/stock';
import { giftSampleOff } from './harness/gift-sample';
import { createTestApp, type TestApp } from './harness/test-app';
import type { TestUser } from './harness/sign-init-data';

const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/bts/bts-points.snapshot.json'), 'utf8'),
) as Snapshot;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  t.edges.clock.set(new Date('2026-11-09T10:00:00Z'));
  await t.reset();
  await t.seedCatalog();
  // the seed's concentrate would give each first order a 5 ml sample; not what these tests are about
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
});

const ali: TestUser = { id: 72, first_name: 'Ali', language_code: 'ru' };
const machine = () => t.app.get(OrderStatusService);
const staff = async (): Promise<TransitionActor> => ({
  type: 'staff',
  id: (await t.managerSession()).staff.id,
});

/** A small receipt screenshot for the intake. */
const RECEIPT_IMAGE = sharp({
  create: { width: 300, height: 600, channels: 3, background: '#ffffff' },
})
  .png()
  .toBuffer();

/** The same walk the status-machine tests use: every step a real `transition()`. */
async function walkTo(number: number, status: Exclude<OrderStatus, 'awaiting_payment'>) {
  const [order] = await t.db.select().from(orders).where(eq(orders.number, number));
  const { id, customerId } = order!;
  // the receipt goes in as the shopper sends it (#28): the intake records it and makes the move
  const sent = await t.app
    .get(ReceiptsService)
    .submit(customerId, number, await RECEIPT_IMAGE, { fileName: null, source: 'miniapp' });
  if (sent.kind !== 'submitted') throw new Error(`submit_receipt: ${sent.kind}`);
  if (status === 'receipt_review') return id;
  // the money arrives and the receipt AI confirms it (#32): the only way to «Оплата подтверждена»
  await payWithCredit(t, order!, sent.receipt.id);
  if (status === 'payment_confirmed') return id;
  const manager = await staff();
  const path = [
    ['accepted', 'accept', manager, undefined],
    ['assembling', 'start_assembly', manager, undefined],
    ['handed_to_bts', 'hand_to_bts', manager, { trackingNumber: 'BTS 4471 0098' }],
    ['delivered', 'deliver', manager, undefined],
  ] as const;
  let from: OrderStatus = 'payment_confirmed';
  for (const [to, action, actor, payload] of path) {
    const out = await machine().transition(id, action, actor, from, payload as never);
    if (out.kind !== 'done') throw new Error(`${action}: ${out.kind}`);
    if (to === status) return id;
    from = to;
  }
  throw new Error(`no path to ${status}`);
}

/** A Discovery set order (`discovery` boxes) and/or a builder order (`builder` sets) as a shopper. */
async function place(opts: {
  discovery?: number;
  setKey?: string;
  builder?: { slugs: string[]; qty: number };
}) {
  const client = await shopper(t, ali, '998901234567');
  const point = await samarkandPoint(t);
  if (opts.discovery)
    await client.cart.addDiscovery({ body: { qty: opts.discovery, key: opts.setKey } });
  if (opts.builder) await client.cart.addBuilder({ body: opts.builder });
  const checkout = await client.checkout.get({ query: { regionId: point.regionId } });
  if (checkout.status !== 200) throw new Error(`checkout ${checkout.status}`);
  const res = await client.orders.create({
    body: orderBody(point.id, checkout.body.quote.total),
  });
  if (res.status !== 201) throw new Error(`order ${res.status}`);
  return { client, number: res.body.number };
}

const clubOn = async () => {
  await t.db
    .insert(settings)
    .values({ key: 'club.enabled', value: true, updatedAt: t.edges.clock.now() })
    .onConflictDoUpdate({ target: settings.key, set: { value: true } });
  // the welcome gift is tested on its own (club-bonus); a balance would change these quotes
  await t.db
    .insert(settings)
    .values({ key: 'club.welcome.points', value: 0, updatedAt: t.edges.clock.now() })
    .onConflictDoUpdate({ target: settings.key, set: { value: 0 } });
};
const certOf = async () => (await t.db.select().from(certificates))[0];

describe('the Discovery set certificate (TZ Etap 2 §2.3; ADR 0050)', () => {
  it('«Доставлен» gives 50 000 for 30 days, from the order, instead of the percent right', async () => {
    await clubOn();
    const { number } = await place({ discovery: 1 });
    const id = await walkTo(number, 'delivered');
    const cert = await certOf();
    expect(cert).toMatchObject({
      source: 'discovery_order',
      sourceOrderId: id,
      amount: 50_000,
      usedByOrderId: null,
      closedAt: null,
    });
    // issued on 9 Nov (Tashkent): works through 9 Dec, ends at 00:00 on 10 Dec
    expect(cert!.expiresAt.toISOString()).toBe('2026-12-09T19:00:00.000Z');
    expect(await t.db.select().from(upgradeRights)).toHaveLength(0);
    // and the shopper is told with the delivery message, not left to find it in the profile
    const delivered = (await t.db.select().from(outbox)).filter((m) => /доставлен/i.test(m.text));
    expect(delivered).toHaveLength(1);
    expect(delivered[0]!.text).toMatch(/сертификат LUMMI Club на 50\D000\sсум — до 9 декабря/);
  });

  it('is not given for a full-volume set, which is no Discovery set (ADR 0067)', async () => {
    await clubOn();
    const list = await (await shopper(t, ali, '998901234567')).catalog.list();
    if (list.status !== 200) throw new Error(`list ${list.status}`);
    const ids: number[] = [];
    for (const f of list.body.items.slice(0, 2)) ids.push(await fragranceIdOf(t, f.slug));
    const owner = await t.ownerSession();
    const set = await owner.client.admin.sets.create({
      body: {
        name: { ru: 'His & Hers', uz: 'His & Hers' },
        vialMl: 30,
        price: 349_000,
        composition: ids,
      },
    });
    if (set.status !== 201) throw new Error(`create ${set.status}`);
    const { number } = await place({ discovery: 1, setKey: set.body.key });
    await walkTo(number, 'delivered');
    expect(await t.db.select().from(certificates)).toHaveLength(0);
  });

  it('is one per customer, however many sets they buy', async () => {
    await clubOn();
    const { number } = await place({ discovery: 2 });
    await walkTo(number, 'delivered');
    expect(await t.db.select().from(certificates)).toHaveLength(1);
  });

  it('is not given while the Club is off: the percent right stays', async () => {
    const { number } = await place({ discovery: 1 });
    await walkTo(number, 'delivered');
    expect(await certOf()).toBeUndefined();
    expect((await t.db.select().from(upgradeRights)).map((r) => r.source)).toEqual(['set']);
  });

  it('is not given for an order placed before the Club was switched on', async () => {
    const { number } = await place({ discovery: 1 });
    await clubOn();
    await walkTo(number, 'delivered');
    expect(await certOf()).toBeUndefined();
    expect(await t.db.select().from(upgradeRights)).toHaveLength(1);
  });

  it('is closed when its source order is returned', async () => {
    await clubOn();
    const { number } = await place({ discovery: 1 });
    const id = await walkTo(number, 'delivered');
    const out = await machine().transition(id, 'return', await staff(), 'delivered', {
      reason: 'Не подошёл',
      lines: [{ position: 0, backToStock: true }],
    });
    expect(out.kind).toBe('done');
    expect((await certOf())!.closedAt).not.toBeNull();
  });
});
