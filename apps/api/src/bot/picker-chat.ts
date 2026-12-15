import { formatLocalDate, tashkentDay, tashkentDayStart } from '@lummi/contracts';
import type { PickerAnswers, PickerResultDto } from '@lummi/contracts';
import { eq, pickerChats, type Db, type DbOrTx, type PickerChatState } from '@lummi/db';
import { fill, type Language } from '@lummi/i18n';
import { dictionaries } from '@lummi/i18n/all';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { tashkentMonthStart } from '../club/referrals';
import type { Edges, PickerChatInput } from '../edges';
import { redactFreeText } from '../edges';
import type { Env } from '../env';
import { describeError } from '../logging/describe-error';
import {
  byName,
  factsBlock,
  loadKnown,
  mentioned,
  moneyLines,
  type Known,
  type ShopNumbers,
} from '../picker/knowledge';
import { PickerService, type PickerFailure } from '../picker/picker.service';
import { CatalogService } from '../catalog/catalog.service';
import { SetsService } from '../sets/sets.service';
import { chatLanguage, sanitizeChat, type ChatTurn } from '../picker/why';
import { readSettings } from '../settings/settings.service';
import { DB, EDGES, ENV } from '../tokens';
import { PickerBot, pickFailureText } from './picker-bot';

/** Turns kept and sent to the AI. */
const HISTORY = 16;
const TEXT_MAX = 300;
/** After this many messages the pick is shown as soon as it can be, and buttons are offered. */
const PATIENCE = 3;
/** Fragrance cards sent with a turn, and shown under an answer. */
const CARDS = 4;

/** How a sent photo reads in the talk: the photo itself is never kept. */
export const PHOTO_MARK = '📷';
export type ChatPhoto = NonNullable<PickerChatInput['image']>;

const EMPTY: PickerChatState = { history: [], slots: {}, sessionId: null, log: [] };

/** The answer the server writes from a card when the AI's own did not pass. */
function cardText(f: Known, lang: Language): string {
  return fill(dictionaries[lang].bot.picker.card, {
    name: f.name,
    brand: f.brand,
    description: f.description[lang],
    notes: f.keyNotes[lang].join(', '),
    longevity: f.longevity[lang],
    when: f.whenToWear[lang],
  });
}

type PickRun = () => Promise<{ ok: true; body: PickerResultDto } | PickerFailure>;

/**
 * Where a turn's outcome goes: the bot's chat sends messages, the Mini App's advisor collects them
 * and returns them. The talk itself (limits, history, AI, picking) is the same for both.
 */
export interface ChatSink {
  /** «Думает…»: only a preview. */
  thinking(lang: Language): Promise<void>;
  /** What is said when the AI cannot answer. */
  surveyText(lang: Language): string;
  /** A line of the advisor's talk. */
  say(text: string): Promise<void>;
  /** The AI cannot go on (limit, budget, failure, patience): the five-question survey is the way. */
  offerSurvey(text: string, lang: Language): Promise<void>;
  /** Runs a pick and shows it; returns the shown pick's id, or null when nothing was shown. */
  pick(lang: Language, run: PickRun): Promise<number | null>;
  /** The cards of the fragrances an answer is about: price and «open», no pick behind them. */
  cards(lang: Language, picks: PickerResultDto['picks']): Promise<void>;
}

/** What one in-app turn produced. */
export interface AdvisorOutcome {
  reply: string | null;
  picks: PickerResultDto['picks'];
  sessionId: number | null;
  fewMatches: boolean;
  clarificationsLeft: number;
  offerSurvey: boolean;
  /** `picks` are cards of an answer, not a pick: they carry no session to refine. */
  info: boolean;
}

/** The Mini App's sink: nothing is sent, the turn's outcome is gathered for the HTTP answer. */
export class CollectingSink implements ChatSink {
  readonly outcome: AdvisorOutcome = {
    reply: null,
    picks: [],
    sessionId: null,
    fewMatches: false,
    clarificationsLeft: 0,
    offerSurvey: false,
    info: false,
  };

  cards(_lang: Language, picks: PickerResultDto['picks']): Promise<void> {
    this.outcome.picks = picks;
    this.outcome.info = true;
    return Promise.resolve();
  }

  thinking(): Promise<void> {
    return Promise.resolve();
  }

  surveyText(lang: Language): string {
    return dictionaries[lang].bot.picker.advisorSurvey;
  }

  say(text: string): Promise<void> {
    this.outcome.reply = text;
    return Promise.resolve();
  }

