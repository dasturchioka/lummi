import { auditLog, settings as settingsTable } from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { shopper } from './harness/orders';
import type { TestUser } from './harness/sign-init-data';
import { createTestApp, type StaffSession, type TestApp } from './harness/test-app';

/** Staff grant or take back points by hand (ADR 0049): a reason is required, it is audited, the balance never goes negative. */

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  t.edges.clock.set(new Date('2026-11-11T10:00:00Z'));
  await t.reset();
});

const ali: TestUser = { id: 91, first_name: 'Ali', language_code: 'ru' };

async function aliId() {
  const c = await shopper(t, ali, '+998901234567');
  const me = await c.me.get();
  if (me.status !== 200) throw new Error(`me ${me.status}`);
  return me.body.id;
}

describe('a manual adjustment', () => {
  it('grants points the customer can spend at once, and shows them in the history', async () => {
    const id = await aliId();
    const manager = await t.ownerSession();

    const res = await manager.client.admin.customers.adjustLoyalty({
      params: { id },
      body: { amount: 5_000, reason: 'Подарок за задержку доставки' },
    });
    expect(res.status).toBe(200);

    const page = await manager.client.admin.customers.loyalty({ params: { id } });
    if (page.status !== 200) throw new Error(`loyalty ${page.status}`);
    expect(page.body.balance).toEqual({ available: 5_000, pending: 0 });
    expect(page.body.history).toMatchObject([
      { kind: 'manual', amount: 5_000, reason: 'Подарок за задержку доставки' },
    ]);
    const audit = await t.db.select().from(auditLog);
    expect(audit.some((a) => a.action === 'loyalty.adjusted')).toBe(true);
  });

  it('needs a reason', async () => {
    const id = await aliId();
    const manager = await t.ownerSession();
    const res = await manager.client.admin.customers.adjustLoyalty({
      params: { id },
      body: { amount: 5_000, reason: '  ' },
    });
    expect(res.status).toBe(400);
  });

  it('takes points back but never below zero', async () => {
    const id = await aliId();
    const manager = await t.ownerSession();
    await manager.client.admin.customers.adjustLoyalty({
      params: { id },
      body: { amount: 5_000, reason: 'старт' },
    });

    const more = await manager.client.admin.customers.adjustLoyalty({
      params: { id },
      body: { amount: -5_001, reason: 'ошибочно' },
    });
    expect(more.status).toBe(409);
    const ok = await manager.client.admin.customers.adjustLoyalty({
      params: { id },
      body: { amount: -2_000, reason: 'ошибочно начислили' },
    });
    expect(ok.status).toBe(200);
    const page = await manager.client.admin.customers.loyalty({ params: { id } });
    if (page.status !== 200) throw new Error(`loyalty ${page.status}`);
    expect(page.body.balance.available).toBe(3_000);
  });
});

describe('who may change points by hand', () => {
  const adjust = (s: Pick<StaffSession, 'client'>, id: number) =>
    s.client.admin.customers.adjustLoyalty({
      params: { id },
      body: { amount: 1_000, reason: 'Проверка доступа' },
    });

  it('is the owner; a manager is refused until the owner switches it on, and again once off', async () => {
    const id = await aliId();
    const owner = await t.ownerSession();
    const manager = await t.managerSession();

    expect((await adjust(manager, id)).status).toBe(403);

    const on = await owner.client.admin.staff.setPointsAccess({
      params: { id: manager.staff.id },
      body: { allowed: true },
    });
    expect(on.status === 200 && on.body.canAdjustPoints).toBe(true);
    expect((await adjust(manager, id)).status).toBe(200);

    const off = await owner.client.admin.staff.setPointsAccess({
      params: { id: manager.staff.id },
      body: { allowed: false },
    });
    expect(off.status === 200 && off.body.canAdjustPoints).toBe(false);
    expect((await adjust(manager, id)).status).toBe(403);

    const log = await t.db.select().from(auditLog);
    expect(log.filter((a) => a.action === 'staff.points_access')).toHaveLength(2);
  });

  it("is the owner's call alone: a manager cannot grant it, not even to themselves", async () => {
    const manager = await t.managerSession();
    const res = await manager.client.admin.staff.setPointsAccess({
      params: { id: manager.staff.id },
      body: { allowed: true },
    });
    expect(res.status).toBe(403);
  });

  it('tells the page whether the Club is on and whether this member may adjust', async () => {
    const id = await aliId();
    const owner = await t.ownerSession();
    const manager = await t.managerSession();
    const read = async (s: Pick<StaffSession, 'client'>) => {
      const r = await s.client.admin.customers.loyalty({ params: { id } });
      if (r.status !== 200) throw new Error(`loyalty ${r.status}`);
      return r.body;
    };
    expect(await read(owner)).toMatchObject({ enabled: false, canAdjust: true });
    expect(await read(manager)).toMatchObject({ enabled: false, canAdjust: false });
    await t.db.insert(settingsTable).values({ key: 'loyalty.enabled', value: true });
    expect(await read(owner)).toMatchObject({ enabled: true });
  });
});
