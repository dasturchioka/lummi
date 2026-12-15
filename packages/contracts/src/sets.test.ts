import { describe, expect, it } from 'vitest';
import { discoverySetInputSchema, newDiscoverySetSchema } from './sets';

const base = {
  name: { ru: 'His & Hers', uz: 'His & Hers' },
  price: 99_000,
  composition: [1, 2],
};

describe('a Discovery set description (the owner, 2026-12-06)', () => {
  it('stays optional, so an edit that sends none still passes', () => {
    const parsed = discoverySetInputSchema.parse(base);
    expect(parsed.description).toBeUndefined();
  });

  it('takes both languages, trimmed', () => {
    const parsed = discoverySetInputSchema.parse({
      ...base,
      description: { ru: '  Парный набор  ', uz: '  Juftlik to‘plami ' },
    });
    expect(parsed.description).toEqual({ ru: 'Парный набор', uz: 'Juftlik to‘plami' });
  });

  it('lets an empty text clear one language', () => {
    const parsed = discoverySetInputSchema.parse({ ...base, description: { ru: '', uz: '' } });
    expect(parsed.description).toEqual({ ru: '', uz: '' });
  });

  it('refuses a text past 1000 characters', () => {
    const long = 'a'.repeat(1001);
    expect(
      discoverySetInputSchema.safeParse({ ...base, description: { ru: long, uz: '' } }).success,
    ).toBe(false);
    expect(
      discoverySetInputSchema.safeParse({ ...base, description: { ru: 'a'.repeat(1000), uz: '' } })
        .success,
    ).toBe(true);
  });

  it('comes with a new set too', () => {
    const parsed = newDiscoverySetSchema.parse({
      ...base,
      vialMl: 10,
      description: { ru: 'Текст', uz: 'Matn' },
    });
    expect(parsed.description?.uz).toBe('Matn');
  });
});

describe('the ml of a Discovery set vial (the owner, 2026-12-07)', () => {
  const set = { ...base, composition: [1, 2] };

  it.each([5, 10, 30])('takes %i ml', (vialMl) => {
    expect(newDiscoverySetSchema.safeParse({ ...set, vialMl }).success).toBe(true);
  });

  it.each([0, 3, 20, 50, 100])('refuses %i ml', (vialMl) => {
    expect(newDiscoverySetSchema.safeParse({ ...set, vialMl }).success).toBe(false);
  });
});
