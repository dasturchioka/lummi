'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { usePathname, useRouter } from 'next/navigation';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { ORDERS_CHANGED } from './orders-events';

/**
 * The popup an order opens in over the board (full screen on phones). Closing goes back, so the
 * board keeps its scroll and filters, and asks it for a fresh read.
 */
export function OrderModal({ number, children }: { number: string; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  // a link inside the popup (the customer) leaves for its page: the popup does not follow
  if (pathname !== `/orders/${number}`) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (open) return;
        router.back();
        window.dispatchEvent(new Event(ORDERS_CHANGED));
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
