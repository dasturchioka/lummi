import { redirect } from 'next/navigation';
import { PICKER_PAGE_SIZE, PickerView } from '@/components/picker/picker-view';
import { getAdminMessages } from '@/lib/i18n';
import { serverApi } from '@/lib/server-api';

/** «AI-подбор» (ADR 0066): the owner's switch, the AI spend and the history of picks. */
export default async function PickerPage() {
  const api = await serverApi();
  const res = await api.adminPicker.get({ query: { limit: PICKER_PAGE_SIZE } });
  if (res.status === 401) redirect('/login');
  if (res.status === 403) redirect('/'); // the owner's section
  if (res.status !== 200) throw new Error(`picker failed to load: ${res.status}`);
  const { language, t } = await getAdminMessages();
  return <PickerView t={t} language={language} initial={res.body} />;
}
