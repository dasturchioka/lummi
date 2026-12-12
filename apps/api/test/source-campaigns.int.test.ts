import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  formatLocalDate,
  tashkentDay,
  type BroadcastBody,
  type HolidayBody,
} from '@lummi/contracts';
import {
  broadcasts,
  campaignLinks,
  customers,
  eq,
  holidayCampaigns,
  marketingCampaigns,
  orderEvents,
  orders,
  promoCodes,
} from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { importBtsPoints, type Snapshot } from '../src/bts/import-points';
import { BroadcastService } from '../src/broadcast/broadcast.service';
import { CampaignsService } from '../src/campaigns/campaigns.service';
import {
  broadcastCampaignName,
  ensureBroadcastCampaign,
  ensureHolidayCampaign,
} from '../src/campaigns/source-campaigns';
import { giftSampleOff } from './harness/gift-sample';
import { orderBody, samarkandPoint, shopper, slugs } from './harness/orders';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type StaffSession, type TestApp } from './harness/test-app';

/**
 * Seam 1 (ADR 0028) for ADR 0064: every broadcast and every holiday campaign is a marketing
 * campaign, made with it, once, and an order through a holiday's personal code or a broadcast's
 * link is that campaign's.
 */
const snapshot = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/bts/bts-points.snapshot.json'), 'utf8'),
) as Snapshot;

let t: TestApp;
let owner: StaffSession;
beforeAll(async () => {
  t = await createTestApp();
  t.startWorker();
});
afterAll(() => t.close());

/** 12:00 Tashkent, 8 March 2027; the holiday runs 8-10 March. */
const NOON = new Date('2027-03-08T07:00:00Z');
beforeEach(async () => {
  t.edges.clock.set(NOON);
  await t.reset();
  t.edges.telegram.sent.length = 0;
  await t.seedCatalog();
  await giftSampleOff(t);
  await importBtsPoints(t.db, snapshot);
  owner = await t.ownerSession();
});

let next = 9100;
async function customer() {
  const user: TestUser = { id: next++, first_name: 'S', language_code: 'ru' };
  const c = await shopper(t, user, `99890777${String(next).padStart(4, '0')}`);
  const me = await c.me.get();
  if (me.status !== 200) throw new Error('me');
  await t.db.update(customers).set({ writeAccess: 'granted' }).where(eq(customers.id, me.body.id));
  return { user, id: me.body.id, c };
}
type Shopper = Awaited<ReturnType<typeof customer>>;

const broadcastBody = (over: Partial<BroadcastBody> = {}): BroadcastBody => ({
  textRu: 'Новый аромат уже в LUMMI.',
  textUz: "LUMMI'da yangi atir bor.",
  imageKey: null,
  buttonTarget: null,
  audience: 'all',
  ...over,
});
const holidayBody = (over: Partial<HolidayBody> = {}): HolidayBody => ({
  name: '8 Марта',
  startsOn: '2027-03-08',
  endsOn: '2027-03-10',
  audience: 'all',
  audienceDays: null,
  audienceType: null,
  benefit: 'percent',
  value: 15,
  maxDiscount: 50_000,
  minOrderTotal: null,
  textRu: 'С праздником! Ваш код {code}.',
  textUz: 'Bayram bilan! Kodingiz {code}.',
  ...over,
});

async function sendBroadcast(over: Partial<BroadcastBody> = {}) {
  const res = (await owner.client.admin.broadcasts.create({ body: broadcastBody(over) })) as {
    status: number;
    body: { id: number };
  };
  if (res.status !== 201) throw new Error(`broadcast ${res.status}`);
  return res.body.id;
}
async function createHoliday(over: Partial<HolidayBody> = {}) {
  const res = await owner.client.admin.holidays.create({ body: holidayBody(over) });
  if (res.status !== 201) throw new Error(`holiday ${res.status}`);
  return res.body.id;
}
const campaignOf = async (table: typeof broadcasts | typeof holidayCampaigns, id: number) =>
  (await t.db.select({ c: table.campaignId }).from(table).where(eq(table.id, id)))[0]!.c;

