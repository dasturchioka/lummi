import {
  and,
  customers,
  eq,
  gt,
  gte,
  isNotNull,
  orderEvents,
  orders,
  pointsEntries,
  pointsLots,
  sql,
  type DbOrTx,
} from '@lummi/db';
import { readSettings } from '../settings/settings.service';
import { tierFor, tierMove } from './club-math';

/** The warning before a fall (TZ §2.4) and the least time a tier is held before it may fall. */
export const WARN_DAYS = 14;
const MIN_HOLD_DAYS = 30;
const DAY_MS = 86_400_000;

/**
 * Points whose lot has ended (ADR 0050): what is left of each lot past `expires_at` is written off
 * with an `expire` entry and `remaining` goes to 0, so the journal accounts for every point. Safe
 * to repeat: a lot with nothing left is not selected. Returns how many lots it closed.
 */
export async function expireLots(tx: DbOrTx, now: Date): Promise<number> {
  const ended = await tx
    .select()
    .from(pointsLots)
    .where(and(gt(pointsLots.remaining, 0), sql`${pointsLots.expiresAt} <= ${now}`))
    .for('update', { skipLocked: true });
  for (const lot of ended) {
    await tx.update(pointsLots).set({ remaining: 0 }).where(eq(pointsLots.id, lot.id));
    await tx.insert(pointsEntries).values({
      customerId: lot.customerId,
      kind: 'expire',
      delta: -lot.remaining,
      lotId: lot.id,
      reason: 'expired',
      actorType: 'system',
    });
  }
  return ended.length;
}

/**
 * What each customer (or `customerId` alone) spent on goods after discounts over the tier window:
 * the orders still «Доставлен» after the Club's launch (frozen percent set), delivered since `since`.
 * No delivery, no returns.
 */
export async function tierSpend(
  tx: DbOrTx,
  since: Date,
  customerId?: number,
): Promise<Map<number, number>> {
  const spent = await tx
    .select({
      customerId: orders.customerId,
      total: sql<number>`sum(${orders.itemsSubtotal} - ${orders.discountAmount})::int`,
    })
    .from(orders)
    .innerJoin(
      orderEvents,
      and(
        eq(orderEvents.orderId, orders.id),
        eq(orderEvents.toStatus, 'delivered'),
        sql`${orderEvents.id} = (select max(e.id) from order_events e where e.order_id = ${orders.id} and e.to_status = 'delivered')`,
      ),
    )
    .where(
      and(
        eq(orders.status, 'delivered'),
        isNotNull(orders.clubPercent),
        gte(orderEvents.createdAt, since),
        customerId === undefined ? undefined : eq(orders.customerId, customerId),
      ),
    )
    .groupBy(orders.customerId);
  return new Map(spent.map((r) => [r.customerId, r.total]));
}

/** Who moved (the keys before and after) and who was warned of a fall today. */
export interface TierChanges {
  changed: { customerId: number; from: string | null; to: string | null }[];
  warned: number[];
}

/**
 * Recomputes every tier (TZ §2.4, ADR 0050): the goods after discounts of the orders delivered in
 * the last `club.tierWindowDays` days since the Club launched (no delivery, no returns: only
 * orders still «Доставлен»). A rise is applied at once; a fall is warned first (`warn`) and
 * applied after 14 days at most once a month. Returns the customers whose tier changed, with the
 * key they now hold, so the caller can tell them.
 */
export async function recalculateTiers(tx: DbOrTx, now: Date): Promise<TierChanges> {
  const s = await readSettings(tx, ['club.enabled', 'club.tiers', 'club.tierWindowDays']);
  if (!s['club.enabled']) return { changed: [], warned: [] };
  const since = new Date(now.getTime() - s['club.tierWindowDays'] * DAY_MS);

  const spentBy = await tierSpend(tx, since);

  const holders = await tx
    .select({ id: customers.id })
    .from(customers)
    .where(isNotNull(customers.clubTier));
  const ids = new Set([...spentBy.keys(), ...holders.map((h) => h.id)]);

  const changed: TierChanges['changed'] = [];
  const warned: number[] = [];
  for (const id of ids) {
    const [c] = await tx.select().from(customers).where(eq(customers.id, id)).for('update');
    if (!c) continue;
    const total = spentBy.get(id) ?? 0;
    const target = tierFor(s['club.tiers'], total, spentBy.has(id));
    const move = tierMove(
      s['club.tiers'],
      { key: c.clubTier, since: c.clubTierSince, warnedAt: c.clubTierDowngradeNoticeAt },
      target,
      now,
      { warnDays: WARN_DAYS, minHoldDays: MIN_HOLD_DAYS },
    );
    if (move.kind === 'keep') continue;
    if (move.kind === 'warn') {
      await tx
        .update(customers)
        .set({ clubTierDowngradeNoticeAt: now })
        .where(eq(customers.id, id));
      warned.push(id);
    } else if (move.kind === 'clear_warning')
      await tx
        .update(customers)
        .set({ clubTierDowngradeNoticeAt: null })
        .where(eq(customers.id, id));
    else {
      await tx
        .update(customers)
        .set({ clubTier: move.key, clubTierSince: now, clubTierDowngradeNoticeAt: null })
        .where(eq(customers.id, id));
      changed.push({ customerId: id, from: c.clubTier, to: move.key });
    }
  }
  return { changed, warned };
}
