import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from '@tanstack/react-router';
import type { CartDto } from '@lummi/contracts';
import { buyNowParam } from '@lummi/contracts/buy-now';
import { useEffect, useState } from 'react';
import { addNote, lineQty } from '../cart/add-note';
import { CART_KEY, useAddToCart } from '../cart/queries';
import { hapticSuccess } from '../lib/telegram';
import { api } from '../lib/api';
import { goBackOrCatalog } from '../lib/navigation';
import { PAGE_MS } from '../lib/page-motion';
import { pageMoving } from '../lib/page-moving';
import { usePrefs } from '../lib/prefs';
import { shareFragrance } from '../lib/share';
import { Button } from '../ui/Button';
import { BottleIcon } from '../ui/icons';
import { Screen } from '../ui/Screen';
import { Skeleton } from '../ui/Skeleton';
import { EmptyState, ErrorState } from '../ui/States';
import { Carried } from './fragrance/Carried';
import { FragranceView } from './fragrance/FragranceView';
import { Similar } from './fragrance/Similar';
import { ReviewsBlock } from './reviews/ReviewsBlock';

/** The card's own shape while it loads (photo, lockup, text, icon row, tiles, dock), so nothing jumps. */
function Loading({ slug }: { slug: string }) {
  return (
    <Screen tabBar={false} dock={<Skeleton className="h-12 w-full" />}>
      <div className="flex flex-col pt-3 pb-7" aria-busy="true">
        {/* The photo slot in its own placeholder colour, so the photo arrives without a flash. */}
        <div
          aria-hidden="true"
          data-flakon-hero={slug}
          className="relative aspect-[3/4] w-full overflow-hidden rounded-card bg-photo"
        >
          <Carried slug={slug} />
        </div>
        <Skeleton className="mt-5 h-3 w-36" />
        <Skeleton className="mt-4 h-3 w-44" />
        <Skeleton className="mt-2 h-6 w-52" />
        <Skeleton className="mt-3.5 h-px w-[72px]" />
        <Skeleton className="mt-3 h-3.5 w-40" />
        <div className="mt-6 flex flex-col gap-2">
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-4/5" />
        </div>
        <div className="mt-7 grid grid-cols-4 gap-1">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col items-center gap-2">
              <Skeleton className="size-6" rounded="pill" />
              <Skeleton className="h-2.5 w-12" />
              <Skeleton className="h-3 w-14" />
            </div>
          ))}
        </div>
        <div className="mt-8 grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      </div>
    </Screen>
  );
}

/** `/p/<slug>`, also the target of the `p_<slug>` deep link. */
export function Fragrance() {
  const { slug } = useParams({ from: '/p/$slug' });
  const { t } = usePrefs();
  const router = useRouter();
  const qc = useQueryClient();
  const [note, setNote] = useState<string | undefined>();
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(undefined), 2500);
    return () => clearTimeout(id);
  }, [note]);
  const add = useAddToCart();

  const query = useQuery({
    queryKey: ['fragrance', slug],
    queryFn: async () => {
      const res = await api.catalog.fragrance({ params: { slug } });
      if (res.status === 200) return res.body;
      if (res.status === 404) return null; // unknown or hidden: a state of its own, not an error
      throw new Error(`HTTP ${res.status}`);
    },
  });

  // A card that answers mid-transition waits for its end: the bottle is travelling to the slot on
  // screen, and replacing that slot would cut the transition short.
  const [held, setHeld] = useState(() => query.data === undefined && pageMoving());
  useEffect(() => {
    if (!held) return;
    const id = setTimeout(() => setHeld(false), PAGE_MS);
    return () => clearTimeout(id);
  }, [held]);

  const card = query.data;
  if (query.isError)
    return (
      <Screen tabBar={false}>
        <ErrorState fill retrying={query.isFetching} onRetry={() => void query.refetch()} />
      </Screen>
    );
  if (card === undefined || held) return <Loading slug={slug} />;
  if (card === null)
    return (
      <Screen tabBar={false}>
        <EmptyState
          fill
          icon={<BottleIcon size={28} />}
          title={t.card.notFoundTitle}
          text={t.card.notFoundText}
          action={
            <Button block onClick={() => void router.navigate({ to: '/catalog', replace: true })}>
              {t.card.toCatalog}
            </Button>
          }
        />
      </Screen>
    );
  return (
    <FragranceView
      // A different fragrance starts on its own first volume.
      key={card.slug}
      card={card}
      onBack={() => goBackOrCatalog(router)}
      onShare={() => void shareFragrance(card.slug, card.name)}
      reviews={<ReviewsBlock target={card.slug} />}
      footer={<Similar slug={card.slug} />}
      adding={add.isPending}
      note={note}
      onAddToCart={(ml) => {
        const before = lineQty(qc.getQueryData<CartDto>(CART_KEY), card.slug, ml);
        add.mutate(
          { slug: card.slug, ml },
          {
            onSuccess: (next) => {
              const said = addNote(t, before, next, card.slug, ml);
              // Telegram Desktop has no haptics and this screen no tab bar: say it in words too.
              if (said.added) hapticSuccess();
              setNote(said.text);
            },
            // Stock moved under the customer (409/404): re-read the card so the dock tells the truth.
            onError: () => void qc.invalidateQueries({ queryKey: ['fragrance', card.slug] }),
          },
        );
      }}
      onBuyNow={(ml) =>
        void router.navigate({
          to: '/checkout',
          search: { item: buyNowParam({ kind: 'volume', slug: card.slug, ml }) },
        })
      }
    />
  );
}
