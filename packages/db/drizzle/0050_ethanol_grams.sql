ALTER TABLE "consumables" DROP CONSTRAINT "consumables_link_check";
--> statement-breakpoint
ALTER TABLE "consumables" ALTER COLUMN "unit" SET DATA TYPE text;
--> statement-breakpoint
-- ADR 0046: the ethanol is kept and weighed in grams (1 l of 96 % = 807 g). The balance and its
-- history deltas (ml) become grams at the ethanol density setting (0.807 after 0047).
DO $ethanol$
DECLARE
  d numeric;
  e record;
BEGIN
  SELECT coalesce((SELECT ("value" #>> '{}')::numeric FROM "settings" WHERE "key" = 'cost.liquid.ethanolDensity'), 0.807) INTO d;
  IF d IS NULL OR d <= 0 THEN
    RAISE EXCEPTION 'ethanol grams: cost.liquid.ethanolDensity % is not positive', d;
  END IF;
  FOR e IN SELECT "id" FROM "consumables" WHERE "use" = 'ethanol' AND "unit" = 'ml' LOOP
    UPDATE "stock_moves"
      SET "consumables" = jsonb_set("consumables", ARRAY[e.id::text], to_jsonb(round(("consumables" ->> e.id::text)::numeric * d)::bigint))
      WHERE "consumables" ? e.id::text;
    -- what a move found short is recorded on it (details.short.consumables, positive ml)
    UPDATE "stock_moves"
      SET "details" = jsonb_set("details", ARRAY['short', 'consumables', e.id::text], to_jsonb(round(("details" #>> ARRAY['short', 'consumables', e.id::text])::numeric * d)::bigint))
      WHERE "details" #> ARRAY['short', 'consumables'] ? e.id::text;
  END LOOP;
  UPDATE "consumables" SET "on_hand" = round("on_hand" * d)::int, "low_threshold" = round("low_threshold" * d)::int, "unit" = 'g'
    WHERE "use" = 'ethanol' AND "unit" = 'ml';
END
$ethanol$;
--> statement-breakpoint
ALTER TABLE "consumables" ADD CONSTRAINT "consumables_link_check" CHECK (("consumables"."use" = 'flacon' and "consumables"."ml" in (5, 10, 30, 50) and "consumables"."unit" = 'pcs')
        or ("consumables"."use" = 'box' and "consumables"."ml" in (10, 30, 50) and "consumables"."unit" = 'pcs')
        or ("consumables"."use" = 'ethanol' and "consumables"."ml" is null and "consumables"."unit" = 'g')
        or ("consumables"."use" = 'other' and "consumables"."ml" is null));
--> statement-breakpoint
DROP TYPE "public"."consumable_unit";
