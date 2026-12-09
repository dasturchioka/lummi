import type { MoneyDebt, MoneyFigures } from '@lummi/contracts';
import { describe, expect, it } from 'vitest';
import { summaryText } from '../src/finance/summary-text';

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
