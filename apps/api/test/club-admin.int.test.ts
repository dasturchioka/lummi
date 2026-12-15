import {
  auditLog,
  certificateCodes,
  certificates,
  eq,
  pointsEntries,
  pointsLots,
  settings,
} from '@lummi/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { shopper } from './harness/orders';
import { createTestApp, type TestApp } from './harness/test-app';

/** The owner's «Loyalty»: a customer's points, a manual move, the Uzum codes (ADR 0050). */
let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  t.edges.clock.set(new Date('2026-12-08T10:00:00Z'));
  await t.reset();
  await t.seedCatalog();
});

const DAY = 86_400_000;
const inDays = (n: number) => new Date(t.edges.clock.now().getTime() + n * DAY);
const setting = (key: string, value: unknown) =>
  t.db
    .insert(settings)
    .values({ key, value, updatedAt: new Date('2026-12-01T00:00:00Z') })
    .onConflictDoUpdate({ target: settings.key, set: { value } });

async function customer(clubOn = true) {
  if (clubOn) await setting('club.enabled', true);
  const c = await shopper(t, { id: 601, first_name: 'Ali', language_code: 'ru' }, '998903334455');
  const me = await c.me.get();
  if (me.status !== 200) throw new Error('me');
  // drop the welcome lot so balances in the tests are the ones the test writes
  await t.db.delete(pointsEntries);
  await t.db.delete(pointsLots);
  return me.body.id;
}
async function lot(id: number, amount: number, expiresInDays: number, availableInDays = 0) {
  const [row] = await t.db
    .insert(pointsLots)
    .values({
      customerId: id,
      kind: 'manual',
      amount,
      remaining: amount,
      availableAt: inDays(availableInDays),
      expiresAt: inDays(expiresInDays),
    })
    .returning();
  return row!;
}
const audits = (action: string) => t.db.select().from(auditLog).where(eq(auditLog.action, action));

describe('guards', () => {
  it('401 without a session, 403 for a manager, on every route', async () => {
    const manager = await t.managerSession();
    for (const who of [t.client, manager.client]) {
      const expected = who === t.client ? 401 : 403;
      expect((await who.admin.club.customer({ params: { id: 1 } })).status).toBe(expected);
      expect(
        (await who.admin.club.adjust({ params: { id: 1 }, body: { delta: 5, reason: 'test' } }))
          .status,
      ).toBe(expected);
      expect((await who.admin.club.codes()).status).toBe(expected);
      expect(
        (
          await who.admin.club.createCode({
            body: { code: 'ABC', amount: 1000, validDays: 10, activationLimit: 1, active: true },
          })
        ).status,
      ).toBe(expected);
    }
  });
});

describe('GET /admin/customers/:id/club', () => {
  it('404 for an unknown customer', async () => {
    const owner = await t.ownerSession();
    expect((await owner.client.admin.club.customer({ params: { id: 999 } })).status).toBe(404);
  });

  it('shows the lots newest first and the customer’s own club read, even with the Club off', async () => {
    const id = await customer(false);
    await lot(id, 10_000, 100);
    await lot(id, 5_000, 50);
    const owner = await t.ownerSession();
    const res = await owner.client.admin.club.customer({ params: { id } });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.body.club.enabled).toBe(false);
    expect(res.body.lots.map((l) => l.amount)).toEqual([5_000, 10_000]);
    expect(res.body.lots[0]).toMatchObject({ kind: 'manual', orderNumber: null });
  });
});

describe('POST /admin/customers/:id/points', () => {
  it('adds a manual lot usable now, ending after club.pointsTtlDays, with an adjust entry and an audit row', async () => {
    const id = await customer();
    const owner = await t.ownerSession();
    const res = await owner.client.admin.club.adjust({
      params: { id },
      body: { delta: 20_000, reason: 'compensation' },
    });
    expect(res.status).toBe(200);
    if (res.status !== 200) return;
    expect(res.body.club.balance.usable).toBe(20_000);
    expect(res.body.lots).toMatchObject([{ kind: 'manual', amount: 20_000, remaining: 20_000 }]);
    const [l] = await t.db.select().from(pointsLots);
    const ttl = (l!.expiresAt.getTime() - l!.availableAt.getTime()) / DAY;
    expect(ttl).toBeGreaterThan(0);
    const [e] = await t.db.select().from(pointsEntries);
    expect(e).toMatchObject({
      kind: 'adjust',
      delta: 20_000,
      lotId: l!.id,
      reason: 'compensation',
      actorType: 'staff',
      actorId: owner.staff.id,
    });
    const [a] = await audits('club.points_adjusted');
    expect(a).toMatchObject({ actorType: 'staff', actorId: owner.staff.id, targetId: String(id) });
    expect(a!.payload).toMatchObject({ delta: 20_000, reason: 'compensation' });
  });

  it('takes from the lot ending first, then the next, one entry per lot', async () => {
    const id = await customer();
    const late = await lot(id, 10_000, 100);
    const soon = await lot(id, 4_000, 20);
    const owner = await t.ownerSession();
    const res = await owner.client.admin.club.adjust({
      params: { id },
      body: { delta: -6_000, reason: 'mistake' },
    });
    expect(res.status).toBe(200);
    const lots = await t.db.select().from(pointsLots).orderBy(pointsLots.id);
    expect(lots.find((l) => l.id === soon.id)!.remaining).toBe(0);
    expect(lots.find((l) => l.id === late.id)!.remaining).toBe(8_000);
    const entries = await t.db.select().from(pointsEntries).orderBy(pointsEntries.id);
    expect(entries.map((e) => [e.lotId, e.delta, e.kind, e.reason])).toEqual([
      [soon.id, -4_000, 'adjust', 'mistake'],
      [late.id, -2_000, 'adjust', 'mistake'],
    ]);
    if (res.status === 200) expect(res.body.club.balance.usable).toBe(8_000);
    expect(await audits('club.points_adjusted')).toHaveLength(1);
  });

  it('409 insufficient_points and nothing changes when the take is more than the usable balance', async () => {
    const id = await customer();
    await lot(id, 3_000, 30);
    await lot(id, 9_000, 30, 5); // not arrived yet: not usable
    const expired = await lot(id, 9_000, -1, -10); // ended
    const owner = await t.ownerSession();
    const res = await owner.client.admin.club.adjust({
      params: { id },
      body: { delta: -3_001, reason: 'too much' },
    });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ code: 'insufficient_points' });
    expect((await t.db.select().from(pointsLots)).map((l) => l.remaining).sort()).toEqual(
      [3_000, 9_000, 9_000].sort(),
    );
    expect(expired.remaining).toBe(9_000);
    expect(await t.db.select().from(pointsEntries)).toHaveLength(0);
    expect(await audits('club.points_adjusted')).toHaveLength(0);
  });

  it('409 club_off when the Club is off, and 404 for an unknown customer', async () => {
    const id = await customer(false);
    const owner = await t.ownerSession();
    const res = await owner.client.admin.club.adjust({
      params: { id },
      body: { delta: 100, reason: 'try' },
    });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ code: 'club_off' });
    expect(await t.db.select().from(pointsLots)).toHaveLength(0);
    const gone = await owner.client.admin.club.adjust({
      params: { id: 9999 },
      body: { delta: 100, reason: 'try' },
    });
    expect(gone.status).toBe(404);
  });

  it('refuses a zero delta or a blank reason before the service is reached', async () => {
    const id = await customer();
    const owner = await t.ownerSession();
    await expect(
      owner.client.admin.club.adjust({ params: { id }, body: { delta: 0, reason: 'zero' } }),
    ).rejects.toThrow(/400/);
    await expect(
      owner.client.admin.club.adjust({ params: { id }, body: { delta: 5, reason: ' ' } }),
    ).rejects.toThrow(/400/);
    expect(await t.db.select().from(pointsLots)).toHaveLength(0);
  });
});

