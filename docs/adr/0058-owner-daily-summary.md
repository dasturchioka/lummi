# The owner's daily summary in the bot

The customer's Etap 2 TZ v1.3, §2.12 Г. A worker sweep (`OwnerSummary`, `apps/api/src/finance/owner-summary.ts`) sends the owner a message with the day's money: turnover, profit and margin, orders (new / repeat / average check), bonuses given and their share of turnover, and the debt to customers (points on accounts, burning in 30 days, coming; live certificates), each against yesterday. On Mondays a second message does the same for the last 7 days against the 7 before. The figures are the Home «Деньги» block's (ADR 0057), from the same functions.

- **When.** From `finance.summary.hour` (Tashkent, default 21), once per kind and day. The marker is a row in `owner_summaries` under a unique (kind, day) index, written in the transaction that queues the message, so a repeated tick or a second worker sends nothing twice. A sweep that runs after the hour (a restart, a late start) still sends that day's summary once.
- **Who.** `bot.alertRecipients`, the owner's direct-message list that the other owner alerts use. With no recipient nothing is sent and nothing is marked, so the day goes out once someone is set.
- **Language.** Russian, as every staff-facing post (spec Changes 2026-11-07).
- **Off by default** (`finance.summary.enabled`): like every new program, the owner turns it on in Settings.
- **Not yet in it.** The TZ also wants «новые клиенты за день и по каким кампаниям»; it comes with the marketing campaigns (the next slice of block 6).

## Backward compatibility

Migration 0066 only creates a table; the previous release ignores it.
