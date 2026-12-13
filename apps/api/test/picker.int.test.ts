import {
  PICKER_AUDIENCES,
  PICKER_BUDGETS,
  PICKER_INTENSITIES,
  PICKER_SEASONS,
  PICKER_TASTES,
  type PickerAnswers,
  type PickerResultDto,
} from '@lummi/contracts';
import { PickerShareService } from '../src/picker/share.service';
import { eq, fragrances, orders, pickerSessions, settings } from '@lummi/db';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { giftSampleOff } from './harness/gift-sample';
import { orderBody, samarkandPoint, shopper } from './harness/orders';
import type { TestUser } from './harness/sign-init-data';
import { FILL_MG, setConcentrateMg } from './harness/stock';
import { createTestApp, type TestApp } from './harness/test-app';

/**
 * Seam 1 (ADR 0028, ADR 0066): «Подобрать аромат». The server picks from what is in stock, the
 * fake AI only writes. Time is the fake clock (the Tashkent day and month matter).
 */
const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/bts/bts-points.snapshot.json'), 'utf8'),
) as Snapshot;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const NOON = new Date('2026-12-08T07:00:00Z'); // 12:00 in Tashkent
const DAY = 86_400_000;
const ruUser: TestUser = { id: 401, first_name: 'Dilnoza', language_code: 'ru' };
const uzUser: TestUser = { id: 402, first_name: 'Bobur', language_code: 'uz' };

beforeEach(async () => {
  // the share limit lives in the service's memory, which a database reset does not reach
  t.app.get(PickerShareService)['recent'].clear();
  t.edges.clock.set(NOON);
  await t.reset();
  await t.seedCatalog();
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
  // everything in stock: twenty 50 ml fills of concentrate each
  await t.db.update(fragrances).set({ concentrateMg: 20 * FILL_MG[50] });
  await setting('picker.enabled', true);
  const ai = t.edges.pickerAi;
  ai.configured = true;
  ai.fail = false;
  ai.hang = false;
  delete ai.respond;
  ai.calls.length = 0;
  t.edges.telegram.prepared.length = 0;
});

