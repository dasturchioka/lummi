import { adminContract, type AdminMcpDto } from '@lummi/contracts';
import type { StaffRow } from '@lummi/db';
import { Controller, Inject, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import type { Env } from '../env';
import { SettingsService } from '../settings/settings.service';
import { CurrentStaff, OwnerGuard, StaffGuard } from '../staff/staff.guard';
import { ENV } from '../tokens';
import { MCP_PATH } from './oauth.controller';
import { McpOAuth } from './oauth.service';

/** Owner only: the panel's «Claude» page (ADR 0045). The switch itself is the `mcp.enabled` setting. */
@Controller()
@UseGuards(StaffGuard, OwnerGuard)
export class McpAdminController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(McpOAuth) private readonly oauth: McpOAuth,
  ) {}

  private async state(): Promise<AdminMcpDto> {
    const base = this.env.PUBLIC_API_URL;
    return {
      url: base ? `${base}${MCP_PATH}` : null,
      enabled: await this.settings.get('mcp.enabled'),
      connections: await this.oauth.connections(),
    };
  }

  @TsRestHandler(adminContract.mcp.get)
  get() {
    return tsRestHandler(adminContract.mcp.get, async () => ({
      status: 200 as const,
      body: await this.state(),
    }));
  }

  @TsRestHandler(adminContract.mcp.disconnect)
  disconnect(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.mcp.disconnect, async ({ params }) => {
      if (!(await this.oauth.disconnect(actor, params.id))) {
        return { status: 404 as const, body: { code: 'not_found' as const } };
      }
      return { status: 200 as const, body: await this.state() };
    });
  }
}
