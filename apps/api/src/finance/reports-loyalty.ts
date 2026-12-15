import {
  tashkentDayStart,
  type CertificatesReport,
  type LoyaltyOrders,
  type PointsReport,
  type ReferralInviterRow,
  type ReferralsReport,
} from '@lummi/contracts';
import {
  and,
  certificates,
  customers,
  eq,
  gte,
  inArray,
  lt,
  notInArray,
  orderEvents,
  orders,
  pointsEntries,
  pointsLots,
  referralAttempts,
  referrals,
  refunds,
  sql,
  type DbOrTx,
  type SQL,
} from '@lummi/db';
import type { TashkentRange } from '../reports/report-range';

/**
 * The owner's loyalty reports (TZ Etap 2 v1.3 §2.12 Б, ADR 0061): «Баллы», «Сертификаты»,
 * «Рефералы». They read the ledgers ADR 0050 and 0053 keep, in the style of `money.ts`: a range
 * of Tashkent days, integer so'm, one read-only snapshot, null where there is nothing to divide by.
 *
 * Orders are counted as in the Home «Деньги» block (ADR 0057): paid on a day of the range (the
 * first `confirm_payment`) and not cancelled or returned now; revenue is items less the order's
 * one discount less refunds, profit is the frozen snapshot's.
 *
 * `now` (default: the clock) caps «the end of the period»: a range that ends today reports the
 * balance, the burnt points and the burnt certificates as of this moment, never of a future hour.
 */

const iso = (d: Date) => sql`${d.toISOString()}::timestamptz`;

interface Bounds {
  start: Date;
  end: Date;
}
const boundsOf = (range: TashkentRange): Bounds => ({
  start: tashkentDayStart(range.from),
  end: tashkentDayStart(range.to, 1),
});

// ---- orders paid in the range

interface PaidOrder {
  id: number;
  customerId: number;
  items: number;
  discountAmount: number;
  discountType: string | null;
  snapshot: (typeof orders.$inferSelect)['costs'];
  refunded: number;
}

/** Orders first paid in [start, end) that are not cancelled or returned now, `extra` further narrowing. */
async function paidOrders(db: DbOrTx, b: Bounds, extra?: SQL): Promise<PaidOrder[]> {
  const paid = db
    .select({
      orderId: orderEvents.orderId,
      at: sql<Date>`min(${orderEvents.createdAt})`.as('at'),
    })
    .from(orderEvents)
    .where(eq(orderEvents.action, 'confirm_payment'))
    .groupBy(orderEvents.orderId)
    .as('paid');
  const rows = await db
    .select({
      id: orders.id,
      customerId: orders.customerId,
      items: orders.itemsSubtotal,
      discountAmount: orders.discountAmount,
      discountType: sql<string | null>`${orders.discount}->>'type'`,
      snapshot: orders.costs,
    })
    .from(orders)
    .innerJoin(paid, eq(paid.orderId, orders.id))
    .where(
      and(
        sql`${paid.at} >= ${iso(b.start)}`,
        sql`${paid.at} < ${iso(b.end)}`,
        notInArray(orders.status, ['cancelled', 'returned']),
        extra,
      ),
    );
  const refunded = new Map<number, number>();
  if (rows.length > 0) {
    const sums = await db
      .select({ orderId: refunds.orderId, amount: sql<number>`sum(${refunds.amount})::int` })
      .from(refunds)
      .where(
        inArray(
          refunds.orderId,
          rows.map((r) => r.id),
        ),
      )
      .groupBy(refunds.orderId);
    for (const s of sums) refunded.set(s.orderId, s.amount);
  }
  return rows.map((r) => ({ ...r, refunded: refunded.get(r.id) ?? 0 }));
}

const revenueOf = (o: PaidOrder) => o.items - o.discountAmount - o.refunded;

function summarize(rows: PaidOrder[]): LoyaltyOrders {
  let revenue = 0;
  let profit = 0;
  let costedRevenue = 0;
  let uncosted = 0;
  for (const o of rows) {
    revenue += revenueOf(o);
    const p = o.snapshot?.profit ?? null;
    if (p) {
      profit += p.profit;
      costedRevenue += p.revenue;
    } else uncosted += 1;
  }
  return {
    count: rows.length,
    revenue,
    profit,
    margin: costedRevenue > 0 ? profit / costedRevenue : null,
    uncosted,
  };
}

