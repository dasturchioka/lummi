import {
  type FinanceReport,
  type FinanceReportQuery,
  type MarketingMonth,
  type MoneyQuery,
  type MoneyReport,
  type RankingQuery,
  type RankingReport,
} from '@lummi/contracts';
import { customers, sql, type Db } from '@lummi/db';
import type { Language } from '@lummi/i18n';
import { Inject, Injectable } from '@nestjs/common';
import type { Edges } from '../edges';
import { DB, EDGES } from '../tokens';
import { certificatesReport, pointsReport, referralsReport } from './reports-loyalty';
import { financeWorkbook } from './finance-workbook';
import { moneyDays, moneyDebt, moneyFigures, moneyRange, previousRange } from './money';
import { marketingMonth, marketingRanking } from './ranking';
import { rankingWorkbook } from './ranking-workbook';
import { askedRange, isReportRange, roundedAverage } from '../reports/report-range';
import { readSettings } from '../settings/settings.service';

/** The owner's money (ADR 0057): one read-only snapshot for the period, the one before it and the debt. */
@Injectable()
export class FinanceService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
  ) {}

  /** Null when the range is not a real one. */
  async ranking(q: RankingQuery): Promise<RankingReport | null> {
    if (!isReportRange(q)) return null;
    const now = this.edges.clock.now();
    return this.db.transaction((tx) => marketingRanking(tx, q, now), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
  }

  /** The ranking as an Excel file, in the admin's language; 'invalid_range' for a range that is not real. */
  async rankingWorkbook(q: RankingQuery, language: Language): Promise<Buffer | 'invalid_range'> {
    const report = await this.ranking(q);
    return report ? rankingWorkbook(report, language) : 'invalid_range';
  }

  /** The Home «Маркетинг за месяц» row: the current month so far, from the same ranking. */
  marketingMonth(): Promise<MarketingMonth> {
    const now = this.edges.clock.now();
    return this.db.transaction((tx) => marketingMonth(tx, now), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
  }

  /** The «Финансы» report (ADR 0065); null when the asked range is not a report range. */
  async report(q: FinanceReportQuery): Promise<FinanceReport | null> {
    const range = askedRange(q, this.edges.clock.now());
    if (!range) return null;
    return this.db.transaction(
      async (tx) => {
        const now = this.edges.clock.now();
        const money = await moneyDays(tx, range);
        const { 'club.tiers': tiers } = await readSettings(tx, ['club.tiers']);
        const held = await tx
          .select({
            key: customers.clubTier,
            count: sql<number>`count(*)::int`,
          })
          .from(customers)
          .groupBy(customers.clubTier);
        const countOf = (key: string | null) => held.find((h) => h.key === key)?.count ?? 0;
        return {
          from: range.from,
          to: range.to,
          days: money.days,
          totals: money.totals,
          totalCosts: money.totalCosts,
          totalNewCustomerBonuses: money.totalNewCustomerBonuses,
          newCustomerCost: roundedAverage(money.totalNewCustomerBonuses, money.totals.orders.new),
          points: await pointsReport(tx, range, now),
          certificates: await certificatesReport(tx, range, now),
          referrals: await referralsReport(tx, range),
          tiers: [
            ...tiers.map((t) => ({
              key: t.key,
              nameRu: t.nameRu,
              nameUz: t.nameUz,
              count: countOf(t.key),
            })),
            // a customer who has not earned a level yet (null) is the base of the pyramid
            { key: null, nameRu: null, nameUz: null, count: countOf(null) },
          ],
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  /** The «Финансы» report as an Excel file, or null for a range that is no report range. */
  async workbook(q: FinanceReportQuery, language: Language): Promise<Buffer | null> {
    const report = await this.report(q);
    return report ? financeWorkbook(report, language) : null;
  }

  /** Null when a custom range is missing or not a real one. */
  async money(q: MoneyQuery): Promise<MoneyReport | null> {
    const now = this.edges.clock.now();
    const range = moneyRange(q, now);
    if (!range) return null;
    const previous = previousRange(range);
    return this.db.transaction(
      async (tx) => ({
        period: q.period,
        range,
        previousRange: previous,
        current: await moneyFigures(tx, range),
        previous: await moneyFigures(tx, previous),
        debt: await moneyDebt(tx, now),
      }),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
}
