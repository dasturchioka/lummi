import { PICKER_AUDIENCES, PICKER_BUDGETS, PICKER_INTENSITIES } from '@lummi/contracts';
import { PICKER_SEASONS, PICKER_TASTES, type PickerResultDto } from '@lummi/contracts';
import { customers, eq, fragrances, inArray, type Db, type DbOrTx } from '@lummi/db';
import { fill, formatMoney, type Language } from '@lummi/i18n';
import { dictionaries } from '@lummi/i18n/all';
import { readDisclaimer } from '../content/content.service';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Edges } from '../edges';
import type { Env } from '../env';
import { PickerService, type PickerFailure } from '../picker/picker.service';
import { SettingsService } from '../settings/settings.service';
import { describeError } from '../logging/describe-error';
import { DB, EDGES, ENV } from '../tokens';

/** Callback namespace: `pk:s` starts, `pk:q:<answers>` is a step, `pk:r:<session>:<f|c|m>` refines. */
export const PICKER_CALLBACK = /^pk:(s|q:[\d.k]*|r:\d+:[fcm])$/;

const MAX_TASTES = 3;
const REFINEMENTS = { f: 'fresher', c: 'cheaper', m: 'more' } as const;

type Button = { text: string; callback_data: string };

export interface PickerTap {
  chatId: number;
  messageId: number;
  data: string;
}

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * «Подобрать аромат» inside the bot's chat: the Mini App's five questions as inline buttons, then
 * the same server pick (ADR 0066) shown as one rich card per fragrance. The answers travel in
 * the callback data, so a half-filled survey needs no table.
 */
