import type { CartDto, FragranceListItem, PickerResultDto } from '@lummi/contracts';
import { PICKER_TEXT_MAX } from '@lummi/contracts';
import { FIVE_ML_SET_KEY, setRoute } from '@lummi/contracts/constants';
import { fill, formatMoney } from '@lummi/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { addNote, lineQty } from '../cart/add-note';
import { CART_KEY, useAddToCart } from '../cart/queries';
import { usePrefs } from '../lib/prefs';
import { botHomeLink, sharePrepared, shareReferral } from '../lib/share';
import { hapticSuccess } from '../lib/telegram';
import { useMyReferral } from '../referral/queries';
import { Button } from '../ui/Button';
import { TextField } from '../ui/Field';
import { CheckIcon, ShareIcon } from '../ui/icons';
import { NameLockup } from '../ui/NameLockup';
import { armShopNote, showShopNote } from '../ui/ShopNoteHost';
import { Thumb } from '../ui/Thumb';
import { attribution } from '../ui/attribution';
import { useOrders } from '../orders/queries';
import { useDiscoverySets } from '../sets/queries';
import { usePickerRequests, usePickerText, type PickerFailure } from './queries';
import { prepareShare } from './share-upload';
import { useDisclaimer } from '../content/disclaimer';

type Kind = 'fresher' | 'cheaper' | 'more';

/** The cheapest volume that can be bought now, by the price to pay (a tie goes to the smaller). */
export function cheapestVolume(
  item: FragranceListItem,
): FragranceListItem['volumes'][number] | null {
  const open = item.volumes.filter((v) => v.available > 0);
  if (open.length === 0) return null;
  return open.reduce((a, b) => (b.effectivePrice < a.effectivePrice ? b : a));
}

/** «В корзину»: the cheapest available volume through the cart's own add, with its usual notes. */
function AddPick({ item }: { item: FragranceListItem }) {
  const { t } = usePrefs();
  const p = usePickerText();
  const qc = useQueryClient();
  const add = useAddToCart();
  const [done, setDone] = useState(false);
  const volume = cheapestVolume(item);
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setDone(false), 1200);
    return () => clearTimeout(id);
  }, [done]);
  if (!volume) {
    return (
      <Button block variant="tonal" disabled data-testid="pick-add">
        {p.result.soldOut}
      </Button>
    );
  }
  const run = () => {
    const before = lineQty(qc.getQueryData<CartDto>(CART_KEY), item.slug, volume.ml);
    add.mutate(
      { slug: item.slug, ml: volume.ml },
      {
        onSuccess: (next) => {
          const said = addNote(t, before, next, item.slug, volume.ml);
          if (said.added) {
            hapticSuccess();
            setDone(true);
          }
          showShopNote(said.text);
        },
        onError: (e) => {
          showShopNote(e.message === 'HTTP 409' ? t.cart.soldOut : t.cart.addFailed);
          void qc.invalidateQueries({ queryKey: ['catalog'] });
          void qc.invalidateQueries({ queryKey: ['me', 'picker'] });
        },
      },
    );
  };
  return (
    <Button block loading={add.isPending} onClick={run} data-testid="pick-add">
      {done ? <CheckIcon size={18} /> : null}
      {p.result.add}
    </Button>
  );
}

/** One picked fragrance: the lockup, price with its volume, the AI's line, the legal line, «Открыть» and «В корзину». The advisor chat reuses it. */
export function PickCard({
  item,
  why,
  onOpen,
}: {
  item: FragranceListItem;
  why: string | null;
  onOpen: (slug: string) => void;
}) {
  const { t, language } = usePrefs();
  const disclaimer = useDisclaimer();
  const p = usePickerText();
  const notes = item.keyNotes[language].slice(0, 3).join(' · ');
  const volume = cheapestVolume(item);
  const shown = volume ?? item.from;
  const price = shown
    ? fill(t.list.priceWithVolume, {
        price: formatMoney(
          'effectivePrice' in shown ? shown.effectivePrice : shown.price,
          language,
        ),
        ml: String(shown.ml),
      })
    : null;
  return (
    <li className="rounded-card bg-card p-3.5" data-testid="pick-card">
      <div className="flex gap-3.5">
        <Thumb photo={item.photo} className="w-[84px]" />
        <div className="min-w-0 flex-1">
          <NameLockup brand={item.brand} name={item.name} />
          {notes ? <p className="type-small mt-1.5 text-muted">{notes}</p> : null}
          {price ? (
            <p className="type-price mt-1.5 text-ink" data-testid="pick-price">
              {price}
            </p>
          ) : (
            <p className="type-small mt-1.5 text-muted">{p.result.soldOut}</p>
          )}
        </div>
      </div>
      {why ? (
        <p className="type-body mt-3 text-pretty text-ink" data-testid="pick-why">
          {why}
        </p>
      ) : null}
      <p className="type-small mt-3 text-muted" data-testid="pick-disclaimer">
        {disclaimer}
      </p>
      <div className="mt-3.5 grid grid-cols-2 gap-2">
        <Button
          block
          variant="secondary"
          onClick={() => onOpen(item.slug)}
          data-testid="pick-open"
          aria-label={`${p.result.open}: ${item.name}`}
        >
          {p.result.open}
        </Button>
        <AddPick item={item} />
      </div>
    </li>
  );
}

