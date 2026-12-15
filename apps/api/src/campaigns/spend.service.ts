import type {
  Campaign,
  CampaignBody,
  Expense,
  ExpenseBody,
  ExpensesQuery,
  GiftBody,
} from '@lummi/contracts';
import { asDiscoveryVialMl } from '@lummi/contracts/constants';
import {
  and,
  campaignLinks,
  eq,
  fragrances,
  gte,
  inArray,
  isNull,
  lte,
  marketingCampaigns,
  marketingExpenses,
  promoCodes,
  sql,
  type Db,
  type DbOrTx,
  type StaffRow,
} from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { readLiquidStock } from '../catalog/catalog.service';
import { readCostSettings } from '../cost/cost-settings';
import { bottleCost, setCost } from '../cost/unit-cost';
import { listBoxSets, loadDiscovery } from '../sets/sets';
import { DB } from '../tokens';
import { applyStock, linksOf, lockStock, type FillLine } from '../warehouse/stock-changes';
import { EDGES } from '../tokens';
import type { Edges } from '../edges';

export type Failure = {
  ok: false;
  reason: 'not_found' | 'invalid' | 'no_cost' | 'stock_short' | 'link_taken' | 'promo_taken';
  fields?: string[];
};
export type Result<T> = { ok: true; value: T } | Failure;
const fail = (reason: Failure['reason'], fields?: string[]): Failure => ({
  ok: false,
  reason,
  ...(fields ? { fields } : {}),
});

/**
 * The owner's marketing campaigns and expenses (TZ Etap 2 §2.13 п. 1–2, ADR 0059). Owner only,
 * every change audited. A gift to a blogger takes the bottles (or set boxes) out of the stock and books their
 * cost as an expense; deleting that expense is refused (the stock already left).
 */
