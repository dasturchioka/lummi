import {
  certificateCodeBodySchema,
  type AdminAdjustPointsBody,
  type AdminCustomerClub,
  type CertificateCodeBody,
  type CertificateCodeDto,
} from '@lummi/contracts';
import {
  and,
  asc,
  certificateCodes,
  customers,
  desc,
  eq,
  gt,
  lte,
  orders,
  pointsEntries,
  pointsLots,
  type CertificateCodeRow,
  type Db,
} from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { Edges } from '../edges';
import { readSettings } from '../settings/settings.service';
import { DB, EDGES } from '../tokens';
import { ClubService } from './club.service';

const DAY_MS = 86_400_000;

export type AdjustResult = AdminCustomerClub | 'not_found' | 'club_off' | 'insufficient_points';
export type CodeResult = CertificateCodeDto | 'not_found' | 'code_taken' | 'invalid';

/**
 * The owner's «Loyalty» (TZ Etap 2 §4, ADR 0050): one customer's points as the ledger holds them,
 * a manual add or take with a reason, and the Uzum card codes. Every change is audited with the
 * owner and the reason; the caller guarantees the owner.
 */
@Injectable()
export class ClubAdminService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(ClubService) private readonly club: ClubService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** What the customer sees, plus every lot (newest first). Readable while the Club is off. */
  async customer(customerId: number): Promise<AdminCustomerClub | null> {
    const club = await this.club.me(customerId);
    if (!club) return null;
    const rows = await this.db
      .select({
        id: pointsLots.id,
        kind: pointsLots.kind,
        amount: pointsLots.amount,
        remaining: pointsLots.remaining,
        availableAt: pointsLots.availableAt,
        expiresAt: pointsLots.expiresAt,
        orderNumber: orders.number,
      })
      .from(pointsLots)
      .leftJoin(orders, eq(orders.id, pointsLots.orderId))
      .where(eq(pointsLots.customerId, customerId))
      .orderBy(desc(pointsLots.id));
    return {
      club,
      lots: rows.map((r) => ({
        ...r,
        availableAt: r.availableAt.toISOString(),
        expiresAt: r.expiresAt.toISOString(),
      })),
    };
  }

  /**
   * `delta` > 0: a `manual` lot, usable at once, ending after `club.pointsTtlDays`. `delta` < 0:
   * taken from the lots that end first (the order `spendPoints` uses), one entry per lot touched;
   * more than the usable balance changes nothing. The customer row is locked, as `createOrder`
   * does, so a take and an order never spend the same point.
   */
  async adjust(
    staffId: number,
    customerId: number,
    body: AdminAdjustPointsBody,
  ): Promise<AdjustResult> {
    const now = this.edges.clock.now();
    const done = await this.db.transaction(async (tx) => {
      const [c] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.id, customerId))
        .for('update');
      if (!c) return 'not_found' as const;
      const s = await readSettings(tx, ['club.enabled', 'club.pointsTtlDays']);
      if (!s['club.enabled']) return 'club_off' as const;
      const actor = { actorType: 'staff' as const, actorId: staffId };

      if (body.delta > 0) {
        const [lot] = await tx
          .insert(pointsLots)
          .values({
            customerId,
            kind: 'manual',
            amount: body.delta,
            remaining: body.delta,
            availableAt: now,
            expiresAt: new Date(now.getTime() + s['club.pointsTtlDays'] * DAY_MS),
          })
          .returning({ id: pointsLots.id });
        await tx.insert(pointsEntries).values({
          customerId,
          kind: 'adjust',
          delta: body.delta,
          lotId: lot!.id,
          reason: body.reason,
          ...actor,
        });
      } else {
        const lots = await tx
          .select()
          .from(pointsLots)
          .where(
            and(
              eq(pointsLots.customerId, customerId),
              gt(pointsLots.remaining, 0),
              lte(pointsLots.availableAt, now),
              gt(pointsLots.expiresAt, now),
            ),
          )
          .orderBy(asc(pointsLots.expiresAt), asc(pointsLots.id))
          .for('update');
        let left = -body.delta;
        if (lots.reduce((sum, l) => sum + l.remaining, 0) < left)
          return 'insufficient_points' as const;
        for (const lot of lots) {
          if (left === 0) break;
          const take = Math.min(left, lot.remaining);
          await tx
            .update(pointsLots)
            .set({ remaining: lot.remaining - take })
            .where(eq(pointsLots.id, lot.id));
          await tx.insert(pointsEntries).values({
            customerId,
            kind: 'adjust',
            delta: -take,
            lotId: lot.id,
            reason: body.reason,
            ...actor,
          });
          left -= take;
        }
      }
      await this.audit.record(tx, {
        actor: { type: 'staff', id: staffId },
        action: 'club.points_adjusted',
        targetType: 'customer',
        targetId: customerId,
        payload: { delta: body.delta, reason: body.reason },
      });
      return 'ok' as const;
    });
    if (done !== 'ok') return done;
    return (await this.customer(customerId)) ?? 'not_found';
  }

  async codes(): Promise<CertificateCodeDto[]> {
    const rows = await this.db.select().from(certificateCodes).orderBy(desc(certificateCodes.id));
    return rows.map(codeDto);
  }

  async createCode(staffId: number, input: CertificateCodeBody): Promise<CodeResult> {
    const body = certificateCodeBodySchema.parse(input);
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(certificateCodes)
        .values({
          code: body.code,
          amount: body.amount,
          validDays: body.validDays,
          activationLimit: body.activationLimit,
          active: body.active,
        })
        .onConflictDoNothing({ target: certificateCodes.code })
        .returning();
      if (!row) return 'code_taken' as const;
      await this.audit.record(tx, {
        actor: { type: 'staff', id: staffId },
        action: 'club.code_created',
        targetType: 'certificate_code',
        targetId: row.id,
        payload: {
          code: row.code,
          amount: row.amount,
          validDays: row.validDays,
          activationLimit: row.activationLimit,
          active: row.active,
        },
      });
      return codeDto(row);
    });
  }

  /** Replaces the terms. Certificates already issued copied theirs at issue and are not touched. */
  async updateCode(staffId: number, id: number, input: CertificateCodeBody): Promise<CodeResult> {
    const body = certificateCodeBodySchema.parse(input);
    const now = this.edges.clock.now();
    return this.db.transaction(async (tx) => {
      const [before] = await tx
        .select()
        .from(certificateCodes)
        .where(eq(certificateCodes.id, id))
        .for('update');
      if (!before) return 'not_found' as const;
      if (body.activationLimit < before.activations) return 'invalid' as const;
      if (body.code !== before.code) {
        const [taken] = await tx
          .select({ id: certificateCodes.id })
          .from(certificateCodes)
          .where(eq(certificateCodes.code, body.code));
        if (taken) return 'code_taken' as const;
      }
      const [row] = await tx
        .update(certificateCodes)
        .set({
          code: body.code,
          amount: body.amount,
          validDays: body.validDays,
          activationLimit: body.activationLimit,
          active: body.active,
          updatedAt: now,
        })
        .where(eq(certificateCodes.id, id))
        .returning();
      await this.audit.record(tx, {
        actor: { type: 'staff', id: staffId },
        action: 'club.code_updated',
        targetType: 'certificate_code',
        targetId: id,
        payload: {
          before: pick(before),
          after: pick(row!),
        },
      });
      return codeDto(row!);
    });
  }
}

const pick = (r: CertificateCodeRow) => ({
  code: r.code,
  amount: r.amount,
  validDays: r.validDays,
  activationLimit: r.activationLimit,
  active: r.active,
});

const codeDto = (r: CertificateCodeRow): CertificateCodeDto => ({
  id: r.id,
  code: r.code,
  amount: r.amount,
  validDays: r.validDays,
  activationLimit: r.activationLimit,
  activations: r.activations,
  active: r.active,
  createdAt: r.createdAt.toISOString(),
});
