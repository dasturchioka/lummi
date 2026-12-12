import { formatLocalDate, tashkentDay, tashkentDayStart } from '@lummi/contracts';
import type { PickerAnswers, PickerResultDto } from '@lummi/contracts';
import { eq, pickerChats, type Db, type DbOrTx, type PickerChatState } from '@lummi/db';
import { fill, type Language } from '@lummi/i18n';
import { dictionaries } from '@lummi/i18n/all';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { tashkentMonthStart } from '../club/referrals';
import type { Edges } from '../edges';
import { redactFreeText } from '../edges';
import type { Env } from '../env';
import { describeError } from '../logging/describe-error';
import { PickerService, type PickerFailure } from '../picker/picker.service';
import { chatLanguage, sanitizeChat, type ChatTurn } from '../picker/why';
import { readSettings } from '../settings/settings.service';
import { DB, EDGES, ENV } from '../tokens';
import { PickerBot, pickFailureText } from './picker-bot';

/** Turns kept and sent to the AI. */
const HISTORY = 8;
const TEXT_MAX = 300;
/** After this many messages the pick is shown as soon as it can be, and buttons are offered. */
const PATIENCE = 3;

const EMPTY: PickerChatState = { history: [], slots: {}, sessionId: null, log: [] };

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
}

/** What one in-app turn produced. */
export interface AdvisorOutcome {
  reply: string | null;
  picks: PickerResultDto['picks'];
  sessionId: number | null;
  fewMatches: boolean;
  clarificationsLeft: number;
  offerSurvey: boolean;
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
  };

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

  /** The bot's chat: one word from the customer, the answer goes out as messages. */
  say(chatId: number, customerId: number, text: string): Promise<void> {
    const sink: ChatSink = {
      thinking: (lang) => this.bot.thinking(chatId, lang),
      surveyText: (lang) => dictionaries[lang].bot.picker.buttons,
      say: (t) => this.bot.send(chatId, t, []),
      offerSurvey: (t, lang) => this.offerButtons(chatId, lang, t),
      pick: (lang, run) => this.bot.pick(chatId, lang, run),
    };
    return this.serial(customerId, () => this.turn(sink, customerId, text)).then(
      () => undefined,
      (e: unknown) => this.log.warn(`chat turn failed: ${describeError(e)}`),
    );
  }

  /** The Mini App's advisor: one word in, the outcome back. A failure is thrown to the caller. */
  async advise(
    customerId: number,
    text: string,
  ): Promise<AdvisorOutcome & { sessionId: number | null }> {
    const sink = new CollectingSink();
    await this.serial(customerId, () => this.turn(sink, customerId, text));
    const state = await this.load(this.db, customerId);
    return { ...sink.outcome, sessionId: sink.outcome.sessionId ?? state.sessionId };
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

  private async turn(sink: ChatSink, customerId: number, raw: string): Promise<void> {
    const words = redactFreeText(raw).slice(0, TEXT_MAX);
    if (!words) return;
    const now = this.edges.clock.now();
    // the advisor answers in the language the customer writes, not only the one saved in the profile
    const lang = chatLanguage(words, await this.bot.languageOf(customerId));
    const t = dictionaries[lang].bot.picker;
    const s = await readSettings(this.db, [
      'picker.chat.dailyMessages',
      'picker.monthlyBudget',
      'picker.costPerCallSom',
      'picker.ai.timeoutMs',
      'shop.managerUsername',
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

    const turn = await this.askAi(lang, state, s['picker.ai.timeoutMs']);
    if (!turn) {
      await sink.offerSurvey(sink.surveyText(lang), lang);
      return;
    }
    if (turn.intent !== 'pick') {
      const text =
        turn.intent === 'manager'
          ? fill(t.manager, { manager: s['shop.managerUsername'] })
          : (turn.reply ?? t.other);
      await this.reply(sink, customerId, state, text);
      return;
    }

    if (turn.freshSearch) {
      state.slots = {};
      state.sessionId = null;
      state.history = [{ role: 'user', text: words }];
    }
    // another person, season or budget than before needs a new pick, not a change of this one
    const moved = (['audience', 'season', 'budget'] as const).some(
      (k) => turn.slots[k] !== undefined && turn.slots[k] !== state.slots[k],
    );
    state.slots = { ...state.slots, ...turn.slots };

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
      const text = turn.ready ? next : (turn.reply ?? next);
      await this.reply(sink, customerId, state, text, asked >= PATIENCE ? lang : null);
      return;
    }
    if (turn.reply && turn.ready) await this.reply(sink, customerId, state, turn.reply);
    await this.start(sink, customerId, lang, state, answers);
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

  private async askAi(
    lang: Language,
    state: PickerChatState,
    timeoutMs: number,
  ): Promise<ChatTurn | null> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const raw = await Promise.race([
        this.edges.pickerAi.chat(
          { lang, history: state.history, known: state.slots, shown: state.sessionId !== null },
          timeoutMs,
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('picker AI timed out')), timeoutMs);
        }),
      ]);
      return sanitizeChat(raw, lang);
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
