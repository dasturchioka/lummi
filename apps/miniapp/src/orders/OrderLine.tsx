import type { OrderLineDto } from '@lummi/contracts';
import { fill } from '@lummi/i18n';
import { usePrefs } from '../lib/prefs';
import { attribution } from '../ui/attribution';
import { GiftIcon } from '../ui/icons';
import { Money } from '../ui/Money';
import { SetFragranceList } from '../ui/SetFragranceList';
import { Thumb } from '../ui/Thumb';
import { useOrdersText } from './queries';

/**
 * What a line row shows: an order line as bought, the buy-now item priced by its quote, a gift
 * code's free item (`promoGift`, ADR 0039) or a first order's gift sample (`giftSample`, ADR 0042).
 */
export type OrderLineView = Pick<
  OrderLineDto,
  'kind' | 'brand' | 'name' | 'setComposition' | 'photo' | 'ml' | 'qty' | 'lineTotal' | 'markedDown'
> & { promoGift?: boolean; giftSample?: boolean };

/**
 * A line as bought (DESIGN.md compact row): thumbnail, «по мотивам» and the italic name over the
 * full width, then a receipt row: volume × qty, and the line total at its end. With no stepper on
 * an order, the price waits on that row instead of squeezing the attribution beside it; a marked-down
 * line's total is Sage Ink. The «Купить сейчас» checkout shows its one item through it too.
 */
export function OrderLine({ line }: { line: OrderLineView }) {
  const { t, language } = usePrefs();
  const o = useOrdersText();
  return (
    <li
      className={`flex gap-3 p-3 ${line.promoGift ? 'bg-sage/10' : ''}`}
      data-testid={line.promoGift ? 'promo-gift-line' : 'order-line'}
    >
      {/* top-aligned: a set's five names make the row taller than its thumbnail */}
      <Thumb
        photo={line.photo}
        className={`self-start ${line.promoGift ? 'w-20' : 'w-12'}`}
        set={line.kind === 'volume' ? undefined : line.kind}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        {line.brand ? (
          <p className="type-label text-pretty text-muted [overflow-wrap:anywhere]">
            {attribution(t.card.basedOn, line.brand)}
          </p>
        ) : line.kind !== 'volume' ? (
          // a set is labelled as the brand names a set: «НАБОР» over its name
          <p className="type-label text-muted">{t.home.discoveryLabel}</p>
        ) : null}
        <p className="type-name mt-px text-[18px] text-pretty text-ink [overflow-wrap:anywhere]">
          {line.name[language]}
        </p>
        {line.setComposition ? (
          line.promoGift ? (
            <GiftSetNames items={line.setComposition} />
          ) : (
            <SetFragranceList items={line.setComposition} />
          )
        ) : null}
        {line.promoGift || line.giftSample ? (
          <p className="type-caption mt-2.5 inline-flex w-fit items-center gap-1.5 rounded-full bg-sage/20 py-1 pr-2.5 pl-2 font-semibold text-sage-ink">
            <GiftIcon size={14} />
            {line.promoGift ? t.cart.promoGift : t.cart.giftSample}
          </p>
        ) : null}
        <div
          className={`mt-auto flex items-baseline justify-between gap-3 ${line.promoGift ? 'pt-3' : 'pt-1'}`}
        >
          <p className="type-small min-w-0 text-muted">
            {line.kind !== 'volume'
              ? `${
                  line.setComposition?.length
                    ? fill(o.orders.setOfN, {
                        n: String(line.setComposition.length),
                        ml: String(line.ml),
                      })
                    : o.orders.setOf
                } · ${fill(o.orders.units, { qty: String(line.qty) })}`
              : fill(o.orders.qty, { ml: String(line.ml), qty: String(line.qty) })}
          </p>
          <Money
            amount={line.lineTotal}
            className={`shrink-0 ${line.markedDown || line.promoGift || line.giftSample ? 'text-sage-ink' : ''}`}
          />
        </div>
      </div>
    </li>
  );
}

/**
 * A gift set's five names as soft chips under one «по мотивам <brand>» line (the brand rule holds:
 * the original is named once, for all five). Different brands fall back to the plain list.
 */
function GiftSetNames({ items }: { items: { name: string; brand: string }[] }) {
  const { t } = usePrefs();
  const brand = items[0]?.brand;
  if (!brand || items.some((f) => f.brand !== brand)) return <SetFragranceList items={items} />;
  return (
    <div className="mt-1.5" data-testid="set-fragrances">
      <ul className="type-small flex flex-wrap gap-1.5 text-ink">
        {items.map((f, i) => (
          <li key={i} className="rounded-full bg-card px-2.5 py-0.5 [overflow-wrap:anywhere]">
            {f.name}
          </li>
        ))}
      </ul>
      <p className="type-caption mt-1.5 text-muted">{attribution(t.card.basedOn, brand)}</p>
    </div>
  );
}
