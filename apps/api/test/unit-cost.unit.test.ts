import { describe, expect, it } from 'vitest';
import {
  bottleCost,
  concentrateCost,
  concentrateCostByMass,
  defaultCostSettings,
  fillUl,
  giftSampleCost,
  landedOilPrice,
  liquidNeeded,
  mixNeeds,
  orderCosts,
  setCost,
  withDensity,
  type CostSettings,
} from '../src/cost/unit-cost';
import { calculatorP0 } from './harness/calculator';

/**
 * Seam 2 (ADR 0028), the cost model (ADR 0040). Every expected figure is the customer's calculator
 * itself: its `unit`, `setUnit` and `giftCost` run on its own `P0` (and once on other values) with
 * the made-up oil prices below, each figure rounded to whole so'm as the calculator shows it.
 * Never recomputed here.
 */

/**
 * Oil prices, so'm per gram before the supplier discount: made up (the customer's real prices stay
 * off the repository), each run through the calculator to get the figures below.
 */
const A = 3950;
const B = 2150;
const C = 9150;
/** The five vials of a set. */
const SET_PICK = [2050, 2450, 2850, 2650, 2750];
/** The fragrances a gift sample's cost averages over. */
const GIFT_LIST = [1950, 2350, 3350, 4150, 5550, 7150];

/** Every setting off its default, so a value read from the wrong setting shows. */
const OTHER: CostSettings = {
  liquid: {
    usdRate: 12_000,
    oilPercent: 25,
    ethanolPercent: 75,
    oilDiscountPercent: 10,
    ethanolPerLitre: 160_000,
    // 25 / 75 % by weight at a perfume of 0.95 g/ml and an ethanol of 0.95 g/ml: the old reading
    // (25 % oil at 0.95 g/ml, 75 % ethanol by volume)
    defaultDensity: 0.95,
    ethanolDensity: 0.95,
    fixativePerMl: 300,
    fillingLossPercent: 4,
    oilImportPercent: 5,
  },
  packaging: {
    bottle: { 5: 2100, 10: 2500, 30: 6200, 50: 7300 },
    label: 600,
    spray: 800,
    filling: 1200,
    box: { 10: 5100, 30: 6000, 50: 7000 },
    setBox: { 5: 4000, 10: 6500, 30: 7500 },
    insert: 1200,
    defectPercent: 3,
  },
  order: { ...calculatorP0().order, giftSampleMl: 3 },
};

describe("bottle cost at the default settings (the calculator's P0)", () => {
  it.each([
    [
      A,
      5,
      {
        oil: 5720,
        ethanol: 541,
        bottle: 2000,
        label: 500,
        spray: 0,
        filling: 1000,
        box: 0,
        insert: 0,
        base: 9761,
        defect: 195,
        total: 9956,
      },
    ],
    [
      A,
      10,
      {
        oil: 11440,
        ethanol: 1082,
        bottle: 2000,
        label: 500,
        spray: 0,
        filling: 1000,
        box: 5000,
        insert: 1000,
        base: 22022,
        defect: 440,
        total: 22462,
      },
    ],
    [
      A,
      30,
      {
        oil: 34321,
        ethanol: 3245,
        bottle: 6000,
        label: 500,
        spray: 0,
        filling: 1000,
        box: 5000,
        insert: 1000,
        base: 51065,
        defect: 1021,
        total: 52086,
      },
    ],
    [
      A,
      50,
      {
        oil: 57201,
        ethanol: 5408,
        bottle: 7000,
        label: 500,
        spray: 0,
        filling: 1000,
        box: 5000,
        insert: 1000,
        base: 77109,
        defect: 1542,
        total: 78651,
      },
    ],
    [
      B,
      5,
      {
        oil: 3113,
        ethanol: 541,
        bottle: 2000,
        label: 500,
        spray: 0,
        filling: 1000,
        box: 0,
        insert: 0,
        base: 7154,
        defect: 143,
        total: 7297,
      },
    ],
    // the parts round on their own: 16 808 + 336 shows 17 144, the total is 17 145
    [
      B,
      10,
      {
        oil: 6227,
        ethanol: 1082,
        bottle: 2000,
        label: 500,
        spray: 0,
        filling: 1000,
        box: 5000,
        insert: 1000,
        base: 16808,
        defect: 336,
        total: 17145,
      },
    ],
    [
      B,
      30,
      {
        oil: 18681,
        ethanol: 3245,
        bottle: 6000,
        label: 500,
        spray: 0,
        filling: 1000,
        box: 5000,
        insert: 1000,
        base: 35425,
        defect: 709,
        total: 36134,
      },
    ],
    [
      B,
      50,
      {
        oil: 31135,
        ethanol: 5408,
        bottle: 7000,
        label: 500,
        spray: 0,
        filling: 1000,
        box: 5000,
        insert: 1000,
        base: 51042,
        defect: 1021,
        total: 52063,
      },
    ],
    [
      C,
      5,
      {
        oil: 13250,
        ethanol: 541,
        bottle: 2000,
        label: 500,
        spray: 0,
        filling: 1000,
        box: 0,
        insert: 0,
        base: 17291,
        defect: 346,
        total: 17637,
      },
    ],
    [
      C,
      10,
      {
        oil: 26501,
        ethanol: 1082,
        bottle: 2000,
        label: 500,
        spray: 0,
        filling: 1000,
        box: 5000,
        insert: 1000,
        base: 37082,
        defect: 742,
        total: 37824,
      },
    ],
    [
      C,
      30,
      {
        oil: 79502,
        ethanol: 3245,
        bottle: 6000,
        label: 500,
        spray: 0,
        filling: 1000,
        box: 5000,
        insert: 1000,
        base: 96247,
        defect: 1925,
        total: 98172,
      },
    ],
    [
      C,
      50,
      {
        oil: 132504,
        ethanol: 5408,
        bottle: 7000,
        label: 500,
        spray: 0,
        filling: 1000,
        box: 5000,
        insert: 1000,
        base: 152411,
        defect: 3048,
        total: 155459,
      },
    ],
  ] as const)("oil %i so'm/g, %i ml", (oilPrice, ml, expected) => {
    expect(bottleCost(oilPrice, ml, calculatorP0())).toEqual(expected);
  });
});

