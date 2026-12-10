import { adminContract, contract } from '@lummi/contracts';
import { Controller, Inject, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { SessionCustomerId, SessionGuard } from '../auth/session.guard';
import { OwnerGuard, StaffGuard } from '../staff/staff.guard';
import { PickerAdminService } from './picker-admin.service';
import { PickerService } from './picker.service';

/** «Подобрать аромат» for the customer (ADR 0066). The answers carry no cost and no other customer's data. */
@Controller()
@UseGuards(SessionGuard)
export class PickerController {
  constructor(@Inject(PickerService) private readonly picker: PickerService) {}

  @TsRestHandler(contract.me.picker)
  get(@SessionCustomerId() customerId: number) {
    return tsRestHandler(contract.me.picker, async () => ({
      status: 200 as const,
      body: await this.picker.me(customerId),
    }));
  }

  @TsRestHandler(contract.me.startPicker)
  start(@SessionCustomerId() customerId: number) {
    return tsRestHandler(contract.me.startPicker, async ({ body }) => {
      const r = await this.picker.start(customerId, body);
      return r.ok
        ? { status: 200 as const, body: r.body }
        : { status: r.status, body: { code: r.code } };
    });
  }

  @TsRestHandler(contract.me.refinePicker)
  refine(@SessionCustomerId() customerId: number) {
    return tsRestHandler(contract.me.refinePicker, async ({ params, body }) => {
      const r = await this.picker.refineSession(customerId, params.id, body);
      return r.ok
        ? { status: 200 as const, body: r.body }
        : { status: r.status, body: { code: r.code } };
    });
  }
}

/** The owner's «AI-подбор»: a manager never reads the spend or the history. */
@Controller()
@UseGuards(StaffGuard, OwnerGuard)
export class PickerAdminController {
  constructor(@Inject(PickerAdminService) private readonly admin: PickerAdminService) {}

  @TsRestHandler(adminContract.adminPicker.get)
  get() {
    return tsRestHandler(adminContract.adminPicker.get, async ({ query }) => ({
      status: 200 as const,
      body: await this.admin.get(query),
    }));
  }
}
