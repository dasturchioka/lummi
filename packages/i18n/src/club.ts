import { defineMessages } from './define';

/**
 * Profile «LUMMI Club» (TZ Etap 2 §2.4, ADR 0050). Its own namespace (`@lummi/i18n/club`), imported
 * only by the lazy Profile, so the Mini App's first screen does not carry it. Keys must match in
 * both languages or typecheck fails. Tier names come from the owner's settings, never from here.
 */
export const clubMessages = defineMessages(
  {
    club: {
      title: 'LUMMI Club',
      tier: 'Ваш уровень: {name}',
      noTier: 'Уровень откроется с первого заказа',
      cashback: '{percent}% баллами с каждого заказа',
      toNext: 'До уровня «{name}»: ещё {amount} покупок за {days} дней',
      downgrade: 'Если покупок не станет больше, {date} уровень снизится',
      balance: 'Баллы',
      balanceHint: '1 балл = 1 сум. Можно оплатить до {percent}% стоимости товаров.',
      welcomeHint: 'Из них {amount} приветственных: на заказ от {min}.',
      pending: 'Скоро придут: {amount}',
      pendingOn: 'Скоро придут: {amount} · {date}',
      endingSoon: 'Сгорят {amount}: баллы действуют до {date}',
      certificate: 'Сертификат на {amount}',
      certificateTerms:
        'На один флакон 30 или 50 мл. В корзине применится сам, до {date} включительно.',
      history: 'История баллов',
      noHistory: 'Пока движений нет',
      order: 'заказ № {number}',
      reason: {
        purchase: 'Покупка',
        welcome: 'Приветственные баллы',
        review: 'Отзыв',
        order: 'Оплата заказа',
        order_released: 'Возврат за отменённый заказ',
        expired: 'Срок действия закончился',
        manual: 'Начислено вручную',
        referral: 'Подарок за приглашение друга',
      },
      kind: {
        earn: 'Начисление',
        spend: 'Списание',
        release: 'Возврат',
        expire: 'Сгорели',
        clawback: 'Удержание',
        adjust: 'Корректировка',
      },
    },
    referral: {
      title: 'Подарите другу',
      lead: 'Друг получит {amount} на первый заказ от {min}. Вам — {points} на баллы после доставки его заказа.',
      button: 'Подарить другу {amount}',
      copied: 'Ссылка скопирована',
      opened: 'Открыли',
      ordered: 'Заказали',
      rewarded: 'Баллы получены',
      note: 'Баллы на {points} придут через {days} дн. после доставки заказа друга.',
      friendGift: 'Подарок от друга: {amount} на первый заказ от {min}, до {date} включительно.',
      shareText: 'Узнай свой аромат LUMMI. {amount} в подарок на первый заказ',
      card: { title: 'Подарок от друга', amount: '{amount}', sub: 'на первый заказ в LUMMI.' },
    },
  },
  {
    club: {
      title: 'LUMMI Club',
      tier: 'Darajangiz: {name}',
      noTier: 'Daraja birinchi buyurtmadan ochiladi',
      cashback: 'Har buyurtmadan {percent}% ball',
      toNext: '«{name}» darajasigacha: {days} kunda yana {amount} xarid',
      downgrade: 'Xaridlar oshmasa, {date} kuni daraja pasayadi',
      balance: 'Ballar',
      balanceHint: '1 ball = 1 soʻm. Mahsulotlar narxining {percent}% gachasini toʻlash mumkin.',
      welcomeHint: 'Shundan {amount} xush kelibsiz balli: {min} dan buyurtmaga.',
      pending: 'Tez orada keladi: {amount}',
      pendingOn: 'Tez orada keladi: {amount} · {date}',
      endingSoon: '{amount} ball kuyadi: {date} gacha amal qiladi',
      certificate: '{amount} sertifikat',
      certificateTerms:
        'Bitta 30 yoki 50 ml flakonga. Savatda oʻzi qoʻllanadi, {date} kuni oxirigacha.',
      history: 'Ballar tarixi',
      noHistory: 'Hozircha harakat yoʻq',
      order: '№ {number} buyurtma',
      reason: {
        purchase: 'Xarid',
        welcome: 'Xush kelibsiz ballari',
        review: 'Sharh',
        order: 'Buyurtma uchun toʻlov',
        order_released: 'Bekor qilingan buyurtma uchun qaytarish',
        expired: 'Amal qilish muddati tugadi',
        manual: 'Qoʻlda qoʻshildi',
        referral: 'Doʻstni taklif qilgani uchun sovgʻa',
      },
      kind: {
        earn: 'Qoʻshildi',
        spend: 'Yechildi',
        release: 'Qaytarildi',
        expire: 'Kuydi',
        clawback: 'Ushlab qolindi',
        adjust: 'Tuzatish',
      },
    },
    referral: {
      title: 'Doʻstingizga sovgʻa',
      lead: 'Doʻstingiz {min} dan birinchi buyurtmaga {amount} oladi. Siz — uning buyurtmasi yetkazilgach {points} qiymatida ball.',
      button: 'Doʻstingizga {amount} sovgʻa qiling',
      copied: 'Havola nusxalandi',
      opened: 'Ochdi',
      ordered: 'Buyurtma berdi',
      rewarded: 'Ball olindi',
      note: 'Doʻstingiz buyurtmasi yetkazilganidan {days} kun keyin {points} qiymatida ball keladi.',
      friendGift:
        'Doʻstdan sovgʻa: {min} dan birinchi buyurtmaga {amount}, {date} kuni oxirigacha.',
      shareText: 'LUMMI atiringni top. Birinchi buyurtmaga {amount} sovgʻa',
      card: { title: 'Doʻstdan sovgʻa', amount: '{amount}', sub: 'LUMMI’da birinchi buyurtmaga.' },
    },
  },
);
export type ClubMessages = (typeof clubMessages)['ru'];
