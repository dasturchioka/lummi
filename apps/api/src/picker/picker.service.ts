import {
  formatLocalDate,
  tashkentDay,
  tashkentDayStart,
  type MyPickerDto,
  type PickerAnswers,
  type PickerResultDto,
} from '@lummi/contracts';
import {
  customers,
  desc,
  eq,
  families,
  fragranceNotes,
  fragrances,
  inArray,
  notes,
  and,
  pickerSessions,
  sql,
  type Db,
  type DbOrTx,
  type PickerSessionRow,
  type PickerState,
} from '@lummi/db';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Edges } from '../edges';
import { redactFreeText, type PickerAiCandidate } from '../edges';
import { CatalogService } from '../catalog/catalog.service';
import { tashkentMonthStart } from '../club/referrals';
import { readSettings } from '../settings/settings.service';
import { DB, EDGES } from '../tokens';
import { NO_MODS, pickFragrances, refine, type PickerMods, type ScoringCandidate } from './scoring';
import { sanitizeWhy } from './why';

type FragranceListItem = Awaited<ReturnType<CatalogService['listItems']>>[number];
type Lang = 'ru' | 'uz';

export type PickerFailure =
  | { ok: false; status: 403; code: 'disabled' }
  | { ok: false; status: 404; code: 'not_found' }
  | { ok: false; status: 409; code: 'clarifications_exhausted' | 'no_more' }
  | { ok: false; status: 422; code: 'text_required' }
  | { ok: false; status: 429; code: 'daily_limit' };

const SEASON_WORDS: Record<ScoringCandidate['season'], Record<Lang, string>> = {
  spring_summer: { ru: 'весна–лето', uz: 'bahor–yoz' },
  autumn_winter: { ru: 'осень–зима', uz: 'kuz–qish' },
  all_year: { ru: 'круглый год', uz: 'yil boʻyi' },
  spring_autumn: { ru: 'весна–осень', uz: 'bahor–kuz' },
};

/** One fragrance as the picker needs it: the scoring fields, the card and the AI's facts. */
interface Loaded {
  scoring: ScoringCandidate;
  item: FragranceListItem;
  brand: string;
  name: string;
}

const BILL_FOR_MS = 10 * 60_000;

