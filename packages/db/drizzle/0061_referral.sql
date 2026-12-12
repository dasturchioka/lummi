CREATE TYPE "public"."referral_attempt_reason" AS ENUM('unknown_code', 'self', 'has_orders', 'already_invited', 'same_phone', 'same_recipient', 'same_point', 'monthly_limit', 'disabled');--> statement-breakpoint
CREATE TABLE "referral_attempts" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "referral_attempts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"inviter_id" bigint,
	"invitee_id" bigint NOT NULL,
	"code" text NOT NULL,
	"reason" "referral_attempt_reason" NOT NULL,
	"order_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referrals" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "referrals_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"inviter_id" bigint NOT NULL,
	"invitee_id" bigint NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"gift_amount" integer NOT NULL,
	"gift_min_order" integer NOT NULL,
	"gift_expires_at" timestamp with time zone NOT NULL,
	"gift_used_by_order_id" bigint,
	"gift_closed_at" timestamp with time zone,
	"reward_lot_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referrals_invitee_id_unique" UNIQUE("invitee_id"),
	CONSTRAINT "referrals_terms_check" CHECK ("referrals"."gift_amount" > 0 and "referrals"."gift_min_order" >= 0 and "referrals"."gift_expires_at" > "referrals"."opened_at" and "referrals"."inviter_id" <> "referrals"."invitee_id")
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "referral_code" text;--> statement-breakpoint
ALTER TABLE "referral_attempts" ADD CONSTRAINT "referral_attempts_inviter_id_customers_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_attempts" ADD CONSTRAINT "referral_attempts_invitee_id_customers_id_fk" FOREIGN KEY ("invitee_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_attempts" ADD CONSTRAINT "referral_attempts_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_inviter_id_customers_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_invitee_id_customers_id_fk" FOREIGN KEY ("invitee_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_gift_used_by_order_id_orders_id_fk" FOREIGN KEY ("gift_used_by_order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_reward_lot_id_points_lots_id_fk" FOREIGN KEY ("reward_lot_id") REFERENCES "public"."points_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "referral_attempts_created_idx" ON "referral_attempts" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "referrals_inviter_idx" ON "referrals" USING btree ("inviter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "referrals_used_by_order_idx" ON "referrals" USING btree ("gift_used_by_order_id") WHERE "referrals"."gift_used_by_order_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "points_lots_referral_order_idx" ON "points_lots" USING btree ("order_id") WHERE "points_lots"."kind" = 'referral';--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_referral_code_unique" UNIQUE("referral_code");