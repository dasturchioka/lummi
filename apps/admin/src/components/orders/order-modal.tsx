'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { ORDERS_CHANGED } from './orders-events';

/**
 * The popup an order opens in over the board (full screen on phones). Closing goes back, so the
 * board keeps its scroll and filters, and asks it for a fresh read.
 */
export function OrderModal({ number, children }: { number: string; children: React.ReactNode }) {
  const router = useRouter();
  const open = usePathname() === `/orders/${number}`;
  const closing = useRef(false);
  // however it closed (X, Esc, the browser's Back, a link away): what is behind reads again, and
  // the keyboard goes back to the order it came from
  useEffect(() => {
    if (!open) return;
    closing.current = false;
    return () => {
      window.dispatchEvent(new Event(ORDERS_CHANGED));
      router.refresh();
      setTimeout(
        () =>
          document
            .querySelector<HTMLElement>(`a[href="/orders/${number}"]`)
            ?.focus({ preventScroll: true }),
        0,
      );
    };
  }, [open, number, router]);
  // a link inside the popup (the customer) leaves for its page: the popup does not follow
  if (!open) return null;
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        // a second press before the page is back must not go back twice
        if (next || closing.current) return;
        closing.current = true;
        router.back();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="h-[92dvh] max-h-[92dvh] gap-0 overflow-hidden bg-background p-0 sm:h-[min(860px,90dvh)] sm:w-[min(1080px,calc(100vw-48px))] sm:p-0"
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function OrderModalSkeleton() {
  return (
    <div className="grid gap-4 p-6" aria-busy>
      <DialogPrimitive.Title className="sr-only">…</DialogPrimitive.Title>
      <div className="h-8 w-56 animate-pulse rounded-button bg-field" />
      <div className="h-64 animate-pulse rounded-card bg-card" />
    </div>
  );
}
