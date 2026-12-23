import { randomBytes } from 'node:crypto';
import { formatLocalDate, tashkentDay } from '@lummi/contracts';
import {
  and,
  broadcasts,
  campaignLinks,
  customers,
  eq,
  holidayCampaigns,
  isNull,
  marketingCampaigns,
  marketingExpenses,
  orders,
  sql,
  type DbOrTx,
} from '@lummi/db';

/**
 * Broadcasts and holiday campaigns are marketing campaigns (TZ Etap 2 §2.13 п. 1, ADR 0064): the
 * campaign is made in the transaction that makes the broadcast or the holiday, and every function
 * here is idempotent: it takes the source row's lock, and a row that already has its campaign
 * keeps it.
 */

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const randomCode = (length: number): string =>
  Array.from(randomBytes(length), (b) => ALPHABET[b % ALPHABET.length]).join('');

const ruDate = (d: Date): string => formatLocalDate(tashkentDay(d)).split('-').reverse().join('.');

/** The campaign's name for a broadcast (the owner may rename it like any campaign). */
export const broadcastCampaignName = (id: number, createdAt: Date): string =>
  `Рассылка №${id} от ${ruDate(createdAt)}`;

/**
 * The campaign of a broadcast: channel «рассылка», the day it was sent. With `withLink`, a
 * broadcast that has a button also gets a tracked link to the button's target, which the button
 * then opens (an order after a click is the campaign's). Returns the campaign id.
 */
export async function ensureBroadcastCampaign(
  tx: DbOrTx,
  broadcastId: number,
  opts: { withLink: boolean },
): Promise<number | null> {
  const [b] = await tx
    .select()
    .from(broadcasts)
    .where(eq(broadcasts.id, broadcastId))
    .for('update');
  if (!b) return null;
  if (b.campaignId !== null) return b.campaignId;
  const day = formatLocalDate(tashkentDay(b.createdAt));
  const [c] = await tx
    .insert(marketingCampaigns)
    .values({
      name: broadcastCampaignName(b.id, b.createdAt),
      channel: 'broadcast',
      startsOn: day,
      endsOn: day,
      comment: b.textRu.slice(0, 200),
    })
    .returning({ id: marketingCampaigns.id });
  const campaignId = c!.id;
  await tx.update(broadcasts).set({ campaignId }).where(eq(broadcasts.id, b.id));
  if (opts.withLink && b.buttonTarget) {
    await tx.insert(campaignLinks).values({
      code: await freeLinkCode(tx),
      target: b.buttonTarget,
      source: 'other',
      sourceLabel: `Рассылка №${b.id}`,
      campaignId,
    });
  }
  return campaignId;
}

/** The campaign of a holiday: channel «другое» (the model has none for holidays), its dates. */
export async function ensureHolidayCampaign(tx: DbOrTx, holidayId: number): Promise<number | null> {
  const [h] = await tx
    .select()
    .from(holidayCampaigns)
    .where(eq(holidayCampaigns.id, holidayId))
    .for('update');
  if (!h) return null;
  if (h.campaignId !== null) return h.campaignId;
  const [c] = await tx
    .insert(marketingCampaigns)
    .values({
      name: h.name,
      channel: 'other',
      startsOn: h.startsOn,
      endsOn: h.endsOn,
      comment: 'Праздничная кампания: личные промокоды клиентов',
    })
    .returning({ id: marketingCampaigns.id });
  await tx.update(holidayCampaigns).set({ campaignId: c!.id }).where(eq(holidayCampaigns.id, h.id));
  return c!.id;
}

/** A draft holiday's name and dates follow it into its campaign (a launched one cannot change). */
export async function syncHolidayCampaign(
  tx: DbOrTx,
  campaignId: number | null,
  h: { name: string; startsOn: string; endsOn: string },
): Promise<void> {
  if (campaignId === null) return;
  await tx
    .update(marketingCampaigns)
    .set({ name: h.name, startsOn: h.startsOn, endsOn: h.endsOn, updatedAt: sql`now()` })
    .where(eq(marketingCampaigns.id, campaignId));
}

/**
 * A draft holiday is deleted, and with it its campaign, unless the owner has already booked
 * expenses on it, attached a link or promo code, or an order took it: then it is archived, so
 * the history and the reports keep it. Called after the holiday row is deleted.
 */
export async function releaseCampaign(tx: DbOrTx, campaignId: number | null): Promise<void> {
  if (campaignId === null) return;
  const used = await tx.execute<{ n: number }>(sql`
    select (
      (select count(*) from ${marketingExpenses} where campaign_id = ${campaignId})
      + (select count(*) from ${campaignLinks} where campaign_id = ${campaignId})
      + (select count(*) from ${orders} where marketing_campaign_id = ${campaignId})
      + (select count(*) from ${customers} where first_campaign_id = ${campaignId})
      + (select count(*) from ${marketingCampaigns} where id = ${campaignId} and promo_code_id is not null)
    )::int as n`);
  if (Number(used.rows[0]?.n ?? 0) === 0) {
    await tx.delete(marketingCampaigns).where(eq(marketingCampaigns.id, campaignId));
  } else {
    await tx
      .update(marketingCampaigns)
      .set({ archivedAt: sql`now()`, updatedAt: sql`now()` })
      .where(and(eq(marketingCampaigns.id, campaignId), isNull(marketingCampaigns.archivedAt)));
  }
}

async function freeLinkCode(tx: DbOrTx): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = randomCode(8);
    const [taken] = await tx
      .select({ id: campaignLinks.id })
      .from(campaignLinks)
      .where(sql`lower(${campaignLinks.code}) = ${code}`);
    if (!taken) return code;
  }
  throw new Error('no free link code for a broadcast');
}
