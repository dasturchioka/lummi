# One discount or points per order; a fixed certificate replaces the percent upgrade right

Etap 2 TZ v1.3 2.3 and 2.7: an order takes one discount from a table, or points; the system picks the one best for the customer and says what it applied, the customer can switch. The set price (the struck-through sum of the parts) is a price, not a discount, and free delivery is not a discount. A Discovery set earns a fixed **certificate** of 50 000 so'm for one 30 or 50 ml bottle, in place of the percent upgrade right (ADR 0003, 0007).

## Decision

`quote()` keeps its shape (ADR 0001, 0002): a pure function that offers options and applies one. Three kinds join the existing upgrade right, birthday coupon and promo code:

| Option | Takes off | Free-delivery base |
|---|---|---|
| `certificate` (50 000, from a set or an Uzum code) | `min(amount, price of the dearest covered 30/50 ml unit)` | before |
| `friend_gift` (25 000, first order, items ≥ 99 000) | `min(amount, eligible items)` | after |
| `points` | `min(spendable points, 30 % of items)` | after |

- Promo code, birthday gift and holiday code stay as they are (ADR 0002: a typed code wins), and the birthday gift becomes a fixed amount by tier in block 3.
- The applied option is the lowest total including delivery; ties go to the soonest expiry, then id (the existing `tieBreak`). A choice the cart no longer allows is reported as stale, as today. Points join the same choice list: they never stack with a certificate, a friend gift, a code or a coupon.
- The applied points are stored in the order's `discount` JSON (`type: 'points'`, amount, the lots taken), so `orders` gets no column and the previous release still reads old rows. Certificates and friend gifts are stored the same way, with their ids.
- The free-delivery threshold (250 000) is measured before a certificate (50 ml for 299 000 − 50 000 = 249 000 ships free) and after points and the other gifts, per the TZ table.

**Existing upgrade rights keep working** until their own expiry; the release only stops opening new ones from a delivered set and turns the certificate on. Rows are never rewritten, so a customer holding a right loses nothing.

## Considered Options

- **Let points stack with a discount.** Rejected: the customer's TZ says one or the other, and the margin check of 2026-12-07 showed no room to stack safely.
- **A separate pricing path for points.** Rejected: two places computing money would break ADR 0001.

## Consequences

- The cart and checkout show the applied option and the alternatives from the same list (so the switch already exists).
- Tests are the TZ acceptance examples, run through `quote()` with fixed inputs: the 249 000 case, a points order, a friend gift refused under 99 000.
- Admin and the report columns learn three new `discount.type` values; old orders keep theirs.
