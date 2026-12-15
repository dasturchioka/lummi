import { adminContract, contract } from '@lummi/contracts';
import type { StaffRow } from '@lummi/db';
import { Controller, Inject, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { SessionCustomerId, SessionGuard } from '../auth/session.guard';
import { CurrentStaff, OwnerGuard, StaffGuard } from '../staff/staff.guard';
import { NotificationsService } from './notifications.service';

/** Profile: «Не присылать предложения». */
@Controller()
@UseGuards(SessionGuard)
export class MarketingController {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}

  @TsRestHandler(contract.me.marketing)
  get(@SessionCustomerId() customerId: number) {
    return tsRestHandler(contract.me.marketing, async () => ({
      status: 200 as const,
      body: await this.notifications.me(customerId),
    }));
  }

  @TsRestHandler(contract.me.setMarketing)
  set(@SessionCustomerId() customerId: number) {
    return tsRestHandler(contract.me.setMarketing, async ({ body }) => ({
      status: 200 as const,
      body: await this.notifications.setOptOut(customerId, body.optOut),
    }));
  }
}

/** The owner's «Уведомления». */
@Controller()
@UseGuards(StaffGuard, OwnerGuard)
export class NotificationsAdminController {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}

  @TsRestHandler(adminContract.notifications.overview)
  overview() {
    return tsRestHandler(adminContract.notifications.overview, async () => ({
      status: 200 as const,
      body: await this.notifications.overview(),
    }));
  }

  @TsRestHandler(adminContract.notifications.setText)
  setText(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.notifications.setText, async ({ params, body }) => {
      const r = await this.notifications.setText(actor.id, params.scenario, body);
      return r === 'not_found'
        ? { status: 404 as const, body: { code: 'not_found' as const } }
        : { status: 200 as const, body: r };
    });
  }

  @TsRestHandler(adminContract.notifications.resetText)
  resetText(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.notifications.resetText, async ({ params }) => {
      const r = await this.notifications.resetText(actor.id, params.scenario);
      return r === 'not_found'
        ? { status: 404 as const, body: { code: 'not_found' as const } }
        : { status: 200 as const, body: r };
    });
  }
}
