import type { RankingReport } from '@lummi/contracts';
import { formatCalendarDate, type Language } from '@lummi/i18n';
import { marketingSpendMessages } from '@lummi/i18n/marketing-spend';
import ExcelJS from 'exceljs';
import { MONEY, sheet } from '../reports/report-workbook';

const PERCENT = '0.0%';
const TIMES = '0.0';

/**
 * «Что работает лучше» as an Excel file (TZ Etap 2 §2.13 п. 5, ADR 0063), in the admin's
 * language. It only lays out what `marketingRanking` computed, in the same order (best payback
 * first). Money cells are numbers in whole so'm, the conversion a percentage, the payback a
 * number; the verdict colour is text (green, yellow, red) and a campaign younger than 90 days is
 * marked «ещё считается». The second sheet carries the totals, general marketing included.
 */
export async function rankingWorkbook(report: RankingReport, language: Language): Promise<Buffer> {
  const m = marketingSpendMessages[language].marketingSpend;
  const r = m.ranking;
  const x = r.excel;
  const wb = new ExcelJS.Workbook();
  wb.title = `${r.title}: ${report.range.from} — ${report.range.to}`;

  const ws = sheet(wb, x.sheet, [
    { header: x.campaign, key: 'name', width: 34 },
    { header: x.channel, key: 'channel', width: 20 },
    { header: r.spent, key: 'spent', width: 16, numFmt: MONEY },
    { header: r.clicks, key: 'clicks', width: 12 },
    { header: r.newCustomers, key: 'newCustomers', width: 14 },
    { header: r.conversion, key: 'conversion', width: 12, numFmt: PERCENT },
    { header: r.cac, key: 'cac', width: 16, numFmt: MONEY },
    { header: x.revenue30, key: 'revenue30', width: 18, numFmt: MONEY },
    { header: r.profit30, key: 'profit30', width: 18, numFmt: MONEY },
    { header: x.revenue90, key: 'revenue90', width: 18, numFmt: MONEY },
    { header: r.profit90, key: 'profit90', width: 18, numFmt: MONEY },
    { header: r.payback, key: 'payback', width: 14, numFmt: TIMES },
    { header: x.verdict, key: 'verdict', width: 14 },
    { header: x.note, key: 'note', width: 18 },
  ]);
  for (const row of report.rows)
    ws.addRow({
      name: row.name,
      channel: m.channel[row.channel as keyof typeof m.channel] ?? row.channel,
      spent: row.spent,
      clicks: row.clicks,
      newCustomers: row.newCustomers,
      conversion: row.conversion ?? '',
      cac: row.cac ?? '',
      revenue30: row.revenue30,
      profit30: row.profit30,
      revenue90: row.revenue90,
      profit90: row.profit90,
      payback: row.payback ?? '',
      verdict: x.verdictText[row.verdict],
      note: row.counting ? r.counting : '',
    });

  const totals = wb.addWorksheet(x.totalSheet);
  totals.columns = [
    { key: 'k', width: 34 },
    { key: 'v', width: 28, style: { alignment: { horizontal: 'right' } } },
  ];
  const { from, to } = report.range;
  const lines: [string, string | number, string?][] = [
    [x.period, `${formatCalendarDate(from, language)} — ${formatCalendarDate(to, language)}`],
    [x.totalSpent, report.totalSpent, MONEY],
    [x.generalSpent, report.generalSpent, MONEY],
    [x.newCustomers, report.newCustomers],
    [x.overallCac, report.overallCac ?? '', MONEY],
  ];
  for (const [k, v, fmt] of lines) {
    const row = totals.addRow({ k, v });
    row.getCell('k').font = { bold: true };
    if (fmt) row.getCell('v').numFmt = fmt;
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
