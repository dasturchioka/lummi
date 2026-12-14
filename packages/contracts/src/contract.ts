import { initContract } from '@ts-rest/core';
import { z } from 'zod';
import { myClubSchema } from './club';
import {
  advisorReplySchema,
  advisorSayBodySchema,
  advisorStateSchema,
  adminPickerQuerySchema,
  adminPickerSchema,
  myPickerSchema,
  pickerErrorSchema,
  pickerResultSchema,
  refinePickerBodySchema,
  startPickerBodySchema,
} from './picker';
import {
  myMarketingSchema,
  notificationErrorSchema,
  notificationsOverviewSchema,
  notificationTextBodySchema,
  setMarketingBodySchema,
} from './notifications';
import {
  holidayAudienceQuerySchema,
  holidayAudienceSchema,
  holidayBodySchema,
  holidayErrorSchema,
  holidaySchema,
  holidaysSchema,
} from './holidays';
import {
  campaignBodySchema,
  campaignSchema,
  campaignsSchema,
  expenseBodySchema,
  expenseSchema,
  expensesQuerySchema,
  expensesSchema,
  giftBodySchema,
  marketingErrorSchema,
  marketingFailureSchema,
} from './marketing-campaigns';
import {
  financeErrorSchema,
  financeReportQuerySchema,
  financeReportSchema,
  moneyQuerySchema,
  moneyReportSchema,
  rankingQuerySchema,
  rankingReportSchema,
  marketingMonthSchema,
} from './finance';
import {
  adminAdjustPointsBodySchema,
  adminClubErrorSchema,
  adminCustomerClubSchema,
  certificateCodeBodySchema,
  certificateCodeSchema,
} from './admin-club';
import {
  adminReferralsQuerySchema,
  adminReferralsSchema,
  myReferralSchema,
  openReferralBodySchema,
  openReferralResultSchema,
  referralErrorSchema,
} from './referral';
import { birthDateErrorSchema, myDiscountsSchema, setBirthDateBodySchema } from './birthday';
import {
  adminReviewsErrorSchema,
  adminReviewsPageSchema,
  adminReviewsQuerySchema,
  adminReviewSchema,
  reviewsBlockSchema,
  reviewsErrorSchema,
  setReviewPublishedBodySchema,
} from './reviews';
import {
  adminBirthdayCouponsPageSchema,
  adminBirthdayCouponsQuerySchema,
  adminReviewRequestsPageSchema,
  adminReviewRequestsQuerySchema,
  adminBirthdayCouponsErrorSchema,
} from './not-delivered';
import { favouriteErrorSchema, favouriteIdsSchema, favouriteListSchema } from './favourites';
import {
  marketingReportQuerySchema,
  marketingReportSchema,
  reportErrorSchema,
  reportQuerySchema,
  salesReportSchema,
} from './reports';
import { adminHomeSchema } from './home';
import {
  purchasePlanErrorSchema,
  purchasePlanQuerySchema,
  purchasePlanSchema,
} from './purchase-plan';
import { adminOrdersBoardQuerySchema, adminOrdersBoardSchema } from './admin-orders-board';
import {
  addCartLineBodySchema,
  cartErrorSchema,
  cartSchema,
  discountChoiceSchema,
  discountUnavailableSchema,
  setCartLineBodySchema,
} from './cart';
import {
  adminCampaignLinkSchema,
  campaignErrorSchema,
  campaignLinkInputSchema,
  campaignOpenErrorSchema,
  openCampaignBodySchema,
  openCampaignResultSchema,
} from './campaign';
import {
  promoCodeStatsSchema,
  adminPromoCodeSchema,
  applyPromoCodeBodySchema,
  promoAttemptsErrorSchema,
  promoCodeInputSchema,
  promoErrorSchema,
} from './promo';
import {
  catalogErrorSchema,
  catalogQuerySchema,
  catalogResultSchema,
  fragranceCardSchema,
  searchQuerySchema,
  searchResultSchema,
  similarResultSchema,
} from './catalog';
import {
  adminOrderCostsSchema,
  fragranceCostsSchema,
  profitabilityErrorSchema,
  profitabilityQuerySchema,
  profitabilityQuoteBodySchema,
  profitabilityQuoteSchema,
  profitabilityTableSchema,
} from './cost';
import {
  catalogAdminErrorSchema,
  dictionaryInputSchema,
  noteInputSchema,
  dictionaryItemSchema,
  fragranceAdminSchema,
  fragranceInputSchema,
  adminFragranceListItemSchema,
  fragranceListQuerySchema,
  hiddenBodySchema,
  shownCountBodySchema,
  onHandBodySchema,
} from './admin-catalog';
import {
  adminCustomerDetailSchema,
  adminCustomersErrorSchema,
  adminCustomersPageSchema,
  adminSetBirthDateBodySchema,
  adminStockErrorSchema,
  customersQuerySchema,
  stockListSchema,
  stockQuerySchema,
} from './admin-stock';
import {
  concentrateCountBodySchema,
  oilCountBodySchema,
  mixingBodySchema,
  mixingResultSchema,
  setAssemblyBodySchema,
  setAssemblyResultSchema,
  oilReceiptCorrectionSchema,
  oilReceiptInputSchema,
  oilReceiptSchema,
  oilReceiptVoidSchema,
  oilReceiptDiscardedSchema,
  oilReceiptDraftsBodySchema,
  oilReceiptDraftsResultSchema,
  warehouseErrorSchema,
  warehouseFragranceSchema,
} from './warehouse';
import {
  consumableCountBodySchema,
  consumableHistorySchema,
  consumableInputSchema,
  consumableReceiptBodySchema,
  consumableSchema,
  consumablesErrorSchema,
  consumablesListSchema,
  consumableUpdateSchema,
} from './consumables';
import { adminMcpSchema, mcpConnectionParamsSchema } from './mcp';
import {
  uzumErrorSchema,
  uzumSaleInputSchema,
  uzumSaleSchema,
  uzumSaleVoidSchema,
  uzumSalesPageSchema,
  uzumSalesQuerySchema,
} from './uzum-sales';
import {
  audienceCountSchema,
  audienceQuerySchema,
  broadcastBodySchema,
  broadcastErrorSchema,
  broadcastSchema,
  fragranceTargetQuerySchema,
  fragranceTargetSchema,
  testSendResultSchema,
} from './broadcast';
import {
  adminErrorSchema,
  auditFiltersSchema,
  auditPageSchema,
  auditQuerySchema,
  settingErrorSchema,
  settingStateSchema,
  updateSettingBodySchema,
  changePasswordBodySchema,
  createStaffBodySchema,
  devLoginBodySchema,
  lockedErrorSchema,
  loginWidgetBodySchema,
  passwordErrorSchema,
  passwordLoginBodySchema,
  passwordPolicySchema,
  resetPasswordBodySchema,
  setStaffRoleBodySchema,
  staffSchema,
  telegramLinkSchema,
  updateStaffBodySchema,
} from './admin';
import {
  adminBtsPointSchema,
  adminDeliveryErrorSchema,
  adminPointsPageSchema,
  adminPointsQuerySchema,
  adminRegionSchema,
  btsPointSchema,
  citySchema,
  createBtsPointBodySchema,
  deliveryCityResponseSchema,
  deliveryErrorSchema,
  pointsQuerySchema,
  regionSchema,
  setDeliveryCityBodySchema,
  setTariffBodySchema,
  updateBtsPointBodySchema,
} from './delivery';
import {
  authErrorSchema,
  contactBodySchema,
  contactErrorSchema,
  contactResultSchema,
  writeAccessBodySchema,
  customerSchema,
  preferencesBodySchema,
  sessionSchema,
  telegramAuthBodySchema,
} from './auth';
import {
  addBuilderBodySchema,
  addDiscoveryBodySchema,
  addSetErrorSchema,
  adminDiscoverySetSchema,
  adminSetsErrorSchema,
  builderSchema,
  discoveryQuerySchema,
  discoverySetListSchema,
  discoverySetInputSchema,
  discoverySetSchema,
  newDiscoverySetSchema,
  setKeySchema,
  setsErrorSchema,
} from './sets';
import {
  adminBannerSchema,
  adminInfoPageSchema,
  bannerActiveBodySchema,
  bannerInputSchema,
  bannerMoveBodySchema,
  contentErrorSchema,
  homeContentSchema,
  infoPageErrorSchema,
  infoPageInputSchema,
  infoPageListItemSchema,
  infoPageSchema,
  infoPageSlugParamsSchema,
  sloganInputSchema,
  disclaimerInputSchema,
  disclaimerSchema,
  sloganResponseSchema,
  sloganSchema,
} from './content';
import {
  cancelOrderBodySchema,
  cancelRefusedSchema,
  checkoutConflictSchema,
  checkoutQuerySchema,
  checkoutSchema,
  createOrderBodySchema,
  orderErrorSchema,
  orderInputErrorSchema,
  orderSchema,
  ordersPageSchema,
  ordersQuerySchema,
  orderStatusConflictSchema,
  phoneRequiredSchema,
  repeatOrderResponseSchema,
  repeatRefusedSchema,
  savedPointErrorSchema,
  savedPointSchema,
} from './orders';
import {
  adminShopCardSchema,
  paymentSchema,
  paymentUnavailableSchema,
  shopCardBodySchema,
  shopCardErrorSchema,
} from './payment';
import {
  humoLastMessageIdSchema,
  backupReportBodySchema,
  humoMessageBodySchema,
  humoMessageResultSchema,
  internalErrorSchema,
  userbotForwardTargetSchema,
} from './internal';

import {
  adminCreditSchema,
  adminCreditsPageSchema,
  adminCreditsQuerySchema,
  creditIdParamsSchema,
  creditMarkBodySchema,
  creditMarkConflictSchema,
  creditMarkInvalidSchema,
  adminOrderConflictSchema,
  adminOrderErrorSchema,
  adminOrderRefusalSchema,
  adminOrderSchema,
  adminOrdersPageSchema,
  adminOrdersQuerySchema,
  creditOptionsSchema,
  fulfilBodySchema,
  staffConfirmBodySchema,
  refundBodySchema,
  rejectReceiptBodySchema,
  staffCancelBodySchema,
  staffReturnBodySchema,
} from './admin-orders';

const c = initContract();

