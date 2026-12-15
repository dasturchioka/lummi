import {
  addDays,
  formatLocalDate,
  parseLocalDate,
  tashkentDay,
  utcToTashkent,
} from '@lummi/contracts';
import { and, eq, ownerSummaries } from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import { readSettings } from '../settings/settings.service';
import { WorkerRuntime, type SweepContext } from '../worker/runtime';
import { moneyDebt, moneyFigures, previousRange } from './money';
import { marketingRanking } from './ranking';
import { summaryText } from './summary-text';

/**
 * The owner's summary in the bot (TZ Etap 2 §2.12 Г, ADR 0058). From `finance.summary.hour`
 * (Tashkent) every day, once: the day so far against yesterday and the debt to customers; on
 * Mondays also the last 7 days against the 7 before. It goes to `bot.alertRecipients`, as the
 * owner's other direct messages do.
 *
 * Once per kind and day: the marker row is written in the transaction that queues the message,
 * under a unique index, so a repeated tick or a second worker sends nothing twice. A tick that
 * finds no recipient does nothing, so nothing is marked and the day is sent once someone is set.
 */
@Injectable()
export class OwnerSummary {
  constructor(@Inject(WorkerRuntime) runtime: WorkerRuntime) {
    runtime.register({ name: 'owner-summary', run: (ctx) => this.run(ctx) });
  }

  async run({ now, db, withTx, outbox }: SweepContext): Promise<void> {
    const s = await readSettings(db, [
      'finance.summary.enabled',
      'finance.summary.hour',
      'bot.alertRecipients',
    ]);
    if (!s['finance.summary.enabled'] || s['bot.alertRecipients'].length === 0) return;
    const local = utcToTashkent(now);
    if (local.hour < s['finance.summary.hour']) return;
    const today = formatLocalDate(tashkentDay(now));
    const monday = new Date(Date.UTC(local.year, local.month - 1, local.day)).getUTCDay() === 1;

    const kinds: ('daily' | 'weekly')[] = monday ? ['daily', 'weekly'] : ['daily'];
    for (const kind of kinds) {
      const [done] = await db
        .select({ id: ownerSummaries.id })
        .from(ownerSummaries)
        .where(and(eq(ownerSummaries.kind, kind), eq(ownerSummaries.day, today)));
      if (done) continue;
      const range =
        kind === 'daily'
          ? { from: today, to: today }
          : { from: formatLocalDate(addDays(parseLocalDate(today), -6)), to: today };
      await withTx(async (tx) => {
        const marked = await tx
          .insert(ownerSummaries)
          .values({ kind, day: today })
          .onConflictDoNothing()
          .returning({ id: ownerSummaries.id });
        if (marked.length === 0) return; // another worker has it
        const text = summaryText({
          kind,
          range,
          current: await moneyFigures(tx, range),
          previous: await moneyFigures(tx, previousRange(range)),
          debt: await moneyDebt(tx, now),
          acquisition: await marketingRanking(tx, range, now),
        });
        await outbox.enqueue(
          tx,
          [...new Set(s['bot.alertRecipients'])].map((chatId) => ({ chatId, text })),
        );
      });
    }
  }
}
