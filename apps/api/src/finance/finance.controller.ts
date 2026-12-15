import {
  adminContract,
  financeReportExportQuerySchema,
  rankingExportQuerySchema,
  REPORT_EXPORT_MIME,
} from '@lummi/contracts';
import { Controller, Get, HttpException, Inject, Query, Res, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import type { Response } from 'express';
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

  @TsRestHandler(adminContract.finance.report)
  report() {
    return tsRestHandler(adminContract.finance.report, async ({ query }) => {
      const report = await this.finance.report(query);
      return report
        ? { status: 200 as const, body: report }
        : { status: 400 as const, body: { code: 'invalid_range' as const } };
    });
  }

  /** The same report as an Excel file; a file, so it is outside the ts-rest contract. */
  @Get('admin/finance/report/export')
  async reportExport(@Query() query: Record<string, string>, @Res() res: Response): Promise<void> {
    const parsed = financeReportExportQuerySchema.safeParse(query);
    if (!parsed.success) throw new HttpException({ code: 'invalid' }, 422);
    const { lang, ...range } = parsed.data;
    const bytes = await this.finance.workbook(range, lang);
    if (!bytes) throw new HttpException({ code: 'invalid_range' }, 422);
    res
      .status(200)
      .type(REPORT_EXPORT_MIME)
      .setHeader('content-disposition', 'attachment; filename="LUMMI_Finance.xlsx"')
      .setHeader('cache-control', 'no-store')
      .send(bytes);
  }

  /** «Что работает лучше» as an Excel file (ADR 0063); a file, so outside the ts-rest contract. */
  @Get('admin/finance/marketing-ranking/export')
  async rankingExport(@Query() query: Record<string, string>, @Res() res: Response): Promise<void> {
    const parsed = rankingExportQuerySchema.safeParse(query);
    if (!parsed.success) throw new HttpException({ code: 'invalid' }, 422);
    const { lang, ...range } = parsed.data;
    const bytes = await this.finance.rankingWorkbook(range, lang);
    if (bytes === 'invalid_range') throw new HttpException({ code: 'invalid_range' }, 422);
    res
      .status(200)
      .type(REPORT_EXPORT_MIME)
      .setHeader('content-disposition', 'attachment; filename="LUMMI_Marketing_Ranking.xlsx"')
      .setHeader('cache-control', 'no-store')
      .send(bytes);
  }

  @TsRestHandler(adminContract.finance.marketingMonth)
  month() {
    return tsRestHandler(adminContract.finance.marketingMonth, async () => ({
      status: 200 as const,
      body: await this.finance.marketingMonth(),
    }));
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
