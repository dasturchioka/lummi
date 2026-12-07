import { settingDefinitions } from '@lummi/contracts';
import { describe, expect, it } from 'vitest';
import {
  quote,
  type Entitlement,
  type PricingSettings,
  type QuoteInput,
  type QuoteLineInput,
} from '../src/pricing/quote';

/**
 * Seam 1 of the LUMMI Club work (ADR 0050, TZ Etap 2 v1.3 2.3, 2.7): the new discount options
 * through quote(). Every expected figure is worked out by hand from the TZ's own examples, never
 * recomputed the way quote() does it.
 */

const NOW = new Date('2026-12-10T07:00:00Z');
const IN_20_DAYS = new Date('2026-12-30T07:00:00Z');
const TARIFF = 25_000;

const DEFAULTS: PricingSettings = {
  freeDeliveryThreshold: settingDefinitions['pricing.freeDeliveryThreshold'].default,
  thresholdBase: settingDefinitions['pricing.thresholdBase'].default,
  discountsApplyToMarkedDown: settingDefinitions['pricing.discountsApplyToMarkedDown'].default,
  fullSizeVolumesMl: settingDefinitions['pricing.fullSizeVolumesMl'].default,
  setDiscountScope: settingDefinitions['entitlements.setDiscountScope'].default,
  clubThresholdBase: { certificate: 'before', friendGift: 'after', points: 'after' },
};

function volume(
  key: string,
  fragranceId: number,
  volumeMl: number,
  regular: number,
): QuoteLineInput {
  return {
    key,
    item: { kind: 'volume', fragranceId, volumeMl },
    qty: 1,
    price: { regular, markdown: null },
    soldOut: false,
  };
}

function input(over: Partial<QuoteInput> & Pick<QuoteInput, 'lines'>): QuoteInput {
  return {
    entitlements: [],
    promoCode: null,
    choice: null,
    deliveryTariff: TARIFF,
    settings: DEFAULTS,
    now: NOW,
    ...over,
  };
}

function set(key: string, regular: number): QuoteLineInput {
  return { key, item: { kind: 'set' }, qty: 1, price: { regular, markdown: null }, soldOut: false };
}

function birthday(id: number, percent: number, maxAmount: number): Entitlement {
  return { type: 'birthday_coupon', id, percent, maxAmount, expiresAt: IN_20_DAYS };
}

function certificate(id: number, amount = 50_000): Entitlement {
  return { type: 'certificate', id, source: 'set', amount, expiresAt: IN_20_DAYS };
}

describe("certificate (TZ 2.3: 50 000 so'm on one 30 or 50 ml bottle)", () => {
  it('50 ml for 299 000 with the certificate costs 249 000 and ships free: the threshold is measured before it', () => {
    const q = quote(
      input({ lines: [volume('l1', 1, 50, 299_000)], entitlements: [certificate(7)] }),
    );

    expect(q.discount).toEqual({
      type: 'certificate',
      id: 7,
      source: 'set',
      amount: 50_000,
      lineKey: 'l1',
    });
    expect(q.deliveryFee).toBe(0);
    expect(q.total).toBe(249_000);
  });

  // The four cases below pin rules the first slice already implements (they were not red first).
  it('does not cover a 10 ml bottle or a set: nothing is discounted', () => {
    const q = quote(
      input({
        lines: [volume('l1', 1, 10, 69_000), set('l2', 99_000)],
        entitlements: [certificate(7)],
      }),
    );

    expect(q.discount).toBeNull();
    expect(q.total).toBe(168_000 + TARIFF);
  });

  it('never takes off more than the bottle costs', () => {
    // a 30 ml bottle on sale for 40 000: the certificate gives 40 000, not 50 000; 40 000 is below the threshold
    const q = quote(
      input({ lines: [volume('l1', 1, 30, 40_000)], entitlements: [certificate(7, 50_000)] }),
    );

    expect(q.discount).toMatchObject({ type: 'certificate', amount: 40_000, lineKey: 'l1' });
    expect(q.total).toBe(TARIFF);
  });

  it('takes the dearest covered bottle', () => {
    const q = quote(
      input({
        lines: [volume('l1', 1, 30, 189_000), volume('l2', 2, 50, 299_000)],
        entitlements: [certificate(7)],
      }),
    );

    expect(q.discount).toMatchObject({ type: 'certificate', amount: 50_000, lineKey: 'l2' });
    expect(q.total).toBe(189_000 + 299_000 - 50_000);
  });

  it('beats a birthday coupon with a bigger amount when that coupon brings delivery back (one discount per order)', () => {
    // 299 000 items. Coupon 20 % = 59 800, measured after: 239 200 < 250 000, so delivery 25 000 is charged: total 264 200.
    // Certificate 50 000, measured before: 299 000 >= 250 000, delivery free: total 249 000.
    const q = quote(
      input({
        lines: [volume('l1', 1, 50, 299_000)],
        entitlements: [birthday(3, 20, 100_000), certificate(7)],
      }),
    );

    expect(q.discount).toMatchObject({ type: 'certificate', id: 7 });
    expect(q.total).toBe(249_000);
    expect(q.alternatives).toHaveLength(1);
    expect(q.alternatives[0]).toMatchObject({
      discount: { type: 'birthday_coupon', amount: 59_800 },
      total: 264_200,
      // dearer than the applied certificate, so it is cheaper by nothing
      cheaperBy: 0,
    });
  });
});

describe('points (TZ 2.4: up to 30 % of the items, instead of a discount)', () => {
  const lot = (remaining: number, minOrderTotal: number | null = null) => ({
    remaining,
    minOrderTotal,
  });

  it('pays up to 30 % of the items: 299 000 takes 89 700, and delivery is charged because the threshold is measured after', () => {
    // 30 % of 299 000 = 89 700 (below the 100 000 held). After: 209 300 < 250 000, so delivery 25 000: total 234 300,
    // still lower than the 299 000 of no discount at all, so the points are applied on their own.
    const q = quote(
      input({
        lines: [volume('l1', 1, 50, 299_000)],
        points: { lots: [lot(100_000)], maxSharePercent: 30 },
      }),
    );

    expect(q.discount).toEqual({ type: 'points', amount: 89_700 });
    expect(q.deliveryFee).toBe(TARIFF);
    expect(q.total).toBe(234_300);
  });
});
