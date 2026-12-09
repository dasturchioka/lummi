import { randomInt } from 'node:crypto';
import { utcToTashkent } from '@lummi/contracts';
import {
  and,
  auditLog,
  customers,
  eq,
  gt,
  gte,
  isNull,
  lt,
  ne,
  orders,
  pointsEntries,
  pointsLots,
  referralAttempts,
  referrals,
  savedPoints,
  sql,
  type DbOrTx,
  type ReferralAttemptReason,
} from '@lummi/db';
import type { HeldEntitlement } from '../entitlements/entitlements';
import type { Entitlement } from '../pricing/quote';
import { readSettings } from '../settings/settings.service';

/**
 * The referral «Подари другу» (ADR 0053; TZ Etap 2 §2.5): a personal link, a friend's gift on the
 * first order, points for the inviter once that order is delivered. Money is still only
 * `pricing/quote.ts`'s: this module holds the DB side, the way `certificates.ts` does.
 */

const DAY_MS = 86_400_000;
const TASHKENT_OFFSET_MS = 5 * 3_600_000;

/** No 0 / O / 1 / I / L: a code is read aloud and typed from a screenshot. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

export const makeReferralCode = (): string =>
  Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(
    '',
  );

/** The customer's personal code, made the first time it is asked for. */
export async function ensureReferralCode(tx: DbOrTx, customerId: number): Promise<string> {
  const read = async () => {
    const [row] = await tx
      .select({ code: customers.referralCode })
      .from(customers)
      .where(eq(customers.id, customerId));
    if (!row) throw new Error(`customer ${customerId} not found`);
    return row.code;
  };
  const had = await read();
  if (had) return had;
  for (let tries = 0; tries < 20; tries += 1) {
    // drawn again while another customer holds it (a collision in 31^8 is rare; the unique index is the guard)
    const code = makeReferralCode();
    const taken = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.referralCode, code));
    if (taken.length > 0) continue;
    await tx
      .update(customers)
      .set({ referralCode: code })
      .where(and(eq(customers.id, customerId), isNull(customers.referralCode)));
    const now = await read();
    if (now) return now;
  }
  throw new Error('could not make a referral code');
}

/** A rejected link open or order, kept for the admin's list. One row per customer, code and reason. */
async function recordAttempt(
  tx: DbOrTx,
  a: {
    inviterId: number | null;
    inviteeId: number;
    code: string;
    reason: ReferralAttemptReason;
    orderId?: number | null;
  },
): Promise<void> {
  const [same] = await tx
    .select({ id: referralAttempts.id })
    .from(referralAttempts)
    .where(
      and(
        eq(referralAttempts.inviteeId, a.inviteeId),
        eq(referralAttempts.code, a.code),
        eq(referralAttempts.reason, a.reason),
        a.orderId ? eq(referralAttempts.orderId, a.orderId) : undefined,
      ),
    )
    .limit(1);
  if (same) return;
  await tx.insert(referralAttempts).values({
    inviterId: a.inviterId,
    inviteeId: a.inviteeId,
    code: a.code,
    reason: a.reason,
    orderId: a.orderId ?? null,
  });
}

export type OpenOutcome = { linked: true } | { linked: false; reason: ReferralAttemptReason };

/** Whether the customer has an order that is not cancelled: a friend is a customer without orders. */
async function hasLiveOrder(tx: DbOrTx, customerId: number, exceptOrderId?: number) {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(orders)
    .where(
      and(
        eq(orders.customerId, customerId),
        ne(orders.status, 'cancelled'),
        exceptOrderId ? ne(orders.id, exceptOrderId) : undefined,
      ),
    );
  return (row?.n ?? 0) > 0;
}

/**
 * The friend opened `startapp=r_<code>`: link them to the inviter and freeze the gift's terms
 * (TZ §2.5: a friend without orders, not the inviter, one inviter ever). Anything else is logged
 * with its reason when the code is known, and the shop opens as usual; never an error page.
 */
