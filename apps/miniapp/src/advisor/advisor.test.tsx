import type {
  AdvisorReplyDto,
  AdvisorStateDto,
  FragranceListItem,
  VolumeCard,
} from '@lummi/contracts';
import { sharedMessages, type Language } from '@lummi/i18n';
import { advisorMessages } from '@lummi/i18n/advisor';
import { miniappMessages } from '@lummi/i18n/miniapp';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const language: Language = 'ru';
vi.mock('../lib/prefs', () => ({
  usePrefs: () => ({
    language,
    theme: 'light',
    t: { ...sharedMessages[language], ...miniappMessages[language] },
  }),
}));
vi.mock('../lib/telegram', () => ({ hapticSuccess: () => undefined }));
vi.mock('../picker/shareCard', () => ({ drawPickCard: async () => null }));

const navigate = vi.fn();
// the history entry on show
let entry = 'home';
const openFragrance = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({
    navigate,
    history: {
      canGoBack: () => false,
      back: vi.fn(),
      location: { state: { __TSR_key: entry } },
    },
  }),
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../lib/navigation', () => ({
  goBackOrCatalog: () => undefined,
  useOpenFragrance: () => openFragrance,
}));

const getAdvisor = vi.fn();
const say = vi.fn();
const reset = vi.fn();
const refine = vi.fn();
const referral = vi.fn();
vi.mock('../lib/api', () => ({
  api: {
    me: {
      advisor: () => getAdvisor(),
      advisorSay: (req: unknown) => say(req),
      advisorReset: (req: unknown) => reset(req),
      refinePicker: (req: unknown) => refine(req),
      referral: () => referral(),
    },
    cart: { addLine: vi.fn() },
  },
  unwrap: (res: { status: number; body: unknown }, status: number) => {
    if (res.status !== status) throw new Error(`HTTP ${res.status}`);
    return res.body;
  },
}));

import { Advisor } from '../screens/Advisor';
import AdvisorFab from './Fab';

const a = advisorMessages.ru.advisor;
const disclaimer = miniappMessages.ru.card.disclaimer;

const volume = (ml: VolumeCard['ml'], price: number): VolumeCard => ({
  ml,
  price,
  salePrice: null,
  salePercent: null,
  saleEndsAt: null,
  effectivePrice: price,
  wasPrice: null,
  available: 5,
  shown: 5,
  photo: null,
});
const fragrance = (slug: string, name: string): FragranceListItem => ({
  slug,
  name,
  brand: 'Louis Vuitton',
  type: 'unisex',
  family: null,
  keyNotes: { ru: ['Бергамот', 'Ваниль'], uz: ['Bergamot', 'Vanil'] },
  isHit: false,
  isNew: false,
  from: { price: 69_000, ml: 10, regularPrice: null, wasPrice: null },
  soldOut: false,
  photo: null,
  volumes: [volume(10, 69_000), volume(30, 129_000)],
});
const picks = [
  { fragrance: fragrance('symphony', 'Symphony'), why: 'Свежий и тёплый.' },
  { fragrance: fragrance('aurora', 'Aurora'), why: null },
  { fragrance: fragrance('nocturne', 'Nocturne'), why: null },
];

const state = (over: Partial<AdvisorStateDto> = {}): AdvisorStateDto => ({
  enabled: true,
  photos: false,
  history: [{ role: 'bot', text: 'Здравствуйте! С чего начнём?' }],
  picks: [],
  sessionId: null,
  messagesLeftToday: 20,
  ...over,
});
const reply = (over: Partial<AdvisorReplyDto> = {}): AdvisorReplyDto => ({
  reply: 'Расскажите подробнее.',
  picks: [],
  sessionId: null,
  fewMatches: false,
  clarificationsLeft: 5,
  offerSurvey: false,
  messagesLeftToday: 19,
  ...over,
});
const ok = (body: unknown) => ({ status: 200, body });

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  referral.mockResolvedValue(ok({ enabled: false }));
});
afterEach(cleanup);

