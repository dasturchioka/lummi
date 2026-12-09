import { z } from 'zod';

/**
 * The owner's money (TZ Etap 2 §2.12, ADR 0057): the Home «Деньги» block. Owner only. Integer
 * so'm everywhere; a share is a fraction (0.086 = 8,6 %), null when there is nothing to divide by.
 */
const som = z.number().int();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const MONEY_PERIODS = ['today', '7d', 'month', 'custom'] as const;
export type MoneyPeriod = (typeof MONEY_PERIODS)[number];

export const moneyQuerySchema = z.object({
  period: z.enum(MONEY_PERIODS).default('today'),
  /** For `custom` only: Tashkent days, `from` not after `to`. */
  from: day.optional(),
  to: day.optional(),
});
export type MoneyQuery = z.infer<typeof moneyQuerySchema>;

const countAmount = z.object({ count: z.number().int(), amount: som });

/** What one period brought in and gave away. */
export const moneyFiguresSchema = z.object({
  /** What customers really paid for the goods (after every discount and points), no delivery, less refunds. */
  turnover: z.object({ total: som, miniapp: som, uzum: som }),
  /** Frozen profit of the orders and Uzum sales that have a cost snapshot; `uncosted` are the rest. */
  profit: z.object({
    total: som,
    margin: z.number().nullable(),
    uncosted: z.number().int(),
  }),
  orders: z.object({
    count: z.number().int(),
    new: z.number().int(),
    repeat: z.number().int(),
    averageCheck: som.nullable(),
  }),
  /** The money customers did not pay thanks to bonuses, counted when the order is paid. */
  bonuses: z.object({
    total: som,
    share: z.number().nullable(),
    certificates: countAmount,
    points: countAmount,
    friendGift: countAmount,
    /** Promo codes (a gift code at its regular price), holiday codes and the birthday gift. */
    promo: countAmount,
    /** The set-to-bottle upgrade right (ADR 0007). */
    upgrade: countAmount,
  }),
});
export type MoneyFigures = z.infer<typeof moneyFiguresSchema>;

/** What the shop owes its customers right now (not a period). */
export const moneyDebtSchema = z.object({
  points: z.object({
    balance: som,
    expiringIn30Days: som,
    /** Earned, waiting for the days after delivery. */
    coming: som,
  }),
  certificates: z.object({
    active: z.number().int(),
    amount: som,
    expiringIn7Days: z.number().int(),
  }),
});
export type MoneyDebt = z.infer<typeof moneyDebtSchema>;

const range = z.object({ from: day, to: day });

export const moneyReportSchema = z.object({
  period: z.enum(MONEY_PERIODS),
  range,
  /** The same number of days right before `range`, for the ▲ ▼ comparison. */
  previousRange: range,
  current: moneyFiguresSchema,
  previous: moneyFiguresSchema,
  debt: moneyDebtSchema,
});
export type MoneyReport = z.infer<typeof moneyReportSchema>;

export const financeErrorSchema = z.object({
  code: z.enum(['unauthorized', 'forbidden', 'invalid_range']),
});

export const rankingQuerySchema = z.object({ from: day, to: day });
export type RankingQuery = z.infer<typeof rankingQuerySchema>;

/** The ranking's Excel export takes the same range and the language of its headers (ADR 0063). */
export const rankingExportQuerySchema = rankingQuerySchema.extend({
  lang: z.enum(['ru', 'uz']).default('ru'),
});

export const RANKING_VERDICTS = ['green', 'yellow', 'red', 'none'] as const;
export type RankingVerdict = (typeof RANKING_VERDICTS)[number];

/** One campaign of «Что работает лучше» (TZ Etap 2 §2.13 п. 4). Money is so'm; null: no base to divide by. */
export const rankingRowSchema = z.object({
  campaignId: z.number().int(),
  name: z.string(),
  channel: z.string(),
  spent: som,
  clicks: z.number().int(),
  newCustomers: z.number().int(),
  conversion: z.number().nullable(),
  cac: som.nullable(),
  revenue30: som,
  revenue90: som,
  profit30: som,
  profit90: som,
  /** Profit of the new customers in 90 days ÷ spent. */
  payback: z.number().nullable(),
  verdict: z.enum(RANKING_VERDICTS),
  /** Fewer than 90 days since the campaign began, so the 90-day payback is not final: «ещё считается». */
  counting: z.boolean(),
});
export type RankingRow = z.infer<typeof rankingRowSchema>;

export const rankingReportSchema = z.object({
  range,
  rows: z.array(rankingRowSchema),
  /** Every marketing expense of the range, general marketing included. */
  totalSpent: som,
  generalSpent: som,
  /** New customers of the range whatever their source (a customer with no source too). */
  newCustomers: z.number().int(),
  /** The overall price of a customer: all spent ÷ all new customers. */
  overallCac: som.nullable(),
  thresholds: z.object({ green: z.number(), yellow: z.number() }),
});
export type RankingReport = z.infer<typeof rankingReportSchema>;

/** One campaign named on the Home «Маркетинг за месяц» row: the best or the worst by payback. */
export const marketingMonthPickSchema = z.object({
  campaignId: z.number().int(),
  name: z.string(),
  channel: z.string(),
  payback: z.number(),
  verdict: z.enum(RANKING_VERDICTS),
});
export type MarketingMonthPick = z.infer<typeof marketingMonthPickSchema>;

/**
 * The Home «Маркетинг за месяц» row (TZ Etap 2 §2.13 п. 6, ADR 0063): the current month so far,
 * from the same ranking as «Что работает лучше». `best` and `worst` are campaigns with a payback
 * (some spend); `worst` is null when only one campaign has one.
 */
export const marketingMonthSchema = z.object({
  range,
  spent: som,
  newCustomers: z.number().int(),
  /** All spent (general marketing too) ÷ all new customers. */
  overallCac: som.nullable(),
  best: marketingMonthPickSchema.nullable(),
  worst: marketingMonthPickSchema.nullable(),
});
export type MarketingMonth = z.infer<typeof marketingMonthSchema>;
