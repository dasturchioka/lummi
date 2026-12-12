'use client';

import type { AdminCustomerClub } from '@lummi/contracts';
import { formatMoney, type Language } from '@lummi/i18n';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { Textarea } from '@/components/ui/textarea';
import { TBody, TD, TH, THead, TR, Table } from '@/components/ui/table';
import { browserApi } from '@/lib/api';
import {
  adjustBody,
  adjustErrorText,
  clubDate,
  historyReasonText,
  signedPoints,
} from '@/lib/club-admin';
import type { AdminMessages } from '@/lib/i18n';
import { num } from '@/lib/setting-copy';
import { fill } from '@/lib/utils';
import { useSyncedState } from '@/lib/use-synced-state';

/**
 * The owner's «LUMMI Club» panel on a customer's page (TZ Etap 2 §4, ADR 0050): the same read the
 * customer sees, then the lots the points sit in, with «Начислить / списать баллы». The server
 * owns every number; a manual move answers with the fresh read, which replaces what is shown.
 */
export function CustomerClub({
  customerId,
  initial,
  language,
  t,
}: {
  customerId: number;
  initial: AdminCustomerClub;
  language: Language;
  t: AdminMessages;
}) {
  const c = t.club;
  const [data, setData] = useSyncedState(initial);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { club, lots } = data;
  const tierName = (n: { nameRu: string; nameUz: string }) =>
    language === 'uz' ? n.nameUz : n.nameRu;
  const b = club.balance;

  const facts: [string, React.ReactNode][] = [
    [
      c.tier,
      club.tier ? (
        <span data-testid="club-tier">
          {tierName(club.tier)} · {fill(c.percent, { percent: String(club.tier.percent) })}
        </span>
      ) : (
        <span className="font-normal text-muted-foreground">{c.noTier}</span>
      ),
    ],
    [
      c.usable,
      <span key="usable" data-testid="club-usable">
        {num(b.usable)}
        {b.welcome > 0 && (
          <span className="block text-small font-normal text-muted-foreground">
            {fill(c.welcome, { amount: num(b.welcome) })}
          </span>
        )}
      </span>,
    ],
    [
      c.pending,
      b.pending > 0 ? (
        <span data-testid="club-pending">
          {b.pendingOn
            ? fill(c.pendingOn, { amount: num(b.pending), date: clubDate(b.pendingOn) })
            : num(b.pending)}
        </span>
      ) : (
        <span className="font-normal text-muted-foreground">0</span>
      ),
    ],
    [
      c.certificate,
      club.certificate ? (
        <span data-testid="club-certificate">
          {fill(c.certificateText, {
            amount: formatMoney(club.certificate.amount, language),
            date: clubDate(club.certificate.lastDay),
            days: String(club.certificate.daysLeft),
          })}
        </span>
      ) : (
        <span className="font-normal text-muted-foreground">{c.noCertificate}</span>
      ),
    ],
  ];
  const notes: string[] = [];
  if (club.tier || club.next)
    notes.push(
      fill(c.spent, { days: String(club.tierWindowDays) }) +
        `: ${formatMoney(club.spent, language)}`,
    );
  if (club.next)
    notes.push(
      fill(c.next, {
        name: tierName(club.next),
        amount: formatMoney(club.next.remaining, language),
      }),
    );
  if (club.downgradeOn) notes.push(fill(c.downgradeOn, { date: clubDate(club.downgradeOn) }));
  if (b.endingSoon)
    notes.push(
      fill(c.endingSoon, {
        amount: num(b.endingSoon.amount),
        date: clubDate(b.endingSoon.lastDay),
      }),
    );

  return (
    <section className="mb-6" data-testid="customer-club">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[13px] leading-[1.35] tracking-[0.2em] uppercase">
          {c.title}
        </h2>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="club-adjust">
          {c.adjust}
        </Button>
      </div>
      {!club.enabled && <Notice title={c.off} className="mb-3" />}
      <Card className="mb-4 p-4 sm:p-6">
        <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-small text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 font-semibold [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
        {notes.length > 0 && (
          <ul className="mt-4 grid gap-1 text-small text-muted-foreground">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
      </Card>

      <h3 className="mb-2 text-small font-semibold">{c.lotsTitle}</h3>
      {lots.length === 0 ? (
        <EmptyState title={c.lotsEmpty} />
      ) : (
        <Card className="mb-4 @container">
          <Table>
            <THead>
              <TR>
                <TH>{c.colKind}</TH>
                <TH className="text-right">{c.colAmount}</TH>
                <TH className="text-right">{c.colRemaining}</TH>
                <TH>{c.colArrives}</TH>
                <TH>{c.colExpires}</TH>
                <TH>{c.colOrder}</TH>
              </TR>
            </THead>
            <TBody>
              {lots.map((l) => (
                <TR key={l.id} data-testid={`club-lot-${l.id}`}>
                  <TD>
                    <Badge tone={l.kind === 'manual' ? 'look' : 'neutral'}>
                      {c.lotKind[l.kind]}
                    </Badge>
                  </TD>
                  <TD className="text-right whitespace-nowrap">{num(l.amount)}</TD>
                  <TD className="text-right font-semibold whitespace-nowrap">{num(l.remaining)}</TD>
                  <TD className="whitespace-nowrap text-muted-foreground">
                    {clubDate(l.availableAt)}
                  </TD>
                  <TD className="whitespace-nowrap text-muted-foreground">
                    {clubDate(l.expiresAt)}
                  </TD>
                  <TD className="whitespace-nowrap">
                    {l.orderNumber === null
                      ? ''
                      : fill(t.customers.orderNumber, { number: String(l.orderNumber) })}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}

      <h3 className="mb-2 text-small font-semibold">{c.historyTitle}</h3>
      {club.history.length === 0 ? (
        <EmptyState title={c.historyEmpty} />
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {club.history.map((h) => {
              const reason = historyReasonText(h.reason, t);
              return (
                <li
                  key={h.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3"
                  data-testid={`club-move-${h.id}`}
                >
                  <span className="min-w-0">
                    <span className="font-semibold">{c.historyKind[h.kind]}</span>
                    {reason && <span className="text-muted-foreground"> · {reason}</span>}
                    {h.orderNumber !== null && (
                      <span className="text-muted-foreground">
                        {' '}
                        · {fill(t.customers.orderNumber, { number: String(h.orderNumber) })}
                      </span>
                    )}
                    <time className="block text-small text-muted-foreground" dateTime={h.at}>
                      {clubDate(h.at)}
                    </time>
                  </span>
                  <span
                    className={`font-semibold whitespace-nowrap tabular-nums ${h.delta > 0 ? 'text-sage-ink' : 'text-alert'}`}
                  >
                    {signedPoints(h.delta)}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {open && (
            <AdjustForm
              customerId={customerId}
              t={t}
              onDone={(fresh) => {
                setData(fresh);
                setOpen(false);
                router.refresh();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** Two steps in one dialog: the form, then a plain «Подтвердите» with the change spelled out. */
export function AdjustForm({
  customerId,
  t,
  onDone,
}: {
  customerId: number;
  t: AdminMessages;
  onDone: (fresh: AdminCustomerClub) => void;
}) {
  const c = t.club;
  const [sign, setSign] = useState<'add' | 'take'>('add');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ amount?: string; reason?: string }>({});

  const parsed = adjustBody(sign, amount, reason);

  const review = () => {
    if (!parsed.ok) {
      setFieldError(parsed.issue === 'amount' ? { amount: c.errAmount } : { reason: c.errReason });
      return;
    }
    setFieldError({});
    setError(null);
    setStep('confirm');
  };

  const send = async () => {
    if (!parsed.ok) return;
    setPending(true);
    setError(null);
    const res = await browserApi.club
      .adjust({ params: { id: customerId }, body: parsed.body })
      .catch(() => null);
    setPending(false);
    if (res?.status === 200) {
      onDone(res.body);
      return;
    }
    const code =
      res && 'code' in (res.body as object) ? (res.body as { code?: string }).code : undefined;
    setError(res ? adjustErrorText(res.status, code, t) : t.errors.generic);
    setStep('form');
  };

  if (step === 'confirm' && parsed.ok) {
    return (
      <>
        <DialogTitle>{c.confirmTitle}</DialogTitle>
        <DialogDescription data-testid="club-confirm-text">
          {fill(c.confirmText, {
            change: signedPoints(parsed.body.delta),
            reason: parsed.body.reason,
          })}
        </DialogDescription>
        <DialogFooter className="mt-5">
          <Button type="button" variant="outline" onClick={() => setStep('form')}>
            {c.back}
          </Button>
          <Button type="button" loading={pending} onClick={send} data-testid="club-confirm">
            {c.confirm}
          </Button>
        </DialogFooter>
      </>
    );
  }
  return (
    <>
      <DialogTitle>{c.adjustTitle}</DialogTitle>
      <DialogDescription>{c.adjustText}</DialogDescription>
      <form
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          review();
        }}
      >
        <div role="group" aria-label={c.adjust} className="grid grid-cols-2 gap-2">
          {(['add', 'take'] as const).map((k) => (
            <Button
              key={k}
              type="button"
              variant={sign === k ? 'default' : 'outline'}
              aria-pressed={sign === k}
              onClick={() => setSign(k)}
              data-testid={`club-sign-${k}`}
            >
              {k === 'add' ? c.add : c.take}
            </Button>
          ))}
        </div>
        <Field id="club-amount" label={c.amount} hint={c.amountHint} error={fieldError.amount}>
          <Input
            inputMode="numeric"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field id="club-reason" label={c.reason} hint={c.reasonHint} error={fieldError.reason}>
          <Textarea
            maxLength={200}
            className="min-h-20"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        {error && <Notice title={error} />}
        <DialogFooter className="mt-2">
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {t.actions.cancel}
            </Button>
          </DialogClose>
          <Button type="submit" data-testid="club-review">
            {c.review}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
