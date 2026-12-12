import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FragranceInput, OilReceiptInput, WarehouseFragrance } from '@lummi/contracts';
import {
  auditLog,
  consumables,
  discoverySet,
  discoverySetItems,
  and,
  desc,
  eq,
  fragrances,
  settings,
  stockMoves,
} from '@lummi/db';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { readComposition } from '../src/sets/sets';
import { useCalculatorDensities } from './harness/calculator';
import { cancelByStaff, fulfilTo, pay, placeOrder } from './harness/fulfilment';
import { shopper, slugs as slugsOf } from './harness/orders';
import {
  concentrateMg,
  consumable,
  setConcentrateMg,
  setConsumable,
  setConcentrateMl,
} from './harness/stock';
import { createTestApp, type StaffSession, type TestApp } from './harness/test-app';

/** The two first sets' keys by vial ml (ADR 0044). */
const keyOf = (vialMl: number) => (vialMl === 5 ? 'discovery-5' : 'discovery');

/**
 * Seam 1 (ADR 0028): the warehouse (#76, ADR 0041, 0043) over HTTP. Amounts are worked out by hand
 * from the cost settings' defaults (oil 30 %, ethanol 70 %, density 1 g/ml, filling loss 3 %): a
 * ml of concentrate takes 0.3 g of oil and 0.7 ml of ethanol; a 10 ml bottle is a 10.3 ml fill.
 * Suppliers, invoices and prices are made up.
 */
const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/bts/bts-points.snapshot.json'), 'utf8'),
) as Snapshot;

let t: TestApp;
let owner: StaffSession;
let manager: StaffSession;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  t.edges.clock.set(new Date('2026-11-18T10:00:00Z'));
  await t.reset();
  await t.seedCatalog();
  // the shop's cost model at the calculator's densities: 100 ml of concentrate = 30 g of oil (the
  // weight reading at 0.853 has its own tests)
  await useCalculatorDensities(t);
  owner = await t.ownerSession();
  manager = await t.managerSession();
});

const RECEIPT: OilReceiptInput = {
  supplier: 'Test Oils',
  invoice: 'INV-0001',
  receivedOn: '2026-11-17',
  grams: 100,
  pricePerGram: 4000,
  discountPercent: 9,
  importPercent: 3,
};

