import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { OrderStatus } from '@lummi/contracts';
import {
  eq,
  orders,
  pointsLots,
  promoCodes,
  referralAttempts,
  referrals,
  settings,
} from '@lummi/db';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { ReferralsService } from '../src/club/referrals.service';
import { OrderStatusService, type TransitionActor } from '../src/order-status/order-status.service';
import { ReceiptsService } from '../src/receipts/receipts.service';
import { WorkerRuntime } from '../src/worker/runtime';
import { giftSampleOff } from './harness/gift-sample';
import { orderBody, samarkandPoint, shopper, slugs } from './harness/orders';
import { payWithCredit } from './harness/payments';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/**
 * Seam 1 (ADR 0028): the referral «Подари другу» (ADR 0053; TZ Etap 2 §2.5). A friend without
 * orders opens `r_<code>`, gets 25 000 off a first order from 99 000, and the inviter gets 25 000
 * points 7 days after that order is delivered, at most 10 a month.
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
  t.edges.clock.set(new Date('2026-12-08T10:00:00Z'));
  await t.reset();
  await t.seedCatalog();
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
  await setting('club.enabled', true);
  await setting('club.welcome.points', 0);
  await setting('referral.enabled', true);
});

const DAY = 86_400_000;
const inviterUser: TestUser = { id: 301, first_name: 'Dilnoza', language_code: 'ru' };
const friendUser: TestUser = { id: 302, first_name: 'Aziz', language_code: 'ru' };
const INVITER_PHONE = '998901110001';
const FRIEND_PHONE = '998902220002';

async function setting(key: string, value: unknown) {
  await t.db
    .insert(settings)
    .values({ key, value, updatedAt: t.edges.clock.now() })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}
const referralsSvc = () => t.app.get(ReferralsService);
const machine = () => t.app.get(OrderStatusService);
const tick = () => t.app.get(WorkerRuntime).tick();
const advance = (ms: number) => t.edges.clock.set(new Date(t.edges.clock.now().getTime() + ms));

type Client = Awaited<ReturnType<typeof shopper>>;
async function idOf(c: Client) {
  const me = await c.me.get();
  if (me.status !== 200) throw new Error(`me ${me.status}`);
  return me.body.id;
}
async function codeOf(c: Client) {
  const r = await c.me.referral();
  if (r.status !== 200) throw new Error(`referral ${r.status}`);
  return r.body;
}
/** The friend's cart with one 10 ml bottle at 69 000 and one 30 ml at 149 000, or just one set. */
async function addSet(c: Client) {
  const res = await c.cart.addDiscovery({ body: { qty: 1 } });
  if (res.status !== 200) throw new Error(`discovery ${res.status}`);
}
async function quoteOf(c: Client) {
  const point = await samarkandPoint(t);
  const res = await c.checkout.get({ query: { regionId: point.regionId } });
  if (res.status !== 200) throw new Error(`checkout ${res.status}`);
  return { quote: res.body.quote, point };
}
async function place(c: Client, o: { phone?: string; confirm?: 'quote' | number } = {}) {
  const { quote, point } = await quoteOf(c);
  return c.orders.create({
    body: {
      ...orderBody(
        point.id,
        o.confirm === undefined || o.confirm === 'quote' ? quote.total : o.confirm,
      ),
      confirmedDiscount: quote.discount,
      ...(o.phone ? { recipientPhone: o.phone } : {}),
    },
  });
}
const RECEIPT = sharp({ create: { width: 300, height: 600, channels: 3, background: '#fff' } })
  .png()
  .toBuffer();
async function deliver(number: number) {
  const [order] = await t.db.select().from(orders).where(eq(orders.number, number));
  const sent = await t.app
    .get(ReceiptsService)
    .submit(order!.customerId, number, await RECEIPT, { fileName: null, source: 'miniapp' });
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
    const out = await machine().transition(order!.id, action, manager, from, payload as never);
    if (out.kind !== 'done') throw new Error(`${action}: ${JSON.stringify(out)}`);
    from = to;
  }
  return order!.id;
}

async function pair() {
  const inviter = await shopper(t, inviterUser, INVITER_PHONE);
  const friend = await shopper(t, friendUser, FRIEND_PHONE);
  const { code } = await codeOf(inviter);
  return { inviter, friend, code, inviterId: await idOf(inviter), friendId: await idOf(friend) };
}
const lots = async (customerId: number) =>
  (await t.db.select().from(pointsLots)).filter(
    (l) => l.customerId === customerId && l.kind === 'referral',
  );

