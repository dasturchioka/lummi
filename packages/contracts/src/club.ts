import { z } from 'zod';

/**
 * Profile «LUMMI Club» as the Mini App sees it (TZ Etap 2 §2.4, ADR 0050): the tier and what is
 * left to the next, the points balance with what is still on its way and what ends soon, the
 * certificate, and the last moves. Every number is the server's; the app adds nothing up.
 */
const som = z.number().int().nonnegative();
const tierName = z.object({
  key: z.enum(['club', 'gold', 'signature']),
  nameRu: z.string(),
  nameUz: z.string(),
});

export const myClubSchema = z.object({
  /** False while the Club is off: Profile shows nothing of it. */
  enabled: z.boolean(),
  tier: tierName.extend({ percent: z.number().int() }).nullable(),
  /** The tier above the one held (or the first, for a customer with none), and the spend it asks. */
  next: tierName.extend({ percent: z.number().int(), minSpend: som, remaining: som }).nullable(),
  /** Goods after discounts of the orders counted for the tier over its window, so'm. */
  spent: som,
  tierWindowDays: z.number().int(),
  /** Set when a fall is warned: the day the lower tier takes over, `YYYY-MM-DD`. */
  downgradeOn: z.string().nullable(),
  balance: z.object({
    /** What can be spent now (welcome points included, on an order from `welcomeMinOrder`). */
    usable: som,
    welcome: som,
    welcomeMinOrder: som,
    /** Earned, not yet arrived («скоро придут»), and the day they do. */
    pending: som,
    pendingOn: z.string().nullable(),
    /** The soonest end of usable points: how many, and the last day they work. */
    endingSoon: z.object({ amount: som, lastDay: z.string() }).nullable(),
  }),
  maxPayPercent: z.number().int(),
  certificate: z
    .object({ amount: som, lastDay: z.string(), daysLeft: z.number().int().nonnegative() })
    .nullable(),
  history: z.array(
    z.object({
      id: z.number().int(),
      kind: z.enum(['earn', 'spend', 'release', 'expire', 'clawback', 'adjust']),
      /** Why: purchase, welcome, review, order, order_released, expired, or the staff's own words. */
      reason: z.string().nullable(),
      delta: z.number().int(),
      orderNumber: z.number().int().nullable(),
      at: z.string(),
    }),
  ),
});
export type MyClubDto = z.infer<typeof myClubSchema>;
