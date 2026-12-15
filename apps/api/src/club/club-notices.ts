import { formatLocalDate, lastDayOf, tashkentDay, utcToTashkent } from '@lummi/contracts';
import {
  and,
  certificates,
  customers,
  gt,
  inArray,
  isNull,
  lte,
  pointsLots,
  sql,
  type MarketingButton,
} from '@lummi/db';
import { fill, formatCalendarDate, formatDecimal, formatMoney } from '@lummi/i18n';
import { botMessages } from '@lummi/i18n/bot';
import { marketingMessages as marketingCopy } from '@lummi/i18n/marketing';
import { Inject, Injectable } from '@nestjs/common';
import { CustomersService } from '../auth/customers.service';
import { DEV_BOT_LINK, type Env } from '../env';
import type { OutboxMessage } from '../outbox/outbox.service';
import { readSettings } from '../settings/settings.service';
import { openShopButton, planMarketing, twoLanguages } from '../notifications/marketing';
import { ENV } from '../tokens';
import { WorkerRuntime, type SweepContext } from '../worker/runtime';

const DAY_MS = 86_400_000;

/**
 * What the bot tells a Club customer on its own (TZ Etap 2 §2.2–2.3), a worker sweep every minute:
 * the certificate's reminders before it ends, «баллы пришли» when a purchase lot becomes usable,
 * and «баллы скоро сгорят». Each is claimed by a statement that stamps its marker in the
 * transaction that queues the message, so a repeated or concurrent tick sends nothing twice. The
 * points messages go only in the reminder hour (Tashkent), never at night; a customer the bot
 * cannot message gets none, and everything stays in their profile. Nothing is sent while the Club
 * is off.
 */
