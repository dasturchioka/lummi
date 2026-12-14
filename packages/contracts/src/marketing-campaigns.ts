import { setKeySchema } from './sets';
import { z } from 'zod';
import { EXPENSE_TYPES, MARKETING_CHANNELS } from './constants';

/**
 * The owner's marketing campaigns and expenses (TZ Etap 2 §2.13, ADR 0059). A campaign is one
 * advertisement: a name, a channel, dates, a planned budget, its links and optionally its own
 * promo code. Expenses are money spent, on a campaign or in «общий маркетинг». Owner only.
 */
const som = z.number().int();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const campaignBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  channel: z.enum(MARKETING_CHANNELS),
  startsOn: day.nullable(),
  endsOn: day.nullable(),
  plannedBudget: som.min(0),
  comment: z.string().trim().max(1000).nullable(),
  /** The campaign's own promo code (a blogger's), so those who typed it and did not open a link count too. */
  promoCodeId: z.number().int().positive().nullable(),
  /** The campaign links that belong to it. */
  linkIds: z.array(z.number().int().positive()).max(50),
  archived: z.boolean().default(false),
});
export type CampaignBody = z.infer<typeof campaignBodySchema>;

export const campaignSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  channel: z.enum(MARKETING_CHANNELS),
  startsOn: day.nullable(),
  endsOn: day.nullable(),
  plannedBudget: som,
  comment: z.string().nullable(),
  promoCodeId: z.number().int().nullable(),
  promoCode: z.string().nullable(),
  links: z.array(z.object({ id: z.number().int(), code: z.string() })),
  archived: z.boolean(),
  /** Made by itself from a broadcast or a holiday campaign (ADR 0064); null: made by hand. */
  origin: z.enum(['broadcast', 'holiday']).nullable(),
  /** Expenses booked on it, so'm. */
  spent: som,
});
export type Campaign = z.infer<typeof campaignSchema>;

export const campaignsSchema = z.object({ items: z.array(campaignSchema) });

export const expenseBodySchema = z.object({
  spentOn: day,
  amount: som.min(1),
  /** Null: «Общий маркетинг» (an agency's monthly fee): in the overall customer price, in no campaign's figures. */
  campaignId: z.number().int().positive().nullable(),
  type: z.enum(EXPENSE_TYPES),
  comment: z.string().trim().max(500).nullable(),
});
export type ExpenseBody = z.infer<typeof expenseBodySchema>;

export const expenseSchema = z.object({
  id: z.number().int(),
  spentOn: day,
  amount: som,
  campaignId: z.number().int().nullable(),
  campaignName: z.string().nullable(),
  type: z.enum(EXPENSE_TYPES),
  comment: z.string().nullable(),
  /** A gift to a blogger: the stock it took, kept for the record. */
  gift: z
    .array(z.object({ name: z.string(), ml: z.number().int(), qty: z.number().int() }))
    .nullable(),
  createdAt: z.string(),
});
export type Expense = z.infer<typeof expenseSchema>;

export const expensesQuerySchema = z.object({
  from: day.optional(),
  to: day.optional(),
  /** `none` is the general marketing; a number is a campaign. */
  campaign: z.union([z.literal('none'), z.coerce.number().int().positive()]).optional(),
});
export type ExpensesQuery = z.infer<typeof expensesQuerySchema>;

export const expensesSchema = z.object({
  items: z.array(expenseSchema),
  total: som,
});

export const marketingErrorSchema = z.object({
  code: z.enum(['unauthorized', 'forbidden', 'not_found', 'invalid']),
  fields: z.array(z.string()).optional(),
});

/** «Подарок блогеру»: bottles and set boxes leave the stock and the cost goes in as an expense (§2.13 п. 2). */
export const giftBodySchema = z.object({
  spentOn: day,
  campaignId: z.number().int().positive().nullable(),
  items: z
    .array(
      z.union([
        z.object({
          fragranceId: z.number().int().positive(),
          ml: z.union([z.literal(10), z.literal(30), z.literal(50)]),
          qty: z.number().int().min(1).max(50),
        }),
        // an assembled Discovery set, out of its own boxes (as an Uzum sale takes it)
        z.object({ setKey: setKeySchema, qty: z.number().int().min(1).max(50) }),
      ]),
    )
    .min(1)
    .max(20),
  comment: z.string().trim().max(500).nullable(),
});
export type GiftBody = z.infer<typeof giftBodySchema>;

export const marketingFailureSchema = z.object({
  code: z.enum(['not_found', 'invalid', 'no_cost', 'stock_short', 'link_taken', 'promo_taken']),
  fields: z.array(z.string()).optional(),
});
