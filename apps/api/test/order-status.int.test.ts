import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CreateOrderBody, OrderStatus } from '@lummi/contracts';
import { signContact } from '@lummi/contracts/sign-contact';
import {
  and,
  asc,
  auditLog,
  customers,
  btsPoints,
  eq,
  fragrances,
  orderEvents,
  orderLines,
  orders,
  pointsEntries,
  pointsLots,
  outbox,
  receipts,
  regions,
  settings,
  volumes,
} from '@lummi/db';
import pg from 'pg';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { DiscountSourceHooks } from '../src/order-status/discount-sources';
import { OrderStatusService, type TransitionActor } from '../src/order-status/order-status.service';
import { PaymentConfirmation } from '../src/payment/payment-confirmation';
import { ReceiptRejection } from '../src/payment/receipt-rejection';
import { ReceiptsService } from '../src/receipts/receipts.service';
import { WorkerRuntime } from '../src/worker/runtime';
import { payWithCredit, recordCredit } from './harness/payments';
import type { TestUser } from './harness/sign-init-data';
import { giftSampleOff } from './harness/gift-sample';
import { concentrateMg, consumable, FILL_MG, stockBottles, type FillMl } from './harness/stock';
import { createTestApp, TEST_BOT_TOKEN, type TestApp } from './harness/test-app';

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
afterEach(() => vi.restoreAllMocks());

const ali: TestUser = { id: 41, first_name: 'Ali', language_code: 'ru' };
const vali: TestUser = { id: 42, first_name: 'Vali', language_code: 'uz' };
const HOUR = 3600_000;
const MIN = 60_000;
/** One worker tick (every sweep, then the outbox) at the fake clock's "now". */
const tick = () => t.app.get(WorkerRuntime).tick();
const machine = () => t.app.get(OrderStatusService);

/** A shopper with a shared phone, signed in. */
async function shopper(user: TestUser = ali, phone = '998901234567') {
  const { client } = await t.signIn(user);
  const proof = signContact({
    botToken: TEST_BOT_TOKEN,
    userId: user.id,
    phone,
    authDate: Math.floor(t.edges.clock.now().getTime() / 1000),
  });
  if ((await client.me.shareContact({ body: { proof } })).status !== 200)
    throw new Error('contact');
  return client;
}
type Client = Awaited<ReturnType<typeof shopper>>;

async function slugs(n: number) {
  const rows = await t.db.select({ slug: fragrances.slug }).from(fragrances);
  return rows
    .map((r) => r.slug)
    .sort()
    .slice(0, n);
}
const firstSlug = async () => (await slugs(1))[0]!;

async function volumeOf(slug: string, ml: number) {
  const [v] = await t.db
    .select({ id: volumes.id, fragranceId: volumes.fragranceId })
    .from(volumes)
    .innerJoin(fragrances, eq(fragrances.id, volumes.fragranceId))
    .where(and(eq(fragrances.slug, slug), eq(volumes.ml, ml)));
  return v!;
}
/** Exactly `bottles` fills of `ml` of the fragrance's concentrate (ADR 0043). */
const setOnHand = (slug: string, ml: FillMl, bottles: number) => stockBottles(t, slug, ml, bottles);
/** Bottles of `ml` the fragrance's concentrate fills, reserve aside: the shelf's count of them. */
const onHandOf = async (slug: string, ml: FillMl) =>
  Math.floor((await concentrateMg(t, slug)) / FILL_MG[ml]);

/** What a shopper sees as available for that volume on the fragrance card. */
async function available(client: Client, slug: string, ml: number) {
  const card = await client.catalog.fragrance({ params: { slug } });
  if (card.status !== 200) throw new Error(`card ${card.status}`);
  return card.body.volumes.find((v) => v.ml === ml)!.available;
}

/** The checkout body for the cart as it is now, to a Samarkand point at the quoted total. */
async function orderBody(client: Client): Promise<CreateOrderBody> {
  const [region] = (await t.db.select().from(regions)).filter((r) => r.nameRu.startsWith('Самарк'));
  const [point] = await t.db
    .select()
    .from(btsPoints)
    .where(and(eq(btsPoints.regionId, region!.id), eq(btsPoints.active, true)))
    .limit(1);
  const checkout = await client.checkout.get({ query: { regionId: region!.id } });
  if (checkout.status !== 200) throw new Error(`checkout ${checkout.status}`);
  return {
    recipientName: 'Ali Valiyev',
    recipientPhone: '+998901234567',
    delivery: { kind: 'point', pointId: point!.id },
    consent: true,
    confirmedTotal: checkout.body.quote.total,
    confirmedDiscount: checkout.body.quote.discount,
    idempotencyKey: randomUUID(),
  };
}

/** Places an order for `qty` of the slug's 10 ml at the quoted total; returns its number. */
async function placeOrder(client: Client, slug: string, qty = 1) {
  const add = await client.cart.addLine({ body: { slug, ml: 10, qty } });
  if (add.status !== 200) throw new Error(`add ${add.status}`);
  const res = await client.orders.create({ body: await orderBody(client) });
  if (res.status !== 201) throw new Error(`order ${res.status}`);
  return res.body.number;
}

async function orderRow(number: number) {
  const [o] = await t.db.select().from(orders).where(eq(orders.number, number));
  return o!;
}
async function eventsOf(number: number) {
  const o = await orderRow(number);
  return t.db
    .select()
    .from(orderEvents)
    .where(eq(orderEvents.orderId, o.id))
    .orderBy(asc(orderEvents.id));
}

