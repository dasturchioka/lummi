import { randomBytes } from 'node:crypto';
import { CATALOG_IMPORT_MIME } from '@lummi/contracts';
import {
  and,
  eq,
  gt,
  lt,
  mcpFileLinks,
  staff,
  staffSessions,
  type Db,
  type StaffRow,
} from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import type { Edges } from '../edges';
import type { Env } from '../env';
import { SettingsService } from '../settings/settings.service';
import { hashToken, STAFF_COOKIE, StaffSessionService } from '../staff/staff-session.service';
import { DB, EDGES, ENV } from '../tokens';
import { replayHeaders } from '../staff/mcp-replay';
import { queryString } from './mcp-call';
import type { ToolAnnotations } from './mcp-tools';
import { connectRefusal } from './oauth.service';

/**
 * Files over MCP (ADR 0045, 2026-12-02): Claude can't pass a file's bytes to a tool, so it hands
 * the owner a one-time link instead. An upload link opens a small page where the owner picks the
 * photo or workbook on his phone; the page sends it to the very route the panel uses. A download
 * link streams an export or template from its route. Either replays the route as the link's
 * staff member on the `mcp` channel, so guards, validation and the audit trail are the panel's.
 */

type Kind = 'photo' | 'workbook';

interface UploadTarget {
  kind: Kind;
  about: string;
  method: 'PUT' | 'POST';
  /** `:id` is the link's `id`; a `key` goes to the query. */
  path: string;
  needs?: 'id' | 'key';
  /** Imports: the route that writes the file the dry run checked, with `?token=`. */
  apply?: string;
}

interface DownloadTarget {
  about: string;
  path: string;
  needs?: 'id';
  /** Claude may look at it itself (`view_image`). */
  image?: boolean;
}

export const UPLOADS: Record<string, UploadTarget> = {
  volume_photo: {
    kind: 'photo',
    about: "a bottle photo of one volume (id = the volume's id)",
    method: 'PUT',
    path: '/admin/volumes/:id/photo',
    needs: 'id',
  },
  set_photo: {
    kind: 'photo',
    about: "a Discovery set's photo (key = the set's key, e.g. `discovery`)",
    method: 'PUT',
    path: '/admin/sets/discovery/photo',
    needs: 'key',
  },
  banner_photo: {
    kind: 'photo',
    about: "a home banner's photo (id = the banner's id)",
    method: 'PUT',
    path: '/admin/content/banners/:id/photo',
    needs: 'id',
  },
  broadcast_image: {
    kind: 'photo',
    about: 'the image of a broadcast; the result is the file key to pass to broadcasts_create',
    method: 'PUT',
    path: '/admin/broadcasts/image',
  },
  catalog_import: {
    kind: 'workbook',
    about: 'the catalog workbook (xlsx); the upload runs the dry run, then upload_apply writes it',
    method: 'POST',
    path: '/admin/catalog/import/dry-run',
    apply: '/admin/catalog/import/apply',
  },
  uzum_import: {
    kind: 'workbook',
    about:
      'an Uzum sales workbook (xlsx); the upload runs the dry run, then upload_apply writes it',
    method: 'POST',
    path: '/admin/uzum/import/dry-run',
    apply: '/admin/uzum/import/apply',
  },
};

