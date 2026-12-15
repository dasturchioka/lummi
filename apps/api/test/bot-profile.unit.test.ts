import { dictionaries } from '@lummi/i18n/all';
import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { BotService } from '../src/bot/bot.service';

type Call = { method: string; payload: Record<string, unknown> };

/** A BotService whose Telegram calls are recorded (and answered "ok") instead of sent. */
function botWithRecordedApi(failOn?: (c: Call) => boolean) {
  const nothing = null as never;
  const svc = new BotService(
    { BOT_TOKEN: '1:test', BOT_MODE: 'off' } as Env,
    nothing,
    nothing,
    nothing,
    nothing,
    nothing,
    nothing,
    nothing,
    nothing,
    nothing,
    nothing,
    nothing,
    nothing,
    nothing,
    nothing,
    { id: 1, is_bot: true, first_name: 'T', username: 't_bot' } as never,
  );
  const calls: Call[] = [];
  (
    svc as unknown as { bot: { api: { config: { use: (t: unknown) => void } } } }
  ).bot.api.config.use(async (_prev: unknown, method: string, payload: Record<string, unknown>) => {
    const call = { method, payload };
    calls.push(call);
    return failOn?.(call)
      ? { ok: false, error_code: 400, description: 'Bad Request' }
      : { ok: true, result: true };
  });
  return { svc, calls };
}

describe('BotService.setProfile', () => {
  it('sets description, about and the /start command for the default, RU and UZ', async () => {
    const { svc, calls } = botWithRecordedApi();
    await svc.setProfile();
    expect(calls).toHaveLength(9);
    const of = (method: string) => calls.filter((c) => c.method === method);
    expect(of('setMyDescription').map((c) => c.payload.language_code)).toEqual([
      undefined,
      'ru',
      'uz',
    ]);
    const uz = of('setMyDescription').find((c) => c.payload.language_code === 'uz');
    expect(uz?.payload.description).toBe(dictionaries.uz.bot.profile.description);
    const ruDefault = of('setMyShortDescription')[0];
    expect(ruDefault?.payload.short_description).toBe(dictionaries.ru.bot.profile.about);
    const cmds = of('setMyCommands');
    expect(cmds.map((c) => c.payload.commands)).toEqual([
      [{ command: 'start', description: dictionaries.ru.bot.profile.commandStart }],
      [{ command: 'start', description: dictionaries.ru.bot.profile.commandStart }],
      [{ command: 'start', description: dictionaries.uz.bot.profile.commandStart }],
    ]);
  });

  it('logs a refusal and still does the other languages; it never throws', async () => {
    const { svc, calls } = botWithRecordedApi(
      (c) => c.method === 'setMyDescription' && c.payload.language_code === 'ru',
    );
    await expect(svc.setProfile()).resolves.toBeUndefined();
    expect(calls.filter((c) => c.payload.language_code === 'uz')).toHaveLength(3);
  });

  it('one refused call does not skip the language’s other two', async () => {
    const { svc, calls } = botWithRecordedApi((c) => c.method === 'setMyDescription');
    await svc.setProfile();
    expect(calls).toHaveLength(9);
    expect(calls.filter((c) => c.method === 'setMyShortDescription')).toHaveLength(3);
    expect(calls.filter((c) => c.method === 'setMyCommands')).toHaveLength(3);
  });
});
