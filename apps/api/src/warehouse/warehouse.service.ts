import {
  round3,
  WAREHOUSE_HISTORY_LIMIT,
  type ConcentrateCountBody,
  type OilCountBody,
  type MixingBody,
  type MixingResult,
  type OilReceipt,
  type OilReceiptCorrection,
  type OilReceiptInput,
  type OilReceiptDraftsBody,
  type SetAssemblyResult,
  type StockMove,
  type WarehouseFragrance,
} from '@lummi/contracts';
import { formatLocalDate, tashkentDay } from '@lummi/contracts';
import {
  FIVE_ML_SET_KEY,
  MAIN_SET_KEY,
  isSetComplete,
  type ConsumableUnit,
} from '@lummi/contracts/constants';
import {
  and,
  asc,
  consumables,
  desc,
  discoverySet,
  eq,
  fragrances,
  inArray,
  oilReceipts,
  orders,
  sql,
  staff,
  stockMoves,
  volumes,
  type Db,
  type DbOrTx,
  type OilReceiptRow,
  type StaffRow,
} from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { readLiquidStock } from '../catalog/catalog.service';
import { readCostSettings } from '../cost/cost-settings';
import {
  concentrateColumns,
  DEFAULT_DENSITY_MG_PER_ML,
  mlMatchesMg,
  ulFromMg,
} from '../cost/grams';
import type { Edges } from '../edges';
import { DB, EDGES } from '../tokens';
import { isOwner } from '../staff/staff.guard';
import { retryOrTryAgain } from '../util/transient';
import { fragranceStock, readStockContext } from './fragrance-stock';
import { gramsFromMg, mgFromGrams, mgFromMl, mixingNeeds, mlFromMg, oilReceiptCost } from './oil';
import { applyStock, linkOf, lockFragrances, lockStock } from './stock-changes';
import { recordStockMove } from './stock-moves';
import { findDiscoverySet, readComposition, isFullVolumeSet } from '../sets/sets';

export type WarehouseFailure =
  | { ok: false; reason: 'not_found' | 'voided' | 'draft' | 'not_draft' | 'try_again' }
  | { ok: false; reason: 'invalid'; fields: string[] }
  /** The oil balance holds less than the operation takes. */
  | { ok: false; reason: 'oil_short'; neededMg: number; balanceMg: number }
  /** A mixing needs more ethanol than there is (ml). */
  | { ok: false; reason: 'ethanol_short'; neededGrams: number; balanceGrams: number }
  /** A set assembly needs more of a fragrance's free concentrate than there is (µl). */
  | {
      ok: false;
      reason: 'concentrate_short';
      neededMl: number;
      balanceMl: number;
      fragrance: string;
    }
  /** A count compared against one that moved meanwhile (the ml the editor shows, ADR 0046). */
  | { ok: false; reason: 'changed'; currentMl: number; currentMg?: number }
  /** An oil count compared against a balance that moved meanwhile (mg). */
  | { ok: false; reason: 'oil_changed'; currentMg: number };
export type WarehouseOutcome<T> = { ok: true; value: T } | WarehouseFailure;

const notFound = { ok: false, reason: 'not_found' } as const;
const short = (neededMg: number, balanceMg: number) =>
  ({ ok: false, reason: 'oil_short', neededMg, balanceMg }) as const;

/** A deadlock or serialization failure is run once more, then answered as `try_again`. */
const transient = <T>(run: () => Promise<WarehouseOutcome<T>>): Promise<WarehouseOutcome<T>> =>
  retryOrTryAgain<WarehouseOutcome<T>>(run, { ok: false, reason: 'try_again' });

function oilReceiptOut(r: OilReceiptRow): OilReceipt {
  return {
    id: r.id,
    fragranceId: r.fragranceId,
    supplier: r.supplier,
    invoice: r.invoice,
    receivedOn: r.receivedOn,
    grams: gramsFromMg(r.oilMg),
    pricePerGram: r.pricePerGram,
    discountPercent: r.discountPercent,
    importPercent: r.importPercent,
    ...oilReceiptCost(r),
    draft: r.draft,
    voided: r.voidedAt !== null,
    voidReason: r.voidReason,
    createdAt: r.createdAt.toISOString(),
  };
}

/** The oil receipt's columns from the form; grams are kept in milligrams. */
const oilReceiptColumns = (input: OilReceiptInput) => ({
  supplier: input.supplier,
  invoice: input.invoice,
  receivedOn: input.receivedOn,
  oilMg: mgFromGrams(input.grams),
  pricePerGram: input.pricePerGram,
  discountPercent: input.discountPercent,
  importPercent: input.importPercent,
});

/**
 * The raw-material warehouse (#76, ADR 0041): the oil balance of each fragrance beside its bottles
 * on hand. An oil receipt, its correction or void, and a bottling each lock the fragrance row first
 * (`FOR NO KEY UPDATE`, then its volumes in ascending id, the order checkout and the fragrance form
 * use), check the balance under the lock, write, and leave a stock move and an audit entry in the
 * same transaction.
 */
