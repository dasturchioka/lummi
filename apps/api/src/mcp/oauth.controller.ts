import { Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AdminLoginService } from '../admin/admin-login.service';
import type { Env } from '../env';
import { SettingsService } from '../settings/settings.service';
import { clientAddress } from '../staff/client-address';
import { ENV } from '../tokens';
import { authorizePage, badRequestPage, pageLang, type PageError } from './authorize-page';
import { allowedRedirect, connectRefusal, McpOAuth, MCP_SCOPE, OAuthError } from './oauth.service';

/** The MCP endpoint's path; the protected resource is `<PUBLIC_API_URL>/mcp`. */
export const MCP_PATH = '/mcp';

export const protectedResourceMetadataUrl = (base: string) =>
  `${base}/.well-known/oauth-protected-resource${MCP_PATH}`;

type Params = Record<string, string | undefined>;

function str(source: unknown, key: string): string | undefined {
  const v = (source as Record<string, unknown> | undefined)?.[key];
  return typeof v === 'string' ? v : undefined;
}

const tashkentTime = (d: Date) =>
  new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Asia/Tashkent',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);

/**
 * The authorization server Claude signs in through (ADR 0045): discovery metadata, client
 * registration, the owner's sign-in page, and the token endpoint. 404 everywhere while
 * `PUBLIC_API_URL` is unset.
 */