describe('set cost at the default settings: five vials, one set box, one QR card, defect on top', () => {
  it('Discovery Set 5 × 5 ml', () => {
    expect(setCost(SET_PICK, 5, calculatorP0())).toEqual({
      oil: 18464,
      ethanol: 2704,
      bottle: 10000,
      label: 2500,
      spray: 0,
      filling: 5000,
      box: 5000,
      insert: 1000,
      base: 44667,
      defect: 893,
      total: 45561,
    });
  });
  it('Discovery Set 5 × 10 ml', () => {
    expect(setCost(SET_PICK, 10, calculatorP0())).toEqual({
      oil: 36927,
      ethanol: 5408,
      bottle: 10000,
      label: 2500,
      spray: 0,
      filling: 5000,
      box: 5000,
      insert: 1000,
      base: 65835,
      defect: 1317,
      total: 67151,
    });
  });
});

describe('gift sample: the average 5 ml vial over the fragrances, scaled to the sample, plus a QR card', () => {
  it('5 ml at the default settings', () => {
    expect(giftSampleCost(GIFT_LIST, calculatorP0())).toBe(11_153);
  });
  it('3 ml at other settings', () => {
    expect(giftSampleCost(GIFT_LIST, OTHER)).toBe(10_336);
  });
  it('nothing to average over: no cost', () => {
    expect(giftSampleCost([], calculatorP0())).toBeNull();
  });
});

describe('every setting off its default: each value reaches its own part', () => {
  it.each([
    [
      A,
      5,
      {
        oil: 4610,
        ethanol: 2184,
        bottle: 2100,
        label: 600,
        spray: 800,
        filling: 1200,
        box: 0,
        insert: 0,
        base: 11494,
        defect: 345,
        total: 11839,
      },
    ],
    [
      A,
      10,
      {
        oil: 9220,
        ethanol: 4368,
        bottle: 2500,
        label: 600,
        spray: 800,
        filling: 1200,
        box: 5100,
        insert: 1200,
        base: 24988,
        defect: 750,
        total: 25738,
      },
    ],
    [
      A,
      30,
      {
        oil: 27660,
        ethanol: 13104,
        bottle: 6200,
        label: 600,
        spray: 800,
        filling: 1200,
        box: 6000,
        insert: 1200,
        base: 56764,
        defect: 1703,
        total: 58467,
      },
    ],
    [
      A,
      50,
      {
        oil: 46099,
        ethanol: 21840,
        bottle: 7300,
        label: 600,
        spray: 800,
        filling: 1200,
        box: 7000,
        insert: 1200,
        base: 86039,
        defect: 2581,
        total: 88621,
      },
    ],
    [
      B,
      30,
      {
        oil: 15055,
        ethanol: 13104,
        bottle: 6200,
        label: 600,
        spray: 800,
        filling: 1200,
        box: 6000,
        insert: 1200,
        base: 44159,
        defect: 1325,
        total: 45484,
      },
    ],
    [
      C,
      50,
      {
        oil: 106787,
        ethanol: 21840,
        bottle: 7300,
        label: 600,
        spray: 800,
        filling: 1200,
        box: 7000,
        insert: 1200,
        base: 146727,
        defect: 4402,
        total: 151129,
      },
    ],
  ] as const)("bottle: oil %i so'm/g, %i ml", (oilPrice, ml, expected) => {
    expect(bottleCost(oilPrice, ml, OTHER)).toEqual(expected);
  });

  it('Discovery Set 5 × 5 ml takes its own box', () => {
    expect(setCost(SET_PICK, 5, OTHER)).toEqual({
      oil: 14880,
      ethanol: 10920,
      bottle: 10500,
      label: 3000,
      spray: 4000,
      filling: 6000,
      box: 4000,
      insert: 1200,
      base: 54500,
      defect: 1635,
      total: 56135,
    });
  });
  it('Discovery Set 5 × 10 ml takes its own box', () => {
    expect(setCost(SET_PICK, 10, OTHER)).toEqual({
      oil: 29760,
      ethanol: 21840,
      bottle: 12500,
      label: 3000,
      spray: 4000,
      filling: 6000,
      box: 6500,
      insert: 1200,
      base: 84800,
      defect: 2544,
      total: 87344,
    });
  });
});

