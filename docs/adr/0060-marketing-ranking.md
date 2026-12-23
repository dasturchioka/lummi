# «Что работает лучше»: the campaign ranking

TZ Etap 2 v1.3, §2.13 п. 4. `GET /admin/finance/marketing-ranking?from&to` (owner only, one read-only snapshot), shown at the top of «Маркетинговые расходы».

Per campaign over a range of Tashkent days: **spent** (its expenses dated in the range), **clicks** (distinct customers who opened one of its links in the range), **new customers** (tied to it by `first_campaign_id`, first paid standing order in the range; paid = a confirmed payment, as in ADR 0057), **conversion** (new ÷ clicks), **price of a customer** (spent ÷ new), **profit in 30 and 90 days** (their paid standing orders within that many days of the first one; frozen snapshot profit, ADR 0057), **payback** = profit 90 ÷ spent.

Verdict by payback: green from `finance.roi.green` (1.5), yellow from `finance.roi.yellow` (1.0), else red; no spend: none. Both thresholds are settings. General marketing is in no row but in the overall price of a customer (all spent ÷ all new customers, source or not). A campaign with nothing in the range is left out; the best payback is first.

Not yet: the Excel export and the «Финансы» reports.