/** A manager, signed in through the real widget path. */
async function staff(): Promise<TransitionActor> {
  return { type: 'staff', id: (await t.managerSession()).staff.id };
}

/** A small receipt screenshot for the intake. */
const RECEIPT_IMAGE = sharp({
  create: { width: 300, height: 600, channels: 3, background: '#ffffff' },
})
  .png()
  .toBuffer();

/**
 * Moves an order through the door (ADR 0011) to `status`, as the shopper, the receipt AI and a
 * manager would: each step is a real `transition()` with its history and message.
 */
async function walkTo(number: number, status: Exclude<OrderStatus, 'awaiting_payment'>) {
  const { id, customerId } = await orderRow(number);
  // the receipt goes in as the shopper sends it (#28): the intake records it and makes the move
  const sent = await t.app
    .get(ReceiptsService)
    .submit(customerId, number, await RECEIPT_IMAGE, { fileName: null, source: 'miniapp' });
  if (sent.kind !== 'submitted') throw new Error(`submit_receipt: ${sent.kind}`);
  if (status === 'receipt_review') return;
  // the money arrives and the receipt AI confirms it (#32): the only way to «Оплата подтверждена»
  await payWithCredit(t, await orderRow(number), sent.receipt.id);
  if (status === 'payment_confirmed') return;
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
    if (to === status) return;
    from = to;
  }
  throw new Error(`no path to ${status}`);
}

/** A manager rejects the order's receipt under check in their own words (#33's door). */
async function rejectWaitingReceipt(orderId: number, note: string) {
  const [waiting] = await t.db
    .select({ id: receipts.id })
    .from(receipts)
    .where(and(eq(receipts.orderId, orderId), eq(receipts.verdict, 'pending')));
  const manager = await staff();
  if (manager.type !== 'staff') throw new Error('a manager');
  return t.app
    .get(ReceiptRejection)
    .reject({ orderId, receiptId: waiting!.id, reason: 'other', note, staffId: manager.id });
}

/**
 * Runs `run` while another session holds an EXCLUSIVE lock on `table` (reads pass, writes wait),
 * and releases it only once `waiters` sessions are blocked on a lock: the race is then real, not
 * a hope that two requests overlapped within some fixed time.
 */
async function whileTableLocked<T>(table: string, waiters: number, run: () => Promise<T>) {
  const locker = new pg.Client({ connectionString: t.env.DATABASE_URL });
  await locker.connect();
  try {
    await locker.query('begin');
    await locker.query(`lock table ${table} in exclusive mode`);
    const pending = run();
    for (const deadline = Date.now() + 10_000; ;) {
      const { rows } = await locker.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
         where datname = current_database() and wait_event_type = 'Lock' and pid <> pg_backend_pid()`,
      );
      if (rows[0]!.n >= waiters) break;
      if (Date.now() > deadline)
        throw new Error(`only ${rows[0]!.n} of ${waiters} sessions reached a lock`);
      await new Promise((r) => setTimeout(r, 20));
    }
    await locker.query('commit');
    return await pending;
  } finally {
    await locker.end();
  }
}

/** Outbox rows other than the "order created" message. */
async function messages() {
  const rows = await t.db.select().from(outbox).orderBy(asc(outbox.id));
  return rows.filter((r) => !/оформлен|rasmiylashtirildi/.test(r.text));
}
const cancelMessages = async () =>
  (await messages()).filter((m) => /отменён|bekor qilindi/.test(m.text));
const reminders = async () =>
  (await messages()).filter((m) => /Бронь заказа|bandligi/.test(m.text));

describe('the shopper cancels their own order', () => {
  it('while «Ожидает оплаты»: the reserve frees at once, with the event, the audit and the message', async () => {
    const slug = await firstSlug();
    const client = await shopper();
    await setOnHand(slug, 10, 3);
    const number = await placeOrder(client, slug, 2);
    expect(await available(client, slug, 10)).toBe(1);
    t.edges.clock.advance(HOUR / 2);

    const res = await client.orders.cancel({
      params: { number },
      body: { expectedStatus: 'awaiting_payment' },
    });
    expect(res.status).toBe(200);
    expect(res.status === 200 && res.body).toMatchObject({
      number,
      status: 'cancelled',
      cancellation: {
        reason: 'customer_cancelled',
        at: '2026-11-09T10:30:00.000Z',
        afterPayment: false,
      },
    });
    // the reserve is gone at once; on hand never moved (nothing left the warehouse)
    expect(await available(client, slug, 10)).toBe(3);
    expect(await onHandOf(slug, 10)).toBe(3);

    const [event] = await eventsOf(number);
    expect(event).toMatchObject({
      fromStatus: 'awaiting_payment',
      toStatus: 'cancelled',
      action: 'cancel',
      actorType: 'customer',
      reason: 'customer_cancelled',
      payload: {},
      createdAt: new Date('2026-11-09T10:30:00Z'),
    });
    expect(event!.actorId).not.toBeNull();
    const audit = await t.db.select().from(auditLog).where(eq(auditLog.action, 'order.cancelled'));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorType: 'customer',
      actorId: event!.actorId,
      targetType: 'order',
      payload: { number, from: 'awaiting_payment', to: 'cancelled', reason: 'customer_cancelled' },
    });

    const [message] = await messages();
    expect(message).toMatchObject({
      chatId: ali.id,
      text: `Заказ № ${number} отменён.\nВы отменили заказ.`,
      options: {
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: 'Открыть заказ',
                web_app: { url: `https://miniapp.test.invalid/orders/${number}` },
              },
            ],
          ],
        },
      },
    });
  });

  it('releases the discount source the order held (ADR 0005), in the cancel', async () => {
    const release = vi.spyOn(t.app.get(DiscountSourceHooks), 'release');
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    await client.orders.cancel({
      params: { number },
      body: { expectedStatus: 'awaiting_payment' },
    });
    expect(release).toHaveBeenCalledTimes(1);
    expect(release.mock.calls[0]![1]).toMatchObject({ number, status: 'awaiting_payment' });
  });

  it('a repeated checkout request answers the order as it is now, its cancellation included', async () => {
    const client = await shopper();
    await client.cart.addLine({ body: { slug: await firstSlug(), ml: 10, qty: 1 } });
    const body = await orderBody(client);
    const first = await client.orders.create({ body });
    expect(first.status).toBe(201);
    const number = first.status === 201 ? first.body.number : 0;
    await client.orders.cancel({
      params: { number },
      body: { expectedStatus: 'awaiting_payment' },
    });

    const repeat = await client.orders.create({ body });
    expect(repeat.status === 201 && repeat.body).toMatchObject({
      number,
      status: 'cancelled',
      cancellation: { reason: 'customer_cancelled', afterPayment: false },
    });
  });
});

