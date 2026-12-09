import { adminContract } from '@lummi/contracts';
import { Controller, Inject, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { OwnerGuard, StaffGuard } from '../staff/staff.guard';
import { FinanceService } from './finance.service';

/** The owner's money (ADR 0057). Owner only: a manager never reads these figures. */
@Controller()
@UseGuards(StaffGuard, OwnerGuard)
export class FinanceController {
  constructor(@Inject(FinanceService) private readonly finance: FinanceService) {}

  @TsRestHandler(adminContract.finance.marketingRanking)
  ranking() {
    return tsRestHandler(adminContract.finance.marketingRanking, async ({ query }) => {
      const report = await this.finance.ranking(query);
      return report
        ? { status: 200 as const, body: report }
        : { status: 400 as const, body: { code: 'invalid_range' as const } };
    });
  }

  @TsRestHandler(adminContract.finance.money)
  money() {
    return tsRestHandler(adminContract.finance.money, async ({ query }) => {
      const report = await this.finance.money(query);
      return report
        ? { status: 200 as const, body: report }
        : { status: 400 as const, body: { code: 'invalid_range' as const } };
    });
  }
}
