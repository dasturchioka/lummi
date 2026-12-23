import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { auditLog, cartLines, discoverySet, eq, inArray, orderLines, volumes } from '@lummi/db';
import { readLiquidStock } from '../src/catalog/catalog.service';
import { fragranceIdOf, setConcentrateMg } from './harness/stock';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { giftSampleOff } from './harness/gift-sample';
import { orderBody, samarkandPoint, shopper, slugs as slugsOf } from './harness/orders';
import type { StaffSession, TestApp } from './harness/test-app';
import { createTestApp } from './harness/test-app';
import type { TestUser } from './harness/sign-init-data';

/**
 * Constructor sets (the owner, 2026-12-08): a checkbox on the set form makes a set whose
 * fragrances the customer picks, at the set's own price and count, from free bottles of its vial size (5, 10 or 30 ml). No composition,
 * no boxes; the main set's builder stays as it was.
 */
const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/bts/bts-points.snapshot.json'), 'utf8'),
) as Snapshot;

let t: TestApp;
let owner: StaffSession;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  t.edges.clock.set(new Date('2026-11-09T10:00:00Z'));
  await t.reset();
  await t.seedCatalog();
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
  owner = await t.ownerSession();
});

const ali: TestUser = { id: 71, first_name: 'Ali', language_code: 'ru' };
const name = { ru: 'Соберите сами', uz: 'Oʻzingiz yigʻing' };

async function makeSet(builderSize = 3, price = 300_000, vialMl: 5 | 10 | 30 = 10) {
  const res = await owner.client.admin.sets.create({
    body: { name, price, vialMl, builderSize },
  });
  if (res.status !== 201) throw new Error(`create: ${res.status}`);
  return res.body;
}

describe('the owner makes a constructor set', () => {
  it('takes a count instead of a composition, and has no boxes', async () => {
    const set = await makeSet(3);
    expect(set).toMatchObject({
      key: 'set-3',
      builderSize: 3,
      composition: [],
      onHand: 0,
      available: 0,
      vialMl: 10,
    });
    const [row] = await t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'sets.discovery_created'));
    expect(row!.payload).toMatchObject({ builderSize: 3, composition: [] });
  });

  it('refuses a composition with it and a fixed set without a composition', async () => {
    const send = async (body: Record<string, unknown>) =>
      (
        await fetch(`${t.baseUrl}/admin/sets`, {
          method: 'POST',
          headers: { cookie: owner.cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ name, price: 1000, vialMl: 10, ...body }),
        })
      ).status;
    const main = await owner.client.admin.sets.get();
    const ids = (main.body as { composition: { id: number }[] }).composition.map((c) => c.id);
    expect(await send({ builderSize: 3, composition: ids.slice(0, 3) })).toBe(422);
    expect(await send({})).toBe(422);
    expect(await send({ builderSize: 3, vialMl: 7 })).toBe(400);
    expect(await send({ builderSize: 1 })).toBe(400);
    expect(await send({ builderSize: 11 })).toBe(400);
    expect(await send({ builderSize: 3 })).toBe(201);
    // any vial size takes it (the customer, 2026-12-08)
    expect(await send({ builderSize: 3, vialMl: 5 })).toBe(201);
    expect(await send({ builderSize: 3, vialMl: 30 })).toBe(201);
  });

  it('keeps what it was made: the count can change, the kind cannot', async () => {
    await makeSet(3);
    const main = await owner.client.admin.sets.get();
    const ids = (main.body as { composition: { id: number }[] }).composition.map((c) => c.id);
    const put = async (key: string, body: Record<string, unknown>) =>
      (
        await fetch(`${t.baseUrl}/admin/sets/discovery?key=${key}`, {
          method: 'PUT',
          headers: { cookie: owner.cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ name, price: 300_000, ...body }),
        })
      ).status;
    expect(await put('set-3', { builderSize: 4 })).toBe(200);
    expect(await put('set-3', {})).toBe(422);
    expect(await put('set-3', { builderSize: 4, composition: ids.slice(0, 4) })).toBe(422);
    // a fixed set cannot be turned into a constructor one
    expect(await put('discovery', { builderSize: 3 })).toBe(422);
    const [row] = await t.db.select().from(discoverySet).where(eq(discoverySet.key, 'set-3'));
    expect(row!.builderSize).toBe(4);
  });
});

