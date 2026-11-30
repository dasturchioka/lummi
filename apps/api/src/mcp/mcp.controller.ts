import { toNodeHandler } from '@modelcontextprotocol/node';
import {
  createMcpHandler,
  Server,
  type AuthInfo,
  type McpRequestContext,
} from '@modelcontextprotocol/server';
import { All, Controller, Inject, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Env } from '../env';
import { SettingsService } from '../settings/settings.service';
import { StaffSessionService } from '../staff/staff-session.service';
import { ENV } from '../tokens';
import { callAdminRoute } from './mcp-call';
import { adminToolByName, adminTools } from './mcp-tools';
import { connectRefusal, MCP_SCOPE } from './oauth.service';
import { MCP_PATH, protectedResourceMetadataUrl } from './oauth.controller';

/** What Claude reads before it starts: the shop's rules that a tool schema can't say. */
const INSTRUCTIONS = `LUMMI is a perfume shop in Uzbekistan (Telegram Mini App + bot). You act as the shop's owner: every tool is a route of the owner's admin panel, with the owner's rights, and every change is logged under the owner's name, marked "via Claude".

- Start with \`home\` (the work queue and today's money) or \`orders_board\`; find things with the list tools before acting on an id.
- Money is integer so'm (UZS); show it as "100 000 сум". Dates are Asia/Tashkent; date filters take YYYY-MM-DD.
- Customer-facing text is bilingual: always fill both RU (*Ru) and UZ Latin (*Uz) fields. Address customers as «вы» / «siz»; warm, confident tone; at most 1–2 emoji in broadcasts.
- Fragrances are "по мотивам <Brand> <Name>" / "<Brand> <Name> asosida". Never write "копия", "реплика", "оригинал", "Oil Perfume", "масляные духи", fragrance numbers or concentration %.
- PUT tools replace the whole object: read it first with the matching get tool and send every field back.
- Mutations that take \`expectedStatus\`, \`expected\` or similar guard against a stale read: pass what you just read; a 409 means it changed — read again.
- Tools marked destructive need \`confirm: true\`: say exactly what will change, ask the owner, and set it only after a clear yes. Never confirm on your own.
- Payments: the money on the card (credits) is the truth, never a screenshot. Confirm a payment only against a matching credit.
- An error answer carries the API's code (e.g. 409 conflict, 422 with what to fix): read it and adjust, don't retry blindly.`;

/**
 * The MCP endpoint (ADR 0045): Streamable HTTP, stateless. The bearer token is an `mcp` staff
 * session of an owner; each tool call is replayed against the admin route it names.
 */
@Controller()
export class McpController {
  private readonly handle = toNodeHandler(createMcpHandler((ctx) => this.server(ctx)));

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(StaffSessionService) private readonly sessions: StaffSessionService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  @All(MCP_PATH.slice(1))
  async mcp(@Req() req: Request, @Res() res: Response): Promise<void> {
    const base = this.env.PUBLIC_API_URL;
    if (!base) {
      res.status(404).json({ code: 'not_found' });
      return;
    }
    const auth = await this.authenticate(req);
    if (auth === 'disabled') {
      res.status(403).json({
        error: 'access_disabled',
        error_description: 'MCP access is switched off in the shop settings',
      });
      return;
    }
    if (!auth) {
      res
        .status(401)
        .set(
          'WWW-Authenticate',
          `Bearer resource_metadata="${protectedResourceMetadataUrl(base)}", scope="${MCP_SCOPE}"`,
        )
        .json({ error: 'invalid_token' });
      return;
    }
    // the replay goes back in through the address this request arrived on
    const host = (req.socket.localAddress ?? '127.0.0.1').replace(/^::ffff:/, '');
    const origin = `http://${host.includes(':') ? `[${host}]` : host}:${req.socket.localPort}`;
    const withAuth = Object.assign(req, {
      auth: { ...auth, extra: { origin } } satisfies AuthInfo,
    });
    await this.handle(withAuth, res, req.body);
  }

  /** A live `mcp` session of an owner who may still connect, with the switch on. */
  private async authenticate(req: Request): Promise<AuthInfo | 'disabled' | null> {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return null;
    const session = await this.sessions.resolveSession(token);
    if (!session || session.channel !== 'mcp' || connectRefusal(session.staff)) return null;
    if (!(await this.settings.get('mcp.enabled'))) return 'disabled';
    return { token, clientId: 'claude', scopes: [MCP_SCOPE] };
  }

  private server(ctx: McpRequestContext): Server {
    const server = new Server(
      { name: 'lummi', title: 'LUMMI shop', version: '1.0.0' },
      { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
    );
    server.setRequestHandler('tools/list', () => ({
      tools: adminTools().map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        annotations: t.annotations,
      })),
    }));
    server.setRequestHandler('tools/call', async (request) => {
      const tool = adminToolByName(request.params.name);
      const auth = ctx.authInfo;
      const origin = auth?.extra?.origin;
      if (!tool || !auth || typeof origin !== 'string') {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `unknown_tool: ${request.params.name}` }],
        };
      }
      const out = await callAdminRoute(tool, request.params.arguments ?? {}, {
        origin,
        token: auth.token,
      });
      return { isError: out.isError, content: [{ type: 'text' as const, text: out.text }] };
    });
    return server;
  }
}
