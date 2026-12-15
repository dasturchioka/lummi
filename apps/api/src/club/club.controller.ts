import { contract } from '@lummi/contracts';
import { Controller, Inject, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { SessionCustomerId, SessionGuard } from '../auth/session.guard';
import { ClubService } from './club.service';

/** Profile «LUMMI Club». */
@Controller()
@UseGuards(SessionGuard)
export class ClubController {
  constructor(@Inject(ClubService) private readonly club: ClubService) {}

  @TsRestHandler(contract.me.club)
  club_(@SessionCustomerId() customerId: number) {
    return tsRestHandler(contract.me.club, async () => {
      const body = await this.club.me(customerId);
      if (!body) return { status: 401 as const, body: { code: 'unauthorized' as const } };
      return { status: 200 as const, body };
    });
  }
}
