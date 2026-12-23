import { z } from 'zod';

/**
 * One live Claude connection (ADR 0045): an OAuth grant, i.e. one refresh-token family still
 * holding a usable token. `id` is the family; disconnecting it ends the grant and its sessions.
 */
export const mcpConnectionSchema = z.object({
  id: z.string(),
  client: z.string().nullable(),
  staff: z.object({ id: z.number().int(), name: z.string() }),
  connectedAt: z.string().datetime(),
  lastActiveAt: z.string().datetime(),
});
export type McpConnectionDto = z.infer<typeof mcpConnectionSchema>;

/** The owner's «Claude» page: where to point the connector, the switch, and who is connected. */
export const adminMcpSchema = z.object({
  /** `https://admin.<domain>/mcp`; null when the server has no `PUBLIC_API_URL` (MCP off). */
  url: z.string().url().nullable(),
  enabled: z.boolean(),
  connections: z.array(mcpConnectionSchema),
});
export type AdminMcpDto = z.infer<typeof adminMcpSchema>;

export const mcpConnectionParamsSchema = z.object({ id: z.string().min(1).max(64) });
