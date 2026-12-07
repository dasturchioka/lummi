import {
  and,
  eq,
  isNotNull,
  isNull,
  loyaltyEntries,
  loyaltyLots,
  sql,
  type DbOrTx,
  type LoyaltyLotKind,
} from '@lummi/db';

/**
 * The LUMMI Club points ledger (ADR 0049). Lots and signed entries in whole so'm: a lot's
 * `remaining` goes down only here, under a row lock, and every change writes one entry. Callers
 * pass `now` and the dates (the settings decide the delays and lifetimes), so nothing here reads
 * a clock or a setting.
 */

export interface GrantInput {
  customerId: number;
  kind: LoyaltyLotKind;
  amount: number;
  /** When the points become spendable: a cashback waits `loyalty.accrualDelayDays`. */
  availableAt: Date;
  expiresAt: Date;
  /** Welcome points only count on an order whose items reach this. */
  minOrderTotal?: number | null;
  orderId?: number | null;
  now: Date;
  /** A staff grant: who and why, recorded on its entry (otherwise the system). */
  by?: Who;
}

/** The staff member and the reason behind a manual entry. */
export interface Who {
  staffId: number;
  reason: string;
}

/**
 * Opens a lot. One grant per order and kind: a second call for the same order does nothing and
 * returns null. A lot already available is accrued at once; a later one waits for `accrueDue`.
 */
export async function grantLot(tx: DbOrTx, input: GrantInput): Promise<number | null> {
  const [lot] = await tx
    .insert(loyaltyLots)
    .values({
      customerId: input.customerId,
      kind: input.kind,
      amount: input.amount,
      remaining: input.amount,
      availableAt: input.availableAt,
      expiresAt: input.expiresAt,
      minOrderTotal: input.minOrderTotal ?? null,
      orderId: input.orderId ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: loyaltyLots.id });
  if (!lot) return null;
  if (input.availableAt <= input.now) await accrueDue(tx, input.now, lot.id, input.by);
  return lot.id;
}

/**
 * Makes every lot whose wait is over spendable: one `accrual` entry each, stamped once. Safe to
 * run twice and from two workers: the stamp is taken by the update itself. Returns how many.
 */
export async function accrueDue(
  tx: DbOrTx,
  now: Date,
  onlyLotId?: number,
  by?: Who,
): Promise<number> {
  const stamped = await tx
    .update(loyaltyLots)
    .set({ accruedAt: now })
    .where(
      and(
        isNull(loyaltyLots.accruedAt),
        isNull(loyaltyLots.voidedAt),
        sql`${loyaltyLots.availableAt} <= ${now}`,
        onlyLotId === undefined ? undefined : eq(loyaltyLots.id, onlyLotId),
      ),
    )
    .returning({
      id: loyaltyLots.id,
      customerId: loyaltyLots.customerId,
      kind: loyaltyLots.kind,
      amount: loyaltyLots.amount,
      orderId: loyaltyLots.orderId,
    });
  if (stamped.length > 0) {
    await tx.insert(loyaltyEntries).values(
      stamped.map((l) => ({
        customerId: l.customerId,
        lotId: l.id,
        kind: l.kind === 'manual' ? ('manual' as const) : ('accrual' as const),
        amount: l.amount,
        orderId: l.orderId,
        actorType: by ? ('staff' as const) : ('system' as const),
        actorId: by?.staffId ?? null,
        reason: by?.reason ?? null,
      })),
    );
  }
  return stamped.length;
}

export interface Balance {
  /** Spendable now: accrued, in date, not voided. */
  available: number;
  /** «Скоро придут»: granted, not yet available. */
  pending: number;
}

export async function balanceOf(tx: DbOrTx, customerId: number, now: Date): Promise<Balance> {
  const [row] = await tx
    .select({
      available: sql<number>`coalesce(sum(${loyaltyLots.remaining}) filter (where ${isNotNull(loyaltyLots.accruedAt)} and ${loyaltyLots.expiresAt} > ${now}), 0)::int`,
      pending: sql<number>`coalesce(sum(${loyaltyLots.amount}) filter (where ${isNull(loyaltyLots.accruedAt)}), 0)::int`,
    })
    .from(loyaltyLots)
    .where(and(eq(loyaltyLots.customerId, customerId), isNull(loyaltyLots.voidedAt)));
  return { available: row?.available ?? 0, pending: row?.pending ?? 0 };
}

/** Fewer points are spendable than the order asks for (the cart is judged again by the quote). */
export class InsufficientPointsError extends Error {
  constructor(
    readonly asked: number,
    readonly spendable: number,
  ) {
    super(`asked ${asked} points, ${spendable} spendable`);
  }
}

