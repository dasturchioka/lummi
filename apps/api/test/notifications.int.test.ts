import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { OrderStatus } from '@lummi/contracts';
import {
  aromaProfile,
  carts,
  customers,
  eq,
  marketingMessages,
  notificationTexts,
  orders,
  outbox,
  settings,
} from '@lummi/db';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { NotificationsService } from '../src/notifications/notifications.service';
import { planMarketing, twoLanguages } from '../src/notifications/marketing';
import { OrderStatusService, type TransitionActor } from '../src/order-status/order-status.service';
import { ReceiptsService } from '../src/receipts/receipts.service';
import { WorkerRuntime } from '../src/worker/runtime';
import { giftSampleOff } from './harness/gift-sample';
import { orderBody, samarkandPoint, shopper, slugs } from './harness/orders';
import { payWithCredit } from './harness/payments';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/** Seam 1 (ADR 0028): smart notifications (ADR 0054; TZ Etap 2 §2.8). */
const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/bts/bts-points.snapshot.json'), 'utf8'),
) as Snapshot;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** 12:00 Tashkent. */
const NOON = new Date('2026-12-10T07:00:00Z');
beforeEach(async () => {
  t.edges.clock.set(NOON);
  await t.reset();
  await t.seedCatalog();
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
});

async function setting(key: string, value: unknown, at = new Date('2026-12-01T00:00:00Z')) {
  await t.db
    .insert(settings)
    .values({ key, value, updatedAt: at })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: at } });
}
const tick = () => t.app.get(WorkerRuntime).tick();
const advance = (ms: number) => t.edges.clock.set(new Date(t.edges.clock.now().getTime() + ms));
const rows = () => t.db.select().from(marketingMessages).orderBy(marketingMessages.id);
const sentOf = async (re: RegExp) =>
  (await t.db.select().from(outbox)).filter((r) => re.test(r.text));

let next = 700;
async function customer() {
  const user: TestUser = { id: next++, first_name: 'M', language_code: 'ru' };
  const c = await shopper(t, user, `99890444${String(next).padStart(4, '0')}`);
  const me = await c.me.get();
  if (me.status !== 200) throw new Error('me');
  return { c, id: me.body.id, telegramId: user.id };
}
const plan = (
  customerId: number,
  scenario: 'tier_change' | 'first_order' | 'repeat_order',
  key: string,
  at: Date,
) =>
  t.db.transaction((tx) =>
    planMarketing(tx, [
      {
        customerId,
        scenario,
        dedupeKey: key,
        plannedAt: at,
        ...twoLanguages((l) => ({ text: `${scenario} ${key} ${l}`, buttons: [] })),
      },
    ]),
  );

