import { adminContract } from '@lummi/contracts';
import { isAppRoute, type AppRoute, type AppRouter } from '@ts-rest/core';
import type { ZodTypeAny } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

/**
 * The admin contract as MCP tools (ADR 0045): one tool per route, so a new admin route is a new
 * tool. A call is replayed against the route itself (`mcp-call.ts`); nothing here runs business
 * logic.
 */

type JsonSchema = Record<string, unknown>;

export interface ToolAnnotations {
  title: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface AdminTool {
  name: string;
  description: string;
  inputSchema: JsonSchema & { type: 'object' };
  annotations: ToolAnnotations;
  route: AppRoute;
  /** Path parameter names, in path order. */
  pathParams: string[];
  hasQuery: boolean;
  hasBody: boolean;
  /** Needs `confirm: true` (the owner said yes). */
  destructive: boolean;
}

/** About the person, not the shop: signing in and out, the own password, the Telegram link. */
const EXCLUDED = new Set([
  'loginWidget',
  'passwordLogin',
  'devLogin',
  'logout',
  'changePassword',
  'telegramLink',
  // the connector's own page: Claude doesn't manage its own connection
  'mcp.get',
  'mcp.disconnect',
]);

/**
 * Not a DELETE, yet it removes, moves money, cancels, rejects, returns, sends to customers, or
 * changes staff, settings, the card, a tariff or a whole fragrance: the owner confirms first.
 */
const DESTRUCTIVE = new Set([
  'staff.create',
  'staff.update',
  'staff.setRole',
  'staff.resetPassword',
  'settings.update',
  'shopCard.set',
  'catalog.fragrances.update',
  'customers.setBirthDate',
  'orders.fulfil',
  'orders.cancel',
  'orders.confirmPayment',
  'orders.rejectReceipt',
  'orders.return',
  'orders.refund',
  'credits.markNotForOrder',
  'regions.setTariff',
  'broadcasts.create',
  'warehouse.correctOilReceipt',
  'warehouse.voidOilReceipt',
  'uzum.void',
]);

/** Reaches outside the shop's own data: Telegram messages to customers. */
const OPEN_WORLD = new Set(['broadcasts.create', 'broadcasts.test']);

const CONFIRM_NOTE =
  ' ⚠ Changes real shop data that customers or money depend on: describe exactly what you will do, ask the owner, and call with confirm: true only after they say yes.';

/** `orders.confirmPayment` → `orders_confirm_payment` (MCP names: [A-Za-z0-9_-], ≤ 64). */
export function toolName(key: string): string {
  return key
    .replace(/\./g, '_')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase();
}

function isZod(value: unknown): value is ZodTypeAny {
  return typeof value === 'object' && value !== null && '_def' in value && 'safeParse' in value;
}

function jsonSchema(schema: ZodTypeAny): JsonSchema {
  const out = zodToJsonSchema(schema, {
    target: 'jsonSchema7',
    $refStrategy: 'none',
    // dates travel as ISO strings
    dateStrategy: 'string',
  }) as JsonSchema;
  delete out.$schema;
  delete out.definitions;
  return out;
}

function pathParamNames(path: string): string[] {
  return [...path.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1] as string);
}

function pathParamSchemas(route: AppRoute, names: string[]): Record<string, JsonSchema> {
  const declared = isZod(route.pathParams) ? jsonSchema(route.pathParams) : undefined;
  const props = (declared?.properties ?? {}) as Record<string, JsonSchema>;
  return Object.fromEntries(names.map((n) => [n, props[n] ?? { type: ['string', 'number'] }]));
}

function bodyIsOptional(schema: ZodTypeAny): boolean {
  return schema.safeParse(undefined).success;
}

function buildTool(key: string, route: AppRoute): AdminTool {
  const name = toolName(key);
  const pathParams = pathParamNames(route.path);
  const destructive = route.method === 'DELETE' || DESTRUCTIVE.has(key);
  const properties: Record<string, JsonSchema> = { ...pathParamSchemas(route, pathParams) };
  const required: string[] = [...pathParams];

  const query = isZod(route.query) ? route.query : undefined;
  if (query) {
    properties.query = { ...jsonSchema(query), description: 'URL query parameters' };
    if (!query.safeParse({}).success) required.push('query');
  }
  const body = 'body' in route && isZod(route.body) ? route.body : undefined;
  if (body) {
    properties.body = { ...jsonSchema(body), description: 'JSON request body' };
    if (!bodyIsOptional(body)) required.push('body');
  }
  if (destructive) {
    properties.confirm = {
      type: 'boolean',
      const: true,
      description: 'true only after the owner explicitly agreed to this exact change',
    };
    required.push('confirm');
  }

  const summary = route.summary ?? `${route.method} ${route.path}`;
  const read = route.method === 'GET';
  return {
    name,
    description: `${summary}. [${route.method} ${route.path}]${destructive ? CONFIRM_NOTE : ''}`,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    annotations: {
      title: name.replace(/_/g, ' '),
      readOnlyHint: read,
      destructiveHint: destructive,
      idempotentHint: read || route.method === 'PUT',
      openWorldHint: OPEN_WORLD.has(key),
    },
    route,
    pathParams,
    hasQuery: Boolean(query),
    hasBody: Boolean(body),
    destructive,
  };
}

function collect(router: AppRouter, prefix: string[] = [], out: AdminTool[] = []): AdminTool[] {
  for (const [k, v] of Object.entries(router)) {
    const key = [...prefix, k].join('.');
    if (isAppRoute(v)) {
      if (!EXCLUDED.has(key)) out.push(buildTool(key, v));
    } else {
      collect(v, [...prefix, k], out);
    }
  }
  return out;
}

let cached: AdminTool[] | undefined;

/** Built once per process: the contract does not change while it runs. */
export function adminTools(): AdminTool[] {
  cached ??= collect(adminContract);
  return cached;
}

export const adminToolByName = (name: string): AdminTool | undefined =>
  adminTools().find((t) => t.name === name);
