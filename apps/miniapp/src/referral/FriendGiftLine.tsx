import { fill, formatCalendarDate, formatMoney } from '@lummi/i18n';
import { usePrefs } from '../lib/prefs';
import { useMyReferral, useReferralText } from './queries';

/**
 * «Подарок от друга: … до …»: a quiet line for a friend who opened an invitation and has not ordered
 * yet. Nothing while the program is off or when there is no gift to use (ADR 0053).
 */
export function FriendGiftLine({ className = '' }: { className?: string }) {
  const { language } = usePrefs();
  const r = useReferralText();
  const { data } = useMyReferral();
  const gift = data?.enabled ? data.friendGift : null;
  if (!gift) return null;
  return (
    <p className={`type-small text-pretty text-sage-ink ${className}`} data-testid="friend-gift">
      {fill(r.friendGift, {
        amount: formatMoney(gift.amount, language),
        min: formatMoney(gift.minOrder, language),
        date: formatCalendarDate(gift.lastDay, language),
      })}
    </p>
  );
}