async function setting(key: string, value: unknown) {
  await t.db
    .insert(settings)
    .values({ key, value, updatedAt: t.edges.clock.now() })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

const answers = (over: Partial<PickerAnswers> = {}): PickerAnswers => ({
  audience: 'unisex',
  season: 'any',
  tastes: ['woody'],
  intensity: 'medium',
  budget: 'any',
  ...over,
});
const SOME: PickerAnswers = answers({ tastes: ['sweet', 'musky'] });

type Client = Awaited<ReturnType<typeof t.signIn>>['client'];
const signIn = async (user: TestUser) => (await t.signIn(user)).client;

async function start(
  c: Client,
  a: PickerAnswers = SOME,
  question?: string,
): Promise<PickerResultDto> {
  const res = await c.me.startPicker({ body: { answers: a, ...(question ? { question } : {}) } });
  if (res.status !== 200) throw new Error(`start ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}
const refine = (
  c: Client,
  id: number,
  kind: 'fresher' | 'cheaper' | 'more' | 'text',
  text?: string,
) => c.me.refinePicker({ params: { id }, body: { kind, ...(text ? { text } : {}) } });

/** A fragrance can be bought: some volume has something available. */
const inStock = (r: PickerResultDto) =>
  r.picks.every((p) => !p.fragrance.soldOut && p.fragrance.volumes.some((v) => v.available > 0));
const slugsOf = (r: PickerResultDto) => r.picks.map((p) => p.fragrance.slug);

describe('who may use it', () => {
  it('answers 401 without a session', async () => {
    expect((await t.client.me.picker()).status).toBe(401);
    const res = await t.client.me.startPicker({ body: { answers: SOME } });
    expect(res.status).toBe(401);
  });

  it('ships off: 403 disabled on start and refine, enabled false on the read', async () => {
    await setting('picker.enabled', false);
    const c = await signIn(ruUser);
    const me = await c.me.picker();
    expect(me.status === 200 && me.body.enabled).toBe(false);
    const started = await c.me.startPicker({ body: { answers: SOME } });
    expect(started.status).toBe(403);
    expect(started.body).toEqual({ code: 'disabled' });
    expect((await refine(c, 1, 'more')).status).toBe(403);
    expect(t.edges.pickerAi.calls).toHaveLength(0);
  });

  it('the settings start as the ADR says', async () => {
    const { readSettings } = await import('../src/settings/settings.service');
    await t.db.delete(settings);
    const s = await readSettings(t.db, [
      'picker.enabled',
      'picker.dailyLimit',
      'picker.maxClarifications',
      'picker.monthlyBudget',
      'picker.costPerCallSom',
      'picker.budget.lowMax',
      'picker.budget.midMax',
      'picker.ai.timeoutMs',
    ]);
    expect(s).toEqual({
      'picker.enabled': false,
      'picker.dailyLimit': 20,
      'picker.maxClarifications': 5,
      'picker.monthlyBudget': 500_000,
      'picker.costPerCallSom': 40,
      'picker.budget.lowMax': 120_000,
      'picker.budget.midMax': 200_000,
      'picker.ai.timeoutMs': 8000,
    });
  });
});

describe('control requests: every pick is in stock', () => {
  const combos = (n: number): PickerAnswers[] =>
    Array.from({ length: n }, (_, i) => ({
      audience: PICKER_AUDIENCES[i % 3]!,
      season: PICKER_SEASONS[(i + 1) % 3]!,
      tastes: [PICKER_TASTES[i % 6]!, ...(i % 2 ? [PICKER_TASTES[(i + 2) % 6]!] : [])],
      intensity: PICKER_INTENSITIES[(i + 2) % 3]!,
      budget: PICKER_BUDGETS[i % 4]!,
    }));

  it('20 requests, 10 RU and 10 UZ: three in-stock fragrances each, no cost in the body', async () => {
    const ru = await signIn(ruUser);
    const uz = await signIn(uzUser);
    const all = combos(20);
    for (let i = 0; i < 20; i++) {
      const lang = i % 2 === 0 ? 'ru' : 'uz';
      const r = await start(lang === 'ru' ? ru : uz, all[i]!);
      expect(r.picks.length, `${lang} #${i}`).toBeGreaterThan(0);
      expect(inStock(r), `${lang} #${i}`).toBe(true);
      expect(new Set(slugsOf(r)).size).toBe(r.picks.length);
      expect(r.fewMatches).toBe(r.picks.length < 3);
      expect(Object.keys(r).sort()).toEqual(
        [
          'aiUsed',
          'answers',
          'clarificationsLeft',
          'createdAt',
          'fewMatches',
          'id',
          'picks',
          'requestsLeftToday',
        ].sort(),
      );
      expect(r.aiUsed).toBe(true);
      expect(r.picks.every((p) => p.why !== null)).toBe(true);
    }
    // the AI got the customer's language
    const langs = t.edges.pickerAi.calls.map((c) => c.lang);
    expect(langs.filter((l) => l === 'ru')).toHaveLength(10);
    expect(langs.filter((l) => l === 'uz')).toHaveLength(10);
  });

  it('a fragrance that sells out never appears again', async () => {
    const c = await signIn(ruUser);
    const first = await start(c);
    const gone = first.picks[0]!.fragrance.slug;
    await t.db.update(fragrances).set({ concentrateMg: 0 }).where(eq(fragrances.slug, gone));
    const again = await start(c);
    expect(slugsOf(again)).not.toContain(gone);
    expect(inStock(again)).toBe(true);
    // and the profile drops it too
    await t.db
      .update(fragrances)
      .set({ concentrateMg: 0 })
      .where(eq(fragrances.slug, slugsOf(again)[0]!));
    const me = await c.me.picker();
    if (me.status !== 200) throw new Error('me');
    expect(me.body.profile?.picks.map((p) => p.fragrance.slug)).not.toContain(slugsOf(again)[0]);
  });

  it('nothing in stock: no picks, fewMatches, no AI call', async () => {
    await t.db.update(fragrances).set({ concentrateMg: 0 });
    const r = await start(await signIn(ruUser));
    expect(r.picks).toEqual([]);
    expect(r.fewMatches).toBe(true);
    expect(r.aiUsed).toBe(false);
    expect(t.edges.pickerAi.calls).toHaveLength(0);
  });

  it('a fragrance with one 10 ml bottle left is a candidate', async () => {
    await t.db.update(fragrances).set({ concentrateMg: 0 });
    const [only] = await t.db.select({ slug: fragrances.slug }).from(fragrances);
    await setConcentrateMg(t, only!.slug, FILL_MG[10]);
    const c = await signIn(ruUser);
    const seen: string[] = [];
    for (const taste of PICKER_TASTES) {
      const r = await start(c, answers({ tastes: [taste] }));
      expect(r.picks.length).toBeLessThanOrEqual(1);
      seen.push(...slugsOf(r));
    }
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([only!.slug]));
  });
});

