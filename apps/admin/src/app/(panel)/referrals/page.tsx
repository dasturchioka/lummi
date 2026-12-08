import { adminReferralsQuerySchema } from '@lummi/contracts';
import { redirect } from 'next/navigation';
import {
  ReferralsView,
  REFERRALS_PAGE_SIZE,
  type ReferralsTab,
} from '@/components/referrals/referrals-view';
import { getAdminMessages } from '@/lib/i18n';
import { clampPage, readPage, type Search } from '@/lib/list-page';
import { serverApi } from '@/lib/server-api';

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** «Рефералы» (ADR 0053): the invitations and the attempts the protection refused, newest first. */
export default async function ReferralsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const tab: ReferralsTab = first(sp.view) === 'attempts' ? 'attempts' : 'invites';
  const page = readPage(sp);
  const api = await serverApi();
  const res = await api.referrals.list({
    query: adminReferralsQuerySchema.parse({
      limit: REFERRALS_PAGE_SIZE,
      offset: (page - 1) * REFERRALS_PAGE_SIZE,
    }),
  });
  if (res.status === 401) redirect('/login');
  if (res.status === 403) redirect('/');
  if (res.status !== 200) throw new Error(`referrals failed to load: ${res.status}`);
  const total = tab === 'attempts' ? res.body.attempts.total : res.body.referrals.total;
  clampPage(
    '/referrals',
    tab === 'attempts' ? { view: 'attempts' } : {},
    page,
    total,
    REFERRALS_PAGE_SIZE,
  );
  const { language, t } = await getAdminMessages();
  return <ReferralsView t={t} language={language} data={res.body} tab={tab} page={page} />;
}
