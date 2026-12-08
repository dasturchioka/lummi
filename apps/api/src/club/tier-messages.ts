import { formatLocalDate, tashkentDay } from '@lummi/contracts';
import { customers, inArray, type DbOrTx } from '@lummi/db';
import { fill, formatCalendarDate } from '@lummi/i18n';
import { dictionaries } from '@lummi/i18n/all';
import type { OutboxService } from '../outbox/outbox.service';
import { readSettings } from '../settings/settings.service';
import { downgradeAt } from './club-math';
import type { TierChanges } from './tiers';

/**
 * Tells the customers whose tier moved today (TZ Etap 2 §2.4): a rise, a fall, and the 14-day
 * warning with the day it happens. In their language, through the outbox in the sweep's own
 * transaction, so the message exists only if the move does. Tier names are the owner's.
 */
export async function announceTierMoves(
  tx: DbOrTx,
  outbox: OutboxService,
  moves: TierChanges,
  now: Date,
): Promise<void> {
  const ids = [...moves.changed.map((m) => m.customerId), ...moves.warned];
  if (ids.length === 0) return;
  const s = await readSettings(tx, ['club.tiers', 'club.tierWarnDays', 'club.tierMinHoldDays']);
  const tiers = s['club.tiers'];
  const rows = await tx.select().from(customers).where(inArray(customers.id, ids));
  const byId = new Map(rows.map((c) => [c.id, c]));
  const rank = (key: string | null) => tiers.findIndex((t) => t.key === key);

  for (const m of moves.changed) {
    const c = byId.get(m.customerId);
    if (!c) continue;
    const t = dictionaries[c.language].bot.clubTier;
    const to = tiers.find((x) => x.key === m.to);
    const name = to ? (c.language === 'uz' ? to.nameUz : to.nameRu) : '';
    const text = !to
      ? t.none
      : fill(rank(m.to) > rank(m.from) ? t.up : t.down, { name, percent: String(to.percent) });
    await outbox.enqueue(tx, { chatId: c.telegramId, text, options: {} });
  }
  for (const id of moves.warned) {
    const c = byId.get(id);
    const held = tiers.find((x) => x.key === c?.clubTier);
    if (!c || !held) continue;
    // the fall comes after the warning period and never before the tier was held the minimum time
    const fall = downgradeAt(
      { since: c.clubTierSince, warnedAt: now },
      { warnDays: s['club.tierWarnDays'], minHoldDays: s['club.tierMinHoldDays'] },
    );
    const date = formatLocalDate(tashkentDay(fall));
    await outbox.enqueue(tx, {
      chatId: c.telegramId,
      text: fill(dictionaries[c.language].bot.clubTier.warn, {
        name: c.language === 'uz' ? held.nameUz : held.nameRu,
        date: formatCalendarDate(date, c.language),
      }),
      options: {},
    });
  }
}
