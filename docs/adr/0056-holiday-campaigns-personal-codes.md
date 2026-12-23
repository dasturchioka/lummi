# Holiday campaigns: a personal promo code for each customer, sent through the marketing queue

TZ Etap 2 §2.6: a campaign has dates, an audience, a discount, a text in two languages; each customer gets a personal code that works only in the campaign dates. The acceptance line: «Праздничный код работает только у своего клиента и только в даты кампании».

**Decisions**
- **A holiday code is a promo code.** `promo_codes` gets `customer_id`, `starts_at` and `holiday_campaign_id` (migration 0064, additive). `judgePromoCode` refuses another customer's code and a code before `starts_at` as «unknown» (it does not say the code exists). Everything else (limits, minimum, marked-down items, the one-discount rule, the free-delivery base «after») is the existing promo code, so there is no second discount engine. Personal codes have `total_limit = 1`, `per_customer_limit = 1`, and `campaign_link_made = true` so no campaign link is made for them. The owner's «Промокоды» list does not show them.
- **Audience** (`holiday_campaigns`): everyone; bought in the last N days; did not buy in the last N days (a customer who never bought counts as «did not buy»); optionally only those who ever bought a Homme / Femme / Unisex fragrance. Cancelled orders do not count as purchases.
- **Launch is one transaction and once.** Row lock on the campaign, one code per reachable customer (the bot may write to them, not opted out; a customer the message cannot reach would hold a useless code), one marketing message each. The unique index `(holiday_campaign_id, customer_id)` makes a double launch give nothing twice. A campaign whose last day has passed cannot be launched. A launched campaign cannot be edited or deleted: it is the record of its codes.
- **Sent through the marketing queue** (ADR 0054), scenario `holiday_campaign`, planned for 10:00 Tashkent of the first day (or now, if it already started). So the shared limit, quiet hours, opt-out and the «dropped when late» rule apply, and the customer is never flooded. The owner's wording carries `{code}`; without it the code is added on a line of its own. In the queue the scenario outranks the automatic invitations.
- **Validity** runs from 00:00 of the first day to 23:59:59 of the last day, Tashkent.
- **Owner only**, audited (`holiday.created / updated / deleted / launched`). The page is «Праздники» (not «Кампании»: that name is the campaign links of ADR 0022, which block 6 will merge with marketing campaigns).

**Not done (open, `docs/open-questions.md`):** «баллы» as the benefit (the TZ says discount or points), and the picture (the outbox sends text only).

## Rollback safety (added 2026-12-09)

- A personal code is stored with `active = false`. The judge ignores that flag for a row with `holiday_campaign_id`, so the new release lets the code live by its dates; an older release, which does not know the code is personal, refuses it as inactive instead of letting anyone use it.
- Migrations 0063–0065 only add columns, a table and an enum value; an older release ignores them. Rollback order for the birthday gift: switch `birthday.byTier` off first (the older job would read a gift row, `percent = 0`, as a coupon worth nothing), then roll back. An older admin shows the new refusal reason `other_promo` without a label.
