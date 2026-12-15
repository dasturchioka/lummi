CREATE TYPE "public"."marketing_expense_type" AS ENUM('ads', 'blogger_fee', 'shoot', 'agency', 'samples', 'print', 'blogger_gift', 'other');--> statement-breakpoint
CREATE TYPE "public"."marketing_channel" AS ENUM('instagram_ads', 'blogger', 'telegram_channel', 'broadcast', 'qr', 'other');--> statement-breakpoint
CREATE TABLE "marketing_campaigns" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "marketing_campaigns_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"channel" "marketing_channel" NOT NULL,
	"starts_on" date,
	"ends_on" date,
	"planned_budget" integer DEFAULT 0 NOT NULL,
	"comment" text,
	"promo_code_id" bigint,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketing_campaigns_budget_check" CHECK ("marketing_campaigns"."planned_budget" >= 0),
	CONSTRAINT "marketing_campaigns_dates_check" CHECK ("marketing_campaigns"."starts_on" is null or "marketing_campaigns"."ends_on" is null or "marketing_campaigns"."ends_on" >= "marketing_campaigns"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "marketing_expenses" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "marketing_expenses_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"spent_on" date NOT NULL,
	"amount" integer NOT NULL,
	"campaign_id" bigint,
	"type" "marketing_expense_type" NOT NULL,
	"comment" text,
	"gift" jsonb,
	"created_by" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketing_expenses_amount_check" CHECK ("marketing_expenses"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "campaign_links" ADD COLUMN "campaign_id" bigint;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "first_campaign_id" bigint;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "marketing_campaign_id" bigint;--> statement-breakpoint
ALTER TABLE "marketing_campaigns" ADD CONSTRAINT "marketing_campaigns_promo_code_id_promo_codes_id_fk" FOREIGN KEY ("promo_code_id") REFERENCES "public"."promo_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_expenses" ADD CONSTRAINT "marketing_expenses_campaign_id_marketing_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."marketing_campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_expenses" ADD CONSTRAINT "marketing_expenses_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_campaigns_promo_idx" ON "marketing_campaigns" USING btree ("promo_code_id") WHERE "marketing_campaigns"."promo_code_id" is not null;--> statement-breakpoint
CREATE INDEX "marketing_expenses_day_idx" ON "marketing_expenses" USING btree ("spent_on");--> statement-breakpoint
CREATE INDEX "marketing_expenses_campaign_idx" ON "marketing_expenses" USING btree ("campaign_id");--> statement-breakpoint
ALTER TABLE "campaign_links" ADD CONSTRAINT "campaign_links_campaign_id_marketing_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."marketing_campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_first_campaign_id_marketing_campaigns_id_fk" FOREIGN KEY ("first_campaign_id") REFERENCES "public"."marketing_campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_marketing_campaign_id_marketing_campaigns_id_fk" FOREIGN KEY ("marketing_campaign_id") REFERENCES "public"."marketing_campaigns"("id") ON DELETE no action ON UPDATE no action;