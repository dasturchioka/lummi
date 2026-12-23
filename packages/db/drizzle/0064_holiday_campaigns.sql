CREATE TABLE "holiday_campaigns" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "holiday_campaigns_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"audience" text NOT NULL,
	"audience_days" smallint,
	"audience_type" text,
	"benefit" text NOT NULL,
	"value" integer NOT NULL,
	"max_discount" integer,
	"min_order_total" integer,
	"text_ru" text NOT NULL,
	"text_uz" text NOT NULL,
	"launched_at" timestamp with time zone,
	"launched_by" bigint,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "holiday_campaigns_terms_check" CHECK ("holiday_campaigns"."ends_on" >= "holiday_campaigns"."starts_on"
        and "holiday_campaigns"."audience" in ('all', 'bought', 'not_bought')
        and ("holiday_campaigns"."audience" = 'all') = ("holiday_campaigns"."audience_days" is null)
        and ("holiday_campaigns"."audience_type" is null or "holiday_campaigns"."audience_type" in ('homme', 'femme', 'unisex'))
        and (("holiday_campaigns"."benefit" = 'percent' and "holiday_campaigns"."value" between 1 and 100)
          or ("holiday_campaigns"."benefit" = 'fixed' and "holiday_campaigns"."value" > 0)))
);
--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "customer_id" bigint;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "holiday_campaign_id" bigint;--> statement-breakpoint
ALTER TABLE "holiday_campaigns" ADD CONSTRAINT "holiday_campaigns_launched_by_staff_id_fk" FOREIGN KEY ("launched_by") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holiday_campaigns" ADD CONSTRAINT "holiday_campaigns_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_holiday_campaign_id_holiday_campaigns_id_fk" FOREIGN KEY ("holiday_campaign_id") REFERENCES "public"."holiday_campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "promo_codes_holiday_customer_idx" ON "promo_codes" USING btree ("holiday_campaign_id","customer_id") WHERE "promo_codes"."holiday_campaign_id" is not null;