@Injectable()
export class PickerBot {
  private readonly log = new Logger('PickerBot');

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(PickerService) private readonly picker: PickerService,
  ) {}

  /** The button under the /start greeting; none while the picker is off or there is no Mini App. */
  async entryButton(tx: DbOrTx, language: Language): Promise<Button | null> {
    if (!this.env.MINIAPP_URL) return null;
    if (!(await this.settings.get('picker.enabled', tx))) return null;
    return { text: dictionaries[language].bot.picker.button, callback_data: 'pk:s' };
  }

  /** Runs after the update committed: the pick has its own transaction and waits for the AI. */
  async onTap(tap: PickerTap, customerId: number): Promise<void> {
    const lang = await this.languageOf(customerId);
    if (tap.data === 's') {
      const t = dictionaries[lang].bot.picker;
      const first = this.question(lang, '');
      await this.send(tap.chatId, `${t.hello}\n\n${first!.text}`, first!.keyboard);
      return;
    }
    if (tap.data.startsWith('r:')) {
      const [, id, kind] = tap.data.split(':') as [string, string, keyof typeof REFINEMENTS];
      await this.pick(tap.chatId, lang, () =>
        this.picker.refineSession(customerId, Number(id), { kind: REFINEMENTS[kind] }),
      );
      return;
    }
    const answers = tap.data.slice(2);
    const next = this.question(lang, answers);
    if (next) {
      await this.edit(tap, next.text, next.keyboard);
      return;
    }
    const parsed = parseAnswers(answers);
    if (!parsed) return;
    // the keyboard goes first: a second tap must not spend a second request
    await this.edit(tap, dictionaries[lang].picker.loading.title, []);
    await this.pick(tap.chatId, lang, () => this.picker.start(customerId, { answers: parsed }));
  }

  /** The next question for what is answered so far; null when the survey is complete. */
  private question(lang: Language, answers: string): { text: string; keyboard: Button[][] } | null {
    const t = dictionaries[lang].picker;
    const parts = answers === '' ? [] : answers.split('.');
    const prefix = answers === '' ? '' : `${answers}.`;
    const options = (labels: string[]) =>
      labels.map((text, i) => [{ text, callback_data: `pk:q:${prefix}${i}` }]);
    const ask = (step: number, title: string, keyboard: Button[][]) => ({
      text: `${fill(t.step, { n: String(step), total: '5' })}\n${title}`,
      keyboard,
    });
    if (parts.length === 0)
      return ask(1, t.audience.title, options(PICKER_AUDIENCES.map((k) => t.audience[k])));
    if (parts.length === 1)
      return ask(2, t.season.title, options(PICKER_SEASONS.map((k) => t.season[k])));
    // parts[2] is the bit mask of the tastes, parts[3] says «done»
    if (parts.length < 4) {
      const head = parts.slice(0, 2).join('.');
      const mask = Number(parts[2] ?? 0);
      const chosen = PICKER_TASTES.filter((_, i) => mask & (1 << i)).length;
      const buttons = PICKER_TASTES.map((k, i) => {
        const on = Boolean(mask & (1 << i));
        const toggled = !on && chosen >= MAX_TASTES ? mask : mask ^ (1 << i);
        return {
          text: `${on ? '✓ ' : ''}${t.tastes[k]}`,
          callback_data: `pk:q:${head}.${toggled}`,
        };
      });
      const keyboard = [buttons.slice(0, 2), buttons.slice(2, 4), buttons.slice(4, 6)];
      if (chosen > 0) keyboard.push([{ text: t.next, callback_data: `pk:q:${head}.${mask}.k` }]);
      return ask(3, `${t.tastes.title} ${t.tastes.hint}`, keyboard);
    }
    if (parts.length === 4)
      return ask(4, t.intensity.title, options(PICKER_INTENSITIES.map((k) => t.intensity[k])));
    if (parts.length === 5)
      return ask(5, t.budget.title, options(PICKER_BUDGETS.map((k) => t.budget[k])));
    return null;
  }

  /** «Думает…» while we work; only a preview, so a failure is nothing. */
  async thinking(chatId: number, lang: Language): Promise<void> {
    const text = dictionaries[lang].picker.loading.title;
    await this.edges.telegram
      .draftRich(chatId, Date.now() % 2_147_483_647 || 1, `<tg-thinking>${text}</tg-thinking>`)
      .catch(() => undefined);
  }

  /** Runs a pick and shows it, or says why there is none. Returns the shown pick's id. */
  async pick(
    chatId: number,
    lang: Language,
    run: () => Promise<{ ok: true; body: PickerResultDto } | PickerFailure>,
  ): Promise<number | null> {
    await this.thinking(chatId, lang);
    const res = await run();
    if (!res.ok) {
      await this.send(chatId, pickFailureText(lang, res.code), []);
      return null;
    }
    await this.show(chatId, lang, res.body);
    return res.body.picks.length > 0 ? res.body.id : null;
  }

  private async show(chatId: number, lang: Language, result: PickerResultDto): Promise<void> {
    const t = dictionaries[lang].picker.result;
    if (result.picks.length === 0) {
      await this.send(chatId, t.none, []);
      return;
    }
    await this.cards(
      chatId,
      lang,
      result.picks,
      `<h3>${escape(result.fewMatches ? t.titleFew : t.title)}</h3>`,
    );
    if (result.clarificationsLeft > 0) {
      const words = dictionaries[lang].bot.picker;
      // «write to me» only when someone reads it: without an AI key there is no talk
      await this.send(chatId, this.edges.pickerAi.configured ? words.after : words.afterButtons, [
        (['f', 'c', 'm'] as const).map((k) => ({
          text: t[REFINEMENTS[k]],
          callback_data: `pk:r:${result.id}:${k}`,
        })),
      ]);
    }
  }

  /** One rich message per fragrance: a pick's three, or the card an answer is about. */
  async cards(
    chatId: number,
    lang: Language,
    picks: PickerResultDto['picks'],
    title = '',
  ): Promise<void> {
    const t = dictionaries[lang].picker.result;
    const base = this.env.MINIAPP_URL!.replace(/\/+$/, '');
    const brands = await this.brandsOf(picks.map((p) => p.fragrance.slug));
    const inspired = dictionaries[lang].bot.picker.inspired;
    const disclaimer = `<footer>${escape((await readDisclaimer(this.db))[lang])}</footer>`;
    let head = title;
    // one card a message, as in a direct-message catalogue: its photo, price and button together
    for (const { fragrance: f, why } of picks) {
      const price = f.from
        ? `${formatMoney(f.from.price, lang)} · ${f.from.ml} ${dictionaries[lang].card.ml}`
        : f.soldOut
          ? dictionaries[lang].bot.picker.soldOutNow
          : '';
      // the bottle of the volume the price belongs to
      const hash = f.volumes.find((v) => v.ml === f.from?.ml)?.photo ?? f.photo;
      const photo = hash
        ? `<figure><img src="${escape(`${base}/api/media/public/${hash}-800.webp`)}"/></figure>`
        : '';
      const body = [
        `<p>${escape(fill(inspired, { brand: brands.get(f.slug) ?? '' }).toUpperCase())}</p>`,
        `<h4><i>${escape(f.name)}</i></h4>`,
        why ? `<p>${escape(why)}</p>` : '',
        price ? `<p><b>${escape(price)}</b></p>` : '',
        `<tg-button-row><tg-button type="web_app" style="primary" url="${escape(`${base}/p/${f.slug}`)}">${escape(t.open)}</tg-button></tg-button-row>`,
        disclaimer,
      ].join('');
      try {
        await this.edges.telegram.sendRich(chatId, head + photo + body);
      } catch (e) {
        // Telegram could not fetch the photo, say: the card still reaches the customer without it
        this.log.warn(`picker card with a photo refused: ${describeError(e)}`);
        await this.edges.telegram.sendRich(chatId, head + body);
      }
      head = '';
    }
  }

  private async brandsOf(slugs: string[]): Promise<Map<string, string>> {
    const rows = await this.db
      .select({ slug: fragrances.slug, brand: fragrances.originalBrand })
      .from(fragrances)
      .where(inArray(fragrances.slug, slugs));
    return new Map(rows.map((r) => [r.slug, r.brand]));
  }

  async languageOf(customerId: number): Promise<Language> {
    const [c] = await this.db
      .select({ language: customers.language })
      .from(customers)
      .where(eq(customers.id, customerId));
    return c?.language ?? 'ru';
  }

  async send(chatId: number, text: string, keyboard: Button[][]): Promise<void> {
    await this.edges.telegram.send({
      chatId,
      text,
      options: keyboard.length ? { reply_markup: { inline_keyboard: keyboard } } : {},
    });
  }

  private async edit(tap: PickerTap, text: string, keyboard: Button[][]): Promise<void> {
    await this.edges.telegram.edit({
      chatId: tap.chatId,
      messageId: tap.messageId,
      text,
      options: { reply_markup: { inline_keyboard: keyboard } },
    });
  }
}

/** What the customer is told when a pick or refinement is refused. */
export function pickFailureText(lang: Language, code: PickerFailure['code']): string {
  const e = dictionaries[lang].picker.errors;
  return {
    disabled: e.disabledTitle,
    daily_limit: e.dailyRefine,
    clarifications_exhausted: e.exhausted,
    no_more: e.noMore,
    not_found: e.invalid,
    text_required: e.invalid,
  }[code];
}

/** `audience.season.tasteMask.k.intensity.budget`, as the buttons built it; null when forged. */
function parseAnswers(answers: string) {
  const [a, s, mask, , i, b] = answers.split('.').map(Number);
  const audience = PICKER_AUDIENCES[a!];
  const season = PICKER_SEASONS[s!];
  const tastes = PICKER_TASTES.filter((_, n) => mask! & (1 << n)).slice(0, MAX_TASTES);
  const intensity = PICKER_INTENSITIES[i!];
  const budget = PICKER_BUDGETS[b!];
  if (!audience || !season || tastes.length === 0 || !intensity || !budget) return null;
  return { audience, season, tastes, intensity, budget };
}
