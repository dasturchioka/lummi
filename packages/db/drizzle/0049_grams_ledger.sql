ALTER TABLE "fragrances" ADD COLUMN "concentrate_mg" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "fragrances" ADD COLUMN "density_mg_per_ml" integer DEFAULT 853 NOT NULL;--> statement-breakpoint
ALTER TABLE "fragrances" ADD COLUMN "density_source" text DEFAULT 'estimate' NOT NULL;--> statement-breakpoint
ALTER TABLE "fragrances" ADD COLUMN "needs_weighing" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_moves" ADD COLUMN "concentrate_mg" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "fragrances" ADD CONSTRAINT "fragrances_concentrate_mg_check" CHECK ("fragrances"."concentrate_mg" >= 0);--> statement-breakpoint
ALTER TABLE "fragrances" ADD CONSTRAINT "fragrances_density_check" CHECK ("fragrances"."density_mg_per_ml" between 700 and 1100);--> statement-breakpoint
ALTER TABLE "fragrances" ADD CONSTRAINT "fragrances_density_source_check" CHECK ("fragrances"."density_source" in ('estimate', 'measured'));--> statement-breakpoint
-- The gram ledger (ADR 0046). The ALTERs above hold an ACCESS EXCLUSIVE lock on "fragrances" until
-- this transaction commits, so the old API's writes wait instead of landing in µl only. The old
-- columns stay and are still written in this release (a rollback to the previous image reads µl).
DO $ledger$
DECLARE
  oil_pct numeric;
  eth_pct numeric;
  oil_d numeric;
  eth_d numeric;
  factor numeric;
BEGIN
  -- grams per ml of concentrate as the panel shows it today: concentrateGrams(1 ml) in unit-cost.ts, at the stored settings (else their registry defaults)
  SELECT coalesce((SELECT ("value" #>> '{}')::numeric FROM "settings" WHERE "key" = 'cost.liquid.oilPercent'), 30) INTO oil_pct;
  SELECT coalesce((SELECT ("value" #>> '{}')::numeric FROM "settings" WHERE "key" = 'cost.liquid.ethanolPercent'), 70) INTO eth_pct;
  SELECT coalesce((SELECT ("value" #>> '{}')::numeric FROM "settings" WHERE "key" = 'cost.liquid.oilDensity'), 1) INTO oil_d;
  SELECT coalesce((SELECT ("value" #>> '{}')::numeric FROM "settings" WHERE "key" = 'cost.liquid.ethanolDensity'), 0.789) INTO eth_d;
  IF oil_pct IS NULL OR eth_pct IS NULL OR oil_d IS NULL OR eth_d IS NULL
     OR oil_pct <= 0 OR eth_pct <= 0 OR oil_d <= 0 OR eth_d <= 0 THEN
    RAISE EXCEPTION 'gram ledger backfill: a cost.liquid setting is missing or not positive (oilPercent %, ethanolPercent %, oilDensity %, ethanolDensity %)',
      oil_pct, eth_pct, oil_d, eth_d;
  END IF;
  factor := oil_pct / 100 * oil_d + eth_pct / 100 * eth_d;
  IF factor <= 0 THEN
    RAISE EXCEPTION 'gram ledger backfill: factor % is not positive', factor;
  END IF;

  -- 1 µl of concentrate weighs `factor` mg: the grams the panel shows today, in whole milligrams
  UPDATE "fragrances" SET "concentrate_mg" = round("concentrate_ul" * factor)::bigint;
  -- a count that predates the ledger is weighed again on the transition day («Пересчитайте»)
  UPDATE "fragrances" SET "needs_weighing" = true WHERE "concentrate_mg" > 0;
  -- the history, converted by the same factor
  UPDATE "stock_moves" SET "concentrate_mg" = round("concentrate_ul" * factor)::bigint WHERE "concentrate_ul" <> 0;
  -- each fragrance whose converted moves do not add up to its balance gets one line with the residue only
  INSERT INTO "stock_moves" ("fragrance_id", "kind", "concentrate_mg", "details", "actor_type")
  SELECT f."id", 'correction', f."concentrate_mg" - coalesce(m."mg", 0),
    jsonb_build_object('source', 'migration', 'ledger', 'grams', 'factorMgPerUl', factor), 'system'
  FROM "fragrances" f
  LEFT JOIN (SELECT "fragrance_id", sum("concentrate_mg") AS "mg" FROM "stock_moves" WHERE "fragrance_id" IS NOT NULL GROUP BY "fragrance_id") m
    ON m."fragrance_id" = f."id"
  WHERE f."concentrate_mg" - coalesce(m."mg", 0) <> 0
  ORDER BY f."id";

  -- 96 % ethanol (TZ): read by the ledger after the backfill above used the old value
  INSERT INTO "settings" ("key", "value") VALUES ('cost.liquid.ethanolDensity', to_jsonb(0.807::numeric))
  ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value", "updated_at" = now();
END
$ledger$;