describe('the ✦ button', () => {
  it('opens the chat over the screen and closes it again', async () => {
    getAdvisor.mockResolvedValue(ok(state()));
    wrap(<AdvisorFab />);
    fireEvent.click(await screen.findByTestId('advisor-fab'));
    expect(await screen.findByTestId('advisor-sheet')).toBeTruthy();
    fireEvent.click(await screen.findByTestId('advisor-close'));
    await waitFor(() => expect(screen.queryByTestId('advisor-sheet')).toBeNull());
  });

  it('reopens after a card only on the way back to where it was opened', async () => {
    getAdvisor.mockResolvedValue(
      ok(state({ history: [{ role: 'bot', text: 'Вот' }], picks, sessionId: 9 })),
    );
    const openCard = async () => {
      entry = 'home';
      wrap(<AdvisorFab />);
      fireEvent.click(await screen.findByTestId('advisor-fab'));
      fireEvent.click(
        within((await screen.findAllByTestId('pick-card'))[0]!).getByTestId('pick-open'),
      );
      cleanup();
    };
    await openCard();
    wrap(<AdvisorFab />);
    expect(await screen.findByTestId('advisor-sheet')).toBeTruthy();
    cleanup();

    await openCard();
    entry = 'catalog';
    wrap(<AdvisorFab />);
    await screen.findByTestId('advisor-fab');
    expect(screen.queryByTestId('advisor-sheet')).toBeNull();
    entry = 'home';
  });

  it('shows nothing while loading', () => {
    getAdvisor.mockReturnValue(new Promise(() => undefined));
    const { container } = wrap(<AdvisorFab />);
    expect(container.innerHTML).toBe('');
  });
  it('shows nothing when the advisor is off', async () => {
    getAdvisor.mockResolvedValue(ok(state({ enabled: false })));
    wrap(<AdvisorFab />);
    await waitFor(() => expect(getAdvisor).toHaveBeenCalled());
    expect(screen.queryByTestId('advisor-fab')).toBeNull();
  });
  it('shows nothing, and no error, when the call fails', async () => {
    getAdvisor.mockResolvedValue({ status: 500, body: {} });
    const { container } = wrap(<AdvisorFab />);
    await waitFor(() => expect(getAdvisor).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });
  it('is a link to the chat when it is on', async () => {
    getAdvisor.mockResolvedValue(ok(state()));
    wrap(<AdvisorFab />);
    const fab = await screen.findByTestId('advisor-fab');
    expect(fab.getAttribute('aria-haspopup')).toBe('dialog');
    expect(fab.getAttribute('aria-label')).toBe(a.fab);
  });
});

describe('the chat', () => {
  it('shows the greeting and the four suggestions', async () => {
    getAdvisor.mockResolvedValue(ok(state()));
    wrap(<Advisor />);
    expect(await screen.findByText('Здравствуйте! С чего начнём?')).toBeTruthy();
    for (const s of Object.values(a.suggestions).filter((x) => x !== a.suggestions.label)) {
      expect(screen.getByRole('button', { name: s })).toBeTruthy();
    }
    expect(screen.getByText(a.caution)).toBeTruthy();
  });

  it('sends a typed message: the bubble first, the typing dots, then the reply; the chips go', async () => {
    getAdvisor.mockResolvedValue(ok(state()));
    let answer: (v: unknown) => void = () => undefined;
    say.mockReturnValue(new Promise((r) => (answer = r)));
    wrap(<Advisor />);
    const input = await screen.findByTestId('advisor-input');
    fireEvent.change(input, { target: { value: '  Хочу свежее  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect((await screen.findByTestId('msg-user')).textContent).toBe('Хочу свежее');
    expect(say).toHaveBeenCalledWith({ body: { text: 'Хочу свежее' } });
    expect(screen.getByTestId('typing')).toBeTruthy();
    // sending waits for the answer
    fireEvent.change(input, { target: { value: 'ещё' } });
    expect((screen.getByTestId('advisor-send') as HTMLButtonElement).disabled).toBe(true);
    answer(ok(reply()));
    expect(await screen.findByText('Расскажите подробнее.')).toBeTruthy();
    expect(screen.queryByTestId('typing')).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('advisor-suggestions')).toBeNull());
  });

  it('a suggestion sends its text; empty and blank sends do nothing', async () => {
    getAdvisor.mockResolvedValue(ok(state()));
    say.mockResolvedValue(ok(reply()));
    wrap(<Advisor />);
    await screen.findByText('Здравствуйте! С чего начнём?');
    const input = screen.getByTestId('advisor-input');
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(say).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: a.suggestions.delivery }));
    await waitFor(() =>
      expect(say).toHaveBeenCalledWith({ body: { text: a.suggestions.delivery } }),
    );
  });

  it('limits the field to 300 characters', async () => {
    getAdvisor.mockResolvedValue(ok(state()));
    wrap(<Advisor />);
    const input = (await screen.findByTestId('advisor-input')) as HTMLTextAreaElement;
    expect(input.maxLength).toBe(300);
  });

  it('draws up to three cards, each with the disclaimer, then the refinement chips', async () => {
    getAdvisor.mockResolvedValue(ok(state()));
    say.mockResolvedValue(ok(reply({ reply: 'Вот три аромата.', picks, sessionId: 9 })));
    refine.mockResolvedValue(
      ok({
        id: 9,
        answers: {},
        picks: picks.slice(0, 2),
        aiUsed: true,
        clarificationsLeft: 3,
        requestsLeftToday: 10,
        fewMatches: false,
        createdAt: '2026-12-12T10:00:00Z',
      }),
    );
    wrap(<Advisor />);
    const input = await screen.findByTestId('advisor-input');
    fireEvent.change(input, { target: { value: 'подарок' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    const cards = await screen.findAllByTestId('pick-card');
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      expect(within(card).getByTestId('pick-disclaimer').textContent).toBe(disclaimer);
      expect(within(card).getByTestId('pick-price').textContent).toContain('69');
    }
    expect(screen.getByText('Свежий и тёплый.')).toBeTruthy();
    fireEvent.click(within(cards[0]!).getByTestId('pick-open'));
    expect(openFragrance).toHaveBeenCalledWith('symphony');

    fireEvent.click(screen.getByTestId('advisor-refine-cheaper'));
    await waitFor(() =>
      expect(refine).toHaveBeenCalledWith({ params: { id: 9 }, body: { kind: 'cheaper' } }),
    );
    await waitFor(() => expect(screen.getAllByTestId('pick-card')).toHaveLength(5));
    // only the newest cards carry the chips
    expect(screen.getAllByTestId('advisor-refine-fresher')).toHaveLength(1);
  });

  it('offers the survey when the AI cannot answer, and the button opens it', async () => {
    getAdvisor.mockResolvedValue(ok(state()));
    say.mockResolvedValue(ok(reply({ reply: null, offerSurvey: true })));
    wrap(<Advisor />);
    const input = await screen.findByTestId('advisor-input');
    fireEvent.change(input, { target: { value: 'привет' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(await screen.findByTestId('advisor-survey'));
    expect(navigate).toHaveBeenCalledWith({ to: '/picker' });
  });

  it('marks a failed send and sends it again on «Повторить»', async () => {
    getAdvisor.mockResolvedValue(ok(state()));
    say.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(ok(reply()));
    wrap(<Advisor />);
    const input = await screen.findByTestId('advisor-input');
    fireEvent.change(input, { target: { value: 'привет' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(await screen.findByTestId('msg-retry'));
    expect(await screen.findByText('Расскажите подробнее.')).toBeTruthy();
    expect(say).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('msg-retry')).toBeNull();
    expect(screen.getAllByTestId('msg-user')).toHaveLength(1);
  });

  it('leaves for the picker when the server says it is off (403)', async () => {
    getAdvisor.mockResolvedValue(ok(state()));
    say.mockResolvedValue({ status: 403, body: { code: 'disabled' } });
    wrap(<Advisor />);
    const input = await screen.findByTestId('advisor-input');
    fireEvent.change(input, { target: { value: 'привет' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/picker', replace: true }));
  });

  it('leaves for the picker when it opens off', async () => {
    getAdvisor.mockResolvedValue(ok(state({ enabled: false })));
    wrap(<Advisor />);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/picker', replace: true }));
  });

  it('shows the quiet count at 3 or fewer, and closes the input at 0', async () => {
    getAdvisor.mockResolvedValue(ok(state({ messagesLeftToday: 3 })));
    const { unmount } = wrap(<Advisor />);
    expect((await screen.findByTestId('advisor-left')).textContent).toContain('3');
    unmount();
    getAdvisor.mockResolvedValue(ok(state({ messagesLeftToday: 0 })));
    wrap(<Advisor />);
    expect(await screen.findByTestId('advisor-none')).toBeTruthy();
    expect((screen.getByTestId('advisor-input') as HTMLTextAreaElement).disabled).toBe(true);
  });

  it('«Новый разговор» resets and shows the fresh greeting', async () => {
    getAdvisor.mockResolvedValue(
      ok(
        state({
          history: [
            { role: 'bot', text: 'Здравствуйте! С чего начнём?' },
            { role: 'user', text: 'Привет' },
            { role: 'bot', text: 'Старый ответ' },
          ],
        }),
      ),
    );
    reset.mockResolvedValue(ok(state({ history: [{ role: 'bot', text: 'Новое приветствие' }] })));
    wrap(<Advisor />);
    expect(await screen.findByText('Старый ответ')).toBeTruthy();
    fireEvent.click(screen.getByTestId('advisor-menu'));
    fireEvent.click(screen.getByTestId('advisor-reset'));
    expect(await screen.findByText('Новое приветствие')).toBeTruthy();
    expect(screen.queryByText('Старый ответ')).toBeNull();
    expect(reset).toHaveBeenCalledWith({ body: {} });
  });
});

describe('reduced motion', () => {
  it('the chat still works and scrolls without smooth behaviour', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('reduce'),
      media: q,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    getAdvisor.mockResolvedValue(ok(state()));
    say.mockResolvedValue(ok(reply()));
    wrap(<Advisor />);
    const input = await screen.findByTestId('advisor-input');
    fireEvent.change(input, { target: { value: 'привет' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('Расскажите подробнее.')).toBeTruthy();
    expect(scrollIntoView).toHaveBeenCalled();
    for (const call of scrollIntoView.mock.calls) {
      expect(call[0]).toMatchObject({ behavior: 'auto' });
    }
    vi.unstubAllGlobals();
  });
});