/** The end of the period as an instant: the day after `to`, but never later than `now`. */
const endInstant = (end: Date, now: Date) => (now.getTime() < end.getTime() ? now : end);

// ---- «Баллы»

export async function pointsReport(
  db: DbOrTx,
  range: TashkentRange,
  now: Date = new Date(),
): Promise<PointsReport> {
  const b = boundsOf(range);
  const to = endInstant(b.end, now);

  // the journal of the period, by kind, by what the lot was, by the sign of the move
  const moves = await db
    .select({
      kind: pointsEntries.kind,
      lotKind: pointsLots.kind,
      positive: sql<boolean>`${pointsEntries.delta} > 0`,
      sum: sql<number>`sum(${pointsEntries.delta})::int`,
    })
    .from(pointsEntries)
    .leftJoin(pointsLots, eq(pointsLots.id, pointsEntries.lotId))
    .where(and(gte(pointsEntries.createdAt, b.start), lt(pointsEntries.createdAt, b.end)))
    .groupBy(pointsEntries.kind, pointsLots.kind, sql`${pointsEntries.delta} > 0`);

  const earned = { cashback: 0, review: 0, referral: 0, welcome: 0, manual: 0, total: 0 };
  let spent = 0;
  let returned = 0;
  let clawedBack = 0;
  let manualTaken = 0;
  for (const m of moves) {
    if (m.kind === 'earn') {
      const reason =
        m.lotKind === 'purchase'
          ? 'cashback'
          : (m.lotKind as 'review' | 'referral' | 'welcome' | 'manual' | null);
      if (reason) earned[reason] += m.sum;
    } else if (m.kind === 'adjust') {
      if (m.positive) earned.manual += m.sum;
      else manualTaken += -m.sum;
    } else if (m.kind === 'spend') spent += -m.sum;
    else if (m.kind === 'release') returned += m.sum;
    else if (m.kind === 'clawback') clawedBack += -m.sum;
  }
  earned.total = earned.cashback + earned.review + earned.referral + earned.welcome + earned.manual;

  // what was left of a lot at its last day burns then, whenever the sweep writes the `expire` row
  const [burn] = await db
    .select({
      v: sql<number>`coalesce((
      select sum(r.rem) from (
        select (
          select coalesce(sum(e.delta), 0) from points_entries e
          where e.lot_id = l.id and e.kind <> 'expire' and e.created_at <= l.expires_at
        ) as rem
        from points_lots l
        where l.expires_at >= ${iso(b.start)} and l.expires_at < ${iso(to)}
      ) r where r.rem > 0
    ), 0)::int`,
    })
    .from(sql`(select 1) as one`);

  // the balance at the end: every lot as the journal left it then, arrived and not yet burnt
  const [end] = await db
    .select({
      balance: sql<number>`coalesce((
      select sum(r.rem) from (
        select (
          select coalesce(sum(e.delta), 0) from points_entries e
          where e.lot_id = l.id and e.created_at < ${iso(to)}
        ) as rem
        from points_lots l
        where l.available_at <= ${iso(to)} and l.expires_at > ${iso(to)}
      ) r
    ), 0)::int`,
      coming: sql<number>`coalesce((
      select sum(r.rem) from (
        select (
          select coalesce(sum(e.delta), 0) from points_entries e
          where e.lot_id = l.id and e.created_at < ${iso(to)}
        ) as rem
        from points_lots l
        where l.available_at > ${iso(to)} and l.expires_at > ${iso(to)}
      ) r
    ), 0)::int`,
    })
    .from(sql`(select 1) as one`);

  return {
    range,
    earned,
    spent,
    returned,
    burnt: burn?.v ?? 0,
    clawedBack,
    manualTaken,
    balanceAtEnd: end?.balance ?? 0,
    comingAtEnd: end?.coming ?? 0,
  };
}

// ---- «Сертификаты»

/** An order that holds the certificate and is still on: not cancelled, not returned. */
const heldByLiveOrder = sql`exists (
  select 1 from orders o
  where o.id = certificates.used_by_order_id and o.status not in ('cancelled', 'returned')
)`;