@Injectable()
export class ClubNotices {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(CustomersService) private readonly customers: CustomersService,
    @Inject(WorkerRuntime) runtime: WorkerRuntime,
  ) {
    runtime.register({ name: 'club-notices', run: (ctx) => this.run(ctx) });
  }

  async run({ now, withTx, outbox }: SweepContext): Promise<void> {
    await withTx(async (tx) => {
      const s = await readSettings(tx, [
        'club.enabled',
        'club.pointsMaxPayPercent',
        'club.pointsExpiryWarnDays',
        'club.pointsExpiryLastWarnDays',
        'club.certificateFirstReminderDays',
        'club.certificateLastReminderDays',
        'upgradeRights.reminderHour',
      ]);
      if (!s['club.enabled']) return;
      const hour = s['upgradeRights.reminderHour'];
      const base = (this.env.BOT_LINK ?? DEV_BOT_LINK).replace(/\/$/, '');
      const percent = String(s['club.pointsMaxPayPercent']);
      // `queue` set: goes through the marketing queue (one limit, quiet hours, opt-out; TZ §2.8);
      // without it the message is sent straight away («баллы пришли» is not a scenario of the TZ)
      const out: {
        customerId: number;
        text: (language: 'ru' | 'uz') => string;
        queue?: { scenario: 'certificate_expiring' | 'points_expiring'; dedupeKey: string };
        /** The queued message's own button; «Открыть магазин» without it. */
        button?: (language: 'ru' | 'uz') => MarketingButton[];
      }[] = [];

      // the certificate: the reminder `days` before its last day, at the reminder hour
      const moment = (days: number) =>
        sql`${certificates.expiresAt} - make_interval(days => ${days + 1}) + make_interval(hours => ${hour})`;
      const open = and(
        isNull(certificates.usedByOrderId),
        isNull(certificates.closedAt),
        gt(certificates.expiresAt, now),
      );
      const lastDays = s['club.certificateLastReminderDays'];
      const firstDays = s['club.certificateFirstReminderDays'];
      const last = await tx
        .update(certificates)
        .set({ lastReminderAt: now })
        .where(
          and(
            open,
            isNull(certificates.lastReminderAt),
            lte(moment(lastDays), now),
            sql`${certificates.issuedAt} < ${moment(lastDays)}`,
          ),
        )
        .returning();
      const first = await tx
        .update(certificates)
        .set({ firstReminderAt: now })
        .where(
          and(
            open,
            isNull(certificates.firstReminderAt),
            lte(moment(firstDays), now),
            gt(moment(lastDays), now),
            sql`${certificates.issuedAt} < ${moment(firstDays)}`,
          ),
        )
        .returning();
      for (const [which, list] of [
        ['last', last],
        ['first', first],
      ] as const)
        for (const c of list)
          out.push({
            customerId: c.customerId,
            queue: { scenario: 'certificate_expiring', dedupeKey: `c${c.id}:${which}` },
            text: (l) =>
              fill(botMessages[l].bot.certificateReminder, {
                amount: formatMoney(c.amount, l),
                until: formatCalendarDate(formatLocalDate(lastDayOf(c.expiresAt)), l),
              }),
          });

      if (utcToTashkent(now).hour === hour) {
        // purchase points that have just become usable (a returned order's lot, emptied, is marked
        // but not announced)
        const arrived = await tx
          .update(pointsLots)
          .set({ arrivedNotifiedAt: now })
          .where(
            and(
              sql`${pointsLots.kind} = 'purchase'`,
              isNull(pointsLots.arrivedNotifiedAt),
              lte(pointsLots.availableAt, now),
            ),
          )
          .returning();
        const arrivedBy = new Map<number, number>();
        for (const lot of arrived)
          if (lot.remaining > 0 && lot.expiresAt > now)
            arrivedBy.set(lot.customerId, (arrivedBy.get(lot.customerId) ?? 0) + lot.remaining);
        for (const [customerId, amount] of arrivedBy)
          out.push({
            customerId,
            text: (l) =>
              fill(botMessages[l].bot.pointsArrived, {
                amount: formatDecimal(amount, 0, l),
                percent,
              }),
          });

        // points that end soon: twice per lot (the first and the last warning), one message per
        // customer for all of theirs. The last goes first: a lot already that close gets one, not two
        const reorder = (l: 'ru' | 'uz'): MarketingButton[] => [
          { text: marketingCopy[l].marketing.repeat.reorder, url: `${base}?startapp=catalog` },
        ];
        const within = (days: number) => new Date(now.getTime() + days * DAY_MS);
        const stages = [
          {
            key: 'last',
            marker: pointsLots.expiryLastNotifiedAt,
            days: s['club.pointsExpiryLastWarnDays'],
            stamp: { expiryLastNotifiedAt: now, expiryNotifiedAt: now },
          },
          {
            key: 'first',
            marker: pointsLots.expiryNotifiedAt,
            days: s['club.pointsExpiryWarnDays'],
            stamp: { expiryNotifiedAt: now },
          },
        ];
        for (const stage of stages) {
          const ending = await tx
            .update(pointsLots)
            .set(stage.stamp)
            .where(
              and(
                gt(pointsLots.remaining, 0),
                isNull(stage.marker),
                lte(pointsLots.availableAt, now),
                gt(pointsLots.expiresAt, now),
                lte(pointsLots.expiresAt, within(stage.days)),
              ),
            )
            .returning();
          const endingBy = new Map<number, { amount: number; at: Date }>();
          for (const lot of ending) {
            const was = endingBy.get(lot.customerId);
            endingBy.set(lot.customerId, {
              amount: (was?.amount ?? 0) + lot.remaining,
              at: was && was.at < lot.expiresAt ? was.at : lot.expiresAt,
            });
          }
          for (const [customerId, e] of endingBy)
            out.push({
              customerId,
              queue: {
                scenario: 'points_expiring',
                dedupeKey: `e${customerId}:${formatLocalDate(tashkentDay(now))}:${stage.key}`,
              },
              button: reorder,
              text: (l) =>
                fill(botMessages[l].bot.pointsExpiring, {
                  amount: formatMoney(e.amount, l),
                  until: formatCalendarDate(
                    formatLocalDate(tashkentDay(new Date(e.at.getTime() - 1))),
                    l,
                  ),
                  percent,
                }),
            });
        }
      }
      if (out.length === 0) return;

      const rows = await tx
        .select()
        .from(customers)
        .where(inArray(customers.id, [...new Set(out.map((o) => o.customerId))]));
      const byId = new Map(rows.map((r) => [r.id, r]));
      const url = this.env.MINIAPP_URL;
      const messages: OutboxMessage[] = [];
      const queued: Parameters<typeof planMarketing>[1] = [];
      for (const o of out) {
        const c = byId.get(o.customerId);
        if (!c) continue;
        if (o.queue) {
          // the queue itself drops what cannot be sent (opted out, bot blocked)
          queued.push({
            customerId: o.customerId,
            scenario: o.queue.scenario,
            dedupeKey: o.queue.dedupeKey,
            plannedAt: now,
            ...twoLanguages((l) => ({
              text: o.text(l),
              buttons: o.button?.(l) ?? openShopButton(l, url),
            })),
          });
          continue;
        }
        if (!(await this.customers.canMessage(c.telegramId, tx))) continue;
        const t = botMessages[c.language].bot;
        messages.push({
          chatId: c.telegramId,
          text: o.text(c.language),
          options: url
            ? { reply_markup: { inline_keyboard: [[{ text: t.openShop, web_app: { url } }]] } }
            : {},
        });
      }
      await planMarketing(tx, queued);
      await outbox.enqueue(tx, messages);
    });
  }
}