describe('a cancel the shopper may not make', () => {
  it('a second press finds the order already cancelled: 409 with the order, nothing written twice', async () => {
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    const body = { expectedStatus: 'awaiting_payment' as const };
    expect((await client.orders.cancel({ params: { number }, body })).status).toBe(200);
    const again = await client.orders.cancel({ params: { number }, body });
    expect(again.status).toBe(409);
    expect(again.status === 409 && again.body).toMatchObject({
      code: 'status_changed',
      order: { number, status: 'cancelled', cancellation: { reason: 'customer_cancelled' } },
    });
    expect(await eventsOf(number)).toHaveLength(1);
    expect(await messages()).toHaveLength(1);
  });

  it('not once a receipt is under check, nor from a status the shopper did not see', async () => {
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    await walkTo(number, 'receipt_review');

    // the shopper's screen still said «Ожидает оплаты»: the status moved on
    const stale = await client.orders.cancel({
      params: { number },
      body: { expectedStatus: 'awaiting_payment' },
    });
    expect(stale.status === 409 && stale.body).toMatchObject({
      code: 'status_changed',
      order: { status: 'receipt_review', cancellation: null },
    });
    // only staff cancels from «Чек на проверке»; nobody leaves «Отменён»
    const forbidden = await client.orders.cancel({
      params: { number },
      body: { expectedStatus: 'receipt_review' },
    });
    expect([forbidden.status, forbidden.body]).toEqual([403, { code: 'forbidden' }]);
    const ended = await client.orders.cancel({
      params: { number },
      body: { expectedStatus: 'cancelled' },
    });
    expect([ended.status, ended.body]).toEqual([403, { code: 'not_allowed' }]);
    expect((await orderRow(number)).status).toBe('receipt_review');
    expect(await eventsOf(number)).toHaveLength(1);
    expect(await cancelMessages()).toHaveLength(0);
  });

  it("another shopper's order is not found", async () => {
    const owner = await shopper();
    const number = await placeOrder(owner, await firstSlug());
    const other = await shopper(vali, '998907654321');
    const res = await other.orders.cancel({
      params: { number },
      body: { expectedStatus: 'awaiting_payment' },
    });
    expect(res.status).toBe(404);
    expect((await orderRow(number)).status).toBe('awaiting_payment');
  });
});

