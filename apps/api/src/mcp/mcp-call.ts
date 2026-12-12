import type { Request } from 'express';
import { replayHeaders } from '../staff/mcp-replay';
import { STAFF_COOKIE } from '../staff/staff-session.service';
import type { AdminTool } from './mcp-tools';

/** What a tool call answers: the route's JSON as text, or the API's error for Claude to fix. */
export interface ToolOutcome {
  isError: boolean;
  text: string;
}

/** Beyond this the answer is cut; a list tool can always be paged or filtered. */
const MAX_RESULT_CHARS = 120_000;

export function queryString(query: unknown): string {
  if (!query || typeof query !== 'object') return '';
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query as Record<string, unknown>)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) for (const item of v) params.append(k, String(item));
    else params.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

/**
 * Replays one tool call as the admin route it stands for (ADR 0045), over loopback, with the MCP
 * access token as the panel's session cookie: the route's guards, validation, service and audit
 * run as for a click in the panel.
 */
export async function callAdminRoute(
  tool: AdminTool,
  args: Record<string, unknown>,
  ctx: { origin: string; token: string },
): Promise<ToolOutcome> {
  let path = tool.route.path;
  for (const name of tool.pathParams) {
    const value = args[name];
    if (value === undefined || value === null || value === '') {
      return { isError: true, text: `missing_param: ${name}` };
    }
    path = path.replace(`:${name}`, encodeURIComponent(String(value)));
  }
  const headers = replayHeaders(STAFF_COOKIE, ctx.token);
  let body: string | undefined;
  if (tool.hasBody && args.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(args.body);
  }
  const url = `${ctx.origin}${path}${tool.hasQuery ? queryString(args.query) : ''}`;
  const res = await fetch(url, { method: tool.route.method, headers, body });
  const raw = await res.text();
  let text = raw;
  try {
    text = JSON.stringify(JSON.parse(raw));
  } catch {
    // not JSON (an empty 204): pass it as it came
  }
  if (!text) text = res.ok ? 'ok' : '';
  if (text.length > MAX_RESULT_CHARS) {
    text = `${text.slice(0, MAX_RESULT_CHARS)}… [cut at ${MAX_RESULT_CHARS} characters: page or filter the request]`;
  }
  return res.ok
    ? { isError: false, text }
    : { isError: true, text: `HTTP ${res.status}: ${text || res.statusText}` };
}

/** A replay goes back in through the address the request arrived on. */
export function loopbackOrigin(req: Request): string {
  const host = (req.socket.localAddress ?? '127.0.0.1').replace(/^::ffff:/, '');
  return `http://${host.includes(':') ? `[${host}]` : host}:${req.socket.localPort}`;
}
