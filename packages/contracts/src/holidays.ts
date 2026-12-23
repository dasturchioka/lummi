import { z } from 'zod';

/**
 * Holiday campaigns (TZ Etap 2 §2.6, ADR 0056): the owner sets the dates, the audience, the
 * discount and the text; launching gives each customer of the audience a personal promo code that
 * works only for them and only in the dates, and sends it through the marketing queue.
 */
export const holidayErrorSchema = z.object({
  code: z.enum(['unauthorized', 'forbidden', 'not_found', 'invalid', 'already_launched']),
  fields: z.array(z.string()).optional(),
});

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const holidayBodySchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    startsOn: day,
    endsOn: day,
    /** Everyone, or those who bought (or did not) in the last `audienceDays` days. */
    audience: z.enum(['all', 'bought', 'not_bought']),
    audienceDays: z.number().int().min(1).max(730).nullable(),
    /** Only those who ever bought a fragrance of this type; null: any. */
    audienceType: z.enum(['homme', 'femme', 'unisex']).nullable(),
    benefit: z.enum(['percent', 'fixed']),
    /** A percent (1-100) or so'm. */
    value: z.number().int().min(1).max(100_000_000),
    /** A percent code's cap, so'm. */
    maxDiscount: z.number().int().min(1).max(100_000_000).nullable(),
    minOrderTotal: z.number().int().min(0).max(100_000_000).nullable(),
    textRu: z.string().trim().min(3).max(600),
    textUz: z.string().trim().min(3).max(600),
  })
  .superRefine((v, ctx) => {
    const bad = (path: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message: 'invalid' });
    if (v.endsOn < v.startsOn) bad('endsOn');
    if ((v.audience === 'all') !== (v.audienceDays === null)) bad('audienceDays');
    if (v.benefit === 'percent' && v.value > 100) bad('value');
    if (v.benefit === 'fixed' && v.maxDiscount !== null) bad('maxDiscount');
  });
export type HolidayBody = z.infer<typeof holidayBodySchema>;

export const holidayStatusSchema = z.enum(['draft', 'upcoming', 'running', 'ended']);

export const holidaySchema = z.object({
  id: z.number().int(),
  name: z.string(),
  startsOn: day,
  endsOn: day,
  audience: z.enum(['all', 'bought', 'not_bought']),
  audienceDays: z.number().int().nullable(),
  audienceType: z.enum(['homme', 'femme', 'unisex']).nullable(),
  benefit: z.enum(['percent', 'fixed']),
  value: z.number().int(),
  maxDiscount: z.number().int().nullable(),
  minOrderTotal: z.number().int().nullable(),
  textRu: z.string(),
  textUz: z.string(),
  /** Not launched (`draft`), launched and not yet open, open now, or over. */
  status: holidayStatusSchema,
  launchedAt: z.string().datetime().nullable(),
  /** Codes given, messages sent / waiting / dropped, orders that used a code, so'm they took off. */
  stats: z.object({
    codes: z.number().int(),
    sent: z.number().int(),
    waiting: z.number().int(),
    dropped: z.number().int(),
    used: z.number().int(),
    discount: z.number().int(),
  }),
});
export type HolidayDto = z.infer<typeof holidaySchema>;

export const holidaysSchema = z.object({ items: z.array(holidaySchema) });

/** How many customers an audience has now, and how many of them the bot may write to. */
export const holidayAudienceSchema = z.object({
  total: z.number().int(),
  reachable: z.number().int(),
});
export type HolidayAudienceDto = z.infer<typeof holidayAudienceSchema>;

export const holidayAudienceQuerySchema = z.object({
  audience: z.enum(['all', 'bought', 'not_bought']),
  audienceDays: z.coerce.number().int().min(1).max(730).optional(),
  audienceType: z.enum(['homme', 'femme', 'unisex']).optional(),
});
export type HolidayAudienceQuery = z.infer<typeof holidayAudienceQuerySchema>;
