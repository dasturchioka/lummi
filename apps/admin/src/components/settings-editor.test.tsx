// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { adminMessages } from '@lummi/i18n/admin';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsEditor } from './settings-editor';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

afterEach(cleanup);

const t = adminMessages.ru.admin;
const visibleRows = () =>
  Array.from(document.querySelectorAll('li')).filter(
    (li) => li.querySelector('code') && !li.hidden,
  );
const keysShown = () => visibleRows().map((li) => li.querySelector('code')?.textContent);

function setup() {
  render(<SettingsEditor states={[]} language="ru" t={t} />);
  return screen.getByRole('searchbox', { name: t.settings.search });
}

describe('SettingsEditor search', () => {
  it('shows every setting while the box is empty', () => {
    setup();
    expect(visibleRows().length).toBeGreaterThan(50);
  });

  it('finds a setting by its Russian label, in any case', () => {
    const box = setup();
    fireEvent.change(box, { target: { value: 'ПЛОТНОСТЬ спирта' } });
    expect(keysShown()).toEqual(['cost.liquid.ethanolDensity']);
  });

  it('finds it by the Uzbek label typed with a plain apostrophe, and by the key', () => {
    const box = setup();
    // other settings may mention it in their hint; the one named so must be among them
    fireEvent.change(box, { target: { value: 'spirt zichligi' } });
    expect(keysShown()).toContain('cost.liquid.ethanolDensity');
    fireEvent.change(box, { target: { value: 'ethanolDensity' } });
    expect(keysShown()).toEqual(['cost.liquid.ethanolDensity']);
  });

  it('hides the areas that have no match, and says so when nothing matches', () => {
    const box = setup();
    fireEvent.change(box, { target: { value: 'zzzzqqq' } });
    expect(keysShown()).toEqual([]);
    expect(screen.getByText(t.settings.searchEmpty)).toBeTruthy();
    expect(document.querySelectorAll('section:not([hidden])').length).toBe(0);
  });

  it('keeps an unsaved edit while the search hides its row', () => {
    const box = setup();
    fireEvent.change(box, { target: { value: 'плотность спирта' } });
    const input = screen.getByRole('textbox', { name: 'Плотность спирта, г/мл' });
    fireEvent.change(input, { target: { value: '0.95' } });
    fireEvent.change(box, { target: { value: 'zzzzqqq' } });
    fireEvent.change(box, { target: { value: '' } });
    const again = screen.getByRole('textbox', { name: 'Плотность спирта, г/мл' });
    expect((again as HTMLInputElement).value).toBe('0.95');
  });
});
