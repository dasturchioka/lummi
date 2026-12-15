import { and, eq, fragrances, pickerChats, pickerSessions, settings, volumes } from '@lummi/db';
import { formatMoney } from '@lummi/i18n';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TestUser } from './harness/sign-init-data';
import { FILL_MG } from './harness/stock';
import { createTestApp, type TestApp } from './harness/test-app';

/** Seam: the Mini App's AI advisor, from the customer's words to the three cards (ADR 0066). */
let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const uz: TestUser = { id: 461, first_name: 'Aziz', language_code: 'uz' };
const ru: TestUser = { id: 462, first_name: 'Dilnoza', language_code: 'ru' };

beforeEach(async () => {
  await t.reset();
  const ai = t.edges.pickerAi;
  ai.chats.length = 0;
  ai.calls.length = 0;
  ai.turns = [];
  ai.fail = false;
  ai.hang = false;
  ai.configured = true;
  await t.seedCatalog();
  await t.db.update(fragrances).set({ concentrateMg: 20 * FILL_MG[50] });
  await t.db.update(volumes).set({ photoHash: '0123456789abcdef' });
  await setting('picker.enabled', true);
  await setting('picker.chat.enabled', true);
});

async function setting(key: string, value: unknown) {
  await t.db
    .insert(settings)
    .values({ key, value, updatedAt: t.edges.clock.now() })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

const signIn = async (user: TestUser = uz) => (await t.signIn(user)).client;
type Client = Awaited<ReturnType<typeof signIn>>;

async function say(c: Client, text: string) {
  const res = await c.me.advisorSay({ body: { text } });
  if (res.status !== 200) throw new Error(`say ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}
async function state(c: Client) {
  const res = await c.me.advisor();
  if (res.status !== 200) throw new Error(`get ${res.status}`);
  return res.body;
}
const turn = (more: Record<string, unknown>) => ({
  reply: null,
  intent: 'pick',
  ready: false,
  fresh_search: false,
  audience: null,
  season: null,
  tastes: [],
  intensity: null,
  budget: null,
  ...more,
});
const ready = turn({ ready: true, audience: 'femme', tastes: ['sweet'] });

describe('who may use it', () => {
  it('answers 401 without a session', async () => {
    expect((await t.client.me.advisor()).status).toBe(401);
    expect((await t.client.me.advisorSay({ body: { text: 'salom' } })).status).toBe(401);
    expect((await t.client.me.advisorReset({ body: {} })).status).toBe(401);
  });

  it('is off without the chat switch, the picker switch or an AI key: 403 disabled', async () => {
    const c = await signIn();
    for (const off of [
      () => setting('picker.chat.enabled', false),
      () => setting('picker.enabled', false),
      () => {
        t.edges.pickerAi.configured = false;
      },
    ]) {
      await setting('picker.enabled', true);
      await setting('picker.chat.enabled', true);
      t.edges.pickerAi.configured = true;
      await off();
      const got = await state(c);
      expect(got).toEqual({
        enabled: false,
        photos: false,
        history: [],
        picks: [],
        sessionId: null,
        messagesLeftToday: 0,
      });
      const said = await c.me.advisorSay({ body: { text: 'atir kerak' } });
      expect(said.status).toBe(403);
      expect(said.body).toEqual({ code: 'disabled' });
      const reset = await c.me.advisorReset({ body: {} });
      expect(reset.status).toBe(403);
      expect(reset.body).toEqual({ code: 'disabled' });
    }
    expect(t.edges.pickerAi.chats).toHaveLength(0);
  });
});

describe('the talk', () => {
  it('greets in the customer’s language without saving or spending anything', async () => {
    const got = await state(await signIn(uz));
    expect(got.enabled).toBe(true);
    expect(got.history).toHaveLength(1);
    expect(got.history[0]).toMatchObject({ role: 'bot' });
    expect(got.history[0]?.text).toContain('sovgʻagami');
    expect(got.picks).toEqual([]);
    expect(got.sessionId).toBeNull();
    expect(got.messagesLeftToday).toBe(30);
    expect((await state(await signIn(ru))).history[0]?.text).toContain('в подарок');
    expect(await t.db.select().from(pickerChats)).toHaveLength(0);
    expect(t.edges.pickerAi.chats).toHaveLength(0);
  });

  it('does not say the same line twice, except where to write about an order', async () => {
    const c = await signIn();
    const again = turn({ reply: 'Atir kim uchun?' });
    t.edges.pickerAi.turns = [again, again];
    expect((await say(c, 'salom')).reply).toBe('Atir kim uchun?');
    const second = (await say(c, 'sen kimsan')).reply;
    expect(second).not.toBe('Atir kim uchun?');
    expect(second).toContain('Boshqacha');
    t.edges.pickerAi.turns = [turn({ intent: 'manager' }), turn({ intent: 'manager' })];
    const first = (await say(c, 'buyurtma qayerda')).reply;
    expect((await say(c, 'buyurtma qachon keladi')).reply).toBe(first);
  });

  it('reads a perfume off a photo and picks by it, only with the photo switch on', async () => {
    const { token, client: c } = await t.signIn(uz);
    const png = await sharp({
      create: { width: 8, height: 8, channels: 3, background: '#cfc6b8' },
    })
      .png()
      .toBuffer();
    const bytes = new Uint8Array(png);
    const upload = () =>
      fetch(`${t.baseUrl}/me/advisor/photo`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'image/png' },
        body: bytes,
      });
    expect((await upload()).status).toBe(403);
    await setting('picker.chat.photos', true);
    expect((await state(c)).photos).toBe(true);
    const [known] = await t.db
      .select()
      .from(fragrances)
      .where(eq(fragrances.type, 'unisex'))
      .limit(1);
    t.edges.pickerAi.turns = [
      turn({
        seen: `${known!.originalBrand} ${known!.name}`,
        tastes: ['sweet'],
        reply: 'Zoʻr atir ekan!',
      }),
    ];
    const res = await upload();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { reply: string; picks: { fragrance: { slug: string } }[] };
    expect(body.reply).toBe('Zoʻr atir ekan!');
    expect(body.picks).toHaveLength(3);
    expect(body.picks.map((p) => p.fragrance.slug)).toContain(known!.slug);
    expect(t.edges.pickerAi.chats.at(-1)?.image?.mime).toBe('image/jpeg');
    expect((await state(c)).history.at(-2)?.text).toContain('📷');
  });

  it('asks the next question, then ends with three picks that carry a «why»', async () => {
    const c = await signIn();
    t.edges.pickerAi.turns = [
      turn({ audience: 'femme', reply: 'Zoʻr tanlov! Qanday hid unga yoqadi?' }),
      turn({ ready: true, tastes: ['sweet'], reply: 'Mana, koʻring.' }),
    ];
    const first = await say(c, 'xotinimga sovga');
    expect(first).toMatchObject({
      reply: 'Zoʻr tanlov! Qanday hid unga yoqadi?',
      picks: [],
      sessionId: null,
      offerSurvey: false,
      messagesLeftToday: 29,
    });
    const second = await say(c, 'shirin hidlarni yaxshi koradi');
    expect(second.reply).toBe('Mana, koʻring.');
    expect(second.picks).toHaveLength(3);
    expect(second.picks.every((p) => p.why && !p.fragrance.soldOut)).toBe(true);
    expect(second.sessionId).not.toBeNull();
    expect(second.clarificationsLeft).toBeGreaterThan(0);
    expect(second.messagesLeftToday).toBe(28);
    expect(t.edges.pickerAi.chats[1]?.known).toEqual({ audience: 'femme' });
    const [session] = await t.db.select().from(pickerSessions);
    expect(session?.id).toBe(second.sessionId);
    expect(session?.answers).toMatchObject({ audience: 'femme', tastes: ['sweet'] });

    // a reload shows the talk and the same cards
    const after = await state(c);
    expect(after.history.map((h) => h.role)).toEqual(['user', 'bot', 'user', 'bot']);
    expect(after.sessionId).toBe(second.sessionId);
    expect(after.picks.map((p) => p.fragrance.slug)).toEqual(
      second.picks.map((p) => p.fragrance.slug),
    );
    expect(after.messagesLeftToday).toBe(28);
  });

  it('does not show a fragrance that has sold out since', async () => {
    const c = await signIn();
    t.edges.pickerAi.turns = [ready];
    const r = await say(c, 'xotinimga shirin atir');
    const gone = r.picks[0]!.fragrance.slug;
    await t.db.update(fragrances).set({ concentrateMg: 0 }).where(eq(fragrances.slug, gone));
    const after = await state(c);
    expect(after.picks.map((p) => p.fragrance.slug)).not.toContain(gone);
  });

  it('refines the pick on a follow-up message', async () => {
    const c = await signIn();
    t.edges.pickerAi.turns = [ready, turn({})];
    const first = await say(c, 'xotinimga shirin atir');
    const second = await say(c, 'yana boshqa variantlar');
    expect(second.sessionId).toBe(first.sessionId);
    expect(second.picks).toHaveLength(3);
    expect(second.clarificationsLeft).toBe(first.clarificationsLeft - 1);
    const [session] = await t.db.select().from(pickerSessions);
    expect(session?.refinements).toBe(1);
  });

  it('shows the pick after three messages even if the AI keeps asking, and offers the survey', async () => {
    const c = await signIn();
    t.edges.pickerAi.turns = [
      turn({ audience: 'homme', tastes: ['woody'], reply: 'Qaysi faslga?' }),
      turn({ reply: 'Qanchalik kuchli?' }),
      turn({ reply: 'Yana bir savol?' }),
    ];
    const a = await say(c, 'ogaynimga yogoch hidli');
    expect(a.offerSurvey).toBe(false);
    await say(c, 'bilmadim');
    const third = await say(c, 'farqi yoq');
    expect(third.picks).toHaveLength(3);
  });

  it('sends orders and complaints to the manager, other talk gets a polite redirect', async () => {
    const c = await signIn();
    t.edges.pickerAi.turns = [turn({ intent: 'manager', reply: 'x' }), turn({ intent: 'other' })];
    const m = await say(c, 'buyurtmam qayerda?');
    expect(m.reply).toContain('@lummi_manager');
    expect(m.picks).toEqual([]);
    const o = await say(c, 'ob-havo qanday?');
    expect(o.reply).toContain('atir tanlashda');
    expect(o.picks).toEqual([]);
  });

  it('never returns what the AI must not say', async () => {
    const c = await signIn();
    t.edges.pickerAi.turns = [turn({ reply: 'Bu original atir, 50 000 soʻm' })];
    const r = await say(c, 'salom');
    expect(r.reply).not.toMatch(/original|000/);
    expect(r.reply).toBeTruthy();
  });

  it('starts anew on reset and keeps the day’s count', async () => {
    const c = await signIn();
    t.edges.pickerAi.turns = [ready];
    await say(c, 'xotinimga shirin atir');
    const res = await c.me.advisorReset({ body: {} });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.body.history).toHaveLength(1);
    expect(res.body.picks).toEqual([]);
    expect(res.body.sessionId).toBeNull();
    expect(res.body.messagesLeftToday).toBe(29);
  });
});

describe('when the AI cannot answer', () => {
  it('offers the survey when the AI fails or hangs', async () => {
    const c = await signIn();
    t.edges.pickerAi.fail = true;
    const failed = await say(c, 'atir kerak');
    expect(failed).toMatchObject({ offerSurvey: true, picks: [], sessionId: null });
    expect(failed.reply).toContain('savollar');
    t.edges.pickerAi.fail = false;

    t.edges.pickerAi.hang = true;
    await setting('picker.ai.timeoutMs', 500);
    const hung = await say(c, 'atir kerak');
    expect(hung.offerSurvey).toBe(true);
    expect(hung.reply).toBeTruthy();
    // both calls were counted: a failure still cost one
    expect(hung.messagesLeftToday).toBe(28);
  });

  it('offers the survey over the daily limit, without calling the AI', async () => {
    const c = await signIn(ru);
    await setting('picker.chat.dailyMessages', 2);
    await say(c, 'один');
    await say(c, 'два');
    const calls = t.edges.pickerAi.chats.length;
    const over = await say(c, 'три');
    expect(over).toMatchObject({ offerSurvey: true, picks: [], messagesLeftToday: 0 });
    expect(over.reply).toContain('по вопросам');
    expect(t.edges.pickerAi.chats).toHaveLength(calls);
    expect((await state(c)).messagesLeftToday).toBe(0);
  });

  it('offers the survey when the month’s budget is spent', async () => {
    const c = await signIn();
    await setting('picker.monthlyBudget', 0);
    const r = await say(c, 'atir kerak');
    expect(r.offerSurvey).toBe(true);
    expect(t.edges.pickerAi.chats).toHaveLength(0);
  });
});

describe('privacy and order', () => {
  it('keeps phone numbers and handles away from the AI and out of its memory', async () => {
    const c = await signIn();
    await say(c, 'telefonim +998 90 123 45 67, @aziz_a, atir kerak');
    expect(JSON.stringify(t.edges.pickerAi.chats)).not.toMatch(/998|aziz_a/);
    const [row] = await t.db.select().from(pickerChats);
    expect(JSON.stringify(row?.state)).not.toMatch(/998|aziz_a/);
  });

  it('answers a message that was only a phone number with a polite line, not nothing', async () => {
    const c = await signIn();
    const r = await say(c, '+998 90 123 45 67');
    expect(r.reply).toBeTruthy();
    expect(t.edges.pickerAi.chats).toHaveLength(0);
  });

  it('serializes two quick messages of one customer', async () => {
    const c = await signIn();
    t.edges.pickerAi.turns = [
      turn({ audience: 'femme', reply: 'Birinchi javob' }),
      turn({ reply: 'Ikkinchi javob' }),
    ];
    const [a, b] = await Promise.all([say(c, 'birinchi xabar'), say(c, 'ikkinchi xabar')]);
    expect([a.reply, b.reply].sort()).toEqual(['Birinchi javob', 'Ikkinchi javob']);
    // the second call saw the first message and its answer
    const second = t.edges.pickerAi.chats[1]!;
    expect(second.history.map((h) => h.text)).toContain('Birinchi javob');
    const got = await state(c);
    expect(got.history.map((h) => h.text)).toEqual([
      'birinchi xabar',
      'Birinchi javob',
      'ikkinchi xabar',
      'Ikkinchi javob',
    ]);
    expect(got.messagesLeftToday).toBe(28);
  });

  it('keeps the bot’s talk and the app’s talk in one state per customer', async () => {
    const c = await signIn();
    t.edges.pickerAi.turns = [turn({ audience: 'femme', reply: 'Qanday hid?' })];
    await say(c, 'xotinimga');
    const [row] = await t.db.select().from(pickerChats);
    expect(row?.state.slots).toEqual({ audience: 'femme' });
  });
});

describe('questions about a fragrance', () => {
  async function one() {
    const [f] = await t.db.select().from(fragrances).where(eq(fragrances.name, 'Imagination'));
    return f!;
  }

  it('sends the named card to the AI, tolerating a typo, and shows it under the answer', async () => {
    const c = await signIn();
    const f = await one();
    const reply = `${f.name} ${f.originalBrand} asosida, turgʻunligi ${f.longevityUz}.`;
    t.edges.pickerAi.turns = [turn({ intent: 'info', about: [f.name], reply })];
    const said = await say(c, 'faqat imadination haqida notalari turgʻunligi');
    expect(said.reply).toBe(reply);
    expect(said.picks.map((p) => p.fragrance.slug)).toEqual([f.slug]);
    expect(said.sessionId).toBeNull();
    expect(t.edges.pickerAi.chats).toHaveLength(1);
    const facts = t.edges.pickerAi.chats[0]!.facts;
    expect(facts).toContain(`### ${f.name}`);
    expect(facts).toContain(f.longevityUz);
    expect(facts).toContain('base notes:');
    expect(t.edges.pickerAi.chats[0]!.catalog).toContain(`${f.name} (${f.originalBrand})`);
    expect(await t.db.select().from(pickerSessions)).toHaveLength(0);
  });

  it('keeps the card for a follow-up and writes the price itself', async () => {
    const c = await signIn(ru);
    const f = await one();
    const [v] = await t.db
      .select()
      .from(volumes)
      .where(and(eq(volumes.fragranceId, f.id), eq(volumes.ml, 30)));
    t.edges.pickerAi.turns = [
      turn({ intent: 'info', about: [f.name], reply: 'Да, это стойкий аромат.' }),
      turn({ intent: 'info', money: ['price'], reply: 'Вот цены:' }),
    ];
    await say(c, 'расскажите про Imagination');
    const second = await say(c, 'а сколько стоит?');
    const price = formatMoney(v!.price, 'ru').replace(/\s+/g, ' ');
    expect(second.reply).toContain('Вот цены:');
    expect(second.reply).toContain(`${f.name}:`);
    expect(second.reply?.replace(/[^\S\n]+/g, ' ')).toContain(price);
    expect(second.picks).toEqual([]);
    const facts = t.edges.pickerAi.chats[1]!.facts;
    expect(facts).toContain(`### ${f.name}`);
    expect(facts).not.toContain(formatMoney(v!.price, 'ru'));
  });

  it('answers a delivery question without the fragrance talked about before', async () => {
    const c = await signIn(ru);
    const f = await one();
    t.edges.pickerAi.turns = [
      turn({ intent: 'info', about: [f.name], reply: 'Да, это стойкий аромат.' }),
      turn({ intent: 'info', money: ['delivery'], reply: 'Всего 30 тысяч!' }),
    ];
    await say(c, 'расскажите про Imagination');
    const said = await say(c, 'сколько стоит доставка?');
    expect(said.reply).toContain('Доставка BTS');
    expect(said.reply).toContain(formatMoney(250_000, 'ru'));
    expect(said.reply).not.toContain(f.descriptionRu);
  });

  it('counts one message and two calls when it asks again, and drops what it wrote blind', async () => {
    const c = await signIn(ru);
    const f = await one();
    const ai = t.edges.pickerAi;
    ai.turns = [turn({ intent: 'info', about: [f.name], reply: 'Там кожа и дым.' })];
    const chat = ai.chat.bind(ai);
    let calls = 0;
    ai.chat = async (input) => {
      if (++calls > 1) throw new Error('provider down');
      return chat(input);
    };
    try {
      const said = await say(c, 'что за тот с чаем от вюиттона');
      expect(said.messagesLeftToday).toBe(29);
      expect(said.reply).toContain(f.descriptionRu);
      const [row] = await t.db.select().from(pickerChats);
      expect(row!.state.log).toHaveLength(1);
    } finally {
      ai.chat = chat;
    }
  });

  it('asks again with the card when only the AI could read the name', async () => {
    const c = await signIn(ru);
    const f = await one();
    const answer = turn({ intent: 'info', about: [f.name], reply: 'Чай и имбирь, очень свежо.' });
    t.edges.pickerAi.turns = [answer, answer];
    const said = await say(c, 'что за тот с чаем от вюиттона');
    expect(t.edges.pickerAi.chats).toHaveLength(2);
    expect(t.edges.pickerAi.chats[1]!.facts).toContain(`### ${f.name}`);
    expect(said.reply).toBe('Чай и имбирь, очень свежо.');
    expect(said.picks).toHaveLength(1);
  });

  it('answers with the card’s own words when the AI invents a number', async () => {
    const c = await signIn(ru);
    const f = await one();
    t.edges.pickerAi.turns = [
      turn({ intent: 'info', about: [f.name], money: ['price'], reply: 'Всего 77 000 сум!' }),
    ];
    const said = await say(c, 'Imagination сколько стоит');
    expect(said.reply).not.toContain('77');
    expect(said.reply).toContain(f.longevityRu);
    expect(said.reply).toContain(f.descriptionRu);
  });
});