export interface SpendInput {
  customerId: number;
  orderId: number;
  amount: number;
  /** The order's items total: a welcome lot counts only when it reaches the lot's minimum. */
  itemsTotal: number;
  now: Date;
}

/**
 * Takes `amount` points for an order, first-expiring lot first (then by id). The lots are locked
 * `FOR UPDATE` in that order, so two orders cannot take the same points and cannot deadlock. All
 * or nothing: when the spendable lots fall short, nothing is written.
 */
export async function spend(tx: DbOrTx, input: SpendInput): Promise<void> {
  const lots = await tx
    .select({ id: loyaltyLots.id, remaining: loyaltyLots.remaining })
    .from(loyaltyLots)
    .where(
      and(
        eq(loyaltyLots.customerId, input.customerId),
        isNotNull(loyaltyLots.accruedAt),
        isNull(loyaltyLots.voidedAt),
        sql`${loyaltyLots.remaining} > 0`,
        sql`${loyaltyLots.expiresAt} > ${input.now}`,
        sql`(${loyaltyLots.minOrderTotal} is null or ${loyaltyLots.minOrderTotal} <= ${input.itemsTotal})`,
      ),
    )
    .orderBy(loyaltyLots.expiresAt, loyaltyLots.id)
    .for('update');

  const spendable = lots.reduce((s, l) => s + l.remaining, 0);
  if (input.amount > spendable) throw new InsufficientPointsError(input.amount, spendable);

  let left = input.amount;
  for (const lot of lots) {
    if (left === 0) break;
    const take = Math.min(lot.remaining, left);
    await tx
      .update(loyaltyLots)
      .set({ remaining: sql`${loyaltyLots.remaining} - ${take}` })
      .where(eq(loyaltyLots.id, lot.id));
    await tx.insert(loyaltyEntries).values({
      customerId: input.customerId,
      lotId: lot.id,
      kind: 'spend',
      amount: -take,
      orderId: input.orderId,
      actorType: 'system',
    });
    left -= take;
  }
}

/**
 * A cancelled or returned order gives back what it spent (ADR 0049): each lot's share returns
 * while the lot is still in date; an ended lot is not revived, its points are gone. Safe to call
 * twice: a spend already refunded is skipped. Returns the points given back.
 */
export async function refundSpend(tx: DbOrTx, orderId: number, now: Date): Promise<number> {
  const spends = await tx
    .select()
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.orderId, orderId), eq(loyaltyEntries.kind, 'spend')))
    .orderBy(loyaltyEntries.id);
  if (spends.length === 0) return 0;
  const refunded = await tx
    .select({ id: loyaltyEntries.id })
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.orderId, orderId), eq(loyaltyEntries.kind, 'refund_spend')))
    .limit(1);
  if (refunded.length > 0) return 0;

  let given = 0;
  for (const s of spends) {
    const [lot] = await tx
      .select({ expiresAt: loyaltyLots.expiresAt, voidedAt: loyaltyLots.voidedAt })
      .from(loyaltyLots)
      .where(eq(loyaltyLots.id, s.lotId))
      .for('update');
    if (!lot || lot.voidedAt !== null || lot.expiresAt <= now) continue;
    const back = -s.amount;
    await tx
      .update(loyaltyLots)
      .set({ remaining: sql`${loyaltyLots.remaining} + ${back}` })
      .where(eq(loyaltyLots.id, s.lotId));
    await tx.insert(loyaltyEntries).values({
      customerId: s.customerId,
      lotId: s.lotId,
      kind: 'refund_spend',
      amount: back,
      orderId,
      actorType: 'system',
    });
    given += back;
  }
  return given;
}

/**
 * Burns what is left of every lot whose day has passed: one `expire` entry each, and `remaining`
 * goes to zero. Returns the points that expired. Safe to run twice (a burnt lot has none left).
 */
export async function expireDue(tx: DbOrTx, now: Date): Promise<number> {
  const due = await tx
    .select({
      id: loyaltyLots.id,
      customerId: loyaltyLots.customerId,
      remaining: loyaltyLots.remaining,
    })
    .from(loyaltyLots)
    .where(
      and(
        sql`${loyaltyLots.remaining} > 0`,
        isNotNull(loyaltyLots.accruedAt),
        isNull(loyaltyLots.voidedAt),
        sql`${loyaltyLots.expiresAt} <= ${now}`,
      ),
    )
    .orderBy(loyaltyLots.id)
    .for('update', { skipLocked: true });
  let burnt = 0;
  for (const lot of due) {
    await tx.update(loyaltyLots).set({ remaining: 0 }).where(eq(loyaltyLots.id, lot.id));
    await tx.insert(loyaltyEntries).values({
      customerId: lot.customerId,
      lotId: lot.id,
      kind: 'expire',
      amount: -lot.remaining,
      actorType: 'system',
    });
    burnt += lot.remaining;
  }
  return burnt;
}

