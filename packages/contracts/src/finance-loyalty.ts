import { z } from 'zod';
import { tashkentDaySchema } from './admin';

/**
 * The owner's «Финансы» reports on the loyalty programme (TZ Etap 2 v1.3 §2.12 Б, ADR 0061):
 * «Баллы», «Сертификаты», «Рефералы». Owner only. Integer so'm; a share is a fraction (0.25 = 25 %),
 * null when there is nothing to divide by.
 */
const som = z.number().int();
const count = z.number().int().nonnegative();

/** The period: two Tashkent days, both inclusive. */
export const financeLoyaltyQuerySchema = z.object({
  from: tashkentDaySchema,
  to: tashkentDaySchema,
});
export type FinanceLoyaltyQuery = z.infer<typeof financeLoyaltyQuerySchema>;

const range = z.object({ from: z.string(), to: z.string() });

/** Revenue and profit of a set of paid orders (turnover as in the Home «Деньги» block, ADR 0057). */
export const loyaltyOrdersSchema = z.object({
  count,
  /** Items less the order's one discount less refunds; delivery is never in it. */
  revenue: som,
  /** Frozen profit of the orders that have a cost snapshot. */
  profit: som,
  /** Profit ÷ revenue of the costed orders; null without any. */
  margin: z.number().nullable(),
  /** Orders without a cost snapshot: in `revenue`, not in `profit`. */
  uncosted: count,
});
export type LoyaltyOrders = z.infer<typeof loyaltyOrdersSchema>;

export const pointsReportSchema = z.object({
  range,
  /** Granted in the period, by reason. A purchase's cashback counts when its lot opens (at delivery). */
  earned: z.object({
    cashback: som,
    review: som,
    referral: som,
    welcome: som,
    manual: som,
    total: som,
  }),
  /** Spent paying orders, before what a cancel or a return gave back. */
  spent: som,
  /** Given back by a cancel or a return of an order that had spent points. */
  returned: som,
  /** Burnt: what was left of the lots whose last day fell in the period. */
  burnt: som,
  /** Taken back with a returned order's cashback. */
  clawedBack: som,
  /** Taken away by a manager, with a reason. */
  manualTaken: som,
  /** The usable balance on all accounts at the end of the period (arrived, not burnt). */
  balanceAtEnd: som,
  /** Points earned but not yet arrived (the days after delivery) at the end of the period. */
  comingAtEnd: som,
});
export type PointsReport = z.infer<typeof pointsReportSchema>;

const countAmount = z.object({ count, amount: som });

export const certificatesReportSchema = z.object({
  range,
  /** Handed out in the period (a voided one, its set returned, is not counted). */
  issued: z.object({ total: count, miniapp: count, uzum: count }),
  /** Held by an order paid in the period that is not cancelled or returned; `amount` is what those orders did not pay. */
  used: countAmount,
  /** Whose last day fell in the period without an order holding them. */
  burnt: countAmount,
  /** Live now: not held, not closed, not ended. A state, not a period figure. */
  active: countAmount,
  /** «Набор → флакон»: of the customers given a certificate in the period, those who bought a full bottle with it. */
  setToBottle: z.object({ holders: count, boughtBottle: count, share: z.number().nullable() }),
  /** Orders paid in the period that used a certificate. */
  orders: loyaltyOrdersSchema,
});
export type CertificatesReport = z.infer<typeof certificatesReportSchema>;

export const referralInviterRowSchema = z.object({
  inviterId: z.number().int(),
  name: z.string(),
  username: z.string().nullable(),
  /** Friends who opened this inviter's link in the period and were linked. */
  opens: count,
  /** Their friends whose first order was paid in the period. */
  friends: count,
  /** Points given to them in the period. */
  pointsGiven: som,
  /** Revenue and profit of their friends' orders paid in the period. */
  revenue: som,
  profit: som,
});
export type ReferralInviterRow = z.infer<typeof referralInviterRowSchema>;

export const referralsReportSchema = z.object({
  range,
  /** Customers who opened someone's personal link in the period, linked or refused. */
  opens: z.object({ total: count, linked: count }),
  /** Friends whose first order (not cancelled) was paid in the period and is not returned. */
  friendsWithFirstOrder: count,
  /** The friend's gift (25 000) taken off orders paid in the period. */
  givenToFriends: countAmount,
  /** Points given to inviters in the period. */
  pointsToInviters: countAmount,
  /** Every order of invited customers paid in the period. */
  invited: loyaltyOrdersSchema,
  topInviters: z.array(referralInviterRowSchema).max(10),
});
export type ReferralsReport = z.infer<typeof referralsReportSchema>;
