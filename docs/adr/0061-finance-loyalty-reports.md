# The owner's loyalty reports: «Баллы», «Сертификаты», «Рефералы»

The customer's Etap 2 TZ v1.3, §2.12 Б. Owner only. This slice is the data layer: three functions in `apps/api/src/finance/reports-loyalty.ts` (`pointsReport`, `certificatesReport`, `referralsReport`), each `(db, range)` over Tashkent days in one read-only snapshot, in the style of `money.ts` (ADR 0057), and the zod shapes in `packages/contracts/src/finance-loyalty.ts`. The route, the screens and the Excel export are wired separately. Integer so'm; a share is a fraction, null when there is nothing to divide by. `pointsReport` and `certificatesReport` also take `now` (default: the clock): a period that ends today is read as of this moment, never of a future hour.

## «Баллы»

Everything comes from the journal (`points_entries`, ADR 0050), never from a balance column.

- **Earned**, by the lot's kind: `purchase` is cashback, then `review`, `referral`, `welcome`; a manager's add (`adjust` with a positive delta) is `manual`. It counts on the day the journal row is written: a purchase lot opens at «Доставлен», 7 days before the points arrive, so cashback is «начислено» at delivery.
- **Spent** = the `spend` rows; **returned** = the `release` rows (a cancel or return gave the points back). They are shown apart, so a cancelled order is visible as spent and returned, not hidden. **Clawed back** (a returned order's cashback taken back) and **taken by a manager** (`adjust`, negative) are their own lines; the TZ lists neither, but without them the figures do not add up.
- **Burnt** = what was left of the lots whose last day fell in the period, as of that moment: the lot's journal up to its `expires_at`. It does not wait for the sweep's `expire` row, which can land a day later and would put the burn in the wrong period.
- **Balance at the end** = every lot as the journal left it at the end of the period, for lots that had arrived (`available_at`) and not yet ended (`expires_at`), the same rule as the live balance in `moneyDebt`. **Coming at the end** = the same for lots not yet arrived. A period in the past reads the balance as it was then.

## «Сертификаты»

- **Issued** = certificates whose `issued_at` is in the period, split mini-app (`discovery_order`) and Uzum code (`uzum_code`). A closed one (its set was returned, ADR 0050) was never really given and is left out.
- **Used** = orders paid in the period (as in ADR 0057: first payment confirmation, not cancelled or returned now) whose discount is a certificate; the amount is what that discount took off. The order is the truth, not `used_by_order_id`: the link stays on a cancelled order after the certificate ended.
- **Burnt** = last day in the period (up to now), no live order holds it, not closed. **Active now** = not ended, not closed, no live order holds it; a state, not a period figure.
- **«Набор → флакон»** = of the customers given a certificate in the period (holders), those whose certificate is held by a paid, live order. The share is that fraction. The cohort is by issue date, not by the day of the purchase, so a period's figure grows as its customers buy; the bottle is bought «после набора» by construction, since the certificate comes with the set.
- **Revenue and profit of orders with a certificate** = the orders above: items less the discount (the certificate) less refunds, and the frozen snapshot's profit; an order without a snapshot is `uncosted`. A 50 ml bottle at 299 000 with the 50 000 certificate counts 249 000.

## «Рефералы»

- **Opens** = distinct customers who opened someone's personal link in the period: the linked friends (`referrals.opened_at`) and the refused opens (`referral_attempts` with a reason found when the link opens: unknown code, self, has orders, already invited, disabled). Refusals found at checkout carry an order and are not opens. The table keeps one row per friend, so a repeated open of the same link is one open; no per-click log exists.
- **Friends with a first order** = invited customers whose first order that is not cancelled was paid in the period and is not returned. Whether they used the gift is irrelevant (ADR 0053, amended 2026-12-09). If that first order is later returned, the friend is not counted, and their second order does not become a «first» one.
- **Given to friends** = the `friend_gift` discount of the invited customers' orders paid in the period (count and so'm).
- **Points to inviters** = `points_lots` of kind `referral` created in the period (the sweep's reward, 7 days after delivery).
- **Revenue and profit from the invited** = every order of an invited customer paid in the period (not only the first), with the same revenue and profit rules. The profit does not deduct the 25 000 points given to inviters; they are a debt the report shows beside it, and the campaign's own payback (ADR 0059) is where they are charged.
- **Top 10 inviters**: by friends with a first order, then points given, then revenue, then id. An inviter appears if the period has an open, a friend or a reward for them. Each row has the opens, friends, points, revenue and profit of their friends.

## Not in this slice

The route, the owner screens and the Excel export; the «Клиенты» report. The TZ's «по дням» split is not made: each report is one figure set per period.

## Ambiguities settled here (to confirm with the customer)

1. «Начислено» counts at the lot's creation, not at arrival (7 days later).
2. «Использовано» counts at the payment of the holding order, not at the hold.
3. «Доля набор → флакон» is by issue cohort (above); the Uzum-code holders are in it too, as they bought a set elsewhere.
4. «Приглашённые» revenue is every order of the invited, not only the first.

## Backward compatibility

No migration and no new table: only reads over existing tables, a new contracts file and a new module. The previous release ignores all of it.
