import {
  normalizeRecipientPhone,
  promoGiftOf,
  samePromoGift,
  samePromoGiftItem,
  type BuyNowItem,
  type CheckoutConflictCode,
  type CheckoutDto,
  type CreateOrderInput,
  type Discount,
  type OrderDto,
  type OrderInputError,
  type OrderLineDto,
  type OrdersPageDto,
  type PromoGiftItem,
} from '@lummi/contracts';
import { MAIN_SET_KEY } from '@lummi/contracts/constants';
import {
  and,
  asc,
  btsPoints,
  cartLines,
  carts,
  customers,
  desc,
  eq,
  inArray,
  lt,
  orderLines,
  orders,
  regions,
  volumes,
  type BtsPointRow,
  type CustomerRow,
  type Db,
  type DbOrTx,
  type OrderLineRow,
  type OrderRow,
  type RegionRow,
} from '@lummi/db';
import { fill, formatDateTime, formatMoney } from '@lummi/i18n';
import { dictionaries } from '@lummi/i18n/all';
import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { attributedLinkId } from '../campaigns/attribution';
import { campaignOfOrder, tieFirstCampaign } from '../campaigns/marketing-attribution';
import {
  appliedPromoGift,
  loadQuote,
  readCartLines,
  toLineDto,
  type PromoGiftView,
  type LineSource,
  type StoredLine,
} from '../cart/load-cart';
import { lockDiscoverySets, fullVolumeSetFragrances } from '../sets/sets';
import { lockFragrances } from '../warehouse/stock-changes';
import { giftSampleLine, giftSampleStillAvailable, pickGiftSample } from './gift-sample';
import { toRegionDto } from '../delivery/dto';
import { defaultSavedPoint, listSavedPoints, rememberPoint } from '../delivery/saved-points';
import { buyNowLine } from './buy-now';
import { lineGiftLabel } from './promo-gift';
import { isPlausibleBirthDate, recordBirthDate } from '../birthday/birthday.service';
import {
  EntitlementLostError,
  holdEntitlement,
  isEntitlementDiscount,
} from '../entitlements/entitlements';
import type { Edges } from '../edges';
import type { Env } from '../env';
import { cancellationOf } from '../order-status/history';
import { OutboxService } from '../outbox/outbox.service';
import { readShopCard } from '../payment/shop-card.service';
import { clubPercentFor } from '../club/earning';
import { spendPoints } from '../club/points';
import { screenFriendGift } from '../club/referrals';
import { enteredPromoGift, lockEnteredPromoCode, recordPromoUse } from '../promo/promo-codes';
import { birthdayGiftFor } from '../birthday/birthday-coupons';
import { readSettings } from '../settings/settings.service';
import { DB, EDGES, ENV } from '../tokens';
import { RetryableConflictError, retryTransientOnce, TryAgainError } from '../util/transient';

export type CheckoutOutcome =
  | { kind: 'ok'; checkout: CheckoutDto }
  /** «Купить сейчас» named a fragrance or set that is unknown or no longer sold. */
  | { kind: 'unknown_item' }
  | { kind: 'unauthorized' };

export type CreateOutcome =
  | { kind: 'created'; order: OrderDto }
  | { kind: 'phone_required' }
  | { kind: 'conflict'; code: CheckoutConflictCode; checkout: CheckoutDto }
  | { kind: 'try_again' }
  | { kind: 'invalid'; code: OrderInputError }
  | { kind: 'payment_unavailable' };

/**
 * The same discount source and amount; an upgrade right's line key may differ (it names a cart
 * line). A gift code's gift must be the same item at the same value (ADR 0039).
 */
export function sameDiscount(a: Discount | null, b: Discount | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.type !== b.type || a.amount !== b.amount) return false;
  if (a.type === 'promo_code')
    return (
      b.type === 'promo_code' &&
      a.code === b.code &&
      samePromoGift(a.promoGift ?? null, b.promoGift ?? null)
    );
  if (a.type === 'points') return b.type === 'points';
  return 'id' in a && 'id' in b && a.id === b.id;
}

/** The Promo gift the code names changed between checkout's read and its lock (ADR 0039): run it again. */
class PromoGiftMovedError extends RetryableConflictError {
  constructor() {
    super('the gift promo code changed its gift while checkout locked its stock');
  }
}

