import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { OrderStatus } from '@lummi/contracts';
import {
  and,
  carts,
  customers,
  eq,
  fragrances,
  marketingMessages,
  orders,
  outbox,
  pointsLots,
  promoCodes,
  referralAttempts,
  referrals,
  savedPoints,
  settings,
  volumes,
} from '@lummi/db';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { dictionaries } from '@lummi/i18n/all';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { OrderStatusService, type TransitionActor } from '../src/order-status/order-status.service';
import { planMarketing, twoLanguages } from '../src/notifications/marketing';
import { ReceiptsService } from '../src/receipts/receipts.service';
import { WorkerRuntime } from '../src/worker/runtime';
import { giftSampleOff } from './harness/gift-sample';
import { orderBody, samarkandPoint, shopper, slugs } from './harness/orders';
import { payWithCredit } from './harness/payments';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/** QA of Etap 2 blocks 3 and 4 with hand-computed values. */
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
beforeEach(async () => {
  t.edges.clock.set(new Date('2026-12-08T07:00:00Z'));
  await t.reset();
  await t.seedCatalog();
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
  await setting('club.enabled', true);
  await setting('club.welcome.points', 0);
});
async function setting(key: string, value: unknown, at = new Date('2026-12-01T00:00:00Z')) {
  await t.db
    .insert(settings)
    .values({ key, value, updatedAt: at })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: at } });
}
const tick = () => t.app.get(WorkerRuntime).tick();
const advance = (ms: number) => t.edges.clock.set(new Date(t.edges.clock.now().getTime() + ms));
const machine = () => t.app.get(OrderStatusService);
type Client = Awaited<ReturnType<typeof shopper>>;
let uid = 8000;
async function person(phone?: string) {
  const user: TestUser = { id: uid++, first_name: 'Q', language_code: 'ru' };
  const c = await shopper(t, user, phone ?? `99890777${String(uid).padStart(4, '0')}`);
  const me = await c.me.get();
  if (me.status !== 200) throw new Error('me');
  return { c, id: me.body.id, user };
}
async function quoteOf(c: Client) {
  const point = await samarkandPoint(t);
  const res = await c.checkout.get({ query: { regionId: point.regionId } });
  if (res.status !== 200) throw new Error(`checkout ${res.status}`);
  return { quote: res.body.quote, point };
}
async function place(c: Client, o: { phone?: string; confirm?: number } = {}) {
  const { quote, point } = await quoteOf(c);
  return c.orders.create({
    body: {
      ...orderBody(point.id, o.confirm ?? quote.total),
      confirmedDiscount: quote.discount,
      ...(o.phone ? { recipientPhone: o.phone } : {}),
    },
  });
}
let shade = 0;
const RECEIPT = () =>
  sharp({
    create: {
      width: 300,
      height: 600,
      channels: 3,
      background: { r: 250, g: 250, b: (shade += 3) },
    },
  })
    .png()
    .toBuffer();
