import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { HolidayBody } from '@lummi/contracts';
import { auditLog, customers, eq, fragrances, marketingMessages, promoCodes } from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { holidayText } from '../src/holidays/holidays.service';
import { WorkerRuntime } from '../src/worker/runtime';
import { giftSampleOff } from './harness/gift-sample';
import { orderBody, samarkandPoint, shopper, slugs } from './harness/orders';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/** Seam 1 (ADR 0028): holiday campaigns with personal codes (TZ Etap 2 §2.6, ADR 0056). */
const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/bts/bts-points.snapshot.json'), 'utf8'),
) as Snapshot;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** 12:00 Tashkent, 8 March 2027; the campaign runs 8-10 March. */
const NOON = new Date('2027-03-08T07:00:00Z');
beforeEach(async () => {
  t.edges.clock.set(NOON);
  await t.reset();
  await t.seedCatalog();
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
});

let next = 7000;
async function customer(over: { blocked?: boolean; optedOut?: boolean } = {}) {
  const user: TestUser = { id: next++, first_name: 'H', language_code: 'ru' };
  const c = await shopper(t, user, `99890555${String(next).padStart(4, '0')}`);
  const me = await c.me.get();
  if (me.status !== 200) throw new Error('me');
  await t.db
    .update(customers)
    .set({
      writeAccess: 'granted',
      botBlocked: over.blocked ?? false,
      marketingOptOutAt: over.optedOut ? NOON : null,
    })
    .where(eq(customers.id, me.body.id));
  return { c, id: me.body.id, user };
}

const body = (over: Partial<HolidayBody> = {}): HolidayBody => ({
  name: '8 Марта',
  startsOn: '2027-03-08',
  endsOn: '2027-03-10',
  audience: 'all',
  audienceDays: null,
  audienceType: null,
  benefit: 'percent',
  value: 15,
  maxDiscount: 50_000,
  minOrderTotal: null,
  textRu: 'С праздником! Ваш код {code} до 10 марта.',
  textUz: 'Bayram bilan! Kodingiz {code}, 10-martgacha.',
  ...over,
});

async function create(over: Partial<HolidayBody> = {}) {
  const owner = await t.ownerSession();
  const res = await owner.client.admin.holidays.create({ body: body(over) });
  if (res.status !== 201) throw new Error(`create ${res.status}`);
  return { owner, id: res.body.id };
}
const codesOf = (id: number) =>
  t.db.select().from(promoCodes).where(eq(promoCodes.holidayCampaignId, id)).orderBy(promoCodes.id);

describe('the owner’s «Праздники»', () => {
  it('is the owner’s alone', async () => {
    const m = (await t.managerSession()).client.admin.holidays;
    expect((await m.list()).status).toBe(403);
    expect((await m.create({ body: body() })).status).toBe(403);
  });

  it('saves a draft, edits it, and refuses an end before the start', async () => {
    const { owner, id } = await create();
    const list = await owner.client.admin.holidays.list();
    expect(list).toMatchObject({
      status: 200,
      body: { items: [{ id, name: '8 Марта', status: 'draft', stats: { codes: 0 } }] },
    });
    const edited = await owner.client.admin.holidays.update({
      params: { id },
      body: body({ value: 20 }),
    });
    expect(edited).toMatchObject({ status: 200, body: { value: 20 } });
    const bad = await owner.client.admin.holidays.create({ body: body({ endsOn: '2027-03-01' }) });
    expect(bad.status).toBe(400);
  });
});

