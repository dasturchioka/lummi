ALTER TABLE "broadcasts" ADD COLUMN "campaign_id" bigint;--> statement-breakpoint
ALTER TABLE "holiday_campaigns" ADD COLUMN "campaign_id" bigint;--> statement-breakpoint
ALTER TABLE "broadcasts" ADD CONSTRAINT "broadcasts_campaign_id_marketing_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."marketing_campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holiday_campaigns" ADD CONSTRAINT "holiday_campaigns_campaign_id_marketing_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."marketing_campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "broadcasts_campaign_idx" ON "broadcasts" USING btree ("campaign_id") WHERE "broadcasts"."campaign_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "holiday_campaigns_campaign_idx" ON "holiday_campaigns" USING btree ("campaign_id") WHERE "holiday_campaigns"."campaign_id" is not null;