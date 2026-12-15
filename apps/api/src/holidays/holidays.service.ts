import {
  formatLocalDate,
  tashkentDay,
  tashkentDayStart,
  type HolidayAudienceDto,
  type HolidayAudienceQuery,
  type HolidayBody,
  type HolidayDto,
} from '@lummi/contracts';
import {
  and,
  customers,
  eq,
  holidayCampaigns,
  inArray,
  marketingMessages,
  promoCodes,
  promoCodeUses,
  orders,
  sql,
  type Db,
  type DbOrTx,
  type HolidayCampaignRow,
  type StaffRow,
} from '@lummi/db';
import { fill } from '@lummi/i18n';
import { Inject, Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { broadcastReachableSql } from '../auth/customers.service';
import type { Edges } from '../edges';
import type { Env } from '../env';
import {
  ensureHolidayCampaign,
  releaseCampaign,
  syncHolidayCampaign,
} from '../campaigns/source-campaigns';
import { openShopButton, planMarketing, twoLanguages } from '../notifications/marketing';
import { DB, EDGES, ENV } from '../tokens';

/** A code no one mistakes for `0` and `O`, `1` and `I`: the club's alphabet. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const CHUNK = 500;
/** The wording's own place for the code; without it the code is added on a line of its own. */
export const CODE_PLACEHOLDER = '{code}';
/** The campaign's message goes out from this hour of its first day (Tashkent, TZ §2.8 quiet hours). */
const SEND_HOUR_MS = 10 * 3_600_000;

export type Failure = {
  ok: false;
  reason: 'invalid' | 'not_found' | 'already_launched';
  fields?: string[];
};
export type Result<T> = { ok: true; value: T } | Failure;

export const makeHolidayCode = (): string =>
  `H${Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')}`;

/** The customers a campaign's audience picks (ADR 0056); the dates are the caller's to judge. */
function audienceSql(a: HolidayAudienceQuery, now: Date) {
  const parts = [sql`true`];
  if (a.audience !== 'all' && a.audienceDays !== undefined) {
    const since = new Date(now.getTime() - a.audienceDays * 86_400_000);
    const bought = sql`exists (select 1 from orders o where o.customer_id = ${customers.id} and o.status <> 'cancelled' and o.created_at >= ${since})`;
    parts.push(a.audience === 'bought' ? bought : sql`not ${bought}`);
  }
  if (a.audienceType !== undefined) {
    // «Homme / Femme / Unisex»: ever bought a fragrance of that type
    parts.push(sql`exists (
      select 1 from orders o
      join order_lines l on l.order_id = o.id
      join fragrances f on f.id = l.fragrance_id
      where o.customer_id = ${customers.id} and o.status <> 'cancelled' and f.type = ${a.audienceType})`);
  }
  return and(...parts)!;
}

const queryOf = (c: {
  audience: string;
  audienceDays: number | null;
  audienceType: string | null;
}): HolidayAudienceQuery => ({
  audience: c.audience as HolidayAudienceQuery['audience'],
  ...(c.audienceDays !== null ? { audienceDays: c.audienceDays } : {}),
  ...(c.audienceType !== null
    ? { audienceType: c.audienceType as HolidayAudienceQuery['audienceType'] }
    : {}),
});

/**
 * Holiday campaigns (TZ Etap 2 §2.6, ADR 0056). Owner only. A campaign is a draft until launched;
 * launching gives each reachable customer of the audience a personal promo code (a `promo_codes`
 * row that only they can use, only from the first day to the last) and plans one marketing message
 * with it, so the limit, quiet hours and opt-out of §2.8 govern it like every other message.
 */
@Injectable()
export class HolidaysService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(ENV) private readonly env: Env,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(): Promise<HolidayDto[]> {
    const rows = await this.db
      .select()
      .from(holidayCampaigns)
      .orderBy(sql`${holidayCampaigns.id} desc`);
    return this.dtos(this.db, rows);
  }

  async audienceCount(a: HolidayAudienceQuery): Promise<HolidayAudienceDto> {
    const now = this.edges.clock.now();
    const [row] = await this.db
      .select({
        total: sql<number>`count(*)::int`,
        reachable: sql<number>`(count(*) filter (where ${broadcastReachableSql} and ${customers.marketingOptOutAt} is null))::int`,
      })
      .from(customers)
      .where(audienceSql(a, now));
    return { total: row?.total ?? 0, reachable: row?.reachable ?? 0 };
  }

  async create(actor: StaffRow, body: HolidayBody): Promise<HolidayDto> {
    const now = this.edges.clock.now();
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(holidayCampaigns)
        .values({ ...columns(body), createdBy: actor.id, createdAt: now, updatedAt: now })
        .returning();
      // the holiday is a marketing campaign too (ADR 0064), made once with it
      await ensureHolidayCampaign(tx, row!.id);
      await this.audit.record(tx, {
        actor: { type: 'staff', id: actor.id },
        action: 'holiday.created',
        targetType: 'holiday_campaign',
        targetId: row!.id,
        payload: { name: body.name, startsOn: body.startsOn, endsOn: body.endsOn },
      });
      return (await this.dtos(tx, [row!]))[0]!;
    });
  }

  async update(actor: StaffRow, id: number, body: HolidayBody): Promise<Result<HolidayDto>> {
    const now = this.edges.clock.now();
    return this.db.transaction(async (tx) => {
      const [old] = await tx
        .select()
        .from(holidayCampaigns)
        .where(eq(holidayCampaigns.id, id))
        .for('update');
      if (!old) return { ok: false, reason: 'not_found' } as const;
      if (old.launchedAt) return { ok: false, reason: 'already_launched' } as const;
      const [row] = await tx
        .update(holidayCampaigns)
        .set({ ...columns(body), updatedAt: now })
        .where(eq(holidayCampaigns.id, id))
        .returning();
      if (old.campaignId === null) await ensureHolidayCampaign(tx, id);
      else await syncHolidayCampaign(tx, old.campaignId, body);
      await this.audit.record(tx, {
        actor: { type: 'staff', id: actor.id },
        action: 'holiday.updated',
        targetType: 'holiday_campaign',
        targetId: id,
        payload: { name: body.name },
      });
      return { ok: true, value: (await this.dtos(tx, [row!]))[0]! } as const;
    });
  }

  async remove(actor: StaffRow, id: number): Promise<Result<true>> {
    return this.db.transaction(async (tx) => {
      const [old] = await tx
        .select()
        .from(holidayCampaigns)
        .where(eq(holidayCampaigns.id, id))
        .for('update');
      if (!old) return { ok: false, reason: 'not_found' } as const;
      if (old.launchedAt) return { ok: false, reason: 'already_launched' } as const;
      await tx.delete(holidayCampaigns).where(eq(holidayCampaigns.id, id));
      await releaseCampaign(tx, old.campaignId);
      await this.audit.record(tx, {
        actor: { type: 'staff', id: actor.id },
        action: 'holiday.deleted',
        targetType: 'holiday_campaign',
        targetId: id,
        payload: { name: old.name },
      });
      return { ok: true, value: true } as const;
    });
  }

  /**
   * Once: a personal code for each reachable customer of the audience, and one queued message each.
   * A campaign whose last day is past cannot be launched (its codes would be dead on arrival).
   */
  async launch(actor: StaffRow, id: number): Promise<Result<HolidayDto>> {
    const now = this.edges.clock.now();
    return this.db.transaction(async (tx) => {
      const [c] = await tx
        .select()
        .from(holidayCampaigns)
        .where(eq(holidayCampaigns.id, id))
        .for('update');
      if (!c) return { ok: false, reason: 'not_found' } as const;
      if (c.launchedAt) return { ok: false, reason: 'already_launched' } as const;
      const today = formatLocalDate(tashkentDay(now));
      if (c.endsOn < today) return { ok: false, reason: 'invalid', fields: ['endsOn'] } as const;

      const startsAt = tashkentDayStart(c.startsOn);
      // the code works through 23:59:59 of the last day (`isPastExpiry` allows the whole second)
      const expiresAt = new Date(tashkentDayStart(c.endsOn, 1).getTime() - 1000);
      const sendAt = new Date(Math.max(now.getTime(), startsAt.getTime() + SEND_HOUR_MS));

      const people = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(
          and(
            audienceSql(queryOf(c), now),
            broadcastReachableSql,
            sql`${customers.marketingOptOutAt} is null`,
          ),
        )
        .orderBy(customers.id);

      let given = 0;
      for (let i = 0; i < people.length; i += CHUNK) {
        const chunk = people.slice(i, i + CHUNK);
        const rows = await tx
          .insert(promoCodes)
          .values(
            chunk.map((p) => ({
              code: makeHolidayCode(),
              kind: c.benefit as 'percent' | 'fixed',
              percent: c.benefit === 'percent' ? c.value : null,
              amount: c.benefit === 'fixed' ? c.value : null,
              maxDiscount: c.benefit === 'percent' ? c.maxDiscount : null,
              minOrderTotal: c.minOrderTotal,
              totalLimit: 1,
              perCustomerLimit: 1,
              newCustomersOnly: false,
              appliesToMarkedDown: false,
              // stored inactive on purpose: an older release, which does not know the code is
              // personal, refuses it; the judge ignores this flag for a holiday code (ADR 0056)
              active: false,
              // a campaign link is for the owner's own codes (#35), never a personal one
              campaignLinkMade: true,
              customerId: p.id,
              startsAt,
              expiresAt,
              holidayCampaignId: c.id,
              createdAt: now,
              updatedAt: now,
            })),
          )
          .onConflictDoNothing()
          .returning({ customerId: promoCodes.customerId, code: promoCodes.code });
        given += rows.length;
        await planMarketing(
          tx,
          rows.map((r) => ({
            customerId: r.customerId!,
            scenario: 'holiday_campaign' as const,
            dedupeKey: `h${c.id}`,
            plannedAt: sendAt,
            ...twoLanguages((l) => ({
              text: holidayText(l === 'ru' ? c.textRu : c.textUz, r.code, l),
              buttons: openShopButton(l, this.env.MINIAPP_URL),
            })),
          })),
        );
      }

      const [row] = await tx
        .update(holidayCampaigns)
        .set({ launchedAt: now, launchedBy: actor.id, updatedAt: now })
        .where(eq(holidayCampaigns.id, id))
        .returning();
      await this.audit.record(tx, {
        actor: { type: 'staff', id: actor.id },
        action: 'holiday.launched',
        targetType: 'holiday_campaign',
        targetId: id,
        payload: { name: c.name, audienceSize: people.length, codes: given },
      });
      return { ok: true, value: (await this.dtos(tx, [row!]))[0]! } as const;
    });
  }

  private async dtos(tx: DbOrTx, rows: HolidayCampaignRow[]): Promise<HolidayDto[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const codes = await tx
      .select({
        id: promoCodes.holidayCampaignId,
        n: sql<number>`count(*)::int`,
      })
      .from(promoCodes)
      .where(inArray(promoCodes.holidayCampaignId, ids))
      .groupBy(promoCodes.holidayCampaignId);
    const used = await tx
      .select({
        id: promoCodes.holidayCampaignId,
        n: sql<number>`count(*)::int`,
        discount: sql<number>`coalesce(sum(${orders.discountAmount}), 0)::int`,
      })
      .from(promoCodeUses)
      .innerJoin(promoCodes, eq(promoCodes.id, promoCodeUses.promoCodeId))
      .innerJoin(orders, eq(orders.id, promoCodeUses.orderId))
      .where(
        and(inArray(promoCodes.holidayCampaignId, ids), sql`${promoCodeUses.voidedAt} is null`),
      )
      .groupBy(promoCodes.holidayCampaignId);
    const keys = ids.map((i) => `h${i}`);
    const msgs = await tx
      .select({
        key: marketingMessages.dedupeKey,
        status: marketingMessages.status,
        n: sql<number>`count(*)::int`,
      })
      .from(marketingMessages)
      .where(
        and(
          eq(marketingMessages.scenario, 'holiday_campaign'),
          inArray(marketingMessages.dedupeKey, keys),
        ),
      )
      .groupBy(marketingMessages.dedupeKey, marketingMessages.status);

    const today = formatLocalDate(tashkentDay(this.edges.clock.now()));
    return rows.map((r) => {
      const count = (status: string) =>
        msgs.find((m) => m.key === `h${r.id}` && m.status === status)?.n ?? 0;
      const u = used.find((x) => x.id === r.id);
      return {
        id: r.id,
        name: r.name,
        startsOn: r.startsOn,
        endsOn: r.endsOn,
        audience: r.audience as HolidayDto['audience'],
        audienceDays: r.audienceDays,
        audienceType: r.audienceType as HolidayDto['audienceType'],
        benefit: r.benefit as HolidayDto['benefit'],
        value: r.value,
        maxDiscount: r.maxDiscount,
        minOrderTotal: r.minOrderTotal,
        textRu: r.textRu,
        textUz: r.textUz,
        status: !r.launchedAt
          ? 'draft'
          : today < r.startsOn
            ? 'upcoming'
            : today <= r.endsOn
              ? 'running'
              : 'ended',
        launchedAt: r.launchedAt?.toISOString() ?? null,
        stats: {
          codes: codes.find((x) => x.id === r.id)?.n ?? 0,
          sent: count('sent'),
          waiting: count('pending'),
          dropped: count('dropped'),
          used: u?.n ?? 0,
          discount: u?.discount ?? 0,
        },
      };
    });
  }
}

/** The owner's wording with the customer's code in it (at `{code}`, or on a line of its own). */
export function holidayText(text: string, code: string, language: 'ru' | 'uz'): string {
  if (text.includes(CODE_PLACEHOLDER)) return text.split(CODE_PLACEHOLDER).join(code);
  const label = language === 'ru' ? 'Ваш код' : 'Sizning kodingiz';
  return fill('{text}\n\n{label}: {code}', { text, label, code });
}

function columns(b: HolidayBody) {
  return {
    name: b.name,
    startsOn: b.startsOn,
    endsOn: b.endsOn,
    audience: b.audience,
    audienceDays: b.audience === 'all' ? null : b.audienceDays,
    audienceType: b.audienceType,
    benefit: b.benefit,
    value: b.value,
    maxDiscount: b.benefit === 'percent' ? b.maxDiscount : null,
    minOrderTotal: b.minOrderTotal,
    textRu: b.textRu,
    textUz: b.textUz,
  };
}
