import {
  and,
  certificates,
  eq,
  gt,
  isNull,
  sql,
  type DbOrTx,
  type OrderLineRow,
  type OrderRow,
} from '@lummi/db';
import { readSettings } from '../settings/settings.service';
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

/** Whether this order's Discovery set earns the Club certificate instead of the percent right. */
export async function certificateReplacesSetRight(tx: DbOrTx, order: OrderRow): Promise<boolean> {
  // only an order placed while the Club was on (its percent is frozen), so the old base keeps its rights
  if (order.clubPercent === null) return false;
  const s = await readSettings(tx, ['club.enabled']);
  return s['club.enabled'];
}

/**
 * «Доставлен» of an order with a Discovery set gives its customer the Club certificate (TZ §2.3;
 * ADR 0050): `club.certificate.amount` for `club.certificate.validDays`, once per customer (a
 * unique row, so a second set or a Uzum code adds nothing). A gift code's set and a gift sample
 * earn none. Returns the certificate it issued, or null.
 */
export async function issueDiscoveryCertificate(
  tx: DbOrTx,
  order: OrderRow,
  lines: readonly OrderLineRow[],
  now: Date,
) {
  if (!(await certificateReplacesSetRight(tx, order))) return null;
  // a full-volume set (it records its bottles) is no Discovery set: it earns none (ADR 0067)
  const bought = lines.some(
    (l) => l.kind === 'discovery_set' && l.setVolumeIds === null && !l.promoGift && !l.giftSample,
  );
  if (!bought) return null;
  const s = await readSettings(tx, ['club.certificate.amount', 'club.certificate.validDays']);
  if (s['club.certificate.amount'] <= 0) return null;
  const [row] = await tx
    .insert(certificates)
    .values({
      customerId: order.customerId,
      source: 'discovery_order',
      sourceOrderId: order.id,
      amount: s['club.certificate.amount'],
      issuedAt: now,
      expiresAt: certificateEnd(now, s['club.certificate.validDays']),
    })
    .onConflictDoNothing()
    .returning();
  return row ?? null;
}

/** A returned source order closes the certificate it gave; one already spent stays with its order. */
export async function closeCertificateOpenedBy(
  tx: DbOrTx,
  sourceOrderId: number,
  now: Date,
): Promise<void> {
  await tx
    .update(certificates)
    .set({ closedAt: now })
    .where(and(eq(certificates.sourceOrderId, sourceOrderId), isNull(certificates.closedAt)));
}
