import { MAX_PHOTO_BYTES, STAFF_LINK_START } from '@lummi/contracts';
import { processedUpdates, type DbOrTx } from '@lummi/db';
import { fill, languageFromTelegram, type Language } from '@lummi/i18n';
import { dictionaries } from '@lummi/i18n/all';
import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Bot, type Context } from 'grammy';
import type { UserFromGetMe, Update } from 'grammy/types';
import { CustomersService } from '../auth/customers.service';
import type { Env } from '../env';
import { PICKER_CALLBACK, PickerBot } from './picker-bot';
import { PickerChat } from './picker-chat';
import { OutboxService } from '../outbox/outbox.service';
import { SettingsService } from '../settings/settings.service';
import type { Edges } from '../edges';
import { EDGES, ENV } from '../tokens';
import { describeError } from '../logging/describe-error';
import {
  BotReceipts,
  pickIncomingFile,
  RECEIPT_CALLBACK,
  type IncomingReceipt,
} from './bot-receipts.service';
import { chatPhoto } from '../picker/chat-photo';
import { CertificateCodesBot } from '../club/certificate-codes';
import { REVIEW_CALLBACK, ReviewsBot } from '../reviews/reviews-bot';
import { MARKETING_CALLBACK, NotificationsService } from '../notifications/notifications.service';
import { CARD_CALLBACK } from '../orders-group/card-view';
import { ManualReviewPosts } from '../orders-group/manual-review-posts';
import { MANUAL_REVIEW_CALLBACK } from '../orders-group/manual-review-view';
import { OrderCards } from '../orders-group/order-cards';
import { OrdersGroupBot } from '../orders-group/orders-group-bot';
import { StaffTelegramLinks, type BindResult } from '../staff/telegram-link.service';

export const BOT_INFO = Symbol('BOT_INFO');

/** tx is the update's transaction; afterCommit callbacks run once it has committed (best effort). */
type BotContext = Context & { tx: DbOrTx; afterCommit: (() => Promise<void>)[] };

/** Update types we handle; getUpdates and setWebhook both need them named (the default omits some). */
export const ALLOWED_UPDATES = ['message', 'callback_query', 'my_chat_member'] as const;

/**
 * The grammY bot as a module of the API (ADR 0015). Handlers do their DB work and queue replies
 * through the outbox; nothing here calls Telegram to answer, so replies get retry and throttling
 * and a crash cannot lose them. Every update runs in one transaction together with its dedup claim.
 */
