import type { AdminReferralsDto } from '@lummi/contracts';
import { formatMoney, type Language } from '@lummi/i18n';
import { UserPlus } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Pager } from '@/components/pager';
import { TabLinks } from '@/components/tab-links';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TBody, TD, TH, THead, TR, Table } from '@/components/ui/table';
import type { AdminMessages } from '@/lib/i18n';
import { listHref } from '@/lib/list-page';
import { formatTashkent, num } from '@/lib/setting-copy';
import { fill } from '@/lib/utils';

export const REFERRALS_PAGE_SIZE = 50;
export type ReferralsTab = 'invites' | 'attempts';

type Invite = AdminReferralsDto['referrals']['items'][number];
type Attempt = AdminReferralsDto['attempts']['items'][number];
type Reason = Attempt['reason'];

const TONE = {
  waiting: 'calm',
  used: 'live',
  closed: 'look',
  expired: 'neutral',
  rewarded: 'sage',
} as const satisfies Record<Invite['status'], 'calm' | 'live' | 'look' | 'neutral' | 'sage'>;

const dayOf = (iso: string, language: Language) =>
  new Intl.DateTimeFormat(language === 'uz' ? 'uz-Latn-UZ' : 'ru-RU', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Tashkent',
  }).format(new Date(iso));

function Person({ p }: { p: { id: number; name: string } }) {
  return (
    <Link
      href={`/customers/${p.id}`}
      className="font-semibold underline-offset-[3px] hover:underline"
    >
      {p.name || `№ ${p.id}`}
    </Link>
  );
}

function OrderLink({ number, none }: { number: number | null; none: string }) {
  return number === null ? (
    <span className="text-muted-foreground">{none}</span>
  ) : (
    <Link
      href={`/orders/${number}`}
      className="font-semibold whitespace-nowrap underline-offset-[3px] hover:underline"
    >
      № {number}
    </Link>
  );
}

/**
 * «Рефералы» (ADR 0053, TZ Etap 2 §2.5, §4): the invitations (who invited whom, the friend's gift,
 * the inviter's points) and, on its own tab, the attempts the protection refused, each with its
 * reason. Read-only for owner and manager; the program's parameters live in the settings.
 */
export function ReferralsView({
  t,
  language,
  data,
  tab,
  page,
}: {
  t: AdminMessages;
  language: Language;
  data: AdminReferralsDto;
  tab: ReferralsTab;
  page: number;
}) {
  const m = t.referrals;
  const total = tab === 'attempts' ? data.attempts.total : data.referrals.total;
  const pages = Math.max(1, Math.ceil(total / REFERRALS_PAGE_SIZE));
  const base = '/referrals';
  const filters = tab === 'attempts' ? { view: 'attempts' } : {};
  const href = (p: number) => listHref(base, filters, p);

  return (
    <>
      <PageHeader
        title={m.title}
        description={m.description}
        actions={
          <Button asChild variant="outline">
            <Link href="/settings">{m.settingsLink}</Link>
          </Button>
        }
      />
      <TabLinks
        label={m.title}
        current={tab}
        items={[
          {
            key: 'invites',
            href: base,
            label: `${m.tabs.invites} · ${num(data.referrals.total)}`,
          },
          {
            key: 'attempts',
            href: `${base}?view=attempts`,
            label: `${m.tabs.attempts} · ${num(data.attempts.total)}`,
          },
        ]}
      />
      {tab === 'invites' ? (
        <Invites t={t} language={language} items={data.referrals.items} total={total} />
      ) : (
        <Attempts t={t} items={data.attempts.items} total={total} />
      )}
      <Pager
        page={page}
        pages={pages}
        href={href}
        labels={{
          prev: m.prev,
          next: m.next,
          page: fill(m.page, { page: num(page), pages: num(pages) }),
        }}
      />
    </>
  );
}

