// @vitest-environment jsdom
import type { CustomerCard } from '@lummi/contracts';
import { adminMessages } from '@lummi/i18n/admin';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CustomerCardBlocks } from './customer-card';

/*
 * The customer card's club, referral and finance blocks (ADR 0062): the server decides who gets
 * the money figures (`finance` is null for a manager), the screen shows exactly what it got.
 */
vi.mock('next/navigation', () => ({ usePathname: () => '/customers/1' }));
afterEach(cleanup);

const t = adminMessages.ru.admin;
const nb = (s: string) => s.replace(/\s/g, ' ');

const card = (over: Partial<CustomerCard> = {}): CustomerCard => ({
  club: {
    enabled: true,
    tier: { key: 'gold', nameRu: 'Золото', nameUz: 'Oltin', percent: 7 },
    balance: {
      usable: 12_000,
      welcome: 0,
      welcomeMinOrder: 100_000,
      pending: 3_000,
      pendingOn: '2026-12-20',
      endingSoon: null,
    },
    certificate: { amount: 50_000, lastDay: '2027-01-07', daysLeft: 28 },
    history: [
      {
        id: 1,
        kind: 'adjust',
        reason: 'Подарок',
        delta: -500,
        orderNumber: null,
        at: '2026-12-01T05:00:00.000Z',
      },
    ],
  },
  referral: { invitedBy: { id: 7, name: 'Ali Valiyev' }, invited: 3, invitedWithOrder: 2 },
  finance: {
    purchases: { allTime: 1_530_000, lastWindow: 830_000, windowDays: 365, orders: 4 },
    profit: { total: 410_000, costedOrders: 3, uncostedOrders: 1 },
  },
  ...over,
});

const view = (c: CustomerCard, isOwner: boolean, language: 'ru' | 'uz' = 'ru') =>
  render(
    <CustomerCardBlocks
      card={c}
      isOwner={isOwner}
      language={language}
      t={adminMessages[language].admin}
    />,
  );

describe('CustomerCardBlocks, as the owner', () => {
  it('shows purchases for all time and the window, the profit, and what is not costed', () => {
    view(card(), true);
    const money = screen.getByTestId('customer-finance');
    expect(nb(within(money).getByTestId('card-purchases-all').textContent ?? '')).toContain(
      '1 530 000',
    );
    expect(within(money).getByTestId('card-purchases-all').textContent).toContain('заказов: 4');
    expect(nb(within(money).getByTestId('card-purchases-window').textContent ?? '')).toContain(
      '830 000',
    );
    expect(within(money).getByText(/за 365 дн\./)).toBeTruthy();
    const profit = within(money).getByTestId('card-profit').textContent ?? '';
    expect(nb(profit)).toContain('410 000');
    expect(profit).toContain('без себестоимости: 1');
  });

  it('leaves the club panel to the page: no manager summary here', () => {
    view(card(), true);
    expect(screen.queryByTestId('customer-club-summary')).toBeNull();
    expect(screen.getByTestId('customer-referral')).toBeTruthy();
  });
});

describe('CustomerCardBlocks, as a manager', () => {
  it('shows the level, the points, the certificate and the moves, and no money block', () => {
    view(card({ finance: null }), false);
    expect(screen.queryByTestId('customer-finance')).toBeNull();
    expect(screen.getByTestId('card-tier').textContent).toContain('Золото');
    expect(nb(screen.getByTestId('card-usable').textContent ?? '')).toBe('12 000');
    expect(screen.getByTestId('card-pending').textContent).toContain('3');
    expect(nb(screen.getByTestId('card-certificate').textContent ?? '')).toContain('50 000');
    expect(screen.getByText(t.club.historyTitle)).toBeTruthy();
    expect(screen.getByText('−500')).toBeTruthy();
    expect(screen.queryByText(/Прибыль/)).toBeNull();
    expect(screen.queryByText(/Покупки/)).toBeNull();
  });

  it('says so when there is no level and no certificate', () => {
    const base = card({ finance: null });
    view({ ...base, club: { ...base.club, tier: null, certificate: null, history: [] } }, false);
    expect(screen.getByTestId('card-tier').textContent).toBe(t.club.noTier);
    expect(screen.getByTestId('card-certificate').textContent).toBe(t.club.noCertificate);
    expect(screen.getByText(t.club.historyEmpty)).toBeTruthy();
  });
});

describe('the referral block', () => {
  it('links the inviter and counts the friends brought', () => {
    view(card(), true);
    const link = screen.getByRole('link', { name: 'Ali Valiyev' });
    expect(link.getAttribute('href')).toBe('/customers/7');
    expect(screen.getByTestId('card-invited').textContent).toBe('3 · с заказом: 2');
  });

  it('says the customer came on their own, in Uzbek too', () => {
    view(card({ referral: { invitedBy: null, invited: 0, invitedWithOrder: 0 } }), true, 'uz');
    expect(screen.getByTestId('card-invited-by').textContent).toBe('o‘zi kelgan');
    expect(screen.getByTestId('card-invited').textContent).toBe('0 · buyurtma bilan: 0');
    expect(screen.queryByRole('link')).toBeNull();
  });
});