export async function openReferral(
  tx: DbOrTx,
  inviteeId: number,
  rawCode: string,
  now: Date,
): Promise<OpenOutcome> {
  const code = rawCode.trim().toUpperCase();
  const [inviter] = await tx
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.referralCode, code));
  if (!inviter) {
    await recordAttempt(tx, { inviterId: null, inviteeId, code, reason: 'unknown_code' });
    return { linked: false, reason: 'unknown_code' };
  }
  const refuse = async (reason: ReferralAttemptReason): Promise<OpenOutcome> => {
    await recordAttempt(tx, { inviterId: inviter.id, inviteeId, code, reason });
    return { linked: false, reason };
  };
  if (inviter.id === inviteeId) return refuse('self');
  const [already] = await tx.select().from(referrals).where(eq(referrals.inviteeId, inviteeId));
  if (already)
    return already.inviterId === inviter.id ? { linked: true } : refuse('already_invited');
  const s = await readSettings(tx, [
    'referral.enabled',
    'referral.giftAmount',
    'referral.giftMinOrder',
    'referral.giftValidDays',
  ]);
  if (!s['referral.enabled']) return refuse('disabled');
  if (await hasLiveOrder(tx, inviteeId)) return refuse('has_orders');
  const [row] = await tx
    .insert(referrals)
    .values({
      inviterId: inviter.id,
      inviteeId,
      openedAt: now,
      giftAmount: s['referral.giftAmount'],
      giftMinOrder: s['referral.giftMinOrder'],
      giftExpiresAt: new Date(now.getTime() + s['referral.giftValidDays'] * DAY_MS),
    })
    .onConflictDoNothing({ target: referrals.inviteeId })
    .returning({ id: referrals.id });
  if (!row) return refuse('already_invited');
  await tx.insert(auditLog).values({
    actorType: 'customer',
    actorId: inviteeId,
    action: 'referral.linked',
    targetType: 'referral',
    targetId: String(row.id),
    payload: { inviterId: inviter.id },
  });
  return { linked: true };
}

// ---- the friend's gift as an entitlement (the pattern of certificates.ts)

/** Active while no order holds it, it is not closed and not expired. */
const activeNow = (customerId: number, now: Date) =>
  and(
    eq(referrals.inviteeId, customerId),
    isNull(referrals.giftUsedByOrderId),
    isNull(referrals.giftClosedAt),
    gt(referrals.giftExpiresAt, now),
  )!;

export async function friendGiftEntitlements(
  tx: DbOrTx,
  customerId: number,
  now: Date,
): Promise<Extract<Entitlement, { type: 'friend_gift' }>[]> {
  const [r] = await tx.select().from(referrals).where(activeNow(customerId, now));
  if (!r) return [];
  // the gift is for a first order: any order that is not cancelled uses that up
  if (await hasLiveOrder(tx, customerId)) return [];
  return [
    {
      type: 'friend_gift',
      id: r.id,
      amount: r.giftAmount,
      minOrder: r.giftMinOrder,
      expiresAt: r.giftExpiresAt,
    },
  ];
}

/** The order holds the gift its quote applied; false when it was taken, closed, ended or not a first order. */
export async function holdFriendGift(
  tx: DbOrTx,
  hold: { id: number; customerId: number; orderId: number; now: Date },
): Promise<boolean> {
  if (await hasLiveOrder(tx, hold.customerId, hold.orderId)) return false;
  const held = await tx
    .update(referrals)
    .set({ giftUsedByOrderId: hold.orderId })
    .where(and(eq(referrals.id, hold.id), activeNow(hold.customerId, hold.now)))
    .returning({ id: referrals.id });
  return held.length === 1;
}

const releasable = (orderId: number, now: Date) =>
  and(
    eq(referrals.giftUsedByOrderId, orderId),
    isNull(referrals.giftClosedAt),
    gt(referrals.giftExpiresAt, now),
  )!;

/** A cancel or return gives the gift back while it is within validity (ADR 0005). */
export async function releaseFriendGift(tx: DbOrTx, orderId: number, now: Date): Promise<void> {
  await tx.update(referrals).set({ giftUsedByOrderId: null }).where(releasable(orderId, now));
}

export async function heldFriendGift(
  tx: DbOrTx,
  orderId: number,
  now: Date,
): Promise<HeldEntitlement | null> {
  const [held] = await tx
    .select({
      expiresAt: referrals.giftExpiresAt,
      closed: sql<boolean>`${referrals.giftClosedAt} is not null`,
      comesBack: sql<boolean>`${releasable(orderId, now)}`,
    })
    .from(referrals)
    .where(eq(referrals.giftUsedByOrderId, orderId));
  if (!held) return null;
  return {
    expiresAt: held.expiresAt,
    lost: held.comesBack ? null : held.closed ? 'closed' : 'expired',
  };
}

// ---- fraud at checkout

const digits = (phone: string) => phone.replace(/\D/g, '');

/**
 * The protection checks (TZ §2.5): the recipient phone is the inviter's or one the inviter saved or
 * used, or the BTS point is one the inviter saved. Shared by the check before the order is priced
 * and by the reward, which runs it again on the friend's first order (the friend may have ordered
 * after the gift expired, when no check ran).
 */