async function deliver(number: number) {
  const [order] = await t.db.select().from(orders).where(eq(orders.number, number));
  const sent = await t.app
    .get(ReceiptsService)
    .submit(order!.customerId, number, await RECEIPT(), { fileName: null, source: 'miniapp' });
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
async function setTen(slug: string, price: number) {
  const [f] = await t.db.select().from(fragrances).where(eq(fragrances.slug, slug));
  await t.db
    .update(volumes)
    .set({ price })
    .where(and(eq(volumes.fragranceId, f!.id), eq(volumes.ml, 10)));
}
const referralLots = async (customerId: number) =>
  (await t.db.select().from(pointsLots)).filter(
    (l) => l.customerId === customerId && l.kind === 'referral',
  );

describe('R: referral', () => {
  async function trio() {
    const inviter = await person('998901110001');
    const friend = await person('998902220002');
    const r = await inviter.c.me.referral();
    if (r.status !== 200) throw new Error('ref');
    return { inviter, friend, code: r.body.code };
  }

  it('R0 off by default: no link is made, attempt logged as disabled, no gift', async () => {
    const { friend, code } = await trio();
    const res = await friend.c.referrals.open({ body: { code } });
    expect(res.status === 200 && res.body.linked).toBe(false);
    expect(await t.db.select().from(referrals)).toHaveLength(0);
    expect((await t.db.select().from(referralAttempts))[0]?.reason).toBe('disabled');
  });

  it('R1 boundary: goods of 99 000 get 25 000 off (total 99 000 with 25 000 delivery), 98 999 get nothing', async () => {
    await setting('referral.enabled', true);
    const [slug] = await slugs(t, 1);
    await setTen(slug!, 99_000);
    const { friend, code } = await trio();
    await friend.c.referrals.open({ body: { code } });
    await friend.c.cart.addLine({ body: { slug: slug!, ml: 10, qty: 1 } });
    const { quote } = await quoteOf(friend.c);
    expect(quote.discount).toMatchObject({ type: 'friend_gift', amount: 25_000 });
    expect(quote.deliveryFee).toBe(25_000);
    expect(quote.total).toBe(99_000 - 25_000 + 25_000);

    await setTen(slug!, 98_999);
    const q2 = (await quoteOf(friend.c)).quote;
    expect(q2.discount).toBeNull();
    expect(q2.total).toBe(98_999 + 25_000);
  });

  it('R2 a 299 000 set: 25 000 off, 274 000 is over 250 000 so delivery is free, total 274 000', async () => {
    await setting('referral.enabled', true);
    const { friend, code } = await trio();
    await friend.c.referrals.open({ body: { code } });
    await friend.c.cart.addDiscovery({ body: { qty: 1 } });
    const { quote } = await quoteOf(friend.c);
    expect(quote.discount).toMatchObject({ type: 'friend_gift', amount: 25_000 });
    expect(quote.deliveryFee).toBe(0);
    expect(quote.total).toBe(274_000);
  });

  it('R3 recipient = inviter phone: checkout is 409 total_changed, gift closed (same_phone), second try goes without the gift', async () => {
    await setting('referral.enabled', true);
    const { friend, code } = await trio();
    await friend.c.referrals.open({ body: { code } });
    await friend.c.cart.addDiscovery({ body: { qty: 1 } });
    const first = await place(friend.c, { phone: '+998 90 111 00 01' });
    expect(first.status).toBe(409);
    expect((await t.db.select().from(referralAttempts))[0]?.reason).toBe('same_phone');
    const [row] = await t.db.select().from(referrals);
    expect(row!.giftClosedAt).not.toBeNull();
    const second = await place(friend.c, { phone: '+998 90 111 00 01' });
    expect(second.status).toBe(201);
    if (second.status === 201) expect(second.body.total).toBe(299_000);
  });

  it('R4 same point: a BTS point the inviter saved closes the gift', async () => {
    await setting('referral.enabled', true);
    const { inviter, friend, code } = await trio();
    const point = await samarkandPoint(t);
    await t.db.insert(savedPoints).values({
      customerId: inviter.id,
      btsPointId: point.id,
      recipientName: 'X',
      recipientPhone: '998909999999',
      lastUsedAt: t.edges.clock.now(),
    } as never);
    await friend.c.referrals.open({ body: { code } });
    await friend.c.cart.addDiscovery({ body: { qty: 1 } });
    const res = await place(friend.c);
    expect(res.status).toBe(409);
    expect((await t.db.select().from(referralAttempts))[0]?.reason).toBe('same_point');
  });

  it('R5 reward: delivered + 7 days gives exactly 25 000 once, usable at once; sweeps twice add nothing', async () => {
    await setting('referral.enabled', true);
    const { inviter, friend, code } = await trio();
    await friend.c.referrals.open({ body: { code } });
    await friend.c.cart.addDiscovery({ body: { qty: 1 } });
    const res = await place(friend.c);
    if (res.status !== 201) throw new Error(`order ${res.status}`);
    await deliver(res.body.number);
    advance(7 * DAY + 60_000);
    await tick();
    await tick();
    const lots = await referralLots(inviter.id);
    expect(lots).toHaveLength(1);
    expect(lots[0]).toMatchObject({ amount: 25_000, remaining: 25_000 });
    expect(lots[0]!.availableAt.getTime()).toBeLessThanOrEqual(t.edges.clock.now().getTime());
  });

  it('R6 monthly limit: the refused reward is tried again on the 1st of the next month (ADR 0053)', async () => {
    await setting('referral.enabled', true);
    await setting('referral.monthlyLimit', 1);
    const inviter = await person('998901110001');
    const r = await inviter.c.me.referral();
    if (r.status !== 200) throw new Error('ref');
    for (const [i, phone] of ['998902220002', '998902220003'].entries()) {
      const f = await person(phone);
      await f.c.referrals.open({ body: { code: r.body.code } });
      await f.c.cart.addDiscovery({ body: { qty: i + 1 } });
      advance(60_000);
      const res = await place(f.c);
      if (res.status !== 201) throw new Error(`order ${res.status}`);
      await deliver(res.body.number);
    }
    t.edges.clock.set(new Date('2026-12-20T07:00:00Z'));
    await tick();
    expect(await referralLots(inviter.id)).toHaveLength(1); // the limit
    // 1 January 2027, 10:00 Tashkent
    t.edges.clock.set(new Date('2027-01-01T05:00:00Z'));
    await tick();
    expect(await referralLots(inviter.id)).toHaveLength(2);
  });

  it('R7 Tashkent month edge', async () => {
    const { tashkentMonthStart } = await import('../src/club/referrals');
    expect(tashkentMonthStart(new Date('2026-12-31T20:00:00Z')).toISOString()).toBe(
      '2026-12-31T19:00:00.000Z',
    );
    expect(tashkentMonthStart(new Date('2026-12-31T18:59:59Z')).toISOString()).toBe(
      '2026-11-30T19:00:00.000Z',
    );
  });
});

describe('N: notifications', () => {
  const sent = async () => await t.db.select().from(outbox);
  async function planAt(customerId: number, at: Date, key = 'k') {
    await t.db.transaction((tx) =>
      planMarketing(tx, [
        {
          customerId,
          scenario: 'repeat_order',
          dedupeKey: key,
          plannedAt: at,
          ...twoLanguages((l) => ({ text: `repeat ${l}`, buttons: [] })),
        },
      ]),
    );
  }
  it('N1 quiet hours: 09:59:59 and 21:00:00 Tashkent hold, 10:00:00 and 20:59:59 send', async () => {
    const cases: [string, boolean][] = [
      ['2026-12-10T04:59:59Z', false], // 09:59:59
      ['2026-12-10T05:00:00Z', true], // 10:00:00
      ['2026-12-10T15:59:59Z', true], // 20:59:59
      ['2026-12-10T16:00:00Z', false], // 21:00:00
    ];
    for (const [iso, expected] of cases) {
      await t.reset();
      await t.seedCatalog();
      const p = await person();
      t.edges.clock.set(new Date(iso));
      await planAt(p.id, t.edges.clock.now());
      await tick();
      expect([iso, (await sent()).some((r) => /repeat/.test(r.text))]).toEqual([iso, expected]);
    }
  });

  it('N2 first order: 23h59 no, 24h00 yes (welcome 20 000)', async () => {
    await setting('club.welcome.points', 20_000);
    await setting('notifications.firstOrder.enabled', true, new Date('2026-12-01T00:00:00Z'));
    t.edges.clock.set(new Date('2026-12-10T07:00:00Z'));
    const p = await person();
    await t.db
      .update(customers)
      .set({ createdAt: new Date(t.edges.clock.now().getTime() - 24 * HOUR + 60_000) })
      .where(eq(customers.id, p.id));
    await tick();
    expect(await t.db.select().from(marketingMessages)).toHaveLength(0);
    advance(2 * 60_000);
    await tick();
    await tick();
    const rows = await t.db.select().from(marketingMessages);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('sent');
    expect((await sent()).filter((r) => /20\D000/.test(r.text))).toHaveLength(1);
  });

  it('N3 cart 3h boundary, one message per stage, sweeps idempotent, second stage not before 24h', async () => {
    await setting('notifications.cart.enabled', true, new Date('2026-12-01T00:00:00Z'));
    const p = await person();
    const [slug] = await slugs(t, 1);
    await p.c.cart.addLine({ body: { slug: slug!, ml: 30, qty: 1 } });
    await t.db.update(carts).set({ updatedAt: t.edges.clock.now() });
    advance(3 * HOUR - 60_000);
    await tick();
    expect(await t.db.select().from(marketingMessages)).toHaveLength(0);
    advance(2 * 60_000);
    await tick();
    await tick();
    expect(await t.db.select().from(marketingMessages)).toHaveLength(1);
    advance(20 * HOUR); // 23h03 since the cart changed
    await tick();
    const stages = (await t.db.select().from(marketingMessages)).map(
      (r) => r.dedupeKey.split(':')[0],
    );
    expect(stages).toEqual(['a1']);
  });

  it('N4 every default marketing text: no banned words, at most 2 emoji, UZ has no Cyrillic', () => {
    const banned = /копи[яюи]|реплик|оригинал|oil perfume|масляные|nusxa|replika|originali/i;
    const emoji = /\p{Extended_Pictographic}/gu;
    const flat = (o: unknown, out: string[] = []): string[] => {
      if (typeof o === 'string') out.push(o);
      else if (o && typeof o === 'object') for (const v of Object.values(o)) flat(v, out);
      return out;
    };
    const customerKeys = ['firstOrder', 'cart', 'setToBottle', 'repeat'] as const;
    for (const l of ['ru', 'uz'] as const) {
      const m = dictionaries[l].marketing as Record<string, unknown>;
      const texts = [
        ...customerKeys.flatMap((k) => flat(m[k])),
        ...flat(m.optOut),
        ...flat(m.optedOut),
        ...flat(m.optedIn),
      ];
      for (const s of texts) {
        expect(s).not.toMatch(banned);
        expect((s.match(emoji) ?? []).length).toBeLessThanOrEqual(2);
        if (l === 'uz') expect(s).not.toMatch(/[А-Яа-яЁё]/);
      }
    }
  });

  it('N5 the abandoned-cart message in UZ has no Russian fragments (item label)', async () => {
    await setting('notifications.cart.enabled', true, new Date('2026-12-01T00:00:00Z'));
    const p = await person();
    const [slug] = await slugs(t, 1);
    await p.c.cart.addLine({ body: { slug: slug!, ml: 30, qty: 1 } });
    await p.c.cart.addDiscovery({ body: { qty: 1 } });
    await t.db.update(carts).set({ updatedAt: t.edges.clock.now() });
    advance(4 * HOUR);
    await tick();
    const [m] = await t.db.select().from(marketingMessages);
    expect(m!.payload.uz.text).not.toMatch(/[А-Яа-яЁё]/);
  });
});

describe('C: cart hints and points', () => {
  it('C1 10 ml: delivery saved 25 000; step-up 30 -> 50 for 2 units is +140 000; PUT switches the line', async () => {
    const [a, b] = await slugs(t, 2);
    const p = await person();
    const add = await p.c.cart.addLine({ body: { slug: a!, ml: 10, qty: 1 } });
    if (add.status !== 200) throw new Error();
    expect(add.body.quote.deliveryFee).toBe(25_000);
    expect(add.body.suggestions.every((s) => s.savesDelivery === 25_000)).toBe(true);
    const add2 = await p.c.cart.addLine({ body: { slug: b!, ml: 30, qty: 2 } });
    if (add2.status !== 200) throw new Error();
    const offer = add2.body.stepUpOffers.find((o) => o.slug === b);
    expect(offer).toMatchObject({ fromMl: 30, toMl: 50, extra: 140_000, freeDelivery: false });
    const sw = await p.c.cart.stepUp({ params: { lineId: offer!.lineId } });
    if (sw.status !== 200) throw new Error();
    expect(sw.body.quote.itemsSubtotal).toBe(69_000 + 2 * 219_000);
    expect(sw.body.stepUpOffers.find((o) => o.slug === b)).toBeUndefined();
  });

  it('C2 points on the card at the first tier percent', async () => {
    const [slug] = await slugs(t, 1);
    const p = await person();
    const r = await p.c.catalog.fragrance({ params: { slug: slug! } });
    if (r.status !== 200) throw new Error();
    expect(r.body.clubPoints).toEqual([
      { ml: 10, points: 3_450 },
      { ml: 30, points: 7_450 },
      { ml: 50, points: 10_950 },
    ]);
  });
});

describe('H: holiday campaign', () => {
  const body = {
    name: '8 Марта',
    startsOn: '2027-03-08',
    endsOn: '2027-03-10',
    audience: 'all' as const,
    audienceDays: null,
    audienceType: null,
    benefit: 'percent' as const,
    value: 15,
    maxDiscount: null,
    minOrderTotal: null,
    textRu: 'С праздником! Ваш код {code}.',
    textUz: 'Bayram bilan! Kodingiz {code}.',
  };
  async function launched() {
    const mine = await person();
    const other = await person();
    await t.db.update(customers).set({ writeAccess: 'granted' }).where(eq(customers.id, mine.id));
    await t.db.update(customers).set({ writeAccess: 'granted' }).where(eq(customers.id, other.id));
    const owner = await t.ownerSession();
    const created = await owner.client.admin.holidays.create({ body });
    if (created.status !== 201) throw new Error('create');
    const out = await owner.client.admin.holidays.launch({ params: { id: created.body.id } });
    expect(out.status).toBe(200);
    const code = (await t.db.select().from(promoCodes)).find((c) => c.customerId === mine.id)!.code;
    return { mine, other, code, owner, id: created.body.id };
  }
  async function tryCode(user: TestUser, code: string, slug: string) {
    const { client } = await t.signIn(user);
    const before = await client.cart.get();
    if (before.status === 200 && before.body.lines.length === 0)
      await client.cart.addLine({ body: { slug, ml: 50, qty: 1 } });
    const res = await client.cart.applyPromoCode({ body: { code } });
    const cart = await client.cart.get();
    return { res, cart };
  }

  it('H1 validity edges (Tashkent): 23:59:59 on 7 March no, 00:00 on 8 March yes (15% of 219 000 = 32 850), 23:59:59 on 10 March yes, 00:00 on 11 March no', async () => {
    t.edges.clock.set(new Date('2027-03-01T07:00:00Z'));
    const { mine, other, code } = await launched();
    const [slug] = await slugs(t, 1);
    const at = async (iso: string) => {
      t.edges.clock.set(new Date(iso));
      const r = await tryCode(mine.user, code, slug!);
      if (r.cart.status !== 200) throw new Error('cart');
      return r.cart.body.quote.discount;
    };
    expect(await at('2027-03-07T18:59:59Z')).toBeNull();
    expect(await at('2027-03-07T19:00:00Z')).toMatchObject({ type: 'promo_code', amount: 32_850 });
    expect(await at('2027-03-10T18:59:59Z')).toMatchObject({ type: 'promo_code', amount: 32_850 });
    expect(await at('2027-03-10T19:00:00Z')).toBeNull();
    // another customer never gets it, inside the dates
    t.edges.clock.set(new Date('2027-03-09T07:00:00Z'));
    const o = await tryCode(other.user, code, slug!);
    if (o.cart.status !== 200) throw new Error('cart');
    expect(o.cart.body.quote.discount).toBeNull();
  });

  it('H2 launched at 22:00 Tashkent on the first day: nothing sent at night, one message at 10:00, none twice', async () => {
    t.edges.clock.set(new Date('2027-03-08T17:00:00Z')); // 22:00 on 8 March
    const { mine } = await launched();
    await tick();
    expect((await t.db.select().from(outbox)).filter((r) => /Ваш код/.test(r.text))).toHaveLength(
      0,
    );
    t.edges.clock.set(new Date('2027-03-09T05:00:00Z')); // 10:00 on 9 March
    await tick();
    await tick();
    const msgs = (await t.db.select().from(outbox)).filter((r) => /Ваш код/.test(r.text));
    expect(msgs.filter((m) => m.chatId === mine.user.id)).toHaveLength(1);
  });

  it('H3 a code used by an order cannot be used twice; a repeat launch gives nothing more', async () => {
    t.edges.clock.set(new Date('2027-03-08T07:00:00Z'));
    const { mine, code, owner, id } = await launched();
    const [slug] = await slugs(t, 1);
    const r = await tryCode(mine.user, code, slug!);
    expect(r.res.status).toBe(200);
    const { client } = await t.signIn(mine.user);
    const ordered = await place(client);
    expect(ordered.status).toBe(201);
    // 219 000 - 32 850 = 186 150, under 250 000: delivery 25 000
    if (ordered.status === 201) expect(ordered.body.total).toBe(186_150 + 25_000);
    await client.cart.addLine({ body: { slug: slug!, ml: 50, qty: 1 } });
    await client.cart.applyPromoCode({ body: { code } });
    const cart = await client.cart.get();
    if (cart.status !== 200) throw new Error('cart');
    expect(cart.body.quote.discount).toBeNull();
    const second = await owner.client.admin.holidays.launch({ params: { id } });
    expect(second.status).not.toBe(200);
  });
});

describe('O: opt-out from the Profile', () => {
  it('O1 PUT /me/marketing stops queued offers: dropped as opted_out, nothing sent', async () => {
    const p = await person();
    await t.db.update(customers).set({ writeAccess: 'granted' }).where(eq(customers.id, p.id));
    const off = await p.c.me.setMarketing({ body: { optOut: true } as never });
    expect(off.status).toBe(200);
    await t.db.transaction((tx) =>
      planMarketing(tx, [
        {
          customerId: p.id,
          scenario: 'repeat_order',
          dedupeKey: 'x',
          plannedAt: t.edges.clock.now(),
          ...twoLanguages((l) => ({ text: `repeat ${l}`, buttons: [] })),
        },
      ]),
    );
    advance(3 * HOUR);
    await tick();
    expect((await t.db.select().from(outbox)).some((r) => /repeat/.test(r.text))).toBe(false);
    const rows = await t.db.select().from(marketingMessages);
    expect(rows[0]).toMatchObject({ status: 'dropped', droppedReason: 'opted_out' });
  });
});