describe('the reserve reminder (setting orders.reserveReminderSeconds, 2 h)', () => {
  // created 10:00 UTC, reserved 12 h: until 22:00 UTC = 03:00 Tashkent; reminded from 20:00 UTC
  it('goes once, 2 h before the reserve ends, in the customer language with «Открыть заказ»', async () => {
    const client = await shopper(vali, '998907654321');
    const number = await placeOrder(client, await firstSlug());

    t.edges.clock.set(new Date('2026-11-09T19:59:00Z'));
    await tick();
    expect(await messages()).toHaveLength(0);

    t.edges.clock.set(new Date('2026-11-09T20:00:00Z'));
    await tick();
    await tick();
    t.edges.clock.advance(30 * MIN);
    await tick();
    const sent = await messages();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      chatId: vali.id,
      text: `№ ${number} buyurtma bandligi 10-noyabr, 03:00 gacha amal qiladi ⏳\n94\u202f000\u202fsoʻm toʻlov chekini yuklang, shunda bandlik tekshiruvgacha saqlanadi.`,
      options: {
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: 'Buyurtmani ochish',
                web_app: { url: `https://miniapp.test.invalid/orders/${number}` },
              },
            ],
          ],
        },
      },
    });
    expect((await orderRow(number)).reserveReminderSentAt).toEqual(
      new Date('2026-11-09T20:00:00Z'),
    );
  });

  it('follows the setting, and skips an order whose receipt is under check', async () => {
    const owner = await t.ownerSession();
    const set = await owner.client.admin.settings.update({
      params: { key: 'orders.reserveReminderSeconds' },
      body: { value: 4 * 3600 },
    });
    expect(set.status).toBe(200);
    const client = await shopper();
    const waiting = await placeOrder(client, await firstSlug());
    const checked = await placeOrder(client, await firstSlug());
    await walkTo(checked, 'receipt_review');

    t.edges.clock.set(new Date('2026-11-09T18:00:00Z'));
    await tick();
    expect((await reminders()).map((m) => m.text.split('\n')[0])).toEqual([
      `Бронь заказа № ${waiting} действует до 10 ноября, 03:00 ⏳`,
    ]);
  });

  it('goes again to an order back in «Ожидает оплаты» after its receipt was rejected', async () => {
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    await walkTo(number, 'receipt_review');
    const { id } = await orderRow(number);
    t.edges.clock.set(new Date('2026-11-09T11:00:00Z'));
    const rejected = await rejectWaitingReceipt(id, 'На чеке другая сумма');
    expect(rejected.kind).toBe('rejected');

    t.edges.clock.set(new Date('2026-11-09T20:00:00Z'));
    await tick();
    expect((await reminders()).map((m) => m.text)).toEqual([
      `Бронь заказа № ${number} действует до 10 ноября, 03:00 ⏳\nЗагрузите чек об оплате 94\u202f000\u202fсум, и бронь сохранится до проверки.`,
    ]);
  });

  it('is not sent to an order created inside the reminder window: its own message named the deadline', async () => {
    const owner = await t.ownerSession();
    await owner.client.admin.settings.update({
      params: { key: 'orders.reserveTtlSeconds' },
      body: { value: HOUR / 1000 },
    });
    const client = await shopper();
    // reserved 10:00 -> 11:00; the 2 h reminder moment (09:00) is before the order existed
    const number = await placeOrder(client, await firstSlug());
    for (const at of ['10:00', '10:30', '10:59']) {
      t.edges.clock.set(new Date(`2026-11-09T${at}:00Z`));
      await tick();
    }
    expect(await reminders()).toEqual([]);
    expect((await orderRow(number)).reserveReminderSentAt).toBeNull();
  });

  it('is not sent once the reserve has ended (the expiry cancel speaks instead), nor for a cancelled order', async () => {
    const client = await shopper();
    const cancelled = await placeOrder(client, await firstSlug());
    await client.orders.cancel({
      params: { number: cancelled },
      body: { expectedStatus: 'awaiting_payment' },
    });
    const late = await placeOrder(client, await firstSlug());
    t.edges.clock.set(new Date('2026-11-09T22:00:00Z'));
    await tick();
    expect(await reminders()).toEqual([]);
    expect((await orderRow(late)).reserveReminderSentAt).toBeNull();
  });
});

describe('the reserve expiry (ADR 0012)', () => {
  it('the system cancels an unpaid order when its reserve ends, frees the stock and says why, once', async () => {
    const slug = await firstSlug();
    const client = await shopper();
    const number = await placeOrder(client, slug, 2);
    const before = await available(client, slug, 10);
    const release = vi.spyOn(t.app.get(DiscountSourceHooks), 'release');

    t.edges.clock.set(new Date('2026-11-09T21:59:00Z'));
    await tick();
    expect((await orderRow(number)).status).toBe('awaiting_payment');

    t.edges.clock.set(new Date('2026-11-09T22:00:00Z'));
    await tick();
    await tick();
    t.edges.clock.advance(5 * MIN);
    await tick();
    expect((await orderRow(number)).status).toBe('cancelled');
    const events = await eventsOf(number);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      fromStatus: 'awaiting_payment',
      toStatus: 'cancelled',
      actorType: 'system',
      actorId: null,
      reason: 'reserve_expired',
      createdAt: new Date('2026-11-09T22:00:00Z'),
    });
    expect(release).toHaveBeenCalledTimes(1);
    const audit = await t.db.select().from(auditLog).where(eq(auditLog.action, 'order.cancelled'));
    expect(audit.map((a) => [a.actorType, a.actorId])).toEqual([['system', null]]);

    // true whether no receipt ever came or one was rejected or not matched (ADR 0012)
    const cancels = await cancelMessages();
    expect(cancels.map((m) => m.text)).toEqual([
      `Заказ № ${number} отменён.\nВремя брони истекло, оплата не подтверждена.`,
    ]);
    expect(cancels[0]!.options).toMatchObject({
      reply_markup: { inline_keyboard: [[{ text: 'Открыть заказ' }]] },
    });

    const again = (await t.signIn(ali)).client;
    expect(await available(again, slug, 10)).toBe(before + 2);
    const order = await again.orders.get({ params: { number } });
    expect(order.status === 200 && order.body.cancellation).toEqual({
      reason: 'reserve_expired',
      at: '2026-11-09T22:00:00.000Z',
      afterPayment: false,
    });
  });

  it('never cancels an order whose receipt is under check', async () => {
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    await walkTo(number, 'receipt_review');
    t.edges.clock.set(new Date('2026-11-10T09:00:00Z'));
    await tick();
    expect((await orderRow(number)).status).toBe('receipt_review');
    expect(await eventsOf(number)).toHaveLength(1);
    expect(await cancelMessages()).toHaveLength(0);
  });

  it('a shopper cancelling as the sweep runs: the order is cancelled once, with one message', async () => {
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    t.edges.clock.set(new Date('2026-11-09T22:00:00Z'));
    const again = (await t.signIn(ali)).client;

    // both hold or wait for the order row before either can write its history: the lock decides
    const [cancel] = await whileTableLocked('order_events', 2, () =>
      Promise.all([
        again.orders.cancel({ params: { number }, body: { expectedStatus: 'awaiting_payment' } }),
        tick(),
      ]),
    );
    expect([200, 409]).toContain(cancel.status);
    expect(cancel.status === 409 && cancel.body.code).not.toBe('try_again');
    expect(await eventsOf(number)).toHaveLength(1);
    expect((await orderRow(number)).status).toBe('cancelled');
    expect(await cancelMessages()).toHaveLength(1);
  });
});

