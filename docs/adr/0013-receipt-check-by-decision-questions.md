# Receipts are checked with decision questions against known candidate credits, not by field extraction

The receipt AI is **TypeSafe** (Jev) with **OpenAI Decisions** (`gpt-6-luna`) as fallback. Both are decision APIs: they answer yes/no as a probability, pick one of given options, or score. Neither reads free-form values such as an amount or a time out of an image. We don't need extraction anyway. Code first selects **candidate credits** (unclaimed, amount equal to the order's amount due, arrived after the order was created); with no candidate, no AI call is made and the receipt waits (ADR 0012). With candidates, one request asks:

- predicate: the image is a receipt of a successful card transfer;
- predicate: the amount transferred is exactly <amount due> so'm;
- predicate: the recipient card ends in <last-4> or the recipient is <holder name>;
- choice: the transfer date-time on the receipt, among the candidate credits' times plus "none of these".

All predicates at or above the probability threshold and a non-"none" choice at or above the confidence threshold confirm the order with the chosen credit. Both thresholds are admin settings, defaulting to 0.8 and 0.6 (TypeSafe's choice confidence averages about 0.7, and confidence measures how concentrated the answer is, not whether it is right). They replace the TZ's "≥ 90% per field" and are tuned on 20–30 real receipts from different bank apps. The model's choice of credit replaces ADR 0012's "closest in time" tie-break.

**Sole candidate (2026-12-24).** On order № 1007 the three predicates were 0.96–0.99 and the right credit was chosen, but the time confidence was 0.48, so a paid order waited for a person. A receipt that no provider passed outright may now pass with the time confidence at or above `ai.receipt.soleCandidateConfidenceThreshold` (default 0.45) when all of this holds: it is the first check of the order's only receipt (a second upload means an earlier one was doubtful or turned down); there is exactly one candidate credit; no other order could own that money (none of the same amount due unpaid, and none cancelled unpaid within `ai.receipt.soleCandidateCancelledHours`, default 48, before the credit or after it); and every provider that answered passed the predicates and chose that credit, so "none of these" from either one keeps it for a person. The strict check is unchanged. Accepted risk: the time choice is the only signal against an old receipt, so a doubtful or old one is slightly more likely to confirm, and only against money of that amount already on the card. Money that belongs to no order (a double transfer, an off-shop payment not yet marked) can still be taken this way, as it can at the usual threshold.

The questions live once behind a `ReceiptJudge` interface. OpenAI Decisions is asked when TypeSafe errors, times out, refuses, or answers below threshold. Uploads are normalised to PNG/JPEG first (first page of a PDF rasterised, WebP converted), since TypeSafe accepts only PNG and JPEG and its image support is still experimental (opt-in header). The AI receives only the image, candidate amounts and times, the shop card last-4 and holder name — never the customer's phone or address.

## Considered Options

- **Claude Opus 5.5 extracting fields with structured outputs** — not chosen; the team prefers TypeSafe with OpenAI Decisions as fallback.
