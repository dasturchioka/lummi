import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CreateOrderBody } from '@lummi/contracts';
import { certificates, eq, orders } from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { certificateEnd } from '../src/club/certificates';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { samarkandPoint, shopper, slugs as slugsOf } from './harness/orders';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/**
 * Seam 1 (ADR 0028): the Club certificate as a discount source (ADR 0050, 0051; TZ Etap 2 §2.3).
 * Seed prices: 10 ml 69 000, 30 ml 149 000, 50 ml 219 000; delivery 25 000 below 250 000, counted
 * before a certificate. A certificate takes 50 000 off one 30 / 50 ml bottle.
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
  await importBtsPoints(t.db, snapshot);
});

const ali: TestUser = { id: 95, first_name: 'Ali', language_code: 'ru' };
type Client = Awaited<ReturnType<typeof shopper>>;
const DAY = 86_400_000;
const inDays = (n: number) => new Date(t.edges.clock.now().getTime() + n * DAY);

async function customerIdOf(c: Client) {
  const me = await c.me.get();
  if (me.status !== 200) throw new Error(`me: ${me.status}`);
  return me.body.id;
}
async function add(c: Client, slug: string, ml: 10 | 30 | 50) {
  const res = await c.cart.addLine({ body: { slug, ml, qty: 1 } });
  if (res.status !== 200) throw new Error(`add ${slug}: ${res.status}`);
}
async function cartOf(c: Client) {
  const res = await c.cart.get();
  if (res.status !== 200) throw new Error(`cart ${res.status}`);
  return res.body;
}
/** A certificate as a delivered Discovery set gives it: 50 000, 30 days (fixed at issue). */
async function certificate(customerId: number, o: { expiresAt?: Date; closedAt?: Date } = {}) {
  const [row] = await t.db
    .insert(certificates)
    .values({
      customerId,
      source: 'uzum_code',
      codeId: await codeId(),
      amount: 50_000,
      issuedAt: new Date(t.edges.clock.now().getTime() - 31 * DAY),
      expiresAt: o.expiresAt ?? certificateEnd(t.edges.clock.now(), 30),
      closedAt: o.closedAt ?? null,
    })
    .returning();
  return row!;
}
async function codeId() {
  const { certificateCodes } = await import('@lummi/db');
  const [row] = await t.db
    .insert(certificateCodes)
    .values({
      code: `LUMMI${Math.floor(Math.random() * 1e6)}`,
      amount: 50_000,
      validDays: 30,
      activationLimit: 5,
    })
    .returning();
  return row!.id;
}
async function orderBody(c: Client): Promise<CreateOrderBody> {
  const point = await samarkandPoint(t);
  const checkout = await c.checkout.get({ query: { regionId: point.regionId } });
  if (checkout.status !== 200) throw new Error(`checkout ${checkout.status}`);
  return {
    recipientName: 'Ali Valiyev',
    recipientPhone: '+998901234567',
    delivery: { kind: 'point', pointId: point.id },
    consent: true,
    confirmedTotal: checkout.body.quote.total,
    confirmedDiscount: checkout.body.quote.discount,
    idempotencyKey: crypto.randomUUID(),
  };
}
async function certificateRow(id: number) {
  const [row] = await t.db.select().from(certificates).where(eq(certificates.id, id));
  return row!;
}

async function aliWith50ml(o: Parameters<typeof certificate>[1] = {}) {
  const c = await shopper(t, ali, '998901112233');
  const customerId = await customerIdOf(c);
  const [slug] = await slugsOf(t, 1);
  const cert = await certificate(customerId, o);
  await add(c, slug!, 50);
  return { c, customerId, cert, slug: slug! };
}

describe('a certificate in the cart', () => {
  it('is applied by itself to the 50 ml bottle and shown with its last day, counted before the threshold', async () => {
    const { c, cert } = await aliWith50ml();
    const cart = await cartOf(c);
    expect(cart.quote).toMatchObject({
      itemsSubtotal: 219_000,
      discount: { type: 'certificate', id: cert.id, amount: 50_000 },
      thresholdBase: 'before',
      deliveryFee: 25_000, // 219 000 is under 250 000 even before the certificate
      total: 219_000 - 50_000 + 25_000,
    });
    expect(cart.discountOptions[0]).toMatchObject({
      applied: true,
      terms: { percent: null, lastDay: '2027-01-07' },
    });
  });

  it('is not offered once it has expired, been closed or is held by another order', async () => {
    const expired = await aliWith50ml({ expiresAt: new Date('2026-12-08T10:00:00Z') });
    expect((await cartOf(expired.c)).quote.discount).toBeNull();
    await t.reset();
    await t.seedCatalog();
    await importBtsPoints(t.db, snapshot);
    const closed = await aliWith50ml({ closedAt: new Date('2026-12-08T09:00:00Z') });
    expect((await cartOf(closed.c)).quote.discount).toBeNull();
  });

  it('does not cover a 10 ml bottle', async () => {
    const c = await shopper(t, ali, '998901112233');
    await certificate(await customerIdOf(c));
    const [slug] = await slugsOf(t, 1);
    await add(c, slug!, 10);
    expect((await cartOf(c)).quote.discount).toBeNull();
  });

  it('can be set aside with «Не применять» and keeps for a later order', async () => {
    const { c, cert } = await aliWith50ml();
    const res = await c.cart.chooseDiscount({ body: { type: 'none' } });
    expect(res.status).toBe(200);
    expect((await cartOf(c)).quote.discount).toBeNull();
    expect((await certificateRow(cert.id)).usedByOrderId).toBeNull();
  });
});

describe('an order with a certificate (ADR 0005 holds it, a cancel gives it back)', () => {
  it('holds it for the order at the quoted total, and the same certificate cannot go on a second order', async () => {
    const { c, cert, slug } = await aliWith50ml();
    const created = await c.orders.create({ body: await orderBody(c) });
    expect(created.status).toBe(201);
    if (created.status !== 201) return;
    expect(created.body.discount).toMatchObject({
      type: 'certificate',
      id: cert.id,
      amount: 50_000,
    });
    expect(created.body.total).toBe(194_000);
    const [order] = await t.db.select().from(orders).where(eq(orders.number, created.body.number));
    expect((await certificateRow(cert.id)).usedByOrderId).toBe(order!.id);

    // a second cart no longer sees it
    await add(c, slug, 50);
    expect((await cartOf(c)).quote.discount).toBeNull();
  });

  it('comes back when the shopper cancels the unpaid order, while it is still within validity', async () => {
    const { c, cert } = await aliWith50ml();
    const created = await c.orders.create({ body: await orderBody(c) });
    if (created.status !== 201) throw new Error(`order ${created.status}`);
    const cancelled = await c.orders.cancel({
      params: { number: created.body.number },
      body: { expectedStatus: 'awaiting_payment' },
    });
    expect(cancelled.status).toBe(200);
    expect((await certificateRow(cert.id)).usedByOrderId).toBeNull();
  });

  it('is lost with the order when it had expired by the time of the cancel', async () => {
    const { c, cert } = await aliWith50ml({ expiresAt: inDays(1) });
    const created = await c.orders.create({ body: await orderBody(c) });
    if (created.status !== 201) throw new Error(`order ${created.status}`);
    t.edges.clock.advance(2 * DAY);
    const again = (await t.signIn(ali)).client; // the session did not last two days
    const cancelled = await again.orders.cancel({
      params: { number: created.body.number },
      body: { expectedStatus: 'awaiting_payment' },
    });
    expect(cancelled.status).toBe(200);
    expect((await certificateRow(cert.id)).usedByOrderId).not.toBeNull();
  });
});
