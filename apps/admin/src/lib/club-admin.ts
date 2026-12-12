import type { AdminAdjustPointsBody, CertificateCodeBody } from '@lummi/contracts';
import type { AdminMessages } from './i18n';
import { formatTashkent } from './setting-copy';

/** What the owner's Loyalty forms send and how the API's answers read (ADR 0050). */
const MAX_POINTS = 10_000_000;

/** `1 000` / `−500` with a real minus; `+` only when asked for. */
export function signedPoints(delta: number): string {
  const n = Math.abs(delta).toLocaleString('ru-RU').replace(/\s/g, '\u202f');
  return `${delta < 0 ? '−' : '+'}${n}`;
}

/** Digits only (spaces and thin spaces are allowed as grouping); anything else is not a count. */
export function parseWhole(raw: string): number | null {
  const s = raw.replace(/[\s\u00a0\u202f]/g, '');
  if (!/^\d{1,12}$/.test(s)) return null;
  return Number(s);
}

export type AdjustIssue = 'amount' | 'reason';

/** The adjust dialog's form as the API's body, or what is wrong with it. */
export function adjustBody(
  sign: 'add' | 'take',
  amountText: string,
  reasonText: string,
): { ok: true; body: AdminAdjustPointsBody } | { ok: false; issue: AdjustIssue } {
  const n = parseWhole(amountText);
  if (n === null || n < 1 || n > MAX_POINTS) return { ok: false, issue: 'amount' };
  const reason = reasonText.trim();
  if (reason.length < 3 || reason.length > 200) return { ok: false, issue: 'reason' };
  return { ok: true, body: { delta: sign === 'take' ? -n : n, reason } };
}

/** The words for a failed adjust: the status and the contract's error code. */
export function adjustErrorText(
  status: number,
  code: string | undefined,
  t: AdminMessages,
): string {
  const c = t.club;
  if (status === 403) return t.errors.forbidden;
  if (status === 404) return c.errNotFound;
  if (status === 409 && code === 'insufficient_points') return c.errInsufficient;
  if (status === 409 && code === 'club_off') return c.errClubOff;
  if (status === 422 || status === 400) return c.errInvalid;
  return t.errors.generic;
}

export type CodeDraft = {
  code: string;
  amount: string;
  validDays: string;
  activationLimit: string;
  active: boolean;
};

export type CodeIssue = 'code' | 'amount' | 'validDays' | 'activationLimit';

export const emptyCodeDraft: CodeDraft = {
  code: '',
  amount: '',
  validDays: '',
  activationLimit: '',
  active: true,
};

export function draftOf(c: {
  code: string;
  amount: number;
  validDays: number;
  activationLimit: number;
  active: boolean;
}): CodeDraft {
  return {
    code: c.code,
    amount: String(c.amount),
    validDays: String(c.validDays),
    activationLimit: String(c.activationLimit),
    active: c.active,
  };
}

/** The code form as the API's body (the code folded to upper case, as the server does), or the bad fields. */
export function codeBody(
  d: CodeDraft,
): { ok: true; body: CertificateCodeBody } | { ok: false; issues: CodeIssue[] } {
  const issues: CodeIssue[] = [];
  const code = d.code.trim().toUpperCase();
  if (!/^[A-Z0-9]{3,32}$/.test(code)) issues.push('code');
  const amount = parseWhole(d.amount);
  if (amount === null || amount < 1 || amount > 10_000_000) issues.push('amount');
  const validDays = parseWhole(d.validDays);
  if (validDays === null || validDays < 1 || validDays > 365) issues.push('validDays');
  const limit = parseWhole(d.activationLimit);
  if (limit === null || limit < 1 || limit > 1_000_000) issues.push('activationLimit');
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    body: {
      code,
      amount: amount as number,
      validDays: validDays as number,
      activationLimit: limit as number,
      active: d.active,
    },
  };
}

export function codeIssueText(issue: CodeIssue, t: AdminMessages): string {
  const c = t.clubCodes;
  return {
    code: c.errCodeFormat,
    amount: c.errAmount,
    validDays: c.errDays,
    activationLimit: c.errLimit,
  }[issue];
}

/** The words for a failed save of a code. `code_taken` also answers a malformed code (422). */
export function codeErrorText(status: number, t: AdminMessages): string {
  const c = t.clubCodes;
  if (status === 403) return t.errors.forbidden;
  if (status === 404) return c.errNotFound;
  if (status === 409) return c.errCodeTaken; // the only 409 a code save has: `code_taken`
  if (status === 422 || status === 400) return c.errInvalid;
  return t.errors.generic;
}

/** A history reason: our own keys read in words; a staff member's own words stay as written. */
export function historyReasonText(reason: string | null, t: AdminMessages): string | null {
  if (!reason) return null;
  const known = t.club.historyReason as Record<string, string>;
  return Object.hasOwn(known, reason) ? known[reason]! : reason;
}

/** A day (`YYYY-MM-DD`) or an instant, as the panel shows dates: `10.11.2026` or `10.11.2026 14:05` in Tashkent. */
export function clubDate(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-');
    return `${d}.${m}.${y}`;
  }
  return formatTashkent(value);
}
