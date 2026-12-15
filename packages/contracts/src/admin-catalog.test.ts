import { describe, expect, it } from 'vitest';
import { fragranceInputSchema } from './admin-catalog';

const base = {
  name: 'Nuit Blanche',
  originalBrand: 'Maison Test',
  type: 'unisex',
  familyId: null,
  season: 'autumn_winter',
  timeOfDay: 'evening',
  sillage: 'strong',
  longevityRu: 'до 24 часов',
  longevityUz: '24 soatgacha',
  descriptionRu: 'Тёплый аромат для вечера.',
  descriptionUz: 'Kechqurun uchun iliq ifor.',
  whenToWearRu: 'Для встреч вечером.',
  whenToWearUz: 'Kechki uchrashuvlar uchun.',
  keyNotesRu: ['Ваниль', 'Амбра', 'Кедр'],
  keyNotesUz: ['Vanil', 'Amber', 'Kedr'],
  internalRemark: null,
  aliases: [],
  uzumUrl: null,
  oilPrice: null,
  tier: null,
  oilSupplier: null,
  oilInvoice: null,
  isHit: false,
  isNew: true,
  hidden: false,
  notes: { top: [], heart: [], base: [] },
  similarIds: [],
  volumes: [{ ml: 10, price: 70_000, salePrice: null, saleEndsOn: null }],
};

/** Which fields fail, to tell «our rule» from «the fixture is incomplete». */
const issues = (over: Record<string, unknown>) => {
  const r = fragranceInputSchema.safeParse({ ...base, ...over });
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}:${i.message}`);
};

describe('fragranceInputSchema: the concentrate in grams (the card, V2 TZ)', () => {
  it('takes grams to the milligram, zero, and the cap', () => {
    for (const g of [0, 750.25, 0.001, 100_000_000]) {
      expect(issues({ concentrateGrams: g }).filter((i) => i.startsWith('concentrate'))).toEqual(
        [],
      );
    }
  });

  it('refuses a negative count, a fourth decimal and a count past the cap', () => {
    for (const g of [-0.001, 1.0005, 100_000_000.001]) {
      expect(issues({ concentrateGrams: g }).some((i) => i.startsWith('concentrateGrams'))).toBe(
        true,
      );
    }
  });

  it('takes ml alone (the import, older clients) but not ml together with grams', () => {
    expect(issues({ concentrateMl: 400 }).filter((i) => i.startsWith('concentrate'))).toEqual([]);
    expect(issues({})).toEqual([]);
    expect(issues({ concentrateMl: 400, concentrateGrams: 400 })).toContain(
      'concentrateGrams:ml_or_grams',
    );
  });

  it('takes the loaded milligrams beside the grams', () => {
    expect(
      issues({ concentrateGrams: 750.25, loadedConcentrateMg: 750_000 }).filter(
        (i) => i.startsWith('concentrate') || i.startsWith('loaded'),
      ),
    ).toEqual([]);
  });
});
