import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  min,
  oauthClients,
  oauthCodes,
  oauthRefreshTokens,
  staff,
  staffSessions,
  type Db,
  type DbOrTx,
  type OauthClientRow,
  type StaffRow,
} from '@lummi/db';
import type { McpConnectionDto } from '@lummi/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import type { Edges } from '../edges';
import { SettingsService } from '../settings/settings.service';
import { hashToken, StaffSessionService } from '../staff/staff-session.service';
import { isOwner } from '../staff/staff.guard';
import { DB, EDGES } from '../tokens';

/** An authorization code lives a minute: the client trades it at once (protocol, not a shop rule). */
const CODE_TTL_MS = 60_000;
const MAX_REDIRECT_URIS = 10;
const SECRET_METHODS = ['client_secret_post', 'client_secret_basic'] as const;

export type OAuthErrorCode =
  | 'invalid_request'
  | 'invalid_client'
  | 'invalid_grant'
  | 'unauthorized_client'
  | 'unsupported_grant_type'
  | 'invalid_client_metadata'
  | 'invalid_redirect_uri'
  | 'access_denied';

export class OAuthError extends Error {
  constructor(
    readonly code: OAuthErrorCode,
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
  }
}

export interface TokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
}

export const MCP_SCOPE = 'shop';

const random = (bytes = 32) => randomBytes(bytes).toString('base64url');

const s256 = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Where Claude on the web and in its apps takes the answer back. */
const CLAUDE_HOSTS = ['claude.ai', 'claude.com'];

/**
 * Only Claude's own https hosts, or plain http to this machine (a desktop client's loopback
 * listener). Anyone may register a client, so another host here would let a stranger send the
 * owner a link to our own sign-in page and receive the owner's access.
 */
export function allowedRedirect(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === 'https:') return CLAUDE_HOSTS.includes(url.hostname) && url.port === '';
  return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

/** Who may connect Claude (ADR 0045): an active owner past the temporary password. */
export type ConnectRefusal = 'not_owner' | 'temporary_password' | 'inactive';

export function connectRefusal(member: StaffRow): ConnectRefusal | null {
  if (!member.active) return 'inactive';
  if (!isOwner(member)) return 'not_owner';
  if (member.mustChangePassword) return 'temporary_password';
  return null;
}

/**
 * The authorization server behind the MCP endpoint (ADR 0045): client registration, one-time
 * codes with PKCE, access tokens that are `mcp` staff sessions, and rotating refresh tokens.
 */
@Injectable()
export class McpOAuth {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(StaffSessionService) private readonly sessions: StaffSessionService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private now(): Date {
    return this.edges.clock.now();
  }

  /** RFC 7591. */
  async register(meta: Record<string, unknown>): Promise<Record<string, unknown>> {
    const uris = meta.redirect_uris;
    if (
      !Array.isArray(uris) ||
      uris.length === 0 ||
      uris.length > MAX_REDIRECT_URIS ||
      !uris.every((u) => typeof u === 'string' && u.length <= 2000 && allowedRedirect(u))
    ) {
      throw new OAuthError(
        'invalid_redirect_uri',
        'redirect_uris: 1-10 URLs on claude.ai, claude.com or loopback http',
      );
    }
    const requested = meta.token_endpoint_auth_method ?? 'none';
    const method =
      requested === 'none' || (SECRET_METHODS as readonly unknown[]).includes(requested)
        ? (requested as string)
        : null;
    if (!method) {
      throw new OAuthError('invalid_client_metadata', 'token_endpoint_auth_method not supported');
    }
    const name =
      typeof meta.client_name === 'string' ? meta.client_name.trim().slice(0, 100) || null : null;
    const id = `mcp_${random(18)}`;
    const secret = method === 'none' ? null : random(32);
    const [row] = await this.db
      .insert(oauthClients)
      .values({
        id,
        name,
        redirectUris: uris as string[],
        tokenEndpointAuthMethod: method,
        secretHash: secret ? hashToken(secret) : null,
      })
      .returning();
    return {
      client_id: id,
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      client_id_issued_at: Math.floor((row?.createdAt ?? this.now()).getTime() / 1000),
      client_name: name ?? undefined,
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: method,
      scope: MCP_SCOPE,
    };
  }

  async client(id: string | undefined): Promise<OauthClientRow | null> {
    if (!id || id.length > 100) return null;
    const [row] = await this.db.select().from(oauthClients).where(eq(oauthClients.id, id));
    return row ?? null;
  }

  /** The token endpoint's client check: the secret when it registered with one. */
  async authenticateClient(id: string | undefined, secret: string | undefined) {
    const client = await this.client(id);
    if (!client) throw new OAuthError('invalid_client', 'unknown client', 401);
    if (client.secretHash) {
      if (!secret || !sameString(hashToken(secret), client.secretHash)) {
        throw new OAuthError('invalid_client', 'client authentication failed', 401);
      }
    }
    return client;
  }

