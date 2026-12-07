import { promoGiftOf, type Discount } from '@lummi/contracts';
import { Fragment, type ReactNode } from 'react';
import { usePrefs } from '../lib/prefs';
import { Figure } from './Figure';
import { TagIcon } from './icons';

type T = ReturnType<typeof usePrefs>['t'];

/**
 * A promo code that wraps only at its joints («BLOGER_MALIKA_|NOVOGODNIY_|…»), never mid-word
 * unless one part alone is wider than the line. The break points are `<wbr>`, not characters, so
 * a copied code pastes back as it was.
 */
export function CodeText({ code }: { code: string }) {
  return code.split(/(?<=[_-])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 ? <wbr /> : null}
      {part}
    </Fragment>
  ));
}

/** Where the one discount comes from: «Промокод BLOGER10», «Купон на день рождения», a set's right. */
function source(d: Discount, t: T): ReactNode {
  if (d.type === 'promo_code') {
    const [before = '', after = ''] = t.cart.sourcePromo.split('{code}');
    return (
      <>
        {before}
        <CodeText code={d.code} />
        {after}
      </>
    );
  }
  if (d.type === 'birthday_coupon') return t.cart.sourceBirthday;
  if (d.type === 'certificate') return t.cart.sourceCertificate;
  if (d.type === 'points') return t.cart.sourcePoints;
  return d.source === 'set' ? t.cart.sourceSet : t.cart.sourceSingle;
}

/**
 * The one discount in a dark totals block (the cart's, checkout's and an order's), between the
 * items and the delivery it never touches: «Скидка» and its amount on one line in Dark Sage Ink,
 * its source on the line under them across the whole width, so a 32-character code never
 * squeezes beside a seven-digit amount. A `<dl>` row: one term, the amount, the source.
 * `was` (its screen-reader word, «Было») draws a discount the shopper had and lost: Milk at 60 %,
 * its amount struck, as the old total is struck on the 409 sheet.
 */
export function DiscountRow({
  discount,
  testId,
  was,
}: {
  discount: Discount;
  testId?: string;
  was?: string;
}) {
  const { t } = usePrefs();
  // a gift code takes nothing off: its row names the gift and costs 0 (ADR 0039)
  const gift = promoGiftOf(discount) !== null;
  return (
    <div
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 ${was ? 'text-totals-ink/60' : 'text-totals-accent'}`}
      data-testid={testId}
    >
      <dt className="flex min-w-0 items-center gap-1.5">
        {gift || was ? null : <TagIcon size={16} className="shrink-0" />}
        {gift ? t.cart.promoGift : t.cart.discount}
      </dt>
      <dd className="type-price">
        {was ? (
          <s className="font-medium decoration-totals-ink/60">
            <span className="sr-only">{was}: </span>
            <Figure amount={discount.amount} minus={!gift} />
          </s>
        ) : (
          <Figure amount={discount.amount} minus={!gift} />
        )}
      </dd>
      <dd className="type-caption col-span-2 [overflow-wrap:anywhere] opacity-80">
        {source(discount, t)}
      </dd>
    </div>
  );
}