describe('limits', () => {
  it('429 daily_limit on the 21st request; the Tashkent day resets it', async () => {
    const c = await signIn(ruUser);
    let last: PickerResultDto | undefined;
    for (let i = 0; i < 20; i++)
      last = await start(c, answers({ tastes: [PICKER_TASTES[i % 6]!] }));
    expect(last!.requestsLeftToday).toBe(0);
    const over = await c.me.startPicker({ body: { answers: SOME } });
    expect(over.status).toBe(429);
    expect(over.body).toEqual({ code: 'daily_limit' });
    expect((await refine(c, last!.id, 'more')).status).toBe(429);
    const me = await c.me.picker();
    expect(me.status === 200 && me.body.requestsLeftToday).toBe(0);
    // 18:50 UTC is 23:50 in Tashkent: still today; 19:10 UTC is 00:10 tomorrow
    t.edges.clock.set(new Date('2026-12-08T18:50:00Z'));
    const late = await signIn(ruUser);
    expect((await late.me.startPicker({ body: { answers: SOME } })).status).toBe(429);
    t.edges.clock.set(new Date('2026-12-08T19:10:00Z'));
    const next = await (await signIn(ruUser)).me.startPicker({ body: { answers: SOME } });
    expect(next.status).toBe(200);
  });

  it('the limit is a setting and is per customer', async () => {
    await setting('picker.dailyLimit', 2);
    const a = await signIn(ruUser);
    const b = await signIn(uzUser);
    await start(a);
    await start(a);
    expect((await a.me.startPicker({ body: { answers: SOME } })).status).toBe(429);
    expect((await b.me.startPicker({ body: { answers: SOME } })).status).toBe(200);
  });

  it('concurrent requests cannot pass the limit', async () => {
    await setting('picker.dailyLimit', 3);
    const c = await signIn(ruUser);
    const res = await Promise.all(
      Array.from({ length: 8 }, () => c.me.startPicker({ body: { answers: SOME } })),
    );
    expect(res.filter((r) => r.status === 200)).toHaveLength(3);
    expect(res.filter((r) => r.status === 429)).toHaveLength(5);
  });

  it('five refinements, then 409 clarifications_exhausted; none repeats a shown fragrance', async () => {
    const c = await signIn(ruUser);
    const first = await start(
      c,
      answers({ audience: 'unisex', tastes: ['woody', 'musky', 'sweet'] }),
    );
    expect(first.clarificationsLeft).toBe(5);
    const seen = new Set(slugsOf(first));
    let prev = first;
    for (let i = 1; i <= 5; i++) {
      const res = await refine(c, first.id, 'more');
      if (res.status !== 200) throw new Error(`refine ${i}: ${res.status}`);
      expect(res.body.id).toBe(first.id);
      expect(res.body.clarificationsLeft).toBe(5 - i);
      expect(res.body.requestsLeftToday).toBe(prev.requestsLeftToday - 1);
      for (const s of slugsOf(res.body)) {
        expect(seen.has(s), `${s} shown twice`).toBe(false);
        seen.add(s);
      }
      expect(inStock(res.body)).toBe(true);
      prev = res.body;
    }
    const sixth = await refine(c, first.id, 'more');
    expect(sixth.status).toBe(409);
    expect(sixth.body).toEqual({ code: 'clarifications_exhausted' });
  });

  it('fresher, cheaper and text refine; text is required; unknown or foreign ids are 404', async () => {
    const c = await signIn(ruUser);
    const other = await signIn(uzUser);
    const first = await start(c, answers({ budget: 'high', tastes: ['woody'] }));
    const f = await refine(c, first.id, 'fresher');
    // the seed prices every fragrance alike: nothing is cheaper, and that is said, not faked
    const same = await refine(c, first.id, 'cheaper');
    expect([same.status, same.body]).toEqual([409, { code: 'no_more' }]);
    const tx = await refine(c, first.id, 'text', 'хочу что-нибудь с ванилью');
    expect([f.status, tx.status]).toEqual([200, 200]);
    expect((await refine(c, first.id, 'text')).status).toBe(422);
    expect((await refine(c, 999_999, 'more')).status).toBe(404);
    expect((await refine(other, first.id, 'more')).status).toBe(404);
    // the free text went to the AI, a refinement made a new call
    expect(t.edges.pickerAi.calls.at(-1)!.freeText).toContain('ванилью');
  });
});

