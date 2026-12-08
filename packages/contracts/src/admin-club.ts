import { z } from 'zod';
import { myClubSchema } from './club';

/**
 * The owner's «Loyalty» (TZ Etap 2 §4, ADR 0050): one customer's points and tier as the ledger
 * holds them, a manual add or take with a reason, and the table of Uzum card codes. Owner only;
 * every change is audited with the owner's name and the reason.
 */
const som = z.number().int().nonnegative();

export const adminClubErrorSchema = z.object({
  code: z.enum([
    'unauthorized',
    'forbidden',
    'not_found',
    /** The Club is off, or the take is more than the usable balance. */
    'club_off',
    'insufficient_points',
    /** A code already exists, or the code is not 1–32 letters/digits. */
    'code_taken',
    'invalid',
  ]),
});

export const adminCustomerClubSchema = z.object({
  /** The same read the customer sees, so the owner and the customer never disagree. */
  club: myClubSchema,
  lots: z.array(
    z.object({
      id: z.number().int(),
      kind: z.enum(['purchase', 'welcome', 'review', 'referral', 'manual']),
      amount: som,
      remaining: som,
      availableAt: z.string(),
      expiresAt: z.string(),
      orderNumber: z.number().int().nullable(),
    }),
  ),
});
export type AdminCustomerClub = z.infer<typeof adminCustomerClubSchema>;

/** A manual move: `delta` > 0 adds a lot of kind `manual`, < 0 takes from the lots ending first. */
export const adminAdjustPointsBodySchema = z.object({
  delta: z
    .number()
    .int()
    .refine((n) => n !== 0, 'not zero')
    .refine((n) => Math.abs(n) <= 10_000_000, 'at most 10 000 000'),
  reason: z.string().trim().min(3).max(200),
});
export type AdminAdjustPointsBody = z.infer<typeof adminAdjustPointsBodySchema>;

export const certificateCodeSchema = z.object({
  id: z.number().int(),
  code: z.string(),
  amount: som,
  validDays: z.number().int(),
  activationLimit: z.number().int(),
  activations: z.number().int(),
  active: z.boolean(),
  createdAt: z.string(),
});
export type CertificateCodeDto = z.infer<typeof certificateCodeSchema>;

export const certificateCodeBodySchema = z.object({
  /** Folded to upper case; letters and digits only. */
  code: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .pipe(z.string().regex(/^[A-Z0-9]{3,32}$/)),
  amount: z.number().int().min(1).max(10_000_000),
  validDays: z.number().int().min(1).max(365),
  activationLimit: z.number().int().min(1).max(1_000_000),
  active: z.boolean().default(true),
});
export type CertificateCodeBody = z.input<typeof certificateCodeBodySchema>;