/** Customer-facing routes (Mini App). The Mini App client table must mirror exactly this router. */
export const contract = c.router({
  auth: {
    telegram: {
      method: 'POST',
      path: '/auth/telegram',
      body: telegramAuthBodySchema,
      responses: { 200: sessionSchema, 401: authErrorSchema },
      summary: 'Exchange Telegram initData for our own short-lived customer session (ADR 0029)',
    },
    refresh: {
      method: 'POST',
      path: '/auth/refresh',
      body: c.noBody(),
      responses: { 200: sessionSchema, 401: authErrorSchema },
      summary: 'Swap a still-valid session (Bearer) for a new one with a fresh expiry',
    },
  },
  me: {
    get: {
      method: 'GET',
      path: '/me',
      responses: { 200: customerSchema, 401: authErrorSchema },
      summary: 'The signed-in customer, identified only by the session',
    },
    updatePreferences: {
      method: 'PATCH',
      path: '/me/preferences',
      body: preferencesBodySchema,
      responses: { 200: customerSchema, 401: authErrorSchema },
      summary: 'Save the customer language and/or theme (the bot reads the language too)',
    },
    shareContact: {
      method: 'POST',
      path: '/me/contact',
      body: contactBodySchema,
      responses: {
        200: contactResultSchema,
        400: contactErrorSchema,
        401: authErrorSchema,
        403: contactErrorSchema,
        409: contactErrorSchema,
      },
      summary: 'Set the account phone from the signed requestContact payload (ADR 0004)',
    },
    writeAccess: {
      method: 'POST',
      path: '/me/write-access',
      body: writeAccessBodySchema,
      responses: { 200: customerSchema, 401: authErrorSchema },
      summary: 'Record the answer to requestWriteAccess; a refusal keeps statuses in the app',
    },
    getDeliveryCity: {
      method: 'GET',
      path: '/me/delivery-city',
      responses: { 200: deliveryCityResponseSchema, 401: deliveryErrorSchema },
      summary: 'The delivery city shown on Home, with its region and tariff; null until chosen',
    },
    setDeliveryCity: {
      method: 'PUT',
      path: '/me/delivery-city',
      body: setDeliveryCityBodySchema,
      responses: {
        200: deliveryCityResponseSchema,
        401: deliveryErrorSchema,
        404: deliveryErrorSchema,
        422: deliveryErrorSchema,
      },
      summary: 'Save region + city (a city that has an offered BTS point); never changes a price',
    },
    clearDeliveryCity: {
      method: 'DELETE',
      path: '/me/delivery-city',
      body: c.noBody(),
      responses: { 200: deliveryCityResponseSchema, 401: deliveryErrorSchema },
      summary: 'Forget the delivery city',
    },
    savedPoints: {
      method: 'GET',
      path: '/me/points',
      responses: { 200: z.array(savedPointSchema), 401: savedPointErrorSchema },
      summary:
        '«Мои пункты BTS»: the recipient and point pairs of past orders, the last used first; a point BTS hid since is flagged',
    },
    removeSavedPoint: {
      method: 'DELETE',
      path: '/me/points/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: c.noBody(),
      responses: {
        200: z.array(savedPointSchema),
        401: savedPointErrorSchema,
        404: savedPointErrorSchema,
      },
      summary: 'Forget one saved pair (never touches an order); answers with the list left',
    },
    club: {
      method: 'GET',
      path: '/me/club',
      responses: { 200: myClubSchema, 401: birthDateErrorSchema },
      summary: 'Profile «LUMMI Club»: tier, points, certificate and the last moves',
    },
    marketing: {
      method: 'GET',
      path: '/me/marketing',
      responses: { 200: myMarketingSchema, 401: notificationErrorSchema },
      summary:
        'Profile: whether the customer asked for no marketing messages («Не присылать предложения»)',
    },
    setMarketing: {
      method: 'PUT',
      path: '/me/marketing',
      body: setMarketingBodySchema,
      responses: { 200: myMarketingSchema, 401: notificationErrorSchema },
      summary:
        'Profile: switch marketing messages off or back on; order messages are never affected',
    },
    picker: {
      method: 'GET',
      path: '/me/picker',
      responses: { 200: myPickerSchema, 401: pickerErrorSchema },
      summary:
        '«Подобрать аромат»: whether it is on, requests left today and the aroma profile (last result)',
    },
    startPicker: {
      method: 'POST',
      path: '/me/picker',
      body: startPickerBodySchema,
      responses: {
        200: pickerResultSchema,
        401: pickerErrorSchema,
        403: pickerErrorSchema,
        422: pickerErrorSchema,
        429: pickerErrorSchema,
      },
      summary:
        'Five answers and an optional question: three fragrances in stock, the AI writes the why. 403 disabled, 429 daily_limit',
    },
    refinePicker: {
      method: 'POST',
      path: '/me/picker/:id/refine',
      body: refinePickerBodySchema,
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      responses: {
        200: pickerResultSchema,
        401: pickerErrorSchema,
        403: pickerErrorSchema,
        404: pickerErrorSchema,
        409: pickerErrorSchema,
        422: pickerErrorSchema,
        429: pickerErrorSchema,
      },
      summary:
        'Refine a pick («свежее», «дешевле», «ещё», or a text): up to 5 times per pick; 409 clarifications_exhausted',
    },
    advisor: {
      method: 'GET',
      path: '/me/advisor',
      responses: { 200: advisorStateSchema, 401: pickerErrorSchema },
      summary:
        'AI advisor chat: whether it is on, the talk so far, the last pick and messages left today',
    },
    advisorSay: {
      method: 'POST',
      path: '/me/advisor',
      body: advisorSayBodySchema,
      responses: {
        200: advisorReplySchema,
        401: pickerErrorSchema,
        403: pickerErrorSchema,
        422: pickerErrorSchema,
      },
      summary:
        'One customer message to the advisor: a reply and, when ready, three fragrances picked by the server. 403 disabled; limits and AI failures come back as 200 with offerSurvey',
    },
    advisorReset: {
      method: 'POST',
      path: '/me/advisor/reset',
      body: z.object({}),
      responses: { 200: advisorStateSchema, 401: pickerErrorSchema, 403: pickerErrorSchema },
      summary: 'Start the advisor talk anew (the day count stays)',
    },
    referral: {
      method: 'GET',
      path: '/me/referral',
      responses: { 200: myReferralSchema, 401: referralErrorSchema },
      summary:
        'Profile «Подари другу»: the personal link, what the friend and the inviter get, and the counts',
    },
    discounts: {
      method: 'GET',
      path: '/me/discounts',
      responses: { 200: myDiscountsSchema, 401: birthDateErrorSchema },
      summary:
        '«Мои скидки»: the date of birth, active birthday coupons with days left, and when the next one opens',
    },
    setBirthDate: {
      method: 'PUT',
      path: '/me/birth-date',
      body: setBirthDateBodySchema,
      responses: {
        200: myDiscountsSchema,
        401: birthDateErrorSchema,
        403: birthDateErrorSchema,
        409: birthDateErrorSchema,
        422: birthDateErrorSchema,
      },
      summary:
        'Enter the date of birth once (TZ §3.8); afterwards only staff correct it. Needs the account phone',
    },
  },
  delivery: {
    regions: {
      method: 'GET',
      path: '/delivery/regions',
      responses: { 200: z.array(regionSchema), 401: deliveryErrorSchema },
      summary: 'The 14 regions with their delivery tariff, in picker order',
    },
    cities: {
      method: 'GET',
      path: '/delivery/regions/:regionId/cities',
      pathParams: z.object({ regionId: z.coerce.number().int().positive() }),
      responses: { 200: z.array(citySchema), 401: deliveryErrorSchema, 404: deliveryErrorSchema },
      summary: 'Cities and districts of a region that have at least one offered BTS point',
    },
    points: {
      method: 'GET',
      path: '/delivery/points',
      query: pointsQuerySchema,
      responses: { 200: z.array(btsPointSchema), 401: deliveryErrorSchema },
      summary: 'Offered BTS points of a city (regionId + city), or a search across all regions (q)',
    },
  },
  content: {
    home: {
      method: 'GET',
      path: '/content/home',
      responses: { 200: homeContentSchema, 401: authErrorSchema },
      summary:
        "Home content in one answer: the active promo banners in the owner's order, the slides after the Discovery set slide (empty: the slider shows only the Discovery set), and the saved slogan in RU and UZ (null: the built-in one)",
    },
    pages: {
      method: 'GET',
      path: '/content/pages',
      responses: { 200: z.array(infoPageListItemSchema), 401: authErrorSchema },
      summary: 'The info pages in display order (drafts included, flagged)',
    },
    page: {
      method: 'GET',
      path: '/content/pages/:slug',
      pathParams: infoPageSlugParamsSchema,
      responses: { 200: infoPageSchema, 401: authErrorSchema, 404: infoPageErrorSchema },
      summary: 'One info page, RU and UZ',
    },
    disclaimer: {
      method: 'GET',
      path: '/content/disclaimer',
      responses: { 200: disclaimerSchema, 401: authErrorSchema },
      summary: 'The line under every product card, RU and UZ',
    },
  },
  catalog: {
    fragrance: {
      method: 'GET',
      path: '/catalog/fragrances/:slug',
      pathParams: z.object({ slug: z.string().min(1).max(100) }),
      responses: { 200: fragranceCardSchema, 401: authErrorSchema, 404: catalogErrorSchema },
      summary: 'A fragrance card by slug; hidden and unknown fragrances are 404',
    },
    list: {
      method: 'GET',
      path: '/catalog/fragrances',
      query: catalogQuerySchema,
      responses: { 200: catalogResultSchema, 401: authErrorSchema },
      summary:
        'The catalog list: filters (type, family, volume, price, season), sorts (top sales, new, price) and the total; hidden fragrances never appear',
    },
    similar: {
      method: 'GET',
      path: '/catalog/fragrances/:slug/similar',
      pathParams: z.object({ slug: z.string().min(1).max(100) }),
      responses: { 200: similarResultSchema, 401: authErrorSchema, 404: catalogErrorSchema },
      summary: 'Similar fragrances for a card: curated first, then same family and type, in stock',
    },
    suggest: {
      method: 'GET',
      path: '/catalog/suggest',
      query: searchQuerySchema,
      responses: { 200: searchResultSchema, 401: authErrorSchema },
      summary:
        'Suggestions while typing: the top few fragrances for a name or note, typos and either alphabet tolerated; empty under the minimum length (ADR 0019)',
    },
    search: {
      method: 'GET',
      path: '/catalog/search',
      query: searchQuerySchema,
      responses: { 200: searchResultSchema, 401: authErrorSchema },
      summary: 'Search results as list cards, best match first (ADR 0019)',
    },
  },
  sets: {
    list: {
      method: 'GET',
      path: '/sets',
      responses: { 200: discoverySetListSchema, 401: setsErrorSchema },
      summary: 'The Discovery sets on sale, in the owner order (ADR 0044)',
    },
    discovery: {
      method: 'GET',
      path: '/sets/discovery',
      query: discoveryQuerySchema,
      responses: { 200: discoverySetSchema, 401: setsErrorSchema, 404: setsErrorSchema },
      summary:
        'A Discovery set (`key`, the main one by default): name, price, its own availability, photo and its five fragrances; 404 for a hidden or unknown key',
    },
    builder: {
      method: 'GET',
      path: '/sets/builder',
      responses: { 200: builderSchema, 401: setsErrorSchema },
      summary: 'The builder: the set price and the fragrances with a 10 ml bottle available',
    },
    builderOf: {
      method: 'GET',
      path: '/sets/:key/builder',
      pathParams: z.object({ key: setKeySchema }),
      responses: { 200: builderSchema, 401: setsErrorSchema, 404: setsErrorSchema },
      summary:
        'A constructor set (2026-12-08): its price, how many fragrances the customer picks, and the fragrances with a 10 ml bottle available; 404 for a hidden, fixed or unknown key',
    },
  },
  cart: {
    get: {
      method: 'GET',
      path: '/cart',
      responses: { 200: cartSchema, 401: cartErrorSchema },
      summary: 'The customer cart, freshly quoted',
    },
    addLine: {
      method: 'POST',
      path: '/cart/lines',
      body: addCartLineBodySchema,
      responses: {
        200: cartSchema,
        401: cartErrorSchema,
        404: cartErrorSchema,
        409: cartErrorSchema,
      },
      summary: 'Add a volume (quantity capped at available); 409 sold_out when none is available',
    },
    addDiscovery: {
      method: 'POST',
      path: '/cart/sets/discovery',
      body: addDiscoveryBodySchema,
      responses: {
        200: cartSchema,
        401: addSetErrorSchema,
        404: addSetErrorSchema,
        409: addSetErrorSchema,
      },
      summary:
        'Add a Discovery set (`key`, capped at its own stock); 404 for a hidden or unknown set, 409 sold_out when none is left',
    },
    addBuilder: {
      method: 'POST',
      path: '/cart/sets/builder',
      body: addBuilderBodySchema,
      responses: {
        200: cartSchema,
        401: addSetErrorSchema,
        404: addSetErrorSchema,
        409: addSetErrorSchema,
        422: addSetErrorSchema,
      },
      summary:
        'Add a builder set of five different fragrances; 409 unavailable names those without a 10 ml bottle',
    },
    setQuantity: {
      method: 'PATCH',
      path: '/cart/lines/:lineId',
      pathParams: z.object({ lineId: z.coerce.number().int().positive() }),
      body: setCartLineBodySchema,
      responses: { 200: cartSchema, 401: cartErrorSchema, 404: cartErrorSchema },
      summary: 'Set a line quantity, never above available',
    },
    stepUp: {
      method: 'PUT',
      path: '/cart/lines/:lineId/step-up',
      pathParams: z.object({ lineId: z.coerce.number().int().positive() }),
      body: c.noBody(),
      responses: {
        200: cartSchema,
        401: cartErrorSchema,
        404: cartErrorSchema,
        409: cartErrorSchema,
      },
      summary:
        'Swap a bottle line for the next larger volume of the same fragrance (TZ §2.9); 404 when the line is gone or has no offer, 409 sold_out when the larger bottle has none left',
    },
    removeLine: {
      method: 'DELETE',
      path: '/cart/lines/:lineId',
      pathParams: z.object({ lineId: z.coerce.number().int().positive() }),
      body: c.noBody(),
      responses: { 200: cartSchema, 401: cartErrorSchema },
      summary: 'Remove a line',
    },
    applyPromoCode: {
      method: 'PUT',
      path: '/cart/promo-code',
      body: applyPromoCodeBodySchema,
      responses: { 200: cartSchema, 401: cartErrorSchema, 429: promoAttemptsErrorSchema },
      summary:
        'Enter a promo code (stored upper-case, clears the discount choice); the quote applies it or says why not. 429 after too many codes in the window',
    },
    removePromoCode: {
      method: 'DELETE',
      path: '/cart/promo-code',
      body: c.noBody(),
      responses: { 200: cartSchema, 401: cartErrorSchema },
      summary: 'Remove the entered promo code',
    },
    chooseDiscount: {
      method: 'PUT',
      path: '/cart/discount-choice',
      body: discountChoiceSchema,
      responses: { 200: cartSchema, 401: cartErrorSchema, 409: discountUnavailableSchema },
      summary:
        'Switch the discount (ADR 0002): an entitlement, the entered code (kept in the cart), or none; 409 when the cart does not offer it',
    },
  },
  favourites: {
    ids: {
      method: 'GET',
      path: '/favourites',
      responses: { 200: favouriteIdsSchema, 401: favouriteErrorSchema },
      summary: 'The slugs of the favourite fragrances and whether the Discovery set is one',
    },
    list: {
      method: 'GET',
      path: '/favourites/list',
      responses: { 200: favouriteListSchema, 401: favouriteErrorSchema },
      summary:
        'The favourites as list cards with today price and availability (hidden ones left out)',
    },
    add: {
      method: 'PUT',
      path: '/favourites/:target',
      pathParams: z.object({ target: z.string().min(1).max(100) }),
      body: c.noBody(),
      responses: { 200: favouriteIdsSchema, 401: favouriteErrorSchema, 404: favouriteErrorSchema },
      summary: 'Keep a fragrance (slug) or the Discovery set (`discovery-set`); idempotent',
    },
    remove: {
      method: 'DELETE',
      path: '/favourites/:target',
      pathParams: z.object({ target: z.string().min(1).max(100) }),
      body: c.noBody(),
      responses: { 200: favouriteIdsSchema, 401: favouriteErrorSchema },
      summary: 'Drop a favourite; idempotent, also for one never kept',
    },
  },
  reviews: {
    forTarget: {
      method: 'GET',
      path: '/reviews/:target',
      pathParams: z.object({ target: z.string().min(1).max(100) }),
      responses: { 200: reviewsBlockSchema, 401: reviewsErrorSchema, 404: reviewsErrorSchema },
      summary:
        'The reviews block of a fragrance (slug), `discovery-set` or `builder-set`: the average and count of the published reviews and the latest few; unpublished ones never appear',
    },
  },
  campaigns: {
    open: {
      method: 'POST',
      path: '/campaigns/open',
      body: openCampaignBodySchema,
      responses: {
        200: openCampaignResultSchema,
        401: campaignOpenErrorSchema,
        404: campaignOpenErrorSchema,
        429: promoAttemptsErrorSchema,
      },
      summary:
        'Log that the signed-in customer opened `l_<code>`, prefill its promo code in the cart, and return the target to route to; 404 for an unknown code (the app lands on Home); a 404 spends one `promo.attemptLimit` attempt of the customer, and past them every open is 429',
    },
  },
  referrals: {
    open: {
      method: 'POST',
      path: '/referrals/open',
      body: openReferralBodySchema,
      responses: { 200: openReferralResultSchema, 401: referralErrorSchema },
      summary:
        "The signed-in customer opened `r_<code>`: links them to the inviter and freezes the gift when they are a friend without orders; any other case answers `linked: false` and the shop opens as usual (a known code's refusal is logged with its reason)",
    },
  },
  checkout: {
    get: {
      method: 'GET',
      path: '/checkout',
      query: checkoutQuerySchema,
      responses: { 200: checkoutSchema, 401: orderErrorSchema, 404: orderErrorSchema },
      summary:
        'The cart (or the one «Купить сейчас» item) quoted with the chosen region tariff, plus what checkout asks (phone, consent, gift limit, saved points); 404 when the item is unknown or not sold',
    },
  },
  orders: {
    create: {
      method: 'POST',
      path: '/orders',
      body: createOrderBodySchema,
      responses: {
        201: orderSchema,
        401: orderErrorSchema,
        403: phoneRequiredSchema,
        409: checkoutConflictSchema,
        422: orderInputErrorSchema,
        503: paymentUnavailableSchema,
      },
      summary:
        'Create the order in one transaction: re-quote, lock and reserve, snapshot (ADR 0001, 0010); 409 with the new checkout when the confirmed total is stale; 503 while no shop card is set',
    },
    list: {
      method: 'GET',
      path: '/orders',
      query: ordersQuerySchema,
      responses: { 200: ordersPageSchema, 401: orderErrorSchema },
      summary: "The customer's orders, newest first, a page at a time (cursor `before`)",
    },
    get: {
      method: 'GET',
      path: '/orders/:number',
      pathParams: z.object({ number: z.coerce.number().int().positive() }),
      responses: { 200: orderSchema, 401: orderErrorSchema, 404: orderErrorSchema },
      summary: "One of the customer's orders by its number, as its snapshot froze it",
    },
    payment: {
      method: 'GET',
      path: '/orders/:number/payment',
      pathParams: z.object({ number: z.coerce.number().int().positive() }),
      responses: { 200: paymentSchema, 401: orderErrorSchema, 404: orderErrorSchema },
      summary:
        'The payment screen: the order, the shop card (null while none is set), the receipts sent and the upload limit. The upload itself is `POST /orders/:number/receipts` (raw bytes, outside the contract)',
    },
    cancel: {
      method: 'POST',
      path: '/orders/:number/cancel',
      pathParams: z.object({ number: z.coerce.number().int().positive() }),
      body: cancelOrderBodySchema,
      responses: {
        200: orderSchema,
        401: orderErrorSchema,
        403: cancelRefusedSchema,
        404: orderErrorSchema,
        409: orderStatusConflictSchema,
      },
      summary:
        'The shopper cancels their own order, only while «Ожидает оплаты» (ADR 0011); the reserve frees at once. 409 with the order when its status is no longer the expected one',
    },
    repeat: {
      method: 'POST',
      path: '/orders/:number/repeat',
      pathParams: z.object({ number: z.coerce.number().int().positive() }),
      body: c.noBody(),
      responses: {
        200: repeatOrderResponseSchema,
        401: orderErrorSchema,
        404: orderErrorSchema,
        409: repeatRefusedSchema,
      },
      summary:
        '«Повторить заказ» (a delivered or cancelled order; 409 otherwise): the order’s lines go into the cart at today’s prices, each capped at what is available after the cart’s own lines; what was skipped or capped comes back per line with the reason',
    },
  },
});