describe('a refinement with nothing new', () => {
  it('keeps the three cards and charges neither a clarification nor a request', async () => {
    const c = await signIn(ruUser);
    const first = await start(c);
    // only the three shown stay in the shop: there is nothing else to offer
    const keep = new Set(slugsOf(first));
    const rows = await t.db.select({ slug: fragrances.slug }).from(fragrances);
    for (const r of rows.filter((x) => !keep.has(x.slug)))
      await t.db.update(fragrances).set({ hidden: true }).where(eq(fragrances.slug, r.slug));
    const before = first;
    const res = await refine(c, first.id, 'more');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ code: 'no_more' });
    const calls = t.edges.pickerAi.calls.length;
    const again = await refine(c, first.id, 'more');
    expect(again.status).toBe(409);
    expect(t.edges.pickerAi.calls).toHaveLength(calls);
    const me = await c.me.picker();
    expect(me.status === 200 && me.body.profile?.picks.map((p) => p.fragrance.slug)).toEqual(
      slugsOf(before),
    );
    expect(me.status === 200 && me.body.requestsLeftToday).toBe(before.requestsLeftToday);
  });
});

describe('the AI is optional', () => {
  it('failure, timeout or a missing key: the same picks, why null, aiUsed false, 200', async () => {
    const c = await signIn(ruUser);
    t.edges.pickerAi.fail = true;
    const failed = await start(c);
    expect(failed.picks.length).toBeGreaterThan(0);
    expect(failed.picks.every((p) => p.why === null)).toBe(true);
    expect(failed.aiUsed).toBe(false);

    t.edges.pickerAi.fail = false;
    t.edges.pickerAi.hang = true;
    await setting('picker.ai.timeoutMs', 500);
    const began = Date.now();
    const slow = await start(c);
    expect(Date.now() - began).toBeLessThan(4000);
    expect(slow.picks.every((p) => p.why === null)).toBe(true);
    expect(slow.aiUsed).toBe(false);

    t.edges.pickerAi.hang = false;
    t.edges.pickerAi.configured = false;
    const calls = t.edges.pickerAi.calls.length;
    const none = await start(c);
    expect(none.aiUsed).toBe(false);
    expect(t.edges.pickerAi.calls).toHaveLength(calls);
  });

  it('a banned word drops only that text; a malformed answer drops all', async () => {
    const c = await signIn(ruUser);
    t.edges.pickerAi.respond = (input) => ({
      why: Object.fromEntries(
        input.candidates.map((cand, i) => [
          String(cand.id),
          i === 0
            ? 'Это копия известного аромата, подойдёт вам.'
            : 'Тёплый аромат по мотивам Chanel: подойдёт вам на каждый день.',
        ]),
      ),
    });
    const r = await start(c);
    expect(r.picks[0]!.why).toBeNull();
    expect(r.picks.slice(1).every((p) => p.why !== null)).toBe(true);
    expect(r.aiUsed).toBe(true);

    t.edges.pickerAi.respond = () => ({ unexpected: true });
    const bad = await start(c);
    expect(bad.picks.every((p) => p.why === null)).toBe(true);
    expect(bad.aiUsed).toBe(false);

    t.edges.pickerAi.respond = () => 'not json at all';
    expect((await start(c)).aiUsed).toBe(false);
  });

  it('the monthly budget stops the AI, not the picks; a new month starts again', async () => {
    await setting('picker.monthlyBudget', 100);
    await setting('picker.costPerCallSom', 60);
    const c = await signIn(ruUser);
    await start(c); // spend 0 < 100: asks, spend 60
    await start(c); // 60 < 100: asks, spend 120
    const over = await start(c); // 120 >= 100: no call
    expect(t.edges.pickerAi.calls).toHaveLength(2);
    expect(over.picks.length).toBeGreaterThan(0);
    expect(over.picks.every((p) => p.why === null)).toBe(true);
    expect(over.aiUsed).toBe(false);
    const owner = await t.ownerSession();
    const admin = await owner.client.admin.adminPicker.get({ query: {} });
    if (admin.status !== 200) throw new Error('admin');
    expect(admin.body).toMatchObject({
      budgetReached: true,
      spentThisMonth: 120,
      callsThisMonth: 2,
      billed: null,
      monthlyBudget: 100,
    });
    // the 1st of the next month in Tashkent
    t.edges.clock.set(new Date('2026-12-31T19:30:00Z'));
    const fresh = await start(await signIn(ruUser));
    expect(fresh.aiUsed).toBe(true);
    expect(t.edges.pickerAi.calls).toHaveLength(3);
  });
});

