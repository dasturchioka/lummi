import {
  and,
  asc,
  customers,
  eq,
  gt,
  inArray,
  lte,
  ne,
  orders,
  pointsEntries,
  pointsLots,
  sql,
  type DbOrTx,
} from '@lummi/db';

/** The balance split the quote needs: welcome points work only on an order from their minimum. */
export interface PointsBalances {
  regular: number;
  welcome: number;
}

/** The customer's row, locked: the one door every move of their points goes through (`createOrder` too). */
async function lockCustomer(tx: DbOrTx, customerId: number): Promise<void> {
  await tx
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.id, customerId))
    .for('update');
}

/** The lots that may be spent at `now`: arrived (`available_at`), not expired, something left. */
const spendable = (customerId: number, now: Date) =>
  and(
    eq(pointsLots.customerId, customerId),
    gt(pointsLots.remaining, 0),
    lte(pointsLots.availableAt, now),
    gt(pointsLots.expiresAt, now),
  )!;

/**
 * The customer's usable points (ADR 0050): the sum of `remaining` of the lots that have arrived
 * and not expired, welcome lots apart. Points still «скоро придут» (`available_at` ahead) are not
 * in it.
 */
export async function pointsBalances(
  tx: DbOrTx,
  customerId: number,
  now: Date,
): Promise<PointsBalances> {
  const [row] = await tx
    .select({
      welcome: sql<number>`coalesce(sum(${pointsLots.remaining}) filter (where ${pointsLots.kind} = 'welcome'), 0)::int`,
      other: sql<number>`coalesce(sum(${pointsLots.remaining}) filter (where ${pointsLots.kind} <> 'welcome'), 0)::int`,
    })
    .from(pointsLots)
    .where(spendable(customerId, now));
  return { regular: row?.other ?? 0, welcome: row?.welcome ?? 0 };
}

/**
 * The order pays `amount` so'm in points (ADR 0050, 0051). Inside the order's transaction, under
 * the customer lock `createOrder` takes, so two orders cannot spend the same point: the lots that
 * expire first are taken first, one `spend` entry per lot touched (so a cancel gives back the same
 * lots), and the lots are locked while they are read. False when the balance falls short (the
 * caller makes the order again from a new quote); welcome lots are used only while `allowWelcome`.
 */
export async function spendPoints(
  tx: DbOrTx,
  spend: {
    customerId: number;
    orderId: number;
    amount: number;
    allowWelcome: boolean;
    now: Date;
  },
): Promise<boolean> {
  const lots = await tx
    .select()
    .from(pointsLots)
    .where(
      and(
        spendable(spend.customerId, spend.now),
        spend.allowWelcome ? undefined : ne(pointsLots.kind, 'welcome'),
      ),
    )
    .orderBy(asc(pointsLots.expiresAt), asc(pointsLots.id))
    .for('update');
  let left = spend.amount;
  for (const lot of lots) {
    if (left === 0) break;
    const take = Math.min(left, lot.remaining);
    await tx
      .update(pointsLots)
      .set({ remaining: lot.remaining - take })
      .where(eq(pointsLots.id, lot.id));
    await tx.insert(pointsEntries).values({
      customerId: spend.customerId,
      kind: 'spend',
      delta: -take,
      lotId: lot.id,
      orderId: spend.orderId,
      reason: 'order',
      actorType: 'customer',
      actorId: spend.customerId,
    });
    left -= take;
  }
  return left === 0;
}

/**
 * A cancelled or returned order gives its points back (ADR 0005, 0050): into each lot it took from,
 * what it spent less what an earlier release already returned, while that lot has not expired and
 * never above the lot's own amount. A lot that has ended by then is not revived; the original
 * `spend` entry remains the record of where those points went. Safe to call twice.
 */
export async function releasePoints(tx: DbOrTx, orderId: number, now: Date): Promise<void> {
  const moves = await tx
    .select({
      lotId: pointsEntries.lotId,
      customerId: pointsEntries.customerId,
      net: sql<number>`-sum(${pointsEntries.delta})::int`,
    })
    .from(pointsEntries)
    .where(
      and(eq(pointsEntries.orderId, orderId), inArray(pointsEntries.kind, ['spend', 'release'])),
    )
    .groupBy(pointsEntries.lotId, pointsEntries.customerId);
  // the customer's row first, then the lots by id: every writer of this customer's points takes
  // them in the same order, so two of them cannot wait on each other
  const customerId = moves[0]?.customerId;
  if (customerId !== undefined) await lockCustomer(tx, customerId);
  moves.sort((a, b) => (a.lotId ?? 0) - (b.lotId ?? 0));
  for (const move of moves) {
    if (move.lotId === null || move.net <= 0) continue;
    const [lot] = await tx
      .select()
      .from(pointsLots)
      .where(eq(pointsLots.id, move.lotId))
      .for('update');
    if (!lot || lot.expiresAt <= now) continue;
    // a lot taken back with its order's return stays closed: the points would come back to an
    // order the customer no longer has
    const [taken] = await tx
      .select({ one: sql<number>`1` })
      .from(pointsEntries)
      .where(and(eq(pointsEntries.lotId, lot.id), eq(pointsEntries.kind, 'clawback')))
      .limit(1);
    if (taken) continue;
    const give = Math.min(move.net, lot.amount - lot.remaining);
    if (give <= 0) continue;
    await tx
      .update(pointsLots)
      .set({ remaining: lot.remaining + give })
      .where(eq(pointsLots.id, lot.id));
    await tx.insert(pointsEntries).values({
      customerId: move.customerId,
      kind: 'release',
      delta: give,
      lotId: lot.id,
      orderId,
      reason: 'order_released',
      actorType: 'system',
    });
  }
}

/**
 * A returned order takes back the points it earned (TZ Etap 2 §2.4, ADR 0050): what is left of its
 * purchase lot is written off with a `clawback` entry. Points the customer has already spent stay
 * spent: the balance never goes negative. Safe to repeat: a lot with nothing left is not touched.
 */
export async function clawbackPoints(tx: DbOrTx, orderId: number): Promise<void> {
  const [owner] = await tx
    .select({ customerId: orders.customerId })
    .from(orders)
    .where(eq(orders.id, orderId));
  if (owner) await lockCustomer(tx, owner.customerId);
  const lots = await tx
    .select()
    .from(pointsLots)
    .where(
      and(
        eq(pointsLots.orderId, orderId),
        eq(pointsLots.kind, 'purchase'),
        gt(pointsLots.remaining, 0),
      ),
    )
    .orderBy(asc(pointsLots.id))
    .for('update');
  for (const lot of lots) {
    await tx.update(pointsLots).set({ remaining: 0 }).where(eq(pointsLots.id, lot.id));
    await tx.insert(pointsEntries).values({
      customerId: lot.customerId,
      kind: 'clawback',
      delta: -lot.remaining,
      lotId: lot.id,
      orderId,
      reason: 'order_returned',
      actorType: 'system',
    });
  }
}
