import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { Composer } from '../advisor/Composer';
import { Menu } from '../advisor/Menu';
import {
  BotBubble,
  Note,
  PicksBlock,
  Suggestions,
  SurveyBubble,
  Typing,
  UserBubble,
} from '../advisor/parts';
import { advisorTransport, useAdvisor, useAdvisorText } from '../advisor/queries';
import { Sparkle } from '../advisor/Sparkle';
import { useChat } from '../advisor/useChat';
import { useOpenFragrance } from '../lib/navigation';
import { AlertIcon } from '../ui/icons';
import { Button } from '../ui/Button';
import { armShopNote } from '../ui/ShopNoteHost';
import { Screen } from '../ui/Screen';
import { Skeleton } from '../ui/Skeleton';
import { EmptyState } from '../ui/States';

const reduced = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function Header({ onReset, resetting }: { onReset: () => void; resetting: boolean }) {
  const a = useAdvisorText();
  return (
    <div className="flex h-16 items-center gap-3">
      <span
        aria-hidden="true"
        className="grid size-10 shrink-0 place-items-center rounded-pill bg-sage-wash text-sage-ink"
      >
        <Sparkle size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <h1 className="type-section truncate text-ink">{a.title}</h1>
        <p className="type-small mt-0.5 flex items-center gap-1.5 text-muted">
          <span aria-hidden="true" className="size-1.5 rounded-pill bg-sage" />
          {a.online}
        </p>
      </div>
      <div className="-mr-2">
        <Menu onReset={onReset} disabled={resetting} />
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div className="flex flex-col gap-3 pt-4" aria-hidden="true">
      <Skeleton rounded="card" className="ml-8 h-16 w-[72%]" />
      <Skeleton rounded="card" className="ml-auto h-10 w-[48%]" />
      <Skeleton rounded="card" className="ml-8 h-24 w-[80%]" />
    </div>
  );
}

/**
 * The AI advisor chat (full screen): the greeting and suggestions, the talk, up to three cards
 * per answer with the legal line on each, «Свежее / Дешевле / Ещё», and the five-question survey as
 * the way out when the AI cannot answer. The server writes the talk and picks and prices every
 * fragrance; this screen only shows them. Telegram's back button comes from the shell.
 */
export function Advisor() {
  const router = useRouter();
  const open = useOpenFragrance();
  const a = useAdvisorText();
  const state = useAdvisor();
  const chat = useChat(() => void router.navigate({ to: '/picker', replace: true }), {
    refineFailed: a.refineFailed,
    noMore: a.refineNoMore,
    noCheaper: a.refineNoCheaper,
    exhausted: a.refineExhausted,
  });
  const { items, waiting, left, load } = chat;
  const [resetting, setResetting] = useState(false);
  const touched = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(armShopNote, []);

  // the server's talk, until the customer has done anything: then the screen's own is the truth
  const data = state.data;
  const nav = useRef(router.navigate);
  nav.current = router.navigate;
  useEffect(() => {
    if (data?.enabled === false) void nav.current({ to: '/picker', replace: true });
    else if (data && !touched.current) load(data);
  }, [data, load]);

  const toEnd = (instant = false) =>
    end.current?.scrollIntoView?.({
      block: 'end',
      behavior: instant || reduced() ? 'auto' : 'smooth',
    });
  useEffect(() => {
    if (items.length === 0 && !waiting) return;
    toEnd(first.current);
    first.current = false;
  }, [items.length, waiting]);
  useEffect(() => {
    // the keyboard has taken its room: keep the last line above the input
    const vv = window.visualViewport;
    const keep = () => {
      if (document.activeElement instanceof HTMLTextAreaElement) toEnd(true);
    };
    vv?.addEventListener('resize', keep);
    return () => vv?.removeEventListener('resize', keep);
  }, []);

  if (state.isError && !data) {
    return (
      <Screen tabBar={false}>
        <EmptyState
          fill
          icon={<AlertIcon size={28} />}
          title={a.loadFailed}
          text={a.loadFailedText}
          action={
            <Button block onClick={() => void state.refetch()}>
              {a.reload}
            </Button>
          }
        />
      </Screen>
    );
  }

  const ready = data?.enabled === true;
  const start = () => {
    touched.current = true;
  };
  const send = (text: string) => {
    start();
    return chat.send(text);
  };
  const reset = async () => {
    start();
    setResetting(true);
    const out = await advisorTransport().reset();
    setResetting(false);
    if (out.ok) {
      load(out.state);
      touched.current = false;
    } else if (out.failure === 'disabled') void router.navigate({ to: '/picker', replace: true });
    else chat.addNote(a.resetFailed);
  };

  const latestPicks = [...items].reverse().find((i) => i.kind === 'picks')?.id;
  const talking = items.some((i) => i.kind === 'user');
  const quiet = (i: number) => {
    const before = items[i - 1];
    return before?.kind === 'bot' || before?.kind === 'survey';
  };

  return (
    <Screen
      tabBar={false}
      header={<Header onReset={() => void reset()} resetting={resetting} />}
      dock={
        <Composer
          onSend={send}
          waiting={waiting}
          left={left}
          onFocus={() => setTimeout(() => toEnd(), 280)}
        />
      }
    >
      {!ready ? (
        <Loading />
      ) : (
        <div
          role="log"
          aria-label={a.title}
          aria-relevant="additions"
          className="flex flex-1 flex-col gap-2.5 pt-4 pb-3"
        >
          {items.length === 0 ? <BotBubble text={a.greeting} fresh={false} first /> : null}
          {items.map((item, i) => {
            switch (item.kind) {
              case 'user':
                return <UserBubble key={item.id} item={item} onRetry={chat.retry} />;
              case 'bot':
                return (
                  <BotBubble key={item.id} text={item.text} fresh={item.fresh} first={!quiet(i)} />
                );
              case 'picks':
                return (
                  <PicksBlock
                    key={item.id}
                    item={item}
                    latest={item.id === latestPicks}
                    busy={waiting}
                    onOpen={open}
                    onRefine={(k) => {
                      start();
                      void chat.refine(k);
                    }}
                  />
                );
              case 'survey':
                return (
                  <SurveyBubble
                    key={item.id}
                    fresh={item.fresh}
                    first={!quiet(i)}
                    onStart={() => void router.navigate({ to: '/picker' })}
                  />
                );
              case 'note':
                return <Note key={item.id} text={item.text} fresh={item.fresh} />;
            }
          })}
          <Suggestions open={!talking} onPick={send} />
          {waiting ? <Typing /> : null}
          <div ref={end} aria-hidden="true" className="h-px" />
        </div>
      )}
    </Screen>
  );
}
