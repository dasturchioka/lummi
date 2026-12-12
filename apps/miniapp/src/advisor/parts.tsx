import { useEffect, useState, type ReactNode } from 'react';
import { PickCard } from '../picker/Result';
import { usePickerText } from '../picker/queries';
import { Button } from '../ui/Button';
import { useAdvisorText, type RefineKind } from './queries';
import { Sparkle } from './Sparkle';
import type { Item } from './useChat';
import './advisor.css';

const EASE = 'ease-[cubic-bezier(0.23,1,0.32,1)]';

/** A quiet pill with a Sage hairline: a suggestion or a refinement. */
export function Chip({
  children,
  onClick,
  disabled,
  testId,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className={`inline-flex min-h-11 items-center rounded-pill bg-transparent px-4 py-2 text-left text-[14px] leading-[1.3] font-medium text-ink shadow-[inset_0_0_0_1px_var(--c-sage)] transition-[scale,background-color,opacity] duration-150 ${EASE} enabled:hover:bg-sage-wash enabled:active:scale-[0.97] enabled:active:bg-sage-wash disabled:opacity-45`}
    >
      {children}
    </button>
  );
}

/** The ✦ beside the first bubble of a run of the advisor's; later ones keep the gap. */
function Mark({ show }: { show: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`mt-1 grid size-6 shrink-0 place-items-center rounded-pill bg-sage-wash text-sage-ink ${show ? '' : 'invisible'}`}
    >
      <Sparkle size={13} />
    </span>
  );
}

/** The arrival transition of a message that is new on screen (not one seeded from the history). */
const arrive = (fresh: boolean) => (fresh ? 'advisor-in' : '');

export function UserBubble({
  item,
  onRetry,
}: {
  item: Extract<Item, { kind: 'user' }>;
  onRetry: (id: number) => void;
}) {
  const a = useAdvisorText();
  const failed = item.status === 'failed';
  return (
    <div className={`flex flex-col items-end gap-1 ${arrive(item.fresh)}`} data-from="user">
      {item.photo ? (
        <img
          src={item.photo.url}
          alt={a.photo}
          data-testid="msg-photo"
          className={`max-h-60 max-w-[68%] rounded-[18px] rounded-br-[5px] object-cover transition-opacity duration-200 ${failed ? 'opacity-60' : ''}`}
        />
      ) : (
        <p
          data-testid="msg-user"
          className={`type-body max-w-[84%] rounded-[18px] rounded-br-[5px] bg-btn px-3.5 py-2.5 break-words whitespace-pre-wrap text-btn-ink transition-opacity duration-200 ${failed ? 'opacity-60' : ''}`}
        >
          {item.text}
        </p>
      )}
      {failed ? (
        <div role="alert" className="flex items-center gap-1 text-[12.5px] text-alert">
          <span>{a.sendFailed}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onRetry(item.id)}
            data-testid="msg-retry"
            className="-my-3 inline-flex min-h-11 items-center px-1.5 font-semibold underline underline-offset-2 active:opacity-70"
          >
            {a.retry}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function BotBubble({
  text,
  fresh,
  first,
  children,
}: {
  text: string;
  fresh: boolean;
  first: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={`flex items-start gap-2 ${arrive(fresh)}`} data-from="bot">
      <Mark show={first} />
      <div className="max-w-[84%]">
        <p
          data-testid="msg-bot"
          className="type-body rounded-[18px] rounded-bl-[5px] bg-card px-3.5 py-2.5 break-words whitespace-pre-wrap text-ink"
        >
          {text}
        </p>
        {children}
      </div>
    </div>
  );
}

/** Three softly pulsing dots in the advisor's bubble. */
export function Typing() {
  const a = useAdvisorText();
  return (
    <div className="flex items-start gap-2 advisor-in" data-from="bot" data-testid="typing">
      <Mark show />
      <div
        role="status"
        aria-label={a.typing}
        className="flex h-[42px] items-center gap-1.5 rounded-[18px] rounded-bl-[5px] bg-card px-4"
      >
        <span className="advisor-dot" />
        <span className="advisor-dot" />
        <span className="advisor-dot" />
      </div>
    </div>
  );
}

/** A quiet line of the advisor's, with no bubble (a refinement that found nothing more). */
export function Note({ text, fresh }: { text: string; fresh: boolean }) {
  return (
    <p
      role="status"
      data-testid="msg-note"
      className={`type-small pl-8 text-pretty text-muted ${arrive(fresh)}`}
      data-from="bot"
    >
      {text}
    </p>
  );
}

/** «Пройти подбор»: the five questions, when the AI could not answer. */
export function SurveyBubble({
  fresh,
  first,
  onStart,
}: {
  fresh: boolean;
  first: boolean;
  onStart: () => void;
}) {
  const a = useAdvisorText();
  return (
    <BotBubble text={a.surveyText} fresh={fresh} first={first}>
      <div className="mt-2">
        <Button size="sm" variant="secondary" onClick={onStart} data-testid="advisor-survey">
          {a.survey}
        </Button>
      </div>
    </BotBubble>
  );
}

/** Up to three cards, then, under the newest ones, «Свежее / Дешевле / Ещё». */
export function PicksBlock({
  item,
  latest,
  busy,
  onOpen,
  onRefine,
}: {
  item: Extract<Item, { kind: 'picks' }>;
  latest: boolean;
  busy: boolean;
  onOpen: (slug: string) => void;
  onRefine: (kind: RefineKind) => void;
}) {
  const p = usePickerText();
  const a = useAdvisorText();
  const canRefine = latest && item.sessionId !== null && item.left !== 0;
  return (
    <div className={`pl-8 ${arrive(item.fresh)}`} data-from="bot" data-testid="msg-picks">
      <ul className="flex flex-col gap-3">
        {item.picks.slice(0, 3).map((x) => (
          <PickCard key={x.fragrance.slug} item={x.fragrance} why={x.why} onOpen={onOpen} />
        ))}
      </ul>
      {canRefine ? (
        <div role="group" aria-label={a.refineHint} className="mt-3 flex flex-wrap gap-2">
          {(['fresher', 'cheaper', 'more'] as const).map((k) => (
            <Chip
              key={k}
              onClick={() => onRefine(k)}
              disabled={busy}
              testId={`advisor-refine-${k}`}
            >
              {p.result[k]}
            </Chip>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The starting suggestions under the greeting. Once the customer has written, they fade and fold
 * away (200 ms), and leave the page; a reset brings them back.
 */
export function Suggestions({ open, onPick }: { open: boolean; onPick: (text: string) => void }) {
  const a = useAdvisorText();
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const id = setTimeout(() => setMounted(false), 240);
    return () => clearTimeout(id);
  }, [open]);
  if (!mounted) return null;
  const list = [
    a.suggestions.gift,
    a.suggestions.day,
    a.suggestions.evening,
    a.suggestions.delivery,
  ];
  return (
    <div
      className={`grid transition-[grid-template-rows,opacity] duration-200 ${EASE} ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
      inert={!open}
      data-testid="advisor-suggestions"
    >
      <div className="min-h-0 overflow-hidden">
        <div
          role="group"
          aria-label={a.suggestions.label}
          className="flex flex-wrap gap-2 pt-1 pb-1 pl-8"
        >
          {list.map((text) => (
            <Chip key={text} onClick={() => onPick(text)}>
              {text}
            </Chip>
          ))}
        </div>
      </div>
    </div>
  );
}
