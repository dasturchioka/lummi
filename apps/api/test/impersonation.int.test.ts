import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, eq } from '@lummi/db';
import { createTestApp, type TestApp } from './harness/test-app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(() => t.reset());

const TEMP = 'Temp-pass-0001';
const FINAL = 'Final-pass-0002';

const cookieNamed = (res: { headers: Headers }, name: string) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0] ?? '')
    .find((c) => c.startsWith(`${name}=`));

/** A manager past the forced change. */
async function readyManager(owner: Awaited<ReturnType<TestApp['ownerSession']>>) {
  const added = await owner.client.admin.staff.create({
    body: { name: 'Dilnoza', login: 'dilnoza', password: TEMP },
  });
  if (added.status !== 201) throw new Error('add');
  const login = await t.client.admin.passwordLogin({ body: { login: 'dilnoza', password: TEMP } });
  const cookie = cookieNamed(login, 'lummi_admin') ?? '';
  const client = t.withCookie(cookie);
  await client.admin.changePassword({ body: { newPassword: FINAL } });
  return { id: added.body.id, client };
}

describe('«Войти как сотрудник»', () => {
  it('an owner enters a manager panel, the owner session is kept aside, and the way back restores it; both steps are audited', async () => {
    const owner = await t.ownerSession();
    const manager = await readyManager(owner);

    const entered = await owner.client.admin.staff.impersonate({ params: { id: manager.id } });
    expect(entered.status).toBe(200);
    expect(entered.body).toMatchObject({ id: manager.id, role: 'manager' });
    const asManager = cookieNamed(entered, 'lummi_admin');
    const ownerAside = cookieNamed(entered, 'lummi_admin_owner');
    expect(asManager).toBeTruthy();
    expect(ownerAside).toBeTruthy();
    expect(entered.headers.getSetCookie().join(';')).toMatch(/HttpOnly/i);

    const inside = t.withCookie(`${asManager}; ${ownerAside}`);
    expect((await inside.admin.me()).body).toMatchObject({ id: manager.id, role: 'manager' });
    // inside a manager's panel the owner-only endpoints are closed, as for the manager
    expect((await inside.admin.staff.list()).status).toBe(403);

    const back = await inside.admin.stopImpersonation();
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ id: owner.staff.id, role: 'owner' });
    expect(cookieNamed(back, 'lummi_admin')).toBe(
      ownerAside?.replace('lummi_admin_owner', 'lummi_admin'),
    );
    // the manager's session is over, the owner's works again
    expect((await t.withCookie(asManager ?? '').admin.me()).status).toBe(401);
    const restored = t.withCookie(cookieNamed(back, 'lummi_admin') ?? '');
    expect((await restored.admin.staff.list()).status).toBe(200);

    const started = await t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'staff.impersonation_started'));
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({ actorType: 'staff', actorId: owner.staff.id });
    expect(started[0]?.targetId).toBe(String(manager.id));
    const ended = await t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'staff.impersonation_ended'));
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ actorType: 'staff', actorId: owner.staff.id });
  });

  it('what the owner does inside is logged as the manager, marked as the owner', async () => {
    const owner = await t.ownerSession();
    const manager = await readyManager(owner);
    const entered = await owner.client.admin.staff.impersonate({ params: { id: manager.id } });
    const asManager = cookieNamed(entered, 'lummi_admin') ?? '';
    // the mark is the session's own: dropping the owner cookie does not take it off
    const res = await t
      .withCookie(asManager)
      .admin.changePassword({ body: { currentPassword: FINAL, newPassword: `${FINAL}-new` } });
    expect(res.status).toBe(200);
    const rows = await t.db.select().from(auditLog).where(eq(auditLog.actorId, manager.id));
    const marked = rows.filter(
      (r) => (r.payload as { openedBy?: number }).openedBy === owner.staff.id,
    );
    expect(marked).toHaveLength(1);
  });

  it('refuses a manager still on a temporary password, a switched-off one, an owner, an unknown id and a manager asking', async () => {
    const owner = await t.ownerSession();
    const temp = await owner.client.admin.staff.create({
      body: { name: 'Temp', login: 'temp', password: TEMP },
    });
    if (temp.status !== 201) throw new Error('add');
    expect(
      (await owner.client.admin.staff.impersonate({ params: { id: temp.body.id } })).status,
    ).toBe(409);

    const ready = await readyManager(owner);
    await owner.client.admin.staff.update({ params: { id: ready.id }, body: { active: false } });
    expect((await owner.client.admin.staff.impersonate({ params: { id: ready.id } })).status).toBe(
      409,
    );
    expect(
      (await owner.client.admin.staff.impersonate({ params: { id: owner.staff.id } })).status,
    ).toBe(409);
    expect((await owner.client.admin.staff.impersonate({ params: { id: 99999 } })).status).toBe(
      404,
    );

    const mgr = await t.managerSession();
    expect((await mgr.client.admin.staff.impersonate({ params: { id: ready.id } })).status).toBe(
      403,
    );
    expect(
      await t.db.select().from(auditLog).where(eq(auditLog.action, 'staff.impersonation_started')),
    ).toHaveLength(0);
  });

  it('the way back without an owner session clears the cookies and asks for a new sign-in', async () => {
    const owner = await t.ownerSession();
    const manager = await readyManager(owner);
    const entered = await owner.client.admin.staff.impersonate({ params: { id: manager.id } });
    const asManager = cookieNamed(entered, 'lummi_admin') ?? '';
    // no owner cookie, or one that no longer opens anything
    for (const extra of ['', '; lummi_admin_owner=gone']) {
      const res = await t.withCookie(`${asManager}${extra}`).admin.stopImpersonation();
      expect(res.status).toBe(401);
    }
  });

  it('signing out inside the manager panel ends the owner session as well', async () => {
    const owner = await t.ownerSession();
    const manager = await readyManager(owner);
    const entered = await owner.client.admin.staff.impersonate({ params: { id: manager.id } });
    const asManager = cookieNamed(entered, 'lummi_admin');
    const aside = cookieNamed(entered, 'lummi_admin_owner');
    const out = await t.withCookie(`${asManager}; ${aside}`).admin.logout();
    expect(out.status).toBe(200);
    const ownerToken = (aside ?? '').replace('lummi_admin_owner=', 'lummi_admin=');
    expect((await t.withCookie(ownerToken).admin.me()).status).toBe(401);
  });
});
