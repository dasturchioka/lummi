'use client';

import type { AdminMcpDto, McpConnectionDto } from '@lummi/contracts';
import { Bot } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { CopyField } from '@/components/password-fields';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Notice } from '@/components/ui/notice';
import { Section } from '@/components/ui/section';
import { browserApi } from '@/lib/api';
import type { AdminMessages } from '@/lib/i18n';
import { formatTashkent } from '@/lib/setting-copy';
import { fill } from '@/lib/utils';

/**
 * The owner's «Claude» page (ADR 0045): the connector address and how to add it in Claude, the
 * `mcp.enabled` switch, and the live connections, each of which the owner can end.
 */
export function McpView({ state, t }: { state: AdminMcpDto; t: AdminMessages }) {
  const s = t.mcp;
  if (!state.url) {
    return (
      <>
        <PageHeader title={s.title} description={s.description} />
        <EmptyState title={s.notConfiguredTitle} icon={Bot}>
          {s.notConfiguredText}
        </EmptyState>
      </>
    );
  }
  return (
    <>
      <PageHeader title={s.title} description={s.description} />
      <div className="grid max-w-2xl gap-4 lg:gap-6">
        <Section title={s.connect}>
          <CopyField id="mcp-url" label={s.address} value={state.url} t={t} />
          <ol className="grid list-decimal gap-2 pl-5 text-[15px] marker:text-muted-foreground">
            <li>{s.step1}</li>
            <li>{s.step2}</li>
            <li>{s.step3}</li>
            <li>{s.step4}</li>
          </ol>
          <p className="text-small text-muted-foreground">{s.rules}</p>
        </Section>
        <Access enabled={state.enabled} t={t} />
        <Connections connections={state.connections} t={t} />
      </div>
    </>
  );
}

function Access({ enabled, t }: { enabled: boolean; t: AdminMessages }) {
  const s = t.mcp;
  const router = useRouter();
  const [on, setOn] = useState(enabled);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = async (next: boolean) => {
    setPending(true);
    setError(null);
    setOn(next);
    const res = await browserApi.settings
      .update({ params: { key: 'mcp.enabled' }, body: { value: next } })
      .catch(() => null);
    setPending(false);
    if (res?.status === 200) {
      router.refresh();
      return;
    }
    setOn(!next);
    setError(res?.status === 403 ? t.errors.forbidden : t.errors.generic);
  };
  return (
    <Section title={s.access}>
      <label className="flex min-h-11 items-center gap-3 text-[15px]">
        <input
          id="mcp-enabled"
          type="checkbox"
          className="size-5 shrink-0 accent-graphite"
          checked={on}
          disabled={pending}
          onChange={(e) => toggle(e.target.checked)}
        />
        <span>{s.allow}</span>
      </label>
      <p className="text-small text-muted-foreground">{on ? s.onHint : s.offHint}</p>
      {error && <Notice title={error} />}
    </Section>
  );
}

function Connections({ connections, t }: { connections: McpConnectionDto[]; t: AdminMessages }) {
  const s = t.mcp;
  const router = useRouter();
  const [ending, setEnding] = useState<McpConnectionDto | null>(null);
  return (
    <Section title={s.connections}>
      {connections.length === 0 ? (
        <p className="text-[15px] text-muted-foreground">{s.none}</p>
      ) : (
        <ul className="grid divide-y divide-border" data-testid="mcp-connections">
          {connections.map((c) => (
            <li
              key={c.id}
              className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-[15px] font-semibold [overflow-wrap:anywhere]">
                  {c.client ?? s.unnamed} · {c.staff.name}
                </p>
                <p className="text-small text-muted-foreground tabular-nums">
                  {fill(s.connectedAt, { at: formatTashkent(c.connectedAt) })}
                </p>
                <p className="text-small text-muted-foreground tabular-nums">
                  {fill(s.lastActiveAt, { at: formatTashkent(c.lastActiveAt) })}
                </p>
              </div>
              <Button variant="outline" className="shrink-0" onClick={() => setEnding(c)}>
                {s.disconnect}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <AlertDialog open={ending !== null} onOpenChange={(open) => !open && setEnding(null)}>
        {ending && (
          <Disconnect
            connection={ending}
            t={t}
            onDone={() => {
              setEnding(null);
              router.refresh();
            }}
          />
        )}
      </AlertDialog>
    </Section>
  );
}

function Disconnect({
  connection,
  t,
  onDone,
}: {
  connection: McpConnectionDto;
  t: AdminMessages;
  onDone: () => void;
}) {
  const s = t.mcp;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = async () => {
    setPending(true);
    setError(null);
    const res = await browserApi.mcp
      .disconnect({ params: { id: connection.id } })
      .catch(() => null);
    setPending(false);
    // 404: already gone (expired or ended elsewhere) — the list just needs a refresh
    if (res?.status === 200 || res?.status === 404) onDone();
    else setError(res?.status === 403 ? t.errors.forbidden : t.errors.generic);
  };
  return (
    <AlertDialogContent>
      <AlertDialogTitle>
        {fill(s.disconnectTitle, { client: connection.client ?? s.unnamed })}
      </AlertDialogTitle>
      <AlertDialogDescription>
        {fill(s.disconnectText, { name: connection.staff.name })}
      </AlertDialogDescription>
      {error && <Notice title={error} className="mt-4" />}
      <DialogFooter>
        <AlertDialogCancel asChild>
          <Button variant="outline">{t.actions.cancel}</Button>
        </AlertDialogCancel>
        <Button loading={pending} onClick={end}>
          {s.disconnect}
        </Button>
      </DialogFooter>
    </AlertDialogContent>
  );
}
