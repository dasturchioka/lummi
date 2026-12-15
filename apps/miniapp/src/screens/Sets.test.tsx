import type { Builder, DiscoverySet, FragranceListItem } from '@lummi/contracts';
import { sharedMessages, type Language } from '@lummi/i18n';
import { miniappMessages } from '@lummi/i18n/miniapp';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let language: Language = 'ru';
// the owner's line comes from the API; here the built-in one stands in
vi.mock('../content/disclaimer', () => ({
  useDisclaimer: () => miniappMessages[language].card.disclaimer,
}));
vi.mock('../lib/prefs', () => ({
  usePrefs: () => ({
    language,
    theme: 'light',
    t: { ...sharedMessages[language], ...miniappMessages[language] },
  }),
}));

vi.mock('../favourites/queries', () => ({
  useFavouriteIds: () => ({ data: undefined }),
  useToggleFavourite: () => ({ mutate: vi.fn() }),
}));

import { BuilderView, DiscoverySetView } from './Sets';

afterEach(() => {
  cleanup();
  language = 'ru';
});

const item = (n: number): FragranceListItem => ({
  slug: `f-${n}`,
  name: `Fragrance ${n}`,
  brand: 'Louis Vuitton',
  type: 'unisex',
  family: null,
  keyNotes: { ru: ['лимон'], uz: ['limon'] },
  isHit: false,
  isNew: false,
  from: { price: 69_000, ml: 10, regularPrice: null, wasPrice: null },
  soldOut: false,
  photo: null,
  volumes: [],
});
const builder = (n = 7, size = 5, ml = 10): Builder => ({
  price: 299_000,
  size,
  ml,
  options: Array.from({ length: n }, (_, i) => item(i + 1)),
});
const set = (over: Partial<DiscoverySet> = {}): DiscoverySet => ({
  key: 'discovery',
  vialMl: 10,
  name: { ru: 'Discovery set', uz: 'Discovery set' },
  price: 299_000,
  available: 10,
  soldOut: false,
  photo: null,
  uzumUrl: null,
  builderSize: null,
  separateTotal: null,
  description: { ru: '', uz: '' },
  fragrances: Array.from({ length: 5 }, (_, i) => ({
    slug: `f-${i}`,
    name: `Fragrance ${i}`,
    brand: 'Louis Vuitton',
    keyNotes: { ru: ['лимон'], uz: ['limon'] },
  })),
  ...over,
});

describe('BuilderView', () => {
  it('asks for five and keeps the button off until they are chosen', () => {
    const picked = ['f-1', 'f-2', 'f-3'];
    render(<BuilderView builder={builder()} picked={picked} />);
    expect(screen.getByTestId('chosen').textContent).toBe('Выбрано 3 из 5');
    const button = screen.getByRole('button', { name: 'Выберите ещё 2 аромата' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the server price on the button once five are chosen, and locks the rest', () => {
    const picked = ['f-1', 'f-2', 'f-3', 'f-4', 'f-5'];
    const onToggle = vi.fn();
    render(<BuilderView builder={builder()} picked={picked} onToggle={onToggle} />);
    const add = screen.getByRole('button', { name: /В корзину/ });
    expect((add as HTMLButtonElement).disabled).toBe(false);
    expect(add.textContent).toContain('299');
    const locked = screen.getByRole('checkbox', { name: /Fragrance 6/ });
    expect(locked.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(locked);
    expect(onToggle).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: /Fragrance 1/ }));
    expect(onToggle).toHaveBeenCalledWith('f-1');
  });

  it('a filled 30 ml constructor strikes what the chosen bottles cost one by one', () => {
    const pair = builder(3, 2, 30);
    for (const o of pair.options)
      o.volumes = [{ ml: 30, effectivePrice: 189_000 } as (typeof o.volumes)[number]];
    const { unmount } = render(<BuilderView builder={pair} picked={['f-1', 'f-2']} />);
    expect(screen.getByTestId('separate-total').textContent).toContain('378');
    unmount();
    // not before both are chosen, and never when it would not be more than the set
    render(<BuilderView builder={pair} picked={['f-1']} />);
    expect(screen.queryByTestId('separate-total')).toBeNull();
    cleanup();
    render(<BuilderView builder={{ ...pair, price: 499_000 }} picked={['f-1', 'f-2']} />);
    expect(screen.queryByTestId('separate-total')).toBeNull();
  });

  it('speaks Uzbek', () => {
    language = 'uz';
    render(<BuilderView builder={builder()} picked={['f-1']} />);
    expect(screen.getByTestId('chosen').textContent).toBe('Tanlandi: 1 / 5');
  });

  it('says so when nothing has a 10 ml left', () => {
    render(<BuilderView builder={builder(0)} picked={[]} />);
    expect(screen.getByText('Сейчас нет ароматов для набора')).toBeTruthy();
  });
});

