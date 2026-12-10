import type { PickerAnswers } from '@lummi/contracts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  NO_MODS,
  PICK_COUNT,
  TASTE_MAP,
  pickFragrances,
  refine,
  tasteScore,
  textScore,
  type ScoringCandidate,
  type TasteGroup,
} from '../src/picker/scoring';
import { hasBannedWord, sanitizeWhy } from '../src/picker/why';
import { GeminiPickerAi, buildPickerPrompt, redactFreeText } from '../src/edges';

const BUDGET = { lowMax: 120_000, midMax: 200_000 };
const answers = (over: Partial<PickerAnswers> = {}): PickerAnswers => ({
  audience: 'unisex',
  season: 'any',
  tastes: ['woody'],
  intensity: 'medium',
  budget: 'any',
  ...over,
});
let seq = 0;
const cand = (over: Partial<ScoringCandidate> = {}): ScoringCandidate => ({
  id: ++seq,
  type: 'unisex',
  season: 'all_year',
  sillage: 'noticeable',
  familyRu: 'Древесный ароматический',
  familyUz: 'Yogʻochli',
  notesRu: ['кедр', 'сандал'],
  notesUz: ['kedr', 'sandal'],
  price30: 150_000,
  ...over,
});
const pick = (c: ScoringCandidate[], a: PickerAnswers, extra = {}) =>
  pickFragrances(c, {
    answers: a,
    mods: NO_MODS,
    question: null,
    shown: [],
    budget: BUDGET,
    ...extra,
  });

describe('picker scoring', () => {
  it('returns three, with stable tie-breaks by id', () => {
    const list = [cand(), cand(), cand(), cand(), cand()];
    const r = pick(list, answers());
    expect(r.ids).toEqual(list.slice(0, 3).map((c) => c.id));
    expect(r.fewMatches).toBe(false);
    expect(pick([...list].reverse(), answers()).ids).toEqual(r.ids);
  });

  it('keeps the audience: homme gets homme and unisex, never femme', () => {
    const f = cand({ type: 'femme' });
    const h = cand({ type: 'homme' });
    const u = cand({ type: 'unisex' });
    const r = pick([f, h, u], answers({ audience: 'homme' }));
    expect(r.ids).toContain(h.id);
    expect(r.ids).toContain(u.id);
    expect(r.ids).not.toContain(f.id);
    expect(r.ids[0]).toBe(h.id);
  });

  it('needs a taste match', () => {
    const sweet = cand({ familyRu: 'Восточный ванильный', notesRu: ['ваниль'] });
    const woody = cand();
    expect(pick([sweet, woody], answers({ tastes: ['sweet'] })).ids).toEqual([sweet.id]);
  });

  it('relaxes the budget first, then the season, and sets fewMatches only when still short', () => {
    const cheap = cand({ price30: 90_000, season: 'autumn_winter' });
    const dear1 = cand({ price30: 300_000, season: 'autumn_winter' });
    const dear2 = cand({ price30: 310_000, season: 'autumn_winter' });
    const a = answers({ budget: 'low', season: 'cold' });
    const r = pick([cheap, dear1, dear2], a);
    expect(r.ids[0]).toBe(cheap.id); // the one in budget stays first
    expect(r.ids).toHaveLength(3);
    expect(r.fewMatches).toBe(false);

    const summer = cand({ price30: 90_000, season: 'spring_summer' });
    const r2 = pick([cheap, summer], answers({ budget: 'low', season: 'cold' }));
    expect(r2.ids).toEqual([cheap.id, summer.id]); // season relaxed
    expect(r2.fewMatches).toBe(true);
    expect(pick([], answers()).fewMatches).toBe(true);
  });

  it('never repeats a shown fragrance', () => {
    const list = Array.from({ length: 7 }, () => cand());
    const first = pick(list, answers());
    const more = pick(list, answers(), { shown: first.ids });
    expect(more.ids.some((id) => first.ids.includes(id))).toBe(false);
    const rest = pick(list, answers(), { shown: [...first.ids, ...more.ids] });
    expect(rest.ids).toHaveLength(1);
    expect(rest.fewMatches).toBe(true);
  });

  it('refinements: fresher lifts fresh fragrances', () => {
    const woody = cand({ notesRu: ['кедр'], familyRu: 'Древесный ароматический' });
    const fresh = cand({ notesRu: ['кедр', 'бергамот', 'лимон'], familyRu: 'Цитрусово-древесный' });
    const base = pick([woody, fresh, cand(), cand()], answers());
    const mods = refine(NO_MODS, 'fresher');
    const r = pickFragrances([woody, fresh, cand(), cand()], {
      answers: answers(),
      mods,
      question: null,
      shown: [],
      budget: BUDGET,
    });
    expect(r.ids[0]).toBe(fresh.id);
    expect(base.ids).toHaveLength(3);
  });

  it('refinements: cheaper lowers the cap one band and prefers lower prices', () => {
    const a = answers({ budget: 'high' });
    const mid = cand({ price30: 180_000 });
    const low = cand({ price30: 100_000 });
    const top1 = cand({ price30: 400_000 });
    const top2 = cand({ price30: 450_000 });
    const mods = refine(NO_MODS, 'cheaper');
    const r = pickFragrances([top1, top2, mid, low], {
      answers: a,
      mods,
      question: null,
      shown: [],
      budget: BUDGET,
    });
    expect(r.ids.slice(0, 2)).toEqual([low.id, mid.id]);
    // twice: down to the lowest band
    const r2 = pickFragrances([top1, top2, mid, low], {
      answers: a,
      mods: refine(mods, 'cheaper'),
      question: null,
      shown: [],
      budget: BUDGET,
    });
    expect(r2.ids[0]).toBe(low.id);
  });

  it('refinements: more is the next three of the same set; text is read by the server', () => {
    expect(refine(NO_MODS, 'more')).toEqual(NO_MODS);
    const vanilla = cand({ notesRu: ['кедр', 'ваниль'], notesUz: ['kedr', 'vanil'] });
    const plain = [cand(), cand(), cand()];
    const mods = refine(NO_MODS, 'text', 'Хочу что-нибудь с ванилью');
    const r = pickFragrances([...plain, vanilla], {
      answers: answers(),
      mods,
      question: null,
      shown: [],
      budget: BUDGET,
    });
    expect(r.ids[0]).toBe(vanilla.id);
    expect(textScore(vanilla, 'vanil bilan')).toBeGreaterThan(0);
    expect(textScore(plain[0]!, 'Хочу что-нибудь с ванилью')).toBe(0);
    expect(textScore(vanilla, null)).toBe(0);
  });

  it('sillage only ranks', () => {
    const strong = cand({ sillage: 'strong' });
    const medium = cand({ sillage: 'medium' });
    const r = pick([medium, strong], answers({ intensity: 'strong' }));
    expect(r.ids).toEqual([strong.id, medium.id]);
  });
});