@Injectable()
export class WarehouseService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(EDGES) private readonly edges: Edges,
  ) {}

  /**
   * The fragrance's warehouse page. Oil receipts, their defaults, values, and the invoices and
   * suppliers in the history are the owner's only.
   */
  async get(
    id: number,
    viewer: StaffRow,
    db: DbOrTx = this.db,
  ): Promise<WarehouseFragrance | null> {
    const owner = isOwner(viewer);
    const read = async (tx: DbOrTx) => {
      const [f] = await tx.select().from(fragrances).where(eq(fragrances.id, id));
      if (!f) return null;
      const ctx = await readStockContext(tx, owner);
      const l = ctx.costs.liquid;
      const vols = await tx
        .select({ ml: volumes.ml })
        .from(volumes)
        .where(eq(volumes.fragranceId, id))
        .orderBy(asc(volumes.ml));
      const reserved = (await readLiquidStock(tx, [id])).of(id).reservedMg;
      const all = await tx
        .select()
        .from(oilReceipts)
        .where(eq(oilReceipts.fragranceId, id))
        .orderBy(desc(oilReceipts.id));
      const standing = all.filter((r) => r.voidedAt === null && !r.draft);
      const drafts = owner ? all.filter((r) => r.draft).length : 0;
      const [ethanol] = await tx
        .select({ id: consumables.id, onHand: consumables.onHand })
        .from(consumables)
        .where(and(eq(consumables.use, 'ethanol'), eq(consumables.archived, false)));
      return {
        fragranceId: f.id,
        name: f.name,
        hidden: f.hidden,
        stock: fragranceStock(
          f,
          reserved,
          vols.filter((v) => v.ml !== 5).map((v) => v.ml),
          standing,
          ctx,
          drafts,
        ),
        lowConcentrateMl: ctx.lowConcentrateMl,
        lowOilGrams: ctx.lowOilGrams,
        concentrateGramsPerMl: f.densityMgPerMl / 1000,
        ethanolGramsPerOilGram: l.oilPercent > 0 ? l.ethanolPercent / l.oilPercent : 0,
        fills: vols.map((v) => ({
          ml: v.ml,
          // a bottle of N ml holds N × (1 + loss) ml of perfume, whatever its density (ADR 0046)
          fillMl: round3(v.ml * (1 + l.fillingLossPercent / 100)),
        })),
        ethanol: ethanol ? { id: ethanol.id, onHandGrams: ethanol.onHand } : null,
        oilReceipts: owner ? all.map(oilReceiptOut) : null,
        oilReceiptDefaults: owner
          ? {
              supplier: f.oilSupplier,
              pricePerGram: f.oilPrice,
              discountPercent: l.oilDiscountPercent,
              importPercent: l.oilImportPercent,
            }
          : null,
        history: await stockHistory(tx, { fragranceId: id }, owner, WAREHOUSE_HISTORY_LIMIT),
      };
    };
    return db === this.db
      ? this.db.transaction(read, { isolationLevel: 'repeatable read' })
      : read(db);
  }

  /** An oil receipt: its grams join the oil balance. */
  async receiveOil(
    actor: StaffRow,
    fragranceId: number,
    input: OilReceiptInput,
  ): Promise<WarehouseOutcome<OilReceipt>> {
    return transient(() =>
      this.db.transaction(async (tx) => {
        const f = await lockFragrance(tx, fragranceId);
        if (!f) return notFound;
        const [r] = await tx
          .insert(oilReceipts)
          .values({ fragranceId, ...oilReceiptColumns(input) })
          .returning();
        await this.received(tx, actor, f, r!, false);
        return { ok: true, value: oilReceiptOut(r!) } as const;
      }),
    );
  }

  /**
   * An oil receipt's oil joins the balance (the fragrance row is locked): the stock move and the
   * audit entry, the same for a new oil receipt and a confirmed draft.
   */
  private async received(
    tx: DbOrTx,
    actor: StaffRow,
    f: { id: number; name: string; oilMg: number },
    r: OilReceiptRow,
    fromDraft: boolean,
  ) {
    await tx
      .update(fragrances)
      .set({ oilMg: f.oilMg + r.oilMg })
      .where(eq(fragrances.id, f.id));
    const actorRef = { type: 'staff' as const, id: actor.id };
    await recordStockMove(tx, {
      fragranceId: f.id,
      kind: 'oil_receipt',
      actor: actorRef,
      oilMg: r.oilMg,
      oilReceiptId: r.id,
      details: { invoice: r.invoice, supplier: r.supplier },
    });
    await this.audit.record(tx, {
      actor: actorRef,
      action: 'warehouse.oil_received',
      targetType: 'oil_receipt',
      targetId: r.id,
      payload: {
        fragrance: f.name,
        supplier: r.supplier,
        invoice: r.invoice,
        receivedOn: r.receivedOn,
        grams: gramsFromMg(r.oilMg),
        pricePerGram: r.pricePerGram,
        discountPercent: r.discountPercent,
        importPercent: r.importPercent,
        ...(fromDraft ? { fromDraft: true } : {}),
      },
    });
  }

  /**
   * «Buy this» on the purchase plan (#78): a draft oil receipt per fragrance, the planned grams at its
   * oil price with the settings' discount and import, dated today, supplier from the fragrance.
   * Drafts hold no oil. Refused (422) for a fragrance that is gone or has no oil price.
   */
  async draftOilReceipts(
    actor: StaffRow,
    body: OilReceiptDraftsBody,
  ): Promise<WarehouseOutcome<{ created: number }>> {
    return transient(() =>
      this.db.transaction(async (tx) => {
        const rows = await tx
          .select({
            id: fragrances.id,
            name: fragrances.name,
            oilPrice: fragrances.oilPrice,
            oilSupplier: fragrances.oilSupplier,
          })
          .from(fragrances)
          .where(
            inArray(
              fragrances.id,
              body.lines.map((l) => l.fragranceId),
            ),
          );
        const byId = new Map(rows.map((r) => [r.id, r]));
        const fields = body.lines.flatMap((l, i) =>
          byId.get(l.fragranceId)?.oilPrice != null ? [] : [`lines.${i}.fragranceId`],
        );
        if (fields.length) return { ok: false, reason: 'invalid', fields } as const;
        const { liquid } = await readCostSettings(tx);
        const today = formatLocalDate(tashkentDay(this.edges.clock.now()));
        // ascending fragrance id, the order every fragrance lock is taken in (the key checks)
        const lines = [...body.lines].sort((a, b) => a.fragranceId - b.fragranceId);
        await tx.insert(oilReceipts).values(
          lines.map((l) => {
            const f = byId.get(l.fragranceId)!;
            return {
              fragranceId: f.id,
              draft: true,
              supplier: f.oilSupplier ?? '',
              invoice: '',
              receivedOn: today,
              oilMg: mgFromGrams(l.grams),
              pricePerGram: f.oilPrice!,
              discountPercent: liquid.oilDiscountPercent,
              importPercent: liquid.oilImportPercent,
            };
          }),
        );
        await this.audit.record(tx, {
          actor: { type: 'staff', id: actor.id },
          action: 'warehouse.oil_receipt_drafts_created',
          targetType: 'warehouse',
          payload: {
            count: body.lines.length,
            grams: gramsFromMg(body.lines.reduce((a, l) => a + mgFromGrams(l.grams), 0)),
            fragrances: body.lines.map((l) => byId.get(l.fragranceId)!.name),
          },
        });
        return { ok: true, value: { created: body.lines.length } } as const;
      }),
    );
  }

  /** A draft confirmed as the invoice reads: it becomes an oil receipt, its grams join the balance. */
  async confirmOilReceipt(
    actor: StaffRow,
    oilReceiptId: number,
    input: OilReceiptInput,
  ): Promise<WarehouseOutcome<OilReceipt>> {
    return transient(() =>
      this.db.transaction(async (tx) => {
        const locked = await lockOilReceipt(tx, oilReceiptId);
        if (!locked) return notFound;
        if (!locked.oilReceipt.draft) return { ok: false, reason: 'not_draft' } as const;
        const [r] = await tx
          .update(oilReceipts)
          .set({ ...oilReceiptColumns(input), draft: false, updatedAt: this.edges.clock.now() })
          .where(eq(oilReceipts.id, oilReceiptId))
          .returning();
        await this.received(tx, actor, locked.fragrance, r!, true);
        return { ok: true, value: oilReceiptOut(r!) } as const;
      }),
    );
  }

  /** A draft dropped: it never held oil, so nothing else moves. */
  async discardOilReceipt(
    actor: StaffRow,
    oilReceiptId: number,
  ): Promise<WarehouseOutcome<{ discarded: true }>> {
    return transient(() =>
      this.db.transaction(async (tx) => {
        const locked = await lockOilReceipt(tx, oilReceiptId);
        if (!locked) return notFound;
        const { oilReceipt: r, fragrance: f } = locked;
        if (!r.draft) return { ok: false, reason: 'not_draft' } as const;
        await tx
          .delete(oilReceipts)
          .where(and(eq(oilReceipts.id, oilReceiptId), eq(oilReceipts.draft, true)));
        await this.audit.record(tx, {
          actor: { type: 'staff', id: actor.id },
          action: 'warehouse.oil_receipt_draft_discarded',
          targetType: 'oil_receipt',
          targetId: oilReceiptId,
          payload: { fragrance: f.name, grams: gramsFromMg(r.oilMg) },
        });
        return { ok: true, value: { discarded: true as const } } as const;
      }),
    );
  }

  /**
   * An oil receipt rewritten with a reason: the balance moves by the change in grams. Refused while
   * the balance holds less than a smaller oil receipt would take back (the oil went into bottles).
   */
  async correctOilReceipt(
    actor: StaffRow,
    oilReceiptId: number,
    input: OilReceiptCorrection,
  ): Promise<WarehouseOutcome<OilReceipt>> {
    return transient(() =>
      this.db.transaction(async (tx) => {
        const locked = await lockOilReceipt(tx, oilReceiptId);
        if (!locked) return notFound;
        const { oilReceipt: old, fragrance: f } = locked;
        if (old.draft) return { ok: false, reason: 'draft' } as const;
        if (old.voidedAt) return { ok: false, reason: 'voided' } as const;
        const { reason, ...rest } = input;
        const cols = oilReceiptColumns(rest);
        const change = cols.oilMg - old.oilMg;
        if (f.oilMg + change < 0) return short(-change, f.oilMg);
        const [r] = await tx
          .update(oilReceipts)
          .set({ ...cols, updatedAt: this.edges.clock.now() })
          .where(eq(oilReceipts.id, oilReceiptId))
          .returning();
        if (change !== 0)
          await tx
            .update(fragrances)
            .set({ oilMg: f.oilMg + change })
            .where(eq(fragrances.id, f.id));
        const actorRef = { type: 'staff' as const, id: actor.id };
        await recordStockMove(tx, {
          fragranceId: f.id,
          kind: 'oil_receipt_corrected',
          actor: actorRef,
          oilMg: change,
          oilReceiptId,
          reason,
          details: { invoice: cols.invoice, supplier: cols.supplier },
        });
        const before = oilReceiptOut(old);
        const diff: Record<string, [unknown, unknown]> = {};
        for (const k of [
          'supplier',
          'invoice',
          'receivedOn',
          'grams',
          'pricePerGram',
          'discountPercent',
          'importPercent',
        ] as const) {
          if (before[k] !== rest[k]) diff[k] = [before[k], rest[k]];
        }
        await this.audit.record(tx, {
          actor: actorRef,
          action: 'warehouse.oil_receipt_corrected',
          targetType: 'oil_receipt',
          targetId: oilReceiptId,
          payload: { fragrance: f.name, invoice: cols.invoice, reason, ...diff },
        });
        return { ok: true, value: oilReceiptOut(r!) } as const;
      }),
    );
  }

  /** An oil receipt voided with a reason: its grams leave the balance, if they are still there. */
  async voidOilReceipt(
    actor: StaffRow,
    oilReceiptId: number,
    reason: string,
  ): Promise<WarehouseOutcome<OilReceipt>> {
    return transient(() =>
      this.db.transaction(async (tx) => {
        const locked = await lockOilReceipt(tx, oilReceiptId);
        if (!locked) return notFound;
        const { oilReceipt: old, fragrance: f } = locked;
        if (old.draft) return { ok: false, reason: 'draft' } as const;
        if (old.voidedAt) return { ok: false, reason: 'voided' } as const;
        if (f.oilMg < old.oilMg) return short(old.oilMg, f.oilMg);
        const now = this.edges.clock.now();
        const [r] = await tx
          .update(oilReceipts)
          .set({ voidedAt: now, voidReason: reason, updatedAt: now })
          .where(eq(oilReceipts.id, oilReceiptId))
          .returning();
        await tx
          .update(fragrances)
          .set({ oilMg: f.oilMg - old.oilMg })
          .where(eq(fragrances.id, f.id));
        const actorRef = { type: 'staff' as const, id: actor.id };
        await recordStockMove(tx, {
          fragranceId: f.id,
          kind: 'oil_receipt_voided',
          actor: actorRef,
          oilMg: -old.oilMg,
          oilReceiptId,
          reason,
          details: { invoice: old.invoice, supplier: old.supplier },
        });
        await this.audit.record(tx, {
          actor: actorRef,
          action: 'warehouse.oil_receipt_voided',
          targetType: 'oil_receipt',
          targetId: oilReceiptId,
          payload: {
            fragrance: f.name,
            supplier: old.supplier,
            invoice: old.invoice,
            grams: gramsFromMg(old.oilMg),
            reason,
          },
        });
        return { ok: true, value: oilReceiptOut(r!) } as const;
      }),
    );
  }

  /** A set assembly (`assembleDiscoverySet`), retried once on a deadlock. */
  async assembleSet(
    actor: StaffRow,
    key: string,
    quantity: number,
  ): Promise<WarehouseOutcome<SetAssemblyResult>> {
    return transient(() =>
      this.db.transaction((tx) =>
        assembleDiscoverySet(tx, this.audit, actor, key, quantity, this.edges.clock.now()),
      ),
    );
  }

  /**
   * A mixing (ADR 0043): `ml` of ready concentrate made from the fragrance's oil and the ethanol,
   * by the cost model's shares at the settings of now, no filling loss. The fragrance is locked
   * first, then the ethanol item; refused with the shortfall when either holds less (oil first),
   * and nothing written. Otherwise oil and ethanol fall and the concentrate rises, in one move.
   */
  async mix(
    actor: StaffRow,
    fragranceId: number,
    input: MixingBody,
  ): Promise<WarehouseOutcome<MixingResult>> {
    return transient(() =>
      this.db.transaction(async (tx) => {
        const f = await lockFragrance(tx, fragranceId);
        if (!f) return notFound;
        const locked = await lockStock(tx, { fragranceIds: [], links: [linkOf('ethanol', null)] });
        const ethanol = locked.consumables.get(linkOf('ethanol', null)) ?? null;
        const l = locked.liquid;
        // Weighed grams (V2 TZ, ADR 0046): the concentrate is exactly the oil and the ethanol that
        // went in, the ethanol store (ml for now) drops by those grams at the ethanol's density.
        // A bare `ml` keeps the old shares for older callers.
        const weighed = 'oilGrams' in input && input.oilGrams !== undefined;
        let need: { oilMg: number };
        let madeMg: number;
        let ethanolMg: number;
        if (weighed) {
          const oilMg = mgFromGrams(input.oilGrams!);
          ethanolMg =
            input.ethanolGrams !== undefined
              ? mgFromGrams(input.ethanolGrams)
              : l.oilPercent > 0
                ? Math.round((oilMg * l.ethanolPercent) / l.oilPercent)
                : 0; // no oil share set: no default spirit (the form's preview says the same)
          need = { oilMg };
          madeMg = oilMg + ethanolMg;
        } else {
          need = { oilMg: mixingNeeds(input.ml!, l).oilMg };
          madeMg = mgFromMl(input.ml!, f.densityMgPerMl);
          ethanolMg = madeMg - need.oilMg;
        }
        if (need.oilMg > f.oilMg) return short(need.oilMg, f.oilMg);
        // the spirit store counts whole grams (ADR 0046): a weighed amount rounds half up
        const ethanolG = Math.round(ethanolMg / 1000);
        const balanceG = ethanol?.onHand ?? 0;
        if (ethanolG > balanceG)
          return {
            ok: false,
            reason: 'ethanol_short',
            neededGrams: ethanolG,
            balanceGrams: balanceG,
          } as const;

        const oilLeft = f.oilMg - need.oilMg;
        const concentrateMg = f.concentrateMg + madeMg;
        await tx
          .update(fragrances)
          .set({ oilMg: oilLeft, ...concentrateColumns(concentrateMg, f.densityMgPerMl) })
          .where(eq(fragrances.id, fragranceId));
        if (ethanol && ethanolG > 0)
          await tx
            .update(consumables)
            .set({ onHand: ethanol.onHand - ethanolG, updatedAt: this.edges.clock.now() })
            .where(eq(consumables.id, ethanol.id));
        const actorRef = { type: 'staff' as const, id: actor.id };
        await recordStockMove(tx, {
          fragranceId,
          kind: 'mixing',
          actor: actorRef,
          oilMg: -need.oilMg,
          concentrateMg: madeMg,
          concentrateUl:
            ulFromMg(concentrateMg, f.densityMgPerMl) - ulFromMg(f.concentrateMg, f.densityMgPerMl),
          consumables: ethanol ? { [ethanol.id]: -ethanolG } : {},
          details: {
            ml: round3(mlFromMg(madeMg, f.densityMgPerMl)),
            ethanolGrams: ethanolG,
            oilMg: need.oilMg,
            ethanolMg,
          },
        });
        await this.audit.record(tx, {
          actor: actorRef,
          action: 'warehouse.mixed',
          targetType: 'fragrance',
          targetId: fragranceId,
          payload: {
            fragrance: f.name,
            ml: round3(mlFromMg(madeMg, f.densityMgPerMl)),
            concentrateGrams: gramsFromMg(madeMg),
            ethanolGrams: gramsFromMg(ethanolMg),
            oilGrams: gramsFromMg(need.oilMg),
            // the liquid settings it was computed at, for a later look
            oilPercent: l.oilPercent,
            ethanolPercent: l.ethanolPercent,
          },
        });
        return {
          ok: true,
          value: {
            oilGrams: gramsFromMg(need.oilMg),
            ethanolGrams: gramsFromMg(ethanolMg),
            concentrateGrams: gramsFromMg(madeMg),
            oilLeftGrams: gramsFromMg(oilLeft),
            concentrateMl: round3(mlFromMg(concentrateMg, f.densityMgPerMl)),
          },
        } as const;
      }),
    );
  }

  /**
   * A count of the ready concentrate from the stock page, with a reason (ADR 0043): compare-and-set
   * against `expectedMl`, a `correction` move from the stock page and an audit entry. Below the
   * reserve is allowed and flagged, as a bottle count was (ADR 0010).
   */
  async countConcentrate(
    actor: StaffRow,
    fragranceId: number,
    body: ConcentrateCountBody,
  ): Promise<WarehouseOutcome<WarehouseFragrance>> {
    return transient(() =>
      this.db.transaction(async (tx) => {
        const f = await lockFragrance(tx, fragranceId);
        if (!f) return notFound;
        const d = f.densityMgPerMl;
        const shownMl = round3(mlFromMg(f.concentrateMg, d));
        // compare-and-set on the milligrams the editor was shown (ADR 0046); an older client that
        // sends only the ml is judged by the ml it was shown, which the API rounds to three decimals
        const stale =
          body.expectedMg !== undefined
            ? body.expectedMg !== f.concentrateMg
            : body.expectedMl !== undefined && !mlMatchesMg(body.expectedMl, f.concentrateMg, d);
        if (stale)
          return {
            ok: false,
            reason: 'changed',
            currentMl: shownMl,
            currentMg: f.concentrateMg,
          } as const;
        // typing the figure the page shows is no change; any other ml becomes whole mg at the density
        // grams weighed are the truth as typed (whole mg); the ml are converted at the density
        // with a tare (V2 TZ «вес нетто») `grams` is the gross: the count is gross less tare, in whole mg
        const grossMg = body.grams !== undefined ? mgFromGrams(body.grams) : undefined;
        const tareMg = body.tareGrams !== undefined ? mgFromGrams(body.tareGrams) : undefined;
        const weighed = {
          ...(grossMg !== undefined && tareMg !== undefined ? { grossMg, tareMg } : {}),
        };
        const to =
          grossMg !== undefined
            ? grossMg - (tareMg ?? 0)
            : mlMatchesMg(body.ml!, f.concentrateMg, d)
              ? f.concentrateMg
              : mgFromMl(body.ml!, d);
        // a saved count is a weighed one: it clears «Пересчитайте»
        await tx.update(fragrances).set({ needsWeighing: false }).where(eq(fragrances.id, f.id));
        if (to !== f.concentrateMg) {
          await tx.update(fragrances).set(concentrateColumns(to, d)).where(eq(fragrances.id, f.id));
          const actorRef = { type: 'staff' as const, id: actor.id };
          await recordStockMove(tx, {
            fragranceId: f.id,
            kind: 'correction',
            actor: actorRef,
            concentrateMg: to - f.concentrateMg,
            concentrateUl: ulFromMg(to, d) - ulFromMg(f.concentrateMg, d),
            reason: body.reason,
            details: { source: 'stock', ...weighed },
          });
          await this.audit.record(tx, {
            actor: actorRef,
            action: 'warehouse.concentrate_corrected',
            targetType: 'fragrance',
            targetId: f.id,
            payload: {
              fragrance: f.name,
              concentrateMl: [shownMl, round3(mlFromMg(to, d))],
              concentrateMg: [f.concentrateMg, to],
              ...weighed,
              reason: body.reason,
            },
          });
        }
        return { ok: true, value: (await this.get(f.id, actor, tx))! } as const;
      }),
    );
  }

  /**
   * An oil count (customer, 2026-12-04): the grams weighed replace the balance, compare-and-set
   * against what the editor showed, with a reason. A `correction` move with the oil change and
   * the source, audited `warehouse.oil_corrected`; nothing is written when the count is the same.
   * The receipts stay as they were: the stock value still prices the oil at their average.
   */
  async countOil(
    actor: StaffRow,
    fragranceId: number,
    body: OilCountBody,
  ): Promise<WarehouseOutcome<WarehouseFragrance>> {
    return transient(() =>
      this.db.transaction(async (tx) => {
        const f = await lockFragrance(tx, fragranceId);
        if (!f) return notFound;
        if (body.expectedGrams !== undefined && mgFromGrams(body.expectedGrams) !== f.oilMg)
          return { ok: false, reason: 'oil_changed', currentMg: f.oilMg } as const;
        const to = mgFromGrams(body.grams);
        if (to !== f.oilMg) {
          await tx.update(fragrances).set({ oilMg: to }).where(eq(fragrances.id, f.id));
          const actorRef = { type: 'staff' as const, id: actor.id };
          await recordStockMove(tx, {
            fragranceId: f.id,
            kind: 'correction',
            actor: actorRef,
            oilMg: to - f.oilMg,
            reason: body.reason,
            details: { source: 'stock' },
          });
          await this.audit.record(tx, {
            actor: actorRef,
            action: 'warehouse.oil_corrected',
            targetType: 'fragrance',
            targetId: f.id,
            payload: {
              fragrance: f.name,
              oilGrams: [gramsFromMg(f.oilMg), body.grams],
              reason: body.reason,
            },
          });
        }
        return { ok: true, value: (await this.get(f.id, actor, tx))! } as const;
      }),
    );
  }
}