describe("the registry defaults are the calculator's P0", () => {
  it('maps every cost setting', () => {
    expect(defaultCostSettings()).toEqual({
      liquid: {
        usdRate: 12_000,
        oilPercent: 30,
        ethanolPercent: 70,
        oilDiscountPercent: 9,
        ethanolPerLitre: 150_000,
        ethanolDensity: 0.807,
        defaultDensity: 0.853,
        fixativePerMl: 0,
        fillingLossPercent: 3,
        oilImportPercent: 3,
      },
      packaging: {
        bottle: { 5: 2000, 10: 2000, 30: 6000, 50: 7000 },
        label: 500,
        spray: 0,
        filling: 1000,
        box: { 10: 5000, 30: 5000, 50: 5000 },
        // the calculator has no 30 ml set: its box starts at a placeholder like the other boxes
        setBox: { 5: 5000, 10: 5000, 30: 5000 },
        insert: 1000,
        defectPercent: 2,
      },
      order: {
        mailer: 2000,
        btsCharge: 25_000,
        adPerSale: 3000,
        taxPercent: 1,
        onlinePaymentPercent: 0,
        uzumCommissionPercent: 20.5,
        giftSampleCount: 2000,
        giftSampleMl: 5,
      },
    });
  });
});

describe('the liquid a bottle takes (its fill, #76, #82)', () => {
  it('50 ml at the defaults: 30 % oil at 1 g/ml and 70 % ethanol, plus 3 % filling loss', () => {
    // worked by hand: 50 × 1.03 × 0.30 × 1 = 15.45 g; 50 × 1.03 × 0.70 = 36.05 ml
    const need = liquidNeeded(50, calculatorP0().liquid);
    expect(need.oilGrams).toBeCloseTo(15.45, 10);
    expect(need.ethanolMl).toBeCloseTo(36.05, 10);
  });
  it('the oil of a bottle costs those grams at the landed price', () => {
    // A, 50 ml: 3950 × 0.91 × 1.03 = 3702.335 so'm/g × 15.45 g = 57 201.1, the table's 57 201
    const s = calculatorP0();
    expect(landedOilPrice(A, s.liquid)).toBeCloseTo(3702.335, 6);
    expect(Math.round(landedOilPrice(A, s.liquid) * liquidNeeded(50, s.liquid).oilGrams)).toBe(
      57_201,
    );
  });
  it('density turns ml of oil into grams', () => {
    // 10 ml at 25 % oil, 0.95 g/ml, 4 % loss: 10 × 1.04 × 0.25 × 0.95 = 2.47 g; ethanol 10 × 1.04 × 0.75 = 7.8 ml
    const need = liquidNeeded(10, OTHER.liquid);
    expect(need.oilGrams).toBeCloseTo(2.47, 10);
    expect(need.ethanolMl).toBeCloseTo(7.8, 10);
  });
});

describe('the liquid by weight (V2 TZ, ADR 0046)', () => {
  it('a 10 ml bottle at the defaults takes about 2.63 g of oil and 7.62 ml of ethanol, the TZ figures', () => {
    // TZ: 10.3 ml of the finished perfume weigh about 8.8 g, 30 % of it oil is 2.63 g; 70 % ethanol
    // by weight at 0.807 g/ml is about 0.74 ml per ml of perfume
    const need = liquidNeeded(10, defaultCostSettings().liquid);
    expect(need.oilGrams).toBeCloseTo(2.63, 1);
    expect(need.ethanolMl).toBeCloseTo(7.62, 1);
  });
});

