# LUMMI Club points: an append-only ledger of lots in whole so'm, a tier read from the last 365 days

Etap 2 TZ v1.3 (2026-12-03) block 2: a customer gets part of a purchase back as points (1 point = 1 so'm), the share by tier (5 / 7 / 10 %), spends up to 30 % of an order with them, and loses them after 120 days. Points are a debt of the shop, not an expense, until an order is paid with them (TZ 2.12): the number has to be exact and auditable, so it is never a mutable counter.

## Decision

**Lots and a ledger, both append-only in meaning.**

- `loyalty_lots`: one row per grant (customer, `kind` = `cashback | review | welcome | referral | manual`, `amount`, `remaining`, `available_at`, `expires_at`, `min_order_total` for welcome points, the order or review it came from). `remaining` only goes down, under a row lock.
- `loyalty_entries`: one signed row per change (`accrual | spend | refund_spend | expire | clawback | manual`), with the lot, the order, the actor (staff id or system) and a reason. The balance is the sum of the entries, never a stored column; an entry is never updated or deleted.
- Every amount is a whole so'm (`integer`, checked `>= 0` on lots). Rounding is the discount rule's: `floor`.

**A cashback grant waits.** On «Доставлен» (ADR 0051) a `cashback` lot is created with `available_at = delivered + 7 days` and counts as «скоро придут» until then; a sweep (the outbox pattern of ADR 0021) writes the `accrual` entry when it is due. A cancel or return before that cancels the lot. After it, the points a customer already spent are held back from the refund (TZ 2.4); the balance never goes below zero.

**Spending is first-expiring-first.** An order takes from lots by `expires_at`, then id. A welcome lot only counts when the order's items reach its `min_order_total` (150 000). The cap is 30 % of the items total after any set price (ADR 0050 says how it competes with a discount). A cancel returns the same lots' amounts (`refund_spend`) while they are still in date; expired ones are not revived.

**The tier is read, not typed.** `customers.loyalty_tier` and `loyalty_tier_since` are written by a daily job from the customer's purchases of the last 365 days: the items of their delivered mini-app orders after discounts, without delivery and without returns (TZ 2.4). A rise applies at once and is announced; a fall applies at most once a month, 14 days after a warning. Tier names and thresholds are settings. Uzum orders earn nothing.

**Settings, not constants.** `loyalty.*`: rates per tier, thresholds, `maxSpendPercent` 30, `accrualDelayDays` 7, `lifetimeDays` 120, reminder days 14 and 3, welcome amount 5 000 / `minOrder` 150 000 / 60 days, review amounts 5 000 (text or photo) and 15 000 (video). The welcome points go only to customers registered after the release (`loyalty.launchedAt`).

**Staff can adjust, the owner decides who.** A manual grant or take-back needs a reason and is logged as `manual` with the staff id. Points are money, so only an owner may do it by default; the owner switches «Баллы вручную» on or off per manager in the staff list (`staff.can_adjust_points`, audited as `staff.points_access`, effective at once). Everyone can read the balance; the block is hidden while `loyalty.enabled` is off.

**A refund holds back spent cashback (TZ 2.4).** When an order that earned cashback is returned, what is still unspent is clawed back; what the customer already spent cannot be, so it is kept out of the money that goes back (`money.heldBack`, derived from the ledger, no extra column). `refundable` and the «Возврат денег» queue use the reduced amount.

## Considered Options

- **A balance column on `customers`.** Simple, but nothing says why it moved, expiry needs a second structure, and a double click or a retry corrupts it silently. Rejected.
- **Entries only, no lots.** Cheapest, but «12 450 сум сгорят 2 марта» and welcome points with their own minimum and term cannot be answered. Rejected.
- **Points as a stored discount code.** Cannot express partial spend or expiry per grant. Rejected.

## Consequences

- The migration is additive (new tables, two nullable-with-default columns on `customers`), so the previous release still runs against it (the one-release rule). Nothing is backfilled: existing customers start at the first tier with an empty balance.
- «Долг перед клиентами» and «Отдано бонусами» (block 6) are sums over these two tables; no extra bookkeeping is needed later.
- Video reviews earn 15 000 only once video upload exists (ADR 0037 keeps photos only today): until then the setting is unused.
- Reports, the profile and the admin read balance with one aggregate per customer; an index on `(customer_id, expires_at)` covers spending.
