import { settings } from '@lummi/db';
import type { TestApp } from './test-app';
import { defaultCostSettings, type CostSettings } from '../../src/cost/unit-cost';

/**
 * The customer's calculator at its defaults (its `P0`). Before the V2 TZ (ADR 0046) the cost model
 * read 30 % oil at 1 g/ml and 70 % ethanol by volume; by weight, that is the same arithmetic at a
 * finished-perfume density of 1 g/ml and an ethanol density of 1 g/ml. The figures the
 * customer's spreadsheet printed stay valid under it, so the tests pinned to that spreadsheet run
 * on these settings; the weight reading itself (0.853 and 0.807) has its own tests.
 */
export function calculatorP0(): CostSettings {
  const s = defaultCostSettings();
  return { ...s, liquid: { ...s.liquid, defaultDensity: 1, ethanolDensity: 1 } };
}

/**
 * Put the integration test's cost settings on the calculator's densities (see `calculatorP0`):
 * the finished perfume and the ethanol at 1 g/ml, so the spreadsheet's figures hold.
 */
export async function useCalculatorDensities(t: TestApp): Promise<void> {
  await t.db.insert(settings).values([
    { key: 'cost.liquid.defaultDensity', value: 1 },
    { key: 'cost.liquid.ethanolDensity', value: 1 },
  ]);
}
