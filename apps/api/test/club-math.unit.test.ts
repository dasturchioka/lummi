import { settingDefinitions } from '@lummi/contracts';
import { describe, expect, it } from 'vitest';
import { maxPointsPayable, pointsEarned, tierFor, type ClubTier } from '../src/club/club-math';

const tiers = settingDefinitions['club.tiers'].default as unknown as ClubTier[];
const [club, gold, signature] = tiers as [ClubTier, ClubTier, ClubTier];

describe('the default tiers are the TZ §2.4 table', () => {
  it('5 % / 7 % / 10 %, thresholds 0 / 500 000 / 1 500 000, birthday gifts 30 000 / 50 000 / 100 000', () => {
    expect(tiers.map((t) => [t.percent, t.minSpend, t.birthdayGift])).toEqual([
      [5, 0, 30_000],
      [7, 500_000, 50_000],
      [10, 1_500_000, 100_000],
    ]);
  });

  it('pass the setting’s own schema, and a bad set does not', () => {
    const schema = settingDefinitions['club.tiers'].schema;
    expect(schema.safeParse(tiers).success).toBe(true);
    // thresholds must grow, the first starts at 0, keys differ, exactly three
    expect(schema.safeParse([club, { ...gold, minSpend: 0 }, signature]).success).toBe(false);
    expect(schema.safeParse([{ ...club, minSpend: 1 }, gold, signature]).success).toBe(false);
    expect(schema.safeParse([club, gold, { ...signature, key: 'gold' }]).success).toBe(false);
    expect(schema.safeParse([club, gold]).success).toBe(false);
    // the keys are fixed: a customer holds a tier by its key, the owner renames through the names
    expect(schema.safeParse([club, { ...gold, key: 'premium' }, signature]).success).toBe(false);
    expect(schema.safeParse([club, { ...gold, nameRu: 'Премиум' }, signature]).success).toBe(true);
  });
});

describe('tierFor', () => {
  it('holds no tier before a first counted order', () => {
    expect(tierFor(tiers, 0, false)).toBeNull();
  });
  it('the first tier from the first order, Gold at 500 000, Signature at 1 500 000', () => {
    expect(tierFor(tiers, 99_000, true)?.key).toBe('club');
    expect(tierFor(tiers, 499_999, true)?.key).toBe('club');
    expect(tierFor(tiers, 500_000, true)?.key).toBe('gold'); // TZ acceptance: 500 000 → Gold
    expect(tierFor(tiers, 1_499_999, true)?.key).toBe('gold');
    expect(tierFor(tiers, 1_500_000, true)?.key).toBe('signature');
  });
});

describe('pointsEarned (TZ §2.4 example: a 50 ml bottle at 299 000)', () => {
  it('14 950 / 20 930 / 29 900 at 5 / 7 / 10 %', () => {
    expect(pointsEarned(299_000, 5)).toBe(14_950);
    expect(pointsEarned(299_000, 7)).toBe(20_930);
    expect(pointsEarned(299_000, 10)).toBe(29_900);
  });
  it('rounds down to a whole so’m and never earns on nothing', () => {
    expect(pointsEarned(99_999, 7)).toBe(6_999);
    expect(pointsEarned(0, 10)).toBe(0);
  });
});

describe('maxPointsPayable', () => {
  it('is 30 % of the goods, or the balance when that is smaller', () => {
    expect(maxPointsPayable(299_000, 30, 1_000_000)).toBe(89_700);
    expect(maxPointsPayable(299_000, 30, 5_000)).toBe(5_000);
  });
  it('is never negative', () => {
    expect(maxPointsPayable(0, 30, 10_000)).toBe(0);
    expect(maxPointsPayable(299_000, 30, 0)).toBe(0);
  });
});
