# A Discovery set the owner adds may hold 30 ml vials (a pair or a trio of full bottles in a gift box)

The owner (2026-12-06, in the project chat): «His & Hers» is a set of two 30 ml bottles, and the panel could not make one: `DISCOVERY_VIAL_MLS` was 10 and 5, and the database refused any other `vial_ml`. He also asked to add such sets himself, with a price and a description (the description shipped the same day, migration 0054).

**The rule.** `DISCOVERY_VIAL_MLS` is `[10, 5, 30]`. The two first sets (`discovery`, `discovery-5`) stay at 10 and 5: the builder, the upgrade right's set and the promo gift read them. 30 ml is for the sets the owner adds (`set-<n>`, ADR 0044), which already take 2 to 10 fragrances (ADR 0047), so a pair is a set of two. Migration 0055 only widens `discovery_set_vial_ml_check` to `(5, 10, 30)`: old rows all pass, so a deploy and a rollback of the code are both safe.

**Why this was small.** A set's stock, reserve, checkout lock, assembly and cost already read the set row's `vial_ml` and never switch on 5 or 10: `assembleDiscoverySet` takes one fill of the set's ml from each fragrance (`liquidNeeded`, the fragrance's own density, ADR 0046) and a flacon of that ml (`FLACON_MLS` already has 30). A set of 30 ml vials is therefore assembled from the fragrances' ready concentrate like any other set, with a 30 ml flacon per vial.

**Cost.** A vial in a set is the same filled bottle as the 30 ml bottle the calculator prices, without its own box and card; the set adds one box and one card (`setCost`, unchanged). The one new input is the set box: `cost.packaging.setBox30Ml`, an admin setting (ADR rule: every rule value is a setting), default 5 000 so'm like the other boxes and a **placeholder**: the calculator has no 30 ml set, so the owner confirms the price of the gift box (open-questions). `SetVialMl` is `5 | 10 | 30`; the frozen order cost reads the set's `vial_ml`.

**What stays at 5 / 10.** The Uzum workbook's generic names («Discovery set», «Набор Discovery 5 × 10») still mean the two first sets; a 30 ml set is named by its own name, and a generic name with 30 ml in the «Объём, мл» cell is `bad_ml`. The set's lead line in the Mini App reads its own count-free text for the owner's sets. The admin's «5 × {ml} мл» wording was wrong for a set of 2 to 10 vials, so it now reads «флаконы по {ml} мл».

## Considered Options

- **Any ml.** Rejected: a vial is a stocked bottle size (`FLACON_MLS`, `volumes.ml`), so the allowed values are the ones the warehouse and the cost model know; 50 ml would also need a gift-box price nobody has asked for.
- **A pair as two ordinary 30 ml lines with a discount.** Rejected: the owner wants one product with its own name, price, photo, description and box, and a stock count of boxes (ADR 0044).
- **Assemble it from the ready 30 ml bottles in stock.** Not now: a set is packed from concentrate like the others (ADR 0043); the 30 ml bottles' own stock is for sale alone.
