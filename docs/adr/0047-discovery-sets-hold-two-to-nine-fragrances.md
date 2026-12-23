# The owner's Discovery sets hold 2 to 10 fragrances; the main set, the 5 × 5 ml set and the builder stay at five

The owner (2026-12-06): a set in the panel must not be only five vials; sets of 2, 3, … 9 sell too. ADR 0009 and 0044 had fixed every set at `SET_SIZE = 5`.

**The rule.** A Discovery set the owner adds (`set-<n>`, ADR 0044) holds `SET_MIN_SIZE`…`SET_MAX_SIZE` (2…10) different fragrances, its count chosen when it is saved and changeable by an edit. `isSetComplete(key, count)` is the one judge: the main set (`discovery`, whose price is the builder's) and `discovery-5` (the five-by-five, ADR 0042) need exactly five; any other set needs 2…9. A set short of its size is not for sale, as before (available 0, hidden from the shop, assembly refused). The API refuses an edit of the two fixed sets to another count (422 `composition`); the body schema refuses fewer than 2 or more than 9 (400).

**What stays at five.** The builder (the customer picks five, at the main set's price), the upgrade right's source for a builder set, the cart and order check for it, and the profitability page (it prices the main set). Nothing about a builder changes.

**Raised to 10 (2026-12-06, the same day, owner: «2 tadan 10 tagacha»).** The first cut stopped at 9 by a misreading; `SET_MAX_SIZE` is 10 and migration 0048 widens the three checks to 10. The rest of this record reads with 10.

**Schema (migration 0047 as shipped, relaxes only).** `discovery_set_items.position` 1…9 (was 1…5; 1…10 after 0048); `order_lines_kind_check` takes a Discovery line's `set_composition` of 2…9 (was exactly 5; 2…10 after 0048; a builder line stays 5); `upgrade_rights_terms_check` takes 1…9 fragrances (was 1…5; 1…10 after 0048), since a set's upgrade right covers its fragrances. Old rows all satisfy the new checks, so a deploy and a rollback of the code are both safe.

**Copy.** The line under a fixed set's name keeps «Пять ароматов по 10 мл…»; an owner's set gets a count-free line («Ароматы по {ml} мл в одной коробке»), since its count is the list below it. The admin form shows add / remove rows for such a set (2…10), a fixed number of rows for the two fixed ones.

## Considered Options

- **A `size` column per set.** Rejected: the count is the composition's length; a second number could disagree with it.
- **Any count for the main set too.** Rejected: the builder sells at its price and is five by definition.
- **A setting for the min and max.** Not now: they are what the database accepts (the check constraints), not a business threshold the owner tunes.