export async function certificatesReport(
  db: DbOrTx,
  range: TashkentRange,
  now: Date = new Date(),
): Promise<CertificatesReport> {
  const b = boundsOf(range);
  const to = endInstant(b.end, now);

  const [issuedRow] = await db
    .select({
      miniapp: sql<number>`count(*) filter (where source = 'discovery_order')::int`,
      uzum: sql<number>`count(*) filter (where source = 'uzum_code')::int`,
      holders: sql<number>`count(*)::int`,
      bought: sql<number>`count(*) filter (where exists (
      select 1 from orders o
      where o.id = certificates.used_by_order_id and o.status not in ('cancelled', 'returned')
        and exists (select 1 from order_events e where e.order_id = o.id and e.action = 'confirm_payment')
    ))::int`,
    })
    .from(certificates)
    .where(sql`issued_at >= ${iso(b.start)} and issued_at < ${iso(b.end)} and closed_at is null`);

  const withCertificate = await paidOrders(db, b, sql`${orders.discount}->>'type' = 'certificate'`);

  const [burnt] = await db
    .select({
      count: sql<number>`count(*)::int`,
      amount: sql<number>`coalesce(sum(amount), 0)::int`,
    })
    .from(certificates)
    .where(
      sql`expires_at >= ${iso(b.start)} and expires_at < ${iso(to)} and closed_at is null and not ${heldByLiveOrder}`,
    );

  const [active] = await db
    .select({
      count: sql<number>`count(*)::int`,
      amount: sql<number>`coalesce(sum(amount), 0)::int`,
    })
    .from(certificates)
    .where(
      sql`issued_at <= ${iso(now)} and expires_at > ${iso(now)} and closed_at is null and not ${heldByLiveOrder}`,
    );

  const holders = issuedRow?.holders ?? 0;
  const boughtBottle = issuedRow?.bought ?? 0;
  const miniapp = issuedRow?.miniapp ?? 0;
  const uzum = issuedRow?.uzum ?? 0;
  return {
    range,
    issued: { total: miniapp + uzum, miniapp, uzum },
    used: {
      count: withCertificate.length,
      amount: withCertificate.reduce((sum, o) => sum + o.discountAmount, 0),
    },
    burnt: { count: burnt?.count ?? 0, amount: burnt?.amount ?? 0 },
    active: { count: active?.count ?? 0, amount: active?.amount ?? 0 },
    setToBottle: { holders, boughtBottle, share: holders > 0 ? boughtBottle / holders : null },
    orders: summarize(withCertificate),
  };
}

// ---- «Рефералы»

/** The refusals that happen when the link is opened (the others carry an order). */
const OPEN_REFUSALS = [
  'unknown_code',
  'self',
  'has_orders',
  'already_invited',
  'disabled',
] as const;

