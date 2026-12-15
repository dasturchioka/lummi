import { defineMessages } from './define';
import { fill } from './fill';
import type { Language } from './language';
import { ordersMessages } from './orders';

/** Bot messages. Import from `@lummi/i18n/bot`; the Mini App never bundles them. Keys must match in both languages or typecheck fails. */
export const botMessages = defineMessages(
  {
    bot: {
      greeting:
        'Добро пожаловать в LUMMI.\nExtrait de Parfum по мотивам известных ароматов. Откройте магазин и выберите свой.',
      picker: {
        button: '✨ Подобрать аромат',
        hello:
          'Здравствуйте! Я помогу выбрать аромат LUMMI. Ответьте на пять вопросов, и я покажу три подходящих.',
        inspired: 'по мотивам {brand}',
        after: 'Понравилось что-нибудь? Напишите, что изменить, или нажмите кнопку.',
        afterButtons: 'Понравилось что-нибудь? Если хотите другое, нажмите кнопку.',
        sizeLine: '{ml} мл — {price}',
        priceLine: '{name}: {sizes}',
        setLine: 'Набор «{name}» — {price}',
        deliveryLine:
          'Доставка BTS — {fee} (в некоторых регионах отличается), от {from} бесплатно.',
        soldOutNow: 'сейчас нет в наличии',
        card: '{name} — по мотивам {brand}. {description} Ноты: {notes}. Стойкость {longevity}. Когда носить: {when}',
        chatGreeting:
          'Здравствуйте! Добро пожаловать в LUMMI 🤍\nРасскажите, какой аромат вы ищете: себе или в подарок?',
        manager: 'С этим поможет менеджер: {manager}',
        other: 'Я помогаю только с выбором аромата. Расскажите, какой запах вам нравится?',
        /** Instead of a line already said in this talk. */
        photoFailed:
          'Не получилось открыть фото. Пришлите его ещё раз или напишите название аромата.',
        again1: 'Давайте зайдём с другой стороны: вы выбираете аромат себе или в подарок?',
        again2: 'Подскажите, что вам ближе: свежее и лёгкое или тёплое и сладкое?',
        again3: 'Вспомните аромат, который вам когда-то понравился. Каким он был?',
        buttons: 'Давайте подберём по кнопкам, так будет быстрее.',
        /** In the Mini App's advisor chat, when the AI cannot answer: the five-question survey is the way on. */
        advisorSurvey: 'Давайте подберём по вопросам, так будет быстрее.',
      },
      openShop: 'Открыть магазин',
      /**
       * The bot's own profile in Telegram, set at start (apps/api bot.service `setProfile`):
       * `description` is the text above «Start» in an empty chat (at most 512 characters), `about`
       * the short line on the profile and in shares (at most 120), `commandStart` the /start line
       * in the commands menu. Copy rules as everywhere: «по мотивам», no «копия» or «оригинал».
       */
      profile: {
        description:
          'LUMMI. — Extrait de Parfum по мотивам известных ароматов.\n\nВыбирайте аромат в каталоге, собирайте набор Discovery из пяти ароматов, оформляйте заказ и следите за его статусом прямо в Telegram. Доставка по Узбекистану.\n\nНажмите «Открыть магазин» или /start.',
        about:
          'Extrait de Parfum по мотивам известных ароматов. Каталог, наборы и заказы в Telegram.',
        commandStart: 'Открыть магазин',
      },
      /** The link button under a broadcast. */
      broadcastOpen: 'Открыть',
      alertPrefix: 'Системное сообщение',
      /** The "order created" message (spec Changes 2026-11-07, customer messages): 1-2 emoji. */
      orderCreated:
        'Заказ № {number} оформлен ✨\nСумма к оплате: {amount}\nАроматы забронированы до {until}. Статус заказа всегда виден в разделе «Заказы».',
      /** A gift code's gift (ADR 0039), under «Заказ оформлен»: «Rain Tea 10 мл» or the set's name. */
      orderCreatedGift: 'Подарок по промокоду: {gift} — уже в заказе.',
      /** A first order's gift sample (ADR 0042), under «Заказ оформлен». */
      orderCreatedSample: 'В подарок к первому заказу: пробник {name} {ml} мл.',
      openOrder: 'Открыть заказ',
      writeManager: 'Написать менеджеру',
      /** Before the reserve ends while the order still waits for a receipt (setting `orders.reserveReminderSeconds`). */
      reserveReminder:
        'Бронь заказа № {number} действует до {until} ⏳\nЗагрузите чек об оплате {amount}, и бронь сохранится до проверки.',
      /**
       * An unused upgrade right, some days before its last day (TZ §3.4: 7 and 1; #38). `{until}` is
       * the last day, `{names}` the covered fragrances.
       */
      upgradeRightReminder: {
        set: 'Напоминаем: скидка за набор −{percent}% действует до {until} включительно ⏳\nОна на один полный флакон любого аромата из набора: {names}.',
        single_10ml:
          'Напоминаем: скидка −{percent}% за флакон 10 мл действует до {until} включительно ⏳\nОна на один полный флакон аромата {names}.',
      },
      /** A fragrance in a bot message, always with its original (CLAUDE.md brand rule). */
      fragranceNamed: '{name} (по мотивам {brand})',
      /**
       * The line «Доставлен» adds when the order opened an upgrade right (#38): no emoji, the
       * message has one. `{until}` is its last day.
       */
      upgradeRightOpened: {
        set: 'Вам открыта скидка −{percent}% на полный флакон одного из ароматов набора — до {until} включительно. Она уже в «Мои скидки» в профиле.',
        single_10ml:
          'Вам открыта скидка −{percent}% на полный флакон аромата из вашего флакона 10 мл — до {until} включительно. Она уже в «Мои скидки» в профиле.',
      },
      /** One message per status change (spec Changes 2026-11-07, customer messages); none for «Принят» or a return. */
      receiptReceived:
        'Чек к заказу № {number} получен 🧾\nПроверяем оплату и напишем, как только она подтвердится.',
      paymentConfirmed:
        'Оплата заказа № {number} подтверждена ✅\nСкоро начнём собирать ваш заказ.',
      receiptRejected:
        'Чек к заказу № {number} не принят.\nПричина: {reason}\nПроверьте сумму и карту и загрузите чек ещё раз.',
      /** The manager's own words under a preset reason (#33). */
      rejectNote: 'Комментарий менеджера: {note}',
      /** The wait window ended with no fitting credit (ADR 0012); the order waits for payment again. */
      paymentNotFound:
        'Мы не нашли перевод по заказу № {number}.\nПроверьте сумму ({amount}) и карту и загрузите чек ещё раз до {until}.',
      /** The same, when the reserve has ended too: the cancel message follows. */
      paymentNotFoundReserveEnded:
        'Мы не нашли перевод по заказу № {number}, а время брони истекло.\nЕсли вы уже перевели {amount}, напишите менеджеру — мы проверим.',
      /** The receipt repeats one sent for another order (spec Changes 2026-11-07, payment details). */
      paymentNotFoundDuplicate:
        'Этот чек уже отправляли к другому заказу, поэтому принять его к заказу № {number} мы не можем.\nЗагрузите чек перевода {amount} именно за этот заказ до {until}.',
      assembling: 'Собираем заказ № {number} 📦\nБережно упакуем ароматы и передадим в BTS.',
      handedToBts:
        'Заказ № {number} передан в BTS 🚚\nТрек-номер: {tracking}\nДоставка до пункта BTS — {eta}.',
      delivered: 'Заказ № {number} доставлен ✨\nСпасибо, что выбрали LUMMI.',
      /** The reason is the shopper-facing sentence of `orders.cancelReason`. */
      orderCancelled: 'Заказ № {number} отменён.\n{reason}.',
      /** Added to «Отменён» when the order had been paid: the money goes back as a Refund (ADR 0006). */
      refundNote: 'Менеджер свяжется с вами, чтобы вернуть деньги.',
      /** A receipt sent to the bot (#31); the receipt-received message itself is `receiptReceived`. */
      receiptNoOrders:
        'Сейчас нет заказов, ожидающих оплаты. Оформите заказ в магазине, а затем отправьте чек сюда.',
      openOrders: 'Открыть заказы',
      receiptUnknownUser:
        'Сначала откройте магазин: после первого входа сюда можно будет отправлять чеки.',
      receiptWhichOrder: 'К какому заказу относится этот чек?',
      /** The button per order: «№ 1012 · 243 000 сум». */
      receiptOrderChoice: '№ {number} · {amount}',
      receiptTooLarge:
        'Файл слишком большой: можно до {max} МБ. Отправьте чек поменьше, например скриншот.',
      receiptUnsupported:
        'Не получилось принять этот файл. Отправьте чек как фото, скриншот (JPG, PNG, WebP) или PDF.',
      receiptUnreadable: 'Файл не открывается. Отправьте чек ещё раз, лучше скриншотом.',
      receiptTryAgain: 'Сейчас не получилось принять чек. Отправьте его ещё раз через минуту.',
      /** The order already has a receipt under check (or is no longer waiting for payment). */
      receiptUnderCheck:
        'К заказу № {number} чек уже отправлен и проверяется. Мы напишем, как только оплата подтвердится.',
      orderNotAwaiting: 'Заказ № {number} уже не ожидает оплаты, чек не нужен.',
      receiptExpired: 'Этот выбор устарел. Отправьте чек ещё раз.',
      /** The review request (#41, setting `reviews.requestDelayHours` after «Доставлен»): 1-5 buttons follow. */
      reviewRequest: 'Как вам заказ № {number}? Оцените его от 1 до 5.',
      reviewAskComment:
        'Спасибо за оценку {rating}! Если хотите, напишите пару слов о ваших впечатлениях. Или нажмите «Пропустить».',
      reviewSkip: 'Пропустить',
      reviewDone: 'Готово',
      reviewAskPhotos: 'Можно добавить до {max} фото. Отправьте их сюда или нажмите «Готово».',
      reviewPhotoTaken: 'Фото {n} из {max} получено.',
      reviewPhotoUnsupported:
        'Это фото принять не получилось. Отправьте снимок в формате JPG, PNG или WebP.',
      reviewPhotoTooLarge: 'Фото слишком большое: можно до {max} МБ.',
      reviewPhotoTryAgain: 'Сейчас не получилось принять фото. Отправьте его ещё раз через минуту.',
      reviewCommentTooLong:
        'Комментарий слишком длинный: можно до {max} символов. Сократите его и отправьте ещё раз.',
      reviewPhotosFull: 'Можно приложить до {max} фото: лишние не приняты.',
      reviewThanks: 'Спасибо за отзыв! Он помогает нам делать LUMMI лучше.',
      reviewThanksLow:
        'Спасибо, что рассказали. Нам жаль, что что-то пошло не так: менеджер свяжется с вами.',
      reviewAlready: 'Вы уже оценили этот заказ. Спасибо!',
      /** A Uzum card's code typed in the bot (TZ Etap 2 §2.3, ADR 0050): the certificate, or why not. */
      certificateCode: {
        issued:
          'Код принят! 🎁 Дарим вам сертификат на {amount}: он действует на один флакон 30 или 50 мл до {until} включительно и сам применится в корзине.',
        has_orders: 'Сертификат по коду выдаётся тем, кто ещё не делал заказов в LUMMI.',
        has_certificate: 'У вас уже есть сертификат LUMMI: он выдаётся один раз.',
        inactive: 'Этот код больше не действует.',
        exhausted: 'Этот код уже использовали максимальное число раз.',
        club_off: 'Сертификаты по кодам скоро появятся. Загляните позже.',
      },
      /** The Club certificate and points (TZ Etap 2 §2.2–2.3): `{amount}` is money or points, `{until}` the last day. */
      certificateIssued:
        'Вам открыт сертификат LUMMI Club на {amount} — до {until} включительно. Он уже в «Мои скидки» в профиле и применится к вашему заказу.',
      certificateReminder:
        'Ваш сертификат LUMMI Club на {amount} действует до {until} включительно. Успейте использовать его в заказе.',
      pointsArrived:
        'Вам пришли баллы LUMMI Club: {amount}. Ими можно оплатить до {percent}% стоимости товаров в заказе.',
      pointsExpiring:
        'Баллы LUMMI Club ({amount}) сгорят {until}. Потратьте их на заказ: баллами можно оплатить до {percent}% стоимости товаров.',
      /** LUMMI Club tier moves (TZ Etap 2 §2.4): `{name}` is the owner's tier name, `{percent}` the points back. */
      clubTier: {
        up: 'Поздравляем! Ваш уровень в LUMMI Club — «{name}»: теперь {percent}% баллами с каждого заказа. 🎁',
        warn: 'Ваш уровень «{name}» в LUMMI Club может снизиться {date}: чтобы его сохранить, оформите заказ до этой даты.',
        down: 'Ваш уровень в LUMMI Club теперь «{name}»: {percent}% баллами с каждого заказа. Новые покупки вернут уровень выше.',
        none: 'Уровень LUMMI Club снят: он вернётся с новым заказом.',
      },
      /** The birthday coupon, 10:00 Tashkent a few days before (TZ §3.8, #30): `{max}` is money, `{until}` the last day. */
      birthdayCoupon:
        'С наступающим днём рождения! 🎁\nДарим вам купон −{percent}% на ароматы LUMMI, скидка до {max}. Он действует до {until} включительно и сам применится в корзине.',
      /** The Club's birthday gift by tier (ADR 0055): `{amount}` is money. */
      birthdayGift:
        'С наступающим днём рождения! 🎁\nДарим вам {amount} на один флакон LUMMI 30 или 50 мл. Подарок действует до {until} включительно и сам применится в корзине.',
      /**
       * «Привязать Telegram» (ADR 0038): the staff member opened the one-time link from the admin
       * profile. In the language of their Telegram.
       */
      staffLink: {
        linked:
          'Готово: этот Telegram привязан к сотруднику {name} в админке LUMMI. Теперь кнопки в группе заказов узнают вас.',
        invalid:
          'Ссылка не работает: она уже использована или устарела. Откройте Профиль в админке и нажмите «Привязать Telegram» ещё раз.',
        taken:
          'Этот Telegram уже привязан к другому сотруднику. Откройте ссылку из того аккаунта Telegram, который хотите привязать, или попросите владельца отвязать этот.',
        inactive: 'Доступ этого сотрудника отключён. Обратитесь к владельцу.',
      },
      /**
       * The orders group (#37): the order's card in «Заказы», its buttons and the tracking-number
       * question. Staff read it, so it goes out in Russian, like the owner alerts.
       */
      group: {
        title: 'Заказ № {number}',
        reviewTitle: 'Отзыв {rating}/5 · заказ № {number}',
        reviewPhone: 'Телефон',
        reviewName: 'Покупатель',
        reviewComment: 'Комментарий',
        reviewNoComment: 'Без комментария',
        reviewWriting: 'Комментарий пишется…',
        reviewItems: 'В заказе',
        discount: 'Скидка ({source})',
        delivery: 'Доставка',
        free: 'бесплатно',
        total: 'Итого',
        point: 'Пункт BTS',
        landmark: 'Ориентир',
        typed: 'Адрес указан вручную',
        typedNote: 'Подберите пункт BTS и свяжитесь с покупателем.',
        recipient: 'Получатель',
        customer: 'Покупатель',
        comment: 'Комментарий',
        gift: 'Это подарок',
        greeting: 'Открытка: «{text}»',
        noGreeting: 'Без открытки',
        tracking: 'Трек-номер',
        refundDue: 'Заказ был оплачен: верните деньги покупателю.',
        refunded: 'Возвращено покупателю: {amount}.',
        refundedOwed: 'Возвращено покупателю: {amount}. Осталось вернуть {owed}.',
        history: 'История',
        placed: 'Заказ оформлен',
        moreLines: '… и ещё {n}: полный состав в админке',
        moreHistory: '… и ещё {n} раньше',
        cancelAsk: 'Отмена заказа: выберите причину.',
        cancelConfirm: 'Отменить заказ? Причина: {reason}.',
        step: {
          accept: '✅ Принят',
          start_assembly: '📦 Собирается',
          hand_to_bts: '🚚 Передан в BTS',
          deliver: '🏁 Доставлен',
        },
        cancel: 'Отменить',
        confirmCancel: 'Да, отменить: {reason}',
        back: '‹ Назад',
        changed: 'Уже изменено',
        noAccess: 'Нет доступа',
        /**
         * A Telegram account bound to no staff record (ADR 0038): a manager who has not linked
         * theirs yet reads what to do; anyone else, only that there is no access.
         */
        noAccessUnlinked:
          'Нет доступа. Если вы сотрудник, привяжите Telegram в админке: Профиль → «Привязать Telegram».',
        /** A button the bot never drew: forged data, or a step that does not exist. */
        refused: 'Нельзя',
        askTracking:
          '{name}, введите трек-номер BTS для заказа № {number} ответом на это сообщение.',
        trackingPlaceholder: 'Трек-номер BTS',
        trackingAsked: 'Ответьте трек-номером на сообщение бота',
        trackingInvalid:
          'Трек-номер — от {min} до {max} символов. Ответьте на это сообщение ещё раз.',
        trackingNotYours:
          'Трек-номер для заказа № {number} ждём от {name}. Чтобы ввести его самим, нажмите «Передан в BTS» на карточке.',
        trackingStale: 'Заказ № {number} уже изменён, трек-номер не сохранён.',
        trackingSuperseded:
          'Этот вопрос по заказу № {number} уже не действует: ответьте на последний вопрос бота.',
        /** A good tracking number was saved (#51, F8): the order moved to «Передан в BTS». */
        trackingSaved: 'Трек-номер {tracking} сохранён, заказ № {number} передан в BTS.',
        /** A photo, sticker or other non-text answer to the tracking question (#51, F17). */
        trackingTextOnly:
          'Ответьте текстом: трек-номер BTS для заказа № {number}, от {min} до {max} символов.',
        receiptCaption: 'Чек к заказу № {number}',
        /**
         * A receipt held for a person (#51, TZ §4: «При ручной проверке в группу заказов приходят
         * чек, найденные поступления и причина»), with TZ §6's «Оплата подтверждена» and «Чек не
         * принят». The reasons are the TZ's words for each review reason (`RECEIPT_REVIEW_REASONS`).
         */
        manualReview: {
          title: 'Ручная проверка: заказ № {number}',
          reason: 'Причина: {reason}',
          reasons: {
            duplicate: 'повторный чек (такой же чек уже был у другого заказа)',
            not_confirmed: 'ИИ не уверен',
            several: 'несколько поступлений, ИИ не уверен',
            amount: 'сумма не совпала',
            judge_failed: 'ИИ не уверен (ИИ не смог проверить чек)',
            credit_marked: 'ИИ подтвердил чек поступлением, которое отметили «Не для заказа»',
          },
          due: 'К оплате: {amount}',
          receiptAt: 'Чек от {at}: ответом на это сообщение',
          candidates: 'Найденные поступления:',
          aiChoice: '(выбор ИИ)',
          markedChoice:
            'ИИ выбрал поступление {credit}, но его отметили «Не для заказа»: {name}, {at}.',
          noOtherCandidates: 'Других подходящих поступлений нет.',
          noCandidates:
            'Нет поступления: {amount} на карту магазина после оформления заказа не приходило.',
          moreCandidates: '… и ещё {n}: в админке',
          ask: 'Сверьте чек с поступлением и нажмите «Оплата подтверждена» или «Чек не принят».',
          askNoCredit:
            'Подтвердить оплату другим поступлением можно в админке, с причиной. Или нажмите «Чек не принят».',
          confirm: '✅ Оплата подтверждена',
          confirmWith: '✅ {credit}',
          reject: '⛔ Чек не принят',
          confirmAsk: 'Подтвердить оплату этим поступлением?\n{credit}',
          confirmYes: 'Да, оплата подтверждена',
          rejectAsk:
            'Чек не принят: выберите причину. Покупатель получит её и сможет загрузить чек заново.',
          rejectConfirm: 'Чек не принят? Причина: {reason}.',
          rejectYes: 'Да, чек не принят: {reason}',
          paidWith: 'Поступление: {amount} · {at} · {card}',
          creditTaken:
            'Это поступление уже не свободно: оно оплатило другой заказ или его отметили «Не для заказа»',
          creditMisfit: 'Это поступление не подходит заказу: привяжите его в админке, с причиной',
        },
      },
    },
  },
  {
    bot: {
      greeting:
        'LUMMI ga xush kelibsiz.\nMashhur atirlar asosidagi Extrait de Parfum. Doʻkonni oching va oʻzingizni tanlang.',
      picker: {
        button: '✨ Atir tanlash',
        hello:
          'Assalomu alaykum! LUMMI atirini tanlashga yordam beraman. Beshta savolga javob bering, sizga mos uchtasini koʻrsataman.',
        inspired: '{brand} asosida',
        after: 'Birortasi yoqdimi? Nimani oʻzgartirishni yozing yoki tugmani bosing.',
        afterButtons: 'Birortasi yoqdimi? Boshqasini koʻrish uchun tugmani bosing.',
        sizeLine: '{ml} ml — {price}',
        priceLine: '{name}: {sizes}',
        setLine: '«{name}» toʻplami — {price}',
        deliveryLine:
          'BTS yetkazib berish — {fee} (baʼzi viloyatlarda boshqacha), {from} dan boshlab bepul.',
        soldOutNow: 'hozircha qolmagan',
        card: '{name} — {brand} asosida. {description} Notalari: {notes}. Turgʻunligi {longevity}. Qachon taqiladi: {when}',
        chatGreeting:
          'Assalomu alaykum! LUMMI ga xush kelibsiz 🤍\nQanday atir qidiryapsiz: oʻzingizgami yoki sovgʻagami?',
        manager: 'Bu boʻyicha menejerimiz yordam beradi: {manager}',
        other: 'Men faqat atir tanlashda yordam beraman. Qanday hid sizga yoqadi?',
        photoFailed: 'Rasmni ocholmadim. Yana bir bor yuboring yoki atir nomini yozing.',
        again1: 'Boshqacha soʻrab koʻray: atirni oʻzingizga tanlayapsizmi yoki sovgʻagami?',
        again2: 'Sizga qaysi biri yaqinroq: yengil va salqinmi yoki iliq va shirinmi?',
        again3: 'Bir paytlar sizga yoqqan hidni eslang. U qanday edi?',
        buttons: 'Keling, tugmalar orqali tanlaymiz, shunda tezroq boʻladi.',
        advisorSurvey: 'Keling, savollar orqali tanlaymiz, shunda tezroq boʻladi.',
      },
      openShop: 'Doʻkonni ochish',
      profile: {
        description:
          'LUMMI. — mashhur atirlar asosidagi Extrait de Parfum.\n\nKatalogdan atirni tanlang, beshta atirdan iborat Discovery set yigʻing, buyurtma bering va uning holatini Telegramning oʻzida kuzating. Oʻzbekiston boʻylab yetkazib beramiz.\n\n«Doʻkonni ochish» tugmasini yoki /start ni bosing.',
        about:
          'Mashhur atirlar asosidagi Extrait de Parfum. Katalog, toʻplamlar va buyurtmalar Telegramda.',
        commandStart: 'Doʻkonni ochish',
      },
      broadcastOpen: 'Ochish',
      alertPrefix: 'Tizim xabari',
      orderCreated:
        '№ {number} buyurtma rasmiylashtirildi ✨\nToʻlov summasi: {amount}\nAtirlar {until} gacha band qilindi. Buyurtma holati doim «Buyurtmalar» boʻlimida koʻrinadi.',
      orderCreatedGift: 'Promokod sovgʻasi: {gift} — buyurtmaga qoʻshildi.',
      orderCreatedSample: 'Birinchi buyurtmaga sovgʻa: {name} {ml} ml namunasi.',
      openOrder: 'Buyurtmani ochish',
      writeManager: 'Menejerga yozish',
      reserveReminder:
        '№ {number} buyurtma bandligi {until} gacha amal qiladi ⏳\n{amount} toʻlov chekini yuklang, shunda bandlik tekshiruvgacha saqlanadi.',
      upgradeRightReminder: {
        set: 'Eslatma: toʻplam uchun −{percent}% chegirma {until} kuni oxirigacha amal qiladi ⏳\nU toʻplamdagi istalgan iforning bitta toʻliq flakoniga: {names}.',
        single_10ml:
          'Eslatma: 10 ml flakon uchun −{percent}% chegirma {until} kuni oxirigacha amal qiladi ⏳\nU {names} iforining bitta toʻliq flakoniga.',
      },
      fragranceNamed: '{name} ({brand} asosida)',
      upgradeRightOpened: {
        set: 'Sizga toʻplamdagi iforlardan birining toʻliq flakoniga −{percent}% chegirma ochildi — {until} kuni oxirigacha. U profildagi «Mening chegirmalarim» boʻlimida.',
        single_10ml:
          'Sizga 10 ml flakoningizdagi iforning toʻliq flakoniga −{percent}% chegirma ochildi — {until} kuni oxirigacha. U profildagi «Mening chegirmalarim» boʻlimida.',
      },
      receiptReceived:
        '№ {number} buyurtma cheki qabul qilindi 🧾\nToʻlovni tekshiryapmiz, tasdiqlanishi bilan xabar beramiz.',
      paymentConfirmed:
        '№ {number} buyurtma toʻlovi tasdiqlandi ✅\nTez orada buyurtmangizni yigʻishni boshlaymiz.',
      receiptRejected:
        '№ {number} buyurtma cheki qabul qilinmadi.\nSabab: {reason}\nSumma va kartani tekshirib, chekni qayta yuklang.',
      rejectNote: 'Menejer izohi: {note}',
      paymentNotFound:
        '№ {number} buyurtma boʻyicha oʻtkazmani topa olmadik.\nSumma ({amount}) va kartani tekshirib, chekni {until} gacha qayta yuklang.',
      paymentNotFoundReserveEnded:
        '№ {number} buyurtma boʻyicha oʻtkazmani topa olmadik, bandlik muddati esa tugadi.\nAgar {amount} oʻtkazgan boʻlsangiz, menejerga yozing — tekshirib beramiz.',
      paymentNotFoundDuplicate:
        'Bu chek boshqa buyurtmaga yuborilgan, shuning uchun uni № {number} buyurtmaga qabul qila olmaymiz.\nAynan shu buyurtma uchun {amount} oʻtkazma chekini {until} gacha yuklang.',
      assembling:
        '№ {number} buyurtmani yigʻyapmiz 📦\nAtirlarni ehtiyotkorlik bilan qadoqlab, BTSga topshiramiz.',
      handedToBts:
        '№ {number} buyurtma BTSga topshirildi 🚚\nTrek-raqam: {tracking}\nBTS punktigacha yetkazish {eta}.',
      delivered: '№ {number} buyurtma yetkazildi ✨\nLUMMIni tanlaganingiz uchun rahmat.',
      orderCancelled: '№ {number} buyurtma bekor qilindi.\n{reason}.',
      refundNote: 'Pulni qaytarish uchun menejer siz bilan bogʻlanadi.',
      receiptNoOrders:
        'Hozir toʻlov kutayotgan buyurtma yoʻq. Doʻkonda buyurtma bering, keyin chekni shu yerga yuboring.',
      openOrders: 'Buyurtmalarni ochish',
      receiptUnknownUser:
        'Avval doʻkonni oching: birinchi kirishdan keyin bu yerga chek yuborish mumkin boʻladi.',
      receiptWhichOrder: 'Bu chek qaysi buyurtmaga tegishli?',
      receiptOrderChoice: '№ {number} · {amount}',
      receiptTooLarge:
        'Fayl juda katta: {max} MB gacha boʻlishi mumkin. Kichikroq chek yuboring, masalan skrinshot.',
      receiptUnsupported:
        'Bu faylni qabul qilib boʻlmadi. Chekni rasm, skrinshot (JPG, PNG, WebP) yoki PDF koʻrinishida yuboring.',
      receiptUnreadable: 'Fayl ochilmayapti. Chekni qayta yuboring, yaxshisi skrinshot qilib.',
      receiptTryAgain: 'Hozir chekni qabul qilib boʻlmadi. Bir daqiqadan keyin qayta yuboring.',
      receiptUnderCheck:
        '№ {number} buyurtmaga chek allaqachon yuborilgan va tekshirilmoqda. Toʻlov tasdiqlanishi bilan xabar beramiz.',
      orderNotAwaiting: '№ {number} buyurtma endi toʻlov kutmayapti, chek kerak emas.',
      receiptExpired: 'Bu tanlov eskirgan. Chekni qayta yuboring.',
      reviewRequest: '№ {number} buyurtma sizga qanday? 1 dan 5 gacha baholang.',
      reviewAskComment:
        'Bahoyingiz uchun rahmat: {rating}! Xohlasangiz, taassurotlaringiz haqida bir-ikki soʻz yozing. Yoki «Oʻtkazib yuborish» tugmasini bosing.',
      reviewSkip: 'Oʻtkazib yuborish',
      reviewDone: 'Tayyor',
      reviewAskPhotos:
        '{max} tagacha rasm qoʻshish mumkin. Ularni shu yerga yuboring yoki «Tayyor» tugmasini bosing.',
      reviewPhotoTaken: 'Rasm {n} / {max} qabul qilindi.',
      reviewPhotoUnsupported:
        'Bu rasmni qabul qilib boʻlmadi. JPG, PNG yoki WebP formatidagi suratni yuboring.',
      reviewPhotoTooLarge: 'Rasm juda katta: {max} MB gacha boʻlishi mumkin.',
      reviewPhotoTryAgain: 'Hozir rasmni qabul qilib boʻlmadi. Bir daqiqadan keyin qayta yuboring.',
      reviewCommentTooLong:
        'Izoh juda uzun: {max} belgigacha boʻlishi mumkin. Qisqartirib, qayta yuboring.',
      reviewPhotosFull: '{max} tagacha rasm qoʻshish mumkin: ortiqchalari qabul qilinmadi.',
      reviewThanks: 'Sharhingiz uchun rahmat! U LUMMIni yaxshilashga yordam beradi.',
      reviewThanksLow:
        'Aytganingiz uchun rahmat. Nimadir yaxshi chiqmagani uchun afsusdamiz: menejer siz bilan bogʻlanadi.',
      reviewAlready: 'Siz bu buyurtmani allaqachon baholagansiz. Rahmat!',
      certificateCode: {
        issued:
          'Kod qabul qilindi! 🎁 Sizga {amount} sertifikat sovgʻa qilamiz: u bitta 30 yoki 50 ml flakonga {until} kuni oxirigacha amal qiladi va savatda oʻzi qoʻllanadi.',
        has_orders: 'Kod boʻyicha sertifikat LUMMIda hali buyurtma bermaganlarga beriladi.',
        has_certificate: 'Sizda LUMMI sertifikati allaqachon bor: u bir marta beriladi.',
        inactive: 'Bu kod endi amal qilmaydi.',
        exhausted: 'Bu kod eng koʻp marta ishlatib boʻlingan.',
        club_off: 'Kod boʻyicha sertifikatlar tez orada paydo boʻladi. Keyinroq qaytib keling.',
      },
      certificateIssued:
        'Sizga LUMMI Club sertifikati ochildi: {amount}, {until} kuni oxirigacha. U profildagi «Mening chegirmalarim» boʻlimida va buyurtmangizga qoʻllanadi.',
      certificateReminder:
        'LUMMI Club sertifikatingiz ({amount}) {until} kuni oxirigacha amal qiladi. Uni buyurtmada ishlatib ulguring.',
      pointsArrived:
        'LUMMI Club ballari keldi: {amount}. Ular bilan buyurtmadagi tovarlar narxining {percent}% igacha toʻlash mumkin.',
      pointsExpiring:
        'LUMMI Clubdagi {amount} ballaringiz {until} kuni yonib ketadi. Ularni buyurtmaga sarflang: tovarlar narxining {percent}% igacha toʻlash mumkin.',
      clubTier: {
        up: 'Tabriklaymiz! LUMMI Clubdagi darajangiz — «{name}»: endi har buyurtmadan {percent}% ball. 🎁',
        warn: 'LUMMI Clubdagi «{name}» darajangiz {date} kuni pasayishi mumkin: uni saqlash uchun shu sanagacha buyurtma bering.',
        down: 'LUMMI Clubdagi darajangiz endi «{name}»: har buyurtmadan {percent}% ball. Yangi xaridlar darajani qaytaradi.',
        none: 'LUMMI Club darajasi olib tashlandi: yangi buyurtma bilan qaytadi.',
      },
      birthdayCoupon:
        'Yaqinlashayotgan tugʻilgan kuningiz bilan tabriklaymiz! 🎁\nSizga LUMMI iforlariga −{percent}% kupon sovgʻa qilamiz, chegirma {max}gacha. Kupon {until} kuni oxirigacha amal qiladi va savatda oʻzi qoʻllanadi.',
      birthdayGift:
        'Yaqinlashayotgan tugʻilgan kuningiz bilan tabriklaymiz! 🎁\nSizga bitta LUMMI 30 yoki 50 ml flakoniga {amount} sovgʻa qilamiz. Sovgʻa {until} kuni oxirigacha amal qiladi va savatda oʻzi qoʻllanadi.',
      staffLink: {
        linked:
          'Tayyor: bu Telegram LUMMI admin panelidagi {name} xodimiga bogʻlandi. Endi buyurtmalar guruhidagi tugmalar sizni taniydi.',
        invalid:
          'Havola ishlamaydi: u allaqachon ishlatilgan yoki muddati oʻtgan. Admin paneldagi Profilni oching va «Telegramni bogʻlash»ni yana bosing.',
        taken:
          'Bu Telegram boshqa xodimga bogʻlangan. Havolani bogʻlamoqchi boʻlgan Telegram akkauntingizdan oching yoki egasidan buni uzishni soʻrang.',
        inactive: 'Bu xodimning ruxsati oʻchirilgan. Egasiga murojaat qiling.',
      },
      group: {
        title: '№ {number} buyurtma',
        reviewTitle: 'Sharh {rating}/5 · № {number} buyurtma',
        reviewPhone: 'Telefon',
        reviewName: 'Xaridor',
        reviewComment: 'Izoh',
        reviewNoComment: 'Izohsiz',
        reviewWriting: 'Izoh yozilmoqda…',
        reviewItems: 'Buyurtmada',
        discount: 'Chegirma ({source})',
        delivery: 'Yetkazish',
        free: 'bepul',
        total: 'Jami',
        point: 'BTS punkti',
        landmark: 'Moʻljal',
        typed: 'Manzil qoʻlda kiritilgan',
        typedNote: 'BTS punktini tanlang va xaridor bilan bogʻlaning.',
        recipient: 'Qabul qiluvchi',
        customer: 'Xaridor',
        comment: 'Izoh',
        gift: 'Bu sovgʻa',
        greeting: 'Otkritka: «{text}»',
        noGreeting: 'Otkritkasiz',
        tracking: 'Trek-raqam',
        refundDue: 'Buyurtma toʻlangan edi: pulni xaridorga qaytaring.',
        refunded: 'Xaridorga qaytarildi: {amount}.',
        refundedOwed: 'Xaridorga qaytarildi: {amount}. Yana qaytarish kerak: {owed}.',
        history: 'Tarix',
        placed: 'Buyurtma rasmiylashtirildi',
        moreLines: '… yana {n} ta: toʻliq tarkib admin panelda',
        moreHistory: '… oldinroq yana {n} ta',
        cancelAsk: 'Buyurtmani bekor qilish: sababni tanlang.',
        cancelConfirm: 'Buyurtma bekor qilinsinmi? Sabab: {reason}.',
        step: {
          accept: '✅ Qabul qilindi',
          start_assembly: '📦 Yigʻilmoqda',
          hand_to_bts: '🚚 BTSga topshirildi',
          deliver: '🏁 Yetkazildi',
        },
        cancel: 'Bekor qilish',
        confirmCancel: 'Ha, bekor qilish: {reason}',
        back: '‹ Orqaga',
        changed: 'Allaqachon oʻzgargan',
        noAccess: 'Ruxsat yoʻq',
        noAccessUnlinked:
          'Ruxsat yoʻq. Xodim boʻlsangiz, admin panelda Telegramni bogʻlang: Profil → «Telegramni bogʻlash».',
        refused: 'Mumkin emas',
        askTracking:
          '{name}, № {number} buyurtmaning BTS trek-raqamini shu xabarga javob qilib yuboring.',
        trackingPlaceholder: 'BTS trek-raqami',
        trackingAsked: 'Bot xabariga trek-raqam bilan javob bering',
        trackingInvalid:
          'Trek-raqam {min} dan {max} tagacha belgidan iborat. Shu xabarga qayta javob bering.',
        trackingNotYours:
          '№ {number} buyurtmaning trek-raqamini {name} kiritadi. Oʻzingiz kiritish uchun kartochkadagi «BTSga topshirildi» tugmasini bosing.',
        trackingStale: '№ {number} buyurtma allaqachon oʻzgargan, trek-raqam saqlanmadi.',
        trackingSuperseded:
          '№ {number} buyurtma boʻyicha bu savol endi amal qilmaydi: botning oxirgi savoliga javob bering.',
        trackingSaved: '{tracking} trek-raqami saqlandi, № {number} buyurtma BTSga topshirildi.',
        trackingTextOnly:
          'Matn bilan javob bering: № {number} buyurtmaning BTS trek-raqami, {min} dan {max} tagacha belgi.',
        receiptCaption: '№ {number} buyurtma cheki',
        manualReview: {
          title: 'Qoʻlda tekshirish: № {number} buyurtma',
          reason: 'Sabab: {reason}',
          reasons: {
            duplicate: 'takroriy chek (xuddi shunday chek boshqa buyurtmada boʻlgan)',
            not_confirmed: 'AI ishonchi komil emas',
            several: 'bir nechta tushum, AI ishonchi komil emas',
            amount: 'summa mos kelmadi',
            judge_failed: 'AI ishonchi komil emas (AI chekni tekshira olmadi)',
            credit_marked:
              'AI chekni «Buyurtma uchun emas» deb belgilangan tushum bilan tasdiqladi',
          },
          due: 'Toʻlov summasi: {amount}',
          receiptAt: '{at} dagi chek: shu xabarga javob sifatida',
          candidates: 'Topilgan tushumlar:',
          aiChoice: '(AI tanlovi)',
          markedChoice:
            'AI {credit} tushumini tanladi, lekin u «Buyurtma uchun emas» deb belgilandi: {name}, {at}.',
          noOtherCandidates: 'Boshqa mos tushum yoʻq.',
          noCandidates:
            'Tushum yoʻq: buyurtma rasmiylashtirilgandan keyin doʻkon kartasiga {amount} kelmagan.',
          moreCandidates: '… yana {n} ta: admin panelda',
          ask: 'Chekni tushum bilan solishtiring va «Toʻlov tasdiqlandi» yoki «Chek qabul qilinmadi» tugmasini bosing.',
          askNoCredit:
            'Toʻlovni boshqa tushum bilan admin panelda, sababini yozib tasdiqlash mumkin. Yoki «Chek qabul qilinmadi» tugmasini bosing.',
          confirm: '✅ Toʻlov tasdiqlandi',
          confirmWith: '✅ {credit}',
          reject: '⛔ Chek qabul qilinmadi',
          confirmAsk: 'Toʻlov shu tushum bilan tasdiqlansinmi?\n{credit}',
          confirmYes: 'Ha, toʻlov tasdiqlandi',
          rejectAsk:
            'Chek qabul qilinmadi: sababni tanlang. Xaridor uni oladi va chekni qayta yuklay oladi.',
          rejectConfirm: 'Chek qabul qilinmasinmi? Sabab: {reason}.',
          rejectYes: 'Ha, chek qabul qilinmadi: {reason}',
          paidWith: 'Tushum: {amount} · {at} · {card}',
          creditTaken:
            'Bu tushum endi boʻsh emas: u boshqa buyurtmani toʻlagan yoki «Buyurtma uchun emas» deb belgilangan',
          creditMisfit: 'Bu tushum buyurtmaga mos emas: uni admin panelda sababini yozib bogʻlang',
        },
      },
    },
  },
);
export type BotMessages = (typeof botMessages)['ru'];

