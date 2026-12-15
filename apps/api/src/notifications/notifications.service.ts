import {
  aromaProfile,
  customers,
  eq,
  fragrances,
  notificationTexts,
  sql,
  type Db,
  type DbOrTx,
} from '@lummi/db';
import {
  ALL_SCENARIOS,
  EDITABLE_SCENARIOS,
  type MyMarketingDto,
  type NotificationsOverviewDto,
} from '@lummi/contracts';
import { fill } from '@lummi/i18n';
import { dictionaries } from '@lummi/i18n/all';
import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { AfterCommit } from '../bot/bot-receipts.service';
import { DEV_BOT_LINK, type Env } from '../env';
import { OutboxService } from '../outbox/outbox.service';
import { readSettings } from '../settings/settings.service';
import { DB, ENV } from '../tokens';
import { WorkerRuntime, type SweepContext } from '../worker/runtime';
import { drainMarketing, OPT_OUT_CALLBACK } from './marketing';
import { planScenarios, type Texts } from './scenarios';

/** The callback namespace this feature owns in the bot: `mkt:off` and `s2b:<fragranceId>`. */
export const MARKETING_CALLBACK = /^(mkt:off|s2b:\d{1,16})$/;
const CHOICE = /^s2b:(\d{1,16})$/;

const ENABLE_KEY = {
  first_order: 'notifications.firstOrder.enabled',
  abandoned_cart: 'notifications.cart.enabled',
  set_to_bottle: 'notifications.setToBottle.enabled',
  repeat_order: 'notifications.repeat.enabled',
} as const;

/**
 * Smart notifications (TZ Etap 2 §2.8, ADR 0054): a minute sweep that plans each enabled
 * scenario's due messages into the marketing queue and drains it through one limit, the quiet
 * hours and the opt-out; the bot's two kinds of button; the customer's switch in Profile; and the
 * owner's page with each scenario's counts and wording.
 */
