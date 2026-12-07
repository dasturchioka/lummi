'use client';

import type { AdminLoyalty } from '@lummi/contracts';
import { formatMoney, type Language } from '@lummi/i18n';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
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
import { TBody, TD, TH, THead, TR, Table } from '@/components/ui/table';
import { browserApi } from '@/lib/api';
import type { AdminMessages } from '@/lib/i18n';
import { formatTashkent } from '@/lib/setting-copy';

/**
 * A customer's LUMMI Club points (ADR 0049): what they can spend, what is on its way, the ledger,
 * and «Изменить баллы» for staff (a reason is required and audited by the API). Points are whole
 * so'm, shown as money.
 */
export function CustomerLoyalty({
  id,
  loyalty,
  language,
  t,
}: {
  id: number;
  loyalty: AdminLoyalty;
  language: Language;
  t: AdminMessages;
}) {
  const c = t.customers;
  const [open, setOpen] = useState(false);
  // while the Club is off the customers have no points to show and nobody to give them to
  if (!loyalty.enabled) return null;
  return (
    <section className="mb-6" aria-labelledby="loyalty-title">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2
          id="loyalty-title"
          className="font-display text-[13px] leading-[1.35] tracking-[0.2em] uppercase"
        >
          {c.loyaltyTitle}
        </h2>
        {loyalty.canAdjust && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOpen(true)}
            data-testid="loyalty-adjust"
          >
            {c.loyaltyAdjust}
          </Button>
        )}
      </div>
      <Card className="p-4 sm:p-6">
        <dl className="grid grid-cols-2 gap-x-8 gap-y-4">
          <div>
            <dt className="text-small text-muted-foreground">{c.loyaltyAvailable}</dt>
            <dd className="mt-0.5 font-semibold" data-testid="loyalty-available">
              {formatMoney(loyalty.balance.available, language)}
            </dd>
          </div>
          <div>
            <dt className="text-small text-muted-foreground">{c.loyaltyPending}</dt>
            <dd className="mt-0.5 font-semibold" data-testid="loyalty-pending">
              {formatMoney(loyalty.balance.pending, language)}
            </dd>
          </div>
        </dl>
      </Card>
      {loyalty.history.length === 0 ? (
        <p className="mt-3 text-small text-muted-foreground">{c.loyaltyEmpty}</p>
      ) : (
        <Card className="@container mt-3">
          <Table>
            <THead>
              <TR>
                <TH>{c.date}</TH>
                <TH>{c.status}</TH>
                <TH>{c.loyaltyReason}</TH>
                <TH className="text-right">{c.sum}</TH>
              </TR>
            </THead>
            <TBody>
              {loyalty.history.map((e) => (
                <TR key={e.id}>
                  <TD className="whitespace-nowrap text-muted-foreground">
                    <time dateTime={e.createdAt}>{formatTashkent(e.createdAt)}</time>
                  </TD>
                  <TD>{c.loyaltyKind[e.kind]}</TD>
                  <TD className="text-muted-foreground [overflow-wrap:anywhere]">
                    {e.reason ?? ''}
                  </TD>
                  <TD className="text-right font-semibold whitespace-nowrap">
                    {e.amount > 0 ? '+' : '−'}
                    {formatMoney(Math.abs(e.amount), language)}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {open && <AdjustForm id={id} t={t} onSaved={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function AdjustForm({ id, t, onSaved }: { id: number; t: AdminMessages; onSaved: () => void }) {
  const router = useRouter();
  const c = t.customers;
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = Number(amount);
  const valid = Number.isInteger(n) && n !== 0 && reason.trim().length >= 3;
  return (
    <>
      <DialogTitle>{c.loyaltyAdjust}</DialogTitle>
      <DialogDescription>{c.loyaltyAdjustText}</DialogDescription>
      <form
        className="mt-5 grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          setPending(true);
          setError(null);
          const res = await browserApi.customers
            .adjustLoyalty({ params: { id }, body: { amount: n, reason: reason.trim() } })
            .catch(() => null);
          setPending(false);
          if (res?.status === 200) {
            onSaved();
            router.refresh();
          } else
            setError(
              res?.status === 409
                ? c.loyaltyInsufficient
                : res?.status === 400
                  ? c.loyaltyInvalid
                  : res?.status === 403
                    ? t.errors.forbidden
                    : t.errors.generic,
            );
        }}
      >
        <Field id="loyalty-amount" label={c.loyaltyAmount}>
          <Input
            type="number"
            step={1}
            inputMode="numeric"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field id="loyalty-reason" label={c.loyaltyReason}>
          <Input
            required
            maxLength={200}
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
          <Button type="submit" loading={pending} disabled={!valid}>
            {c.loyaltySave}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