/** A preset reason a manager rejects a receipt with (contracts `RECEIPT_REJECT_REASONS`). */
export type ReceiptRejectReasonKey =
  keyof (typeof ordersMessages)['ru']['orders']['receiptRejectReason'];

/**
 * The shopper's «Чек не принят» message (#33): the preset as a sentence in their language, the
 * manager's note on its own line under it, or, for `other`, the note itself as the reason. The
 * bot sends it and the admin's rejection dialog previews it.
 */
export function receiptRejectedText(
  language: Language,
  number: number,
  reason: ReceiptRejectReasonKey,
  note?: string | null,
): string {
  const t = botMessages[language].bot;
  const why =
    reason === 'other'
      ? (note ?? '')
      : [
          ordersMessages[language].orders.receiptRejectReason[reason],
          ...(note ? [fill(t.rejectNote, { note })] : []),
        ].join('\n');
  return fill(t.receiptRejected, { number: String(number), reason: why });
}

/** Why an order was cancelled (contracts `CANCEL_REASONS`). */
export type CancelReasonKey = keyof (typeof ordersMessages)['ru']['orders']['cancelReason'];

/**
 * The shopper's «Отменён» message: the reason as a sentence in their language, and for a paid
 * order the line that the manager will be in touch to return the money (ADR 0006). The bot sends
 * it and the admin's cancel dialog previews it.
 */
export function orderCancelledText(
  language: Language,
  number: number,
  reason: CancelReasonKey,
  paid: boolean,
): string {
  const t = botMessages[language].bot;
  const text = fill(t.orderCancelled, {
    number: String(number),
    reason: ordersMessages[language].orders.cancelReason[reason],
  });
  return paid ? `${text}\n${t.refundNote}` : text;
}
