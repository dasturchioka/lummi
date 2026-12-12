import sharp from 'sharp';
import { customers, fragrances, pickerChats, pickerSessions, settings, volumes } from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TestUser } from './harness/sign-init-data';
import { FILL_MG } from './harness/stock';
import { createTestApp, type TestApp } from './harness/test-app';

/** Seam: the bot's talk, from the customer's words to the three cards. */
let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
  t.startWorker();
});
afterAll(() => t.close());

const user: TestUser = { id: 452, first_name: 'Aziz', language_code: 'uz' };
let updateId = 9000;

beforeEach(async () => {
  await t.reset();
  t.edges.telegram.reset();
  t.edges.pickerAi.chats.length = 0;
  t.edges.pickerAi.calls.length = 0;
  t.edges.pickerAi.turns = [];
  t.edges.pickerAi.fail = false;
  t.edges.pickerAi.hang = false;
  t.edges.pickerAi.configured = true;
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

const from = { id: user.id, is_bot: false, first_name: user.first_name, language_code: 'uz' };
const chat = { id: user.id, type: 'private', first_name: user.first_name };
const write = (text: string) => {
  const id = ++updateId;
  return t.postUpdate({
    update_id: id,
    message: {
      message_id: id,
      date: 1_700_000_000,
      chat,
      from,
      text,
      ...(text.startsWith('/')
        ? { entities: [{ type: 'bot_command', offset: 0, length: text.length }] }
        : {}),
    },
  });
};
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
const said = () => t.edges.telegram.sent.map((m) => m.text);
const cards = () => t.edges.telegram.rich;
const ready = turn({ ready: true, audience: 'femme', tastes: ['sweet'] });

describe('the chat', () => {
  it('reads a sent photo while no order waits for a receipt, with the photo switch on', async () => {
    const png = await sharp({
      create: { width: 8, height: 8, channels: 3, background: '#cfc6b8' },
    })
      .png()
      .toBuffer();
    t.edges.telegramFiles.files.set('bottle', png);
    const send = () => {
      const id = ++updateId;
      return t.postUpdate({
        update_id: id,
        message: {
          message_id: id,
          date: 1_700_000_000,
          chat,
          from,
          photo: [{ file_id: 'bottle', file_unique_id: 'u', width: 8, height: 8 }],
        },
      });
    };
    await write('/start');
    await send();
    expect(t.edges.pickerAi.chats).toHaveLength(0);

    await setting('picker.chat.photos', true);
    t.edges.pickerAi.turns = [turn({ reply: 'Chiroyli flakon! Bu qaysi atir?' })];
    await send();
    await vi.waitFor(() => expect(said().at(-1)).toBe('Chiroyli flakon! Bu qaysi atir?'));
    expect(t.edges.pickerAi.chats[0]?.image?.mime).toBe('image/jpeg');
  });

  const bottle = async (fileId = 'bottle', caption?: string) => {
    const png = await sharp({
      create: { width: 8, height: 8, channels: 3, background: '#cfc6b8' },
    })
      .png()
      .toBuffer();
    t.edges.telegramFiles.files.set('bottle', png);
    const id = ++updateId;
    return t.postUpdate({
      update_id: id,
      message: {
        message_id: id,
        date: 1_700_000_000,
        chat,
        from: { ...from, language_code: 'ru' },
        ...(caption ? { caption } : {}),
        photo: [{ file_id: fileId, file_unique_id: fileId, width: 8, height: 8 }],
      },
    });
  };

  it('says what it sees on a photo after the cards, not another three', async () => {
    await setting('picker.chat.photos', true);
    await write('/start');
    t.edges.pickerAi.turns = [ready, turn({ reply: 'Rasm xira ekan. Atirning nomi qanday?' })];
    await write('xotinimga shirin atir');
    expect(cards()).toHaveLength(3);
    await bottle();
    await vi.waitFor(() => expect(said().at(-1)).toBe('Rasm xira ekan. Atirning nomi qanday?'));
    expect(cards()).toHaveLength(3);
  });

  it('keeps the saved language for a photo with a one-word Latin caption', async () => {
    await setting('picker.chat.photos', true);
    await write('/start');
    await t.db.update(customers).set({ language: 'ru' });
    t.edges.pickerAi.turns = [turn({ reply: 'Красивый флакон!' })];
    await bottle('bottle', 'Sauvage');
    await vi.waitFor(() => expect(said().at(-1)).toBe('Красивый флакон!'));
    expect(t.edges.pickerAi.chats.at(-1)?.lang).toBe('ru');
  });

  it('answers a photo it cannot open', async () => {
    await setting('picker.chat.photos', true);
    await write('/start');
    await t.db.update(customers).set({ language: 'ru' });
    await bottle('gone');
    await vi.waitFor(() => expect(said().at(-1)).toContain('Не получилось открыть фото'));
    expect(t.edges.pickerAi.chats).toHaveLength(0);
  });

  it('greets on /start, asks the next question and then shows three cards', async () => {
    await write('/start');
    await vi.waitFor(() => expect(said().at(-1)).toContain('sovgʻagami'));
    t.edges.pickerAi.turns = [
      turn({ audience: 'femme', reply: 'Zoʻr tanlov! Qanday hid unga yoqadi?' }),
      turn({ ready: true, tastes: ['sweet'], reply: 'Mana, koʻring.' }),
    ];
    await write('xotinimga sovga');
    expect(said().at(-1)).toBe('Zoʻr tanlov! Qanday hid unga yoqadi?');
    expect(cards()).toHaveLength(0);
    await write('shirin hidlarni yaxshi koradi');
    expect(cards()).toHaveLength(3);
    expect(said()).toContain('Mana, koʻring.');
    expect(t.edges.pickerAi.chats[1]?.known).toEqual({ audience: 'femme' });
    const [session] = await t.db.select().from(pickerSessions);
    expect(session?.answers).toMatchObject({
      audience: 'femme',
      tastes: ['sweet'],
      season: 'any',
      budget: 'any',
    });
    expect(session?.question).toContain('shirin');
  });

  it('changes the pick on further words and starts over for another person', async () => {
    t.edges.pickerAi.turns = [ready, turn({}), turn({ ...ready, fresh_search: true })];
    await write('xotinimga shirin atir');
    await write('yana boshqa variantlar');
    expect(cards()).toHaveLength(6);
    const first = await t.db.select().from(pickerSessions);
    expect(first).toHaveLength(1);
    expect(first[0]?.refinements).toBe(1);
    await write('endi onamga boshqa atir kerak');
    expect(await t.db.select().from(pickerSessions)).toHaveLength(2);
  });

  it('picks anew when the budget changes after the cards', async () => {
    t.edges.pickerAi.turns = [ready, turn({ budget: 'low' })];
    await write('xotinimga shirin atir');
    await write('arzonroq boʻlsin');
    const sessions = await t.db.select().from(pickerSessions).orderBy(pickerSessions.id);
    expect(sessions.map((s) => s.answers.budget)).toEqual(['any', 'low']);
  });

  it('keeps phone numbers away from the AI and out of its memory', async () => {
    await write('telefonim +998 90 123 45 67, @aziz_a, atir kerak');
    expect(JSON.stringify(t.edges.pickerAi.chats)).not.toMatch(/998|aziz_a/);
    const [row] = await t.db.select().from(pickerChats);
    expect(JSON.stringify(row?.state)).not.toMatch(/998|aziz_a/);
  });

  it('asks its own question when the AI says something it must not', async () => {
    for (const reply of [
      'Bu original atir, 50 000 soʻm',
      'Chegirma bor!',
      'Посмотрите t.me/xyz',
      'Mana https://evil.example',
    ]) {
      t.edges.telegram.reset();
      t.edges.pickerAi.turns = [turn({ reply })];
      await write('salom');
      await write('/start');
      expect(said().join(' ')).not.toContain(reply);
    }
  });

  it('sends orders and complaints to the manager', async () => {
    t.edges.pickerAi.turns = [turn({ intent: 'manager', reply: 'x' })];
    await write('buyurtmam qayerda?');
    expect(said().at(-1)).toContain('@lummi_manager');
    expect(cards()).toHaveLength(0);
  });

  it('shows the pick after three messages even if the AI keeps asking', async () => {
    t.edges.pickerAi.turns = [
      turn({ audience: 'homme', tastes: ['woody'], reply: 'Qaysi faslga?' }),
      turn({ reply: 'Qanchalik kuchli?' }),
      turn({ reply: 'Yana bir savol?' }),
    ];
    await write('ogaynimga yogoch hidli');
    await write('bilmadim');
    expect(cards()).toHaveLength(0);
    await write('farqi yoq');
    expect(cards()).toHaveLength(3);
  });

  it('falls back to the buttons when the AI fails, hangs, or the limit or budget is spent', async () => {
    const offered = () => JSON.stringify(t.edges.telegram.sent.at(-1)?.options);
    t.edges.pickerAi.fail = true;
    await write('atir kerak');
    expect(offered()).toContain('pk:s');
    t.edges.pickerAi.fail = false;

    t.edges.pickerAi.hang = true;
    await setting('picker.ai.timeoutMs', 500);
    t.edges.telegram.reset();
    await write('atir kerak');
    expect(offered()).toContain('pk:s');
    t.edges.pickerAi.hang = false;

    await setting('picker.chat.dailyMessages', 2);
    const calls = t.edges.pickerAi.chats.length;
    await write('atir kerak');
    expect(t.edges.pickerAi.chats).toHaveLength(calls);
    expect(offered()).toContain('pk:s');

    await setting('picker.chat.dailyMessages', 30);
    await setting('picker.monthlyBudget', 0);
    await write('atir kerak');
    expect(t.edges.pickerAi.chats).toHaveLength(calls);
  });

  it('counts the chat in the month’s AI spend', async () => {
    await setting('picker.monthlyBudget', 80);
    t.edges.pickerAi.turns = [turn({}), turn({})];
    for (const text of ['bir', 'ikki', 'uch']) await write(text);
    expect(t.edges.pickerAi.chats).toHaveLength(2);
  });

  it('stops when OpenAI’s own bill reaches the budget', async () => {
    await setting('picker.monthlyBudget', 200_000);
    t.edges.pickerAi.billedUsd = 20;
    // the bill is cached for ten minutes
    t.edges.clock.advance(11 * 60_000);
    await write('atir kerak');
    t.edges.pickerAi.billedUsd = null;
    t.edges.clock.advance(11 * 60_000);
    expect(t.edges.pickerAi.chats).toHaveLength(0);
  });

  it('stays silent without a key or while the picker is off', async () => {
    t.edges.pickerAi.configured = false;
    await write('/start');
    await vi.waitFor(() => expect(said().length).toBe(1));
    expect(said()[0]).not.toContain('sovgʻagami');
    await write('atir kerak');
    t.edges.pickerAi.configured = true;
    await setting('picker.enabled', false);
    await write('atir kerak');
    expect(t.edges.pickerAi.chats).toHaveLength(0);
    expect(said()).toHaveLength(1);
  });
});