/** Opens the link, then places an order of one 50 ml bottle, with a promo code if given. */
async function order(s: Shopper, opts: { open?: string; code?: string } = {}) {
  if (opts.open) {
    const res = await s.c.campaigns.open({ body: { code: opts.open } });
    if (res.status !== 200) throw new Error(`open ${res.status}`);
  }
  const [slug] = await slugs(t, 1);
  await s.c.cart.addLine({ body: { slug: slug!, ml: 50, qty: 1 } });
  if (opts.code) {
    const applied = await s.c.cart.applyPromoCode({ body: { code: opts.code } });
    if (applied.status !== 200) throw new Error(`apply ${applied.status}`);
  }
  const cart = await s.c.cart.get();
  if (cart.status !== 200) throw new Error('cart');
  const point = await samarkandPoint(t);
  const res = await s.c.orders.create({
    body: {
      ...orderBody(point.id, cart.body.quote.total),
      confirmedDiscount: cart.body.quote.discount,
    },
  });
  if (res.status !== 201) throw new Error(`order ${res.status} ${JSON.stringify(res.body)}`);
  return (await t.db.select().from(orders).where(eq(orders.number, res.body.number)))[0]!;
}

describe('a broadcast is a campaign', () => {
  it('makes its campaign with it: channel «рассылка», the day, no spend yet', async () => {
    const id = await sendBroadcast();
    const campaignId = await campaignOf(broadcasts, id);
    expect(campaignId).not.toBeNull();
    const [c] = await t.db
      .select()
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, campaignId!));
    // the broadcast row's own timestamp (the database clock), as a Tashkent day
    const [row] = await t.db.select().from(broadcasts).where(eq(broadcasts.id, id));
    const day = formatLocalDate(tashkentDay(row!.createdAt));
    expect(c).toMatchObject({
      name: broadcastCampaignName(id, row!.createdAt),
      channel: 'broadcast',
      startsOn: day,
      endsOn: day,
      plannedBudget: 0,
      archivedAt: null,
    });
    // no button: nothing to track
    expect(await t.db.select().from(campaignLinks)).toHaveLength(0);
    const list = await owner.client.admin.marketing.campaigns();
    expect(list).toMatchObject({
      status: 200,
      body: { items: [{ id: campaignId, origin: 'broadcast', spent: 0 }] },
    });
  });

  it('is made once: a retry, a second call and the backfill make no second campaign', async () => {
    const id = await sendBroadcast({ buttonTarget: 'catalog' });
    const first = await campaignOf(broadcasts, id);
    const again = await t.db.transaction((tx) =>
      ensureBroadcastCampaign(tx, id, { withLink: true }),
    );
    expect(again).toBe(first);
    expect(await t.app.get(CampaignsService).backfillSourceCampaigns()).toEqual({
      broadcasts: 0,
      holidays: 0,
    });
    expect(await t.db.select().from(marketingCampaigns)).toHaveLength(1);
    expect(await t.db.select().from(campaignLinks)).toHaveLength(1);
  });

  it('two concurrent calls for one broadcast make one campaign', async () => {
    const [b] = await t.db
      .insert(broadcasts)
      .values({ audience: 'all', textRu: 'a', textUz: 'b', createdByName: 'Owner' })
      .returning();
    const ids = await Promise.all([
      t.db.transaction((tx) => ensureBroadcastCampaign(tx, b!.id, { withLink: false })),
      t.db.transaction((tx) => ensureBroadcastCampaign(tx, b!.id, { withLink: false })),
    ]);
    expect(ids[0]).toBe(ids[1]);
    expect(await t.db.select().from(marketingCampaigns)).toHaveLength(1);
  });

  it('its button opens a tracked link, and an order after the click is the campaign’s', async () => {
    const buyer = await customer();
    const id = await sendBroadcast({ buttonTarget: 'catalog' });
    const campaignId = (await campaignOf(broadcasts, id))!;
    const [link] = await t.db.select().from(campaignLinks);
    expect(link).toMatchObject({ target: 'catalog', campaignId });
    // the button of the message the customer got carries the link, not the bare target
    await t.app.get(BroadcastService).dispatch(id);
    await new Promise((r) => setTimeout(r, 300));
    const sent = t.edges.telegram.sent.find((m) => m.options?.reply_markup);
    expect(JSON.stringify(sent?.options)).toContain(`startapp=l_${link!.code}`);

    const placed = await order(buyer, { open: link!.code });
    expect(placed.marketingCampaignId).toBe(campaignId);
    expect(
      (await t.db.select().from(customers).where(eq(customers.id, buyer.id)))[0]!.firstCampaignId,
    ).toBe(campaignId);
  });

  it('the backfill makes campaigns for broadcasts that have none, without a link, and is repeatable', async () => {
    const [old] = await t.db
      .insert(broadcasts)
      .values({
        audience: 'all',
        textRu: 'Старая рассылка',
        textUz: 'Eski',
        buttonTarget: 'catalog',
        createdByName: 'Owner',
        createdAt: new Date('2026-12-02T08:00:00Z'),
      })
      .returning();
    const svc = t.app.get(CampaignsService);
    expect(await svc.backfillSourceCampaigns()).toEqual({ broadcasts: 1, holidays: 0 });
    expect(await svc.backfillSourceCampaigns()).toEqual({ broadcasts: 0, holidays: 0 });
    const [c] = await t.db.select().from(marketingCampaigns);
    expect(c).toMatchObject({
      name: `Рассылка №${old!.id} от 02.12.2026`,
      channel: 'broadcast',
      startsOn: '2026-12-02',
    });
    expect(await campaignOf(broadcasts, old!.id)).toBe(c!.id);
    // the old message's button was already sent as it was: no link is made after the fact
    expect(await t.db.select().from(campaignLinks)).toHaveLength(0);
  });
});

