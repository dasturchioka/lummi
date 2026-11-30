import { redirect } from 'next/navigation';
import { McpView } from '@/components/mcp-view';
import { getAdminMessages } from '@/lib/i18n';
import { serverApi } from '@/lib/server-api';

/** Owner only (ADR 0045): connect Claude to the shop, switch it off, end a connection. */
export default async function ClaudePage() {
  const api = await serverApi();
  const res = await api.mcp.get();
  if (res.status === 401) redirect('/login');
  if (res.status === 403) redirect('/');
  if (res.status !== 200) throw new Error(`mcp failed to load: ${res.status}`);
  const { t } = await getAdminMessages();
  return <McpView state={res.body} t={t} />;
}
