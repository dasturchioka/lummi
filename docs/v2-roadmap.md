# LUMMI 2-bosqich (ТЗ v1.3, 2026-12-03): yo'l xaritasi va 10 kunlik reja

Holat: tasdiqlangan reja, 2026-12-08. Manba: mijozning «LUMMI TZ etap 2 v1.3.pdf» (ТЗ v1.2 ni to'liq almashtiradi). Parametrlar (ТЗ 3-bo'lim) 2026-12-07 kuni mijoz tomonidan tasdiqlangan.

**Muddat:** ish 2026-12-04 da boshlangan, 10 kalendar kun → **2026-12-14 (dushanba)**, prod tegi shu kuni tushgacha. 8-dekabr 5-kun. Qoida: oxirgi kunga sig'maydigan narsa keyingi sprintga o'tadi, sifat muddatdan muhimroq.

Avvalgi versiyadagi xato: reja 5 bandli qisqa ro'yxatga qarab tuzilgan edi, haqiqiy ТЗ da 7 blok va 13 modul bor. Mijozga yuborilgan "6 ta savol" ham ТЗ bilan mos emas edi, mijoz ТЗ dagi raqamlarni yozib javob berdi. Shu raqamlar asos.

## 1. Haqiqiy holat (kod bo'yicha, 2026-12-08)

| Blok | Tarkibi | Holat | Izoh |
|---|---|---|---|
| 5 | Gramm hisobi | **Done** | v1.0.14, prod'da (ADR 0046) |
| 1 | «Доставлен» avtomatik (72 soat) | **Done (8-dek)**, prod'da hali yo'q | ADR 0049, `AutoDeliver` sweep, sozlama o'chiq. Qoldi: «olmadim» deganda qo'lda qaytarish (ball daftari bilan) |
| 1 | Bitta chegirma yoki ball qoidasi | **Done** | ADR 0051. Sertifikat va ball `quote()` da: ball lotlardan (avval tugaydigani) sarflanadi, 30 % chegara, xush kelibsiz ballari buyurtma ≥150 000 da, bekor qilsa lotlarga qaytadi (tugagan lot qayta tirilmaydi). Ball yig'ish tayyor (migratsiya 0057, `points-accrual` sweep: Доставлен da lot, 7 kundan keyin keladi, foiz buyurtmada muzlatiladi). Muddat tugashi (`expire`) va 03:00 daraja sweep'i tayyor (ko'tarilish darhol, tushish 14 kun ogohlantirish + oyiga bir). Sertifikat berish tayyor (Discovery set «Доставлен» → 50 000 / 30 kun, foizli huquq o'rniga; Uzum kodi botda; manba buyurtma qaytarilsa yopiladi). Xush kelibsiz (ro'yxatdan o'tganda) va sharh ballari (e'lon qilinganda, bir marta) tayyor. Qaytarishda clawback, daraja xabarlari (bot), Profil ekrani (GET /me/club + Mini App) va admin'da daraja jadvalini tahrirlash tayyor. Admin «Loyalty» (balans, qo'lda ball, Uzum kodlari) va bot xabarlari tayyor: sertifikat berildi (yetkazilgan xabar ichida), sertifikat eslatmalari (7 va 1 kun), «ball keldi», «ball kuyadi» (`ClubNotices`, 10:00 Toshkent). Qoldi: staging'da ko'z bilan sinov |
| 1 | To'liq hajmli to'plamlar (2–5 atir, 30/50 ml) | **Done (9-dek)**, prod'da v1.0.18 | 2–10 atirli, 5/10/30 ml setlar va konstruktor (ADR 0047, 0048, 0052) |
| 2 | LUMMI Club: ball, 3 daraja, sharh bonusi, sertifikat 50 000, Uzum kodi LUMMI50 | **Kod tayyor**, prod'da v1.0.18 | Ball, daraja, sertifikat, Profil, admin «Loyalty», bot xabarlari tayyor. Qoldi: staging'da ko'z bilan QA, prod'da yoqish |
| 3 | Referral | **Done (staging'da ko'z bilan sinov qoldi)** | ADR 0053, migratsiya 0061. `r_<code>` havola, do'stga 25 000 (99 000 dan, birinchi buyurtma), taklif qilganga 25 000 ball «Доставлен» + 7 kun, oyiga 10 ta, himoya (o'z telefoni/oluvchisi/punkti). Dastur `referral.enabled` bilan o'chiq yetkaziladi. Profil «Подарить другу» kartasi (summa API dan, «Заработать» yo'q), canvas'da chizilgan 1080×1350 ulashish rasmi (lazy), do'stga savat va Profilda «Подарок от друга … до …» qatori, admin «Рефералы» (takliflar + rad etilgan urinishlar, RU/UZ sabablar) tayyor. Qoldi: staging'da haqiqiy buyurtma bilan sinov (mijoz telefoni kerak) |
| 3 | Bayram kampaniyalari, tug'ilgan kun (darajaga qarab sovg'a) | Partial | Tug'ilgan kun va xabarlar bor (hozir 20 %), kampaniya yo'q |
| 4 | Aqlli xabarnomalar, savat maslahatlari | Partial | Savat maslahatlari (§2.9) tayyor, `feat/cart-hints`: so'mda matn (foiz yo'q), 10 ml taklifi «yetkazish bepul (−25 000)», «Возьмите объём больше: 50 мл всего на 70 000 дороже» + bir tegish bilan almashtirish (`PUT /cart/lines/:id/step-up`), kartada «Вы получите N баллов» (daraja foizida). Hammasini server hisoblaydi. Yuborish (outbox, bot), sharh/zaxira/to'plam eslatmalari bor. Yangi 7 ssenariy (§2.8) yo'q |
| 6 | Egasi uchun moliya + marketing | **Started (9-dek)**: bosh sahifada «Деньги» bloki tayyor (ADR 0057). Qoldi: 21:00 xulosa, «Финансы» hisobotlari + Excel, marketing xarajatlari va reyting, mijoz kartasi | Bosh sahifada faqat sof sotuv; kampaniya havolalari va promokod hisoboti bor, xarajat yo'q |
| 7 | AI tanlov, test, ishga tushirish | Not Started | Chek uchun OpenAI mijozi bor (qayta ishlatiladi) |

