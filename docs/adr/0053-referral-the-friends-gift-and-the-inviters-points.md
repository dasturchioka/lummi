# Referral «Подари другу»: the friend's gift and the inviter's points

**Amended 2026-12-09 (the customer's answer in the project chat, message 170).** The inviter is rewarded for bringing the friend, not for the discount the friend chose. The 25 000 points are given for the friend's **first order that is not cancelled** when: the friend came by the link, the order's goods reach the gift's minimum (99 000), it has been «Доставлен» for 7 days and was not returned, and the protection checks pass (they now also run at reward time, because a friend who orders after the gift expired was never checked at checkout). Whether the friend used the gift, the welcome points or nothing is irrelevant. One exception: if the friend entered **another promo code** (blogger, holiday), that campaign has the order (TZ §2.13) and the inviter gets nothing; the admin's refused list shows the attempt with the reason «Использован другой промокод» (`other_promo`, migration 0065). The earlier text below, «the order that used the gift», is superseded by this.

The customer's Etap 2 TZ v1.3 (§2.5, §2.7). A customer shares a personal link; a friend who has never ordered gets 25 000 so'm off a first order from 99 000; the inviter gets 25 000 points once that order has been delivered for 7 days. It adds a fourth entitlement source (ADR 0005, 0050, 0051) and a points lot kind; money is still computed only in `pricing/quote.ts` (ADR 0001).

## The link

`customers.referral_code`: 8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0 O 1 I L; read aloud, typed from a screenshot), made the first time the customer asks for it (`GET /me/referral`). The link is `https://t.me/<bot>?startapp=r_<code>`; `r_` is told from a campaign's `l_` by its prefix (`referralCodeOf` in `@lummi/contracts/constants`). The Mini App, once signed in, calls `POST /referrals/open`; the answer is always 200 and the shop opens on Home either way, so a stale link never shows an error page.

## The gift (`referrals`)

One row per friend (`invitee_id` unique: one inviter ever). It freezes the terms at the moment of opening, so an admin edit never changes a gift already given: `gift_amount`, `gift_min_order`, `gift_expires_at` (`referral.giftValidDays`, 30). It is an entitlement with the usual derived state, exactly like the certificate: `gift_used_by_order_id` (partial unique), `gift_closed_at`, `gift_expires_at`. A cancel returns it while within validity; a return does not (the friend then has an order that is not cancelled, so it is no longer a first order).

- **Eligible**: a customer with no order that is not cancelled, who is not the inviter, linked while `referral.enabled`. The `friend_gift` option applies when the goods before any discount reach `gift_min_order` (99 000), takes `min(gift_amount, eligible goods)`, never touches delivery, skips marked-down lines unless `pricing.discountsApplyToMarkedDown.friendGift`; its free-delivery threshold base is `pricing.thresholdBase.friendGift` (default after).
- **One discount per order** (ADR 0002): it competes with the others by lowest total including delivery; an entered promo code still wins.

## Fraud screening

`screenFriendGift` runs in `OrdersService.createIn` under the customer's lock, **before** the re-quote. If the recipient phone is the inviter's phone, a recipient the inviter saved or used on an order, or the BTS point is one the inviter saved, the gift is closed (`gift_closed_at`), the attempt is logged with its reason and the audit gets `referral.gift_refused`. The quote that follows no longer has the gift, so the total differs from what the friend confirmed and checkout answers `total_changed` (a returned conflict, not a thrown error, so the closing commits): the friend sees the price without the gift and confirms that. No error text names the reason.

Refused attempts (`referral_attempts`, one row per customer, code and reason): `unknown_code`, `self`, `has_orders`, `already_invited`, `same_phone`, `same_recipient`, `same_point`, `monthly_limit`, `disabled`. The admin reads them with the invitations (`GET /admin/referrals`).

## The inviter's points

Part of the Club's minute sweep (`PointsAccrual`, `rewardInviters`). One `points_lots` row of kind `referral` per friend order, `order_id` = the friend's order under a unique partial index, `referral.rewardPoints` (25 000), usable at once, living `club.pointsTtlDays` like other lots. Given when the order is `delivered`, its last `delivered` event is at least `referral.rewardDelayDays` (7) old, and it still is `delivered` (rechecked under the order's row lock). A return or cancel before then gives nothing, so there is nothing to claw back; `clawbackPoints` filters by `kind = 'purchase'` and never sees these lots. At most `referral.monthlyLimit` (10) lots a Tashkent calendar month per inviter; the next is not given, logged as `monthly_limit`, and tried again on the 1st of the next month. A repeated or concurrent tick writes nothing twice (the unique lot, `reward_lot_id` set once).

## Settings (all admin-editable, none constant)

`referral.enabled` (**false** until the owner switches it on), `referral.giftAmount` 25 000, `referral.giftMinOrder` 99 000, `referral.giftValidDays` 30, `referral.rewardPoints` 25 000, `referral.rewardDelayDays` 7, `referral.monthlyLimit` 10; plus `pricing.thresholdBase.friendGift` and `pricing.discountsApplyToMarkedDown.friendGift`.

## Backward compatibility

Migration 0061 only adds a nullable column, two tables, a lot-kind index and enum values; the previous release ignores them. The program ships off.

## Assumptions to confirm with the customer

1. The friend's validity of 30 days is ours (the TZ gives none); the reward delay of 7 days and the limit of 10 a month are the TZ's.
2. After a return of the friend's order the gift is not given again.
3. A friend who ordered and cancelled counts as a friend without orders again, if the gift is still within its 30 days.