describe('privacy and language', () => {
  it('no name, phone, handle or id ever reaches the AI', async () => {
    const c = await shopper(
      t,
      { id: 403, first_name: 'Dilnoza', last_name: 'Karimova', language_code: 'ru' },
      '998901234567',
    );
    const me = await c.me.get();
    const id = me.status === 200 ? me.body.id : -1;
    await start(
      c,
      SOME,
      'Для мамы, звоните +998 90 123 45 67 или @dilnoza_k, mail dil@mail.uz. Свежее.',
    );
    const sent = JSON.stringify(t.edges.pickerAi.calls);
    for (const secret of ['Dilnoza', 'Karimova', '998', '90 123', '@', 'dil@', '403']) {
      expect(sent, secret).not.toContain(secret);
    }
    const call = t.edges.pickerAi.calls[0]!;
    expect(Object.keys(call).sort()).toEqual(['answers', 'candidates', 'freeText', 'lang']);
    expect(call.freeText).toContain('Свежее');
    expect(call.candidates).toHaveLength(3);
    for (const cand of call.candidates)
      expect(Object.keys(cand).sort()).toEqual([
        'brand',
        'family',
        'id',
        'name',
        'notes',
        'season',
      ]);
    expect(id).toBeGreaterThan(0);
  });

  it('UZ customers get UZ text and UZ notes; a language switch hides the old text', async () => {
    const c = await signIn(uzUser);
    const r = await start(c);
    const call = t.edges.pickerAi.calls[0]!;
    expect(call.lang).toBe('uz');
    expect(call.candidates[0]!.season).toMatch(/bahor|kuz|yil/);
    expect(r.picks.every((p) => p.why!.includes('asosidagi'))).toBe(true);
    // the customer switches to Russian: yesterday's Uzbek text is not shown to them
    const { customers } = await import('@lummi/db');
    await t.db.update(customers).set({ language: 'ru' });
    const me = await c.me.picker();
    if (me.status !== 200) throw new Error('me');
    expect(me.body.profile?.picks.length).toBeGreaterThan(0);
    expect(me.body.profile?.picks.every((p) => p.why === null)).toBe(true);
  });

  it("shows no one else's profile", async () => {
    const a = await signIn(ruUser);
    const b = await signIn(uzUser);
    await start(a);
    const me = await b.me.picker();
    expect(me.status === 200 && me.body.profile).toBeNull();
    const own = await a.me.picker();
    expect(own.status === 200 && own.body.profile?.picks.length).toBeGreaterThan(0);
  });
});

