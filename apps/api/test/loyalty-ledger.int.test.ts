import { customers, loyaltyEntries, orders, regions } from '@lummi/db';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  accrueDue,
  balanceOf,
  grantLot,
  expireDue,
  InsufficientPointsError,
  refundSpend,
  revokeGrant,
  spend,
} from '../src/loyalty/ledger';
import { createTestApp, type TestApp } from './harness/test-app';

/**
 * Seam 2 (ADR 0049): the points ledger on a real Postgres. Expected figures come from the TZ v1.3
 * (2.4): points arrive 7 days after «Доставлен» and live 120 days; spending takes the lot that
 * expires first; the balance is never below zero.
 */

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.reset();
});

const DAY = 86_400_000;
const day = (n: number) => new Date(Date.UTC(2026, 11, 1) + n * DAY);

async function newCustomer(telegramId = 501) {
  const [c] = await t.db
    .insert(customers)
    .values({ telegramId, firstName: 'Ali', language: 'ru' })
    .returning({ id: customers.id });
  return c!.id;
}

/** A bare order row: the ledger only needs something to hang a spend on. */
async function newOrder(customerId: number, itemsSubtotal = 100_000) {
  const [region] = await t.db
    .insert(regions)
    .values({
      code: `r${customerId}`,
      btsId: customerId,
      nameRu: 'Р',
      nameUz: 'R',
      deliveryTariff: 25_000,
      position: customerId,
    })
    .onConflictDoNothing()
    .returning({ id: regions.id });
  const regionId =
    region?.id ?? (await t.db.select({ id: regions.id }).from(regions).limit(1))[0]!.id;
  const [o] = await t.db
    .insert(orders)
    .values({
      customerId,
      reserveUntil: day(1),
      recipientName: 'Ali',
      recipientPhone: '+998901234567',
      regionId,
      regionNameRu: 'Р',
      regionNameUz: 'R',
      typedAddress: 'Samarkand',
      idempotencyKey: randomUUID(),
      itemsSubtotal,
      deliveryFee: 25_000,
      thresholdBase: 'after',
      thresholdBaseAmount: itemsSubtotal,
      total: itemsSubtotal + 25_000,
      amountDue: itemsSubtotal + 25_000,
    })
    .returning({ id: orders.id });
  return o!.id;
}

async function ledgerSum(customerId: number) {
  const rows = await t.db.select().from(loyaltyEntries);
  return rows.filter((e) => e.customerId === customerId).reduce((s, e) => s + e.amount, 0);
}

describe('a cashback grant waits seven days', () => {
  it('is «скоро придут» for six days and spendable on the seventh', async () => {
    const customerId = await newCustomer();
    await grantLot(t.db, {
      customerId,
      kind: 'cashback',
      amount: 12_450,
      availableAt: day(7),
      expiresAt: day(7 + 120),
      now: day(0),
    });

    expect(await accrueDue(t.db, day(6))).toBe(0);
    expect(await balanceOf(t.db, customerId, day(6))).toEqual({ available: 0, pending: 12_450 });

    expect(await accrueDue(t.db, day(7))).toBe(1);
    expect(await balanceOf(t.db, customerId, day(7))).toEqual({ available: 12_450, pending: 0 });
    // the sweep is safe to run twice
    expect(await accrueDue(t.db, day(8))).toBe(0);
  });
});

describe('spending', () => {
  it('takes the lot that expires first, and the ledger always sums to the balance', async () => {
    const customerId = await newCustomer();
    // A lives longer than B; both are spendable on day 10
    await grantLot(t.db, {
      customerId,
      kind: 'cashback',
      amount: 10_000,
      availableAt: day(0),
      expiresAt: day(50),
      now: day(0),
    });
    await grantLot(t.db, {
      customerId,
      kind: 'review',
      amount: 5_000,
      availableAt: day(0),
      expiresAt: day(30),
      now: day(0),
    });
    const orderId = await newOrder(customerId);

    await spend(t.db, { customerId, orderId, amount: 8_000, itemsTotal: 100_000, now: day(10) });

    // 5 000 from the review lot (B), then 3 000 from the cashback lot (A)
    expect(await balanceOf(t.db, customerId, day(10))).toEqual({ available: 7_000, pending: 0 });
    expect(await ledgerSum(customerId)).toBe(7_000);
    const spends = (await t.db.select().from(loyaltyEntries)).filter((e) => e.kind === 'spend');
    expect(spends.map((e) => e.amount).sort((a, b) => a - b)).toEqual([-5_000, -3_000]);
  });

  it('refuses more than is available and changes nothing', async () => {
    const customerId = await newCustomer();
    await grantLot(t.db, {
      customerId,
      kind: 'cashback',
      amount: 4_000,
      availableAt: day(0),
      expiresAt: day(50),
      now: day(0),
    });
    const orderId = await newOrder(customerId);

    await expect(
      spend(t.db, { customerId, orderId, amount: 4_001, itemsTotal: 100_000, now: day(1) }),
    ).rejects.toBeInstanceOf(InsufficientPointsError);
    expect(await balanceOf(t.db, customerId, day(1))).toEqual({ available: 4_000, pending: 0 });
  });

  it('counts welcome points only when the items reach 150 000', async () => {
    const customerId = await newCustomer();
    await grantLot(t.db, {
      customerId,
      kind: 'welcome',
      amount: 5_000,
      availableAt: day(0),
      expiresAt: day(60),
      minOrderTotal: 150_000,
      now: day(0),
    });
    const small = await newOrder(customerId, 149_000);
    const big = await newOrder(customerId, 150_000);

    await expect(
      spend(t.db, { customerId, orderId: small, amount: 5_000, itemsTotal: 149_000, now: day(1) }),
    ).rejects.toBeInstanceOf(InsufficientPointsError);
    await spend(t.db, {
      customerId,
      orderId: big,
      amount: 5_000,
      itemsTotal: 150_000,
      now: day(1),
    });
    expect(await balanceOf(t.db, customerId, day(1))).toEqual({ available: 0, pending: 0 });
  });
});

