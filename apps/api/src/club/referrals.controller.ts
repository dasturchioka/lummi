import { adminContract, contract } from '@lummi/contracts';
import { Controller, Inject, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { SessionCustomerId, SessionGuard } from '../auth/session.guard';
import { StaffGuard } from '../staff/staff.guard';
import { ReferralsService } from './referrals.service';

/** The Profile's referral link and the friend's open of `r_<code>` (ADR 0053). */
@Controller()
@UseGuards(SessionGuard)
export class ReferralsController {
  constructor(@Inject(ReferralsService) private readonly referrals: ReferralsService) {}

  @TsRestHandler(contract.me.referral)
  me(@SessionCustomerId() customerId: number) {
    return tsRestHandler(contract.me.referral, async () => ({
      status: 200 as const,
      body: await this.referrals.me(customerId),
    }));
  }

  @TsRestHandler(contract.referrals.open)
  open(@SessionCustomerId() customerId: number) {
    return tsRestHandler(contract.referrals.open, async ({ body }) => ({
      status: 200 as const,
      body: await this.referrals.open(customerId, body.code),
    }));
  }
}

/** Invitations and refused attempts, for the owner and the managers. */
@Controller()
@UseGuards(StaffGuard)
export class ReferralsAdminController {
  constructor(@Inject(ReferralsService) private readonly referrals: ReferralsService) {}

  @TsRestHandler(adminContract.referrals.list)
  list() {
    return tsRestHandler(adminContract.referrals.list, async ({ query }) => ({
      status: 200 as const,
      body: await this.referrals.list(query.limit, query.offset),
    }));
  }
}
