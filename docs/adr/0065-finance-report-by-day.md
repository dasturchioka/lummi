# The «Финансы» report: the owner's money by day

The customer's Etap 2 TZ v1.3, §2.12 Б «Продажи и прибыль», «Бонусы» and «Клиенты». Owner only (`OwnerGuard`; a manager gets 403 on the report and on the file). It is a third tab of «Отчёты» (`/reports/finance`, next to «Продажи» and «Маркетинг»), with the same range form, «Как считается?» and an Excel file (`GET /admin/finance/report/export`, six sheets, RU or UZ: sales and profit, bonuses, customers, points, certificates, referrals).

## What it counts

- **Same basis as «Деньги» (ADR 0057).** Orders by the Tashkent day their payment was first confirmed, not cancelled or returned now, refunds taken off, Uzum sales on the day they sold. The code is the one that serves the Home block: `loadMoney` loads once, `figuresOf` makes the figures of a whole range or of one day, so «Деньги» for a day and the same day here cannot differ (a test checks it). The older «Продажи» report stays on the delivery-day basis and answers another question (goods handed over).
- **Costs part by part** from the frozen cost snapshot of each sale (#77): goods (a gift sample with them), the delivery the shop pays (mailer + BTS charge − what the customer paid for delivery; below zero when customers paid more than it cost), commission (online payment or Uzum), tax, ad per sale. A sale without a snapshot is in none of them and is named under the table («без себестоимости: N»), as in the profit.
- **Bonuses** by type, per day and in total, as in «Деньги»; the share is of the turnover of that row.
- **Customers.** New and repeat orders per day. **The price of a new customer** = what the first orders of new customers took off in bonuses ÷ the number of new customers (TZ: «все бонусы новым клиентам ÷ число новых клиентов»); it does not include marketing spend, which has its own price per customer in the marketing ranking (ADR 0060). Customers by Club level are a state as of now (`customers.club_tier`), with the level names of the `club.tiers` setting; «no level» is those who have not earned one yet.
- **Range:** the reports' (`askedRange`): the last 30 days by default, at most a year; a refused range is 400 (`invalid_range`) and the page shows the default one with a notice.

## Not here

The points, certificates and referral reports of §2.12 Б are the next slice ; the sales split by channel, volume, fragrance and set stays in «Продажи» (delivery-day basis) and is not repeated here.

## Backward compatibility

No migration. A new route, a new file route and a new admin page; the previous release ignores them. `moneyFigures` returns what it did.
