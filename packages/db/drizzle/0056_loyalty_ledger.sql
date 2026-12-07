CREATE TYPE "public"."loyalty_entry_kind" AS ENUM('accrual', 'spend', 'refund_spend', 'expire', 'clawback', 'manual');--> statement-breakpoint
CREATE TYPE "public"."loyalty_lot_kind" AS ENUM('cashback', 'review', 'welcome', 'referral', 'manual');--> statement-breakpoint
CREATE TABLE "loyalty_entries" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "loyalty_entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"customer_id" bigint NOT NULL,
	"lot_id" bigint NOT NULL,
	"kind" "loyalty_entry_kind" NOT NULL,
	"amount" integer NOT NULL,
	"order_id" bigint,
	"actor_type" "actor_type" NOT NULL,
	"actor_id" bigint,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_entries_amount_check" CHECK ("loyalty_entries"."amount" <> 0)
);
--> statement-breakpoint
CREATE TABLE "loyalty_lots" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "loyalty_lots_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"customer_id" bigint NOT NULL,
	"kind" "loyalty_lot_kind" NOT NULL,
	"amount" integer NOT NULL,
	"remaining" integer NOT NULL,
	"available_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"min_order_total" integer,
	"order_id" bigint,
	"accrued_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_lots_amount_check" CHECK ("loyalty_lots"."amount" > 0),
	CONSTRAINT "loyalty_lots_remaining_check" CHECK ("loyalty_lots"."remaining" >= 0 and "loyalty_lots"."remaining" <= "loyalty_lots"."amount"),
	CONSTRAINT "loyalty_lots_min_order_check" CHECK ("loyalty_lots"."min_order_total" is null or "loyalty_lots"."min_order_total" >= 0),
	CONSTRAINT "loyalty_lots_term_check" CHECK ("loyalty_lots"."expires_at" > "loyalty_lots"."available_at")
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "loyalty_tier" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "loyalty_tier_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_lot_id_loyalty_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."loyalty_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_lots" ADD CONSTRAINT "loyalty_lots_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_lots" ADD CONSTRAINT "loyalty_lots_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "loyalty_entries_customer_idx" ON "loyalty_entries" USING btree ("customer_id","id");--> statement-breakpoint
CREATE INDEX "loyalty_entries_lot_idx" ON "loyalty_entries" USING btree ("lot_id");--> statement-breakpoint
CREATE INDEX "loyalty_entries_order_idx" ON "loyalty_entries" USING btree ("order_id","kind") WHERE "loyalty_entries"."order_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_lots_order_kind_idx" ON "loyalty_lots" USING btree ("order_id","kind") WHERE "loyalty_lots"."order_id" is not null;--> statement-breakpoint
CREATE INDEX "loyalty_lots_spend_idx" ON "loyalty_lots" USING btree ("customer_id","expires_at","id") WHERE "loyalty_lots"."remaining" > 0 and "loyalty_lots"."voided_at" is null;--> statement-breakpoint
CREATE INDEX "loyalty_lots_due_idx" ON "loyalty_lots" USING btree ("available_at") WHERE "loyalty_lots"."accrued_at" is null and "loyalty_lots"."voided_at" is null;