import type { FinanceReport } from './finance';

/** The labels the loyalty tables need (`finance.report.loyalty` of the i18n package has them all). */
export type LoyaltyLabels = Record<
  | 'earnedCashback'
  | 'earnedReview'
  | 'earnedReferral'
  | 'earnedWelcome'
  | 'earnedManual'
  | 'earnedTotal'
  | 'spent'
  | 'returned'
  | 'burnt'
  | 'clawedBack'
  | 'manualTaken'
  | 'balanceAtEnd'
  | 'comingAtEnd'
  | 'issued'
  | 'issuedMiniapp'
  | 'issuedUzum'
  | 'used'
  | 'usedAmount'
  | 'burntCount'
  | 'burntAmount'
  | 'active'
  | 'activeAmount'
  | 'holders'
  | 'boughtBottle'
  | 'setToBottle'
  | 'orders'
  | 'revenue'
  | 'profit'
  | 'opens'
  | 'opensLinked'
  | 'friends'
  | 'givenToFriends'
  | 'pointsToInviters'
  | 'invitedOrders',
  string
>;

/** A labelled figure of the loyalty tables; `kind` tells a count from so'm and a share. */
export interface LoyaltyRow {
  label: string;
  value: number | null;
  kind: 'count' | 'money' | 'share';
}

const row = (label: string, value: number | null, kind: LoyaltyRow['kind']): LoyaltyRow => ({
  label,
  value,
  kind,
});

/** The three loyalty tables of the «Финансы» report (ADR 0061, 0065), as label/value rows. */
export function loyaltyTables(report: FinanceReport, l: LoyaltyLabels) {
  const p = report.points;
  const c = report.certificates;
  const r = report.referrals;
  return {
    points: [
      row(l.earnedCashback, p.earned.cashback, 'money'),
      row(l.earnedReview, p.earned.review, 'money'),
      row(l.earnedReferral, p.earned.referral, 'money'),
      row(l.earnedWelcome, p.earned.welcome, 'money'),
      row(l.earnedManual, p.earned.manual, 'money'),
      row(l.earnedTotal, p.earned.total, 'money'),
      row(l.spent, p.spent, 'money'),
      row(l.returned, p.returned, 'money'),
      row(l.burnt, p.burnt, 'money'),
      row(l.clawedBack, p.clawedBack, 'money'),
      row(l.manualTaken, p.manualTaken, 'money'),
      row(l.balanceAtEnd, p.balanceAtEnd, 'money'),
      row(l.comingAtEnd, p.comingAtEnd, 'money'),
    ],
    certificates: [
      row(l.issued, c.issued.total, 'count'),
      row(l.issuedMiniapp, c.issued.miniapp, 'count'),
      row(l.issuedUzum, c.issued.uzum, 'count'),
      row(l.used, c.used.count, 'count'),
      row(l.usedAmount, c.used.amount, 'money'),
      row(l.burntCount, c.burnt.count, 'count'),
      row(l.burntAmount, c.burnt.amount, 'money'),
      row(l.active, c.active.count, 'count'),
      row(l.activeAmount, c.active.amount, 'money'),
      row(l.holders, c.setToBottle.holders, 'count'),
      row(l.boughtBottle, c.setToBottle.boughtBottle, 'count'),
      row(l.setToBottle, c.setToBottle.share, 'share'),
      row(l.orders, c.orders.count, 'count'),
      row(l.revenue, c.orders.revenue, 'money'),
      row(l.profit, c.orders.profit, 'money'),
    ],
    referrals: [
      row(l.opens, r.opens.total, 'count'),
      row(l.opensLinked, r.opens.linked, 'count'),
      row(l.friends, r.friendsWithFirstOrder, 'count'),
      row(l.givenToFriends, r.givenToFriends.amount, 'money'),
      row(l.pointsToInviters, r.pointsToInviters.amount, 'money'),
      row(l.invitedOrders, r.invited.count, 'count'),
      row(l.revenue, r.invited.revenue, 'money'),
      row(l.profit, r.invited.profit, 'money'),
    ],
  };
}
