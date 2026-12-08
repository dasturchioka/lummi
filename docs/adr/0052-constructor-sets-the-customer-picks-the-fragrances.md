# A constructor set: the owner ticks one box and the customer picks the fragrances

The owner (2026-12-08, voice messages to the contractor, after the 1.0.17 screenshots): all sets but one are fixed, and he needs the choice at creation, with one box, between a set he fills himself and a constructor the customer fills. He makes many sets, so it has to be on the «Новый набор» form.

**The rule.** `discovery_set.builder_size` (migration 0059) is null on a fixed set and 2 to 10 on a constructor set. A constructor set has a name, price, photo and description like any set, but **no composition and no boxes**: the customer picks that many different 10 ml fragrances (`GET /sets/:key/builder`), at the set's own price. Only 10 ml sets can be constructors (a check on the row; the cart's reserve is the 10 ml volumes). The kind is chosen when the set is made and stays: the count can change, a fixed set cannot become a constructor one or back (422), because carts and orders hold it by kind.

**The main set's builder is the older one and stays as it was:** lines with no `set_key`, five fragrances, at the main set's price (ADR 0009). A constructor set is the same machinery with a key: its cart line is `builder_set` with `set_key` set, its order line is `builder_set` with the set's name and `set_key`, and the reserve, the handover, the cost snapshot and the sales report work as for the builder (they read `set_volume_ids` and `set_composition`, never a count of five).

**What changed in the data (migration 0059, checks only widened).** `cart_lines` takes 2 to 10 fragrance ids on a builder line and the set key; the unique index is on `(customer_id, coalesce(set_key, ''), fragrance_ids)`, so the same picks add up per set. `order_lines` takes 2 to 10 on a builder line. Rows from before all pass. One release-window note: the previous code's `ON CONFLICT (customer_id, fragrance_ids)` for the main builder no longer finds its index, so «add builder» fails in the seconds between the migration and the new API starting; nothing else is touched.

**Availability.** A constructor line is judged like the builder's: capped by the scarcest picked 10 ml, flagged sold out when a pick runs out or the set is hidden or resized since (the line stays). The set itself shows as sold out when fewer fragrances than its count have a 10 ml; its «available» is the count-th largest 10 ml count.

**What does not apply to it:** the stock page, the assembly («Собрать наборы») and the Uzum sales list only the box sets (`listBoxSets`); a constructor set has nothing to count or pack.

## Considered Options

- **A flag on the main builder only (two prices).** Rejected: the owner wants many constructors with their own prices, not one with a switch.
- **A constructor of 5 and 30 ml vials.** Not now: it needs separate 5 / 30 ml vial stock, a much bigger change; 10 ml has the stock model today.
- **Letting the owner flip a set between fixed and constructor.** Rejected: a fixed set's carts, assembled boxes and orders have no meaning as a constructor, and the reverse strands the picks.