const adminCore = c.router({
  loginWidget: {
    method: 'POST',
    path: '/admin/auth/telegram',
    body: loginWidgetBodySchema,
    responses: { 200: staffSchema, 401: adminErrorSchema, 403: adminErrorSchema },
    summary: 'Telegram Login Widget sign-in; sets the httpOnly staff session cookie (ADR 0017)',
  },
  passwordLogin: {
    method: 'POST',
    path: '/admin/auth/password',
    body: passwordLoginBodySchema,
    responses: {
      200: staffSchema,
      401: adminErrorSchema,
      403: adminErrorSchema,
      429: lockedErrorSchema,
    },
    summary:
      'Sign in with login and password (ADR 0038): one generic 401 for a wrong login or password, 429 with `retryAt` while the login or the address is locked; sets the same cookie as the widget',
  },
  devLogin: {
    method: 'POST',
    path: '/admin/auth/dev',
    body: devLoginBodySchema,
    responses: { 200: staffSchema, 403: adminErrorSchema, 404: adminErrorSchema },
    summary: 'Dev/test only: sign in as an active staff member without the widget',
  },
  logout: {
    method: 'POST',
    path: '/admin/auth/logout',
    body: c.noBody(),
    responses: { 200: z.object({ ok: z.literal(true) }) },
    summary: 'Revoke the current staff session and clear the cookie',
  },
  stopImpersonation: {
    method: 'POST',
    path: '/admin/auth/stop-impersonation',
    body: c.noBody(),
    responses: { 200: staffSchema, 401: adminErrorSchema },
    summary:
      "End «Войти как сотрудник»: the manager's session is revoked and the owner's own session comes back; 401 when the owner's session is gone (sign in again)",
  },
  me: {
    method: 'GET',
    path: '/admin/me',
    responses: { 200: staffSchema, 401: adminErrorSchema },
    summary: 'The signed-in staff member, identified only by the session cookie',
  },
  passwordPolicy: {
    method: 'GET',
    path: '/admin/me/password-policy',
    responses: { 200: passwordPolicySchema, 401: adminErrorSchema },
    summary: 'The shortest password taken (`auth.passwordMinLength`), for the password forms',
  },
  changePassword: {
    method: 'POST',
    path: '/admin/me/password',
    body: changePasswordBodySchema,
    responses: {
      200: staffSchema,
      401: adminErrorSchema,
      409: adminErrorSchema,
      422: passwordErrorSchema,
      429: lockedErrorSchema,
    },
    summary:
      '«Сменить пароль» (and the forced change after a temporary one): ends every other session of the member; this one stays. 409 login_required for a Telegram-only record, 409 conflict when the owner reset it meanwhile',
  },
  telegramLink: {
    method: 'POST',
    path: '/admin/me/telegram-link',
    body: c.noBody(),
    responses: { 201: telegramLinkSchema, 401: adminErrorSchema, 409: adminErrorSchema },
    summary:
      '«Привязать Telegram»: a one-time `t.me/<bot>?start=staff_<token>` link (TTL `auth.telegramLinkTtlSeconds`); 409 already_linked when a Telegram account is bound',
  },
  staff: {
    list: {
      method: 'GET',
      path: '/admin/staff',
      responses: { 200: z.array(staffSchema), 401: adminErrorSchema, 403: adminErrorSchema },
      summary: 'Owner only: every staff member',
    },
    create: {
      method: 'POST',
      path: '/admin/staff',
      body: createStaffBodySchema,
      responses: {
        201: staffSchema,
        401: adminErrorSchema,
        403: adminErrorSchema,
        409: adminErrorSchema,
        422: passwordErrorSchema,
      },
      summary:
        'Owner only: add a manager (or an owner, `role`) with a login and a temporary password (changed at the first sign-in); 409 login_taken, 422 weak_password',
    },
    update: {
      method: 'PATCH',
      path: '/admin/staff/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: updateStaffBodySchema,
      responses: {
        200: staffSchema,
        401: adminErrorSchema,
        403: adminErrorSchema,
        404: adminErrorSchema,
        409: adminErrorSchema,
      },
      summary: 'Owner only: deactivate (revokes sessions) or reactivate a manager',
    },
    setRole: {
      method: 'PATCH',
      path: '/admin/staff/:id/role',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: setStaffRoleBodySchema,
      responses: {
        200: staffSchema,
        401: adminErrorSchema,
        403: adminErrorSchema,
        404: adminErrorSchema,
        409: adminErrorSchema,
      },
      summary:
        "Owner only: change a member's role, effective at once (guards read the role per request); 409 own_role for yourself, last_owner when no other active owner would remain, inactive for promoting a switched-off member",
    },
    remove: {
      method: 'DELETE',
      path: '/admin/staff/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: c.noBody(),
      responses: {
        200: z.object({ ok: z.literal(true) }),
        401: adminErrorSchema,
        403: adminErrorSchema,
        404: adminErrorSchema,
        409: adminErrorSchema,
      },
      summary: 'Owner only: remove a manager',
    },
    resetPassword: {
      method: 'POST',
      path: '/admin/staff/:id/password',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: resetPasswordBodySchema,
      responses: {
        200: staffSchema,
        401: adminErrorSchema,
        403: adminErrorSchema,
        404: adminErrorSchema,
        409: adminErrorSchema,
        422: passwordErrorSchema,
      },
      summary:
        'Owner only: «Сбросить пароль», a new temporary password for a manager (with a login when they have none, else 409 login_required); every session of that manager ends',
    },
    impersonate: {
      method: 'POST',
      path: '/admin/staff/:id/impersonate',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: c.noBody(),
      responses: {
        200: staffSchema,
        401: adminErrorSchema,
        403: adminErrorSchema,
        404: adminErrorSchema,
        409: adminErrorSchema,
      },
      summary:
        "Owner only: «Войти как сотрудник», open an active manager's panel in this browser; the owner's own session is kept aside (second cookie) for the way back; 409 when the manager is inactive or still on a temporary password",
    },
    unlinkTelegram: {
      method: 'DELETE',
      path: '/admin/staff/:id/telegram',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: c.noBody(),
      responses: {
        200: staffSchema,
        401: adminErrorSchema,
        403: adminErrorSchema,
        404: adminErrorSchema,
        409: adminErrorSchema,
      },
      summary:
        "Owner only: unbind a manager's Telegram; 409 telegram_only when it is their only way in (no password)",
    },
  },
  settings: {
    list: {
      method: 'GET',
      path: '/admin/settings',
      responses: { 200: z.array(settingStateSchema), 401: adminErrorSchema, 403: adminErrorSchema },
      summary: 'Owner only: the current value of every registered setting',
    },
    update: {
      method: 'PUT',
      path: '/admin/settings/:key',
      pathParams: z.object({ key: z.string().min(1).max(100) }),
      body: updateSettingBodySchema,
      responses: {
        200: settingStateSchema,
        400: settingErrorSchema,
        401: adminErrorSchema,
        403: adminErrorSchema,
        404: adminErrorSchema,
      },
      summary: 'Owner only: validate against the registry, store, and audit actor, old and new',
    },
  },
  shopCard: {
    get: {
      method: 'GET',
      path: '/admin/shop-card',
      responses: { 200: adminShopCardSchema, 401: adminErrorSchema, 403: adminErrorSchema },
      summary: 'Owner only: the card shoppers transfer to; null while none is set',
    },
    set: {
      method: 'PUT',
      path: '/admin/shop-card',
      body: shopCardBodySchema,
      responses: {
        200: adminShopCardSchema,
        400: shopCardErrorSchema,
        401: adminErrorSchema,
        403: adminErrorSchema,
      },
      summary: 'Owner only: set the card number and holder; audited with the number masked',
    },
    clear: {
      method: 'DELETE',
      path: '/admin/shop-card',
      body: c.noBody(),
      responses: { 200: adminShopCardSchema, 401: adminErrorSchema, 403: adminErrorSchema },
      summary:
        'Owner only: remove the card, which closes checkout («Оплата временно недоступна»); audited',
    },
  },
  audit: {
    list: {
      method: 'GET',
      path: '/admin/audit',
      query: auditQuerySchema,
      responses: { 200: auditPageSchema, 401: adminErrorSchema, 403: adminErrorSchema },
      summary:
        'Owner only: the audit trail, newest first, filtered by actor, action and Tashkent dates',
    },
    filters: {
      method: 'GET',
      path: '/admin/audit/filters',
      responses: { 200: auditFiltersSchema, 401: adminErrorSchema, 403: adminErrorSchema },
      summary: 'Owner only: the actors and action types the audit filters offer',
    },
  },
  content: {
    banners: {
      list: {
        method: 'GET',
        path: '/admin/content/banners',
        responses: {
          200: z.array(adminBannerSchema),
          401: contentErrorSchema,
          403: contentErrorSchema,
        },
        summary:
          'Owner only: every promo banner, the active ones first in slider order, then the rest newest first',
      },
      create: {
        method: 'POST',
        path: '/admin/content/banners',
        body: bannerInputSchema,
        responses: {
          201: adminBannerSchema,
          401: contentErrorSchema,
          403: contentErrorSchema,
          422: contentErrorSchema,
        },
        summary: 'Owner only: add a promo banner (inactive until activated)',
      },
      update: {
        method: 'PUT',
        path: '/admin/content/banners/:id',
        pathParams: z.object({ id: z.coerce.number().int().positive() }),
        body: bannerInputSchema,
        responses: {
          200: adminBannerSchema,
          401: contentErrorSchema,
          403: contentErrorSchema,
          404: contentErrorSchema,
          422: contentErrorSchema,
        },
        summary: 'Owner only: edit a promo banner',
      },
      setActive: {
        method: 'PUT',
        path: '/admin/content/banners/:id/active',
        pathParams: z.object({ id: z.coerce.number().int().positive() }),
        body: bannerActiveBodySchema,
        responses: {
          200: adminBannerSchema,
          401: contentErrorSchema,
          403: contentErrorSchema,
          404: contentErrorSchema,
          422: contentErrorSchema,
        },
        summary:
          'Owner only: switch a banner on (it becomes the last slide; it needs a photo, and at most ACTIVE_BANNERS_MAX are on: 422 `limit`) or off; the others stay as they are',
      },
      move: {
        method: 'PUT',
        path: '/admin/content/banners/:id/move',
        pathParams: z.object({ id: z.coerce.number().int().positive() }),
        body: bannerMoveBodySchema,
        responses: {
          200: z.array(adminBannerSchema),
          401: contentErrorSchema,
          403: contentErrorSchema,
          404: contentErrorSchema,
          422: contentErrorSchema,
        },
        summary:
          'Owner only: move an active banner one slide up or down (an inactive one: 422 `active`; the first up or the last down changes nothing); answers the list',
      },
      remove: {
        method: 'DELETE',
        path: '/admin/content/banners/:id',
        pathParams: z.object({ id: z.coerce.number().int().positive() }),
        body: c.noBody(),
        responses: {
          200: z.object({ ok: z.literal(true) }),
          401: contentErrorSchema,
          403: contentErrorSchema,
          404: contentErrorSchema,
        },
        summary: 'Owner only: delete a promo banner',
      },
    },
    slogan: {
      get: {
        method: 'GET',
        path: '/admin/content/slogan',
        responses: {
          200: sloganResponseSchema,
          401: contentErrorSchema,
          403: contentErrorSchema,
        },
        summary: 'Owner only: the saved Home slogan',
      },
      set: {
        method: 'PUT',
        path: '/admin/content/slogan',
        body: sloganInputSchema,
        responses: {
          200: sloganSchema,
          401: contentErrorSchema,
          403: contentErrorSchema,
          422: contentErrorSchema,
        },
        summary: 'Owner only: save the Home slogan, RU and UZ',
      },
    },
    disclaimer: {
      get: {
        method: 'GET',
        path: '/admin/content/disclaimer',
        responses: {
          200: disclaimerSchema,
          401: contentErrorSchema,
          403: contentErrorSchema,
        },
        summary: 'Owner only: the line under every product card',
      },
      set: {
        method: 'PUT',
        path: '/admin/content/disclaimer',
        body: disclaimerInputSchema,
        responses: {
          200: disclaimerSchema,
          401: contentErrorSchema,
          403: contentErrorSchema,
          422: contentErrorSchema,
        },
        summary: 'Owner only: save the line under every product card, RU and UZ',
      },
    },
    pages: {
      list: {
        method: 'GET',
        path: '/admin/content/pages',
        responses: {
          200: z.array(adminInfoPageSchema),
          401: contentErrorSchema,
          403: contentErrorSchema,
        },
        summary: 'Owner only: the info pages with their bodies and draft flags',
      },
      update: {
        method: 'PUT',
        path: '/admin/content/pages/:slug',
        pathParams: infoPageSlugParamsSchema,
        body: infoPageInputSchema,
        responses: {
          200: adminInfoPageSchema,
          401: contentErrorSchema,
          403: contentErrorSchema,
          404: contentErrorSchema,
          422: contentErrorSchema,
        },
        summary: 'Owner only: edit an info page and its draft / approved flag',
      },
    },
  },
  catalog: {
    fragrances: {
      list: {
        method: 'GET',
        path: '/admin/catalog/fragrances',
        query: fragranceListQuerySchema,
        responses: {
          200: z.array(adminFragranceListItemSchema),
          401: catalogAdminErrorSchema,
          403: catalogAdminErrorSchema,
        },
        summary: 'Owner only: fragrances with search and filters, hidden ones included',
      },
      get: {
        method: 'GET',
        path: '/admin/catalog/fragrances/:id',
        pathParams: z.object({ id: z.coerce.number().int().positive() }),
        responses: {
          200: fragranceAdminSchema,
          401: catalogAdminErrorSchema,
          403: catalogAdminErrorSchema,
          404: catalogAdminErrorSchema,
        },
        summary: 'Owner only: every field of one fragrance',
      },
      costs: {
        method: 'GET',
        path: '/admin/catalog/fragrances/:id/costs',
        pathParams: z.object({ id: z.coerce.number().int().positive() }),
        responses: {
          200: fragranceCostsSchema,
          401: catalogAdminErrorSchema,
          403: catalogAdminErrorSchema,
          404: catalogAdminErrorSchema,
        },
        summary:
          'Owner only: the unit cost of each volume with its breakdown, price and margin, from the saved oil price and the cost settings (ADR 0040)',
      },
      create: {
        method: 'POST',
        path: '/admin/catalog/fragrances',
        body: fragranceInputSchema,
        responses: {
          201: fragranceAdminSchema,
          401: catalogAdminErrorSchema,
          403: catalogAdminErrorSchema,
          409: catalogAdminErrorSchema,
          422: catalogAdminErrorSchema,
        },
        summary: 'Owner only: create a fragrance with its notes, similar fragrances and volumes',
      },
      update: {
        method: 'PUT',
        path: '/admin/catalog/fragrances/:id',
        pathParams: z.object({ id: z.coerce.number().int().positive() }),
        body: fragranceInputSchema,
        responses: {
          200: fragranceAdminSchema,
          401: catalogAdminErrorSchema,
          403: catalogAdminErrorSchema,
          404: catalogAdminErrorSchema,
          409: catalogAdminErrorSchema,
          422: catalogAdminErrorSchema,
        },
        summary: 'Owner only: replace every editable field of a fragrance (volumes are upserted)',
      },
      setHidden: {
        method: 'PATCH',
        path: '/admin/catalog/fragrances/:id/hidden',
        pathParams: z.object({ id: z.coerce.number().int().positive() }),
        body: hiddenBodySchema,
        responses: {
          200: fragranceAdminSchema,
          401: catalogAdminErrorSchema,
          403: catalogAdminErrorSchema,
          404: catalogAdminErrorSchema,
        },
        summary: 'Owner only: hide or unhide a fragrance in the Mini App',
      },
    },
    families: {
      list: {
        method: 'GET',
        path: '/admin/catalog/families',
        responses: {
          200: z.array(dictionaryItemSchema),
          401: catalogAdminErrorSchema,
          403: catalogAdminErrorSchema,
        },
        summary: 'Owner only: the families dictionary with usage counts',
      },
      create: {
        method: 'POST',
        path: '/admin/catalog/families',
        body: dictionaryInputSchema,
        responses: {
          201: dictionaryItemSchema,
          401: catalogAdminErrorSchema,
          403: catalogAdminErrorSchema,
          409: catalogAdminErrorSchema,
        },
        summary: 'Owner only: add a dictionary entry',
      },
      update: {
        method: 'PUT',
        path: '/admin/catalog/families/:id',
        pathParams: z.object({ id: z.coerce.number().int().positive() }),
        body: dictionaryInputSchema,
        responses: {
          200: dictionaryItemSchema,
          401: catalogAdminErrorSchema,
          403: catalogAdminErrorSchema,
          404: catalogAdminErrorSchema,
          409: catalogAdminErrorSchema,
        },
        summary: 'Owner only: edit a dictionary entry',
      },
    },
    notes: {
      list: {
        method: 'GET',
        path: '/admin/catalog/notes',
        responses: {
          200: z.array(dictionaryItemSchema),
          401: catalogAdminErrorSchema,
          403: catalogAdminErrorSchema,
        },
        summary: 'Owner only: the notes dictionary with usage counts',
      },
      create: {
        method: 'POST',
        path: '/admin/catalog/notes',
        body: noteInputSchema,
        responses: {
          201: dictionaryItemSchema,
          401: catalogAdminErrorSchema,
          403: catalogAdminErrorSchema,
          409: catalogAdminErrorSchema,
        },
        summary: 'Owner only: add a dictionary entry',
      },
      update: {
        method: 'PUT',
        path: '/admin/catalog/notes/:id',
        pathParams: z.object({ id: z.coerce.number().int().positive() }),
        body: noteInputSchema,
        responses: {
          200: dictionaryItemSchema,
          401: catalogAdminErrorSchema,
          403: catalogAdminErrorSchema,
          404: catalogAdminErrorSchema,
          409: catalogAdminErrorSchema,
        },
        summary: 'Owner only: edit a dictionary entry',
      },
    },
  },
  stock: {
    list: {
      method: 'GET',
      path: '/admin/stock',
      query: stockQuerySchema,
      responses: {
        200: stockListSchema,
        401: adminStockErrorSchema,
        403: adminStockErrorSchema,
      },
      summary:
        "Owner and manager: each fragrance's ready concentrate, reserve, free ml, bottles per volume and oil; the Discovery sets' boxes; values for the owner",
    },
  },
  customers: {
    list: {
      method: 'GET',
      path: '/admin/customers',
      query: customersQuerySchema,
      responses: {
        200: adminCustomersPageSchema,
        401: adminCustomersErrorSchema,
        403: adminCustomersErrorSchema,
      },
      summary:
        'Owner and manager: customers with orders count and total spent (Fulfilled orders only), searched, sorted, paged',
    },
    get: {
      method: 'GET',
      path: '/admin/customers/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      responses: {
        200: adminCustomerDetailSchema,
        401: adminCustomersErrorSchema,
        403: adminCustomersErrorSchema,
        404: adminCustomersErrorSchema,
      },
      summary:
        'Owner and manager: one customer with all their orders, newest first, and the card (club, referral); `card.finance` (purchases, profit) is the owner’s only, null for a manager',
    },
    setBirthDate: {
      method: 'PUT',
      path: '/admin/customers/:id/birth-date',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: adminSetBirthDateBodySchema,
      responses: {
        200: adminCustomerDetailSchema,
        401: adminCustomersErrorSchema,
        403: adminCustomersErrorSchema,
        404: adminCustomersErrorSchema,
        422: adminCustomersErrorSchema,
      },
      summary:
        'Owner only: correct the date of birth (the customer enters it once); needs the account phone; audited as the fact',
    },
  },
  shownCount: {
    set: {
      method: 'PATCH',
      path: '/admin/fragrances/:id/shown-count',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: shownCountBodySchema,
      responses: {
        200: fragranceAdminSchema,
        401: catalogAdminErrorSchema,
        403: catalogAdminErrorSchema,
        404: catalogAdminErrorSchema,
        422: catalogAdminErrorSchema,
      },
      summary:
        'Owner and manager (#83): the number of bottles the shop shows customers («В наличии: N шт.»), 1 up to `stock.shownMax`; null = the default (audited)',
    },
  },
});

