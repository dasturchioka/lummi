import { defineMessages } from './define';

/**
 * The Mini App's AI advisor chat (ADR 0066, now also in the app): the floating ✦ button, the chat
 * screen, its suggestions and its notes. Its own namespace (`@lummi/i18n/advisor`), so only the
 * lazy chat chunk carries it and the first screen's dictionary stays as it was. Keys must match in
 * both languages or typecheck fails. The refinement chips reuse `picker.result` («Свежее»,
 * «Дешевле», «Ещё»); the legal line on a card is `card.disclaimer`, never repeated here.
 */
export const advisorMessages = defineMessages(
  {
    advisor: {
      fab: 'Ароматный консультант',
      title: 'Ароматный консультант',
      online: 'Онлайн · AI',
      greeting:
        'Здравствуйте! Подскажу аромат под ваш случай, настроение или подарок. С чего начнём?',
      suggestions: {
        label: 'Можно начать с этого',
        gift: 'Подобрать аромат для подарка',
        day: 'Лёгкий дневной аромат',
        evening: 'Что-то вечернее, восточное',
        delivery: 'Сколько стоит доставка?',
      },
      caution: 'ИИ может ошибаться. Цена и наличие — на карточке',
      inputLabel: 'Сообщение консультанту',
      placeholder: 'Напишите, что вы ищете',
      send: 'Отправить',
      attach: 'Отправить фото',
      photo: 'Ваше фото',
      typing: 'Консультант печатает',
      sendFailed: 'Не отправилось',
      retry: 'Повторить',
      left: 'Сообщений на сегодня осталось: {n}',
      noneLeft: 'Сообщения на сегодня закончились. Продолжим завтра, а пока можно пройти подбор.',
      count: '{n} из {max}',
      refineHint: 'Уточнить подборку',
      refineFailed: 'Не получилось уточнить. Попробуйте ещё раз.',
      refineNoMore: 'Больше подходящих ароматов пока нет. Остались эти.',
      refineNoCheaper: 'Дешевле подходящих ароматов пока нет. Остались эти.',
      refineExhausted:
        'Уточнения для этой подборки закончились. Напишите, что ищете, и подберём заново.',
      surveyText: 'Давайте подберём по пяти коротким вопросам. Это займёт минуту.',
      survey: 'Пройти подбор',
      menu: 'Меню',
      close: 'Закрыть',
      reset: 'Новый разговор',
      resetFailed: 'Не получилось начать заново. Попробуйте ещё раз.',
      loading: 'Открываем разговор',
      loadFailed: 'Не удалось открыть разговор',
      loadFailedText: 'Проверьте соединение и попробуйте ещё раз.',
      reload: 'Обновить',
    },
  },
  {
    advisor: {
      fab: 'Ifor maslahatchisi',
      title: 'Ifor maslahatchisi',
      online: 'Onlayn · AI',
      greeting:
        'Assalomu alaykum! Holatingiz, kayfiyatingiz yoki sovgʻa uchun ifor tanlashda yordam beraman. Nimadan boshlaymiz?',
      suggestions: {
        label: 'Mana bundan boshlash mumkin',
        gift: 'Sovgʻa uchun ifor tanlash',
        day: 'Yengil kunduzgi ifor',
        evening: 'Kechqurun uchun, sharqona',
        delivery: 'Yetkazib berish qancha turadi?',
      },
      caution: 'AI adashishi mumkin. Narx va mavjudligi kartochkada',
      inputLabel: 'Maslahatchiga xabar',
      placeholder: 'Nima izlayotganingizni yozing',
      send: 'Yuborish',
      attach: 'Rasm yuborish',
      photo: 'Siz yuborgan rasm',
      typing: 'Maslahatchi yozmoqda',
      sendFailed: 'Yuborilmadi',
      retry: 'Qaytadan',
      left: 'Bugunga xabarlar qoldi: {n}',
      noneLeft:
        'Bugunga xabarlar tugadi. Ertaga davom etamiz, hozircha ifor tanlashdan oʻtishingiz mumkin.',
      count: '{n} / {max}',
      refineHint: 'Tanlovni aniqlashtirish',
      refineFailed: 'Aniqlashtirib boʻlmadi. Qaytadan urinib koʻring.',
      refineNoMore: 'Hozircha boshqa mos ifor yoʻq. Shular qoladi.',
      refineNoCheaper: 'Bundan arzonroq mos ifor hozircha yoʻq. Shular qoladi.',
      refineExhausted:
        'Bu tanlov uchun aniqlashtirishlar tugadi. Nima izlayotganingizni yozing, qaytadan tanlaymiz.',
      surveyText: 'Besh qisqa savol orqali tanlaymiz. Bir daqiqa ketadi.',
      survey: 'Ifor tanlashga oʻtish',
      menu: 'Menyu',
      close: 'Yopish',
      reset: 'Yangi suhbat',
      resetFailed: 'Qaytadan boshlab boʻlmadi. Qaytadan urinib koʻring.',
      loading: 'Suhbatni ochyapmiz',
      loadFailed: 'Suhbatni ochib boʻlmadi',
      loadFailedText: 'Ulanishni tekshirib, qaytadan urinib koʻring.',
      reload: 'Yangilash',
    },
  },
);
