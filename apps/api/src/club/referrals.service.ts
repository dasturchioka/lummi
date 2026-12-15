import {
  formatLocalDate,
  tashkentDay,
  type AdminReferralsDto,
  type MyReferralDto,
} from '@lummi/contracts';
import { referralStartParam } from '@lummi/contracts/constants';
import {
  alias,
  customers,
  desc,
  eq,
  inArray,
  orders,
  pointsLots,
  referralAttempts,
  referrals,
  sql,
  type Db,
} from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import type { Edges } from '../edges';
import { DEV_BOT_LINK, type Env } from '../env';
import { readSettings } from '../settings/settings.service';
import { DB, EDGES, ENV } from '../tokens';
import { friendGiftEntitlements, openReferral, referralSummary } from './referrals';

const nameOf = (first: string | null, last: string | null) =>
  [first, last].filter(Boolean).join(' ');

/** The referral «Подари другу» (ADR 0053): the Profile's link, the friend's open, the admin's list. */
@Injectable()
export class ReferralsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** `https://t.me/<bot>?startapp=r_<code>`. */
  linkOf(code: string): string {
    const base = (this.env.BOT_LINK ?? DEV_BOT_LINK).replace(/\/$/, '');
    return `${base}?startapp=${referralStartParam(code)}`;
  }

  async me(customerId: number): Promise<MyReferralDto> {
    return this.db.transaction(async (tx) => {
      const s = await readSettings(tx, [
        'referral.enabled',
        'referral.giftAmount',
        'referral.giftMinOrder',
        'referral.rewardPoints',
        'referral.rewardDelayDays',
      ]);
      const sum = await referralSummary(tx, customerId);
      const [gift] = s['referral.enabled']
        ? await friendGiftEntitlements(tx, customerId, this.edges.clock.now())
        : [];
      return {
        enabled: s['referral.enabled'],
        code: sum.code,
        link: this.linkOf(sum.code),
        giftAmount: s['referral.giftAmount'],
        giftMinOrder: s['referral.giftMinOrder'],
        rewardPoints: s['referral.rewardPoints'],
        rewardDelayDays: s['referral.rewardDelayDays'],
        invited: sum.invited,
        pending: sum.pending,
        rewarded: sum.rewarded,
        friendGift: gift
          ? {
              amount: gift.amount,
              minOrder: gift.minOrder,
              lastDay: formatLocalDate(tashkentDay(gift.expiresAt)),
            }
          : null,
      };
    });
  }

  async open(customerId: number, code: string): Promise<{ linked: boolean }> {
    const out = await this.db.transaction((tx) =>
      openReferral(tx, customerId, code, this.edges.clock.now()),
    );
    return { linked: out.linked };
  }

  async list(limit: number, offset: number): Promise<AdminReferralsDto> {
    const inviter = alias(customers, 'inviter');
    const invitee = alias(customers, 'invitee');
    const now = this.edges.clock.now();
    const [refCount] = await this.db.select({ n: sql<number>`count(*)::int` }).from(referrals);
    const rows = await this.db
      .select({
        id: referrals.id,
        inviterId: inviter.id,
        inviterFirst: inviter.firstName,
        inviterLast: inviter.lastName,
        inviteeId: invitee.id,
        inviteeFirst: invitee.firstName,
        inviteeLast: invitee.lastName,
        openedAt: referrals.openedAt,
        giftAmount: referrals.giftAmount,
        giftExpiresAt: referrals.giftExpiresAt,
        // the friend's first order that is not cancelled, with or without the gift
        orderNumber: sql<
          number | null
        >`(select o2.number from orders o2 where o2.customer_id = ${referrals.inviteeId} and o2.status <> 'cancelled' order by o2.id limit 1)`,
        usedBy: referrals.giftUsedByOrderId,
        closedAt: referrals.giftClosedAt,
        rewardLotId: referrals.rewardLotId,
        rewardPoints: pointsLots.amount,
      })
      .from(referrals)
      .innerJoin(inviter, eq(inviter.id, referrals.inviterId))
      .innerJoin(invitee, eq(invitee.id, referrals.inviteeId))
      .leftJoin(pointsLots, eq(pointsLots.id, referrals.rewardLotId))
      .orderBy(desc(referrals.id))
      .limit(limit)
      .offset(offset);

    const [attCount] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(referralAttempts);
    const att = await this.db
      .select({
        id: referralAttempts.id,
        inviterId: referralAttempts.inviterId,
        inviteeId: referralAttempts.inviteeId,
        code: referralAttempts.code,
        reason: referralAttempts.reason,
        orderNumber: orders.number,
        createdAt: referralAttempts.createdAt,
      })
      .from(referralAttempts)
      .leftJoin(orders, eq(orders.id, referralAttempts.orderId))
      .orderBy(desc(referralAttempts.id))
      .limit(limit)
      .offset(offset);
    const ids = [
      ...new Set(
        att.flatMap((a) => [a.inviterId, a.inviteeId]).filter((x): x is number => x !== null),
      ),
    ];
    const people = ids.length
      ? await this.db
          .select({ id: customers.id, first: customers.firstName, last: customers.lastName })
          .from(customers)
          .where(inArray(customers.id, ids))
      : [];
    const name = new Map(people.map((p) => [p.id, nameOf(p.first, p.last)]));
    const person = (id: number) => ({ id, name: name.get(id) ?? '' });

    return {
      referrals: {
        total: refCount?.n ?? 0,
        items: rows.map((r) => ({
          id: r.id,
          inviter: { id: r.inviterId, name: nameOf(r.inviterFirst, r.inviterLast) },
          invitee: { id: r.inviteeId, name: nameOf(r.inviteeFirst, r.inviteeLast) },
          openedAt: r.openedAt.toISOString(),
          giftAmount: r.giftAmount,
          giftExpiresAt: r.giftExpiresAt.toISOString(),
          orderNumber: r.orderNumber ?? null,
          status: r.rewardLotId
            ? ('rewarded' as const)
            : r.orderNumber !== null || r.usedBy !== null
              ? ('used' as const)
              : r.closedAt
                ? ('closed' as const)
                : r.giftExpiresAt <= now
                  ? ('expired' as const)
                  : ('waiting' as const),
          rewardPoints: r.rewardLotId ? r.rewardPoints : null,
        })),
      },
      attempts: {
        total: attCount?.n ?? 0,
        items: att.map((a) => ({
          id: a.id,
          inviter: a.inviterId === null ? null : person(a.inviterId),
          invitee: person(a.inviteeId),
          code: a.code,
          reason: a.reason,
          orderNumber: a.orderNumber ?? null,
          createdAt: a.createdAt.toISOString(),
        })),
      },
    };
  }
}