describe("the owner's view", () => {
  const adminGet = async (query: { cursor?: string; limit?: number } = {}) => {
    const owner = await t.ownerSession();
    const res = await owner.client.admin.adminPicker.get({ query: { limit: 30, ...query } });
    if (res.status !== 200) throw new Error(`admin ${res.status}`);
    return res.body;
  };

  it('is the owner only: a manager 403, no session 401', async () => {
    const m = await t.managerSession();
    expect((await m.client.admin.adminPicker.get({ query: {} })).status).toBe(403);
    expect((await t.client.admin.adminPicker.get({ query: {} })).status).toBe(401);
    expect((await (await signIn(ruUser)).admin.adminPicker.get({ query: {} })).status).toBe(401);
  });

  it('reports the state, the key, the spend and the history with a cursor', async () => {
    const c = await signIn(ruUser);
    expect((await adminGet()).aiConfigured).toBe(true);
    t.edges.pickerAi.configured = false;
    expect(await adminGet()).toMatchObject({ aiConfigured: false, enabled: true, history: [] });
    t.edges.pickerAi.configured = true;
    for (let i = 0; i < 3; i++)
      await start(c, answers({ tastes: [PICKER_TASTES[i]!] }), i === 0 ? 'Вопрос' : undefined);
    const all = await adminGet();
    expect(all).toMatchObject({ sessions30d: 3, callsThisMonth: 3, spentThisMonth: 120 });
    expect(all.history.map((h) => h.id)).toEqual(
      [...all.history.map((h) => h.id)].sort((x, y) => y - x),
    );
    expect(all.history).toHaveLength(3);
    expect(all.history[2]).toMatchObject({
      question: 'Вопрос',
      customerName: 'Dilnoza',
      aiUsed: true,
    });
    expect(all.history[0]!.picks.every((p) => p.name !== '')).toBe(true);
    const p1 = await adminGet({ limit: 2 });
    expect(p1.history).toHaveLength(2);
    expect(p1.nextCursor).not.toBeNull();
    const p2 = await adminGet({ limit: 2, cursor: p1.nextCursor! });
    expect(p2.history).toHaveLength(1);
    expect(p2.nextCursor).toBeNull();
  });

  describe('share with a purchase', () => {
    async function order(c: Client, slug: string, ml: 10 | 30 = 10) {
      const add = await c.cart.addLine({ body: { slug, ml, qty: 1 } });
      if (add.status !== 200) throw new Error(`add ${add.status}`);
      const point = await samarkandPoint(t);
      const quote = await c.checkout.get({ query: { regionId: point.regionId } });
      if (quote.status !== 200) throw new Error(`checkout ${quote.status}`);
      const res = await c.orders.create({
        body: {
          ...orderBody(point.id, quote.body.quote.total),
          confirmedDiscount: quote.body.quote.discount,
        },
      });
      if (res.status !== 201) throw new Error(`order ${res.status} ${JSON.stringify(res.body)}`);
      return res.body.number;
    }

    it('counts an order of a picked fragrance within 7 days, not a cancelled one nor a late one', async () => {
      const c = await shopper(t, ruUser, '998901110001');
      const r1 = await start(c, answers({ tastes: ['woody'] }));
      expect((await adminGet()).bought30d).toBe(0);
      const number = await order(c, r1.picks[0]!.fragrance.slug);
      // placed but not paid: not a purchase
      expect((await adminGet()).bought30d).toBe(0);
      await t.db
        .update(orders)
        .set({ status: 'payment_confirmed' })
        .where(eq(orders.number, number));
      let a = await adminGet();
      expect(a).toMatchObject({ sessions30d: 1, bought30d: 1, boughtShare: 1 });
      expect(a.history[0]!.bought).toBe(true);

      await t.db.update(orders).set({ status: 'returned' }).where(eq(orders.number, number));
      expect((await adminGet()).bought30d).toBe(0);

      // cancelled: not a purchase
      await t.db.update(orders).set({ status: 'cancelled' }).where(eq(orders.number, number));
      a = await adminGet();
      expect(a).toMatchObject({ bought30d: 0, boughtShare: 0 });
      expect(a.history[0]!.bought).toBe(false);
    });

    it('does not count an order of another fragrance or one placed after the 7 days', async () => {
      const c = await shopper(t, ruUser, '998901110001');
      const r1 = await start(c, answers({ tastes: ['woody'] }));
      const picked = new Set(slugsOf(r1));
      const { fragrances: fr } = await import('@lummi/db');
      const rows = await t.db.select({ slug: fr.slug }).from(fr);
      const other = rows.map((x) => x.slug).find((s) => !picked.has(s))!;
      await order(c, other);
      expect((await adminGet()).bought30d).toBe(0);
      t.edges.clock.set(new Date(NOON.getTime() + 8 * DAY));
      // a pick made 8 days ago, an order of it now: outside the window
      const later = await shopper(t, ruUser, '998901110001');
      await order(later, r1.picks[0]!.fragrance.slug, 30);
      const a = await adminGet();
      expect(a.bought30d).toBe(0);
      expect(a.history[0]!.bought).toBe(false);
    });
  });

  it('keeps one row per pick: refinements update the session, not add rows', async () => {
    const c = await signIn(ruUser);
    const r = await start(c);
    await refine(c, r.id, 'more');
    const rows = await t.db.select().from(pickerSessions);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ refinements: 1, aiCalls: 2, aiCostSom: 80, lang: 'ru' });
  });
});

