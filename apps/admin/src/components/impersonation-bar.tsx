'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { browserApi } from '@/lib/api';

/**
 * «Войти как сотрудник» (owner → a manager's panel): a pill on the bottom edge that says whose
 * panel this is and gets the owner back to their own. A full reload, so every server-rendered
 * screen is read again under the restored session. Without the owner's session left (it ended
 * meanwhile) the way back is the login page.
 */
export function ImpersonationBar({ text, back }: { text: string; back: string }) {
  const [pending, setPending] = useState(false);
  return (
    <div className="fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
      <div className="flex max-w-full items-center gap-3 rounded-full bg-foreground py-1.5 pr-1.5 pl-4 text-[13.5px] text-background">
        <span className="min-w-0 truncate">{text}</span>
        <Button
          size="sm"
          variant="outline"
          className="shrink-0 rounded-full border-background/30 bg-transparent text-background hover:bg-background/10"
          loading={pending}
          onClick={async () => {
            setPending(true);
            const res = await browserApi.stopImpersonation().catch(() => null);
            window.location.assign(res?.status === 200 ? '/' : '/login');
          }}
        >
          {back}
        </Button>
      </div>
    </div>
  );
}
