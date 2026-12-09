// @vitest-environment jsdom
import type { MoneyFigures, MoneyReport } from '@lummi/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * The owner's «Деньги» (ADR 0057): the figures come from the server as they are; the block shows
 * them with the comparison to the period before and asks again when the period changes.
 */

const money = vi.fn();
vi.mock('@/lib/api', () => ({
  browserApi: { finance: { money: (args: unknown) => money(args) } },
}));

const { MoneyBlock } = await import('./money-block');

const bonus = (count: number, amount: number) => ({ count, amount });
const figures = (turnover: number, profit: number): MoneyFigures => ({
  turnover: { total: turnover, miniapp: turnover, uzum: 0 },
  profit: { total: profit, margin: turnover > 0 ? profit / turnover : null, uncosted: 0 },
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
const REPORT: MoneyReport = {
  period: 'today',
  range: { from: '2026-12-10', to: '2026-12-10' },
  previousRange: { from: '2026-12-09', to: '2026-12-09' },
  current: figures(200_000, 80_000),
  previous: figures(100_000, 50_000),
  debt: {
    points: { balance: 60_000, expiringIn30Days: 40_000, coming: 7_000 },
    certificates: { active: 3, amount: 150_000, expiringIn7Days: 1 },
  },
};

afterEach(() => {
  cleanup();
  money.mockReset();
});

describe('MoneyBlock', () => {
  it('shows the figures, the change against the period before and what is owed', async () => {
    money.mockResolvedValue({ status: 200, body: REPORT });
    render(<MoneyBlock language="ru" />);
    await screen.findByText('Оборот');
    expect(screen.getAllByText(/200\s?000/).length).toBeGreaterThan(0);
    // turnover doubled, profit +60 %
    expect(screen.getByText(/\+100\s?% к прошлому периоду/)).toBeTruthy();
    expect(screen.getByText(/\+60\s?% к прошлому периоду/)).toBeTruthy();
    expect(screen.getAllByText(/60\s?000/).length).toBeGreaterThan(0); // points on accounts
    expect(money).toHaveBeenCalledWith({ query: { period: 'today' } });
  });

  it('asks again for another period', async () => {
    money.mockResolvedValue({ status: 200, body: REPORT });
    render(<MoneyBlock language="ru" />);
    await screen.findByText('Оборот');
    fireEvent.click(screen.getByRole('button', { name: '7 дней' }));
    await waitFor(() => expect(money).toHaveBeenLastCalledWith({ query: { period: '7d' } }));
  });

  it('does not ask for a custom period that is not complete, and says so', async () => {
    money.mockResolvedValue({ status: 200, body: REPORT });
    render(<MoneyBlock language="ru" />);
    await screen.findByText('Оборот');
    fireEvent.click(screen.getByRole('button', { name: 'Свой период' }));
    fireEvent.click(screen.getByRole('button', { name: 'Показать' }));
    expect(await screen.findByText(/Укажите период/)).toBeTruthy();
    expect(money).toHaveBeenCalledTimes(1);
  });

  it('offers a retry when the server fails', async () => {
    money.mockResolvedValueOnce({ status: 500, body: {} });
    money.mockResolvedValueOnce({ status: 200, body: REPORT });
    render(<MoneyBlock language="ru" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Повторить' }));
    await screen.findByText('Оборот');
    expect(screen.getAllByText(/200\s?000/).length).toBeGreaterThan(0);
  });
});
