-- ADR 0046, V2 TZ: the oil's share is 30 % and the spirit's 70 % by weight, the temporary volume
-- shares of 2026-12-03 (26.1 / 73.9 % with an oil density of 0.98) go, and the oil's low threshold
-- is read in grams (300). The cost model now takes grams from the density of the finished perfume.
INSERT INTO "settings" ("key", "value") VALUES
  ('cost.liquid.oilPercent', to_jsonb(30::numeric)),
  ('cost.liquid.ethanolPercent', to_jsonb(70::numeric))
ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value", "updated_at" = now();
--> statement-breakpoint
-- an owner's low-oil threshold in ml becomes grams at the oil density he had set (default 1), so it
-- is not lost to the 300 g default; a threshold already set in grams wins
INSERT INTO "settings" ("key", "value")
SELECT 'stock.lowOilGrams',
  to_jsonb(round((l."value" #>> '{}')::numeric * coalesce((d."value" #>> '{}')::numeric, 1)))
FROM "settings" l
LEFT JOIN "settings" d ON d."key" = 'cost.liquid.oilDensity'
WHERE l."key" = 'stock.lowOilMl'
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
DELETE FROM "settings" WHERE "key" IN ('cost.liquid.oilDensity', 'stock.lowOilMl');
