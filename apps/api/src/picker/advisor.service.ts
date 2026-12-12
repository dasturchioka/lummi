import {
  formatLocalDate,
  tashkentDay,
  tashkentDayStart,
  type AdvisorReplyDto,
  type AdvisorStateDto,
} from '@lummi/contracts';
import { customers, eq, type Db } from '@lummi/db';
import type { Language } from '@lummi/i18n';
import { dictionaries } from '@lummi/i18n/all';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { PickerChat, type ChatPhoto } from '../bot/picker-chat';
import { chatPhoto } from './chat-photo';
import type { Edges } from '../edges';
import { describeError } from '../logging/describe-error';
import { readSettings } from '../settings/settings.service';
import { DB, EDGES } from '../tokens';
import { PickerService } from './picker.service';

/**
 * The Mini App's AI advisor (ADR 0066, «In the Mini App»): the bot's chat talk behind HTTP. The
 * conversation, the limits and the pick are `PickerChat` and `PickerService`; this only maps the
 * state and the outcome to the contract. The AI never names a fragrance, a price or stock.
 */
@Injectable()
export class AdvisorService {
  private readonly log = new Logger(AdvisorService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(PickerChat) private readonly chat: PickerChat,
    @Inject(PickerService) private readonly picker: PickerService,
  ) {}

  /** The owner's switches and an AI key: without them the app shows no chat. */
  async enabled(): Promise<boolean> {
    if (!this.edges.pickerAi.configured) return false;
    const s = await readSettings(this.db, ['picker.enabled', 'picker.chat.enabled']);
    return s['picker.enabled'] && s['picker.chat.enabled'];
  }

  async get(customerId: number): Promise<AdvisorStateDto> {
    if (!(await this.enabled())) {
      return {
        enabled: false,
        photos: false,
        history: [],
        picks: [],
        sessionId: null,
        messagesLeftToday: 0,
      };
    }
    const lang = await this.langOf(customerId);
    const state = await this.chat.state(customerId);
    // an empty talk shows the greeting without spending or saving anything
    const history = state.history.length
      ? state.history
      : [{ role: 'bot' as const, text: dictionaries[lang].bot.picker.chatGreeting }];
    // the pick of this talk, not of a survey run since: only what can still be bought
    const profile = (await this.picker.me(customerId)).profile;
    const mine = profile && profile.id === state.sessionId ? profile : null;
    return {
      enabled: true,
      photos: await this.chat.photosAvailable(this.db),
      history,
      picks: mine?.picks.slice(0, 3) ?? [],
      sessionId: mine ? mine.id : null,
      messagesLeftToday: await this.messagesLeft(customerId),
    };
  }

  /** `null` when the advisor is off. */
  async say(customerId: number, text: string): Promise<AdvisorReplyDto | null> {
    if (!(await this.enabled())) return null;
    return this.talk(customerId, text);
  }

  /** A photo from the app's chat; `null` while photos are off, 'unreadable' for no image. */
  async photo(
    customerId: number,
    bytes: Uint8Array,
  ): Promise<AdvisorReplyDto | 'unreadable' | null> {
    if (!(await this.enabled()) || !(await this.chat.photosAvailable(this.db))) return null;
    const photo = await chatPhoto(bytes);
    return photo ? this.talk(customerId, '', photo) : 'unreadable';
  }

  private async talk(
    customerId: number,
    text: string,
    photo?: ChatPhoto,
  ): Promise<AdvisorReplyDto> {
    const lang = await this.langOf(customerId);
    let outcome;
    try {
      outcome = await this.chat.advise(customerId, text, photo);
    } catch (e) {
      // the app must not break on the AI's or the database's bad moment: the survey is the way on
      this.log.warn(`advisor turn failed: ${describeError(e)}`);
      outcome = {
        reply: dictionaries[lang].bot.picker.advisorSurvey,
        picks: [],
        sessionId: null,
        fewMatches: false,
        clarificationsLeft: 0,
        offerSurvey: true,
      };
    }
    const silent = outcome.reply === null && outcome.picks.length === 0;
    return {
      ...outcome,
      // words that were only a phone number or a handle leave nothing to answer
      reply: silent ? dictionaries[lang].bot.picker.other : outcome.reply,
      messagesLeftToday: await this.messagesLeft(customerId),
    };
  }

  /** `null` when the advisor is off. */
  async reset(customerId: number): Promise<AdvisorStateDto | null> {
    if (!(await this.enabled())) return null;
    await this.chat.reset(this.db, customerId, await this.langOf(customerId));
    return this.get(customerId);
  }

  private async messagesLeft(customerId: number): Promise<number> {
    const now = this.edges.clock.now();
    const s = await readSettings(this.db, ['picker.chat.dailyMessages']);
    const state = await this.chat.state(customerId);
    const dayStart = tashkentDayStart(formatLocalDate(tashkentDay(now))).getTime();
    const today = state.log.filter((e) => new Date(e.at).getTime() >= dayStart).length;
    return Math.max(0, s['picker.chat.dailyMessages'] - today);
  }

  private async langOf(customerId: number): Promise<Language> {
    const [c] = await this.db
      .select({ language: customers.language })
      .from(customers)
      .where(eq(customers.id, customerId));
    return c?.language ?? 'ru';
  }
}
