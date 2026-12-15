import { describe, expect, it } from 'vitest';
import { discountShares } from '../src/reports/discount-shares';

const lines = [
  { position: 0, lineTotal: 299_000, markedDown: false },
  { position: 1, lineTotal: 99_000, markedDown: false },
  { position: 2, lineTotal: 69_000, markedDown: true },
];

describe('discountShares: where an order’s one discount sits', () => {
  it('puts a certificate on the single bottle it names, like an upgrade right', () => {
    const d = { type: 'certificate', id: 1, amount: 50_000, lineKey: '1' } as const;
    expect(discountShares(lines, d, 50_000)).toEqual([0, 50_000, 0]);
  });

  it('shares Club points over every line by total, marked-down ones too, adding up exactly', () => {
    const shares = discountShares(lines, { type: 'points', amount: 10_000 }, 10_000);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(10_000);
    expect(shares.every((s) => s > 0)).toBe(true);
  });

  it('keeps a code off the marked-down line (ADR 0008)', () => {
    const shares = discountShares(
      lines,
      { type: 'birthday_coupon', id: 1, amount: 10_000 },
      10_000,
    );
    expect(shares[2]).toBe(0);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(10_000);
  });

  it('refuses a certificate naming a line that is not there', () => {
    const d = { type: 'certificate', id: 1, amount: 50_000, lineKey: '9' } as const;
    expect(() => discountShares(lines, d, 50_000)).toThrow(/certificate on line 9/);
  });
});