describe('«Поделиться»: the card goes to Telegram as a prepared message', () => {
  const card = (width = 1080, height = 1350) =>
    sharp({ create: { width, height, channels: 3, background: '#f5f2ec' } })
      .jpeg()
      .toBuffer();
  const upload = (token: string, body: Buffer) =>
    fetch(`${t.baseUrl}/me/picker/card`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'image/jpeg' },
      body: new Uint8Array(body),
    });

  it('prepares the picture with the referral link and serves it by an unguessable name', async () => {
    await setting('referral.enabled', true);
    const { token } = await t.signIn(ruUser);
    const res = await upload(token, await card());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ preparedId: 'prepared-1' });

    const [{ userId, share }] = t.edges.telegram.prepared as [
      (typeof t.edges.telegram.prepared)[number],
    ];
    expect(userId).toBe(ruUser.id);
    expect(share.button.url).toMatch(/\?startapp=r_/);
    expect(share.caption).toContain(share.button.url);
    expect(share.photoUrl).toMatch(
      /^https:\/\/miniapp\.test\.invalid\/api\/share-cards\/[0-9a-f]{40}\.jpg\?v=/,
    );
    const path = new URL(share.photoUrl).pathname.replace('/api', '');
    const served = await fetch(`${t.baseUrl}${path}`);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/jpeg');
    expect((await fetch(`${t.baseUrl}/share-cards/${'0'.repeat(40)}.jpg`)).status).toBe(404);
  });

  it('takes five cards a minute from one customer, then says to wait', async () => {
    const { token } = await t.signIn({ id: 7301, first_name: 'Loop', language_code: 'ru' });
    const picture = await card();
    for (let i = 0; i < 5; i++) expect((await upload(token, picture)).status).toBe(200);
    expect((await upload(token, picture)).status).toBe(429);
  });

  it('keeps nothing but a card-sized JPEG, and nothing while the picker is off', async () => {
    const { token } = await t.signIn(uzUser);
    expect((await upload(token, await card(800, 800))).status).toBe(422);
    expect((await upload(token, Buffer.from('not a picture'))).status).toBe(422);
    expect((await upload(token, Buffer.alloc(1_100_000))).status).toBe(413);
    expect((await upload('nonsense', await card())).status).toBe(401);
    await setting('picker.enabled', false);
    expect((await upload(token, await card())).status).toBe(403);
    expect(t.edges.telegram.prepared).toHaveLength(0);
  });
});
