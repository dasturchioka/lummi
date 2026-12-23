import { formatLocalDate, tashkentDay, tashkentDayStart, utcToTashkent } from '@lummi/contracts';
import {
  customers,
  inArray,
  marketingMessages,
  sql,
  type DbOrTx,
  type MarketingButton,
  type MarketingContent,
  type MarketingScenario,
} from '@lummi/db';
import { botMessages } from '@lummi/i18n/bot';
import { marketingMessages as marketingCopy } from '@lummi/i18n/marketing';
import type { OutboxService } from '../outbox/outbox.service';
import { readSettings } from '../settings/settings.service';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/**
 * The marketing queue (TZ Etap 2 §2.8, ADR 0054). Everything the shop says on its own initiative
 * is planned here and sent by one drain, so one limit, one set of quiet hours and one opt-out
 * govern all of it. The order's own messages never come through here.
 */

/** Callback data of the button under every marketing message. */
export const OPT_OUT_CALLBACK = 'mkt:off';

/**
 * Who goes first when a customer has several waiting and the limit lets one through: what is about
 * to be lost (the certificate, the points), then the tier, then the shop's invitations.
 */
export const SCENARIO_PRIORITY: Record<MarketingScenario, number> = {
  certificate_expiring: 0,
  points_expiring: 1,
  tier_change: 2,
  // the owner's dated holiday campaign (ADR 0056) outranks the automatic invitations
  holiday_campaign: 3,
  first_order: 4,
  set_to_bottle: 5,
  abandoned_cart: 6,
  repeat_order: 7,
};

export interface PlannedMarketing {
  customerId: number;
  scenario: MarketingScenario;
  /** One message per `(customer, scenario, dedupeKey)`: planning it twice writes it once. */
  dedupeKey: string;
  /** Not before this moment; the drain may send it later (limit, night), never earlier. */
  plannedAt: Date;
  ru: MarketingContent;
  uz: MarketingContent;
}

/** A message in both languages with one row of buttons (or none). */
export function twoLanguages(
  copy: (language: 'ru' | 'uz') => { text: string; buttons?: MarketingButton[] },
): Pick<PlannedMarketing, 'ru' | 'uz'> {
  const one = (l: 'ru' | 'uz'): MarketingContent => {
    const c = copy(l);
    return { text: c.text, buttons: c.buttons && c.buttons.length > 0 ? [c.buttons] : [] };
  };
  return { ru: one('ru'), uz: one('uz') };
}

/** The bot's «Открыть магазин» button, as the old Club messages carried it. */
export const openShopButton = (language: 'ru' | 'uz', miniappUrl: string | undefined) =>
  miniappUrl ? [{ text: botMessages[language].bot.openShop, webApp: miniappUrl }] : [];

/**
 * Plans the messages. Returns how many were new. The message waits at most
 * `notifications.maxLateHours` past its moment, then the drain drops it.
 */
export async function planMarketing(tx: DbOrTx, items: PlannedMarketing[]): Promise<number> {
  if (items.length === 0) return 0;
  const { 'notifications.maxLateHours': lateHours } = await readSettings(tx, [
    'notifications.maxLateHours',
  ]);
  const rows = await tx
    .insert(marketingMessages)
    .values(
      items.map((m) => ({
        customerId: m.customerId,
        scenario: m.scenario,
        dedupeKey: m.dedupeKey,
        plannedAt: m.plannedAt,
        expiresAt: new Date(m.plannedAt.getTime() + lateHours * HOUR_MS),
        payload: { ru: m.ru, uz: m.uz },
      })),
    )
    .onConflictDoNothing()
    .returning({ id: marketingMessages.id });
  return rows.length;
}

/** The Telegram keyboard of a message: its buttons, then «Не присылать предложения». */
function keyboard(content: MarketingContent, language: 'ru' | 'uz') {
  const rows = content.buttons.map((row) =>
    row.map((b) =>
      'url' in b
        ? { text: b.text, url: b.url }
        : 'webApp' in b
          ? { text: b.text, web_app: { url: b.webApp } }
          : { text: b.text, callback_data: b.callback },
    ),
  );
  rows.push([
    { text: marketingCopy[language].marketing.optOut, callback_data: OPT_OUT_CALLBACK },
  ] as never);
  return { inline_keyboard: rows };
}

/** The start of the Tashkent day `now` is in (the day's limit counts from it). */
export const tashkentMidnight = (now: Date): Date =>
  tashkentDayStart(formatLocalDate(tashkentDay(now)));