  offerSurvey(text: string): Promise<void> {
    this.outcome.reply = text;
    this.outcome.offerSurvey = true;
    return Promise.resolve();
  }

  async pick(lang: Language, run: PickRun): Promise<number | null> {
    const res = await run();
    if (!res.ok) {
      this.outcome.reply = pickFailureText(lang, res.code);
      return null;
    }
    const { body } = res;
    if (body.picks.length === 0) {
      this.outcome.reply = dictionaries[lang].picker.result.none;
      return null;
    }
    this.outcome.picks = body.picks;
    this.outcome.fewMatches = body.fewMatches;
    this.outcome.clarificationsLeft = body.clarificationsLeft;
    this.outcome.sessionId = body.id;
    return body.id;
  }
}

/**
 * The bot talks like a person (ADR 0066, «In the bot's chat»): the AI reads the customer's words
 * into the five survey answers and asks the next question. The server picks, prices and shows the
 * fragrances. Off without an AI key, while the picker is off or over the month's budget: the
 * buttons stay.
 */
@Injectable()
export class PickerChat {
  private readonly log = new Logger('PickerChat');
  /** One turn at a time per customer, so two quick messages do not overwrite each other. */
  private readonly queue = new Map<number, Promise<void>>();

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(PickerService) private readonly picker: PickerService,
    @Inject(PickerBot) private readonly bot: PickerBot,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(SetsService) private readonly sets: SetsService,
  ) {}

  async available(tx: DbOrTx): Promise<boolean> {
    if (!this.env.MINIAPP_URL || !this.edges.pickerAi.configured) return false;
    // the chat sends the customer's own words abroad: the owner switches it on, apart from the picker
    const s = await readSettings(tx, ['picker.enabled', 'picker.chat.enabled']);
    return s['picker.enabled'] && s['picker.chat.enabled'];
  }

  /** /start begins the talk anew; the day's count stays. */
  async reset(tx: DbOrTx, customerId: number, language: Language): Promise<void> {
    const state = await this.load(tx, customerId);
    const greeting = dictionaries[language].bot.picker.chatGreeting;
    await this.save(tx, customerId, {
      ...EMPTY,
      history: [{ role: 'bot', text: greeting }],
      log: state.log,
    });
  }

  /** Photos go to the AI only with their own switch on, apart from the words. */
  async photosAvailable(tx: DbOrTx): Promise<boolean> {
    if (!this.edges.pickerAi.configured) return false;
    const s = await readSettings(tx, [
      'picker.enabled',
      'picker.chat.enabled',
      'picker.chat.photos',
    ]);
    return s['picker.enabled'] && s['picker.chat.enabled'] && s['picker.chat.photos'];
  }

  /** The bot's chat: one word from the customer, the answer goes out as messages. */
  say(chatId: number, customerId: number, text: string, photo?: ChatPhoto): Promise<void> {
    const sink: ChatSink = {
      thinking: (lang) => this.bot.thinking(chatId, lang),
      surveyText: (lang) => dictionaries[lang].bot.picker.buttons,
      say: (t) => this.bot.send(chatId, t, []),
      offerSurvey: (t, lang) => this.offerButtons(chatId, lang, t),
      pick: (lang, run) => this.bot.pick(chatId, lang, run),
      cards: (lang, picks) => this.bot.cards(chatId, lang, picks),
    };
    return this.serial(customerId, () => this.turn(sink, customerId, text, photo)).then(
      () => undefined,
      (e: unknown) => this.log.warn(`chat turn failed: ${describeError(e)}`),
    );
  }

  /** A photo that could not be fetched or decoded still gets an answer. */
  async photoUnread(chatId: number, customerId: number): Promise<void> {
    const lang = await this.bot.languageOf(customerId);
    await this.bot.send(chatId, dictionaries[lang].bot.picker.photoFailed, []);
  }

  /** The Mini App's advisor: one word in, the outcome back. A failure is thrown to the caller. */
  async advise(
    customerId: number,
    text: string,
    photo?: ChatPhoto,
  ): Promise<Omit<AdvisorOutcome, 'info'>> {
    const sink = new CollectingSink();
    await this.serial(customerId, () => this.turn(sink, customerId, text, photo));
    const state = await this.load(this.db, customerId);
    const { info, ...outcome } = sink.outcome;
    return { ...outcome, sessionId: info ? null : (outcome.sessionId ?? state.sessionId) };
  }

  /** The state of the talk, as the app shows it after a reload. */
  state(customerId: number): Promise<PickerChatState> {
    return this.load(this.db, customerId);
  }

  /** One turn at a time per customer, so two quick messages do not overwrite each other. */
  private serial<T>(customerId: number, run: () => Promise<T>): Promise<T> {
    const prev = this.queue.get(customerId) ?? Promise.resolve();
    const next = prev.then(run, run);
    const tail = next.then(
      () => undefined,
      () => undefined,
    );
    this.queue.set(customerId, tail);
    return next.finally(() => {
      if (this.queue.get(customerId) === tail) this.queue.delete(customerId);
    });
  }

  private async turn(
    sink: ChatSink,
    customerId: number,
    raw: string,
    photo?: ChatPhoto,
  ): Promise<void> {
    const said = redactFreeText(raw).slice(0, TEXT_MAX);
    if (!said && !photo) return;
    const words = photo ? `${PHOTO_MARK} ${said}`.trim() : said;
    const now = this.edges.clock.now();
    // the advisor answers in the language the customer writes, not only the one saved in the profile
    const lang = chatLanguage(said, await this.bot.languageOf(customerId));
    const t = dictionaries[lang].bot.picker;
    const s = await readSettings(this.db, [
      'picker.chat.dailyMessages',
      'picker.monthlyBudget',
      'picker.costPerCallSom',
      'picker.ai.timeoutMs',
      'shop.managerUsername',
      'delivery.defaultTariff',
      'pricing.freeDeliveryThreshold',
    ]);
    const state = await this.load(this.db, customerId);
    const dayStart = tashkentDayStart(formatLocalDate(tashkentDay(now))).getTime();
    const today = state.log.filter((e) => new Date(e.at).getTime() >= dayStart).length;
    const month = await this.picker.monthSpend(this.db, now);
    const spent = Math.max(month.spent, (await this.picker.billed(now))?.som ?? 0);
    if (today >= s['picker.chat.dailyMessages'] || spent >= s['picker.monthlyBudget']) {
      await sink.offerSurvey(sink.surveyText(lang), lang);
      return;
    }

    await sink.thinking(lang);
    state.history = [...state.history, { role: 'user' as const, text: words }].slice(-HISTORY);
    // the call is counted before it is made: a failure still cost one
    const monthStart = tashkentMonthStart(now).getTime();
    state.log = [
      ...state.log.filter((e) => new Date(e.at).getTime() >= monthStart),
      { at: now.toISOString(), cost: s['picker.costPerCallSom'] },
    ];
    await this.save(this.db, customerId, state);

    // reading a photo takes the model longer than reading a line
    const timeoutMs = s['picker.ai.timeoutMs'] * (photo ? 3 : 1);
    const known = await loadKnown(this.db, (ids) => this.catalog.listItems(ids));
    const shop: ShopNumbers = {
      sets: await this.sets.list(),
      deliveryFee: s['delivery.defaultTariff'],
      freeFrom: s['pricing.freeDeliveryThreshold'],
    };
    const named = mentioned(known, said);
    const shown = await this.onScreen(known, state, customerId);
    const focus = this.focus(known, state, named, shown);
    const ask = (cards: Known[]) =>
      this.askAi(lang, state, known, cards, shown, shop, timeoutMs, photo);
    let turn = await ask(focus);
    // the AI read a name the server did not: ask once more, with that card
    const asked = (turn?.about ?? []).flatMap((n) => byName(known, n) ?? []);
    const missing = asked.filter((f) => !focus.includes(f));
    if (turn && turn.intent === 'info' && missing.length) {
      // one message of the customer's day, but two calls of the month's money
      const last = state.log.length - 1;
      state.log[last] = {
        at: state.log[last]!.at,
        cost: state.log[last]!.cost + s['picker.costPerCallSom'],
      };
      await this.save(this.db, customerId, state);
      const cards = [...asked, ...focus.filter((f) => !asked.includes(f))].slice(0, CARDS);
      // what was written without the card is not an answer: the card's own words are, then
      turn = (await ask(cards)) ?? { ...turn, reply: null };
    }
    if (!turn) {
      await sink.offerSurvey(sink.surveyText(lang), lang);
      return;
    }
    if (turn.intent === 'info') {
      const meant = asked.length ? asked : named;
      // «сколько стоит?» after a fragrance is about it; a delivery or set question is not
      const priced = meant.length ? meant : turn.money.includes('price') ? focus.slice(0, 1) : [];
      const lines = moneyLines(turn.money, priced, shop, lang);
      // a sentence that did not pass the checks still gets an answer: the card's or the shop's words
      const own = turn.reply ?? (meant[0] ? cardText(meant[0], lang) : null);
      const text = [own, ...lines].filter(Boolean).join('\n') || t.other;
      await this.reply(sink, customerId, state, text);
      // the card goes under an answer about a fragrance named just now, not under every follow-up
      if (meant.length && (named.length || missing.length))
        await sink.cards(
          lang,
          meant.slice(0, 3).map((f) => ({ fragrance: f.item, why: null })),
        );
      return;
    }
    if (turn.intent !== 'pick') {
      // where to write for an order is the same answer every time; small talk is not
      const text =
        turn.intent === 'manager'
          ? fill(t.manager, { manager: s['shop.managerUsername'] })
          : this.unsaid(state, lang, turn.reply ?? t.other);
      await this.reply(sink, customerId, state, text);
      return;
    }

    if (turn.freshSearch) {
      state.slots = {};
      state.sessionId = null;
      state.history = [{ role: 'user', text: words }];
    }
    // the perfume on the photo joins the customer's words: the pick reads names and brands in them
    const seen = photo ? turn.seen : null;
    if (seen) {
      const last = state.history.map((h) => h.role).lastIndexOf('user');
      state.history[last] = { role: 'user', text: `${words} ${seen}`.slice(0, TEXT_MAX) };
    }
    // a photo with no perfume on it and no new wish: what the AI says about it is the answer
    if (photo && !seen && Object.keys(turn.slots).length === 0) {
      await this.reply(sink, customerId, state, this.unsaid(state, lang, turn.reply ?? t.other));
      return;
    }
    // another person, season or budget than before needs a new pick, not a change of this one
    const moved = (['audience', 'season', 'budget'] as const).some(
      (k) => turn.slots[k] !== undefined && turn.slots[k] !== state.slots[k],
    );
    state.slots = { ...state.slots, ...turn.slots };

    if (seen && (turn.slots.tastes ?? state.slots.tastes)?.length) {
      // a named perfume is wish enough: who it is for stays open
      state.slots.audience ??= 'unisex';
      if (turn.reply) await this.reply(sink, customerId, state, turn.reply);
      await this.start(sink, customerId, lang, state, this.defaults(state.slots));
      return;
    }

    if (state.sessionId !== null) {
      if (moved) await this.start(sink, customerId, lang, state, this.defaults(state.slots));
      else await this.refine(sink, customerId, lang, state, words);
      return;
    }
    const answers = this.answers(state, turn);
    if (!answers) {
      const asked = state.history.filter((h) => h.role === 'user').length;
      const next = !state.slots.audience
        ? dictionaries[lang].picker.audience.title
        : dictionaries[lang].picker.tastes.title;
      // a «ready» phrase without enough to go on would promise cards that do not come
      const text = this.unsaid(state, lang, turn.ready ? next : (turn.reply ?? next));
      await this.reply(sink, customerId, state, text, asked >= PATIENCE ? lang : null);
      return;
    }
    if (turn.reply && turn.ready) await this.reply(sink, customerId, state, turn.reply);
    await this.start(sink, customerId, lang, state, answers);
  }

  /**
   * The same line twice reads as a machine: when `text` was already said in this talk, another of
   * the server's own lines goes out instead (the first one not said yet).
   */
  private unsaid(state: PickerChatState, lang: Language, text: string): string {
    const said = new Set(state.history.filter((h) => h.role === 'bot').map((h) => h.text));
    if (!said.has(text)) return text;
    const t = dictionaries[lang].bot.picker;
    return [t.again1, t.again2, t.again3].find((line) => !said.has(line)) ?? t.again1;
  }

  /** Enough to pick: who it is for and the kind of scent; the rest has a quiet default. */
  private answers(state: PickerChatState, turn: ChatTurn): PickerAnswers | null {
    const { audience, tastes } = state.slots;
    const patient = state.history.filter((h) => h.role === 'user').length < PATIENCE;
    if (!audience || !tastes?.length || (!turn.ready && patient)) return null;
    return this.defaults(state.slots);
  }

  /** What was not said stays open. Only for slots that already know who and what scent. */
  private defaults(slots: Partial<PickerAnswers>): PickerAnswers {
    return {
      audience: slots.audience ?? 'unisex',
      tastes: slots.tastes ?? ['fresh'],
      season: slots.season ?? 'any',
      intensity: slots.intensity ?? 'medium',
      budget: slots.budget ?? 'any',
    };
  }

  private async start(
    sink: ChatSink,
    customerId: number,
    lang: Language,
    state: PickerChatState,
    answers: PickerAnswers,
  ): Promise<void> {
    // the customer's own words: the server reads notes, names and «not this» in them
    const question = state.history
      .filter((h) => h.role === 'user')
      .map((h) => h.text)
      .join('. ')
      .slice(-TEXT_MAX);
    state.sessionId = await sink.pick(lang, () =>
      this.picker.start(customerId, { answers, question }),
    );
    await this.save(this.db, customerId, state);
  }

  /** Words after a pick change it; a pick that ran out of changes starts over. */
  private async refine(
    sink: ChatSink,
    customerId: number,
    lang: Language,
    state: PickerChatState,
    words: string,
  ): Promise<void> {
    const sessionId = state.sessionId!;
    const res = await this.picker.refineSession(customerId, sessionId, {
      kind: 'text',
      text: words,
    });
    if (!res.ok && res.code === 'clarifications_exhausted') {
      await this.start(sink, customerId, lang, state, this.defaults(state.slots));
      return;
    }
    await sink.pick(lang, () => Promise.resolve(res));
    await this.save(this.db, customerId, state);
  }

  /** The fragrances of the pick on screen, in the order shown. */
  private async onScreen(
    known: readonly Known[],
    state: PickerChatState,
    customerId: number,
  ): Promise<Known[]> {
    if (state.sessionId === null) return [];
    const profile = (await this.picker.me(customerId)).profile;
    if (profile?.id !== state.sessionId) return [];
    return profile.picks.flatMap((p) => known.find((f) => f.slug === p.fragrance.slug) ?? []);
  }

  /**
   * The cards this turn is about: the ones named now; else the ones on screen, so «а второй?» has
   * something to read, and the last one named in the talk.
   */
  private focus(
    known: readonly Known[],
    state: PickerChatState,
    named: Known[],
    shown: Known[],
  ): Known[] {
    if (named.length) return named.slice(0, CARDS);
    const earlier = [...state.history]
      .reverse()
      .map((h) => mentioned(known, h.text))
      .find((found) => found.length > 0);
    return [...new Set([...shown.slice(0, 3), ...(earlier ?? [])])].slice(0, CARDS);
  }

  private async askAi(
    lang: Language,
    state: PickerChatState,
    known: readonly Known[],
    cards: readonly Known[],
    shown: readonly Known[],
    shop: ShopNumbers,
    timeoutMs: number,
    photo?: ChatPhoto,
  ): Promise<ChatTurn | null> {
    let timer: NodeJS.Timeout | undefined;
    const facts = factsBlock(cards, shown, shop, lang);
    const catalog = known.map((f) => `${f.name} (${f.brand})`).join(', ');
    try {
      const raw = await Promise.race([
        this.edges.pickerAi.chat(
          {
            lang,
            history: state.history,
            known: state.slots,
            shown: state.sessionId !== null,
            catalog,
            facts,
            ...(photo ? { image: photo } : {}),
          },
          timeoutMs,
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('picker AI timed out')), timeoutMs);
        }),
      ]);
      // names and brands of the whole catalog are not «digits» or «Latin words» of the reply
      return sanitizeChat(
        raw,
        lang,
        facts,
        known.flatMap((f) => [f.name, f.brand]),
        known.map((f) => f.brand),
      );
    } catch (e) {
      this.log.warn(`picker chat AI failed: ${(e as Error).message}`);
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async reply(
    sink: ChatSink,
    customerId: number,
    state: PickerChatState,
    text: string,
    buttons: Language | null = null,
  ): Promise<void> {
    state.history = [...state.history, { role: 'bot' as const, text }].slice(-HISTORY);
    await this.save(this.db, customerId, state);
    if (buttons) await sink.offerSurvey(text, buttons);
    else await sink.say(text);
  }

  /** The five-question buttons: the way on without the AI. */
  private async offerButtons(chatId: number, lang: Language, text: string): Promise<void> {
    const button = dictionaries[lang].bot.picker.button;
    await this.bot.send(chatId, text, [[{ text: button, callback_data: 'pk:s' }]]);
  }

  private async load(tx: DbOrTx, customerId: number): Promise<PickerChatState> {
    const [row] = await tx
      .select({ state: pickerChats.state })
      .from(pickerChats)
      .where(eq(pickerChats.customerId, customerId));
    return row ? { ...row.state } : { ...EMPTY };
  }

  private async save(tx: DbOrTx, customerId: number, state: PickerChatState): Promise<void> {
    const updatedAt = this.edges.clock.now();
    await tx
      .insert(pickerChats)
      .values({ customerId, state, updatedAt })
      .onConflictDoUpdate({ target: pickerChats.customerId, set: { state, updatedAt } });
  }
}