/** Staff routes for the Discovery sets (the builder shares the main one's price). */
const adminSets = c.router({
  sets: {
    list: {
      method: 'GET',
      path: '/admin/sets',
      responses: { 200: z.array(adminDiscoverySetSchema), 401: adminSetsErrorSchema },
      summary: 'Staff: every Discovery set, hidden ones too, in the owner order (ADR 0044)',
    },
    create: {
      method: 'POST',
      path: '/admin/sets',
      body: newDiscoverySetSchema,
      responses: {
        201: adminDiscoverySetSchema,
        401: adminSetsErrorSchema,
        403: adminSetsErrorSchema,
        422: adminSetsErrorSchema,
      },
      summary:
        'Owner only: a new Discovery set (ADR 0044) with its name, vial ml, price and five fragrances; no boxes yet (audited)',
    },
    get: {
      method: 'GET',
      path: '/admin/sets/discovery',
      query: discoveryQuerySchema,
      responses: {
        200: adminDiscoverySetSchema,
        401: adminSetsErrorSchema,
        404: adminSetsErrorSchema,
      },
      summary: 'Staff: a Discovery set (`key`) with its own on hand, reserve and available',
    },
    update: {
      method: 'PUT',
      path: '/admin/sets/discovery',
      query: discoveryQuerySchema,
      body: discoverySetInputSchema,
      responses: {
        200: adminDiscoverySetSchema,
        401: adminSetsErrorSchema,
        403: adminSetsErrorSchema,
        404: adminSetsErrorSchema,
        422: adminSetsErrorSchema,
      },
      summary:
        "Owner only: a Discovery set's name, price (the main one's is the builder's too), whether it is on sale, and its five fragrances, in order (audited). Any set can be hidden, the main one (key `discovery`) too",
    },
    setOnHand: {
      method: 'PATCH',
      path: '/admin/sets/discovery/on-hand',
      query: discoveryQuerySchema,
      body: onHandBodySchema,
      responses: {
        200: adminDiscoverySetSchema,
        401: adminSetsErrorSchema,
        404: adminSetsErrorSchema,
        409: adminSetsErrorSchema,
      },
      summary: 'Owner and manager: boxes in the warehouse (audited); `expected` as for a volume',
    },
  },
});

