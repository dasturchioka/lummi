import type { OrderCostSnapshot, OrderProfit, SalesChannel } from '@lummi/contracts';
import {
  bottleCost,
  giftSampleCost,
  isBottleMl,
  orderCosts,
  setCost,
  som,
  type CostSettings,
  type SetVialMl,
} from './unit-cost';

/**
 * Order profit (#77) on the cost model's one `orderCosts` (the calculator's, ADR 0040): the order
 * freezes it when its payment is confirmed (`freezeOrderCosts`); the «Рентабельность» page runs it
 * on sales it makes up. Pure: the caller brings the figures and the settings.
 */
export interface SaleCostInput {
  channel: SalesChannel;
  /** Items less the discount, whole so'm; delivery is not in it. */
  revenue: number;
  /** The goods at unit cost (each line's unit cost total × quantity), whole so'm. */
  goods: number;
  /** What the customer actually paid for delivery (Mini App), decided by the order or `quote()`. */
  deliveryPaid: number;
  /** A gift sample's cost when one went in, else 0. */
  giftSample: number;
}

/**
 * A sale's costs and profit in whole so'm: `orderCosts` (mailer, BTS less the delivery the customer
 * paid, online payment or Uzum commission, ad, tax, gift sample) with the delivery fee the order
 * really has, not the calculator's guess from the threshold. Each figure is rounded to whole so'm
 * half up; `cost` is the unrounded cost rounded (ADR 0040's rule: the parts may differ from it by
 * a so'm), profit = revenue − cost, so the figures the owner reads add up to the profit.
 */
export function saleProfit(input: SaleCostInput, s: CostSettings): OrderProfit {
  const app = input.channel === 'miniapp';
  const raw = orderCosts({
    revenue: input.revenue,
    goods: input.goods,
    channel: input.channel,
    giftSample: input.giftSample,
    // the fee is the order's own: never «free from» a threshold here, the order already decided
    delivery: { freeFrom: Number.POSITIVE_INFINITY, customerFee: app ? input.deliveryPaid : 0 },
    settings: s,
  });
  const cost = som(raw.cost);
  const profit = input.revenue - cost;
  return {
    channel: input.channel,
    revenue: input.revenue,
    goods: input.goods,
    mailer: som(raw.mailer),
    btsCharge: app ? s.order.btsCharge : 0,
    deliveryPaid: app ? input.deliveryPaid : 0,
    commissionPercent: app ? s.order.onlinePaymentPercent : s.order.uzumCommissionPercent,
    commission: som(raw.commission),
    adPerSale: som(raw.ad),
    taxPercent: s.order.taxPercent,
    tax: som(raw.tax),
    giftSample: som(raw.gift),
    cost,
    profit,
    margin: input.revenue > 0 ? profit / input.revenue : null,
  };
}

/** What a line sells, for its unit cost: a bottle, or a set's five vials of `ml`. */
export type CostedItem =
  | { kind: 'volume'; fragranceId: number; ml: number }
  | { kind: 'set'; ml: number; fragranceIds: readonly number[] };

/**
 * One unit of a line at unit cost (ADR 0040): a bottle's `bottleCost`, a set's `setCost` over its
 * five fragrances. No oil price, no cost: `unitCost` is null and `missing` names the fragrances
 * without one. A volume or vial size the model has no cost for has none either (never a throw:
 * costing must not stop a payment's confirmation).
 */
export function lineUnitCost(
  item: CostedItem,
  oilPriceOf: (fragranceId: number) => number | null,
  s: CostSettings,
  densityOf: (fragranceId: number) => number | null = () => null,
): { unitCost: number | null; missing: number[] } {
  const ids = item.kind === 'volume' ? [item.fragranceId] : [...item.fragranceIds];
  const prices = ids.map(oilPriceOf);
  const missing = ids.filter((_, i) => prices[i] === null);
  if (missing.length > 0) return { unitCost: null, missing };
  const known = prices as number[];
  if (item.kind === 'volume') {
    return {
      unitCost: isBottleMl(item.ml)
        ? bottleCost(known[0]!, item.ml, s, densityOf(item.fragranceId)).total
        : null,
      missing,
    };
  }
  return {
    unitCost: isSetVialMl(item.ml) ? setCost(known, item.ml, s, ids.map(densityOf)).total : null,
    missing,
  };
}

const isSetVialMl = (ml: number): ml is SetVialMl => ml === 5 || ml === 10 || ml === 30;

/**
 * A sale's cost snapshot (#77, #80): each line at its unit cost (`lineUnitCost`), then
 * `saleProfit` on the sale's channel. The one builder an order's freeze and an Uzum sale share.
 * Pure. A gift sample's line (#79, ADR 0042) is no goods: it costs the calculator's `giftCost` for
 * its own fragrance and goes into the sale's gift sample. The goods are known only when every
 * line's unit cost is: otherwise `profit` is null and `missing` names the fragrances without an oil
 * price (ADR 0040: no oil price, no cost); empty, a line had nothing to cost (`item` null: no
 * fragrance, a size the model has no cost for, a set without its five).
 */
export function costSnapshot(
  lines: readonly { item: CostedItem | null; qty: number; giftSample?: boolean }[],
  sale: Omit<SaleCostInput, 'goods' | 'giftSample'>,
  oil: ReadonlyMap<
    number,
    { name: string; oilPrice: number | null; densityMgPerMl?: number | null }
  >,
  s: CostSettings,
  at: Date,
): { snapshot: OrderCostSnapshot; unitCosts: (number | null)[] } {
  const missing = new Set<number>();
  const oilPriceOf = (id: number) => oil.get(id)?.oilPrice ?? null;
  const densityOf = (id: number) => oil.get(id)?.densityMgPerMl ?? null;
  const unitCosts = lines.map((l) => {
    if (!l.item) return null;
    if (l.giftSample) {
      if (l.item.kind !== 'volume') return null;
      const price = oilPriceOf(l.item.fragranceId);
      if (price === null) missing.add(l.item.fragranceId);
      return price === null ? null : giftSampleCost([price], s, [densityOf(l.item.fragranceId)]);
    }
    const cost = lineUnitCost(l.item, oilPriceOf, s, densityOf);
    cost.missing.forEach((id) => missing.add(id));
    return cost.unitCost;
  });
  const known = unitCosts.every((c) => c !== null);
  const sumOf = (sample: boolean) =>
    lines.reduce((sum, l, i) => (!!l.giftSample === sample ? sum + unitCosts[i]! * l.qty : sum), 0);
  return {
    snapshot: {
      at: at.toISOString(),
      profit: known
        ? saleProfit({ ...sale, goods: sumOf(false), giftSample: sumOf(true) }, s)
        : null,
      missing: [...missing].map((id) => oil.get(id)?.name ?? `#${id}`).sort(),
    },
    unitCosts,
  };
}
