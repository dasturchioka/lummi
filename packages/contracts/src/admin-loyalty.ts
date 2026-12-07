import { z } from 'zod';

/** What staff see and do about one customer's LUMMI Club points (ADR 0049). */

export const adminLoyaltyBalanceSchema = z.object({
  /** Spendable now. */
  available: z.number().int(),
  /** «Скоро придут»: granted, still waiting out the return window. */
  pending: z.number().int(),
});

export const adminLoyaltyEntrySchema = z.object({
  id: z.number().int(),
  kind: z.enum(['accrual', 'spend', 'refund_spend', 'expire', 'clawback', 'manual']),
  /** Signed whole so'm. */
  amount: z.number().int(),
  orderId: z.number().int().nullable(),
  actorType: z.enum(['customer', 'staff', 'ai', 'system']),
  actorId: z.number().int().nullable(),
  reason: z.string().nullable(),
  createdAt: z.string(),
});

export const adminLoyaltySchema = z.object({
  /** `loyalty.enabled`: while the Club is off the panel hides the block. */
  enabled: z.boolean(),
  /** Whether the signed-in member may change points by hand (owner, or a manager the owner allowed). */
  canAdjust: z.boolean(),
  balance: adminLoyaltyBalanceSchema,
  /** Index into `loyalty.cashbackPercents`. */
  tier: z.number().int(),
  /** Newest first, the last 100. */
  history: z.array(adminLoyaltyEntrySchema),
});
export type AdminLoyalty = z.infer<typeof adminLoyaltySchema>;

/** A manual grant (positive) or take-back (negative); the reason is shown to the next manager. */
export const adminLoyaltyAdjustBodySchema = z.object({
  amount: z
    .number()
    .int()
    .refine((n) => n !== 0, 'not zero')
    .refine((n) => Math.abs(n) <= 10_000_000, 'at most 10 000 000'),
  reason: z.string().trim().min(3).max(200),
});
export type AdminLoyaltyAdjustBody = z.infer<typeof adminLoyaltyAdjustBodySchema>;

export const adminLoyaltyErrorSchema = z.object({
  code: z.enum(['unauthorized', 'forbidden', 'not_found', 'insufficient_points']),
});
