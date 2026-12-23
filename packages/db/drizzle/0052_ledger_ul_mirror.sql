-- ADR 0046: the µl mirror starts in step with the grams. Migration 0047 converted the old µl count
-- to mg at the settings' factor and left `concentrate_ul` alone, so the deploy's resync would read
-- the difference as a rollback's stray write and overwrite the grams. The mirror is the ml the
-- panel shows now (mg ÷ density), the same thing the resync's last step writes.
UPDATE "fragrances"
SET "concentrate_ul" = round("concentrate_mg"::numeric * 1000 / "density_mg_per_ml")::bigint
WHERE "concentrate_ul" <> round("concentrate_mg"::numeric * 1000 / "density_mg_per_ml")::bigint;
