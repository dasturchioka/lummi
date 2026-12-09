import { formatCalendarDate, formatMoney } from '@lummi/i18n';
import type { MoneyDebt, MoneyFigures, RankingReport } from '@lummi/contracts';

/** ` (▲ 12% к вчера)` against a base, or nothing when there is no base to compare with. */
function against(now: number, before: number, vs: string): string {
  if (before <= 0) return '';
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? ` (без изменений ${vs})` : ` (${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% ${vs})`;
}

const share = (x: number | null) =>
  x === null ? '—' : `${(Math.round(x * 1000) / 10).toString().replace('.', ',')}%`;

/**
 * «Новых клиентов: 5 (Блогер Малика 3, Таргет 1, без источника 1)»: the new customers of the day
 * (or week) and the campaigns that brought them, the most first. What no campaign claims is
 * «без источника». With none it is just «0».
 */
export function newCustomersLine(ranking: Pick<RankingReport, 'newCustomers' | 'rows'>): string {
  const total = ranking.newCustomers;
  if (total === 0) return 'Новых клиентов: 0';
  const named = ranking.rows
    .filter((r) => r.newCustomers > 0)
    .sort((a, b) => b.newCustomers - a.newCustomers || a.name.localeCompare(b.name, 'ru'))
    .map((r) => `${r.name} ${r.newCustomers}`);
  const unsourced = total - ranking.rows.reduce((n, r) => n + r.newCustomers, 0);
  if (unsourced > 0) named.push(`без источника ${unsourced}`);
  return `Новых клиентов: ${total} (${named.join(', ')})`;
}

/**
 * The owner's summary (TZ Etap 2 §2.12 Г, ADR 0058): staff-facing, so always Russian. A day or,
 * on Mondays, the week; each figure against the same length before it.
 */
export function summaryText(input: {
  kind: 'daily' | 'weekly';
  range: { from: string; to: string };
  current: MoneyFigures;
  previous: MoneyFigures;
  debt: MoneyDebt;
  /** The ranking of the same range, for the new customers and their campaigns (ADR 0063). */
  acquisition?: Pick<RankingReport, 'newCustomers' | 'rows'>;
}): string {
  const { kind, range, current: c, previous: p, debt, acquisition } = input;
  const money = (n: number) => formatMoney(n, 'ru');
  const vs = kind === 'daily' ? 'к вчера' : 'к прошлой неделе';
  const title =
    kind === 'daily'
      ? `Итоги дня · ${formatCalendarDate(range.to, 'ru')}`
      : `Итоги недели · ${formatCalendarDate(range.from, 'ru')} — ${formatCalendarDate(range.to, 'ru')}`;
  const lines = [
    title,
    '',
    `Оборот: ${money(c.turnover.total)}${against(c.turnover.total, p.turnover.total, vs)}`,
    `Прибыль: ${money(c.profit.total)} (маржа ${share(c.profit.margin)})${against(c.profit.total, p.profit.total, vs)}`,
    `Заказов: ${c.orders.count} (новых ${c.orders.new}, повторных ${c.orders.repeat})${
      c.orders.averageCheck === null ? '' : `, средний чек ${money(c.orders.averageCheck)}`
    }`,
    `Отдано бонусами: ${money(c.bonuses.total)} (${share(c.bonuses.share)} оборота)`,
  ];
  if (c.profit.uncosted > 0)
    lines.push(`Без себестоимости: ${c.profit.uncosted}, в прибыль не вошли`);
  if (acquisition) lines.push('', newCustomersLine(acquisition));
  lines.push(
    '',
    `Долг перед клиентами: баллы на счетах ${money(debt.points.balance)} (сгорят за 30 дней ${money(debt.points.expiringIn30Days)}), скоро придут ${money(debt.points.coming)}; сертификаты ${debt.certificates.active} шт. на ${money(debt.certificates.amount)}`,
  );
  return lines.join('\n');
}
