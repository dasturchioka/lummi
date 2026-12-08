// @vitest-environment jsdom
import type { AdminCustomerClub, CertificateCodeDto } from '@lummi/contracts';
import { adminMessages } from '@lummi/i18n/admin';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomerClub } from '@/components/customers/customer-club';
import { ClubCodes } from './club-codes';

const api = vi.hoisted(() => ({
  adjust: vi.fn(),
  createCode: vi.fn(),
  updateCode: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {}, push() {} }) }));
vi.mock('@/lib/api', () => ({ browserApi: { club: api } }));

const t = adminMessages.ru.admin;
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const data = (over: Partial<AdminCustomerClub['club']> = {}): AdminCustomerClub => ({
  club: {
    enabled: true,
    tier: { key: 'gold', nameRu: 'Золото', nameUz: 'Oltin', percent: 7 },
    next: null,
    spent: 1_200_000,
    tierWindowDays: 365,
    downgradeOn: null,
    balance: {
      usable: 12_000,
      welcome: 5_000,
      welcomeMinOrder: 100_000,
      pending: 3_000,
      pendingOn: '2026-12-20',
      endingSoon: null,
    },
    maxPayPercent: 30,
    certificate: null,
    history: [
      {
        id: 1,
        kind: 'adjust',
        reason: 'Подарок',
        delta: -500,
        orderNumber: null,
        at: '2026-12-01T05:00:00.000Z',
      },
    ],
    ...over,
  },
  lots: [
    {
      id: 9,
      kind: 'manual',
      amount: 1000,
      remaining: 400,
      availableAt: '2026-12-01T05:00:00.000Z',
      expiresAt: '2027-12-01T05:00:00.000Z',
      orderNumber: 42,
    },
  ],
});

const panel = (d = data()) =>
  render(<CustomerClub customerId={5} initial={d} language="ru" t={t} />);

describe('CustomerClub', () => {
  it('shows the tier from data, the balance, the lots and the moves', () => {
    panel();
    expect(screen.getByTestId('club-tier').textContent).toContain('Золото');
    expect(screen.getByTestId('club-usable').textContent).toContain('12 000');
    expect(screen.getByTestId('club-pending').textContent).toContain('20.12.2026');
    expect(screen.getByTestId('club-lot-9').textContent).toContain('Вручную');
    expect(screen.getByTestId('club-move-1').textContent).toContain('−500');
  });
  it('shows a notice while the Club is off', () => {
    panel(data({ enabled: false }));
    expect(screen.getByText(t.club.off)).toBeTruthy();
  });

  it('confirms before sending, then sends a negative delta for «Списать»', async () => {
    api.adjust.mockResolvedValue({ status: 200, body: data() });
    panel();
    fireEvent.click(screen.getByTestId('club-adjust'));
    fireEvent.click(screen.getByTestId('club-sign-take'));
    fireEvent.change(screen.getByLabelText(t.club.amount), { target: { value: '300' } });
    fireEvent.change(screen.getByLabelText(t.club.reason), {
      target: { value: 'Ошибка начисления' },
    });
    fireEvent.click(screen.getByTestId('club-review'));
    expect(api.adjust).not.toHaveBeenCalled();
    expect(screen.getByTestId('club-confirm-text').textContent).toContain('−300');
    fireEvent.click(screen.getByTestId('club-confirm'));
    await waitFor(() =>
      expect(api.adjust).toHaveBeenCalledWith({
        params: { id: 5 },
        body: { delta: -300, reason: 'Ошибка начисления' },
      }),
    );
  });

  it('does not go to confirm with a short reason', () => {
    panel();
    fireEvent.click(screen.getByTestId('club-adjust'));
    fireEvent.change(screen.getByLabelText(t.club.amount), { target: { value: '300' } });
    fireEvent.change(screen.getByLabelText(t.club.reason), { target: { value: 'ab' } });
    fireEvent.click(screen.getByTestId('club-review'));
    expect(screen.getByText(t.club.errReason)).toBeTruthy();
    expect(screen.queryByTestId('club-confirm')).toBeNull();
  });

  it('reads a 409 insufficient_points in words and returns to the form', async () => {
    api.adjust.mockResolvedValue({ status: 409, body: { code: 'insufficient_points' } });
    panel();
    fireEvent.click(screen.getByTestId('club-adjust'));
    fireEvent.click(screen.getByTestId('club-sign-take'));
    fireEvent.change(screen.getByLabelText(t.club.amount), { target: { value: '99999' } });
    fireEvent.change(screen.getByLabelText(t.club.reason), { target: { value: 'Проверка' } });
    fireEvent.click(screen.getByTestId('club-review'));
    fireEvent.click(screen.getByTestId('club-confirm'));
    expect(await screen.findByText(t.club.errInsufficient)).toBeTruthy();
  });
});

const row = (over: Partial<CertificateCodeDto> = {}): CertificateCodeDto => ({
  id: 3,
  code: 'UZUM50',
  amount: 50_000,
  validDays: 90,
  activationLimit: 100,
  activations: 12,
  active: true,
  createdAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

describe('ClubCodes', () => {
  it('lists the codes with activations of the limit', () => {
    render(<ClubCodes initial={[row()]} language="ru" t={t} />);
    expect(screen.getByTestId('code-row-3').textContent).toContain('UZUM50');
    expect(screen.getByTestId('code-row-3').textContent).toContain('12 из 100');
  });

  it('creates a code with the body folded to upper case and adds it to the list', async () => {
    api.createCode.mockResolvedValue({
      status: 201,
      body: row({ id: 4, code: 'NEW1', activations: 0 }),
    });
    render(<ClubCodes initial={[row()]} language="ru" t={t} />);
    fireEvent.click(screen.getByTestId('code-add'));
    fireEvent.change(screen.getByLabelText(t.clubCodes.code), { target: { value: 'new1' } });
    fireEvent.change(screen.getByLabelText(t.clubCodes.amount), { target: { value: '70000' } });
    fireEvent.change(screen.getByLabelText(t.clubCodes.validDays), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText(t.clubCodes.activationLimit), {
      target: { value: '10' },
    });
    fireEvent.click(screen.getByTestId('code-save'));
    await waitFor(() =>
      expect(api.createCode).toHaveBeenCalledWith({
        body: { code: 'NEW1', amount: 70000, validDays: 60, activationLimit: 10, active: true },
      }),
    );
    expect(await screen.findByTestId('code-row-4')).toBeTruthy();
  });

  it('says code_taken in words and keeps the form open', async () => {
    api.updateCode.mockResolvedValue({ status: 409, body: { code: 'code_taken' } });
    render(<ClubCodes initial={[row()]} language="ru" t={t} />);
    fireEvent.click(screen.getByTestId('code-edit-3'));
    fireEvent.click(screen.getByTestId('code-save'));
    expect(await screen.findByText(t.clubCodes.errCodeTaken)).toBeTruthy();
    expect(api.updateCode).toHaveBeenCalledWith({
      params: { id: 3 },
      body: { code: 'UZUM50', amount: 50000, validDays: 90, activationLimit: 100, active: true },
    });
  });
});