@Controller()
export class McpOAuthController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(McpOAuth) private readonly oauth: McpOAuth,
    @Inject(AdminLoginService) private readonly login: AdminLoginService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  private base(res: Response): string | null {
    const base = this.env.PUBLIC_API_URL;
    if (!base) res.status(404).json({ code: 'not_found' });
    return base ?? null;
  }

  private resourceMetadata(res: Response) {
    const base = this.base(res);
    if (!base) return;
    res.json({
      resource: `${base}${MCP_PATH}`,
      authorization_servers: [base],
      scopes_supported: [MCP_SCOPE],
      bearer_methods_supported: ['header'],
      resource_name: 'LUMMI',
    });
  }

  /** RFC 9728, at the path-suffixed URI clients try first and at the root. */
  @Get('.well-known/oauth-protected-resource/mcp')
  resourceMetadataForMcp(@Res() res: Response) {
    this.resourceMetadata(res);
  }

  @Get('.well-known/oauth-protected-resource')
  resourceMetadataRoot(@Res() res: Response) {
    this.resourceMetadata(res);
  }

  /** RFC 8414. */
  @Get('.well-known/oauth-authorization-server')
  serverMetadata(@Res() res: Response) {
    const base = this.base(res);
    if (!base) return;
    res.json({
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/oauth/token`,
      registration_endpoint: `${base}/oauth/register`,
      revocation_endpoint: `${base}/oauth/revoke`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      revocation_endpoint_auth_methods_supported: [
        'none',
        'client_secret_post',
        'client_secret_basic',
      ],
      scopes_supported: [MCP_SCOPE],
      authorization_response_iss_parameter_supported: true,
    });
  }

  @Post('oauth/register')
  async register(@Req() req: Request, @Res() res: Response) {
    if (!this.base(res)) return;
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      res
        .status(201)
        .set('Cache-Control', 'no-store')
        .json(await this.oauth.register(body));
    } catch (e) {
      this.oauthError(res, e);
    }
  }

  @Get('oauth/authorize')
  async authorizeForm(@Req() req: Request, @Res() res: Response) {
    if (!this.base(res)) return;
    await this.authorize(req, res, req.query as Params, null);
  }

  @Post('oauth/authorize')
  @HttpCode(200)
  async authorizeSubmit(@Req() req: Request, @Res() res: Response) {
    if (!this.base(res)) return;
    const body = (req.body ?? {}) as Params;
    await this.authorize(req, res, body, {
      login: str(body, 'login') ?? '',
      password: str(body, 'password') ?? '',
    });
  }

  /** Both faces of the authorization endpoint: the form, and the form sent back. */
  private async authorize(
    req: Request,
    res: Response,
    p: Params,
    credentials: { login: string; password: string } | null,
  ) {
    const base = this.env.PUBLIC_API_URL as string;
    const lang = pageLang(req.headers['accept-language']);
    res.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'",
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
    });
    const client = await this.oauth.client(str(p, 'client_id'));
    const redirectUri =
      str(p, 'redirect_uri') ??
      (client?.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
    // an unknown client or a redirect it never registered: never redirect, say so on our page
    if (
      !client ||
      !redirectUri ||
      !client.redirectUris.includes(redirectUri) ||
      // a client registered before the host rule is held to it as well
      !allowedRedirect(redirectUri)
    ) {
      res.status(400).type('html').send(badRequestPage(lang));
      return;
    }
    const state = str(p, 'state');
    const back = (params: Record<string, string>) => {
      const url = new URL(redirectUri);
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
      if (state !== undefined) url.searchParams.set('state', state);
      url.searchParams.set('iss', base);
      res.redirect(302, url.toString());
    };
    const challenge = str(p, 'code_challenge');
    const resource = str(p, 'resource')?.replace(/\/+$/, '');
    if (str(p, 'response_type') !== 'code') {
      back({ error: 'unsupported_response_type' });
      return;
    }
    if (
      !challenge ||
      !/^[A-Za-z0-9_-]{43}$/.test(challenge) ||
      str(p, 'code_challenge_method') !== 'S256'
    ) {
      back({ error: 'invalid_request', error_description: 'PKCE S256 is required' });
      return;
    }
    if (resource && resource !== `${base}${MCP_PATH}` && resource !== base) {
      back({ error: 'invalid_target', error_description: 'unknown resource' });
      return;
    }

    const hidden: Record<string, string> = {
      response_type: 'code',
      client_id: client.id,
      redirect_uri: redirectUri,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      ...(state !== undefined ? { state } : {}),
      ...(resource ? { resource } : {}),
      ...(str(p, 'scope') ? { scope: str(p, 'scope') as string } : {}),
    };
    const clientName = client.name ?? 'Claude';
    const page = (status: number, extra: { error?: PageError; lockedUntil?: string } = {}) =>
      res
        .status(status)
        .type('html')
        .send(
          authorizePage({
            lang,
            clientName,
            returnHost: new URL(redirectUri).host,
            hidden,
            login: credentials?.login,
            ...extra,
          }),
        );

    if (!(await this.settings.get('mcp.enabled'))) {
      page(403, { error: 'disabled' });
      return;
    }
    if (!credentials) {
      page(200);
      return;
    }
    const checked = await this.login.checkPassword(credentials, clientAddress(req));
    if (!checked.ok) {
      if (checked.code === 'locked') page(429, { lockedUntil: tashkentTime(checked.retryAt) });
      else
        page(checked.status, {
          error: checked.code === 'no_access' ? 'no_access' : 'invalid_credentials',
        });
      return;
    }
    const refusal = connectRefusal(checked.staff);
    if (refusal) {
      await this.oauth.recordRefusal(checked.staff, refusal, client);
      page(403, { error: refusal });
      return;
    }
    const code = await this.oauth.issueCode({
      client,
      member: checked.staff,
      redirectUri,
      codeChallenge: challenge,
    });
    back({ code });
  }

  /** Client credentials from the body or HTTP Basic (RFC 6749 §2.3.1). */
  private clientCredentials(req: Request): { id?: string; secret?: string } {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Basic ')) {
      const decoded = Buffer.from(auth.slice(6), 'base64').toString('utf8');
      const i = decoded.indexOf(':');
      if (i > 0) {
        return {
          id: decodeURIComponent(decoded.slice(0, i)),
          secret: decodeURIComponent(decoded.slice(i + 1)),
        };
      }
    }
    return { id: str(req.body, 'client_id'), secret: str(req.body, 'client_secret') };
  }

  @Post('oauth/token')
  @HttpCode(200)
  async token(@Req() req: Request, @Res() res: Response) {
    if (!this.base(res)) return;
    res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' });
    try {
      const { id, secret } = this.clientCredentials(req);
      const client = await this.oauth.authenticateClient(id, secret);
      const grant = str(req.body, 'grant_type');
      if (grant === 'authorization_code') {
        res.json(
          await this.oauth.exchangeCode({
            client,
            code: str(req.body, 'code'),
            redirectUri: str(req.body, 'redirect_uri'),
            codeVerifier: str(req.body, 'code_verifier'),
          }),
        );
      } else if (grant === 'refresh_token') {
        res.json(await this.oauth.refresh(client, str(req.body, 'refresh_token')));
      } else {
        throw new OAuthError('unsupported_grant_type', 'authorization_code or refresh_token');
      }
    } catch (e) {
      this.oauthError(res, e);
    }
  }

  @Post('oauth/revoke')
  @HttpCode(200)
  async revoke(@Req() req: Request, @Res() res: Response) {
    if (!this.base(res)) return;
    try {
      const { id, secret } = this.clientCredentials(req);
      await this.oauth.authenticateClient(id, secret);
      await this.oauth.revoke(str(req.body, 'token'));
      res.status(200).json({});
    } catch (e) {
      this.oauthError(res, e);
    }
  }

  private oauthError(res: Response, e: unknown) {
    if (!(e instanceof OAuthError)) throw e;
    if (e.status === 401) res.set('WWW-Authenticate', 'Basic realm="lummi"');
    res.status(e.status).json({ error: e.code, error_description: e.description });
  }
}
