'use client';

import type { CertificateCodeDto } from '@lummi/contracts';
import { formatMoney, type Language } from '@lummi/i18n';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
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
import { TBody, TD, TH, THead, TR, Table } from '@/components/ui/table';
import { browserApi } from '@/lib/api';
import {
  codeBody,
  codeErrorText,
  codeIssueText,
  draftOf,
  emptyCodeDraft,
  type CodeDraft,
  type CodeIssue,
} from '@/lib/club-admin';
import type { AdminMessages } from '@/lib/i18n';
import { num } from '@/lib/setting-copy';
import { fill } from '@/lib/utils';
import { useSyncedState } from '@/lib/use-synced-state';

/**
 * The owner's Uzum card codes (TZ Etap 2 §2.3, ADR 0050): one table, one form for a new code and
 * for editing one. A change keeps the terms of certificates already given; the API audits it.
 */
export function ClubCodes({
  initial,
  language,
  t,
}: {
  initial: CertificateCodeDto[];
  language: Language;
  t: AdminMessages;
}) {
  const m = t.clubCodes;
  const router = useRouter();
  const [items, setItems] = useSyncedState(initial);
  // `null`: closed; `'new'`: a new code; a row: editing it
  const [editing, setEditing] = useState<CertificateCodeDto | 'new' | null>(null);

  const saved = (row: CertificateCodeDto) => {
    setItems((list) =>
      list.some((x) => x.id === row.id)
        ? list.map((x) => (x.id === row.id ? row : x))
        : [row, ...list],
    );
    setEditing(null);
    router.refresh();
  };

  return (
    <>
      <PageHeader
        title={m.title}
        description={m.description}
        actions={
          <Button
            className="max-sm:w-full"
            onClick={() => setEditing('new')}
            data-testid="code-add"
          >
            <Plus strokeWidth={1.5} aria-hidden />
            {m.add}
          </Button>
        }
      />
      {items.length === 0 ? (
        <EmptyState title={m.empty}>{m.emptyText}</EmptyState>
      ) : (
        <Card className="@container">
          <Table>
            <THead>
              <TR>
                <TH>{m.code}</TH>
                <TH className="text-right">{m.amount}</TH>
                <TH className="text-right">{m.validDays}</TH>
                <TH className="text-right">{m.activations}</TH>
                <TH />
                <TH />
              </TR>
            </THead>
            <TBody>
              {items.map((x) => (
                <TR key={x.id} data-testid={`code-row-${x.id}`}>
                  <TD className="font-semibold tracking-[0.04em]">{x.code}</TD>
                  <TD className="text-right whitespace-nowrap">
                    {formatMoney(x.amount, language)}
                  </TD>
                  <TD className="text-right">{num(x.validDays)}</TD>
                  <TD className="text-right whitespace-nowrap">
                    {fill(m.activationsOf, {
                      used: num(x.activations),
                      limit: num(x.activationLimit),
                    })}
                  </TD>
                  <TD>
                    <Badge tone={x.active ? 'sage' : 'neutral'}>
                      {x.active ? m.stateOn : m.stateOff}
                    </Badge>
                  </TD>
                  <TD className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditing(x)}
                      data-testid={`code-edit-${x.id}`}
                    >
                      {m.edit}
                    </Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          {editing !== null && (
            <CodeForm
              key={editing === 'new' ? 'new' : editing.id}
              row={editing === 'new' ? null : editing}
              t={t}
              onSaved={saved}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function CodeForm({
  row,
  t,
  onSaved,
}: {
  row: CertificateCodeDto | null;
  t: AdminMessages;
  onSaved: (row: CertificateCodeDto) => void;
}) {
  const m = t.clubCodes;
  const [draft, setDraft] = useState<CodeDraft>(row ? draftOf(row) : emptyCodeDraft);
  const [issues, setIssues] = useState<CodeIssue[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof CodeDraft>(k: K, v: CodeDraft[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));
  const err = (k: CodeIssue) => (issues.includes(k) ? codeIssueText(k, t) : undefined);

  return (
    <>
      <DialogTitle>{row ? fill(m.editTitle, { code: row.code }) : m.createTitle}</DialogTitle>
      <DialogDescription>{m.description}</DialogDescription>
      <form
        className="mt-5 grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const out = codeBody(draft);
          if (!out.ok) {
            setIssues(out.issues);
            return;
          }
          setIssues([]);
          setPending(true);
          setError(null);
          const res = await (
            row
              ? browserApi.club.updateCode({ params: { id: row.id }, body: out.body })
              : browserApi.club.createCode({ body: out.body })
          ).catch(() => null);
          setPending(false);
          if (res && (res.status === 200 || res.status === 201)) {
            onSaved(res.body as CertificateCodeDto);
            return;
          }
          setError(res ? codeErrorText(res.status, t) : t.errors.generic);
        }}
      >
        <Field id="club-code" label={m.code} hint={m.codeHint} error={err('code')}>
          <Input
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={32}
            value={draft.code}
            onChange={(e) => set('code', e.target.value)}
          />
        </Field>
        <Field id="club-code-amount" label={m.amount} error={err('amount')}>
          <Input
            inputMode="numeric"
            value={draft.amount}
            onChange={(e) => set('amount', e.target.value)}
          />
        </Field>
        <Field id="club-code-days" label={m.validDays} error={err('validDays')}>
          <Input
            inputMode="numeric"
            value={draft.validDays}
            onChange={(e) => set('validDays', e.target.value)}
          />
        </Field>
        <Field id="club-code-limit" label={m.activationLimit} error={err('activationLimit')}>
          <Input
            inputMode="numeric"
            value={draft.activationLimit}
            onChange={(e) => set('activationLimit', e.target.value)}
          />
        </Field>
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            className="mt-0.5 size-[18px] shrink-0 accent-graphite"
            checked={draft.active}
            onChange={(e) => set('active', e.target.checked)}
          />
          <span className="min-w-0">
            <span className="block font-medium">{m.active}</span>
            <span className="block text-small text-muted-foreground">{m.activeHint}</span>
          </span>
        </label>
        {error && <Notice title={error} />}
        <DialogFooter className="mt-2">
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {t.actions.cancel}
            </Button>
          </DialogClose>
          <Button type="submit" loading={pending} data-testid="code-save">
            {m.save}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