describe('the link', () => {
  it('gives each customer one stable code and a t.me link with r_<code>', async () => {
    const inviter = await shopper(t, inviterUser, INVITER_PHONE);
    const a = await codeOf(inviter);
    const b = await codeOf(inviter);
    expect(a.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(b.code).toBe(a.code);
    expect(a.link).toContain(`startapp=r_${a.code}`);
    expect(a).toMatchObject({ giftAmount: 25_000, giftMinOrder: 99_000, rewardPoints: 25_000 });
  });

  it('links a friend without orders and freezes the gift terms', async () => {
    const { friend, code, inviterId, friendId } = await pair();
    const res = await friend.referrals.open({ body: { code } });
    expect(res.status === 200 && res.body.linked).toBe(true);
    const [row] = await t.db.select().from(referrals);
    expect(row).toMatchObject({
      inviterId,
      inviteeId: friendId,
      giftAmount: 25_000,
      giftMinOrder: 99_000,
    });
    expect(row!.giftExpiresAt.getTime()).toBe(t.edges.clock.now().getTime() + 30 * DAY);
  });

  it("refuses one's own code and logs it", async () => {
    const { inviter, code, inviterId } = await pair();
    const res = await inviter.referrals.open({ body: { code } });
    expect(res.status === 200 && res.body.linked).toBe(false);
    expect(await t.db.select().from(referrals)).toHaveLength(0);
    const [a] = await t.db.select().from(referralAttempts);
    expect(a).toMatchObject({ inviterId, inviteeId: inviterId, reason: 'self' });
  });

  it('refuses an unknown code without an error', async () => {
    const { friend } = await pair();
    const res = await friend.referrals.open({ body: { code: 'ZZZZZZZZ' } });
    expect(res.status === 200 && res.body.linked).toBe(false);
    expect((await t.db.select().from(referralAttempts))[0]?.reason).toBe('unknown_code');
  });

  it('refuses a customer who already has an order, and a second inviter', async () => {
    const { inviter, friend, code } = await pair();
    // the friend orders first, then opens the link
    await addSet(friend);
    const first = await place(friend);
    expect(first.status).toBe(201);
    await friend.referrals.open({ body: { code } });
    expect(await t.db.select().from(referrals)).toHaveLength(0);
    expect((await t.db.select().from(referralAttempts))[0]?.reason).toBe('has_orders');
    void inviter;
  });

  it('keeps the first inviter when a second code is opened', async () => {
    const { friend, code } = await pair();
    const other = await shopper(
      t,
      { id: 303, first_name: 'Ravshan', language_code: 'ru' },
      '998903330003',
    );
    const { code: code2 } = await codeOf(other);
    await friend.referrals.open({ body: { code } });
    await friend.referrals.open({ body: { code: code2 } });
    expect(await t.db.select().from(referrals)).toHaveLength(1);
    expect((await t.db.select().from(referralAttempts))[0]?.reason).toBe('already_invited');
  });

  it('does nothing while the program is off', async () => {
    const { friend, code } = await pair();
    await setting('referral.enabled', false);
    await friend.referrals.open({ body: { code } });
    expect(await t.db.select().from(referrals)).toHaveLength(0);
  });
});

describe("the friend's gift on the first order", () => {
  it('takes 25 000 off an order of 99 000 and is held by it', async () => {
    const { friend, code } = await pair();
    await friend.referrals.open({ body: { code } });
    await addSet(friend);
    const { quote } = await quoteOf(friend);
    expect(quote.discount).toMatchObject({ type: 'friend_gift', amount: 25_000 });
    const res = await place(friend);
    expect(res.status).toBe(201);
    const [row] = await t.db.select().from(referrals);
    expect(row!.giftUsedByOrderId).not.toBeNull();
  });

  it('is given back when the order is cancelled', async () => {
    const { friend, code } = await pair();
    await friend.referrals.open({ body: { code } });
    await addSet(friend);
    const res = await place(friend);
    if (res.status !== 201) throw new Error(`order ${res.status}`);
    const cancel = await friend.orders.cancel({
      params: { number: res.body.number },
      body: { expectedStatus: 'awaiting_payment' },
    });
    expect(cancel.status).toBe(200);
    const [row] = await t.db.select().from(referrals);
    expect(row!.giftUsedByOrderId).toBeNull();
  });

  it('is not offered once the gift has expired', async () => {
    const { friend, code } = await pair();
    await friend.referrals.open({ body: { code } });
    await addSet(friend);
    await t.db.update(referrals).set({
      openedAt: new Date(t.edges.clock.now().getTime() - 2 * DAY),
      giftExpiresAt: new Date(t.edges.clock.now().getTime() - 60_000),
    });
    const { quote } = await quoteOf(friend);
    expect(quote.discount).toBeNull();
  });

  it.each([["the inviter's own phone", INVITER_PHONE, 'same_phone']])(
    'closes the gift for %s as the recipient',
    async (_n, phone, reason) => {
      const { friend, code } = await pair();
      await friend.referrals.open({ body: { code } });
      await addSet(friend);
      const res = await place(friend, { phone: `+${phone}` });
      // the price changed (no gift): the shopper confirms the new one
      expect(res.status).toBe(409);
      const [row] = await t.db.select().from(referrals);
      expect(row!.giftClosedAt).not.toBeNull();
      expect((await t.db.select().from(referralAttempts))[0]).toMatchObject({ reason });
      const { quote } = await quoteOf(friend);
      expect(quote.discount).toBeNull();
    },
  );

  it('closes the gift when the recipient is one the inviter has already used', async () => {
    const { inviter, friend, code } = await pair();
    await addSet(inviter);
    const own = await place(inviter, { phone: '+998 91 555 66 77' });
    expect(own.status).toBe(201);
    await friend.referrals.open({ body: { code } });
    await addSet(friend);
    const res = await place(friend, { phone: '+998915556677' });
    expect(res.status).toBe(409);
    expect((await t.db.select().from(referralAttempts))[0]?.reason).toBe('same_recipient');
  });
});

describe("the inviter's points", () => {
  async function friendOrderDelivered() {
    const p = await pair();
    await p.friend.referrals.open({ body: { code: p.code } });
    await addSet(p.friend);
    const res = await place(p.friend);
    if (res.status !== 201) throw new Error(`order ${res.status}`);
    const orderId = await deliver(res.body.number);
    return { ...p, number: res.body.number, orderId };
  }

  it('arrive exactly 7 days after delivery, not before', async () => {
    const { inviterId } = await friendOrderDelivered();
    await tick();
    expect(await lots(inviterId)).toHaveLength(0);
    advance(7 * DAY - 60_000);
    await tick();
    expect(await lots(inviterId)).toHaveLength(0);
    advance(2 * 60_000);
    await tick();
    const [lot] = await lots(inviterId);
    expect(lot).toMatchObject({ amount: 25_000, remaining: 25_000 });
    const [row] = await t.db.select().from(referrals);
    expect(row!.rewardLotId).toBe(lot!.id);
  });

  it('are given once however many ticks run', async () => {
    const { inviterId } = await friendOrderDelivered();
    advance(8 * DAY);
    await tick();
    await tick();
    await tick();
    expect(await lots(inviterId)).toHaveLength(1);
  });

  it('are not given when the order is returned before the 7 days', async () => {
    const { inviterId, orderId } = await friendOrderDelivered();
    advance(3 * DAY);
    const manager: TransitionActor = { type: 'staff', id: (await t.managerSession()).staff.id };
    const out = await machine().transition(orderId, 'return', manager, 'delivered', {
      reason: 'Не подошёл',
      lines: [{ position: 0, backToStock: true }],
    });
    expect(out.kind).toBe('done');
    advance(10 * DAY);
    await tick();
    expect(await lots(inviterId)).toHaveLength(0);
  });

  // the customer, 2026-12-09: the inviter is rewarded for bringing the friend, whatever discount
  // the friend chose; the one exception is another campaign's promo code
  it('arrive although the friend never used the gift (it had expired before the order)', async () => {
    const { friend, code, inviterId } = await pair();
    await friend.referrals.open({ body: { code } });
    await addSet(friend);
    await t.db.update(referrals).set({
      openedAt: new Date(t.edges.clock.now().getTime() - 2 * DAY),
      giftExpiresAt: new Date(t.edges.clock.now().getTime() - 60_000),
    });
    const res = await place(friend);
    if (res.status !== 201) throw new Error(`order ${res.status}`);
    expect(res.body).toMatchObject({ discount: null });
    await deliver(res.body.number);
    advance(8 * DAY);
    await tick();
    expect(await lots(inviterId)).toHaveLength(1);
  });

  it('are not given when the friend entered another campaign’s promo code; the admin list says why', async () => {
    const { friend, code, inviterId } = await pair();
    await friend.referrals.open({ body: { code } });
    await t.db.insert(promoCodes).values({
      code: 'BLOGER10',
      kind: 'percent',
      percent: 10,
      totalLimit: 100,
      perCustomerLimit: 1,
    });
    await addSet(friend);
    const applied = await friend.cart.applyPromoCode({ body: { code: 'BLOGER10' } });
    expect(applied.status).toBe(200);
    const res = await place(friend);
    if (res.status !== 201) throw new Error(`order ${res.status}`);
    expect(res.body).toMatchObject({ discount: { type: 'promo_code' } });
    await deliver(res.body.number);
    advance(8 * DAY);
    await tick();
    await tick();
    expect(await lots(inviterId)).toHaveLength(0);
    const attempts = await t.db.select().from(referralAttempts);
    expect(attempts).toMatchObject([
      { reason: 'other_promo', inviterId, orderId: expect.any(Number) },
    ]);
  });

  it('still arrive when the inviter later sends the friend a gift (only earlier orders are checked)', async () => {
    const { inviter, friend, code, inviterId } = await pair();
    await friend.referrals.open({ body: { code } });
    await addSet(friend);
    await t.db.update(referrals).set({
      openedAt: new Date(t.edges.clock.now().getTime() - 2 * DAY),
      giftExpiresAt: new Date(t.edges.clock.now().getTime() - 60_000),
    });
    const res = await place(friend);
    if (res.status !== 201) throw new Error(`order ${res.status}`);
    await deliver(res.body.number);
    // later the inviter orders something for the friend's phone
    await addSet(inviter);
    const gift = await place(inviter, { phone: `+${FRIEND_PHONE}` });
    expect(gift.status).toBe(201);
    advance(8 * DAY);
    await tick();
    expect(await lots(inviterId)).toHaveLength(1);
  });

  it('are not given for a first order under the minimum', async () => {
    const { friend, code, inviterId } = await pair();
    await friend.referrals.open({ body: { code } });
    const [slug] = await slugs(t, 1);
    await friend.cart.addLine({ body: { slug: slug!, ml: 10, qty: 1 } }); // 69 000
    const first = await place(friend);
    if (first.status !== 201) throw new Error(`order ${first.status}`);
    await deliver(first.body.number);
    advance(8 * DAY);
    await tick();
    expect(await lots(inviterId)).toHaveLength(0);
  });

  it('stop at the monthly limit, and the refused one is logged', async () => {
    await setting('referral.monthlyLimit', 1);
    const first = await friendOrderDelivered();
    // one referral lot already given this month
    await t.db.insert(pointsLots).values({
      customerId: first.inviterId,
      kind: 'referral',
      amount: 25_000,
      remaining: 25_000,
      orderId: null,
      availableAt: t.edges.clock.now(),
      expiresAt: new Date(t.edges.clock.now().getTime() + 90 * DAY),
    });
    advance(8 * DAY);
    await tick();
    expect(await lots(first.inviterId)).toHaveLength(1);
    const refused = (await t.db.select().from(referralAttempts)).filter(
      (a) => a.reason === 'monthly_limit',
    );
    expect(refused).toHaveLength(1);
    await tick();
    expect(
      (await t.db.select().from(referralAttempts)).filter((a) => a.reason === 'monthly_limit'),
    ).toHaveLength(1);
  });
});

describe('the admin list', () => {
  it('shows invitations with their status and the refused attempts', async () => {
    const { inviter, friend, code } = await pair();
    await inviter.referrals.open({ body: { code } });
    await friend.referrals.open({ body: { code } });
    const list = await referralsSvc().list(50, 0);
    expect(list.referrals.items[0]).toMatchObject({ status: 'waiting', giftAmount: 25_000 });
    expect(list.attempts.items[0]).toMatchObject({ reason: 'self' });
  });
});

describe('GET /me/referral for the Profile', () => {
  it('tells a friend their gift until it is used, with its minimum order and last day', async () => {
    const { friend, code } = await pair();
    expect((await codeOf(friend)).friendGift).toBeNull();
    await friend.referrals.open({ body: { code } });
    const mine = await codeOf(friend);
    expect(mine).toMatchObject({
      enabled: true,
      giftAmount: 25_000,
      rewardDelayDays: 7,
      friendGift: { amount: 25_000, minOrder: 99_000, lastDay: '2027-01-07' },
    });
  });

  it('hides the gift once the program is off', async () => {
    const { friend, code } = await pair();
    await friend.referrals.open({ body: { code } });
    await setting('referral.enabled', false);
    expect((await codeOf(friend)).friendGift).toBeNull();
  });

  it('counts the friends who opened the link for the inviter', async () => {
    const { inviter, friend, code } = await pair();
    await friend.referrals.open({ body: { code } });
    expect(await codeOf(inviter)).toMatchObject({ invited: 1, pending: 0, rewarded: 0 });
  });
});
