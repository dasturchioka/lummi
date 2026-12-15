-- The customer (2026-12-06): the low-oil threshold must be individual per fragrance. A nullable
-- column: null keeps the setting `stock.lowOilGrams`, so the release before this one is unaffected.
ALTER TABLE "fragrances" ADD COLUMN "low_oil_grams" integer;--> statement-breakpoint
ALTER TABLE "fragrances" ADD CONSTRAINT "fragrances_low_oil_check" CHECK ("fragrances"."low_oil_grams" is null or "fragrances"."low_oil_grams" >= 1);