/**
 * The order a grant came from was cancelled or returned (ADR 0049, TZ 2.4). A grant still waiting
 * is voided with no trace in the balance; an accrued one is clawed back by what is left of it, so
 * the part the customer already spent stays spent and the balance never goes below zero. Returns
 * the points taken away (the grant's whole amount when it was still waiting). Once per grant.
 */
export async function revokeGrant(
  tx: DbOrTx,
  orderId: number,
  kind: LoyaltyLotKind,
  now: Date,
): Promise<number> {
  const [lot] = await tx
    .select()
    .from(loyaltyLots)
    .where(and(eq(loyaltyLots.orderId, orderId), eq(loyaltyLots.kind, kind)))
    .for('update');
  if (!lot || lot.voidedAt !== null) return 0;

  await tx
    .update(loyaltyLots)
    .set({ voidedAt: now, remaining: 0 })
    .where(eq(loyaltyLots.id, lot.id));
  if (lot.accruedAt === null) return lot.amount;
  if (lot.remaining === 0) return 0;
  await tx.insert(loyaltyEntries).values({
    customerId: lot.customerId,
    lotId: lot.id,
    kind: 'clawback',
    amount: -lot.remaining,
    orderId,
    actorType: 'system',
  });
  return lot.remaining;
}

/** The lots a customer can spend from now, as `quote()` takes them (the welcome minimum applies there). */
export async function spendableLots(
  tx: DbOrTx,
  customerId: number,
  now: Date,
): Promise<{ remaining: number; minOrderTotal: number | null }[]> {
  return tx
    .select({ remaining: loyaltyLots.remaining, minOrderTotal: loyaltyLots.minOrderTotal })
    .from(loyaltyLots)
    .where(
      and(
        eq(loyaltyLots.customerId, customerId),
        isNotNull(loyaltyLots.accruedAt),
        isNull(loyaltyLots.voidedAt),
        sql`${loyaltyLots.remaining} > 0`,
        sql`${loyaltyLots.expiresAt} > ${now}`,
      ),
    );
}

/**
 * A manager takes points back by hand: first-expiring lot first, ignoring a welcome lot's order
 * minimum. All or nothing; never below zero (`InsufficientPointsError`).
 */
export async function takeBack(
  tx: DbOrTx,
  input: { customerId: number; amount: number; now: Date; by: Who },
): Promise<void> {
  const lots = await tx
    .select({ id: loyaltyLots.id, remaining: loyaltyLots.remaining })
    .from(loyaltyLots)
    .where(
      and(
        eq(loyaltyLots.customerId, input.customerId),
        isNotNull(loyaltyLots.accruedAt),
        isNull(loyaltyLots.voidedAt),
        sql`${loyaltyLots.remaining} > 0`,
        sql`${loyaltyLots.expiresAt} > ${input.now}`,
      ),
    )
    .orderBy(loyaltyLots.expiresAt, loyaltyLots.id)
    .for('update');
  const spendable = lots.reduce((s, l) => s + l.remaining, 0);
  if (input.amount > spendable) throw new InsufficientPointsError(input.amount, spendable);
  let left = input.amount;
  for (const lot of lots) {
    if (left === 0) break;
    const take = Math.min(lot.remaining, left);
    await tx
      .update(loyaltyLots)
      .set({ remaining: sql`${loyaltyLots.remaining} - ${take}` })
      .where(eq(loyaltyLots.id, lot.id));
    await tx.insert(loyaltyEntries).values({
      customerId: input.customerId,
      lotId: lot.id,
      kind: 'manual',
      amount: -take,
      actorType: 'staff',
      actorId: input.by.staffId,
      reason: input.by.reason,
    });
    left -= take;
  }
}

/** A customer's ledger, newest first. */
export function historyOf(tx: DbOrTx, customerId: number, limit = 100) {
  return tx
    .select()
    .from(loyaltyEntries)
    .where(eq(loyaltyEntries.customerId, customerId))
    .orderBy(sql`${loyaltyEntries.id} desc`)
    .limit(limit);
}
