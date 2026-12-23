/**
 * The page Claude opens to connect (ADR 0045): who asks, what it will be able to do, and the
 * staff login form. Plain server-rendered HTML in the brand's colours; no script.
 */

export type PageLang = 'ru' | 'uz';

const TEXT = {
  ru: {
    title: 'Подключение к LUMMI',
    asks: (client: string) => `${client} просит доступ к управлению магазином LUMMI.`,
    can: 'Он сможет делать всё, что владелец делает в панели: заказы, оплаты, каталог, склад, промокоды, рассылки, настройки. Каждое действие попадёт в журнал с пометкой «через Claude».',
    to: (host: string) =>
      `Доступ получит: ${host}. Если это подключение начали не вы, закройте страницу.`,
    login: 'Логин',
    password: 'Пароль',
    submit: 'Разрешить доступ',
    note: 'Отключить доступ можно в любой момент: настройка «Доступ из Claude (MCP)» или смена пароля.',
    errors: {
      invalid_credentials: 'Неверный логин или пароль.',
      locked: (at: string) => `Слишком много попыток. Попробуйте после ${at}.`,
      no_access: 'Этот аккаунт отключён.',
      not_owner: 'Подключить Claude может только владелец.',
      temporary_password: 'Сначала смените временный пароль в панели.',
      inactive: 'Этот аккаунт отключён.',
      disabled: 'Доступ из Claude выключен в настройках.',
    },
    bad: 'Ссылка подключения неверна или устарела. Начните подключение в Claude заново.',
  },
  uz: {
    title: 'LUMMI ga ulanish',
    asks: (client: string) => `${client} LUMMI doʻkonini boshqarishga ruxsat soʻramoqda.`,
    can: 'U egasi panelda qiladigan hamma ishni qila oladi: buyurtmalar, toʻlovlar, katalog, ombor, promokodlar, xabarnomalar, sozlamalar. Har bir amal jurnalga «Claude orqali» belgisi bilan yoziladi.',
    to: (host: string) =>
      `Ruxsat shu manzilga beriladi: ${host}. Ulanishni oʻzingiz boshlamagan boʻlsangiz, sahifani yoping.`,
    login: 'Login',
    password: 'Parol',
    submit: 'Ruxsat berish',
    note: 'Ruxsatni istalgan vaqtda oʻchirish mumkin: «Claude orqali kirish (MCP)» sozlamasi yoki parolni almashtirish.',
    errors: {
      invalid_credentials: 'Login yoki parol notoʻgʻri.',
      locked: (at: string) => `Urinishlar juda koʻp. ${at} dan keyin urinib koʻring.`,
      no_access: 'Bu akkaunt oʻchirilgan.',
      not_owner: 'Claude ni faqat doʻkon egasi ulay oladi.',
      temporary_password: 'Avval paneldagi vaqtinchalik parolni almashtiring.',
      inactive: 'Bu akkaunt oʻchirilgan.',
      disabled: 'Claude orqali kirish sozlamalarda oʻchirilgan.',
    },
    bad: 'Ulanish havolasi notoʻgʻri yoki eskirgan. Claude da ulanishni qaytadan boshlang.',
  },
} as const;

export type PageError = Exclude<keyof (typeof TEXT)['ru']['errors'], 'locked'>;

export function pageLang(acceptLanguage: string | undefined): PageLang {
  return acceptLanguage?.trim().toLowerCase().startsWith('uz') ? 'uz' : 'ru';
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function shell(lang: PageLang, body: string, title?: string): string {
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title ?? TEXT[lang].title)}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
    background: #F5F2EC; color: #2A2A2A; font: 400 15px/1.5 Manrope, system-ui, sans-serif; }
  main { width: 100%; max-width: 400px; background: #FFFFFF; border-radius: 12px; padding: 28px 24px; }
  .logo { font: 400 24px/1 'Tenor Sans', Georgia, serif; letter-spacing: .25em; text-transform: uppercase; margin: 0 0 20px; }
  h1 { font-size: 17px; font-weight: 600; margin: 0 0 8px; }
  p { margin: 0 0 12px; }
  .muted { color: #6b665e; font-size: 13px; }
  label { display: block; font-weight: 500; margin: 14px 0 6px; }
  input { width: 100%; font: inherit; padding: 11px 12px; border: 1px solid #CFC6B8; border-radius: 10px; background: #fff; color: inherit; }
  input:focus { outline: 2px solid #9AA592; outline-offset: 1px; }
  button { width: 100%; margin-top: 20px; padding: 13px; border: 0; border-radius: 10px;
    background: #2A2A2A; color: #F5F2EC; font: 600 15px/1 Manrope, system-ui, sans-serif; cursor: pointer; }
  .error { background: #fbeaea; color: #8a2b2b; border-radius: 10px; padding: 10px 12px; margin: 12px 0 0; }
  hr { border: 0; border-top: 1px solid #CFC6B8; margin: 20px 0 14px; }
  .ok { background: #eef1ea; color: #3f4a37; border-radius: 10px; padding: 10px 12px; margin: 12px 0 0; }
  button:disabled { opacity: .5; cursor: default; }
</style>
</head>
<body><main><p class="logo">Lummi.</p>${body}</main></body>
</html>`;
}

export function authorizePage(input: {
  lang: PageLang;
  clientName: string;
  returnHost: string;
  hidden: Record<string, string>;
  login?: string;
  error?: PageError;
  lockedUntil?: string;
}): string {
  const t = TEXT[input.lang];
  const hidden = Object.entries(input.hidden)
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join('');
  const error = input.lockedUntil
    ? t.errors.locked(input.lockedUntil)
    : input.error
      ? t.errors[input.error]
      : null;
  return shell(
    input.lang,
    `<h1>${esc(t.title)}</h1>
<p>${esc(t.asks(input.clientName))}</p>
<p class="muted">${esc(t.can)}</p>
<p><strong>${esc(t.to(input.returnHost))}</strong></p>
${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/oauth/authorize" autocomplete="on">
${hidden}
<label for="login">${esc(t.login)}</label>
<input id="login" name="login" autocomplete="username" required maxlength="64" value="${esc(input.login ?? '')}">
<label for="password">${esc(t.password)}</label>
<input id="password" name="password" type="password" autocomplete="current-password" required maxlength="256">
<button type="submit">${esc(t.submit)}</button>
</form>
<hr><p class="muted">${esc(t.note)}</p>`,
  );
}

export function badRequestPage(lang: PageLang): string {
  return shell(lang, `<h1>${esc(TEXT[lang].title)}</h1><p>${esc(TEXT[lang].bad)}</p>`);
}
