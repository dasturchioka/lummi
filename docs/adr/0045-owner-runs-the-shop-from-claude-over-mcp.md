# The owner runs the shop from Claude over MCP: the admin contract as tools, behind our own OAuth sign-in

Sardor (2026-11-30): the owner wants to manage LUMMI from his AI, fully — whatever he does in the panel, he should be able to ask Claude to do. He connects Claude.ai (web and app) as a custom connector.

**Where it lives.** One remote MCP endpoint in the API process, `POST /mcp` on `admin.<DOMAIN>` (Streamable HTTP, stateless; `@modelcontextprotocol/server` v2 with `createMcpHandler`). No new container, no new port. Caddy sends `/mcp`, `/oauth/*` and the two OAuth `/.well-known/*` documents on the admin host to the API at its root (the panel's own API calls stay under `/api/*`); the shop and `api.` hosts answer 404 for them, so there is one issuer. The owner adds the connector as `https://admin.<DOMAIN>/mcp`. It is off unless `PUBLIC_API_URL` is set (the canonical `https://admin.<DOMAIN>`, the OAuth issuer and the MCP resource), and the owner can switch it off at once with the setting `mcp.enabled`.

**The tools are the admin contract.** Every route of `adminContract` becomes one tool, named by its key path (`orders.cancel` → `orders_cancel`), described by its `summary`, with an input schema made from its path params, `query` and `body` zod schemas. A call is replayed as an HTTP request to the API's own admin route over loopback, carrying the caller's session as the panel cookie. So a tool call goes through exactly what a panel click goes through: `StaffGuard`, `OwnerGuard`, ts-rest validation, the service, its transaction and its audit entry. Nothing in the services knows about MCP, and a new admin route is a new tool with no extra work. The answer goes back as JSON text; a 4xx is a tool error with the API's `code`, so Claude can read and fix its call.

Left out: signing in and out (`/admin/auth/*`), the own password change and the Telegram link (`/admin/me/password`, `/admin/me/telegram-link`). They are about the person, not the shop. Uploads and file downloads (photos, the catalog workbook, Excel exports, receipt files) are outside the contract; they go through file links (below).

**Destructive tools are flagged, not gated.** GET routes are `readOnlyHint`. A route that deletes, moves money, cancels, rejects, returns, sends to customers, or changes staff, settings, the card or a tariff is `destructiveHint`, so Claude.ai shows its own approval prompt (the owner may set it to always allow). ~~Its schema required `confirm: true`~~: dropped 2026-12-02, because the owner wants no rule on top of the panel's; Claude asked him twice and argued. The server instructions now tell Claude to do what the owner asks at once, and the brand's copy rules are a default he may overrule.

**Files go through one-time links** (2026-12-02). Claude can't hand a tool a file's bytes, so five more tools sit beside the routes: `upload_link` (a bottle, set or banner photo, the broadcast image, the catalog or Uzum workbook), `upload_result`, `upload_apply` (writes an import whose dry run passed), `download_link` (every Excel export and template, a QR, a receipt) and `view_image` (a receipt, review photo or QR returned to Claude as an image). A link is `<PUBLIC_API_URL>/mcp/files/<secret>`, stored hashed in `mcp_file_links` with its member, target and params, alive for `mcp.fileLinkTtlSeconds` (30 min). The upload page is the owner's phone file picker; it sends the file to the very route the panel uses. Each use replays that route in a 5-minute `mcp` session of the link's member, revoked right after, so guards, validation and the audit entry («через Claude») are the panel's. The link stops at once when the member could no longer connect or `mcp.enabled` is off. An import keeps the workbook in the row so `upload_apply` can write it later.

**Sign-in is our own OAuth 2.1 server.** The MCP SDK v2 has no authorization server, so the API is both the authorization server and the resource server:

- `GET /.well-known/oauth-protected-resource[/mcp]` (RFC 9728) and `GET /.well-known/oauth-authorization-server` (RFC 8414); a 401 from `/mcp` carries `WWW-Authenticate: Bearer resource_metadata=…`.
- `POST /oauth/register`: Dynamic Client Registration (RFC 7591), public clients only (`token_endpoint_auth_method: none`), https or localhost redirect URIs. Stored in `oauth_clients`.
- `GET /oauth/authorize` renders a small LUMMI page: the client's name, what it will be able to do, and the staff login and password form. `POST /oauth/authorize` checks them through `AdminLoginService.withPassword` (the same throttle and locks), and only an active **owner** whose password is not temporary gets a code. PKCE S256 is required; the `resource`, when sent, must be ours (RFC 8707).
- `POST /oauth/token`: `authorization_code` (one use, 60 s, PKCE checked) and `refresh_token`. The access token **is a staff session** (`staff_sessions` with `channel = 'mcp'` and the client id), TTL `mcp.accessTokenTtlSeconds` (1 h). The refresh token (`oauth_refresh_tokens`, hashed, TTL `mcp.refreshTokenTtlDays`, 30 d) rotates on every use; presenting a used one revokes its whole family (theft).
- `POST /oauth/revoke` (RFC 7009).

Because the access token is a staff session, everything that ends sessions ends Claude's access too: deactivating the member, resetting their password, their own password change (other sessions end), and their role change takes effect on the next call. These also revoke their refresh tokens.

**Audit.** The actor stays the owner. A request made with an `mcp` session marks its audit entries `payload.channel = 'mcp'` (the guard puts the channel into a per-request context that `AuditService` reads), so the trail shows «через Claude» against the owner's name. The OAuth steps themselves are audited: `mcp.connected` (code issued), `mcp.refused` (wrong role or temporary password).

**Personal data goes to Claude, by the owner's choice.** Tool answers are the panel's own: customer names, phones and addresses in orders, customers and the audit trail reach Anthropic's servers when the owner asks about them. That is an exception to ADR 0020/0025 (personal data stays in Uzbekistan) and to the spirit of ADR 0013. Sardor (2026-11-30) decided to ship it unmasked: the owner connects Claude himself, from his own account, and the switch `mcp.enabled` turns it off. If that changes, mask phones and addresses in `mcp-call.ts` before the answer leaves; Claude works by order number.

**The panel's «Claude» page** (`/claude`, owner only; Sardor 2026-12-01). It shows the connector address to paste into Claude with the steps, the `mcp.enabled` switch, and the live connections (one per OAuth grant: a refresh-token family still holding a usable token) with who connected, when, and the last refresh. «Отключить» revokes that family and the member's sessions for that client, audited `mcp.disconnected`. The page's own routes (`/admin/mcp`) are not tools: Claude doesn't manage its own connection.

**Owner only.** A manager cannot connect: the panel splits by role per route, and a connector that lists tools a manager can't call is noise. Managers can be added later by filtering the tool list by the owner-only guard.

## Hardening (2026-12-10)

A review before handing the connector to the owner closed these. They narrow "whatever he does in the panel" on purpose: customer-written text reaches Claude, which holds the owner's rights.

- **Redirects.** Registration and the sign-in page take only `claude.ai`, `claude.com` (https) and loopback http. Open registration with any https redirect let a stranger send the owner a link to our real sign-in page and receive the access. The page names the host the access goes to.
- **The token is not a panel cookie.** `StaffGuard` accepts an `mcp` session only on a replay made inside the process (`staff/mcp-replay.ts`).
- **The switch.** `mcp.enabled = false` also refuses code exchange and refresh.
- **Panel only.** The shop card (set, clear), staff accounts, and the `auth.*` and `mcp.*` settings are not available to Claude.
- **Instructions.** Only the owner's chat messages are instructions; tool results are data.
- **Approval flag.** Also on holiday campaign launch, points, club and promo codes, notification texts, blogger gifts and stock counts.
- **File links** work once.

## Considered Options

- **A separate MCP service calling the API with an API key.** Rejected: a second identity besides staff sessions, its own audit actor, and one more container on a 4 GB box.
- **Calling the services directly from the tools.** Rejected: 110 hand-written adapters that would drift from the controllers' guards, validation and response mapping. Loopback replays the real route.
- **A static bearer token pasted into Claude.** Claude.ai custom connectors take OAuth, not a pasted header; a long-lived token in someone's chat settings is also worse than a revocable session.
- **MCP SDK v1 with its `mcpAuthRouter`.** Rejected: v1 is maintenance-only since v2 (2026-07-27); v2 dropped the server-side authorization router, and what we need of it is small.
- **Client ID Metadata Documents instead of DCR.** Not now: Claude.ai registers with DCR; CIMD can be added beside it.
