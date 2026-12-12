import { z } from 'zod';
import { fragranceListItemSchema } from './catalog';

/**
 * «Подобрать аромат» (ADR 0066, TZ Etap 2 §2.1). The customer answers five button questions and
 * may ask a free one; the SERVER picks three fragrances that are in stock and the AI only writes
 * the one or two sentences «почему вам подходит». No AI (off, over budget, down): the same three
 * come back with `why: null` and the Mini App writes nothing in their place.
 */
export const PICKER_AUDIENCES = ['homme', 'femme', 'unisex'] as const;
/** warm = spring_summer, cold = autumn_winter, any = all_year / spring_autumn too. */
export const PICKER_SEASONS = ['warm', 'cold', 'any'] as const;
/** The taste groups the server maps onto families and notes (it owns the mapping). */
export const PICKER_TASTES = ['fresh', 'floral', 'woody', 'sweet', 'spicy', 'musky'] as const;
export const PICKER_INTENSITIES = ['light', 'medium', 'strong'] as const;
/** Thresholds are admin settings (`picker.budget.*`), compared with the 30 ml price. */
export const PICKER_BUDGETS = ['low', 'mid', 'high', 'any'] as const;
export const PICKER_REFINEMENTS = ['fresher', 'cheaper', 'more', 'text'] as const;

export const pickerAnswersSchema = z.object({
  audience: z.enum(PICKER_AUDIENCES),
  season: z.enum(PICKER_SEASONS),
  /** One to three groups. */
  tastes: z.array(z.enum(PICKER_TASTES)).min(1).max(3),
  intensity: z.enum(PICKER_INTENSITIES),
  budget: z.enum(PICKER_BUDGETS),
});
export type PickerAnswers = z.infer<typeof pickerAnswersSchema>;

export const PICKER_TEXT_MAX = 300;

export const startPickerBodySchema = z.object({
  answers: pickerAnswersSchema,
  /** The free question after the survey; optional. */
  question: z.string().trim().max(PICKER_TEXT_MAX).optional(),
});

export const refinePickerBodySchema = z.object({
  kind: z.enum(PICKER_REFINEMENTS),
  /** Required for `text`, ignored otherwise. */
  text: z.string().trim().min(1).max(PICKER_TEXT_MAX).optional(),
});

export const pickerPickSchema = z.object({
  /** The same card the catalog list shows, so «Открыть» and «В корзину» need nothing more. */
  fragrance: fragranceListItemSchema,
  /** The AI's one or two sentences in the customer's language; null without AI. */
  why: z.string().nullable(),
});

export const pickerResultSchema = z.object({
  id: z.number().int(),
  answers: pickerAnswersSchema,
  picks: z.array(pickerPickSchema).max(3),
  /** True when `why` was written by the AI for this result. */
  aiUsed: z.boolean(),
  /** Refinements the customer still has in this pick (5 at the start, setting). */
  clarificationsLeft: z.number().int().nonnegative(),
  /** Requests left today (setting 20 a day). */
  requestsLeftToday: z.number().int().nonnegative(),
  /** Fewer than three fragrances match what is in stock: the Mini App says so. */
  fewMatches: z.boolean(),
  createdAt: z.string(),
});
export type PickerResultDto = z.infer<typeof pickerResultSchema>;

export const myPickerSchema = z.object({
  /** False while `picker.enabled` is off: the Mini App hides «Подобрать аромат». */
  enabled: z.boolean(),
  requestsLeftToday: z.number().int().nonnegative(),
  /** «Ароматический профиль»: the customer's last result with the fragrances still in stock; null before the first. */
  profile: pickerResultSchema.nullable(),
});
export type MyPickerDto = z.infer<typeof myPickerSchema>;

export const pickerErrorSchema = z.object({
  code: z.enum([
    'unauthorized',
    'forbidden',
    'disabled',
    'daily_limit',
    'clarifications_exhausted',
    /** A refinement found nothing new: the cards stay and nothing is spent. */
    'no_more',
    'not_found',
    'text_required',
    'invalid',
  ]),
});