@Injectable()
export class BotService implements OnApplicationShutdown {
  private readonly log = new Logger('Bot');
  private readonly bot: Bot<BotContext>;
  private initialized: boolean;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(CustomersService) private readonly customers: CustomersService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(BotReceipts) private readonly botReceipts: BotReceipts,
    @Inject(ReviewsBot) private readonly reviewsBot: ReviewsBot,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(OrdersGroupBot) private readonly ordersGroup: OrdersGroupBot,
    @Inject(OrderCards) private readonly orderCards: OrderCards,
    @Inject(ManualReviewPosts) private readonly manualReviews: ManualReviewPosts,
    @Inject(StaffTelegramLinks) private readonly staffLinks: StaffTelegramLinks,
    @Inject(CertificateCodesBot) private readonly certificateCodes: CertificateCodesBot,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(PickerBot) private readonly pickerBot: PickerBot,
    @Inject(PickerChat) private readonly pickerChat: PickerChat,
    @Inject(BOT_INFO) botInfo: UserFromGetMe | undefined,
  ) {
    this.bot = new Bot<BotContext>(env.BOT_TOKEN, botInfo ? { botInfo } : {});
    this.initialized = botInfo !== undefined;
    this.bot.use((ctx, next) => this.dedupe(ctx, next));
    this.bot.command('start', (ctx) => this.onStart(ctx));
    // the orders group first: a reply there is never a receipt, and anything else passes on
    this.bot
      .chatType(['group', 'supergroup'])
      .on('message', (ctx, next) => this.onGroupMessage(ctx, next));
    this.bot.chatType('private').on('message:text', (ctx) => this.onText(ctx));
    this.bot.on(['message:photo', 'message:document'], (ctx) => this.onReceiptFile(ctx));
    this.bot.callbackQuery(RECEIPT_CALLBACK, (ctx) => this.onReceiptChoice(ctx));
    this.bot.callbackQuery(REVIEW_CALLBACK, (ctx) => this.onReviewTap(ctx));
    this.bot.callbackQuery(PICKER_CALLBACK, (ctx) => this.onPickerTap(ctx));
    this.bot.callbackQuery(MARKETING_CALLBACK, (ctx) => this.onMarketingTap(ctx));
    this.bot.callbackQuery(CARD_CALLBACK, (ctx) => this.onCardTap(ctx));
    this.bot.callbackQuery(MANUAL_REVIEW_CALLBACK, (ctx) => this.onManualReviewTap(ctx));
    this.bot.on('message:migrate_to_chat_id', (ctx) => this.onMigrate(ctx));
    this.bot.on('my_chat_member', (ctx) => this.onMyChatMember(ctx));
    this.bot.catch((err) =>
      this.log.error(`update ${err.ctx.update.update_id} failed: ${describeError(err)}`),
    );
  }

  /** Start according to BOT_MODE. Called by main.ts only, so tests never touch the network. */
  async start(): Promise<void> {
    if (this.env.BOT_MODE === 'off') return;
    await this.bot.init();
    this.initialized = true;
    if (this.env.MINIAPP_URL) {
      // The default (all chats) button is Russian; /start sets each customer's own language.
      await this.setMenuButton(null, 'ru');
    } else {
      this.log.warn('MINIAPP_URL is not set: no menu button and no web_app button on /start');
    }
    if (this.env.BOT_SET_PROFILE) await this.setProfile();
    if (this.env.BOT_MODE === 'polling') {
      await this.bot.api.deleteWebhook(); // getUpdates refuses to run while a webhook is set
      this.bot
        .start({ allowed_updates: [...ALLOWED_UPDATES] })
        .catch((e: unknown) => this.log.error(`long polling stopped: ${describeError(e)}`));
      this.log.log('long polling started');
    } else {
      await this.bot.api.setWebhook(this.env.WEBHOOK_URL!, {
        secret_token: this.env.WEBHOOK_SECRET!,
        // A redeploy must never lose updates Telegram is holding.
        drop_pending_updates: false,
        allowed_updates: [...ALLOWED_UPDATES],
      });
      this.log.log('webhook set');
    }
  }

  /**
   * The bot's own profile in Telegram: description, about line and the commands menu, in both
   * languages, so a deploy keeps them current and nobody sets them by hand in BotFather. Only when `BOT_SET_PROFILE=true` (off by default: it overwrites a hand-set value, and the texts wait for the customer). The
   * default (a language we have no text for) is Russian, like the menu button. Best effort: a
   * failure is logged, and the bot starts anyway. Name and photo stay the owner's (BotFather).
   */
  async setProfile(): Promise<void> {
    const targets: { language_code?: 'ru' | 'uz'; language: Language }[] = [
      { language: 'ru' }, // no language_code: the default for every other language
      { language_code: 'ru', language: 'ru' },
      { language_code: 'uz', language: 'uz' },
    ];
    for (const { language_code, language } of targets) {
      const p = dictionaries[language].bot.profile;
      const opts = language_code ? { language_code } : {};
      // each call on its own: one refusal (a flood limit, say) must not skip the others
      const calls = [
        () => this.bot.api.setMyDescription(p.description, opts),
        () => this.bot.api.setMyShortDescription(p.about, opts),
        () => this.bot.api.setMyCommands([{ command: 'start', description: p.commandStart }], opts),
      ];
      for (const call of calls) {
        try {
          await call();
        } catch (e) {
          this.log.warn(`bot profile (${language_code ?? 'default'}) not set: ${describeError(e)}`);
        }
      }
    }
  }

  /**
   * Set the Mini App menu button, for one private chat in the customer's language, or (chatId null)
   * as the default. The language switch in Profile calls this too. No-op unless the bot is running.
   */
  async setMenuButton(telegramId: number | null, language: Language): Promise<void> {
    const url = this.env.MINIAPP_URL;
    if (!url || this.env.BOT_MODE === 'off' || !this.initialized) return;
    await this.bot.api.setChatMenuButton({
      ...(telegramId === null ? {} : { chat_id: telegramId }),
      menu_button: {
        type: 'web_app',
        text: dictionaries[language].bot.openShop,
        web_app: { url },
      },
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  async stop(): Promise<void> {
    if (this.bot.isRunning()) await this.bot.stop();
  }

  /** Entry for the webhook route. Throws on failure so Telegram redelivers. */
  async handleUpdate(update: Update): Promise<void> {
    if (!this.initialized) throw new Error('bot is not initialized');
    await this.bot.handleUpdate(update);
  }

  /** Claim update_id and run the handlers in one transaction: a failure rolls the claim back too. */
  private async dedupe(ctx: BotContext, next: () => Promise<void>): Promise<void> {
    const afterCommit: (() => Promise<void>)[] = [];
    await this.outbox.withTx(async (tx) => {
      const claimed = await tx
        .insert(processedUpdates)
        .values({ updateId: ctx.update.update_id })
        .onConflictDoNothing()
        .returning({ id: processedUpdates.updateId });
      if (claimed.length === 0) return;
      ctx.tx = tx;
      ctx.afterCommit = afterCommit;
      await next();
    });
    for (const job of afterCommit) {
      await job().catch((e: unknown) =>
        this.log.warn(`after-commit step failed: ${describeError(e)}`),
      );
    }
  }

  private async onStart(ctx: BotContext): Promise<void> {
    if (ctx.chat?.type !== 'private' || !ctx.from || ctx.from.is_bot) return;
    const payload = typeof ctx.match === 'string' ? ctx.match.trim() : '';
    if (payload.startsWith('staff_')) return this.onStaffLink(ctx, payload);
    const customer = await this.customers.signIn(ctx.from, ctx.tx);
    await this.customers.markStarted(ctx.from.id, ctx.tx);
    ctx.afterCommit.push(() => this.setMenuButton(ctx.from!.id, customer.language));
    const t = dictionaries[customer.language].bot;
    const url = this.env.MINIAPP_URL;
    const picker = await this.pickerBot.entryButton(ctx.tx, customer.language);
    // with an AI key the bot starts a talk; without one it greets as before
    const talks = await this.pickerChat.available(ctx.tx);
    if (talks) await this.pickerChat.reset(ctx.tx, customer.id, customer.language);
    // `?start=picker` (lummi.uz/links, «Подобрать аромат»): the first question instead of the
    // greeting; with the picker off it is a plain /start
    if (payload === 'picker' && picker) {
      const tap = { chatId: ctx.from.id, messageId: 0, data: 's' };
      ctx.afterCommit.push(() => this.pickerBot.onTap(tap, customer.id));
      return;
    }
    await this.outbox.enqueue(ctx.tx, {
      chatId: ctx.from.id,
      text: talks ? t.picker.chatGreeting : t.greeting,
      options: url
        ? {
            reply_markup: {
              inline_keyboard: [
                ...(picker ? [[picker]] : []),
                [{ text: t.openShop, web_app: { url } }],
              ],
            },
          }
        : {},
    });
  }

  /** «Подобрать аромат» in the chat: the work happens after the commit, it waits for the AI. */
  private async onPickerTap(ctx: BotContext): Promise<void> {
    const query = ctx.callbackQuery;
    const message = query?.message;
    if (!query?.data || query.from.is_bot || message?.chat.type !== 'private') return;
    const id = query.id;
    ctx.afterCommit.push(() => this.edges.telegram.answerCallback(id));
    const customer = await this.customers.signIn(query.from, ctx.tx);
    const tap = {
      chatId: query.from.id,
      messageId: message.message_id,
      data: query.data.slice(3),
    };
    ctx.afterCommit.push(() => this.pickerBot.onTap(tap, customer.id));
  }

  /**
   * «Привязать Telegram» (ADR 0038): `/start staff_<token>` from the link in a staff member's
   * admin profile binds this Telegram account to them. Not a shopper's /start: no customer record,
   * no greeting; the answer is in the language of this Telegram.
   */
  private async onStaffLink(ctx: BotContext, payload: string): Promise<void> {
    const from = ctx.from!;
    const token = STAFF_LINK_START.exec(payload)?.[1];
    const res: BindResult = token
      ? await this.staffLinks.bind(ctx.tx, token, from.id)
      : { result: 'invalid' };
    const t = dictionaries[languageFromTelegram(from.language_code)].bot.staffLink;
    const text = res.result === 'linked' ? fill(t.linked, { name: res.staff.name }) : t[res.result];
    await this.outbox.enqueue(ctx.tx, { chatId: from.id, text });
  }

  /** A photo or document in a private chat is a receipt (#31). */
  private async onReceiptFile(ctx: BotContext): Promise<void> {
    const m = ctx.message;
    if (!m || ctx.chat?.type !== 'private' || !ctx.from || ctx.from.is_bot) return;
    const file: IncomingReceipt | null = m.photo
      ? {
          kind: 'photo',
          sizes: m.photo.map((p) => ({
            fileId: p.file_id,
            ...(p.file_size === undefined ? {} : { size: p.file_size }),
          })),
        }
      : m.document
        ? {
            kind: 'document',
            fileId: m.document.file_id,
            ...(m.document.file_name ? { name: m.document.file_name } : {}),
            ...(m.document.mime_type ? { mime: m.document.mime_type } : {}),
            ...(m.document.file_size === undefined ? {} : { size: m.document.file_size }),
          }
        : null;
    if (!file) return;
    // A receipt always wins (ADR 0020, 0033): with an order waiting for payment every file goes to
    // the receipt intake. Otherwise a review waiting for photos (#41) takes the images it can, and
    // whatever it cannot (a PDF) falls through to the receipt intake too.
    const photo = (await this.botReceipts.hasOrderWaiting(ctx.tx, ctx.from.id))
      ? null
      : await this.reviewsBot.onFile(ctx.tx, ctx.from.id, file);
    if (photo) {
      if (photo.after) ctx.afterCommit.push(photo.after);
      return;
    }
    // no order to pay and no review waiting: a photo is a word to the chat, when it takes photos
    if (file.kind === 'photo' && (await this.onChatPhoto(ctx, file, m.caption ?? ''))) return;
    const job = await this.botReceipts.onFile(ctx.tx, ctx.from.id, ctx.from.language_code, file);
    if (job) ctx.afterCommit.push(job);
  }

  /** True when the photo is the chat's: downloaded after the commit, shown to the AI, not kept. */
  private async onChatPhoto(
    ctx: BotContext,
    file: Extract<IncomingReceipt, { kind: 'photo' }>,
    caption: string,
  ): Promise<boolean> {
    if (!(await this.pickerChat.available(ctx.tx))) return false;
    if (!(await this.pickerChat.photosAvailable(ctx.tx))) return false;
    if (await this.botReceipts.hasOrderWaiting(ctx.tx, ctx.from!.id)) return false;
    // a late payment's screenshot is still a receipt, not a word to the chat
    if (await this.botReceipts.cancelledLately(ctx.tx, ctx.from!.id)) return false;
    const best = pickIncomingFile(file, MAX_PHOTO_BYTES, new Set());
    if (typeof best === 'string') return false;
    const customer = await this.customers.signIn(ctx.from!, ctx.tx);
    const chatId = ctx.from!.id;
    ctx.afterCommit.push(async () => {
      const got = await this.edges.telegramFiles
        .download(best.fileId, MAX_PHOTO_BYTES)
        .catch(() => null);
      const photo = got?.kind === 'ok' ? await chatPhoto(got.bytes).catch(() => null) : null;
      if (photo) await this.pickerChat.say(chatId, customer.id, caption, photo);
      else await this.pickerChat.photoUnread(chatId, customer.id);
    });
    return true;
  }

  /**
   * Text in a private chat: a Uzum card's code, the comment of a review waiting for one (#41), and
   * otherwise a word to the picker's chat, when it is on.
   */
  private async onText(ctx: BotContext): Promise<void> {
    const text = ctx.message?.text;
    if (!text || !ctx.from || ctx.from.is_bot) return;
    // a Uzum card's code first (TZ Etap 2 §2.3); any other text may be a review comment
    if (await this.certificateCodes.onText(ctx.tx, ctx.from.id, text)) return;
    if (await this.reviewsBot.onText(ctx.tx, ctx.from.id, text)) return;
    if (text.startsWith('/') || !(await this.pickerChat.available(ctx.tx))) return;
    const customer = await this.customers.signIn(ctx.from, ctx.tx);
    const chatId = ctx.from.id;
    ctx.afterCommit.push(() => this.pickerChat.say(chatId, customer.id, text));
  }

  /** A review button: the rating, «Пропустить» or «Готово» (#41). */
  private async onReviewTap(ctx: BotContext): Promise<void> {
    const query = ctx.callbackQuery;
    if (!query?.data || query.from.is_bot) return;
    const id = query.id;
    ctx.afterCommit.push(() => this.edges.telegram.answerCallback(id));
    const job = await this.reviewsBot.onTap(ctx.tx, query.from.id, query.data);
    if (job) ctx.afterCommit.push(job);
  }

  /** «Не присылать предложения» and the set-to-bottle choice (ADR 0054). */
  private async onMarketingTap(ctx: BotContext): Promise<void> {
    const query = ctx.callbackQuery;
    if (!query?.data || query.from.is_bot) return;
    const id = query.id;
    ctx.afterCommit.push(() => this.edges.telegram.answerCallback(id));
    const job = await this.notifications.onTap(ctx.tx, query.from.id, query.data);
    if (job) ctx.afterCommit.push(job);
  }

  /** The "which order is this receipt for?" button. Each feature's buttons have their own namespace. */
  private async onReceiptChoice(ctx: BotContext): Promise<void> {
    const query = ctx.callbackQuery;
    if (!query?.data || query.from.is_bot) return;
    const id = query.id;
    ctx.afterCommit.push(() => this.edges.telegram.answerCallback(id));
    const job = await this.botReceipts.onChoice(ctx.tx, query.from.id, query.data);
    if (job) ctx.afterCommit.push(job);
  }

  /** A button under an order's card in the orders group (#37), answered right after the commit. */
  private async onCardTap(ctx: BotContext): Promise<void> {
    const query = ctx.callbackQuery;
    if (!query?.data || query.from.is_bot) return;
    const id = query.id;
    const toast = await this.ordersGroup.onTap(ctx.tx, { fromId: query.from.id, data: query.data });
    ctx.afterCommit.push(() => this.edges.telegram.answerCallback(id, toast));
  }

  /** A button under a manual-review post in the orders group (#51), answered right after the commit. */
  private async onManualReviewTap(ctx: BotContext): Promise<void> {
    const query = ctx.callbackQuery;
    if (!query?.data || query.from.is_bot) return;
    const id = query.id;
    const toast = await this.ordersGroup.onManualReviewTap(ctx.tx, {
      fromId: query.from.id,
      data: query.data,
    });
    ctx.afterCommit.push(() => this.edges.telegram.answerCallback(id, toast));
  }

  /** A reply to one of the bot's questions in a group (the tracking number, #37); the rest passes on. */
  private async onGroupMessage(ctx: BotContext, next: () => Promise<void>): Promise<void> {
    const m = ctx.message;
    const to = m?.reply_to_message;
    if (!m || !to || !ctx.from || ctx.from.is_bot || to.from?.id !== ctx.me.id) return next();
    const handled = await this.ordersGroup.onReply(ctx.tx, {
      chatId: m.chat.id,
      messageId: m.message_id,
      fromId: ctx.from.id,
      text: m.text,
      replyTo: to.message_id,
    });
    if (!handled) await next();
  }

  /** The group became a supergroup: its chat id changed. Follow it if it is our orders group. */
  private async onMigrate(ctx: BotContext): Promise<void> {
    const to = ctx.message?.migrate_to_chat_id;
    const from = ctx.chat?.id;
    if (!to || !from) return;
    // its order cards and open questions move along, whatever the setting says by now (#37)
    await this.orderCards.moveGroup(ctx.tx, from, to);
    await this.manualReviews.moveGroup(ctx.tx, from, to);
    if ((await this.settings.get('bot.groupChatId', ctx.tx)) !== from) return;
    await this.settings.set('bot.groupChatId', to, { type: 'system' }, ctx.tx);
    this.log.warn(`orders group migrated ${from} -> ${to}`);
  }

  /** The user blocked (kicked) or unblocked the bot: learn it before the next send fails. */
  private async onMyChatMember(ctx: BotContext): Promise<void> {
    const change = ctx.myChatMember;
    if (!change || change.chat.type !== 'private') return;
    const status = change.new_chat_member.status;
    if (status === 'kicked') await this.customers.markBotBlocked(change.chat.id, true, ctx.tx);
    else if (status === 'member')
      await this.customers.markBotBlocked(change.chat.id, false, ctx.tx);
  }
}
