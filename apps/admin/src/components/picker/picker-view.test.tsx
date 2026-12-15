// @vitest-environment jsdom
import { adminMessages } from '@lummi/i18n/admin';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navFor } from '@/lib/nav';
import type { AdminPickerDto } from './picker-view';

vi.mock('next/navigation', () => ({ usePathname: () => '/picker' }));

const update = vi.fn();
const get = vi.fn();
vi.mock('@/lib/api', () => ({
  browserApi: {
    settings: { update: (a: unknown) => update(a) },
    adminPicker: { get: (a: unknown) => get(a) },
  },
}));

const { PickerView } = await import('./picker-view');

/*
 * «AI-подбор» (ADR 0066): the switch calls the settings route for picker.enabled, the money block
 * reads the server's estimate, the share is «—» without picks, the history pages on the cursor.
 */
afterEach(cleanup);
beforeEach(() => {
  update.mockReset();
  get.mockReset();
});

const session = (id: number, over: Partial<AdminPickerDto['history'][number]> = {}) => ({
  id,
  customerId: 100 + id,
  customerName: `Клиент ${id}`,
  createdAt: '2026-12-09T05:30:00.000Z',
  answers: {
    audience: 'femme' as const,
    season: 'warm' as const,
    tastes: ['fresh' as const, 'floral' as const],
    intensity: 'medium' as const,
    budget: 'mid' as const,
  },
  question: null,
  refinements: 1,
  aiUsed: true,
  picks: [
    { fragranceId: 1, name: 'Symphony' },
    { fragranceId: 2, name: 'Aurora' },
  ],
  bought: false,
  ...over,
});

const data = (over: Partial<AdminPickerDto> = {}): AdminPickerDto => ({
  enabled: true,
  aiConfigured: true,
  monthlyBudget: 200_000,
  spentThisMonth: 50_000,
  callsThisMonth: 125,
  billed: null,
  budgetReached: false,
  sessions30d: 40,
  bought30d: 10,
  boughtShare: 0.25,
  history: [session(1, { bought: true, question: 'Что-то лёгкое на лето' }), session(2)],
  nextCursor: null,
  ...over,
});

const view = (d: AdminPickerDto, lang: 'ru' | 'uz' = 'ru') =>
  render(<PickerView t={adminMessages[lang].admin} language={lang} initial={d} pageSize={30} />);

describe('PickerView', () => {
  it('shows the state, the spend against the budget, the stats and the history row', () => {
    view(data());
    expect(
      screen.getByRole('switch', { name: 'AI-подбор для клиентов' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(screen.getByTestId('spent').textContent).toBe('50\u202f000\u202fсум');
    expect(screen.getByText(/из 200 000 сум/)).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25');
    expect(screen.getByText('Обращений к AI: 125')).toBeTruthy();
    expect(screen.getByText('25 %')).toBeTruthy();
    expect(screen.queryByText(/Ключ AI не задан/)).toBeNull();
    const rows = screen.getAllByRole('row');
    expect(rows).toHaveLength(3);
    const first = within(rows[1]!);
    expect(first.getByText('09.12.2026 10:30')).toBeTruthy(); // Tashkent is UTC+5
    expect(first.getByRole('link', { name: 'Клиент 1' }).getAttribute('href')).toBe(
      '/customers/101',
    );
    expect(first.getByText('Свежее')).toBeTruthy();
    expect(first.getByText('Что-то лёгкое на лето')).toBeTruthy();
    expect(first.getByText('Symphony, Aurora')).toBeTruthy();
    expect(first.getByText('купили')).toBeTruthy();
    expect(within(rows[2]!).queryByText('купили')).toBeNull();
    expect(screen.getByRole('link', { name: 'Открыть настройки' }).getAttribute('href')).toBe(
      '/settings',
    );
  });

  it('turns the picker off through the settings route and shows the new state', async () => {
    update.mockResolvedValue({ status: 200, body: { value: false } });
    view(data());
    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({
        params: { key: 'picker.enabled' },
        body: { value: false },
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false'),
    );
    expect(screen.getByText('Выключен')).toBeTruthy();
    expect(screen.getByText('Сохранено')).toBeTruthy();
  });

  it('keeps the state and says so when the save fails', async () => {
    update.mockResolvedValue({ status: 500, body: {} });
    view(data({ enabled: false }));
    fireEvent.click(screen.getByRole('switch'));
    await screen.findByText(/Не удалось сохранить/);
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  });

  it('says when the AI key is missing', () => {
    view(data({ aiConfigured: false }));
    expect(screen.getByText('Ключ AI не задан: показываем подбор без текста AI.')).toBeTruthy();
  });

  it('warns when the month budget is reached and the bar is full', () => {
    view(data({ budgetReached: true, spentThisMonth: 200_000 }));
    expect(screen.getByText('Лимит достигнут')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100');
  });

  it('says a zero limit means no AI texts, not that a limit was reached', () => {
    view(data({ budgetReached: true, monthlyBudget: 0 }));
    expect(screen.getByText(/Лимит 0: AI тексты не пишет/)).toBeTruthy();
    expect(screen.queryByText('Лимит достигнут')).toBeNull();
  });

  it('shows a dash for the share while there are no picks, and an empty history', () => {
    view(data({ sessions30d: 0, bought30d: 0, boughtShare: null, history: [] }));
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.getByText('Подборов пока нет')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('adds the next page on «Показать ещё» and hides the button at the end', async () => {
    get.mockResolvedValue({
      status: 200,
      body: data({ history: [session(2), session(3)], nextCursor: null }),
    });
    view(data({ nextCursor: 'c1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }));
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(4)); // header + 1, 2, 3 (2 not twice)
    expect(get).toHaveBeenCalledWith({ query: { cursor: 'c1', limit: 30 } });
    expect(screen.queryByRole('button', { name: 'Показать ещё' })).toBeNull();
  });

  it('says so when the next page fails and keeps the button', async () => {
    get.mockResolvedValue({ status: 500, body: {} });
    view(data({ nextCursor: 'c1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }));
    await screen.findByText(/Не удалось загрузить/);
    expect(screen.getByRole('button', { name: 'Показать ещё' })).toBeTruthy();
  });

  it('reads in Uzbek with soʻm', () => {
    view(data(), 'uz');
    expect(screen.getByTestId('spent').textContent).toBe('50\u202f000\u202fsoʻm');
    expect(screen.getByText('AI tanlov')).toBeTruthy();
  });
});

describe('the nav item', () => {
  it('sits in Marketing for the owner and is hidden from a manager', () => {
    const owner = navFor('owner').find((g) => g.key === 'marketing')!;
    expect(owner.items.some((i) => i.key === 'picker' && i.href === '/picker')).toBe(true);
    const manager = navFor('manager').flatMap((g) => g.items);
    expect(manager.some((i) => i.key === 'picker')).toBe(false);
  });
});

describe('the OpenAI bill', () => {
  it('shows it in place of the estimate', () => {
    view(data({ billed: { usd: 1.5, som: 18_750 } }));
    expect(screen.getByTestId('spent').textContent).toContain('750');
    expect(screen.getByText(/OpenAI: \$1\.50/)).toBeTruthy();
  });
});
