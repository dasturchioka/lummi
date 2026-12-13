import { forgetPicker, freshen, keepRequest, kept } from './kept';
import type { PickerOutcome } from './queries';
import type {
  CartDto,
  FragranceListItem,
  MyPickerDto,
  PickerAnswers,
  PickerResultDto,
  VolumeCard,
} from '@lummi/contracts';
import { sharedMessages, type Language } from '@lummi/i18n';
import { miniappMessages } from '@lummi/i18n/miniapp';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let language: Language = 'ru';
vi.mock('../lib/prefs', () => ({
  usePrefs: () => ({
    language,
    theme: 'light',
    t: { ...sharedMessages[language], ...miniappMessages[language] },
  }),
}));
vi.mock('../lib/telegram', () => ({ hapticSuccess: () => undefined }));

const navigate = vi.fn();
const openFragrance = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useRouter: () => ({ navigate, history: { canGoBack: () => false, back: vi.fn() } }),
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../lib/navigation', () => ({
  goBackOrCatalog: () => navigate({ to: '/catalog' }),
  useOpenFragrance: () => openFragrance,
}));

const shareReferral = vi.fn(async (..._a: unknown[]) => 'shared' as 'shared' | 'copied' | 'failed');
vi.mock('../lib/share', () => ({
  shareReferral: (...a: unknown[]) => shareReferral(...a),
  sharePrepared: (prepare: () => Promise<string | null>) => sharePrepared(prepare),
  botHomeLink: () => 'https://t.me/lummi_dev_bot',
}));
const card = new Blob(['jpeg'], { type: 'image/jpeg' });
const drawPickCard = vi.fn(async (..._a: unknown[]) => card as Blob | null);
vi.mock('./shareCard', () => ({ drawPickCard: (text: unknown) => drawPickCard(text) }));
const sharePrepared = vi.fn(async (_prepare: () => Promise<string | null>) => false);
const prepareShare = vi.fn(async (..._a: unknown[]) => 'prepared-1' as string | null);
vi.mock('./share-upload', () => ({ prepareShare: (file: File) => prepareShare(file) }));
let orders: { status: string }[] = [];
vi.mock('../orders/queries', () => ({
  useOrders: () => ({ data: { pages: [{ orders, next: null }] } }),
}));
vi.mock('../sets/queries', () => ({
  useDiscoverySets: () => ({ data: [{ key: 'set-6', vialMl: 5, soldOut: false }] }),
}));

const getPicker = vi.fn();
const startPicker = vi.fn();
const refinePicker = vi.fn();
const addLine = vi.fn();
const referral = vi.fn();
vi.mock('../lib/api', () => ({
  api: {
    me: {
      picker: () => getPicker(),
      startPicker: (req: unknown) => startPicker(req),
      refinePicker: (req: unknown) => refinePicker(req),
      referral: () => referral(),
    },
    cart: { addLine: (req: unknown) => addLine(req) },
  },
  unwrap: (res: { status: number; body: unknown }, status: number) => {
    if (res.status !== status) throw new Error(`HTTP ${res.status}`);
    return res.body;
  },
}));

import { Picker } from '../screens/Picker';
import { PickerEntry } from './PickerEntry';
import { PickerProfileCard } from './ProfileCard';

const volume = (ml: VolumeCard['ml'], price: number, available: number): VolumeCard => ({
  ml,
  price,
  salePrice: null,
  salePercent: null,
  saleEndsAt: null,
  effectivePrice: price,
  wasPrice: null,
  available,
  shown: available,
  photo: null,
});

const fragrance = (slug: string, name: string, volumes?: VolumeCard[]): FragranceListItem => ({
  slug,
  name,
  brand: 'Louis Vuitton',
  type: 'unisex',
  family: null,
  keyNotes: { ru: ['Бергамот', 'Ваниль', 'Кедр', 'Мускус'], uz: ['Bergamot', 'Vanil', 'Kedr'] },
  isHit: false,
  isNew: false,
  from: { price: 69_000, ml: 10, regularPrice: null, wasPrice: null },
  soldOut: false,
  photo: null,
  volumes: volumes ?? [volume(10, 69_000, 0), volume(30, 129_000, 5), volume(50, 189_000, 3)],
});