describe('launching a campaign', () => {
  it('gives each reachable customer of the audience a personal code and one queued message with it', async () => {
    const a = await customer();
    const b = await customer();
    const blocked = await customer({ blocked: true });
    const optedOut = await customer({ optedOut: true });
    const { owner, id } = await create();
    const res = await owner.client.admin.holidays.launch({ params: { id } });
    expect(res).toMatchObject({ status: 200, body: { status: 'running', stats: { codes: 2 } } });

    const codes = await codesOf(id);
    expect(codes.map((c) => c.customerId).sort()).toEqual([a.id, b.id].sort());
    expect(codes.some((c) => c.customerId === blocked.id || c.customerId === optedOut.id)).toBe(
      false,
    );
    expect(new Set(codes.map((c) => c.code)).size).toBe(2);
    expect(codes[0]).toMatchObject({
      kind: 'percent',
      percent: 15,
      maxDiscount: 50_000,
      totalLimit: 1,
      perCustomerLimit: 1,
      active: false, // so that an older release refuses it
    });
    // 8 March 00:00 Tashkent to 23:59:59 on 10 March
    expect(codes[0]!.startsAt!.toISOString()).toBe('2027-03-07T19:00:00.000Z');
    expect(codes[0]!.expiresAt!.toISOString()).toBe('2027-03-10T18:59:59.000Z');

    const messages = await t.db.select().from(marketingMessages);
    expect(messages).toHaveLength(2);
    for (const m of messages) {
      const code = codes.find((c) => c.customerId === m.customerId)!.code;
      expect(m).toMatchObject({ scenario: 'holiday_campaign', dedupeKey: `h${id}` });
      expect(m.payload.ru.text).toContain(code);
      expect(m.payload.uz.text).toContain(code);
      expect(m.payload.ru.text).not.toContain('{code}');
    }
    expect(
      await t.db.select().from(auditLog).where(eq(auditLog.action, 'holiday.launched')),
    ).toHaveLength(1);
  });

  it('works once: a second launch is refused and gives nothing more', async () => {
    await customer();
    const { owner, id } = await create();
    await owner.client.admin.holidays.launch({ params: { id } });
    const again = await owner.client.admin.holidays.launch({ params: { id } });
    expect(again).toMatchObject({ status: 409, body: { code: 'already_launched' } });
    expect(await codesOf(id)).toHaveLength(1);
    // a launched campaign has its codes: it cannot be edited or deleted
    expect(
      (await owner.client.admin.holidays.update({ params: { id }, body: body() })).status,
    ).toBe(409);
    expect((await owner.client.admin.holidays.remove({ params: { id } })).status).toBe(409);
  });

  it('refuses a campaign whose last day is past', async () => {
    const { owner, id } = await create({ startsOn: '2027-03-01', endsOn: '2027-03-05' });
    const res = await owner.client.admin.holidays.launch({ params: { id } });
    expect(res).toMatchObject({ status: 409, body: { code: 'invalid' } });
    expect(await codesOf(id)).toHaveLength(0);
  });

  it('a campaign that starts later queues its message for 10:00 of the first day', async () => {
    await customer();
    const { owner, id } = await create({ startsOn: '2027-03-09', endsOn: '2027-03-10' });
    const res = await owner.client.admin.holidays.launch({ params: { id } });
    expect(res).toMatchObject({ status: 200, body: { status: 'upcoming' } });
    const [m] = await t.db.select().from(marketingMessages);
    expect(m!.plannedAt.toISOString()).toBe('2027-03-09T05:00:00.000Z');
  });

  it('the message goes out through the queue: shared limit, and the owner’s text with the code', async () => {
    const a = await customer();
    const { owner, id } = await create();
    await owner.client.admin.holidays.launch({ params: { id } });
    await t.app.get(WorkerRuntime).tick();
    const [m] = await t.db.select().from(marketingMessages);
    expect(m).toMatchObject({ customerId: a.id, status: 'sent' });
    const stats = (await owner.client.admin.holidays.list()).body;
    expect(stats).toMatchObject({ items: [{ stats: { codes: 1, sent: 1, waiting: 0 } }] });
  });
});