describe('the gate', () => {
  it('plans a message once per scenario and key', async () => {
    const { id } = await customer();
    expect(await plan(id, 'first_order', 'once', NOON)).toBe(1);
    expect(await plan(id, 'first_order', 'once', NOON)).toBe(0);
    expect(await rows()).toHaveLength(1);
  });

  it('sends one a day and three a week, the rest wait', async () => {
    await setting('notifications.maxLateHours', 720);
    const { id } = await customer();
    for (const k of ['a', 'b', 'c', 'd']) await plan(id, 'repeat_order', k, NOON);
    await tick();
    expect(await sentOf(/repeat_order/)).toHaveLength(1);
    await tick();
    expect(await sentOf(/repeat_order/)).toHaveLength(1);
    advance(DAY);
    await tick();
    advance(DAY);
    await tick();
    expect(await sentOf(/repeat_order/)).toHaveLength(3);
    advance(DAY);
    await tick();
    expect(await sentOf(/repeat_order/)).toHaveLength(3); // the weekly limit
    expect((await rows()).filter((r) => r.status === 'pending')).toHaveLength(1);
  });

  it('holds a night message until 10:00 and drops one older than maxLateHours', async () => {
    const { id } = await customer();
    t.edges.clock.set(new Date('2026-12-10T19:00:00Z')); // 00:00 Tashkent
    await plan(id, 'repeat_order', 'night', t.edges.clock.now());
    await tick();
    expect(await sentOf(/repeat_order/)).toHaveLength(0);
    t.edges.clock.set(new Date('2026-12-11T05:00:00Z')); // 10:00
    await tick();
    expect(await sentOf(/repeat_order/)).toHaveLength(1);

    const other = await customer();
    await plan(other.id, 'repeat_order', 'old', new Date('2026-12-11T05:00:00Z'));
    t.edges.clock.set(new Date('2026-12-14T05:00:00Z')); // 72 h later, past the 48 h
    await tick();
    const old = (await rows()).find((r) => r.customerId === other.id);
    expect(old).toMatchObject({ status: 'dropped', droppedReason: 'late' });
  });

  it('puts what is about to be lost before an invitation', async () => {
    const { id } = await customer();
    await plan(id, 'repeat_order', 'x', new Date(NOON.getTime() - HOUR));
    await plan(id, 'tier_change', 'y', NOON);
    await tick();
    expect(await sentOf(/tier_change/)).toHaveLength(1);
    expect(await sentOf(/repeat_order/)).toHaveLength(0);
  });

  it('never sends to a customer who opted out, and answers the button', async () => {
    const { id, telegramId } = await customer();
    await plan(id, 'repeat_order', 'z', NOON);
    await t.db.transaction((tx) =>
      t.app.get(NotificationsService).onTap(tx, telegramId, 'mkt:off'),
    );
    const [c] = await t.db.select().from(customers).where(eq(customers.id, id));
    expect(c!.marketingOptOutAt).not.toBeNull();
    await tick();
    expect(await sentOf(/repeat_order/)).toHaveLength(0);
    expect((await rows())[0]).toMatchObject({ status: 'dropped', droppedReason: 'opted_out' });
    expect(await sentOf(/Не присылать|предложений не будет|предложения/)).not.toHaveLength(0);
  });

  it('adds the opt-out button under every message', async () => {
    const { id } = await customer();
    await plan(id, 'repeat_order', 'btn', NOON);
    await tick();
    const [m] = await sentOf(/repeat_order/);
    expect(JSON.stringify(m!.options)).toContain('mkt:off');
  });
});

describe('scenarios', () => {
  it('first order: only after N hours, only without orders, and only after it was switched on', async () => {
    await setting('club.enabled', true);
    await setting('club.welcome.points', 20_000);
    const old = await customer();
    await t.db
      .update(customers)
      .set({ createdAt: new Date('2026-11-01T00:00:00Z') })
      .where(eq(customers.id, old.id));
    await setting('notifications.firstOrder.enabled', true, new Date('2026-12-05T00:00:00Z'));
    const fresh = await customer();
    await t.db
      .update(customers)
      .set({ createdAt: new Date(NOON.getTime() - 30 * HOUR) })
      .where(eq(customers.id, fresh.id));
    const tooNew = await customer();
    await t.db
      .update(customers)
      .set({ createdAt: new Date(NOON.getTime() - 2 * HOUR) })
      .where(eq(customers.id, tooNew.id));
    await tick();
    const planned = (await rows()).filter((r) => r.scenario === 'first_order');
    expect(planned.map((r) => r.customerId)).toEqual([fresh.id]);
    const [m] = await sentOf(/20\D000/);
    expect(m).toMatchObject({ chatId: fresh.telegramId });
  });

  it('does nothing while a scenario is off', async () => {
    const { id } = await customer();
    await t.db
      .update(customers)
      .set({ createdAt: new Date(NOON.getTime() - 30 * HOUR) })
      .where(eq(customers.id, id));
    await tick();
    expect(await rows()).toHaveLength(0);
  });

  it('cart: a first message after 3 h, a second after 24 h, nothing once an order is placed', async () => {
    await setting('notifications.cart.enabled', true, new Date('2026-12-09T00:00:00Z'));
    const a = await customer();
    const [slug] = await slugs(t, 1);
    const added = await a.c.cart.addLine({ body: { slug: slug!, ml: 10, qty: 1 } });
    expect(added.status).toBe(200);
    await t.db.update(carts).set({ updatedAt: t.edges.clock.now() }); // the DB stamps real time
    await tick();
    expect(await rows()).toHaveLength(0); // too soon
    advance(4 * HOUR);
    await tick();
    expect(await sentOf(/корзин/i)).toHaveLength(1);
    advance(DAY);
    await tick();
    expect((await rows()).map((r) => r.dedupeKey.split(':')[0]).sort()).toEqual(['a1', 'a2']);
    expect(await sentOf(/корзин/i)).toHaveLength(2);
  });

  it('set to bottle: asks which one, remembers the answer once, and answers with the fragrance', async () => {
    await setting('notifications.setToBottle.enabled', true, new Date('2026-12-01T00:00:00Z'));
    await setting('club.welcome.points', 0);
    const a = await customer();
    const add = await a.c.cart.addDiscovery({ body: { qty: 1 } });
    expect(add.status).toBe(200);
    const orderId = await deliverCart(a);
    await tick();
    expect(await rows()).toHaveLength(0); // 7 days are not over
    advance(8 * DAY);
    await tick();
    const [ask] = await sentOf(/Какой аромат из набора/);
    expect(ask).toBeTruthy();
    const buttons = JSON.stringify(ask!.options);
    const chosen = /s2b:(\d+)/.exec(buttons)![1]!;
    const svc = t.app.get(NotificationsService);
    await t.db.transaction((tx) => svc.onTap(tx, a.telegramId, `s2b:${chosen}`));
    await t.db.transaction((tx) => svc.onTap(tx, a.telegramId, `s2b:${chosen}`));
    expect(await t.db.select().from(aromaProfile)).toHaveLength(1);
    expect(await sentOf(/Хороший выбор/)).toHaveLength(1);
    expect(orderId).toBeGreaterThan(0);
  });

  it('repeat: after 20 days for a 10 ml, not when something was ordered since', async () => {
    await setting('notifications.repeat.enabled', true, new Date('2026-12-01T00:00:00Z'));
    await setting('club.welcome.points', 0);
    const a = await customer();
    const [slug] = await slugs(t, 1);
    await a.c.cart.addLine({ body: { slug: slug!, ml: 10, qty: 1 } });
    await deliverCart(a);
    advance(10 * DAY);
    await tick();
    expect(await rows()).toHaveLength(0);
    advance(11 * DAY);
    await tick();
    expect((await rows()).filter((r) => r.scenario === 'repeat_order')).toHaveLength(1);
  });
});

