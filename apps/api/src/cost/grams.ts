/**
 * The gram ledger (V2 TZ «учёт в граммах и миллилитрах», 2026-12-03): pure functions.
 *
 * What the shop weighs is the truth, so the ready concentrate, the oil and the ethanol are kept in
 * whole milligrams. A millilitre is only shown: `grams ÷ density`, where the density is the
 * fragrance's own «плотность готового» in whole mg per ml (852 = 0.852 g/ml). A bottle of N ml
 * takes `N × (1 + filling loss) × density` mg off the concentrate; the oil in it is the oil share
 * *by weight* of those grams, the rest is ethanol. Every figure here is an integer unless it is
 * named «Ml» (shown, never stored).
 */

/** Perfume ethanol 96 %: mg per ml (1 l = 807 g). The ethanol store reads in litres at this. */
export const ETHANOL_DENSITY_MG_PER_ML = 807;

/**
 * The density a fragrance starts with (TZ table), whole mg/ml: the finished perfume weighs
 * `1 / (w_oil / ρ_oil + w_ethanol / ρ_ethanol)` for weight shares `w`. `oilDensity` is the
 * oil's estimate in g/ml; the shares are percents by weight (30 / 70).
 */
export function defaultFinishedDensity(
  oilDensity: number,
  oilPercent = 30,
  ethanolPercent = 70,
): number {
  const wOil = oilPercent / 100;
  const wEthanol = ethanolPercent / 100;
  const perMl = wOil / oilDensity + wEthanol / (ETHANOL_DENSITY_MG_PER_ML / 1000);
  return Math.round(1000 / perMl);
}

/** Whole mg a bottle of `ml` takes off the concentrate: `ml × (1 + loss %) × density`, half up. */
export function fillMg(ml: number, densityMgPerMl: number, fillingLossPercent: number): number {
  return Math.round(ml * (1 + fillingLossPercent / 100) * densityMgPerMl);
}

/** Ml that `mg` of finished perfume makes: for display, never stored. */
export const mlFromMg = (mg: number, densityMgPerMl: number): number =>
  densityMgPerMl > 0 ? mg / densityMgPerMl : 0;

/** Whole mg of finished perfume in `ml`. */
export const mgFromMl = (ml: number, densityMgPerMl: number): number =>
  Math.round(ml * densityMgPerMl);

/** Whole bottles `freeMg` fills at `fillMgPerBottle` each; never negative. */
export function availableBottles(freeMg: number, fillMgPerBottle: number): number {
  if (fillMgPerBottle <= 0 || freeMg <= 0) return 0;
  return Math.floor(freeMg / fillMgPerBottle);
}

/** The ethanol (grams, unrounded) that goes with `oilGrams` at the shares by weight: oil × 70 / 30. */
export function ethanolGramsForOil(oilGrams: number, oilPercent = 30, ethanolPercent = 70): number {
  return oilPercent > 0 ? (oilGrams * ethanolPercent) / oilPercent : 0;
}

/** A mixing's result: the concentrate is exactly the oil and the ethanol that were weighed. */
export const mixedConcentrateMg = (oilMg: number, ethanolMg: number): number => oilMg + ethanolMg;

/**
 * What is inside a bottle's `grams`: the oil by its share by weight, the rest ethanol, with that
 * ethanol's ml by its density (it is bought and costed per ml). The two add up to the whole fill.
 */
export function bottleGramsBreakdown(
  fillMgOfBottle: number,
  oilPercent: number,
  ethanolPercent: number,
): { oilMg: number; ethanolMg: number; ethanolMl: number } {
  const share = oilPercent + ethanolPercent;
  const oilMg = share > 0 ? Math.round((fillMgOfBottle * oilPercent) / share) : 0;
  const ethanolMg = fillMgOfBottle - oilMg;
  return { oilMg, ethanolMg, ethanolMl: ethanolMg / ETHANOL_DENSITY_MG_PER_ML };
}

/** The density a fragrance starts with when nothing else says (the `cost.liquid.defaultDensity` setting's own default). */
export const DEFAULT_DENSITY_MG_PER_ML = 853;

/** µl the previous release reads for `mg` of concentrate: a rollback's truth (ADR 0046, dual write). */
export const ulFromMg = (mg: number, densityMgPerMl: number): number =>
  densityMgPerMl > 0 ? Math.round((mg * 1000) / densityMgPerMl) : 0;

/** The two concentrate columns every writer sets together in release N (ADR 0046). */
export const concentrateColumns = (mg: number, densityMgPerMl: number) => ({
  concentrateMg: mg,
  concentrateUl: ulFromMg(mg, densityMgPerMl),
});

/** What a bottle's fill was computed at: kept on the stock move so a return puts back what left. */
export interface FillSpec {
  densityMgPerMl: number;
  lossPercent: number;
}

/**
 * Whether `ml` (as an older client or a typed field gives it, three decimals) is the same
 * concentrate as `mg`: one mg is 0.001 ml, so the ml → mg → ml round trip may be off by one mg.
 */
export const mlMatchesMg = (ml: number, mg: number, densityMgPerMl: number): boolean =>
  Math.abs(Math.round(ml * densityMgPerMl) - mg) <= 1;
