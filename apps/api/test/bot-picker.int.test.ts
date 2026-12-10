import { fragrances, volumes, settings } from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TestUser } from './harness/sign-init-data';
import { FILL_MG } from './harness/stock';
import { createTestApp, type TestApp } from './harness/test-app';

/** Seam: «Подобрать аромат» in the bot's chat, from /start to the rich message. */
let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
  t.startWorker();
});
afterAll(() => t.close());

const user: TestUser = { id: 451, first_name: 'Dilnoza', language_code: 'ru' };
let updateId = 7000;

beforeEach(async () => {
  await t.reset();
  t.edges.telegram.reset();
  await t.seedCatalog();
  await t.db.update(fragrances).set({ concentrateMg: 20 * FILL_MG[50] });
  await t.db.update(volumes).set({ photoHash: '0123456789abcdef' });
  await setting(true);
});

async function setting(value: boolean) {
  await t.db
    .insert(settings)
    .values({ key: 'picker.enabled', value, updatedAt: t.edges.clock.now() })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

const from = { id: user.id, is_bot: false, first_name: user.first_name, language_code: 'ru' };
const chat = { id: user.id, type: 'private', first_name: user.first_name };
const base = () => ({ message_id: ++updateId, date: 1_700_000_000, chat, from });
const startBot = () =>
  t.postUpdate({
    update_id: ++updateId,
    message: {
      ...base(),
      text: '/start',
      entities: [{ type: 'bot_command', offset: 0, length: 6 }],
    },
  });
const tap = (data: string) =>
  t.postUpdate({
    update_id: ++updateId,
    callback_query: {
      id: `cb-${updateId}`,
      from,
      chat_instance: 'ci',
      data,
      // the buttons are tapped on the bot's last question, which is edited step by step
      message: { ...base(), message_id: [...t.edges.telegram.messages.keys()].at(-1), text: 'q' },
    },
  });
const greetingButtons = () =>
  JSON.stringify(t.edges.telegram.sent.at(-1)?.options?.['reply_markup'] ?? null);

describe('the chat picker', () => {
  it('offers the button only while the picker is on', async () => {
    await startBot();
    await vi.waitFor(() => expect(greetingButtons()).toContain('pk:s'));
    await setting(false);
    t.edges.telegram.reset();
    await startBot();
    await vi.waitFor(() => expect(greetingButtons()).toContain('web_app'));
    expect(greetingButtons()).not.toContain('pk:s');
  });

  it('asks the questions and answers with a rich message, then refines it', async () => {
    await tap('pk:s');
    expect(t.edges.telegram.sent.at(-1)?.text).toContain('1 из 5');
    for (const data of ['pk:q:2', 'pk:q:2.2', 'pk:q:2.2.4', 'pk:q:2.2.4.k', 'pk:q:2.2.4.k.1'])
      await tap(data);
    expect(t.edges.telegram.rich).toHaveLength(0);
    await tap('pk:q:2.2.4.k.1.3');
    expect(t.edges.telegram.drafts).toHaveLength(1);
    const [result] = t.edges.telegram.rich;
    expect(result?.html).toContain('<tg-slideshow>');
    expect(result?.html).toContain('type="web_app"');
    expect(result?.html).toContain('ПО МОТИВАМ');
    expect(result?.html).toContain('/api/media/public/0123456789abcdef-800.webp');
    expect(result?.html).toContain('не оригинальный парфюм');
    const more = /pk:r:\d+:m/.exec(JSON.stringify(result?.options))?.[0];
    expect(more).toBeDefined();
    await tap(more!);
    expect(t.edges.telegram.rich).toHaveLength(2);
  });

  it('ignores forged answers', async () => {
    await tap('pk:s');
    await tap('pk:q:9.9.0.k.9.9');
    expect(t.edges.telegram.rich).toHaveLength(0);
  });
});
