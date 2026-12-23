// @vitest-environment jsdom
import type { AdminReferralsDto } from '@lummi/contracts';
import { REFERRAL_ATTEMPT_REASONS } from '@lummi/contracts/constants';
import { adminMessages } from '@lummi/i18n/admin';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ReferralsView } from './referrals-view';

afterEach(cleanup);

const ru = adminMessages.ru.admin;
const uz = adminMessages.uz.admin;

const data = (over: Partial<AdminReferralsDto> = {}): AdminReferralsDto => ({
  referrals: {
    total: 2,
    items: [
      {
        id: 2,
        inviter: { id: 11, name: 'Dilnoza A.' },
        invitee: { id: 12, name: 'Aziz B.' },
        openedAt: '2026-12-08T10:00:00.000Z',
        giftAmount: 25_000,
        giftExpiresAt: '2027-01-07T10:00:00.000Z',
        orderNumber: 1042,
        status: 'rewarded',
        rewardPoints: 25_000,
      },
      {
        id: 1,
        inviter: { id: 11, name: 'Dilnoza A.' },
        invitee: { id: 13, name: 'Madina K.' },
        openedAt: '2026-12-07T10:00:00.000Z',
        giftAmount: 25_000,
        giftExpiresAt: '2027-01-06T10:00:00.000Z',
        orderNumber: null,
        status: 'waiting',
        rewardPoints: null,
      },
    ],
  },
  attempts: {
    total: 1,
    items: [
      {
        id: 1,
        inviter: { id: 11, name: 'Dilnoza A.' },
        invitee: { id: 11, name: 'Dilnoza A.' },
        code: 'ABCD2345',
        reason: 'self',
        orderNumber: null,
        createdAt: '2026-12-08T11:00:00.000Z',
      },
    ],
  },
  ...over,
});

describe('the referrals page', () => {
  it('lists the invitations with the gift, the order and the inviter’s points', () => {
    render(<ReferralsView t={ru} language="ru" data={data()} tab="invites" page={1} />);
    const list = screen.getByTestId('referral-invites');
    expect(within(list).getAllByText('Dilnoza A.').length).toBeGreaterThan(0);
    expect(within(list).getAllByText('Aziz B.').length).toBeGreaterThan(0);
    expect(within(list).getAllByText('Баллы начислены').length).toBeGreaterThan(0);
    expect(within(list).getAllByText('Ждёт заказа').length).toBeGreaterThan(0);
    expect(within(list).getAllByRole('link', { name: '№ 1042' })[0]!.getAttribute('href')).toBe(
      '/orders/1042',
    );
    expect(screen.queryByTestId('referral-attempts')).toBeNull();
  });

  it('counts both tabs and links the settings of the program', () => {
    render(<ReferralsView t={ru} language="ru" data={data()} tab="invites" page={1} />);
    expect(screen.getByRole('link', { name: /Приглашения · 2/ }).getAttribute('href')).toBe(
      '/referrals',
    );
    expect(screen.getByRole('link', { name: /Отклонённые попытки · 1/ }).getAttribute('href')).toBe(
      '/referrals?view=attempts',
    );
    expect(screen.getByRole('link', { name: 'Параметры программы' }).getAttribute('href')).toBe(
      '/settings',
    );
  });

  it('shows a refused attempt with its reason in words', () => {
    render(<ReferralsView t={ru} language="ru" data={data()} tab="attempts" page={1} />);
    const list = screen.getByTestId('referral-attempts');
    expect(within(list).getAllByText('Приглашение самого себя').length).toBeGreaterThan(0);
    expect(within(list).getAllByText('ABCD2345').length).toBeGreaterThan(0);
  });

  it('has a reason text in both languages for every reason the API can log', () => {
    for (const reason of REFERRAL_ATTEMPT_REASONS) {
      expect(ru.referrals.reasons[reason]).toBeTruthy();
      expect(uz.referrals.reasons[reason]).toBeTruthy();
    }
  });

  it('says there is nothing yet, on each tab', () => {
    const empty = data({
      referrals: { total: 0, items: [] },
      attempts: { total: 0, items: [] },
    });
    const { rerender } = render(
      <ReferralsView t={ru} language="ru" data={empty} tab="invites" page={1} />,
    );
    expect(screen.getByText('Приглашений пока нет')).toBeTruthy();
    rerender(<ReferralsView t={ru} language="ru" data={empty} tab="attempts" page={1} />);
    expect(screen.getByText('Отклонённых попыток нет')).toBeTruthy();
  });

  it('pages a long list and speaks Uzbek', () => {
    const long = data({ referrals: { total: 120, items: data().referrals.items } });
    render(<ReferralsView t={uz} language="uz" data={long} tab="invites" page={2} />);
    expect(screen.getByText('3 sahifadan 2-sahifa')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Takliflar/i })).toBeTruthy();
  });
});
