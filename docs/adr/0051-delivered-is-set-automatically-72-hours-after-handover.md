# «Доставлен» is set automatically 72 hours after the handover to BTS, only for orders handed over after the switch-on

Etap 2 TZ v1.3 2.10: delivery across Uzbekistan takes at most three days, so 72 hours after «Передан в BTS» the system sets «Доставлен» itself. From that status run the points accrual (7 days), the certificate after a set, the referral bonus, the review request and the reorder reminder.

## Decision

A worker sweep (the outbox pattern, ADR 0021) moves an order from `handed_to_bts` to `delivered` once `now - handed_at >= orders.autoDeliveredHours` (72). It writes the same `order_events` row a manager's move writes, with `actor_type = system` and `action` for an automatic delivery, so every follower of the status behaves as for a manual move. Staff can still return the status by hand with a reason in the log when a customer says nothing arrived.

**It only touches orders handed over after the switch-on.** The setting `orders.autoDeliveredFrom` is written once, at the release, to the deploy time. Without it the first sweep would deliver every old order sitting in `handed_to_bts`, and each would earn points, a review request and a referral bonus at the same minute.

## Considered Options

- **Deliver everything older than 72 hours at once.** Rejected: that is the flood above.
- **Poll the BTS API.** Rejected for now: the customer's TZ chose a timer, and BTS tracking is not wired.

## Consequences

- The switch-on date is a setting, so staging and tests can set it freely.
- The sweep is idempotent: a second pass finds nothing to move.
- A late or wrong «Доставлен» has the cost of a manual return; the TZ accepts it.