async function fragranceId(slug?: string) {
  const s = slug ?? (await slugsOf(t, 1))[0]!;
  const [f] = await t.db
    .select({ id: fragrances.id })
    .from(fragrances)
    .where(eq(fragrances.slug, s));
  return f!.id;
}
async function page(id: number, as: StaffSession = owner): Promise<WarehouseFragrance> {
  const res = await as.client.admin.warehouse.get({ params: { id } });
  if (res.status !== 200) throw new Error(`warehouse ${res.status}`);
  return res.body;
}
async function receive(id: number, over: Partial<OilReceiptInput> = {}) {
  const res = await owner.client.admin.warehouse.receiveOil({
    params: { id },
    body: { ...RECEIPT, ...over },
  });
  if (res.status !== 201) throw new Error(`receipt ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}
const mix = (
  id: number,
  amount: number | { oilGrams: number; ethanolGrams?: number },
  as = manager,
) =>
  as.client.admin.warehouse.mix({
    params: { id },
    body: typeof amount === 'number' ? { ml: amount } : amount,
  });
const assemble = (vialMl: 5 | 10, quantity: number, as = manager) =>
  as.client.admin.warehouse.assembleSet({ params: { key: keyOf(vialMl) }, body: { quantity } });
const assembleKey = (key: string, quantity: number, as = manager) =>
  as.client.admin.warehouse.assembleSet({ params: { key }, body: { quantity } });
/** The spirit on hand, ml. */
async function setEthanol(ml: number) {
  await setConsumable(t, (await consumable(t, 'ethanol')).id, ml);
}
/** A new fragrance as the owner's form sends it, with its concentrate counted. */
const formInput = (concentrateMl: number, loadedConcentrateMl?: number): FragranceInput => ({
  name: 'Nuit Blanche',
  originalBrand: 'Maison Test',
  type: 'unisex',
  familyId: null,
  season: 'autumn_winter',
  timeOfDay: 'evening',
  sillage: 'strong',
  longevityRu: 'до 24 часов',
  longevityUz: '24 soatgacha',
  descriptionRu: 'Тёплый аромат для вечера.',
  descriptionUz: 'Kechqurun uchun iliq ifor.',
  whenToWearRu: 'Для встреч вечером.',
  whenToWearUz: 'Kechki uchrashuvlar uchun.',
  keyNotesRu: ['Ваниль', 'Амбра', 'Кедр'],
  keyNotesUz: ['Vanil', 'Amber', 'Kedr'],
  internalRemark: null,
  aliases: [],
  uzumUrl: null,
  oilPrice: null,
  tier: null,
  oilSupplier: null,
  oilInvoice: null,
  isHit: false,
  isNew: false,
  hidden: false,
  notes: { top: [], heart: [], base: [] },
  similarIds: [],
  volumes: [
    { ml: 10, price: 70_000, salePrice: null, saleEndsOn: null },
    { ml: 30, price: 150_000, salePrice: null, saleEndsOn: null },
  ],
  concentrateMl,
  loadedConcentrateMl,
});
const audits = (action: string) => t.db.select().from(auditLog).where(eq(auditLog.action, action));
const setOnHand = async (vialMl: number) =>
  (
    await t.db
      .select()
      .from(discoverySet)
      .where(eq(discoverySet.key, keyOf(vialMl)))
  )[0]!.onHand;

describe('an oil receipt, then a mixing', () => {
  it('adds the grams to the oil, then takes the oil and spirit of the ml made into concentrate', async () => {
    const id = await fragranceId();
    await setConcentrateMg(t, id, 0);
    const before = await page(id);
    expect(before.stock).toMatchObject({
      oilGrams: 0,
      oilLevel: 'zero',
      concentrateMl: 0,
      level: 'zero',
    });

    const r = await receive(id);
    // 4 000 × 0.91 × 1.03 = 3 749.2 so'm per gram; 100 g = 374 920
    expect(r).toMatchObject({ grams: 100, landedPerGram: 3749, total: 374_920, voided: false });
    // 100 g at 1 g/ml = 100 ml of oil: at or under 300 ml, «Мало масла»
    expect((await page(id)).stock).toMatchObject({ oilGrams: 100, oilLevel: 'low' });

    await setEthanol(1000);
    const res = await mix(id, 200);
    // 200 ml weigh 170.6 g at 0.853 g/ml: 30 % oil = 60 g by the old shares, the rest, 110.6 g, spirit
    expect(res.status === 201 && res.body).toMatchObject({
      oilGrams: 60,
      ethanolGrams: 110.6,
      oilLeftGrams: 40,
      concentrateMl: 200,
    });
    const after = await page(id);
    expect(after.stock).toMatchObject({ oilGrams: 40, concentrateMl: 200, availableMl: 200 });
    expect(after.ethanol).toEqual({ id: (await consumable(t, 'ethanol')).id, onHandGrams: 889 }); // 1 000 g - 111 g (110.6 rounded)
    // what a ml weighs, for the form that takes grams: the fragrance's density; each bottle's fill (5 ml too, ADR 0042)
    expect(after.concentrateGramsPerMl).toBeCloseTo(0.853, 6);
    expect(after.fills).toEqual([
      { ml: 5, fillMl: 5.15 },
      { ml: 10, fillMl: 10.3 },
      { ml: 30, fillMl: 30.9 },
      { ml: 50, fillMl: 51.5 },
    ]);
    expect(after.stock.bottles).toEqual([
      { ml: 10, available: 19 },
      { ml: 30, available: 6 },
      { ml: 50, available: 3 },
    ]);
  });

  it('follows the liquid settings at the time of the mixing, never the filling loss', async () => {
    const id = await fragranceId();
    await receive(id);
    await setEthanol(1000);
    await t.db.delete(settings).where(eq(settings.key, 'cost.liquid.defaultDensity'));
    await t.db.insert(settings).values([
      { key: 'cost.liquid.oilPercent', value: 25 },
      { key: 'cost.liquid.ethanolPercent', value: 75 },
      { key: 'cost.liquid.defaultDensity', value: 0.95 },
      { key: 'cost.liquid.fillingLossPercent', value: 5 },
    ]);
    // 10 ml × 25 % × 0.95 g/ml = 2.375 g of oil; 10 ml weigh 8.53 g, so 6.155 g of spirit
    const res = await mix(id, 10);
    expect(res.status === 201 && res.body).toMatchObject({
      oilGrams: 2.375,
      ethanolGrams: 6.155,
      oilLeftGrams: 97.625,
    });
    expect((await page(id)).fills.find((f) => f.ml === 10)?.fillMl).toBe(10.5);
  });

  it('mixes weighed grams: the concentrate is the oil plus the ethanol, the spirit store falls at 0.807 g/ml (V2 TZ)', async () => {
    const id = await fragranceId();
    await t.db
      .update(fragrances)
      .set({ concentrateMg: 0, concentrateUl: 0 })
      .where(eq(fragrances.id, id));
    await receive(id, { grams: 1000 });
    await setEthanol(5000);
    // the TZ's own example: 1 000 g of oil + 2 333 g of ethanol = 3 333 g, about 3 908 ml at 0.853
    const res = await mix(id, { oilGrams: 1000, ethanolGrams: 2333 });
    expect(res.status === 201 && res.body).toMatchObject({
      oilGrams: 1000,
      ethanolGrams: 2333,
      concentrateGrams: 3333,
      oilLeftGrams: 0,
    });
    expect(await concentrateMg(t, id)).toBe(3_333_000);
    expect((await page(id)).stock.concentrateMl).toBe(3907.386);
    expect((await consumable(t, 'ethanol')).onHand).toBe(5000 - 2333);
    const moves = await t.db.select().from(stockMoves).where(eq(stockMoves.fragranceId, id));
    expect(moves.find((m) => m.kind === 'mixing')).toMatchObject({
      oilMg: -1_000_000,
      concentrateMg: 3_333_000,
      details: { oilMg: 1_000_000, ethanolMg: 2_333_000 },
    });
  });

  it('keeps the spirit in grams: weighed ethanol comes off the store gram for gram, a shortfall is told in grams (V2 TZ)', async () => {
    const id = await fragranceId();
    await t.db
      .update(fragrances)
      .set({ concentrateMg: 0, concentrateUl: 0 })
      .where(eq(fragrances.id, id));
    await receive(id, { grams: 1000 });
    await setEthanol(5000); // grams: 5 000 g, about 6.2 l
    const ok = await mix(id, { oilGrams: 500, ethanolGrams: 1166.5 });
    expect(ok.status === 201 && ok.body).toMatchObject({ ethanolGrams: 1166.5 });
    // 5 000 - 1 166.5, whole grams: the store counts to the gram, so 1 166.5 rounds to 1 167 (half up)
    expect((await consumable(t, 'ethanol')).onHand).toBe(3833);
    expect((await consumable(t, 'ethanol')).unit).toBe('g');

    await setEthanol(1000);
    const short = await mix(id, { oilGrams: 500, ethanolGrams: 1166 });
    expect(short.status).toBe(409);
    expect(short.status === 409 && short.body).toEqual({
      code: 'ethanol_short',
      neededGrams: 1166,
      balanceGrams: 1000,
      shortGrams: 166,
    });
  });

  it('takes the ethanol by the shares by weight (70 / 30) when only the oil is given', async () => {
    const id = await fragranceId();
    await t.db
      .update(fragrances)
      .set({ concentrateMg: 0, concentrateUl: 0 })
      .where(eq(fragrances.id, id));
    await receive(id, { grams: 100 });
    await setEthanol(1000);
    const res = await mix(id, { oilGrams: 30 });
    expect(res.status === 201 && res.body).toMatchObject({
      oilGrams: 30,
      ethanolGrams: 70,
      concentrateGrams: 100,
    });
    expect(await concentrateMg(t, id)).toBe(100_000);
  });

  it('refuses short oil or short spirit with the shortfall, and changes nothing', async () => {
    const id = await fragranceId();
    const start = await concentrateMg(t, id);
    await receive(id, { grams: 10 });
    await setEthanol(1000);
    const oil = await mix(id, 100);
    expect(oil.status).toBe(409);
    expect(oil.status === 409 && oil.body).toEqual({
      code: 'oil_short',
      neededGrams: 30,
      balanceGrams: 10,
      shortGrams: 20,
    });

    await receive(id, { grams: 100, invoice: 'INV-0002' });
    await setEthanol(50);
    const spirit = await mix(id, 100);
    expect(spirit.status === 409 && spirit.body).toEqual({
      code: 'ethanol_short',
      neededGrams: 55, // 100 ml weigh 85.3 g, 30 g of it oil: 55.3 g of spirit
      balanceGrams: 50,
      shortGrams: 5,
    });
    // an archived spirit is none at all
    await t.db.update(consumables).set({ archived: true }).where(eq(consumables.use, 'ethanol'));
    const none = await mix(id, 1);
    expect(none.status === 409 && none.body).toMatchObject({
      code: 'ethanol_short',
      balanceGrams: 0,
    });
    expect((await page(id)).ethanol).toBeNull();

    expect(await concentrateMg(t, id)).toBe(start);
    expect((await page(id)).stock.oilGrams).toBe(110);
    expect(await audits('warehouse.mixed')).toHaveLength(0);
  });

  it('lets only one of two concurrent mixings take oil the balance holds once', async () => {
    const id = await fragranceId();
    await setConcentrateMg(t, id, 0);
    await receive(id, { grams: 40 });
    await setEthanol(1000);
    const [a, b] = await Promise.all([mix(id, 100, owner), mix(id, 100, manager)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const after = await page(id);
    expect(after.stock).toMatchObject({ oilGrams: 10, concentrateMl: 100 });
    expect(after.ethanol?.onHandGrams).toBe(945); // 1 000 g - 55 g
  });

  it('refuses no ml or a fraction past the microlitre, and answers 404 for no such fragrance', async () => {
    const id = await fragranceId();
    await receive(id);
    for (const ml of [0, -5, 1.0005]) {
      const raw = await fetch(`${t.baseUrl}/admin/warehouse/fragrances/${id}/mixings`, {
        method: 'POST',
        headers: { cookie: manager.cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ ml }),
      });
      expect(raw.status, String(ml)).toBe(400);
    }
    expect((await page(id)).stock.oilGrams).toBe(100);
    expect((await mix(9999, 10)).status).toBe(404);
    expect((await owner.client.admin.warehouse.get({ params: { id: 9999 } })).status).toBe(404);
    // bottling into volumes is gone: bottles are filled when they ship
    const old = await fetch(`${t.baseUrl}/admin/warehouse/fragrances/${id}/bottlings`, {
      method: 'POST',
      headers: { cookie: manager.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ lines: [{ ml: 10, quantity: 1 }] }),
    });
    expect(old.status).toBe(404);
  });
});

describe('correcting and voiding a receipt', () => {
  it('moves the balance by the change in grams, and a void takes the receipt off', async () => {
    const id = await fragranceId();
    const r = await receive(id);
    const fixed = await owner.client.admin.warehouse.correctOilReceipt({
      params: { id: r.id },
      body: { ...RECEIPT, grams: 150, pricePerGram: 4100, reason: 'Опечатка в граммах' },
    });
    expect(fixed.status === 200 && fixed.body).toMatchObject({ grams: 150, pricePerGram: 4100 });
    expect((await page(id)).stock.oilGrams).toBe(150);

    const voided = await owner.client.admin.warehouse.voidOilReceipt({
      params: { id: r.id },
      body: { reason: 'Накладная ошибочная' },
    });
    expect(voided.status === 200 && voided.body).toMatchObject({
      voided: true,
      voidReason: 'Накладная ошибочная',
    });
    expect((await page(id)).stock.oilGrams).toBe(0);

    // a voided receipt stays voided
    const again = await owner.client.admin.warehouse.voidOilReceipt({
      params: { id: r.id },
      body: { reason: 'Ещё раз' },
    });
    expect(again.status === 409 && again.body).toEqual({ code: 'voided' });
    const late = await owner.client.admin.warehouse.correctOilReceipt({
      params: { id: r.id },
      body: { ...RECEIPT, reason: 'Поздно' },
    });
    expect(late.status === 409 && late.body).toEqual({ code: 'voided' });
  });

  it('refuses to take back oil that already went into concentrate', async () => {
    const id = await fragranceId();
    const r = await receive(id);
    await setEthanol(1000);
    expect((await mix(id, 103)).status).toBe(201); // 30.9 g: 69.1 g left
    const voided = await owner.client.admin.warehouse.voidOilReceipt({
      params: { id: r.id },
      body: { reason: 'Накладная ошибочная' },
    });
    expect(voided.status === 409 && voided.body).toEqual({
      code: 'oil_short',
      neededGrams: 100,
      balanceGrams: 69.1,
      shortGrams: 30.9,
    });
    const fixed = await owner.client.admin.warehouse.correctOilReceipt({
      params: { id: r.id },
      body: { ...RECEIPT, grams: 20, reason: 'Опечатка' },
    });
    expect(fixed.status === 409 && fixed.body).toEqual({
      code: 'oil_short',
      neededGrams: 80,
      balanceGrams: 69.1,
      shortGrams: 10.9,
    });
    expect((await page(id)).stock.oilGrams).toBe(69.1);
  });

  it('needs a reason', async () => {
    const id = await fragranceId();
    const r = await receive(id);
    const res = await fetch(`${t.baseUrl}/admin/warehouse/oil-receipts/${r.id}/void`, {
      method: 'POST',
      headers: { cookie: owner.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ reason: '  ' }),
    });
    expect(res.status).toBe(400);
  });
});

describe('draft receipts from the purchase plan (#78)', () => {
  async function drafts(lines: { fragranceId: number; grams: number }[], as = owner) {
    return as.client.admin.warehouse.draftOilReceipts({ body: { lines } });
  }

  it("creates drafts at the fragrance's oil price and the settings' percents, touching no balance", async () => {
    const [a, b] = await slugsOf(t, 2);
    const ida = await fragranceId(a);
    const idb = await fragranceId(b);
    await t.db
      .update(fragrances)
      .set({ oilPrice: 3950, oilSupplier: 'Test Oils' })
      .where(eq(fragrances.id, ida));
    await t.db
      .update(fragrances)
      .set({ oilPrice: 2150, oilSupplier: null })
      .where(eq(fragrances.id, idb));
    const res = await drafts([
      { fragranceId: ida, grams: 1000 },
      { fragranceId: idb, grams: 2500 },
    ]);
    expect(res.status === 201 && res.body).toEqual({ created: 2 });

    const pa = await page(ida);
    expect(pa.stock).toMatchObject({ oilGrams: 0 });
    expect(pa.oilReceipts).toEqual([
      expect.objectContaining({
        draft: true,
        grams: 1000,
        supplier: 'Test Oils',
        invoice: '',
        receivedOn: '2026-11-18',
        pricePerGram: 3950,
        discountPercent: 9,
        importPercent: 3,
        voided: false,
      }),
    ]);
    expect(pa.history).toEqual([]);
    expect((await page(idb)).oilReceipts?.[0]).toMatchObject({
      draft: true,
      supplier: '',
      grams: 2500,
    });
    // the stock page says a draft waits
    const list = await owner.client.admin.stock.list({ query: { pageSize: 50 } });
    if (list.status !== 200) throw new Error('stock');
    expect(list.body.fragrances.find((o) => o.fragranceId === ida)?.drafts).toBe(1);
    const [audit] = await audits('warehouse.oil_receipt_drafts_created');
    expect(audit).toMatchObject({ actorId: owner.staff.id });
    expect(audit?.payload).toMatchObject({ count: 2, grams: 3500 });
  });

  it('confirms a draft as the invoice reads: the oil joins the balance', async () => {
    const id = await fragranceId();
    await t.db.update(fragrances).set({ oilPrice: 3950 }).where(eq(fragrances.id, id));
    await drafts([{ fragranceId: id, grams: 1000 }]);
    const draft = (await page(id)).oilReceipts![0]!;
    const done = await owner.client.admin.warehouse.confirmOilReceipt({
      params: { id: draft.id },
      body: { ...RECEIPT, grams: 980 },
    });
    expect(done.status === 200 && done.body).toMatchObject({
      draft: false,
      grams: 980,
      invoice: 'INV-0001',
    });
    const p = await page(id);
    expect(p.stock.oilGrams).toBe(980);
    expect(p.history.map((m) => [m.kind, m.oilGrams, m.invoice])).toEqual([
      ['oil_receipt', 980, 'INV-0001'],
    ]);
    const [received] = await audits('warehouse.oil_received');
    expect(received?.payload).toMatchObject({ grams: 980, fromDraft: true });

    const again = await owner.client.admin.warehouse.confirmOilReceipt({
      params: { id: draft.id },
      body: RECEIPT,
    });
    expect(again.status === 409 && again.body).toEqual({ code: 'not_draft' });
  });

  it('discards a draft, and keeps drafts out of corrections, voids and values', async () => {
    const id = await fragranceId();
    await t.db.update(fragrances).set({ oilPrice: 3950 }).where(eq(fragrances.id, id));
    await drafts([{ fragranceId: id, grams: 1000 }]);
    const draft = (await page(id)).oilReceipts![0]!;
    expect((await page(id)).stock.value?.oil).toBe(0);
    const fixed = await owner.client.admin.warehouse.correctOilReceipt({
      params: { id: draft.id },
      body: { ...RECEIPT, reason: 'x' },
    });
    expect(fixed.status === 409 && fixed.body).toEqual({ code: 'draft' });
    const voided = await owner.client.admin.warehouse.voidOilReceipt({
      params: { id: draft.id },
      body: { reason: 'x' },
    });
    expect(voided.status === 409 && voided.body).toEqual({ code: 'draft' });

    const gone = await owner.client.admin.warehouse.discardOilReceipt({ params: { id: draft.id } });
    expect(gone.status === 200 && gone.body).toEqual({ discarded: true });
    expect((await page(id)).oilReceipts).toEqual([]);
    expect(await audits('warehouse.oil_receipt_draft_discarded')).toHaveLength(1);

    const real = await receive(id);
    const keep = await owner.client.admin.warehouse.discardOilReceipt({ params: { id: real.id } });
    expect(keep.status === 409 && keep.body).toEqual({ code: 'not_draft' });
  });

  it('refuses a fragrance without an oil price or that does not exist, and a manager', async () => {
    const id = await fragranceId();
    await t.db.update(fragrances).set({ oilPrice: null }).where(eq(fragrances.id, id));
    const res = await drafts([
      { fragranceId: id, grams: 1000 },
      { fragranceId: 9999, grams: 1000 },
    ]);
    expect(res.status === 422 && res.body).toEqual({
      code: 'invalid',
      fields: ['lines.0.fragranceId', 'lines.1.fragranceId'],
    });
    expect((await page(id)).oilReceipts).toEqual([]);
    expect((await drafts([{ fragranceId: id, grams: 1 }], manager)).status).toBe(403);
  });
});

describe('the audit', () => {
  it('names the actor of every receipt, correction, void and mixing', async () => {
    const id = await fragranceId();
    const r = await receive(id);
    await owner.client.admin.warehouse.correctOilReceipt({
      params: { id: r.id },
      body: { ...RECEIPT, grams: 120, reason: 'Довесили' },
    });
    await setEthanol(1000);
    expect((await mix(id, 20.6)).status).toBe(201);
    await owner.client.admin.warehouse.voidOilReceipt({
      params: { id: (await receive(id, { invoice: 'INV-0002' })).id },
      body: { reason: 'Дубль' },
    });

    const [received] = await audits('warehouse.oil_received');
    expect(received).toMatchObject({ actorType: 'staff', actorId: owner.staff.id });
    expect(received?.payload).toMatchObject({
      grams: 100,
      invoice: 'INV-0001',
      supplier: 'Test Oils',
    });
    const [corrected] = await audits('warehouse.oil_receipt_corrected');
    expect(corrected).toMatchObject({ actorId: owner.staff.id, targetType: 'oil_receipt' });
    expect(corrected?.payload).toMatchObject({ reason: 'Довесили', grams: [100, 120] });
    const [mixed] = await audits('warehouse.mixed');
    expect(mixed).toMatchObject({
      actorId: manager.staff.id,
      targetType: 'fragrance',
      targetId: String(id),
    });
    // 20.6 ml weigh 17.572 g: 6.18 g of oil, 11.392 g of spirit
    expect(mixed?.payload).toMatchObject({
      ml: 20.6,
      oilGrams: 6.18,
      ethanolGrams: 11.392,
      oilPercent: 30,
      ethanolPercent: 70,
    });
    const [voided] = await audits('warehouse.oil_receipt_voided');
    expect(voided?.payload).toMatchObject({ reason: 'Дубль', grams: 100, invoice: 'INV-0002' });
  });
});

describe('who may do what', () => {
  it('keeps oil receipts and values to the owner; a manager mixes, counts and reads the stock', async () => {
    const id = await fragranceId();
    const refused = await manager.client.admin.warehouse.receiveOil({
      params: { id },
      body: RECEIPT,
    });
    expect(refused.status).toBe(403);
    await receive(id);
    const seen = await page(id, manager);
    expect(seen).toMatchObject({ oilReceipts: null, oilReceiptDefaults: null });
    expect(seen.stock).toMatchObject({ oilGrams: 100, value: null, drafts: 0 });
    // the history says oil came in, but not from whom or on which invoice
    expect(seen.history[0]).toMatchObject({
      kind: 'oil_receipt',
      oilGrams: 100,
      invoice: null,
      supplier: null,
    });
    expect((await page(id)).history[0]).toMatchObject({
      invoice: 'INV-0001',
      supplier: 'Test Oils',
    });
    await setEthanol(100);
    expect((await mix(id, 10, manager)).status).toBe(201);
    expect(
      (
        await manager.client.admin.warehouse.countConcentrate({
          params: { id },
          body: { ml: 5, reason: 'Пересчёт' },
        })
      ).status,
    ).toBe(200);
    expect((await t.client.admin.warehouse.get({ params: { id } })).status).toBe(401);
  });

  it("gives the owner the receipts, the form's defaults and the stock value", async () => {
    const id = await fragranceId();
    await t.db
      .update(fragrances)
      .set({ oilPrice: 3950, oilSupplier: 'Test Oils' })
      .where(eq(fragrances.id, id));
    await setConcentrateMl(t, id, 100);
    await receive(id, { grams: 1000 });
    await receive(id, { grams: 500, pricePerGram: 2150, discountPercent: 10, importPercent: 2.5 });
    const p = await page(id);
    expect(p.oilReceipts?.map((r) => r.grams)).toEqual([500, 1000]);
    expect(p.oilReceiptDefaults).toEqual({
      supplier: 'Test Oils',
      pricePerGram: 3950,
      discountPercent: 9,
      importPercent: 3,
    });
    // oil: 1 000 g at 3 749.2 + 500 g at 1 983.375 = 4 740 887.5 for 1 500 g, all of it left;
    // concentrate at oil 3 950 so'm/g, valued by its weighed grams: 100 ml at 0.853 g/ml are 85.3 g,
    // and a gram here costs 3 702.335 × 30 % + 105 = 1 215.7005: 103 699
    expect(p.stock.value).toEqual({ oil: 4_740_888, concentrate: 103_699, total: 4_844_587 });
  });

  it('values the concentrate at nothing known without an oil price, and none at 0', async () => {
    const id = await fragranceId();
    await t.db.update(fragrances).set({ oilPrice: null }).where(eq(fragrances.id, id));
    await receive(id);
    expect((await page(id)).stock.value).toEqual({ oil: 374_920, concentrate: null, total: null });
    await setConcentrateMg(t, id, 0);
    expect((await page(id)).stock.value).toEqual({
      oil: 374_920,
      concentrate: 0,
      total: 374_920,
    });
  });
});

describe('the history', () => {
  it('lists receipts, corrections, mixings, counts, bottles filled at handover and returns, newest first', async () => {
    await importBtsPoints(t.db, snapshot);
    await t.db.insert(settings).values({ key: 'giftSample.enabled', value: false });
    const [slug] = await slugsOf(t, 1);
    const id = await fragranceId(slug);
    await setConcentrateMg(t, id, 0);
    const flacon = await consumable(t, 'flacon', 10);
    const box = await consumable(t, 'box', 10);
    await setConsumable(t, flacon.id, 10);
    await setConsumable(t, box.id, 10);
    await setEthanol(1000);
    const r = await receive(id);
    await owner.client.admin.warehouse.correctOilReceipt({
      params: { id: r.id },
      body: { ...RECEIPT, grams: 110, reason: 'Довесили' },
    });
    expect((await mix(id, 30.9)).status).toBe(201);
    const counted = await manager.client.admin.warehouse.countConcentrate({
      params: { id },
      body: { ml: 20.6, expectedMl: 30.9, reason: 'Пролили' },
    });
    expect(counted.status).toBe(200);

    const client = await shopper(
      t,
      { id: 71, first_name: 'Ali', language_code: 'ru' },
      '998901234567',
    );
    await client.cart.addLine({ body: { slug: slug!, ml: 10, qty: 2 } });
    const order = await placeOrder(t, client);
    await pay(t, order.number);
    await fulfilTo(t, order.number, 'handed_to_bts');
    await cancelByStaff(t, order.number, 'not_collected_at_bts');

    const { history } = await page(id);
    expect(history.map((m) => [m.kind, m.oilGrams, m.concentrateMl, m.bottles])).toEqual([
      ['returned', 0, 20.6, [{ ml: 10, change: 2 }]],
      ['sale', 0, -20.6, [{ ml: 10, change: -2 }]],
      ['correction', 0, -10.3, []],
      ['mixing', -9.27, 30.9, []],
      ['oil_receipt_corrected', 10, 0, []],
      ['oil_receipt', 100, 0, []],
    ]);
    expect(history[0]).toMatchObject({
      orderNumber: order.number,
      actorName: manager.staff.name,
      consumables: [
        expect.objectContaining({ consumableId: flacon.id, change: 2 }),
        expect.objectContaining({ consumableId: box.id, change: 2 }),
      ],
    });
    expect(history[1]!.consumables.map((c) => c.change)).toEqual([-2, -2]);
    expect(history[2]).toMatchObject({
      reason: 'Пролили',
      source: 'stock',
      actorName: manager.staff.name,
    });
    expect(history[3]!.consumables).toEqual([
      expect.objectContaining({ nameRu: 'Спирт', unit: 'g', change: -17 }),
    ]);
    expect(history[4]).toMatchObject({
      reason: 'Довесили',
      invoice: 'INV-0001',
      supplier: 'Test Oils',
      actorName: owner.staff.name,
    });
    // the moves add up to the balances
    const moves = await t.db.select().from(stockMoves).where(eq(stockMoves.fragranceId, id));
    expect(moves.reduce((a, m) => a + m.oilMg, 0)).toBe(100_730);
    expect((await page(id)).stock.oilGrams).toBe(100.73);
    expect(moves.reduce((a, m) => a + m.concentrateMg, 0)).toBe(await concentrateMg(t, id));
  });

  it("records the fragrance form's counts as counts from the form", async () => {
    // a new fragrance starts at the default density setting: the real 0.853 here
    await t.db.delete(settings).where(eq(settings.key, 'cost.liquid.defaultDensity'));
    const created = await owner.client.admin.catalog.fragrances.create({ body: formInput(51.5) });
    if (created.status !== 201) throw new Error(`create ${created.status}`);
    const f = created.body;
    const updated = await owner.client.admin.catalog.fragrances.update({
      params: { id: f.id },
      body: formInput(82.4, 51.5),
    });
    expect(updated.status).toBe(200);
    const { history } = await page(f.id);
    expect(history.map((m) => [m.kind, m.source, m.concentrateMl, m.actorName])).toEqual([
      ['correction', 'form', 30.899, owner.staff.name],
      ['correction', 'form', 51.501, owner.staff.name],
    ]);
  });
});

describe('the spirit comes in litres or kilograms (V2 TZ, ADR 0046)', () => {
  const spirit = () => consumable(t, 'ethanol');
  const receive = async (id: number, body: object) =>
    owner.client.admin.consumables.receive({ params: { id }, body: body as never });

  beforeEach(async () => {
    // the TZ's constant 0.807 g/ml, not the calculator's 1
    await t.db.delete(settings).where(eq(settings.key, 'cost.liquid.ethanolDensity'));
    await t.db.update(consumables).set({ onHand: 0 }).where(eq(consumables.use, 'ethanol'));
  });

  it('takes litres at 0.807 g/ml: 10 l are 8 070 g, the history line carries the grams', async () => {
    const { id } = await spirit();
    expect((await receive(id, { litres: 10, note: 'Канистра' })).status).toBe(201);
    expect((await spirit()).onHand).toBe(8070);
    const [move] = await t.db.select().from(stockMoves).orderBy(desc(stockMoves.id)).limit(1);
    expect(move?.consumables).toEqual({ [id]: 8070 });
  });

  it('takes kilograms as they are: 5 kg are 5 000 g', async () => {
    const { id } = await spirit();
    expect((await receive(id, { kg: 5 })).status).toBe(201);
    expect((await spirit()).onHand).toBe(5000);
  });

  it('refuses what the balance cannot hold or less than a gram, and writes nothing', async () => {
    const { id } = await spirit();
    // 3 000 000 kg are 3e9 g: past the cap every count keeps (1e8) and past the 32-bit column
    for (const body of [{ kg: 3_000_000 }, { litres: 200_000 }, { litres: 0.0005 }]) {
      const res = await receive(id, body);
      expect(res.status, JSON.stringify(body)).toBe(409);
      expect(res.body).toMatchObject({ code: 'invalid' });
    }
    expect((await spirit()).onHand).toBe(0);
  });

  it('refuses litres on a piece item and two quantities at once, and writes nothing', async () => {
    const flacon = await consumable(t, 'flacon', 10);
    const before = flacon.onHand;
    const piece = await receive(flacon.id, { litres: 1 });
    expect(piece.status).toBe(409);
    expect(piece.body).toMatchObject({ code: 'wrong_unit' });
    expect((await consumable(t, 'flacon', 10)).onHand).toBe(before);
    const { id } = await spirit();
    await expect(receive(id, { quantity: 100, litres: 1 })).rejects.toThrow(/got: 400/);
    expect((await spirit()).onHand).toBe(0);
  });
});

describe('the weighing day (V2 TZ, ADR 0046)', () => {
  const flag = (id: number) =>
    t.db.update(fragrances).set({ needsWeighing: true }).where(eq(fragrances.id, id));

  it('takes a count in grams as weighed: the grams are exact, the flag clears, the move says grams', async () => {
    const id = await fragranceId();
    await setConcentrateMg(t, id, 100_000);
    await flag(id);
    expect((await page(id)).stock.needsWeighing).toBe(true);
    const res = await owner.client.admin.warehouse.countConcentrate({
      params: { id },
      body: { grams: 123.456, expectedMg: 100_000, reason: 'Взвешивание' },
    });
    expect(res.status).toBe(200);
    const { stock, history } = await page(id);
    expect(stock).toMatchObject({ concentrateMg: 123_456, needsWeighing: false });
    expect(history[0]).toMatchObject({ kind: 'correction', concentrateMg: 23_456 });
  });

  it('counts the net of a weighing with a tare: gross 1000.5 g less 250.25 g is 750.25 g, and the history says how it was weighed', async () => {
    const id = await fragranceId();
    await setConcentrateMg(t, id, 100_000);
    const res = await owner.client.admin.warehouse.countConcentrate({
      params: { id },
      body: { grams: 1000.5, tareGrams: 250.25, expectedMg: 100_000, reason: 'Взвешивание' },
    });
    expect(res.status).toBe(200);
    expect((await page(id)).stock.concentrateMg).toBe(750_250);
    const [move] = await t.db
      .select()
      .from(stockMoves)
      .where(and(eq(stockMoves.fragranceId, id), eq(stockMoves.kind, 'correction')));
    expect(move).toMatchObject({ concentrateMg: 650_250 });
    expect(move?.details).toMatchObject({ source: 'stock', grossMg: 1_000_500, tareMg: 250_250 });
    const [audit] = await audits('warehouse.concentrate_corrected');
    expect(audit?.payload).toMatchObject({
      concentrateMg: [100_000, 750_250],
      grossMg: 1_000_500,
      tareMg: 250_250,
    });
  });

  it('counts a plain weighing as before: no tare, no gross or tare in the record', async () => {
    const id = await fragranceId();
    await setConcentrateMg(t, id, 100_000);
    const res = await owner.client.admin.warehouse.countConcentrate({
      params: { id },
      body: { grams: 123.456, expectedMg: 100_000, reason: 'Взвешивание' },
    });
    expect(res.status).toBe(200);
    expect((await page(id)).stock.concentrateMg).toBe(123_456);
    const [audit] = await audits('warehouse.concentrate_corrected');
    expect(audit?.payload).not.toHaveProperty('tareMg');
    expect(audit?.payload).not.toHaveProperty('grossMg');
  });

  it('refuses a tare above the weighed grams and a tare with ml, and writes nothing', async () => {
    const id = await fragranceId();
    await setConcentrateMg(t, id, 100_000);
    for (const body of [
      { grams: 100, tareGrams: 100.001 },
      { ml: 10, tareGrams: 5 },
    ]) {
      await expect(
        owner.client.admin.warehouse.countConcentrate({
          params: { id },
          body: { ...body, reason: 'Взвешивание' } as never,
        }),
      ).rejects.toThrow(/got: 400/);
    }
    expect((await page(id)).stock.concentrateMg).toBe(100_000);
  });

  it('answers a stale count with the milligrams as they are now, so the editor can retry exactly', async () => {
    const id = await fragranceId();
    await setConcentrateMg(t, id, 100_000);
    const res = await owner.client.admin.warehouse.countConcentrate({
      params: { id },
      body: { grams: 90, expectedMg: 99_999, reason: 'Взвешивание' },
    });
    expect(res.status).toBe(409);
    expect(res.status === 409 && res.body).toMatchObject({ code: 'changed', currentMg: 100_000 });
    expect((await page(id)).stock.concentrateMg).toBe(100_000);
  });

  it('refuses a count with both ml and grams, or with neither', async () => {
    const id = await fragranceId();
    for (const body of [{}, { ml: 10, grams: 8 }]) {
      await expect(
        owner.client.admin.warehouse.countConcentrate({
          params: { id },
          body: { ...body, reason: 'Взвешивание' } as never,
        }),
      ).rejects.toThrow(/got: 400/);
    }
  });

  it('is cleared by a count saved from the fragrance form as well, and by nothing else', async () => {
    const created = await owner.client.admin.catalog.fragrances.create({ body: formInput(51.5) });
    if (created.status !== 201) throw new Error(`create ${created.status}`);
    const id = created.body.id;
    await flag(id);
    // a save that does not change the count leaves it
    await owner.client.admin.catalog.fragrances.update({
      params: { id },
      body: formInput(51.5, 51.5),
    });
    expect((await page(id)).stock.needsWeighing).toBe(true);
    // a changed count is a weighed one
    await owner.client.admin.catalog.fragrances.update({
      params: { id },
      body: formInput(40, 51.5),
    });
    expect((await page(id)).stock.needsWeighing).toBe(false);
  });
});

describe("a fragrance's own low-oil threshold (the customer, 2026-12-06)", () => {
  const create = async () => {
    const created = await owner.client.admin.catalog.fragrances.create({ body: formInput(0) });
    if (created.status !== 201) throw new Error(`create ${created.status}`);
    await t.db.update(fragrances).set({ oilMg: 100_000 }).where(eq(fragrances.id, created.body.id));
    return created.body;
  };
  const save = (id: number, lowOilGrams?: number | null) =>
    owner.client.admin.catalog.fragrances.update({
      params: { id },
      body: { ...formInput(0, 0), ...(lowOilGrams === undefined ? {} : { lowOilGrams }) },
    });

  it('overrides the setting for that fragrance only, null goes back to the setting, and it is audited', async () => {
    const f = await create();
    // no threshold of its own: the setting's 300 g, so 100 g is low
    expect((await page(f.id)).stock).toMatchObject({
      oilGrams: 100,
      lowOilGrams: 300,
      oilLevel: 'low',
    });
    expect(f.lowOilGrams).toBeNull();

    const res = await save(f.id, 50);
    expect(res.status === 200 && res.body.lowOilGrams).toBe(50);
    expect((await page(f.id)).stock).toMatchObject({ lowOilGrams: 50, oilLevel: 'ok' });
    const [changed] = await audits('catalog.fragrance_updated');
    expect(changed?.payload).toMatchObject({ changed: expect.arrayContaining(['lowOilGrams']) });

    // a save that does not carry it leaves it alone (the import, an older form)
    await save(f.id);
    expect((await page(f.id)).stock.lowOilGrams).toBe(50);

    await save(f.id, null);
    expect((await page(f.id)).stock).toMatchObject({ lowOilGrams: 300, oilLevel: 'low' });
  });

  it('refuses a threshold under 1 g or with a fraction, and writes nothing', async () => {
    const f = await create();
    for (const lowOilGrams of [0, -5, 1.5]) {
      await expect(save(f.id, lowOilGrams), String(lowOilGrams)).rejects.toThrow(/got: 400/);
    }
    expect((await page(f.id)).stock.lowOilGrams).toBe(300);
  });
});

describe("a fragrance's measured density (V2 TZ, ADR 0046)", () => {
  const create = async () => {
    // a new fragrance starts at the default density setting: the real 0.853 here
    await t.db.delete(settings).where(eq(settings.key, 'cost.liquid.defaultDensity'));
    const created = await owner.client.admin.catalog.fragrances.create({ body: formInput(51.5) });
    if (created.status !== 201) throw new Error(`create ${created.status}`);
    return created.body;
  };

  it('is typed in g/ml on the card: it turns «estimate» into «measured», keeps the grams, moves the ml, audits', async () => {
    const f = await create();
    expect(f.stock).toMatchObject({ densityMgPerMl: 853, densitySource: 'estimate' });
    const res = await owner.client.admin.catalog.fragrances.update({
      params: { id: f.id },
      body: { ...formInput(51.5, 51.5), densityGPerMl: 0.9 },
    });
    expect(res.status).toBe(200);
    // the grams stay (43 930 mg); the ml is mg ÷ the new density: 43.930 g ÷ 0.9 = 48.811 ml
    expect(res.status === 200 && res.body.stock).toMatchObject({
      concentrateMg: 43_930,
      concentrateMl: 48.811,
      densityMgPerMl: 900,
      densitySource: 'measured',
    });
    const [changed] = await audits('catalog.fragrance_updated');
    expect(changed?.payload).toMatchObject({ density: [0.853, 0.9] });
    // a bottle of 10 ml now takes 10.3 × 0.9 = 9.27 g: 4 bottles of 10 ml from 43.93 g
    expect((await page(f.id)).stock.bottles.find((b) => b.ml === 10)?.available).toBe(4);
  });

  it('refuses a density outside 0.7 to 1.1 and one with more than three decimals, and writes nothing', async () => {
    const f = await create();
    for (const densityGPerMl of [0.69, 1.11, 0.8534]) {
      // the body schema refuses it before the route: a 400 the typed client reports as an error
      await expect(
        owner.client.admin.catalog.fragrances.update({
          params: { id: f.id },
          body: { ...formInput(51.5, 51.5), densityGPerMl },
        }),
        String(densityGPerMl),
      ).rejects.toThrow(/got: 400/);
    }
    expect((await page(f.id)).stock).toMatchObject({
      densityMgPerMl: 853,
      densitySource: 'estimate',
    });
  });

  it('converts a count typed in the same save at the new density, so the ml shown are the ml typed', async () => {
    const f = await create();
    const res = await owner.client.admin.catalog.fragrances.update({
      params: { id: f.id },
      body: { ...formInput(200, 51.5), densityGPerMl: 0.9 },
    });
    expect(res.status).toBe(200);
    // 200 ml at 0.9 g/ml = 180 000 mg, not 200 × 0.853
    expect(res.status === 200 && res.body.stock).toMatchObject({
      concentrateMg: 180_000,
      concentrateMl: 200,
      densityMgPerMl: 900,
    });
    // the audit's «after» is the 200 ml typed, at the density saved with it (not 211.02 at 0.853)
    const [changed] = await audits('catalog.fragrance_updated');
    expect(changed?.payload).toMatchObject({ concentrateMl: [51.501, 200], density: [0.853, 0.9] });
  });

  it('is left alone by a save that does not carry it (the import, an older form)', async () => {
    const f = await create();
    await owner.client.admin.catalog.fragrances.update({
      params: { id: f.id },
      body: { ...formInput(51.5, 51.5), densityGPerMl: 0.9 },
    });
    const res = await owner.client.admin.catalog.fragrances.update({
      params: { id: f.id },
      body: formInput(51.5, 48.811),
    });
    expect(res.status).toBe(200);
    expect(res.status === 200 && res.body.stock).toMatchObject({
      densityMgPerMl: 900,
      densitySource: 'measured',
    });
  });
});

describe('the stock page', () => {
  it("shows each fragrance's oil in ml, warns from the low-oil setting, and filters by it", async () => {
    const [a, b] = await slugsOf(t, 2);
    const low = await fragranceId(a);
    const ok = await fragranceId(b);
    await receive(low, { grams: 200 });
    await receive(ok, { grams: 400 });
    const res = await manager.client.admin.stock.list({ query: { pageSize: 50 } });
    if (res.status !== 200) throw new Error('stock');
    expect(res.body.lowOilGrams).toBe(300);
    const oilOf = (fid: number) => res.body.fragrances.find((o) => o.fragranceId === fid);
    expect(oilOf(low)).toMatchObject({ oilGrams: 200, oilLevel: 'low', value: null });
    expect(oilOf(ok)).toMatchObject({ oilGrams: 400, oilLevel: 'ok' });

    const filtered = await manager.client.admin.stock.list({
      query: { filter: 'oilLow', pageSize: 50 },
    });
    if (filtered.status !== 200) throw new Error('stock');
    const ids = new Set(filtered.body.fragrances.map((r) => r.fragranceId));
    expect(ids.has(low)).toBe(true);
    expect(ids.has(ok)).toBe(false);
    expect(filtered.body.sets).toEqual([]); // the Discovery sets have no oil
  });

  it('asks a reason for a concentrate count', async () => {
    const id = await fragranceId();
    const res = await fetch(`${t.baseUrl}/admin/warehouse/fragrances/${id}/concentrate`, {
      method: 'PUT',
      headers: { cookie: manager.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ ml: 3 }),
    });
    expect(res.status).toBe(400);
    const done = await manager.client.admin.warehouse.countConcentrate({
      params: { id },
      body: { ml: 3, reason: 'Пересчёт' },
    });
    expect(done.status).toBe(200);
    const [row] = await audits('warehouse.concentrate_corrected');
    expect(row?.payload).toMatchObject({ reason: 'Пересчёт', concentrateMl: [1000, 3] });
  });

  it('shows the concentrate in grams: the truth is the mg, the ml is mg ÷ density (V2 TZ, ADR 0046)', async () => {
    const id = await fragranceId();
    // the seed's 1 000 ml at the default density 0.853 g/ml
    const stock = (await page(id)).stock;
    expect(stock).toMatchObject({
      concentrateGrams: 853,
      concentrateMg: 853_000,
      concentrateMl: 1000,
      densityMgPerMl: 853,
      densitySource: 'estimate',
    });
    // the liquid settings no longer decide what the concentrate weighs
    await t.db
      .update(settings)
      .set({ value: 0.98 })
      .where(eq(settings.key, 'cost.liquid.defaultDensity'));
    await t.db
      .update(settings)
      .set({ value: 0.8 })
      .where(eq(settings.key, 'cost.liquid.ethanolDensity'));
    expect((await page(id)).stock.concentrateGrams).toBe(853);
    const list = await owner.client.admin.stock.list({ query: {} });
    expect(
      list.status === 200 && list.body.fragrances.find((f) => f.fragranceId === id),
    ).toMatchObject({ concentrateGrams: 853 });
  });
});

describe('an oil count (customer, 2026-12-04)', () => {
  it('replaces the balance with the grams weighed, as a correction move, audited with the reason', async () => {
    const id = await fragranceId();
    await receive(id); // 100 g
    const res = await manager.client.admin.warehouse.countOil({
      params: { id },
      body: { grams: 96.5, expectedGrams: 100, reason: 'Взвесили' },
    });
    expect(res.status).toBe(200);
    expect(res.status === 200 && res.body.stock.oilGrams).toBe(96.5);
    const [row] = await audits('warehouse.oil_corrected');
    expect(row?.payload).toMatchObject({ reason: 'Взвесили', oilGrams: [100, 96.5] });
    const moves = await t.db.select().from(stockMoves).where(eq(stockMoves.fragranceId, id));
    expect(moves.find((m) => m.kind === 'correction')).toMatchObject({
      oilMg: -3500,
      reason: 'Взвесили',
    });
  });

  it('answers 409 changed with the balance now when it moved, and writes nothing for the same count', async () => {
    const id = await fragranceId();
    await receive(id);
    const stale = await owner.client.admin.warehouse.countOil({
      params: { id },
      body: { grams: 50, expectedGrams: 0, reason: 'Взвесили' },
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'changed', currentGrams: 100 });
    const same = await owner.client.admin.warehouse.countOil({
      params: { id },
      body: { grams: 100, reason: 'Взвесили' },
    });
    expect(same.status).toBe(200);
    expect(await audits('warehouse.oil_corrected')).toHaveLength(0);
  });

  it('needs a reason, at most three decimals, and a known fragrance', async () => {
    const id = await fragranceId();
    const noReason = await fetch(`${t.baseUrl}/admin/warehouse/fragrances/${id}/oil`, {
      method: 'PUT',
      headers: { cookie: manager.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ grams: 3 }),
    });
    expect(noReason.status).toBe(400);
    const fine = await fetch(`${t.baseUrl}/admin/warehouse/fragrances/${id}/oil`, {
      method: 'PUT',
      headers: { cookie: manager.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ grams: 1.2345, reason: 'Взвесили' }),
    });
    expect(fine.status).toBe(400);
    const missing = await manager.client.admin.warehouse.countOil({
      params: { id: 999_999 },
      body: { grams: 1, reason: 'Взвесили' },
    });
    expect(missing.status).toBe(404);
  });
});

describe('set assembly (ADR 0043)', () => {
  it("packs boxes from the five fragrances' concentrate, a flacon per vial, a move per fragrance", async () => {
    const five = await readComposition(t.db, 'discovery');
    expect(five).toHaveLength(5);
    const flacon = await consumable(t, 'flacon', 10);
    await setConsumable(t, flacon.id, 20);
    const before = await setOnHand(10);
    const res = await assemble(10, 2);
    // two vials of 10 ml from each: 2 × 10.3 = 20.6 ml; ten flacons in all
    expect(res.status === 201 && res.body).toEqual({
      concentrateMl: 20.6,
      flacons: 10,
      onHand: before + 2,
    });
    for (const f of five) expect(await concentrateMg(t, f.id)).toBe(853_000 - 2 * 8_786);
    expect((await consumable(t, 'flacon', 10)).onHand).toBe(10);
    const moves = await t.db.select().from(stockMoves).where(eq(stockMoves.kind, 'set_assembly'));
    expect(moves.map((m) => m.fragranceId).sort()).toEqual(five.map((f) => f.id).sort());
    expect(moves[0]).toMatchObject({
      concentrateMg: -2 * 8_786,
      bottles: { 10: -2 },
      consumables: { [flacon.id]: -2 },
      details: { set: { vialMl: 10, quantity: 2 } },
      actorId: manager.staff.id,
    });
    expect((await page(five[0]!.id)).history[0]).toMatchObject({
      kind: 'set_assembly',
      set: { vialMl: 10, quantity: 2 },
    });
    const [audit] = await audits('warehouse.set_assembled');
    expect(audit).toMatchObject({ actorId: manager.staff.id, targetId: 'discovery' });
    expect(audit?.payload).toMatchObject({
      vialMl: 10,
      quantity: 2,
      onHand: [before, before + 2],
      concentrateMl: 20.6,
      flacons: 10,
    });
  });

  it("packs a pair of 30 ml vials: 30.9 ml from each fragrance, a 30 ml flacon per vial, the owner's set row", async () => {
    const ids = (await t.db.select({ id: fragrances.id }).from(fragrances).limit(2)).map(
      (f) => f.id,
    );
    const made = await owner.client.admin.sets.create({
      body: { name: { ru: 'Пара', uz: 'Juftlik' }, vialMl: 30, price: 199_000, composition: ids },
    });
    if (made.status !== 201) throw new Error(`create ${made.status}`);
    const flacon = await consumable(t, 'flacon', 30);
    await setConsumable(t, flacon.id, 10);
    const res = await assembleKey(made.body.key, 1);
    // one 30 ml vial from each: 30 × 1.03 = 30.9 ml; two flacons in all
    expect(res.status === 201 && res.body).toEqual({ concentrateMl: 30.9, flacons: 2, onHand: 1 });
    // three times the 10 ml fill (8 786 mg at the calculator's density)
    for (const id of ids) expect(await concentrateMg(t, id)).toBe(853_000 - 3 * 8_786);
    expect((await consumable(t, 'flacon', 30)).onHand).toBe(8);
    const [audit] = await audits('warehouse.set_assembled');
    expect(audit).toMatchObject({ targetId: made.body.key });
    expect(audit?.payload).toMatchObject({ vialMl: 30, quantity: 1, flacons: 2 });
  });

  it('refuses when a fragrance is short of free concentrate, naming the first in the set; the reserve stays', async () => {
    await importBtsPoints(t.db, snapshot);
    await t.db.insert(settings).values({ key: 'giftSample.enabled', value: false });
    const five = await readComposition(t.db, 'discovery');
    // the third holds 15 ml
    await setConcentrateMl(t, five[2]!.id, 15);
    const before = await setOnHand(10);
    const res = await assemble(10, 2);
    expect(res.status).toBe(409);
    expect(res.status === 409 && res.body).toEqual({
      code: 'concentrate_short',
      fragrance: five[2]!.name,
      neededMl: 20.6,
      balanceMl: 15,
      shortMl: 5.6,
    });
    expect(await setOnHand(10)).toBe(before);
    expect(await concentrateMg(t, five[0]!.id)).toBe(853_000);
    expect(await audits('warehouse.set_assembled')).toHaveLength(0);

    // an order holding a 10 ml of the first leaves 20.6 of its 30.9 ml free: two boxes, not three
    await setConcentrateMl(t, five[2]!.id, 1000);
    await setConcentrateMl(t, five[0]!.id, 30.9);
    const client = await shopper(
      t,
      { id: 71, first_name: 'Ali', language_code: 'ru' },
      '998901234567',
    );
    await client.cart.addLine({ body: { slug: five[0]!.slug, ml: 10, qty: 1 } });
    await placeOrder(t, client);
    const three = await assemble(10, 3, owner);
    expect(three.status === 409 && three.body).toMatchObject({
      code: 'concentrate_short',
      fragrance: five[0]!.name,
      balanceMl: 20.6,
    });
    expect((await assemble(10, 2, owner)).status).toBe(201);
  });

  it('never stops for short flacons: the count stops at zero and asks for a recount', async () => {
    const flacon = await consumable(t, 'flacon', 5);
    await setConsumable(t, flacon.id, 3);
    const res = await assemble(5, 1);
    expect(res.status === 201 && res.body).toMatchObject({ concentrateMl: 5.15, flacons: 3 });
    const after = await consumable(t, 'flacon', 5);
    expect([after.onHand, after.needsRecount]).toEqual([0, true]);
    const moves = await t.db.select().from(stockMoves).where(eq(stockMoves.kind, 'set_assembly'));
    const short = moves.filter((m) => (m.details as { short?: unknown }).short);
    expect(short).toHaveLength(2);
    expect(short[0]!.details).toMatchObject({ short: { consumables: { [flacon.id]: 1 } } });
  });

  it('is refused while the set is not five (422)', async () => {
    await t.db
      .delete(discoverySetItems)
      .where(and(eq(discoverySetItems.setKey, 'discovery-5'), eq(discoverySetItems.position, 1)));
    const res = await assemble(5, 1);
    expect(res.status === 422 && res.body).toMatchObject({ code: 'invalid' });
    const raw = await fetch(`${t.baseUrl}/admin/warehouse/sets/10/assemblies`, {
      method: 'POST',
      headers: { cookie: manager.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ quantity: 0 }),
    });
    expect(raw.status).toBe(400);
  });
});

describe('consumables (ADR 0043)', () => {
  const items = async (as = manager) => {
    const res = await as.client.admin.consumables.list();
    if (res.status !== 200) throw new Error(`consumables ${res.status}`);
    return res.body.items;
  };

  it('lists the seeded flacons and boxes by ml, then the spirit', async () => {
    const list = await items();
    expect(list.map((i) => [i.use, i.ml, i.unit, i.nameRu, i.nameUz])).toEqual([
      ['flacon', 5, 'pcs', 'Флакон 5 мл', 'Flakon 5 ml'],
      ['flacon', 10, 'pcs', 'Флакон 10 мл', 'Flakon 10 ml'],
      ['flacon', 30, 'pcs', 'Флакон 30 мл', 'Flakon 30 ml'],
      ['flacon', 50, 'pcs', 'Флакон 50 мл', 'Flakon 50 ml'],
      ['box', 10, 'pcs', 'Коробка 10 мл', 'Quti 10 ml'],
      ['box', 30, 'pcs', 'Коробка 30 мл', 'Quti 30 ml'],
      ['box', 50, 'pcs', 'Коробка 50 мл', 'Quti 50 ml'],
      ['ethanol', null, 'g', 'Спирт', 'Spirt'],
    ]);
    // the seed's placeholder counts, flagged as ours (ADR 0043)
    expect(list.every((i) => i.onHand > 0 && i.isPlaceholder && !i.needsRecount)).toBe(true);
  });

  it('adds, renames and archives an item, all audited; a use and ml is one active item', async () => {
    const tape = await owner.client.admin.consumables.create({
      body: {
        nameRu: 'Лента',
        nameUz: 'Lenta',
        unit: 'pcs',
        use: 'other',
        ml: null,
        lowThreshold: 5,
      },
    });
    expect(tape.status === 201 && tape.body).toMatchObject({
      nameRu: 'Лента',
      onHand: 0,
      lowThreshold: 5,
      level: 'zero',
      archived: false,
    });
    const flacon = {
      nameRu: 'Флакон 10 мл (новый)',
      nameUz: 'Flakon 10 ml',
      unit: 'pcs',
      use: 'flacon',
      ml: 10,
      lowThreshold: 10,
    } as const;
    const twice = await manager.client.admin.consumables.create({ body: flacon });
    expect(twice.status === 409 && twice.body).toEqual({ code: 'link_taken', fields: ['ml'] });

    const old = await consumable(t, 'flacon', 10);
    const archived = await manager.client.admin.consumables.update({
      params: { id: old.id },
      body: { nameRu: old.nameRu, nameUz: old.nameUz, lowThreshold: 0, archived: true },
    });
    expect(archived.status === 200 && archived.body.archived).toBe(true);
    const fresh = await manager.client.admin.consumables.create({ body: flacon });
    expect(fresh.status).toBe(201);
    // the archived one can't come back while the new one is active
    const back = await manager.client.admin.consumables.update({
      params: { id: old.id },
      body: { nameRu: old.nameRu, nameUz: old.nameUz, lowThreshold: 0, archived: false },
    });
    expect(back.status === 409 && back.body.code).toBe('link_taken');
    // archived items list last
    expect((await items()).at(-1)).toMatchObject({ id: old.id, archived: true });

    expect((await audits('consumable.created')).map((a) => a.actorId)).toEqual([
      owner.staff.id,
      manager.staff.id,
    ]);
    const [updated] = await audits('consumable.updated');
    // both names, so the audit reads in the panel's language (CLAUDE.md: bilingual everything)
    expect(updated?.payload).toMatchObject({
      nameRu: expect.any(String),
      nameUz: expect.any(String),
      changes: { archived: [false, true], lowThreshold: [20, 0] },
    });

    // the link must fit the use (the schema)
    for (const body of [
      { ...flacon, ml: null },
      { ...flacon, ml: 15 },
      { ...flacon, use: 'box', ml: 5 },
      {
        nameRu: 'Спирт 2',
        nameUz: 'Spirt 2',
        unit: 'pcs',
        use: 'ethanol',
        ml: null,
        lowThreshold: 0,
      },
      { nameRu: 'X', nameUz: 'X', unit: 'pcs', use: 'other', ml: 10, lowThreshold: 0 },
    ]) {
      const res = await fetch(`${t.baseUrl}/admin/consumables`, {
        method: 'POST',
        headers: { cookie: owner.cookie, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  it('receives and counts with a reason; a stale count is 409; the history keeps notes and reasons', async () => {
    const box = await consumable(t, 'box', 30);
    // from a count of 0, not the seed's placeholder
    await setConsumable(t, box.id, 0);
    const got = await manager.client.admin.consumables.receive({
      params: { id: box.id },
      body: { quantity: 100, note: 'Поставщик А' },
    });
    expect(got.status === 201 && got.body).toMatchObject({ onHand: 100, level: 'ok' });
    const counted = await manager.client.admin.consumables.count({
      params: { id: box.id },
      body: { onHand: 20, expected: 100, reason: 'Пересчёт' },
    });
    // at the threshold (20): low
    expect(counted.status === 200 && counted.body).toMatchObject({
      onHand: 20,
      level: 'low',
      isPlaceholder: false,
    });
    const stale = await owner.client.admin.consumables.count({
      params: { id: box.id },
      body: { onHand: 50, expected: 100, reason: 'Пересчёт' },
    });
    expect(stale.status === 409 && stale.body).toEqual({ code: 'changed', current: 20 });

    const history = await owner.client.admin.consumables.history({ params: { id: box.id } });
    if (history.status !== 200) throw new Error('history');
    expect(history.body.item).toMatchObject({ id: box.id, onHand: 20 });
    expect(
      history.body.moves.map((m) => [
        m.kind,
        m.fragranceId,
        m.consumables[0]?.change,
        m.reason,
        m.note,
      ]),
    ).toEqual([
      ['consumable_corrected', null, -80, 'Пересчёт', null],
      ['consumable_received', null, 100, null, 'Поставщик А'],
    ]);
    const [received] = await audits('consumable.received');
    expect(received).toMatchObject({ actorId: manager.staff.id, targetType: 'consumable' });
    expect(received?.payload).toMatchObject({
      nameRu: 'Коробка 30 мл',
      nameUz: 'Quti 30 ml',
      quantity: 100,
      onHand: [0, 100],
      note: 'Поставщик А',
    });
    const [fixed] = await audits('consumable.corrected');
    expect(fixed?.payload).toMatchObject({
      nameRu: 'Коробка 30 мл',
      nameUz: 'Quti 30 ml',
      onHand: [100, 20],
      reason: 'Пересчёт',
    });
  });

  it('a count that changes nothing clears «Пересчитайте» and moves nothing', async () => {
    const flacon = await consumable(t, 'flacon', 50);
    await t.db
      .update(consumables)
      .set({ needsRecount: true, onHand: 0 })
      .where(eq(consumables.id, flacon.id));
    const res = await manager.client.admin.consumables.count({
      params: { id: flacon.id },
      body: { onHand: 0, reason: 'Пересчитали, ноль' },
    });
    expect(res.status === 200 && res.body).toMatchObject({ onHand: 0, needsRecount: false });
    expect(await t.db.select().from(stockMoves)).toEqual([]);
    expect(await audits('consumable.corrected')).toHaveLength(1);
  });

  it('needs a session, a reason and a known item', async () => {
    expect((await t.client.admin.consumables.list()).status).toBe(401);
    const box = await consumable(t, 'box', 10);
    const noReason = await fetch(`${t.baseUrl}/admin/consumables/${box.id}/counts`, {
      method: 'POST',
      headers: { cookie: manager.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ onHand: 3, reason: ' ' }),
    });
    expect(noReason.status).toBe(400);
    const zero = await fetch(`${t.baseUrl}/admin/consumables/${box.id}/receipts`, {
      method: 'POST',
      headers: { cookie: manager.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ quantity: 0 }),
    });
    expect(zero.status).toBe(400);
    const missing = { params: { id: 9999 } };
    expect(
      (await manager.client.admin.consumables.receive({ ...missing, body: { quantity: 1 } }))
        .status,
    ).toBe(404);
    expect(
      (
        await manager.client.admin.consumables.count({
          ...missing,
          body: { onHand: 1, reason: 'x' },
        })
      ).status,
    ).toBe(404);
    expect((await manager.client.admin.consumables.history(missing)).status).toBe(404);
    expect(
      (
        await manager.client.admin.consumables.update({
          ...missing,
          body: { nameRu: 'x', nameUz: 'x', lowThreshold: 0, archived: false },
        })
      ).status,
    ).toBe(404);
  });
});

describe('the Excel export', () => {
  it('has the stock, the consumables and the whole history; values for the owner only', async () => {
    const id = await fragranceId();
    await setConcentrateMg(t, id, 0);
    await receive(id);
    await setEthanol(1000);
    expect((await mix(id, 30.9)).status).toBe(201);
    const name = (await page(id)).name;

    const res = await fetch(`${t.baseUrl}/admin/warehouse/export?lang=ru`, {
      headers: { cookie: owner.cookie },
    });
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Склад', 'Расходники', 'История']);
    const stock = wb.worksheets[0]!;
    expect((stock.getRow(1).values as unknown[]).slice(1)).toEqual([
      'Аромат',
      'Масло, г',
      'Концентрат, г',
      'Концентрат, ≈ мл',
      'В резерве, ≈ мл',
      'Свободно, ≈ мл',
      'Масло по себестоимости',
      'Концентрат по себестоимости',
      'Всего',
    ]);
    const row = stock.getSheetValues().find((v) => Array.isArray(v) && v[1] === name) as
      unknown[] | undefined;
    // 100 − 9.27 g of oil; 30.9 ml of concentrate, none held
    expect(row?.slice(2, 7)).toEqual([90.73, 26.358, 30.9, 0, 30.9]);

    const items = wb.worksheets[1]!;
    expect((items.getRow(1).values as unknown[]).slice(1)).toEqual([
      'Расходник',
      'Ед.',
      'На складе',
      'Мало при',
      'Состояние',
    ]);
    expect(items.rowCount).toBe(9);
    const spirit = items.getSheetValues().find((v) => Array.isArray(v) && v[1] === 'Спирт') as
      unknown[] | undefined;
    // 30.9 ml weigh 26.358 g, 9.27 g of it oil: 17.088 g of spirit → 17; the seed's threshold is 807 g
    expect(spirit?.slice(1, 5)).toEqual(['Спирт', 'г', 983, 807]);

    const history = wb.worksheets[2]!;
    expect(history.rowCount).toBe(3); // header, the mixing, the receipt
    const headers = (history.getRow(1).values as unknown[]).slice(1);
    const mixing = (history.getRow(2).values as unknown[]).slice(1);
    expect(mixing[headers.indexOf('Операция')]).toBe('Приготовлен концентрат');
    // the mixing made 30.9 ml = 26.358 g at 0.853 g/ml
    expect(mixing[headers.indexOf('Концентрат, г')]).toBe(26.358);
    expect(mixing[headers.indexOf('Концентрат, ≈ мл')]).toBe(30.9);
    expect(mixing[headers.indexOf('Расходники')]).toBe('Спирт -17');

    // a manager's file has no values
    const theirs = await fetch(`${t.baseUrl}/admin/warehouse/export?lang=uz`, {
      headers: { cookie: manager.cookie },
    });
    expect(theirs.status).toBe(200);
    const mb = new ExcelJS.Workbook();
    await mb.xlsx.load(await theirs.arrayBuffer());
    expect((mb.worksheets[0]!.getRow(1).values as unknown[]).slice(1)).toHaveLength(6);
    // nor the invoice and supplier in the history sheet: the document cell of the oil receipt is empty
    const theirHistory = mb.worksheets[2]!;
    const documentColumn = (theirHistory.getRow(1).values as unknown[]).indexOf('Hujjat');
    expect(documentColumn).toBeGreaterThan(0);
    const cells = [2, 3].map((n) => theirHistory.getRow(n).getCell(documentColumn).value ?? '');
    expect(cells).toEqual(['', '']);
    expect(await audits('warehouse.exported')).toHaveLength(2);
  });
});
