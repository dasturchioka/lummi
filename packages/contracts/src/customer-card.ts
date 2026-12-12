import { z } from 'zod';
import { myClubSchema } from './club';

/**
 * The admin customer card's club, referral and finance block (TZ Etap 2 §2.12 В, ADR 0062).
 * `club` and `referral` are for every staff member; `finance` (what the customer bought, and what
 * the shop earned on them) is the owner's alone and is `null` for a manager: the server leaves it
 * out, the screen never has to hide it.
 */
export const customerCardSchema = z.object({
  /** What a manager needs to serve the customer: the level, the balance, the certificate, the moves. */
  club: myClubSchema.pick({
    enabled: true,
    tier: true,
    balance: true,
    certificate: true,
    history: true,
  }),
  referral: z.object({
    /** Who brought this customer in by a personal link; null for one who came on their own. */
    invitedBy: z.object({ id: z.number().int(), name: z.string() }).nullable(),
    /** Friends who opened this customer's link and were linked to them. */
    invited: z.number().int().nonnegative(),
    /** Of those, friends with at least one order that is not cancelled. */
    invitedWithOrder: z.number().int().nonnegative(),
  }),
  finance: z
    .object({
      /** Items less the one discount less refunds, delivery never in it (same as the Home «Деньги»). */
      purchases: z.object({
        allTime: z.number().int(),
        lastWindow: z.number().int(),
        /** The window in days (`club.tierWindowDays`, 365). */
        windowDays: z.number().int().positive(),
        /** The orders behind the all-time figure. */
        orders: z.number().int().nonnegative(),
      }),
      /** The frozen cost snapshots' profit of the same orders; an order without one is not in it. */
      profit: z.object({
        total: z.number().int(),
        costedOrders: z.number().int().nonnegative(),
        uncostedOrders: z.number().int().nonnegative(),
      }),
    })
    .nullable(),
});
export type CustomerCard = z.infer<typeof customerCardSchema>;
