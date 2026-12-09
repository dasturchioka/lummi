import { parseLocalDate, type FinanceReport } from '@lummi/contracts';
import type { Language } from '@lummi/i18n';
import { financeMessages } from '@lummi/i18n/finance';
import ExcelJS from 'exceljs';
import { MONEY, sheet } from '../reports/report-workbook';

const DAY = 'dd.mm.yyyy';
const PERCENT = '0.0%';
/** A day as an Excel date (Excel dates carry no zone). */
const excelDate = (day: string) => {
  const { year, month, day: d } = parseLocalDate(day);
  return new Date(Date.UTC(year, month - 1, d));
};

/**
 * The «Финансы» report as an Excel file (TZ Etap 2 §2.12 Б, ADR 0065), in the admin's language:
 * one sheet per table of the page, every day. It only lays out what `moneyDays` computed. Money
 * cells are numbers in whole so'm and days are real dates, so the owner can sum and sort. A cell
 * that has nothing to divide by (a margin, an average check) is left blank, never a zero.
 */
export async function financeWorkbook(report: FinanceReport, language: Language): Promise<Buffer> {
  const t = financeMessages[language].finance.report;
  const c = t.columns;
  const wb = new ExcelJS.Workbook();
  wb.title = `${t.title}: ${report.from} — ${report.to}`;
  const blank = (n: number | null) => (n === null ? '' : n);

  const sales = sheet(wb, t.salesTitle, [
    { header: t.day, key: 'day', width: 12, numFmt: DAY },
    { header: c.orders, key: 'orders', width: 10 },
    { header: c.turnover, key: 'turnover', width: 16, numFmt: MONEY },
    { header: c.miniapp, key: 'miniapp', width: 16, numFmt: MONEY },
    { header: c.uzum, key: 'uzum', width: 14, numFmt: MONEY },
    { header: c.goods, key: 'goods', width: 16, numFmt: MONEY },
    { header: c.freeDelivery, key: 'freeDelivery', width: 18, numFmt: MONEY },
    { header: c.commission, key: 'commission', width: 14, numFmt: MONEY },
    { header: c.tax, key: 'tax', width: 12, numFmt: MONEY },
    { header: c.ad, key: 'ad', width: 16, numFmt: MONEY },
    { header: c.profit, key: 'profit', width: 16, numFmt: MONEY },
    { header: c.margin, key: 'margin', width: 10, numFmt: PERCENT },
    { header: c.averageCheck, key: 'averageCheck', width: 16, numFmt: MONEY },
  ]);
  const salesRow = (
    f: FinanceReport['totals'],
    costs: FinanceReport['totalCosts'],
    day: Date | string,
  ) => ({
    day,
    orders: f.orders.count,
    turnover: f.turnover.total,
    miniapp: f.turnover.miniapp,
    uzum: f.turnover.uzum,
    ...costs,
    profit: f.profit.total,
    margin: blank(f.profit.margin),
    averageCheck: blank(f.orders.averageCheck),
  });
  for (const d of report.days) sales.addRow(salesRow(d.figures, d.costs, excelDate(d.day)));
  sales.addRow(salesRow(report.totals, report.totalCosts, t.total)).font = { bold: true };
  if (report.totals.profit.uncosted > 0)
    sales.addRow([t.uncosted.replace('{n}', String(report.totals.profit.uncosted))]);

  const bonuses = sheet(wb, t.bonusesTitle, [
    { header: t.day, key: 'day', width: 12, numFmt: DAY },
    { header: c.certificates, key: 'certificates', width: 16, numFmt: MONEY },
    { header: c.points, key: 'points', width: 14, numFmt: MONEY },
    { header: c.friendGift, key: 'friendGift', width: 18, numFmt: MONEY },
    { header: c.promo, key: 'promo', width: 26, numFmt: MONEY },
    { header: c.upgrade, key: 'upgrade', width: 16, numFmt: MONEY },
    { header: c.bonusesTotal, key: 'total', width: 16, numFmt: MONEY },
    { header: c.bonusesShare, key: 'share', width: 14, numFmt: PERCENT },
  ]);
  const bonusRow = (f: FinanceReport['totals'], day: Date | string) => ({
    day,
    certificates: f.bonuses.certificates.amount,
    points: f.bonuses.points.amount,
    friendGift: f.bonuses.friendGift.amount,
    promo: f.bonuses.promo.amount,
    upgrade: f.bonuses.upgrade.amount,
    total: f.bonuses.total,
    share: blank(f.bonuses.share),
  });
  for (const d of report.days) bonuses.addRow(bonusRow(d.figures, excelDate(d.day)));
  bonuses.addRow(bonusRow(report.totals, t.total)).font = { bold: true };

  const clients = sheet(wb, t.customersTitle, [
    { header: t.day, key: 'day', width: 12, numFmt: DAY },
    { header: c.newCustomers, key: 'new', width: 10 },
    { header: c.repeatCustomers, key: 'repeat', width: 12 },
    { header: c.newCustomerBonuses, key: 'bonuses', width: 22, numFmt: MONEY },
  ]);
  for (const d of report.days)
    clients.addRow({
      day: excelDate(d.day),
      new: d.figures.orders.new,
      repeat: d.figures.orders.repeat,
      bonuses: d.newCustomerBonuses,
    });
  clients.addRow({
    day: t.total,
    new: report.totals.orders.new,
    repeat: report.totals.orders.repeat,
    bonuses: report.totalNewCustomerBonuses,
  }).font = { bold: true };
  clients.addRow([]);
  clients.addRow([t.newCustomerCost, '', '', blank(report.newCustomerCost)]);
  clients.addRow([]);
  clients.addRow([t.tiersTitle]).font = { bold: true };
  for (const tier of report.tiers)
    clients.addRow([(language === 'uz' ? tier.nameUz : tier.nameRu) ?? t.noTier, tier.count]);

  return Buffer.from(await wb.xlsx.writeBuffer());
}
