import {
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
import { marketingRanking } from './ranking';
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
    return this.db.transaction((tx) => marketingRanking(tx, q), {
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