describe("a fragrance's own density in the cost (V2 TZ, ADR 0046)", () => {
  const base = { ...defaultCostSettings() };
  it('Aventus (0.852) takes 2.63 g of oil in 10 ml, a heavy amber (0.865) more, a citrus (0.843) less', () => {
    const oil = (mg: number) => liquidNeeded(10, withDensity(base, mg).liquid).oilGrams;
    expect(oil(852)).toBeCloseTo(2.63, 2);
    expect(oil(865)).toBeGreaterThan(oil(852));
    expect(oil(843)).toBeLessThan(oil(852));
  });
  it('the bottle cost follows the density; none given, it stays at the default', () => {
    const at = (d?: number | null) => bottleCost(A, 10, base, d).total;
    expect(at(null)).toBe(at(undefined));
    expect(at(null)).toBe(at(853));
    expect(at(865)).toBeGreaterThan(at(843));
  });
  it('a set takes each vial at its own fragrance density; without them, the default', () => {
    const plain = setCost(SET_PICK, 10, base).total;
    expect(setCost(SET_PICK, 10, base, [])).toEqual(setCost(SET_PICK, 10, base));
    expect(setCost(SET_PICK, 10, base, [853, 853, 853, 853, 853]).total).toBe(plain);
    expect(setCost(SET_PICK, 10, base, [865, 865, 865, 865, 865]).total).toBeGreaterThan(plain);
  });
  it('a gift sample too', () => {
    const plain = giftSampleCost([A], base)!;
    expect(giftSampleCost([A], base, [865])!).toBeGreaterThan(plain);
  });
});

describe('the ready concentrate (ADR 0043): a fill, a mixing, its value', () => {
  it('a fill is the bottle with the filling loss, whole microlitres', () => {
    const d = calculatorP0().liquid;
    // 3 % loss: 5.15, 10.3, 30.9, 51.5 ml
    expect([5, 10, 30, 50].map((ml) => fillUl(ml, d))).toEqual([5150, 10_300, 30_900, 51_500]);
    // 4 % loss: 10 × 1.04 = 10.4 ml
    expect(fillUl(10, OTHER.liquid)).toBe(10_400);
    expect(fillUl(10, { ...d, fillingLossPercent: 2.55 })).toBe(10_255);
  });
  it('a mixing takes the oil and ethanol shares of the ml made, no loss', () => {
    // 100 ml: 30 g of oil (30 % at 1 g/ml), 70 ml of ethanol
    const need = mixNeeds(100, calculatorP0().liquid);
    expect(need.oilGrams).toBeCloseTo(30, 10);
    expect(need.ethanolMl).toBeCloseTo(70, 10);
    // 100 ml at 25 % oil, 0.95 g/ml: 23.75 g; ethanol 75 ml
    const other = mixNeeds(100, OTHER.liquid);
    expect(other.oilGrams).toBeCloseTo(23.75, 10);
    expect(other.ethanolMl).toBeCloseTo(75, 10);
  });
  it('a bottle takes the mixing of its fill: one formula', () => {
    // 10 ml at 4 % loss is a mixing of 10.4 ml
    expect(liquidNeeded(10, OTHER.liquid)).toEqual(mixNeeds(10.4, OTHER.liquid));
  });
  it('a ml of concentrate costs its oil at the landed price and its ethanol with the fixative', () => {
    // A at the defaults: 3 702.335 × 1 g/ml × 30 % = 1 110.7005; ethanol 150 × 70 % + 0 = 105;
    // 1 215.7005 so'm per ml, 100 ml = 121 570.05
    expect(concentrateCost(A, 100, calculatorP0())).toBeCloseTo(121_570.05, 6);
    // the same per ml as a 50 ml bottle's liquid: (57 201.1 + 5 407.5) / 51.5
    const s = calculatorP0();
    expect(concentrateCost(A, 51.5, s)).toBeCloseTo(
      bottleCost(A, 50, s).oil + bottleCost(A, 50, s).ethanol,
      -1,
    );
    // OTHER: 3 950 × 0.9 × 1.05 = 3 732.75 × 0.95 × 25 % = 886.528125; ethanol 160 × 75 % + 300 = 420
    expect(concentrateCost(A, 10, OTHER)).toBeCloseTo(13_065.28125, 6);
  });
  it('is valued by its weighed grams, whatever its own density says the ml are (ADR 0046)', () => {
    // 100 g at the calculator's 1 g/ml is the 100 ml above; half the grams, half the value
    expect(concentrateCostByMass(A, 100_000, calculatorP0())).toBeCloseTo(121_570.05, 6);
    expect(concentrateCostByMass(A, 50_000, calculatorP0())).toBeCloseTo(60_785.025, 6);
    // OTHER's 0.95 g/ml: the 10 ml above weigh 9.5 g
    expect(concentrateCostByMass(A, 9_500, OTHER)).toBeCloseTo(13_065.28125, 6);
    expect(concentrateCostByMass(A, 0, OTHER)).toBe(0);
  });
});