describe('a holiday campaign is a campaign', () => {
  it('makes its campaign with it (channel «другое», its dates) and follows its name and dates while a draft', async () => {
    const id = await createHoliday();
    const campaignId = (await campaignOf(holidayCampaigns, id))!;
    expect(
      (
        await t.db.select().from(marketingCampaigns).where(eq(marketingCampaigns.id, campaignId))
      )[0],
    ).toMatchObject({
      name: '8 Марта',
      channel: 'other',
      startsOn: '2027-03-08',
      endsOn: '2027-03-10',
    });
    await owner.client.admin.holidays.update({
      params: { id },
      body: holidayBody({ name: '8 Марта: женщинам', endsOn: '2027-03-12' }),
    });
    expect(
      (
        await t.db.select().from(marketingCampaigns).where(eq(marketingCampaigns.id, campaignId))
      )[0],
    ).toMatchObject({ name: '8 Марта: женщинам', endsOn: '2027-03-12' });
    const list = await owner.client.admin.marketing.campaigns();
    expect(list).toMatchObject({ body: { items: [{ id: campaignId, origin: 'holiday' }] } });
  });

  it('is made once, also for a holiday that has none (the backfill)', async () => {
    const [h] = await t.db
      .insert(holidayCampaigns)
      .values({
        name: 'Старый праздник',
        startsOn: '2027-02-01',
        endsOn: '2027-02-02',
        audience: 'all',
        benefit: 'percent',
        value: 10,
        textRu: 'a',
        textUz: 'b',
      })
      .returning();
    const svc = t.app.get(CampaignsService);
    expect(await svc.backfillSourceCampaigns()).toEqual({ broadcasts: 0, holidays: 1 });
    expect(await svc.backfillSourceCampaigns()).toEqual({ broadcasts: 0, holidays: 0 });
    const again = await t.db.transaction((tx) => ensureHolidayCampaign(tx, h!.id));
    expect(again).toBe(await campaignOf(holidayCampaigns, h!.id));
    expect(await t.db.select().from(marketingCampaigns)).toHaveLength(1);
  });

  it('an order with a personal code is the holiday’s, and the code wins over a link opened before', async () => {
    const buyer = await customer();
    const id = await createHoliday();
    const holidayCampaignId = (await campaignOf(holidayCampaigns, id))!;
    await owner.client.admin.holidays.launch({ params: { id } });
    const [code] = await t.db.select().from(promoCodes).where(eq(promoCodes.holidayCampaignId, id));
    // a link of another campaign, opened first
    const other = await owner.client.admin.marketing.createCampaign({
      body: {
        name: 'Блогер',
        channel: 'blogger',
        startsOn: null,
        endsOn: null,
        plannedBudget: 0,
        comment: null,
        promoCodeId: null,
        linkIds: [],
        archived: false,
      },
    });
    if (other.status !== 201) throw new Error('campaign');
    const [link] = await t.db
      .insert(campaignLinks)
      .values({
        code: 'blogger-link',
        target: 'catalog',
        source: 'blogger',
        campaignId: other.body.id,
      })
      .returning();

    const placed = await order(buyer, { open: link!.code, code: code!.code });
    expect(placed.marketingCampaignId).toBe(holidayCampaignId);
    expect(placed.marketingCampaignId).not.toBe(other.body.id);
    expect(
      (await t.db.select().from(customers).where(eq(customers.id, buyer.id)))[0]!.firstCampaignId,
    ).toBe(holidayCampaignId);
  });

  it('the ranking shows a holiday and a broadcast with their spend and new customers', async () => {
    const buyer = await customer();
    const hid = await createHoliday();
    const hc = (await campaignOf(holidayCampaigns, hid))!;
    await owner.client.admin.holidays.launch({ params: { id: hid } });
    const [code] = await t.db
      .select()
      .from(promoCodes)
      .where(eq(promoCodes.holidayCampaignId, hid));
    const placed = await order(buyer, { code: code!.code });
    // the ranking counts paid orders only (ADR 0060)
    await t.db.insert(orderEvents).values({
      orderId: placed.id,
      fromStatus: 'awaiting_payment',
      toStatus: 'accepted',
      action: 'confirm_payment',
      actorType: 'system',
    });
    const bid = await sendBroadcast();
    const bc = (await campaignOf(broadcasts, bid))!;
    for (const [campaignId, amount] of [
      [hc, 100_000],
      [bc, 40_000],
    ] as const) {
      const r = await owner.client.admin.marketing.createExpense({
        body: { spentOn: '2027-03-08', amount, campaignId, type: 'ads', comment: null },
      });
      if (r.status !== 201) throw new Error('expense');
    }
    const ranking = await owner.client.admin.finance.marketingRanking({
      query: { from: '2027-03-01', to: '2027-03-31' },
    });
    if (ranking.status !== 200) throw new Error(`ranking ${ranking.status}`);
    const rows = ranking.body.rows;
    expect(rows.find((r) => r.campaignId === hc)).toMatchObject({
      name: '8 Марта',
      spent: 100_000,
      newCustomers: 1,
    });
    expect(rows.find((r) => r.campaignId === bc)).toMatchObject({ spent: 40_000, newCustomers: 0 });
  });

  it('deleting a draft holiday takes its campaign with it; one with expenses is archived instead', async () => {
    const plain = await createHoliday();
    const plainCampaign = (await campaignOf(holidayCampaigns, plain))!;
    expect((await owner.client.admin.holidays.remove({ params: { id: plain } })).status).toBe(200);
    expect(
      await t.db.select().from(marketingCampaigns).where(eq(marketingCampaigns.id, plainCampaign)),
    ).toHaveLength(0);

    const spent = await createHoliday({ name: 'Навруз' });
    const spentCampaign = (await campaignOf(holidayCampaigns, spent))!;
    const e = await owner.client.admin.marketing.createExpense({
      body: {
        spentOn: '2027-03-08',
        amount: 50_000,
        campaignId: spentCampaign,
        type: 'shoot',
        comment: null,
      },
    });
    expect(e.status).toBe(201);
    expect((await owner.client.admin.holidays.remove({ params: { id: spent } })).status).toBe(200);
    const [kept] = await t.db
      .select()
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, spentCampaign));
    expect(kept!.archivedAt).not.toBeNull();
    expect(kept!.name).toBe('Навруз');
  });

  it('a launched holiday cannot be deleted, so its campaign stays', async () => {
    const id = await createHoliday();
    await owner.client.admin.holidays.launch({ params: { id } });
    expect((await owner.client.admin.holidays.remove({ params: { id } })).status).toBe(409);
    expect(await t.db.select().from(marketingCampaigns)).toHaveLength(1);
  });
});
