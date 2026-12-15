// @vitest-environment jsdom
import type { MarketingMonth } from '@lummi/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * The owner's «Маркетинг за месяц» (ADR 0063): the figures come from the server as they are; the
 * row shows them in the admin's language and says so plainly when there is no best or worst yet.
 */

const marketingMonth = vi.fn();
vi.mock('@/lib/api', () => ({
  browserApi: { finance: { marketingMonth: () => marketingMonth() } },
}));

const { MarketingMonthRow } = await import('./marketing-month-row');

const MONTH: MarketingMonth = {
  range: { from: '2026-12-01', to: '2026-12-10' },
  spent: 650_000,
  newCustomers: 5,
  overallCac: 130_000,
  best: {
    campaignId: 1,
    name: 'Блогер Малика',
    channel: 'blogger',
    payback: 2.4,
    verdict: 'green',
  },
  worst: { campaignId: 2, name: 'Таргет', channel: 'instagram_ads', payback: 0.9, verdict: 'red' },
};

afterEach(() => {
  cleanup();
  marketingMonth.mockReset();
});

describe('MarketingMonthRow', () => {
  it('shows what the month cost, the new customers, the price of one and the best and worst', async () => {
    marketingMonth.mockResolvedValue({ status: 200, body: MONTH });
    render(<MarketingMonthRow language="ru" />);
    await screen.findByText('Блогер Малика');
    expect(screen.getByText('Маркетинг за месяц')).toBeTruthy();
    expect(screen.getByText(/650\s?000/)).toBeTruthy();
    expect(screen.getByText(/130\s?000/)).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.getByText(/окупаемость 2,4×/)).toBeTruthy();
    expect(screen.getByText('Таргет')).toBeTruthy();
    expect(screen.getByText(/окупаемость 0,9×/)).toBeTruthy();
  });

  it('speaks Uzbek in the Uzbek admin', async () => {
    marketingMonth.mockResolvedValue({ status: 200, body: MONTH });
    render(<MarketingMonthRow language="uz" />);
    await screen.findByText('Блогер Малика');
    expect(screen.getByText('Oylik marketing')).toBeTruthy();
    expect(screen.getByText('Eng yaxshi reklama')).toBeTruthy();
    expect(screen.getByText(/oqlanish 2,4×/)).toBeTruthy();
  });

  it('says «пока нет» and a dash when there is nothing to name or divide by', async () => {
    marketingMonth.mockResolvedValue({
      status: 200,
      body: { ...MONTH, spent: 0, newCustomers: 0, overallCac: null, best: null, worst: null },
    });
    render(<MarketingMonthRow language="ru" />);
    await screen.findAllByText('пока нет');
    expect(screen.getAllByText('пока нет')).toHaveLength(2);
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('offers a retry when the server fails', async () => {
    marketingMonth.mockResolvedValueOnce({ status: 500, body: {} });
    marketingMonth.mockResolvedValueOnce({ status: 200, body: MONTH });
    render(<MarketingMonthRow language="ru" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Повторить' }));
    await waitFor(() => expect(screen.getByText('Блогер Малика')).toBeTruthy());
  });
});
