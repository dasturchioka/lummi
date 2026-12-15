import { certificateCodes, certificates, customers, eq, orders, sql, type DbOrTx } from '@lummi/db';
import { formatLocalDate, lastDayOf } from '@lummi/contracts';
import { fill, formatCalendarDate, formatMoney } from '@lummi/i18n';
import { dictionaries } from '@lummi/i18n/all';
import { Inject, Injectable } from '@nestjs/common';
import type { Edges } from '../edges';
import { OutboxService } from '../outbox/outbox.service';
import { readSettings } from '../settings/settings.service';
import { EDGES } from '../tokens';
import { certificateEnd } from './certificates';

export type RedeemResult =
  | { result: 'unknown' }
  | { result: 'issued'; amount: number; expiresAt: Date }
  | { result: 'club_off' | 'has_orders' | 'has_certificate' | 'inactive' | 'exhausted' };

/**
 * A Uzum card's code (TZ Etap 2 §2.3, ADR 0050), typed in the bot: it hands out a certificate to a
 * customer with no order of their own yet, once per customer and `activation_limit` times in all.
 * The code row is locked while it is counted, so two customers cannot take its last activation,
 * and the certificate is written in the same transaction that counts it.
 */
export async function redeemCertificateCode(
  tx: DbOrTx,
  customerId: number,
  rawCode: string,
  now: Date,
): Promise<RedeemResult> {
  const code = rawCode.trim().toUpperCase();
  if (code === '' || code.length > 64) return { result: 'unknown' };
  const [row] = await tx
    .select()
    .from(certificateCodes)
    .where(eq(certificateCodes.code, code))
    .for('update');
  if (!row) return { result: 'unknown' };
  if (!(await readSettings(tx, ['club.enabled']))['club.enabled']) return { result: 'club_off' };
  const [has] = await tx
    .select({ one: sql<number>`1` })
    .from(orders)
    .where(eq(orders.customerId, customerId))
    .limit(1);
  if (has) return { result: 'has_orders' };
  const [mine] = await tx
    .select({ one: sql<number>`1` })
    .from(certificates)
    .where(eq(certificates.customerId, customerId));
  if (mine) return { result: 'has_certificate' };
  if (!row.active) return { result: 'inactive' };
  if (row.activations >= row.activationLimit) return { result: 'exhausted' };

  const expiresAt = certificateEnd(now, row.validDays);
  await tx.insert(certificates).values({
    customerId,
    source: 'uzum_code',
    codeId: row.id,
    amount: row.amount,
    issuedAt: now,
    expiresAt,
  });
  await tx
    .update(certificateCodes)
    .set({ activations: row.activations + 1, updatedAt: now })
    .where(eq(certificateCodes.id, row.id));
  return { result: 'issued', amount: row.amount, expiresAt };
}

/** The bot's side of it: reads a message as a code and answers in the customer's language. */
@Injectable()
export class CertificateCodesBot {
  constructor(
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(EDGES) private readonly edges: Edges,
  ) {}

  /** Wrong guesses per customer in the last hour: a code cannot be found by trying many. */
  private readonly attempts = new Map<number, number[]>();

  private misses(customerId: number, now: Date): number[] {
    const fresh = (this.attempts.get(customerId) ?? []).filter(
      (t) => now.getTime() - t < 3_600_000,
    );
    this.attempts.set(customerId, fresh);
    return fresh;
  }

  /** True when the text was one of our codes (any answer given); false: not ours, pass it on. */
  async onText(tx: DbOrTx, telegramId: number, text: string): Promise<boolean> {
    const [customer] = await tx
      .select()
      .from(customers)
      .where(eq(customers.telegramId, telegramId));
    if (!customer) return false;
    const now = this.edges.clock.now();
    // a code is letters and digits; anything else is ordinary chat and costs no attempt
    const shaped = /^[A-Z0-9]{3,32}$/.test(text.trim().toUpperCase());
    const limit = (await readSettings(tx, ['club.codeAttemptsPerHour']))[
      'club.codeAttemptsPerHour'
    ];
    if (shaped && this.misses(customer.id, now).length >= limit) return false;
    const out = await redeemCertificateCode(tx, customer.id, text, now);
    if (out.result === 'unknown') {
      if (shaped) this.misses(customer.id, now).push(now.getTime());
      return false;
    }
    const t = dictionaries[customer.language].bot.certificateCode;
    const message =
      out.result === 'issued'
        ? fill(t.issued, {
            amount: formatMoney(out.amount, customer.language),
            until: formatCalendarDate(formatLocalDate(lastDayOf(out.expiresAt)), customer.language),
          })
        : t[out.result];
    await this.outbox.enqueue(tx, { chatId: customer.telegramId, text: message, options: {} });
    return true;
  }
}
