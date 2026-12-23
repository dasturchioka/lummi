'use client';

import { usePathname, useRouter } from 'next/navigation';
import { isOpen } from '@/components/ui/date-input';
import { useVisiblePoll } from '@/lib/use-visible-poll';

/** Someone is typing, choosing or answering a dialog: the page must not move under them. */
export function isBusy(doc: Document = document) {
  const el = doc.activeElement;
  if (el?.matches('input, textarea, select, [contenteditable="true"]')) return true;
  // a closed date grid is a popover that stays in the page: only an open one counts
  if (doc.querySelector('[role="dialog"]:not([popover]), [role="alertdialog"]')) return true;
  return Array.from(doc.querySelectorAll('[popover]')).some(isOpen);
}

/**
 * Keeps every server-rendered panel page current: its data is asked for again every 10 s while
 * the tab is visible, and on focus. Client state (filters, drafts, scroll) is kept. Not while
 * offline, where a refresh would swap the page for the error state; the Home polls by itself.
 */
export function AutoRefresh() {
  const pathname = usePathname();
  const router = useRouter();
  useVisiblePoll(() => {
    if (pathname !== '/' && navigator.onLine && !isBusy()) router.refresh();
  });
  return null;
}
