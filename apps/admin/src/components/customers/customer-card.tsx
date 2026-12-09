import type { CustomerCard } from '@lummi/contracts';
import { formatMoney, type Language } from '@lummi/i18n';
import { financeMessages } from '@lummi/i18n/finance';
import Link from 'next/link';
import { EmptyState } from '@/components/empty-state';
import { Card } from '@/components/ui/card';
import { clubDate, historyReasonText, signedPoints } from '@/lib/club-admin';
import type { AdminMessages } from '@/lib/i18n';
import { num } from '@/lib/setting-copy';
import { TEXT_LINK } from '@/lib/ui-classes';
import { fill } from '@/lib/utils';

/** The last moves a manager sees; the owner's panel has the whole list. */
const MANAGER_HISTORY = 10;

type Fact = [label: string, value: React.ReactNode, testId?: string];

function Facts({ facts, cols }: { facts: Fact[]; cols: string }) {
  return (
    <dl className={`grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 ${cols}`}>
      {facts.map(([label, value, testId]) => (
        <div key={label} className="min-w-0">
          <dt className="text-small text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 font-semibold [overflow-wrap:anywhere]" data-testid={testId}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * What a manager reads of the customer's club (TZ Etap 2 §2.12 В): the level, the points and the
 * certificate, as the customer sees them, and the last moves. No spend, no «до следующего»: those
 * are the owner's figures and the server does not send them. The owner has the fuller panel.
 */
function ClubSummary({
  club,
  language,
  t,
}: {
  club: CustomerCard['club'];
  language: Language;
  t: AdminMessages;
}) {
  const c = t.club;
  const b = club.balance;
  const tierName = club.tier ? (language === 'uz' ? club.tier.nameUz : club.tier.nameRu) : null;
  const facts: Fact[] = [
    [
      c.tier,
      club.tier ? (
        `${tierName} · ${fill(c.percent, { percent: String(club.tier.percent) })}`
      ) : (
        <span className="font-normal text-muted-foreground">{c.noTier}</span>
      ),
      'card-tier',
    ],
    [c.usable, num(b.usable), 'card-usable'],
    [
      c.pending,
      b.pending > 0 ? (
        b.pendingOn ? (
          fill(c.pendingOn, { amount: num(b.pending), date: clubDate(b.pendingOn) })
        ) : (
          num(b.pending)
        )
      ) : (
        <span className="font-normal text-muted-foreground">0</span>
      ),
      'card-pending',
    ],
    [
      c.certificate,
      club.certificate ? (
        fill(c.certificateText, {
          amount: formatMoney(club.certificate.amount, language),
          date: clubDate(club.certificate.lastDay),
          days: String(club.certificate.daysLeft),
        })
      ) : (
        <span className="font-normal text-muted-foreground">{c.noCertificate}</span>
      ),
      'card-certificate',
    ],
  ];
  const history = club.history.slice(0, MANAGER_HISTORY);
  return (
    <section className="mb-6" data-testid="customer-club-summary">
      <h2 className="mb-3 font-display text-[13px] leading-[1.35] tracking-[0.2em] uppercase">
        {c.title}
      </h2>
      {!club.enabled && <p className="mb-3 text-small text-muted-foreground">{c.off}</p>}
      <Card className="mb-4 p-4 sm:p-6">
        <Facts facts={facts} cols="lg:grid-cols-4" />
      </Card>
      <h3 className="mb-2 text-small font-semibold">{c.historyTitle}</h3>
      {history.length === 0 ? (
        <EmptyState title={c.historyEmpty} />
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {history.map((h) => {
              const reason = historyReasonText(h.reason, t);
              return (
                <li
                  key={h.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3"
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
    </section>
  );
}

/**
 * The customer card's club, referral and finance blocks (TZ Etap 2 §2.12 В, ADR 0062). The
 * server decides who gets what: `card.finance` is `null` for a manager, so there is nothing here
 * to hide, and the owner's club panel is drawn by the page itself (`CustomerClub`).
 */
export function CustomerCardBlocks({
  card,
  isOwner,
  language,
  t,
}: {
  card: CustomerCard;
  isOwner: boolean;
  language: Language;
  t: AdminMessages;
}) {
  const m = financeMessages[language].finance.customerCard;
  const { referral, finance } = card;
  const referralFacts: Fact[] = [
    [
      m.invitedBy,
      referral.invitedBy ? (
        <Link href={`/customers/${referral.invitedBy.id}`} className={TEXT_LINK}>
          {referral.invitedBy.name}
        </Link>
      ) : (
        <span className="font-normal text-muted-foreground">{m.noInviter}</span>
      ),
      'card-invited-by',
    ],
    [
      m.invited,
      fill(m.invitedLine, { n: num(referral.invited), withOrder: num(referral.invitedWithOrder) }),
      'card-invited',
    ],
  ];
  return (
    <>
      {!isOwner && <ClubSummary club={card.club} language={language} t={t} />}
      <section className="mb-6" data-testid="customer-referral">
        <h2 className="mb-3 font-display text-[13px] leading-[1.35] tracking-[0.2em] uppercase">
          {m.referralTitle}
        </h2>
        <Card className="p-4 sm:p-6">
          <Facts facts={referralFacts} cols="lg:grid-cols-2" />
        </Card>
      </section>
      {finance && (
        <section className="mb-6" data-testid="customer-finance">
          <h2 className="mb-3 font-display text-[13px] leading-[1.35] tracking-[0.2em] uppercase">
            {m.financeTitle}
          </h2>
          <Card className="p-4 sm:p-6">
            <Facts
              cols="lg:grid-cols-3"
              facts={[
                [
                  m.purchasesAll,
                  <>
                    {formatMoney(finance.purchases.allTime, language)}
                    <span className="block text-small font-normal text-muted-foreground">
                      {fill(m.orders, { n: num(finance.purchases.orders) })}
                    </span>
                  </>,
                  'card-purchases-all',
                ],
                [
                  fill(m.purchasesWindow, { days: String(finance.purchases.windowDays) }),
                  formatMoney(finance.purchases.lastWindow, language),
                  'card-purchases-window',
                ],
                [
                  m.profit,
                  <>
                    {formatMoney(finance.profit.total, language)}
                    {finance.profit.uncostedOrders > 0 && (
                      <span className="block text-small font-normal text-muted-foreground">
                        {fill(m.uncosted, { n: num(finance.profit.uncostedOrders) })}
                      </span>
                    )}
                  </>,
                  'card-profit',
                ],
              ]}
            />
            <p className="mt-4 text-xs text-muted-foreground">
              {m.purchasesHint} {m.profitHint}
            </p>
          </Card>
        </section>
      )}
    </>
  );
}
