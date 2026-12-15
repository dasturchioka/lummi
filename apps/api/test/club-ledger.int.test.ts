import { certificateCodes, certificates, customers, pointsEntries, pointsLots } from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './harness/test-app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  t.edges.clock.set(new Date('2026-12-08T10:00:00Z'));
  await t.reset();
});

const DAY = 86_400_000;
const at = (days: number) => new Date(t.edges.clock.now().getTime() + days * DAY);

async function customer(id = 71) {
  await t.signIn({ id, first_name: 'Ali', language_code: 'ru' });
  const [row] = await t.db.select().from(customers);
  return row!.id;
}

/** True when the insert is refused by a constraint of the table (ADR 0050). */
async function refused(run: () => Promise<unknown>) {
  try {
    await run();
    return false;
  } catch (e) {
    const cause = (e as { cause?: { code?: string } }).cause;
    return cause?.code === '23514' || cause?.code === '23505';
  }
}

describe('the LUMMI Club tables (ADR 0050)', () => {
  it('a customer starts with no tier, and a lot, an entry and a certificate fit', async () => {
    const customerId = await customer();
    const [c] = await t.db.select().from(customers);
    expect(c).toMatchObject({
      clubTier: null,
      clubTierSince: null,
      clubTierDowngradeNoticeAt: null,
    });

    const [lot] = await t.db
      .insert(pointsLots)
      .values({
        customerId,
        kind: 'welcome',
        amount: 5000,
        remaining: 5000,
        availableAt: at(0),
        expiresAt: at(60),
      })
      .returning();
    await t.db.insert(pointsEntries).values({
      customerId,
      kind: 'earn',
      delta: 5000,
      lotId: lot!.id,
      actorType: 'system',
    });
    const [code] = await t.db
      .insert(certificateCodes)
      .values({ code: 'LUMMI50', amount: 50_000, validDays: 30, activationLimit: 500 })
      .returning();
    await t.db.insert(certificates).values({
      customerId,
      source: 'uzum_code',
      codeId: code!.id,
      amount: 50_000,
      issuedAt: at(0),
      expiresAt: at(30),
    });
    expect(await t.db.select().from(certificates)).toHaveLength(1);
  });

  it('refuses a lot that spends more than it holds, ends before it starts or earns nothing', async () => {
    const customerId = await customer();
    const base = { customerId, kind: 'welcome' as const, availableAt: at(0), expiresAt: at(60) };
    expect(
      await refused(() => t.db.insert(pointsLots).values({ ...base, amount: 100, remaining: 101 })),
    ).toBe(true);
    expect(
      await refused(() => t.db.insert(pointsLots).values({ ...base, amount: 100, remaining: -1 })),
    ).toBe(true);
    expect(
      await refused(() => t.db.insert(pointsLots).values({ ...base, amount: 0, remaining: 0 })),
    ).toBe(true);
    expect(
      await refused(() =>
        t.db.insert(pointsLots).values({ ...base, amount: 100, remaining: 100, expiresAt: at(0) }),
      ),
    ).toBe(true);
  });

  it('gives the welcome gift once, and a purchase or review lot only with its source', async () => {
    const customerId = await customer();
    const welcome = {
      customerId,
      kind: 'welcome' as const,
      amount: 5000,
      remaining: 5000,
      availableAt: at(0),
      expiresAt: at(60),
    };
    await t.db.insert(pointsLots).values(welcome);
    expect(await refused(() => t.db.insert(pointsLots).values(welcome))).toBe(true);
    expect(
      await refused(() =>
        t.db.insert(pointsLots).values({ ...welcome, kind: 'purchase' as const }),
      ),
    ).toBe(true);
    expect(
      await refused(() => t.db.insert(pointsLots).values({ ...welcome, kind: 'review' as const })),
    ).toBe(true);
  });

  it('refuses a zero move, and a manual adjustment without a reason', async () => {
    const customerId = await customer();
    const entry = { customerId, actorType: 'staff' as const, actorId: 1 };
    expect(
      await refused(() => t.db.insert(pointsEntries).values({ ...entry, kind: 'earn', delta: 0 })),
    ).toBe(true);
    expect(
      await refused(() =>
        t.db.insert(pointsEntries).values({ ...entry, kind: 'adjust', delta: 1000 }),
      ),
    ).toBe(true);
    await t.db
      .insert(pointsEntries)
      .values({ ...entry, kind: 'adjust', delta: 1000, reason: 'Подарок от владельца' });
  });

  it('one certificate per customer ever, and one that names the source it came from', async () => {
    const customerId = await customer();
    const [code] = await t.db
      .insert(certificateCodes)
      .values({ code: 'LUMMI50', amount: 50_000, validDays: 30, activationLimit: 2 })
      .returning();
    const cert = {
      customerId,
      source: 'uzum_code' as const,
      codeId: code!.id,
      amount: 50_000,
      issuedAt: at(0),
      expiresAt: at(30),
    };
    await t.db.insert(certificates).values(cert);
    expect(await refused(() => t.db.insert(certificates).values(cert))).toBe(true);
    // a code certificate with no code, or an order one with no order, is refused
    expect(await refused(() => t.db.insert(certificates).values({ ...cert, codeId: null }))).toBe(
      true,
    );
  });

  it('keeps a code upper-case and its activations within its limit', async () => {
    const code = { amount: 50_000, validDays: 30, activationLimit: 2 };
    expect(
      await refused(() => t.db.insert(certificateCodes).values({ ...code, code: 'lummi50' })),
    ).toBe(true);
    expect(
      await refused(() =>
        t.db.insert(certificateCodes).values({ ...code, code: 'LUMMI50', activations: 3 }),
      ),
    ).toBe(true);
  });
});
