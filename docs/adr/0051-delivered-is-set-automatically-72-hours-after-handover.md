# The system marks a parcel «Доставлен» 72 hours after the handover to BTS

The customer's Etap 2 TZ v1.3 (2026-12-03, §2.10): delivery across Uzbekistan takes at most 3 days, so 72 hours (a setting) after «Передан в BTS» the system sets «Доставлен» itself. Everything that waits for delivery starts from it: the points (7 days later), the certificate after a Discovery set, the referral bonus, the review request, the «пора пополнить?» reminder, and the upgrade rights that a delivered set opens today.

**The rule.** A sweep (`AutoDeliver`, the worker, every minute, ADR 0021) selects the orders still «Передан в BTS» whose handover event is at least `orders.autoDeliverHours` old (default 72) and moves each through `transition()` as the `system` actor, with its own transaction and a re-read under the lock, like the reserve-expiry sweep. It is the same `deliver` move a manager makes, so the audit row, the status history, the customer's message, on hand and the upgrade rights are exactly those of a manager's click; the only change in the table is that `deliver` now lists `system` among its actors. The marker is the status: a delivered order is no longer selected, so a second tick does nothing.

**Off by default, and never backwards.** `orders.autoDeliver` is a switch, off until the owner turns it on. It delivers only the orders handed to BTS **at or after the moment the switch went on** (the `updated_at` of that setting's row), so the parcels already on the road when it starts are not delivered, rated and paid in points all at once (TZ §2.4, §2.8: nothing must fire across the old base at launch). Turning it off and on again moves that moment forward. No migration: the setting row is the record.

**What it does not do yet.** The TZ says that when a customer writes that a parcel did not arrive, a manager returns the status by hand with a reason in the journal. There is no «Доставлен» → «Передан в BTS» move today (`return` is a whole delivered order coming back, ADR 0006), and what delivery already opened (rights, and later points and a certificate) would have to be closed again. That move ships with the points ledger, because it has to take the points back; until then a mistaken auto-delivery is handled like a mistaken manual one, with `return` or a refund.

## Considered Options

- **A time column on the order (`auto_deliver_at`) set at handover.** Rejected: it needs a migration and a backfill, and a parcel handed over before the switch would need a rule anyway. The handover event already has the time.
- **A new `auto_deliver` action next to `deliver`.** Rejected: two moves into one status means two sets of effects to keep equal; the actor already says who did it.
- **A cut-off date as a setting.** Rejected: no date setting type exists, and «the moment the owner turned it on» is what the owner means.
- **Switch on for everyone at deploy.** Rejected: the old parcels would all become delivered in one tick.
