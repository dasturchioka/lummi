import { redirect } from 'next/navigation';
import { HolidaysView } from '@/components/holidays/holidays-view';
import { getAdminMessages } from '@/lib/i18n';
import { serverApi } from '@/lib/server-api';

/** «Праздники» (ADR 0056): holiday campaigns with a personal code per customer. The owner's. */
export default async function HolidaysPage() {
  const api = await serverApi();
  const res = await api.holidays.list();
  if (res.status === 401) redirect('/login');
  if (res.status === 403) redirect('/');
  if (res.status !== 200) throw new Error(`holidays failed to load: ${res.status}`);
  const { language } = await getAdminMessages();
  return <HolidaysView initial={res.body.items} language={language} />;
}
