import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { certificateCodes, certificates, customers, eq, settings } from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { CertificateCodesBot, redeemCertificateCode } from '../src/club/certificate-codes';
import { shopper, slugs as slugsOf } from './harness/orders';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type TestApp } from './harness/test-app';

/** The Uzum card's code in the bot (TZ Etap 2 §2.3; ADR 0050), at the function the bot calls. */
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
  await t.db
    .insert(settings)
    .values({ key: 'club.enabled', value: true, updatedAt: new Date('2026-12-01T00:00:00Z') })
    .onConflictDoUpdate({ target: settings.key, set: { value: true } });
});

let next = 200;
async function customer() {
  const user: TestUser = { id: next++, first_name: 'C', language_code: 'ru' };
  const c = await shopper(t, user, `99890111${String(next).padStart(4, '0')}`);
  const me = await c.me.get();
  if (me.status !== 200) throw new Error('me');
  return { c, id: me.body.id };
}
async function code(limit = 2, o: { active?: boolean } = {}) {
  const [row] = await t.db
    .insert(certificateCodes)
    .values({ code: 'LUMMI50', amount: 50_000, validDays: 30, activationLimit: limit, ...o })
    .returning();
  return row!;
}
const redeem = (id: number, text: string) =>
  redeemCertificateCode(t.db, id, text, t.edges.clock.now());

describe('redeeming a certificate code', () => {
  it('gives 50 000 for 30 days to a customer with no order, and counts the activation', async () => {
    const row = await code();
    const { id } = await customer();
    const out = await redeem(id, '  lummi50 ');
    expect(out).toMatchObject({ result: 'issued', amount: 50_000 });
    const [cert] = await t.db.select().from(certificates).where(eq(certificates.customerId, id));
    expect(cert).toMatchObject({ source: 'uzum_code', codeId: row.id, amount: 50_000 });
    const [after] = await t.db.select().from(certificateCodes);
    expect(after!.activations).toBe(1);
  });

  it('is not ours when the text is no code, so it can be a review comment', async () => {
    await code();
    const { id } = await customer();
    expect(await redeem(id, 'Отличный аромат')).toEqual({ result: 'unknown' });
  });

  it('refuses a second certificate, a customer who already ordered, a spent or switched-off code', async () => {
    await code(1);
    const a = await customer();
    expect((await redeem(a.id, 'LUMMI50')).result).toBe('issued');
    expect((await redeem(a.id, 'LUMMI50')).result).toBe('has_certificate');
    const b = await customer();
    expect((await redeem(b.id, 'LUMMI50')).result).toBe('exhausted');

    await t.db.update(certificateCodes).set({ active: false, activationLimit: 5 });
    const c = await customer();
    expect((await redeem(c.id, 'LUMMI50')).result).toBe('inactive');

    await t.db.update(certificateCodes).set({ active: true });
    const d = await customer();
    const [slug] = await slugsOf(t, 1);
    await d.c.cart.addLine({ body: { slug: slug!, ml: 10, qty: 1 } });
    // an order of their own: placed through the same path the shop uses
    const { samarkandPoint } = await import('./harness/orders');
    const point = await samarkandPoint(t);
    const checkout = await d.c.checkout.get({ query: { regionId: point.regionId } });
    if (checkout.status !== 200) throw new Error('checkout');
    const placed = await d.c.orders.create({
      body: {
        recipientName: 'D D',
        recipientPhone: '+998901234567',
        delivery: { kind: 'point', pointId: point.id },
        consent: true,
        confirmedTotal: checkout.body.quote.total,
        confirmedDiscount: checkout.body.quote.discount,
        idempotencyKey: crypto.randomUUID(),
      },
    });
    expect(placed.status).toBe(201);
    expect((await redeem(d.id, 'LUMMI50')).result).toBe('has_orders');
  });

  it('does nothing while the Club is off', async () => {
    await code();
    const { id } = await customer();
    await t.db.update(settings).set({ value: false }).where(eq(settings.key, 'club.enabled'));
    expect((await redeem(id, 'LUMMI50')).result).toBe('club_off');
  });
});

describe('guessing codes', () => {
  it('stops being answered after the hourly limit of wrong guesses, and starts again an hour later', async () => {
    await code();
    const { id } = await customer();
    await t.db.update(customers).set({ telegramId: 777 }).where(eq(customers.id, id));
    const bot = new CertificateCodesBot({ enqueue: async () => 1 } as never, t.edges);
    const text = (s: string) => bot.onText(t.db, 777, s);
    for (let i = 0; i < 10; i++) expect(await text(`WRONG${i}`)).toBe(false);
    // the real code is now not honoured either: the guesses are what is being limited
    expect(await text('LUMMI50')).toBe(false);
    t.edges.clock.advance(61 * 60_000);
    expect(await text('LUMMI50')).toBe(true);
  });

  it('does not count ordinary chat as a guess', async () => {
    await code();
    const { id } = await customer();
    await t.db.update(customers).set({ telegramId: 778 }).where(eq(customers.id, id));
    const bot = new CertificateCodesBot({ enqueue: async () => 1 } as never, t.edges);
    for (let i = 0; i < 15; i++)
      expect(await bot.onText(t.db, 778, `hello there ${i}!`)).toBe(false);
    expect(await bot.onText(t.db, 778, 'LUMMI50')).toBe(true);
  });
});