async function fraudReason(
  tx: DbOrTx,
  inviterId: number,
  order: { recipientPhone: string; pointId: number | null },
  /** At reward time: only what the inviter had before the friend's order counts. */
  before?: { orderId: number; at: Date },
): Promise<ReferralAttemptReason | null> {
  const phone = digits(order.recipientPhone);
  const [inviter] = await tx
    .select({ phone: customers.phone })
    .from(customers)
    .where(eq(customers.id, inviterId));
  const saved = await tx
    .select({ phone: savedPoints.recipientPhone, pointId: savedPoints.btsPointId })
    .from(savedPoints)
    .where(
      and(
        eq(savedPoints.customerId, inviterId),
        before ? lt(savedPoints.createdAt, before.at) : undefined,
      ),
    );
  const used = await tx
    .select({ phone: orders.recipientPhone })
    .from(orders)
    .where(
      and(eq(orders.customerId, inviterId), before ? lt(orders.id, before.orderId) : undefined),
    );
  if (inviter?.phone && digits(inviter.phone) === phone) return 'same_phone';
  if ([...saved, ...used].some((x) => digits(x.phone) === phone)) return 'same_recipient';
  if (order.pointId !== null && saved.some((x) => x.pointId === order.pointId)) return 'same_point';
  return null;
}

/**
 * Before the order is quoted (TZ §2.5): a friend whose recipient phone is the inviter's, one the
 * inviter saved or used, or whose BTS point is one the inviter saved, is the inviter in disguise.
 * The gift is closed and the attempt logged with its reason; the quote that follows, taken under
 * the same lock, no longer has it, so the shopper sees the price without it and confirms that.
 * Returns the reason, or null when the order may keep the gift.
 */
export async function screenFriendGift(
  tx: DbOrTx,
  friendId: number,
  order: { recipientPhone: string; pointId: number | null },
  now: Date,
): Promise<ReferralAttemptReason | null> {
  const [r] = await tx.select().from(referrals).where(activeNow(friendId, now));
  if (!r) return null;
  const reason = await fraudReason(tx, r.inviterId, order);
  const [inviter] = await tx
    .select({ code: customers.referralCode })
    .from(customers)
    .where(eq(customers.id, r.inviterId));
  if (!reason) return null;
  await tx.update(referrals).set({ giftClosedAt: now }).where(eq(referrals.id, r.id));
  await recordAttempt(tx, {
    inviterId: r.inviterId,
    inviteeId: friendId,
    code: inviter?.code ?? '',
    reason,
  });
  await tx.insert(auditLog).values({
    actorType: 'system',
    actorId: null,
    action: 'referral.gift_refused',
    targetType: 'referral',
    targetId: String(r.id),
    payload: { reason, friendId, inviterId: r.inviterId },
  });
  return reason;
}

// ---- the inviter's reward

const BATCH = 200;

/** The first instant of the Tashkent calendar month `now` is in. */
export function tashkentMonthStart(now: Date): Date {
  const t = utcToTashkent(now);
  return new Date(Date.UTC(t.year, t.month - 1, 1) - TASHKENT_OFFSET_MS);
}

/**
 * The inviter's points (TZ §2.5, the customer's rule of 2026-12-09): the friend's first order that
 * is not cancelled (from the gift's minimum, whatever discount it used, no other promo code, past
 * the protection checks) has been «Доставлен» for `referral.rewardDelayDays` and still is (a return or cancel before that gives nothing, there
 * is nothing to take back), one lot of `referral.rewardPoints`, usable at once and living
 * `club.pointsTtlDays`. At most `referral.monthlyLimit` a calendar month (Tashkent): the next is
 * refused and logged. A repeated or concurrent tick writes nothing twice (a unique lot per order,
 * `reward_lot_id` set once). Returns how many lots it gave.
 */
