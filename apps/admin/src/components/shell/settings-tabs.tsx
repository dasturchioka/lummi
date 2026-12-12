'use client';

import type { StaffDto } from '@lummi/contracts';
import { usePathname } from 'next/navigation';
import { TabLinks } from '@/components/tab-links';
import type { AdminMessages } from '@/lib/i18n';
import { isActive, navFor } from '@/lib/nav';

/** The «Настройки» tabs, shown on each of the pages they open. */
export function SettingsTabs({ role, t }: { role: StaffDto['role']; t: AdminMessages }) {
  const pathname = usePathname();
  const tabs = navFor(role)
    .flatMap((g) => g.items)
    .find((i) => i.key === 'settings')?.tabs;
  const current = tabs?.find((i) => i.href && isActive(i.href, pathname));
  if (!tabs || !current) return null;
  return (
    <div className="max-w-full overflow-x-auto">
      <TabLinks
        label={t.nav.settings}
        current={current.key}
        items={tabs.map((i) => ({
          key: i.key,
          href: i.href ?? '',
          label: i.key === 'settings' ? t.nav.general : t.nav[i.key],
        }))}
      />
    </div>
  );
}
