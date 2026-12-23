import { z } from 'zod';
import type { Bilingual } from './catalog';
import { telegramUsernameSchema } from './telegram-username';
import { thresholdBaseSchema, type UpgradeRightSource } from './quote';
import { PAYMENT_LINK_REASON_MAX } from './order-transition-payloads';
import { RECEIPT_UPLOAD_MAX_MB } from './receipt-upload';
import { RECEIPT_REJECT_NOTE_HARD_MAX } from './receipt-review';
import { CREDIT_MARK_NOTE_MAX } from './admin-orders';
import { MAX_PRICE } from './constants';

/** The longest `receipts.botChoiceSeconds` may be: a day. The sweep that deletes pending files keeps them longer. */
export const BOT_CHOICE_MAX_SECONDS = 86_400;

/** Page sections of the settings screen, in display order. Their labels live in the admin messages. */
export const SETTING_AREAS = [
  'shop',
  'pricing',
  'costLiquid',
  'costPackaging',
  'costOrder',
  'purchase',
  'search',
  'auth',
  'ai',
  'messaging',
  'worker',
  'system',
] as const;
export type SettingArea = (typeof SETTING_AREAS)[number];

/** What a number means; the label is in the admin messages (`settings.units`). */
export const SETTING_UNITS = [
  'none',
  'seconds',
  'hours',
  'days',
  'ms',
  'sum',
  'ml',
  'g',
  'mb',
  'count',
  'ratio',
  'perSecond',
] as const;
export type SettingUnit = (typeof SETTING_UNITS)[number];

/**
 * What the settings page needs besides the schema: where it goes, what to call it, what it
 * measures. Object settings label their parts by dotted path (`upgradeRight.set`); enum values
 * get readable names through `optionLabels`. Anything left out falls back to the raw key.
 */
export interface SettingMeta {
  area: SettingArea;
  label: Bilingual;
  hint?: Bilingual;
  unit?: SettingUnit;
  fields?: Record<string, Bilingual>;
  optionLabels?: Record<string, Bilingual>;
  /** Leave the «Допустимо: …» line out where the hint already says what fits (a group id). */
  hideBounds?: boolean;
  /**
   * The value is a fragrance id, edited as a select of the catalog by name; 0 is the first option
   * (its own label, `settings.fragrancePicker`). A gone or hidden fragrance shows a warning.
   */
  picker?: 'fragrance';
}

export interface SettingDefinition extends SettingMeta {
  schema: z.ZodTypeAny;
  default: unknown;
}

/** A cost-model amount in whole so'm (ADR 0040). */
function costSom<A extends SettingArea>(
  area: A,
  def: number,
  meta: { label: Bilingual; hint?: Bilingual; min?: number },
) {
  return {
    schema: z
      .number()
      .int()
      .min(meta.min ?? 0)
      .max(MAX_PRICE),
    default: def,
    area,
    unit: 'sum' as const,
    label: meta.label,
    ...(meta.hint ? { hint: meta.hint } : {}),
  };
}

/** A cost-model percent; fractions are fine (Uzum takes 20.5 %). */
function costPercent<A extends SettingArea>(
  area: A,
  def: number,
  meta: { label: Bilingual; hint?: Bilingual; max?: number },
) {
  return {
    schema: z
      .number()
      .min(0)
      .max(meta.max ?? 100),
    default: def,
    area,
    unit: 'none' as const,
    label: meta.label,
    ...(meta.hint ? { hint: meta.hint } : {}),
  };
}

/**
 * Every rule value is a setting (CLAUDE.md invariant). Add a key here with its zod schema,
 * default and metadata; services read it through SettingsService, and the owner edits it on the
 * admin Settings page, which is generated from this registry (no UI work per setting). Changes go
 * through SettingsService.set, which writes the audit entry.
 */
