import { redirect } from 'next/navigation';
import { ClubCodes } from '@/components/club/club-codes';
import { getAdminMessages } from '@/lib/i18n';
import { serverApi } from '@/lib/server-api';

export default async function ClubCodesPage() {
  const api = await serverApi();
  const res = await api.club.codes();
  if (res.status === 401) redirect('/login');
  if (res.status === 403) redirect('/'); // the Uzum codes are the owner's
  if (res.status !== 200) throw new Error(`club codes failed to load: ${res.status}`);
  const { language, t } = await getAdminMessages();
  return <ClubCodes initial={res.body.items} language={language} t={t} />;
}