/** Staff routes for BTS points and delivery tariffs. */
const adminDelivery = c.router({
  regions: {
    list: {
      method: 'GET',
      path: '/admin/regions',
      responses: { 200: z.array(adminRegionSchema), 401: adminDeliveryErrorSchema },
      summary: 'Staff: regions with tariff and point counts',
    },
    setTariff: {
      method: 'PATCH',
      path: '/admin/regions/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: setTariffBodySchema,
      responses: {
        200: adminRegionSchema,
        401: adminDeliveryErrorSchema,
        403: adminDeliveryErrorSchema,
        404: adminDeliveryErrorSchema,
      },
      summary: 'Owner only: change a region delivery tariff (audited)',
    },
  },
  btsPoints: {
    list: {
      method: 'GET',
      path: '/admin/bts-points',
      query: adminPointsQuerySchema,
      responses: { 200: adminPointsPageSchema, 401: adminDeliveryErrorSchema },
      summary: 'Staff: BTS points with region, status and text filters, 50 per page',
    },
    create: {
      method: 'POST',
      path: '/admin/bts-points',
      body: createBtsPointBodySchema,
      responses: {
        201: adminBtsPointSchema,
        401: adminDeliveryErrorSchema,
        409: adminDeliveryErrorSchema,
        422: adminDeliveryErrorSchema,
      },
      summary: 'Staff: add a BTS point',
    },
    update: {
      method: 'PATCH',
      path: '/admin/bts-points/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: updateBtsPointBodySchema,
      responses: {
        200: adminBtsPointSchema,
        401: adminDeliveryErrorSchema,
        404: adminDeliveryErrorSchema,
        422: adminDeliveryErrorSchema,
      },
      summary: 'Staff: edit a BTS point or hide/show it (active); there is no delete',
    },
  },
});

/** Staff-facing routes (admin panel). Not part of the Mini App's client table (`./client`). */
const adminBroadcasts = c.router({
  broadcasts: {
    list: {
      method: 'GET',
      path: '/admin/broadcasts',
      responses: {
        200: z.array(broadcastSchema),
        401: broadcastErrorSchema,
        403: broadcastErrorSchema,
      },
      summary: 'Past broadcasts, newest first, with live counts (owner only)',
    },
    audience: {
      method: 'GET',
      path: '/admin/broadcasts/audience',
      query: audienceQuerySchema,
      responses: {
        200: audienceCountSchema,
        401: broadcastErrorSchema,
        403: broadcastErrorSchema,
      },
      summary: 'Live recipient count for an audience, split by language (owner only)',
    },
    fragrance: {
      method: 'GET',
      path: '/admin/broadcasts/fragrance',
      query: fragranceTargetQuerySchema,
      responses: {
        200: fragranceTargetSchema,
        401: broadcastErrorSchema,
        403: broadcastErrorSchema,
        404: broadcastErrorSchema,
      },
      summary:
        "A `p_<slug>` button target's fragrance name as the owner types the slug (owner only)",
    },
    get: {
      method: 'GET',
      path: '/admin/broadcasts/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      responses: {
        200: broadcastSchema,
        401: broadcastErrorSchema,
        403: broadcastErrorSchema,
        404: broadcastErrorSchema,
      },
      summary: 'One broadcast with its counts; the page polls it while it sends (owner only)',
    },
    create: {
      method: 'POST',
      path: '/admin/broadcasts',
      body: broadcastBodySchema,
      responses: {
        201: broadcastSchema,
        401: broadcastErrorSchema,
        403: broadcastErrorSchema,
        422: broadcastErrorSchema,
      },
      summary: 'Send a broadcast: one durable row, one queued job per customer (owner only)',
    },
    test: {
      method: 'POST',
      path: '/admin/broadcasts/test',
      body: broadcastBodySchema,
      responses: {
        200: testSendResultSchema,
        401: broadcastErrorSchema,
        403: broadcastErrorSchema,
        409: broadcastErrorSchema,
        422: broadcastErrorSchema,
        502: broadcastErrorSchema,
      },
      summary:
        "«Отправить себе»: both language versions to the owner's own Telegram id; 409 test_unlinked while none is linked",
    },
  },
});

/** Promo codes (ticket #29): owner only, every change audited. */
const adminPromo = c.router({
  promoCodes: {
    list: {
      method: 'GET',
      path: '/admin/promo-codes',
      responses: {
        200: z.array(adminPromoCodeSchema),
        401: promoErrorSchema,
        403: promoErrorSchema,
      },
      summary:
        'Owner only: every promo code with its uses (non-voided) and state, newest first (no stats: the dropdowns read this)',
    },
    stats: {
      method: 'GET',
      path: '/admin/promo-codes/stats',
      responses: {
        200: z.array(promoCodeStatsSchema),
        401: promoErrorSchema,
        403: promoErrorSchema,
      },
      summary:
        'Owner only: per code, Fulfilled orders and net sales over its whole life (marketing report rules), one aggregate',
    },
    get: {
      method: 'GET',
      path: '/admin/promo-codes/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      responses: {
        200: adminPromoCodeSchema,
        401: promoErrorSchema,
        403: promoErrorSchema,
        404: promoErrorSchema,
      },
      summary: 'Owner only: one promo code',
    },
    create: {
      method: 'POST',
      path: '/admin/promo-codes',
      body: promoCodeInputSchema,
      responses: {
        201: adminPromoCodeSchema,
        401: promoErrorSchema,
        403: promoErrorSchema,
        409: promoErrorSchema,
        422: promoErrorSchema,
      },
      summary: 'Owner only: add a promo code; 409 code_taken when the code exists in any case',
    },
    update: {
      method: 'PUT',
      path: '/admin/promo-codes/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: promoCodeInputSchema,
      responses: {
        200: adminPromoCodeSchema,
        401: promoErrorSchema,
        403: promoErrorSchema,
        404: promoErrorSchema,
        409: promoErrorSchema,
        422: promoErrorSchema,
      },
      summary: 'Owner only: edit a promo code (orders already placed keep their snapshot)',
    },
    remove: {
      method: 'DELETE',
      path: '/admin/promo-codes/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: c.noBody(),
      responses: {
        200: z.object({ ok: z.literal(true) }),
        401: promoErrorSchema,
        403: promoErrorSchema,
        404: promoErrorSchema,
        409: promoErrorSchema,
      },
      summary: 'Owner only: delete a code no order ever took; 409 in_use otherwise (switch it off)',
    },
  },
});

const orderNumber = z.object({ number: z.coerce.number().int().positive() });
/** What every staff move on an order answers (#33): the order page now, or why not. */
const orderMoveResponses = {
  200: adminOrderSchema,
  401: adminOrderErrorSchema,
  403: adminOrderErrorSchema,
  404: adminOrderErrorSchema,
  409: adminOrderConflictSchema,
  422: adminOrderRefusalSchema,
} as const;

/**
 * The orders panel (#33): owner and manager. Every move goes through `transition()` (ADR 0011)
 * with the staff member as the actor, and answers 409 with the order as it is now when it moved
 * on meanwhile.
 */