describe('the audience', () => {
  /** A customer with one placed order (a 10 ml of the first fragrance). */
  async function buyer() {
    const b = await customer();
    const [slug] = await slugs(t, 1);
    const cart = await b.c.cart.addLine({ body: { slug: slug!, ml: 10, qty: 1 } });
    if (cart.status !== 200) throw new Error('add');
    const point = await samarkandPoint(t);
    const res = await b.c.orders.create({
      body: orderBody(point.id, cart.body.quote.total),
    });
    if (res.status !== 201) throw new Error(`order ${res.status} ${JSON.stringify(res.body)}`);
    return { ...b, slug: slug! };
  }
  const count = async (q: Record<string, unknown>) => {
    const owner = await t.ownerSession();
    const res = await owner.client.admin.holidays.audience({ query: q as never });
    if (res.status !== 200) throw new Error(`audience ${res.status}`);
    return res.body;
  };

  it('«bought in the last N days» and «did not buy» split the customers', async () => {
    await buyer();
    await customer();
    expect(await count({ audience: 'all' })).toMatchObject({ total: 2, reachable: 2 });
    expect(await count({ audience: 'bought', audienceDays: 30 })).toMatchObject({ total: 1 });
    expect(await count({ audience: 'not_bought', audienceDays: 30 })).toMatchObject({ total: 1 });
  });

  it('an order older than the window no longer counts as a purchase', async () => {
    await buyer();
    t.edges.clock.set(new Date(NOON.getTime() + 40 * 86_400_000));
    expect(await count({ audience: 'bought', audienceDays: 30 })).toMatchObject({ total: 0 });
    expect(await count({ audience: 'not_bought', audienceDays: 30 })).toMatchObject({ total: 1 });
  });

  it('Homme / Femme / Unisex: those who ever bought a fragrance of that type', async () => {
    const b = await buyer();
    await customer();
    const [f] = await t.db
      .select({ type: fragrances.type })
      .from(fragrances)
      .where(eq(fragrances.slug, b.slug));
    const other = (['homme', 'femme', 'unisex'] as const).find((x) => x !== f!.type)!;
    expect(await count({ audience: 'all', audienceType: f!.type })).toMatchObject({ total: 1 });
    expect(await count({ audience: 'all', audienceType: other })).toMatchObject({ total: 0 });
  });

  it('a launch reaches only the audience', async () => {
    const b = await buyer();
    await customer();
    const { owner, id } = await create({ audience: 'bought', audienceDays: 30 });
    await owner.client.admin.holidays.launch({ params: { id } });
    expect((await codesOf(id)).map((c) => c.customerId)).toEqual([b.id]);
  });
});

describe('the personal code at the cart', () => {
  async function started() {
    const mine = await customer();
    const other = await customer();
    const { owner, id } = await create();
    await owner.client.admin.holidays.launch({ params: { id } });
    const codes = await codesOf(id);
    const codeOf = (customerId: number) => codes.find((c) => c.customerId === customerId)!.code;
    return { mine, other, id, owner, codeOf };
  }
  const apply = (c: Awaited<ReturnType<typeof customer>>['c'], code: string) =>
    c.cart.applyPromoCode({ body: { code } });

  it('takes its percent off for its own customer inside the dates', async () => {
    const { mine, codeOf } = await started();
    const [slug] = await slugs(t, 1);
    await mine.c.cart.addLine({ body: { slug: slug!, ml: 50, qty: 1 } }); // 219 000
    const res = await apply(mine.c, codeOf(mine.id));
    expect(res.status).toBe(200);
    const cart = await mine.c.cart.get();
    expect(cart).toMatchObject({
      status: 200,
      body: { quote: { discount: { type: 'promo_code', amount: 32_850 } } }, // 15% of 219 000
    });
  });

  it('is unknown to every other customer', async () => {
    const { mine, other, codeOf } = await started();
    const [slug] = await slugs(t, 1);
    await other.c.cart.addLine({ body: { slug: slug!, ml: 50, qty: 1 } });
    const res = await apply(other.c, codeOf(mine.id));
    expect(JSON.stringify(res.body)).toMatch(/unknown/);
  });

  it('stops after the last day', async () => {
    const { mine, codeOf } = await started();
    const [slug] = await slugs(t, 1);
    await mine.c.cart.addLine({ body: { slug: slug!, ml: 50, qty: 1 } });
    const code = codeOf(mine.id);
    t.edges.clock.set(new Date('2027-03-10T19:00:00Z')); // 00:00 on 11 March, Tashkent
    // a session lives an hour: sign in again
    const fresh = (await t.signIn(mine.user)).client;
    const res = await fresh.cart.applyPromoCode({ body: { code } });
    expect(JSON.stringify(res.body)).toMatch(/expired/);
  });

  it('stays out of the owner’s promo list', async () => {
    const { owner } = await started();
    expect(await owner.client.admin.promoCodes.list()).toMatchObject({ status: 200, body: [] });
  });
});

describe('the wording', () => {
  it('puts the code at {code}, or on a line of its own', () => {
    expect(holidayText('Ваш {code} ждёт', 'HABC', 'ru')).toBe('Ваш HABC ждёт');
    expect(holidayText('С праздником!', 'HABC', 'ru')).toBe('С праздником!\n\nВаш код: HABC');
    expect(holidayText('Bayram!', 'HABC', 'uz')).toBe('Bayram!\n\nSizning kodingiz: HABC');
  });
});
