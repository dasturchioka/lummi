# LUMMI Etap 2: finish plan (2026-12-10 → v1.1.0 on 2026-12-14)

Holat: reja, 2026-12-10. Manba: ТЗ v1.3 (`~/Downloads/LUMMI TZ etap 2 v1.3.pdf`), kod holati `stage-1` @ c0a1d66 (v1.0.20 + 8 commit, hammasi prod'ga chiqmagan). `docs/v2-roadmap.md` 9-dekabrdan eskirgan: 3 va 4-blok o'sha kuni yopildi (ADR 0054–0056).

## Primary goal

Mijoz 14-dekabrgacha 7 blokning hammasini ishlaydigan holda qabul qiladi: do'kon prod'da yangi qoidalar bilan ishlaydi, egasi pul va marketingni bitta joyda ko'radi, mijoz «Подобрать аромат» orqali atir tanlaydi.

## 1. Haqiqiy holat (kod bo'yicha, 2026-12-10)

| Blok | Holat | Qolgani |
|---|---|---|
| 1 Avto «Доставлен», bitta chegirma/ball, to'liq setlar | Kod tayyor | «Не получил» qo'lda qaytarish (ТЗ 2.10), staging QA |
| 2 Club: ball, daraja, sertifikat, Uzum kodi | Kod tayyor | staging QA, prod'da yoqish |
| 3 Referral, bayram kampaniyalari, tug'ilgan kun | Kod tayyor (ADR 0053, 0055, 0056) | staging QA (haqiqiy buyurtma) |
| 4 Xabarnomalar, savat maslahatlari | Kod tayyor (ADR 0054, §2.9) | staging QA: limit, tinch soatlar, obunani bekor qilish |
| 5 Gramm hisobi | Prod'da | yo'q |
| 6 Egasi moliyasi + marketing | **Kod tayyor (10-dek, `feat/finance-report`)**, ko'rib chiqish va staging QA qoldi | ADR 0061–0065 |
| 7 AI tanlov | **Boshlanmagan** | hammasi |

**6-blokda tayyor:** «Деньги» (ADR 0057), 21:00 xulosa (0058), kampaniya + xarajat + «Подарок блогеру» + attribution (0059), «Что работает лучше» (0060).
**6-blokda 10-dekabrda qo'shildi:** «Финансы» (kunlar bo'yicha sotuv/foyda, bonuslar, mijozlar, ballar, sertifikatlar, referrallar + Excel, ADR 0061/0065), mijoz kartasi (0062), «Маркетинг за месяц» + reyting Excel + xulosada yangi mijozlar (0063), rassilka va bayram → kampaniya (0064, migratsiya 0068). Quyidagi ro'yxat shundan oldingi holat edi.

**6-blokda yo'q edi:** (a) «Финансы» bo'limi: 6 hisobot + Excel (ТЗ 2.12 Б), (b) mijoz kartasi: daraja, balans, sertifikat, kim taklif qilgan, 365 kunlik xarid, foyda (2.12 В), (c) bosh sahifada «Маркетинг за месяц» qatori (2.13 п. 6), (d) reyting Excel'i (2.13 п. 5), (e) kunlik xulosada yangi mijozlar kampaniyalar kesimida, (f) rassilkalar va bayram kampaniyalari avtomatik «kampaniya» bo'lishi (2.13 п. 1). Kod bo'yicha: `finance.controller` da faqat `money` va `marketing-ranking` bor.

## 2. Tartib va sabab

**1-o'rin: 7-blok (AI tanlov).** Yagona butunlay boshlanmagan, mijozga ko'rinadigan blok; mijozdan kirish kerak (AI oylik byudjeti), shuning uchun bugunoq so'rash kerak. Xavfi eng katta: tashqi servis, narx, 20 ta kontrol so'rov.
**2-o'rin: 6-blokning qolgani.** Hammasi mavjud ma'lumotdan hisoblanadi, yangi tashqi bog'liqlik yo'q, xavfi past; lekin egasiga ko'rinadi (qabulda pul sanaladi).
**Parallel, har kuni:** 1–5 bloklarning staging QA'si, chunki «100 % tugatish» = kod + QA + prod'da yoqish.

Ikki kishi bo'lsa: biri 7, ikkinchisi 6 (fayllar kesishmaydi: `apps/api/src/finance` va yangi `apps/api/src/picker`).

## 3. Fazalar