/** The most pending rows one drain looks at; the next minute takes the rest. */
const BATCH = 1000;

/**
 * Sends what is allowed now: inside the quiet hours' window (`notifications.quietFromHour` to
 * `quietToHour`, Tashkent), within the customer's per-day and per-week limit, and not to a
 * customer who opted out or cannot be messaged. A message waiting past its time is dropped. Each
 * row is claimed by its own conditional update in this transaction, so a repeated or concurrent
 * drain sends nothing twice. Returns how many it sent.
 */
export async function drainMarketing(
  tx: DbOrTx,
  outbox: OutboxService,
  now: Date,
): Promise<number> {
  const s = await readSettings(tx, [
    'notifications.limitPerDay',
    'notifications.limitPerWeek',
    'notifications.quietFromHour',
    'notifications.quietToHour',
  ]);
  const drop = (reason: string, where: ReturnType<typeof sql>) =>
    tx.execute(sql`
      update marketing_messages set status = 'dropped', dropped_reason = ${reason}
      where status = 'pending' and ${where}`);
  await drop('late', sql`expires_at <= ${now}`);
  await drop(
    'opted_out',
    sql`customer_id in (select id from customers where marketing_opt_out_at is not null)`,
  );
  await drop(
    'unreachable',
    sql`customer_id in (select id from customers where bot_blocked or write_access = 'refused')`,
  );

  const hour = utcToTashkent(now).hour;
  if (hour < s['notifications.quietFromHour'] || hour >= s['notifications.quietToHour']) return 0;

  const due = await tx
    .select({
      id: marketingMessages.id,
      customerId: marketingMessages.customerId,
      scenario: marketingMessages.scenario,
      plannedAt: marketingMessages.plannedAt,
      payload: marketingMessages.payload,
      telegramId: customers.telegramId,
      language: customers.language,
    })
    .from(marketingMessages)
    .innerJoin(customers, sql`${customers.id} = ${marketingMessages.customerId}`)
    .where(
      sql`${marketingMessages.status} = 'pending' and ${marketingMessages.plannedAt} <= ${now}`,
    )
    .orderBy(marketingMessages.plannedAt, marketingMessages.id)
    .limit(BATCH);
  if (due.length === 0) return 0;
  due.sort(
    (a, b) =>
      (SCENARIO_PRIORITY[a.scenario as MarketingScenario] ?? 99) -
        (SCENARIO_PRIORITY[b.scenario as MarketingScenario] ?? 99) ||
      a.plannedAt.getTime() - b.plannedAt.getTime() ||
      a.id - b.id,
  );

  // what each customer was already sent today (Tashkent day) and in the last 7 days
  const dayStart = tashkentMidnight(now);
  const weekStart = new Date(now.getTime() - 7 * DAY_MS);
  const ids = [...new Set(due.map((d) => d.customerId))];
  const counted = await tx
    .select({
      customerId: marketingMessages.customerId,
      today: sql<number>`count(*) filter (where ${marketingMessages.sentAt} >= ${dayStart})::int`,
      week: sql<number>`count(*)::int`,
    })
    .from(marketingMessages)
    .where(
      sql`${marketingMessages.status} = 'sent' and ${marketingMessages.sentAt} >= ${weekStart} and ${inArray(marketingMessages.customerId, ids)}`,
    )
    .groupBy(marketingMessages.customerId);
  const sent = new Map(counted.map((c) => [c.customerId, { today: c.today, week: c.week }]));

  let n = 0;
  for (const m of due) {
    const was = sent.get(m.customerId) ?? { today: 0, week: 0 };
    if (was.today >= s['notifications.limitPerDay'] || was.week >= s['notifications.limitPerWeek'])
      continue;
    const claimed = await tx
      .update(marketingMessages)
      .set({ status: 'sent', sentAt: now })
      .where(sql`${marketingMessages.id} = ${m.id} and ${marketingMessages.status} = 'pending'`)
      .returning({ id: marketingMessages.id });
    if (claimed.length === 0) continue;
    const content = m.payload[m.language];
    await outbox.enqueue(tx, {
      chatId: m.telegramId,
      text: content.text,
      options: { reply_markup: keyboard(content, m.language) },
    });
    sent.set(m.customerId, { today: was.today + 1, week: was.week + 1 });
    n += 1;
  }
  return n;
}