describe('BuilderView of a constructor set (the owner, 2026-12-08)', () => {
  it("asks for the set's own count, under its own name, at its own price", () => {
    render(
      <BuilderView
        builder={builder(7, 3)}
        title="Свой выбор"
        picked={['f-1', 'f-2']}
        onToggle={() => undefined}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Свой выбор' })).toBeTruthy();
    expect(screen.getByTestId('chosen').textContent).toBe('Выбрано 2 из 3');
    expect(screen.getByText(/Выберите 3 разных аромата/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Выберите ещё 1 аромат' })).toBeTruthy();
  });

  it('locks the rest at its own count and adds at the server price', () => {
    render(
      <BuilderView builder={builder(7, 3)} title="Свой выбор" picked={['f-1', 'f-2', 'f-3']} />,
    );
    expect(screen.getByRole('button', { name: /В корзину/ }).textContent).toContain('299');
    expect(
      screen.getByRole('checkbox', { name: /Fragrance 4/ }).getAttribute('aria-disabled'),
    ).toBe('true');
  });
});

describe('BuilderView of a constructor set of another vial size (customer, 2026-12-08)', () => {
  it.each([5, 30])('names the set’s own bottle size: %s ml', (ml) => {
    render(
      <BuilderView
        builder={builder(7, 3, ml)}
        title="Свой выбор"
        picked={[]}
        onToggle={() => undefined}
      />,
    );
    expect(screen.getByText(new RegExp(`каждый по ${ml} мл`))).toBeTruthy();
    expect(screen.queryByText(/по 10 мл/)).toBeNull();
  });

  it('shows the empty state with the set’s size', () => {
    render(<BuilderView builder={builder(0, 3, 30)} title="Свой выбор" picked={[]} />);
    expect(screen.getByText(/Все 30 мл разобрали/)).toBeTruthy();
  });
});

describe('DiscoverySetView', () => {
  it('lists the five fragrances and adds to the cart', () => {
    const onAdd = vi.fn();
    render(<DiscoverySetView set={set()} onAdd={onAdd} />);
    expect(screen.getAllByText(/Louis Vuitton/i).length).toBeGreaterThanOrEqual(5);
    fireEvent.click(screen.getByRole('button', { name: /В корзину/ }));
    expect(onAdd).toHaveBeenCalled();
  });

  it("shows the owner's description in the language of the page, and nothing without one", () => {
    const text = { ru: 'Пять ароматов для знакомства', uz: 'Tanishuv uchun besh xushboʻy' };
    const { rerender } = render(<DiscoverySetView set={set()} />);
    expect(screen.queryByTestId('set-description')).toBeNull();
    rerender(<DiscoverySetView set={set({ description: text })} />);
    expect(screen.getByTestId('set-description').textContent).toBe(text.ru);
    language = 'uz';
    rerender(<DiscoverySetView set={set({ description: text })} />);
    expect(screen.getByTestId('set-description').textContent).toBe(text.uz);
    // one language left empty shows nothing, not the other one's text
    rerender(<DiscoverySetView set={set({ description: { ru: 'Только русский', uz: '' } })} />);
    expect(screen.queryByTestId('set-description')).toBeNull();
  });

  it('shows «Купить на Uzum» only with a link, and shares the set', () => {
    const onShare = vi.fn();
    const { rerender } = render(<DiscoverySetView set={set()} onShare={onShare} />);
    expect(screen.queryByRole('button', { name: /Uzum/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Поделиться' }));
    expect(onShare).toHaveBeenCalled();
    rerender(<DiscoverySetView set={set({ uzumUrl: 'https://uzum.uz/set' })} />);
    expect(screen.getByRole('button', { name: /Uzum/ })).toBeTruthy();
  });

  it('is disabled and says why when sold out or incomplete', () => {
    const { rerender } = render(<DiscoverySetView set={set({ soldOut: true, available: 0 })} />);
    expect(
      (screen.getByRole('button', { name: 'Нет в наличии' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    rerender(<DiscoverySetView set={set({ fragrances: [] })} />);
    expect(
      (screen.getByRole('button', { name: 'Набор скоро появится в продаже' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('shows a hidden fragrance without a link', () => {
    const base = set();
    const hidden = { ...base.fragrances[0]!, slug: null, keyNotes: { ru: [], uz: [] } };
    render(
      <DiscoverySetView set={{ ...base, fragrances: [hidden, ...base.fragrances.slice(1)] }} />,
    );
    expect(screen.queryByRole('button', { name: /Fragrance 0/ })).toBeNull();
    expect(screen.getByText('Fragrance 0')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Fragrance 1/ })).toBeTruthy();
  });
});

describe('BuilderView search', () => {
  const search = (over: object) => ({ text: '', onChange: vi.fn(), stale: false, ...over });
  const names = () => screen.queryAllByRole('checkbox').map((c) => c.getAttribute('aria-label'));

  it('shows the found fragrances only, best first, and keeps the box as chosen', () => {
    render(
      <BuilderView
        builder={builder()}
        picked={['f-1']}
        search={search({ text: 'fra', found: ['f-4', 'f-2', 'not-offered'] })}
      />,
    );
    expect(names()).toHaveLength(2);
    expect(names()[0]).toContain('Fragrance 4');
    expect(screen.getByTestId('chosen').textContent).toBe('Выбрано 1 из 5');
  });

  it('says when nothing is found, and types into the field', () => {
    const onChange = vi.fn();
    render(
      <BuilderView
        builder={builder()}
        picked={[]}
        search={search({ text: 'zzz', found: [], onChange })}
      />,
    );
    expect(names()).toEqual([]);
    expect(screen.getByText(miniappMessages.ru.search.emptyTitle)).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'aven' } });
    expect(onChange).toHaveBeenCalledWith('aven');
  });
});

describe('BuilderView failure', () => {
  it('offers a retry that adds again', () => {
    const onAdd = vi.fn();
    render(
      <BuilderView
        builder={builder()}
        picked={['f-1', 'f-2', 'f-3', 'f-4', 'f-5']}
        failed
        onAdd={onAdd}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(onAdd).toHaveBeenCalled();
  });
});