/** Where the parcel goes: a point from our list (its region), or a typed address in a region. */
type Destination =
  | { kind: 'point'; region: RegionRow; point: BtsPointRow }
  | { kind: 'typed'; region: RegionRow; text: string };

/**
 * Checkout and the customer's orders (ADR 0001, 0010, 0011, 0012). An order is created in one
 * transaction that re-quotes the cart under a lock on its stock rows, so the last unit is sold
 * once, and freezes everything it was sold with into a snapshot.
 */
@Injectable()
export class OrdersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    @Inject(EDGES) private readonly edges: Edges,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  /**
   * The cart as checkout shows it, or the one «Купить сейчас» `item` instead (the cart is not
   * read): quoted with the tariff of `regionId` (the chosen point's region), else the saved
   * delivery city's, else the default. An unknown region is ignored.
   */
  async checkout(
    customerId: number,
    regionId?: number,
    item?: BuyNowItem,
    tx: DbOrTx = this.db,
  ): Promise<CheckoutOutcome> {
    const [c] = await tx.select().from(customers).where(eq(customers.id, customerId));
    if (!c) return { kind: 'unauthorized' };
    const source = await this.sourceOf(tx, item);
    if (!source) return { kind: 'unknown_item' };
    const [region] =
      regionId === undefined ? [] : await tx.select().from(regions).where(eq(regions.id, regionId));
    return { kind: 'ok', checkout: await this.checkoutOf(tx, c, region ?? null, source) };
  }

  /** The cart, or the one line of a «Купить сейчас» item; null when the item is not sold. */
  private async sourceOf(tx: DbOrTx, item: BuyNowItem | undefined): Promise<LineSource | null> {
    if (!item) return { kind: 'cart' };
    const line = await buyNowLine(tx, item);
    return line ? { kind: 'lines', lines: [line] } : null;
  }

  private async checkoutOf(
    tx: DbOrTx,
    c: CustomerRow,
    region: RegionRow | null,
    source: LineSource,
  ): Promise<CheckoutDto> {
    const loaded = await loadQuote(
      tx,
      this.edges.clock.now(),
      c.id,
      source,
      region ? { deliveryTariff: region.deliveryTariff } : {},
    );
    const settings = await readSettings(tx, [
      'orders.giftMessageMaxLength',
      'orders.recipientPhoneCountryCodes',
      'birthday.percent',
      'birthday.byTier',
      'club.tiers',
      'delivery.etaHours',
    ]);
    const saved = await listSavedPoints(tx, c.id);
    const item = source.kind === 'lines' ? loaded.lines[0] : undefined;
    return {
      quote: loaded.quote,
      promoGift: appliedPromoGift(loaded.quote, loaded.promoGift),
      itemCount: loaded.lines.filter((l) => !l.soldOut).reduce((n, l) => n + l.qty, 0),
      region: region ? toRegionDto(region) : null,
      deliveryCity: loaded.city,
      phone: c.phone,
      recipientName: [c.firstName, c.lastName].filter(Boolean).join(' '),
      needsConsent: c.dataConsentAt === null,
      giftMessageMax: settings['orders.giftMessageMaxLength'],
      recipientPhoneCountryCodes: settings['orders.recipientPhoneCountryCodes'],
      item: item ? toLineDto(item) : null,
      savedPoints: saved,
      defaultSavedPointId: defaultSavedPoint(saved)?.id ?? null,
      paymentAvailable: (await readShopCard(tx)) !== null,
      birthday: {
        date: c.birthDate,
        percent: settings['birthday.percent'],
        gift: birthdayGiftFor(settings, c.clubTier),
      },
      deliveryEtaHours: settings['delivery.etaHours'],
    };
  }

  /**
   * Creates the order from the cart, or from the one «Купить сейчас» `item` (the cart is then
   * neither locked, read nor changed; spec Changes 2026-11-11), all in one transaction (retried
   * once on a deadlock or serialization failure, then answered with `try_again`):
   * 0. the customer row is locked, so a repeat of the same request (same idempotency key) waits
   *    for the first and then returns the order it made, never a second one;
   * 1. the cart row, then the fragrances its bottles are filled from (a volume line's, the five of
   *    a builder line, a gift code's, a first order's gift sample's; `FOR NO KEY UPDATE`, ascending
   *    id, ADR 0043), then the Discovery set rows the lines hold (ascending vial ml) are locked, so
   *    a concurrent checkout for the same last ml waits here and then sees this order's reserve;
   *    every stock path takes them in this order;
   *    then the entered promo code's row, so one for its last use waits and then sees this use;
   *    the applied entitlement (a birthday coupon, #30) is locked last, by its conditional hold
   *    once the order row exists (3); one already taken there creates the order again from a new
   *    quote, which answers 409;
   * 2. the quote is recomputed under that lock with the destination region's tariff, its lines
   *    capped at available; a total other than the one the shopper confirmed is refused (409)
   *    with the new checkout, since they will transfer exactly that amount;
   * 3. the order and its lines are written as a snapshot, with `reserve_until`, «Ожидает оплаты»
   *    and its number; the lines are the reserve (ADR 0010); a first order's gift sample joins
   *    last if a 5 ml fill is still free once they hold theirs (ADR 0042, 0043);
   * 4. the ordered cart lines are removed (a cart order only), the recipient and point pair is
   *    remembered («Мои пункты BTS»), consent is stored on the first order, and the "order
   *    created" message goes into the outbox.
   */
  async create(customerId: number, input: CreateOrderInput): Promise<CreateOutcome | null> {
    const attempt = () =>
      retryTransientOnce(() => this.outbox.withTx((tx) => this.createIn(tx, customerId, input)));
    try {
      try {
        return await attempt();
      } catch (e) {
        // The entitlement the quote applied could not be held (ADR 0005): once more, where the
        // re-quote no longer has it, so the shopper gets 409 with the new total.
        if (!(e instanceof EntitlementLostError)) throw e;
        return await attempt();
      }
    } catch (e) {
      if (e instanceof TryAgainError || e instanceof EntitlementLostError)
        return { kind: 'try_again' };
      throw e;
    }
  }

  private async createIn(
    tx: DbOrTx,
    customerId: number,
    input: CreateOrderInput,
  ): Promise<CreateOutcome | null> {
    {
      const [c] = await tx
        .select()
        .from(customers)
        .where(eq(customers.id, customerId))
        .for('update');
      if (!c) return null;
      // 0. A repeat: the order this attempt already made, exactly as the first answer carried it.
      const [made] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.customerId, c.id), eq(orders.idempotencyKey, input.idempotencyKey)));
      if (made)
        return {
          kind: 'created',
          order: toOrderDto(made, await linesOf(tx, made.id), await cancellationOf(tx, made.id)),
        };

      // no shop card, nowhere to transfer: checkout is closed (#28)
      if (!(await readShopCard(tx))) return { kind: 'payment_unavailable' } as const;
      if (!c.phone) return { kind: 'phone_required' } as const;
      if (c.dataConsentAt === null && !input.consent)
        return { kind: 'invalid', code: 'consent_required' } as const;

      const settings = await readSettings(tx, [
        'orders.reserveTtlSeconds',
        'orders.giftMessageMaxLength',
        'orders.recipientPhoneCountryCodes',
        'club.welcome.minOrder',
      ]);
      const welcomeMinOrder = settings['club.welcome.minOrder'];
      const recipientPhone = normalizeRecipientPhone(
        input.recipientPhone,
        settings['orders.recipientPhoneCountryCodes'],
      );
      if (recipientPhone === null)
        return { kind: 'invalid', code: 'invalid_recipient_phone' } as const;
      const giftMessage = input.gift && input.giftMessage ? input.giftMessage : null;
      if (giftMessage && giftMessage.length > settings['orders.giftMessageMaxLength'])
        return { kind: 'invalid', code: 'gift_message_too_long' } as const;
      // the optional date of birth (TZ §3.6), kept only while the customer has none (#30)
      const birthDate = c.birthDate === null ? (input.birthDate ?? null) : null;
      if (birthDate !== null && !isPlausibleBirthDate(birthDate, this.edges.clock.now()))
        return { kind: 'invalid', code: 'invalid_birth_date' } as const;
      const destination = await this.destination(tx, input.delivery);
      if ('code' in destination) return { kind: 'invalid', code: destination.code } as const;
      const { region } = destination;
      const source = await this.sourceOf(tx, input.item);
      if (!source) return { kind: 'invalid', code: 'unknown_item' } as const;

      // 1. Freeze the cart (a cart order), then the fragrances in id order, then the Discovery set
      // rows (when a line holds one): the same order in every checkout, buy-now included, and every
      // stock path, so none can deadlock another.
      let wanted: readonly StoredLine[];
      if (source.kind === 'cart') {
        await tx
          .select({ id: carts.customerId })
          .from(carts)
          .where(eq(carts.customerId, c.id))
          .for('update');
        wanted = await readCartLines(tx, c.id);
      } else wanted = source.lines;
      // A gift code's item (ADR 0039) is stock like a line: read without a lock here, its fragrance
      // locked with the others below, and checked again once the code itself is locked.
      const promoGift = source.kind === 'cart' ? await enteredPromoGift(tx, c.id) : null;
      // A first order's gift sample (ADR 0042): picked here, its fragrance locked with the others
      // below and checked again once the order's own lines hold their fills.
      const sample = await pickGiftSample(tx, c.id);
      // Every fragrance a bottle comes from (ADR 0043): a volume line's, a builder line's five, the
      // gift's, the sample's; in ascending id, the lock every stock path takes first.
      const lockVolumes = [
        ...wanted.flatMap((w) => w.volumeId ?? []),
        ...(promoGift?.kind === 'volume' ? [promoGift.volumeId] : []),
      ];
      const ofVolumes = lockVolumes.length
        ? await tx
            .select({ fragranceId: volumes.fragranceId })
            .from(volumes)
            .where(inArray(volumes.id, lockVolumes))
        : [];
      await lockFragrances(tx, [
        ...ofVolumes.map((v) => v.fragranceId),
        ...wanted.flatMap((w) => (w.kind === 'builder_set' ? (w.fragranceIds ?? []) : [])),
        // a full-volume set is filled from its fragrances too
        ...(await fullVolumeSetFragrances(
          tx,
          wanted.flatMap((w) => (w.kind === 'discovery_set' && w.setKey ? [w.setKey] : [])),
        )),
        ...(sample ? [sample.fragranceId] : []),
      ]);
      // then each Discovery set a line holds (a gift code's is the main one), in ascending key
      await lockDiscoverySets(tx, [
        ...wanted.flatMap((w) => (w.kind !== 'volume' && w.setKey ? [w.setKey] : [])),
        ...(promoGift?.kind === 'discovery_set' ? [MAIN_SET_KEY] : []),
      ]);
      // The entered promo code's row last (ADR 0005): a concurrent order for its last use waits
      // here, then the quote below counts the use the first one held. A buy-now order never uses
      // the cart's code, so it takes no such lock.
      if (source.kind === 'cart') await lockEnteredPromoCode(tx, c.id);

      // 2. Re-quote under the lock: lines are capped at available (on hand - reserve).
      const now = this.edges.clock.now();
      // a friend's gift for a recipient or point that is the inviter's own is closed before the
      // quote, so the quote below no longer has it (ADR 0053; TZ §2.5)
      await screenFriendGift(
        tx,
        c.id,
        {
          recipientPhone,
          pointId: destination.kind === 'point' ? destination.point.id : null,
        },
        now,
      );
      const loaded = await loadQuote(tx, now, c.id, source, {
        deliveryTariff: region.deliveryTariff,
      });
      const { quote } = loaded;
      // the gift the quote judged is the one whose stock is locked, or the owner moved it meanwhile
      if (loaded.promoGift) {
        const judged: PromoGiftItem =
          loaded.promoGift.kind === 'volume'
            ? { kind: 'volume', volumeId: loaded.promoGift.volumeId }
            : { kind: 'discovery_set' };
        if (!samePromoGiftItem(judged, promoGift)) throw new PromoGiftMovedError();
      }
      const bought = loaded.lines.filter((l) => !l.soldOut);
      const conflict = async (code: CheckoutConflictCode) =>
        ({
          kind: 'conflict',
          code,
          checkout: await this.checkoutOf(tx, c, region, source),
        }) as const;
      if (quote.itemsSubtotal === 0 || bought.length === 0) return conflict('nothing_to_order');
      // The quote capped every line at what is available under the lock, so the total is the
      // check: a line that no longer fits changed it. The discount is checked too: a code lost
      // meanwhile can leave the total as it was (free delivery offsets it), and the order the
      // shopper confirmed had that discount.
      if (
        quote.total !== input.confirmedTotal ||
        !sameDiscount(quote.discount, input.confirmedDiscount)
      )
        return conflict('total_changed');

      // ADR 0005 seam: the discount source the quote applied is held in this transaction with the
      // order. An entitlement (the birthday coupon #30, an upgrade right #38) by a conditional
      // UPDATE once the order row exists, below; a promo code (#29) was locked in 1, so the quote
      // counted its uses under the lock, and its use is written with the order. Cancelling the
      // order (#24) releases either within its validity.
      const heldEntitlement = isEntitlementDiscount(quote.discount) ? quote.discount : null;
      const heldPromoCodeId = quote.discount?.type === 'promo_code' ? loaded.promoCodeId : null;
      if (quote.discount?.type === 'promo_code' && heldPromoCodeId === null)
        throw new Error(`promo ${quote.discount.code}: applied without passing its checks`);

      // 3. The snapshot.
      const reserveUntil = new Date(now.getTime() + settings['orders.reserveTtlSeconds'] * 1000);
      const positionOf = new Map(bought.map((l, i) => [String(l.lineId), i]));
      const discount: Discount | null =
        quote.discount?.type === 'upgrade_right' ||
        quote.discount?.type === 'certificate' ||
        (quote.discount?.type === 'birthday_coupon' && quote.discount.lineKey !== undefined)
          ? {
              ...quote.discount,
              lineKey: String(positionOfKey(positionOf, quote.discount.lineKey!)),
            }
          : quote.discount;
      const point = destination.kind === 'point' ? destination.point : null;
      const linkId = await attributedLinkId(tx, c.id, now);
      const marketingCampaignId = await campaignOfOrder(tx, linkId, quote.discount);
      // before the insert: the first standing order of the customer ties them to its campaign
      await tieFirstCampaign(tx, c.id, marketingCampaignId);
      const [order] = await tx
        .insert(orders)
        .values({
          customerId: c.id,
          status: 'awaiting_payment',
          campaignLinkId: linkId,
          marketingCampaignId,
          reserveUntil,
          recipientName: input.recipientName,
          recipientPhone,
          regionId: region.id,
          regionNameRu: region.nameRu,
          regionNameUz: region.nameUz,
          btsPointId: point?.id ?? null,
          pointCode: point?.code ?? null,
          pointName: point?.name ?? null,
          pointCity: point?.city ?? null,
          pointAddress: point?.address ?? null,
          pointLandmark: point?.landmark ?? null,
          pointHours: point?.hours ?? null,
          typedAddress: destination.kind === 'typed' ? destination.text : null,
          comment: input.comment ? input.comment : null,
          isGift: input.gift,
          giftMessage,
          itemsSubtotal: quote.itemsSubtotal,
          discount,
          discountAmount: quote.discount?.amount ?? 0,
          deliveryFee: quote.deliveryFee,
          thresholdBase: quote.thresholdBase,
          thresholdBaseAmount: quote.thresholdBaseAmount,
          clubPercent: await clubPercentFor(tx, c.id),
          total: quote.total,
          amountDue: quote.total,
          idempotencyKey: input.idempotencyKey,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!order) throw new Error('order insert returned nothing');
      if (
        heldEntitlement &&
        !(await holdEntitlement(tx, heldEntitlement, {
          customerId: c.id,
          orderId: order.id,
          now,
        }))
      )
        throw new EntitlementLostError(heldEntitlement);
      if (
        quote.discount?.type === 'points' &&
        !(await spendPoints(tx, {
          customerId: c.id,
          orderId: order.id,
          amount: quote.discount.amount,
          // welcome points work only on an order of at least their minimum (TZ §2.4)
          allowWelcome: quote.itemsSubtotal >= welcomeMinOrder,
          now,
        }))
      )
        throw new EntitlementLostError(quote.discount);
      if (heldPromoCodeId !== null)
        await recordPromoUse(tx, {
          promoCodeId: heldPromoCodeId,
          orderId: order.id,
          customerId: c.id,
          at: now,
        });
      const lines = await tx
        .insert(orderLines)
        .values([
          ...bought.map((l, position) => {
            const priced = quote.lines.find((q) => q.key === String(l.lineId));
            if (!priced) throw new Error(`quote has no line ${l.lineId}`);
            const base = {
              orderId: order.id,
              position,
              unitPrice: priced.unitPrice,
              regularUnitPrice: priced.regularUnitPrice,
              markedDown: priced.markedDown,
              qty: priced.qty,
              lineTotal: priced.lineTotal,
            };
            if (l.kind === 'volume')
              return {
                ...base,
                kind: 'volume' as const,
                volumeId: l.volumeId,
                fragranceId: l.fragranceId,
                slug: l.slug,
                // a fragrance has one name in both languages (ADR 0018)
                nameRu: l.name,
                nameUz: l.name,
                brand: l.brand,
                ml: l.ml,
                photo: l.photo,
              };
            // A set line (ADR 0009): its five fragrances as bought. A builder set also records the
            // five 10 ml volumes its reserve takes one of each from; a Discovery set holds none
            // (its own stock is its reserve) unless it is a full-volume one, its `ml` is its vial size (ADR 0042), its key names
            // it and its name is the owner's of the day (ADR 0044); the snapshot is the composition.
            return {
              ...base,
              kind: l.kind,
              // a constructor set's line (2026-12-08) is named for it and keeps its key; the main
              // set's builder has neither
              nameRu: l.setName?.ru ?? dictionaries.ru.sets.lineBuilder,
              nameUz: l.setName?.uz ?? dictionaries.uz.sets.lineBuilder,
              ml: l.kind === 'discovery_set' ? l.vialMl : l.ml,
              setKey: l.key,
              photo: l.photo,
              setVolumeIds: l.kind === 'builder_set' ? l.items.map((i) => i.volumeId) : l.volumeIds,
              setComposition: l.items.map((i) => ({
                fragranceId: i.fragranceId,
                name: i.name,
                brand: i.brand,
              })),
            };
          }),
          // A gift code's item (ADR 0039): one more line at 0, its regular price kept as its value.
          ...(promoGiftOf(quote.discount) && loaded.promoGift
            ? [promoGiftLine(order.id, bought.length, loaded.promoGift)]
            : []),
        ])
        .returning();
      // The first order's gift sample (ADR 0042): last, at 0; not a discount, so with any. Its 5 ml
      // fill is judged now that the order's own lines hold theirs (ADR 0043): the sample never takes
      // liquid this order's bottles need, and another first order's may have taken the last of it.
      if (sample && (await giftSampleStillAvailable(tx, sample.fragranceId)))
        lines.push(
          ...(await tx
            .insert(orderLines)
            .values(giftSampleLine(order.id, lines.length, sample))
            .returning()),
        );

      // 4. The cart, the saved pair, consent, audit and the message. A cart order takes the entered
      // code with it, held or refused, so the next cart starts without one (spec Changes 2026-11-11
      // (4), #29), and the discount choice made for these lines (#39): the next cart picks by
      // itself again. A buy-now order leaves the cart, its code and choice included, as it was.
      if (source.kind === 'cart') {
        await tx
          .update(carts)
          .set({ promoCode: null, discountChoice: null })
          .where(eq(carts.customerId, c.id));
        await tx.delete(cartLines).where(
          and(
            eq(cartLines.customerId, c.id),
            inArray(
              cartLines.id,
              bought.map((l) => l.lineId),
            ),
          ),
        );
      }
      if (point)
        await rememberPoint(tx, {
          customerId: c.id,
          recipientName: input.recipientName,
          recipientPhone,
          btsPointId: point.id,
          at: now,
        });
      if (birthDate !== null) await recordBirthDate(tx, this.audit, c, birthDate, now, 'checkout');
      if (c.dataConsentAt === null) {
        await tx
          .update(customers)
          .set({ dataConsentAt: now, updatedAt: now })
          .where(eq(customers.id, c.id));
        await this.audit.record(tx, {
          actor: { type: 'customer', id: c.id },
          action: 'customer.data_consent_given',
          targetType: 'customer',
          targetId: c.id,
          payload: { order: order.number },
        });
      }
      await this.audit.record(tx, {
        actor: { type: 'customer', id: c.id },
        action: 'order.created',
        targetType: 'order',
        targetId: order.id,
        payload: { number: order.number, total: order.total, status: order.status },
      });
      await this.outbox.enqueue(tx, this.createdMessage(c, order, lines));
      return { kind: 'created', order: toOrderDto(order, lines, null) } as const;
    }
  }

  /** The customer's orders, newest first, `limit` at a time below the `before` cursor. */
  async list(customerId: number, page: { before?: number; limit: number }): Promise<OrdersPageDto> {
    const rows = await this.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.customerId, customerId),
          page.before === undefined ? undefined : lt(orders.number, page.before),
        ),
      )
      .orderBy(desc(orders.number))
      .limit(page.limit + 1);
    const shown = rows.slice(0, page.limit);
    const next = rows.length > page.limit ? shown[shown.length - 1]!.number : null;
    if (shown.length === 0) return { orders: [], next };
    const lines = await this.db
      .select({ orderId: orderLines.orderId, qty: orderLines.qty, photo: orderLines.photo })
      .from(orderLines)
      .where(
        inArray(
          orderLines.orderId,
          shown.map((r) => r.id),
        ),
      )
      .orderBy(asc(orderLines.orderId), asc(orderLines.position));
    const byOrder = new Map<number, { count: number; photos: string[] }>();
    for (const l of lines) {
      const own = byOrder.get(l.orderId) ?? { count: 0, photos: [] };
      own.count += l.qty;
      if (l.photo && own.photos.length < 3) own.photos.push(l.photo);
      byOrder.set(l.orderId, own);
    }
    return {
      orders: shown.map((o) => ({
        number: o.number,
        status: o.status,
        createdAt: o.createdAt.toISOString(),
        total: o.total,
        itemCount: byOrder.get(o.id)?.count ?? 0,
        photos: byOrder.get(o.id)?.photos ?? [],
        isGift: o.isGift,
      })),
      next,
    };
  }

  /** One of the customer's orders by number; another customer's is not found. */
  async get(customerId: number, number: number): Promise<OrderDto | null> {
    const [order] = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.customerId, customerId), eq(orders.number, number)));
    if (!order) return null;
    return toOrderDto(
      order,
      await linesOf(this.db, order.id),
      await cancellationOf(this.db, order.id),
    );
  }

  private async destination(
    tx: DbOrTx,
    delivery: CreateOrderInput['delivery'],
  ): Promise<Destination | { code: 'unknown_point' | 'unknown_region' }> {
    if (delivery.kind === 'point') {
      const [row] = await tx
        .select({ point: btsPoints, region: regions })
        .from(btsPoints)
        .innerJoin(regions, eq(regions.id, btsPoints.regionId))
        .where(and(eq(btsPoints.id, delivery.pointId), eq(btsPoints.active, true)));
      return row ? { kind: 'point', ...row } : { code: 'unknown_point' };
    }
    const [region] = await tx.select().from(regions).where(eq(regions.id, delivery.regionId));
    return region ? { kind: 'typed', region, text: delivery.text } : { code: 'unknown_region' };
  }

  /** "Order created" in the customer's language, with «Открыть заказ» opening the order (spec 2026-11-07). */
  private createdMessage(c: CustomerRow, order: OrderRow, lines: OrderLineRow[]) {
    const dict = dictionaries[c.language];
    const t = dict.bot;
    const url = this.env.MINIAPP_URL ? orderUrl(this.env.MINIAPP_URL, order.number) : null;
    // a gift code's Promo gift (ADR 0039) is named, so the shopper knows it is in the parcel
    const promoGift = lines.find((l) => l.promoGift);
    const promoGiftName = promoGift ? lineGiftLabel(promoGift, c.language) : null;
    // the first order's gift sample (ADR 0042) is named too
    const sample = lines.find((l) => l.giftSample);
    const created = fill(t.orderCreated, {
      number: String(order.number),
      amount: formatMoney(order.amountDue, c.language),
      until: formatDateTime(order.reserveUntil, c.language),
    });
    const extras = [
      promoGiftName ? fill(t.orderCreatedGift, { gift: promoGiftName }) : null,
      sample ? fill(t.orderCreatedSample, { name: sample.nameRu, ml: String(sample.ml) }) : null,
    ].filter((x) => x !== null);
    return {
      chatId: c.telegramId,
      text: [created, ...extras].join('\n\n'),
      options: url
        ? { reply_markup: { inline_keyboard: [[{ text: t.openOrder, web_app: { url } }]] } }
        : {},
    };
  }
}

