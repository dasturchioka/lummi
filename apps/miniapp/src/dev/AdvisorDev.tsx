/**
 * DEV ONLY: the AI advisor chat answering from a script, so it can be looked at (and tapped
 * through) with no API and no AI key: `/dev/advisor`. Try: «подарок» or «вечерний» (three cards,
 * then «Свежее / Дешевле / Ещё»), «доставка» (a plain answer), «ошибка» (a failed send, then
 * «Повторить» works), «опрос» (the survey offer). The count starts at 5: the quiet hint shows
 * from the third message. The route exists only under `import.meta.env.DEV`.
 */
import type {
  AdvisorReplyDto,
  AdvisorStateDto,
  FragranceListItem,
  VolumeCard,
} from '@lummi/contracts';
import { advisorMessages } from '@lummi/i18n/advisor';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { setAdvisorTransport, type AdvisorTransport } from '../advisor/queries';
import { usePrefs } from '../lib/prefs';
import { Advisor } from '../screens/Advisor';

const volume = (ml: 10 | 30 | 50, price: number, photo: string): VolumeCard => ({
  ml,
  price,
  salePrice: null,
  salePercent: null,
  saleEndsAt: null,
  effectivePrice: price,
  wasPrice: null,
  available: 12,
  shown: 7,
  photo,
});

const bottle = (slug: string, name: string, brand: string, base: number): FragranceListItem => ({
  slug,
  name,
  brand,
  type: 'unisex',
  family: null,
  keyNotes: {
    ru: ['бергамот', 'ваниль', 'кедр'],
    uz: ['bergamot', 'vanil', 'kedr'],
  },
  isHit: false,
  isNew: false,
  from: { price: base, ml: 10, regularPrice: null, wasPrice: null },
  soldOut: false,
  photo: '32c0930f6c672207',
  volumes: [
    volume(10, base, '32c0930f6c672207'),
    volume(30, base * 2, 'e72fb0b319a12df8'),
    volume(50, base * 3, '0583e3c60c88b024'),
  ],
});

