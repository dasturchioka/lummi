import { utcToTashkent } from '@lummi/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { Env } from '../env';
import { ENV } from '../tokens';
import { WorkerRuntime, type SweepContext } from '../worker/runtime';
import { readSettings } from '../settings/settings.service';
import { openPurchaseLots } from './earning';
import { rewardInviters } from './referrals';
import { announceTierMoves } from './tier-messages';
import { expireLots, recalculateTiers } from './tiers';

/**
 * The Club's minute sweep (ADR 0050): opens the points lot of each newly delivered order, writes
 * off the lots that have ended, and once a day, at the owner's hour (default 03:00 Tashkent), recalculates the tiers. Every
 * step is idempotent, so a repeated or concurrent tick writes nothing twice.
 */
@Injectable()
export class PointsAccrual {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(WorkerRuntime) runtime: WorkerRuntime,
  ) {
    runtime.register({ name: 'points-accrual', run: (ctx) => this.run(ctx) });
  }

  async run({ now, withTx, outbox }: SweepContext): Promise<void> {
    await withTx(async (tx) => {
      await openPurchaseLots(tx);
      // the inviters of friends whose gift order has been delivered long enough (ADR 0053)
      await rewardInviters(tx, now);
      await expireLots(tx, now);
      const local = utcToTashkent(now);
      const { 'club.tierHour': tierHour } = await readSettings(tx, ['club.tierHour']);
      // the first minutes of the hour only: a missed tick waits for tomorrow, the tiers are not urgent
      if (local.hour === tierHour && local.minute < 5)
        await announceTierMoves(
          tx,
          outbox,
          await recalculateTiers(tx, now),
          now,
          this.env.MINIAPP_URL,
        );
    });
  }
}