export async function linesOf(db: DbOrTx, orderId: number): Promise<OrderLineRow[]> {
  return db
    .select()
    .from(orderLines)
    .where(eq(orderLines.orderId, orderId))
    .orderBy(asc(orderLines.position));
}

/** The order line position of the quote's line key (the discounted unit's line). */
function positionOfKey(positions: Map<string, number>, key: string): number {
  const position = positions.get(key);
  if (position === undefined) throw new Error(`the discount names line ${key}, not in the order`);
  return position;
}

/** The chosen point as the snapshot froze it; the CHECK `orders_point_or_typed` keeps it whole. */
function pointOf(o: OrderRow): OrderDto['delivery']['point'] {
  if (o.pointCode === null) return null;
  if (o.pointName === null || o.pointCity === null || o.pointAddress === null)
    throw new Error(`order ${o.number}: a point without its name, city or address`);
  return {
    code: o.pointCode,
    name: o.pointName,
    city: o.pointCity,
    address: o.pointAddress,
    landmark: o.pointLandmark,
    hours: o.pointHours,
  };
}

/** The Mini App's orders list, under its own URL (its path kept). */
export function ordersUrl(miniAppUrl: string): string {
  const base = miniAppUrl.endsWith('/') ? miniAppUrl : `${miniAppUrl}/`;
  return new URL('orders', base).toString();
}