describe('taste groups on the real guide', () => {
  const guide = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('../../../materials/catalog/lummi_aromatlar.json', import.meta.url)),
      'utf8',
    ),
  ) as {
    id: number;
    uz: { jins: string; mavsum: string };
    ru: Record<string, string>;
  }[];
  const split = (t: string) =>
    t
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean);
  const real: ScoringCandidate[] = guide.map((g) => ({
    id: g.id,
    type: g.ru.pol === 'Мужской' ? 'homme' : g.ru.pol === 'Женский' ? 'femme' : 'unisex',
    season: 'all_year',
    sillage: 'noticeable',
    familyRu: g.ru.semeystvo ?? null,
    familyUz: null,
    notesRu: [g.ru.verhnie_noty, g.ru.noty_serdca, g.ru.bazovye_noty].flatMap((t) =>
      split(t ?? ''),
    ),
    notesUz: [],
    price30: 150_000,
  }));

  it('maps every note name onto the dictionary (no typos)', () => {
    const known = new Set(
      real.flatMap((c) => c.notesRu.map((n) => n.toLowerCase().replace(/ё/g, 'е'))),
    );
    // a mapped note may be missing from the 67 (the 15 newer ones use more), but most must exist
    for (const [group, map] of Object.entries(TASTE_MAP)) {
      const present = map.notes.filter((n) => known.has(n));
      expect(present.length, group).toBeGreaterThanOrEqual(Math.ceil(map.notes.length / 2));
    }
  });

  for (const group of Object.keys(TASTE_MAP) as TasteGroup[]) {
    it(`${group} yields candidates for every audience`, () => {
      const hits = real.filter((c) => tasteScore(c, group) > 0);
      expect(hits.length).toBeGreaterThanOrEqual(8);
      for (const audience of ['homme', 'femme', 'unisex'] as const) {
        const r = pickFragrances(real, {
          answers: answers({ audience, tastes: [group] }),
          mods: NO_MODS,
          question: null,
          shown: [],
          budget: BUDGET,
        });
        expect(r.ids, `${group}/${audience}`).toHaveLength(PICK_COUNT);
      }
    });
  }
});