/**
 * A set assembly (ADR 0043, replacing #79's set bottling): `quantity` boxes of a Discovery set
 * packed from its fragrances' ready concentrate, one fill of the set's vial ml from each per
 * box, and a flacon of that ml per vial. In one transaction, in the one lock order: the
 * fragrances (ascending id), the set row, the flacon; each fragrance's free concentrate (less what
 * orders hold) must cover its fills, else refused naming the first short one in the set's order.
 * The flacons never refuse: a shortfall stops at zero and asks for a recount. A `set_assembly` move
 * per fragrance; the set's boxes on hand rise. Refused while the set is short of its size (ADR 0047).
 */
export async function assembleDiscoverySet(
  tx: DbOrTx,
  audit: AuditService,
  actor: StaffRow,
  key: string,
  quantity: number,
  now: Date,
): Promise<WarehouseOutcome<SetAssemblyResult>> {
  const set = await findDiscoverySet(tx, key);
  // a constructor set (2026-12-08) is picked by the customer and a full-volume set is filled when
  // ordered: there is no box to assemble
  if (!set || set.builderSize !== null || isFullVolumeSet(set))
    return { ok: false, reason: 'not_found' } as const;
  const vialMl = set.vialMl;
  const composition = await readComposition(tx, key);
  if (!isSetComplete(key, composition.length))
    return { ok: false, reason: 'invalid', fields: ['composition'] } as const;
  const ids = composition.map((f) => f.id);
  const locked = await lockStock(tx, {
    fragranceIds: ids,
    setKeys: [key],
    links: [linkOf('flacon', vialMl)],
  });
  const stock = await readLiquidStock(tx, ids);
  // each fragrance's fill at its own density (ADR 0046)
  const needOf = (id: number) => quantity * stock.fill(id, vialMl);
  // in the set's own order, so the first short one named is the one the owner sees first
  for (const { id, name } of composition) {
    if (needOf(id) > stock.free(id))
      return {
        ok: false,
        reason: 'concentrate_short',
        neededMl: round3(quantity * (vialMl * (1 + locked.liquid.fillingLossPercent / 100))),
        balanceMl: round3(mlFromMg(stock.free(id), stock.of(id).densityMgPerMl)),
        fragrance: name,
      } as const;
  }
  // the ml one fragrance gives: the vials' ml with the filling loss, whatever its density
  const madeMl = round3(quantity * (vialMl * (1 + locked.liquid.fillingLossPercent / 100)));
  const before = locked.sets.get(key)!.onHand;
  const actorRef = { type: 'staff' as const, id: actor.id };
  const applied = await applyStock(tx, locked, {
    fills: ids.map((fragranceId) => ({ fragranceId, ml: vialMl, qty: quantity, boxed: false })),
    sign: -1,
    sets: [{ key, change: quantity }],
    move: { kind: 'set_assembly', actor: actorRef, details: { set: { key, vialMl, quantity } } },
    now,
  });
  const onHand = locked.sets.get(key)!.onHand;
  const flacons = applied.consumables.reduce((a, c) => a + (c.from - c.to), 0);
  await audit.record(tx, {
    actor: actorRef,
    action: 'warehouse.set_assembled',
    targetType: 'discovery_set',
    targetId: key,
    payload: {
      vialMl,
      quantity,
      onHand: [before, onHand],
      fragrances: composition.map((f) => f.name),
      concentrateMl: madeMl,
      flacons,
    },
  });
  return { ok: true, value: { concentrateMl: madeMl, flacons, onHand } } as const;
}

