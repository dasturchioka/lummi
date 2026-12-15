import type { Discount } from '@lummi/contracts';
import {
  and,
  campaignLinks,
  customers,
  eq,
  holidayCampaigns,
  marketingCampaigns,
  ne,
  orders,
  promoCodes,
  type DbOrTx,
} from '@lummi/db';

/**
 * The marketing campaign that has an order (TZ Etap 2 §2.13 п. 3, ADR 0059): the campaign whose
 * own promo code the order took (the code wins over the link), else the campaign the attributed
 * link (`attributedLinkId`, ADR 0022) belongs to. A promo code that is no campaign's does not
 * count as a source, and the link then decides. A holiday campaign's personal code is its
 * campaign's, as a campaign's own code is (ADR 0064). Null: «Без источника».
 */
export async function campaignOfOrder(
  tx: DbOrTx,
  linkId: number | null,
  discount: Discount | null,
): Promise<number | null> {
  if (discount?.type === 'promo_code') {
    const [byCode] = await tx
      .select({ id: marketingCampaigns.id })
      .from(promoCodes)
      .innerJoin(marketingCampaigns, eq(marketingCampaigns.promoCodeId, promoCodes.id))
      .where(eq(promoCodes.code, discount.code));
    if (byCode) return byCode.id;
    // a holiday campaign's personal code (ADR 0056) is its campaign's (ADR 0064)
    const [byHoliday] = await tx
      .select({ id: holidayCampaigns.campaignId })
      .from(promoCodes)
      .innerJoin(holidayCampaigns, eq(holidayCampaigns.id, promoCodes.holidayCampaignId))
      .where(eq(promoCodes.code, discount.code));
    if (byHoliday?.id) return byHoliday.id;
  }
  if (linkId === null) return null;
  const [link] = await tx
    .select({ campaignId: campaignLinks.campaignId })
    .from(campaignLinks)
    .where(eq(campaignLinks.id, linkId));
  return link?.campaignId ?? null;
}

/**
 * A new customer is tied for good to the campaign that brought their first order (§2.13 п. 3).
 * Called as an order is placed, under the customer's lock: when no other order of theirs is
 * standing (a cancelled one does not count) this is the first, and it sets `first_campaign_id`
 * (null stays null: «Без источника»). Later orders never change it.
 */
export async function tieFirstCampaign(
  tx: DbOrTx,
  customerId: number,
  campaignId: number | null,
): Promise<void> {
  const earlier = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.customerId, customerId), ne(orders.status, 'cancelled')))
    .limit(1);
  if (earlier.length > 0) return;
  await tx
    .update(customers)
    .set({ firstCampaignId: campaignId })
    .where(eq(customers.id, customerId));
}
