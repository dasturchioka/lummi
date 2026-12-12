import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useState } from 'react';
import { showBackButton } from '../lib/back-button';
import { Advisor } from '../screens/Advisor';
import { useAdvisorText } from './queries';

/**
 * The room the sheet may take: the visual viewport, so the composer stays above the keyboard
 * instead of under it, and how far the sheet must rise to sit on that keyboard.
 */
function useViewport(): { height: number; bottom: number } | null {
  const [box, setBox] = useState<{ height: number; bottom: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const read = () =>
      setBox({
        height: vv.height,
        bottom: Math.max(0, window.innerHeight - vv.height - vv.offsetTop),
      });
    read();
    vv.addEventListener('resize', read);
    vv.addEventListener('scroll', read);
    return () => {
      vv.removeEventListener('resize', read);
      vv.removeEventListener('scroll', read);
    };
  }, []);
  return box;
}

/**
 * The advisor chat over the screen it was opened from: it rises on the drawer curve (0.42 s) over a
 * dimmed catalog, whose top edge stays in sight, and leaves faster (0.24 s). The X, Escape, a tap
 * on the dim and Telegram's back button close it.
 */
export default function AdvisorSheet({
  open,
  onOpenChange,
  onProduct,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A card is being opened: the chat should be there again on the way back. */
  onProduct: () => void;
}) {
  const a = useAdvisorText();
  const box = useViewport();
  useEffect(
    () => (open ? showBackButton(true, () => onOpenChange(false)) : undefined),
    [open, onOpenChange],
  );
  const room = box ? `${box.height}px` : '100dvh';
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-overlay data-[state=closed]:animate-[fade-out_0.24s_ease-out_forwards] data-[state=open]:animate-[fade-in_0.3s_ease-out]" />
        <Dialog.Content
          data-testid="advisor-sheet"
          aria-describedby={undefined}
          // focusing the input would raise the keyboard before the sheet has arrived
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
          }}
          style={{
            height: `calc(${room} - max(56px, var(--safe-t, 0px) + 12px))`,
            bottom: box?.bottom ?? 0,
          }}
          className="fixed inset-x-0 z-50 mx-auto flex w-full max-w-[520px] flex-col overflow-hidden rounded-t-[20px] bg-ground text-ink outline-none data-[state=closed]:animate-[sheet-out_0.24s_cubic-bezier(0.32,0.72,0,1)_forwards] data-[state=open]:animate-[sheet-in_0.42s_cubic-bezier(0.32,0.72,0,1)]"
        >
          <Dialog.Title className="sr-only">{a.title}</Dialog.Title>
          <div
            className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-pill bg-line-strong"
            aria-hidden="true"
          />
          <Advisor sheet={{ onClose: () => onOpenChange(false), onProduct }} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
