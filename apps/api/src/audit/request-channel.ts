import { AsyncLocalStorage } from 'node:async_hooks';
import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { StaffSessionChannel } from '@lummi/db';
import { Observable } from 'rxjs';
import type { StaffRequest } from '../staff/staff.guard';

/**
 * What `AuditService` has to know about a staff request, whatever service records it:
 * `StaffGuard` puts both on the request and this interceptor runs the handler inside them.
 * `channel` marks what Claude did (ADR 0045); `openedBy` marks what an owner did inside a
 * member's panel («Войти как сотрудник»).
 */
interface StaffMarks {
  channel?: StaffSessionChannel;
  openedBy?: number;
}

const marks = new AsyncLocalStorage<StaffMarks>();

export const currentStaffMarks = (): StaffMarks => marks.getStore() ?? {};

@Injectable()
export class StaffChannelInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<StaffRequest>();
    const found: StaffMarks = {
      ...(req.staffChannel && req.staffChannel !== 'panel' ? { channel: req.staffChannel } : {}),
      ...(req.staffOpenedBy ? { openedBy: req.staffOpenedBy } : {}),
    };
    if (Object.keys(found).length === 0) return next.handle();
    return new Observable((subscriber) =>
      marks.run(found, () => next.handle().subscribe(subscriber)),
    );
  }
}