/** The Mini App route of an order, under the Mini App's own URL (its path kept). */
export function orderUrl(miniAppUrl: string, number: number): string {
  return `${ordersUrl(miniAppUrl)}/${number}`;
}

/**
 * A gift code's free item as an order line (ADR 0039): unit price 0, its regular price kept as
 * `regular_unit_price`, quantity 1, flagged. A volume holds its reserve like any volume line; the
 * Discovery set its own stock, with its five fragrances as given (ADR 0009).
 */
function promoGiftLine(orderId: number, position: number, g: PromoGiftView) {
  const base = {
    orderId,
    position,
    unitPrice: 0,
    regularUnitPrice: g.regular,
    markedDown: false,
    qty: 1,
    lineTotal: 0,
    promoGift: true,
    photo: g.photo,
  };
  if (g.kind === 'volume')
    return {
      ...base,
      kind: 'volume' as const,
      volumeId: g.volumeId,
      fragranceId: g.fragranceId,
      slug: g.slug,
      nameRu: g.name,
      nameUz: g.name,
      brand: g.brand,
      ml: g.ml,
    };
  return {
    ...base,
    kind: 'discovery_set' as const,
    nameRu: g.setName.ru,
    nameUz: g.setName.uz,
    ml: g.vialMl,
    setKey: g.key,
    setComposition: g.items.map((i) => ({
      fragranceId: i.fragranceId,
      name: i.name,
      brand: i.brand,
    })),
  };
}

