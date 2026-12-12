import type { MyClubDto } from '@lummi/contracts';
import { sharedMessages, type Language } from '@lummi/i18n';
import { miniappMessages } from '@lummi/i18n/miniapp';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let language: Language = 'ru';
let data: MyClubDto | undefined;
vi.mock('../lib/prefs', () => ({
  usePrefs: () => ({
    language,
    theme: 'light',
    t: { ...sharedMessages[language], ...miniappMessages[language] },
  }),
}));
vi.mock('./queries', async () => {
  const { clubMessages } = await import('@lummi/i18n/club');
  return {
    useClubText: () => clubMessages[language].club,
    useMyClub: () => ({ data, isPending: data === undefined }),
  };
});

import { ClubSection } from './ClubSection';

afterEach(() => {
  cleanup();
  language = 'ru';
});

const club = (over: Partial<MyClubDto> = {}): MyClubDto => ({
  enabled: true,
  tier: { key: 'club', nameRu: 'Клуб', nameUz: 'Klub', percent: 5 },
  next: {
    key: 'gold',
    nameRu: 'Золото',
    nameUz: 'Oltin',
    percent: 7,
    minSpend: 500_000,
    remaining: 200_000,
  },
  spent: 300_000,
  tierWindowDays: 365,
  downgradeOn: null,
  balance: {
    usable: 15_000,
    welcome: 5_000,
    welcomeMinOrder: 150_000,
    pending: 7_000,
    pendingOn: '2026-12-13',
    endingSoon: { amount: 10_000, lastDay: '2026-12-17' },
  },
  maxPayPercent: 30,
  certificate: null,
  history: [
    {
      id: 2,
      kind: 'earn',
      reason: 'welcome',
      delta: 5_000,
      orderNumber: null,
      at: '2026-12-08T10:00:00Z',
    },
    {
      id: 1,
      kind: 'spend',
      reason: 'order',
      delta: -20_000,
      orderNumber: 1042,
      at: '2026-12-07T10:00:00Z',
    },
  ],
  ...over,
});

const text = (id: string) => screen.getByTestId(id).textContent?.replace(/[\u00a0\u202f]/g, ' ');

describe('Profile «LUMMI Club»', () => {
  it('shows nothing while the Club is off', () => {
    data = club({ enabled: false });
    const { container } = render(<ClubSection />);
    expect(container.innerHTML).toBe('');
  });

  it('shows the tier, what is left to the next, the balance and what is coming or ending', () => {
    data = club();
    render(<ClubSection />);
    expect(text('club-tier')).toContain('Ваш уровень: Клуб');
    expect(text('club-next')).toContain('До уровня «Золото»');
    expect(text('club-next')).toContain('200 000');
    expect(text('club-usable')).toContain('15 000');
    expect(text('club-pending')).toContain('7 000');
    expect(text('club-ending')).toContain('10 000');
    expect(screen.queryByTestId('club-certificate')).toBeNull();
  });

  it('shows the certificate, a warned fall, and the history with the order it belongs to', () => {
    data = club({
      downgradeOn: '2026-12-21',
      certificate: { amount: 50_000, lastDay: '2027-01-07', daysLeft: 30 },
    });
    render(<ClubSection />);
    expect(text('club-certificate')).toContain('Сертификат на 50 000');
    expect(screen.getByTestId('club-downgrade')).toBeTruthy();
    expect(text('club-history')).toContain('Оплата заказа');
    expect(text('club-history')).toContain('заказ № 1042');
    expect(text('club-history')).toContain('−20 000');
    expect(text('club-history')).toContain('+5 000');
  });

  it('speaks Uzbek with the owner’s Uzbek tier name', () => {
    language = 'uz';
    data = club();
    render(<ClubSection />);
    expect(text('club-tier')).toContain('Darajangiz: Klub');
    expect(text('club-next')).toContain('«Oltin»');
  });

  it('asks for no next tier at the top', () => {
    data = club({ next: null });
    render(<ClubSection />);
    expect(screen.queryByTestId('club-next')).toBeNull();
  });
});
