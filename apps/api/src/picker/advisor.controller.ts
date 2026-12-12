import { contract } from '@lummi/contracts';
import { Controller, Inject, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { SessionCustomerId, SessionGuard } from '../auth/session.guard';
import { AdvisorService } from './advisor.service';

/** The Mini App's AI advisor chat (ADR 0066, «In the Mini App»). */
@Controller()
@UseGuards(SessionGuard)
export class AdvisorController {
  constructor(@Inject(AdvisorService) private readonly advisor: AdvisorService) {}

  @TsRestHandler(contract.me.advisor)
  get(@SessionCustomerId() customerId: number) {
    return tsRestHandler(contract.me.advisor, async () => ({
      status: 200 as const,
      body: await this.advisor.get(customerId),
    }));
  }

  @TsRestHandler(contract.me.advisorSay)
  say(@SessionCustomerId() customerId: number) {
    return tsRestHandler(contract.me.advisorSay, async ({ body }) => {
      const r = await this.advisor.say(customerId, body.text);
      return r
        ? { status: 200 as const, body: r }
        : { status: 403 as const, body: { code: 'disabled' as const } };
    });
  }

  @TsRestHandler(contract.me.advisorReset)
  reset(@SessionCustomerId() customerId: number) {
    return tsRestHandler(contract.me.advisorReset, async () => {
      const r = await this.advisor.reset(customerId);
      return r
        ? { status: 200 as const, body: r }
        : { status: 403 as const, body: { code: 'disabled' as const } };
    });
  }
}
