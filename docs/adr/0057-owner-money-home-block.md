# The owner's «Деньги» block on Home

The customer's Etap 2 TZ v1.3, §2.12 А. Owner only; a manager never reads these figures (`GET /admin/finance/money`, `OwnerGuard`). Everything is computed by the server in one read-only snapshot (`apps/api/src/finance/money.ts`); the admin only shows it (`money-block.tsx`).

## What it counts

- **Which orders.** Mini App orders whose payment was first confirmed on a Tashkent day of the period and that are not cancelled or returned now (a cancel or return takes the sale back). This is the TZ's «считается в момент оплаты» and is not the day of delivery that the older sales report uses; the two reports answer different questions (money in, goods handed over) and both stay.
- **Turnover** = items less the order's one discount (points included) less the refunds sent for the order; delivery is never in it. Uzum is its sales' revenue on the days they sold, voided ones left out.
- **Profit** = the frozen cost snapshot's profit (#77), which already takes the free delivery we pay, the commission, the tax and the ad per sale off. An order or Uzum sale without a snapshot is shown as «без себестоимости» and is not in the profit. The margin is over the costed ones' revenue.
- **Orders**: new = the customer had no earlier order that is not cancelled; average check = mini-app turnover ÷ orders. Uzum sales are not orders and not customers.
- **Given by bonuses** = what the order's one discount took off, by its type, as of the payment: certificates, points paid, a friend's gift, promo / holiday / birthday (a gift code at its regular price, ADR 0039), and, in a row of its own that the TZ does not list, the set-to-bottle upgrade right. The share is of turnover (8,6 % = 418 000 of 4 850 000 in the TZ's example).
- **Comparison** with the period of the same number of days right before it (▲ ▼ %). A period with a base of zero has no percent.
- **Debt** is a state, not a period: points on accounts (arrived, not burnt), those burning in 30 days, points still coming (the 7 days after delivery), live certificates and those burning in 7 days.

## Not in this slice

The daily 21:00 summary to the bot, the «Финансы» reports with Excel, the marketing block and the customer card additions are the next slices of block 6.

## Backward compatibility

No migration. A new route and a new admin component; the previous release ignores both.
