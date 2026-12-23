import { adminContract } from '@lummi/contracts';
import type { StaffRow } from '@lummi/db';
import { Controller, Inject, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { CurrentStaff, OwnerGuard, StaffGuard } from '../staff/staff.guard';
import { ClubAdminService } from './club-admin.service';

/** The owner's «Loyalty» (ADR 0050): owner only, a manager gets 403. */
@Controller()
@UseGuards(StaffGuard, OwnerGuard)
export class ClubAdminController {
  constructor(@Inject(ClubAdminService) private readonly club: ClubAdminService) {}

  @TsRestHandler(adminContract.club.customer)
  customer() {
    return tsRestHandler(adminContract.club.customer, async ({ params }) => {
      const body = await this.club.customer(params.id);
      return body
        ? { status: 200 as const, body }
        : { status: 404 as const, body: { code: 'not_found' as const } };
    });
  }

  @TsRestHandler(adminContract.club.adjust)
  adjust(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.club.adjust, async ({ params, body }) => {
      const r = await this.club.adjust(actor.id, params.id, body);
      if (r === 'not_found') return { status: 404 as const, body: { code: r } };
      if (r === 'club_off' || r === 'insufficient_points')
        return { status: 409 as const, body: { code: r } };
      return { status: 200 as const, body: r };
    });
  }

  @TsRestHandler(adminContract.club.codes)
  codes() {
    return tsRestHandler(adminContract.club.codes, async () => ({
      status: 200 as const,
      body: { items: await this.club.codes() },
    }));
  }

  @TsRestHandler(adminContract.club.createCode)
  createCode(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.club.createCode, async ({ body }) => {
      const r = await this.club.createCode(actor.id, body);
      if (r === 'code_taken') return { status: 409 as const, body: { code: r } };
      if (r === 'not_found' || r === 'invalid')
        return { status: 422 as const, body: { code: 'invalid' as const } };
      return { status: 201 as const, body: r };
    });
  }

  @TsRestHandler(adminContract.club.updateCode)
  updateCode(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.club.updateCode, async ({ params, body }) => {
      const r = await this.club.updateCode(actor.id, params.id, body);
      if (r === 'not_found') return { status: 404 as const, body: { code: r } };
      if (r === 'code_taken') return { status: 409 as const, body: { code: r } };
      if (r === 'invalid') return { status: 422 as const, body: { code: r } };
      return { status: 200 as const, body: r };
    });
  }
}
