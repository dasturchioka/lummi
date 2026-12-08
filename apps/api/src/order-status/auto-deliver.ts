import { and, asc, eq, gte, lte, orderEvents, orders, settings, sql } from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import { readSettings } from '../settings/settings.service';
import { forEachSettled } from '../util/for-each-settled';
import { WorkerRuntime, type SweepContext } from '../worker/runtime';
import { OrderStatusService } from './order-status.service';

/** How many parcels one tick delivers at most; the next tick takes the rest. */
const DELIVER_BATCH = 200;

/**
 * «Доставлен» by itself (TZ Etap 2 §2.10, ADR 0049). `orders.autoDeliverHours` after the handover
 * to BTS an order still «Передан в BTS» is delivered by the system through `transition()`, so the
 * points, the review request, the certificate and the upgrade rights all start from it as they do
 * from a manager's click. The marker is the status itself: a delivered order is no longer selected.
 *
 * Off until the owner turns `orders.autoDeliver` on, and then only for the orders handed to BTS
 * at or after that moment (the setting row's `updated_at`): the parcels already on the road never
 * get delivered, rated and paid in points all at once. Turning it off and on again moves the
 * moment forward.
 */
@Injectable()
export class AutoDeliver {
  constructor(
    @Inject(OrderStatusService) private readonly status: OrderStatusService,
    @Inject(WorkerRuntime) runtime: WorkerRuntime,
  ) {
    runtime.register({ name: 'auto-deliver', run: (ctx) => this.run(ctx) });
  }

  async run({ now, db, withTx }: SweepContext): Promise<void> {
    const { 'orders.autoDeliver': on, 'orders.autoDeliverHours': hours } = await readSettings(db, [
      'orders.autoDeliver',
      'orders.autoDeliverHours',
    ]);
    if (!on) return;
    const [row] = await db
      .select({ at: settings.updatedAt })
      .from(settings)
      .where(eq(settings.key, 'orders.autoDeliver'));
    // a value that is on but has no row cannot happen (the default is off); stay quiet if it did
    if (!row) return;
    const dueBefore = new Date(now.getTime() - hours * 3_600_000);

    const due = await db
      .select({ id: orders.id })
      .from(orders)
      // the LATEST handover only: an order sent back to BTS later restarts its own 72 hours
      .innerJoin(
        orderEvents,
        and(
          eq(orderEvents.orderId, orders.id),
          eq(orderEvents.toStatus, 'handed_to_bts'),
          sql`${orderEvents.id} = (select max(e.id) from order_events e where e.order_id = ${orders.id} and e.to_status = 'handed_to_bts')`,
        ),
      )
      .where(
        and(
          eq(orders.status, 'handed_to_bts'),
          gte(orderEvents.createdAt, row.at),
          lte(orderEvents.createdAt, dueBefore),
        ),
      )
      .orderBy(asc(orderEvents.createdAt), asc(orders.id))
      .limit(DELIVER_BATCH);

    // one order that fails does not hold up the others; the sweep still reports the failure
    await forEachSettled(due, ({ id }) =>
      withTx(async (tx) => {
        // Re-read under the lock: a manager may have delivered or cancelled it since the select.
        const [still] = await tx
          .select({ id: orders.id })
          .from(orders)
          .where(and(eq(orders.id, id), eq(orders.status, 'handed_to_bts')))
          .for('update');
        if (!still) return;
        await this.status.transitionIn(
          tx,
          id,
          'deliver',
          { type: 'system' },
          'handed_to_bts',
          undefined,
        );
      }),
    );
  }
}
