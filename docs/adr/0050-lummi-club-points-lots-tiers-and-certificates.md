# LUMMI Club: points are lots with a journal, tiers are derived, a certificate is a row

The customer's Etap 2 TZ v1.3 (2026-12-03, §2.3, §2.4, §3) replaces the percent «right to upgrade» and the 3 % cashback with a club: points (1 point = 1 so'm) at 5 / 7 / 10 % by tier, a fixed 50 000 so'm certificate after a Discovery set, welcome and review points. Money is at stake (points are a debt of the shop, TZ §2.12), so the ledger follows ADR 0005's rule: state is derived from rows that are never rewritten, and every change is a row with its actor.

## Points: lots and a journal

- **`points_lots`**: one row per earning (a purchase, the welcome gift, a review, later a referral or a manual add). It holds `amount`, `remaining`, `available_at` (a purchase's points arrive 7 days after «Доставлен», TZ §2.4; until then they are «скоро придут»), `expires_at` (120 days, welcome 60, counted from `available_at`, so a lot can never expire before it arrives), its `kind` and the order or review it came from. `remaining` only goes down, between 0 and `amount` (check).
- **`points_entries`**: the append-only journal, one row per move: `earn`, `spend` (an order paid with points), `release` (the order was cancelled or returned: the spent points go back), `expire`, `clawback` (points already spent are taken from a refund, never into a negative balance, TZ §2.4), `adjust` (a manual add or take with a reason). Each row has `delta`, the lot it touched, the order, the actor (`actor_type`, `actor_id`) and the reason.
- **Balance** = the sum of `remaining` of the customer's lots with `available_at <= now < expires_at`. Spending takes from the lot that expires first (then the oldest), in the order's transaction, under a `FOR UPDATE` on the customer's lots, so two orders cannot spend the same point. A cancel returns the same lots' amounts it took (each `spend` entry names its lot); a lot that has expired by then is not revived (the entry is written, `remaining` is left at 0).
- **No balance column.** A cached balance would be a second truth. The profile and the checkout read the sum (a handful of rows per customer, indexed by customer and `expires_at`).

## Tiers: derived, with one stored mark

The tier follows the customer's purchases of the last 365 days (goods after discounts, no delivery, no returns): from `club.tiers` (name RU/UZ, threshold, percent, birthday gift; the owner edits names and numbers, TZ §2.4, §3). The keys are fixed (`club`, `gold`, `signature`) because a customer holds a tier by its key; the owner renames a tier through its names. It is computed, never trusted from the client, and recomputed once a day by a sweep. A rise is applied at once with a message; a fall at most once a month with a 14-day warning (TZ §2.4), so `customers` gets three nullable columns: `club_tier` (the key now held), `club_tier_since`, `club_tier_downgrade_notice_at`. The percent an order earns is the percent of the tier held **when the order was placed**, frozen on the order's lot (`points_lots.percent`).

## Certificates

**`certificates`**: one row per customer's certificate (`UNIQUE(customer_id)`: «один раз на клиента»), with `amount` and `expires_at` fixed at issue (counted in Tashkent days like an upgrade right's term: issued on day D, it works through the whole of day D + 30 and ends at 00:00 the day after), `source` (`discovery_order` or `uzum_code`), the source order, `used_by_order_id` (the order that holds it), `closed_at` and the two reminder markers (7 and 1 day). Its state is derived like an upgrade right's (ADR 0005): active while no order holds it, it is not closed and it has not expired; a cancel or a return of the order that holds it clears the link within validity; a returned source order closes it. It replaces the percent upgrade right of a Discovery set; existing upgrade rights keep running to their end (backward compatible for one release).

The Uzum card's code lives in **`certificate_codes`** (`code`, `amount`, `valid_days`, `activation_limit`, `activations`, `active`), editable by the owner for a new batch of cards (TZ §2.3). Entering it in the bot creates the certificate in the same transaction that counts the activation, and only for a customer with no order in the Mini App. It is a table of its own, not a stage-1 promo code: a promo code discounts an order, this one hands out a certificate.

## Switch and launch moment

Nothing of this reaches the old base at launch (TZ §2.4, §2.8). `club.enabled` (off by default) is the switch, and **the `updated_at` of its row is the launch moment**, as for `orders.autoDeliver` (ADR 0049): welcome points go only to customers registered after it, points accrue only for orders delivered after it. No order or customer is back-filled.

## Rule values are settings

`club.*` holds every number: tiers, the 7-day delay, the 120 / 60-day lifetimes, the 30 % ceiling, the 5 000 welcome points and their 150 000 minimum order, the review bonuses, the certificate's amount and days. The tiers are one array setting; the rest are plain numbers. The admin «Loyalty» screen and the manual add / take come with the ledger (TZ §4); every one of them writes `points_entries` and the audit log with the author and the reason.

## Consequences

- One migration (0056), all new tables and nullable or defaulted columns: a deploy and a rollback of the code are both safe (nothing reads them yet).
- The one-discount rule (certificate, friend's gift, birthday gift, promo or points) is its own decision, ADR 0051, and rewrites `pricing/quote.ts`; the tables here only give it something to read.

## Considered Options

- **One signed ledger, balance = the sum.** Rejected: expiry per lot then needs a second computation that replays spends against earnings (FIFO) on every read.
- **A cached `balance` column.** Rejected: a second truth for a debt; a missed update is a real loss.
- **A tier table and a tier row per customer.** Rejected: three tiers set in one place are a setting; the only state worth storing is the held tier and its dates.
- **The Uzum code as a promo code.** Rejected: see Certificates; the TZ's hint (§2.3) was a shortcut for the promo infrastructure, which does not give a profile certificate.