/** The fragrance row under the stock lock (`lockFragrances`, the one place that takes it); null when none. */
async function lockFragrance(tx: DbOrTx, id: number) {
  const f = (await lockFragrances(tx, [id])).get(id);
  return f ? { id, ...f } : null;
}

/** An oil receipt and its fragrance, locked fragrance first (the warehouse's one order). */
async function lockOilReceipt(tx: DbOrTx, oilReceiptId: number) {
  const [peek] = await tx
    .select({ fragranceId: oilReceipts.fragranceId })
    .from(oilReceipts)
    .where(eq(oilReceipts.id, oilReceiptId));
  if (!peek) return null;
  const fragrance = await lockFragrance(tx, peek.fragranceId);
  const [oilReceipt] = await tx
    .select()
    .from(oilReceipts)
    .where(eq(oilReceipts.id, oilReceiptId))
    .for('update');
  if (!fragrance || !oilReceipt) return null;
  return { fragrance, oilReceipt };
}

/**
 * Stock moves as history lines, newest first (ADR 0041, 0043): a fragrance's, a consumable's (the
 * moves that name it), or all. Who did it (a staff name, or none for the shop itself), the order of
 * a sale or return, Uzum's order number of an Uzum sale or its void (#80), the invoice and supplier
 * of an oil receipt, the consumables it moved and what it found short. The invoice and supplier are
 * purchase records, the owner's (ADR 0041): without `withOilReceipts` they are left out.
 */