describe('the shop shows it', () => {
  it('lists it with its count and offers its picker at its own price', async () => {
    await makeSet(3, 300_000);
    const { client } = await t.signIn(ali);
    const list = await client.sets.list();
    const found = list.status === 200 ? list.body.find((s) => s.key === 'set-3') : undefined;
    expect(found).toMatchObject({ builderSize: 3, price: 300_000, fragrances: [], soldOut: false });
    const picker = await client.sets.builderOf({ params: { key: 'set-3' } });
    expect(picker.status === 200 && [picker.body.size, picker.body.price]).toEqual([3, 300_000]);
    expect(picker.status === 200 && picker.body.options.length).toBeGreaterThan(3);
    // the main set's builder is untouched
    const main = await client.sets.builder();
    expect(main.status === 200 && main.body.size).toBe(5);
  });

  it('has no picker when fixed, hidden or unknown', async () => {
    await makeSet(3);
    const { client } = await t.signIn(ali);
    expect((await client.sets.builderOf({ params: { key: 'discovery' } })).status).toBe(404);
    expect((await client.sets.builderOf({ params: { key: 'nope' } })).status).toBe(404);
    await t.db.update(discoverySet).set({ hidden: true }).where(eq(discoverySet.key, 'set-3'));
    expect((await client.sets.builderOf({ params: { key: 'set-3' } })).status).toBe(404);
    const list = await client.sets.list();
    expect(list.status === 200 && list.body.some((s) => s.key === 'set-3')).toBe(false);
  });

  it('is sold out while fewer fragrances than its count have a 10 ml', async () => {
    await makeSet(3);
    const { client } = await t.signIn(ali);
    const slugs = await slugsOf(t, 100);
    // every fragrance but two loses its 10 ml
    const { stockBottles } = await import('./harness/stock');
    for (const slug of slugs.slice(2)) await stockBottles(t, slug, 10, 0);
    const list = await client.sets.list();
    expect(list.status === 200 && list.body.find((s) => s.key === 'set-3')).toMatchObject({
      soldOut: true,
      available: 0,
    });
  });
});

describe('the cart and the order', () => {
  it('takes exactly its count, at its own price, next to the main builder', async () => {
    await makeSet(3, 300_000);
    const five = await slugsOf(t, 5);
    const client = await shopper(t, ali, '998901234567');
    // five picks are not three
    const wrong = await client.cart.addBuilder({ body: { slugs: five, key: 'set-3', qty: 1 } });
    expect(wrong.status).toBe(422);
    const ok = await client.cart.addBuilder({
      body: { slugs: five.slice(0, 3), key: 'set-3', qty: 1 },
    });
    expect(ok.status).toBe(200);
    await client.cart.addBuilder({ body: { slugs: five, qty: 1 } });
    const cart = await client.cart.get();
    if (cart.status !== 200) throw new Error('cart');
    expect(cart.body.lines.map((l) => [l.kind, l.kind === 'builder_set' ? l.key : null])).toEqual([
      ['builder_set', 'set-3'],
      ['builder_set', null],
    ]);
    const [mine, main] = cart.body.lines;
    expect(mine).toMatchObject({ setName: name, fragrances: expect.any(Array) });
    expect(main).toMatchObject({ setName: null });
    // 300 000 for the three plus the main builder's 299 000
    expect(cart.body.quote.itemsSubtotal).toBe(300_000 + 299_000);
  });

  it('adds up the same picks on one line, and keeps the other set apart', async () => {
    await makeSet(3);
    await makeSet(3);
    const three = await slugsOf(t, 3);
    const client = await shopper(t, ali, '998901234567');
    for (const key of ['set-3', 'set-3', 'set-4'])
      await client.cart.addBuilder({ body: { slugs: three, key, qty: 1 } });
    const rows = await t.db.select().from(cartLines);
    expect(rows.map((r) => [r.setKey, r.qty]).sort()).toEqual([
      ['set-3', 2],
      ['set-4', 1],
    ]);
  });

  it('refuses a hidden, fixed or unknown set', async () => {
    await makeSet(3);
    const three = await slugsOf(t, 3);
    const client = await shopper(t, ali, '998901234567');
    for (const key of ['discovery', 'nope']) {
      const res = await client.cart.addBuilder({ body: { slugs: three, key, qty: 1 } });
      expect(res.status).toBe(404);
    }
    await t.db.update(discoverySet).set({ hidden: true }).where(eq(discoverySet.key, 'set-3'));
    const res = await client.cart.addBuilder({ body: { slugs: three, key: 'set-3', qty: 1 } });
    expect(res.status).toBe(404);
  });

  it('is ordered under the set name with its key, reserving the picked 10 ml', async () => {
    await makeSet(3, 300_000);
    const three = await slugsOf(t, 3);
    const point = await samarkandPoint(t);
    const client = await shopper(t, ali, '998901234567');
    await client.cart.addBuilder({ body: { slugs: three, key: 'set-3', qty: 1 } });
    const res = await client.orders.create({ body: orderBody(point.id, 300_000) });
    expect(res.status).toBe(201);
    const [line] = await t.db.select().from(orderLines);
    expect(line).toMatchObject({
      kind: 'builder_set',
      setKey: 'set-3',
      nameRu: name.ru,
      nameUz: name.uz,
      unitPrice: 300_000,
    });
    expect(line!.setVolumeIds).toHaveLength(3);
    expect(line!.setComposition).toHaveLength(3);
    // a box-less set: the picked 10 ml are held, and the card shows one less
    const card = await client.catalog.fragrance({ params: { slug: three[0]! } });
    expect(card.status === 200 && card.body.volumes.find((v) => v.ml === 10)?.available).toBe(96);
  });

  it('is bought now through its own item text', async () => {
    await makeSet(3, 300_000);
    const three = await slugsOf(t, 3);
    const point = await samarkandPoint(t);
    const client = await shopper(t, ali, '998901234567');
    const res = await client.orders.create({
      body: {
        ...orderBody(point.id, 300_000),
        item: `builder_set:set-3:${three.join(',')}`,
      },
    });
    expect(res.status).toBe(201);
    const [line] = await t.db.select().from(orderLines);
    expect(line).toMatchObject({ setKey: 'set-3', nameRu: name.ru });
  });

  it('turns sold out in the cart when the owner resizes the set, and keeps the line', async () => {
    await makeSet(3);
    const three = await slugsOf(t, 3);
    const client = await shopper(t, ali, '998901234567');
    await client.cart.addBuilder({ body: { slugs: three, key: 'set-3', qty: 1 } });
    await t.db.update(discoverySet).set({ builderSize: 4 }).where(eq(discoverySet.key, 'set-3'));
    const cart = await client.cart.get();
    expect(cart.status === 200 && cart.body.lines[0]).toMatchObject({
      kind: 'builder_set',
      soldOut: true,
    });
    expect(cart.status === 200 && cart.body.quote.itemsSubtotal).toBe(0);
  });
});

