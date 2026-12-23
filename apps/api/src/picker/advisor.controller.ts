import { contract, MAX_PHOTO_BYTES } from '@lummi/contracts';
import { Controller, HttpCode, HttpException, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import type { Request } from 'express';
import { SessionCustomerId, SessionGuard } from '../auth/session.guard';
import { readBody } from '../receipts/read-body';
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

  /** Raw image bytes, outside the ts-rest contract (it has no raw bodies), like receipts. */
  @Post('me/advisor/photo')
  @HttpCode(200)
  async photo(@SessionCustomerId() customerId: number, @Req() req: Request) {
    const parsed: unknown = req.body;
    const bytes = Buffer.isBuffer(parsed) ? parsed : await readBody(req, MAX_PHOTO_BYTES);
    if (!bytes) throw new HttpException({ code: 'too_large' }, 413);
    const r = await this.advisor.photo(customerId, bytes);
    if (r === null) throw new HttpException({ code: 'disabled' }, 403);
    if (r === 'unreadable') throw new HttpException({ code: 'unreadable' }, 422);
    return r;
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