  async issueCode(input: {
    client: OauthClientRow;
    member: StaffRow;
    redirectUri: string;
    codeChallenge: string;
  }): Promise<string> {
    const code = random(32);
    await this.db.transaction(async (tx) => {
      await tx.insert(oauthCodes).values({
        codeHash: hashToken(code),
        clientId: input.client.id,
        staffId: input.member.id,
        redirectUri: input.redirectUri,
        codeChallenge: input.codeChallenge,
        expiresAt: new Date(this.now().getTime() + CODE_TTL_MS),
      });
      await this.audit.record(tx, {
        actor: { type: 'staff', id: input.member.id },
        action: 'mcp.connected',
        targetType: 'staff',
        targetId: input.member.id,
        payload: { client: input.client.name ?? input.client.id },
      });
    });
    return code;
  }

  async recordRefusal(member: StaffRow, reason: ConnectRefusal, client: OauthClientRow) {
    await this.audit.record(this.db, {
      actor: { type: 'staff', id: member.id },
      action: 'mcp.refused',
      targetType: 'staff',
      targetId: member.id,
      payload: { reason, client: client.name ?? client.id },
    });
  }

  /** `authorization_code`: one use, in time, same client and redirect, PKCE S256. */
  async exchangeCode(input: {
    client: OauthClientRow;
    code: string | undefined;
    redirectUri: string | undefined;
    codeVerifier: string | undefined;
  }): Promise<TokenResponse> {
    const { client, code, redirectUri, codeVerifier } = input;
    if (!code || !codeVerifier || !redirectUri) {
      throw new OAuthError('invalid_request', 'code, code_verifier and redirect_uri are required');
    }
    if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(codeVerifier)) {
      throw new OAuthError('invalid_request', 'code_verifier: 43-128 unreserved characters');
    }
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(oauthCodes)
        .where(eq(oauthCodes.codeHash, hashToken(code)))
        .for('update');
      const bad = (why: string) => new OAuthError('invalid_grant', why);
      if (!row || row.usedAt || row.expiresAt <= this.now()) throw bad('code invalid or expired');
      await tx
        .update(oauthCodes)
        .set({ usedAt: this.now() })
        .where(eq(oauthCodes.codeHash, row.codeHash));
      if (row.clientId !== client.id) throw bad('code was issued to another client');
      if (row.redirectUri !== redirectUri) throw bad('redirect_uri mismatch');
      if (!sameString(s256(codeVerifier), row.codeChallenge)) throw bad('PKCE verification failed');
      const member = await this.member(tx, row.staffId);
      return this.issueTokens(tx, member, client.id, random(16));
    });
  }

  /** `refresh_token`: rotates; a used token shown again ends its whole family. */
  async refresh(client: OauthClientRow, token: string | undefined): Promise<TokenResponse> {
    if (!token) throw new OAuthError('invalid_request', 'refresh_token is required');
    const reuse = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(oauthRefreshTokens)
        .where(eq(oauthRefreshTokens.tokenHash, hashToken(token)))
        .for('update');
      const bad = (why: string) => new OAuthError('invalid_grant', why);
      if (!row || row.clientId !== client.id) throw bad('refresh token invalid');
      if (row.revokedAt || row.expiresAt <= this.now())
        throw bad('refresh token expired or revoked');
      if (row.usedAt) return row.family;
      await tx
        .update(oauthRefreshTokens)
        .set({ usedAt: this.now() })
        .where(eq(oauthRefreshTokens.id, row.id));
      const member = await this.member(tx, row.staffId);
      return this.issueTokens(tx, member, client.id, row.family);
    });
    if (typeof reuse !== 'string') return reuse;
    // outside the transaction above, which must not roll this back by throwing
    await this.revokeFamily(this.db, reuse);
    throw new OAuthError('invalid_grant', 'refresh token already used');
  }

  /** RFC 7009: a refresh token ends its family; an access token, its session. Unknown is fine. */
  async revoke(token: string | undefined): Promise<void> {
    if (!token) return;
    const [row] = await this.db
      .select({ family: oauthRefreshTokens.family })
      .from(oauthRefreshTokens)
      .where(eq(oauthRefreshTokens.tokenHash, hashToken(token)));
    if (row) await this.revokeFamily(this.db, row.family);
    else await this.sessions.revoke(token);
  }

  /**
   * Live connections for the owner's «Claude» page: a grant still holding a usable refresh token.
   * `lastActiveAt` is when that token was issued, i.e. the last time Claude came back for one.
   */
  async connections(): Promise<McpConnectionDto[]> {
    const live = await this.db
      .select({
        family: oauthRefreshTokens.family,
        lastActiveAt: oauthRefreshTokens.createdAt,
        staffId: staff.id,
        staffName: staff.name,
        client: oauthClients.name,
      })
      .from(oauthRefreshTokens)
      .innerJoin(staff, eq(staff.id, oauthRefreshTokens.staffId))
      .innerJoin(oauthClients, eq(oauthClients.id, oauthRefreshTokens.clientId))
      .where(
        and(
          isNull(oauthRefreshTokens.usedAt),
          isNull(oauthRefreshTokens.revokedAt),
          gt(oauthRefreshTokens.expiresAt, this.now()),
        ),
      )
      .orderBy(desc(oauthRefreshTokens.createdAt));
    if (live.length === 0) return [];
    const firsts = await this.db
      .select({ family: oauthRefreshTokens.family, at: min(oauthRefreshTokens.createdAt) })
      .from(oauthRefreshTokens)
      .where(
        inArray(
          oauthRefreshTokens.family,
          live.map((l) => l.family),
        ),
      )
      .groupBy(oauthRefreshTokens.family);
    const since = new Map(firsts.map((f) => [f.family, f.at]));
    return live.map((l) => ({
      id: l.family,
      client: l.client,
      staff: { id: l.staffId, name: l.staffName },
      connectedAt: (since.get(l.family) ?? l.lastActiveAt).toISOString(),
      lastActiveAt: l.lastActiveAt.toISOString(),
    }));
  }

  /**
   * The owner ends one connection: its refresh tokens, and the access sessions that member holds
   * for that client (sessions don't carry the family; one grant per client is the normal case).
   */
  async disconnect(actor: StaffRow, family: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          clientId: oauthRefreshTokens.clientId,
          staffId: oauthRefreshTokens.staffId,
          client: oauthClients.name,
        })
        .from(oauthRefreshTokens)
        .innerJoin(oauthClients, eq(oauthClients.id, oauthRefreshTokens.clientId))
        .where(and(eq(oauthRefreshTokens.family, family), isNull(oauthRefreshTokens.revokedAt)))
        .limit(1);
      if (!row) return false;
      await this.revokeFamily(tx, family);
      await tx
        .update(staffSessions)
        .set({ revokedAt: this.now() })
        .where(
          and(
            eq(staffSessions.staffId, row.staffId),
            eq(staffSessions.oauthClientId, row.clientId),
            isNull(staffSessions.revokedAt),
          ),
        );
      await this.audit.record(tx, {
        actor: { type: 'staff', id: actor.id },
        action: 'mcp.disconnected',
        targetType: 'staff',
        targetId: row.staffId,
        payload: { client: row.client ?? row.clientId },
      });
      return true;
    });
  }

  private async revokeFamily(tx: DbOrTx, family: string): Promise<void> {
    await tx
      .update(oauthRefreshTokens)
      .set({ revokedAt: this.now() })
      .where(and(eq(oauthRefreshTokens.family, family), isNull(oauthRefreshTokens.revokedAt)));
  }

  /** Re-checked at every token: a member switched off or demoted meanwhile gets nothing. */
  private async member(tx: DbOrTx, staffId: number): Promise<StaffRow> {
    const [member] = await tx.select().from(staff).where(eq(staff.id, staffId));
    if (!member || connectRefusal(member)) {
      throw new OAuthError('invalid_grant', 'this account can no longer connect');
    }
    return member;
  }

  private async issueTokens(
    tx: DbOrTx,
    member: StaffRow,
    clientId: string,
    family: string,
  ): Promise<TokenResponse> {
    // the owner's switch stops new tokens too; throwing rolls the code or refresh token back
    if (!(await this.settings.get('mcp.enabled'))) {
      throw new OAuthError('invalid_grant', 'MCP access is switched off in the shop settings');
    }
    const ttlSeconds = await this.settings.get('mcp.accessTokenTtlSeconds');
    const refreshDays = await this.settings.get('mcp.refreshTokenTtlDays');
    const access = await this.sessions.issue(
      member.id,
      { channel: 'mcp', oauthClientId: clientId, ttlSeconds },
      tx,
    );
    const refresh = random(32);
    await tx.insert(oauthRefreshTokens).values({
      tokenHash: hashToken(refresh),
      family,
      clientId,
      staffId: member.id,
      expiresAt: new Date(this.now().getTime() + refreshDays * 86_400_000),
    });
    return {
      access_token: access.token,
      token_type: 'Bearer',
      expires_in: access.maxAgeSeconds,
      refresh_token: refresh,
      scope: MCP_SCOPE,
    };
  }
}
