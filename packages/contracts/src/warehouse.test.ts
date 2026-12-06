import { describe, expect, it } from 'vitest';
import { concentrateCountBodySchema } from './warehouse';

const reason = 'Взвешивание';

describe('concentrateCountBodySchema: net weight with a tare (V2 TZ)', () => {
  it('takes grams with a tare', () => {
    expect(
      concentrateCountBodySchema.safeParse({ grams: 1000.5, tareGrams: 250.25, reason }).success,
    ).toBe(true);
  });

  it('takes a tare equal to the grams, and a zero tare', () => {
    expect(concentrateCountBodySchema.safeParse({ grams: 5, tareGrams: 5, reason }).success).toBe(
      true,
    );
    expect(concentrateCountBodySchema.safeParse({ grams: 5, tareGrams: 0, reason }).success).toBe(
      true,
    );
  });

  it('refuses a tare above the grams', () => {
    const r = concentrateCountBodySchema.safeParse({ grams: 100, tareGrams: 100.001, reason });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues.map((i) => i.message)).toContain('tare_needs_grams');
  });

  it('refuses a tare with ml, or alone', () => {
    expect(concentrateCountBodySchema.safeParse({ ml: 10, tareGrams: 5, reason }).success).toBe(
      false,
    );
    expect(concentrateCountBodySchema.safeParse({ tareGrams: 5, reason }).success).toBe(false);
  });

  it('refuses a negative tare and a fourth decimal', () => {
    expect(concentrateCountBodySchema.safeParse({ grams: 10, tareGrams: -1, reason }).success).toBe(
      false,
    );
    expect(
      concentrateCountBodySchema.safeParse({ grams: 10, tareGrams: 1.0001, reason }).success,
    ).toBe(false);
  });

  it('keeps a count without a tare as it was', () => {
    expect(concentrateCountBodySchema.safeParse({ grams: 10, reason }).success).toBe(true);
    expect(concentrateCountBodySchema.safeParse({ ml: 10, reason }).success).toBe(true);
  });
});
