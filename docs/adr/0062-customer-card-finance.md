# The customer card: club, referral and the owner's money

The customer's Etap 2 TZ v1.3, §2.12 В. In the admin customer page: the level and what is left to the next, the points balance and history, the active certificate and its expiry, who invited the customer and how many friends they brought, purchases for all time and for 365 days, and the profit from the customer. «Все цифры этого раздела видит только владелец» (§2.12), so the money is the owner's; the server decides who gets what (`GET /admin/customers/:id`, `card` in `adminCustomerDetailSchema`, `finance/customer-card.ts`; the screen is `customers/customer-card.tsx`).

## Who sees what

- **Owner**: everything. The existing club panel (ADR 0050: level, «до следующего», spend over the window, lots, history, manual points) stays as it is; the card adds the **invitations** and the **finance** block (purchases all time and over the window, profit).
- **Manager**: the level, the points balance (usable, still coming), the certificate with its last day, the last 10 points moves, and the invitations. These are what serving the customer needs, and the customer sees the same in the Mini App. **Not** sent to a manager: purchases, profit, the spend behind the level and «до следующего» (it gives the spend away), the lots. `card.finance` is `null` for a manager; the field is left out by the server, not hidden by the screen.
- The role comes from the verified session (`isOwner(actor)`), never from the client.

## What it counts

- **Purchases** are counted like the Home «Деньги» (ADR 0057): Mini App orders whose payment was confirmed and that are not cancelled or returned now; items less the order's one discount (points included) less the refunds sent for it; delivery never in it. «Всё время» is all of them; the window is `club.tierWindowDays` (365), counted back from now by the day of payment. This is **not** the level's spend (ADR 0050: orders still «Доставлен», delivered in the window, Club on); the two answer different questions (what the customer paid, what moves them up) and both are shown to the owner with their own labels. The older «Сумма» on the page (delivered orders' totals with delivery) stays as it was.
- **Profit** is the sum of the frozen cost snapshot's profit (#77) of the same orders. An order without a snapshot is counted apart («без себестоимости: N»), not as zero.
- **Invitations**: who invited (`referrals.invitee_id`), how many friends opened the link, and of them how many have an order that is not cancelled.

## Backward compatibility

No migration. `card` is optional in the contract, so an old admin ignores it and a new admin reads an old answer; no endpoint is added, so the MCP `customers_get` gets it for free (the owner's client).

## Assumptions to confirm with the customer

1. «Сумма покупок» is the paid amount of orders not cancelled or returned (like «Деньги»), not the delivered-only total.
2. A manager does not see «до следующего уровня» (it reveals the spend). If the customer wants it for managers, it is one field added to `card.club`.
3. «Скольких привёл сам» is shown as friends who opened the link and, of them, with an order.