describe('the AI text check', () => {
  const ids = [1, 2];
  it('keeps a good text and drops the banned or malformed ones', () => {
    const good = 'Тёплый вечерний аромат по мотивам Amouage: подойдёт вам для особого вечера.';
    const out = sanitizeWhy(
      {
        why: {
          '1': good,
          '2': 'Это копия известного аромата, подойдёт вам.',
        },
      },
      ids,
      'ru',
    );
    expect([...out.keys()]).toEqual([1]);
    expect(sanitizeWhy({ nope: 1 }, ids, 'ru').size).toBe(0);
    expect(sanitizeWhy(null, ids, 'ru').size).toBe(0);
    expect(sanitizeWhy({ why: [good] }, ids, 'ru').size).toBe(0);
    expect(sanitizeWhy({ why: { '1': 5 } }, ids, 'ru').size).toBe(0);
  });

  it.each([
    'Как оригинал, но дешевле',
    'Реплика Dior',
    'Масляные духи для вас',
    'Oil Perfume by LUMMI',
    'Аромат No. 5 для вас',
    'Концентрация 30% для вас',
    'Аромат № 12',
    'Bu asl nusxa kabi hid',
  ])('bans %s', (t) => expect(hasBannedWord(t)).toBe(true));

  it('checks the language', () => {
    const uz = 'Chanel asosidagi iliq hid: siz uchun kechki tadbirlarda mos keladi.';
    expect(sanitizeWhy({ why: { '1': uz } }, [1], 'uz').size).toBe(1);
    expect(sanitizeWhy({ why: { '1': uz } }, [1], 'ru').size).toBe(0);
    expect(
      sanitizeWhy({ why: { '1': 'Тёплый аромат по мотивам Chanel для вас.' } }, [1], 'uz').size,
    ).toBe(0);
    expect(sanitizeWhy({ why: { '1': 'x'.repeat(500) } }, [1], 'uz').size).toBe(0);
  });
});

describe('the prompt and the Gemini request', () => {
  const input = {
    lang: 'ru' as const,
    answers: answers({ tastes: ['sweet', 'woody'] }),
    freeText: redactFreeText('Для жены, звоните +998 90 123 45 67 или @someone, mail a.b@c.uz'),
    candidates: [
      {
        id: 7,
        brand: 'Amouage',
        name: 'Guidance',
        family: 'Восточный древесный',
        notes: ['груша'],
        season: 'осень–зима',
      },
    ],
  };

  it('redacts phones, handles and e-mails', () => {
    expect(input.freeText).toBe('Для жены, звоните или , mail');
    expect(redactFreeText('+998901234567 test')).toBe('test');
  });

  it('asks for «по мотивам», вы and JSON, and carries only the survey and candidates', () => {
    const p = buildPickerPrompt(input);
    expect(p.system).toContain('«по мотивам»');
    expect(p.system).toContain('«вы»');
    expect(p.system).toContain('JSON');
    expect(p.user).toContain('Guidance');
    expect(p.user).not.toMatch(/998|@/);
    expect(buildPickerPrompt({ ...input, lang: 'uz' }).system).toContain('«siz»');
  });

  it('builds a generateContent request with structured output and parses the answer', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const ai = new GeminiPickerAi({
      apiKey: 'test-key',
      model: 'gemini-test',
      baseUrl: 'https://gemini.test.invalid',
      fetch: (async (url: string, init: RequestInit) => {
        seen = { url, init };
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"why":{"7":"Тёплый аромат."}}' }] } }],
          }),
        );
      }) as unknown as typeof fetch,
    });
    const out = await ai.write(input, 1000);
    expect(out).toEqual({ why: { '7': 'Тёплый аромат.' } });
    expect(seen?.url).toBe('https://gemini.test.invalid/v1beta/models/gemini-test:generateContent');
    expect((seen?.init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');
    const body = JSON.parse(seen?.init.body as string);
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.responseJsonSchema.properties.why.required).toEqual(['7']);
  });

  it('fails on a provider error or an empty answer', async () => {
    const make = (res: Response) =>
      new GeminiPickerAi({
        apiKey: 'k',
        model: 'm',
        fetch: (async () => res) as unknown as typeof fetch,
      });
    await expect(make(new Response('{}', { status: 500 })).write(input, 1000)).rejects.toThrow();
    await expect(make(new Response('{"candidates":[]}')).write(input, 1000)).rejects.toThrow();
  });
});
