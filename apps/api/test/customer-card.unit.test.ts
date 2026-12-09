import { describe, expect, it } from 'vitest';
import { customerFinance, type PaidOrderFigures } from '../src/finance/customer-card';

/** The owner's part of a customer's card (TZ Etap 2 §2.12 В, ADR 0062), as pure arithmetic. */
const NOW = new Date('2026-12-10T07:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const order = (over: Partial<PaidOrderFigures> = {}): PaidOrderFigures => ({
  paidAt: daysAgo(1),
  items: 300_000,
  discountAmount: 0,
  refunded: 0,
  profit: 100_000,
  ...over,
});

describe('customerFinance', () => {
  it('is all zeros for a customer without a paid order', () => {
    expect(customerFinance([], NOW, 365)).toEqual({
      purchases: { allTime: 0, lastWindow: 0, windowDays: 365, orders: 0 },
      profit: { total: 0, costedOrders: 0, uncostedOrders: 0 },
    });
  });

  it('counts items less the one discount less refunds, never delivery', () => {
    const f = customerFinance(
      [order({ items: 299_000, discountAmount: 50_000, refunded: 20_000 })],
      NOW,
      365,
    );
    expect(f.purchases.allTime).toBe(229_000);
    expect(f.purchases.lastWindow).toBe(229_000);
  });

  it('puts an order older than the window in the all-time sum only', () => {
    const f = customerFinance(
      [order({ paidAt: daysAgo(364) }), order({ paidAt: daysAgo(366), items: 200_000 })],
      NOW,
      365,
    );
    expect(f.purchases).toMatchObject({ allTime: 500_000, lastWindow: 300_000, orders: 2 });
  });

  it('takes the window from the setting, not from a constant', () => {
    const rows = [order({ paidAt: daysAgo(40) })];
    expect(customerFinance(rows, NOW, 30).purchases.lastWindow).toBe(0);
    expect(customerFinance(rows, NOW, 90).purchases.lastWindow).toBe(300_000);
  });

  it('sums the frozen profit and counts an order without a snapshot apart, not as zero', () => {
    const f = customerFinance(
      [order({ profit: 120_000 }), order({ profit: -5_000 }), order({ profit: null })],
      NOW,
      365,
    );
    expect(f.profit).toEqual({ total: 115_000, costedOrders: 2, uncostedOrders: 1 });
    // the uncosted order still counts as a purchase
    expect(f.purchases.orders).toBe(3);
    expect(f.purchases.allTime).toBe(900_000);
  });
});