const FRAGRANCES = [
  bottle('symphony', 'Symphony', 'Louis Vuitton', 69_000),
  bottle('aurora', 'Aurora', 'Maison Francis Kurkdjian', 79_000),
  bottle('nocturne', 'Nocturne', 'Tom Ford', 89_000),
  bottle('soleil', 'Soleil', 'Dior', 69_000),
  bottle('velours', 'Velours', 'Creed', 99_000),
  bottle('brume', 'Brume', 'Chanel', 79_000),
];

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function script(language: 'ru' | 'uz'): AdvisorTransport {
  const a = advisorMessages[language].advisor;
  let left = 5;
  let shift = 0;
  let sent = 0;
  let asked = 0;
  const cards = (why: string[]) =>
    [0, 1, 2].map((k) => ({
      fragrance: FRAGRANCES[(shift + k) % FRAGRANCES.length]!,
      why: why[k] ?? null,
    }));
  const state = (): AdvisorStateDto => ({
    enabled: true,
    photos: true,
    history: [{ role: 'bot', text: a.greeting }],
    picks: [],
    sessionId: null,
    messagesLeftToday: left,
  });
  const WHY = [
    'Тёплый и мягкий, хорошо звучит вечером.',
    'Свежий старт и спокойное сухое послевкусие.',
    'Уверенный шлейф, который остаётся надолго.',
  ];
  return {
    state: async () => {
      await pause(500);
      return state();
    },
    reset: async () => {
      await pause(300);
      left = 5;
      shift = 0;
      return { ok: true, state: state() };
    },
    photo: async () => {
      await pause(1400);
      left = Math.max(0, left - 1);
      return {
        ok: true,
        reply: {
          reply:
            language === 'uz'
              ? 'Chiroyli flakon ekan. Shunga yaqin hidlarni koʻrsataman.'
              : 'Красивый флакон. Покажу ароматы, близкие по характеру.',
          picks: cards(WHY),
          sessionId: 7,
          fewMatches: false,
          clarificationsLeft: 5,
          offerSurvey: false,
          messagesLeftToday: left,
        },
      };
    },
    say: async (text): Promise<Awaited<ReturnType<AdvisorTransport['say']>>> => {
      await pause(1100);
      const t = text.toLowerCase();
      // like the server: the advisor answers in the language the customer writes
      const uz = !/[а-яё]/i.test(text);
      if (t.includes('ошибк') || t.includes('xato')) {
        if (sent++ % 2 === 0) return { ok: false, failure: 'network' };
      }
      left = Math.max(0, left - 1);
      const base: AdvisorReplyDto = {
        reply: null,
        picks: [],
        sessionId: null,
        fewMatches: false,
        clarificationsLeft: 5,
        offerSurvey: false,
        messagesLeftToday: left,
      };
      if (t.includes('опрос') || t.includes('so‘rov'))
        return { ok: true, reply: { ...base, offerSurvey: true } };
      if (t.includes('достав') || t.includes('yetkaz')) {
        return {
          ok: true,
          reply: {
            ...base,
            reply: uz
              ? 'Yetkazib berish butun O‘zbekiston bo‘ylab BTS orqali. Aniq narxni buyurtma berishda ko‘rasiz, 250 000 so‘mdan esa bepul.'
              : 'Доставка по Узбекистану через BTS. Точную сумму вы увидите при оформлении заказа, а от 250 000 сум она бесплатная.',
          },
        };
      }
      if (/подар|вечер|день|дневн|sovg|ifor|kech/.test(t)) {
        return {
          ok: true,
          reply: {
            ...base,
            reply: uz
              ? 'Sizga mos uchta atir topdim. Yengilroq yoki arzonroq kerak bo‘lsa, ayting.'
              : 'Нашёл три аромата, которые подойдут. Если захотите свежее или дешевле, скажите.',
            picks: cards(WHY),
            sessionId: 7,
          },
        };
      }
      const say = (ru: string, uzText: string) => ({
        ok: true as const,
        reply: { ...base, reply: uz ? uzText : ru },
      });
      if (/kimsan|kimsiz|кто ты|кто вы/.test(t))
        return say(
          'Я ИИ-консультант LUMMI, помогаю подобрать аромат. Вы ищете его себе или в подарок?',
          'Men LUMMI’ning AI maslahatchisiman, atir tanlashda yordam beraman. Oʻzingizga qidiryapsizmi yoki sovgʻagami?',
        );
      if (/salom|привет|здравствуй/.test(t))
        return say(
          'Здравствуйте! Рады вас видеть. Для кого будем выбирать аромат?',
          'Assalomu alaykum! Xush kelibsiz. Atirni kim uchun tanlaymiz?',
        );
      // the script, like the server, does not say the same line twice
      const lines = [
        say(
          'Расскажите чуть подробнее: для кого аромат?',
          'Biroz batafsilroq ayting: atir kim uchun?',
        ),
        say(
          'А что вам ближе: свежее и лёгкое или тёплое и сладкое?',
          'Sizga qaysi biri yaqinroq: yengil va salqinmi yoki iliq va shirinmi?',
        ),
        say(
          'Когда планируете носить: днём на каждый день или вечером?',
          'Qachon ishlatasiz: kunduzi har kuni yoki kechqurunmi?',
        ),
      ];
      return lines[asked++ % lines.length]!;
    },
    refine: async (_id, kind) => {
      await pause(800);
      if (kind === 'more' && shift >= 3) return { ok: false, failure: 'no_more' };
      shift += kind === 'more' ? 1 : 2;
      return {
        ok: true,
        result: {
          id: 7,
          answers: {
            audience: 'unisex',
            season: 'any',
            tastes: ['fresh'],
            intensity: 'medium',
            budget: 'mid',
          },
          picks: cards(WHY),
          aiUsed: true,
          clarificationsLeft: 3,
          requestsLeftToday: 10,
          fewMatches: false,
          createdAt: new Date().toISOString(),
        },
      };
    },
  };
}

export function AdvisorDev() {
  const { language } = usePrefs();
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  // the script is set before the chat's first query runs, and a language switch restarts it
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setAdvisorTransport(script(language));
    qc.clear();
    setReady(true);
    return () => setAdvisorTransport(null);
  }, [language, qc]);
  if (!ready) return null;
  return (
    <QueryClientProvider client={qc}>
      <Advisor key={language} />
    </QueryClientProvider>
  );
}
