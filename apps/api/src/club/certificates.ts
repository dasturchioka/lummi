import { and, certificates, eq, gt, isNull, sql, type DbOrTx } from '@lummi/db';
import type { HeldEntitlement } from '../entitlements/entitlements';
import type { Entitlement } from '../pricing/quote';
import { rightEnd } from '../upgrade-rights/upgrade-rights';

/**
 * The Club certificate as a discount source (ADR 0050, 0051). Its state is derived (ADR 0005):
 * active while no order holds it, it is not closed (its source order was not returned) and it has
 * not expired; an order holds it with a conditional update; a cancel or a return of that order
 * clears the link while it is still within validity, past it the certificate is lost and stays
 * with the order that used it, the record of where it went.
 */
/**
 * When a certificate issued at `issuedAt` ends (TZ §2.3: «30 дней с момента выдачи»), counted in
 * Tashkent days as an upgrade right's term is: issued on day D, it works through the whole of day
 * D + `validDays` and ends at 00:00 the day after, so the hour of issue never shortens the last day.
 */
export const certificateEnd = (issuedAt: Date, validDays: number): Date =>
  rightEnd(issuedAt, validDays);

const activeNow = (customerId: number, now: Date) =>
  and(
    eq(certificates.customerId, customerId),
    isNull(certificates.usedByOrderId),
    isNull(certificates.closedAt),
    gt(certificates.expiresAt, now),
  )!;

export async function certificateEntitlements(
  tx: DbOrTx,
  customerId: number,
  now: Date,
): Promise<Extract<Entitlement, { type: 'certificate' }>[]> {
  const rows = await tx.select().from(certificates).where(activeNow(customerId, now));
  return rows.map((c) => ({
    type: 'certificate' as const,
    id: c.id,
    amount: c.amount,
    expiresAt: c.expiresAt,
  }));
}

/** The order holds the certificate its quote applied; false when it was taken, closed or ended. */
export async function holdCertificate(
  tx: DbOrTx,
  hold: { id: number; customerId: number; orderId: number; now: Date },
): Promise<boolean> {
  const held = await tx
    .update(certificates)
    .set({ usedByOrderId: hold.orderId })
    .where(and(eq(certificates.id, hold.id), activeNow(hold.customerId, hold.now)))
    .returning({ id: certificates.id });
  return held.length === 1;
}

/** The certificate `orderId` holds that a cancel or return at `now` gives back: open and within validity. */
const releasable = (orderId: number, now: Date) =>
  and(
    eq(certificates.usedByOrderId, orderId),
    isNull(certificates.closedAt),
    gt(certificates.expiresAt, now),
  )!;

export async function releaseCertificate(tx: DbOrTx, orderId: number, now: Date): Promise<void> {
  await tx.update(certificates).set({ usedByOrderId: null }).where(releasable(orderId, now));
}

/** The certificate the order holds, and whether a cancel or return at `now` would give it back. */
export async function heldCertificate(
  tx: DbOrTx,
  orderId: number,
  now: Date,
): Promise<HeldEntitlement | null> {
  const [held] = await tx
    .select({
      expiresAt: certificates.expiresAt,
      closed: sql<boolean>`${certificates.closedAt} is not null`,
      comesBack: sql<boolean>`${releasable(orderId, now)}`,
    })
    .from(certificates)
    .where(eq(certificates.usedByOrderId, orderId));
  if (!held) return null;
  return {
    expiresAt: held.expiresAt,
    lost: held.comesBack ? null : held.closed ? 'closed' : 'expired',
  };
}
