import { formatLocalDate, tashkentDay, type MyClubDto } from '@lummi/contracts';
import { fill, formatCalendarDate, formatMoney } from '@lummi/i18n';
import { usePrefs } from '../lib/prefs';
import { Badge } from '../ui/Badge';
import { Card } from '../ui/Card';
import { GiftBox } from '../ui/GiftBox';
import { Skeleton } from '../ui/Skeleton';
import { useClubText, useMyClub } from './queries';

const nameOf = (t: { nameRu: string; nameUz: string }, language: string) =>
  language === 'uz' ? t.nameUz : t.nameRu;

function TierCard({ club }: { club: MyClubDto }) {
  const { language } = usePrefs();
  const c = useClubText();
  const next = club.next;
  return (
    <Card className="px-4 py-3.5" data-testid="club-tier">
      <p className="flex items-center justify-between gap-3">
        <span className="type-row font-semibold">
          {club.tier ? fill(c.tier, { name: nameOf(club.tier, language) }) : c.noTier}
        </span>
        {club.tier ? (
          <Badge tone="discount">{fill(c.cashback, { percent: String(club.tier.percent) })}</Badge>
        ) : null}
      </p>
      {next && next.remaining > 0 ? (
        <>
          {/* how far along already: the closer the next tier looks, the sooner it is taken */}
          <div aria-hidden="true" className="mt-2.5 h-1.5 overflow-hidden rounded-pill bg-block">
            <div
              className="h-full origin-left rounded-pill bg-sage-ink"
              style={{
                transform: `scaleX(${Math.max(0.04, 1 - next.remaining / Math.max(1, next.minSpend))})`,
              }}
            />
          </div>
          <p className="type-small mt-2 font-semibold text-ink" data-testid="club-next">
            {fill(c.toNext, {
              name: nameOf(next, language),
              amount: formatMoney(next.remaining, language),
              percent: String(next.percent),
            })}
          </p>
        </>
      ) : null}
      {club.downgradeOn ? (
        <p className="type-small mt-2 text-pretty text-muted" data-testid="club-downgrade">
          {fill(c.downgrade, { date: formatCalendarDate(club.downgradeOn, language) })}
        </p>
      ) : null}
    </Card>
  );
}

function BalanceCard({ club }: { club: MyClubDto }) {
  const { language } = usePrefs();
  const c = useClubText();
  const b = club.balance;
  return (
    <Card className="px-4 py-3.5" data-testid="club-balance">
      <p className="type-small text-muted">{c.balance}</p>
      <p className="mt-0.5 text-[22px] font-semibold tabular-nums" data-testid="club-usable">
        {formatMoney(b.usable, language)}
      </p>
      <p className="type-small mt-1 text-pretty text-muted">
        {fill(c.balanceHint, { percent: String(club.maxPayPercent) })}
      </p>
      {b.welcome > 0 ? (
        <p className="type-small mt-1 text-pretty text-muted">
          {fill(c.welcomeHint, {
            amount: formatMoney(b.welcome, language),
            min: formatMoney(b.welcomeMinOrder, language),
          })}
        </p>
      ) : null}
      {b.pending > 0 ? (
        <p className="type-small mt-2 font-medium text-ink" data-testid="club-pending">
          {fill(b.pendingOn ? c.pendingOn : c.pending, {
            amount: formatMoney(b.pending, language),
            date: b.pendingOn ? formatCalendarDate(b.pendingOn, language) : '',
          })}
        </p>
      ) : null}
      {b.endingSoon ? (
        <p className="type-small mt-1 font-medium text-ink" data-testid="club-ending">
          {fill(c.endingSoon, {
            amount: formatMoney(b.endingSoon.amount, language),
            date: formatCalendarDate(b.endingSoon.lastDay, language),
          })}
        </p>
      ) : null}
    </Card>
  );
}

function CertificateCard({ club }: { club: MyClubDto }) {
  const { language } = usePrefs();
  const c = useClubText();
  const cert = club.certificate;
  if (!cert) return null;
  return (
    <Card className="flex items-start gap-3 px-4 py-3.5" data-testid="club-certificate">
      <GiftBox size={44} />
      <div className="min-w-0 flex-1">
        <p className="type-row font-semibold">
          {fill(c.certificate, { amount: formatMoney(cert.amount, language) })}
        </p>
        <p className="type-small mt-0.5 text-pretty text-muted">
          {fill(c.certificateTerms, { date: formatCalendarDate(cert.lastDay, language) })}
        </p>
      </div>
    </Card>
  );
}

function History({ club }: { club: MyClubDto }) {
  const { language } = usePrefs();
  const c = useClubText();
  // an empty history says nothing: the card comes with the first movement
  if (club.history.length === 0) return null;
  return (
    <Card className="px-4 py-3.5" data-testid="club-history">
      <p className="type-row font-semibold">{c.history}</p>
      <ul className="mt-2 divide-y divide-line">
        {club.history.map((h) => {
          const known = h.reason && h.reason in c.reason;
          const why = known
            ? c.reason[h.reason as keyof typeof c.reason]
            : (h.reason ?? c.kind[h.kind]);
          return (
            <li key={h.id} className="flex items-baseline justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="type-small block text-ink">{why}</span>
                <span className="type-caption block text-muted">
                  {h.orderNumber ? `${fill(c.order, { number: String(h.orderNumber) })} · ` : ''}
                  {formatCalendarDate(formatLocalDate(tashkentDay(new Date(h.at))), language)}
                </span>
              </span>
              <span
                className={`type-small font-semibold tabular-nums ${h.delta > 0 ? 'text-gain' : 'text-alert'}`}
              >
                {h.delta > 0 ? '+' : '−'}
                {formatMoney(Math.abs(h.delta), language)}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Profile «LUMMI Club»: tier, points, certificate and history. Nothing at all while the Club is off. */
export function ClubSection() {
  const c = useClubText();
  const { data, isPending } = useMyClub();
  if (isPending) return <Skeleton className="mt-3 h-24 w-full" />;
  if (!data || !data.enabled) return null;
  return (
    <section className="mt-3 flex flex-col gap-2" aria-label={c.title} data-testid="club-section">
      <h2 className="type-label px-1 text-muted">{c.title}</h2>
      <TierCard club={data} />
      <BalanceCard club={data} />
      <CertificateCard club={data} />
      <History club={data} />
    </section>
  );
}
