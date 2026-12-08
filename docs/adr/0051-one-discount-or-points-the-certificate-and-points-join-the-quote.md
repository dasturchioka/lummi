# One discount or points: the certificate and points become two more options of the same quote

The customer's Etap 2 TZ v1.3 (§2.3, §2.4, §2.7): an order takes **one** discount from a table, or points; the system picks the one best for the customer, says what it applied, and the customer can switch. This extends ADR 0002 (an entered promo code wins, else the lowest total including delivery, the customer may switch) and ADR 0008 (no discount on delivery or on marked-down items by default) with two new sources. Money is computed only in `pricing/quote.ts` (ADR 0001); this ADR changes what it may return.

## The rule (TZ §2.7)

| Source | Applies to | Free-delivery threshold |
|---|---|---|
| Certificate after a set, 50 000 (`certificates`, ADR 0050) | one 30 / 50 ml bottle; never 10 ml or a set | **before** the discount |
| Friend's gift, 25 000 (Etap 2 referral, P1) | a first order from 99 000 | after |
| Birthday gift 30 000 / 50 000 / 100 000 | one 30 / 50 ml bottle | after |
| Promo code, holiday code | per its terms | after |
| Points (welcome points included) | up to 30 % of the goods (`club.pointsMaxPayPercent`) | after the points are spent |

A set's crossed-out price is a price, not a discount; free delivery is not a discount either: both coexist with the one discount or the points.

- **A certificate is a fixed amount**: `min(amount, unit price of the dearest covered unit)`, so 50 ml at 299 000 with a 50 000 certificate is 249 000, delivery free (299 000 ≥ 250 000 before the certificate, TZ acceptance). It replaces the 20 % upgrade right of a set; rights already open run to their end.
- **Points are an option like the others**, not a layer on top: «a certificate and points in one order do not combine, the system picks the better» (TZ acceptance). Their amount is `min(balance, ⌊goods × 30 % ⌋)` and welcome points count only on an order from `club.welcome.minOrder`.
- **The choice** is ADR 0002's: an entered promo code wins; otherwise the option with the lowest total including delivery (ties: soonest expiry, lowest id); the customer's own switch holds while it still applies. The quote says which one it applied and lists the others with how much cheaper each would be.
- **The server owns the amount.** The client sends only the choice; the order records the discount it was placed with (`confirmedDiscount`), and a mismatch is refused as today.

## What it touches (found by typing it into the contract)

Adding `certificate` and `points` to `discountSchema` in `@lummi/contracts` is the one change that cannot be made alone: it breaks the exhaustive uses of the discount in the API (`orders.service` hold, `admin-orders.service`, `orders-export`, `orders-group/card-view`, `quote` tie-break), in the admin (`order-sections`) and in the Mini App (`DiscountChoice`: the choice body, the alternatives, the labels in both languages). So it ships as **one vertical slice**, in this order, each step green before the next:

1. Contract: the two discount variants, the cart choice body, labels RU/UZ.
2. `quote()`: the certificate and points options, the thresholds, with the TZ examples first as tests (50 ml 299 000 − 50 000 = 249 000 with free delivery; certificate not on 10 ml or a set; points capped at 30 % and at the balance; the better of certificate and points; delivery never discounted).
3. Persistence: an order holds its certificate (`used_by_order_id`) or spends its points (lot entries, ADR 0050) in the order's transaction, under the customer's row lock; a cancel or a return releases them while within validity (ADR 0005).
4. Screens: the cart's choice, the checkout line, the profile's certificate and points, the order card in the manager group, the admin order page.

## Consequences

- Orders keep their stored discount as placed; old orders (upgrade right, birthday coupon, promo code) read exactly as before. The enum of discount sources on `orders` gets two values (additive, ADR 0050's migration rule).
- Reports gain two discount types («сертификат», «баллы») and a debt line (TZ §2.12) built from the same rows.

## Considered Options

- **Points as a payment method after the discount.** Rejected: the TZ says one discount or points, and the owner's accounting of «отдано бонусами» needs each order to have a single source.
- **A certificate as a promo code.** Rejected in ADR 0050: it lives in the profile and has its own validity from issue.
- **Compute the points amount on the client for speed.** Rejected: ADR 0001, the server owns money.
