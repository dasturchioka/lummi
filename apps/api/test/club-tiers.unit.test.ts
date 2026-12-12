import { describe, expect, it } from 'vitest';
import { tierMove, type ClubTier } from '../src/club/club-math';

const tiers: ClubTier[] = [
  { key: 'club', nameRu: 'a', nameUz: 'a', minSpend: 0, percent: 5, birthdayGift: 0 },
  { key: 'gold', nameRu: 'b', nameUz: 'b', minSpend: 500_000, percent: 7, birthdayGift: 0 },
  { key: 'signature', nameRu: 'c', nameUz: 'c', minSpend: 1_500_000, percent: 10, birthdayGift: 0 },
];
const rules = { warnDays: 14, minHoldDays: 30 };
const NOW = new Date('2026-12-10T00:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const gold = tiers[1]!;
const club = tiers[0]!;

describe('tierMove (TZ §2.4: a rise at once, a fall warned and slow)', () => {
  it('rises at once, from nothing or from a lower tier', () => {
    expect(tierMove(tiers, { key: null, since: null, warnedAt: null }, club, NOW, rules)).toEqual({
      kind: 'set',
      key: 'club',
    });
    expect(
      tierMove(tiers, { key: 'club', since: daysAgo(1), warnedAt: null }, gold, NOW, rules),
    ).toEqual({ kind: 'set', key: 'gold' });
  });
  it('keeps the tier when nothing changed, and clears a warning when the spend recovered', () => {
    expect(
      tierMove(tiers, { key: 'gold', since: daysAgo(90), warnedAt: null }, gold, NOW, rules),
    ).toEqual({ kind: 'keep' });
    expect(
      tierMove(tiers, { key: 'gold', since: daysAgo(90), warnedAt: daysAgo(5) }, gold, NOW, rules),
    ).toEqual({ kind: 'clear_warning' });
  });
  it('warns first when the spend falls, then drops after 14 days', () => {
    expect(
      tierMove(tiers, { key: 'gold', since: daysAgo(90), warnedAt: null }, club, NOW, rules),
    ).toEqual({ kind: 'warn' });
    expect(
      tierMove(tiers, { key: 'gold', since: daysAgo(90), warnedAt: daysAgo(13) }, club, NOW, rules),
    ).toEqual({ kind: 'keep' });
    expect(
      tierMove(tiers, { key: 'gold', since: daysAgo(90), warnedAt: daysAgo(14) }, club, NOW, rules),
    ).toEqual({ kind: 'set', key: 'club' });
  });
  it('never drops a tier held for less than a month, even after the warning', () => {
    expect(
      tierMove(tiers, { key: 'gold', since: daysAgo(20), warnedAt: daysAgo(15) }, club, NOW, rules),
    ).toEqual({ kind: 'keep' });
  });
  it('falls to no tier when nothing counted is left', () => {
    expect(
      tierMove(tiers, { key: 'club', since: daysAgo(90), warnedAt: daysAgo(20) }, null, NOW, rules),
    ).toEqual({ kind: 'set', key: null });
  });
});