Taxminiy tayyorlik (2026-12-09): ~55–60 % (7 blokdan 4 tasi kodda tayyor, 2 tasi qisman, 2 tasi boshlanmagan: referral/6/7).

## 2. Kun-kunlik reja (4–14 dekabr)

**Maqsad:** LUMMI Club prod'da to'liq ishlaydi: buyurtma avtomatik «Доставлен» bo'ladi, ball yig'iladi va ishlatiladi (bitta chegirma yoki ball qoidasi bilan), Discovery'dan keyin sertifikat beriladi.

**Sig'im:** 8–14 dekabr = 7 kun (11-dekabr ombor kuni, dev ishi davom etadi). Ish: P0 ≈ 5 kun, P1 ≈ 2,3 kun. Zaxira deyarli yo'q: P1 birinchi bo'lib chetga chiqadi.

| Sana | Ish | Baho | Natija |
|---|---|---|---|
| 8-dek (Du) | **Tayyor:** «Доставлен» avtomatik 72 soat, ADR 0049 (faqat yoqilgandan keyin BTS'ga topshirilganlar; kod va testlar yashil, commit qilinmagan). **Tayyor:** ADR 0050 «LUMMI Club daftari», migratsiya 0056 (ball lotlari va jurnali, sertifikat, Uzum kodi, daraja ustunlari), `club.*` sozlamalari, daraja/ball hisobi (ТЗ misollari testda). Qoldi: staging'ga qo'yish | 1,0 | Migratsiya staging'da |
| 9-dek (Se) | `quote.ts`: sertifikat va ball qo'shiladi, bitta chegirma yoki ball qoidasi (ADR 0051 yozilgan 8-dek). Bitta vertikal bo'lak: kontrakt → `quote()` + ТЗ testlari → buyurtmada ushlash/qaytarish → ekranlar (tsc 7 joyda sinadi: orders.service, admin-orders, export, card-view, admin order-sections, Mini App DiscountChoice) | 1,5 | Pul testlari yashil, staging'da |
| 10-dek (Ch) | Ball: 7 kunlik kechikish, daraja 5/7/10 %, 30 % gacha to'lov, 120 kun muddat, xush kelibsiz 5 000, sharh bonusi, Profil ekrani, admin «Loyalty» (balans, qo'lda sababi bilan). **Egasiga demo** | 1,5 | Ball oqimi staging'da |
| 11-dek (Pa) | Sertifikat 50 000 (mini-app) + Uzum kodi LUMMI50 (botda, kiritilgandan 30 kun). Ombor kuni: demo yo'q | 1,0 | Sertifikat oqimi staging'da |
| 12-dek (Ju) | P1: referral (havola, 25 000 do'stga / 25 000 ball taklif qilganga, himoya) + savat maslahatlari (so'mda) | 1,3 | Referral staging'da |
| 13-dek (Sh) | P1: xabarnomalar (birinchi buyurtma 24 soat, savat 3 s/24 s, muddat tugash, tungi soat, limit). Regressiya, staging'da QA (390 px, RU/UZ). **Egasiga yakuniy demo** | 1,0 | QA hisoboti, demo |
| 14-dek (Ya) | Deploy oldidan dump, prod tegi (tushgacha), smoke, bot va Mini App tekshiruvi | 0,5 | Prod'da, tag `v1.1.0` |

