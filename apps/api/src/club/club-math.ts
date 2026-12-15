import type { SettingValue } from '@lummi/contracts';

/** The three tiers as the owner set them (`club.tiers`, ADR 0050). */
export type ClubTier = SettingValue<'club.tiers'>[number];

/**
 * The tier a customer holds for `spent` so'm of purchases over the window (goods after discounts,
 * no delivery, no returns): the highest whose threshold is reached. The first tier starts at 0 but
 * is held only after a first counted order, so a customer with none holds no tier (TZ §2.4: the
 * first tier is «с первого заказа»).
 */
export function tierFor(
  tiers: readonly ClubTier[],
  spent: number,
  hasCountedOrder: boolean,
): ClubTier | null {
  if (!hasCountedOrder) return null;
  let held: ClubTier | null = null;
  for (const tier of tiers) if (spent >= tier.minSpend) held = tier;
  return held;
}

/** Points a purchase earns: whole so'm, rounded down (14 950 of 299 000 at 5 %). */
export function pointsEarned(goodsTotal: number, percent: number): number {
  return Math.floor((goodsTotal * percent) / 100);
}

/**
 * The most points an order may be paid with: the ceiling's share of the goods (never delivery),
 * and never more than the balance. Whole so'm, rounded down (TZ §2.4: up to 30 % of goods).
 */
export function maxPointsPayable(
  goodsTotal: number,
  ceilingPercent: number,
  balance: number,
): number {
  return Math.max(0, Math.min(balance, Math.floor((goodsTotal * ceilingPercent) / 100)));
}

/** What the daily recalculation does with one customer's tier (TZ §2.4, ADR 0050). */
export type TierMove =
  | { kind: 'keep' }
  | { kind: 'set'; key: ClubTier['key'] | null }
  | { kind: 'warn' }
  | { kind: 'clear_warning' };

const DAY_MS = 86_400_000;

/**
 * A rise is applied at once; a fall waits: the customer is warned first, and the tier drops only
 * after `warnDays` and at most once in `minHoldDays` since it was reached. If the spend recovered
 * meanwhile the warning is cleared and nothing changes.
 */
/**
 * The day a warned fall happens: after the warning period and not before the tier has been held
 * the minimum time, whichever is later; what the customer is told and what the sweep does agree.
 */
export function downgradeAt(
  held: { since: Date | null; warnedAt: Date },
  rules: { warnDays: number; minHoldDays: number },
): Date {
  const warned = held.warnedAt.getTime() + rules.warnDays * DAY_MS;
  const held30 = held.since ? held.since.getTime() + rules.minHoldDays * DAY_MS : 0;
  return new Date(Math.max(warned, held30));
}

export function tierMove(
  tiers: readonly ClubTier[],
  held: { key: string | null; since: Date | null; warnedAt: Date | null },
  target: ClubTier | null,
  now: Date,
  rules: { warnDays: number; minHoldDays: number },
): TierMove {
  const rank = (key: string | null) => (key === null ? -1 : tiers.findIndex((t) => t.key === key));
  const from = rank(held.key);
  const to = rank(target?.key ?? null);
  if (to > from) return { kind: 'set', key: target!.key };
  if (to === from) return held.warnedAt ? { kind: 'clear_warning' } : { kind: 'keep' };
  if (held.warnedAt === null) return { kind: 'warn' };
  return now.getTime() >=
    downgradeAt({ since: held.since, warnedAt: held.warnedAt }, rules).getTime()
    ? { kind: 'set', key: target?.key ?? null }
    : { kind: 'keep' };
}