export async function rewardInviters(tx: DbOrTx, now: Date): Promise<number> {
  const s = await readSettings(tx, [
    'club.enabled',
    'club.pointsTtlDays',
    'referral.enabled',
    'referral.rewardPoints',
    'referral.rewardDelayDays',
    'referral.monthlyLimit',
  ]);
  if (!s['club.enabled'] || !s['referral.enabled'] || s['referral.rewardPoints'] <= 0) return 0;
  const dueBefore = new Date(now.getTime() - s['referral.rewardDelayDays'] * DAY_MS);
  const monthStart = tashkentMonthStart(now);
  // the friend's first order that is not cancelled, whatever discount it used (customer, 2026-12-09)
  const firstOrder = sql`(select o2.id from orders o2 where o2.customer_id = ${referrals.inviteeId} and o2.status <> 'cancelled' order by o2.id limit 1)`;
  const due = await tx
    .select({
      id: referrals.id,
      inviterId: referrals.inviterId,
      inviteeId: referrals.inviteeId,
      orderId: orders.id,
      placedAt: orders.createdAt,
      gifted: sql<boolean>`${referrals.giftUsedByOrderId} = ${orders.id}`,
      otherPromo: sql<boolean>`${orders.discount}->>'type' = 'promo_code'`,
      recipientPhone: orders.recipientPhone,
      pointId: orders.btsPointId,
    })
    .from(referrals)
    .innerJoin(orders, sql`${orders.id} = ${firstOrder}`)
    .where(
      and(
        isNull(referrals.rewardLotId),
        // closed by the check at checkout: the inviter in disguise
        isNull(referrals.giftClosedAt),
        eq(orders.status, 'delivered'),
        gte(orders.itemsSubtotal, referrals.giftMinOrder),
        sql`(select max(e.created_at) from order_events e where e.order_id = ${orders.id} and e.to_status = 'delivered') <= ${dueBefore}`,
        sql`not exists (select 1 from referral_attempts a where a.order_id = ${orders.id} and a.reason in ('other_promo', 'same_phone', 'same_recipient', 'same_point'))`,
        // a month-limit refusal holds only for the month it was logged in: the 1st tries again (ADR 0053)
        sql`not exists (select 1 from referral_attempts a where a.order_id = ${orders.id} and a.reason = 'monthly_limit' and a.created_at >= ${monthStart})`,
      ),
    )
    .orderBy(referrals.id)
    .limit(BATCH);
  let given = 0;
  for (const r of due) {
    // a return may commit between the read and the insert: take the order's row first
    const [live] = await tx
      .select({ status: orders.status })
      .from(orders)
      .where(eq(orders.id, r.orderId))
      .for('update');
    if (live?.status !== 'delivered') continue;
    const [inv] = await tx
      .select({ code: customers.referralCode })
      .from(customers)
      .where(eq(customers.id, r.inviterId));
    // another campaign's promo code (blogger, holiday) wins the order: no bonus, shown with its reason
    const refused: ReferralAttemptReason | null = r.otherPromo
      ? 'other_promo'
      : r.gifted
        ? null // the gift went through the check at checkout
        : await fraudReason(
            tx,
            r.inviterId,
            { recipientPhone: r.recipientPhone, pointId: r.pointId },
            { orderId: r.orderId, at: r.placedAt },
          );
    if (refused) {
      await recordAttempt(tx, {
        inviterId: r.inviterId,
        inviteeId: r.inviteeId,
        code: inv?.code ?? '',
        reason: refused,
        orderId: r.orderId,
      });
      continue;
    }
    const [month] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(pointsLots)
      .where(
        and(
          eq(pointsLots.customerId, r.inviterId),
          eq(pointsLots.kind, 'referral'),
          gte(pointsLots.availableAt, monthStart),
        ),
      );
    if ((month?.n ?? 0) >= s['referral.monthlyLimit']) {
      const [inviter] = await tx
        .select({ code: customers.referralCode })
        .from(customers)
        .where(eq(customers.id, r.inviterId));
      await recordAttempt(tx, {
        inviterId: r.inviterId,
        inviteeId: r.inviteeId,
        code: inviter?.code ?? '',
        reason: 'monthly_limit',
        orderId: r.orderId,
      });
      continue;
    }
    const amount = s['referral.rewardPoints'];
    const [lot] = await tx
      .insert(pointsLots)
      .values({
        customerId: r.inviterId,
        kind: 'referral',
        amount,
        remaining: amount,
        orderId: r.orderId,
        availableAt: now,
        expiresAt: new Date(now.getTime() + s['club.pointsTtlDays'] * DAY_MS),
      })
      .onConflictDoNothing()
      .returning({ id: pointsLots.id });
    if (!lot) continue;
    await tx.insert(pointsEntries).values({
      customerId: r.inviterId,
      kind: 'earn',
      delta: amount,
      lotId: lot.id,
      reason: 'referral',
      actorType: 'system',
    });
    await tx.update(referrals).set({ rewardLotId: lot.id }).where(eq(referrals.id, r.id));
    given += 1;
  }
  return given;
}

// ---- reads for the Profile

export interface ReferralSummary {
  code: string;
  invited: number;
  /** Friends who have ordered and are not yet rewarded. */
  pending: number;
  rewarded: number;
}

export async function referralSummary(tx: DbOrTx, customerId: number): Promise<ReferralSummary> {
  const code = await ensureReferralCode(tx, customerId);
  const [row] = await tx
    .select({
      invited: sql<number>`count(*)::int`,
      rewarded: sql<number>`count(*) filter (where ${referrals.rewardLotId} is not null)::int`,
      pending: sql<number>`count(*) filter (where ${referrals.rewardLotId} is null and ${referrals.giftClosedAt} is null and exists (select 1 from orders o where o.customer_id = ${referrals.inviteeId} and o.status <> 'cancelled'))::int`,
    })
    .from(referrals)
    .where(eq(referrals.inviterId, customerId));
  return {
    code,
    invited: row?.invited ?? 0,
    pending: row?.pending ?? 0,
    rewarded: row?.rewarded ?? 0,
  };
}
