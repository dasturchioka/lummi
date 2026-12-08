import { fill, formatMoney } from '@lummi/i18n';
import { useEffect, useRef, useState } from 'react';
import { usePrefs } from '../lib/prefs';
import { shareReferral } from '../lib/share';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { GiftIcon } from '../ui/icons';
import { Skeleton } from '../ui/Skeleton';
import { FriendGiftLine } from './FriendGiftLine';
import { useMyReferral, useReferralText } from './queries';

/**
 * Profile «Подарите другу» (ADR 0053, TZ Etap 2 §2.5): the personal link behind one button, what a
 * friend and the inviter get, and the counts. The button is called «Подарить другу …», never
 * «Заработать». Nothing at all while the program is off. The share picture is drawn once the card
 * shows (lazy), so the tap itself stays synchronous for the platform's share sheet.
 */
export function ReferralSection() {
  const { language } = usePrefs();
  const r = useReferralText();
  const { data, isPending } = useMyReferral();
  const [note, setNote] = useState<string | null>(null);
  const image = useRef<File | null>(null);
  const enabled = data?.enabled ?? false;
  const giftAmount = data?.giftAmount ?? 0;

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const text = {
      title: r.card.title,
      amount: fill(r.card.amount, { amount: formatMoney(giftAmount, language) }),
      sub: r.card.sub,
    };
    void import('./shareCard')
      .then((m) => m.drawShareCard(text))
      .then((blob) => {
        if (live && blob) image.current = new File([blob], 'lummi-gift.png', { type: 'image/png' });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled, giftAmount, language, r]);

  if (isPending) return <Skeleton className="mt-3 h-24 w-full" />;
  if (!data || !data.enabled) return null;

  const amount = formatMoney(data.giftAmount, language);
  const share = async () => {
    const result = await shareReferral(data.link, fill(r.shareText, { amount }), image.current);
    setNote(result === 'copied' ? r.copied : null);
  };

  return (
    <section
      className="mt-3 flex flex-col gap-2"
      aria-label={r.title}
      data-testid="referral-section"
    >
      <h2 className="type-label px-1 text-muted">{r.title}</h2>
      <Card className="flex flex-col gap-3 px-4 py-3.5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 shrink-0 text-sage-ink">
            <GiftIcon size={20} />
          </span>
          <p className="type-small min-w-0 flex-1 text-pretty text-muted">
            {fill(r.lead, {
              amount,
              min: formatMoney(data.giftMinOrder, language),
              points: formatMoney(data.rewardPoints, language),
            })}
          </p>
        </div>
        <Button block onClick={() => void share()} data-testid="referral-share">
          {fill(r.button, { amount })}
        </Button>
        {note ? (
          <p
            role="status"
            className="type-small text-center text-sage-ink"
            data-testid="referral-note"
          >
            {note}
          </p>
        ) : null}
        <dl className="grid grid-cols-3 gap-2 text-center" data-testid="referral-counts">
          {(
            [
              ['opened', data.invited],
              ['ordered', data.pending + data.rewarded],
              ['rewarded', data.rewarded],
            ] as const
          ).map(([key, n]) => (
            <div key={key} className="rounded-thumb bg-field px-2 py-2">
              <dd className="type-row font-semibold tabular-nums">{n}</dd>
              <dt className="type-caption text-muted">{r[key]}</dt>
            </div>
          ))}
        </dl>
        <p className="type-small text-pretty text-muted" data-testid="referral-delay">
          {fill(r.note, {
            points: formatMoney(data.rewardPoints, language),
            days: String(data.rewardDelayDays),
          })}
        </p>
      </Card>
      <FriendGiftLine className="px-1" />
    </section>
  );
}
