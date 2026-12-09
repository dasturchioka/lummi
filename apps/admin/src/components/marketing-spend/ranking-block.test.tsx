// @vitest-environment jsdom
import type { RankingReport, RankingRow } from '@lummi/contracts';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * «Что работает лучше» in the admin (ADR 0060, 0063): the rows as the server ranked them, the
 * «ещё считается» note on a young campaign and the Excel link that carries the range and language.
 */

const ranking = vi.fn();
vi.mock('@/lib/api', () => ({
  browserApi: { finance: { marketingRanking: (a: unknown) => ranking(a) } },
}));
vi.mock('@/components/page-header', () => ({ PageHeader: () => null }));

const { MarketingSpendView } = await import('./marketing-spend-view');

const row = (over: Partial<RankingRow>): RankingRow => ({
  campaignId: 1,
  name: 'Блогер Малика',
  channel: 'blogger',
  spent: 100_000,
  clicks: 10,
  newCustomers: 2,
  conversion: 0.2,
  cac: 50_000,
  revenue30: 300_000,
  revenue90: 300_000,
  profit30: 150_000,
  profit90: 200_000,
  payback: 2,
  verdict: 'green',
  counting: false,
  ...over,
});
const REPORT: RankingReport = {
  range: { from: '2026-11-11', to: '2026-12-10' },
  rows: [
    row({}),
    row({ campaignId: 2, name: 'Таргет', payback: 0.4, verdict: 'red', counting: true }),
  ],
  totalSpent: 250_000,
  generalSpent: 50_000,
  newCustomers: 4,
  overallCac: 62_500,
  thresholds: { green: 1.5, yellow: 1 },
};

afterEach(() => {
  cleanup();
  ranking.mockReset();
});

const view = (language: 'ru' | 'uz') => (
  <MarketingSpendView
    language={language}
    initialCampaigns={[]}
    initialExpenses={{ items: [], total: 0 }}
    links={[]}
    promos={[]}
    fragrances={[]}
  />
);

describe('the ranking block', () => {
  it('marks only the young campaign «ещё считается» and links the Excel file with range and language', async () => {
    ranking.mockResolvedValue({ status: 200, body: REPORT });
    render(view('ru'));
    await screen.findByText('Таргет');
    expect(screen.getAllByTestId('ranking-counting')).toHaveLength(1);
    expect(screen.getByText('ещё считается')).toBeTruthy();
    const link = screen.getByTestId('ranking-export') as HTMLAnchorElement;
    const url = new URL(link.href, 'http://x');
    expect(url.pathname).toBe('/api/admin/finance/marketing-ranking/export');
    expect(url.searchParams.get('lang')).toBe('ru');
    expect(url.searchParams.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(url.searchParams.get('to')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(link.textContent).toContain('Скачать в Excel');
  });

  it('defaults to the Tashkent day, not the UTC one, in the small hours after midnight', async () => {
    // 02:55 on 10 December in Tashkent is still 9 December in UTC
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-09T21:55:00Z') });
    try {
      ranking.mockResolvedValue({ status: 200, body: REPORT });
      render(view('ru'));
      await waitFor(() => expect(ranking).toHaveBeenCalled());
      expect(ranking.mock.calls[0]![0]).toEqual({
        query: { from: '2026-11-11', to: '2026-12-10' },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks the file in Uzbek for the Uzbek admin', async () => {
    ranking.mockResolvedValue({ status: 200, body: REPORT });
    render(view('uz'));
    await waitFor(() => expect(ranking).toHaveBeenCalled());
    const link = screen.getByTestId('ranking-export') as HTMLAnchorElement;
    expect(new URL(link.href, 'http://x').searchParams.get('lang')).toBe('uz');
    expect(link.textContent).toContain('Excelda yuklab olish');
  });
});
