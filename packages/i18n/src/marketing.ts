import { defineMessages } from './define';

/**
 * The shop's own-initiative bot messages (TZ Etap 2 §2.8, ADR 0054): the default wording of each
 * scenario, which the owner may replace in the admin («Уведомления»). A word of the original brand
 * is never named here; the tone is «вы» / «siz». Keys must match in both languages.
 */
export const marketingMessages = defineMessages(
  {
    marketing: {
      firstOrder: {
        text: 'У вас {amount} на счёте. Подберите аромат или начните с набора 5 × 5 мл.',
        pick: 'Подобрать аромат',
        set5: 'Набор 5 × 5 мл',
      },
      cart: {
        first: 'Вы оставили в корзине: {items}. Оформим заказ?',
        repeat: 'Ваша корзина всё ещё ждёт: {items}.',
        checkout: 'Оформить',
        more: 'и ещё {n}',
      },
      setToBottle: {
        text: 'Какой аромат из набора понравился вам больше всего? Покажем его в полном флаконе.',
        answered: 'Хороший выбор: {name}. Ваш аромат в полном флаконе ждёт здесь.',
        open: 'Открыть аромат',
      },
      repeat: {
        text: 'Пора пополнить? Ваш любимый аромат ждёт.',
        reorder: 'Заказать снова',
      },
      optOut: 'Не присылать предложения',
      optedOut: 'Хорошо, предложений не будет. Сообщения о заказах придут как обычно.',
      optedIn: 'Готово, предложения снова будут приходить.',
      admin: {
        title: 'Уведомления',
        description:
          'Что бот присылает клиентам сам. Включается и настраивается в настройках; здесь видно, сколько ушло, и можно заменить текст.',
        settingsLink: 'Открыть настройки',
        limits: 'Не больше {day} в день и {week} в неделю, с {from}:00 до {to}:00 по Ташкенту.',
        optedOut: 'Отказались от предложений: {n}',
        on: 'Включено',
        off: 'Выключено',
        since: 'с {date}',
        sent7d: 'За 7 дней',
        sentTotal: 'Всего',
        pending: 'Ждут',
        dropped: 'Сняты',
        text: 'Текст',
        textRu: 'Русский',
        textUz: 'Узбекский',
        textHint: 'Можно использовать {amount}, {items}, {name}: они заменятся на значения.',
        save: 'Сохранить',
        reset: 'Вернуть стандартный',
        custom: 'Ваш текст',
        standard: 'Стандартный текст',
        saved: 'Сохранено',
        failed: 'Не получилось сохранить',
        scenario: {
          first_order: 'Первый заказ',
          abandoned_cart: 'Брошенная корзина',
          set_to_bottle: 'Набор → флакон',
          repeat_order: 'Пора пополнить',
          certificate_expiring: 'Сертификат скоро закончится',
          points_expiring: 'Баллы скоро сгорят',
          tier_change: 'Новый уровень в Клубе',
        },
      },
      profile: {
        row: 'Предложения от LUMMI',
        hint: 'Напоминания и подборки в боте. Сообщения о заказах приходят всегда.',
        on: 'Да',
        off: 'Нет',
      },
    },
  },
  {
    marketing: {
      firstOrder: {
        text: 'Hisobingizda {amount} bor. Iforni tanlang yoki 5 × 5 ml toʻplamdan boshlang.',
        pick: 'Ifor tanlash',
        set5: '5 × 5 ml toʻplam',
      },
      cart: {
        first: 'Savatda qoldirdingiz: {items}. Buyurtma beramizmi?',
        repeat: 'Savatingiz hamon kutyapti: {items}.',
        checkout: 'Buyurtma berish',
        more: 'va yana {n} ta',
      },
      setToBottle: {
        text: 'Toʻplamdagi qaysi ifor sizga koʻproq yoqdi? Uni toʻliq flakonda koʻrsatamiz.',
        answered: 'Yaxshi tanlov: {name}. Sevimli iforingiz toʻliq flakonda shu yerda kutyapti.',
        open: 'Iforni ochish',
      },
      repeat: {
        text: 'Toʻldirish vaqti boʻlmadimi? Sevimli iforingiz kutyapti.',
        reorder: 'Yana buyurtma berish',
      },
      optOut: 'Takliflarni yubormang',
      optedOut: 'Xop, takliflar yuborilmaydi. Buyurtma xabarlari odatdagidek keladi.',
      optedIn: 'Tayyor, takliflar yana keladi.',
      admin: {
        title: 'Bildirishnomalar',
        description:
          'Bot mijozlarga oʻzi yuboradigan xabarlar. Sozlamalarda yoqiladi va sozlanadi; bu yerda nechta ketgani koʻrinadi va matnni almashtirish mumkin.',
        settingsLink: 'Sozlamalarni ochish',
        limits:
          'Kuniga {day} tadan, haftasiga {week} tadan koʻp emas, Toshkent vaqti bilan {from}:00 dan {to}:00 gacha.',
        optedOut: 'Takliflardan voz kechganlar: {n}',
        on: 'Yoqilgan',
        off: 'Oʻchiq',
        since: '{date} dan',
        sent7d: '7 kunda',
        sentTotal: 'Jami',
        pending: 'Kutmoqda',
        dropped: 'Bekor qilingan',
        text: 'Matn',
        textRu: 'Ruscha',
        textUz: 'Oʻzbekcha',
        textHint: '{amount}, {items}, {name} dan foydalanish mumkin: ular qiymatga almashadi.',
        save: 'Saqlash',
        reset: 'Standart matnga qaytarish',
        custom: 'Sizning matningiz',
        standard: 'Standart matn',
        saved: 'Saqlandi',
        failed: 'Saqlab boʻlmadi',
        scenario: {
          first_order: 'Birinchi buyurtma',
          abandoned_cart: 'Tashlab ketilgan savat',
          set_to_bottle: 'Toʻplam → flakon',
          repeat_order: 'Toʻldirish vaqti',
          certificate_expiring: 'Sertifikat tugayapti',
          points_expiring: 'Ballar yonib ketmoqda',
          tier_change: 'Klubda yangi daraja',
        },
      },
      profile: {
        row: 'LUMMI takliflari',
        hint: 'Botdagi eslatma va tavsiyalar. Buyurtma xabarlari doim keladi.',
        on: 'Ha',
        off: 'Yoʻq',
      },
    },
  },
);
