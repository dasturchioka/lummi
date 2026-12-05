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
 * The channel a staff request came through (ADR 0045). `StaffGuard` puts it on the request; this
 * interceptor runs the handler inside it, so `AuditService` can mark what Claude did with
 * `payload.via`, whatever service records it.
 */
const channel = new AsyncLocalStorage<StaffSessionChannel>();

export const currentStaffChannel = (): StaffSessionChannel | undefined => channel.getStore();

@Injectable()
export class StaffChannelInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const via = context.switchToHttp().getRequest<StaffRequest>().staffChannel;
    if (!via || via === 'panel') return next.handle();
    return new Observable((subscriber) =>
      channel.run(via, () => next.handle().subscribe(subscriber)),
    );
  }
}