@Injectable()
export class SpendService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async dtos(tx: DbOrTx, ids?: number[]): Promise<Campaign[]> {
    const rows = await tx
      .select({
        c: marketingCampaigns,
        promoCode: promoCodes.code,
        spent: sql<number>`coalesce((select sum(amount) from marketing_expenses e where e.campaign_id = ${marketingCampaigns.id}), 0)::int`,
        origin: sql<'broadcast' | 'holiday' | null>`case
          when exists (select 1 from broadcasts b where b.campaign_id = ${marketingCampaigns.id}) then 'broadcast'
          when exists (select 1 from holiday_campaigns h where h.campaign_id = ${marketingCampaigns.id}) then 'holiday'
          end`,
      })
      .from(marketingCampaigns)
      .leftJoin(promoCodes, eq(promoCodes.id, marketingCampaigns.promoCodeId))
      .where(ids ? inArray(marketingCampaigns.id, ids) : undefined)
      .orderBy(sql`${marketingCampaigns.id} desc`);
    const links = rows.length
      ? await tx
          .select({
            id: campaignLinks.id,
            code: campaignLinks.code,
            campaignId: campaignLinks.campaignId,
          })
          .from(campaignLinks)
          .where(
            inArray(
              campaignLinks.campaignId,
              rows.map((r) => r.c.id),
            ),
          )
      : [];
    return rows.map(({ c, promoCode, spent, origin }) => ({
      id: c.id,
      name: c.name,
      channel: c.channel,
      startsOn: c.startsOn,
      endsOn: c.endsOn,
      plannedBudget: c.plannedBudget,
      comment: c.comment,
      promoCodeId: c.promoCodeId,
      promoCode,
      links: links.filter((l) => l.campaignId === c.id).map(({ id, code }) => ({ id, code })),
      archived: c.archivedAt !== null,
      origin,
      spent,
    }));
  }

  list(): Promise<Campaign[]> {
    return this.dtos(this.db);
  }

  async create(actor: StaffRow, body: CampaignBody): Promise<Result<Campaign>> {
    if (body.startsOn && body.endsOn && body.endsOn < body.startsOn)
      return fail('invalid', ['endsOn']);
    return this.db.transaction(async (tx) => {
      const taken = await this.takenBy(tx, body, null);
      if (taken) return taken;
      const [row] = await tx.insert(marketingCampaigns).values(this.columns(body)).returning();
      await this.setLinks(tx, row!.id, body.linkIds);
      await this.audit.record(tx, {
        actor: { type: 'staff', id: actor.id },
        action: 'marketing.campaign_created',
        targetType: 'marketing_campaign',
        targetId: row!.id,
        payload: { name: body.name, channel: body.channel, plannedBudget: body.plannedBudget },
      });
      return { ok: true, value: (await this.dtos(tx, [row!.id]))[0]! } as const;
    });
  }

  async update(actor: StaffRow, id: number, body: CampaignBody): Promise<Result<Campaign>> {
    if (body.startsOn && body.endsOn && body.endsOn < body.startsOn)
      return fail('invalid', ['endsOn']);
    return this.db.transaction(async (tx) => {
      const [old] = await tx
        .select()
        .from(marketingCampaigns)
        .where(eq(marketingCampaigns.id, id))
        .for('update');
      if (!old) return fail('not_found');
      const taken = await this.takenBy(tx, body, id);
      if (taken) return taken;
      await tx
        .update(marketingCampaigns)
        .set({ ...this.columns(body), updatedAt: this.edges.clock.now() })
        .where(eq(marketingCampaigns.id, id));
      await this.setLinks(tx, id, body.linkIds);
      await this.audit.record(tx, {
        actor: { type: 'staff', id: actor.id },
        action: 'marketing.campaign_updated',
        targetType: 'marketing_campaign',
        targetId: id,
        payload: {
          name: body.name,
          plannedBudget: [old.plannedBudget, body.plannedBudget],
          archived: body.archived,
        },
      });
      return { ok: true, value: (await this.dtos(tx, [id]))[0]! } as const;
    });
  }

  private columns(b: CampaignBody) {
    return {
      name: b.name,
      channel: b.channel,
      startsOn: b.startsOn,
      endsOn: b.endsOn,
      plannedBudget: b.plannedBudget,
      comment: b.comment,
      promoCodeId: b.promoCodeId,
      archivedAt: b.archived ? this.edges.clock.now() : null,
    };
  }

  /** A promo code or a link another campaign has is refused: one source, one campaign. */
  private async takenBy(tx: DbOrTx, b: CampaignBody, self: number | null): Promise<Failure | null> {
    if (b.promoCodeId !== null) {
      const [other] = await tx
        .select({ id: marketingCampaigns.id })
        .from(marketingCampaigns)
        .where(eq(marketingCampaigns.promoCodeId, b.promoCodeId));
      if (other && other.id !== self) return fail('promo_taken', ['promoCodeId']);
      const [code] = await tx
        .select({ id: promoCodes.id })
        .from(promoCodes)
        .where(eq(promoCodes.id, b.promoCodeId));
      if (!code) return fail('invalid', ['promoCodeId']);
    }
    if (b.linkIds.length > 0) {
      const rows = await tx
        .select({ id: campaignLinks.id, campaignId: campaignLinks.campaignId })
        .from(campaignLinks)
        .where(inArray(campaignLinks.id, b.linkIds));
      if (rows.length !== new Set(b.linkIds).size) return fail('invalid', ['linkIds']);
      if (rows.some((r) => r.campaignId !== null && r.campaignId !== self))
        return fail('link_taken', ['linkIds']);
    }
    return null;
  }

  private async setLinks(tx: DbOrTx, id: number, linkIds: number[]) {
    await tx
      .update(campaignLinks)
      .set({ campaignId: null })
      .where(eq(campaignLinks.campaignId, id));
    if (linkIds.length > 0)
      await tx
        .update(campaignLinks)
        .set({ campaignId: id })
        .where(inArray(campaignLinks.id, linkIds));
  }

  async expenses(q: ExpensesQuery): Promise<{ items: Expense[]; total: number }> {
    const where = and(
      q.from ? gte(marketingExpenses.spentOn, q.from) : undefined,
      q.to ? lte(marketingExpenses.spentOn, q.to) : undefined,
      q.campaign === 'none'
        ? isNull(marketingExpenses.campaignId)
        : q.campaign !== undefined
          ? eq(marketingExpenses.campaignId, q.campaign)
          : undefined,
    );
    const rows = await this.db
      .select({ e: marketingExpenses, campaignName: marketingCampaigns.name })
      .from(marketingExpenses)
      .leftJoin(marketingCampaigns, eq(marketingCampaigns.id, marketingExpenses.campaignId))
      .where(where)
      .orderBy(sql`${marketingExpenses.spentOn} desc, ${marketingExpenses.id} desc`);
    const items = rows.map(({ e, campaignName }) => this.expenseDto(e, campaignName));
    return { items, total: items.reduce((s, e) => s + e.amount, 0) };
  }

  private expenseDto(
    e: typeof marketingExpenses.$inferSelect,
    campaignName: string | null,
  ): Expense {
    return {
      id: e.id,
      spentOn: e.spentOn,
      amount: e.amount,
      campaignId: e.campaignId,
      campaignName,
      type: e.type,
      comment: e.comment,
      gift: e.gift,
      createdAt: e.createdAt.toISOString(),
    };
  }

  private async campaignName(tx: DbOrTx, id: number | null): Promise<string | null | undefined> {
    if (id === null) return null;
    const [c] = await tx
      .select({ name: marketingCampaigns.name })
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, id));
    return c?.name;
  }

  async createExpense(actor: StaffRow, body: ExpenseBody): Promise<Result<Expense>> {
    // a gift is made through `gift`, which takes the bottles out of the stock
    if (body.type === 'blogger_gift') return fail('invalid', ['type']);
    return this.db.transaction(async (tx) => {
      const name = await this.campaignName(tx, body.campaignId);
      if (name === undefined) return fail('not_found', ['campaignId']);
      const [row] = await tx
        .insert(marketingExpenses)
        .values({ ...body, createdBy: actor.id, createdAt: this.edges.clock.now() })
        .returning();
      await this.audit.record(tx, {
        actor: { type: 'staff', id: actor.id },
        action: 'marketing.expense_created',
        targetType: 'marketing_expense',
        targetId: row!.id,
        payload: { amount: body.amount, type: body.type, campaign: name },
      });
      return { ok: true, value: this.expenseDto(row!, name) } as const;
    });
  }

  async deleteExpense(actor: StaffRow, id: number): Promise<Result<null>> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(marketingExpenses)
        .where(eq(marketingExpenses.id, id))
        .for('update');
      if (!row) return fail('not_found');
      // the stock of a gift already left: it is not undone by deleting its line
      if (row.type === 'blogger_gift') return fail('invalid', ['type']);
      await tx.delete(marketingExpenses).where(eq(marketingExpenses.id, id));
      await this.audit.record(tx, {
        actor: { type: 'staff', id: actor.id },
        action: 'marketing.expense_deleted',
        targetType: 'marketing_expense',
        targetId: id,
        payload: { amount: row.amount, type: row.type, spentOn: row.spentOn },
      });
      return { ok: true, value: null } as const;
    });
  }

  /** «Подарок блогеру» (§2.13 п. 2): the bottles leave the stock, their cost is the expense. */
  async gift(actor: StaffRow, body: GiftBody): Promise<Result<Expense>> {
    const now = this.edges.clock.now();
    return this.db.transaction(async (tx) => {
      const name = await this.campaignName(tx, body.campaignId);
      if (name === undefined) return fail('not_found', ['campaignId']);
      const bottles = body.items.flatMap((i) => ('setKey' in i ? [] : [i]));
      const boxes = new Map<string, number>();
      for (const i of body.items)
        if ('setKey' in i) boxes.set(i.setKey, (boxes.get(i.setKey) ?? 0) + i.qty);
      // only a set with boxes of its own can be given: not a constructor, not a full-volume one
      const boxSets = boxes.size ? await listBoxSets(tx) : [];
      const setRows = new Map(boxSets.map((r) => [r.key, r]));
      if ([...boxes.keys()].some((k) => !setRows.has(k))) return fail('not_found', ['items']);
      const ids = [...new Set(bottles.map((i) => i.fragranceId))].sort((a, b) => a - b);
      const frs = ids.length
        ? await tx.select().from(fragrances).where(inArray(fragrances.id, ids))
        : [];
      if (frs.length !== ids.length) return fail('not_found', ['items']);
      const byId = new Map(frs.map((f) => [f.id, f]));
      const settings = await readCostSettings(tx);
      let amount = 0;
      const lines: { name: string; ml: number; qty: number }[] = [];
      for (const i of bottles) {
        const f = byId.get(i.fragranceId)!;
        if (f.oilPrice === null) return fail('no_cost', ['items']);
        amount += bottleCost(f.oilPrice, i.ml, settings, f.densityMgPerMl).total * i.qty;
        lines.push({ name: f.name, ml: i.ml, qty: i.qty });
      }
      const fills: FillLine[] = bottles.map((i) => ({
        fragranceId: i.fragranceId,
        ml: i.ml,
        qty: i.qty,
        boxed: true,
      }));
      const setKeys = [...boxes.keys()].sort();
      const locked = await lockStock(tx, { fragranceIds: ids, setKeys, links: linksOf(fills) });
      for (const key of setKeys) {
        const set = await loadDiscovery(tx, key);
        const qty = boxes.get(key)!;
        // its own boxes, less the ones customers' orders hold
        if (qty > set.available) return fail('stock_short', ['items']);
        const oil = await tx
          .select({ price: fragrances.oilPrice, density: fragrances.densityMgPerMl })
          .from(fragrances)
          .where(
            inArray(
              fragrances.id,
              set.composition.map((f) => f.id),
            ),
          );
        const prices = oil.flatMap((o) => (o.price === null ? [] : [o.price]));
        if (prices.length !== set.composition.length) return fail('no_cost', ['items']);
        const ml = asDiscoveryVialMl(set.row.vialMl);
        amount +=
          setCost(
            prices,
            ml,
            settings,
            oil.map((o) => o.density),
          ).total * qty;
        lines.push({ name: setRows.get(key)!.nameRu, ml, qty });
      }
      // like an Uzum sale: the liquid reserved for customers' orders is not ours to give away
      const stock = await readLiquidStock(tx, ids);
      for (const id of ids) {
        const need = bottles
          .filter((i) => i.fragranceId === id)
          .reduce((mg, i) => mg + stock.fill(id, i.ml) * i.qty, 0);
        if (need > stock.free(id)) return fail('stock_short', ['items']);
      }
      await applyStock(tx, locked, {
        fills,
        sets: setKeys.map((key) => ({ key, change: -boxes.get(key)! })),
        sign: -1,
        move: {
          kind: 'correction',
          actor: { type: 'staff', id: actor.id },
          reason: 'blogger_gift',
          details: { source: 'blogger_gift' },
        },
        now,
      });
      const [row] = await tx
        .insert(marketingExpenses)
        .values({
          spentOn: body.spentOn,
          amount: Math.max(1, Math.round(amount)),
          campaignId: body.campaignId,
          type: 'blogger_gift',
          comment: body.comment,
          gift: lines,
          createdBy: actor.id,
          createdAt: now,
        })
        .returning();
      await this.audit.record(tx, {
        actor: { type: 'staff', id: actor.id },
        action: 'marketing.gift_given',
        targetType: 'marketing_expense',
        targetId: row!.id,
        payload: { amount: row!.amount, lines, campaign: name },
      });
      return { ok: true, value: this.expenseDto(row!, name) } as const;
    });
  }
}
