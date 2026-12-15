import { formatLocalDate, tashkentDay } from '@lummi/contracts';
import { customers, inArray, type DbOrTx } from '@lummi/db';
import { fill, formatCalendarDate } from '@lummi/i18n';
import { dictionaries } from '@lummi/i18n/all';
import {
  openShopButton,
  planMarketing,
  twoLanguages,
  type PlannedMarketing,
} from '../notifications/marketing';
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
  _outbox: OutboxService,
  moves: TierChanges,
  now: Date,
  miniappUrl?: string,
): Promise<void> {
  const ids = [...moves.changed.map((m) => m.customerId), ...moves.warned];
  if (ids.length === 0) return;
  const s = await readSettings(tx, ['club.tiers', 'club.tierWarnDays', 'club.tierMinHoldDays']);
  const tiers = s['club.tiers'];
  const rows = await tx.select().from(customers).where(inArray(customers.id, ids));
  const byId = new Map(rows.map((c) => [c.id, c]));
  const rank = (key: string | null) => tiers.findIndex((t) => t.key === key);
  const stamp = Math.floor(now.getTime() / 1000);
  const planned: PlannedMarketing[] = [];
  const tierName = (t: { nameRu: string; nameUz: string }, l: 'ru' | 'uz') =>
    l === 'uz' ? t.nameUz : t.nameRu;

  // a tier message is the «Новый уровень» scenario of the marketing queue (TZ Etap 2 §2.8): the
  // limit, the quiet hours and «Не присылать предложения» govern it like the rest
  for (const m of moves.changed) {
    const c = byId.get(m.customerId);
    if (!c) continue;
    const to = tiers.find((x) => x.key === m.to);
    planned.push({
      customerId: c.id,
      scenario: 'tier_change',
      dedupeKey: `m${stamp}`,
      plannedAt: now,
      ...twoLanguages((l) => {
        const t = dictionaries[l].bot.clubTier;
        return {
          text: !to
            ? t.none
            : fill(rank(m.to) > rank(m.from) ? t.up : t.down, {
                name: tierName(to, l),
                percent: String(to.percent),
              }),
          buttons: openShopButton(l, miniappUrl),
        };
      }),
    });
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
    planned.push({
      customerId: c.id,
      scenario: 'tier_change',
      dedupeKey: `w${stamp}`,
      plannedAt: now,
      ...twoLanguages((l) => ({
        text: fill(dictionaries[l].bot.clubTier.warn, {
          name: tierName(held, l),
          date: formatCalendarDate(date, l),
        }),
        buttons: openShopButton(l, miniappUrl),
      })),
    });
  }
  await planMarketing(tx, planned);
}
