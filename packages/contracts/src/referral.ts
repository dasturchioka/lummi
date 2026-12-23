import { z } from 'zod';
import { REFERRAL_ATTEMPT_REASONS } from './constants';

/**
 * The referral «Подари другу» (ADR 0053, TZ Etap 2 §2.5): the Profile's link and counts, the
 * friend's open of `startapp=r_<code>`, and the admin's list of invitations and refused attempts.
 */
const som = z.number().int().nonnegative();

export const referralErrorSchema = z.object({ code: z.enum(['unauthorized', 'forbidden']) });

export const myReferralSchema = z.object({
  /** False while the program is off: Profile shows no button. */
  enabled: z.boolean(),
  code: z.string(),
  /** `https://t.me/<bot>?startapp=r_<code>`: what the button shares. */
  link: z.string(),
  /** What the friend gets and what the inviter gets, so'm; the minimum order for the gift. */
  giftAmount: som,
  giftMinOrder: som,
  rewardPoints: som,
  /** Days after the friend's order is delivered that the inviter's points arrive. */
  rewardDelayDays: z.number().int().nonnegative(),
  invited: z.number().int().nonnegative(),
  /** Friends whose gift order is placed and not yet rewarded. */
  pending: z.number().int().nonnegative(),
  rewarded: z.number().int().nonnegative(),
  /**
   * The gift this customer holds as a friend while it can still be used (a first order, within its
   * term): what it is, the order it needs, its last day (Tashkent `YYYY-MM-DD`). Null otherwise.
   */
  friendGift: z.object({ amount: som, minOrder: som, lastDay: z.string() }).nullable(),
});
export type MyReferralDto = z.infer<typeof myReferralSchema>;

export const openReferralBodySchema = z.object({ code: z.string().trim().min(3).max(40) });
/** Always 200: an unknown or refused code is not an error page, the shop opens as usual. */
export const openReferralResultSchema = z.object({ linked: z.boolean() });

export const referralAttemptReasonSchema = z.enum(REFERRAL_ATTEMPT_REASONS);

export const adminReferralsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const person = z.object({ id: z.number().int(), name: z.string() });

export const adminReferralsSchema = z.object({
  referrals: z.object({
    total: z.number().int().nonnegative(),
    items: z.array(
      z.object({
        id: z.number().int(),
        inviter: person,
        invitee: person,
        openedAt: z.string(),
        giftAmount: som,
        giftExpiresAt: z.string(),
        /** The order that used the gift, once one did. */
        orderNumber: z.number().int().nullable(),
        status: z.enum(['waiting', 'used', 'closed', 'expired', 'rewarded']),
        rewardPoints: som.nullable(),
      }),
    ),
  }),
  attempts: z.object({
    total: z.number().int().nonnegative(),
    items: z.array(
      z.object({
        id: z.number().int(),
        inviter: person.nullable(),
        invitee: person,
        code: z.string(),
        reason: referralAttemptReasonSchema,
        orderNumber: z.number().int().nullable(),
        createdAt: z.string(),
      }),
    ),
  }),
});
export type AdminReferralsDto = z.infer<typeof adminReferralsSchema>;
