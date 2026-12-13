ALTER TABLE "points_lots" ADD COLUMN "expiry_last_notified_at" timestamp with time zone;--> statement-breakpoint
-- TZ Etap 2 §2.4: two warnings, 14 and 3 days before. A first warning still stored at the old
-- single 7 days moves to 14; any other number the owner set stays.
UPDATE "settings" SET "value" = '14'::jsonb, "updated_at" = now()
WHERE "key" = 'club.pointsExpiryWarnDays' AND "value" = '7'::jsonb;
