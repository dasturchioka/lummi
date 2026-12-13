import type {
  CartDto,
  CartLineDto,
  CartStepUpOfferDto,
  CartSuggestionDto,
  Discount,
  DiscountChoiceDto,
  QuoteLine,
} from '@lummi/contracts';
import { CART_MAX_QTY, SET_VIAL_ML } from '@lummi/contracts/constants';
import { fill, formatMoney } from '@lummi/i18n';
import { useIsMutating } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import {
  useAddToCart,
  useApplyPromoCode,
  useCart,
  useRemoveLine,
  useStepUpLine,
  useRemovePromoCode,
  useSetQuantity,
} from '../cart/queries';
import { useChooseDiscount } from '../cart/choose';
import { promoGiftLine } from '../cart/promo-gift';
import { useStaleChoice, type Lapsed } from '../cart/stale-choice';
import { useDiscountsText } from '../discounts/queries';
import { deliveryPlace } from '../delivery/queries';
import { useSetsText } from '../sets/actions';
import { usePrefs } from '../lib/prefs';
import { OrderLine } from '../orders/OrderLine';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Figure } from '../ui/Figure';
import {
  BagIcon,
  CheckIcon,
  ChevronIcon,
  MinusIcon,
  PlusIcon,
  Spinner,
  TagIcon,
  TrashIcon,
} from '../ui/icons';
import { DiscountRow } from '../ui/DiscountRow';
import { Money } from '../ui/Money';
import { Screen } from '../ui/Screen';
import { ScreenHeader } from '../ui/ScreenHeader';
import { attribution } from '../ui/attribution';
import { Skeleton } from '../ui/Skeleton';
import { SetFragranceList } from '../ui/SetFragranceList';
import { Thumb } from '../ui/Thumb';
import { EmptyState, ErrorState } from '../ui/States';
import { choiceKey, choiceOf, DiscountChoice, lapsedOf } from './cart/DiscountChoice';
import { PromoField, type PromoNotice } from './cart/PromoField';
import { FriendGiftLine } from '../referral/FriendGiftLine';

/** What is in flight, so only the control that was tapped shows it. */
export interface CartPending {
  /** The line whose quantity is being set, or which is being removed. */
  line?: number;
  kind?: 'qty' | 'remove' | 'stepUp';
  /** The suggestion being added. */
  slug?: string;
  /** The promo code being applied or removed. */
  promo?: 'apply' | 'remove';
  /** The discount being switched to (`choiceKey`). */
  choice?: string;
}

const EASE_OUT = 'ease-[cubic-bezier(0.23,1,0.32,1)]';

/** A message whose one value is set apart, from the i18n template («Ещё {amount} до бесплатной доставки»). */
function withValue(template: string, key: string, value: ReactNode): ReactNode {
  const [before = '', after = ''] = template.split(`{${key}}`);
  return (
    <>
      {before}
      {value}
      {after}
    </>
  );
}

/**
 * The free-delivery Sage thread (DESIGN.md «The Sage Thread», mockup 04-cart): what is missing as
 * the server worked it out, the thread filled to the server's progress, and up to three 10 ml
 * bottles that would close the gap. Reached, it says delivery is free in Sage Ink, and the
 * suggestions fold away instead of vanishing.
 */
