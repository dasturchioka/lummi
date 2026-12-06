import { describe, expect, it } from 'vitest';
import {
  availableBottles,
  bottleGramsBreakdown,
  defaultFinishedDensity,
  ethanolGramsForOil,
  fillMg,
  mixedConcentrateMg,
  mlFromMg,
  mgFromMl,
  ETHANOL_DENSITY_MG_PER_ML,
} from '../src/cost/grams';
import { mgFromGrams } from '../src/warehouse/oil';

/**
 * Seam 2 (ADR 0028), the gram ledger (V2 TZ «учёт в граммах и миллилитрах», 2026-12-03). Every
 * expected figure is the TZ's own: its constants (ethanol 96 % = 0.807 g/ml, oil 30 % by weight,
 * filling +3 %), its Aventus example and its table of 82 densities. Grams are the truth, ml are
 * `grams ÷ density`; all arithmetic is in whole milligrams and whole mg/ml.
 */

const G = (mg: number) => mg / 1000;

describe('the default finished density, mg per ml (TZ table)', () => {
  it('is 1 / (0.30 / oil + 0.70 / 0.807), rounded to a whole mg/ml', () => {
    // oil g/ml → finished g/ml, rows of the TZ's table
    const rows: [number, number][] = [
      [1.01, 859], // Guidance
      [0.96, 848], // Blue Seduction
      [0.95, 845], // Tygar
      [0.97, 850], // Tygar Extrait
      [1.0, 857], // Good Girl Gone Bad
      [1.03, 863], // Angels' Share … Red Tobacco
      [1.04, 865], // Black Phantom
      [0.98, 852], // Aventus
      [0.94, 843], // Silver Mountain Water
      [0.99, 854], // Absolu Aventus
    ];
    for (const [oil, want] of rows) expect(defaultFinishedDensity(oil)).toBe(want);
  });

  it('follows the oil share when the owner changes it', () => {
    // 35 % oil is heavier than 30 % at the same oil density
    expect(defaultFinishedDensity(0.98, 35, 65)).toBeGreaterThan(defaultFinishedDensity(0.98));
  });
});

describe('what one bottle takes off the concentrate (TZ: N × 1.03 × density)', () => {
  it('Aventus (852 mg/ml): 5 / 10 / 30 / 50 ml take 4.39 / 8.78 / 26.33 / 43.88 g', () => {
    const d = 852;
    expect(G(fillMg(5, d, 3))).toBeCloseTo(4.39, 2);
    expect(G(fillMg(10, d, 3))).toBeCloseTo(8.78, 2);
    expect(G(fillMg(30, d, 3))).toBeCloseTo(26.33, 2);
    expect(G(fillMg(50, d, 3))).toBeCloseTo(43.88, 2);
  });

  it('is a whole number of mg, half up', () => {
    expect(fillMg(10, 852, 3)).toBe(8776); // 8775.6
    expect(Number.isInteger(fillMg(30, 863, 3))).toBe(true);
  });

  it("the table's lightest and heaviest rows: 0.843 and 0.865", () => {
    // 43 414.5 mg exactly: whole mg half up; the TZ prints it to 0.01 g as 43.41
    expect(fillMg(50, 843, 3)).toBe(43_415);
    expect(G(fillMg(50, 865, 3))).toBeCloseTo(44.55, 2);
    expect(G(fillMg(10, 865, 3))).toBeCloseTo(8.91, 2);
  });

  it('no filling loss, no extra', () => {
    expect(fillMg(10, 852, 0)).toBe(8520);
  });
});

describe('ml are only shown: grams ÷ density', () => {
  it('100 g of Aventus is ≈ 117.4 ml, not 100', () => {
    expect(mlFromMg(100_000, 852)).toBeCloseTo(117.37, 2);
  });

  it('a change of density moves the ml and never the grams', () => {
    const grams = 6_724_000; // 6 724 g
    expect(mlFromMg(grams, 852)).toBeCloseTo(7892, 0); // TZ: ≈ 7 892 ml
    expect(mlFromMg(grams, 860)).toBeLessThan(mlFromMg(grams, 852));
    expect(grams).toBe(6_724_000);
  });

  it('mgFromMl is its inverse, rounded to a milligram', () => {
    expect(mgFromMl(10, 852)).toBe(8520);
  });
});