describe('transition(): one door for every caller (ADR 0011, 0006, 0010)', () => {
  it('walks an order from «Ожидает оплаты» to «Возвращён»: history, messages and on hand', async () => {
    const slug = await firstSlug();
    await setOnHand(slug, 10, 5);
    const client = await shopper();
    const number = await placeOrder(client, slug, 2);
    const { id } = await orderRow(number);
    const manager = await staff();
    const fragranceId = (await volumeOf(slug, 10)).fragranceId;

    await walkTo(number, 'assembling');
    // a reserve, not yet on hand: 5 on the shelf, 2 held
    expect(await onHandOf(slug, 10)).toBe(5);
    expect(await available(client, slug, 10)).toBe(3);

    // «Передан в BTS» needs the tracking number; without it nothing moves
    expect(
      await machine().transition(id, 'hand_to_bts', manager, 'assembling', {} as never),
    ).toEqual({ kind: 'refused', code: 'invalid_payload' });
    expect((await orderRow(number)).status).toBe('assembling');
    const handed = await machine().transition(id, 'hand_to_bts', manager, 'assembling', {
      trackingNumber: 'BTS 4471 0098',
    });
    expect(handed.kind === 'done' && handed.order.trackingNumber).toBe('BTS 4471 0098');
    // the bottles left: on hand drops, the reserve with it, available stays
    expect(await onHandOf(slug, 10)).toBe(3);
    expect(await available(client, slug, 10)).toBe(3);

    expect(
      (await machine().transition(id, 'deliver', manager, 'handed_to_bts', undefined)).kind,
    ).toBe('done');
    const release = vi.spyOn(t.app.get(DiscountSourceHooks), 'release');
    const close = vi.spyOn(t.app.get(DiscountSourceHooks), 'closeRightsOpenedBy');
    const returned = await machine().transition(id, 'return', manager, 'delivered', {
      reason: 'Не подошёл аромат',
      lines: [{ position: 0, backToStock: true }],
    });
    expect(returned.kind).toBe('done');
    expect(await onHandOf(slug, 10)).toBe(5);
    // a returned order releases its source and closes the rights it opened (ADR 0005)
    expect([release.mock.calls.length, close.mock.calls.length]).toEqual([1, 1]);

    const events = await eventsOf(number);
    expect(events.map((e) => [e.fromStatus, e.toStatus, e.actorType])).toEqual([
      ['awaiting_payment', 'receipt_review', 'customer'],
      ['receipt_review', 'payment_confirmed', 'ai'],
      ['payment_confirmed', 'accepted', 'staff'],
      ['accepted', 'assembling', 'staff'],
      ['assembling', 'handed_to_bts', 'staff'],
      ['handed_to_bts', 'delivered', 'staff'],
      ['delivered', 'returned', 'staff'],
    ]);
    // two 10 ml fills left the concentrate, with a 10 ml flacon and box each (ADR 0043); the return
    // put them back, so their counts now are what they were before the handover
    const flacon = await consumable(t, 'flacon', 10);
    const box = await consumable(t, 'box', 10);
    expect(events[4]!.payload).toEqual({
      trackingNumber: 'BTS 4471 0098',
      stock: {
        fragrances: [{ id: fragranceId, from: 5 * FILL_MG[10], to: 3 * FILL_MG[10] }],
        sets: [],
        consumables: [
          { id: flacon.id, from: flacon.onHand, to: flacon.onHand - 2 },
          { id: box.id, from: box.onHand, to: box.onHand - 2 },
        ],
      },
    });
    expect(events[6]).toMatchObject({
      reason: 'Не подошёл аромат',
      payload: {
        lines: [{ position: 0, backToStock: true }],
        stock: { fragrances: [{ id: fragranceId, from: 3 * FILL_MG[10], to: 5 * FILL_MG[10] }] },
      },
    });
    const audit = await t.db.select().from(auditLog).orderBy(asc(auditLog.id));
    expect(audit.filter((a) => a.targetType === 'order').map((a) => a.action)).toEqual([
      'order.created',
      'order.receipt_submitted',
      'order.payment_confirmed',
      'order.accepted',
      'order.assembling',
      'order.handed_to_bts',
      'order.delivered',
      'order.returned',
    ]);
    expect(audit.find((a) => a.action === 'order.handed_to_bts')!.payload).toMatchObject({
      stock: { fragrances: [{ id: fragranceId, from: 5 * FILL_MG[10], to: 3 * FILL_MG[10] }] },
    });
    // a message for each step but «Принят» and the return
    expect((await messages()).map((m) => m.text.split('\n')[0])).toEqual([
      `Чек к заказу № ${number} получен 🧾`,
      `Оплата заказа № ${number} подтверждена ✅`,
      `Собираем заказ № ${number} 📦`,
      `Заказ № ${number} передан в BTS 🚚`,
      `Заказ № ${number} доставлен ✨`,
    ]);
    expect((await messages())[3]!.text).toContain('Трек-номер: BTS 4471 0098');
  });

  it('a manager confirms a payment that came with no receipt; the AI may not', async () => {
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    const order = await orderRow(number);
    // money on the card is ground truth: the move names the credit it links (#32)
    const creditId = await recordCredit(t, { som: order.amountDue });
    const pay = t.app.get(PaymentConfirmation);
    expect(
      await pay.confirmPayment({
        orderId: order.id,
        creditId,
        receiptId: null,
        actor: { type: 'ai' },
      }),
    ).toEqual({ kind: 'refused', code: 'forbidden' });
    const out = await pay.confirmPayment({
      orderId: order.id,
      creditId,
      receiptId: null,
      actor: (await staff()) as { type: 'staff'; id: number },
    });
    expect(out.kind === 'confirmed' && out.order.status).toBe('payment_confirmed');
  });

  it('a stale expected status is a conflict and changes nothing (a second press)', async () => {
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    await walkTo(number, 'payment_confirmed');
    const { id } = await orderRow(number);
    const manager = await staff();
    const release = vi.spyOn(t.app.get(DiscountSourceHooks), 'release');
    expect(
      (await machine().transition(id, 'accept', manager, 'payment_confirmed', undefined)).kind,
    ).toBe('done');
    const second = await machine().transition(
      id,
      'accept',
      manager,
      'payment_confirmed',
      undefined,
    );
    expect(second.kind === 'conflict' && second.order.status).toBe('accepted');
    expect(await eventsOf(number)).toHaveLength(3);
    // only a cancel or a return touches the discount source
    expect(release).not.toHaveBeenCalled();
    // the AI may confirm a payment but never moves fulfilment or cancels
    expect(
      await machine().transition(id, 'start_assembly', { type: 'ai' }, 'accepted', undefined),
    ).toEqual({ kind: 'refused', code: 'forbidden' });
  });

  it('a paid order cancelled by a manager: the reason, the refund line and «Написать менеджеру»', async () => {
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    await walkTo(number, 'payment_confirmed');
    const { id } = await orderRow(number);
    const out = await machine().transition(id, 'cancel', await staff(), 'payment_confirmed', {
      reason: 'out_of_stock',
    });
    expect(out.kind).toBe('done');
    const [message] = await cancelMessages();
    expect(message).toMatchObject({
      text: `Заказ № ${number} отменён.\nТовара не оказалось в наличии.\nМенеджер свяжется с вами, чтобы вернуть деньги.`,
      options: {
        reply_markup: {
          inline_keyboard: [
            [{ text: 'Открыть заказ' }],
            [{ text: 'Написать менеджеру', url: 'https://t.me/lummi_manager' }],
          ],
        },
      },
    });
    const order = await client.orders.get({ params: { number } });
    expect(order.status === 200 && order.body.cancellation).toMatchObject({
      reason: 'out_of_stock',
      afterPayment: true,
    });
  });

  it('a parcel not collected at BTS goes back on hand when it is cancelled', async () => {
    const slug = await firstSlug();
    await setOnHand(slug, 10, 4);
    const client = await shopper();
    const number = await placeOrder(client, slug, 3);
    await walkTo(number, 'handed_to_bts');
    expect(await onHandOf(slug, 10)).toBe(1);
    const { id } = await orderRow(number);

    const cancelled = await machine().transition(id, 'cancel', await staff(), 'handed_to_bts', {
      reason: 'not_collected_at_bts',
      note: 'Посылка вернулась в Термез',
    });
    expect(cancelled.kind).toBe('done');
    expect(await onHandOf(slug, 10)).toBe(4);
    expect(await available(client, slug, 10)).toBe(4);
    const event = (await eventsOf(number)).at(-1);
    expect(event).toMatchObject({
      reason: 'not_collected_at_bts',
      payload: {
        note: 'Посылка вернулась в Термез',
        stock: { fragrances: [{ from: FILL_MG[10], to: 4 * FILL_MG[10] }] },
      },
    });
    expect((await cancelMessages()).at(-1)!.text).toBe(
      `Заказ № ${number} отменён.\nЗаказ не забрали в пункте BTS.\nМенеджер свяжется с вами, чтобы вернуть деньги.`,
    );
  });

  it('a return puts back only the flagged lines, and its flags must name every line', async () => {
    const [a, b] = await slugs(2);
    await setOnHand(a!, 10, 5);
    await setOnHand(b!, 10, 5);
    const client = await shopper();
    await client.cart.addLine({ body: { slug: a!, ml: 10, qty: 1 } });
    const number = await placeOrder(client, b!, 1);
    await walkTo(number, 'delivered');
    const { id } = await orderRow(number);
    const manager = await staff();

    for (const lines of [
      [{ position: 0, backToStock: true }],
      [
        { position: 0, backToStock: true },
        { position: 0, backToStock: false },
      ],
      [
        { position: 0, backToStock: true },
        { position: 5, backToStock: false },
      ],
    ])
      expect(
        await machine().transition(id, 'return', manager, 'delivered', { reason: 'Протёк', lines }),
      ).toEqual({ kind: 'refused', code: 'invalid_payload' });
    expect((await orderRow(number)).status).toBe('delivered');

    // line 0 leaked: it stays off the shelf
    const done = await machine().transition(id, 'return', manager, 'delivered', {
      reason: 'Один флакон протёк',
      lines: [
        { position: 0, backToStock: false },
        { position: 1, backToStock: true },
      ],
    });
    expect(done.kind).toBe('done');
    const [first, second] = await t.db
      .select({ position: orderLines.position, slug: orderLines.slug })
      .from(orderLines)
      .where(eq(orderLines.orderId, id))
      .orderBy(asc(orderLines.position));
    expect(await onHandOf(first!.slug!, 10)).toBe(4);
    expect(await onHandOf(second!.slug!, 10)).toBe(5);
  });

  it('a rejected receipt goes back to «Ожидает оплаты» with the manager’s reason and «Написать менеджеру»', async () => {
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    await walkTo(number, 'receipt_review');
    const { id } = await orderRow(number);
    const out = await rejectWaitingReceipt(id, 'На чеке другая сумма');
    expect(out.kind === 'rejected' && out.order.status).toBe('awaiting_payment');
    const message = (await messages()).at(-1);
    expect(message!.text).toBe(
      `Чек к заказу № ${number} не принят.\nПричина: На чеке другая сумма\nПроверьте сумму и карту и загрузите чек ещё раз.`,
    );
    expect(message!.options).toMatchObject({
      reply_markup: {
        inline_keyboard: [
          [{ text: 'Открыть заказ' }],
          [{ text: 'Написать менеджеру', url: 'https://t.me/lummi_manager' }],
        ],
      },
    });
  });
});

