import { randomBytes } from 'node:crypto';

/**
 * An `mcp` session is good only for the replay the MCP endpoint and its file links make of an
 * admin route (ADR 0045). The replay stays inside this process and carries a secret made at start,
 * so the token Claude holds is no panel cookie: whoever else gets it can only call `/mcp`.
 */
export const MCP_REPLAY_HEADER = 'x-lummi-mcp-replay';
export const MCP_REPLAY_SECRET = randomBytes(32).toString('base64url');

/** The headers of one replayed request: the session as the panel cookie, and the proof. */
export const replayHeaders = (cookieName: string, token: string): Record<string, string> => ({
  cookie: `${cookieName}=${token}`,
  [MCP_REPLAY_HEADER]: MCP_REPLAY_SECRET,
});
