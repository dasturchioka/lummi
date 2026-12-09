import {
  type MarketingMonth,
  type MoneyQuery,
  type MoneyReport,
  type RankingQuery,
  type RankingReport,
} from '@lummi/contracts';
import { type Db } from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import type { Edges } from '../edges';
import { DB, EDGES } from '../tokens';
import { moneyDebt, moneyFigures, moneyRange, previousRange } from './money';
import { marketingMonth, marketingRanking } from './ranking';
import { rankingWorkbook } from './ranking-workbook';
import type { Language } from '@lummi/i18n';
import { isReportRange } from '../reports/report-range';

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