/** The order as the shopper sees it; `cancellation` comes from its history (`cancellationOf`). */
export function toOrderDto(
  o: OrderRow,
  lines: OrderLineRow[],
  cancellation: OrderDto['cancellation'],
): OrderDto {
  return {
    number: o.number,
    status: o.status,
    createdAt: o.createdAt.toISOString(),
    reserveUntil: o.reserveUntil.toISOString(),
    recipient: { name: o.recipientName, phone: o.recipientPhone },
    delivery: {
      region: { ru: o.regionNameRu, uz: o.regionNameUz },
      point: pointOf(o),
      typed: o.typedAddress,
    },
    comment: o.comment,
    gift: { isGift: o.isGift, message: o.giftMessage },
    lines: [...lines].sort((a, b) => a.position - b.position).map(toOrderLineDto),
    itemsSubtotal: o.itemsSubtotal,
    discount: o.discount,
    deliveryFee: o.deliveryFee,
    thresholdBase: o.thresholdBase,
    thresholdBaseAmount: o.thresholdBaseAmount,
    total: o.total,
    amountDue: o.amountDue,
    trackingNumber: o.trackingNumber,
    cancellation,
  };
}

function toOrderLineDto(l: OrderLineRow): OrderLineDto {
  return {
    kind: l.kind,
    slug: l.slug,
    name: { ru: l.nameRu, uz: l.nameUz },
    brand: l.brand,
    ml: l.ml,
    photo: l.photo,
    unitPrice: l.unitPrice,
    regularUnitPrice: l.regularUnitPrice,
    markedDown: l.markedDown,
    qty: l.qty,
    lineTotal: l.lineTotal,
    promoGift: l.promoGift,
    giftSample: l.giftSample,
    setComposition: l.setComposition?.map((f) => ({ name: f.name, brand: f.brand })) ?? null,
  };
}