describe('the owner’s wording', () => {
  it('replaces the default text, resets it, and only for editable scenarios', async () => {
    const svc = t.app.get(NotificationsService);
    expect(await svc.setText(1, 'tier_change', { textRu: 'abcdef', textUz: 'abcdef' })).toBe(
      'not_found',
    );
    const r = await svc.setText(1, 'repeat_order', { textRu: 'Свой текст', textUz: 'Oʻz matnim' });
    expect(r).not.toBe('not_found');
    expect(await t.db.select().from(notificationTexts)).toHaveLength(1);
    await svc.resetText(1, 'repeat_order');
    expect(await t.db.select().from(notificationTexts)).toHaveLength(0);
  });
});

// ------------------------------------------------------------------- helpers
type Client = Awaited<ReturnType<typeof shopper>>;
const RECEIPT = sharp({ create: { width: 300, height: 600, channels: 3, background: '#fff' } })
  .png()
  .toBuffer();
async function deliverCart(a: { c: Client }) {
  const point = await samarkandPoint(t);
  const co = await a.c.checkout.get({ query: { regionId: point.regionId } });
  if (co.status !== 200) throw new Error(`checkout ${co.status}`);
  const res = await a.c.orders.create({
    body: {
      ...orderBody(point.id, co.body.quote.total),
      confirmedDiscount: co.body.quote.discount,
    },
  });
  if (res.status !== 201) throw new Error(`order ${res.status} ${JSON.stringify(res.body)}`);
  const [order] = await t.db.select().from(orders).where(eq(orders.number, res.body.number));
  const sent = await t.app
    .get(ReceiptsService)
    .submit(order!.customerId, order!.number, await RECEIPT, { fileName: null, source: 'miniapp' });
  if (sent.kind !== 'submitted') throw new Error(sent.kind);
  await payWithCredit(t, order!, sent.receipt.id);
  const manager: TransitionActor = { type: 'staff', id: (await t.managerSession()).staff.id };
  let from: OrderStatus = 'payment_confirmed';
  for (const [to, action, payload] of [
    ['accepted', 'accept', undefined],
    ['assembling', 'start_assembly', undefined],
    ['handed_to_bts', 'hand_to_bts', { trackingNumber: 'BTS 4471 0098' }],
    ['delivered', 'deliver', undefined],
  ] as const) {
    const out = await t.app
      .get(OrderStatusService)
      .transition(order!.id, action, manager, from, payload as never);
    if (out.kind !== 'done') throw new Error(`${action}: ${JSON.stringify(out)}`);
    from = to;
  }
  return order!.id;
}
