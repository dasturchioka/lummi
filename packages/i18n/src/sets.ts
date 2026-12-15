import { defineMessages } from './define';

/**
 * The two sets (ADR 0009): the Discovery set screen, the builder and the set lines of the cart and
 * orders. Its own namespace (`@lummi/i18n/sets`), imported only by those lazy screens, so the Mini
 * App's first screen does not carry these strings (ADR 0030 budget). Keys must match in both
 * languages or typecheck fails.
 */
export const setsMessages = defineMessages(
  {
    sets: {
      setsLabel: 'Наборы',
      /**
       * Each Discovery set by the ml of its vials (ADR 0042): its name on the card and screen
       * (`title`), the line under it (`lead`) and its name on a cart or order line (`line`).
       */
      discovery: {
        10: {
          title: 'Discovery set',
          lead: 'Пять ароматов по 10 мл в одной коробке',
          line: 'Discovery set',
        },
        5: {
          title: 'Discovery set 5 × 5 мл',
          lead: 'Пять ароматов по 5 мл: познакомиться с LUMMI',
          line: 'Discovery set 5 × 5 мл',
        },
      },
      /** The line under a set the owner added with its own count of vials (ADR 0047): the count is the list below. */
      leadAny: 'Ароматы по {ml} мл в одной коробке',
      inside: 'Что внутри',
      toCart: 'В корзину',
      soldOut: 'Нет в наличии',
      notReady: 'Набор скоро появится в продаже',
      added: 'Добавлено в корзину',
      builderCardText: 'Пять разных ароматов по 10 мл по цене Discovery set',
      builderTitle: 'Свой набор',
      builderLead: 'Выберите пять разных ароматов, каждый по 10 мл. Цена набора фиксирована.',
      /** The same for a constructor set with its own count (2026-12-08). */
      builderLeadN: {
        one: 'Выберите {n} аромат, по {ml} мл. Цена набора фиксирована.',
        few: 'Выберите {n} разных аромата, каждый по {ml} мл. Цена набора фиксирована.',
        many: 'Выберите {n} разных ароматов, каждый по {ml} мл. Цена набора фиксирована.',
        other: 'Выберите {n} разных аромата, каждый по {ml} мл. Цена набора фиксирована.',
      },
      /** The line under a constructor set's name in the list: the customer picks the fragrances. */
      leadConstructor: {
        one: 'Соберите сами: {n} аромат по {ml} мл',
        few: 'Соберите сами: {n} аромата по {ml} мл',
        many: 'Соберите сами: {n} ароматов по {ml} мл',
        other: 'Соберите сами: {n} аромата по {ml} мл',
      },
      chosen: 'Выбрано {n} из {size}',
      pickMore: {
        one: 'Выберите ещё {n} аромат',
        few: 'Выберите ещё {n} аромата',
        many: 'Выберите ещё {n} ароматов',
        other: 'Выберите ещё {n} аромата',
      },
      pick: 'Выбрать: {name}',
      unpick: 'Убрать из набора: {name}',
      noMore: 'Уже выбрано {n}',
      empty: 'Сейчас нет ароматов для набора',
      emptyText: 'Все {ml} мл разобрали. Загляните чуть позже.',
      lineBuilder: 'Свой набор',
      unavailable: 'Одного из ароматов уже нет в {ml} мл. Выберите другой.',
      unavailableNamed: 'Закончились {ml} мл: {names}. Выберите замену.',
      unavailableShort: 'Закончились {ml} мл: {names}',
      inCartAbove: '{name} {ml} мл уже в корзине выше',
      editBuilder: 'Изменить набор',
      failed: 'Не удалось добавить набор. Попробуйте ещё раз.',
    },
  },
  {
    sets: {
      setsLabel: 'Toʻplamlar',
      leadAny: 'Bitta qutida {ml} ml’dan iforlar',
      discovery: {
        10: {
          title: 'Discovery set',
          lead: 'Bitta qutida 10 ml’dan beshta ifor',
          line: 'Discovery set',
        },
        5: {
          title: 'Discovery set 5 × 5 ml',
          lead: '5 ml’dan beshta ifor: LUMMI bilan tanishish uchun',
          line: 'Discovery set 5 × 5 ml',
        },
      },
      inside: 'Ichida nima bor',
      toCart: 'Savatga',
      soldOut: 'Sotuvda yoʻq',
      notReady: 'Toʻplam tez orada sotuvga chiqadi',
      added: 'Savatga qoʻshildi',
      builderCardText: 'Discovery set narxida 10 ml’dan beshta turli ifor',
      builderTitle: 'Oʻz toʻplamim',
      builderLead: 'Beshta turli iforni tanlang, har biri 10 ml. Toʻplam narxi qat’iy.',
      builderLeadN: {
        one: '{n} ta iforni tanlang, {ml} ml. Toʻplam narxi qat’iy.',
        few: 'Turli {n} ta iforni tanlang, har biri {ml} ml. Toʻplam narxi qat’iy.',
        many: 'Turli {n} ta iforni tanlang, har biri {ml} ml. Toʻplam narxi qat’iy.',
        other: 'Turli {n} ta iforni tanlang, har biri {ml} ml. Toʻplam narxi qat’iy.',
      },
      leadConstructor: {
        one: 'Oʻzingiz yigʻing: {ml} ml’dan {n} ta ifor',
        few: 'Oʻzingiz yigʻing: {ml} ml’dan {n} ta ifor',
        many: 'Oʻzingiz yigʻing: {ml} ml’dan {n} ta ifor',
        other: 'Oʻzingiz yigʻing: {ml} ml’dan {n} ta ifor',
      },
      chosen: 'Tanlandi: {n} / {size}',
      pickMore: {
        one: 'Yana {n} ta ifor tanlang',
        few: 'Yana {n} ta ifor tanlang',
        many: 'Yana {n} ta ifor tanlang',
        other: 'Yana {n} ta ifor tanlang',
      },
      pick: 'Tanlash: {name}',
      unpick: 'Toʻplamdan olib tashlash: {name}',
      noMore: '{n} ta tanlangan',
      empty: 'Hozir toʻplam uchun iforlar yoʻq',
      emptyText: '{ml} ml’lar tugadi. Birozdan keyin kiring.',
      lineBuilder: 'Oʻz toʻplamim',
      unavailable: 'Iforlardan birining {ml} ml’i qolmadi. Boshqasini tanlang.',
      unavailableNamed: '{ml} ml tugadi: {names}. Oʻrniga boshqasini tanlang.',
      unavailableShort: '{ml} ml tugadi: {names}',
      inCartAbove: '{name} {ml} ml yuqoridagi savatda allaqachon bor',
      editBuilder: 'Toʻplamni oʻzgartirish',
      failed: 'Toʻplamni qoʻshib boʻlmadi. Yana urinib koʻring.',
    },
  },
);
