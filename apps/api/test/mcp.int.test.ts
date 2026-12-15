import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createHash, randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, discoverySet, eq, mcpFileLinks, settings, staffSessions } from '@lummi/db';
import { createTestApp, type StaffSession, type TestApp } from './harness/test-app';

const PUBLIC = 'https://admin.lummi.test';
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const TEMP = 'Temp-pass-0001';
const FINAL = 'Final-pass-0002';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ PUBLIC_API_URL: PUBLIC });
});
afterAll(() => t.close());
beforeEach(() => t.reset());

const url = (path: string) => `${t.baseUrl}${path}`;
const form = (data: Record<string, string>) => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(data).toString(),
  redirect: 'manual' as const,
});

/** A member added by the owner who signed in once and set a real password. */
async function member(owner: StaffSession, login: string, role: 'owner' | 'manager') {
  const added = await owner.client.admin.staff.create({
    body: { name: login, login, password: TEMP, role },
  });
  if (added.status !== 201) throw new Error(`add ${login}: ${added.status}`);
  const signed = await t.client.admin.passwordLogin({ body: { login, password: TEMP } });
  const client = t.withCookie((signed.headers.get('set-cookie') ?? '').split(';')[0] ?? '');
  const changed = await client.admin.changePassword({ body: { newPassword: FINAL } });
  if (changed.status !== 200) throw new Error(`password ${login}: ${changed.status}`);
  return added.body;
}

async function register(extra: Record<string, unknown> = {}) {
  const res = await fetch(url('/oauth/register'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: [REDIRECT], ...extra }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { client_id: string; client_secret?: string };
}

function pkce() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

async function authorize(clientId: string, challenge: string, login: string, password: string) {
  return fetch(
    url('/oauth/authorize'),
    form({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'st-1',
      resource: `${PUBLIC}/mcp`,
      login,
      password,
    }),
  );
}

async function token(data: Record<string, string>) {
  const res = await fetch(url('/oauth/token'), form(data));
  return { status: res.status, body: (await res.json()) as Record<string, string> };
}

/** The whole sign-in as Claude does it: register, authorize, trade the code. */
async function connect(login = 'fayzali') {
  const { client_id } = await register();
  const { verifier, challenge } = pkce();
  const res = await authorize(client_id, challenge, login, FINAL);
  expect(res.status).toBe(302);
  const code = new URL(res.headers.get('location') ?? '').searchParams.get('code') ?? '';
  const out = await token({
    grant_type: 'authorization_code',
    client_id,
    code,
    redirect_uri: REDIRECT,
    code_verifier: verifier,
  });
  expect(out.status).toBe(200);
  return { clientId: client_id, ...out.body } as Record<string, string> & { clientId: string };
}

async function mcpClient(accessToken: string) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url('/mcp')), {
      requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
    }),
  );
  return client;
}

const text = (r: unknown) =>
  ((r as { content: { type: string; text: string }[] }).content[0]?.text ?? '') as string;

