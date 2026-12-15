import { adminContract } from '@lummi/contracts';
import type { StaffRow } from '@lummi/db';
import { Controller, Inject, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { CurrentStaff, OwnerGuard, StaffGuard } from '../staff/staff.guard';
import { SpendService, type Failure } from './spend.service';

const failed = (r: Failure) =>
  r.reason === 'not_found'
    ? { status: 404 as const, body: { code: 'not_found' as const, fields: r.fields } }
    : { status: 409 as const, body: { code: r.reason, fields: r.fields } };

/** The owner's campaigns and marketing expenses (ADR 0059). */
@Controller()
@UseGuards(StaffGuard, OwnerGuard)
export class SpendController {
  constructor(@Inject(SpendService) private readonly marketing: SpendService) {}

  @TsRestHandler(adminContract.marketing.campaigns)
  campaigns() {
    return tsRestHandler(adminContract.marketing.campaigns, async () => ({
      status: 200 as const,
      body: { items: await this.marketing.list() },
    }));
  }

  @TsRestHandler(adminContract.marketing.createCampaign)
  createCampaign(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.marketing.createCampaign, async ({ body }) => {
      const r = await this.marketing.create(actor, body);
      return r.ok
        ? { status: 201 as const, body: r.value }
        : { status: 409 as const, body: { code: r.reason, fields: r.fields } };
    });
  }

  @TsRestHandler(adminContract.marketing.updateCampaign)
  updateCampaign(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.marketing.updateCampaign, async ({ params, body }) => {
      const r = await this.marketing.update(actor, params.id, body);
      return r.ok ? { status: 200 as const, body: r.value } : failed(r);
    });
  }

  @TsRestHandler(adminContract.marketing.expenses)
  expenses() {
    return tsRestHandler(adminContract.marketing.expenses, async ({ query }) => ({
      status: 200 as const,
      body: await this.marketing.expenses(query),
    }));
  }

  @TsRestHandler(adminContract.marketing.createExpense)
  createExpense(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.marketing.createExpense, async ({ body }) => {
      const r = await this.marketing.createExpense(actor, body);
      return r.ok
        ? { status: 201 as const, body: r.value }
        : { status: 409 as const, body: { code: r.reason, fields: r.fields } };
    });
  }

  @TsRestHandler(adminContract.marketing.deleteExpense)
  deleteExpense(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.marketing.deleteExpense, async ({ params }) => {
      const r = await this.marketing.deleteExpense(actor, params.id);
      return r.ok ? { status: 204 as const, body: undefined } : failed(r);
    });
  }

  @TsRestHandler(adminContract.marketing.gift)
  gift(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.marketing.gift, async ({ body }) => {
      const r = await this.marketing.gift(actor, body);
      return r.ok ? { status: 201 as const, body: r.value } : failed(r);
    });
  }
}
