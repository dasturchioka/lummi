CREATE TABLE "aroma_profile" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "aroma_profile_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"customer_id" bigint NOT NULL,
	"fragrance_id" bigint NOT NULL,
	"source" text NOT NULL,
	"chosen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketing_messages" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "marketing_messages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"customer_id" bigint NOT NULL,
	"scenario" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"planned_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"sent_at" timestamp with time zone,
	"dropped_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketing_messages_status_check" CHECK ("marketing_messages"."status" in ('pending', 'sent', 'dropped')),
	CONSTRAINT "marketing_messages_state_check" CHECK (("marketing_messages"."status" = 'sent') = ("marketing_messages"."sent_at" is not null) and ("marketing_messages"."status" = 'dropped') = ("marketing_messages"."dropped_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "notification_texts" (
	"scenario" text PRIMARY KEY NOT NULL,
	"text_ru" text NOT NULL,
	"text_uz" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "marketing_opt_out_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "aroma_profile" ADD CONSTRAINT "aroma_profile_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aroma_profile" ADD CONSTRAINT "aroma_profile_fragrance_id_fragrances_id_fk" FOREIGN KEY ("fragrance_id") REFERENCES "public"."fragrances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_messages" ADD CONSTRAINT "marketing_messages_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "aroma_profile_customer_fragrance_idx" ON "aroma_profile" USING btree ("customer_id","fragrance_id");--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_messages_dedupe_idx" ON "marketing_messages" USING btree ("customer_id","scenario","dedupe_key");--> statement-breakpoint
CREATE INDEX "marketing_messages_pending_idx" ON "marketing_messages" USING btree ("planned_at") WHERE "marketing_messages"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "marketing_messages_sent_idx" ON "marketing_messages" USING btree ("customer_id","sent_at") WHERE "marketing_messages"."status" = 'sent';