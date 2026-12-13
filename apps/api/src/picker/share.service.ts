import { createHash, createHmac } from 'node:crypto';
import { customers, eq, type Db } from '@lummi/db';
import { pickerMessages } from '@lummi/i18n/picker';
import { Inject, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { ReferralsService } from '../club/referrals.service';
import type { Edges } from '../edges';
import { DEV_BOT_LINK, type Env } from '../env';
import { readSettings } from '../settings/settings.service';
import { DB, EDGES, ENV } from '../tokens';

/** The card the Mini App draws (`apps/miniapp/src/picker/shareCard.ts`). */
const WIDTH = 1080;
const HEIGHT = 1350;
export const MAX_CARD_BYTES = 1_000_000;

const keyOf = (name: string) => `share-cards/${name}.jpg`;

export type ShareOutcome = { preparedId: string | null } | 'disabled' | 'busy' | 'unreadable';

/** Cards one customer may send a minute: each costs a re-encode, a write and a Telegram call. */
const PER_MINUTE = 5;

/**
 * «Поделиться» a pick inside Telegram (TZ Etap 2 §2.1): a web view cannot hand a picture to another
 * chat by itself, so the card is kept here and made into a prepared message the customer sends with
 * `shareMessage`. One card per customer, overwritten by the next, under a name nobody can guess; the
 * caption and the link are the server's own, never the client's.
 */
@Injectable()
export class PickerShareService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(ENV) private readonly env: Env,
    @Inject(ReferralsService) private readonly referrals: ReferralsService,
  ) {}

  /** When each customer's cards of the last minute came; one API process, so memory is enough. */
  private readonly recent = new Map<number, number[]>();

  private admit(customerId: number, now = Date.now()): boolean {
    for (const [id, times] of this.recent)
      if (times[times.length - 1]! <= now - 60_000) this.recent.delete(id);
    const times = (this.recent.get(customerId) ?? []).filter((t) => t > now - 60_000);
    if (times.length >= PER_MINUTE) return false;
    this.recent.set(customerId, [...times, now]);
    return true;
  }

  async prepare(customerId: number, bytes: Buffer): Promise<ShareOutcome> {
    const { 'picker.enabled': enabled } = await readSettings(this.db, ['picker.enabled']);
    if (!enabled) return 'disabled';
    if (!this.admit(customerId)) return 'busy';
    const card = await this.readCard(bytes);
    if (!card) return 'unreadable';
    const [c] = await this.db
      .select({ telegramId: customers.telegramId, language: customers.language })
      .from(customers)
      .where(eq(customers.id, customerId));
    const site = this.env.MINIAPP_URL;
    if (!c || !site) return { preparedId: null };

    const name = createHmac('sha256', this.env.SESSION_SECRET)
      .update(`share-card:${customerId}`)
      .digest('hex')
      .slice(0, 40);
    await this.edges.files.put(keyOf(name), card);
    // Telegram keeps a picture by its URL: the content's own mark makes a new card a new URL
    const version = createHash('sha256').update(card).digest('hex').slice(0, 12);
    const photoUrl = `${site.replace(/\/+$/, '')}/api/share-cards/${name}.jpg?v=${version}`;

    const referral = await this.referrals.me(customerId);
    const link = referral.enabled ? referral.link : (this.env.BOT_LINK ?? DEV_BOT_LINK);
    const words = pickerMessages[c.language].picker.share;
    return {
      preparedId: await this.edges.telegram.prepareShare(c.telegramId, {
        photoUrl,
        width: WIDTH,
        height: HEIGHT,
        caption: `${words.text}\n${link}`,
        button: { text: words.button, url: link },
      }),
    };
  }

  /** The card's bytes for its public URL; null when there is none. */
  publicCard(name: string): Promise<Uint8Array | null> {
    return this.edges.files.get(keyOf(name));
  }

  /** Only a JPEG of the card's own size is kept, re-encoded so nothing else rides along. */
  private async readCard(bytes: Buffer): Promise<Buffer | null> {
    try {
      const image = sharp(bytes, { limitInputPixels: WIDTH * HEIGHT });
      const meta = await image.metadata();
      if (meta.format !== 'jpeg' || meta.width !== WIDTH || meta.height !== HEIGHT) return null;
      return await image.jpeg({ quality: 88 }).toBuffer();
    } catch {
      return null;
    }
  }
}
