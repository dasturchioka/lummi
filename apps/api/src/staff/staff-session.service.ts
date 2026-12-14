import {
  and,
  eq,
  gt,
  isNull,
  ne,
  oauthRefreshTokens,
  staff,
  staffSessions,
  type DbOrTx,
  type StaffRow,
  type StaffSessionChannel,
  type Db,
} from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { SettingsService } from '../settings/settings.service';
import { DB, EDGES } from '../tokens';
import type { Edges } from '../edges';

export const STAFF_COOKIE = 'lummi_admin';
/** The owner's own session while they are in a manager's panel («Войти как сотрудник»). */
export const OWNER_COOKIE = 'lummi_admin_owner';

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const hash = hashToken;

/** An MCP access token (ADR 0045): a session on the `mcp` channel, with its own lifetime. */
export interface McpSessionOptions {
  channel: 'mcp';
  oauthClientId: string;
  ttlSeconds: number;
}

export interface ResolvedSession {
  staff: StaffRow;
  channel: StaffSessionChannel;
  openedBy: number | null;
}

/** Server-side admin sessions (ADR 0017): an opaque random token in the cookie, its hash in the DB. */
@Injectable()
export class StaffSessionService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  /** The panel session's lifetime; the cookie of a session that comes back lives as long. */
  ttlSeconds(): Promise<number> {
    return this.settings.get('auth.staffSessionTtlSeconds');
  }

  async issue(
    staffId: number,
    mcp?: McpSessionOptions,
    tx: DbOrTx = this.db,
    openedBy?: number,
  ): Promise<{ token: string; expiresAt: Date; maxAgeSeconds: number }> {
    const maxAgeSeconds = mcp
      ? mcp.ttlSeconds
      : await this.settings.get('auth.staffSessionTtlSeconds');
    const expiresAt = new Date(this.edges.clock.now().getTime() + maxAgeSeconds * 1000);
    const token = randomBytes(32).toString('base64url');
    await tx.insert(staffSessions).values({
      staffId,
      tokenHash: hash(token),
      expiresAt,
      openedBy,
      ...(mcp ? { channel: mcp.channel, oauthClientId: mcp.oauthClientId } : {}),
    });
    return { token, expiresAt, maxAgeSeconds };
  }

  /** The active staff member behind a live (unexpired, unrevoked) session, else null. */
  async resolve(token: string): Promise<StaffRow | null> {
    return (await this.resolveSession(token))?.staff ?? null;
  }

  /** The member and the channel the session was opened on (panel cookie or MCP token). */
  async resolveSession(token: string): Promise<ResolvedSession | null> {
    const [row] = await this.db
      .select({ staff, channel: staffSessions.channel, openedBy: staffSessions.openedBy })
      .from(staffSessions)
      .innerJoin(staff, eq(staff.id, staffSessions.staffId))
      .where(
        and(
          eq(staffSessions.tokenHash, hash(token)),
          isNull(staffSessions.revokedAt),
          gt(staffSessions.expiresAt, this.edges.clock.now()),
          eq(staff.active, true),
        ),
      );
    return row ?? null;
  }

  async revoke(token: string): Promise<void> {
    await this.db
      .update(staffSessions)
      .set({ revokedAt: this.edges.clock.now() })
      .where(and(eq(staffSessions.tokenHash, hash(token)), isNull(staffSessions.revokedAt)));
  }

  /** Pass the transaction so a deactivation and its revocation commit together. */
  async revokeAll(tx: DbOrTx, staffId: number): Promise<void> {
    await tx
      .update(staffSessions)
      .set({ revokedAt: this.edges.clock.now() })
      .where(and(eq(staffSessions.staffId, staffId), isNull(staffSessions.revokedAt)));
    await this.revokeRefreshTokens(tx, staffId);
  }

  /** Claude's way back in (ADR 0045) ends with the member's sessions. */
  private async revokeRefreshTokens(tx: DbOrTx, staffId: number): Promise<void> {
    await tx
      .update(oauthRefreshTokens)
      .set({ revokedAt: this.edges.clock.now() })
      .where(and(eq(oauthRefreshTokens.staffId, staffId), isNull(oauthRefreshTokens.revokedAt)));
  }

  /** A password change: every session of the member but the one it was made in ends. */
  async revokeOthers(tx: DbOrTx, staffId: number, keepToken: string): Promise<void> {
    await tx
      .update(staffSessions)
      .set({ revokedAt: this.edges.clock.now() })
      .where(
        and(
          eq(staffSessions.staffId, staffId),
          isNull(staffSessions.revokedAt),
          ne(staffSessions.tokenHash, hash(keepToken)),
        ),
      );
    await this.revokeRefreshTokens(tx, staffId);
  }
}
