import { adminMessages } from '@lummi/i18n/admin';
import { describe, expect, it } from 'vitest';
import {
  adjustBody,
  adjustErrorText,
  clubDate,
  codeBody,
  codeErrorText,
  draftOf,
  emptyCodeDraft,
  historyReasonText,
  parseWhole,
  signedPoints,
} from './club-admin';

const ru = adminMessages.ru.admin;
const uz = adminMessages.uz.admin;

describe('signedPoints / parseWhole', () => {
  it('shows a real minus and a plus, grouped', () => {
    expect(signedPoints(-500)).toBe('−500');
    expect(signedPoints(12000)).toBe('+12 000');
  });
  it('reads whole numbers, with grouping spaces, and nothing else', () => {
    expect(parseWhole('12 000')).toBe(12000);
    expect(parseWhole('1.5')).toBeNull();
    expect(parseWhole('-5')).toBeNull();
    expect(parseWhole('')).toBeNull();
  });
});

describe('adjustBody', () => {
  it('adds with a positive delta and takes with a negative one', () => {
    expect(adjustBody('add', '500', ' подарок ')).toEqual({
      ok: true,
      body: { delta: 500, reason: 'подарок' },
    });
    expect(adjustBody('take', '500', 'ошибка')).toEqual({
      ok: true,
      body: { delta: -500, reason: 'ошибка' },
    });
  });
  it('rejects zero, too many, fractions and a short or long reason', () => {
    expect(adjustBody('add', '0', 'abc')).toEqual({ ok: false, issue: 'amount' });
    expect(adjustBody('add', '10000001', 'abc')).toEqual({ ok: false, issue: 'amount' });
    expect(adjustBody('add', '1.5', 'abc')).toEqual({ ok: false, issue: 'amount' });
    expect(adjustBody('add', '5', 'ab')).toEqual({ ok: false, issue: 'reason' });
    expect(adjustBody('add', '5', 'x'.repeat(201))).toEqual({ ok: false, issue: 'reason' });
    expect(adjustBody('add', '5', 'x'.repeat(200)).ok).toBe(true);
  });
});

describe('adjustErrorText', () => {
  it('names the 409 reasons in words, in both languages', () => {
    expect(adjustErrorText(409, 'insufficient_points', ru)).toBe(ru.club.errInsufficient);
    expect(adjustErrorText(409, 'club_off', ru)).toBe(ru.club.errClubOff);
    expect(adjustErrorText(409, 'club_off', uz)).toBe(uz.club.errClubOff);
    expect(ru.club.errInsufficient).not.toBe(ru.club.errClubOff);
  });
  it('maps the other statuses', () => {
    expect(adjustErrorText(403, 'forbidden', ru)).toBe(ru.errors.forbidden);
    expect(adjustErrorText(404, 'not_found', ru)).toBe(ru.club.errNotFound);
    expect(adjustErrorText(422, 'invalid', ru)).toBe(ru.club.errInvalid);
    expect(adjustErrorText(500, undefined, ru)).toBe(ru.errors.generic);
  });
});

describe('codeBody', () => {
  const ok = {
    ...emptyCodeDraft,
    code: ' uzum50 ',
    amount: '50000',
    validDays: '90',
    activationLimit: '100',
  };
  it('folds the code to upper case and reads the numbers', () => {
    expect(codeBody(ok)).toEqual({
      ok: true,
      body: { code: 'UZUM50', amount: 50000, validDays: 90, activationLimit: 100, active: true },
    });
  });
  it('lists every bad field', () => {
    const bad = codeBody({
      ...ok,
      code: 'a b',
      amount: '0',
      validDays: '366',
      activationLimit: 'x',
    });
    expect(bad).toEqual({
      ok: false,
      issues: ['code', 'amount', 'validDays', 'activationLimit'],
    });
    expect(codeBody({ ...ok, code: 'ab' }).ok).toBe(false);
  });
  it('round-trips a row into a draft and back', () => {
    const row = { code: 'ABC', amount: 1000, validDays: 30, activationLimit: 5, active: false };
    expect(codeBody(draftOf(row))).toEqual({ ok: true, body: row });
  });
});

describe('codeErrorText', () => {
  it('says code_taken in words', () => {
    expect(codeErrorText(409, ru)).toBe(ru.clubCodes.errCodeTaken);
    expect(codeErrorText(409, uz)).toBe(uz.clubCodes.errCodeTaken);
    expect(codeErrorText(404, ru)).toBe(ru.clubCodes.errNotFound);
    expect(codeErrorText(422, ru)).toBe(ru.clubCodes.errInvalid);
  });
});

describe('historyReasonText / clubDate', () => {
  it('translates our keys and leaves a staff member’s own words', () => {
    expect(historyReasonText('welcome', ru)).toBe('Приветственные баллы');
    expect(historyReasonText('welcome', uz)).toBe('Xush kelibsiz ballari');
    expect(historyReasonText('Подарок ко дню рождения', ru)).toBe('Подарок ко дню рождения');
    expect(historyReasonText('toString', ru)).toBe('toString');
    expect(historyReasonText(null, ru)).toBeNull();
  });
  it('formats a day and a Tashkent instant', () => {
    expect(clubDate('2026-12-08')).toBe('08.12.2026');
    expect(clubDate('2026-12-08T10:05:00.000Z')).toBe('08.12.2026 15:05');
  });
});