export const DOWNLOADS: Record<string, DownloadTarget> = {
  orders_export: {
    about: 'orders as Excel (same filters as orders_list)',
    path: '/admin/orders/export',
  },
  reviews_export: { about: 'reviews as Excel', path: '/admin/reviews/export' },
  sales_report_export: { about: 'the sales report as Excel', path: '/admin/reports/sales/export' },
  marketing_report_export: {
    about: 'the marketing report as Excel',
    path: '/admin/reports/marketing/export',
  },
  purchase_plan_export: {
    about: 'the purchase plan as Excel',
    path: '/admin/purchase-plan/export',
  },
  profitability_export: { about: 'profitability as Excel', path: '/admin/profitability/export' },
  warehouse_export: { about: 'the warehouse as Excel', path: '/admin/warehouse/export' },
  catalog_export: {
    about: 'the whole catalog as an import workbook',
    path: '/admin/catalog/export',
  },
  catalog_template: { about: 'the empty catalog import template', path: '/admin/catalog/template' },
  uzum_template: { about: 'the Uzum import template', path: '/admin/uzum/import/template' },
  campaign_qr: {
    about: "a campaign link's QR (id = the link's id; query.format png or svg)",
    path: '/admin/campaign-links/:id/qr',
    needs: 'id',
    image: true,
  },
  receipt_file: {
    about: "a payment receipt (id = the receipt's id; query.variant original or normalized)",
    path: '/admin/receipts/:id/file',
    needs: 'id',
    image: true,
  },
  review_photo: {
    about: "a review's photo (id = the review's id)",
    path: '/admin/reviews/photos/:id',
    needs: 'id',
    image: true,
  },
};

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** Bigger images go out as a link, not inline. */
const MAX_INLINE_IMAGE = 4 * 1024 * 1024;

export type ToolContent =
  { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

export type FileToolOutcome = {
  isError: boolean;
  content: ToolContent[];
};

const text = (value: unknown, isError = false): FileToolOutcome => ({
  isError,
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
});

type Link = typeof mcpFileLinks.$inferSelect;

/** Why a link no longer opens; null when it does. */
export type LinkRefusal = 'gone' | 'disabled' | 'refused';

const idSchema = { type: 'integer', minimum: 1 };

interface FileTool {
  name: string;
  description: string;
  inputSchema: { type: 'object'; [k: string]: unknown };
  annotations: ToolAnnotations;
}

/** The file tools, listed beside the admin routes. */
export const FILE_TOOLS: FileTool[] = [
  {
    name: 'upload_link',
    description: `A one-time link for the owner to upload a file from his phone or computer. Targets: ${Object.entries(
      UPLOADS,
    )
      .map(([k, v]) => `${k}: ${v.about}`)
      .join('; ')}. Give the owner the url; after he says it's done, read upload_result.`,
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: Object.keys(UPLOADS) },
        id: { ...idSchema, description: 'for volume_photo and banner_photo' },
        key: { type: 'string', description: 'for set_photo: the set key' },
      },
      required: ['target'],
      additionalProperties: false,
    },
    annotations: {
      title: 'upload link',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'upload_result',
    description:
      "What an upload link did: waiting (nothing uploaded yet), or the route's answer (the new photo, the broadcast image key, or an import's dry-run report).",
    inputSchema: {
      type: 'object',
      properties: { linkId: idSchema },
      required: ['linkId'],
      additionalProperties: false,
    },
    annotations: {
      title: 'upload result',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'upload_apply',
    description:
      'Writes an uploaded catalog or Uzum workbook whose dry run had no errors (the same as «Применить» in the panel).',
    inputSchema: {
      type: 'object',
      properties: { linkId: idSchema },
      required: ['linkId'],
      additionalProperties: false,
    },
    annotations: {
      title: 'upload apply',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'download_link',
    description: `A link the owner opens to download a file. Targets: ${Object.entries(DOWNLOADS)
      .map(([k, v]) => `${k}: ${v.about}`)
      .join('; ')}. Exports take the same query as their page (lang: ru|uz, date range, filters).`,
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: Object.keys(DOWNLOADS) },
        id: idSchema,
        query: { type: 'object', additionalProperties: true, description: 'URL query parameters' },
      },
      required: ['target'],
      additionalProperties: false,
    },
    annotations: {
      title: 'download link',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'view_image',
    description:
      'Shows you an image: a payment receipt (receipt_file), a review photo (review_photo) or a campaign QR (campaign_qr), by id.',
    inputSchema: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          enum: Object.keys(DOWNLOADS).filter((k) => DOWNLOADS[k]?.image),
        },
        id: idSchema,
        query: { type: 'object', additionalProperties: true },
      },
      required: ['target', 'id'],
      additionalProperties: false,
    },
    annotations: {
      title: 'view image',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

export const isFileTool = (name: string) => FILE_TOOLS.some((t) => t.name === name);

function routePath(path: string, args: { id?: unknown; key?: unknown }, needs?: 'id' | 'key') {
  if (needs === 'id') return path.replace(':id', encodeURIComponent(String(args.id)));
  return path;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw || null;
  }
}

