CREATE TYPE "public"."certificate_source" AS ENUM('discovery_order', 'uzum_code');--> statement-breakpoint
CREATE TYPE "public"."points_entry_kind" AS ENUM('earn', 'spend', 'release', 'expire', 'clawback', 'adjust');--> statement-breakpoint
CREATE TYPE "public"."points_lot_kind" AS ENUM('purchase', 'welcome', 'review', 'referral', 'manual');--> statement-breakpoint
CREATE TABLE "certificate_codes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "certificate_codes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"code" text NOT NULL,
	"amount" integer NOT NULL,
	"valid_days" smallint NOT NULL,
	"activation_limit" integer NOT NULL,
	"activations" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "certificate_codes_code_unique" UNIQUE("code"),
	CONSTRAINT "certificate_codes_code_check" CHECK ("certificate_codes"."code" = upper("certificate_codes"."code") and "certificate_codes"."code" <> ''),
	CONSTRAINT "certificate_codes_terms_check" CHECK ("certificate_codes"."amount" > 0 and "certificate_codes"."valid_days" > 0 and "certificate_codes"."activation_limit" > 0 and "certificate_codes"."activations" between 0 and "certificate_codes"."activation_limit")
);
--> statement-breakpoint
CREATE TABLE "certificates" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "certificates_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"customer_id" bigint NOT NULL,
	"source" "certificate_source" NOT NULL,
	"source_order_id" bigint,
	"code_id" bigint,
	"amount" integer NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_by_order_id" bigint,
	"closed_at" timestamp with time zone,
	"first_reminder_at" timestamp with time zone,
	"last_reminder_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "certificates_customer_id_unique" UNIQUE("customer_id"),
	CONSTRAINT "certificates_terms_check" CHECK ("certificates"."amount" > 0 and "certificates"."expires_at" > "certificates"."issued_at"),
	CONSTRAINT "certificates_source_check" CHECK (("certificates"."source" = 'discovery_order') = ("certificates"."source_order_id" is not null) and ("certificates"."source" = 'uzum_code') = ("certificates"."code_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "points_entries" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "points_entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"customer_id" bigint NOT NULL,
	"kind" "points_entry_kind" NOT NULL,
	"delta" integer NOT NULL,
	"lot_id" bigint,
	"order_id" bigint,
	"reason" text,
	"actor_type" "actor_type" NOT NULL,
	"actor_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "points_entries_delta_check" CHECK ("points_entries"."delta" <> 0),
	CONSTRAINT "points_entries_adjust_reason_check" CHECK ("points_entries"."kind" <> 'adjust' or "points_entries"."reason" is not null)
);
--> statement-breakpoint
CREATE TABLE "points_lots" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "points_lots_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"customer_id" bigint NOT NULL,
	"kind" "points_lot_kind" NOT NULL,
	"amount" integer NOT NULL,
	"remaining" integer NOT NULL,
	"percent" smallint,
	"order_id" bigint,
	"review_id" bigint,
	"available_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "points_lots_terms_check" CHECK ("points_lots"."amount" > 0 and "points_lots"."remaining" between 0 and "points_lots"."amount" and "points_lots"."expires_at" > "points_lots"."available_at" and ("points_lots"."percent" is null or "points_lots"."percent" between 1 and 100)),
	CONSTRAINT "points_lots_source_check" CHECK (("points_lots"."kind" <> 'purchase' or "points_lots"."order_id" is not null) and ("points_lots"."kind" <> 'review' or "points_lots"."review_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "club_tier" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "club_tier_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "club_tier_downgrade_notice_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_source_order_id_orders_id_fk" FOREIGN KEY ("source_order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_code_id_certificate_codes_id_fk" FOREIGN KEY ("code_id") REFERENCES "public"."certificate_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_used_by_order_id_orders_id_fk" FOREIGN KEY ("used_by_order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "points_entries" ADD CONSTRAINT "points_entries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "points_entries" ADD CONSTRAINT "points_entries_lot_id_points_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."points_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "points_entries" ADD CONSTRAINT "points_entries_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "points_lots" ADD CONSTRAINT "points_lots_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "points_lots" ADD CONSTRAINT "points_lots_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "points_lots" ADD CONSTRAINT "points_lots_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "certificates_used_by_order_idx" ON "certificates" USING btree ("used_by_order_id") WHERE "certificates"."used_by_order_id" is not null;--> statement-breakpoint
CREATE INDEX "points_entries_customer_idx" ON "points_entries" USING btree ("customer_id","id");--> statement-breakpoint
CREATE INDEX "points_entries_order_idx" ON "points_entries" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "points_lots_customer_idx" ON "points_lots" USING btree ("customer_id","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "points_lots_purchase_order_idx" ON "points_lots" USING btree ("order_id") WHERE "points_lots"."kind" = 'purchase';--> statement-breakpoint
CREATE UNIQUE INDEX "points_lots_review_idx" ON "points_lots" USING btree ("review_id") WHERE "points_lots"."review_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "points_lots_welcome_idx" ON "points_lots" USING btree ("customer_id") WHERE "points_lots"."kind" = 'welcome';