export async function referralsReport(db: DbOrTx, range: TashkentRange): Promise<ReferralsReport> {
  const b = boundsOf(range);

  // opens: linked friends, and refused opens of a known or unknown code; a customer counts once
  const linkedRows = await db
    .select({ inviterId: referrals.inviterId, inviteeId: referrals.inviteeId })
    .from(referrals)
    .where(and(gte(referrals.openedAt, b.start), lt(referrals.openedAt, b.end)));
  const refusedRows = await db
    .select({ inviterId: referralAttempts.inviterId, inviteeId: referralAttempts.inviteeId })
    .from(referralAttempts)
    .where(
      and(
        gte(referralAttempts.createdAt, b.start),
        lt(referralAttempts.createdAt, b.end),
        sql`${referralAttempts.orderId} is null`,
        inArray(referralAttempts.reason, [...OPEN_REFUSALS]),
      ),
    );
  const opened = new Set<number>();
  for (const r of [...linkedRows, ...refusedRows]) opened.add(r.inviteeId);
  const linkedSet = new Set(linkedRows.map((r) => r.inviteeId));
  const opensOf = new Map<number, Set<number>>();
  for (const r of [...linkedRows, ...refusedRows]) {
    if (r.inviterId === null) continue;
    const set = opensOf.get(r.inviterId) ?? new Set<number>();
    set.add(r.inviteeId);
    opensOf.set(r.inviterId, set);
  }

  // every order of an invited customer paid in the period
  const invitedOrders = await paidOrders(
    db,
    b,
    sql`${orders.customerId} in (select invitee_id from referrals)`,
  );
  const inviterOf = new Map<number, number>();
  const firstOrderOf = new Map<number, number>();
  const friendIds = [...new Set(invitedOrders.map((o) => o.customerId))];
  if (friendIds.length > 0) {
    const links = await db
      .select({ inviterId: referrals.inviterId, inviteeId: referrals.inviteeId })
      .from(referrals)
      .where(inArray(referrals.inviteeId, friendIds));
    for (const l of links) inviterOf.set(l.inviteeId, l.inviterId);
    // the friend's first order is their first one that was not cancelled; a returned one is dropped above
    const firsts = await db
      .select({ customerId: orders.customerId, id: sql<number>`min(${orders.id})::int` })
      .from(orders)
      .where(and(inArray(orders.customerId, friendIds), sql`${orders.status} <> 'cancelled'`))
      .groupBy(orders.customerId);
    for (const f of firsts) firstOrderOf.set(f.customerId, f.id);
  }

  const friendsFirst = invitedOrders.filter((o) => firstOrderOf.get(o.customerId) === o.id);
  const gifts = invitedOrders.filter((o) => o.discountType === 'friend_gift');

  const lots = await db
    .select({ customerId: pointsLots.customerId, amount: pointsLots.amount })
    .from(pointsLots)
    .where(
      and(
        eq(pointsLots.kind, 'referral'),
        gte(pointsLots.createdAt, b.start),
        lt(pointsLots.createdAt, b.end),
      ),
    );

  // per inviter
  const rows = new Map<number, Omit<ReferralInviterRow, 'name' | 'username'>>();
  const row = (inviterId: number) => {
    let r = rows.get(inviterId);
    if (!r) {
      r = { inviterId, opens: 0, friends: 0, pointsGiven: 0, revenue: 0, profit: 0 };
      rows.set(inviterId, r);
    }
    return r;
  };
  for (const [inviterId, set] of opensOf) row(inviterId).opens = set.size;
  for (const o of invitedOrders) {
    const inviterId = inviterOf.get(o.customerId);
    if (inviterId === undefined) continue;
    const r = row(inviterId);
    r.revenue += revenueOf(o);
    r.profit += o.snapshot?.profit?.profit ?? 0;
  }
  for (const o of friendsFirst) {
    const inviterId = inviterOf.get(o.customerId);
    if (inviterId !== undefined) row(inviterId).friends += 1;
  }
  for (const l of lots) row(l.customerId).pointsGiven += l.amount;

  const top = [...rows.values()]
    .filter((r) => r.friends > 0 || r.opens > 0 || r.pointsGiven > 0)
    .sort(
      (a, c) =>
        c.friends - a.friends ||
        c.pointsGiven - a.pointsGiven ||
        c.revenue - a.revenue ||
        a.inviterId - c.inviterId,
    )
    .slice(0, 10);
  const people =
    top.length > 0
      ? await db
          .select({
            id: customers.id,
            firstName: customers.firstName,
            lastName: customers.lastName,
            username: customers.username,
          })
          .from(customers)
          .where(
            inArray(
              customers.id,
              top.map((r) => r.inviterId),
            ),
          )
      : [];
  const person = new Map(people.map((p) => [p.id, p]));

  return {
    range,
    opens: { total: opened.size, linked: linkedSet.size },
    friendsWithFirstOrder: friendsFirst.length,
    givenToFriends: {
      count: gifts.length,
      amount: gifts.reduce((sum, o) => sum + o.discountAmount, 0),
    },
    pointsToInviters: { count: lots.length, amount: lots.reduce((sum, l) => sum + l.amount, 0) },
    invited: summarize(invitedOrders),
    topInviters: top.map((r) => {
      const p = person.get(r.inviterId);
      return {
        ...r,
        name: p ? [p.firstName, p.lastName].filter(Boolean).join(' ') : '',
        username: p?.username ?? null,
      };
    }),
  };
}
