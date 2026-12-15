import { adminContract } from '@lummi/contracts';
import type { StaffRow } from '@lummi/db';
import { Controller, Inject, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { CurrentStaff, OwnerGuard, StaffGuard } from '../staff/staff.guard';
import { HolidaysService, type Failure } from './holidays.service';

const failed = (r: Failure) =>
  r.reason === 'not_found'
    ? { status: 404 as const, body: { code: 'not_found' as const } }
    : r.reason === 'already_launched'
      ? { status: 409 as const, body: { code: 'already_launched' as const } }
      : { status: 409 as const, body: { code: 'invalid' as const, fields: r.fields } };

/** The owner's «Праздники» (ADR 0056). */
@Controller()
@UseGuards(StaffGuard, OwnerGuard)
export class HolidaysController {
  constructor(@Inject(HolidaysService) private readonly holidays: HolidaysService) {}

  @TsRestHandler(adminContract.holidays.list)
  list() {
    return tsRestHandler(adminContract.holidays.list, async () => ({
      status: 200 as const,
      body: { items: await this.holidays.list() },
    }));
  }

  @TsRestHandler(adminContract.holidays.audience)
  audience() {
    return tsRestHandler(adminContract.holidays.audience, async ({ query }) => ({
      status: 200 as const,
      body: await this.holidays.audienceCount(query),
    }));
  }

  @TsRestHandler(adminContract.holidays.create)
  create(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.holidays.create, async ({ body }) => ({
      status: 201 as const,
      body: await this.holidays.create(actor, body),
    }));
  }

  @TsRestHandler(adminContract.holidays.update)
  update(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.holidays.update, async ({ params, body }) => {
      const r = await this.holidays.update(actor, params.id, body);
      return r.ok ? { status: 200 as const, body: r.value } : failed(r);
    });
  }

  @TsRestHandler(adminContract.holidays.launch)
  launch(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.holidays.launch, async ({ params }) => {
      const r = await this.holidays.launch(actor, params.id);
      return r.ok ? { status: 200 as const, body: r.value } : failed(r);
    });
  }

  @TsRestHandler(adminContract.holidays.remove)
  remove(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.holidays.remove, async ({ params }) => {
      const r = await this.holidays.remove(actor, params.id);
      return r.ok ? { status: 200 as const, body: { ok: true as const } } : failed(r);
    });
  }
}
