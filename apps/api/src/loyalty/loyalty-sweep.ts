import { Inject, Injectable } from '@nestjs/common';
import { WorkerRuntime, type SweepContext } from '../worker/runtime';
import { accrueDue, expireDue } from './ledger';

/**
 * The points sweep (ADR 0021, 0049), every worker tick: points whose wait is over become
 * spendable, lots past their day burn. Both statements stamp what they touch, so a second run or
 * a second worker does nothing twice.
 */
@Injectable()
export class LoyaltySweep {
  constructor(@Inject(WorkerRuntime) runtime: WorkerRuntime) {
    runtime.register({ name: 'loyalty', run: (ctx) => this.run(ctx) });
  }

  async run({ now, withTx }: SweepContext): Promise<void> {
    await withTx(async (tx) => {
      await accrueDue(tx, now);
      await expireDue(tx, now);
    });
  }
}