describe('«Доставлен» by itself, 72 h after «Передан в BTS» (ADR 0049)', () => {
  /** The owner turns `orders.autoDeliver` on at the fake clock's now (the row's `updated_at`). */
  const turnOn = (at: Date) =>
    t.db
      .insert(settings)
      .values({ key: 'orders.autoDeliver', value: true, updatedAt: at })
      .onConflictDoUpdate({ target: settings.key, set: { value: true, updatedAt: at } });

  async function handedOrder() {
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    await walkTo(number, 'handed_to_bts');
    return number;
  }

  it('does nothing while the switch is off, however long the parcel is on the road', async () => {
    const number = await handedOrder();
    t.edges.clock.advance(200 * HOUR);
    await tick();
    expect((await orderRow(number)).status).toBe('handed_to_bts');
  });

  it('delivers the parcel handed over after the switch, at 72 h and not before, as the system', async () => {
    await turnOn(t.edges.clock.now());
    const number = await handedOrder();
    t.edges.clock.advance(72 * HOUR - MIN);
    await tick();
    expect((await orderRow(number)).status).toBe('handed_to_bts');

    t.edges.clock.advance(MIN);
    await tick();
    await tick();
    expect((await orderRow(number)).status).toBe('delivered');
    const events = (await eventsOf(number)).filter((e) => e.toStatus === 'delivered');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      fromStatus: 'handed_to_bts',
      actorType: 'system',
      actorId: null,
    });
    const audit = await t.db.select().from(auditLog).where(eq(auditLog.action, 'order.delivered'));
    expect(audit.map((a) => [a.actorType, a.actorId])).toEqual([['system', null]]);
  });

  it('leaves a parcel that was already on the road when the switch went on', async () => {
    const number = await handedOrder();
    t.edges.clock.advance(10 * HOUR);
    await turnOn(t.edges.clock.now());
    t.edges.clock.advance(200 * HOUR);
    await tick();
    expect((await orderRow(number)).status).toBe('handed_to_bts');
  });

  it('does not touch a parcel a manager cancelled or delivered first', async () => {
    await turnOn(t.edges.clock.now());
    const number = await handedOrder();
    const { id } = await orderRow(number);
    const out = await machine().transition(
      id,
      'deliver',
      await staff(),
      'handed_to_bts',
      undefined,
    );
    expect(out.kind).toBe('done');
    t.edges.clock.advance(100 * HOUR);
    await tick();
    const delivered = (await eventsOf(number)).filter((e) => e.toStatus === 'delivered');
    expect(delivered.map((e) => e.actorType)).toEqual(['staff']);
  });
});