const adminOrders = c.router({
  orders: {
    list: {
      method: 'GET',
      path: '/admin/orders',
      query: adminOrdersQuerySchema,
      responses: { 200: adminOrdersPageSchema, 401: adminOrderErrorSchema },
      summary:
        'Staff: orders newest first, filtered by status, payment state, Tashkent dates and the day the payment was first confirmed (`confirmedOn`), searched by number or phone',
    },
    // before `get`: `/admin/orders/board` is not an order number
    board: {
      method: 'GET',
      path: '/admin/orders/board',
      query: adminOrdersBoardQuerySchema,
      responses: { 200: adminOrdersBoardSchema, 401: adminOrderErrorSchema },
      summary:
        'Staff: the orders board (#52): per status the count, the money and the first cards (work columns oldest in status first; delivered, cancelled and returned only the recent days, newest first)',
    },
    get: {
      method: 'GET',
      path: '/admin/orders/:number',
      pathParams: orderNumber,
      responses: { 200: adminOrderSchema, 401: adminOrderErrorSchema, 404: adminOrderErrorSchema },
      summary:
        'Staff: the order page: snapshot, customer, receipts with verdicts, credit, history and audit',
    },
    costs: {
      method: 'GET',
      path: '/admin/orders/:number/costs',
      pathParams: orderNumber,
      responses: {
        200: adminOrderCostsSchema,
        401: adminOrderErrorSchema,
        403: adminOrderErrorSchema,
        404: adminOrderErrorSchema,
      },
      summary:
        "Owner only: the order's cost snapshot (#77), frozen at the payment's confirmation: each line's unit cost, the order costs, profit and margin; null before",
    },
    fulfil: {
      method: 'POST',
      path: '/admin/orders/:number/fulfil',
      pathParams: orderNumber,
      body: fulfilBodySchema,
      responses: orderMoveResponses,
      summary:
        'Staff: one fulfilment step («Принят» → «Собирается» → «Передан в BTS» with the tracking number → «Доставлен»)',
    },
    cancel: {
      method: 'POST',
      path: '/admin/orders/:number/cancel',
      pathParams: orderNumber,
      body: staffCancelBodySchema,
      responses: orderMoveResponses,
      summary:
        'Staff: cancel with a TZ §6 reason; stock, the discount source and the message follow',
    },
    creditOptions: {
      method: 'GET',
      path: '/admin/orders/:number/credit-options',
      pathParams: orderNumber,
      responses: {
        200: creditOptionsSchema,
        401: adminOrderErrorSchema,
        404: adminOrderErrorSchema,
      },
      summary:
        'Staff: the credits to link to the order: its Candidate credits, then other unlinked credits after it',
    },
    confirmPayment: {
      method: 'POST',
      path: '/admin/orders/:number/confirm-payment',
      pathParams: orderNumber,
      body: staffConfirmBodySchema,
      responses: orderMoveResponses,
      summary:
        'Staff: link a credit and confirm the payment through PaymentConfirmation (#32), with the waiting receipt or none; another amount or card needs a reason',
    },
    rejectReceipt: {
      method: 'POST',
      path: '/admin/orders/:number/reject-receipt',
      pathParams: orderNumber,
      body: rejectReceiptBodySchema,
      responses: orderMoveResponses,
      summary:
        'Staff: reject the receipt under check with a reason; the order goes back to «Ожидает оплаты» and the shopper reads why',
    },
    return: {
      method: 'POST',
      path: '/admin/orders/:number/return',
      pathParams: orderNumber,
      body: staffReturnBodySchema,
      responses: orderMoveResponses,
      summary:
        'Staff: the delivered order came back whole («Возвращён») with a reason and a back-to-stock flag per line; on hand, the discount source and the rights it opened follow',
    },
    refund: {
      method: 'POST',
      path: '/admin/orders/:number/refund',
      pathParams: orderNumber,
      body: refundBodySchema,
      responses: orderMoveResponses,
      summary:
        'Staff: record a Refund on a paid order (amount up to what is left, the day it was sent, a reason); the status and discounts stay',
    },
  },
  credits: {
    list: {
      method: 'GET',
      path: '/admin/credits',
      query: adminCreditsQuerySchema,
      responses: { 200: adminCreditsPageSchema, 401: adminOrderErrorSchema },
      summary:
        'Staff: Humo credits newest first; `linked=unlinked` is «Не привязано» (no order holds it, not marked), `linked=not_for_order` the marked ones',
    },
    markNotForOrder: {
      method: 'POST',
      path: '/admin/credits/:id/not-for-order',
      pathParams: creditIdParamsSchema,
      body: creditMarkBodySchema,
      responses: {
        200: adminCreditSchema,
        401: adminOrderErrorSchema,
        404: adminOrderErrorSchema,
        409: creditMarkConflictSchema,
        422: creditMarkInvalidSchema,
      },
      summary:
        'Staff: mark an unlinked credit «Не для заказа» with an optional note: it is then never a Candidate credit and leaves «Поступления без заказа»; audited. A linked credit is 409 credit_taken',
    },
    unmarkNotForOrder: {
      method: 'DELETE',
      path: '/admin/credits/:id/not-for-order',
      pathParams: creditIdParamsSchema,
      body: c.noBody(),
      responses: {
        200: adminCreditSchema,
        401: adminOrderErrorSchema,
        404: adminOrderErrorSchema,
        409: creditMarkConflictSchema,
      },
      summary:
        'Staff: take the «Не для заказа» mark off («Вернуть в поступления»): the credit is offered to payment matching again; audited',
    },
  },
});

/** Reviews (ticket #41): owner and manager; publishing is audited. The Excel export and the photos are files, not in the contract. */
const adminReviews = c.router({
  reviews: {
    list: {
      method: 'GET',
      path: '/admin/reviews',
      query: adminReviewsQuerySchema,
      responses: {
        200: adminReviewsPageSchema,
        401: adminReviewsErrorSchema,
        403: adminReviewsErrorSchema,
      },
      summary:
        'Staff: every review (published or not), newest first, filtered by rating, state and Tashkent days, with the average and the published count; the Excel export is GET /admin/reviews/export with the same filters',
    },
    setPublished: {
      method: 'PUT',
      path: '/admin/reviews/:id/published',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: setReviewPublishedBodySchema,
      responses: {
        200: adminReviewSchema,
        401: adminReviewsErrorSchema,
        403: adminReviewsErrorSchema,
        404: adminReviewsErrorSchema,
        409: adminReviewsErrorSchema,
      },
      summary:
        'Staff: publish a review on the product cards, or hide it again; audited with the staff member. Publishing a review still being written (its step is not done, or a photo is still being fetched) is a 409 not_finished',
    },
    requests: {
      method: 'GET',
      path: '/admin/reviews/requests',
      query: adminReviewRequestsQuerySchema,
      responses: {
        200: adminReviewRequestsPageSchema,
        401: adminReviewsErrorSchema,
        403: adminReviewsErrorSchema,
      },
      summary:
        'Staff (#55): the review requests the bot made, newest first: sent, answered, or «не доставлено» (the customer had blocked the bot); filtered by state and Tashkent days, with the count of each state',
    },
  },
});

/** Referral invitations and refused attempts (ADR 0053): staff read. */
const adminReferrals = c.router({
  referrals: {
    list: {
      method: 'GET',
      path: '/admin/referrals',
      query: adminReferralsQuerySchema,
      responses: {
        200: adminReferralsSchema,
        401: referralErrorSchema,
        403: referralErrorSchema,
      },
      summary:
        "Staff: the invitations (inviter, friend, gift, status, the inviter's reward) and the refused attempts with their reason, newest first",
    },
  },
});

/** «AI-подбор» in the panel (ADR 0066): the history, the share with a purchase and the AI spend. Owner only. */
const adminPicker = c.router({
  adminPicker: {
    get: {
      method: 'GET',
      path: '/admin/picker',
      query: adminPickerQuerySchema,
      responses: {
        200: adminPickerSchema,
        401: pickerErrorSchema,
        403: pickerErrorSchema,
      },
      summary:
        'Owner: AI picker on/off state, the key configured, this month spend against the budget, the share of picks with a purchase and the history, newest first',
    },
  },
});

/** The owner's money (ADR 0057): the Home «Деньги» block. Owner only. */
const adminFinance = c.router({
  finance: {
    money: {
      method: 'GET',
      path: '/admin/finance/money',
      query: moneyQuerySchema,
      responses: {
        200: moneyReportSchema,
        400: financeErrorSchema,
        401: financeErrorSchema,
        403: financeErrorSchema,
      },
      summary:
        'Owner only: turnover, profit, orders, bonuses given and what is owed, for a period and the one before it',
    },
    report: {
      method: 'GET',
      path: '/admin/finance/report',
      query: financeReportQuerySchema,
      responses: {
        200: financeReportSchema,
        400: financeErrorSchema,
        401: financeErrorSchema,
        403: financeErrorSchema,
      },
      summary:
        'Owner only: the «Финансы» report: turnover, profit, costs and bonuses by day over a range (the Excel file is GET /admin/finance/report/export)',
    },
    marketingRanking: {
      method: 'GET',
      path: '/admin/finance/marketing-ranking',
      query: rankingQuerySchema,
      responses: {
        200: rankingReportSchema,
        400: financeErrorSchema,
        401: financeErrorSchema,
        403: financeErrorSchema,
      },
      summary:
        'Owner only: campaigns ranked by payback: spent, new customers, price, 30/90-day profit',
    },
    marketingMonth: {
      method: 'GET',
      path: '/admin/finance/marketing-month',
      responses: {
        200: marketingMonthSchema,
        401: financeErrorSchema,
        403: financeErrorSchema,
      },
      summary:
        'Owner only: the month so far for the Home row: spent, new customers, price of a customer, best and worst campaign',
    },
  },
});

/** The owner's «Праздники» (ADR 0056): holiday campaigns with personal codes. Owner only. */
const adminHolidays = c.router({
  marketing: {
    campaigns: {
      summary: 'Owner only: marketing campaigns with their spend and results',
      method: 'GET',
      path: '/admin/marketing/campaigns',
      responses: { 200: campaignsSchema, 401: marketingErrorSchema, 403: marketingErrorSchema },
    },
    createCampaign: {
      summary: 'Owner only: create a marketing campaign; audited',
      method: 'POST',
      path: '/admin/marketing/campaigns',
      body: campaignBodySchema,
      responses: {
        201: campaignSchema,
        401: marketingErrorSchema,
        403: marketingErrorSchema,
        409: marketingFailureSchema,
      },
    },
    updateCampaign: {
      summary: 'Owner only: edit a marketing campaign; audited',
      method: 'PUT',
      path: '/admin/marketing/campaigns/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: campaignBodySchema,
      responses: {
        200: campaignSchema,
        401: marketingErrorSchema,
        403: marketingErrorSchema,
        404: marketingFailureSchema,
        409: marketingFailureSchema,
      },
    },
    expenses: {
      summary: 'Owner only: marketing expenses and blogger gifts for a date range',
      method: 'GET',
      path: '/admin/marketing/expenses',
      query: expensesQuerySchema,
      responses: { 200: expensesSchema, 401: marketingErrorSchema, 403: marketingErrorSchema },
    },
    createExpense: {
      summary: 'Owner only: record a marketing expense; audited',
      method: 'POST',
      path: '/admin/marketing/expenses',
      body: expenseBodySchema,
      responses: {
        201: expenseSchema,
        401: marketingErrorSchema,
        403: marketingErrorSchema,
        409: marketingFailureSchema,
      },
    },
    deleteExpense: {
      summary: 'Owner only: delete a marketing expense; audited',
      method: 'DELETE',
      path: '/admin/marketing/expenses/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: c.noBody(),
      responses: {
        204: z.undefined(),
        401: marketingErrorSchema,
        403: marketingErrorSchema,
        404: marketingFailureSchema,
        409: marketingFailureSchema,
      },
    },
    gift: {
      summary: 'Owner only: give a blogger a gift from stock, recorded as an expense; audited',
      method: 'POST',
      path: '/admin/marketing/gift',
      body: giftBodySchema,
      responses: {
        201: expenseSchema,
        401: marketingErrorSchema,
        403: marketingErrorSchema,
        404: marketingFailureSchema,
        409: marketingFailureSchema,
      },
    },
  },
  holidays: {
    list: {
      method: 'GET',
      path: '/admin/holidays',
      responses: { 200: holidaysSchema, 401: holidayErrorSchema, 403: holidayErrorSchema },
      summary: 'Owner only: every holiday campaign with its status and what its codes did',
    },
    audience: {
      method: 'GET',
      path: '/admin/holidays/audience',
      query: holidayAudienceQuerySchema,
      responses: { 200: holidayAudienceSchema, 401: holidayErrorSchema, 403: holidayErrorSchema },
      summary:
        'Owner only: how many customers an audience has now and how many the bot may write to',
    },
    create: {
      method: 'POST',
      path: '/admin/holidays',
      body: holidayBodySchema,
      responses: {
        201: holidaySchema,
        400: holidayErrorSchema,
        401: holidayErrorSchema,
        403: holidayErrorSchema,
      },
      summary: 'Owner only: a new campaign, saved as a draft; audited',
    },
    update: {
      method: 'PUT',
      path: '/admin/holidays/:id',
      pathParams: z.object({ id: z.coerce.number().int() }),
      body: holidayBodySchema,
      responses: {
        200: holidaySchema,
        400: holidayErrorSchema,
        401: holidayErrorSchema,
        403: holidayErrorSchema,
        404: holidayErrorSchema,
        409: holidayErrorSchema,
      },
      summary:
        'Owner only: edit a draft (a launched campaign has its codes and cannot change); audited',
    },
    launch: {
      method: 'POST',
      path: '/admin/holidays/:id/launch',
      pathParams: z.object({ id: z.coerce.number().int() }),
      body: c.noBody(),
      responses: {
        200: holidaySchema,
        401: holidayErrorSchema,
        403: holidayErrorSchema,
        404: holidayErrorSchema,
        409: holidayErrorSchema,
      },
      summary:
        'Owner only: give every customer of the audience a personal code and queue the message; once; audited',
    },
    remove: {
      method: 'DELETE',
      path: '/admin/holidays/:id',
      pathParams: z.object({ id: z.coerce.number().int() }),
      body: c.noBody(),
      responses: {
        200: z.object({ ok: z.literal(true) }),
        401: holidayErrorSchema,
        403: holidayErrorSchema,
        404: holidayErrorSchema,
        409: holidayErrorSchema,
      },
      summary:
        'Owner only: delete a draft; a launched campaign stays as the record of its codes; audited',
    },
  },
});

