import type { PickerAnswers } from '@lummi/contracts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  NO_MODS,
  isLeftOut,
  PICK_COUNT,
  TASTE_MAP,
  pickFragrances,
  refine,
  splitNegated,
  tasteScore,
  textScore,
  type ScoringCandidate,
  type TasteGroup,
} from '../src/picker/scoring';
import { hasBannedWord, sanitizeWhy } from '../src/picker/why';
import { OpenAiPickerAi, buildPickerPrompt, redactFreeText } from '../src/edges';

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

describe('the prompt and the OpenAI request', () => {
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

  const answer = (over: object = {}) =>
    new Response(
      JSON.stringify({
        status: 'completed',
        output: [
          { type: 'reasoning' },
          {
            type: 'message',
            content: [{ type: 'output_text', text: '{"why":{"7":"Тёплый аромат."}}' }],
          },
        ],
        ...over,
      }),
    );
  const aiFor = (res: Response, seen?: (url: string, init: RequestInit) => void) =>
    new OpenAiPickerAi({
      apiKey: 'test-key',
      model: 'model-test',
      baseUrl: 'https://openai.test.invalid',
      fetch: (async (url: string, init: RequestInit) => {
        seen?.(url, init);
        return res;
      }) as unknown as typeof fetch,
    });

  it('builds a Responses request with a strict schema and parses the answer', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const out = await aiFor(answer(), (url, init) => (seen = { url, init })).write(input, 1000);
    expect(out).toEqual({ why: { '7': 'Тёплый аромат.' } });
    expect(seen?.url).toBe('https://openai.test.invalid/v1/responses');
    expect((seen?.init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
    const body = JSON.parse(seen?.init.body as string);
    expect(body).toMatchObject({ model: 'model-test', store: false });
    expect(body.text.format).toMatchObject({ type: 'json_schema', strict: true });
    expect(body.text.format.schema.properties.why.required).toEqual(['7']);
  });

  it('fails on a provider error, a cut-off answer, a refusal or no text', async () => {
    const fails = (res: Response, why: string) =>
      expect(aiFor(res).write(input, 1000)).rejects.toThrow(why);
    await fails(new Response('{}', { status: 429 }), '429');
    await fails(
      answer({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }),
      'max_output_tokens',
    );
    await fails(
      answer({ output: [{ type: 'message', content: [{ type: 'refusal' }] }] }),
      'refused',
    );
    await fails(answer({ output: [] }), 'without text');
  });
});

describe('review findings', () => {
  const woody = (over: Partial<ScoringCandidate> = {}) =>
    cand({ notesRu: ['кедр'], notesUz: ['kedr'], ...over });

  it('reads a negation as «not this», in both languages', () => {
    expect(splitNegated('без ванили').unwanted).toContain('ванили');
    expect(splitNegated('не слишком сладкий').unwanted).toContain('сладкий');
    expect(splitNegated('vanilsiz, shirin boʻlmasin').unwanted).toMatch(/vanil.*shirin/);
    const vanilla = woody({ notesRu: ['кедр', 'ваниль'], notesUz: ['kedr', 'vanil'] });
    for (const text of ['без ванили', 'vanilsiz', 'vanil kerak emas'])
      expect(textScore(vanilla, text)).toBeLessThan(0);
    expect(textScore(vanilla, 'с ванилью')).toBeGreaterThan(0);
    for (const text of [
      'не хочу ваниль',
      'не люблю ваниль',
      'ваниль не нужна',
      'без кокоса и ванили',
      'vanil hidi kerak emas',
      'vanilni yoqtirmayman',
    ])
      expect(textScore(vanilla, text), text).toBeLessThan(0);
    expect(textScore(vanilla, 'не сладкий, но с ванилью')).toBeGreaterThan(0);
  });

  it('treats every apostrophe as the Uzbek ʻ', () => {
    const rose = woody({ notesUz: ['atirgul', 'oʻrmon yongʻogʻi'] });
    for (const text of ["o'rmon yong'og'i", 'o’rmon yong’og’i', 'o‘rmon yong‘og‘i'])
      expect(textScore(rose, text)).toBeGreaterThan(0);
  });

  it('«дешевле» shows only cheaper ones, whatever the other criteria say', () => {
    const dear = woody({ price30: 260_000 });
    const same = woody({ price30: 200_000 });
    const less = woody({ price30: 180_000 });
    const r = pickFragrances([dear, same, less], {
      answers: answers({ budget: 'high' }),
      mods: { ...refine(NO_MODS, 'cheaper'), below: 200_000 },
      question: null,
      shown: [],
      budget: BUDGET,
    });
    expect(r.ids).toEqual([less.id]);
  });

  it('drops every form of the banned words', () => {
    for (const bad of [
      'Масляная основа',
      'на масляной основе',
      'Много копий',
      'yogʻli atir',
      "yog'li atir",
    ])
      expect(hasBannedWord(bad)).toBe(true);
    expect(hasBannedWord('Тёплый древесный аромат для вечера')).toBe(false);
  });
});

describe('a wish in the customer’s own words', () => {
  const sweet = cand({ familyRu: 'Восточный', notesRu: ['ваниль', 'пралине'], notesUz: ['vanil'] });
  const fresh = cand({
    familyRu: 'Цитрусовый',
    sillage: 'medium',
    season: 'spring_summer',
    notesRu: ['бергамот', 'лимон'],
    notesUz: ['bergamot', 'limon'],
  });

  it('understands everyday words, not only note names', () => {
    for (const q of ['хочу посвежее', 'salqin bo‘lsin', 'для офиса, лёгкий', 'на лето'])
      expect(textScore(fresh, q), q).toBeGreaterThan(textScore(sweet, q));
    for (const q of ['что-то сладкое', 'shirin atir'])
      expect(textScore(sweet, q), q).toBeGreaterThan(textScore(fresh, q));
    for (const q of ['менее сладкий', 'shirin kamroq', 'kamroq shirin'])
      expect(textScore(sweet, q), q).toBeLessThan(0);
  });

  it('knows a fragrance or a brand by name, in Latin or Cyrillic letters', () => {
    const baccarat = cand({ name: 'Baccarat Rouge 540', brand: 'Maison Francis Kurkdjian' });
    const aventus = cand({ name: 'Aventus', brand: 'Creed' });
    for (const q of ['похожее на Baccarat Rouge', 'как баккара руж', 'люблю Kurkdjian'])
      expect(textScore(baccarat, q), q).toBeGreaterThanOrEqual(12);
    for (const q of ['авентус', 'как Creed Aventus', 'крид'])
      expect(textScore(aventus, q), q).toBeGreaterThanOrEqual(12);
    expect(textScore(baccarat, 'maison paris')).toBe(0);
  });

  it('never offers what was asked to be left out', () => {
    const oud = cand({ notesRu: ['уд'], notesUz: ['ud'] });
    expect(isLeftOut(oud, 'без уда')).toBe(true);
    expect(isLeftOut(oud, 'с удом')).toBe(false);
    const r = pickFragrances([oud, sweet, fresh], {
      answers: answers({ tastes: ['sweet', 'fresh', 'woody'] }),
      mods: NO_MODS,
      question: 'без уда',
      shown: [],
      budget: BUDGET,
    });
    expect(r.ids).not.toContain(oud.id);
  });

  it('shows different customers different equals, and not one brand only', () => {
    const same = Array.from({ length: 12 }, () => cand({ brand: 'Creed' }));
    const other = cand({ brand: 'Dior', price30: 150_000, season: 'autumn_winter' });
    const run = (seed: number) =>
      pickFragrances([...same, other], {
        answers: answers(),
        mods: NO_MODS,
        question: null,
        shown: [],
        budget: BUDGET,
        seed,
      }).ids;
    expect(run(1)).toEqual(run(1));
    expect(new Set([1, 2, 3, 4, 5].map((s) => run(s).join())).size).toBeGreaterThan(1);
    expect(run(1)).toContain(other.id);
  });

  it('drops a text that promises money or sends elsewhere', () => {
    for (const bad of [
      'Всего 99 сум',
      'со скидкой',
      'бесплатно',
      'atigi so‘m',
      'chegirma bor',
      'пишите @shop',
      'www.example.com',
    ])
      expect(hasBannedWord(bad), bad).toBe(true);
    expect(hasBannedWord('Аромат для сумерек и свиданий')).toBe(false);
  });
});

describe('the chat turn sent to OpenAI', () => {
  it('asks for a strict object with every field and keeps nothing there', () => {
    const request = new OpenAiPickerAi({ apiKey: 'k', model: 'm' }).buildChatRequest({
      lang: 'uz',
      history: [{ role: 'user', text: 'xotinimga atir' }],
      known: { audience: 'femme' },
      shown: false,
      catalog: '',
      facts: '',
    });
    const { schema, strict } = request.text.format;
    expect(strict).toBe(true);
    expect(schema.required).toEqual(Object.keys(schema.properties));
    expect(request.store).toBe(false);
    expect(request.input[1]?.content).toContain('Customer: xotinimga atir');
  });
});

describe('the bill read from OpenAI', () => {
  const answer = (results: object[], more: string | null = null) =>
    new Response(JSON.stringify({ data: [{ results }], has_more: !!more, next_page: more }));
  const line = (project_id: string, value: number) => ({
    project_id,
    amount: { value, currency: 'usd' },
  });

  it('adds only our project’s lines, over every page', async () => {
    const urls: string[] = [];
    const ai = new OpenAiPickerAi({
      apiKey: 'k',
      model: 'm',
      billing: { adminKey: 'a', projectId: 'proj_1' },
      fetch: async (url) => {
        urls.push(String(url));
        return urls.length === 1
          ? answer([line('proj_1', 0.5), line('proj_2', 9)], 'p2')
          : answer([line('proj_1', 0.25)]);
      },
    });
    expect(await ai.costUsd(new Date('2026-12-01T00:00:00Z'), 1000)).toBe(0.75);
    expect(urls[1]).toContain('page=p2');
  });

  it('is not asked without an Admin key and a project', async () => {
    const ai = new OpenAiPickerAi({ apiKey: 'k', model: 'm' });
    expect(await ai.costUsd(new Date(), 1000)).toBeNull();
  });
});