const answers: PickerAnswers = {
  audience: 'femme',
  season: 'warm',
  tastes: ['fresh', 'floral'],
  intensity: 'medium',
  budget: 'mid',
};

const result = (over: Partial<PickerResultDto> = {}): PickerResultDto => ({
  id: 7,
  answers,
  picks: [
    { fragrance: fragrance('symphony', 'Symphony'), why: 'Свежий и тёплый, для летних вечеров.' },
    { fragrance: fragrance('aurora', 'Aurora'), why: null },
    { fragrance: fragrance('nocturne', 'Nocturne'), why: null },
  ],
  aiUsed: true,
  clarificationsLeft: 5,
  requestsLeftToday: 18,
  fewMatches: false,
  createdAt: '2026-12-10T08:00:00.000Z',
  ...over,
});

const mine = (over: Partial<MyPickerDto> = {}): MyPickerDto => ({
  enabled: true,
  requestsLeftToday: 20,
  profile: null,
  ...over,
});

const ok = (body: unknown) => ({ status: 200, body });

function renderIn(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => forgetPicker());
beforeEach(() => {
  orders = [];
});
beforeEach(() => {
  getPicker.mockResolvedValue(ok(mine()));
  referral.mockResolvedValue(ok({ enabled: false }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  language = 'ru';
});

const choose = (id: string) => fireEvent.click(screen.getByTestId(`choice-${id}`));

/** Walks the five questions with `answers`. */
function answerAll() {
  choose('femme');
  choose('warm');
  choose('fresh');
  choose('floral');
  fireEvent.click(screen.getByTestId('picker-next'));
  choose('medium');
  choose('mid');
}

describe('the survey', () => {
  it('asks five questions, one at a time, with a progress bar and a back button', () => {
    renderIn(<Picker />);
    expect(screen.getByTestId('picker-step-audience')).toBeTruthy();
    expect(screen.getByTestId('picker-step-label').textContent).toBe('Вопрос 1 из 5');
    expect(screen.getByTestId('picker-progress').getAttribute('aria-valuenow')).toBe('1');
    choose('femme');
    expect(screen.getByTestId('picker-step-season')).toBeTruthy();
    expect(screen.getByTestId('picker-progress').getAttribute('aria-valuenow')).toBe('2');
    fireEvent.click(screen.getByTestId('picker-back'));
    expect(screen.getByTestId('picker-step-audience')).toBeTruthy();
    // the earlier answer stays chosen
    expect(screen.getByTestId('choice-femme').getAttribute('aria-checked')).toBe('true');
  });

  it('lets the tastes go from one to three and no further', () => {
    renderIn(<Picker />);
    choose('homme');
    choose('any');
    const next = screen.getByTestId('picker-next') as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    choose('fresh');
    expect(next.disabled).toBe(false);
    choose('woody');
    choose('spicy');
    expect(screen.getByTestId('tastes-count').textContent).toBe('Выбрано: 3 из 3');
    // a fourth cannot be added, the chosen ones can still be removed
    expect((screen.getByTestId('choice-sweet') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('choice-woody') as HTMLButtonElement).disabled).toBe(false);
    choose('woody');
    expect((screen.getByTestId('choice-sweet') as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByTestId('tastes-count').textContent).toBe('Выбрано: 2 из 3');
  });

  it('uses plain words for the budget (the API carries no amounts)', () => {
    renderIn(<Picker />);
    choose('femme');
    choose('warm');
    choose('fresh');
    fireEvent.click(screen.getByTestId('picker-next'));
    choose('light');
    const labels = ['low', 'mid', 'high', 'any'].map(
      (k) => screen.getByTestId(`choice-${k}`).textContent,
    );
    expect(labels).toEqual(['Бюджетно', 'Средний', 'Премиум', 'Не важно']);
  });

  it('sends the answers with the free question', async () => {
    startPicker.mockResolvedValue(ok(result()));
    renderIn(<Picker />);
    answerAll();
    fireEvent.change(screen.getByTestId('picker-question'), {
      target: { value: '  аромат для вечера  ' },
    });
    fireEvent.click(screen.getByTestId('picker-submit'));
    await screen.findByTestId('picker-result');
    expect(startPicker).toHaveBeenCalledWith({ body: { answers, question: 'аромат для вечера' } });
  });

  it('skips the free question: the request carries none', async () => {
    startPicker.mockResolvedValue(ok(result()));
    renderIn(<Picker />);
    answerAll();
    fireEvent.click(screen.getByTestId('picker-skip'));
    await screen.findByTestId('picker-result');
    expect(startPicker).toHaveBeenCalledWith({ body: { answers } });
  });

  it('shows a calm loading state while the server works', async () => {
    let resolve!: (v: unknown) => void;
    startPicker.mockReturnValue(new Promise((r) => (resolve = r)));
    renderIn(<Picker />);
    answerAll();
    fireEvent.click(screen.getByTestId('picker-skip'));
    const loading = await screen.findByTestId('picker-loading');
    expect(loading.textContent).toContain('Подбираем ароматы');
    resolve(ok(result()));
    await screen.findByTestId('picker-result');
  });

  it('speaks Uzbek with the ʻ apostrophe', () => {
    language = 'uz';
    renderIn(<Picker />);
    expect(screen.getByTestId('picker-step-label').textContent).toBe('5 savoldan 1-si');
    choose('femme');
    expect(screen.getByTestId('choice-warm').textContent).toContain('Iliq fasl');
  });
});

async function toResult(res: PickerResultDto = result()) {
  startPicker.mockResolvedValue(ok(res));
  renderIn(<Picker />);
  answerAll();
  fireEvent.click(screen.getByTestId('picker-skip'));
  await screen.findByTestId('picker-result');
}

describe('the result', () => {
  it('shows three cards with the name block, the price and the why sentence', async () => {
    await toResult();
    const cards = screen.getAllByTestId('pick-card');
    expect(cards).toHaveLength(3);
    expect(cards[0]!.textContent?.replace(/\u00a0/g, ' ')).toContain('по мотивам Louis Vuitton');
    expect(cards[0]!.textContent).toContain('Symphony');
    expect(cards[0]!.textContent).toContain('Бергамот · Ваниль · Кедр');
    // the cheapest volume that is in stock (10 ml is sold out): 30 ml
    expect(within(cards[0]!).getByTestId('pick-price').textContent?.replace(/\s/g, ' ')).toBe(
      '129 000 сум · 30 мл',
    );
    expect(within(cards[0]!).getByTestId('pick-why').textContent).toBe(
      'Свежий и тёплый, для летних вечеров.',
    );
  });

  it('writes nothing in place of a missing why', async () => {
    await toResult();
    const cards = screen.getAllByTestId('pick-card');
    expect(within(cards[1]!).queryByTestId('pick-why')).toBeNull();
    expect(within(cards[2]!).queryByTestId('pick-why')).toBeNull();
  });

  it('opens the fragrance page', async () => {
    await toResult();
    fireEvent.click(within(screen.getAllByTestId('pick-card')[1]!).getByTestId('pick-open'));
    expect(openFragrance).toHaveBeenCalledWith('aurora');
  });

  it('adds the cheapest available volume to the cart', async () => {
    addLine.mockResolvedValue(
      ok({
        lines: [
          {
            kind: 'volume',
            id: 1,
            slug: 'symphony',
            name: 'Symphony',
            brand: 'Louis Vuitton',
            ml: 30,
            photo: null,
            qty: 1,
            available: 5,
            soldOut: false,
            limited: false,
          },
        ],
        count: 1,
      } as unknown as CartDto),
    );
    await toResult();
    fireEvent.click(within(screen.getAllByTestId('pick-card')[0]!).getByTestId('pick-add'));
    await waitFor(() =>
      expect(addLine).toHaveBeenCalledWith({ body: { slug: 'symphony', ml: 30, qty: 1 } }),
    );
  });

  it('offers no add for a sold out fragrance', async () => {
    const gone = fragrance('aurora', 'Aurora', [volume(30, 129_000, 0)]);
    await toResult(
      result({ picks: [{ fragrance: { ...gone, soldOut: true, from: null }, why: null }] }),
    );
    const add = screen.getByTestId('pick-add') as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(add.textContent).toBe('Нет в наличии');
  });

  it('says so when fewer than three match', async () => {
    await toResult(result({ fewMatches: true, picks: result().picks.slice(0, 2) }));
    expect(screen.getByTestId('picker-few').textContent).toContain('меньше трёх');
    expect(screen.getAllByTestId('pick-card')).toHaveLength(2);
  });

  it('says so when nothing matches', async () => {
    await toResult(result({ fewMatches: true, picks: [] }));
    expect(screen.getByTestId('picker-none')).toBeTruthy();
    expect(screen.queryByTestId('picker-share')).toBeNull();
  });
});

describe('the refinements', () => {
  it('counts down: «Свежее» sends the kind and shows the new picks and the counter', async () => {
    await toResult();
    expect(screen.getByTestId('picker-left').textContent).toBe('Осталось уточнений: 5');
    refinePicker.mockResolvedValue(
      ok(
        result({
          clarificationsLeft: 4,
          picks: [{ fragrance: fragrance('citrus', 'Citrus'), why: null }],
        }),
      ),
    );
    fireEvent.click(screen.getByTestId('refine-fresher'));
    await waitFor(() =>
      expect(screen.getByTestId('picker-left').textContent).toBe('Осталось уточнений: 4'),
    );
    expect(refinePicker).toHaveBeenCalledWith({ params: { id: 7 }, body: { kind: 'fresher' } });
    expect(screen.getByText('Citrus')).toBeTruthy();
  });

  it('sends «Дешевле» and «Ещё»', async () => {
    await toResult();
    refinePicker.mockResolvedValue(ok(result({ clarificationsLeft: 4 })));
    fireEvent.click(screen.getByTestId('refine-cheaper'));
    await waitFor(() => expect(refinePicker).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId('refine-more'));
    await waitFor(() => expect(refinePicker).toHaveBeenCalledTimes(2));
    expect(refinePicker.mock.calls.map((c) => c[0].body.kind)).toEqual(['cheaper', 'more']);
  });

  it('sends a free text and clears the field', async () => {
    await toResult();
    refinePicker.mockResolvedValue(ok(result({ clarificationsLeft: 4 })));
    const field = screen.getByTestId('refine-text') as HTMLInputElement;
    const send = screen.getByTestId('refine-send') as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(field, { target: { value: ' менее сладкий ' } });
    fireEvent.click(send);
    await waitFor(() =>
      expect(refinePicker).toHaveBeenCalledWith({
        params: { id: 7 },
        body: { kind: 'text', text: 'менее сладкий' },
      }),
    );
    await waitFor(() => expect(field.value).toBe(''));
  });

  it('closes the refinements when none are left', async () => {
    await toResult(result({ clarificationsLeft: 0 }));
    expect((screen.getByTestId('refine-fresher') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('refine-text') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByTestId('picker-left').textContent).toContain('Уточнения закончились');
  });
});

describe('the errors', () => {
  it('daily limit on start: come back tomorrow, the profile result stays', async () => {
    startPicker.mockResolvedValue({ status: 429, body: { code: 'daily_limit' } });
    renderIn(<Picker />);
    answerAll();
    fireEvent.click(screen.getByTestId('picker-skip'));
    expect(await screen.findByText('На сегодня подборов больше нет')).toBeTruthy();
    expect(screen.getByText(/Возвращайтесь завтра/)).toBeTruthy();
    expect(screen.getByText(/сохранён в профиле/)).toBeTruthy();
    fireEvent.click(screen.getByText('Открыть профиль'));
    expect(navigate).toHaveBeenCalledWith({ to: '/profile' });
  });

  it('daily limit on a refinement keeps the result on screen', async () => {
    await toResult();
    refinePicker.mockResolvedValue({ status: 429, body: { code: 'daily_limit' } });
    fireEvent.click(screen.getByTestId('refine-more'));
    expect((await screen.findByTestId('refine-note')).textContent).toContain(
      'Возвращайтесь завтра',
    );
    expect(screen.getAllByTestId('pick-card')).toHaveLength(3);
  });

  it('clarifications exhausted: says so and closes the refinements', async () => {
    await toResult();
    refinePicker.mockResolvedValue({ status: 409, body: { code: 'clarifications_exhausted' } });
    fireEvent.click(screen.getByTestId('refine-more'));
    expect((await screen.findByTestId('refine-note')).textContent).toContain('закончились');
    expect((screen.getByTestId('refine-fresher') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByTestId('pick-card')).toHaveLength(3);
  });

  it('disabled on start: a closed state with the way to the catalog', async () => {
    startPicker.mockResolvedValue({ status: 403, body: { code: 'disabled' } });
    renderIn(<Picker />);
    answerAll();
    fireEvent.click(screen.getByTestId('picker-skip'));
    expect(await screen.findByText('Подбор сейчас недоступен')).toBeTruthy();
    fireEvent.click(screen.getByText('В каталог'));
    expect(navigate).toHaveBeenCalledWith({ to: '/catalog', replace: true });
  });

  it('shows the closed state at once when the picker is off', async () => {
    getPicker.mockResolvedValue(ok(mine({ enabled: false })));
    renderIn(<Picker />);
    expect(await screen.findByText('Подбор сейчас недоступен')).toBeTruthy();
  });

  it('network: retry sends the same answers again', async () => {
    startPicker.mockRejectedValueOnce(new Error('offline'));
    renderIn(<Picker />);
    answerAll();
    fireEvent.click(screen.getByTestId('picker-skip'));
    expect(await screen.findByText('Не удалось связаться с магазином')).toBeTruthy();
    startPicker.mockResolvedValue(ok(result()));
    fireEvent.click(screen.getByText('Повторить'));
    await screen.findByTestId('picker-result');
    expect(startPicker).toHaveBeenCalledTimes(2);
    expect(startPicker.mock.calls[1]![0]).toEqual({ body: { answers } });
  });

  it('network on a refinement: a note, the picks stay', async () => {
    await toResult();
    refinePicker.mockRejectedValue(new Error('offline'));
    fireEvent.click(screen.getByTestId('refine-more'));
    expect((await screen.findByTestId('refine-note')).textContent).toContain('Не удалось уточнить');
    expect(screen.getAllByTestId('pick-card')).toHaveLength(3);
  });
});

describe('the share', () => {
  it('sends the picture as a prepared message where Telegram can', async () => {
    startPicker.mockResolvedValue(ok(result()));
    sharePrepared.mockImplementationOnce(async (prepare) => !!(await prepare()));
    renderIn(<Picker />);
    answerAll();
    fireEvent.click(screen.getByTestId('picker-skip'));
    await screen.findByTestId('picker-result');
    await waitFor(() => expect(drawPickCard).toHaveBeenCalled());
    await Promise.resolve();
    fireEvent.click(screen.getByTestId('picker-share'));
    await waitFor(() => expect(prepareShare).toHaveBeenCalled());
    expect((prepareShare.mock.calls[0]![0] as File).type).toBe('image/jpeg');
    expect(shareReferral).not.toHaveBeenCalled();
  });

  it('uses the referral link when the program is on', async () => {
    referral.mockResolvedValue(
      ok({
        enabled: true,
        giftAmount: 25_000,
        giftMinOrder: 99_000,
        link: 'https://t.me/lummi_dev_bot?startapp=r_ABCD2345',
      }),
    );
    await toResult();
    await waitFor(() => expect(referral).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.click(screen.getByTestId('picker-share'));
    await waitFor(() => expect(shareReferral).toHaveBeenCalled());
    expect(shareReferral.mock.calls[0]![0]).toBe('https://t.me/lummi_dev_bot?startapp=r_ABCD2345');
    expect(String(shareReferral.mock.calls[0]![1])).not.toMatch(/Свежий/);
  });

  it('falls back to the bot link when the program is off', async () => {
    await toResult();
    await waitFor(() => expect(referral).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.click(screen.getByTestId('picker-share'));
    await waitFor(() => expect(shareReferral).toHaveBeenCalled());
    expect(shareReferral.mock.calls[0]![0]).toBe('https://t.me/lummi_dev_bot');
  });
});

describe('the 5 × 5 ml set after the result', () => {
  const show = async () => {
    startPicker.mockResolvedValue(ok(result()));
    renderIn(<Picker />);
    answerAll();
    fireEvent.click(screen.getByTestId('picker-skip'));
    await screen.findByTestId('picker-result');
  };

  it('is offered to a customer who has not ordered yet and opens the set', async () => {
    orders = [{ status: 'cancelled' }];
    await show();
    fireEvent.click(screen.getByTestId('picker-try-five'));
    expect(navigate).toHaveBeenCalledWith({ to: '/sets/set-6' });
  });

  it('is not offered after an order', async () => {
    orders = [{ status: 'delivered' }];
    await show();
    expect(screen.queryByTestId('picker-try-five')).toBeNull();
  });
});

describe('a new pick from the saved profile', () => {
  it('starts with the saved answers chosen and walks on without answering again', async () => {
    getPicker.mockResolvedValue(ok(mine({ profile: result() })));
    startPicker.mockResolvedValue(ok(result()));
    renderIn(<Picker />);
    await screen.findByTestId('picker-next');
    expect(screen.getByTestId('choice-femme').getAttribute('aria-checked')).toBe('true');
    for (let i = 0; i < 5; i += 1) fireEvent.click(screen.getByTestId('picker-next'));
    fireEvent.click(screen.getByTestId('picker-skip'));
    await screen.findByTestId('picker-result');
    expect(startPicker).toHaveBeenCalledWith({ body: expect.objectContaining({ answers }) });
  });
});

describe('the entry and the profile', () => {
  it('shows the entry on Home and in the catalog when the picker is on', async () => {
    renderIn(
      <>
        <PickerEntry variant="card" />
        <PickerEntry variant="row" />
      </>,
    );
    expect(await screen.findByTestId('picker-entry-card')).toBeTruthy();
    expect(screen.getByTestId('picker-entry-row').getAttribute('href')).toBe('/picker');
    expect(screen.getByTestId('picker-entry-card').textContent).toContain('Найдите свой аромат');
  });

  it('hides the entry and the profile card when it is off', async () => {
    getPicker.mockResolvedValue(ok(mine({ enabled: false })));
    renderIn(
      <>
        <PickerEntry variant="card" />
        <PickerProfileCard />
      </>,
    );
    await waitFor(() => expect(getPicker).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('picker-entry-card')).toBeNull();
    expect(screen.queryByTestId('picker-profile')).toBeNull();
  });

  it('shows the profile: the answers as chips, the fragrances in stock, «Подобрать заново»', async () => {
    getPicker.mockResolvedValue(ok(mine({ profile: result() })));
    renderIn(<PickerProfileCard />);
    const chips = await screen.findByTestId('profile-chips');
    expect(chips.textContent).toContain('Женский');
    expect(chips.textContent).toContain('Свежие');
    expect(chips.textContent).toContain('Цветочные');
    expect(chips.textContent).toContain('Средний');
    expect(screen.getAllByTestId('profile-pick')).toHaveLength(3);
    fireEvent.click(screen.getAllByTestId('profile-pick')[0]!);
    expect(openFragrance).toHaveBeenCalledWith('symphony');
    fireEvent.click(screen.getByTestId('profile-again'));
    expect(navigate).toHaveBeenCalledWith({ to: '/picker' });
  });

  it('says the picks are gone when none is in stock', async () => {
    getPicker.mockResolvedValue(ok(mine({ profile: result({ picks: [] }) })));
    renderIn(<PickerProfileCard />);
    expect(await screen.findByTestId('profile-gone')).toBeTruthy();
  });

  it('invites to the first pick when there is no profile yet', async () => {
    renderIn(<PickerProfileCard />);
    fireEvent.click(await screen.findByTestId('profile-start'));
    expect(navigate).toHaveBeenCalledWith({ to: '/picker' });
  });
});

describe('what is kept between visits', () => {
  const result = (soldOut: boolean) =>
    ({
      id: 5,
      picks: [{ why: null, fragrance: { slug: 'a', soldOut } }],
    }) as unknown as PickerResultDto;

  it('does not send a second request, and keeps the answer that came while away', async () => {
    let done!: (o: PickerOutcome) => void;
    keepRequest(new Promise<PickerOutcome>((r) => (done = r)));
    expect(kept.pending).not.toBeNull();
    done({ ok: true, result: result(false) });
    await Promise.resolve();
    expect(kept.pending).toBeNull();
    expect(kept.phase).toEqual({ kind: 'result' });
  });

  it('shows today stock of a kept pick, and marks a vanished one sold out', () => {
    const gone = { ...result(false), picks: [] };
    expect(freshen(result(false), gone, false).picks[0]!.fragrance.soldOut).toBe(true);
    expect(freshen(result(false), result(true), false).picks[0]!.fragrance.soldOut).toBe(true);
    expect(freshen(result(false), gone, true).picks[0]!.fragrance.soldOut).toBe(false);
  });
});
