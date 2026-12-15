// @vitest-environment jsdom
import type { StockFragranceRow } from '@lummi/contracts';
import { adminMessages } from '@lummi/i18n/admin';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CountEditor } from './stock/count-editor';
import { StockTable } from './stock-table';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace() {}, refresh() {} }) }));
vi.mock('@/lib/api', () => ({ browserApi: {} }));

const t = adminMessages.ru.admin;
afterEach(cleanup);

const row = (id: number, needsWeighing: boolean) =>
  ({
    fragranceId: id,
    name: `Атир ${id}`,
    hidden: false,
    level: 'ok',
    oilLevel: 'ok',
    concentrateGrams: 100,
    concentrateMl: 100,
    reservedGrams: 0,
    oilGrams: 50,
    drafts: 0,
    value: null,
    densityMgPerMl: 900,
    densitySource: 'estimate',
    needsWeighing,
  }) as unknown as StockFragranceRow;

const table = (rows: StockFragranceRow[], filterActive = false) =>
  render(
    <StockTable
      rows={rows}
      shown={{ default: 0, max: 99, own: [] } as never}
      lowConcentrateMl={10}
      lowOilGrams={10}
      total={rows.length}
      language="ru"
      filterActive={filterActive}
      t={t}
    />,
  );

describe('stock table: needs weighing', () => {
  it('one summary with the count, a short marker per row, no per-row sentence', () => {
    const { container } = table([row(1, true), row(2, true), row(3, false)]);
    const summary = screen.getByTestId('needs-weighing-summary');
    expect(summary.textContent).toContain('2 аромата ждут пересчёта');
    expect(within(summary).getByRole('link').getAttribute('href')).toBe(
      '/stock?filter=needsWeighing',
    );
    const markers = screen.getAllByTestId('needs-weighing');
    expect(markers).toHaveLength(2);
    for (const m of markers) expect(m.textContent).toBe('Пересчитайте');
    expect(container.textContent).not.toContain('по старому учёту.Пересчитайте');
    expect(container.textContent?.split('по старому учёту').length).toBe(2);
  });

  it('no summary when nothing needs weighing; no link when the filter is on', () => {
    table([row(1, false)]);
    expect(screen.queryByTestId('needs-weighing-summary')).toBeNull();
    cleanup();
    table([row(1, true)], true);
    expect(within(screen.getByTestId('needs-weighing-summary')).queryByRole('link')).toBeNull();
  });
});

describe('count editor: net line', () => {
  const editor = (tareValue: string, value: string) =>
    render(
      <CountEditor
        id="x"
        label="Остаток"
        unit="ml"
        edit={{ step: 'typing', value, reason: '' }}
        reserved={0}
        unitLabel="мл"
        saving={false}
        t={t}
        tare={{ value: tareValue, onChange() {}, densityMgPerMl: 900 }}
        onChange={() => {}}
        onSubmit={() => {}}
        onConfirmBelow={() => {}}
        onOverwrite={() => {}}
        onCancel={() => {}}
        onBack={() => {}}
      />,
    );

  it('is always present, polite and linked to the tare input', () => {
    editor('', '100');
    const line = screen.getByTestId('tare-net');
    expect(line.getAttribute('aria-live')).toBe('polite');
    expect(line.getAttribute('aria-atomic')).toBe('true');
    expect(line.textContent).toBe('');
    expect(screen.getByLabelText(t.stock.tareLabel).getAttribute('aria-describedby')).toContain(
      line.id,
    );
    cleanup();
    editor('20', '100');
    expect(screen.getByTestId('tare-net').textContent).toContain('80');
    cleanup();
    editor('200', '100');
    expect(screen.getByTestId('tare-net').textContent).toBe('');
  });
});