function Invites({
  t,
  language,
  items,
  total,
}: {
  t: AdminMessages;
  language: Language;
  items: Invite[];
  total: number;
}) {
  const m = t.referrals;
  if (items.length === 0)
    return (
      <EmptyState title={m.empty} icon={UserPlus}>
        {m.emptyText}
      </EmptyState>
    );
  const gift = (r: Invite) => (
    <span className="grid gap-0.5">
      <span className="tabular-nums">{formatMoney(r.giftAmount, language)}</span>
      <span className="text-small text-muted-foreground">
        {fill(m.until, { date: dayOf(r.giftExpiresAt, language) })}
      </span>
    </span>
  );
  const status = (r: Invite) => <Badge tone={TONE[r.status]}>{m.status[r.status]}</Badge>;
  const reward = (r: Invite) =>
    r.rewardPoints === null ? (
      <span className="text-muted-foreground">{m.noReward}</span>
    ) : (
      <span className="tabular-nums">{formatMoney(r.rewardPoints, language)}</span>
    );
  const opened = (r: Invite) => (
    <time dateTime={r.openedAt} className="whitespace-nowrap">
      {formatTashkent(r.openedAt)}
    </time>
  );
  return (
    <Card className="@container" data-testid="referral-invites">
      <p className="border-b border-border px-4 py-3 text-small text-muted-foreground tabular-nums @xl:px-5">
        {fill(m.total, { count: num(total) })}
      </p>
      <ul className="divide-y divide-border @3xl:hidden">
        {items.map((r) => (
          <li key={r.id} className="grid gap-2 px-4 py-4 @xl:px-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span>
                <Person p={r.inviter} />
                <span className="text-muted-foreground"> → </span>
                <Person p={r.invitee} />
              </span>
              <span className="text-small text-muted-foreground tabular-nums">{opened(r)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {status(r)}
              {gift(r)}
              <OrderLink number={r.orderNumber} none={m.noOrder} />
            </div>
            {r.rewardPoints !== null && (
              <p className="text-small text-muted-foreground">
                {m.columns.reward}: {reward(r)}
              </p>
            )}
          </li>
        ))}
      </ul>
      <div className="hidden @3xl:block">
        <Table>
          <THead>
            <TR>
              <TH>{m.columns.inviter}</TH>
              <TH>{m.columns.friend}</TH>
              <TH>{m.columns.opened}</TH>
              <TH>{m.columns.gift}</TH>
              <TH>{m.columns.order}</TH>
              <TH>{m.columns.reward}</TH>
            </TR>
          </THead>
          <TBody>
            {items.map((r) => (
              <TR key={r.id}>
                <TD className="min-w-[10rem]">
                  <Person p={r.inviter} />
                </TD>
                <TD className="min-w-[10rem]">
                  <Person p={r.invitee} />
                </TD>
                <TD className="w-px whitespace-nowrap text-muted-foreground">{opened(r)}</TD>
                <TD className="w-px whitespace-nowrap">
                  <span className="grid gap-1">
                    {status(r)}
                    {gift(r)}
                  </span>
                </TD>
                <TD className="w-px whitespace-nowrap">
                  <OrderLink number={r.orderNumber} none={m.noOrder} />
                </TD>
                <TD className="w-px whitespace-nowrap">{reward(r)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </div>
    </Card>
  );
}

function Attempts({ t, items, total }: { t: AdminMessages; items: Attempt[]; total: number }) {
  const m = t.referrals;
  if (items.length === 0)
    return (
      <EmptyState title={m.attemptsEmpty} icon={UserPlus}>
        {m.attemptsEmptyText}
      </EmptyState>
    );
  const reason = (r: Reason) => m.reasons[r];
  const when = (a: Attempt) => (
    <time dateTime={a.createdAt} className="whitespace-nowrap">
      {formatTashkent(a.createdAt)}
    </time>
  );
  const inviter = (a: Attempt) =>
    a.inviter ? (
      <Person p={a.inviter} />
    ) : (
      <span className="text-muted-foreground">{m.noInviter}</span>
    );
  return (
    <Card className="@container" data-testid="referral-attempts">
      <p className="border-b border-border px-4 py-3 text-small text-muted-foreground tabular-nums @xl:px-5">
        {fill(m.total, { count: num(total) })}
      </p>
      <ul className="divide-y divide-border @3xl:hidden">
        {items.map((a) => (
          <li key={a.id} className="grid gap-2 px-4 py-4 @xl:px-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span>
                {inviter(a)}
                <span className="text-muted-foreground"> → </span>
                <Person p={a.invitee} />
              </span>
              <span className="text-small text-muted-foreground tabular-nums">{when(a)}</span>
            </div>
            <Badge tone="look" className="h-auto min-h-6 whitespace-normal py-1">
              {reason(a.reason)}
            </Badge>
            <p className="text-small text-muted-foreground">
              {m.columns.code}: <span className="font-mono">{a.code}</span>
              {a.orderNumber !== null && (
                <>
                  {' · '}
                  <OrderLink number={a.orderNumber} none={m.noOrder} />
                </>
              )}
            </p>
          </li>
        ))}
      </ul>
      <div className="hidden @3xl:block">
        <Table>
          <THead>
            <TR>
              <TH>{m.columns.when}</TH>
              <TH>{m.columns.inviter}</TH>
              <TH>{m.columns.friend}</TH>
              <TH>{m.columns.code}</TH>
              <TH>{m.columns.reason}</TH>
              <TH>{m.columns.order}</TH>
            </TR>
          </THead>
          <TBody>
            {items.map((a) => (
              <TR key={a.id}>
                <TD className="w-px whitespace-nowrap text-muted-foreground">{when(a)}</TD>
                <TD className="min-w-[10rem]">{inviter(a)}</TD>
                <TD className="min-w-[10rem]">
                  <Person p={a.invitee} />
                </TD>
                <TD className="w-px font-mono whitespace-nowrap">{a.code}</TD>
                <TD className="min-w-[14rem]">
                  <Badge tone="look" className="h-auto min-h-6 whitespace-normal py-1">
                    {reason(a.reason)}
                  </Badge>
                </TD>
                <TD className="w-px whitespace-nowrap">
                  <OrderLink number={a.orderNumber} none={m.noOrder} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </div>
    </Card>
  );
}