describe("available bottles: free grams ÷ one bottle's grams", () => {
  it('a 6 724 g concentrate fills 765 bottles of 10 ml (TZ: ≈ 766)', () => {
    expect(availableBottles(6_724_000, fillMg(10, 852, 3))).toBe(766);
  });

  it('never negative, and 0 when a bottle cannot be filled', () => {
    expect(availableBottles(8000, 8776)).toBe(0);
    expect(availableBottles(-5, 8776)).toBe(0);
    expect(availableBottles(1_000_000, 0)).toBe(0);
  });
});

describe('mixing in grams (TZ: concentrate = oil + ethanol as weighed)', () => {
  it('the suggested ethanol is oil × 70 / 30', () => {
    expect(ethanolGramsForOil(1000)).toBeCloseTo(2333.33, 2);
    expect(ethanolGramsForOil(2017.2)).toBeCloseTo(4706.8, 1); // Aventus
  });

  it('1 000 g oil + 2 333 g ethanol is 3 333 g of concentrate, ≈ 3 912 ml at 852', () => {
    const concentrate = mixedConcentrateMg(1_000_000, 2_333_000);
    expect(concentrate).toBe(3_333_000);
    expect(mlFromMg(concentrate, 852)).toBeCloseTo(3912, 0);
  });

  it('the ethanol store is read in litres at 0.807 g/ml: 1 l = 807 g', () => {
    expect(ETHANOL_DENSITY_MG_PER_ML).toBe(807);
    // Aventus: 4 706.8 g of ethanol is 5 832 ml off the ethanol store
    expect(Math.round(4_706_800 / ETHANOL_DENSITY_MG_PER_ML)).toBe(5832);
  });
});

describe('the oil and the ethanol inside a bottle (cost, TZ)', () => {
  it('Aventus 10 ml: 2.63 g of oil (30 % of its 8.78 g), not 3.09', () => {
    const b = bottleGramsBreakdown(fillMg(10, 852, 3), 30, 70);
    expect(G(b.oilMg)).toBeCloseTo(2.63, 2);
    expect(G(b.ethanolMg)).toBeCloseTo(6.14, 2);
    expect(b.oilMg + b.ethanolMg).toBe(fillMg(10, 852, 3));
  });

  it("at about 5 061 so'm a gram that is ≈ 13 320 so'm for 10 ml and ≈ 66 600 for 50 ml", () => {
    const price = 5061;
    const ten = G(bottleGramsBreakdown(fillMg(10, 852, 3), 30, 70).oilMg) * price;
    const fifty = G(bottleGramsBreakdown(fillMg(50, 852, 3), 30, 70).oilMg) * price;
    expect(Math.abs(ten - 13_320)).toBeLessThan(15);
    expect(Math.abs(fifty - 66_600)).toBeLessThan(40);
  });

  it('ethanol ml in a bottle = its grams ÷ 0.807', () => {
    const b = bottleGramsBreakdown(fillMg(10, 852, 3), 30, 70);
    expect(b.ethanolMl).toBeCloseTo(G(b.ethanolMg) / 0.807, 3);
  });
});

describe("a Discovery set takes each vial at its own fragrance's density", () => {
  it('5 × 10 ml of five different densities', () => {
    const densities = [843, 850, 852, 859, 865];
    const taken = densities.map((d) => fillMg(10, d, 3));
    expect(taken).toEqual([8683, 8755, 8776, 8848, 8910]);
    expect(new Set(taken).size).toBe(5);
  });
});

describe('net weight with a tare (V2 TZ «вес нетто»)', () => {
  it('is exact to the milligram: 1000.5 g gross less 250.25 g tare is 750 250 mg', () => {
    expect(mgFromGrams(1000.5) - mgFromGrams(250.25)).toBe(750_250);
  });

  it('does not drift on figures that are not exact in binary', () => {
    expect(mgFromGrams(1.005) - mgFromGrams(0.285)).toBe(720);
    expect(mgFromGrams(0.3) - mgFromGrams(0.1)).toBe(200);
  });
});
