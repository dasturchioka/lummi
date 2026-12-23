import { redirect } from 'next/navigation';
import { MarketingSpendView } from '@/components/marketing-spend/marketing-spend-view';
import { boxSetsOf } from '@/lib/box-sets';
import { getAdminMessages } from '@/lib/i18n';
import { serverApi } from '@/lib/server-api';

/** «Маркетинговые расходы» (ADR 0059): campaigns with a budget, expenses, gifts to bloggers. Owner. */
export default async function MarketingSpendPage() {
  const api = await serverApi();
  const [campaigns, expenses, links, promos, frs, sets] = await Promise.all([
    api.marketing.campaigns(),
    api.marketing.expenses({ query: {} }),
    api.campaignLinks.list(),
    api.promoCodes.list(),
    api.catalog.fragrances.list({ query: {} }),
    api.sets.list(),
  ]);
  for (const r of [campaigns, expenses]) {
    if (r.status === 401) redirect('/login');
    if (r.status === 403) redirect('/');
  }
  if (campaigns.status !== 200 || expenses.status !== 200)
    throw new Error('marketing spend failed to load');
  const { language } = await getAdminMessages();
  return (
    <MarketingSpendView
      language={language}
      initialCampaigns={campaigns.body.items}
      initialExpenses={expenses.body}
      links={links.status === 200 ? links.body.map((l) => ({ id: l.id, code: l.code })) : []}
      promos={promos.status === 200 ? promos.body.map((p) => ({ id: p.id, code: p.code })) : []}
      sets={sets.status === 200 ? boxSetsOf(sets.body, language) : []}
      fragrances={frs.status === 200 ? frs.body.map((f) => ({ id: f.id, name: f.name })) : []}
    />
  );
}