/**
 * `orderCosts` follows the calculator's `orderCosts(revenue, goods, chan, gift)` on its `P0`
 * (mailer 2 000, BTS 25 000, customer fee 25 000 below 250 000, tax 1 %, Uzum 20.5 %, ad 3 000),
 * for a 189 000 revenue and 52 086 goods, and a 300 000 revenue.
 */
describe('orderCosts', () => {
  const delivery = { freeFrom: 250_000, customerFee: 25_000 };
  const s = calculatorP0();
  it('Mini App below the threshold: the customer pays the delivery fee', () => {
    const c = orderCosts({
      revenue: 189_000,
      goods: 52_086,
      channel: 'miniapp',
      delivery,
      settings: s,
    });
    expect(c).toMatchObject({ mailer: 2_000, delivery: 0, commission: 0, ad: 3_000, gift: 0 });
    expect(c.tax).toBeCloseTo(1_890, 6);
    expect(c.cost).toBeCloseTo(52_086 + 2_000 + 3_000 + 1_890, 6);
    expect(c.profit).toBeCloseTo(189_000 - c.cost, 6);
    expect(c.margin).toBeCloseTo(c.profit / 189_000, 9);
  });
  it('Mini App from the threshold: BTS is ours, and a gift sample adds its cost', () => {
    const c = orderCosts({
      revenue: 300_000,
      goods: 52_086,
      channel: 'miniapp',
      giftSample: 11_953,
      delivery,
      settings: s,
    });
    expect(c.delivery).toBe(25_000);
    expect(c.gift).toBe(11_953);
    expect(c.cost).toBeCloseTo(52_086 + 2_000 + 25_000 + 3_000 + 3_000 + 11_953, 6);
  });
  it('Uzum: its commission, no mailer or delivery', () => {
    const c = orderCosts({
      revenue: 189_000,
      goods: 52_086,
      channel: 'uzum',
      delivery,
      settings: s,
    });
    expect(c).toMatchObject({ mailer: 0, delivery: 0 });
    expect(c.commission).toBeCloseTo(38_745, 6);
    expect(c.profit).toBeCloseTo(189_000 - 52_086 - 38_745 - 3_000 - 1_890, 6);
  });
  it('no revenue: margin 0, not NaN', () => {
    expect(
      orderCosts({ revenue: 0, goods: 0, channel: 'uzum', delivery, settings: s }).margin,
    ).toBe(0);
  });
});

describe('a set of 30 ml vials (the owner, 2026-12-07: His & Hers 2 × 30 ml)', () => {
  // The calculator has no 30 ml set. A vial in a set is the same filled bottle as the 30 ml one the
  // calculator prices (`unit`), without its own box and card; the set adds one box and one card.
  const withSetBox30: CostSettings = {
    ...OTHER,
    packaging: { ...OTHER.packaging, setBox: { 5: 4000, 10: 6500, 30: 9000 } },
  };

  it('is the 30 ml bottles of its fragrances, with the set box and one card instead of their own', () => {
    const pair = setCost([A, B], 30, withSetBox30);
    const a = bottleCost(A, 30, withSetBox30);
    const b = bottleCost(B, 30, withSetBox30);
    // the filled vials add up (each part is rounded to whole so'm, so a so'm of drift is allowed)
    for (const part of ['oil', 'ethanol', 'bottle', 'label', 'spray', 'filling'] as const) {
      expect(Math.abs(pair[part] - (a[part] + b[part]))).toBeLessThanOrEqual(1);
    }
    expect(pair.box).toBe(9000);
    expect(pair.insert).toBe(OTHER.packaging.insert);
  });

  it('takes its own box setting, not the 10 ml set box', () => {
    const cheap = setCost([A, B], 30, {
      ...withSetBox30,
      packaging: { ...withSetBox30.packaging, setBox: { 5: 4000, 10: 6500, 30: 1000 } },
    });
    expect(setCost([A, B], 30, withSetBox30).total).toBeGreaterThan(cheap.total);
    expect(setCost([A, B], 30, withSetBox30).box - cheap.box).toBe(8000);
  });
});