describe('a cancelled order gives its points back', () => {
  it('returns the lots still in date and does not revive an expired one', async () => {
    const customerId = await newCustomer();
    await grantLot(t.db, {
      customerId,
      kind: 'cashback',
      amount: 10_000,
      availableAt: day(0),
      expiresAt: day(50),
      now: day(0),
    });
    await grantLot(t.db, {
      customerId,
      kind: 'review',
      amount: 5_000,
      availableAt: day(0),
      expiresAt: day(30),
      now: day(0),
    });
    const orderId = await newOrder(customerId);
    await spend(t.db, { customerId, orderId, amount: 8_000, itemsTotal: 100_000, now: day(10) });

    // cancelled on day 40: the review lot (5 000) ended on day 30, the cashback lot (3 000) lives on
    expect(await refundSpend(t.db, orderId, day(40))).toBe(3_000);

    expect(await balanceOf(t.db, customerId, day(40))).toEqual({ available: 10_000, pending: 0 });
    expect(await ledgerSum(customerId)).toBe(10_000);
    // a second cancel (a retried request) returns nothing more
    expect(await refundSpend(t.db, orderId, day(40))).toBe(0);
    expect(await ledgerSum(customerId)).toBe(10_000);
  });
});

describe('expiry', () => {
  it('burns what is left of a lot after its day, once, and the ledger follows', async () => {
    const customerId = await newCustomer();
    await grantLot(t.db, {
      customerId,
      kind: 'cashback',
      amount: 10_000,
      availableAt: day(0),
      expiresAt: day(30),
      now: day(0),
    });
    const orderId = await newOrder(customerId);
    await spend(t.db, { customerId, orderId, amount: 4_000, itemsTotal: 100_000, now: day(5) });

    expect(await expireDue(t.db, day(29))).toBe(0);
    expect(await expireDue(t.db, day(30))).toBe(6_000);
    expect(await expireDue(t.db, day(31))).toBe(0);

    expect(await balanceOf(t.db, customerId, day(31))).toEqual({ available: 0, pending: 0 });
    // +10 000 accrued, -4 000 spent, -6 000 expired
    expect(await ledgerSum(customerId)).toBe(0);
  });
});

describe('a return takes the cashback of that order away', () => {
  it('cancels a grant that was still waiting, leaving no trace in the balance', async () => {
    const customerId = await newCustomer();
    const orderId = await newOrder(customerId);
    await grantLot(t.db, {
      customerId,
      kind: 'cashback',
      amount: 12_000,
      availableAt: day(7),
      expiresAt: day(127),
      orderId,
      now: day(0),
    });

    expect(await revokeGrant(t.db, orderId, 'cashback', day(3))).toBe(12_000);

    expect(await balanceOf(t.db, customerId, day(3))).toEqual({ available: 0, pending: 0 });
    expect(await accrueDue(t.db, day(8))).toBe(0);
    expect(await ledgerSum(customerId)).toBe(0);
  });

  it('takes back only what is left of an accrued grant: the spent part stays spent, the balance never goes negative', async () => {
    const customerId = await newCustomer();
    const earning = await newOrder(customerId);
    const spending = await newOrder(customerId);
    await grantLot(t.db, {
      customerId,
      kind: 'cashback',
      amount: 10_000,
      availableAt: day(0),
      expiresAt: day(120),
      orderId: earning,
      now: day(0),
    });
    await spend(t.db, {
      customerId,
      orderId: spending,
      amount: 6_000,
      itemsTotal: 100_000,
      now: day(5),
    });

    expect(await revokeGrant(t.db, earning, 'cashback', day(10))).toBe(4_000);

    expect(await balanceOf(t.db, customerId, day(10))).toEqual({ available: 0, pending: 0 });
    // +10 000 accrued, -6 000 spent, -4 000 clawed back
    expect(await ledgerSum(customerId)).toBe(0);
    // the grant is revoked once
    expect(await revokeGrant(t.db, earning, 'cashback', day(11))).toBe(0);
  });
});

describe('two orders at once', () => {
  it('cannot spend the same points twice', async () => {
    const customerId = await newCustomer();
    await grantLot(t.db, {
      customerId,
      kind: 'cashback',
      amount: 5_000,
      availableAt: day(0),
      expiresAt: day(50),
      now: day(0),
    });
    const a = await newOrder(customerId);
    const b = await newOrder(customerId);
    const take = (orderId: number) =>
      t.db.transaction((tx) =>
        spend(tx, { customerId, orderId, amount: 4_000, itemsTotal: 100_000, now: day(1) }),
      );

    const results = await Promise.allSettled([take(a), take(b)]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await balanceOf(t.db, customerId, day(1))).toEqual({ available: 1_000, pending: 0 });
    expect(await ledgerSum(customerId)).toBe(1_000);
  });
});
