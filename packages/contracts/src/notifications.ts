import { z } from 'zod';

/**
 * Smart notifications (TZ Etap 2 §2.8, ADR 0054): the customer's opt-out in Profile and the
 * owner's «Уведомления» page (the scenarios' wording and what was sent). Toggles and delays are
 * settings (`notifications.*`) on the settings page.
 */
export const notificationErrorSchema = z.object({
  code: z.enum(['unauthorized', 'forbidden', 'not_found', 'invalid']),
});

/** The scenarios whose wording the owner may replace; the others use the bot's fixed texts. */
export const EDITABLE_SCENARIOS = [
  'first_order',
  'abandoned_cart',
  'set_to_bottle',
  'repeat_order',
] as const;
export type EditableScenario = (typeof EDITABLE_SCENARIOS)[number];

/** Every scenario in the queue, for the page's counts. */
export const ALL_SCENARIOS = [
  'first_order',
  'abandoned_cart',
  'set_to_bottle',
  'repeat_order',
  'certificate_expiring',
  'points_expiring',
  'tier_change',
] as const;

export const myMarketingSchema = z.object({ optOut: z.boolean() });
export type MyMarketingDto = z.infer<typeof myMarketingSchema>;
export const setMarketingBodySchema = z.object({ optOut: z.boolean() });

const count = z.number().int().nonnegative();

export const notificationScenarioSchema = z.object({
  scenario: z.enum(ALL_SCENARIOS),
  /** The scenario's own switch (`notifications.<x>.enabled`); the Club-owned ones follow `club.enabled`. */
  enabled: z.boolean(),
  /** When it was switched on (the guard: only events after it are considered); null while off. */
  enabledSince: z.string().datetime().nullable(),
  /** Whether the owner may edit its wording, and the wording in force. */
  editable: z.boolean(),
  textRu: z.string().nullable(),
  textUz: z.string().nullable(),
  /** The wording is the owner's own, not the default. */
  custom: z.boolean(),
  sent7d: count,
  sentTotal: count,
  pending: count,
  dropped: count,
});
export type NotificationScenarioDto = z.infer<typeof notificationScenarioSchema>;

export const notificationsOverviewSchema = z.object({
  scenarios: z.array(notificationScenarioSchema),
  limitPerDay: count,
  limitPerWeek: count,
  quietFromHour: count,
  quietToHour: count,
  /** Customers who pressed «Не присылать предложения». */
  optedOut: count,
});
export type NotificationsOverviewDto = z.infer<typeof notificationsOverviewSchema>;

export const notificationTextBodySchema = z.object({
  textRu: z.string().trim().min(3).max(600),
  textUz: z.string().trim().min(3).max(600),
});
export type NotificationTextBody = z.infer<typeof notificationTextBodySchema>;
