import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ImpersonationBar } from '@/components/impersonation-bar';
import { PanelShell } from '@/components/shell/panel-shell';
import { getAdminMessages } from '@/lib/i18n';
import { getMe } from '@/lib/server-api';
import { fill } from '@lummi/i18n';

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (me.status !== 200) redirect('/login');
  // a temporary password: nothing but «Смените пароль» until it is changed (ADR 0038)
  if (me.body.mustChangePassword) redirect('/change-password');
  const { language, t } = await getAdminMessages();
  // the owner's own session is kept aside while they are in a manager's panel
  const impersonating = (await cookies()).has('lummi_admin_owner');
  return (
    <PanelShell member={me.body} language={language} t={t}>
      {children}
      {impersonating && (
        <ImpersonationBar
          text={fill(t.staff.impersonating, { name: me.body.name })}
          back={t.staff.impersonateBack}
        />
      )}
    </PanelShell>
  );
}
