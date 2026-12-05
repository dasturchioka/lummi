-- ADR 0046, V2 TZ: the oil's share is 30 % and the spirit's 70 % by weight, the temporary volume
-- shares of 2026-12-03 (26.1 / 73.9 % with an oil density of 0.98) go, and the oil's low threshold
-- is read in grams (300). The cost model now takes grams from the density of the finished perfume.
INSERT INTO "settings" ("key", "value") VALUES
  ('cost.liquid.oilPercent', to_jsonb(30::numeric)),
  ('cost.liquid.ethanolPercent', to_jsonb(70::numeric))
ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value", "updated_at" = now();
--> statement-breakpoint
DELETE FROM "settings" WHERE "key" IN ('cost.liquid.oilDensity', 'stock.lowOilMl');