export const settingDefinitions = {
  // ---- Shop
  /** Target of every «Написать менеджеру» in the Mini App (CLAUDE.md: Orders group manager account). */
  'shop.managerUsername': {
    schema: telegramUsernameSchema,
    default: '@lummi_manager',
    area: 'shop',
    label: { ru: 'Аккаунт менеджера в Telegram', uz: 'Menejerning Telegram akkaunti' },
    hint: {
      ru: 'Куда ведёт кнопка «Написать менеджеру» в приложении. С @, например @lummi_manager.',
      uz: 'Ilovadagi «Menejerga yozish» tugmasi shu akkauntga olib boradi. @ bilan, masalan @lummi_manager.',
    },
  },
  // Catalog lists (spec Changes 2026-11-10, #15)
  /** «Популярное» ranks by paid orders over this many days (owner-pinned hits stay first). */
  'catalog.topSalesWindowDays': {
    schema: z.number().int().min(1).max(365),
    default: 30,
    area: 'shop',
    unit: 'none',
    label: { ru: 'Окно «Популярного», дней', uz: '«Mashhur» oynasi, kunlar' },
    hint: {
      ru: 'Сколько последних дней считаются оплаченные заказы для топа продаж.',
      uz: 'Sotuvlar reytingi uchun soʻnggi necha kunlik toʻlangan buyurtmalar hisoblanadi.',
    },
  },
  /** The most fragrances «Похожие ароматы» shows on a card. */
  'catalog.similarCount': {
    schema: z.number().int().min(1).max(12),
    default: 6,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Похожих ароматов на карточке', uz: 'Kartadagi oʻxshash iforlar soni' },
    hint: {
      ru: 'Сначала подобранные вручную, затем из того же семейства и типа, только в наличии.',
      uz: 'Avval qoʻlda tanlanganlar, keyin xuddi shu oila va turdagilar, faqat mavjudlari.',
    },
  },
  /** The real available count next to «В наличии» on the product page (#70): on or off. */
  'catalog.showAvailableCount': {
    schema: z.boolean(),
    default: true,
    area: 'shop',
    label: {
      ru: 'Показывать, сколько можно заказать',
      uz: 'Nechta buyurtma qilish mumkinligini koʻrsatish',
    },
    hint: {
      ru: 'Число на карточке товара под объёмами: «В наличии: 7 шт.» — число владельца (склад), не больше реального остатка. Выключено — просто «В наличии».',
      uz: 'Mahsulot kartasida hajmlar ostida: «Sotuvda bor: 7 dona» — egasi belgilagan son, haqiqiy qoldiqdan koʻp emas. Oʻchiq boʻlsa — oddiy «Sotuvda bor».',
    },
  },
  /** The step-up line under the product page's volume tiles (#57): on or off. */
  'catalog.stepUp.enabled': {
    schema: z.boolean(),
    default: true,
    area: 'shop',
    label: {
      ru: 'Подсказка о большем объёме на карточке',
      uz: 'Kartada kattaroq hajm maslahati',
    },
    hint: {
      ru: 'Под объёмами: «С 30 мл экономия 58 000 сум», когда следующий объём в наличии заметно дешевле за мл, чем выбранный.',
      uz: 'Hajmlar ostida: «30 ml olsangiz, 58 000 soʻm tejaysiz», mavjud keyingi hajm 1 ml hisobida tanlanganidan sezilarli arzon boʻlsa.',
    },
  },
  /** How much the step-up must save, as a percent of the bigger volume at the chosen rate (#57, #60). */
  'catalog.stepUp.minPercent': {
    schema: z.number().int().min(1).max(90),
    default: 10,
    area: 'shop',
    unit: 'none',
    label: {
      ru: 'Подсказка о большем объёме: выгода от, %',
      uz: 'Kattaroq hajm maslahati: foyda kamida, %',
    },
    hint: {
      ru: 'Экономия: больший объём по цене мл выбранного минус его цена. Подсказка есть, только если она не меньше этого процента.',
      uz: 'Tejam: katta hajm tanlangan hajmning 1 ml narxida, minus uning narxi. Maslahat faqat tejam shu foizdan kam boʻlmasa chiqadi.',
    },
  },
  // Excel catalog import (spec Changes 2026-11-07, #26)
  /** The largest `LUMMI_Katalog.xlsx` the import accepts. */
  'catalog.import.maxBytes': {
    schema: z.number().int().min(100_000).max(20_000_000),
    default: 5_000_000,
    area: 'shop',
    unit: 'none',
    label: { ru: 'Импорт каталога: размер файла, байт', uz: 'Katalog importi: fayl hajmi, bayt' },
    hint: {
      ru: 'Файл Excel больше этого размера отклоняется до разбора.',
      uz: 'Shundan katta Excel fayl oʻqilmasdan rad etiladi.',
    },
  },
  /** The most data rows on each sheet of the import file. */
  'catalog.import.maxRows': {
    schema: z.number().int().min(10).max(20_000),
    default: 2_000,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Импорт каталога: строк на листе', uz: 'Katalog importi: varaqdagi qatorlar' },
    hint: {
      ru: 'Лист с большим числом строк отклоняется целиком.',
      uz: 'Qatorlari bundan koʻp varaq butunlay rad etiladi.',
    },
  },
  /**
   * The gift sample (#79, ADR 0042): a customer's first order gets one 5 ml bottle free while this
   * is on and one is in stock. Not a discount: it rides with any. Its fill is `cost.order.giftSampleMl`.
   */
  'giftSample.enabled': {
    schema: z.boolean(),
    default: true,
    area: 'shop',
    label: { ru: 'Пробник 5 мл в первый заказ', uz: 'Birinchi buyurtmaga 5 ml namuna' },
    hint: {
      ru: 'Первый заказ клиента получает бесплатный пробник, пока есть флаконы 5 мл. Это не скидка: он идёт с любой скидкой.',
      uz: 'Mijozning birinchi buyurtmasiga 5 ml flakonlar bor ekan, bepul namuna qoʻshiladi. Bu chegirma emas: istalgan chegirma bilan birga beriladi.',
    },
  },
  /** Which fragrance the sample is: 0 = the one with the most 5 ml bottles available, else a fragrance id (picked by name). */
  'giftSample.fragranceId': {
    schema: z.number().int().min(0),
    default: 0,
    area: 'shop',
    unit: 'none',
    hideBounds: true,
    picker: 'fragrance',
    label: { ru: 'Пробник: аромат', uz: 'Namuna: ifor' },
    hint: {
      ru: 'По умолчанию — аромат, которого больше всего во флаконах 5 мл. Можно выбрать один аромат: когда его 5 мл закончатся, пробника не будет.',
      uz: 'Odatda — 5 ml flakonlari eng koʻp qolgan ifor. Bitta iforni tanlash mumkin: uning 5 ml’i tugasa, namuna berilmaydi.',
    },
  },
  /** The sample's 5 ml stock warns at or under this (the stock page and Home, #79). */
  'giftSample.lowStock': {
    schema: z.number().int().min(0).max(10_000),
    default: 10,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Пробники: мало при остатке', uz: 'Namunalar: qoldiq kam boʻlganda' },
    hint: {
      ru: 'Склад и Главная предупреждают, когда флаконов 5 мл для пробников остаётся столько или меньше. 0 — только когда их не осталось.',
      uz: 'Ombor va Bosh sahifa namunalar uchun 5 ml flakonlar shuncha yoki undan kam qolganda ogohlantiradi. 0 — faqat umuman qolmaganda.',
    },
  },
  // ---- Pricing
  /** Delivery is free once the threshold base reaches this many so'm (TZ §8). */
  'pricing.freeDeliveryThreshold': {
    schema: z.number().int().min(0).max(100_000_000),
    default: 250_000,
    area: 'pricing',
    unit: 'sum',
    label: { ru: 'Порог бесплатной доставки', uz: 'Bepul yetkazib berish chegarasi' },
    hint: {
      ru: 'С этой суммы товаров доставка бесплатна.',
      uz: 'Tovarlar shu summadan boshlab yetkazib berish bepul.',
    },
  },
  /** The delivery fee before the free-delivery threshold when the customer has no delivery city; a region's own tariff wins (spec Changes 2026-11-10). */
  'delivery.defaultTariff': {
    schema: z.number().int().min(0).max(100_000_000),
    default: 25_000,
    area: 'pricing',
    unit: 'sum',
    label: { ru: 'Стоимость доставки по умолчанию', uz: 'Odatiy yetkazib berish narxi' },
    hint: {
      ru: 'Пока клиент не выбрал город. Если у региона свой тариф, действует он.',
      uz: 'Mijoz shaharni tanlamaguncha. Viloyatning oʻz tarifi boʻlsa, oʻsha amal qiladi.',
    },
  },
  /** The delivery term shown to the customer, in hours after the handover to BTS (TZ §8, spec Changes 2026-11-16). */
  'delivery.etaHours': {
    schema: z.number().int().min(1).max(720),
    default: 48,
    area: 'shop',
    unit: 'hours',
    label: {
      ru: 'Срок доставки для клиента, часов',
      uz: 'Mijoz uchun yetkazib berish muddati, soat',
    },
    hint: {
      ru: 'Показываем «до N часов после передачи в BTS» в оформлении заказа и в сообщении «Передан в BTS».',
      uz: 'Buyurtma rasmiylashtirishda va «BTSga topshirildi» xabarida «BTSga topshirilgandan keyin N soatgacha» deb koʻrsatiladi.',
    },
  },
  /** How many recipient + point pairs «Мои пункты BTS» keeps per customer; the least recently used goes first (spec Changes 2026-11-11). */
  'delivery.savedPointsMax': {
    schema: z.number().int().min(1).max(50),
    default: 5,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Сколько пунктов BTS запоминать', uz: 'Nechta BTS punkti eslab qolinadi' },
    hint: {
      ru: 'Пары «получатель + пункт» из заказов покупателя, в «Моих пунктах BTS». Сверх лимита забываем давно не использованные.',
      uz: 'Xaridor buyurtmalaridagi «qabul qiluvchi + punkt» juftliklari, «Mening BTS punktlarim»da. Limitdan oshganda eng uzoq ishlatilmagani unutiladi.',
    },
  },
  /**
   * How long a new order's reserve lives without a receipt (TZ §4: 12 h, ADR 0012); the order
   * stores the instant as `reserve_until`. The metadata (area, label, unit, hint) is in the shape
   * of the admin settings page (#9).
   */
  'orders.reserveTtlSeconds': {
    schema: z
      .number()
      .int()
      .min(15 * 60)
      .max(7 * 86_400),
    default: 12 * 3600,
    area: 'shop',
    unit: 'seconds',
    label: { ru: 'Бронь товаров без чека', uz: 'Chek yuborilmaguncha mahsulotlar bandligi' },
    hint: {
      ru: 'Сколько заказ держит товары, пока не загружен чек. 43 200 секунд = 12 часов.',
      uz: 'Chek yuklanmaguncha buyurtma mahsulotlarni qancha vaqt band qilib turadi. 43 200 soniya = 12 soat.',
    },
  },
  /**
   * The reserve reminder goes this long before `reserve_until`, once, while the order still
   * waits for a receipt (spec Changes 2026-11-07, customer messages; #24).
   */
  'orders.reserveReminderSeconds': {
    schema: z
      .number()
      .int()
      .min(5 * 60)
      .max(7 * 86_400),
    default: 2 * 3600,
    area: 'shop',
    unit: 'seconds',
    label: { ru: 'Напоминание до конца брони', uz: 'Bandlik tugashidan oldin eslatma' },
    hint: {
      ru: 'За сколько до конца брони бот напомнит об оплате, если чек ещё не загружен. 7 200 секунд = 2 часа.',
      uz: 'Chek hali yuklanmagan boʻlsa, bot bandlik tugashidan qancha vaqt oldin toʻlov haqida eslatadi. 7 200 soniya = 2 soat.',
    },
  },
  /**
   * «Доставлен» by itself (TZ Etap 2 §2.10, ADR 0049). Off until the owner turns it on; only the
   * orders handed to BTS after the moment it was turned on are delivered this way (the moment is the
   * setting row's own `updated_at`), so the old parcels never get delivered, rated and paid in
   * points all at once.
   */
  'orders.autoDeliver': {
    schema: z.boolean(),
    default: false,
    area: 'shop',
    unit: 'none',
    label: { ru: 'Автоматически «Доставлен»', uz: 'Avtomatik «Yetkazildi»' },
    hint: {
      ru: 'Выключено по умолчанию. Включите, когда готовы: затронет только заказы, переданные в BTS после включения. Пока нет хода «Доставлен → Передан в BTS», ошибочную доставку исправляют возвратом или возвратом денег.',
      uz: 'Odatda oʻchiq. Tayyor boʻlganda yoqing: faqat yoqilgandan keyin BTS’ga topshirilgan buyurtmalarga taʼsir qiladi. «Yetkazildi» → «BTS’ga topshirildi» harakati hali yoʻq, xato yetkazish qaytarish yoki pulni qaytarish bilan tuzatiladi.',
    },
  },
  /** How long after «Передан в BTS» an order becomes «Доставлен» by itself (TZ Etap 2 §3: 72 h). */
  'orders.autoDeliverHours': {
    schema: z.number().int().min(1).max(720),
    default: 72,
    area: 'shop',
    unit: 'hours',
    label: { ru: 'Через сколько часов «Доставлен»', uz: 'Necha soatdan keyin «Yetkazildi»' },
    hint: {
      ru: 'Часы после «Передан в BTS». По Узбекистану доставка занимает не больше 3 дней, поэтому 72.',
      uz: '«BTS’ga topshirildi» dan keyingi soatlar. Oʻzbekiston boʻylab yetkazish 3 kundan oshmaydi, shuning uchun 72.',
    },
  },
  // ---- LUMMI Club (TZ Etap 2 §2.3, §2.4, §3; ADR 0050)
  /**
   * The Club switch. Off until the owner turns it on; the `updated_at` of its row is the launch
   * moment: welcome points go only to customers registered after it, points accrue only for orders
   * delivered after it (ADR 0050), so nothing fires across the old base.
   */
  'club.enabled': {
    schema: z.boolean(),
    default: false,
    area: 'shop',
    unit: 'none',
    label: { ru: 'Клуб LUMMI включён', uz: 'LUMMI Klubi yoqilgan' },
    hint: {
      ru: 'Выключено по умолчанию. После включения баллы копят только заказы, доставленные после этого момента, а приветственные баллы получают только новые регистрации.',
      uz: 'Odatda oʻchiq. Yoqilgandan keyin ballni faqat shundan keyin yetkazilgan buyurtmalar beradi, xush kelibsiz ballarini esa faqat yangi roʻyxatdan oʻtganlar oladi.',
    },
  },
  /** The three tiers by purchases of the last `club.tierWindowDays` days (TZ §2.4); names are the owner's. */
  'club.tiers': {
    schema: z
      .array(
        z.object({
          key: z.enum(['club', 'gold', 'signature']),
          nameRu: z.string().trim().min(1).max(30),
          nameUz: z.string().trim().min(1).max(30),
          /** Goods after discounts, no delivery, no returns, over the window; so'm. */
          minSpend: z.number().int().min(0).max(1_000_000_000),
          /** Points back from a purchase, percent of the goods. */
          percent: z.number().int().min(1).max(100),
          /** The fixed birthday gift on a 30 / 50 ml bottle, so'm (TZ §2.6). */
          birthdayGift: z.number().int().min(0).max(10_000_000),
        }),
      )
      .length(3)
      .refine(
        (tiers) =>
          tiers[0]!.minSpend === 0 &&
          tiers.every((t, i) => i === 0 || t.minSpend > tiers[i - 1]!.minSpend) &&
          tiers.map((t) => t.key).join() === 'club,gold,signature',
        'the first tier starts at 0, the thresholds grow, the keys stay club, gold, signature (customers hold a tier by its key; the owner renames the tiers through nameRu and nameUz)',
      ),
    default: [
      {
        key: 'club',
        nameRu: 'LUMMI',
        nameUz: 'LUMMI',
        minSpend: 0,
        percent: 5,
        birthdayGift: 30_000,
      },
      {
        key: 'gold',
        nameRu: 'Gold',
        nameUz: 'Gold',
        minSpend: 500_000,
        percent: 7,
        birthdayGift: 50_000,
      },
      {
        key: 'signature',
        nameRu: 'Signature',
        nameUz: 'Signature',
        minSpend: 1_500_000,
        percent: 10,
        birthdayGift: 100_000,
      },
    ],
    area: 'shop',
    unit: 'none',
    fields: {
      key: { ru: 'Ключ (не менять)', uz: 'Kalit (oʻzgartirmang)' },
      nameRu: { ru: 'Название (RU)', uz: 'Nomi (RU)' },
      nameUz: { ru: 'Название (UZ)', uz: 'Nomi (UZ)' },
      minSpend: { ru: 'Покупки за период от, сум', uz: 'Davr uchun xaridlar, soʻm' },
      percent: { ru: 'Баллами с покупки, %', uz: 'Xariddan ball, %' },
      birthdayGift: { ru: 'Подарок ко дню рождения, сум', uz: 'Tugʻilgan kun sovgʻasi, soʻm' },
    },
    label: { ru: 'Уровни клуба', uz: 'Klub darajalari' },
    hint: {
      ru: 'Три уровня: название, порог покупок за период, процент баллов и подарок на день рождения. Названия пока рабочие, заказчик их утвердит.',
      uz: 'Uch daraja: nomi, davr uchun xarid chegarasi, ball foizi va tugʻilgan kun sovgʻasi. Nomlar hozircha vaqtinchalik, mijoz tasdiqlaydi.',
    },
    hideBounds: true,
  },
  'club.tierWindowDays': {
    schema: z.number().int().min(30).max(1095),
    default: 365,
    area: 'shop',
    unit: 'days',
    label: { ru: 'Период для уровня, дней', uz: 'Daraja uchun davr, kun' },
    hint: {
      ru: 'Покупки за сколько последних дней считаются для уровня.',
      uz: 'Daraja uchun soʻnggi necha kunlik xaridlar hisoblanadi.',
    },
  },
  'club.pointsDelayDays': {
    schema: z.number().int().min(0).max(60),
    default: 7,
    area: 'shop',
    unit: 'days',
    label: { ru: 'Баллы приходят через, дней', uz: 'Ballar necha kundan keyin keladi' },
    hint: {
      ru: 'Дней после «Доставлен» (время на возврат). До этого в профиле «скоро придут».',
      uz: '«Yetkazildi» dan keyingi kunlar (qaytarish uchun vaqt). Shu vaqtgacha profilda «tez orada keladi».',
    },
  },
  'club.tierWarnDays': {
    schema: z.number().int().min(1).max(90),
    default: 14,
    area: 'shop',
    unit: 'days',
    label: {
      ru: 'Предупреждение о снижении уровня, дней',
      uz: 'Daraja tushishi ogohlantirishi, kun',
    },
    hint: {
      ru: 'За сколько дней клиента предупреждают, что уровень снизится.',
      uz: 'Daraja tushishidan necha kun oldin mijoz ogohlantiriladi.',
    },
  },
  'club.tierMinHoldDays': {
    schema: z.number().int().min(0).max(365),
    default: 30,
    area: 'shop',
    unit: 'days',
    label: { ru: 'Минимум держать уровень, дней', uz: 'Darajani eng kam saqlash, kun' },
    hint: {
      ru: 'Уровень не снижается раньше, чем через столько дней после получения.',
      uz: 'Daraja olinganidan keyin shuncha kun tushmaydi.',
    },
  },
  'club.endingSoonDays': {
    schema: z.number().int().min(1).max(120),
    default: 30,
    area: 'shop',
    unit: 'days',
    label: { ru: 'Баллы «скоро сгорят», дней', uz: 'Ballar «tez kuyadi», kun' },
    hint: {
      ru: 'За сколько дней до сгорания профиль показывает предупреждение.',
      uz: 'Kuyishdan necha kun oldin profilda ogohlantirish koʻrsatiladi.',
    },
  },
  'club.tierHour': {
    schema: z.number().int().min(0).max(23),
    default: 3,
    area: 'shop',
    unit: 'none',
    label: {
      ru: 'Час пересчёта уровней (Ташкент)',
      uz: 'Darajalarni qayta hisoblash soati (Toshkent)',
    },
    hint: {
      ru: 'Раз в сутки, в первые минуты этого часа.',
      uz: 'Kuniga bir marta, shu soatning dastlabki daqiqalarida.',
    },
  },
  'club.certificateFirstReminderDays': {
    schema: z.number().int().min(1).max(30),
    default: 7,
    area: 'shop',
    unit: 'days',
    label: {
      ru: 'Сертификат: первое напоминание, дней до конца',
      uz: 'Sertifikat: birinchi eslatma, tugashiga necha kun',
    },
    hint: {
      ru: 'За сколько дней до конца бот напоминает о сертификате, если он не использован.',
      uz: 'Sertifikat ishlatilmagan boʻlsa, tugashidan necha kun oldin bot eslatadi.',
    },
  },
  'club.certificateLastReminderDays': {
    schema: z.number().int().min(1).max(30),
    default: 1,
    area: 'shop',
    unit: 'days',
    label: {
      ru: 'Сертификат: последнее напоминание, дней до конца',
      uz: 'Sertifikat: oxirgi eslatma, tugashiga necha kun',
    },
    hint: {
      ru: 'Последнее напоминание о сертификате. Меньше первого.',
      uz: 'Sertifikat haqidagi oxirgi eslatma. Birinchisidan kam boʻlishi kerak.',
    },
  },
  'club.pointsExpiryWarnDays': {
    schema: z.number().int().min(1).max(60),
    default: 14,
    area: 'shop',
    unit: 'days',
    label: {
      ru: 'Баллы: первое предупреждение о сгорании, дней',
      uz: 'Ballar: kuyish haqida birinchi ogohlantirish, kun',
    },
    hint: {
      ru: 'За сколько дней до сгорания бот предупреждает о баллах в первый раз (раз на партию).',
      uz: 'Ballar kuyishidan necha kun oldin bot birinchi marta ogohlantiradi (har partiyaga bir marta).',
    },
  },
  'club.pointsExpiryLastWarnDays': {
    schema: z.number().int().min(1).max(60),
    default: 3,
    area: 'shop',
    unit: 'days',
    label: {
      ru: 'Баллы: второе предупреждение о сгорании, дней',
      uz: 'Ballar: kuyish haqida ikkinchi ogohlantirish, kun',
    },
    hint: {
      ru: 'За сколько дней до сгорания бот напоминает второй раз. Меньше, чем у первого.',
      uz: 'Ballar kuyishidan necha kun oldin bot ikkinchi marta eslatadi. Birinchisidan kam boʻlishi kerak.',
    },
  },
  'club.codeAttemptsPerHour': {
    schema: z.number().int().min(1).max(100),
    default: 10,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Попыток ввода кода в час', uz: 'Soatiga kod kiritish urinishlari' },
    hint: {
      ru: 'Сколько неверных кодов сертификата клиент может отправить боту за час.',
      uz: 'Mijoz soatiga botga nechta notoʻgʻri sertifikat kodi yuborishi mumkin.',
    },
  },
  'club.pointsTtlDays': {
    schema: z.number().int().min(7).max(730),
    default: 120,
    area: 'shop',
    unit: 'days',
    label: { ru: 'Срок жизни баллов, дней', uz: 'Ballarning amal qilish muddati, kun' },
    hint: {
      ru: 'Через сколько дней начисленные баллы сгорают.',
      uz: 'Ballar kelgandan (buyurtmadan emas) necha kun keyin kuyadi.',
    },
  },
  'club.pointsMaxPayPercent': {
    schema: z.number().int().min(1).max(100),
    default: 30,
    area: 'shop',
    unit: 'none',
    label: { ru: 'Максимум оплаты баллами, %', uz: 'Ball bilan toʻlovning maksimumi, %' },
    hint: {
      ru: 'Какую долю суммы товаров можно оплатить баллами.',
      uz: 'Mahsulotlar summasining qancha qismini ball bilan toʻlash mumkin.',
    },
  },
  'club.welcome.points': {
    schema: z.number().int().min(0).max(1000000),
    default: 5000,
    area: 'shop',
    unit: 'sum',
    label: { ru: 'Приветственные баллы', uz: 'Xush kelibsiz ballari' },
    hint: {
      ru: 'Сразу при регистрации, только после запуска клуба.',
      uz: 'Roʻyxatdan oʻtganda darhol, faqat klub ishga tushgandan keyin.',
    },
  },
  'club.welcome.minOrder': {
    schema: z.number().int().min(0).max(10000000),
    default: 150000,
    area: 'shop',
    unit: 'sum',
    label: { ru: 'Приветственные баллы: заказ от', uz: 'Xush kelibsiz ballari: buyurtma' },
    hint: {
      ru: 'Минимальная сумма заказа, на которую действуют приветственные баллы.',
      uz: 'Xush kelibsiz ballari amal qiladigan eng kam buyurtma summasi.',
    },
  },
  'club.welcome.ttlDays': {
    schema: z.number().int().min(1).max(365),
    default: 60,
    area: 'shop',
    unit: 'days',
    label: {
      ru: 'Приветственные баллы сгорают через, дней',
      uz: 'Xush kelibsiz ballari necha kunda kuyadi',
    },
    hint: {
      ru: 'Через сколько дней сгорают приветственные баллы.',
      uz: 'Xush kelibsiz ballari necha kundan keyin kuyadi.',
    },
  },
  'club.review.textPoints': {
    schema: z.number().int().min(0).max(1000000),
    default: 5000,
    area: 'shop',
    unit: 'sum',
    label: { ru: 'Баллы за отзыв (текст или фото)', uz: 'Sharh uchun ball (matn yoki foto)' },
    hint: {
      ru: 'Один раз на заказ, после публикации, независимо от оценки.',
      uz: 'Buyurtmaga bir marta, eʼlon qilingandan keyin, bahodan qatʼiy nazar.',
    },
  },
  'club.review.videoPoints': {
    schema: z.number().int().min(0).max(1000000),
    default: 15000,
    area: 'shop',
    unit: 'sum',
    label: { ru: 'Баллы за отзыв (видео)', uz: 'Sharh uchun ball (video)' },
    hint: {
      ru: 'Один раз на заказ, после публикации.',
      uz: 'Buyurtmaga bir marta, eʼlon qilingandan keyin.',
    },
  },
  'club.certificate.amount': {
    schema: z.number().int().min(0).max(10000000),
    default: 50000,
    area: 'shop',
    unit: 'sum',
    label: { ru: 'Сертификат после набора, сум', uz: 'Toʻplamdan keyingi sertifikat, soʻm' },
    hint: {
      ru: 'Фиксированная сумма на один флакон 30 или 50 мл.',
      uz: 'Bitta 30 yoki 50 ml flakonga belgilangan summa.',
    },
  },
  'club.certificate.validDays': {
    schema: z.number().int().min(1).max(365),
    default: 30,
    area: 'shop',
    unit: 'days',
    label: { ru: 'Сертификат действует, дней', uz: 'Sertifikat amal qiladi, kun' },
    hint: {
      ru: 'Считается с выдачи (мини-апп) или с ввода кода (Uzum).',
      uz: 'Berilgandan (mini-ilova) yoki kod kiritilganidan (Uzum) boshlab hisoblanadi.',
    },
  },
  /** Referral «Подари другу 25 000» (ADR 0053, TZ Etap 2 §2.5). Off until the owner switches it on. */
  'referral.enabled': {
    schema: z.boolean(),
    default: false,
    area: 'shop',
    label: { ru: 'Реферальная программа включена', uz: 'Referal dasturi yoqilgan' },
    hint: {
      ru: 'Пока выключена, ссылки друзей ничего не дают.',
      uz: 'Oʻchiq boʻlsa, doʻstlar havolalari hech narsa bermaydi.',
    },
  },
  'referral.giftAmount': {
    schema: z.number().int().min(1).max(10000000),
    default: 25000,
    area: 'shop',
    unit: 'sum',
    label: { ru: 'Подарок другу, сум', uz: 'Doʻstga sovgʻa, soʻm' },
    hint: {
      ru: 'Скидка на первый заказ друга. Сумма фиксируется при переходе по ссылке.',
      uz: 'Doʻstning birinchi buyurtmasiga chegirma. Summa havoladan oʻtganda qotiriladi.',
    },
  },
  'referral.giftMinOrder': {
    schema: z.number().int().min(0).max(10000000),
    default: 99000,
    area: 'shop',
    unit: 'sum',
    label: { ru: 'Заказ друга от, сум', uz: 'Doʻst buyurtmasi, soʻmdan' },
    hint: {
      ru: 'Подарок работает на заказ от этой суммы товаров.',
      uz: 'Sovgʻa tovarlar shu summadan boshlangan buyurtmada ishlaydi.',
    },
  },
  'referral.giftValidDays': {
    schema: z.number().int().min(1).max(365),
    default: 30,
    area: 'shop',
    unit: 'days',
    label: { ru: 'Подарок действует, дней', uz: 'Sovgʻa amal qiladi, kun' },
    hint: {
      ru: 'Считается с перехода друга по ссылке.',
      uz: 'Doʻst havoladan oʻtgan kundan hisoblanadi.',
    },
  },
  'referral.rewardPoints': {
    schema: z.number().int().min(0).max(10000000),
    default: 25000,
    area: 'shop',
    unit: 'sum',
    label: { ru: 'Баллы пригласившему', uz: 'Taklif qilganga ball' },
    hint: {
      ru: 'Начисляются после доставки заказа друга, с подарком.',
      uz: 'Doʻstning sovgʻali buyurtmasi yetkazilgach beriladi.',
    },
  },
  'referral.rewardDelayDays': {
    schema: z.number().int().min(0).max(60),
    default: 7,
    area: 'shop',
    unit: 'days',
    label: {
      ru: 'Баллы пригласившему через, дней',
      uz: 'Taklif qilganga ball, necha kundan keyin',
    },
    hint: {
      ru: 'Дней после «Доставлен» заказа друга (время на возврат).',
      uz: 'Doʻst buyurtmasi «Доставлен» boʻlgandan keyingi kunlar (qaytarish uchun vaqt).',
    },
  },
  'referral.monthlyLimit': {
    schema: z.number().int().min(1).max(1000),
    default: 10,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Бонусов за приглашения в месяц', uz: 'Oyiga taklif bonuslari' },
    hint: {
      ru: 'Больше этого за календарный месяц пригласивший не получит; попытка видна в списке.',
      uz: 'Kalendar oyida bundan koʻp olmaydi; urinish roʻyxatda koʻrinadi.',
    },
  },
  /**
   * The owner's daily summary in the bot (TZ Etap 2 §2.12 Г, ADR 0058): turnover, profit, orders,
   * bonuses given and the debt to customers, with Mondays' week. It goes to `bot.alertRecipients`.
   */
  'finance.summary.enabled': {
    schema: z.boolean(),
    default: false,
    area: 'messaging',
    label: { ru: 'Ежедневная сводка владельцу', uz: 'Egasiga kunlik xulosa' },
    hint: {
      ru: 'Каждый день в выбранный час (по Ташкенту): оборот, прибыль, заказы, отдано бонусами, долг по баллам и сертификатам, сравнение со вчера. По понедельникам ещё и за неделю. Приходит тем, кто указан в «Кому присылать предупреждения».',
      uz: 'Har kuni tanlangan soatda (Toshkent vaqti): aylanma, foyda, buyurtmalar, bonus sifatida berilgan, ball va sertifikat qarzi, kechaga nisbatan. Dushanba kunlari haftalik ham. «Ogohlantirishlar kimga yuborilsin» roʻyxatidagilarga keladi.',
    },
  },
  /** The payback of a campaign (profit of its new customers in 90 days ÷ spent): green from here (TZ Etap 2 §2.13 п. 4). */
  'finance.roi.green': {
    schema: z.number().min(0.1).max(100),
    default: 1.5,
    area: 'pricing',
    unit: 'ratio',
    label: { ru: 'Окупаемость кампании: зелёная от', uz: 'Kampaniya oqlanishi: yashil' },
    hint: {
      ru: 'Прибыль новых клиентов кампании за 90 дней ÷ потрачено. От этого значения кампания «окупилась хорошо».',
      uz: 'Kampaniyaning yangi mijozlari 90 kunda bergan foyda ÷ sarflangan. Shu qiymatdan boshlab kampaniya «yaxshi oqlangan».',
    },
  },
  'finance.roi.yellow': {
    schema: z.number().min(0.1).max(100),
    default: 1,
    area: 'pricing',
    unit: 'ratio',
    label: { ru: 'Окупаемость кампании: жёлтая от', uz: 'Kampaniya oqlanishi: sariq' },
    hint: {
      ru: 'От этого значения до зелёного кампания «вышла в ноль»; ниже неё красная.',
      uz: 'Shu qiymatdan yashilgacha kampaniya «nolga chiqqan»; undan past qizil.',
    },
  },
  'finance.summary.hour': {
    schema: z.number().int().min(0).max(23),
    default: 21,
    area: 'messaging',
    unit: 'hours',
    label: { ru: 'Час ежедневной сводки', uz: 'Kunlik xulosa soati' },
    hint: {
      ru: 'Час по Ташкенту (0–23), с которого сводка за день уходит владельцу.',
      uz: 'Toshkent vaqti bilan soat (0–23): kunlik xulosa egasiga shu soatdan boshlab ketadi.',
    },
  },
  /** The longest greeting card text of a gift order («Это подарок», spec Changes 2026-11-07). */
  'orders.giftMessageMaxLength': {
    schema: z.number().int().min(10).max(1000),
    default: 250,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Длина текста открытки', uz: 'Otkritka matni uzunligi' },
    hint: {
      ru: 'Сколько символов покупатель может написать на открытке к подарку.',
      uz: 'Xaridor sovgʻa otkritkasiga nechta belgi yozishi mumkin.',
    },
  },
  /**
   * The countries a Recipient phone may be from, as calling codes without `+` (BTS hands parcels
   * over in Uzbekistan; spec Changes 2026-11-10 checkout, an open question).
   */
  'orders.recipientPhoneCountryCodes': {
    schema: z
      .array(z.string().regex(/^[1-9][0-9]{0,2}$/, 'a calling code: 1-3 digits'))
      .min(1)
      .max(20),
    default: ['998'] as string[],
    area: 'shop',
    unit: 'none',
    label: {
      ru: 'Страны номера получателя',
      uz: 'Qabul qiluvchi raqami mamlakatlari',
    },
    hint: {
      ru: 'Коды стран без «+», например 998 (Узбекистан). Номер получателя из другой страны не примем.',
      uz: 'Mamlakat kodlari «+»siz, masalan 998 (Oʻzbekiston). Boshqa mamlakat raqami qabul qilinmaydi.',
    },
  },
  /** The stock page marks a row «заканчивается» when its available is at or under this (spec Changes 2026-11-11). */
  'stock.lowAvailableThreshold': {
    schema: z.number().int().min(0).max(1000),
    default: 3,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Порог «заканчивается» на складе', uz: 'Omborda «tugayapti» chegarasi' },
    hint: {
      ru: 'Строка склада подсвечивается, когда доступно не больше этого числа штук. Нуль подсвечивается всегда.',
      uz: 'Mavjud miqdor shu sondan oshmasa, ombor qatori ajratib koʻrsatiladi. Nol har doim ajratiladi.',
    },
  },
  /** «Мало концентрата» on the stock page and the Home (ADR 0043): ml of free ready concentrate. */
  'stock.lowConcentrateMl': {
    schema: z.number().int().min(0).max(1_000_000),
    default: 300,
    area: 'shop',
    unit: 'ml',
    label: { ru: 'Мало концентрата: остаток, мл', uz: 'Konsentrat kam: qoldiq, ml' },
    hint: {
      ru: 'Аромат помечается «Мало концентрата», когда свободной готовой концентрации (за вычетом брони) не больше этого. «Нет концентрата» — когда не хватает на флакон 10 мл.',
      uz: 'Boʻsh tayyor konsentrat (bronsiz) shundan oshmasa, ifor «Konsentrat kam» deb belgilanadi. «Konsentrat yoʻq» — 10 ml flakonga yetmasa.',
    },
  },
  /** The low-oil warning on the stock page (#76, ADR 0041, 0043, 0046): grams of oil. */
  'stock.lowOilGrams': {
    schema: z.number().int().min(0).max(1_000_000),
    default: 300,
    area: 'shop',
    unit: 'g',
    label: { ru: 'Мало масла: остаток, г', uz: 'Moy kam: qoldiq, g' },
    hint: {
      ru: 'Аромат помечается «Мало масла», когда масла осталось не больше этого числа граммов. 0 — только когда масла нет совсем.',
      uz: 'Moy shu grammdan oshmasa, ifor «Moy kam» deb belgilanadi. 0 — faqat moy umuman qolmaganda.',
    },
  },
  /** #83: the number the shop shows a customer («В наличии: N шт.») when a fragrance has none of its own. */
  'stock.shownDefault': {
    schema: z.number().int().min(1).max(1000),
    default: 7,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Сколько штук показывать клиенту', uz: 'Mijozga nechta dona koʻrsatish' },
    hint: {
      ru: 'Для ароматов, у которых число не задано: «В наличии: 7 шт.». Никогда не больше реального остатка. Своё число — на странице склада.',
      uz: 'Soni belgilanmagan iforlar uchun: «Sotuvda bor: 7 dona». Hech qachon haqiqiy qoldiqdan koʻp emas. Oʻz sonini ombor sahifasida belgilang.',
    },
  },
  /** #83: the ceiling of that number, for the default and for every fragrance's own. */
  'stock.shownMax': {
    schema: z.number().int().min(1).max(1000),
    default: 10,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Максимум, который видит клиент', uz: 'Mijoz koʻradigan eng katta son' },
    hint: {
      ru: 'Верхняя граница числа «В наличии: N шт.» и поля «Показывать клиенту».',
      uz: '«Sotuvda bor: N dona» sonining va «Mijozga koʻrsatish» maydonining yuqori chegarasi.',
    },
  },
  /**
   * The largest Receipt a shopper may upload (TZ §4: «JPG, PNG, PDF, ≤ 10 MB»; ADR 0020), up to
   * the technical bound `RECEIPT_UPLOAD_MAX_MB`.
   */
  'receipts.maxUploadMb': {
    schema: z.number().int().min(1).max(RECEIPT_UPLOAD_MAX_MB),
    default: 10,
    area: 'shop',
    unit: 'mb',
    label: { ru: 'Размер файла чека', uz: 'Chek faylining hajmi' },
    hint: {
      ru: 'Самый большой скриншот или PDF чека, который примет приложение.',
      uz: 'Ilova qabul qiladigan eng katta chek skrinshoti yoki PDF fayli.',
    },
  },
  /** The longest note a manager may add when rejecting a receipt (#33, spec Changes 2026-11-11). */
  'receipts.rejectNoteMaxLength': {
    schema: z.number().int().min(20).max(RECEIPT_REJECT_NOTE_HARD_MAX),
    default: 300,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Длина комментария к отклонённому чеку', uz: 'Rad etilgan chekka izoh uzunligi' },
    hint: {
      ru: 'Сколько символов менеджер может написать покупателю, когда не принимает чек.',
      uz: 'Chek qabul qilinmaganda menejer xaridorga nechta belgi yozishi mumkin.',
    },
  },
  /**
   * How long the bot keeps a receipt the shopper sent while several orders waited for payment,
   * until they choose the order with a button (#31). Later, the bot asks them to send it again.
   */
  'receipts.botChoiceSeconds': {
    schema: z.number().int().min(60).max(BOT_CHOICE_MAX_SECONDS),
    default: 3600,
    area: 'shop',
    unit: 'seconds',
    label: {
      ru: 'Сколько ждём выбор заказа для чека в боте',
      uz: 'Botda chek uchun buyurtma tanlovini kutish vaqti',
    },
    hint: {
      ru: 'Если у покупателя несколько заказов, бот спрашивает, к какому относится чек. Выбор после этого срока бот не примет и попросит отправить чек заново. 3 600 секунд = 1 час.',
      uz: 'Xaridorning bir nechta buyurtmasi boʻlsa, bot chek qaysi buyurtmaga tegishli ekanini soʻraydi. Bu muddatdan keyingi tanlovni bot qabul qilmaydi va chekni qayta yuborishni soʻraydi. 3 600 soniya = 1 soat.',
    },
  },
  /**
   * The longest reason staff may type when they link a credit that does not match its order
   * exactly: another amount (tiyin included) or another card (#32, #33), up to the technical
   * bound `PAYMENT_LINK_REASON_MAX`.
   */
  'payments.linkReasonMaxLength': {
    schema: z.number().int().min(20).max(PAYMENT_LINK_REASON_MAX),
    default: 500,
    area: 'shop',
    unit: 'count',
    label: {
      ru: 'Длина причины при ручной привязке платежа',
      uz: 'Toʻlovni qoʻlda bogʻlash sababining uzunligi',
    },
    hint: {
      ru: 'Сколько символов сотрудник может написать, привязывая к заказу поступление с другой суммой или на другую карту.',
      uz: 'Xodim buyurtmaga boshqa summadagi yoki boshqa kartaga tushgan toʻlovni bogʻlaganda yozishi mumkin boʻlgan belgilar soni.',
    },
  },
  /**
   * The longest note staff may add when they mark a credit «Не для заказа» (#49): money on the shop
   * card that is not for an order, up to the technical bound `CREDIT_MARK_NOTE_MAX`.
   */
  'payments.creditMarkNoteMaxLength': {
    schema: z.number().int().min(20).max(CREDIT_MARK_NOTE_MAX),
    default: 500,
    area: 'shop',
    unit: 'count',
    label: {
      ru: 'Длина комментария к поступлению «Не для заказа»',
      uz: '«Buyurtma uchun emas» tushumiga izoh uzunligi',
    },
    hint: {
      ru: 'Сколько символов сотрудник может написать, отмечая поступление, которое не относится к заказу (например, личный перевод).',
      uz: 'Xodim buyurtmaga tegishli boʻlmagan tushumni (masalan, shaxsiy oʻtkazma) belgilaganda yozishi mumkin boʻlgan belgilar soni.',
    },
  },
  /**
   * The wait window (ADR 0012, #36): a receipt with no fitting credit this long after it was sent
   * becomes «оплата не найдена», and its order goes back to «Ожидает оплаты» (cancelled if the
   * reserve has ended). The time the Humo feed was paused does not count.
   */
  'payments.notFoundAfterSeconds': {
    schema: z
      .number()
      .int()
      .min(10 * 60)
      .max(7 * 86_400),
    default: 2 * 3600,
    area: 'shop',
    unit: 'seconds',
    label: { ru: 'Сколько ждать перевод по чеку', uz: 'Chek boʻyicha oʻtkazmani qancha kutish' },
    hint: {
      ru: 'Если за это время на карту магазина не пришёл перевод на сумму заказа, покупатель получит «оплата не найдена» и сможет загрузить чек заново. Пока лента Humo не работает, время не идёт. 7 200 секунд = 2 часа.',
      uz: 'Shu vaqt ichida doʻkon kartasiga buyurtma summasidagi oʻtkazma kelmasa, xaridor «toʻlov topilmadi» xabarini oladi va chekni qayta yuklay oladi. Humo lentasi ishlamayotganda vaqt hisoblanmaydi. 7 200 soniya = 2 soat.',
    },
  },
  /** How many 10 ml suggestions the cart's free-delivery thread offers (spec Changes 2026-11-10). */
  'cart.suggestionsLimit': {
    schema: z.number().int().min(0).max(12),
    default: 3,
    area: 'shop',
    label: {
      ru: 'Сколько ароматов 10 мл предлагать в корзине',
      uz: 'Savatda nechta 10 ml atir taklif qilinadi',
    },
    hint: {
      ru: 'Подсказки под полосой бесплатной доставки. 0 — не показывать.',
      uz: 'Bepul yetkazib berish chizigʻi ostidagi takliflar. 0 — koʻrsatilmaydi.',
    },
  },
  /** Per discount source: is the threshold compared with items before or after the discount (spec Changes 2026-11-07). */
  'pricing.thresholdBase': {
    schema: z.object({
      upgradeRight: z.object({
        set: thresholdBaseSchema,
        single_10ml: thresholdBaseSchema,
      } satisfies Record<UpgradeRightSource, typeof thresholdBaseSchema>),
      promoCode: thresholdBaseSchema,
      birthdayCoupon: thresholdBaseSchema,
      // TZ Etap 2 §2.7: the threshold counts before the certificate (50 ml 299 000 − 50 000 ships free)
      certificate: thresholdBaseSchema.default('before'),
      // TZ Etap 2 §2.7: with points the threshold counts after they are spent
      points: thresholdBaseSchema.default('after'),
      // TZ Etap 2 §2.7: a friend's gift counts the threshold after the gift
      friendGift: thresholdBaseSchema.default('after'),
    }),
    default: {
      upgradeRight: { set: 'before', single_10ml: 'before' },
      promoCode: 'after',
      birthdayCoupon: 'after',
      certificate: 'before',
      points: 'after',
      friendGift: 'after',
    } as const,
    area: 'pricing',
    label: {
      ru: 'С какой суммы считать порог бесплатной доставки',
      uz: 'Bepul yetkazib berish chegarasi qaysi summadan hisoblanadi',
    },
    hint: {
      ru: 'Для каждой скидки: сумма товаров до скидки или после неё.',
      uz: 'Har bir chegirma uchun: tovarlar summasi chegirmadan oldin yoki keyin.',
    },
    fields: {
      upgradeRight: { ru: 'Право на апгрейд', uz: 'Yangilash huquqi' },
      'upgradeRight.set': { ru: 'Из набора', uz: 'Naboridan' },
      'upgradeRight.single_10ml': { ru: 'Из флакона 10 мл', uz: '10 ml flakondan' },
      promoCode: { ru: 'Промокод', uz: 'Promokod' },
      birthdayCoupon: { ru: 'Купон ко дню рождения', uz: 'Tugʻilgan kun kuponi' },
      certificate: { ru: 'Сертификат', uz: 'Sertifikat' },
      points: { ru: 'Баллы', uz: 'Ballar' },
      friendGift: { ru: 'Подарок от друга', uz: 'Doʻstdan sovgʻa' },
    },
    optionLabels: {
      before: { ru: 'До скидки', uz: 'Chegirmadan oldin' },
      after: { ru: 'После скидки', uz: 'Chegirmadan keyin' },
    },
  },
  /**
   * The struck price over every price in the Mini App (Sardor 2026-11-24): the price plus this
   * percent, rounded up to a whole 1 000 so'm. Display only, the server never charges it; a real
   * markdown shows its own regular price instead. 0 turns it off.
   */
  'pricing.shownWasPricePercent': {
    schema: z.number().int().min(0).max(200),
    default: 30,
    area: 'pricing',
    unit: 'none',
    label: { ru: 'Зачёркнутая цена, % сверху', uz: 'Chizilgan narx, % ustiga' },
    hint: {
      ru: 'Над ценой показывается зачёркнутая: цена плюс этот процент. 0 — не показывать.',
      uz: 'Narx ustida chizilgan narx chiqadi: narx plyus shu foiz. 0 — koʻrsatmaslik.',
    },
  },
  /** Whether upgrade rights and birthday coupons also discount marked-down items; promo codes carry their own flag (ADR 0008). */
  'pricing.discountsApplyToMarkedDown': {
    schema: z.object({
      upgradeRight: z.boolean(),
      birthdayCoupon: z.boolean(),
      certificate: z.boolean().default(false),
      friendGift: z.boolean().default(false),
    }),
    default: { upgradeRight: false, birthdayCoupon: false, certificate: false, friendGift: false },
    area: 'pricing',
    label: {
      ru: 'Скидка на товары с уценкой',
      uz: 'Narxi tushirilgan tovarlarga chegirma',
    },
    hint: {
      ru: 'Распространяется ли скидка на уже уценённые товары. У промокода своя настройка.',
      uz: 'Chegirma allaqachon arzonlashtirilgan tovarlarga ham amal qiladimi. Promokodning oʻz sozlamasi bor.',
    },
    fields: {
      upgradeRight: { ru: 'Право на апгрейд', uz: 'Yangilash huquqi' },
      birthdayCoupon: { ru: 'Купон ко дню рождения', uz: 'Tugʻilgan kun kuponi' },
      certificate: { ru: 'Сертификат', uz: 'Sertifikat' },
      friendGift: { ru: 'Подарок от друга', uz: 'Doʻstdan sovgʻa' },
    },
  },
  /** The volumes an upgrade right can discount: Full size (TZ §3.4 «Полный объём»); never 10 ml. */
  'pricing.fullSizeVolumesMl': {
    schema: z.array(z.number().int().gt(10, 'Full size is above 10 ml')).min(1),
    default: [30, 50] as number[],
    area: 'pricing',
    unit: 'ml',
    label: { ru: 'Полные объёмы для апгрейда', uz: 'Yangilash uchun toʻliq hajmlar' },
    hint: {
      ru: 'Объёмы, на которые действует право на апгрейд. Только больше 10 мл, через запятую.',
      uz: 'Yangilash huquqi amal qiladigan hajmlar. Faqat 10 ml dan katta, vergul bilan.',
    },
  },
  // Upgrade rights (TZ §3.4, ADR 0003, #38), separate per source. A right takes its percent and
  // end when it opens, so a change here applies to rights opened afterwards. Their threshold base
  // and marked-down flag are the `pricing.thresholdBase` and `pricing.discountsApplyToMarkedDown`
  // entries above. Switching a source off stops new rights; open ones keep working.
  /** A delivered set opens a right (TZ §3.4). */
  'upgradeRights.set.enabled': {
    schema: z.boolean(),
    default: true,
    area: 'pricing',
    label: { ru: 'Скидка за набор включена', uz: 'Toʻplam uchun chegirma yoqilgan' },
    hint: {
      ru: 'Доставленный набор даёт скидку на один полный флакон (30 или 50 мл) аромата из набора. Выключение не отменяет уже открытые скидки.',
      uz: 'Yetkazilgan toʻplam undagi ifor uchun bitta toʻliq flakonga (30 yoki 50 ml) chegirma beradi. Oʻchirish ochilgan chegirmalarni bekor qilmaydi.',
    },
  },
  'upgradeRights.set.percent': {
    schema: z.number().int().min(1).max(100),
    default: 20,
    area: 'pricing',
    unit: 'none',
    label: { ru: 'Скидка за набор, %', uz: 'Toʻplam uchun chegirma, %' },
    hint: {
      ru: 'На один полный флакон, без доставки. Новое значение действует для скидок, открытых после сохранения.',
      uz: 'Bitta toʻliq flakonga, yetkazib berishsiz. Yangi qiymat saqlangandan keyin ochilgan chegirmalarga amal qiladi.',
    },
  },
  'upgradeRights.set.validityDays': {
    schema: z.number().int().min(1).max(365),
    default: 30,
    area: 'pricing',
    unit: 'days',
    label: { ru: 'Скидка за набор: срок', uz: 'Toʻplam uchun chegirma: muddat' },
    hint: {
      ru: 'Считается со дня доставки набора по Ташкенту; скидка действует до конца последнего дня.',
      uz: 'Toʻplam yetkazilgan kundan Toshkent vaqti bilan hisoblanadi; chegirma oxirgi kun oxirigacha amal qiladi.',
    },
  },
  /**
   * What a right from a set covers (#79, ADR 0042): a full-size bottle of one of the set's five
   * (TZ §3.4, the default) or of any fragrance (the owner's calculator). Read by `quote()` when it
   * prices, so a change applies to rights already open too.
   */
  'entitlements.setDiscountScope': {
    schema: z.enum(['set_fragrances', 'any_fragrance']),
    default: 'set_fragrances',
    area: 'pricing',
    label: {
      ru: 'Скидка за набор: на какие ароматы',
      uz: 'Toʻplam uchun chegirma: qaysi iforlarga',
    },
    hint: {
      ru: 'На полный флакон (30 или 50 мл) аромата из набора или любого аромата. Действует и для уже открытых скидок.',
      uz: 'Toʻplamdagi ifor yoki istalgan iforning toʻliq flakoniga (30 yoki 50 ml). Ochilgan chegirmalarga ham amal qiladi.',
    },
    optionLabels: {
      set_fragrances: { ru: 'Аромат из набора', uz: 'Toʻplamdagi ifor' },
      any_fragrance: { ru: 'Любой аромат', uz: 'Istalgan ifor' },
    },
  },
  /** A delivered single 10 ml bottle opens a right on that fragrance (ADR 0003; off until the owner decides). */
  'upgradeRights.single10ml.enabled': {
    schema: z.boolean(),
    default: false,
    area: 'pricing',
    label: { ru: 'Скидка за флакон 10 мл включена', uz: '10 ml flakon uchun chegirma yoqilgan' },
    hint: {
      ru: 'Доставленный флакон 10 мл даёт скидку на полный флакон того же аромата: одна на аромат в заказе.',
      uz: 'Yetkazilgan 10 ml flakon xuddi shu iforning toʻliq flakoniga chegirma beradi: buyurtmadagi har bir iforga bitta.',
    },
  },
  'upgradeRights.single10ml.percent': {
    schema: z.number().int().min(1).max(100),
    default: 20,
    area: 'pricing',
    unit: 'none',
    label: { ru: 'Скидка за флакон 10 мл, %', uz: '10 ml flakon uchun chegirma, %' },
    hint: {
      ru: 'На один полный флакон, без доставки. Новое значение действует для скидок, открытых после сохранения.',
      uz: 'Bitta toʻliq flakonga, yetkazib berishsiz. Yangi qiymat saqlangandan keyin ochilgan chegirmalarga amal qiladi.',
    },
  },
  'upgradeRights.single10ml.validityDays': {
    schema: z.number().int().min(1).max(365),
    default: 30,
    area: 'pricing',
    unit: 'days',
    label: { ru: 'Скидка за флакон 10 мл: срок', uz: '10 ml flakon uchun chegirma: muddat' },
    hint: {
      ru: 'Считается со дня доставки по Ташкенту; скидка действует до конца последнего дня.',
      uz: 'Yetkazilgan kundan Toshkent vaqti bilan hisoblanadi; chegirma oxirgi kun oxirigacha amal qiladi.',
    },
  },
  /** The bot reminds an unused right when this many days are left (TZ §3.4: 7 and 1), at `reminderHour`. */
  'upgradeRights.firstReminderDays': {
    schema: z.number().int().min(1).max(60),
    default: 7,
    area: 'pricing',
    unit: 'days',
    label: {
      ru: 'Скидка на полный флакон: первое напоминание',
      uz: 'Toʻliq flakon chegirmasi: birinchi eslatma',
    },
    hint: {
      ru: 'За сколько дней до конца скидки бот напомнит о ней. Больше, чем для последнего напоминания.',
      uz: 'Chegirma tugashidan necha kun oldin bot eslatadi. Oxirgi eslatmadagidan koʻp boʻlsin.',
    },
  },
  'upgradeRights.lastReminderDays': {
    schema: z.number().int().min(0).max(30),
    default: 1,
    area: 'pricing',
    unit: 'days',
    label: {
      ru: 'Скидка на полный флакон: последнее напоминание',
      uz: 'Toʻliq flakon chegirmasi: oxirgi eslatma',
    },
    hint: {
      ru: 'За сколько дней до конца скидки бот напомнит в последний раз. 0 — в последний день.',
      uz: 'Chegirma tugashidan necha kun oldin bot oxirgi marta eslatadi. 0 — oxirgi kuni.',
    },
  },
  'upgradeRights.reminderHour': {
    schema: z.number().int().min(0).max(23),
    default: 10,
    area: 'pricing',
    unit: 'none',
    label: {
      ru: 'Скидка на полный флакон: час напоминаний',
      uz: 'Toʻliq flakon chegirmasi: eslatma soati',
    },
    hint: {
      ru: 'По Ташкенту, от 0 до 23: напоминания приходят в начале этого часа.',
      uz: 'Toshkent vaqti bilan, 0 dan 23 gacha: eslatmalar shu soat boshida keladi.',
    },
  },
  /** Orders take the last campaign link opened within this many days before ordering (#35, ADR 0022). */
  'campaigns.attributionWindowDays': {
    schema: z.number().int().min(1).max(365),
    default: 7,
    area: 'shop',
    unit: 'days',
    label: { ru: 'Окно атрибуции ссылок', uz: 'Havolalarni hisobga olish oynasi' },
    hint: {
      ru: 'Заказ получает источник из последней рекламной ссылки, открытой за столько суток до заказа (сутки = ровно 24 часа).',
      uz: 'Buyurtma manbasi — buyurtmadan shuncha sutka oldin ochilgan oxirgi reklama havolasi (sutka = roppa-rosa 24 soat).',
    },
  },
  /** Promo codes are guessable: a customer may type this many per window (ticket #29). */
  'promo.attemptLimit': {
    schema: z.number().int().min(1).max(1000),
    default: 10,
    area: 'pricing',
    unit: 'count',
    label: { ru: 'Попыток ввести промокод', uz: 'Promokod kiritish urinishlari' },
    hint: {
      ru: 'Сколько кодов клиент может ввести за окно ниже. Защищает от подбора кодов.',
      uz: 'Mijoz quyidagi oyna ichida nechta kod kirita oladi. Kodlarni taxmin qilishdan himoya.',
    },
  },
  'promo.attemptWindowSeconds': {
    schema: z
      .number()
      .int()
      .min(60)
      .max(7 * 86_400),
    default: 3600,
    area: 'pricing',
    unit: 'seconds',
    label: { ru: 'Окно попыток ввода промокода', uz: 'Promokod urinishlari oynasi' },
    hint: {
      ru: 'После стольких попыток новый код можно ввести, когда окно закончится.',
      uz: 'Shuncha urinishdan keyin yangi kodni oyna tugagach kiritish mumkin.',
    },
  },
  /**
   * A delivered Promo gift (ADR 0039) opens Upgrade rights like a bought one: a gift Discovery set
   * while the set source is on, a gift 10 ml while the 10 ml source is on. The customer to confirm.
   */
  'promo.giftOpensUpgradeRights': {
    schema: z.boolean(),
    default: true,
    area: 'pricing',
    label: {
      ru: 'Подарок по промокоду даёт скидку на полный флакон',
      uz: 'Promokod sovgʻasi toʻliq flakonga chegirma beradi',
    },
    hint: {
      ru: 'Включено: доставленный подарок (Discovery set или флакон 10 мл) открывает скидку на полный флакон, как купленный. Выключено: не открывает.',
      uz: 'Yoqilgan: yetkazilgan sovgʻa (Discovery set yoki 10 ml flakon) sotib olingandek toʻliq flakonga chegirma ochadi. Oʻchirilgan: ochmaydi.',
    },
  },
  // Birthday coupon (TZ §3.8, #30). Its threshold base and marked-down flag are the
  // `pricing.thresholdBase` and `pricing.discountsApplyToMarkedDown` entries above. Percent and
  // cap are fixed on each coupon when it is issued, as its bot message announced them.
  /**
   * The Club's gift by tier instead of the 20% coupon (TZ Etap 2 §2.6, ADR 0055): a fixed amount
   * (the tier's `birthdayGift`) off one 30 / 50 ml bottle. Off, the stage 1 percent coupon stays.
   */
  'birthday.byTier': {
    schema: z.boolean(),
    default: false,
    area: 'pricing',
    label: {
      ru: 'Подарок ко дню рождения по уровню Club',
      uz: 'Club darajasi boʻyicha tugʻilgan kun sovgʻasi',
    },
    hint: {
      ru: 'Включено: вместо купона −20% клиент получает фиксированную сумму по своему уровню (суммы задаются в уровнях Club) на флакон 30 или 50 мл. Уже выданные купоны не меняются.',
      uz: 'Yoqilgan boʻlsa: −20% kupon oʻrniga mijoz oʻz darajasidagi qatʼiy summani (summalar Club darajalarida) 30 yoki 50 ml flakonga oladi. Berilgan kuponlar oʻzgarmaydi.',
    },
  },
  /** The coupon's discount on items, whole percent (TZ: 20%). */
  'birthday.percent': {
    schema: z.number().int().min(1).max(100),
    default: 20,
    area: 'pricing',
    unit: 'none',
    label: { ru: 'Купон ко дню рождения, %', uz: 'Tugʻilgan kun kuponi, %' },
    hint: {
      ru: 'Скидка на товары, без доставки. Новое значение действует для следующих купонов.',
      uz: 'Tovarlarga chegirma, yetkazib berishsiz. Yangi qiymat keyingi kuponlarga amal qiladi.',
    },
  },
  /** The most one coupon takes off (TZ: «Max скидка [amount]»; to confirm, open-questions). */
  'birthday.maxAmount': {
    schema: z.number().int().min(0).max(100_000_000),
    default: 100_000,
    area: 'pricing',
    unit: 'sum',
    label: {
      ru: 'Купон ко дню рождения: наибольшая скидка',
      uz: 'Tugʻilgan kun kuponi: eng katta chegirma',
    },
    hint: {
      ru: 'Больше этой суммы купон не скидывает, сколько бы ни стоили товары.',
      uz: 'Tovarlar qancha boʻlmasin, kupon bundan koʻp chegirma bermaydi.',
    },
  },
  /** The coupon arrives this many days before the birthday, at 10:00 Tashkent (TZ: 3). */
  'birthday.daysBefore': {
    schema: z.number().int().min(0).max(30),
    default: 3,
    area: 'pricing',
    unit: 'none',
    label: {
      ru: 'Купон ко дню рождения: дней до праздника',
      uz: 'Tugʻilgan kun kuponi: bayramgacha kunlar',
    },
    hint: {
      ru: 'Купон приходит в час отправки по Ташкенту за столько дней до дня рождения и сразу действует.',
      uz: 'Kupon tugʻilgan kundan shuncha kun oldin Toshkent vaqti bilan yuborish soatida keladi va darhol amal qiladi.',
    },
  },
  /**
   * The Tashkent hour the coupon arrives (TZ §3.8: «в 10:00 по Ташкенту», changed in the admin). The
   * job runs every hour and issues once this hour has come on the first day.
   */
  'birthday.issueHour': {
    schema: z.number().int().min(0).max(23),
    default: 10,
    area: 'pricing',
    unit: 'none',
    label: {
      ru: 'Купон ко дню рождения: час отправки',
      uz: 'Tugʻilgan kun kuponi: yuborish soati',
    },
    hint: {
      ru: 'По Ташкенту, от 0 до 23: купон приходит в начале этого часа.',
      uz: 'Toshkent vaqti bilan, 0 dan 23 gacha: kupon shu soat boshida keladi.',
    },
  },
  /** The coupon works through the end of this many days after the birthday (TZ: 7). */
  'birthday.daysAfter': {
    schema: z.number().int().min(0).max(30),
    default: 7,
    area: 'pricing',
    unit: 'none',
    label: {
      ru: 'Купон ко дню рождения: дней после праздника',
      uz: 'Tugʻilgan kun kuponi: bayramdan keyingi kunlar',
    },
    hint: {
      ru: 'Купон действует до конца этого дня после дня рождения. Новое значение действует для следующих купонов.',
      uz: 'Kupon tugʻilgan kundan keyingi shu kun oxirigacha amal qiladi. Yangi qiymat keyingi kuponlarga amal qiladi.',
    },
  },
  /** Abuse guard (TZ §3.8): the first coupon opens no sooner than this many days after the date was entered. */
  'birthday.firstCouponAfterDays': {
    schema: z.number().int().min(0).max(365),
    default: 14,
    area: 'pricing',
    unit: 'none',
    label: {
      ru: 'Первый купон ко дню рождения не раньше чем через, дней',
      uz: 'Birinchi tugʻilgan kun kuponi kamida necha kundan keyin, kun',
    },
    hint: {
      ru: 'Защита от злоупотреблений: считается от дня, когда покупатель указал дату рождения.',
      uz: 'Suiisteʼmoldan himoya: xaridor tugʻilgan sanasini kiritgan kundan hisoblanadi.',
    },
  },
  // ---- Cost model (#75, ADR 0040): the customer's calculator, defaults its `P0`. The cost of a
  // bottle or set is computed from these and the fragrance's oil price (`apps/api/src/cost`).
  // Prices and the free-delivery threshold are not here: they are the catalog's and pricing's.
  'cost.liquid.usdRate': costSom('costLiquid', 12_000, {
    label: { ru: 'Курс доллара', uz: 'Dollar kursi' },
    hint: {
      ru: 'Сколько сумов стоит 1 $: для цен и расходов в долларах (например, масло по чеку в $ за кг).',
      uz: '1 $ necha soʻm turadi: dollardagi narx va xarajatlar uchun (masalan, chekdagi kg uchun $ moy narxi).',
    },
    min: 1,
  }),
  'cost.liquid.oilPercent': costPercent('costLiquid', 30, {
    label: { ru: 'Масло в жидкости, % по весу', uz: 'Suyuqlikdagi moy, % vazn boʻyicha' },
    hint: {
      ru: 'Доля масла в готовых духах по весу, как смешиваем на весах (30). Масло и спирт вместе дают 100 %.',
      uz: 'Tayyor atirdagi moy ulushi vazn boʻyicha, tarozida aralashtirgandek (30). Moy va spirt birga 100 % boʻladi.',
    },
  }),
  'cost.liquid.ethanolPercent': costPercent('costLiquid', 70, {
    label: { ru: 'Спирт в жидкости, % по весу', uz: 'Suyuqlikdagi spirt, % vazn boʻyicha' },
    hint: {
      ru: 'Доля спирта 96 % в готовых духах по весу (70).',
      uz: 'Tayyor atirdagi 96 % spirt ulushi vazn boʻyicha (70).',
    },
  }),
  'cost.liquid.oilDiscountPercent': costPercent('costLiquid', 9, {
    label: { ru: 'Скидка поставщика на масло, %', uz: 'Yetkazib beruvchining moyga chegirmasi, %' },
    hint: {
      ru: 'Снимается с цены масла по накладной, которая указана у каждого аромата.',
      uz: 'Har bir ifor uchun koʻrsatilgan yuk xati boʻyicha moy narxidan ayriladi.',
    },
  }),
  'cost.liquid.ethanolPerLitre': costSom('costLiquid', 150_000, {
    label: { ru: 'Парфюмерный спирт, за 1 литр', uz: 'Atir spirti, 1 litr uchun' },
    hint: {
      ru: 'Цена уже со скидкой поставщика.',
      uz: 'Yetkazib beruvchi chegirmasi bilan narx.',
    },
  }),
  'cost.liquid.ethanolDensity': {
    schema: z.number().gt(0).max(3),
    default: 0.807,
    area: 'costLiquid',
    unit: 'none',
    label: { ru: 'Плотность спирта, г/мл', uz: 'Spirt zichligi, g/ml' },
    hint: {
      ru: 'Сколько граммов весит 1 мл парфюмерного спирта 96 % (0,807: 1 л = 807 г). Спирт в складе считается в граммах.',
      uz: '1 ml parfyumeriya spirti 96 % necha gramm keladi (0,807: 1 l = 807 g). Ombordagi spirt grammda hisoblanadi.',
    },
  },
  'cost.liquid.defaultDensity': {
    schema: z.number().min(0.7).max(1.1),
    default: 0.853,
    area: 'costLiquid',
    unit: 'none',
    label: {
      ru: 'Плотность готового по умолчанию, г/мл',
      uz: 'Tayyor atirning standart zichligi, g/ml',
    },
    hint: {
      ru: 'С какой плотностью начинается новый аромат (у каждого аромата она своя, в его карточке). 0,853 — оценка для состава 30/70 по весу.',
      uz: 'Yangi xushboʻy shu zichlik bilan boshlanadi (har birining oʻzi bor, kartochkasida). 0,853 — vazn boʻyicha 30 % moy va 70 % spirt uchun taxmin.',
    },
  },
  'cost.liquid.fixativePerMl': costSom('costLiquid', 0, {
    label: { ru: 'Фиксатор, за 1 мл духов', uz: 'Fiksator, 1 ml atir uchun' },
    hint: { ru: '0 — без фиксатора.', uz: '0 — fiksatorsiz.' },
  }),
  'cost.liquid.fillingLossPercent': costPercent('costLiquid', 3, {
    label: { ru: 'Потери при розливе, %', uz: 'Quyishdagi yoʻqotish, %' },
    hint: {
      ru: 'Сколько жидкости теряется при розливе: на каждый флакон уходит на столько больше.',
      uz: 'Quyishda qancha suyuqlik yoʻqoladi: har bir flakonga shuncha koʻp ketadi.',
    },
    max: 50,
  }),
  'cost.liquid.oilImportPercent': costPercent('costLiquid', 3, {
    label: {
      ru: 'Доставка масла до Термеза, % к цене',
      uz: 'Moyni Termizgacha yetkazish, narxga %',
    },
    hint: {
      ru: 'Добавляется к цене масла после скидки поставщика.',
      uz: 'Yetkazib beruvchi chegirmasidan keyingi moy narxiga qoʻshiladi.',
    },
  }),
  'cost.packaging.bottle5Ml': costSom('costPackaging', 2_000, {
    label: { ru: 'Флакон 5 мл', uz: '5 ml flakon' },
    hint: {
      ru: 'Для пробника и набора 5 × 5 мл. У флакона 5 мл нет коробки и открытки.',
      uz: 'Namuna va 5 × 5 ml toʻplam uchun. 5 ml flakonda quti va otkritka yoʻq.',
    },
  }),
  'cost.packaging.bottle10Ml': costSom('costPackaging', 2_000, {
    label: { ru: 'Флакон 10 мл', uz: '10 ml flakon' },
  }),
  'cost.packaging.bottle30Ml': costSom('costPackaging', 6_000, {
    label: { ru: 'Флакон 30 мл', uz: '30 ml flakon' },
  }),
  'cost.packaging.bottle50Ml': costSom('costPackaging', 7_000, {
    label: { ru: 'Флакон 50 мл', uz: '50 ml flakon' },
  }),
  'cost.packaging.label': costSom('costPackaging', 500, {
    label: { ru: 'Этикетка, за штуку', uz: 'Yorliq, donasi' },
  }),
  'cost.packaging.spray': costSom('costPackaging', 0, {
    label: { ru: 'Распылитель и крышка, за штуку', uz: 'Purkagich va qopqoq, donasi' },
    hint: { ru: '0 — если они входят в цену флакона.', uz: '0 — agar ular flakon narxiga kirsa.' },
  }),
  'cost.packaging.filling': costSom('costPackaging', 1_000, {
    label: { ru: 'Розлив, за флакон', uz: 'Quyish, flakon uchun' },
    hint: {
      ru: 'Работа: наполнить и собрать один флакон.',
      uz: 'Ish: bitta flakonni toʻldirish va yigʻish.',
    },
  }),
  'cost.packaging.box10Ml': costSom('costPackaging', 5_000, {
    label: { ru: 'Коробка 10 мл', uz: '10 ml quti' },
  }),
  'cost.packaging.box30Ml': costSom('costPackaging', 5_000, {
    label: { ru: 'Коробка 30 мл', uz: '30 ml quti' },
  }),
  'cost.packaging.box50Ml': costSom('costPackaging', 5_000, {
    label: { ru: 'Коробка 50 мл', uz: '50 ml quti' },
  }),
  'cost.packaging.setBox5Ml': costSom('costPackaging', 5_000, {
    label: { ru: 'Коробка набора 5 × 5 мл', uz: '5 × 5 ml toʻplam qutisi' },
  }),
  'cost.packaging.setBox10Ml': costSom('costPackaging', 5_000, {
    label: { ru: 'Коробка набора 5 × 10 мл', uz: '5 × 10 ml toʻplam qutisi' },
    hint: {
      ru: 'Флаконы в наборе идут без своих коробок и открыток: на набор одна коробка и одна открытка.',
      uz: 'Toʻplamdagi flakonlar alohida quti va otkritkasiz: toʻplamga bitta quti va bitta otkritka.',
    },
  }),
  'cost.packaging.setBox30Ml': costSom('costPackaging', 5_000, {
    label: { ru: 'Коробка набора из флаконов 30 мл', uz: '30 ml flakonli toʻplam qutisi' },
    hint: {
      ru: 'Подарочная коробка набора, в котором флаконы по 30 мл (например, пара His & Hers). Цена пока ориентировочная: уточните.',
      uz: '30 ml flakonli toʻplamning sovgʻa qutisi (masalan, His & Hers juftligi). Narx hozircha taxminiy: aniqlashtiring.',
    },
  }),
  'cost.packaging.insert': costSom('costPackaging', 1_000, {
    label: { ru: 'Открытка с QR', uz: 'QR kodli otkritka' },
    hint: {
      ru: 'Одна во флаконе 10, 30 или 50 мл и одна в наборе.',
      uz: '10, 30 yoki 50 ml flakonda bitta va toʻplamda bitta.',
    },
  }),
  'cost.packaging.defectPercent': costPercent('costPackaging', 2, {
    label: { ru: 'Брак и бой, %', uz: 'Brak va sinish, %' },
    hint: {
      ru: 'Добавляется ко всей себестоимости флакона или набора.',
      uz: 'Flakon yoki toʻplam tannarxining hammasiga qoʻshiladi.',
    },
    max: 50,
  }),
  'cost.order.mailer': costSom('costOrder', 2_000, {
    label: { ru: 'Почтовый пакет BTS', uz: 'BTS pochta paketi' },
    hint: { ru: 'Упаковка одной посылки.', uz: 'Bitta posilka qadogʻi.' },
  }),
  'cost.order.btsCharge': costSom('costOrder', 25_000, {
    label: { ru: 'BTS берёт за посылку', uz: 'BTS posilka uchun oladi' },
    hint: {
      ru: 'Сколько платит магазин. Что платит покупатель, задаёт тариф доставки; с порога бесплатной доставки он не платит ничего.',
      uz: 'Doʻkon toʻlaydigan summa. Xaridor toʻlovini yetkazib berish tarifi belgilaydi; bepul yetkazib berish chegarasidan u hech narsa toʻlamaydi.',
    },
  }),
  'cost.order.adPerSale': costSom('costOrder', 3_000, {
    label: { ru: 'Реклама на одну продажу', uz: 'Bitta sotuvga reklama' },
  }),
  'cost.order.taxPercent': costPercent('costOrder', 1, {
    label: { ru: 'Налог, % от выручки', uz: 'Soliq, tushumdan %' },
  }),
  'cost.order.onlinePaymentPercent': costPercent('costOrder', 0, {
    label: { ru: 'Комиссия онлайн-оплаты, %', uz: 'Onlayn toʻlov komissiyasi, %' },
    hint: {
      ru: '0 — перевод на карту без комиссии.',
      uz: '0 — kartaga oʻtkazma komissiyasiz.',
    },
  }),
  'cost.order.uzumCommissionPercent': costPercent('costOrder', 20.5, {
    label: { ru: 'Комиссия Uzum, %', uz: 'Uzum komissiyasi, %' },
    hint: {
      ru: 'С продаж через Uzum Market; почтового пакета и доставки там нет.',
      uz: 'Uzum Market orqali sotuvlardan; u yerda pochta paketi va yetkazib berish yoʻq.',
    },
  }),
  'cost.order.giftSampleCount': {
    schema: z.number().int().min(0).max(1_000_000),
    default: 2_000,
    area: 'costOrder',
    unit: 'none',
    label: { ru: 'Пробников в подарок, шт.', uz: 'Sovgʻa namunalari, dona' },
    hint: {
      ru: 'Сколько пробников заложить в закупку.',
      uz: 'Xaridda nechta namuna hisobga olinadi.',
    },
  },
  'cost.order.giftSampleMl': {
    schema: z.number().int().min(1).max(5),
    default: 5,
    area: 'costOrder',
    unit: 'ml',
    label: { ru: 'Объём пробника', uz: 'Namuna hajmi' },
    hint: {
      ru: 'Используется только в себестоимости; пробник всегда 5 мл.',
      uz: 'Faqat tannarxda ishlatiladi; namuna har doim 5 ml.',
    },
  },
  /** The «Рентабельность» table flags a sale whose margin is under this (#77; the calculator's 15 %). */
  'cost.order.lowMarginPercent': costPercent('costOrder', 15, {
    label: { ru: 'Низкая маржа: ниже, %', uz: 'Past marja: quyida, %' },
    hint: {
      ru: 'В таблице рентабельности такие позиции отмечены.',
      uz: 'Rentabellik jadvalida bunday pozitsiyalar belgilanadi.',
    },
  }),
  // ---- Purchase planner (#78): the calculator's «Закупка» inputs. Gift samples, the ad per sale,
  // the dollar rate and the free-delivery threshold are the cost model's and pricing's own settings.
  'buy.oilKgPerFragrance': {
    schema: z.number().min(0).max(1000),
    default: 1,
    area: 'purchase',
    unit: 'none',
    label: { ru: 'Масла каждого аромата, кг', uz: 'Har bir hid uchun moy, kg' },
    hint: {
      ru: 'Для всех ароматов; отдельному аромату можно задать своё на странице «Закупка». 0 — не закупать.',
      uz: 'Barcha hidlar uchun; alohida hidga «Xarid» sahifasida oʻz qiymatini berish mumkin. 0 — xarid qilinmaydi.',
    },
  },
  'buy.share10Ml': costPercent('purchase', 30, {
    label: { ru: 'Разлив в 10 мл, % жидкости', uz: '10 ml ga quyish, suyuqlik %' },
    hint: {
      ru: 'Доли 10 / 30 / 50 мл считаются от их суммы, она не обязана быть 100.',
      uz: '10 / 30 / 50 ml ulushlari ularning yigʻindisidan hisoblanadi, 100 boʻlishi shart emas.',
    },
  }),
  'buy.share30Ml': costPercent('purchase', 40, {
    label: { ru: 'Разлив в 30 мл, % жидкости', uz: '30 ml ga quyish, suyuqlik %' },
  }),
  'buy.share50Ml': costPercent('purchase', 30, {
    label: { ru: 'Разлив в 50 мл, % жидкости', uz: '50 ml ga quyish, suyuqlik %' },
  }),
  'buy.avgDiscountPercent': costPercent('purchase', 15, {
    label: { ru: 'Средняя скидка с продаж, %', uz: 'Sotuvlardan oʻrtacha chegirma, %' },
    hint: {
      ru: 'Сколько в среднем теряете с цены из-за купонов, акций и распродаж.',
      uz: 'Kupon, aksiya va chegirmalar tufayli narxdan oʻrtacha qancha yoʻqotasiz.',
    },
  }),
  'buy.uzumSharePercent': costPercent('purchase', 30, {
    label: { ru: 'Доля продаж через Uzum, %', uz: 'Uzum orqali sotuvlar ulushi, %' },
  }),
  'buy.soldPercent': costPercent('purchase', 70, {
    label: {
      ru: 'Сколько закупки продастся за год, %',
      uz: 'Xaridning yil davomida necha foizi sotiladi, %',
    },
  }),
  'buy.staffCount': {
    schema: z.number().int().min(0).max(1000),
    default: 2,
    area: 'purchase',
    unit: 'none',
    label: { ru: 'Сотрудников', uz: 'Xodimlar soni' },
  },
  'buy.staffSalary': costSom('purchase', 3_000_000, {
    label: { ru: 'Зарплата одного, сум/мес', uz: 'Bittasining oyligi, soʻm/oy' },
  }),
  'buy.rent': costSom('purchase', 3_000_000, {
    label: { ru: 'Аренда склада, сум/мес', uz: 'Ombor ijarasi, soʻm/oy' },
  }),
  'buy.otherUsd': {
    schema: z.number().min(0).max(1_000_000),
    default: 300,
    area: 'purchase',
    unit: 'none',
    label: {
      ru: 'Прочее (серверы, программист), $/мес',
      uz: 'Boshqa (serverlar, dasturchi), $/oy',
    },
  },
  // ---- Bot and orders group
  // Orders group (spec Changes 2026-11-07). Null until the group is set up; the bot follows migrate_to_chat_id.
  'bot.groupChatId': {
    /** Telegram supergroup ids are negative (-100…). */
    schema: z.number().int().max(-1).nullable(),
    default: null,
    area: 'system',
    label: { ru: 'ID группы заказов', uz: 'Buyurtmalar guruhining ID raqami' },
    // The bot does not take the id when it is added to a group (it only follows a group that
    // becomes a supergroup), so the hint asks for it by hand.
    hint: {
      ru: 'Пусто, пока группа не подключена. Введите ID вручную: отрицательное число вида -1001234567890. Если группа станет супергруппой, бот обновит ID сам.',
      uz: 'Guruh ulanmaguncha boʻsh. ID ni qoʻlda kiriting: -1001234567890 kabi manfiy son. Guruh supergruppaga aylansa, bot ID ni oʻzi yangilaydi.',
    },
    hideBounds: true,
  },
  'bot.topics': {
    schema: z.object({
      orders: z.number().int().positive().nullable(),
      payments: z.number().int().positive().nullable(),
      reviews: z.number().int().positive().nullable(),
      system: z.number().int().positive().nullable(),
    }),
    default: { orders: null, payments: null, reviews: null, system: null },
    area: 'system',
    label: { ru: 'Темы группы заказов', uz: 'Buyurtmalar guruhi mavzulari' },
    hint: {
      ru: 'ID тем группы. Пусто, пока тема не создана.',
      uz: 'Guruh mavzularining ID raqamlari. Mavzu yaratilmaguncha boʻsh.',
    },
    fields: {
      orders: { ru: 'Заказы', uz: 'Buyurtmalar' },
      // The «Поступления» topic (spec Changes 2026-11-07): the userbot forwards Humo ➕ there (#19).
      payments: { ru: 'Поступления', uz: 'Tushumlar' },
      reviews: { ru: 'Отзывы', uz: 'Sharhlar' },
      system: { ru: 'Системные', uz: 'Tizim' },
    },
  },
  /**
   * The payment feed is down when the userbot's last heartbeat (it beats every minute) is older
   * than this: receipt timers pause and the owner is alerted once (ADR 0012, #36).
   */
  'payments.heartbeatStaleSeconds': {
    schema: z.number().int().min(120).max(3600),
    default: 300,
    area: 'system',
    unit: 'seconds',
    label: { ru: 'Юзербот молчит дольше', uz: 'Userbot jim turgan vaqt' },
    hint: {
      ru: 'Юзербот выходит на связь каждую минуту. Если его нет дольше этого срока, таймеры чеков встают на паузу и владелец получает предупреждение. Держите меньше времени ожидания перевода по чеку.',
      uz: 'Userbot har daqiqada aloqaga chiqadi. Bundan uzoqroq aloqa boʻlmasa, cheklar taymerlari pauzaga qoʻyiladi va egasi ogohlantiriladi. Chek boʻyicha oʻtkazmani kutish vaqtidan kamroq qiling.',
    },
  },
  /**
   * Humo is silent when no credit has arrived for this long while receipts wait (TZ §4 «Humo
   * молчит > 30 мин»): receipt timers pause and the owner is alerted once (ADR 0012, #36).
   */
  'payments.humoSilenceSeconds': {
    schema: z
      .number()
      .int()
      .min(5 * 60)
      .max(86_400),
    default: 30 * 60,
    area: 'system',
    unit: 'seconds',
    label: { ru: 'Humo молчит дольше', uz: 'Humo jim turgan vaqt' },
    hint: {
      ru: 'Если чеки ждут, а поступлений от Humo нет дольше этого срока, таймеры чеков встают на паузу и владелец получает предупреждение. Держите меньше времени ожидания перевода по чеку, иначе сбой Humo может отменить оплаченный заказ. 1 800 секунд = 30 минут.',
      uz: 'Cheklar kutib turgan, lekin Humo tushumlari bundan uzoqroq kelmasa, cheklar taymerlari pauzaga qoʻyiladi va egasi ogohlantiriladi. Chek boʻyicha oʻtkazmani kutish vaqtidan kamroq qiling, aks holda Humo nosozligi toʻlangan buyurtmani bekor qilishi mumkin. 1 800 soniya = 30 daqiqa.',
    },
  },
  /**
   * A receipt waiting (for its credit or for a person) longer than this alerts the owner, once per
   * receipt (TZ §6 «Чек не проверен > 15 мин», #36).
   */
  'payments.uncheckedReceiptAlertSeconds': {
    schema: z
      .number()
      .int()
      .min(60)
      .max(7 * 86_400),
    default: 15 * 60,
    area: 'system',
    unit: 'seconds',
    label: {
      ru: 'Предупреждать о непроверенном чеке через',
      uz: 'Tekshirilmagan chek haqida ogohlantirish',
    },
    hint: {
      ru: 'Если чек ждёт поступления или решения менеджера дольше этого срока, владелец получит одно предупреждение об этом чеке. 900 секунд = 15 минут.',
      uz: 'Chek tushumni yoki menejer qarorini bundan uzoqroq kutsa, egasi shu chek haqida bitta ogohlantirish oladi. 900 soniya = 15 daqiqa.',
    },
  },
  /** Telegram ids (owner, developer) who get alerts in DM as well as in the Системные topic. */
  'bot.alertRecipients': {
    schema: z.array(z.number().int().positive()),
    default: [] as number[],
    area: 'system',
    label: {
      ru: 'Кому присылать предупреждения в личные сообщения',
      uz: 'Ogohlantirishlar kimga shaxsiy xabarda yuborilsin',
    },
    hint: {
      ru: 'Telegram ID через запятую. Предупреждения приходят им в личные сообщения и в тему «Системные».',
      uz: 'Telegram ID raqamlari vergul bilan. Ogohlantirishlar ularga shaxsiy xabarda va «Tizim» mavzusida keladi.',
    },
  },
  // ---- Sign-in and sessions
  'auth.initDataMaxAgeSeconds': {
    schema: z.number().int().min(10).max(86_400),
    default: 300,
    area: 'auth',
    unit: 'seconds',
    label: { ru: 'Свежесть входа в приложение', uz: 'Ilovaga kirishning yangiligi' },
    hint: {
      ru: 'Подпись Telegram старше этого срока не принимается.',
      uz: 'Telegram imzosi bu muddatdan eski boʻlsa, qabul qilinmaydi.',
    },
  },
  'auth.initDataMaxFutureSkewSeconds': {
    schema: z.number().int().min(0).max(300),
    default: 30,
    area: 'auth',
    unit: 'seconds',
    label: {
      ru: 'Допуск расхождения часов при входе в приложение',
      uz: 'Ilovaga kirishda soat farqiga ruxsat',
    },
  },
  'auth.sessionTtlSeconds': {
    schema: z
      .number()
      .int()
      .min(60)
      .max(7 * 86_400),
    default: 3600,
    area: 'auth',
    unit: 'seconds',
    label: { ru: 'Срок сессии клиента', uz: 'Mijoz seansi muddati' },
  },
  'auth.loginWidgetMaxAgeSeconds': {
    schema: z.number().int().min(10).max(86_400),
    default: 300,
    area: 'auth',
    unit: 'seconds',
    label: { ru: 'Свежесть входа в панель', uz: 'Panelga kirishning yangiligi' },
  },
  'auth.loginWidgetMaxFutureSkewSeconds': {
    schema: z.number().int().min(0).max(300),
    default: 30,
    area: 'auth',
    unit: 'seconds',
    label: {
      ru: 'Допуск расхождения часов при входе в панель',
      uz: 'Panelga kirishda soat farqiga ruxsat',
    },
  },
  'auth.staffSessionTtlSeconds': {
    schema: z
      .number()
      .int()
      .min(300)
      .max(30 * 86_400),
    default: 7 * 86_400,
    area: 'auth',
    unit: 'seconds',
    label: { ru: 'Срок сессии сотрудника', uz: 'Xodim seansi muddati' },
  },
  'mcp.enabled': {
    schema: z.boolean(),
    default: true,
    area: 'auth',
    label: { ru: 'Доступ из Claude (MCP)', uz: 'Claude orqali kirish (MCP)' },
    hint: {
      ru: 'Выключено — Claude сразу теряет доступ к магазину; подключение и токены остаются',
      uz: 'Oʻchirilsa, Claude doʻkonga kirishni darhol yoʻqotadi; ulanish va tokenlar saqlanadi',
    },
  },
  'mcp.accessTokenTtlSeconds': {
    schema: z.number().int().min(300).max(86_400),
    default: 3_600,
    area: 'auth',
    unit: 'seconds',
    label: { ru: 'Срок токена доступа Claude', uz: 'Claude kirish tokeni muddati' },
  },
  'mcp.refreshTokenTtlDays': {
    schema: z.number().int().min(1).max(365),
    default: 30,
    area: 'auth',
    unit: 'days',
    label: {
      ru: 'Сколько Claude остаётся подключённым без входа',
      uz: 'Claude qayta kirmasdan qancha ulangan qoladi',
    },
  },
  'mcp.fileLinkTtlSeconds': {
    schema: z.number().int().min(300).max(86_400),
    default: 1_800,
    area: 'auth',
    unit: 'seconds',
    label: {
      ru: 'Срок ссылки Claude на загрузку и скачивание файла',
      uz: 'Claude fayl yuklash va yuklab olish havolasi muddati',
    },
  },
  // Staff sign-in by login and password (ADR 0038, #50)
  'auth.passwordMinLength': {
    schema: z.number().int().min(8).max(64),
    default: 8,
    area: 'auth',
    unit: 'count',
    label: { ru: 'Минимальная длина пароля сотрудника', uz: 'Xodim parolining eng kam uzunligi' },
    hint: {
      ru: 'В символах. Действует для новых паролей; уже заданные не меняются.',
      uz: 'Belgilarda. Yangi parollarga taʼsir qiladi; oldin oʻrnatilganlari oʻzgarmaydi.',
    },
  },
  'auth.passwordAttemptsPerLogin': {
    schema: z.number().int().min(3).max(100),
    default: 5,
    area: 'auth',
    unit: 'count',
    label: {
      ru: 'Неудачных попыток входа на один логин',
      uz: 'Bitta login uchun muvaffaqiyatsiz kirishlar',
    },
    hint: {
      ru: 'Столько неверных паролей подряд за окно ниже, и вход по этому логину закрывается на время блокировки.',
      uz: 'Quyidagi oyna ichida shuncha notoʻgʻri parol kiritilsa, bu login bilan kirish bloklash muddatiga yopiladi.',
    },
  },
  'auth.passwordAttemptsPerIp': {
    schema: z.number().int().min(3).max(1000),
    default: 20,
    area: 'auth',
    unit: 'count',
    label: {
      ru: 'Неудачных попыток входа с одного адреса',
      uz: 'Bitta manzildan muvaffaqiyatsiz kirishlar',
    },
    hint: {
      ru: 'С любых логинов вместе. Столько неверных паролей за окно ниже, и вход с этого IP-адреса закрывается на время блокировки.',
      uz: 'Barcha loginlar birga. Quyidagi oyna ichida shuncha notoʻgʻri parol kiritilsa, bu IP-manzildan kirish bloklash muddatiga yopiladi.',
    },
  },
  'auth.passwordAttemptWindowSeconds': {
    schema: z.number().int().min(60).max(86_400),
    default: 15 * 60,
    area: 'auth',
    unit: 'seconds',
    label: {
      ru: 'Окно подсчёта неудачных попыток',
      uz: 'Muvaffaqiyatsiz urinishlarni sanash oynasi',
    },
    hint: {
      ru: 'Ошибки старше этого срока не считаются. 900 секунд = 15 минут.',
      uz: 'Bu muddatdan eski xatolar hisobga olinmaydi. 900 soniya = 15 daqiqa.',
    },
  },
  'auth.passwordLockSeconds': {
    schema: z.number().int().min(60).max(86_400),
    default: 15 * 60,
    area: 'auth',
    unit: 'seconds',
    label: { ru: 'Блокировка входа после ошибок', uz: 'Xatolardan keyin kirishni bloklash' },
    hint: {
      ru: 'Сколько ждать, когда попытки кончились. Верный пароль в это время тоже не принимается.',
      uz: 'Urinishlar tugaganda qancha kutish kerak. Bu vaqtda toʻgʻri parol ham qabul qilinmaydi.',
    },
  },
  /** Profile photo changes (upload, Telegram photo, remove) one customer or staff member may make per hour (#67). */
  'photos.changesPerHour': {
    schema: z.number().int().min(1).max(100),
    default: 10,
    area: 'system',
    unit: 'count',
    label: { ru: 'Смен фото профиля в час', uz: 'Soatiga profil rasmini almashtirish' },
    hint: {
      ru: 'Сколько раз в час клиент или сотрудник может загрузить, взять из Telegram или убрать фото профиля. Дальше сервер отвечает «слишком часто».',
      uz: 'Mijoz yoki xodim soatiga necha marta profil rasmini yuklashi, Telegramdan olishi yoki olib tashlashi mumkin. Undan ortigʻiga server «juda tez-tez» deb javob beradi.',
    },
  },
  'auth.telegramLinkTtlSeconds': {
    schema: z.number().int().min(60).max(86_400),
    default: 10 * 60,
    area: 'auth',
    unit: 'seconds',
    label: {
      ru: 'Срок ссылки «Привязать Telegram»',
      uz: '«Telegramni bogʻlash» havolasining muddati',
    },
    hint: {
      ru: 'Ссылка из профиля сотрудника работает один раз и только этот срок. 600 секунд = 10 минут.',
      uz: 'Xodim profilidagi havola bir marta va faqat shu muddat ishlaydi. 600 soniya = 10 daqiqa.',
    },
  },
  // ---- Receipt AI (ADR 0013). Defaults tuned later on 20-30 real receipts with the eval script.
  /** Every predicate (is a receipt, amount, recipient) must reach this probability to confirm. */
  'ai.receipt.probabilityThreshold': {
    schema: z.number().min(0).max(1),
    default: 0.8,
    area: 'ai',
    unit: 'ratio',
    label: { ru: 'Порог уверенности ИИ по чеку', uz: 'Chek boʻyicha AI ishonch chegarasi' },
    hint: {
      ru: 'От 0 до 1. Каждая проверка (это чек, сумма, получатель) должна дойти до порога.',
      uz: '0 dan 1 gacha. Har bir tekshiruv (bu chek, summa, qabul qiluvchi) chegaraga yetishi kerak.',
    },
  },
  /** The receipt's date-time choice must reach this confidence (and not be "none of these"). */
  'ai.receipt.confidenceThreshold': {
    schema: z.number().min(0).max(1),
    default: 0.6,
    area: 'ai',
    unit: 'ratio',
    label: { ru: 'Порог выбора времени на чеке', uz: 'Chekdagi vaqtni tanlash chegarasi' },
    hint: {
      ru: 'От 0 до 1. Насколько ИИ должен быть уверен в выбранном времени.',
      uz: '0 dan 1 gacha. AI tanlangan vaqtga qanchalik ishonishi kerak.',
    },
  },
  /**
   * The lower time-choice threshold when the order has one candidate credit and no other order
   * could own that money. At or above the usual threshold it changes nothing.
   */
  'ai.receipt.soleCandidateConfidenceThreshold': {
    schema: z.number().min(0.3).max(1),
    default: 0.45,
    area: 'ai',
    unit: 'ratio',
    label: {
      ru: 'Порог выбора времени при одном поступлении',
      uz: 'Bitta tushumda vaqtni tanlash chegarasi',
    },
    hint: {
      ru: 'От 0,3 до 1. Пониженный порог: подходит одно поступление и другой заказ не мог его оплатить.',
      uz: '0,3 dan 1 gacha. Pasaytirilgan chegara: faqat bitta tushum mos kelsa va u boshqa buyurtmaniki boʻla olmasa.',
    },
  },
  /**
   * A cancelled unpaid order with the same Amount due, cancelled this long before the credit
   * arrived or later, still counts as its possible owner: no lower threshold then.
   */
  'ai.receipt.soleCandidateCancelledHours': {
    schema: z.number().int().min(1).max(720),
    default: 48,
    area: 'ai',
    unit: 'hours',
    label: {
      ru: 'Учитывать отменённые заказы с той же суммой',
      uz: 'Shu summali bekor buyurtmalarni hisobga olish',
    },
    hint: {
      ru: 'Часов до поступления денег. Такой неоплаченный заказ отключает пониженный порог.',
      uz: 'Pul tushishidan oldingi soatlar. Bunday toʻlanmagan buyurtma past chegarani oʻchiradi.',
    },
  },
  /**
   * A receipt is a repeat of another order's when its image's 64-bit perceptual hash (#28) differs
   * in at most this many bits (#36); null compares whole files (SHA-256) only. Off by default: the
   * hash is too coarse to tell two receipts of one bank app apart (spec Changes 2026-11-11, #36).
   */
  'receipts.duplicateImageDistance': {
    schema: z.number().int().min(0).max(16).nullable(),
    default: null,
    area: 'ai',
    unit: 'count',
    label: {
      ru: 'Повторный чек по похожему изображению',
      uz: 'Oʻxshash rasm boʻyicha takroriy chek',
    },
    hint: {
      ru: 'Пусто — повторным считается только тот же файл. Число от 0 до 16 — ещё и картинка, отличающаяся от чека другого заказа не больше чем на столько бит из 64. Включение в течение минуты проверит и чеки, которые уже ждут. Осторожно: чеки одного банковского приложения похожи между собой, и честный чек может уйти в «оплата не найдена».',
      uz: 'Boʻsh — faqat aynan oʻsha fayl takroriy hisoblanadi. 0 dan 16 gacha son — boshqa buyurtma chekidan 64 bitdan koʻpi bilan shuncha bitga farq qiladigan rasm ham. Yoqilgach, bir daqiqa ichida kutayotgan cheklar ham tekshiriladi. Ehtiyot boʻling: bitta bank ilovasining cheklari bir-biriga oʻxshaydi va halol chek «toʻlov topilmadi»ga tushishi mumkin.',
    },
  },
  /** «Подобрать аромат» (ADR 0066, TZ Etap 2 §2.1). Ships off; the owner switches it on. */
  'picker.enabled': {
    schema: z.boolean(),
    default: false,
    area: 'ai',
    label: { ru: 'Подбор аромата включён', uz: 'Atir tanlash yoqilgan' },
    hint: {
      ru: 'Пока выключен, в мини-аппе нет кнопки «Подобрать аромат».',
      uz: 'Oʻchiq boʻlsa, mini-ilovada «Atir tanlash» tugmasi koʻrinmaydi.',
    },
  },
  'picker.dailyLimit': {
    schema: z.number().int().min(1).max(1000),
    default: 20,
    area: 'ai',
    unit: 'count',
    label: { ru: 'Подборов в сутки на клиента', uz: 'Mijozga kuniga tanlovlar' },
    hint: {
      ru: 'Считаются запуск и каждое уточнение; сутки по Ташкенту.',
      uz: 'Boshlash va har bir aniqlashtirish hisoblanadi; sutka Toshkent boʻyicha.',
    },
  },
  'picker.chat.enabled': {
    schema: z.boolean(),
    default: false,
    area: 'ai',
    label: { ru: 'Бот отвечает на сообщения (ИИ)', uz: 'Bot xabarlarga javob beradi (SI)' },
    hint: {
      ru: 'Включено: текст, написанный боту, уходит в OpenAI. Выключено: только кнопки.',
      uz: 'Yoqilsa: botga yozilgan matn OpenAIʼga yuboriladi. Oʻchiq: faqat tugmalar.',
    },
  },
  'picker.chat.photos': {
    schema: z.boolean(),
    default: false,
    area: 'ai',
    label: { ru: 'ИИ смотрит фото в чате', uz: 'SI chatdagi rasmlarni koʻradi' },
    hint: {
      ru: 'Включено: фото, присланное в чат (бот и приложение), уходит в OpenAI и не сохраняется. Чеки по открытым заказам идут как раньше.',
      uz: 'Yoqilsa: chatga (bot va ilova) yuborilgan rasm OpenAIʼga yuboriladi va saqlanmaydi. Ochiq buyurtma cheklari avvalgidek ketadi.',
    },
  },
  'picker.chat.lateReceiptDays': {
    schema: z.number().int().min(0).max(30),
    default: 3,
    area: 'ai',
    unit: 'days',
    label: {
      ru: 'Дней после отмены фото считается чеком',
      uz: 'Bekor qilingandan keyin necha kun rasm chek hisoblanadi',
    },
    hint: {
      ru: 'Клиент мог оплатить поздно: пока не прошло столько дней после отмены заказа, его фото идёт как чек, а не в чат с ИИ.',
      uz: 'Mijoz kech toʻlagan boʻlishi mumkin: buyurtma bekor qilingach shuncha kun rasmi SI chatiga emas, chek sifatida qabul qilinadi.',
    },
  },
  'picker.chat.dailyMessages': {
    schema: z.number().int().min(1).max(1000),
    default: 30,
    area: 'ai',
    unit: 'count',
    label: {
      ru: 'Сообщений в чате бота в сутки на клиента',
      uz: 'Bot chatida mijozga kuniga xabarlar',
    },
    hint: {
      ru: 'Сколько сообщений клиента читает ИИ; дальше бот предлагает кнопки. Сутки по Ташкенту.',
      uz: 'Mijozning nechta xabarini SI oʻqiydi; undan keyin bot tugmalarni taklif qiladi. Sutka Toshkent boʻyicha.',
    },
  },
  'picker.maxClarifications': {
    schema: z.number().int().min(0).max(50),
    default: 5,
    area: 'ai',
    unit: 'count',
    label: { ru: 'Уточнений на один подбор', uz: 'Bitta tanlovga aniqlashtirishlar' },
  },
  'picker.monthlyBudget': {
    schema: z.number().int().min(0).max(1_000_000_000),
    default: 500_000,
    area: 'ai',
    unit: 'sum',
    label: { ru: 'Бюджет ИИ на месяц, сум', uz: 'Oylik sunʼiy intellekt byudjeti, soʻm' },
    hint: {
      ru: 'Дойдя до него, ИИ перестаёт писать «почему подходит» до 1-го числа; подбор работает.',
      uz: 'Unga yetganda 1-sanagacha SI izoh yozmaydi; tanlov ishlayveradi.',
    },
  },
  'picker.usdRate': {
    schema: z.number().int().min(1).max(1_000_000),
    default: 12_500,
    area: 'ai',
    unit: 'sum',
    label: { ru: 'Курс доллара для счёта ИИ, сум', uz: 'SI hisobi uchun dollar kursi, soʻm' },
    hint: {
      ru: 'Счёт OpenAI в долларах переводится в сумы по этому курсу.',
      uz: 'OpenAI hisobi dollarda; shu kurs bilan soʻmga oʻtkaziladi.',
    },
  },
  'picker.costPerCallSom': {
    schema: z.number().int().min(0).max(10_000_000),
    default: 40,
    area: 'ai',
    unit: 'sum',
    label: { ru: 'Цена одного вызова ИИ, сум', uz: 'Bitta SI chaqiruvi narxi, soʻm' },
    hint: {
      ru: 'Оценка; сверяйте со счётом провайдера и меняйте.',
      uz: 'Taxminiy; provayder hisobi bilan solishtirib oʻzgartiring.',
    },
  },
  'picker.budget.lowMax': {
    schema: z.number().int().min(0).max(MAX_PRICE),
    default: 120_000,
    area: 'ai',
    unit: 'sum',
    label: { ru: 'Бюджет «до»: потолок, сум', uz: '«Arzon» byudjet chegarasi, soʻm' },
    hint: {
      ru: 'Сравнивается с ценой 30 мл.',
      uz: '30 ml narxi bilan solishtiriladi.',
    },
  },
  'picker.budget.midMax': {
    schema: z.number().int().min(0).max(MAX_PRICE),
    default: 200_000,
    area: 'ai',
    unit: 'sum',
    label: { ru: 'Бюджет «средний»: потолок, сум', uz: '«Oʻrta» byudjet chegarasi, soʻm' },
    hint: {
      ru: 'Сравнивается с ценой 30 мл.',
      uz: '30 ml narxi bilan solishtiriladi.',
    },
  },
  'picker.ai.timeoutMs': {
    schema: z.number().int().min(500).max(60_000),
    default: 8000,
    area: 'ai',
    unit: 'ms',
    label: { ru: 'Сколько ждать ИИ при подборе', uz: 'Tanlashda SI javobini qancha kutish' },
    hint: {
      ru: 'По истечении подбор показывается без текста.',
      uz: 'Vaqt tugasa, tanlov matnsiz koʻrsatiladi.',
    },
  },
  /** Per-call timeouts; on expiry TypeSafe falls back to OpenAI, OpenAI means "failed". */
  'ai.receipt.typesafeTimeoutMs': {
    schema: z.number().int().min(1000).max(120_000),
    default: 20_000,
    area: 'ai',
    unit: 'ms',
    label: {
      ru: 'Сколько ждать основную проверку чека',
      uz: 'Asosiy tekshiruvni qancha kutish',
    },
    hint: {
      ru: 'По истечении чек передаётся запасной проверке.',
      uz: 'Vaqt tugasa, chek zaxira tekshiruvga oʻtadi.',
    },
  },
  'ai.receipt.openaiTimeoutMs': {
    schema: z.number().int().min(1000).max(120_000),
    default: 30_000,
    area: 'ai',
    unit: 'ms',
    label: { ru: 'Сколько ждать запасную проверку', uz: 'Zaxira tekshiruvni qancha kutish' },
    hint: {
      ru: 'По истечении проверка считается неудавшейся.',
      uz: 'Vaqt tugasa, tekshiruv muvaffaqiyatsiz hisoblanadi.',
    },
  },
  // ---- Search (ADR 0019)
  /** Ranking weights of the trigram score: name and aliases, original brand, notes, family. */
  'search.weights': {
    schema: z.object({
      name: z.number().min(0).max(100),
      brand: z.number().min(0).max(100),
      notes: z.number().min(0).max(100),
      family: z.number().min(0).max(100),
      /** Added to a fragrance whose card key notes contain the query word, within its tier. */
      keyNotes: z.number().min(0).max(100),
    }),
    default: { name: 3, brand: 1.5, notes: 1, family: 1, keyNotes: 10 },
    area: 'search',
    label: { ru: 'Вес совпадений в поиске', uz: 'Qidiruvda mosliklar vazni' },
    hint: {
      ru: 'От 0 до 100. Чем больше вес поля, тем выше аромат, совпавший в этом поле.',
      uz: '0 dan 100 gacha. Maydon vazni qancha katta boʻlsa, shu maydonda mos kelgan atir shuncha yuqorida.',
    },
    fields: {
      name: { ru: 'Название и псевдонимы', uz: 'Nomi va taxalluslar' },
      brand: { ru: 'Бренд', uz: 'Brend' },
      notes: { ru: 'Ноты', uz: 'Notalar' },
      family: { ru: 'Семейство', uz: 'Oila' },
      keyNotes: { ru: 'Три ключевые ноты', uz: 'Uchta asosiy nota' },
    },
  },
  /** A field only counts when its trigram word similarity with the query reaches this (0..1). */
  'search.minSimilarity': {
    schema: z.number().min(0).max(1),
    default: 0.3,
    area: 'search',
    unit: 'ratio',
    label: { ru: 'Порог похожести в поиске', uz: 'Qidiruvda oʻxshashlik chegarasi' },
    hint: {
      ru: 'От 0 до 1. Чем выше порог, тем меньше опечаток прощает поиск.',
      uz: '0 dan 1 gacha. Chegara qancha baland boʻlsa, qidiruv shuncha kam xatoni kechiradi.',
    },
  },
  /** Suggestions and results start at this many characters. */
  'search.minQueryLength': {
    schema: z.number().int().min(1).max(10),
    default: 2,
    area: 'search',
    label: { ru: 'С какой буквы искать', uz: 'Nechanchi harfdan qidiriladi' },
    hint: {
      ru: 'Подсказки и результаты появляются, когда введено столько букв.',
      uz: 'Shuncha harf kiritilganda takliflar va natijalar chiqadi.',
    },
  },
  'search.suggestLimit': {
    schema: z.number().int().min(1).max(20),
    default: 5,
    area: 'search',
    label: { ru: 'Сколько подсказок показывать', uz: 'Nechta taklif koʻrsatiladi' },
    hint: {
      ru: 'Подсказки под полем поиска, пока клиент печатает.',
      uz: 'Mijoz yozayotganda qidiruv maydoni ostidagi takliflar.',
    },
  },
  'search.resultsLimit': {
    schema: z.number().int().min(1).max(100),
    default: 30,
    area: 'search',
    label: { ru: 'Сколько результатов показывать', uz: 'Nechta natija koʻrsatiladi' },
    hint: {
      ru: 'Карточки ароматов, когда клиент отправил запрос.',
      uz: 'Mijoz soʻrovni yuborganda chiqadigan atir kartochkalari.',
    },
  },
  // ---- Background jobs
  /** A queued outbox row that was not sent within this window is handed to the queue again. */
  'outbox.requeueAfterSeconds': {
    schema: z.number().int().min(30).max(86_400),
    default: 300,
    area: 'worker',
    unit: 'seconds',
    label: {
      ru: 'Повторная отправка сообщений из очереди',
      uz: 'Navbatdagi xabarlarni qayta yuborish',
    },
    hint: {
      ru: 'Сообщение, не ушедшее за это время, ставится в очередь снова.',
      uz: 'Shu vaqt ichida ketmagan xabar navbatga qayta qoʻyiladi.',
    },
  },
  /** After this many consecutive failed ticks a sweep alerts the owner once (not every minute). */
  'worker.sweepFailureAlertAfter': {
    schema: z.number().int().min(1).max(1000),
    default: 3,
    area: 'worker',
    unit: 'count',
    label: { ru: 'Сбоев подряд до предупреждения', uz: 'Ogohlantirishgacha ketma-ket nosozliklar' },
    hint: {
      ru: 'Фоновая проверка предупредит владельца один раз после стольких неудач подряд.',
      uz: 'Fon tekshiruvi shuncha ketma-ket muvaffaqiyatsizlikdan keyin egasini bir marta ogohlantiradi.',
    },
  },
  // ---- Reviews (#41, spec Changes 2026-11-11)
  /** A review request goes to the shopper this long after «Доставлен», once. */
  'reviews.requestDelayHours': {
    schema: z.number().int().min(1).max(720),
    default: 24,
    area: 'shop',
    unit: 'none',
    label: { ru: 'Запрос отзыва через, часов', uz: 'Sharh soʻrovi necha soatdan keyin' },
    hint: {
      ru: 'Через сколько часов после статуса «Доставлен» бот один раз спросит «Как вам заказ?».',
      uz: 'Buyurtma «Yetkazildi» boʻlgandan necha soat keyin bot bir marta «Buyurtma sizga qanday?» deb soʻraydi.',
    },
  },
  /** Ratings up to this go straight to the «Отзывы» topic of the orders group. */
  'reviews.lowRatingMax': {
    schema: z.number().int().min(1).max(4),
    default: 3,
    area: 'shop',
    unit: 'none',
    label: { ru: 'Низкая оценка: до', uz: 'Past baho: gacha' },
    hint: {
      ru: 'Оценки до этого числа включительно попадают в тему «Отзывы» группы заказов, чтобы менеджер связался с покупателем.',
      uz: 'Shu songacha (shu son ham) baholar buyurtmalar guruhining «Sharhlar» mavzusiga tushadi, menejer xaridor bilan bogʻlanadi.',
    },
  },
  /** Photos a shopper may add to a review; 0 turns the photo step off. The size cap is the receipt's (`receipts.maxUploadMb`). */
  'reviews.maxPhotos': {
    schema: z.number().int().min(0).max(5),
    default: 3,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Фото в отзыве, не больше', uz: 'Sharhdagi rasmlar, koʻpi bilan' },
    hint: {
      ru: 'Сколько фото покупатель может добавить к отзыву. 0 отключает фото. Размер файла ограничен настройкой «Размер файла чека».',
      uz: 'Xaridor sharhga nechta rasm qoʻsha oladi. 0 rasmlarni oʻchiradi. Fayl hajmi «Chek faylining hajmi» sozlamasi bilan cheklanadi.',
    },
  },
  /**
   * The admin Home counts a finished review that nobody published or hid as waiting for this many
   * days after the customer finished it; one staff choose not to publish drops out after it (#48).
   */
  'reviews.homeQueueDays': {
    schema: z.number().int().min(1).max(60),
    default: 7,
    area: 'shop',
    unit: 'days',
    label: { ru: 'Отзыв ждёт решения на главной', uz: 'Sharh bosh sahifada qaror kutadi' },
    hint: {
      ru: 'Сколько дней после того, как покупатель закончил отзыв, он стоит в строке «Отзывы» на главной панели, пока его не опубликуют или не скроют. Неопубликованный отзыв после этого срока остаётся в разделе «Отзывы».',
      uz: 'Xaridor sharhni tugatgandan keyin u necha kun panel bosh sahifasidagi «Sharhlar» qatorida turadi, toki uni eʼlon qilishmaguncha yoki yashirishmaguncha. Bu muddatdan keyin eʼlon qilinmagan sharh «Sharhlar» boʻlimida qoladi.',
    },
  },
  'reviews.commentMaxLength': {
    schema: z.number().int().min(50).max(3000),
    default: 1000,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Длина комментария к отзыву', uz: 'Sharh izohining uzunligi' },
    hint: {
      ru: 'Сколько символов может быть в комментарии покупателя.',
      uz: 'Xaridor izohida nechta belgi boʻlishi mumkin.',
    },
  },
  /** An unfinished review (comment or photos still open) is closed after this long without a message. */
  'reviews.idleFinishMinutes': {
    schema: z.number().int().min(5).max(1440),
    default: 60,
    area: 'shop',
    unit: 'none',
    label: {
      ru: 'Завершить отзыв без ответа через, минут',
      uz: 'Javobsiz sharhni yakunlash, daqiqa',
    },
    hint: {
      ru: 'Если покупатель оценил заказ, но не написал комментарий и не нажал «Готово», отзыв закрывается сам, и низкая оценка уходит менеджерам.',
      uz: 'Xaridor buyurtmani baholab, izoh yozmasa va «Tayyor» tugmasini bosmasa, sharh oʻzi yopiladi va past baho menejerlarga yuboriladi.',
    },
  },
  /** How many of the latest published reviews the product card shows. */
  'reviews.cardLimit': {
    schema: z.number().int().min(1).max(20),
    default: 5,
    area: 'shop',
    unit: 'count',
    label: { ru: 'Отзывов на карточке', uz: 'Kartochkadagi sharhlar' },
    hint: {
      ru: 'Сколько последних опубликованных отзывов показывает карточка аромата или набора. Средняя оценка считается по всем.',
      uz: 'Ifor yoki toʻplam kartochkasi nechta soʻnggi eʼlon qilingan sharhni koʻrsatadi. Oʻrtacha baho hammasi boʻyicha hisoblanadi.',
    },
  },
  /** Seconds without a worker tick before the API alerts (ADR 0036). */
  'ops.workerSilentSeconds': {
    schema: z.number().int().min(60).max(3600),
    default: 180,
    area: 'worker',
    unit: 'seconds',
    label: {
      ru: 'Тишина фонового сервиса до тревоги',
      uz: 'Fon xizmati jim turganda ogohlantirish',
    },
    hint: {
      ru: 'Фоновый сервис отмечается каждую минуту. Если его нет дольше этого срока, владелец и разработчик получают сообщение один раз, и ещё одно, когда сервис вернётся.',
      uz: 'Fon xizmati har daqiqada belgi qoldiradi. Bundan uzoq jim tursa, egasi va dasturchi bir marta xabar oladi, xizmat qaytganda yana bir marta.',
    },
  },
  /** Seconds without a successful backup report before the API alerts (ADR 0036): 26 h covers a daily run plus slack. */
  'ops.backupStaleSeconds': {
    schema: z.number().int().min(3600).max(604_800),
    default: 93_600,
    area: 'system',
    unit: 'seconds',
    label: { ru: 'Бэкапа нет дольше', uz: 'Zaxira nusxasi boʻlmagan muddat' },
    hint: {
      ru: 'Бэкап отчитывается раз в сутки. Если отчёта нет дольше этого срока, владелец и разработчик получают сообщение один раз.',
      uz: 'Zaxira nusxasi kuniga bir marta hisobot beradi. Hisobot bundan uzoq boʻlmasa, egasi va dasturchi bir marta xabar oladi.',
    },
  },
  /** Developer's Telegram chat id: gets the first occurrence of every new error (ADR 0036). Null = nobody. */
  'ops.developerChatId': {
    schema: z.number().int().min(1).nullable(),
    default: null,
    area: 'system',
    label: { ru: 'Telegram ID разработчика', uz: 'Dasturchining Telegram ID raqami' },
    hint: {
      ru: 'Сюда приходит сообщение о каждой новой ошибке сервера (без персональных данных) и тревога, если фоновый сервис замолчал. Пусто, пока не задан.',
      uz: 'Serverning har bir yangi xatosi (shaxsiy maʼlumotlarsiz) va fon xizmati jim qolgani haqidagi ogohlantirish shu yerga keladi. Belgilanmaguncha boʻsh.',
    },
    hideBounds: true,
  },
  // ---- Messaging
  // ---- Smart notifications (TZ Etap 2 §2.8, ADR 0054)
  'notifications.limitPerDay': {
    schema: z.number().int().min(1).max(10),
    default: 1,
    area: 'messaging',
    unit: 'count',
    label: { ru: 'Маркетинговых сообщений в день', uz: 'Kuniga marketing xabarlari' },
    hint: {
      ru: 'Одному клиенту. Сообщения о заказе не считаются.',
      uz: 'Bitta mijozga. Buyurtma xabarlari hisoblanmaydi.',
    },
  },
  'notifications.limitPerWeek': {
    schema: z.number().int().min(1).max(50),
    default: 3,
    area: 'messaging',
    unit: 'count',
    label: { ru: 'Маркетинговых сообщений в неделю', uz: 'Haftasiga marketing xabarlari' },
    hint: {
      ru: 'Одному клиенту, за последние 7 дней.',
      uz: 'Bitta mijozga, oxirgi 7 kun uchun.',
    },
  },
  'notifications.quietFromHour': {
    schema: z.number().int().min(0).max(23),
    default: 10,
    area: 'messaging',
    unit: 'hours',
    label: { ru: 'Сообщения не раньше, час', uz: 'Xabarlar shu soatdan oldin emas' },
    hint: {
      ru: 'Час по Ташкенту. Сообщение, запланированное на ночь, уходит в этот час.',
      uz: 'Toshkent vaqti bilan soat. Tunga rejalashtirilgan xabar shu soatda ketadi.',
    },
  },
  'notifications.quietToHour': {
    schema: z.number().int().min(1).max(24),
    default: 21,
    area: 'messaging',
    unit: 'hours',
    label: { ru: 'Сообщения не позже, час', uz: 'Xabarlar shu soatdan keyin emas' },
    hint: {
      ru: 'Час по Ташкенту: после него сообщения ждут следующего утра.',
      uz: 'Toshkent vaqti bilan soat: undan keyin xabarlar ertasi tongni kutadi.',
    },
  },
  'notifications.maxLateHours': {
    schema: z.number().int().min(1).max(720),
    default: 48,
    area: 'messaging',
    unit: 'hours',
    label: { ru: 'Сообщение устаревает через, часов', uz: 'Xabar necha soatdan keyin eskiradi' },
    hint: {
      ru: 'Если из-за лимита или ночи сообщение ждало дольше, оно не отправляется.',
      uz: 'Limit yoki tun sababli xabar bundan uzoq kutsa, yuborilmaydi.',
    },
  },
  'notifications.firstOrder.enabled': {
    schema: z.boolean(),
    default: false,
    area: 'messaging',
    unit: 'none',
    label: { ru: 'Сообщение «Первый заказ»', uz: '«Birinchi buyurtma» xabari' },
    hint: {
      ru: 'Выключено по умолчанию. После включения сообщение получают только те, у кого событие произошло после этого момента: старая база не получит всё сразу.',
      uz: 'Odatda oʻchiq. Yoqilgandan keyin xabarni faqat shundan keyin hodisa yuz bergan mijozlar oladi: eski baza birdaniga olmaydi.',
    },
  },
  'notifications.firstOrder.delayHours': {
    schema: z.number().int().min(1).max(720),
    default: 24,
    area: 'messaging',
    unit: 'hours',
    label: {
      ru: '«Первый заказ»: через сколько часов',
      uz: '«Birinchi buyurtma»: necha soatdan keyin',
    },
    hint: {
      ru: 'После регистрации, если нет заказа. Напоминает о приветственных баллах.',
      uz: 'Roʻyxatdan oʻtgandan keyin, buyurtma boʻlmasa. Xush kelibsiz ballarini eslatadi.',
    },
  },
  'notifications.cart.enabled': {
    schema: z.boolean(),
    default: false,
    area: 'messaging',
    unit: 'none',
    label: { ru: 'Сообщение «Брошенная корзина»', uz: '«Tashlab ketilgan savat» xabari' },
    hint: {
      ru: 'Выключено по умолчанию. После включения сообщение получают только те, у кого событие произошло после этого момента: старая база не получит всё сразу.',
      uz: 'Odatda oʻchiq. Yoqilgandan keyin xabarni faqat shundan keyin hodisa yuz bergan mijozlar oladi: eski baza birdaniga olmaydi.',
    },
  },
  'notifications.cart.firstDelayHours': {
    schema: z.number().int().min(1).max(720),
    default: 3,
    area: 'messaging',
    unit: 'hours',
    label: {
      ru: '«Корзина»: первое сообщение через, часов',
      uz: '«Savat»: birinchi xabar necha soatdan keyin',
    },
    hint: {
      ru: 'С последнего изменения корзины.',
      uz: 'Savat oxirgi marta oʻzgargandan boshlab.',
    },
  },
  'notifications.cart.repeatDelayHours': {
    schema: z.number().int().min(1).max(720),
    default: 24,
    area: 'messaging',
    unit: 'hours',
    label: { ru: '«Корзина»: повтор через, часов', uz: '«Savat»: takror necha soatdan keyin' },
    hint: {
      ru: 'После первого сообщения, если корзина не менялась.',
      uz: 'Birinchi xabardan keyin, savat oʻzgarmagan boʻlsa.',
    },
  },
  'notifications.setToBottle.enabled': {
    schema: z.boolean(),
    default: false,
    area: 'messaging',
    unit: 'none',
    label: { ru: 'Сообщение «Набор → флакон»', uz: '«Toʻplam → flakon» xabari' },
    hint: {
      ru: 'Выключено по умолчанию. После включения сообщение получают только те, у кого событие произошло после этого момента: старая база не получит всё сразу.',
      uz: 'Odatda oʻchiq. Yoqilgandan keyin xabarni faqat shundan keyin hodisa yuz bergan mijozlar oladi: eski baza birdaniga olmaydi.',
    },
  },
  'notifications.setToBottle.delayDays': {
    schema: z.number().int().min(1).max(60),
    default: 7,
    area: 'messaging',
    unit: 'days',
    label: {
      ru: '«Набор → флакон»: через сколько дней',
      uz: '«Toʻplam → flakon»: necha kundan keyin',
    },
    hint: {
      ru: 'После доставки набора. Спрашивает, какой аромат понравился.',
      uz: 'Toʻplam yetkazilgandan keyin. Qaysi ifor yoqqanini soʻraydi.',
    },
  },
  'notifications.repeat.enabled': {
    schema: z.boolean(),
    default: false,
    area: 'messaging',
    unit: 'none',
    label: { ru: 'Сообщение «Пора пополнить?»', uz: '«Toʻldirish vaqti emasmi?» xabari' },
    hint: {
      ru: 'Выключено по умолчанию. После включения сообщение получают только те, у кого событие произошло после этого момента: старая база не получит всё сразу.',
      uz: 'Odatda oʻchiq. Yoqilgandan keyin xabarni faqat shundan keyin hodisa yuz bergan mijozlar oladi: eski baza birdaniga olmaydi.',
    },
  },
  'notifications.repeat.days10': {
    schema: z.number().int().min(1).max(365),
    default: 20,
    area: 'messaging',
    unit: 'days',
    label: {
      ru: '«Пора пополнить?»: после 10 мл, дней',
      uz: '«Toʻldirish vaqti»: 10 ml dan keyin, kun',
    },
    hint: {
      ru: 'После доставки заказа с флаконом 10 мл, если нового заказа нет.',
      uz: '10 ml flakonli buyurtma yetkazilgandan keyin, yangi buyurtma boʻlmasa.',
    },
  },
  'notifications.repeat.days30': {
    schema: z.number().int().min(1).max(365),
    default: 60,
    area: 'messaging',
    unit: 'days',
    label: {
      ru: '«Пора пополнить?»: после 30/50 мл, дней',
      uz: '«Toʻldirish vaqti»: 30/50 ml dan keyin, kun',
    },
    hint: {
      ru: 'После доставки заказа с флаконом 30 или 50 мл, если нового заказа нет.',
      uz: '30 yoki 50 ml flakonli buyurtma yetkazilgandan keyin, yangi buyurtma boʻlmasa.',
    },
  },
  /** Broadcast sends per second. Telegram allows about 30 per second to different chats, so 25 is the ceiling (ADR 0021). Read when the worker starts. */
  'broadcast.sendRatePerSecond': {
    schema: z.number().int().min(1).max(25),
    default: 25,
    area: 'messaging',
    unit: 'perSecond',
    label: { ru: 'Скорость рассылки', uz: 'Xabar yuborish tezligi' },
    hint: {
      ru: 'Сколько сообщений в секунду уходит клиентам при рассылке. Telegram не принимает больше 30, поэтому предел 25. Применяется после перезапуска сервиса.',
      uz: 'Ommaviy xabarda mijozlarga soniyasiga nechta xabar ketadi. Telegram 30 tadan ortiq qabul qilmaydi, shuning uchun chegara 25. Xizmat qayta ishga tushirilgach qoʻllanadi.',
    },
  },
} as const satisfies Record<string, SettingDefinition>;

export type SettingKey = keyof typeof settingDefinitions;
export type SettingValue<K extends SettingKey> = z.infer<(typeof settingDefinitions)[K]['schema']>;
export const settingKeys = Object.keys(settingDefinitions) as SettingKey[];

/** One registry entry typed for generic code (the admin page, `displayValue`): schema, default and metadata. */
export function settingMeta(key: SettingKey): SettingDefinition {
  return settingDefinitions[key] as SettingDefinition;
}
