# Marketing campaigns, expenses and the gift to a blogger

TZ Etap 2 v1.3, §2.13 п. 1–3. Owner only.

- **Campaign** (`marketing_campaigns`): name, channel, dates, planned budget, optional own promo code, links (`campaign_links.campaign_id`). A promo code or a link belongs to one campaign.
- **Expense** (`marketing_expenses`): date, amount, campaign or none («Общий маркетинг»), type. General marketing counts in the overall customer price but in no campaign's figures.
- **Gift to a blogger**: bottles leave the stock through `applyStock` (a `correction` move, reason `blogger_gift`) and their cost (`bottleCost`, from the fragrance's oil price) is booked as an expense of type `blogger_gift`. No oil price: refused (`no_cost`). Such an expense cannot be deleted, the bottles already left.
- **Attribution**: at checkout `orders.marketing_campaign_id` is frozen: the campaign whose own promo code the order took (the code wins), else the campaign of the attributed link (ADR 0022 window). A customer's first standing order sets `customers.first_campaign_id` for good; later orders never change it.
- Reports (ranking, CAC, payback) come in the next slice.

## Backward compatibility

Migration 0067 adds tables, enums and nullable columns only.