const lockOf = (customerId: number) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`picker:${customerId}`}, 0))`;

/**
 * «Подобрать аромат» (ADR 0066): the server picks three fragrances that can be bought, the AI only
 * writes the «почему». Every request (start or refine) is one row update under a per-customer lock,
 * so the daily limit and the clarification count cannot be raced past; the AI call happens after
 * the lock is released and only ever adds text.
 */
@Injectable()
export class PickerService {
  private readonly logger = new Logger(PickerService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  // ---- candidates

  /** Every visible fragrance with something available in a sold volume, with its card. */
  private async load(): Promise<{ loaded: Loaded[]; price30: Map<number, number> }> {
    const rows = await this.db
      .select({
        id: fragrances.id,
        slug: fragrances.slug,
        name: fragrances.name,
        brand: fragrances.originalBrand,
        type: fragrances.type,
        season: fragrances.season,
        sillage: fragrances.sillage,
        familyRu: families.nameRu,
        familyUz: families.nameUz,
      })
      .from(fragrances)
      .leftJoin(families, eq(families.id, fragrances.familyId))
      .where(eq(fragrances.hidden, false))
      .orderBy(fragrances.id);
    const noteRows = await this.db
      .select({
        fragranceId: fragranceNotes.fragranceId,
        ru: notes.nameRu,
        uz: notes.nameUz,
        level: fragranceNotes.level,
        position: fragranceNotes.position,
      })
      .from(fragranceNotes)
      .innerJoin(notes, eq(notes.id, fragranceNotes.noteId))
      .orderBy(fragranceNotes.fragranceId, fragranceNotes.level, fragranceNotes.position);
    const notesOf = new Map<number, { ru: string; uz: string }[]>();
    for (const n of noteRows)
      notesOf.set(n.fragranceId, [...(notesOf.get(n.fragranceId) ?? []), { ru: n.ru, uz: n.uz }]);
    const items = await this.catalog.listItems(rows.map((r) => r.id));
    const bySlug = new Map(items.map((i) => [i.slug, i]));
    const out: Loaded[] = [];
    // also of what has sold out since it was shown: «дешевле» compares with the cards on screen
    const price30 = new Map<number, number>();
    for (const r of rows) {
      const item = bySlug.get(r.slug);
      const price = item?.volumes.find((v) => v.ml === 30)?.effectivePrice ?? item?.from?.price;
      if (price !== undefined) price30.set(r.id, price);
      // available = on hand − reserve in at least one sold volume (ADR 0010, 0043)
      if (!item || item.soldOut) continue;
      const v30 = item.volumes.find((v) => v.ml === 30);
      const ns = notesOf.get(r.id) ?? [];
      out.push({
        item,
        name: r.name,
        brand: r.brand,
        scoring: {
          id: r.id,
          type: r.type,
          season: r.season,
          sillage: r.sillage,
          name: r.name,
          brand: r.brand,
          familyRu: r.familyRu,
          familyUz: r.familyUz,
          notesRu: ns.map((n) => n.ru),
          notesUz: ns.map((n) => n.uz),
          price30: v30 ? v30.effectivePrice : (item.from?.price ?? null),
        },
      });
    }
    return { loaded: out, price30 };
  }

  // ---- limits

  private async usedToday(tx: DbOrTx, customerId: number, now: Date): Promise<number> {
    const dayStart = tashkentDayStart(formatLocalDate(tashkentDay(now)));
    const rows = await tx
      .select({ log: pickerSessions.picks })
      .from(pickerSessions)
      .where(
        and(
          eq(pickerSessions.customerId, customerId),
          sql`${pickerSessions.updatedAt} >= ${dayStart.toISOString()}::timestamptz`,
        ),
      );
    return rows.reduce(
      (n, r) => n + r.log.log.filter((e) => new Date(e.at).getTime() >= dayStart.getTime()).length,
      0,
    );
  }

  /** AI spend of the Tashkent month so far, from the request logs (so a session crossing the 1st is split right). */
  async monthSpend(tx: DbOrTx, now: Date): Promise<{ spent: number; calls: number }> {
    const start = tashkentMonthStart(now).toISOString();
    // the picks' texts and the bot's chat turns share one budget
    const res = await tx.execute<{ spent: string; calls: string }>(sql`
      select coalesce(sum((e->>'cost')::int), 0)::text as spent,
             count(*) filter (where (e->>'ai')::boolean)::text as calls
        from (
          select e from picker_sessions s, jsonb_array_elements(s.picks->'log') e
           where s.updated_at >= ${start}::timestamptz
          union all
          select e || '{"ai": true}'::jsonb from picker_chats c, jsonb_array_elements(c.state->'log') e
           where c.updated_at >= ${start}::timestamptz
        ) x
       where (e->>'at')::timestamptz >= ${start}::timestamptz`);
    const row = res.rows[0];
    return { spent: Number(row?.spent ?? 0), calls: Number(row?.calls ?? 0) };
  }

  private bill: { month: number; at: number; usd: number | null } | null = null;

  /**
   * The provider's bill for the Tashkent month, asked at most every ten minutes. A failure keeps
   * the last figure; null leaves the estimate alone. Never call it inside a transaction.
   */
  async billed(now: Date): Promise<{ usd: number; som: number } | null> {
    const month = tashkentMonthStart(now);
    if (this.bill?.month !== month.getTime() || now.getTime() - this.bill.at >= BILL_FOR_MS) {
      const last = this.bill?.month === month.getTime() ? this.bill.usd : null;
      this.bill = { month: month.getTime(), at: now.getTime(), usd: last };
      try {
        // OpenAI's days are UTC: ask from the UTC midnight of the month's 1st
        const first = formatLocalDate(tashkentDay(month));
        this.bill.usd = await this.edges.pickerAi.costUsd(new Date(`${first}T00:00:00Z`), 5000);
      } catch (error) {
        this.logger.warn(`picker AI costs not read: ${(error as Error).message}`);
      }
    }
    if (this.bill.usd === null) return null;
    const { 'picker.usdRate': rate } = await readSettings(this.db, ['picker.usdRate']);
    return { usd: this.bill.usd, som: Math.round(this.bill.usd * rate) };
  }

  // ---- responses

  private async result(
    row: PickerSessionRow,
    lang: Lang,
    left: { requestsLeftToday: number; maxClarifications: number },
    onlyInStock: boolean,
  ): Promise<PickerResultDto> {
    const ids = row.picks.current.map((p) => p.fragranceId);
    const cards = await this.catalog.listItems(ids);
    const slugOf = new Map<number, string>();
    if (ids.length) {
      const r = await this.db
        .select({ id: fragrances.id, slug: fragrances.slug })
        .from(fragrances)
        .where(inArray(fragrances.id, ids));
      for (const x of r) slugOf.set(x.id, x.slug);
    }
    const bySlug = new Map(cards.map((c) => [c.slug, c]));
    const sameLang = row.lang === lang;
    const picks = row.picks.current.flatMap((p) => {
      const card = bySlug.get(slugOf.get(p.fragranceId) ?? '');
      if (!card || (onlyInStock && card.soldOut)) return [];
      return [{ fragrance: card, why: sameLang ? p.why : null }];
    });
    return {
      id: row.id,
      answers: row.answers,
      picks,
      aiUsed: row.picks.aiUsed && sameLang && picks.some((p) => p.why !== null),
      clarificationsLeft: Math.max(0, left.maxClarifications - row.refinements),
      requestsLeftToday: left.requestsLeftToday,
      fewMatches: row.picks.fewMatches,
      createdAt: row.createdAt.toISOString(),
    };
  }

  // ---- GET /me/picker

  async me(customerId: number): Promise<MyPickerDto> {
    const now = this.edges.clock.now();
    const s = await readSettings(this.db, [
      'picker.enabled',
      'picker.dailyLimit',
      'picker.maxClarifications',
    ]);
    const used = await this.usedToday(this.db, customerId, now);
    const requestsLeftToday = Math.max(0, s['picker.dailyLimit'] - used);
    if (!s['picker.enabled']) return { enabled: false, requestsLeftToday, profile: null };
    const [last] = await this.db
      .select()
      .from(pickerSessions)
      .where(eq(pickerSessions.customerId, customerId))
      .orderBy(desc(pickerSessions.id))
      .limit(1);
    const lang = await this.langOf(this.db, customerId);
    return {
      enabled: true,
      requestsLeftToday,
      profile: last
        ? await this.result(
            last,
            lang,
            { requestsLeftToday, maxClarifications: s['picker.maxClarifications'] },
            true,
          )
        : null,
    };
  }

  private async langOf(tx: DbOrTx, customerId: number): Promise<Lang> {
    const [c] = await tx
      .select({ language: customers.language })
      .from(customers)
      .where(eq(customers.id, customerId));
    return c?.language ?? 'ru';
  }

  // ---- start and refine

  start(customerId: number, body: { answers: PickerAnswers; question?: string | undefined }) {
    return this.run(customerId, {
      kind: 'start',
      answers: body.answers,
      question: body.question ?? null,
    });
  }

  refineSession(
    customerId: number,
    id: number,
    body: { kind: 'fresher' | 'cheaper' | 'more' | 'text'; text?: string | undefined },
  ) {
    return this.run(customerId, {
      kind: 'refine',
      id,
      refinement: body.kind,
      text: body.text ?? null,
    });
  }

  private async run(
    customerId: number,
    req:
      | { kind: 'start'; answers: PickerAnswers; question: string | null }
      | {
          kind: 'refine';
          id: number;
          refinement: 'fresher' | 'cheaper' | 'more' | 'text';
          text: string | null;
        },
  ): Promise<{ ok: true; body: PickerResultDto } | PickerFailure> {
    const now = this.edges.clock.now();
    const ai = this.edges.pickerAi;

    // Candidates are read before the transaction: they use other connections, and a transaction
    // that waits for a second connection of a small pool could starve it. A request that is going
    // to be refused anyway (off, or over the daily limit) does not pay for the read.
    const early = await readSettings(this.db, ['picker.enabled', 'picker.dailyLimit']);
    if (!early['picker.enabled']) return { ok: false, status: 403, code: 'disabled' };
    if ((await this.usedToday(this.db, customerId, now)) >= early['picker.dailyLimit'])
      return { ok: false, status: 429, code: 'daily_limit' };
    const { loaded, price30 } = await this.load();
    const billedSom = (await this.billed(now))?.som ?? 0;

    const step = await this.db.transaction(async (tx) => {
      await tx.execute(lockOf(customerId));
      const s = await readSettings(tx, [
        'picker.enabled',
        'picker.dailyLimit',
        'picker.maxClarifications',
        'picker.monthlyBudget',
        'picker.costPerCallSom',
        'picker.budget.lowMax',
        'picker.budget.midMax',
        'picker.ai.timeoutMs',
      ]);
      if (!s['picker.enabled']) return { ok: false, status: 403, code: 'disabled' } as const;

      let session: PickerSessionRow | undefined;
      if (req.kind === 'refine') {
        [session] = await tx
          .select()
          .from(pickerSessions)
          .where(and(eq(pickerSessions.id, req.id), eq(pickerSessions.customerId, customerId)))
          .for('update');
        if (!session) return { ok: false, status: 404, code: 'not_found' } as const;
        if (req.refinement === 'text' && !req.text)
          return { ok: false, status: 422, code: 'text_required' } as const;
        if (session.refinements >= s['picker.maxClarifications'])
          return { ok: false, status: 409, code: 'clarifications_exhausted' } as const;
      }
      const used = await this.usedToday(tx, customerId, now);
      if (used >= s['picker.dailyLimit'])
        return { ok: false, status: 429, code: 'daily_limit' } as const;

      const lang = await this.langOf(tx, customerId);
      const answers = session ? session.answers : (req as { answers: PickerAnswers }).answers;
      const question = session ? session.question : (req as { question: string | null }).question;
      const prev: PickerState | null = session ? session.picks : null;
      let mods: PickerMods = prev
        ? req.kind === 'refine'
          ? refine(prev.mods, req.refinement, req.text ?? undefined)
          : prev.mods
        : NO_MODS;
      if (prev && req.kind === 'refine' && req.refinement === 'cheaper') {
        const prices = prev.current.flatMap((p) => price30.get(p.fragranceId) ?? []);
        if (prices.length) mods = { ...mods, below: Math.min(...prices) };
      }

      const picked = pickFragrances(
        loaded.map((l) => l.scoring),
        {
          answers,
          mods,
          question,
          shown: prev?.shown ?? [],
          seed: customerId,
          budget: { lowMax: s['picker.budget.lowMax'], midMax: s['picker.budget.midMax'] },
        },
      );
      // nothing new to show: the cards stay, and neither a refinement nor a request is spent
      if (session && picked.ids.length === 0)
        return { ok: false, status: 409, code: 'no_more' } as const;
      const byId = new Map(loaded.map((l) => [l.scoring.id, l]));

      // the AI part: configured, something to write about, and the month's budget not spent
      const month = await this.monthSpend(tx, now);
      const callAi =
        ai.configured &&
        picked.ids.length > 0 &&
        // the bill lags by hours, so the estimate still counts
        Math.max(month.spent, billedSom) < s['picker.monthlyBudget'];
      const cost = callAi ? s['picker.costPerCallSom'] : 0;
      const state: PickerState = {
        current: picked.ids.map((fragranceId) => ({ fragranceId, why: null })),
        shown: [...(prev?.shown ?? []), ...picked.ids],
        mods,
        aiUsed: false,
        fewMatches: picked.fewMatches,
        log: [...(prev?.log ?? []), { at: now.toISOString(), ai: callAi, cost }],
      };
      let row: PickerSessionRow | undefined;
      if (session) {
        [row] = await tx
          .update(pickerSessions)
          .set({
            picks: state,
            refinements: session.refinements + 1,
            aiCalls: session.aiCalls + (callAi ? 1 : 0),
            aiCostSom: session.aiCostSom + cost,
            lang,
            updatedAt: now,
          })
          .where(eq(pickerSessions.id, session.id))
          .returning();
      } else {
        [row] = await tx
          .insert(pickerSessions)
          .values({
            customerId,
            answers,
            question,
            picks: state,
            aiCalls: callAi ? 1 : 0,
            aiCostSom: cost,
            refinements: 0,
            lang,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
      }
      return {
        ok: true,
        row: row as PickerSessionRow,
        lang,
        s,
        callAi,
        byId,
        mods,
        question,
        answers,
        used: used + 1,
      } as const;
    });
    if (!step.ok) return step;

    let row = step.row;
    if (step.callAi) row = await this.writeWhy(row, step);
    const body = await this.result(
      row,
      step.lang,
      {
        requestsLeftToday: Math.max(0, step.s['picker.dailyLimit'] - step.used),
        maxClarifications: step.s['picker.maxClarifications'],
      },
      false,
    );
    return { ok: true, body };
  }

  /**
   * Asks the AI for the texts and keeps those that pass `sanitizeWhy`. Any failure, timeout or
   * rejected text only leaves `why: null`; the picks are already saved and are returned either way.
   */
  private async writeWhy(
    row: PickerSessionRow,
    step: {
      lang: Lang;
      s: { 'picker.ai.timeoutMs': number };
      byId: Map<number, Loaded>;
      mods: PickerMods;
      question: string | null;
      answers: PickerAnswers;
    },
  ): Promise<PickerSessionRow> {
    const ids = row.picks.current.map((p) => p.fragranceId);
    const lang = step.lang;
    const candidates: PickerAiCandidate[] = ids.flatMap((id) => {
      const l = step.byId.get(id);
      if (!l) return [];
      const sc = l.scoring;
      return [
        {
          id,
          brand: l.brand,
          name: l.name,
          family: lang === 'ru' ? sc.familyRu : sc.familyUz,
          notes: (lang === 'ru' ? sc.notesRu : sc.notesUz).slice(0, 8),
          season: SEASON_WORDS[sc.season][lang],
        },
      ];
    });
    const free = [step.question, step.mods.text].filter((t): t is string => !!t).join(' ');
    const timeoutMs = step.s['picker.ai.timeoutMs'];
    let raw: unknown;
    let timer: NodeJS.Timeout | undefined;
    try {
      raw = await Promise.race([
        this.edges.pickerAi.write(
          {
            lang,
            answers: step.answers,
            freeText: free ? redactFreeText(free) || null : null,
            candidates,
          },
          timeoutMs,
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('picker AI timed out')), timeoutMs);
        }),
      ]);
    } catch (error) {
      // no personal data in it: a status, a timeout or a cut-off answer
      this.logger.warn(`picker AI gave no text: ${(error as Error).message}`);
      return row;
    } finally {
      if (timer) clearTimeout(timer);
    }
    const texts = sanitizeWhy(raw, ids, lang);
    if (texts.size === 0) return row;
    const state: PickerState = {
      ...row.picks,
      aiUsed: true,
      current: row.picks.current.map((p) => ({ ...p, why: texts.get(p.fragranceId) ?? null })),
    };
    // only if no later request changed the row meanwhile
    const [updated] = await this.db
      .update(pickerSessions)
      .set({ picks: state })
      .where(and(eq(pickerSessions.id, row.id), eq(pickerSessions.updatedAt, row.updatedAt)))
      .returning();
    return updated ?? { ...row, picks: state };
  }
}