export async function stockHistory(
  tx: DbOrTx,
  of: { fragranceId: number } | { consumableId: number } | null,
  withOilReceipts: boolean,
  limit?: number,
): Promise<StockMove[]> {
  const q = tx
    .select({
      move: stockMoves,
      staffName: staff.name,
      orderNumber: orders.number,
      fragranceName: fragrances.name,
      density: fragrances.densityMgPerMl,
    })
    .from(stockMoves)
    .leftJoin(staff, sql`${stockMoves.actorType} = 'staff' and ${stockMoves.actorId} = ${staff.id}`)
    .leftJoin(orders, eq(orders.id, stockMoves.orderId))
    .leftJoin(fragrances, eq(fragrances.id, stockMoves.fragranceId))
    .where(
      of === null
        ? undefined
        : 'fragranceId' in of
          ? eq(stockMoves.fragranceId, of.fragranceId)
          : sql`${stockMoves.consumables} ? ${String(of.consumableId)}`,
    )
    .orderBy(desc(stockMoves.id));
  const rows = limit === undefined ? await q : await q.limit(limit);
  const ids = [
    ...new Set(
      rows.flatMap(({ move: m }) => {
        const d = m.details as { short?: { consumables?: Record<string, number> } };
        return [...Object.keys(m.consumables), ...Object.keys(d.short?.consumables ?? {})].map(
          Number,
        );
      }),
    ),
  ];
  const named = new Map(
    (ids.length
      ? await tx
          .select({
            id: consumables.id,
            nameRu: consumables.nameRu,
            nameUz: consumables.nameUz,
            unit: consumables.unit,
          })
          .from(consumables)
          .where(inArray(consumables.id, ids))
      : []
    ).map((c) => [c.id, c]),
  );
  const changes = (byId: Record<string, number> | undefined) =>
    Object.entries(byId ?? {})
      .map(([id, change]) => {
        const c = named.get(Number(id));
        return {
          consumableId: Number(id),
          nameRu: c?.nameRu ?? '',
          nameUz: c?.nameUz ?? '',
          unit: (c?.unit ?? 'pcs') as ConsumableUnit,
          change,
        };
      })
      .sort((a, b) => a.consumableId - b.consumableId);
  const setNames = new Map(
    (
      await tx
        .select({ key: discoverySet.key, nameRu: discoverySet.nameRu, nameUz: discoverySet.nameUz })
        .from(discoverySet)
    ).map((r) => [r.key, { ru: r.nameRu, uz: r.nameUz }]),
  );
  return rows.map(({ move: m, staffName, orderNumber, fragranceName, density }) => {
    // a move's ml is its mg at the fragrance's density, as the page shows it now (ADR 0046)
    const ml = (mg: number) => round3(mlFromMg(mg, density ?? DEFAULT_DENSITY_MG_PER_ML));
    const d = m.details as {
      invoice?: string;
      supplier?: string;
      source?: StockMove['source'];
      uzumOrder?: string;
      set?: { key?: string; vialMl: number; quantity: number };
      note?: string;
      short?: { concentrateMg?: number; consumables?: Record<string, number> };
    };
    const short = d.short
      ? {
          ...(d.short.concentrateMg
            ? { concentrateMl: ml(d.short.concentrateMg), concentrateMg: d.short.concentrateMg }
            : {}),
          ...(d.short.consumables ? { consumables: changes(d.short.consumables) } : {}),
        }
      : null;
    return {
      id: m.id,
      fragranceId: m.fragranceId,
      fragranceName: fragranceName ?? null,
      at: m.createdAt.toISOString(),
      kind: m.kind,
      oilGrams: gramsFromMg(m.oilMg),
      concentrateMl: ml(m.concentrateMg),
      concentrateMg: m.concentrateMg,
      bottles: Object.entries(m.bottles)
        .map(([ml, change]) => ({ ml: Number(ml), change }))
        .sort((a, b) => a.ml - b.ml),
      consumables: changes(m.consumables),
      short,
      reason: m.reason,
      actorName: staffName ?? null,
      invoice: withOilReceipts ? (d.invoice ?? null) : null,
      supplier: withOilReceipts ? (d.supplier ?? null) : null,
      orderNumber: orderNumber ?? null,
      uzumOrder: d.uzumOrder ?? null,
      set: d.set ? setOfMove(d.set, setNames) : null,
      source: d.source ?? null,
      note: d.note ?? null,
    };
  });
}

/** A move's set: its key, or, on a move from before the keys, the one its vial ml named (ADR 0044). */
function setOfMove(
  set: { key?: string; vialMl: number; quantity: number },
  names: ReadonlyMap<string, { ru: string; uz: string }>,
) {
  const key = set.key ?? (set.vialMl === 5 ? FIVE_ML_SET_KEY : MAIN_SET_KEY);
  return {
    key,
    name: names.get(key) ?? { ru: key, uz: key },
    vialMl: set.vialMl,
    quantity: set.quantity,
  };
}
