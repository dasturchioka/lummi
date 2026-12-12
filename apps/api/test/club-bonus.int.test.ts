import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CreateOrderBody } from '@lummi/contracts';
import { eq, orders, pointsEntries, pointsLots, reviews, settings } from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { grantReviewPoints } from '../src/club/bonus';
import { pointsBalances } from '../src/club/points';
import { samarkandPoint, shopper, slugs as slugsOf } from './harness/orders';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/** Welcome and review points (TZ Etap 2 §2.4; ADR 0050). */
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
  await importBtsPoints(t.db, snapshot);
});

const clubOn = () =>
  t.db
    .insert(settings)
    .values({ key: 'club.enabled', value: true, updatedAt: t.edges.clock.now() })
    .onConflictDoUpdate({ target: settings.key, set: { value: true } });

let next = 300;
async function customer() {
  const user: TestUser = { id: next++, first_name: 'C', language_code: 'ru' };
  const c = await shopper(t, user, `99890222${String(next).padStart(4, '0')}`);
  const me = await c.me.get();
  if (me.status !== 200) throw new Error('me');
  return { c, id: me.body.id };
}
const lotsOf = (id: number) => t.db.select().from(pointsLots).where(eq(pointsLots.customerId, id));

async function placedOrder(c: Awaited<ReturnType<typeof customer>>['c']) {
  const [slug] = await slugsOf(t, 1);
  await c.cart.addLine({ body: { slug: slug!, ml: 10, qty: 1 } });
  const point = await samarkandPoint(t);
  const checkout = await c.checkout.get({ query: { regionId: point.regionId } });
  if (checkout.status !== 200) throw new Error('checkout');
  const body: CreateOrderBody = {
    recipientName: 'A B',
    recipientPhone: '+998901234567',
    delivery: { kind: 'point', pointId: point.id },
    consent: true,
    confirmedTotal: checkout.body.quote.total,
    confirmedDiscount: checkout.body.quote.discount,
    idempotencyKey: crypto.randomUUID(),
  };
  const res = await c.orders.create({ body });
  if (res.status !== 201) throw new Error(`order ${res.status}`);
  const [o] = await t.db.select().from(orders).where(eq(orders.number, res.body.number));
  return o!;
}

describe('welcome points', () => {
  it('go to a customer who registers after the Club is on: 5 000 for 60 days, usable at once', async () => {
    await clubOn();
    const { id } = await customer();
    const [lot] = await lotsOf(id);
    expect(lot).toMatchObject({ kind: 'welcome', amount: 5_000, remaining: 5_000 });
    expect(lot!.expiresAt.getTime() - t.edges.clock.now().getTime()).toBe(60 * 86_400_000);
    expect(await pointsBalances(t.db, id, t.edges.clock.now())).toEqual({
      regular: 0,
      welcome: 5_000,
    });
  });

  it('are not given while the Club is off, nor to a customer who registered before it', async () => {
    const before = await customer();
    await clubOn();
    expect(await lotsOf(before.id)).toHaveLength(0);
    // signing in again later is no registration
    await shopper(t, { id: next - 1, first_name: 'C', language_code: 'ru' }, '998902220000');
    expect(await lotsOf(before.id)).toHaveLength(0);
  });
});

describe('review points', () => {
  async function review(
    o: { orderId: number; customerId: number },
    v: { comment: string | null; published?: boolean },
  ) {
    const [row] = await t.db
      .insert(reviews)
      .values({
        ...o,
        rating: 5,
        comment: v.comment,
        step: 'done',
        published: v.published ?? true,
      })
      .returning();
    return row!;
  }
  const grant = (id: number) =>
    t.db.transaction((tx) => grantReviewPoints(tx, id, 1, t.edges.clock.now()));

  it('give 5 000 once for a published review with a comment of an order placed in the Club', async () => {
    await clubOn();
    const { c, id } = await customer();
    const o = await placedOrder(c);
    const r = await review({ orderId: o.id, customerId: id }, { comment: 'Прекрасный аромат' });
    expect(await grant(r.id)).toBe(true);
    expect(await grant(r.id)).toBe(false);
    const lots = (await lotsOf(id)).filter((l) => l.kind === 'review');
    expect(lots).toHaveLength(1);
    expect(lots[0]).toMatchObject({ amount: 5_000, reviewId: r.id });
    const e = await t.db.select().from(pointsEntries).where(eq(pointsEntries.lotId, lots[0]!.id));
    expect(e.map((x) => [x.kind, x.delta, x.actorType])).toEqual([['earn', 5_000, 'staff']]);
  });

  it('give nothing for a rating alone, an unpublished review, or an order from before the Club', async () => {
    const { c, id } = await customer();
    const old = await placedOrder(c);
    await clubOn();
    const r1 = await review({ orderId: old.id, customerId: id }, { comment: 'Хороший' });
    expect(await grant(r1.id)).toBe(false);

    const c2 = await customer();
    const o2 = await placedOrder(c2.c);
    const bare = await review({ orderId: o2.id, customerId: c2.id }, { comment: null });
    expect(await grant(bare.id)).toBe(false);
    await t.db
      .update(reviews)
      .set({ comment: 'Теперь с текстом', published: false })
      .where(eq(reviews.id, bare.id));
    expect(await grant(bare.id)).toBe(false);
  });
});