const FAILURE_NOTE = (p: ReturnType<typeof usePickerText>, f: PickerFailure): string =>
  f === 'daily_limit'
    ? p.errors.dailyRefine
    : f === 'no_more'
      ? p.errors.noMore
      : f === 'clarifications_exhausted'
        ? p.errors.exhausted
        : f === 'disabled'
          ? p.errors.disabledTitle
          : p.errors.refineFailed;

/**
 * The result: three cards, the refinement chips with the free text and the counter, the notice
 * when fewer than three match, and the share. The server owns every number; this only shows them.
 */
export function Result({
  result,
  onChange,
  onRestart,
  onOpen,
}: {
  result: PickerResultDto;
  onChange: (next: PickerResultDto) => void;
  onRestart: () => void;
  onOpen: (slug: string) => void;
}) {
  const { t, language } = usePrefs();
  const p = usePickerText();
  const { refine } = usePickerRequests();
  const referral = useMyReferral();
  const navigate = useNavigate();
  // a customer with no order yet is offered the small box to try them in (TZ Etap 2 §2.1)
  const orders = useOrders().data?.pages[0]?.orders;
  // the 5 ml box on sale: the owner may hide the first one and sell a constructor in its place
  const onSale = (useDiscoverySets().data ?? []).filter((s) => s.vialMl === 5 && !s.soldOut);
  const five = onSale.find((s) => s.key === FIVE_ML_SET_KEY) ?? onSale[0];
  const tryFive = !!five && !!orders && orders.every((o) => o.status === 'cancelled');
  const [sharing, setSharing] = useState(false);
  const [text, setText] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const image = useRef<File | null>(null);
  useEffect(armShopNote, []);

  const picks = result.picks;
  const names = picks.map((x) => ({
    attribution: attribution(t.card.basedOn, x.fragrance.brand),
    name: x.fragrance.name,
  }));
  const family = [...new Set(picks.flatMap((x) => x.fragrance.family?.[language] ?? []))]
    .slice(0, 3)
    .join(' · ');
  const gift = referral.data?.enabled
    ? fill(p.share.gift, { amount: formatMoney(referral.data.giftAmount, language) })
    : null;
  const giftTerms = referral.data?.enabled
    ? fill(p.share.giftTerms, { min: formatMoney(referral.data.giftMinOrder, language) })
    : null;
  const cardKey = JSON.stringify([language, names, family, gift, giftTerms]);
  useEffect(() => {
    // never the previous three while the new card is still being drawn
    image.current = null;
    if (picks.length === 0) return;
    let live = true;
    void import('./shareCard')
      .then((m) =>
        m.drawPickCard({
          title: p.share.card,
          family,
          sub: p.share.sub,
          gift,
          giftTerms,
          picks: names,
        }),
      )
      .then((blob) => {
        if (live && blob)
          image.current = new File([blob], 'lummi-pick.jpg', { type: 'image/jpeg' });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // `cardKey` stands for the language and the names
  }, [cardKey]);

  const left = result.clarificationsLeft;
  const busy = refine.isPending;
  const send = async (kind: Kind | 'text', free?: string) => {
    if (busy || left === 0) return;
    setNote(null);
    const out = await refine.mutateAsync({ id: result.id, kind, ...(free ? { text: free } : {}) });
    if (out.ok) {
      onChange(out.result);
      if (kind === 'text') setText('');
      return;
    }
    if (out.failure === 'clarifications_exhausted') onChange({ ...result, clarificationsLeft: 0 });
    // «дешевле» finding nothing is not «no more fragrances»: say which it was
    setNote(
      out.failure === 'no_more' && kind === 'cheaper'
        ? p.errors.noCheaper
        : FAILURE_NOTE(p, out.failure),
    );
  };

  const share = async () => {
    const card = image.current;
    setSharing(true);
    try {
      // inside Telegram the picture travels as a message the bot prepares; else the old ways
      if (card && (await sharePrepared(() => prepareShare(card)))) return setShareNote(null);
      const link = referral.data?.enabled ? referral.data.link : botHomeLink();
      const outcome = await shareReferral(link, p.share.text, card);
      setShareNote(outcome === 'copied' ? p.share.copied : null);
    } finally {
      setSharing(false);
    }
  };

  const trimmed = text.trim();
  return (
    <div className="flex flex-col gap-4" data-testid="picker-result">
      <h2 className="type-section text-ink">
        {result.fewMatches ? p.result.titleFew : p.result.title}
      </h2>
      {result.fewMatches && picks.length > 0 ? (
        <p
          role="status"
          className="type-small rounded-card bg-sage-wash px-3.5 py-3 text-pretty text-ink"
          data-testid="picker-few"
        >
          {p.result.fewMatches}
        </p>
      ) : null}
      {picks.length === 0 ? (
        <p className="type-body text-pretty text-muted" data-testid="picker-none">
          {p.result.none}
        </p>
      ) : (
        <ul
          className={`flex flex-col gap-3 transition-opacity duration-150 ${busy ? 'opacity-60' : ''}`}
          aria-busy={busy || undefined}
        >
          {picks.map((x) => (
            <PickCard key={x.fragrance.slug} item={x.fragrance} why={x.why} onOpen={onOpen} />
          ))}
        </ul>
      )}

      <section aria-label={p.result.refineTitle} className="flex flex-col gap-3">
        <h3 className="type-label text-muted">{p.result.refineTitle}</h3>
        <div className="flex flex-wrap gap-2">
          {(['fresher', 'cheaper', 'more'] as const).map((k) => (
            <button
              key={k}
              type="button"
              disabled={busy || left === 0}
              onClick={() => void send(k)}
              data-testid={`refine-${k}`}
              className="inline-flex h-11 items-center rounded-pill bg-card px-5 text-[14px] font-medium text-ink transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.97] disabled:opacity-50"
            >
              {p.result[k]}
            </button>
          ))}
        </div>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (trimmed) void send('text', trimmed);
          }}
        >
          <TextField
            label={p.result.textLabel}
            placeholder={p.result.textPlaceholder}
            value={text}
            maxLength={PICKER_TEXT_MAX}
            disabled={busy || left === 0}
            onChange={(e) => setText(e.target.value)}
            data-testid="refine-text"
          />
          <Button
            type="submit"
            variant="tonal"
            block
            loading={busy}
            disabled={!trimmed || left === 0}
            data-testid="refine-send"
          >
            {p.result.send}
          </Button>
        </form>
        <p className="type-small text-muted" data-testid="picker-left" aria-live="polite">
          {left > 0 ? fill(p.result.left, { n: String(left) }) : p.result.noneLeft}
        </p>
        {note ? (
          <p role="alert" className="type-small font-medium text-alert" data-testid="refine-note">
            {note}
          </p>
        ) : null}
      </section>

      <div className="flex flex-col gap-2 pt-1">
        {tryFive && picks.length > 0 ? (
          <Button
            block
            onClick={() => void navigate({ to: setRoute(five!.key) })}
            data-testid="picker-try-five"
          >
            {p.result.tryFive}
          </Button>
        ) : null}
        {picks.length > 0 ? (
          <Button
            block
            variant="secondary"
            loading={sharing}
            onClick={() => void share()}
            data-testid="picker-share"
          >
            <ShareIcon size={18} />
            {p.result.share}
          </Button>
        ) : null}
        {shareNote ? (
          <p
            role="status"
            className="type-small text-center text-sage-ink"
            data-testid="share-note"
          >
            {shareNote}
          </p>
        ) : null}
        <Button block variant="tonal" onClick={onRestart} data-testid="picker-restart">
          {p.result.restart}
        </Button>
      </div>
    </div>
  );
}
