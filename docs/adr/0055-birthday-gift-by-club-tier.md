# The birthday gift follows the Club tier: a fixed amount off one 30 / 50 ml bottle

TZ Etap 2 §2.6 replaces the stage 1 birthday coupon (−20%, capped) with a fixed gift by Club tier: 30 000 / 50 000 / 100 000 so'm on a 30 or 50 ml bottle. Issue terms stay as in stage 1 (3 days before at 10:00 Tashkent, valid to 7 days after, one a year, the 14-day guard on a new date).

**Decisions**
- **A switch, off by default.** `birthday.byTier`. Off, the percent coupon is issued as before, so the release changes nothing until the owner turns it on. Coupons already issued keep the terms they were issued with (the amount is fixed on the row, like the percent was).
- **One table.** `birthday_coupons.fixed_amount` (nullable). A gift row has `fixed_amount > 0` and `percent = 0`; a percent row has `fixed_amount is null` and `percent` 1..100 (the check constraint says so). Migration 0063 only adds the column and widens the check: backward compatible for one release.
- **The amount is the tier's `birthdayGift`** from `club.tiers` (already an owner setting, ADR 0050). A customer with no tier yet gets the first tier's gift. A tier whose gift is 0 falls back to the percent coupon.
- **In the quote it behaves like the certificate** (ADR 0051): a fixed amount off the single most expensive Full size unit, never 10 ml, never a set, at most that unit's price; it names its line (`lineKey`, stored as the line's position in the order snapshot), so reports put the whole amount on that line. The free-delivery threshold stays «after» for the birthday source (TZ §2.7: 249 000 after a gift is under 250 000, delivery comes back).
- **Still one discount per order** (ADR 0002) and the same hold and release (ADR 0005): a cancel gives it back within validity.
- **Customer surfaces:** the bot message says the amount and «на один флакон 30 или 50 мл»; «Мои скидки» shows `−50 000 сум`; the admin list shows «Подарок …».
