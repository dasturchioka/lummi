import { financeReportQuerySchema, type FinanceReportQuery } from '@lummi/contracts';
import { redirect } from 'next/navigation';
import { FinanceReportView } from '@/components/reports/finance-report';
import { getAdminMessages } from '@/lib/i18n';
import { readFilters, type Search } from '@/lib/list-page';
import { serverApi } from '@/lib/server-api';

const KEYS = ['from', 'to'] as const;

export default async function FinanceReportPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const asked = readFilters(
    await searchParams,
    financeReportQuerySchema.shape,
    KEYS,
  ) as FinanceReportQuery;
  const api = await serverApi();
  let res = await api.finance.report({ query: asked });
  // a range that runs backwards or passes a year: say so over the default range
  const invalid = res.status === 400;
  if (invalid) res = await api.finance.report({ query: {} });
  if (res.status === 401) redirect('/login');
  if (res.status === 403) redirect('/'); // the owner's figures
  if (res.status !== 200) throw new Error(`finance report failed to load: ${res.status}`);
  const { language, t } = await getAdminMessages();
  return (
    <FinanceReportView t={t} language={language} data={res.body} asked={asked} invalid={invalid} />
  );
}