### Faza 0: bugun (10-dek), kirish va staging
Mijozdan (oddiy o'zbekcha, `feedback_customer-messages-uzbek-plain`): AI oylik byudjeti va servis; birinchi setlar va bayramlar ro'yxati agar hali kelmagan bo'lsa. Staging'ga 8 ta commit'ni qo'yish, QA ro'yxatini boshlash.
Tekshiruv: staging health yashil, migratsiyalar 0056–0061+ qo'llangan.

### Faza 1: 7-blok (≈ 2,5 kun, 10–12 dek)
1. **AI siz ishlaydigan tanlov**: 5 qadamli so'rovnoma (kimga, mavsum, notalar, to'yinganlik, byudjet) + erkin savat; 3 atir faqat mavjudidan (`available = on hand − reserve`), «Открыть» / «В корзину». Server hisoblaydi. Bu zaxira rejim ham (ТЗ: AI yo'q bo'lsa).
2. **AI matni**: mavjud OpenAI klienti (`apps/api/src/env.ts`, kvitansiya uchun) qayta ishlatiladi; har atirga 1–2 gap «почему вам подходит», RU/UZ, faqat «по мотивам»; 5 aniqlashtirishgacha; kuniga 20 so'rov/mijoz; oylik limit so'mda, yetganda AI'siz rejim + egasiga xabar; telefon/manzil/ID AI'ga yuborilmaydi (ADR 0013).
3. **Profil va ulashish**: «Ароматический профиль» (javoblar + 3 atir), qayta tanlov profildan boshlanadi; «Поделиться» 1080×1350 karta (referral rasmi mexanikasi qayta ishlatiladi), havola referral kodi bilan to'g'ridan-to'g'ri tanlovga; yangi mijozga «Попробовать в наборе 5×5 мл».
4. **Admin «AI-подбор»**: yoq/o'chir, tarix, xarid ulushi, oylik sarf va limit.
5. **Qabul**: 20 kontrol so'rov RU va UZ, hammasi mavjuddan; «Поделиться» kartasi tanlovni ochadi va referalni yozadi.

Anti-pattern: AI javobini ishonib mavjud bo'lmagan atirni ko'rsatish (server tekshiradi, AI faqat matn yozadi); «копия/реплика/оригинал» so'zlari; limitni konstanta qilish (hammasi sozlama).

### Faza 2: 6-blok qolgani (≈ 1,5 kun, 11–13 dek)
1. «Финансы» API: 6 hisobot (sotuv va foyda, bonuslar, ballar, sertifikatlar, referrallar, mijozlar), davr bo'yicha; hisoblash `finance/` dagi mavjud qoidalar bilan (ADR 0057).
2. Admin «Финансы» sahifasi + Excel (`exceljs` allaqachon bor, `reports/*-workbook.ts` namunasi).
3. Mijoz kartasi (2.12 В) `customers-view`da.
4. Bosh sahifada «Маркетинг за месяц» qatori; reyting Excel; kunlik xulosaga yangi mijozlar kampaniya bo'yicha.
5. Rassilka va bayram kampaniyalari → kampaniya (2.13 п. 1).
6. Qabul: ТЗ «Финансы» va «Маркетинг» misollari (kontrol buyurtmalar bilan qo'lda hisob mos kelishi). Menejer bu raqamlarni ko'rmaydi.

### Faza 3: QA va chiqarish (13–14 dek)
ТЗ 6-bo'limdagi barcha qabul misollari staging'da (390 px, RU/UZ); deploy oldidan dump; sozlamalarni yoqish tartibi: avto-«Доставлен» → Club → referral → xabarnomalar (eski bazaga birdan ketmasligi tekshiriladi); tag `v1.1.0` tushgacha; smoke bot va Mini App.

## 4. Muddat haqida halol baho

Qolgan: 7-blok ≈ 2,5 kun + 6-blok ≈ 1,5 kun + QA/chiqarish ≈ 1 kun = ≈ 5 kun ish, 14-dekabrgacha 11-dekabr (ombor kuni) bilan 4–5 ish kuni bor. Bir kishi bilan zich; ikki kishi bilan sig'adi. Shuning uchun kesish tartibi:

**Vaqt yetmasa, shu tartibda keyingiga:** reyting Excel'i → rassilka-kampaniya avtobog'lanishi (2.13 п. 1) → mijoz kartasi → «Финансы» Excel'lari → «Поделиться» kartasi. **Hech qachon kesilmaydi:** AI siz zaxira rejim, limit/byudjet himoyasi, 1–5 bloklar QA'si va dump bilan deploy.

## 5. Mijozdan kerak

AI oylik byudjeti va servis tanlovi (bloklovchi); ТЗ 7-bo'lim ro'yxatidan hali kelmaganlari: birinchi setlar tarkibi/narxi, bayramlar ro'yxati, joriy kampaniyalar va blogerlar xarajati. Tekshirish: `docs/open-questions.md`.