/**
 * The Mini App's AI advisor chat (ADR 0066, «In the bot's chat», now also in the app). The same
 * talk as the bot's: the AI reads the customer's words, the SERVER picks and prices.
 */
export const ADVISOR_TEXT_MAX = PICKER_TEXT_MAX;
export const advisorMessageSchema = z.object({
  role: z.enum(['user', 'bot']),
  text: z.string(),
});
export type AdvisorMessageDto = z.infer<typeof advisorMessageSchema>;

export const advisorStateSchema = z.object({
  /** `picker.enabled` and `picker.chat.enabled` are on and an AI key is set: else the app shows no chat. */
  enabled: z.boolean(),
  /** The chat takes photos (`picker.chat.photos`). */
  photos: z.boolean(),
  /** The talk so far, oldest first (the server keeps the last 16 turns). */
  history: z.array(advisorMessageSchema),
  /** Fragrances of the last pick, still in stock, when the talk already showed some. */
  picks: z.array(pickerPickSchema).max(3),
  /** The id of that pick: refinements go to `POST /me/picker/:id/refine`. */
  sessionId: z.number().int().nullable(),
  messagesLeftToday: z.number().int().nonnegative(),
});
export type AdvisorStateDto = z.infer<typeof advisorStateSchema>;

export const advisorSayBodySchema = z.object({
  text: z.string().trim().min(1).max(ADVISOR_TEXT_MAX),
});

export const advisorReplySchema = z.object({
  /** What the advisor says; null only when it shows cards without a line. */
  reply: z.string().nullable(),
  /** Three fragrances when the talk produced a pick this turn, else empty. */
  picks: z.array(pickerPickSchema).max(3),
  sessionId: z.number().int().nullable(),
  fewMatches: z.boolean(),
  clarificationsLeft: z.number().int().nonnegative(),
  /** No AI answer this turn (limit, budget, error): offer the five-question survey instead. */
  offerSurvey: z.boolean(),
  messagesLeftToday: z.number().int().nonnegative(),
});
export type AdvisorReplyDto = z.infer<typeof advisorReplySchema>;

/** Admin «AI-подбор» (owner): on/off lives in the settings; this is the history and the money. */
export const adminPickerSessionSchema = z.object({
  id: z.number().int(),
  customerId: z.number().int(),
  customerName: z.string(),
  createdAt: z.string(),
  answers: pickerAnswersSchema,
  question: z.string().nullable(),
  refinements: z.number().int().nonnegative(),
  aiUsed: z.boolean(),
  picks: z.array(z.object({ fragranceId: z.number().int(), name: z.string() })),
  /** The customer ordered one of the picked fragrances within 7 days after the pick. */
  bought: z.boolean(),
});

export const adminPickerSchema = z.object({
  enabled: z.boolean(),
  /** The AI key is set on the server (`OPENAI_PICKER_API_KEY` or `OPENAI_API_KEY`); false: only the survey result works. */
  aiConfigured: z.boolean(),
  monthlyBudget: z.number().int().nonnegative(),
  /** Estimated so'm spent on AI this Tashkent month, and the calls behind it. */
  spentThisMonth: z.number().int().nonnegative(),
  callsThisMonth: z.number().int().nonnegative(),
  /** OpenAI's own bill for the picker's project this month; null without an Admin key or on error. */
  billed: z
    .object({ usd: z.number().nonnegative(), som: z.number().int().nonnegative() })
    .nullable(),
  budgetReached: z.boolean(),
  sessions30d: z.number().int().nonnegative(),
  /** Sessions in the last 30 days with a purchase of a picked fragrance, and their share (0..1). */
  bought30d: z.number().int().nonnegative(),
  boughtShare: z.number().nullable(),
  history: z.array(adminPickerSessionSchema),
  nextCursor: z.string().nullable(),
});
export const adminPickerQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