describe('Uzum card codes', () => {
  const body = { code: 'lummi50', amount: 50_000, validDays: 30, activationLimit: 5, active: true };

  it('creates (upper case), lists newest first, and audits', async () => {
    const owner = await t.ownerSession();
    const made = await owner.client.admin.club.createCode({ body });
    expect(made.status).toBe(201);
    if (made.status !== 201) return;
    expect(made.body).toMatchObject({
      code: 'LUMMI50',
      amount: 50_000,
      activations: 0,
      active: true,
    });
    await owner.client.admin.club.createCode({ body: { ...body, code: 'SECOND' } });
    const list = await owner.client.admin.club.codes();
    expect(list.status).toBe(200);
    if (list.status === 200)
      expect(list.body.items.map((c) => c.code)).toEqual(['SECOND', 'LUMMI50']);
    const [a] = await audits('club.code_created');
    expect(a).toMatchObject({ actorType: 'staff', actorId: owner.staff.id });
    expect(a!.payload).toMatchObject({ code: 'LUMMI50', amount: 50_000 });
  });

  it('409 code_taken for a duplicate, whatever the case', async () => {
    const owner = await t.ownerSession();
    await owner.client.admin.club.createCode({ body });
    const again = await owner.client.admin.club.createCode({ body: { ...body, code: 'Lummi50' } });
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ code: 'code_taken' });
    expect(await t.db.select().from(certificateCodes)).toHaveLength(1);
  });

  it('updates the terms and audits; issued certificates keep theirs', async () => {
    const owner = await t.ownerSession();
    const made = await owner.client.admin.club.createCode({ body });
    if (made.status !== 201) throw new Error('create');
    const id = await customer();
    const [cert] = await t.db
      .insert(certificates)
      .values({
        customerId: id,
        source: 'uzum_code',
        codeId: made.body.id,
        amount: 50_000,
        issuedAt: t.edges.clock.now(),
        expiresAt: inDays(30),
      })
      .returning();
    const res = await owner.client.admin.club.updateCode({
      params: { id: made.body.id },
      body: { ...body, amount: 70_000, validDays: 10, activationLimit: 9, active: false },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      amount: 70_000,
      validDays: 10,
      activationLimit: 9,
      active: false,
    });
    const [kept] = await t.db.select().from(certificates).where(eq(certificates.id, cert!.id));
    expect(kept).toMatchObject({ amount: 50_000 });
    expect(kept!.expiresAt.getTime()).toBe(cert!.expiresAt.getTime());
    const [a] = await audits('club.code_updated');
    expect(a).toMatchObject({ actorId: owner.staff.id, targetId: String(made.body.id) });
  });

  it('422 invalid when the limit goes below the activations; 404 for an unknown id', async () => {
    const owner = await t.ownerSession();
    const made = await owner.client.admin.club.createCode({ body });
    if (made.status !== 201) throw new Error('create');
    await t.db.update(certificateCodes).set({ activations: 3 });
    const low = await owner.client.admin.club.updateCode({
      params: { id: made.body.id },
      body: { ...body, activationLimit: 2 },
    });
    expect(low.status).toBe(422);
    expect(low.body).toEqual({ code: 'invalid' });
    const same = await owner.client.admin.club.updateCode({
      params: { id: made.body.id },
      body: { ...body, activationLimit: 3 },
    });
    expect(same.status).toBe(200);
    expect((await owner.client.admin.club.updateCode({ params: { id: 999 }, body })).status).toBe(
      404,
    );
    expect(await audits('club.code_updated')).toHaveLength(1);
  });
});
