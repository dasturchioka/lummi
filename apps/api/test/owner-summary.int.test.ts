import { eq, outbox, ownerSummaries, settings } from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WorkerRuntime } from '../src/worker/runtime';
import { createTestApp, type TestApp } from './harness/test-app';

/** Seam 1 (ADR 0028): the owner's daily and Monday summary in the bot (TZ Etap 2 §2.12 Г, ADR 0058). */
let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** Tashkent is UTC+5: 21:00 there is 16:00Z. Thursday 10 December 2026. */
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:00`);
beforeEach(async () => {
  t.edges.clock.set(at('2026-12-10', '20:59'));
  await t.reset();
  await setting('finance.summary.enabled', true);
  await setting('bot.alertRecipients', [555, 556]);
});

async function setting(key: string, value: unknown) {
  await t.db
    .insert(settings)
    .values({ key, value, updatedAt: t.edges.clock.now() })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}
const tick = () => t.app.get(WorkerRuntime).tick();
const sent = () => t.db.select().from(outbox).orderBy(outbox.id);

describe('the daily summary', () => {
  it('waits for its hour, then goes once to every recipient', async () => {
    await tick();
    expect(await sent()).toHaveLength(0);
    t.edges.clock.set(at('2026-12-10', '21:00'));
    await tick();
    const rows = await sent();
    expect(rows.map((r) => r.chatId).sort()).toEqual([555, 556]);
    expect(rows[0]!.text).toContain('Итоги дня');
    expect(rows[0]!.text).toContain('Оборот: 0');
    expect(rows[0]!.text).toContain('Долг перед клиентами');
    // no second one, however often the sweep runs
    await tick();
    await tick();
    t.edges.clock.set(at('2026-12-10', '23:30'));
    await tick();
    expect(await sent()).toHaveLength(2);
  });

  it('goes again the next day', async () => {
    t.edges.clock.set(at('2026-12-10', '21:05'));
    await tick();
    t.edges.clock.set(at('2026-12-11', '21:05'));
    await tick();
    expect(await sent()).toHaveLength(4);
    expect(await t.db.select().from(ownerSummaries)).toHaveLength(2);
  });

  it('follows the hour setting', async () => {
    await setting('finance.summary.hour', 9);
    t.edges.clock.set(at('2026-12-10', '09:00'));
    await tick();
    expect(await sent()).toHaveLength(2);
  });

  it('is off until the owner turns it on', async () => {
    await setting('finance.summary.enabled', false);
    t.edges.clock.set(at('2026-12-10', '21:30'));
    await tick();
    expect(await sent()).toHaveLength(0);
  });

  it('sends nothing, and marks nothing, while no recipient is set; the day goes once one is', async () => {
    await setting('bot.alertRecipients', []);
    t.edges.clock.set(at('2026-12-10', '21:30'));
    await tick();
    expect(await sent()).toHaveLength(0);
    expect(await t.db.select().from(ownerSummaries)).toHaveLength(0);
    await setting('bot.alertRecipients', [555]);
    await tick();
    expect(await sent()).toHaveLength(1);
  });
});

describe('Monday', () => {
  it('adds the week to the day', async () => {
    t.edges.clock.set(at('2026-12-14', '21:00'));
    await tick();
    const texts = (await sent()).map((r) => r.text);
    expect(texts).toHaveLength(4);
    expect(texts.some((x) => x.startsWith('Итоги дня'))).toBe(true);
    const week = texts.find((x) => x.startsWith('Итоги недели'))!;
    expect(week).toContain('8 декабря');
    const rows = await t.db.select().from(ownerSummaries).where(eq(ownerSummaries.kind, 'weekly'));
    expect(rows).toEqual([expect.objectContaining({ day: '2026-12-14' })]);
  });

  it('is only a day on other weekdays', async () => {
    t.edges.clock.set(at('2026-12-10', '21:00'));
    await tick();
    expect((await sent()).some((r) => r.text.startsWith('Итоги недели'))).toBe(false);
  });
});
