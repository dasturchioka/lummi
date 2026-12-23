import { redirect } from 'next/navigation';
import { NotificationsView } from '@/components/notifications/notifications-view';
import { getAdminMessages } from '@/lib/i18n';
import { serverApi } from '@/lib/server-api';

/** «Уведомления» (ADR 0054): what each scenario sent, and its wording. The owner's. */
export default async function NotificationsPage() {
  const api = await serverApi();
  const res = await api.notifications.overview();
  if (res.status === 401) redirect('/login');
  if (res.status === 403) redirect('/');
  if (res.status !== 200) throw new Error(`notifications failed to load: ${res.status}`);
  const { language } = await getAdminMessages();
  return <NotificationsView initial={res.body} language={language} />;
}