describe('Club points of a delivered order (ADR 0050; TZ Etap 2 §2.4)', () => {
  const clubOn = (at: Date) =>
    t.db
      .insert(settings)
      .values({ key: 'club.enabled', value: true, updatedAt: at })
      .onConflictDoUpdate({ target: settings.key, set: { value: true, updatedAt: at } });

  async function deliveredOrder() {
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    await walkTo(number, 'delivered');
    return number;
  }
  const lotsOf = (orderId: number) =>
    t.db.select().from(pointsLots).where(eq(pointsLots.orderId, orderId));

  it('opens one lot at delivery: the first tier’s percent of the goods, arriving in 7 days', async () => {
    await clubOn(t.edges.clock.now());
    const number = await deliveredOrder();
    await tick();
    await tick();
    const o = await orderRow(number);
    expect(o.clubPercent).toBe(5);
    const lots = await lotsOf(o.id);
    expect(lots).toHaveLength(1);
    expect(lots[0]).toMatchObject({
      kind: 'purchase',
      percent: 5,
      amount: Math.floor(((o.itemsSubtotal - o.discountAmount) * 5) / 100),
    });
    expect(lots[0]!.availableAt.getTime() - t.edges.clock.now().getTime()).toBeGreaterThan(
      6 * 24 * HOUR,
    );
    const earns = await t.db.select().from(pointsEntries).where(eq(pointsEntries.orderId, o.id));
    expect(earns.map((e) => [e.kind, e.delta])).toEqual([['earn', lots[0]!.amount]]);
  });

  it('tells the customer once, in the reminder hour, when the points arrive', async () => {
    await clubOn(t.edges.clock.now());
    const number = await deliveredOrder();
    await tick();
    await tick();
    expect((await messages()).filter((m) => /пришли баллы/.test(m.text))).toHaveLength(0);
    // a week on, at 10:00 Tashkent (05:00 UTC), the lot is usable
    const day = new Date(t.edges.clock.now().getTime() + 8 * 24 * HOUR);
    t.edges.clock.set(new Date(`${day.toISOString().slice(0, 10)}T05:00:00Z`));
    await tick();
    const told = (await messages()).filter((m) => /пришли баллы/.test(m.text));
    expect(told).toHaveLength(1);
    const o = await orderRow(number);
    const [lot] = await t.db.select().from(pointsLots).where(eq(pointsLots.orderId, o.id));
    expect(told[0]!.text).toMatch(new RegExp(String(lot!.amount).slice(0, 1)));
    await tick();
    expect((await messages()).filter((m) => /пришли баллы/.test(m.text))).toHaveLength(1);
  });

  it('does not pay an order placed before the Club was switched on', async () => {
    const client = await shopper();
    const number = await placeOrder(client, await firstSlug());
    await clubOn(t.edges.clock.now());
    await walkTo(number, 'delivered');
    await tick();
    const o = await orderRow(number);
    expect(o.clubPercent).toBeNull();
    expect(await lotsOf(o.id)).toHaveLength(0);
  });

  it('writes off a lot at its end with an expire entry, and keeps the books whole', async () => {
    await clubOn(t.edges.clock.now());
    const number = await deliveredOrder();
    await tick();
    const o = await orderRow(number);
    const [lot] = await lotsOf(o.id);
    t.edges.clock.advance(7 * 24 * HOUR + 120 * 24 * HOUR + MIN);
    await tick();
    await tick();
    expect((await lotsOf(o.id))[0]!.remaining).toBe(0);
    const rows = await t.db.select().from(pointsEntries).where(eq(pointsEntries.orderId, o.id));
    expect(rows.map((e) => e.kind)).toEqual(['earn']);
    const expired = await t.db.select().from(pointsEntries).where(eq(pointsEntries.lotId, lot!.id));
    expect(expired.map((e) => [e.kind, e.delta])).toEqual([
      ['earn', lot!.amount],
      ['expire', -lot!.amount],
    ]);
  });

  it('gives the first tier after a first delivered order at the 03:00 recalculation', async () => {
    await clubOn(t.edges.clock.now());
    const number = await deliveredOrder();
    const o = await orderRow(number);
    // the next 03:00 in Tashkent is 22:00 UTC
    t.edges.clock.set(new Date('2026-11-09T22:01:00Z'));
    await tick();
    const [c] = await t.db.select().from(customers).where(eq(customers.id, o.customerId));
    expect(c).toMatchObject({ clubTier: 'club', clubTierDowngradeNoticeAt: null });
    // a night message waits for the quiet hours' end (TZ Etap 2 §2.8): nothing at 03:00 ...
    expect((await messages()).filter((m) => /LUMMI Club/.test(m.text))).toEqual([]);
    // ... and it goes at 10:00 Tashkent (05:00 UTC), once, in their language, with the owner's tier name
    t.edges.clock.set(new Date('2026-11-10T05:01:00Z'));
    await tick();
    const told = (await messages()).filter((m) => /LUMMI Club/.test(m.text));
    expect(told.map((m) => m.text)).toEqual([
      expect.stringContaining('Ваш уровень в LUMMI Club — «'),
    ]);
    await tick();
    expect((await messages()).filter((m) => /LUMMI Club/.test(m.text))).toHaveLength(1);
  });

  it('takes the earned points back when the order is returned, and the books stay whole', async () => {
    await clubOn(t.edges.clock.now());
    const number = await deliveredOrder();
    await tick();
    const o = await orderRow(number);
    const [lot] = await lotsOf(o.id);
    const out = await machine().transition(o.id, 'return', await staff(), 'delivered', {
      reason: 'Не подошёл',
      lines: [{ position: 0, backToStock: true }],
    } as never);
    expect(out.kind).toBe('done');
    expect((await lotsOf(o.id))[0]!.remaining).toBe(0);
    const rows = await t.db.select().from(pointsEntries).where(eq(pointsEntries.lotId, lot!.id));
    expect(rows.map((e) => [e.kind, e.delta])).toEqual([
      ['earn', lot!.amount],
      ['clawback', -lot!.amount],
    ]);
    await tick(); // the points sweep must not give the returned order a second lot
    expect(await lotsOf(o.id)).toHaveLength(1);
  });

  it('opens no lot for an order that earns under 1 so’m, and does not get stuck on it', async () => {
    await clubOn(t.edges.clock.now());
    const number = await deliveredOrder();
    const o = await orderRow(number);
    await t.db
      .update(orders)
      .set({
        itemsSubtotal: 10,
        discountAmount: 0,
        thresholdBaseAmount: 10,
        deliveryFee: 25_000,
        total: 25_010,
        amountDue: 25_010,
      })
      .where(eq(orders.id, o.id));
    await tick();
    expect(await lotsOf(o.id)).toHaveLength(0);
  });

  it('does nothing while the Club is off', async () => {
    const number = await deliveredOrder();
    await tick();
    expect(await lotsOf((await orderRow(number)).id)).toHaveLength(0);
  });
});
