import { describe, expect, it } from 'vitest';
import { cartStepUp } from '../src/pricing/cart-hints';
import { pointsEarned } from '../src/club/club-math';

const threshold = 250_000;

describe('cartStepUp (TZ §2.9)', () => {
  it('30 → 50 ml at 149 000 → 219 000 is 70 000 more', () => {
    const offer = cartStepUp({ effectivePrice: 149_000 }, { effectivePrice: 219_000 }, 1, {
      thresholdBaseAmount: 149_000,
      freeDeliveryThreshold: threshold,
    });
    expect(offer).toEqual({ extra: 70_000, freeDelivery: false });
  });

  it('says delivery turns free when the swap alone lifts the cart to the threshold', () => {
    const offer = cartStepUp({ effectivePrice: 149_000 }, { effectivePrice: 219_000 }, 1, {
      thresholdBaseAmount: 190_000,
      freeDeliveryThreshold: threshold,
    });
    expect(offer).toEqual({ extra: 70_000, freeDelivery: true });
  });

  it('multiplies the difference by the line quantity', () => {
    const offer = cartStepUp({ effectivePrice: 69_000 }, { effectivePrice: 149_000 }, 2, {
      thresholdBaseAmount: 138_000,
      freeDeliveryThreshold: threshold,
    });
    expect(offer).toEqual({ extra: 160_000, freeDelivery: true });
  });

  it('does not claim free delivery when it is already free', () => {
    const offer = cartStepUp({ effectivePrice: 149_000 }, { effectivePrice: 219_000 }, 1, {
      thresholdBaseAmount: 300_000,
      freeDeliveryThreshold: threshold,
    });
    expect(offer?.freeDelivery).toBe(false);
  });

  it('offers nothing when the larger bottle is not dearer', () => {
    expect(
      cartStepUp({ effectivePrice: 149_000 }, { effectivePrice: 149_000 }, 1, {
        thresholdBaseAmount: 0,
        freeDeliveryThreshold: threshold,
      }),
    ).toBeNull();
  });
});

describe('points on the card (TZ §2.9, §2.4)', () => {
  it('50 ml at 299 000 earns 14 950 / 20 930 / 29 900 at 5 / 7 / 10 %', () => {
    expect(pointsEarned(299_000, 5)).toBe(14_950);
    expect(pointsEarned(299_000, 7)).toBe(20_930);
    expect(pointsEarned(299_000, 10)).toBe(29_900);
  });
});
