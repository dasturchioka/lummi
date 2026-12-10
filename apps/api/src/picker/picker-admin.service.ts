import type { z } from 'zod';
import { PAID_STATUSES, type adminPickerSchema } from '@lummi/contracts';
import { fragrances, inArray, sql, type Db } from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import type { Edges } from '../edges';
import { readSettings } from '../settings/settings.service';
import { DB, EDGES } from '../tokens';
import { PickerService } from './picker.service';

type AdminPickerDto = z.infer<typeof adminPickerSchema>;

/** A purchase counts when the order is within this many days after the pick (ADR 0066 §7). */
const PURCHASE_DAYS = 7;

const SOLD_STATUSES = PAID_STATUSES.filter((s) => s !== 'returned');

/**
 * Whether the session's customer ordered one of the fragrances shown in it within 7 days after it
 * (a paid order that was not returned; a free gift is not a purchase). Selects a boolean for alias `s`.
 */
const boughtSql = sql`exists (
  select 1 from orders o
    join order_lines l on l.order_id = o.id
   where o.customer_id = s.customer_id
     and o.status in (${sql.join(
       SOLD_STATUSES.map((s) => sql`${s}`),
       sql`, `,
     )})
     and o.created_at >= s.created_at
     and o.created_at < s.created_at + make_interval(days => ${PURCHASE_DAYS})
     and not l.gift_sample and not l.promo_gift
     and (
       l.fragrance_id in (select (jsonb_array_elements_text(s.picks->'shown'))::bigint)
       or exists (
         select 1 from jsonb_array_elements(coalesce(l.set_composition, '[]'::jsonb)) e
          where (e->>'fragranceId')::bigint in (select (jsonb_array_elements_text(s.picks->'shown'))::bigint)
       )
     )
)`;

/** The owner's «AI-подбор»: state, spend against the budget, the share with a purchase, the history. */
@Injectable()
export class PickerAdminService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(PickerService) private readonly picker: PickerService,
  ) {}

  async get(query: { cursor?: string | undefined; limit: number }): Promise<AdminPickerDto> {
    const now = this.edges.clock.now();
    const s = await readSettings(this.db, ['picker.enabled', 'picker.monthlyBudget']);
    const month = await this.picker.monthSpend(this.db, now);
    const billed = await this.picker.billed(now);
    const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
    const agg = await this.db.execute<{ n: string; bought: string }>(sql`
      select count(*)::text as n, count(*) filter (where ${boughtSql})::text as bought
        from picker_sessions s where s.created_at >= ${since}::timestamptz`);
    const n = Number(agg.rows[0]?.n ?? 0);
    const bought = Number(agg.rows[0]?.bought ?? 0);

    const cursor = query.cursor && /^\d+$/.test(query.cursor) ? Number(query.cursor) : null;
    const rows = await this.db.execute<{
      id: string;
      customer_id: string;
      first_name: string;
      last_name: string | null;
      created_at: Date;
      answers: unknown;
      question: string | null;
      refinements: number;
      picks: { current: { fragranceId: number }[]; aiUsed: boolean };
      bought: boolean;
    }>(sql`
      select s.id::text, s.customer_id::text, c.first_name, c.last_name, s.created_at, s.answers,
             s.question, s.refinements, s.picks, ${boughtSql} as bought
        from picker_sessions s join customers c on c.id = s.customer_id
       ${cursor === null ? sql`` : sql`where s.id < ${cursor}`}
       order by s.id desc limit ${query.limit + 1}`);
    const page = rows.rows.slice(0, query.limit);
    const ids = [...new Set(page.flatMap((r) => r.picks.current.map((p) => p.fragranceId)))];
    const names = new Map(
      ids.length
        ? (
            await this.db
              .select({ id: fragrances.id, name: fragrances.name })
              .from(fragrances)
              .where(inArray(fragrances.id, ids))
          ).map((f) => [f.id, f.name])
        : [],
    );
    return {
      enabled: s['picker.enabled'],
      aiConfigured: this.edges.pickerAi.configured,
      monthlyBudget: s['picker.monthlyBudget'],
      spentThisMonth: month.spent,
      callsThisMonth: month.calls,
      billed,
      budgetReached: Math.max(month.spent, billed?.som ?? 0) >= s['picker.monthlyBudget'],
      sessions30d: n,
      bought30d: bought,
      boughtShare: n === 0 ? null : bought / n,
      history: page.map((r) => ({
        id: Number(r.id),
        customerId: Number(r.customer_id),
        customerName: [r.first_name, r.last_name].filter(Boolean).join(' '),
        createdAt: new Date(r.created_at).toISOString(),
        answers: r.answers as AdminPickerDto['history'][number]['answers'],
        question: r.question,
        refinements: r.refinements,
        aiUsed: r.picks.aiUsed,
        picks: r.picks.current.map((p) => ({
          fragranceId: p.fragranceId,
          name: names.get(p.fragranceId) ?? '',
        })),
        bought: r.bought,
      })),
      nextCursor: rows.rows.length > query.limit ? (page[page.length - 1]?.id ?? null) : null,
    };
  }
}
