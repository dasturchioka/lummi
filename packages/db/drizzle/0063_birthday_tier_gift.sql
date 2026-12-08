ALTER TABLE "birthday_coupons" DROP CONSTRAINT "birthday_coupons_terms_check";--> statement-breakpoint
ALTER TABLE "birthday_coupons" ADD COLUMN "fixed_amount" integer;--> statement-breakpoint
ALTER TABLE "birthday_coupons" ADD CONSTRAINT "birthday_coupons_terms_check" CHECK ("birthday_coupons"."max_amount" >= 0 and "birthday_coupons"."expires_at" > "birthday_coupons"."issued_at" and (
        ("birthday_coupons"."fixed_amount" is null and "birthday_coupons"."percent" between 1 and 100)
        or ("birthday_coupons"."fixed_amount" > 0 and "birthday_coupons"."percent" = 0)));