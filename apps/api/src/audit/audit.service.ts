import { auditLog, type ActorType, type DbOrTx } from '@lummi/db';
import { Injectable } from '@nestjs/common';
import { currentStaffMarks } from './request-channel';

export interface Actor {
  type: ActorType;
  /** Customer or staff id; null for ai/system. */
  id?: number | null;
}

export interface AuditEntry {
  actor: Actor;
  action: string;
  targetType: string;
  targetId?: string | number | null;
  payload?: Record<string, unknown>;
  /**
   * When it happened, from the `Clock` edge. Only for entries something counts by time (the
   * profile-photo throttle): left out, the database stamps the entry itself.
   */
  at?: Date;
}

@Injectable()
export class AuditService {
  /** Pass the transaction handle so the entry commits or rolls back with the change it describes. */
  async record(tx: DbOrTx, entry: AuditEntry): Promise<void> {
    // a staff move made through Claude, or by an owner inside a member's panel, says so
    const marks = entry.actor.type === 'staff' ? currentStaffMarks() : {};
    const payload = { ...entry.payload, ...marks };
    await tx.insert(auditLog).values({
      actorType: entry.actor.type,
      actorId: entry.actor.id ?? null,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId == null ? null : String(entry.targetId),
      payload,
      ...(entry.at ? { createdAt: entry.at } : {}),
    });
  }
}
