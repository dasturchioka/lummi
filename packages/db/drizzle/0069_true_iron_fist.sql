CREATE TABLE "picker_sessions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "picker_sessions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"customer_id" bigint NOT NULL,
	"answers" jsonb NOT NULL,
	"question" text,
	"picks" jsonb NOT NULL,
	"ai_calls" integer DEFAULT 0 NOT NULL,
	"ai_cost_som" integer DEFAULT 0 NOT NULL,
	"refinements" integer DEFAULT 0 NOT NULL,
	"lang" "language" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "picker_sessions" ADD CONSTRAINT "picker_sessions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "picker_sessions_customer_idx" ON "picker_sessions" USING btree ("customer_id","id");--> statement-breakpoint
CREATE INDEX "picker_sessions_updated_idx" ON "picker_sessions" USING btree ("updated_at");