/** The owner's «Уведомления» (ADR 0054): what each scenario sent and its wording. Owner only. */
const adminNotifications = c.router({
  notifications: {
    overview: {
      method: 'GET',
      path: '/admin/notifications',
      responses: {
        200: notificationsOverviewSchema,
        401: notificationErrorSchema,
        403: notificationErrorSchema,
      },
      summary:
        'Owner only: every scenario with its switch, wording and counts (sent, waiting, dropped), the shared limits and how many customers opted out',
    },
    setText: {
      method: 'PUT',
      path: '/admin/notifications/:scenario/text',
      pathParams: z.object({ scenario: z.string().min(1).max(40) }),
      body: notificationTextBodySchema,
      responses: {
        200: notificationsOverviewSchema,
        401: notificationErrorSchema,
        403: notificationErrorSchema,
        404: notificationErrorSchema,
      },
      summary: "Owner only: replace a scenario's wording in both languages; audited",
    },
    resetText: {
      method: 'DELETE',
      path: '/admin/notifications/:scenario/text',
      pathParams: z.object({ scenario: z.string().min(1).max(40) }),
      body: c.noBody(),
      responses: {
        200: notificationsOverviewSchema,
        401: notificationErrorSchema,
        403: notificationErrorSchema,
        404: notificationErrorSchema,
      },
      summary: 'Owner only: back to the default wording of a scenario; audited',
    },
  },
});

/** The owner's «Loyalty»: a customer's points and the Uzum card codes (ADR 0050). Owner only. */
const adminClub = c.router({
  club: {
    customer: {
      method: 'GET',
      path: '/admin/customers/:id/club',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      responses: {
        200: adminCustomerClubSchema,
        401: adminClubErrorSchema,
        403: adminClubErrorSchema,
        404: adminClubErrorSchema,
      },
      summary:
        'Owner only: one customer’s tier, balance, lots and history, as the ledger holds them',
    },
    adjust: {
      method: 'POST',
      path: '/admin/customers/:id/points',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: adminAdjustPointsBodySchema,
      responses: {
        200: adminCustomerClubSchema,
        401: adminClubErrorSchema,
        403: adminClubErrorSchema,
        404: adminClubErrorSchema,
        409: adminClubErrorSchema,
        422: adminClubErrorSchema,
      },
      summary:
        'Owner only: add points (a manual lot) or take them (from the lots ending first, never below zero) with a reason; audited',
    },
    codes: {
      method: 'GET',
      path: '/admin/club/codes',
      responses: {
        200: z.object({ items: z.array(certificateCodeSchema) }),
        401: adminClubErrorSchema,
        403: adminClubErrorSchema,
      },
      summary: 'Owner only: the Uzum card codes with their activations',
    },
    createCode: {
      method: 'POST',
      path: '/admin/club/codes',
      body: certificateCodeBodySchema,
      responses: {
        201: certificateCodeSchema,
        401: adminClubErrorSchema,
        403: adminClubErrorSchema,
        409: adminClubErrorSchema,
        422: adminClubErrorSchema,
      },
      summary: 'Owner only: a new code for a new batch of cards (TZ §2.3); audited',
    },
    updateCode: {
      method: 'PUT',
      path: '/admin/club/codes/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: certificateCodeBodySchema,
      responses: {
        200: certificateCodeSchema,
        401: adminClubErrorSchema,
        403: adminClubErrorSchema,
        404: adminClubErrorSchema,
        409: adminClubErrorSchema,
        422: adminClubErrorSchema,
      },
      summary:
        'Owner only: change a code’s amount, days, limit or switch it off; certificates already given keep their terms; audited',
    },
  },
});

/** Birthday coupons report (#55): owner only, read-only. */
const adminBirthdayCoupons = c.router({
  birthdayCoupons: {
    list: {
      method: 'GET',
      path: '/admin/birthday-coupons',
      query: adminBirthdayCouponsQuerySchema,
      responses: {
        200: adminBirthdayCouponsPageSchema,
        401: adminBirthdayCouponsErrorSchema,
        403: adminBirthdayCouponsErrorSchema,
      },
      summary:
        'Owner only (#55): every birthday coupon, newest first, with delivered / «не доставлено», the order that used it and its expiry; filtered by birthday year, delivery and use',
    },
  },
});

/**
 * Reports (tickets #42, #43): owner only, computed live from order snapshots and Refunds. The Excel
 * exports are files, not in the contract: `GET /admin/reports/sales/export` and
 * `GET /admin/reports/marketing/export` with the same range and `lang`.
 */
const adminReports = c.router({
  reports: {
    sales: {
      method: 'GET',
      path: '/admin/reports/sales',
      query: reportQuerySchema,
      responses: {
        200: salesReportSchema,
        // a day that is not a calendar day (`2026-02-30`)
        400: z.unknown(),
        401: reportErrorSchema,
        403: reportErrorSchema,
        422: reportErrorSchema,
      },
      summary:
        'Owner only: sales by Tashkent day over Fulfilled orders (the day each reached «Доставлен»), Refunds by the day they were sent, the top fragrances, Volumes and sets. Without a range, the last 30 days; 422 invalid_range when `from` is after `to` or the range passes 366 days',
    },
    marketing: {
      method: 'GET',
      path: '/admin/reports/marketing',
      query: marketingReportQuerySchema,
      responses: {
        200: marketingReportSchema,
        400: z.unknown(),
        401: reportErrorSchema,
        403: reportErrorSchema,
        422: reportErrorSchema,
      },
      summary:
        "Owner only: the sales report's orders and Refunds by promo code (opens, conversion through its links), by the order's campaign link Source, by the link that acquired the customer, and the upgrade rights issued and used; filtered by Source and promo code. The same range rules as the sales report",
    },
  },
});

/**
 * The purchase planner (#78): owner only. The Excel export is a file, outside the contract:
 * `GET /admin/purchase-plan/export` with the same query and `lang`.
 */
const adminPurchasePlan = c.router({
  purchasePlan: {
    method: 'GET',
    path: '/admin/purchase-plan',
    query: purchasePlanQuerySchema,
    responses: {
      200: purchasePlanSchema,
      400: z.unknown(),
      401: purchasePlanErrorSchema,
      403: purchasePlanErrorSchema,
    },
    summary:
      "Owner only: the calculator's «Закупка» from the buy.* and cost settings and the catalog's oil prices and prices. Optional `kg` and `by` (`id:kg,…`) are what-if kilograms of oil, not stored",
  },
});

/**
 * The admin Home (ticket #48): owner and manager alike, the owner's answer adding the sales strip
 * and the system line. One call per refresh.
 */
const adminHome = c.router({
  home: {
    method: 'GET',
    path: '/admin/home',
    responses: { 200: adminHomeSchema, 401: adminErrorSchema },
    summary:
      "The work queue (fixed order, counts and oldest ages), the Now item and its facts, the pause and card state; for the owner also money in today, net sales over 7 and 14 days (`salesSummary`) and the system line. Tashkent times, integer so'm",
  },
});

/** Campaign links (ticket #35): owner only, every change audited. The QR is a file: `GET /admin/campaign-links/:id/qr?format=png|svg` (not in the contract). */
const adminCampaigns = c.router({
  campaignLinks: {
    list: {
      method: 'GET',
      path: '/admin/campaign-links',
      responses: {
        200: z.array(adminCampaignLinkSchema),
        401: campaignErrorSchema,
        403: campaignErrorSchema,
      },
      summary:
        'Owner only: every campaign link with unique opens and attributed orders, newest first',
    },
    get: {
      method: 'GET',
      path: '/admin/campaign-links/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      responses: {
        200: adminCampaignLinkSchema,
        401: campaignErrorSchema,
        403: campaignErrorSchema,
        404: campaignErrorSchema,
      },
      summary: 'Owner only: one campaign link',
    },
    create: {
      method: 'POST',
      path: '/admin/campaign-links',
      body: campaignLinkInputSchema,
      responses: {
        201: adminCampaignLinkSchema,
        400: z.unknown(),
        401: campaignErrorSchema,
        403: campaignErrorSchema,
        409: campaignErrorSchema,
        422: campaignErrorSchema,
      },
      summary: 'Owner only: add a link (a code is generated when none is given)',
    },
    update: {
      method: 'PUT',
      path: '/admin/campaign-links/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: campaignLinkInputSchema,
      responses: {
        200: adminCampaignLinkSchema,
        400: z.unknown(),
        401: campaignErrorSchema,
        403: campaignErrorSchema,
        404: campaignErrorSchema,
        409: campaignErrorSchema,
        422: campaignErrorSchema,
      },
      summary: 'Owner only: edit a link; 409 code_locked when the code changes after an open',
    },
    remove: {
      method: 'DELETE',
      path: '/admin/campaign-links/:id',
      pathParams: z.object({ id: z.coerce.number().int().positive() }),
      body: c.noBody(),
      responses: {
        200: z.object({ ok: z.literal(true) }),
        401: campaignErrorSchema,
        403: campaignErrorSchema,
        404: campaignErrorSchema,
        409: campaignErrorSchema,
      },
      summary: 'Owner only: delete a link nobody opened and no order took; 409 in_use otherwise',
    },
  },
});

/**
 * The raw-material warehouse (#76, ADR 0041): a fragrance's oil, its receipts and its bottlings.
 * Receipts carry purchase prices and are the owner's; mixing, counts and set assembly are stock
 * work, the manager's too (ADR 0043).
 */