**Chetga chiqish tartibi** (vaqt yetmasa, shu tartibda keyingi sprintga): xabarnomalar → savat maslahatlari → referral. P0 ni (8–11 dekabr) hech qachon kesmaymiz.

**Keyingi sprintga (sana mijoz bilan kelishiladi):** 6-blok (moliya + marketing, eng katta), 7-blok (AI), to'liq hajmli to'plamlar, bayram kampaniyalari, tug'ilgan kun darajaga qarab, daraja xabari, «to'plam → flakon», sertifikat kartasi maketi.

## 3. Xavflar

| Xavf | Ta'sir | Chora |
|---|---|---|
| **«Доставлен» avtomatik yoqilganda eski buyurtmalar birdan yetkazilgan bo'ladi** | Eski buyurtmalarga ball, sharh so'rovi, referral bonusi ketadi | Faqat yoqilgan vaqtdan keyingi buyurtmalar. Xabarnomalar va xush kelibsiz ballari ham faqat ishga tushgandan keyingi ro'yxatdan o'tganlarga (ТЗ 2.4, 2.8) |
| Pul mantig'i (`quote.ts`) qayta yoziladi | Xato = haqiqiy yo'qotish | ТЗ ning qabul misollari testga aylantiriladi (50 ml 299 000 − 50 000 = 249 000, bepul yetkazish) |
| Hajm: ТЗ 1.2 uchun 10 ish kuni berilgan edi, 1.3 da ko'proq | 10 kalendar kunda hammasi sig'maydi | P0/P1/P2 chegarasi, 6 va 7-blok keyinga |
| Ball = qarz | Egasi bilan hisob-kitob | Admin'da eng kamida «Loyalty»: balans, qo'lda qo'shish/ayirish sababi bilan (ТЗ 4). To'liq moliya keyin |
| 11 dekabr ombor kuni | Egasi QA qila olmaydi | Demo 10 va 13 dekabrga |
| Daraja nomlari va sertifikat maketi mijozdan kelmagan | P0 ni to'xtatishi mumkin | Nomlar sozlama (vaqtincha «1/2/3-daraja»), maket 14-dekabrdan keyin ham bo'lishi mumkin |
| Prod'da haqiqiy buyurtmalar | | Migratsiya bir reliz orqaga mos, oldin staging, deploy oldidan dump, teg 14-dekabr tushgacha |

## 4. Mijozdan kerak (ТЗ 7-bo'lim)

Bloklovchi (P0 uchun): daraja nomlari; sertifikat kartasi matni va maketi (matni ТЗ da bor, maket kerak). Keyingi sprint uchun: AI oylik byudjeti va xizmat tanlovi, birinchi to'plamlar tarkibi va narxi, bayramlar ro'yxati, joriy kampaniyalar va blogerlar xarajati, eng ko'p sotiladigan atirlar zichligi.

AI haqida mijoz so'raganlari: xizmat va bitta tanlov narxi. Bitta tanlovga taxminan 5 mingga yaqin kirish token (zaxiradagi atirlar ro'yxati) va ~500 chiqish token ketadi, 5 aniqlashtirishgacha. Aniq narx tanlangan modelga bog'liq, hisoblab beriladi. Mijoz shartlari (telefon/manzilni tozalash, Telegram ID va buyurtma raqamini yubormaslik, o'qitishga ishlatmaslik sozlamasi, oylik limit admin'da) qabul qilinadi.

## 5. Tayyor bo'lish mezoni (har blok)

- [ ] ТЗ qabul misollari avtomatik testga aylantirilgan va yashil
- [ ] Orqaga mos migratsiya, staging'da QA (brauzer, 390 px, RU/UZ)
- [ ] Amallar jurnalda (muallif va sabab bilan)
- [ ] Eski mijozlarga hech narsa birdan ketmaydi
- [ ] Egasi demo ko'rdi, keyin prod tegi

## 6. Muhim sanalar

| Sana | Voqea |
|---|---|
| 4-dek | Ish boshlangan |
| 8-dek | ADR 0049, jadvallar, avtomatik «Доставлен» |
| 9-dek | Chegirma/ball qoidasi (`quote.ts`) staging'da |
| 10-dek | Ball oqimi staging'da, demo egasiga |
| 11-dek | Ombor tortish kuni, dev davom, demo yo'q |
| 12-dek | P1: referral, savat maslahatlari |
| 13-dek | P1: xabarnomalar, regressiya, yakuniy demo |
| 14-dek | Prod tegi tushgacha, smoke |