function Nudge({
  cart,
  busy,
  pendingSlug,
  onAdd,
}: {
  cart: CartDto;
  busy: boolean;
  pendingSlug?: string;
  onAdd: (s: CartSuggestionDto) => void;
}) {
  const { t, language } = usePrefs();
  const { quote, suggestions } = cart;
  // The last suggestions stay mounted while their block folds away.
  const [kept, setKept] = useState(suggestions);
  if (suggestions.length > 0 && suggestions !== kept) setKept(suggestions);
  if (quote.itemsSubtotal === 0) return null;
  const reached = quote.amountToFreeDelivery === 0;
  const cheapest = [...kept].sort((a, b) => a.price - b.price)[0];
  const open = !reached && suggestions.length > 0;
  const pct = cart.freeDeliveryProgress;
  return (
    <Card className="mb-3 p-4" data-testid="nudge" data-reached={reached}>
      <p
        className={`type-body flex items-start gap-2 text-pretty ${reached ? 'text-sage-ink' : 'text-ink'}`}
      >
        {reached ? <CheckIcon size={18} className="mt-0.5 shrink-0" /> : null}
        <span>
          {reached
            ? t.cart.nudgeDone
            : withValue(
                t.cart.nudge,
                'amount',
                <span className="font-semibold whitespace-nowrap tabular-nums">
                  {formatMoney(quote.amountToFreeDelivery, language)}
                </span>,
              )}
        </span>
      </p>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="mt-3.5 h-2 overflow-hidden rounded-full bg-block"
      >
        <div
          className={`h-full origin-left rounded-full bg-sage-ink transition-transform duration-[400ms] ${EASE_OUT}`}
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
      <div className="type-caption mt-1.5 flex justify-between gap-3 text-muted tabular-nums">
        <span>
          {formatMoney(quote.thresholdBaseAmount, language)}
          {/* the server counted the threshold after the discount: say so, or it reads as «Товары» */}
          {quote.discount && quote.thresholdBase === 'after' ? (
            <span data-testid="nudge-after-discount"> · {t.cart.afterDiscount}</span>
          ) : null}
        </span>
        <span>{formatMoney(quote.freeDeliveryThreshold, language)}</span>
      </div>
      <div
        inert={!open}
        className={`grid transition-[grid-template-rows,opacity] duration-[260ms] ${EASE_OUT}`}
        style={{ gridTemplateRows: open ? '1fr' : '0fr', opacity: open ? 1 : 0 }}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="mt-4 border-t border-line pt-3">
            {cheapest && cheapest.savesDelivery > 0 ? (
              <p
                className="type-small font-semibold text-pretty text-gain"
                data-testid="suggestion-free"
              >
                {fill(
                  kept.every((s) => s.price === cheapest.price)
                    ? t.cart.suggestFree
                    : t.cart.suggestFreeFrom,
                  {
                    price: formatMoney(cheapest.price, language),
                    amount: formatMoney(cheapest.savesDelivery, language),
                  },
                )}
              </p>
            ) : (
              <p className="type-small text-muted">{t.cart.suggest}</p>
            )}
            <ul className="mt-1 divide-y divide-line">
              {kept.map((s) => {
                const adding = pendingSlug === s.slug;
                return (
                  <li
                    key={s.slug}
                    className="flex items-center gap-3 py-2.5"
                    data-testid="suggestion"
                  >
                    <Thumb photo={s.photo} className="w-10" />
                    <div className="min-w-0 flex-1">
                      <p className="type-label text-pretty text-muted [overflow-wrap:anywhere]">
                        {attribution(t.card.basedOn, s.brand)}
                      </p>
                      <p className="type-name mt-px text-[18px] text-pretty text-ink [overflow-wrap:anywhere]">
                        {s.name}
                      </p>
                      <p className="type-small mt-0.5 text-muted">
                        {s.ml}&nbsp;{t.card.ml} ·{' '}
                        <span className="whitespace-nowrap tabular-nums">
                          {formatMoney(s.price, language)}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={fill(t.cart.addSuggestion, { name: s.name })}
                      aria-disabled={busy || undefined}
                      aria-busy={adding || undefined}
                      onClick={() => {
                        if (!busy) onAdd(s);
                      }}
                      className={`relative grid size-8 shrink-0 place-items-center rounded-btn bg-btn text-btn-ink transition-[transform,opacity] duration-150 ${EASE_OUT} after:absolute after:-inset-1.5 after:content-[''] hover:opacity-90 active:scale-[0.94]`}
                    >
                      {adding ? <Spinner size={16} /> : <PlusIcon size={18} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </Card>
  );
}

/**
 * «Возьмите объём больше» (TZ §2.9) under a bottle line: the next larger volume, how many so'm more
 * the line then costs and, when it alone lifts the cart to the threshold, that delivery turns free.
 * Every number is the server's (`stepUpOffers`); a tap swaps the line. A quiet outlined control
 * like the card's step-up row, the so'm in Sage Ink.
 */
function StepUpOffer({
  offer,
  busy,
  pending,
  onTake,
}: {
  offer: CartStepUpOfferDto;
  busy: boolean;
  pending: boolean;
  onTake: () => void;
}) {
  const { t, language } = usePrefs();
  const ml = String(offer.toMl);
  const text = fill(t.cart.stepUp, { ml, amount: formatMoney(offer.extra, language) });
  // «3×» for a whole multiple of what is in the cart, else what is added
  const gain =
    offer.toMl % offer.fromMl === 0
      ? `${offer.toMl / offer.fromMl}×`
      : `+${offer.toMl - offer.fromMl}\u00a0${t.card.ml}`;
  return (
    <button
      type="button"
      data-testid="cart-step-up"
      aria-label={`${text}${offer.freeDelivery ? `, ${t.cart.stepUpFree}` : ''}: ${fill(t.cart.stepUpAction, { ml })}`}
      aria-disabled={busy || undefined}
      aria-busy={pending || undefined}
      onClick={() => {
        if (!busy) onTake();
      }}
      className={`mx-3 mb-3 flex min-h-14 w-[calc(100%-1.5rem)] items-center gap-3 rounded-btn bg-sage-wash px-3 py-2 text-left transition-[filter,scale] duration-150 ${EASE_OUT} hover:brightness-[0.97] active:scale-[0.99] active:duration-0`}
    >
      <span
        aria-hidden="true"
        className={`grid size-11 shrink-0 place-items-center rounded-pill bg-card font-bold whitespace-nowrap text-sage-ink tabular-nums ${gain.startsWith('+') ? 'text-[11px]' : 'text-[15px]'}`}
      >
        {gain}
      </span>
      <span className="min-w-0 flex-1">
        <span className="type-row block font-semibold text-ink tabular-nums">{text}</span>
        {offer.freeDelivery ? (
          <span className="type-small block font-semibold text-gain">{t.cart.stepUpFree}</span>
        ) : null}
      </span>
      {pending ? <Spinner size={16} /> : <ChevronIcon size={16} className="shrink-0 text-ink" />}
    </button>
  );
}

/** One half of the stepper: a 36 x 32 face with a 44 px tall touch area, washed while pressed. */
function StepButton({
  label,
  limit,
  busy,
  onPress,
  children,
}: {
  label: string;
  /** At the end of its range: drawn faint and not pressable. */
  limit: boolean;
  /** Something is in flight: looks the same, ignores the tap. */
  busy: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={limit}
      aria-disabled={busy || undefined}
      onClick={() => {
        if (!busy) onPress();
      }}
      className={`relative m-px grid h-8 w-9 place-items-center rounded-[9px] text-ink transition-[color,background-color] duration-150 after:absolute after:-inset-y-[6px] after:inset-x-0 after:content-[''] enabled:active:bg-field disabled:cursor-default disabled:text-faint [&>svg]:transition-transform [&>svg]:duration-150 enabled:active:[&>svg]:scale-90`}
    >
      {children}
    </button>
  );
}

/**
 * The quantity stepper: a 34 px hairline-outlined control (DESIGN.md). The number rolls in from the
 * side it came from once the server has set it, and dims while the change is in flight.
 */
function Stepper({
  line,
  busy,
  pending,
  onQty,
}: {
  line: CartLineDto;
  busy: boolean;
  pending: boolean;
  onQty: (qty: number) => void;
}) {
  const { t } = usePrefs();
  const [shown, setShown] = useState({ qty: line.qty, dir: 0 });
  if (shown.qty !== line.qty) setShown({ qty: line.qty, dir: line.qty > shown.qty ? 1 : -1 });
  const roll =
    shown.dir > 0
      ? 'animate-[count-up_0.22s_cubic-bezier(0.23,1,0.32,1)]'
      : shown.dir < 0
        ? 'animate-[count-down_0.22s_cubic-bezier(0.23,1,0.32,1)]'
        : '';
  return (
    <div
      role="group"
      aria-label={t.cart.qty}
      className="inset-line flex h-[34px] shrink-0 items-center rounded-btn"
    >
      <StepButton
        label={t.cart.decrease}
        limit={line.qty <= 1}
        busy={busy}
        onPress={() => onQty(line.qty - 1)}
      >
        <MinusIcon size={16} />
      </StepButton>
      <span
        className="type-row grid h-full min-w-7 place-items-center overflow-hidden font-semibold"
        aria-live="polite"
      >
        <span
          key={shown.qty}
          data-testid="qty"
          className={`tabular-nums transition-opacity duration-150 ${pending ? 'opacity-40' : ''} ${roll}`}
        >
          {line.qty}
        </span>
      </span>
      <StepButton
        label={t.cart.increase}
        limit={line.qty >= Math.min(line.available, CART_MAX_QTY)}
        busy={busy}
        onPress={() => onQty(line.qty + 1)}
      >
        <PlusIcon size={16} />
      </StepButton>
    </div>
  );
}

/**
 * A cart line (DESIGN.md compact row, mockup 04-cart): the thumbnail, the italic name and the
 * volume, the price on the right, then the stepper (or «Нет в наличии» in its place) and the bin.
 * A capped line says «Осталось N» beside the stepper whose «+» it explains.
 */
function Line({
  line,
  priced,
  deal,
  busy,
  pending,
  onQty,
  onRemove,
}: {
  line: CartLineDto;
  priced: QuoteLine | undefined;
  /** The upgrade right the quote applied to one bottle of this line (#38). */
  deal?: UpgradeRightDiscount;
  busy: boolean;
  pending?: 'qty' | 'remove' | 'stepUp';
  onQty: (qty: number) => void;
  onRemove: () => void;
}) {
  const { t, language } = usePrefs();
  const s = useSetsText();
  const d = useDiscountsText();
  const router = useRouter();
  const out = line.soldOut;
  return (
    <div
      className={`flex gap-3 p-3 transition-opacity duration-200 ${pending === 'remove' ? 'opacity-40' : ''}`}
      data-testid="cart-line"
      data-sold-out={out}
    >
      <div className={out ? 'opacity-50' : undefined}>
        <Thumb
          photo={line.photo}
          className="w-16"
          set={line.kind === 'volume' ? undefined : line.kind}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            {line.kind === 'volume' ? (
              <>
                <p className="type-label text-pretty text-muted [overflow-wrap:anywhere]">
                  {attribution(t.card.basedOn, line.brand)}
                </p>
                <p
                  className={`type-name mt-px text-[18px] text-pretty [overflow-wrap:anywhere] ${out ? 'text-muted' : 'text-ink'}`}
                >
                  {line.name}
                </p>
                <p className="type-small mt-1 text-muted">
                  {line.ml}&nbsp;{t.card.ml}
                </p>
                {deal ? (
                  <p
                    className="type-caption mt-1 font-medium text-pretty text-sage-ink"
                    data-testid="line-deal"
                  >
                    {fill(d.lineDeal[deal.source], { percent: String(deal.percent) })}
                  </p>
                ) : null}
              </>
            ) : (
              <>
                <p className="type-label text-pretty text-muted">{t.home.discoveryLabel}</p>
                <p
                  className={`type-name mt-px text-[18px] text-pretty [overflow-wrap:anywhere] ${out ? 'text-muted' : 'text-ink'}`}
                  data-testid="set-name"
                >
                  {(line.setName ?? { ru: s.lineBuilder, uz: s.lineBuilder })[language]}
                </p>
              </>
            )}
          </div>
          {priced && !out ? (
            <p className="flex shrink-0 flex-col items-end pt-px">
              <Money
                amount={priced.unitPrice}
                className={priced.markedDown ? 'text-sage-ink' : 'text-ink'}
              />
              {priced.markedDown ? (
                <s className="mt-0.5 text-muted">
                  <Money amount={priced.regularUnitPrice} size="small" />
                </s>
              ) : null}
            </p>
          ) : null}
        </div>
        {/* the five under the name and price, over the column's full width */}
        {line.kind === 'volume' ? null : <SetFragranceList items={line.fragrances} muted={out} />}
        {line.kind === 'builder_set' && out && line.short.length > 0 ? (
          <div className="mt-2 flex flex-col gap-1" data-testid="set-short">
            {line.short.some((f) => !f.inCart) ? (
              <p className="type-caption text-pretty text-muted [overflow-wrap:anywhere]">
                {fill(s.unavailableShort, {
                  ml: String(line.ml),
                  names: line.short
                    .filter((f) => !f.inCart)
                    .map((f) => f.name)
                    .join(', '),
                })}
              </p>
            ) : null}
            {line.short
              .filter((f) => f.inCart)
              .map((f) => (
                <p
                  key={f.slug}
                  className="type-caption text-pretty text-muted [overflow-wrap:anywhere]"
                >
                  {fill(s.inCartAbove, { name: f.name, ml: String(line.ml) })}
                </p>
              ))}
            <button
              type="button"
              data-testid="edit-builder"
              onClick={() =>
                void router.navigate(
                  line.key
                    ? {
                        to: '/sets/$key',
                        params: { key: line.key },
                        search: { pick: line.fragrances.map((f) => f.slug).join(',') },
                      }
                    : {
                        to: '/sets/builder',
                        search: { pick: line.fragrances.map((f) => f.slug).join(',') },
                      },
                )
              }
              className="type-caption self-start font-medium text-ink underline underline-offset-4"
            >
              {s.editBuilder}
            </button>
          </div>
        ) : null}
        <div className="mt-auto flex items-center gap-2.5 pt-3">
          {out ? (
            <span className="type-caption inline-flex h-7 items-center rounded-pill bg-field px-2.5 font-medium text-muted">
              {t.cart.soldOut}
            </span>
          ) : (
            <Stepper line={line} busy={busy} pending={pending === 'qty'} onQty={onQty} />
          )}
          {line.limited && !out ? (
            <span className="type-caption min-w-0 text-ink" data-testid="only-left">
              {fill(t.cart.onlyLeft, { n: String(line.available) })}
            </span>
          ) : null}
          <button
            type="button"
            aria-label={t.cart.remove}
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) onRemove();
            }}
            className={`relative -mr-1.5 ml-auto grid size-9 shrink-0 place-items-center rounded-btn text-muted transition-[color,background-color,transform] duration-150 ${EASE_OUT} after:absolute after:-inset-1 after:content-[''] hover:text-ink active:scale-[0.94] active:bg-field active:text-ink`}
          >
            <TrashIcon size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}

interface Row {
  line: CartLineDto;
  priced: QuoteLine | undefined;
  leaving: boolean;
}

type UpgradeRightDiscount = Extract<Discount, { type: 'upgrade_right' }>;

/** The upgrade right the quote applied to this line (its `lineKey`), if any. */
const dealOn = (cart: CartDto, line: CartLineDto): UpgradeRightDiscount | undefined => {
  const d = cart.quote.discount;
  return d?.type === 'upgrade_right' && d.lineKey === String(line.id) ? d : undefined;
};

const priceOf = (cart: CartDto, line: CartLineDto) =>
  cart.quote.lines.find((l) => l.key === String(line.id));

/**
 * The cart's lines plus, for a moment, the ones the server just dropped, each at its old place,
 * so a removed line folds away instead of vanishing and the totals below never jump.
 */
function useRows(cart: CartDto): Row[] {
  const [state, setState] = useState({
    cart,
    leaving: [] as { row: Row; after: number | null }[],
  });
  if (state.cart !== cart) {
    let after: number | null = null;
    const gone: { row: Row; after: number | null }[] = [];
    for (const line of state.cart.lines) {
      if (cart.lines.some((l) => l.id === line.id)) after = line.id;
      else gone.push({ row: { line, priced: priceOf(state.cart, line), leaving: true }, after });
    }
    setState({ cart, leaving: gone.length ? [...state.leaving, ...gone] : state.leaving });
  }
  useEffect(() => {
    if (state.leaving.length === 0) return;
    const id = setTimeout(() => setState((s) => ({ ...s, leaving: [] })), 260);
    return () => clearTimeout(id);
  }, [state.leaving]);

  const ghostsAfter = (id: number | null) =>
    state.leaving.filter((g) => g.after === id).map((g) => g.row);
  const rows: Row[] = [...ghostsAfter(null)];
  for (const line of cart.lines) {
    rows.push({ line, priced: priceOf(cart, line), leaving: false });
    rows.push(...ghostsAfter(line.id));
  }
  return rows;
}

/**
 * The dark totals block (approved variant 2): the server's numbers, a hairline, «Итого», then
 * «Оформить заказ» inside it. Labels sit at 75 % Milk, the values at full Milk; the discount and a
 * free delivery are Dark Sage Ink. When nothing in the cart can be bought, the button says why.
 */
function Totals({ cart, onCheckout }: { cart: CartDto; onCheckout: () => void }) {
  const { t, language } = usePrefs();
  const { quote } = cart;
  const row = 'flex items-baseline justify-between gap-4';
  const canBuy = quote.itemsSubtotal > 0;
  // what this cart's discount saves in all: the total without it less the total with it
  const saved = Math.max(0, quote.withoutDiscount.total - quote.total);
  return (
    <section
      aria-label={t.cart.total}
      data-testid="totals"
      className="rounded-card bg-totals p-4 text-totals-ink"
    >
      <dl className="type-body flex flex-col gap-2.5">
        <div className={row}>
          <dt className="min-w-0 text-totals-ink/75">{t.cart.items}</dt>
          <dd className="type-price">
            <Figure amount={quote.itemsSubtotal} />
          </dd>
        </div>
        {quote.discount ? <DiscountRow discount={quote.discount} testId="discount-row" /> : null}
        <div className={row}>
          <dt className="min-w-0 text-pretty text-totals-ink/75">
            {cart.deliveryCity
              ? fill(t.cart.delivery, {
                  city: deliveryPlace(cart.deliveryCity.region, cart.deliveryCity.city, language),
                })
              : t.cart.deliveryNoCity}
          </dt>
          <dd className="type-price">
            {quote.deliveryFee === 0 && canBuy ? (
              <span className="text-totals-accent">{t.cart.deliveryFree}</span>
            ) : (
              <Figure amount={quote.deliveryFee} />
            )}
          </dd>
        </div>
      </dl>
      <div className="mt-3.5 flex items-baseline justify-between gap-4 border-t border-totals-ink/20 pt-3.5">
        <span className="type-total">{t.cart.total}</span>
        <span className="flex items-baseline gap-2.5">
          {saved > 0 ? (
            // the price without the discount, struck: the anchor the saving is read against
            <s className="type-price text-totals-ink/55 decoration-totals-ink/55">
              <span className="sr-only">{t.cart.was}: </span>
              <Figure amount={quote.withoutDiscount.total} />
            </s>
          ) : null}
          <span className="type-total">
            <Figure amount={quote.total} />
          </span>
        </span>
      </div>
      {saved > 0 ? (
        <p
          className="type-price mt-2 flex items-center justify-end gap-1.5 text-totals-accent"
          data-testid="you-save"
        >
          <TagIcon size={16} className="shrink-0" />
          {fill(t.cart.youSave, { amount: formatMoney(saved, language) })}
        </p>
      ) : null}
      <Button
        block
        disabled={!canBuy}
        onClick={onCheckout}
        className="mt-4 !bg-totals-ink !text-totals disabled:!bg-totals-ink/15 disabled:!text-totals-ink/70"
      >
        {canBuy ? t.cart.checkout : t.cart.nothingToBuy}
      </Button>
    </section>
  );
}

function ScreenHeaderTitle() {
  const { t } = usePrefs();
  return <ScreenHeader title={t.cart.title} />;
}

/** The cart's own shape while it loads: the thread card, two lines, the totals block. */
function Loading() {
  const line = (
    <div className="flex gap-3 p-3">
      <Skeleton className="aspect-[3/4] w-16" rounded="thumb" />
      <div className="flex flex-1 flex-col gap-2 pt-1">
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-3 w-12" />
        <Skeleton className="mt-auto h-[34px] w-[104px]" />
      </div>
    </div>
  );
  return (
    <Screen footer={<Skeleton className="h-[204px] w-full" rounded="card" />}>
      <ScreenHeaderTitle />
      <div className="flex flex-col gap-3" aria-busy="true">
        <Skeleton className="h-[92px] w-full" rounded="card" />
        <Card className="divide-y divide-line overflow-hidden">
          {line}
          {line}
        </Card>
      </div>
    </Screen>
  );
}

/** What the cart screen shows for one server cart; the dev fixtures render it too. */
export function CartView({
  cart: data,
  busy = false,
  pending = {},
  onAdd = () => undefined,
  onQty = () => undefined,
  onRemove = () => undefined,
  onStepUp = () => undefined,
  onCheckout = () => undefined,
  promoNotice = null,
  onApplyPromo = () => undefined,
  onRemovePromo = () => undefined,
  onChoose = () => undefined,
  lapsed = data.quote.staleChoice ? { what: data.lapsedDiscount } : null,
  note = null,
}: {
  cart: CartDto;
  busy?: boolean;
  pending?: CartPending;
  onAdd?: (s: CartSuggestionDto) => void;
  onQty?: (lineId: number, qty: number) => void;
  onRemove?: (lineId: number) => void;
  onStepUp?: (lineId: number) => void;
  onCheckout?: () => void;
  promoNotice?: PromoNotice;
  onApplyPromo?: (code: string) => void;
  onRemovePromo?: () => void;
  onChoose?: (choice: DiscountChoiceDto) => void;
  /**
   * The chosen discount lapsed (the server says so once, the screen keeps saying it) or a tap was
   * refused (#39).
   */
  lapsed?: Lapsed | null;
  /** A quiet line under the discount switch (the friend's gift, ADR 0053). */
  note?: ReactNode;
}) {
  const rows = useRows(data);
  const s = useSetsText();
  return (
    <Screen footer={<Totals cart={data} onCheckout={onCheckout} />}>
      <ScreenHeaderTitle />
      <Nudge cart={data} busy={busy} pendingSlug={pending.slug} onAdd={onAdd} />
      <Card as="ul" className="divide-y divide-line overflow-hidden" data-testid="cart-lines">
        {rows.map(({ line, priced, leaving }) =>
          leaving ? (
            <li
              key={line.id}
              aria-hidden="true"
              inert
              className="grid animate-[fold_0.24s_cubic-bezier(0.23,1,0.32,1)_forwards]"
            >
              <div className="min-h-0 overflow-hidden">
                <Line line={line} priced={priced} busy onQty={noop} onRemove={noop} />
              </div>
            </li>
          ) : (
            <li key={line.id}>
              <Line
                line={line}
                priced={priced}
                deal={dealOn(data, line)}
                busy={busy}
                pending={pending.line === line.id ? pending.kind : undefined}
                onQty={(qty) => onQty(line.id, qty)}
                onRemove={() => onRemove(line.id)}
              />
              {data.stepUpOffers
                .filter((o) => o.lineId === line.id)
                .map((o) => (
                  <StepUpOffer
                    key={o.lineId}
                    offer={o}
                    busy={busy}
                    pending={pending.line === line.id && pending.kind === 'stepUp'}
                    onTake={() => onStepUp(line.id)}
                  />
                ))}
            </li>
          ),
        )}
        {/* a gift code's free item (ADR 0039): not a cart line, so no stepper and no removal */}
        {data.promoGift ? (
          <OrderLine line={promoGiftLine(data.promoGift, s.discovery[SET_VIAL_ML].line)} />
        ) : null}
      </Card>
      <PromoField
        stored={data.promoCode}
        quote={data.quote}
        busy={busy}
        pending={pending.promo}
        notice={promoNotice}
        onApply={onApplyPromo}
        onRemove={onRemovePromo}
      />
      <DiscountChoice
        cart={data}
        lapsed={lapsed}
        busy={busy}
        pending={pending.choice}
        onChoose={onChoose}
      />
      {note}
    </Screen>
  );
}

const noop = () => undefined;

/** The cart tab: everything shown comes from the server cart and its Quote. */
export function Cart() {
  const { t } = usePrefs();
  const router = useRouter();
  const cart = useCart({ fresh: true });
  const add = useAddToCart();
  const setQty = useSetQuantity();
  const remove = useRemoveLine();
  const stepUp = useStepUpLine();
  const applyPromo = useApplyPromoCode();
  const removePromo = useRemovePromoCode();
  const choose = useChooseDiscount();
  const busy = useIsMutating() > 0;
  // The server reports a stale choice once, in whichever cart answer came first (and then picks by
  // itself): the notice stays until the shopper picks a discount themselves or types a code. A tap
  // the server refused (taken meanwhile) says the same.
  const { lapsed, report: reportLapsed, clear: clearLapsed } = useStaleChoice();

  if (cart.isError && !cart.data)
    return (
      <Screen>
        <ScreenHeaderTitle />
        <ErrorState fill retrying={cart.isFetching} onRetry={() => void cart.refetch()} />
      </Screen>
    );
  if (!cart.data) return <Loading />;

  const data = cart.data;
  if (data.lines.length === 0)
    return (
      <Screen>
        <ScreenHeaderTitle />
        <EmptyState
          fill
          icon={<BagIcon size={28} />}
          title={t.cart.emptyTitle}
          text={t.cart.emptyText}
          action={
            <Button block onClick={() => void router.navigate({ to: '/catalog' })}>
              {t.cart.toCatalog}
            </Button>
          }
        />
      </Screen>
    );

  const pending: CartPending = setQty.isPending
    ? { line: setQty.variables?.lineId, kind: 'qty' }
    : remove.isPending
      ? { line: remove.variables, kind: 'remove' }
      : stepUp.isPending
        ? { line: stepUp.variables, kind: 'stepUp' }
        : add.isPending
          ? { slug: add.variables?.slug }
          : applyPromo.isPending
            ? { promo: 'apply' }
            : removePromo.isPending
              ? { promo: 'remove' }
              : choose.isPending && choose.variables
                ? { choice: choiceKey(choose.variables) }
                : {};
  const sent = applyPromo.variables ?? '';
  const promoNotice: PromoNotice = applyPromo.isError
    ? { kind: 'failed', code: sent }
    : applyPromo.data && 'tooManyFor' in applyPromo.data
      ? { kind: 'tooMany', code: sent, seconds: applyPromo.data.tooManyFor }
      : null;

  return (
    <CartView
      cart={data}
      busy={busy}
      pending={pending}
      onAdd={(s) => add.mutate({ slug: s.slug, ml: s.ml })}
      onQty={(lineId, qty) => setQty.mutate({ lineId, qty })}
      onRemove={(lineId) => remove.mutate(lineId)}
      onStepUp={(lineId) => stepUp.mutate(lineId)}
      onCheckout={() => void router.navigate({ to: '/checkout' })}
      promoNotice={promoNotice}
      onApplyPromo={(code) => {
        clearLapsed();
        applyPromo.mutate(code);
      }}
      onRemovePromo={() => removePromo.mutate()}
      lapsed={lapsed}
      note={<FriendGiftLine className="mt-2 px-1" />}
      onChoose={(choice) => {
        clearLapsed();
        const tapped = data.discountOptions.find(
          (o) => choiceKey(choiceOf(o.discount)) === choiceKey(choice),
        );
        choose.mutate(choice, {
          onSuccess: ({ refused }) => {
            if (refused) reportLapsed(lapsedOf(tapped?.discount ?? null));
          },
        });
      }}
    />
  );
}
