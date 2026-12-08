# Smart notifications: one marketing queue

The customer's Etap 2 TZ v1.3 (§2.8). Seven scenarios, one limit (1 a day, 3 a week), quiet hours (10:00 to 21:00 Tashkent), a «Не присылать предложения» button on every marketing message, and no flood of the old base at launch. The order's own messages (created, paid, shipped, cancelled, the reserve reminder) are not marketing and never come through here.

## One queue, one drain

Everything the shop says on its own initiative is a row of `marketing_messages` (`customer_id`, `scenario`, `dedupe_key`, `planned_at`, `expires_at`, both languages in `payload`, `status` pending / sent / dropped). Planning is idempotent through the unique `(customer_id, scenario, dedupe_key)`. A minute sweep (`NotificationsService.run`) plans each enabled scenario's due messages and then drains the queue in the same transaction. The drain:

- drops what is past `expires_at` (`notifications.maxLateHours`), what belongs to a customer who opted out, and what cannot be sent (bot blocked, writing refused);
- sends nothing outside `notifications.quietFromHour` to `quietToHour`; a message planned at night waits and goes at the first drain of the morning;
- counts what each customer was sent today (Tashkent day) and in 7 days against `notifications.limitPerDay` and `limitPerWeek`; when several wait, the order is `SCENARIO_PRIORITY`: what is about to be lost first (certificate, points), then the tier, then the shop's invitations;
- claims each row with a conditional update in the same transaction as its outbox row, so a repeated or concurrent drain sends nothing twice.

## The scenarios

First order (24 h after registering with no order; the welcome points), abandoned cart (3 h, again after 24 h, while nothing was ordered since), set → bottle (7 days after a set is delivered: «which one did you like», the answer goes to the customer's aroma profile), repeat order (20 days after a 10 ml, 60 after 30/50 ml), and the three Club ones that already existed: certificate ending (7 and 1 day), points ending (14 and 3 days), new tier. **These three now go through the queue too** (`ClubNotices`, `announceTierMoves`): the TZ says the reminders count in the limit. «Баллы пришли» is not in the TZ's list and stays a direct message. A customer who stopped the offers therefore also stops the reminders; the points stay visible in the Profile.

## No flood at launch

A scenario looks only at events after the moment its switch was last turned on (`enabledSince`, the setting's `updated_at`), as the Club does. Every scenario is **off** by default. Turning one on never messages the old base.

## The opt-out

`customers.marketing_opt_out_at`. The button under every message (`mkt:off`) sets it and answers once; Profile has the same switch (`GET/PUT /me/marketing`). Opting back in is Profile only.

## The owner's page

Admin «Уведомления» (owner only): each scenario's switch, delay and wording (RU and UZ, stored in `notification_texts`, the i18n text is the default), the limits and quiet hours, and per scenario the counts sent, dropped and pending. Changes are audited with the author.

## Backward compatibility

Migration 0062 only adds (`aroma_profile`, `marketing_messages`, `notification_texts`, `customers.marketing_opt_out_at`). The old code ignores them. The Club's reminders keep their markers (`first_reminder_at`, `expiry_notified_at`), so a rollback sends nothing twice.
