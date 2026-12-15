/**
 * The cart's hints in so'm (TZ Etap 2 §2.9): never a percent. The server works every number out
 * (ADR 0001); the Mini App only shows them.
 */

/** What a step-up from a cart line's bottle to the next larger one costs, and whether it frees delivery. */
export interface CartStepUpOffer {
  /** So'm more on the line: the price difference of one bottle times the line's quantity. */
  extra: number;
  /** The cart is under the free-delivery threshold now and this swap alone lifts it to the threshold. */
  freeDelivery: boolean;
}

/**
 * «50 мл всего на 70 000 дороже, доставка бесплатно» (TZ §2.9): the line's bottle swapped for the
 * larger one at their effective prices (a markdown counts). `thresholdBaseAmount` is what the
 * server compares with the threshold now, so the swap adds `extra` to it; a discount that moves
 * with the line is not simulated, the free-delivery line is shown only when the plain sum reaches
 * the threshold. Null when the larger bottle is not dearer (nothing to offer).
 */
export function cartStepUp(
  from: { effectivePrice: number },
  to: { effectivePrice: number },
  qty: number,
  cart: { thresholdBaseAmount: number; freeDeliveryThreshold: number },
): CartStepUpOffer | null {
  const extra = (to.effectivePrice - from.effectivePrice) * qty;
  if (extra <= 0) return null;
  const under = cart.thresholdBaseAmount < cart.freeDeliveryThreshold;
  return {
    extra,
    freeDelivery: under && cart.thresholdBaseAmount + extra >= cart.freeDeliveryThreshold,
  };
}
