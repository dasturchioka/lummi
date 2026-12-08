import {
  formatLocalDate,
  lastDayOf,
  daysLeft,
  tashkentDay,
  type MyClubDto,
} from '@lummi/contracts';
import {
  and,
  certificates,
  customers,
  desc,
  eq,
  gt,
  isNull,
  orders,
  pointsEntries,
  pointsLots,
  sql,
  type Db,
} from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import type { Edges } from '../edges';
import { readSettings } from '../settings/settings.service';
import { DB, EDGES } from '../tokens';
import { pointsBalances } from './points';
import { downgradeAt } from './club-math';
import { tierSpend } from './tiers';

const DAY_MS = 86_400_000;
/** Points ending within this many days are shown as «скоро сгорят». */
const HISTORY = 20;

/** Profile «LUMMI Club» (TZ Etap 2 §2.4): everything is derived from the ledger rows, nothing cached. */
@Injectable()
export class ClubService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
  ) {}

  async me(customerId: number): Promise<MyClubDto | null> {
    const now = this.edges.clock.now();
    const s = await readSettings(this.db, [
      'club.enabled',
      'club.tiers',
      'club.tierWindowDays',
      'club.pointsMaxPayPercent',
      'club.welcome.minOrder',
      'club.tierWarnDays',
      'club.tierMinHoldDays',
      'club.endingSoonDays',
    ]);
    const [c] = await this.db.select().from(customers).where(eq(customers.id, customerId));
    if (!c) return null;
    const empty: MyClubDto = {
      enabled: false,
      tier: null,
      next: null,
      spent: 0,
      tierWindowDays: s['club.tierWindowDays'],
      downgradeOn: null,
      balance: {
        usable: 0,
        welcome: 0,
        welcomeMinOrder: s['club.welcome.minOrder'],
        pending: 0,
        pendingOn: null,
        endingSoon: null,
      },
      maxPayPercent: s['club.pointsMaxPayPercent'],
      certificate: null,
      history: [],
    };
    if (!s['club.enabled']) return empty;

    const tiers = s['club.tiers'];
    const spent =
      (
        await tierSpend(
          this.db,
          new Date(now.getTime() - s['club.tierWindowDays'] * DAY_MS),
          customerId,
        )
      ).get(customerId) ?? 0;
    const heldIndex = tiers.findIndex((t) => t.key === c.clubTier);
    const held = heldIndex >= 0 ? tiers[heldIndex]! : null;
    const above = tiers[heldIndex + 1] ?? null; // from -1 this is the first tier
    const bal = await pointsBalances(this.db, customerId, now);

    const [pending] = await this.db
      .select({
        amount: sql<number>`coalesce(sum(${pointsLots.remaining}), 0)::int`,
        on: sql<Date | null>`min(${pointsLots.availableAt})`,
      })
      .from(pointsLots)
      .where(
        and(
          eq(pointsLots.customerId, customerId),
          gt(pointsLots.availableAt, now),
          gt(pointsLots.remaining, 0),
        ),
      );
    const [soonest] = await this.db
      .select({ at: pointsLots.expiresAt })
      .from(pointsLots)
      .where(
        and(
          eq(pointsLots.customerId, customerId),
          gt(pointsLots.remaining, 0),
          sql`${pointsLots.availableAt} <= ${now}`,
          gt(pointsLots.expiresAt, now),
        ),
      )
      .orderBy(pointsLots.expiresAt)
      .limit(1);
    let endingSoon: MyClubDto['balance']['endingSoon'] = null;
    if (soonest && soonest.at.getTime() - now.getTime() <= s['club.endingSoonDays'] * DAY_MS) {
      const [sum] = await this.db
        .select({ amount: sql<number>`coalesce(sum(${pointsLots.remaining}), 0)::int` })
        .from(pointsLots)
        .where(
          and(
            eq(pointsLots.customerId, customerId),
            gt(pointsLots.remaining, 0),
            sql`${pointsLots.availableAt} <= ${now}`,
            // the database keeps microseconds, a Date only milliseconds: compare at milliseconds, or the
            // soonest lot itself falls out of its own total
            sql`${pointsLots.expiresAt} > ${now} and date_trunc('milliseconds', ${pointsLots.expiresAt}) <= ${soonest.at}`,
          ),
        );
      // a lot ends at the moment it was given, not at midnight: its last day is the day of the last
      // millisecond it can be spent (15:30 on the 20th → the 20th; midnight of the 18th → the 17th)
      endingSoon = {
        amount: sum?.amount ?? 0,
        lastDay: formatLocalDate(tashkentDay(new Date(soonest.at.getTime() - 1))),
      };
    }

    const [cert] = await this.db
      .select()
      .from(certificates)
      .where(
        and(
          eq(certificates.customerId, customerId),
          isNull(certificates.usedByOrderId),
          isNull(certificates.closedAt),
          gt(certificates.expiresAt, now),
        ),
      );
    const history = await this.db
      .select({
        id: pointsEntries.id,
        kind: pointsEntries.kind,
        reason: pointsEntries.reason,
        delta: pointsEntries.delta,
        orderNumber: orders.number,
        at: pointsEntries.createdAt,
      })
      .from(pointsEntries)
      .leftJoin(orders, eq(orders.id, pointsEntries.orderId))
      .where(eq(pointsEntries.customerId, customerId))
      .orderBy(desc(pointsEntries.id))
      .limit(HISTORY);

    return {
      enabled: true,
      tier: held && {
        key: held.key,
        nameRu: held.nameRu,
        nameUz: held.nameUz,
        percent: held.percent,
      },
      next: above && {
        key: above.key,
        nameRu: above.nameRu,
        nameUz: above.nameUz,
        percent: above.percent,
        minSpend: above.minSpend,
        remaining: Math.max(0, above.minSpend - spent),
      },
      spent,
      tierWindowDays: s['club.tierWindowDays'],
      downgradeOn: c.clubTierDowngradeNoticeAt
        ? formatLocalDate(
            tashkentDay(
              downgradeAt(
                { since: c.clubTierSince, warnedAt: c.clubTierDowngradeNoticeAt },
                { warnDays: s['club.tierWarnDays'], minHoldDays: s['club.tierMinHoldDays'] },
              ),
            ),
          )
        : null,
      balance: {
        usable: bal.regular + bal.welcome,
        welcome: bal.welcome,
        welcomeMinOrder: s['club.welcome.minOrder'],
        pending: pending?.amount ?? 0,
        pendingOn: pending?.on ? formatLocalDate(tashkentDay(new Date(pending.on))) : null,
        endingSoon,
      },
      maxPayPercent: s['club.pointsMaxPayPercent'],
      certificate: cert
        ? {
            amount: cert.amount,
            lastDay: formatLocalDate(lastDayOf(cert.expiresAt)),
            daysLeft: daysLeft(lastDayOf(cert.expiresAt), now),
          }
        : null,
      history: history.map((h) => ({ ...h, at: h.at.toISOString() })),
    };
  }
}
