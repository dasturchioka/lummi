import type { MoneyDebt, MoneyFigures } from '@lummi/contracts';
import { describe, expect, it } from 'vitest';
import { newCustomersLine, summaryText } from '../src/finance/summary-text';

const bonus = { count: 0, amount: 0 };
const figures = (over: Partial<MoneyFigures> = {}): MoneyFigures => ({
  turnover: { total: 4_850_000, miniapp: 3_410_000, uzum: 1_440_000 },
  profit: { total: 2_960_000, margin: 0.61, uncosted: 0 },
  orders: { count: 23, new: 9, repeat: 14, averageCheck: 210_870 },
  bonuses: {
    total: 418_000,
    share: 0.086,
    certificates: bonus,
    points: bonus,
    friendGift: bonus,
    promo: bonus,
    upgrade: bonus,
  },
  ...over,
});
const debt: MoneyDebt = {
  points: { balance: 2_340_000, expiringIn30Days: 410_000, coming: 186_000 },
  certificates: { active: 37, amount: 1_850_000, expiringIn7Days: 9 },
};

describe('summaryText (the TZ example)', () => {
  it('writes the day with the comparison to yesterday', () => {
    const text = summaryText({
      kind: 'daily',
      range: { from: '2026-12-10', to: '2026-12-10' },
      current: figures(),
      previous: figures({
        turnover: { total: 4_330_000, miniapp: 0, uzum: 0 },
        profit: { total: 2_643_000, margin: 0.61, uncosted: 0 },
      }),
      debt,
    });
    expect(text).toContain('Итоги дня · 10 декабря');
    expect(text).toMatch(/Оборот: 4.850.000.сум \(▲ 12% к вчера\)/);
    expect(text).toMatch(/Прибыль: 2.960.000.сум \(маржа 61%\) \(▲ 12% к вчера\)/);
    expect(text).toContain('Заказов: 23 (новых 9, повторных 14), средний чек');
    expect(text).toContain('(8,6% оборота)');
    expect(text).toMatch(/баллы на счетах 2.340.000.сум \(сгорят за 30 дней 410.000.сум\)/);
    expect(text).toMatch(/сертификаты 37 шт\. на 1.850.000.сум/);
  });

  it('says nothing about a change when yesterday had no money, and flags uncosted orders', () => {
    const empty = figures({
      turnover: { total: 0, miniapp: 0, uzum: 0 },
      profit: { total: 0, margin: null, uncosted: 0 },
    });
    const text = summaryText({
      kind: 'daily',
      range: { from: '2026-12-10', to: '2026-12-10' },
      current: figures({ profit: { total: 1, margin: null, uncosted: 2 } }),
      previous: empty,
      debt,
    });
    expect(text).not.toContain('к вчера');
    expect(text).toContain('Без себестоимости: 2');
    expect(text).toContain('маржа —');
  });

  it('writes the week against the week before', () => {
    const text = summaryText({
      kind: 'weekly',
      range: { from: '2026-12-08', to: '2026-12-14' },
      current: figures(),
      previous: figures({ turnover: { total: 9_700_000, miniapp: 0, uzum: 0 } }),
      debt,
    });
    expect(text).toContain('Итоги недели · 8 декабря');
    expect(text).toContain('▼ 50% к прошлой неделе');
  });
});

/** The line for new customers and their campaigns (ADR 0063). */
const row = (name: string, newCustomers: number) => ({ name, newCustomers });
const rank = (newCustomers: number, rows: ReturnType<typeof row>[]) =>
  ({ newCustomers, rows }) as Parameters<typeof newCustomersLine>[0];

describe('newCustomersLine', () => {
  it('lists the campaigns, the most customers first, and what no campaign claims as «без источника»', () => {
    expect(
      newCustomersLine(rank(7, [row('Таргет', 1), row('Блогер Малика', 3), row('Рассылка', 1)])),
    ).toBe('Новых клиентов: 7 (Блогер Малика 3, Рассылка 1, Таргет 1, без источника 2)');
  });

  it('leaves «без источника» out when every new customer has a campaign', () => {
    expect(newCustomersLine(rank(2, [row('Таргет', 2)]))).toBe('Новых клиентов: 2 (Таргет 2)');
  });

  it('skips campaigns with no new customer in the range (spend or clicks only)', () => {
    expect(newCustomersLine(rank(1, [row('Тихая', 0)]))).toBe(
      'Новых клиентов: 1 (без источника 1)',
    );
  });

  it('is just «0» with none', () => {
    expect(newCustomersLine(rank(0, []))).toBe('Новых клиентов: 0');
  });
});

describe('summaryText with new customers', () => {
  const base = {
    kind: 'daily' as const,
    range: { from: '2026-12-10', to: '2026-12-10' },
    current: figures(),
    previous: figures(),
    debt,
  };

  it('adds the line before the debt when the ranking is given, and not otherwise', () => {
    const text = summaryText({ ...base, acquisition: rank(1, [row('Таргет', 1)]) });
    expect(text).toContain('Новых клиентов: 1 (Таргет 1)');
    expect(text.indexOf('Новых клиентов')).toBeLessThan(text.indexOf('Долг перед клиентами'));
    expect(summaryText(base)).not.toContain('Новых клиентов');
  });
});