@Injectable()
export class NotificationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(WorkerRuntime) runtime: WorkerRuntime,
  ) {
    runtime.register({ name: 'notifications', run: (ctx) => this.run(ctx) });
  }

  private async texts(tx: DbOrTx): Promise<Texts> {
    const rows = await tx.select().from(notificationTexts);
    return new Map(rows.map((r) => [r.scenario, { ru: r.textRu, uz: r.textUz }]));
  }

  async run({ now, withTx, outbox }: SweepContext): Promise<void> {
    await withTx(async (tx) => {
      await planScenarios(tx, now, this.env.BOT_LINK ?? DEV_BOT_LINK, await this.texts(tx));
      await drainMarketing(tx, outbox, now);
    });
  }

  // ------------------------------------------------------------------ customer

  async me(customerId: number): Promise<MyMarketingDto> {
    const [c] = await this.db
      .select({ at: customers.marketingOptOutAt })
      .from(customers)
      .where(eq(customers.id, customerId));
    return { optOut: Boolean(c?.at) };
  }

  async setOptOut(customerId: number, optOut: boolean): Promise<MyMarketingDto> {
    await this.db
      .update(customers)
      .set({ marketingOptOutAt: optOut ? new Date() : null })
      .where(eq(customers.id, customerId));
    return { optOut };
  }

  // ----------------------------------------------------------------------- bot

  /** `mkt:off`: stop the offers; `s2b:<id>`: «this one» in the set-to-bottle question. */
  async onTap(tx: DbOrTx, telegramId: number, data: string): Promise<AfterCommit | null> {
    const [c] = await tx
      .select({ id: customers.id, language: customers.language })
      .from(customers)
      .where(eq(customers.telegramId, telegramId));
    if (!c) return null;
    const t = dictionaries[c.language].marketing;
    if (data === OPT_OUT_CALLBACK) {
      await tx
        .update(customers)
        .set({ marketingOptOutAt: new Date() })
        .where(eq(customers.id, c.id));
      await this.outbox.enqueue(tx, { chatId: telegramId, text: t.optedOut });
      return null;
    }
    const choice = CHOICE.exec(data);
    if (!choice) return null;
    const [f] = await tx
      .select({ id: fragrances.id, name: fragrances.name, slug: fragrances.slug })
      .from(fragrances)
      .where(eq(fragrances.id, Number(choice[1])));
    if (!f) return null;
    const saved = await tx
      .insert(aromaProfile)
      .values({ customerId: c.id, fragranceId: f.id, source: 'set_to_bottle' })
      .onConflictDoNothing()
      .returning({ id: aromaProfile.id });
    if (saved.length === 0) return null; // pressed again: answered once
    const base = (this.env.BOT_LINK ?? DEV_BOT_LINK).replace(/\/$/, '');
    await this.outbox.enqueue(tx, {
      chatId: telegramId,
      text: fill(t.setToBottle.answered, { name: f.name }),
      options: {
        reply_markup: {
          inline_keyboard: [[{ text: t.setToBottle.open, url: `${base}?startapp=p_${f.slug}` }]],
        },
      },
    });
    return null;
  }

  // --------------------------------------------------------------------- admin

  async overview(): Promise<NotificationsOverviewDto> {
    const s = await readSettings(this.db, [
      'notifications.limitPerDay',
      'notifications.limitPerWeek',
      'notifications.quietFromHour',
      'notifications.quietToHour',
      'club.enabled',
      ...Object.values(ENABLE_KEY),
    ]);
    const counts = await this.db.execute(sql`
      select scenario,
        count(*) filter (where status = 'sent' and sent_at > now() - interval '7 days')::int as sent7d,
        count(*) filter (where status = 'sent')::int as sent_total,
        count(*) filter (where status = 'pending')::int as pending,
        count(*) filter (where status = 'dropped')::int as dropped
      from marketing_messages group by scenario`);
    const byScenario = new Map(
      (
        counts as unknown as {
          rows: {
            scenario: string;
            sent7d: number;
            sent_total: number;
            pending: number;
            dropped: number;
          }[];
        }
      ).rows.map((r) => [r.scenario, r]),
    );
    const since = await this.db.execute(
      sql`select key, updated_at from settings where key like 'notifications.%.enabled' and value = 'true'::jsonb`,
    );
    const sinceBy = new Map(
      (since as unknown as { rows: { key: string; updated_at: Date }[] }).rows.map((r) => [
        r.key,
        new Date(r.updated_at).toISOString(),
      ]),
    );
    const texts = await this.texts(this.db);
    const [opted] = (
      (await this.db.execute(
        sql`select count(*)::int as n from customers where marketing_opt_out_at is not null`,
      )) as unknown as { rows: { n: number }[] }
    ).rows;
    return {
      scenarios: ALL_SCENARIOS.map((scenario) => {
        const key = ENABLE_KEY[scenario as keyof typeof ENABLE_KEY];
        const editable = (EDITABLE_SCENARIOS as readonly string[]).includes(scenario);
        const own = texts.get(scenario);
        const defaults = defaultText(scenario);
        const c = byScenario.get(scenario);
        return {
          scenario,
          enabled: key ? s[key] : s['club.enabled'],
          enabledSince: key && s[key] ? (sinceBy.get(key) ?? null) : null,
          editable,
          textRu: editable ? (own?.ru ?? defaults?.ru ?? null) : null,
          textUz: editable ? (own?.uz ?? defaults?.uz ?? null) : null,
          custom: Boolean(own),
          sent7d: c?.sent7d ?? 0,
          sentTotal: c?.sent_total ?? 0,
          pending: c?.pending ?? 0,
          dropped: c?.dropped ?? 0,
        };
      }),
      limitPerDay: s['notifications.limitPerDay'],
      limitPerWeek: s['notifications.limitPerWeek'],
      quietFromHour: s['notifications.quietFromHour'],
      quietToHour: s['notifications.quietToHour'],
      optedOut: opted?.n ?? 0,
    };
  }

  async setText(
    staffId: number,
    scenario: string,
    body: { textRu: string; textUz: string },
  ): Promise<NotificationsOverviewDto | 'not_found'> {
    if (!(EDITABLE_SCENARIOS as readonly string[]).includes(scenario)) return 'not_found';
    await this.db.transaction(async (tx) => {
      await tx
        .insert(notificationTexts)
        .values({ scenario, textRu: body.textRu, textUz: body.textUz })
        .onConflictDoUpdate({
          target: notificationTexts.scenario,
          set: { textRu: body.textRu, textUz: body.textUz, updatedAt: new Date() },
        });
      await this.audit.record(tx, {
        actor: { type: 'staff', id: staffId },
        action: 'notifications.text_set',
        targetType: 'notification',
        targetId: scenario,
        payload: { textRu: body.textRu, textUz: body.textUz },
      });
    });
    return this.overview();
  }

  async resetText(
    staffId: number,
    scenario: string,
  ): Promise<NotificationsOverviewDto | 'not_found'> {
    if (!(EDITABLE_SCENARIOS as readonly string[]).includes(scenario)) return 'not_found';
    await this.db.transaction(async (tx) => {
      await tx.delete(notificationTexts).where(eq(notificationTexts.scenario, scenario));
      await this.audit.record(tx, {
        actor: { type: 'staff', id: staffId },
        action: 'notifications.text_reset',
        targetType: 'notification',
        targetId: scenario,
      });
    });
    return this.overview();
  }
}

/** The default wording of an editable scenario, for the admin page. */
function defaultText(scenario: string): { ru: string; uz: string } | null {
  const pick = (l: 'ru' | 'uz') => {
    const m = dictionaries[l].marketing;
    switch (scenario) {
      case 'first_order':
        return m.firstOrder.text;
      case 'abandoned_cart':
        return m.cart.first;
      case 'set_to_bottle':
        return m.setToBottle.text;
      case 'repeat_order':
        return m.repeat.text;
      default:
        return null;
    }
  };
  const ru = pick('ru');
  const uz = pick('uz');
  return ru && uz ? { ru, uz } : null;
}
