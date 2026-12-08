import {
  and,
  eq,
  sql,
  orders,
  pointsEntries,
  pointsLots,
  reviewPhotos,
  reviews,
  type DbOrTx,
} from '@lummi/db';
import { readSettings } from '../settings/settings.service';

const DAY_MS = 86_400_000;

/**
 * One bonus lot, usable at once, with its `earn` entry. False when it was already given: the lot
 * is unique per customer (welcome) or per review, so a repeat writes nothing.
 */
async function giveLot(
  tx: DbOrTx,
  lot: {
    customerId: number;
    kind: 'welcome' | 'review';
    amount: number;
    ttlDays: number;
    reviewId?: number;
    reason: string;
    actor: { type: 'system' | 'staff'; id?: number };
  },
  now: Date,
): Promise<boolean> {
  if (lot.amount <= 0) return false;
  const [row] = await tx
    .insert(pointsLots)
    .values({
      customerId: lot.customerId,
      kind: lot.kind,
      amount: lot.amount,
      remaining: lot.amount,
      reviewId: lot.reviewId ?? null,
      availableAt: now,
      expiresAt: new Date(now.getTime() + lot.ttlDays * DAY_MS),
    })
    .onConflictDoNothing()
    .returning({ id: pointsLots.id });
  if (!row) return false;
  await tx.insert(pointsEntries).values({
    customerId: lot.customerId,
    kind: 'earn',
    delta: lot.amount,
    lotId: row.id,
    reason: lot.reason,
    actorType: lot.actor.type,
    actorId: lot.actor.id ?? null,
  });
  return true;
}

/**
 * The welcome gift (TZ Etap 2 §2.4): `club.welcome.points` the moment a customer registers, for
 * `club.welcome.ttlDays`, usable only on an order of at least `club.welcome.minOrder` (the quote
 * enforces it). Only while the Club is on, so the old base is never given it; once per customer.
 */
export async function grantWelcomePoints(
  tx: DbOrTx,
  customerId: number,
  now: Date,
): Promise<boolean> {
  const s = await readSettings(tx, ['club.enabled', 'club.welcome.points', 'club.welcome.ttlDays']);
  if (!s['club.enabled']) return false;
  return giveLot(
    tx,
    {
      customerId,
      kind: 'welcome',
      amount: s['club.welcome.points'],
      ttlDays: s['club.welcome.ttlDays'],
      reason: 'welcome',
      actor: { type: 'system' },
    },
    now,
  );
}

/**
 * Points for a review once staff publish it (TZ Etap 2 §2.4): `club.review.textPoints` for a
 * review with a comment or a photo, once per order whatever the rating, only for an order placed
 * while the Club was on. A rating alone earns nothing. (The bot takes photos, not video, so
 * `club.review.videoPoints` has no way in yet.) Hiding a review later takes nothing back.
 */
export async function grantReviewPoints(
  tx: DbOrTx,
  reviewId: number,
  staffId: number,
  now: Date,
): Promise<boolean> {
  const s = await readSettings(tx, [
    'club.enabled',
    'club.review.textPoints',
    'club.pointsTtlDays',
  ]);
  if (!s['club.enabled']) return false;
  const [r] = await tx
    .select({
      customerId: reviews.customerId,
      comment: reviews.comment,
      clubPercent: orders.clubPercent,
      hasPhoto: sql<boolean>`exists (select 1 from ${reviewPhotos} where ${reviewPhotos.reviewId} = ${reviews.id})`,
    })
    .from(reviews)
    .innerJoin(orders, eq(orders.id, reviews.orderId))
    .where(and(eq(reviews.id, reviewId), eq(reviews.published, true)));
  if (!r || r.clubPercent === null) return false;
  if ((r.comment ?? '').trim() === '' && !r.hasPhoto) return false;
  return giveLot(
    tx,
    {
      customerId: r.customerId,
      kind: 'review',
      amount: s['club.review.textPoints'],
      ttlDays: s['club.pointsTtlDays'],
      reviewId,
      reason: 'review',
      actor: { type: 'staff', id: staffId },
    },
    now,
  );
}