describe('MCP over OAuth (ADR 0045)', () => {
  it('publishes the protected resource and authorization server metadata', async () => {
    const prm = await (await fetch(url('/.well-known/oauth-protected-resource/mcp'))).json();
    expect(prm).toMatchObject({ resource: `${PUBLIC}/mcp`, authorization_servers: [PUBLIC] });
    const as = await (await fetch(url('/.well-known/oauth-authorization-server'))).json();
    expect(as).toMatchObject({
      issuer: PUBLIC,
      authorization_endpoint: `${PUBLIC}/oauth/authorize`,
      token_endpoint: `${PUBLIC}/oauth/token`,
      registration_endpoint: `${PUBLIC}/oauth/register`,
      code_challenge_methods_supported: ['S256'],
    });
    const unauth = await fetch(url('/mcp'), { method: 'POST' });
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('www-authenticate')).toContain(
      `resource_metadata="${PUBLIC}/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  it('refuses redirect URIs that are not https or loopback', async () => {
    const res = await fetch(url('/oauth/register'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ redirect_uris: ['http://evil.example/cb'] }),
    });
    expect(res.status).toBe(400);
  });

  it('an owner signs in on the page and Claude gets a token; a manager is refused', async () => {
    const owner = await t.ownerSession();
    await member(owner, 'fayzali', 'owner');
    await member(owner, 'dilnoza', 'manager');
    const { client_id } = await register();
    const { challenge } = pkce();

    const page = await fetch(
      url(
        `/oauth/authorize?response_type=code&client_id=${client_id}&redirect_uri=${encodeURIComponent(REDIRECT)}&code_challenge=${challenge}&code_challenge_method=S256&state=x`,
      ),
    );
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('name="password"');

    expect((await authorize(client_id, challenge, 'fayzali', 'wrong-pass-0000')).status).toBe(401);
    const manager = await authorize(client_id, challenge, 'dilnoza', FINAL);
    expect(manager.status).toBe(403);

    const ok = await authorize(client_id, challenge, 'fayzali', FINAL);
    expect(ok.status).toBe(302);
    const back = new URL(ok.headers.get('location') ?? '');
    expect(`${back.origin}${back.pathname}`).toBe(REDIRECT);
    expect(back.searchParams.get('state')).toBe('st-1');
    expect(back.searchParams.get('iss')).toBe(PUBLIC);
    expect(back.searchParams.get('code')).toBeTruthy();

    const actions = (await t.db.select().from(auditLog)).map((a) => a.action);
    expect(actions).toContain('mcp.connected');
    expect(actions).toContain('mcp.refused');
  });

  it('a code needs the PKCE verifier and works once', async () => {
    const owner = await t.ownerSession();
    await member(owner, 'fayzali', 'owner');
    const { client_id } = await register();
    const { verifier, challenge } = pkce();
    const res = await authorize(client_id, challenge, 'fayzali', FINAL);
    const code = new URL(res.headers.get('location') ?? '').searchParams.get('code') ?? '';
    const trade = (v: string) =>
      token({
        grant_type: 'authorization_code',
        client_id,
        code,
        redirect_uri: REDIRECT,
        code_verifier: v,
      });
    expect((await trade(pkce().verifier)).body.error).toBe('invalid_grant');
    const good = await trade(verifier);
    expect(good.status).toBe(200);
    expect(good.body).toMatchObject({ token_type: 'Bearer', expires_in: 3600 });
    expect((await trade(verifier)).body.error).toBe('invalid_grant');
  });

  it('a confidential client must show its secret', async () => {
    const owner = await t.ownerSession();
    await member(owner, 'fayzali', 'owner');
    const { client_id, client_secret } = await register({
      token_endpoint_auth_method: 'client_secret_post',
    });
    expect(client_secret).toBeTruthy();
    const { verifier, challenge } = pkce();
    const res = await authorize(client_id, challenge, 'fayzali', FINAL);
    const code = new URL(res.headers.get('location') ?? '').searchParams.get('code') ?? '';
    const base = {
      grant_type: 'authorization_code',
      client_id,
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    };
    expect((await token(base)).status).toBe(401);
    expect((await token({ ...base, client_secret: client_secret as string })).status).toBe(200);
  });

  it('lists the admin routes as tools and runs them as the owner, marked via mcp in the audit', async () => {
    const owner = await t.ownerSession();
    const fayzali = await member(owner, 'fayzali', 'owner');
    const tokens = await connect();
    const client = await mcpClient(tokens.access_token as string);

    const { tools } = await client.listTools();
    const names = tools.map((x) => x.name);
    expect(names).toEqual(
      expect.arrayContaining(['home', 'orders_list', 'orders_cancel', 'settings_update']),
    );
    expect(names).not.toContain('password_login');
    expect(names).not.toContain('change_password');
    const cancel = tools.find((x) => x.name === 'orders_cancel');
    expect(cancel?.annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false });
    // no second yes on top of the client's own approval prompt (the owner, 2026-12-02)
    expect(cancel?.inputSchema.required ?? []).not.toContain('confirm');

    const me = await client.callTool({ name: 'me', arguments: {} });
    expect(me.isError).toBeFalsy();
    expect(JSON.parse(text(me))).toMatchObject({ id: fayzali.id, role: 'owner' });

    const args = { key: 'receipts.maxUploadMb', body: { value: 7 } };
    const done = await client.callTool({ name: 'settings_update', arguments: args });
    expect(done.isError).toBeFalsy();
    const [row] = await t.db
      .select()
      .from(settings)
      .where(eq(settings.key, 'receipts.maxUploadMb'));
    expect(row?.value).toBe(7);
    const [entry] = await t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'setting.changed'));
    expect(entry).toMatchObject({ actorType: 'staff', actorId: fayzali.id });
    expect((entry?.payload as { channel?: string }).channel).toBe('mcp');

    // an API refusal comes back as a tool error with its status and code
    const missing = await client.callTool({ name: 'orders_get', arguments: { number: 999999 } });
    expect(missing.isError).toBe(true);
    expect(text(missing)).toContain('HTTP 404');
    await client.close();
  });

  it('serves 2025-era clients (plain JSON-RPC, no session) as Claude.ai sends them', async () => {
    const owner = await t.ownerSession();
    await member(owner, 'fayzali', 'owner');
    const tokens = await connect();
    const rpc = async (id: number, method: string, params: Record<string, unknown> = {}) => {
      const res = await fetch(url('/mcp'), {
        method: 'POST',
        headers: {
          authorization: `Bearer ${tokens.access_token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-06-18',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      });
      expect(res.status).toBe(200);
      const raw = await res.text();
      // a JSON body, or one SSE `data:` event
      const json = raw.trimStart().startsWith('{')
        ? raw
        : (raw
            .split('\n')
            .find((l) => l.startsWith('data:'))
            ?.slice(5) ?? '');
      return JSON.parse(json) as { result?: Record<string, unknown>; error?: unknown };
    };
    const init = await rpc(1, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'claude-ai', version: '0.1.0' },
    });
    expect(init.result).toMatchObject({ serverInfo: { name: 'lummi' } });
    expect(String(init.result?.instructions)).toContain('LUMMI');
    const list = await rpc(2, 'tools/list');
    expect((list.result?.tools as unknown[]).length).toBeGreaterThan(100);
    const home = await rpc(3, 'tools/call', { name: 'home', arguments: {} });
    expect(home.result).toMatchObject({ isError: false });
  });

  it('a panel session cookie is no bearer token', async () => {
    const owner = await t.ownerSession();
    const cookieToken = owner.cookie.split('=')[1] ?? '';
    const res = await fetch(url('/mcp'), {
      method: 'POST',
      headers: { authorization: `Bearer ${cookieToken}`, 'content-type': 'application/json' },
      body: '{}',
    });
    expect(res.status).toBe(401);
  });

  it('refresh tokens rotate, and a reused one ends the whole family', async () => {
    const owner = await t.ownerSession();
    await member(owner, 'fayzali', 'owner');
    const first = await connect();
    const refresh = (rt: string) =>
      token({ grant_type: 'refresh_token', client_id: first.clientId, refresh_token: rt });
    const second = await refresh(first.refresh_token as string);
    expect(second.status).toBe(200);
    expect(second.body.refresh_token).not.toBe(first.refresh_token);
    expect((await refresh(first.refresh_token as string)).body.error).toBe('invalid_grant');
    expect((await refresh(second.body.refresh_token as string)).body.error).toBe('invalid_grant');
  });

  it('the owner switch and a password change end Claude access', async () => {
    const owner = await t.ownerSession();
    await member(owner, 'fayzali', 'owner');
    const tokens = await connect();
    const call = () =>
      fetch(url('/mcp'), {
        method: 'POST',
        headers: {
          authorization: `Bearer ${tokens.access_token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      });

    await t.db.insert(settings).values({ key: 'mcp.enabled', value: false });
    expect((await call()).status).toBe(403);
    await t.db.delete(settings).where(eq(settings.key, 'mcp.enabled'));

    // the owner changes their own password in the panel: every other session ends, Claude's too
    const signed = await t.client.admin.passwordLogin({
      body: { login: 'fayzali', password: FINAL },
    });
    const panel = t.withCookie((signed.headers.get('set-cookie') ?? '').split(';')[0] ?? '');
    const changed = await panel.admin.changePassword({
      body: { currentPassword: FINAL, newPassword: 'Newer-pass-0003' },
    });
    expect(changed.status).toBe(200);
    expect((await call()).status).toBe(401);
    const refreshed = await token({
      grant_type: 'refresh_token',
      client_id: tokens.clientId,
      refresh_token: tokens.refresh_token as string,
    });
    expect(refreshed.body.error).toBe('invalid_grant');
    const live = await t.db.select().from(staffSessions).where(eq(staffSessions.channel, 'mcp'));
    expect(live.every((s) => s.revokedAt !== null)).toBe(true);
  });

  it('registers only Claude and loopback redirects', async () => {
    const tryUri = async (uri: string) =>
      (
        await fetch(url('/oauth/register'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ client_name: 'Claude', redirect_uris: [uri] }),
        })
      ).status;
    expect(await tryUri('https://evil.example/cb')).toBe(400);
    expect(await tryUri('https://claude.ai.evil.example/cb')).toBe(400);
    expect(await tryUri('https://claude.ai@evil.example/cb')).toBe(400);
    expect(await tryUri('https://claude.com/api/mcp/auth_callback')).toBe(201);
    expect(await tryUri('http://localhost:3334/callback')).toBe(201);
  });

  it("Claude's token opens no panel route by itself, and the switch stops new tokens", async () => {
    const owner = await t.ownerSession();
    await member(owner, 'fayzali', 'owner');
    const tokens = await connect();
    const asPanel = t.withCookie(`lummi_admin=${tokens.access_token}`);
    expect((await asPanel.admin.me()).status).toBe(401);
    expect((await asPanel.admin.telegramLink()).status).toBe(401);

    const refresh = () =>
      token({
        grant_type: 'refresh_token',
        client_id: tokens.clientId,
        refresh_token: tokens.refresh_token as string,
      });
    await t.db.insert(settings).values({ key: 'mcp.enabled', value: false });
    expect((await refresh()).body.error).toBe('invalid_grant');
    await t.db.delete(settings).where(eq(settings.key, 'mcp.enabled'));
    // the refusal did not use the token up
    expect((await refresh()).status).toBe(200);
  });

  it('has no tool for the shop card or staff accounts, and keeps sign-in rules in the panel', async () => {
    const owner = await t.ownerSession();
    await member(owner, 'fayzali', 'owner');
    const tokens = await connect();
    const client = await mcpClient(tokens.access_token as string);
    const { tools } = await client.listTools();
    const names = tools.map((x) => x.name);
    for (const gone of [
      'shop_card_set',
      'shop_card_clear',
      'staff_create',
      'staff_set_role',
      'staff_reset_password',
    ]) {
      expect(names).not.toContain(gone);
    }
    expect(names).toContain('shop_card_get');
    const launch = tools.find((x) => x.name === 'holidays_launch');
    expect(launch?.annotations).toMatchObject({ destructiveHint: true, openWorldHint: true });
    const out = await client.callTool({
      name: 'settings_update',
      arguments: { key: 'mcp.refreshTokenTtlDays', body: { value: 300 } },
    });
    expect(out.isError).toBe(true);
    expect(text(out)).toContain('panel_only_setting');
    await client.close();
  });

  it("the owner's Claude page lists live connections and ends one", async () => {
    const owner = await t.ownerSession();
    await member(owner, 'fayzali', 'owner');
    const conn = await connect();

    const page = await owner.client.admin.mcp.get();
    expect(page.status).toBe(200);
    if (page.status !== 200) return;
    expect(page.body.url).toBe(`${PUBLIC}/mcp`);
    expect(page.body.enabled).toBe(true);
    expect(page.body.connections).toHaveLength(1);
    const [c] = page.body.connections;
    expect(c).toMatchObject({ client: 'Claude', staff: { name: 'fayzali' } });

    const ended = await owner.client.admin.mcp.disconnect({ params: { id: c!.id } });
    expect(ended.status).toBe(200);
    if (ended.status === 200) expect(ended.body.connections).toHaveLength(0);
    // the access token and the refresh token both stop working
    const call = await fetch(url('/mcp'), {
      method: 'POST',
      headers: { authorization: `Bearer ${conn.access_token}` },
    });
    expect(call.status).toBe(401);
    const again = await token({
      grant_type: 'refresh_token',
      client_id: conn.clientId,
      refresh_token: conn.refresh_token ?? '',
    });
    expect(again.status).toBe(400);
    const gone = await owner.client.admin.mcp.disconnect({ params: { id: c!.id } });
    expect(gone.status).toBe(404);

    const actions = (await t.db.select().from(auditLog)).map((r) => r.action);
    expect(actions).toContain('mcp.disconnected');
  });
});

describe('files over MCP: one-time links (ADR 0045)', () => {
  async function owned() {
    const owner = await t.ownerSession();
    await member(owner, 'fayzali', 'owner');
    const tokens = await connect();
    return { owner, client: await mcpClient(tokens.access_token as string) };
  }
  const json = (r: unknown) => JSON.parse(text(r)) as Record<string, unknown>;
  const png = () =>
    sharp({ create: { width: 900, height: 1200, channels: 3, background: '#c8beb4' } })
      .png()
      .toBuffer();

  it("the owner uploads the main set's photo through Claude's link, audited via mcp", async () => {
    const { client } = await owned();
    const link = json(
      await client.callTool({
        name: 'upload_link',
        arguments: { target: 'set_photo', key: 'discovery' },
      }),
    );
    const page = String(link.url).replace(PUBLIC, t.baseUrl);
    expect(String(link.url).startsWith(`${PUBLIC}/mcp/files/`)).toBe(true);

    const waiting = json(
      await client.callTool({ name: 'upload_result', arguments: { linkId: link.linkId } }),
    );
    expect(waiting.status).toBe('waiting');

    const form = await fetch(page);
    expect(form.status).toBe(200);
    expect(form.headers.get('content-security-policy')).toContain("script-src 'nonce-");
    expect(await form.text()).toContain('type="file"');

    const sent = await fetch(page, {
      method: 'POST',
      headers: { 'content-type': 'image/png' },
      body: new Uint8Array(await png()),
    });
    expect(sent.status).toBe(200);
    expect(await sent.json()).toEqual({ ok: true });

    const done = json(
      await client.callTool({ name: 'upload_result', arguments: { linkId: link.linkId } }),
    );
    expect(done.status).toBe('done');
    const [set] = await t.db.select().from(discoverySet).where(eq(discoverySet.key, 'discovery'));
    expect(set?.photoHash).toBeTruthy();
    const entries = await t.db.select().from(auditLog);
    const photoEntry = entries.find((e) => (e.payload as { channel?: string }).channel === 'mcp');
    expect(photoEntry).toBeTruthy();
    // the session the upload ran in lives only for it
    const live = await t.db.select().from(staffSessions).where(eq(staffSessions.channel, 'mcp'));
    expect(live.filter((x) => x.revokedAt === null)).toHaveLength(1);

    // a file that is not an image comes back as a refusal the page shows
    const bad = await fetch(page, {
      method: 'POST',
      headers: { 'content-type': 'image/png' },
      body: new Uint8Array(Buffer.from('not an image')),
    });
    expect(bad.status).toBeGreaterThanOrEqual(400);
    await client.close();
  });

  it('downloads a template through a link; an expired link or the switch off stops it', async () => {
    const { client } = await owned();
    const link = json(
      await client.callTool({ name: 'download_link', arguments: { target: 'catalog_template' } }),
    );
    const page = String(link.url).replace(PUBLIC, t.baseUrl);
    const file = await fetch(page);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-disposition')).toContain('.xlsx');
    expect((await file.arrayBuffer()).byteLength).toBeGreaterThan(100);
    // one download per link
    expect((await fetch(page)).status).toBe(404);

    const second = json(
      await client.callTool({ name: 'download_link', arguments: { target: 'catalog_template' } }),
    );
    const next = String(second.url).replace(PUBLIC, t.baseUrl);
    await t.db.insert(settings).values({ key: 'mcp.enabled', value: false });
    expect((await fetch(next)).status).toBe(404);
    await t.db.delete(settings).where(eq(settings.key, 'mcp.enabled'));
    expect((await fetch(next)).status).toBe(200);

    await t.db.update(mcpFileLinks).set({ expiresAt: new Date(0) });
    expect((await fetch(next)).status).toBe(404);
    expect((await fetch(`${t.baseUrl}/mcp/files/not-a-secret`)).status).toBe(404);
    await client.close();
  });

  it('adds a set of 30 ml vials with a description through Claude, and edits it without losing either (ADR 0048)', async () => {
    await t.seedCatalog();
    const { client } = await owned();

    // the tool schemas Claude reads name the new field and the new size
    const { tools } = await client.listTools();
    const schema = JSON.stringify(tools.find((x) => x.name === 'sets_create')?.inputSchema);
    expect(schema).toContain('description');
    expect(schema).toContain('30');
    expect(JSON.stringify(tools.find((x) => x.name === 'settings_list'))).toBeTruthy();

    const main = json(await client.callTool({ name: 'sets_get', arguments: {} }));
    const ids = (main.composition as { id: number }[]).map((c) => c.id).slice(0, 2);
    const created = await client.callTool({
      name: 'sets_create',
      arguments: {
        body: {
          name: { ru: 'His & Hers', uz: 'His & Hers' },
          vialMl: 30,
          price: 199_000,
          composition: ids,
          description: { ru: 'Пара для двоих', uz: 'Ikkovi uchun juftlik' },
        },
      },
    });
    expect(created.isError ? text(created) : '').toBe('');
    const set = json(created);
    expect(set).toMatchObject({
      key: 'set-3',
      vialMl: 30,
      description: { ru: 'Пара для двоих', uz: 'Ikkovi uchun juftlik' },
    });

    // an edit that sends no description keeps it; one that sends it changes it
    const edit = async (description?: { ru: string; uz: string }) =>
      json(
        await client.callTool({
          name: 'sets_update',
          arguments: {
            query: { key: 'set-3' },
            body: {
              name: set.name,
              price: 209_000,
              composition: ids,
              ...(description ? { description } : {}),
            },
          },
        }),
      );
    expect(await edit()).toMatchObject({
      price: 209_000,
      description: { ru: 'Пара для двоих', uz: 'Ikkovi uchun juftlik' },
    });
    expect(await edit({ ru: 'Новое', uz: '' })).toMatchObject({
      description: { ru: 'Новое', uz: '' },
    });

    // a 20 ml vial is refused with a message Claude can act on, not a crash
    const bad = await client.callTool({
      name: 'sets_create',
      arguments: {
        body: { name: { ru: 'X', uz: 'X' }, vialMl: 20, price: 1, composition: ids },
      },
    });
    expect(bad.isError).toBe(true);

    // the new box cost is a setting Claude can read and change
    const list = json(await client.callTool({ name: 'settings_list', arguments: {} }));
    expect(JSON.stringify(list)).toContain('cost.packaging.setBox30Ml');
    const upd = await client.callTool({
      name: 'settings_update',
      arguments: { key: 'cost.packaging.setBox30Ml', body: { value: 9000 } },
    });
    expect(upd.isError ? text(upd) : '').toBe('');
    await client.close();
  });

  it('hides the main set when the owner asks', async () => {
    await t.seedCatalog();
    const { client } = await owned();
    const got = json(await client.callTool({ name: 'sets_get', arguments: {} }));
    const res = await client.callTool({
      name: 'sets_update',
      arguments: {
        body: {
          name: got.name,
          hidden: true,
          price: got.price,
          composition: (got.composition as { id: number }[]).map((c) => c.id),
        },
      },
    });
    expect(res.isError ? text(res) : '').toBe('');
    const [set] = await t.db.select().from(discoverySet).where(eq(discoverySet.key, 'discovery'));
    expect(set?.hidden).toBe(true);
    await client.close();
  });
});