const warehouseId = z.object({ id: z.coerce.number().int().positive() });
const adminWarehouse = c.router({
  warehouse: {
    get: {
      method: 'GET',
      path: '/admin/warehouse/fragrances/:id',
      pathParams: warehouseId,
      responses: {
        200: warehouseFragranceSchema,
        401: warehouseErrorSchema,
        404: warehouseErrorSchema,
      },
      summary:
        "Owner and manager: a fragrance's ready concentrate, oil, history; oil receipts, invoices and values for the owner only",
    },
    receiveOil: {
      method: 'POST',
      path: '/admin/warehouse/fragrances/:id/oil-receipts',
      pathParams: warehouseId,
      body: oilReceiptInputSchema,
      responses: {
        201: oilReceiptSchema,
        401: warehouseErrorSchema,
        403: warehouseErrorSchema,
        404: warehouseErrorSchema,
        409: warehouseErrorSchema,
      },
      summary: 'Owner only: an oil receipt adds its grams to the oil balance (audited)',
    },
    correctOilReceipt: {
      method: 'PUT',
      path: '/admin/warehouse/oil-receipts/:id',
      pathParams: warehouseId,
      body: oilReceiptCorrectionSchema,
      responses: {
        200: oilReceiptSchema,
        401: warehouseErrorSchema,
        403: warehouseErrorSchema,
        404: warehouseErrorSchema,
        409: warehouseErrorSchema,
      },
      summary:
        'Owner only: correct an oil receipt with a reason; the balance moves by the change in grams, 409 oil_short when used up',
    },
    voidOilReceipt: {
      method: 'POST',
      path: '/admin/warehouse/oil-receipts/:id/void',
      pathParams: warehouseId,
      body: oilReceiptVoidSchema,
      responses: {
        200: oilReceiptSchema,
        401: warehouseErrorSchema,
        403: warehouseErrorSchema,
        404: warehouseErrorSchema,
        409: warehouseErrorSchema,
      },
      summary:
        'Owner only: void an oil receipt with a reason; its grams leave the balance, 409 oil_short when used up',
    },
    draftOilReceipts: {
      method: 'POST',
      path: '/admin/warehouse/oil-receipt-drafts',
      body: oilReceiptDraftsBodySchema,
      responses: {
        201: oilReceiptDraftsResultSchema,
        401: warehouseErrorSchema,
        403: warehouseErrorSchema,
        422: warehouseErrorSchema,
      },
      summary:
        "Owner only: draft oil receipts from the purchase plan, the planned grams at each fragrance's oil price; no oil moves",
    },
    confirmOilReceipt: {
      method: 'POST',
      path: '/admin/warehouse/oil-receipts/:id/confirm',
      pathParams: warehouseId,
      body: oilReceiptInputSchema,
      responses: {
        200: oilReceiptSchema,
        401: warehouseErrorSchema,
        403: warehouseErrorSchema,
        404: warehouseErrorSchema,
        409: warehouseErrorSchema,
      },
      summary:
        'Owner only: a draft oil receipt confirmed as the invoice reads; its grams join the balance (audited)',
    },
    discardOilReceipt: {
      method: 'DELETE',
      path: '/admin/warehouse/oil-receipts/:id',
      pathParams: warehouseId,
      body: c.noBody(),
      responses: {
        200: oilReceiptDiscardedSchema,
        401: warehouseErrorSchema,
        403: warehouseErrorSchema,
        404: warehouseErrorSchema,
        409: warehouseErrorSchema,
      },
      summary:
        'Owner only: discard a draft oil receipt (audited); a confirmed one is voided instead',
    },
    mix: {
      method: 'POST',
      path: '/admin/warehouse/fragrances/:id/mixings',
      pathParams: warehouseId,
      body: mixingBodySchema,
      responses: {
        201: mixingResultSchema,
        401: warehouseErrorSchema,
        404: warehouseErrorSchema,
        409: warehouseErrorSchema,
      },
      summary:
        'Owner and manager: make ready concentrate (ADR 0043); its oil and ethanol by the cost shares, no loss; 409 oil_short or ethanol_short',
    },
    countConcentrate: {
      method: 'PUT',
      path: '/admin/warehouse/fragrances/:id/concentrate',
      pathParams: warehouseId,
      body: concentrateCountBodySchema,
      responses: {
        200: warehouseFragranceSchema,
        401: warehouseErrorSchema,
        404: warehouseErrorSchema,
        409: warehouseErrorSchema,
      },
      summary:
        "Owner and manager: count a fragrance's ready concentrate with a reason (audited); with `expectedMl`, 409 changed when it moved",
    },
    countOil: {
      method: 'PUT',
      path: '/admin/warehouse/fragrances/:id/oil',
      pathParams: warehouseId,
      body: oilCountBodySchema,
      responses: {
        200: warehouseFragranceSchema,
        401: warehouseErrorSchema,
        404: warehouseErrorSchema,
        409: warehouseErrorSchema,
      },
      summary:
        "Owner and manager: count a fragrance's oil in grams with a reason (audited); with `expectedGrams`, 409 changed when it moved",
    },
    assembleSet: {
      method: 'POST',
      path: '/admin/warehouse/sets/:key/assemblies',
      pathParams: z.object({ key: setKeySchema }),
      body: setAssemblyBodySchema,
      responses: {
        201: setAssemblyResultSchema,
        401: warehouseErrorSchema,
        409: warehouseErrorSchema,
        422: warehouseErrorSchema,
      },
      summary:
        "Owner and manager: pack boxes of a Discovery set from its five fragrances' free concentrate and flacons; 409 concentrate_short names the fragrance, 422 while the set is not five",
    },
  },
});

/**
 * Consumables (ADR 0043): flacons, boxes, the ethanol and what staff add. Owner and manager.
 */
const consumableId = z.object({ id: z.coerce.number().int().positive() });
const adminConsumables = c.router({
  consumables: {
    list: {
      method: 'GET',
      path: '/admin/consumables',
      responses: { 200: consumablesListSchema, 401: consumablesErrorSchema },
      summary: 'Owner and manager: every consumable, archived ones last',
    },
    create: {
      method: 'POST',
      path: '/admin/consumables',
      body: consumableInputSchema,
      responses: {
        201: consumableSchema,
        401: consumablesErrorSchema,
        409: consumablesErrorSchema,
      },
      summary: 'Owner and manager: add an item, starting at 0 (audited); 409 link_taken',
    },
    update: {
      method: 'PUT',
      path: '/admin/consumables/:id',
      pathParams: consumableId,
      body: consumableUpdateSchema,
      responses: {
        200: consumableSchema,
        401: consumablesErrorSchema,
        404: consumablesErrorSchema,
        409: consumablesErrorSchema,
      },
      summary: "Owner and manager: an item's names, threshold, archived (audited)",
    },
    receive: {
      method: 'POST',
      path: '/admin/consumables/:id/receipts',
      pathParams: consumableId,
      body: consumableReceiptBodySchema,
      responses: {
        201: consumableSchema,
        401: consumablesErrorSchema,
        404: consumablesErrorSchema,
        409: consumablesErrorSchema,
      },
      summary: 'Owner and manager: units received (audited, a history line)',
    },
    count: {
      method: 'POST',
      path: '/admin/consumables/:id/counts',
      pathParams: consumableId,
      body: consumableCountBodySchema,
      responses: {
        200: consumableSchema,
        401: consumablesErrorSchema,
        404: consumablesErrorSchema,
        409: consumablesErrorSchema,
      },
      summary:
        'Owner and manager: a count with a reason (audited); clears «Пересчитайте»; with `expected`, 409 changed when it moved',
    },
    history: {
      method: 'GET',
      path: '/admin/consumables/:id/history',
      pathParams: consumableId,
      responses: {
        200: consumableHistorySchema,
        401: consumablesErrorSchema,
        404: consumablesErrorSchema,
      },
      summary: "Owner and manager: an item's history, newest first",
    },
  },
});

/**
 * «Рентабельность» (#77): owner only. The table of every fragrance's volumes and the Discovery
 * set, the calculator and the order simulator, from the cost model (ADR 0040) and the shop's own
 * pricing. The Excel is a file: `GET /admin/profitability/export` (not in the contract).
 */
const adminProfitability = c.router({
  profitability: {
    table: {
      method: 'GET',
      path: '/admin/profitability',
      query: profitabilityQuerySchema,
      responses: {
        200: profitabilityTableSchema,
        400: z.unknown(),
        401: profitabilityErrorSchema,
        403: profitabilityErrorSchema,
      },
      summary:
        'Owner only: one sale of each fragrance volume and of the Discovery set on the channel: price, unit cost, order costs, profit, margin and the loss / low-margin flag',
    },
    quote: {
      method: 'POST',
      path: '/admin/profitability/quote',
      body: profitabilityQuoteBodySchema,
      responses: {
        200: profitabilityQuoteSchema,
        400: z.unknown(),
        401: profitabilityErrorSchema,
        403: profitabilityErrorSchema,
        404: profitabilityErrorSchema,
      },
      summary:
        "Owner only: the calculator and the order simulator: the lines priced as the shop prices them, each unit cost part by part, delivery, the order costs and profit; 404 for a fragrance or volume that doesn't exist",
    },
  },
});

/**
 * Uzum sales (#80): owner and manager record what sold on Uzum Market; the bottles leave on hand at
 * once, a void brings them back. Costs and profit are the owner's. The Excel template, dry run and
 * apply are raw xlsx bodies under `/admin/uzum/import/*` (not in the contract).
 */
const uzumSaleId = z.object({ id: z.coerce.number().int().positive() });
/** The owner's «Claude» page (ADR 0045): the connector address, the switch, live connections. */
const adminMcp = c.router({
  mcp: {
    get: {
      method: 'GET',
      path: '/admin/mcp',
      responses: { 200: adminMcpSchema, 401: adminErrorSchema, 403: adminErrorSchema },
      summary: 'Owner only: the Claude connector address, whether it is on, and live connections',
    },
    disconnect: {
      method: 'DELETE',
      path: '/admin/mcp/connections/:id',
      pathParams: mcpConnectionParamsSchema,
      body: c.noBody(),
      responses: {
        200: adminMcpSchema,
        401: adminErrorSchema,
        403: adminErrorSchema,
        404: adminErrorSchema,
      },
      summary: 'Owner only: end one Claude connection (its tokens and sessions); audited',
    },
  },
});

const adminUzum = c.router({
  uzum: {
    list: {
      method: 'GET',
      path: '/admin/uzum/sales',
      query: uzumSalesQuerySchema,
      responses: {
        200: uzumSalesPageSchema,
        400: z.unknown(),
        401: uzumErrorSchema,
        403: uzumErrorSchema,
      },
      summary:
        'Owner and manager: Uzum sales newest first, what the form can sell and the default commission; costs for the owner only',
    },
    record: {
      method: 'POST',
      path: '/admin/uzum/sales',
      body: uzumSaleInputSchema,
      responses: {
        201: uzumSaleSchema,
        400: z.unknown(),
        401: uzumErrorSchema,
        403: uzumErrorSchema,
        409: uzumErrorSchema,
        422: uzumErrorSchema,
      },
      summary:
        'Owner and manager: record an Uzum sale; on hand drops at once (audited), 409 stock_short beyond what is available, 409 duplicate_order',
    },
    void: {
      method: 'POST',
      path: '/admin/uzum/sales/:id/void',
      pathParams: uzumSaleId,
      body: uzumSaleVoidSchema,
      responses: {
        200: uzumSaleSchema,
        400: z.unknown(),
        401: uzumErrorSchema,
        403: uzumErrorSchema,
        404: uzumErrorSchema,
        409: uzumErrorSchema,
      },
      summary:
        'Owner and manager: void an Uzum sale with a reason; its bottles come back (audited)',
    },
  },
});

export const adminContract = c.router({
  ...adminCore,
  ...adminOrders,
  ...adminDelivery,
  ...adminSets,
  ...adminBroadcasts,
  ...adminPromo,
  ...adminCampaigns,
  ...adminReviews,
  ...adminBirthdayCoupons,
  ...adminClub,
  ...adminReferrals,
  ...adminPicker,
  ...adminNotifications,
  ...adminHolidays,
  ...adminFinance,
  ...adminReports,
  ...adminPurchasePlan,
  ...adminHome,
  ...adminProfitability,
  ...adminWarehouse,
  ...adminConsumables,
  ...adminUzum,
  ...adminMcp,
});

/** Userbot only (ADR 0031): internal network, `x-internal-secret` header; never the Mini App or admin. */
export const internalContract = c.router({
  humoMessage: {
    method: 'POST',
    path: '/internal/humo/messages',
    body: humoMessageBodySchema,
    responses: {
      200: humoMessageResultSchema,
      401: internalErrorSchema,
      403: internalErrorSchema,
    },
    summary: 'Record one Humo bot message: a ➕ becomes a credit; idempotent on messageId',
  },
  humoLastMessageId: {
    method: 'GET',
    path: '/internal/humo/last-message-id',
    responses: {
      200: humoLastMessageIdSchema,
      401: internalErrorSchema,
      403: internalErrorSchema,
    },
    summary: 'Where the userbot resumes reading the Humo chat after a restart',
  },
  userbotHeartbeat: {
    method: 'POST',
    path: '/internal/userbot/heartbeat',
    body: z.object({}),
    responses: {
      200: z.object({ ok: z.literal(true) }),
      401: internalErrorSchema,
      403: internalErrorSchema,
    },
    summary: 'The userbot is alive (every minute); feeds the Humo-silence guard (ADR 0012)',
  },
  backupReport: {
    method: 'POST',
    path: '/internal/backup/report',
    body: backupReportBodySchema,
    responses: {
      200: z.object({ ok: z.literal(true) }),
      401: internalErrorSchema,
      403: internalErrorSchema,
    },
    summary:
      'The backup script finished a run (ADR 0036); the API alerts when none comes for too long',
  },
  userbotForwardTarget: {
    method: 'GET',
    path: '/internal/userbot/forward-target',
    responses: {
      200: userbotForwardTargetSchema,
      401: internalErrorSchema,
      403: internalErrorSchema,
    },
    summary:
      'Where the userbot forwards ➕ notifications: the orders group and its «Поступления» topic',
  },
});

/** Every router under one client, for tests that drive the whole API. */
export const apiContract = c.router({
  ...contract,
  admin: adminContract,
  internal: internalContract,
});
