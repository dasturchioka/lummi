import type { MyReferralDto } from '@lummi/contracts';
import { sharedMessages, type Language } from '@lummi/i18n';
import { miniappMessages } from '@lummi/i18n/miniapp';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let language: Language = 'ru';
let data: MyReferralDto | undefined;
const shareReferral = vi.fn(async (..._a: unknown[]) => 'shared' as 'shared' | 'copied' | 'failed');

vi.mock('../lib/prefs', () => ({
  usePrefs: () => ({
    language,
    theme: 'light',
    t: { ...sharedMessages[language], ...miniappMessages[language] },
  }),
}));
vi.mock('../lib/share', () => ({
  shareReferral: (...a: unknown[]) => shareReferral(...a),
}));
vi.mock('./queries', async () => {
  const { clubMessages } = await import('@lummi/i18n/club');
  return {
    useReferralText: () => clubMessages[language].referral,
    useMyReferral: () => ({ data, isPending: data === undefined }),
  };
});
vi.mock('./shareCard', () => ({ drawShareCard: async () => null }));

import { FriendGiftLine } from './FriendGiftLine';
import { ReferralSection } from './ReferralSection';

afterEach(() => {
  cleanup();
  language = 'ru';
  shareReferral.mockClear();
});

/** The text of a test id, with Intl's narrow spaces turned into plain ones. */
const text = (id: string) =>
  (screen.getByTestId(id).textContent ?? '').replace(/[\u202f\u00a0]/g, ' ');

const referral = (over: Partial<MyReferralDto> = {}): MyReferralDto => ({
  enabled: true,
  code: 'ABCD2345',
  link: 'https://t.me/lummi_dev_bot?startapp=r_ABCD2345',
  giftAmount: 25_000,
  giftMinOrder: 99_000,
  rewardPoints: 25_000,
  rewardDelayDays: 7,
  invited: 3,
  pending: 1,
  rewarded: 1,
  friendGift: null,
  ...over,
});

describe('the Profile «Подарите другу»', () => {
  it('shows nothing while the program is off', () => {
    data = referral({ enabled: false });
    render(<ReferralSection />);
    expect(screen.queryByTestId('referral-section')).toBeNull();
  });

  it('names the gift in the title with the amount the API sent, never «Заработать»', () => {
    data = referral({ giftAmount: 30_000 });
    render(<ReferralSection />);
    expect(text('referral-section')).toContain('Другу 30 000 сум в подарок');
    expect(text('referral-share')).toBe('Поделиться ссылкой');
    expect(text('referral-section')).not.toMatch(/Заработать/);
  });

  it('speaks Uzbek and takes the amounts from the API', () => {
    language = 'uz';
    data = referral({ giftAmount: 30_000 });
    render(<ReferralSection />);
    expect(text('referral-section')).toMatch(/30 000 soʻm sovgʻa/);
  });

  it('shares the personal link with a short text', async () => {
    data = referral();
    render(<ReferralSection />);
    fireEvent.click(screen.getByTestId('referral-share'));
    await waitFor(() => expect(shareReferral).toHaveBeenCalledTimes(1));
    const [url, message] = shareReferral.mock.calls[0] as [string, string];
    expect(url).toBe('https://t.me/lummi_dev_bot?startapp=r_ABCD2345');
    expect(message.replace(/[\u202f\u00a0]/g, ' ')).toContain('25 000');
  });

  it('says so when the link was only copied', async () => {
    shareReferral.mockResolvedValueOnce('copied');
    data = referral();
    render(<ReferralSection />);
    fireEvent.click(screen.getByTestId('referral-share'));
    expect((await screen.findByTestId('referral-note')).textContent).toBe('Ссылка скопирована');
  });

  it('counts opened, ordered and rewarded friends and says when the points come', () => {
    data = referral({ invited: 5, pending: 2, rewarded: 1, rewardDelayDays: 7 });
    render(<ReferralSection />);
    const counts = text('referral-counts');
    expect(counts).toContain('5Открыли');
    expect(counts).toContain('3Заказали');
    expect(counts).toContain('1Баллы получены');
    expect(text('referral-delay')).toBe(
      'Первый заказ друга от 99 000 сум · баллы через 7 дн. после доставки',
    );
  });

  it('shows no counts before the first friend', () => {
    data = referral({ invited: 0, pending: 0, rewarded: 0 });
    render(<ReferralSection />);
    expect(screen.queryByTestId('referral-counts')).toBeNull();
  });

  it('shows a friend their gift under the card while it can be used', () => {
    data = referral({ friendGift: { amount: 25_000, minOrder: 99_000, lastDay: '2027-01-12' } });
    render(<ReferralSection />);
    expect(text('friend-gift')).toContain('до 12 января');
  });
});

describe('the friend’s quiet line', () => {
  it('is hidden without a gift or while the program is off', () => {
    data = referral();
    const { rerender } = render(<FriendGiftLine />);
    expect(screen.queryByTestId('friend-gift')).toBeNull();
    data = referral({
      enabled: false,
      friendGift: { amount: 25_000, minOrder: 99_000, lastDay: '2027-01-12' },
    });
    rerender(<FriendGiftLine />);
    expect(screen.queryByTestId('friend-gift')).toBeNull();
  });

  it('names the amount, the minimum order and the last day', () => {
    data = referral({ friendGift: { amount: 25_000, minOrder: 99_000, lastDay: '2027-01-12' } });
    render(<FriendGiftLine />);
    const line = text('friend-gift');
    expect(line).toContain('25 000 сум');
    expect(line).toContain('99 000 сум');
    expect(line).toContain('12 января');
  });
});
