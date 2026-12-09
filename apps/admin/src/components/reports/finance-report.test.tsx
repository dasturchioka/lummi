// @vitest-environment jsdom
import type { FinanceReport, MoneyFigures } from '@lummi/contracts';
import { adminMessages } from '@lummi/i18n/admin';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/reports/finance' }));

const { FinanceReportView } = await import('./finance-report');

/*
 * The owner's «Финансы» report (ADR 0065): the figures come from the server as they are; the page
 * lays them out by day with a total row, names what is not in the profit, and links the Excel file
 * with the same range and language.
 */
afterEach(cleanup);

const bonus = (count: number, amount: number) => ({ count, amount });
const figures = (turnover: number, profit: number, uncosted = 0): MoneyFigures => ({
  turnover: { total: turnover, miniapp: turnover, uzum: 0 },
  profit: { total: profit, margin: turnover > 0 ? profit / turnover : null, uncosted },
  orders: { count: 2, new: 1, repeat: 1, averageCheck: turnover / 2 },
  bonuses: {
    total: 25_000,
    share: turnover > 0 ? 25_000 / turnover : null,
    certificates: bonus(0, 0),
    points: bonus(0, 0),
    friendGift: bonus(1, 25_000),
    promo: bonus(0, 0),
    upgrade: bonus(0, 0),
  },
});
const costs = { goods: 60_000, freeDelivery: 10_000, commission: 2_000, tax: 3_000, ad: 5_000 };
const DATA: FinanceReport = {
  from: '2026-12-09',
  to: '2026-12-10',
  days: [
    { day: '2026-12-09', figures: figures(100_000, 20_000), costs, newCustomerBonuses: 25_000 },
    { day: '2026-12-10', figures: figures(200_000, 80_000, 1), costs, newCustomerBonuses: 0 },
  ],
  totals: figures(300_000, 100_000, 1),
  totalCosts: costs,
  totalNewCustomerBonuses: 25_000,
  newCustomerCost: 12_500,
  points: {
    range: { from: '2026-12-09', to: '2026-12-10' },
    earned: {
      cashback: 7_000,
      review: 5_000,
      referral: 25_000,
      welcome: 0,
      manual: 0,
      total: 37_000,
    },
    spent: 10_000,
    returned: 0,
    burnt: 1_000,
    clawedBack: 0,
    manualTaken: 0,
    balanceAtEnd: 26_000,
    comingAtEnd: 4_000,
  },
  certificates: {
    range: { from: '2026-12-09', to: '2026-12-10' },
    issued: { total: 3, miniapp: 2, uzum: 1 },
    used: { count: 1, amount: 50_000 },
    burnt: { count: 0, amount: 0 },
    active: { count: 2, amount: 100_000 },
    setToBottle: { holders: 3, boughtBottle: 1, share: 0.45 },
    orders: { count: 1, revenue: 249_000, profit: 90_000, margin: 0.36, uncosted: 0 },
  },
  referrals: {
    range: { from: '2026-12-09', to: '2026-12-10' },
    opens: { total: 5, linked: 4 },
    friendsWithFirstOrder: 2,
    givenToFriends: { count: 2, amount: 50_000 },
    pointsToInviters: { count: 2, amount: 50_000 },
    invited: { count: 2, revenue: 150_000, profit: 40_000, margin: 0.27, uncosted: 0 },
    topInviters: [
      {
        inviterId: 7,
        name: 'Малика',
        username: 'malika',
        opens: 3,
        friends: 2,
        pointsGiven: 50_000,
        revenue: 150_000,
        profit: 40_000,
      },
    ],
  },
  tiers: [
    { key: 'club', nameRu: 'LUMMI', nameUz: 'LUMMI', count: 4 },
    { key: 'gold', nameRu: 'Gold', nameUz: 'Gold', count: 1 },
    { key: null, nameRu: null, nameUz: null, count: 7 },
  ],
};

const view = (data: FinanceReport, invalid = false) =>
  render(
    <FinanceReportView
      t={adminMessages.ru.admin}
      language="ru"
      data={data}
      asked={{}}
      invalid={invalid}
    />,
  );

describe('FinanceReportView', () => {
  it('lays the days out oldest first with a total row, and names what is not in the profit', () => {
    view(DATA);
    const sales = screen.getByRole('heading', { name: 'Продажи и прибыль' }).closest('div')!;
    const rows = within(sales).getAllByRole('row');
    // header, two days, the total
    expect(rows).toHaveLength(4);
    expect(within(rows[1]!).getByText('09.12.2026')).toBeTruthy();
    expect(within(rows[2]!).getByText('10.12.2026')).toBeTruthy();
    expect(within(rows[3]!).getByText('Итого')).toBeTruthy();
    expect(within(sales).getByText(/Без себестоимости: 1/)).toBeTruthy();
  });

  it('shows a margin only where there is turnover, and the price of a new customer', () => {
    view({ ...DATA, newCustomerCost: null });
    expect(screen.getAllByText(/Стоимость нового клиента/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('links the Excel file with the same range and the language', () => {
    view(DATA);
    const link = screen.getByRole('link', { name: /Excel/ });
    expect(link.getAttribute('href')).toBe(
      '/api/admin/finance/report/export?from=2026-12-09&to=2026-12-10&lang=ru',
    );
  });

  it('names the customers of each level and those with none', () => {
    view(DATA);
    expect(screen.getByText('Без уровня')).toBeTruthy();
    expect(screen.getByText('Gold')).toBeTruthy();
  });

  it('shows the points, certificates and referral tables with the top inviters', () => {
    view(DATA);
    expect(screen.getByRole('heading', { name: 'Баллы' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Сертификаты' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Рефералы' })).toBeTruthy();
    expect(screen.getByText('Малика (@malika)')).toBeTruthy();
    // 45 % of the set holders bought a bottle
    expect(screen.getByText(/^45 %$/)).toBeTruthy();
  });

  it('says so when the range has no payment, and warns about a refused range', () => {
    view({ ...DATA, days: [] }, true);
    expect(screen.getByText('За этот период платежей нет')).toBeTruthy();
    // the loyalty tables are the period's too: points burn without a payment
    expect(screen.getByRole('heading', { name: 'Баллы' })).toBeTruthy();
    expect(screen.getAllByText(/Показаны последние 30 дней/).length).toBeGreaterThan(0);
  });
});