@Injectable()
export class McpFiles {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(ENV) private readonly env: Env,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(StaffSessionService) private readonly sessions: StaffSessionService,
  ) {}

  /** One file tool call, made with the MCP access token. */
  async call(
    name: string,
    args: Record<string, unknown>,
    ctx: { origin: string; token: string },
  ): Promise<FileToolOutcome> {
    switch (name) {
      case 'upload_link':
        return this.uploadLink(args, ctx.token);
      case 'upload_result':
        return this.uploadResult(args, ctx.token);
      case 'upload_apply':
        return this.uploadApply(args, ctx);
      case 'download_link':
        return this.downloadLink(args, ctx.token);
      case 'view_image':
        return this.viewImage(args, ctx);
      default:
        return text(`unknown_tool: ${name}`, true);
    }
  }

  private async caller(token: string) {
    const [row] = await this.db
      .select({ staffId: staffSessions.staffId, clientId: staffSessions.oauthClientId })
      .from(staffSessions)
      .where(eq(staffSessions.tokenHash, hashToken(token)));
    return row ?? null;
  }

  private async mint(
    token: string,
    input: { direction: 'upload' | 'download'; target: string; params: Record<string, unknown> },
  ) {
    const who = await this.caller(token);
    const base = this.env.PUBLIC_API_URL;
    if (!who || !base) return null;
    const secret = randomBytes(32).toString('base64url');
    const ttl = await this.settings.get('mcp.fileLinkTtlSeconds');
    const now = this.edges.clock.now();
    const expiresAt = new Date(now.getTime() + ttl * 1000);
    // links dead for a day go, with any workbook they held: upload_result has had its chance
    await this.db
      .delete(mcpFileLinks)
      .where(lt(mcpFileLinks.expiresAt, new Date(now.getTime() - 86_400_000)));
    const [row] = await this.db
      .insert(mcpFileLinks)
      .values({
        tokenHash: hashToken(secret),
        staffId: who.staffId,
        oauthClientId: who.clientId,
        direction: input.direction,
        target: input.target,
        params: input.params,
        expiresAt,
      })
      .returning({ id: mcpFileLinks.id });
    return {
      linkId: row!.id,
      url: `${base}/mcp/files/${secret}`,
      expiresAt: expiresAt.toISOString(),
    };
  }

  private async uploadLink(args: Record<string, unknown>, token: string) {
    const target = typeof args.target === 'string' ? UPLOADS[args.target] : undefined;
    if (!target) return text('invalid: target', true);
    const params: Record<string, unknown> = {};
    if (target.needs === 'id') {
      if (!Number.isInteger(args.id)) return text('invalid: id is required for this target', true);
      params.id = args.id;
    }
    if (target.needs === 'key') {
      if (typeof args.key !== 'string' || !args.key) return text('invalid: key is required', true);
      params.key = args.key;
    }
    const link = await this.mint(token, {
      direction: 'upload',
      target: String(args.target),
      params,
    });
    if (!link) return text('unavailable', true);
    return text({
      ...link,
      next: 'Give the owner this url. He opens it, picks the file and sends it; then call upload_result with linkId.',
    });
  }

  private async ownLink(args: Record<string, unknown>, token: string): Promise<Link | null> {
    const who = await this.caller(token);
    if (!who || !Number.isInteger(args.linkId)) return null;
    const [row] = await this.db
      .select()
      .from(mcpFileLinks)
      .where(and(eq(mcpFileLinks.id, Number(args.linkId)), eq(mcpFileLinks.staffId, who.staffId)));
    return row ?? null;
  }

  private async uploadResult(args: Record<string, unknown>, token: string) {
    const link = await this.ownLink(args, token);
    if (!link || link.direction !== 'upload') return text('not_found', true);
    if (!link.uploadedAt) {
      const expired = link.expiresAt <= this.edges.clock.now();
      return text({ status: expired ? 'expired' : 'waiting', expiresAt: link.expiresAt });
    }
    const ok = (link.resultStatus ?? 500) < 400;
    return text({
      status: ok ? 'done' : 'failed',
      httpStatus: link.resultStatus,
      uploadedAt: link.uploadedAt,
      result: link.result,
      ...(ok && UPLOADS[link.target]?.apply
        ? { next: 'If the report has no errors, upload_apply writes it.' }
        : {}),
    });
  }

  private async uploadApply(args: Record<string, unknown>, ctx: { origin: string; token: string }) {
    const link = await this.ownLink(args, ctx.token);
    const target = link ? UPLOADS[link.target] : undefined;
    if (!link || !target?.apply) return text('not_found: not an import link', true);
    const dryRun = link.result as { token?: string | null } | null;
    if (!link.file || !dryRun?.token) {
      return text('invalid: nothing to apply (no file yet, or its dry run had errors)', true);
    }
    const res = await fetch(`${ctx.origin}${target.apply}?token=${dryRun.token}`, {
      method: 'POST',
      headers: { ...replayHeaders(STAFF_COOKIE, ctx.token), 'content-type': CATALOG_IMPORT_MIME },
      body: new Uint8Array(link.file),
    });
    const body = parseJson(await res.text());
    return res.ok ? text(body) : text(`HTTP ${res.status}: ${JSON.stringify(body)}`, true);
  }

  private async downloadLink(args: Record<string, unknown>, token: string) {
    const target = typeof args.target === 'string' ? DOWNLOADS[args.target] : undefined;
    if (!target) return text('invalid: target', true);
    if (target.needs === 'id' && !Number.isInteger(args.id)) return text('invalid: id', true);
    const params = {
      ...(target.needs === 'id' ? { id: args.id } : {}),
      ...(args.query && typeof args.query === 'object' ? { query: args.query } : {}),
    };
    const link = await this.mint(token, {
      direction: 'download',
      target: String(args.target),
      params,
    });
    if (!link) return text('unavailable', true);
    return text({ url: link.url, expiresAt: link.expiresAt });
  }

  private async viewImage(args: Record<string, unknown>, ctx: { origin: string; token: string }) {
    const key = String(args.target);
    const target = DOWNLOADS[key];
    if (!target?.image || !Number.isInteger(args.id)) return text('invalid: target or id', true);
    const query = { ...((args.query as Record<string, unknown> | undefined) ?? {}) };
    if (key === 'campaign_qr') query.format = 'png';
    const res = await fetch(
      `${ctx.origin}${routePath(target.path, args, 'id')}${queryString(query)}`,
      { headers: replayHeaders(STAFF_COOKIE, ctx.token) },
    );
    if (!res.ok) return text(`HTTP ${res.status}: ${await res.text()}`, true);
    const mimeType = (res.headers.get('content-type') ?? '').split(';')[0]!.trim();
    const bytes = Buffer.from(await res.arrayBuffer());
    if (!IMAGE_TYPES.includes(mimeType) || bytes.length > MAX_INLINE_IMAGE) {
      const link = await this.downloadLink(args, ctx.token);
      return text(
        `Not shown inline (${mimeType || 'unknown type'}, ${bytes.length} bytes): ${link.content[0]?.type === 'text' ? link.content[0].text : ''}`,
      );
    }
    return {
      isError: false,
      content: [{ type: 'image' as const, data: bytes.toString('base64'), mimeType }],
    };
  }

  // ---- the link pages ----

  /** The live link behind a URL secret, with its member still allowed in. */
  async open(secret: string): Promise<{ link: Link } | { refusal: LinkRefusal }> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) return { refusal: 'gone' };
    const [row] = await this.db
      .select({ link: mcpFileLinks, member: staff })
      .from(mcpFileLinks)
      .innerJoin(staff, eq(staff.id, mcpFileLinks.staffId))
      .where(eq(mcpFileLinks.tokenHash, hashToken(secret)));
    if (!row || row.link.expiresAt <= this.edges.clock.now()) return { refusal: 'gone' };
    if (connectRefusal(row.member as StaffRow)) return { refusal: 'refused' };
    if (!(await this.settings.get('mcp.enabled'))) return { refusal: 'disabled' };
    // one file per link: after an upload that worked, the url opens nothing
    const { uploadedAt, resultStatus } = row.link;
    if (uploadedAt && (resultStatus ?? 500) < 400) return { refusal: 'gone' };
    return { link: row.link };
  }

  /** Runs one request as the link's member, in a session that lives only for it. */
  private async as(link: Link, origin: string, url: string, init: RequestInit): Promise<Response> {
    const session = await this.sessions.issue(link.staffId, {
      channel: 'mcp',
      oauthClientId: link.oauthClientId ?? 'claude',
      ttlSeconds: 300,
    });
    try {
      return await fetch(`${origin}${url}`, {
        ...init,
        headers: {
          ...(init.headers as Record<string, string>),
          ...replayHeaders(STAFF_COOKIE, session.token),
        },
      });
    } finally {
      await this.sessions.revoke(session.token);
    }
  }

  uploadKind(link: Link): Kind | null {
    return UPLOADS[link.target]?.kind ?? null;
  }

  /** The owner's file, sent to the link's route; the answer is kept for `upload_result`. */
  async upload(link: Link, origin: string, bytes: Buffer, contentType: string) {
    const target = UPLOADS[link.target];
    if (!target) return { status: 404, body: { code: 'not_found' } as unknown };
    const params = link.params as { id?: number; key?: string };
    const url =
      routePath(target.path, params, target.needs === 'id' ? 'id' : undefined) +
      (target.needs === 'key' ? queryString({ key: params.key }) : '');
    const type =
      target.kind === 'workbook'
        ? CATALOG_IMPORT_MIME
        : IMAGE_TYPES.includes(contentType)
          ? contentType
          : 'image/jpeg';
    const res = await this.as(link, origin, url, {
      method: target.method,
      headers: { 'content-type': type },
      body: new Uint8Array(bytes),
    });
    const body = parseJson(await res.text());
    await this.db
      .update(mcpFileLinks)
      .set({
        uploadedAt: this.edges.clock.now(),
        resultStatus: res.status,
        result: body as object,
        file: target.kind === 'workbook' ? bytes : null,
      })
      .where(eq(mcpFileLinks.id, link.id));
    return { status: res.status, body };
  }

  /** The export or file behind a download link, as the route answers it. */
  async download(link: Link, origin: string): Promise<Response | null> {
    const target = DOWNLOADS[link.target];
    if (!target) return null;
    const params = link.params as { id?: number; query?: Record<string, unknown> };
    const url = routePath(target.path, params, target.needs) + queryString(params.query);
    // one download per link: claimed before the file is made, given back if it could not be
    const now = this.edges.clock.now();
    const claimed = await this.db
      .update(mcpFileLinks)
      .set({ expiresAt: now })
      .where(and(eq(mcpFileLinks.id, link.id), gt(mcpFileLinks.expiresAt, now)))
      .returning({ id: mcpFileLinks.id });
    if (claimed.length === 0) return null;
    let res: Response | null = null;
    try {
      res = await this.as(link, origin, url, { method: 'GET' });
      return res;
    } finally {
      if (!res?.ok) {
        await this.db
          .update(mcpFileLinks)
          .set({ expiresAt: link.expiresAt })
          .where(eq(mcpFileLinks.id, link.id));
      }
    }
  }
}
