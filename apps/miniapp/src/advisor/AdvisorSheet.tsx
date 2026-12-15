import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useState, type CSSProperties } from 'react';
import { showBackButton } from '../lib/back-button';
import { Advisor } from '../screens/Advisor';
import { useAdvisorText } from './queries';

/** The visual viewport: the chat keeps to it, so the composer stays above the keyboard. */
function useViewport(): { height: number; top: number } | null {
  const [box, setBox] = useState<{ height: number; top: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const read = () => setBox({ height: vv.height, top: vv.offsetTop });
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
 * The advisor chat as a page of its own: the ✦ button's Graphite circle grows until it covers the
 * whole screen, then the chat appears on it; closing runs it back into the button. The screen it was
 * opened from stays mounted underneath. The X, Escape and Telegram's back button close it.
 */
export default function AdvisorSheet({
  open,
  onOpenChange,
  onProduct,
  origin,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A card is being opened: the chat should be there again on the way back. */
  onProduct: () => void;
  /** The button's centre on screen; none when the chat is put back after a card: no growing then. */
  origin?: { x: number; y: number };
}) {
  const a = useAdvisorText();
  const box = useViewport();
  useEffect(
    () => (open ? showBackButton(true, () => onOpenChange(false)) : undefined),
    [open, onOpenChange],
  );
  const at = origin
    ? ({ '--grow-x': `${origin.x}px`, '--grow-y': `${origin.y}px` } as CSSProperties)
    : undefined;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        {/* unseen under the page: it holds the screen below from scrolling */}
        <Dialog.Overlay className="fixed inset-0 z-40" />
        <Dialog.Content
          data-testid="advisor-sheet"
          aria-describedby={undefined}
          // focusing the input would raise the keyboard before the page has arrived
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
          }}
          style={at}
          className={`fixed inset-0 z-50 bg-bar text-ink outline-none ${origin ? 'grow' : 'grow grow-still'}`}
        >
          <Dialog.Title className="sr-only">{a.title}</Dialog.Title>
          <div className="grow-page h-full bg-ground">
            <div
              className="mx-auto flex w-full max-w-[520px] flex-col overflow-hidden"
              style={{
                height: box ? `${box.height}px` : '100dvh',
                marginTop: box?.top ?? 0,
                paddingTop: 'max(8px, var(--safe-t, 0px))',
              }}
            >
              <Advisor sheet={{ onClose: () => onOpenChange(false), onProduct }} />
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
