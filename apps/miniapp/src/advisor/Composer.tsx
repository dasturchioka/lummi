import { fill } from '@lummi/i18n';
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CameraIcon, SendIcon } from '../ui/icons';
import { useAdvisorText } from './queries';
import { ADVISOR_TEXT_MAX } from './useChat';

/** From this length on, a quiet counter shows how much of the 300 is used. */
const COUNT_FROM = 240;
const LOW = 3;

/**
 * The dock of the chat: the caution line, the day's count when it runs low, and the input bar.
 * Enter sends (Shift+Enter breaks the line); the field keeps the focus while an answer is awaited, so
 * the keyboard stays up, and only sending waits. It grows to four lines. Nothing here is a
 * constant of the shop: the day's limit comes from the server as `left`.
 */
export function Composer({
  onSend,
  onPhoto,
  waiting,
  left,
  onFocus,
}: {
  onSend: (text: string) => boolean;
  /** Present while the shop's chat takes photos. */
  onPhoto?: ((file: File) => void) | undefined;
  waiting: boolean;
  left: number | null;
  onFocus: () => void;
}) {
  const a = useAdvisorText();
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  const none = left === 0;
  const trimmed = text.trim();
  const canSend = trimmed.length > 0 && !waiting && !none;

  // grows with the text, up to four lines, then scrolls
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [text]);

  const submit = () => {
    if (canSend && onSend(text)) setText('');
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    submit();
  };

  return (
    <div className="mx-auto w-full max-w-[520px]">
      {left !== null && left > 0 && left <= LOW ? (
        <p
          className="type-hint mb-1.5 text-center text-sage-ink"
          data-testid="advisor-left"
          aria-live="polite"
        >
          {fill(a.left, { n: String(left) })}
        </p>
      ) : null}
      {none ? (
        <p
          role="status"
          className="type-hint mb-1.5 text-center text-pretty text-muted"
          data-testid="advisor-none"
        >
          {a.noneLeft}
        </p>
      ) : (
        <p className="type-hint mb-1.5 text-center text-muted">{a.caution}</p>
      )}
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {onPhoto ? (
          <label
            className={`grid size-11 shrink-0 place-items-center rounded-pill bg-field text-ink transition-[scale,opacity] duration-150 active:scale-[0.92] focus-within:outline-2 ${waiting || none ? 'opacity-30' : ''}`}
          >
            <CameraIcon size={20} />
            <input
              type="file"
              accept="image/*"
              disabled={waiting || none}
              aria-label={a.attach}
              data-testid="advisor-photo"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) onPhoto(file);
              }}
            />
          </label>
        ) : null}
        <label htmlFor={id} className="sr-only">
          {a.inputLabel}
        </label>
        <textarea
          id={id}
          ref={field}
          rows={1}
          value={text}
          maxLength={ADVISOR_TEXT_MAX}
          disabled={none}
          placeholder={a.placeholder}
          enterKeyHint="send"
          autoComplete="off"
          aria-busy={waiting || undefined}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          onFocus={onFocus}
          data-testid="advisor-input"
          className="max-h-28 min-h-11 flex-1 resize-none rounded-[22px] bg-field px-4 py-[11px] leading-[22px] text-ink placeholder:text-muted disabled:text-muted"
        />
        <button
          type="submit"
          disabled={!canSend}
          aria-label={a.send}
          data-testid="advisor-send"
          className="grid size-11 shrink-0 place-items-center rounded-pill bg-btn text-btn-ink transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.92] disabled:opacity-30"
        >
          <SendIcon size={20} />
        </button>
      </form>
      {text.length >= COUNT_FROM ? (
        <p className="type-hint mt-1 text-right text-muted" data-testid="advisor-count">
          {fill(a.count, { n: String(text.length), max: String(ADVISOR_TEXT_MAX) })}
        </p>
      ) : null}
    </div>
  );
}
