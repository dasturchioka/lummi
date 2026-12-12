// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isBusy } from '@/components/shell/auto-refresh';
import { Dialog, DialogContent, DialogTitle } from './dialog';
import { DateInput, monthDays } from './date-input';

afterEach(cleanup);

describe('monthDays', () => {
  it('starts on the Monday before the 1st and runs six weeks', () => {
    const days = monthDays('2026-12');
    expect(days).toHaveLength(42);
    expect(days[0]).toBe('2026-11-30');
    expect(days[41]).toBe('2027-01-10');
  });
});

describe('DateInput', () => {
  it('writes the picked day into its input and reports it', () => {
    HTMLElement.prototype.showPopover = vi.fn();
    HTMLElement.prototype.hidePopover = vi.fn();
    const onChange = vi.fn();
    const { container } = render(
      <DateInput
        name="from"
        defaultValue="2026-12-10"
        onChange={(e) => onChange(e.target.value)}
      />,
    );
    fireEvent.click(screen.getByText('10.12.2026'));
    fireEvent.click(screen.getByRole('button', { name: '15.12.2026', hidden: true }));
    expect(onChange).toHaveBeenCalledWith('2026-12-15');
    expect(container.querySelector('input')?.value).toBe('2026-12-15');
    expect(screen.getByText('15.12.2026')).toBeTruthy();
  });

  it('shows what a form library writes through its ref, and a wrapping label names the button', () => {
    const ref = (node: HTMLInputElement | null) => {
      if (node) node.value = '2026-12-31';
    };
    render(
      <label>
        До
        <DateInput name="end" ref={ref} />
      </label>,
    );
    expect(screen.getByText('31.12.2026')).toBeTruthy();
    expect(screen.getByLabelText(/До/, { selector: 'button' })).toBeTruthy();
  });

  it('follows a new default, as after «Сбросить»', () => {
    const { rerender } = render(<DateInput defaultValue="2026-12-01" />);
    expect(screen.getByText('01.12.2026')).toBeTruthy();
    rerender(<DateInput defaultValue="" />);
    expect(screen.getByText('Выберите дату')).toBeTruthy();
  });

  it('closes the grid on Escape and leaves the dialog around it', () => {
    const close = vi.fn();
    const matches = Element.prototype.matches;
    const open = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (
      this: Element,
      selector: string,
    ) {
      return selector === ':popover-open'
        ? this.hasAttribute('popover')
        : matches.call(this, selector);
    });
    HTMLElement.prototype.hidePopover = vi.fn();
    render(
      <Dialog open onOpenChange={close}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Возврат</DialogTitle>
          <DateInput />
        </DialogContent>
      </Dialog>,
    );
    fireEvent.keyDown(screen.getByText('Выберите дату'), { key: 'Escape' });
    expect(HTMLElement.prototype.hidePopover).toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it('does not hold the auto refresh while the grid is closed', () => {
    render(<DateInput />);
    expect(isBusy()).toBe(false);
  });
});
