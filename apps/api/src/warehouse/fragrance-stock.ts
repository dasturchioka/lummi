import { round3, type FragranceStock } from '@lummi/contracts';
import { VOLUMES_ML } from '@lummi/contracts/constants';
import {
  and,
  fragrances,
  inArray,
  isNull,
  oilReceipts,
  sellableVolume,
  volumes,
  type DbOrTx,
} from '@lummi/db';
import { available, belowReserve, bottlesOf, readLiquidStock } from '../catalog/catalog.service';
import { fillMg } from '../cost/grams';
import { concentrateCost, type CostSettings } from '../cost/unit-cost';
import { readCostSettings } from '../cost/cost-settings';
import { readSettings } from '../settings/settings.service';
import {
  concentrateLevel,
  gramsFromMg,
  mlFromMg,
  stockLevelOf,
  oilValue,
  type OilReceiptPrice,
} from './oil';

/** What every stock summary needs, read once per request. */
export interface StockContext {
  costs: CostSettings;
  /** The settings `stock.lowConcentrateMl` and `stock.lowOilGrams` (ADR 0043). */
  lowConcentrateMl: number;
  lowOilGrams: number;
  /** The owner sees stock values; a manager does not (ADR 0041). */
  withValue: boolean;
}

export async function readStockContext(tx: DbOrTx, withValue: boolean): Promise<StockContext> {
  const costs = await readCostSettings(tx);
  const s = await readSettings(tx, ['stock.lowConcentrateMl', 'stock.lowOilGrams']);
  return {
    costs,
    lowConcentrateMl: s['stock.lowConcentrateMl'],
    lowOilGrams: s['stock.lowOilGrams'],
    withValue,
  };
}

/** The smallest bottle the shop sells: the low-concentrate warning's «none» is «can't fill one». */
const SMALLEST_SOLD_ML = Math.min(...VOLUMES_ML);

/**
 * One fragrance's stock as the panel shows it (ADR 0043): the ready concentrate, its reserve and
 * what is free, the bottles that fills per sold volume, the oil in grams and ml with their levels,
 * and for the owner the stock at cost: the oil at the average landed price of its standing oil
 * receipts, the concentrate at the cost model's liquid per ml (unknown without an oil price).
 */
export function fragranceStock(
  f: {
    id: number;
    oilMg: number;
    oilPrice: number | null;
    concentrateMg: number;
    densityMgPerMl: number;
    densitySource: 'estimate' | 'measured';
    needsWeighing: boolean;
    lowOilGrams: number | null;
  },
  reservedMg: number,
  soldMls: readonly number[],
  receipts: readonly OilReceiptPrice[],
  ctx: StockContext,
  /** Draft oil receipts waiting for the owner (#78). */
  drafts = 0,
): FragranceStock {
  const l = ctx.costs.liquid;
  const freeMg = available(f.concentrateMg, reservedMg);
  const d = f.densityMgPerMl;
  const fill = (ml: number) => fillMg(ml, d, l.fillingLossPercent);
  const oilGrams = gramsFromMg(f.oilMg);
  // the fragrance's own threshold, else the setting
  const oilThreshold = f.lowOilGrams ?? ctx.lowOilGrams;
  let value: FragranceStock['value'] = null;
  if (ctx.withValue) {
    const oil = oilValue(f.oilMg, receipts);
    const concentrate =
      f.concentrateMg === 0
        ? 0
        : f.oilPrice === null
          ? null
          : Math.round(concentrateCost(f.oilPrice, mlFromMg(f.concentrateMg, d), ctx.costs));
    value = { oil, concentrate, total: concentrate === null ? null : oil + concentrate };
  }
  return {
    fragranceId: f.id,
    concentrateMl: round3(mlFromMg(f.concentrateMg, d)),
    concentrateGrams: round3(gramsFromMg(f.concentrateMg)),
    concentrateMg: f.concentrateMg,
    densityMgPerMl: d,
    densitySource: f.densitySource,
    needsWeighing: f.needsWeighing,
    reservedMl: round3(mlFromMg(reservedMg, d)),
    reservedGrams: round3(gramsFromMg(reservedMg)),
    availableMl: round3(mlFromMg(freeMg, d)),
    belowReserve: belowReserve(f.concentrateMg, reservedMg),
    level: concentrateLevel(
      freeMg,
      fill(SMALLEST_SOLD_ML),
      mlFromMg(freeMg, d),
      ctx.lowConcentrateMl,
    ),
    bottles: [...soldMls]
      .sort((a, b) => a - b)
      .map((ml) => ({ ml, available: bottlesOf(freeMg, fill(ml)) })),
    oilGrams,
    lowOilGrams: oilThreshold,
    oilLevel: stockLevelOf(oilGrams, oilThreshold),
    value,
    drafts,
  };
}

/** The stock of several fragrances (the stock page, the export), in four reads. */
export async function fragranceStocks(
  tx: DbOrTx,
  ids: readonly number[],
  ctx: StockContext,
): Promise<Map<number, FragranceStock>> {
  if (ids.length === 0) return new Map();
  const list = [...ids];
  const rows = await tx
    .select({
      id: fragrances.id,
      oilMg: fragrances.oilMg,
      oilPrice: fragrances.oilPrice,
      concentrateMg: fragrances.concentrateMg,
      densityMgPerMl: fragrances.densityMgPerMl,
      densitySource: fragrances.densitySource,
      needsWeighing: fragrances.needsWeighing,
      lowOilGrams: fragrances.lowOilGrams,
    })
    .from(fragrances)
    .where(inArray(fragrances.id, list));
  const stock = await readLiquidStock(tx, list);
  const vols = await tx
    .select({ fragranceId: volumes.fragranceId, ml: volumes.ml })
    .from(volumes)
    .where(and(inArray(volumes.fragranceId, list), sellableVolume()));
  const live = await tx
    .select({
      fragranceId: oilReceipts.fragranceId,
      draft: oilReceipts.draft,
      oilMg: oilReceipts.oilMg,
      pricePerGram: oilReceipts.pricePerGram,
      discountPercent: oilReceipts.discountPercent,
      importPercent: oilReceipts.importPercent,
    })
    .from(oilReceipts)
    .where(and(inArray(oilReceipts.fragranceId, list), isNull(oilReceipts.voidedAt)));
  return new Map(
    rows.map((f) => [
      f.id,
      fragranceStock(
        f,
        stock.of(f.id).reservedMg,
        vols.filter((v) => v.fragranceId === f.id).map((v) => v.ml),
        ctx.withValue ? live.filter((r) => r.fragranceId === f.id && !r.draft) : [],
        ctx,
        ctx.withValue ? live.filter((r) => r.fragranceId === f.id && r.draft).length : 0,
      ),
    ]),
  );
}
