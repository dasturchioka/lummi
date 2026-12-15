import type { AdvisorReplyDto, AdvisorStateDto } from '@lummi/contracts';
import { ADVISOR_TEXT_MAX } from '@lummi/contracts';
import { useCallback, useRef, useState } from 'react';
import { advisorTransport, type RefineKind } from './queries';

export { ADVISOR_TEXT_MAX };

type PickerPick = AdvisorStateDto['picks'][number];

/** Everything the chat shows, oldest first. `fresh` ones arrive with a transition; the seeded ones do not. */
export type Item = { id: number; fresh: boolean } & (
  | {
      kind: 'user';
      text: string;
      status: 'sending' | 'sent' | 'failed';
      /** A photo sent from this screen: `url` shows it, `file` sends it again. */
      photo?: { url: string; file: File };
    }
  | { kind: 'bot'; text: string }
  | {
      kind: 'picks';
      picks: PickerPick[];
      /** The pick's id for `refine`; null when the server did not name one. */
      sessionId: number | null;
      /** Refinements left on this pick; null when not told (the first look at a seeded talk). */
      left: number | null;
    }
  | { kind: 'survey' }
  | { kind: 'note'; text: string }
);
type Body = Item extends infer I ? (I extends Item ? Omit<I, 'id' | 'fresh'> : never) : never;

export interface ChatNotes {
  refineFailed: string;
  noMore: string;
  noCheaper: string;
  exhausted: string;
}

/** The talk the server holds, as items: its messages, then the last pick when it still stands. */
export function seed(state: AdvisorStateDto): Body[] {
  const out: Body[] = state.history.map((m) =>
    m.role === 'user'
      ? { kind: 'user' as const, text: m.text, status: 'sent' as const }
      : { kind: 'bot' as const, text: m.text },
  );
  if (state.picks.length > 0 && state.sessionId !== null) {
    out.push({ kind: 'picks', picks: state.picks, sessionId: state.sessionId, left: null });
  }
  return out;
}

/** One reply as items: the line, the cards, then the survey offer. */
function fromReply(r: AdvisorReplyDto): Body[] {
  const out: Body[] = [];
  if (r.reply) out.push({ kind: 'bot', text: r.reply });
  if (r.picks.length > 0) {
    out.push({
      kind: 'picks',
      picks: r.picks,
      sessionId: r.sessionId,
      left: r.clarificationsLeft,
    });
  }
  if (r.offerSurvey) out.push({ kind: 'survey' });
  return out;
}

/**
 * The chat's state: the items, the wait for an answer and the day's count. The server owns every
 * number and every pick; this only keeps what the screen shows. `onDisabled` is called when the
 * server says the advisor is off (a 403), and the screen leaves.
 */
export function useChat(onDisabled: () => void, notes: ChatNotes) {
  const next = useRef(1);
  const [items, setItems] = useState<Item[]>([]);
  const [waiting, setWaiting] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const busy = useRef(false);

  const make = (bodies: Body[], fresh: boolean): Item[] =>
    bodies.map((b) => ({ ...b, id: next.current++, fresh }) as Item);

  const load = useCallback((state: AdvisorStateDto) => {
    setItems(make(seed(state), false));
    setLeft(state.messagesLeftToday);
    setWaiting(false);
    busy.current = false;
  }, []);

  const patch = (id: number, change: Partial<Extract<Item, { kind: 'user' }>>) =>
    setItems((all) => all.map((i) => (i.id === id && i.kind === 'user' ? { ...i, ...change } : i)));

  const ask = async (id: number, text: string, file?: File) => {
    busy.current = true;
    setWaiting(true);
    patch(id, { status: 'sending' });
    const transport = advisorTransport();
    const out = file ? await transport.photo(file) : await transport.say(text);
    busy.current = false;
    setWaiting(false);
    if (!out.ok) {
      if (out.failure === 'disabled') onDisabled();
      else patch(id, { status: 'failed' });
      return;
    }
    patch(id, { status: 'sent' });
    setLeft(out.reply.messagesLeftToday);
    setItems((all) => [...all, ...make(fromReply(out.reply), true)]);
  };

  /** Sends the trimmed text; false when nothing was sent (empty, busy, or none left today). */
  const send = (raw: string): boolean => {
    const text = raw.trim().slice(0, ADVISOR_TEXT_MAX);
    if (!text || busy.current || left === 0) return false;
    const id = next.current++;
    setItems((all) => [...all, { id, fresh: true, kind: 'user', text, status: 'sending' }]);
    void ask(id, text);
    return true;
  };

  const sendPhoto = (file: File) => {
    if (busy.current || left === 0) return;
    const id = next.current++;
    const photo = { url: URL.createObjectURL(file), file };
    setItems((all) => [
      ...all,
      { id, fresh: true, kind: 'user', text: '', status: 'sending', photo },
    ]);
    void ask(id, '', file);
  };

  const retry = (id: number) => {
    const failed = items.find((i) => i.id === id);
    if (busy.current || failed?.kind !== 'user' || failed.status !== 'failed') return;
    void ask(id, failed.text, failed.photo?.file);
  };

  const addNote = (text: string) =>
    setItems((all) => [...all, ...make([{ kind: 'note', text }], true)]);

  /** «Свежее / Дешевле / Ещё» on the latest cards: a refinement of the same pick. */
  const refine = async (kind: RefineKind) => {
    const last = [...items].reverse().find((i) => i.kind === 'picks' && i.sessionId !== null);
    if (busy.current || last?.kind !== 'picks' || last.sessionId === null) return;
    busy.current = true;
    setWaiting(true);
    const out = await advisorTransport().refine(last.sessionId, kind);
    busy.current = false;
    setWaiting(false);
    if (out.ok) {
      const r = out.result;
      setItems((all) => [
        ...all,
        ...make(
          [{ kind: 'picks', picks: r.picks, sessionId: r.id, left: r.clarificationsLeft }],
          true,
        ),
      ]);
      return;
    }
    if (out.failure === 'disabled') return onDisabled();
    if (out.failure === 'clarifications_exhausted') {
      setItems((all) =>
        all.map((i) => (i.id === last.id && i.kind === 'picks' ? { ...i, left: 0 } : i)),
      );
    }
    addNote(
      out.failure === 'no_more'
        ? kind === 'cheaper'
          ? notes.noCheaper
          : notes.noMore
        : out.failure === 'clarifications_exhausted'
          ? notes.exhausted
          : notes.refineFailed,
    );
  };

  return { items, waiting, left, load, send, sendPhoto, retry, refine, addNote };
}
