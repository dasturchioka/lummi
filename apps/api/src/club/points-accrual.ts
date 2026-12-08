import { utcToTashkent } from '@lummi/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { WorkerRuntime, type SweepContext } from '../worker/runtime';
import { openPurchaseLots } from './earning';
import { announceTierMoves } from './tier-messages';
import { expireLots, recalculateTiers } from './tiers';

/** The hour (Asia/Tashkent) the day's tier recalculation runs; the night is quiet. */
const TIER_HOUR = 3;

/**
 * The Club's minute sweep (ADR 0050): opens the points lot of each newly delivered order, writes
 * off the lots that have ended, and once a day, at 03:00 Tashkent, recalculates the tiers. Every
 * step is idempotent, so a repeated or concurrent tick writes nothing twice.
 */
@Injectable()
export class PointsAccrual {
  constructor(@Inject(WorkerRuntime) runtime: WorkerRuntime) {
    runtime.register({ name: 'points-accrual', run: (ctx) => this.run(ctx) });
  }

  async run({ now, withTx, outbox }: SweepContext): Promise<void> {
    await withTx(async (tx) => {
      await openPurchaseLots(tx);
      await expireLots(tx, now);
      const local = utcToTashkent(now);
      // the first minutes of the hour only: a missed tick waits for tomorrow, the tiers are not urgent
      if (local.hour === TIER_HOUR && local.minute < 5)
        await announceTierMoves(tx, outbox, await recalculateTiers(tx, now), now);
    });
  }
}
