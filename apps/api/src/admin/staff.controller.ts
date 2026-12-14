import { adminContract } from '@lummi/contracts';
import type { StaffRow } from '@lummi/db';
import { Controller, Inject, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Env } from '../env';
import { readCookie } from '../staff/cookie';
import { OWNER_COOKIE, STAFF_COOKIE } from '../staff/staff-session.service';
import { ENV } from '../tokens';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';
import { CurrentStaff, OwnerGuard, StaffGuard } from '../staff/staff.guard';
import { StaffService, type StaffRefusal } from '../staff/staff.service';
import { passwordRefused } from './password-responses';
import { toStaffDto } from './staff.dto';

/** One mapping for service failures: unknown id is 404, a refused change is 409. */
function failure(reason: StaffRefusal) {
  return reason === 'not_found'
    ? { status: 404 as const, body: { code: 'not_found' as const } }
    : { status: 409 as const, body: { code: reason } };
}

/** Everything here is owner-only; later owner-only endpoints use the same two guards. */
@Controller()
@UseGuards(StaffGuard, OwnerGuard)
export class StaffController {
  constructor(
    @Inject(StaffService) private readonly staff: StaffService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** «Войти как сотрудник»: the owner's own cookie moves aside, the manager's takes its place. */
  @TsRestHandler(adminContract.staff.impersonate)
  impersonate(
    @CurrentStaff() actor: StaffRow,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tsRestHandler(adminContract.staff.impersonate, async ({ params }) => {
      const ownerToken = readCookie(req.headers.cookie, STAFF_COOKIE);
      // no panel cookie, nothing to come back to: refused before a session is issued
      if (!ownerToken) return failure('conflict');
      const out = await this.staff.startImpersonation(actor, params.id);
      if (!out.ok) return failure(out.reason);
      const options = {
        httpOnly: true,
        sameSite: 'lax' as const,
        secure: this.env.NODE_ENV === 'production',
        path: '/',
        maxAge: out.maxAgeSeconds * 1000,
      };
      res.cookie(OWNER_COOKIE, ownerToken, options);
      res.cookie(STAFF_COOKIE, out.token, options);
      return { status: 200 as const, body: toStaffDto(out.staff) };
    });
  }

  @TsRestHandler(adminContract.staff.list)
  list() {
    return tsRestHandler(adminContract.staff.list, async () => ({
      status: 200 as const,
      body: (await this.staff.list()).map(toStaffDto),
    }));
  }

  @TsRestHandler(adminContract.staff.create)
  create(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.staff.create, async ({ body }) => {
      const res = await this.staff.addMember(actor, body);
      if (res.ok) return { status: 201 as const, body: toStaffDto(res.staff) };
      if ('minLength' in res) return passwordRefused(res);
      return { status: 409 as const, body: { code: 'login_taken' as const } };
    });
  }

  @TsRestHandler(adminContract.staff.resetPassword)
  resetPassword(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.staff.resetPassword, async ({ params, body }) => {
      const res = await this.staff.resetPassword(actor, params.id, body);
      if (res.ok) return { status: 200 as const, body: toStaffDto(res.staff) };
      return 'minLength' in res ? passwordRefused(res) : failure(res.reason);
    });
  }

  @TsRestHandler(adminContract.staff.unlinkTelegram)
  unlinkTelegram(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.staff.unlinkTelegram, async ({ params }) => {
      const res = await this.staff.unlinkTelegram(actor, params.id);
      if (res.ok) return { status: 200 as const, body: toStaffDto(res.staff) };
      return failure(res.reason);
    });
  }

  @TsRestHandler(adminContract.staff.update)
  update(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.staff.update, async ({ params, body }) => {
      const res = await this.staff.setActive(actor, params.id, body.active);
      if (res.ok) return { status: 200 as const, body: toStaffDto(res.staff) };
      return failure(res.reason);
    });
  }

  @TsRestHandler(adminContract.staff.setRole)
  setRole(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.staff.setRole, async ({ params, body }) => {
      const res = await this.staff.setRole(actor, params.id, body.role);
      if (res.ok) return { status: 200 as const, body: toStaffDto(res.staff) };
      return failure(res.reason);
    });
  }

  @TsRestHandler(adminContract.staff.remove)
  remove(@CurrentStaff() actor: StaffRow) {
    return tsRestHandler(adminContract.staff.remove, async ({ params }) => {
      const res = await this.staff.remove(actor, params.id);
      if (res.ok) return { status: 200 as const, body: { ok: true as const } };
      return failure(res.reason);
    });
  }
}