describe.each([5, 30] as const)('a %s ml constructor set (the customer, 2026-12-08)', (ml) => {
  const fill = { 5: 4_393, 30: 26_358 }[ml];

  /** The first three fragrances hold exactly one bottle of `ml`, every other has none of any size. */
  async function oneBottleOfThree() {
    const all = await slugsOf(t, 200);
    const three = all.slice(0, 3);
    for (const slug of all) await setConcentrateMg(t, slug, three.includes(slug) ? fill : 0);
    return three;
  }

  it('is made with its vial size and no boxes', async () => {
    const set = await makeSet(3, 300_000, ml);
    expect(set).toMatchObject({ builderSize: 3, vialMl: ml, composition: [], onHand: 0 });
  });

  it('counts its own bottles in the list and the picker', async () => {
    await makeSet(3, 300_000, ml);
    const three = await oneBottleOfThree();
    const { client } = await t.signIn(ali);
    const list = await client.sets.list();
    expect(list.status === 200 && list.body.find((s) => s.key === 'set-3')).toMatchObject({
      vialMl: ml,
      available: 1,
      soldOut: false,
    });
    const picker = await client.sets.builderOf({ params: { key: 'set-3' } });
    if (picker.status !== 200) throw new Error('picker');
    expect(picker.body.ml).toBe(ml);
    expect(picker.body.options.map((o) => o.slug).sort()).toEqual([...three].sort());
  });

  it('is sold out when its size runs out though 10 ml is plenty', async () => {
    await makeSet(3, 300_000, ml);
    const three = await oneBottleOfThree();
    // two bottles of 10 ml are plenty for the 10 ml builder; for 30 ml, less than one fill
    for (const slug of three) await setConcentrateMg(t, slug, ml === 30 ? 20_000 : 4_000);
    const { client } = await t.signIn(ali);
    const list = await client.sets.list();
    expect(list.status === 200 && list.body.find((s) => s.key === 'set-3')).toMatchObject({
      soldOut: true,
    });
    const shop = await shopper(t, ali, '998901234567');
    const add = await shop.cart.addBuilder({ body: { slugs: three, key: 'set-3', qty: 1 } });
    expect(add.status).not.toBe(200);
  });

  it('is carted, ordered on its own bottles and cancelled back', async () => {
    await makeSet(3, 300_000, ml);
    const three = await oneBottleOfThree();
    const point = await samarkandPoint(t);
    const shop = await shopper(t, ali, '998901234567');
    expect(
      (await shop.cart.addBuilder({ body: { slugs: three, key: 'set-3', qty: 1 } })).status,
    ).toBe(200);
    const cart = await shop.cart.get();
    expect(cart.status === 200 && cart.body.lines[0]).toMatchObject({
      kind: 'builder_set',
      key: 'set-3',
      ml,
    });
    const res = await shop.orders.create({ body: orderBody(point.id, 300_000) });
    expect(res.status).toBe(201);
    const [line] = await t.db.select().from(orderLines);
    expect(line).toMatchObject({ kind: 'builder_set', setKey: 'set-3', ml });
    // the held bottles are the set's size: those volumes, and none of that size left in stock
    const sizes = await t.db
      .select({ ml: volumes.ml })
      .from(volumes)
      .where(inArray(volumes.id, line!.setVolumeIds ?? []));
    expect(sizes.map((v) => v.ml)).toEqual([ml, ml, ml]);
    const left = async () =>
      (await readLiquidStock(t.db, [await fragranceIdOf(t, three[0]!)])).bottles(
        await fragranceIdOf(t, three[0]!),
        ml,
      );
    expect(await left()).toBe(0);
    // the cancel gives them back
    const number = res.status === 201 ? res.body.number : 0;
    const manager = await t.managerSession();
    const cancelled = await manager.client.admin.orders.cancel({
      params: { number },
      body: { expectedStatus: 'awaiting_payment', reason: 'customer_refused' },
    });
    expect(cancelled.status).toBe(200);
    expect(await left()).toBe(1);
  });
});
