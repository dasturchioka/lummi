import { Inject, Injectable } from '@nestjs/common';
import { WorkerRuntime, type SweepContext } from '../worker/runtime';
import { openPurchaseLots } from './earning';

/** Opens the points lot of each newly delivered order (ADR 0050); see `openPurchaseLots`. */
@Injectable()
export class PointsAccrual {
  constructor(@Inject(WorkerRuntime) runtime: WorkerRuntime) {
    runtime.register({ name: 'points-accrual', run: (ctx) => this.run(ctx) });
  }

  async run({ withTx }: SweepContext): Promise<void> {
    await withTx((tx) => openPurchaseLots(tx));
  }
}
