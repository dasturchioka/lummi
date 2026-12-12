import { randomBytes } from 'node:crypto';
import { CATALOG_IMPORT_MIME } from '@lummi/contracts';
import { Controller, Get, Inject, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { esc, pageLang, shell, type PageLang } from './authorize-page';
import { loopbackOrigin } from './mcp-call';
import { McpFiles, type LinkRefusal } from './mcp-files';

const TEXT = {
  ru: {
    title: 'Файл для Claude',
    what: {
      volume_photo: 'Фото флакона',
      set_photo: 'Фото набора',
      banner_photo: 'Фото баннера',
      broadcast_image: 'Картинка для рассылки',
      catalog_import: 'Каталог (Excel)',
      uzum_import: 'Продажи Uzum (Excel)',
    } as Record<string, string>,
    photoHint: 'JPG, PNG или WebP, до 10 МБ.',
    bookHint: 'Файл Excel (.xlsx).',
    pick: 'Выбрать файл',
    send: 'Отправить',
    sending: 'Отправляем…',
    done: 'Готово. Вернитесь в Claude и напишите, что файл загружен.',
    checked: 'Файл проверен. Вернитесь в Claude: он покажет итог и применит изменения.',
    failed: 'Не получилось. Попробуйте другой файл.',
    gone: 'Ссылка устарела. Попросите в Claude новую.',
    refused: 'Эта ссылка больше не работает: доступ из Claude закрыт для этого аккаунта.',
    disabled: 'Доступ из Claude выключен в настройках магазина.',
    downloadFailed: 'Не удалось подготовить файл. Попросите в Claude новую ссылку.',
  },
  uz: {
    title: 'Claude uchun fayl',
    what: {
      volume_photo: 'Flakon rasmi',
      set_photo: 'Toʻplam rasmi',
      banner_photo: 'Banner rasmi',
      broadcast_image: 'Xabarnoma rasmi',
      catalog_import: 'Katalog (Excel)',
      uzum_import: 'Uzum savdolari (Excel)',
    } as Record<string, string>,
    photoHint: 'JPG, PNG yoki WebP, 10 MB gacha.',
    bookHint: 'Excel fayl (.xlsx).',
    pick: 'Faylni tanlash',
    send: 'Yuborish',
    sending: 'Yuborilmoqda…',
    done: 'Tayyor. Claude ga qayting va fayl yuklanganini yozing.',
    checked:
      'Fayl tekshirildi. Claude ga qayting: u natijani koʻrsatadi va oʻzgarishlarni qoʻllaydi.',
    failed: 'Boʻlmadi. Boshqa faylni sinab koʻring.',
    gone: 'Havola eskirgan. Claude dan yangisini soʻrang.',
    refused: 'Bu havola endi ishlamaydi: bu akkaunt uchun Claude orqali kirish yopilgan.',
    disabled: 'Claude orqali kirish doʻkon sozlamalarida oʻchirilgan.',
    downloadFailed: 'Faylni tayyorlab boʻlmadi. Claude dan yangi havola soʻrang.',
  },
} as const;

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function message(res: Response, lang: PageLang, status: number, body: string) {
  res
    .status(status)
    .set({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
    .type('html')
    .send(shell(lang, `<h1>${esc(TEXT[lang].title)}</h1><p>${esc(body)}</p>`, TEXT[lang].title));
}

function refusalText(lang: PageLang, refusal: LinkRefusal): string {
  return TEXT[lang][refusal];
}

/**
 * The pages behind Claude's file links (ADR 0045): `GET` shows the upload form or streams the
 * download, `POST` takes the owner's file. The URL's secret is the only key; it expires with the
 * setting `mcp.fileLinkTtlSeconds` and stops at once when the member or the switch says so.
 */
@Controller()
export class McpFilesController {
  constructor(@Inject(McpFiles) private readonly files: McpFiles) {}

  @Get('mcp/files/:secret')
  async get(@Param('secret') secret: string, @Req() req: Request, @Res() res: Response) {
    const lang = pageLang(req.headers['accept-language']);
    const opened = await this.files.open(secret);
    if ('refusal' in opened) return message(res, lang, 404, refusalText(lang, opened.refusal));
    const { link } = opened;

    if (link.direction === 'download') {
      const out = await this.files.download(link, loopbackOrigin(req));
      if (!out?.ok) return message(res, lang, out?.status ?? 404, TEXT[lang].downloadFailed);
      const pass: Record<string, string> = { 'cache-control': 'no-store' };
      for (const h of ['content-type', 'content-disposition', 'x-content-type-options']) {
        const v = out.headers.get(h);
        if (v) pass[h] = v;
      }
      res
        .status(200)
        .set(pass)
        .send(Buffer.from(await out.arrayBuffer()));
      return;
    }

    const kind = this.files.uploadKind(link);
    const t = TEXT[lang];
    const nonce = randomBytes(16).toString('base64');
    const photo = kind === 'photo';
    const script = `<script nonce="${nonce}">
(() => {
  const T = ${JSON.stringify({ sending: t.sending, done: photo ? t.done : t.checked, failed: t.failed })};
  const types = ${JSON.stringify(PHOTO_TYPES)};
  const f = document.getElementById('file'), b = document.getElementById('send'), m = document.getElementById('msg');
  f.addEventListener('change', () => { b.disabled = !f.files.length; m.textContent = ''; m.className = ''; });
  b.addEventListener('click', async () => {
    const file = f.files[0];
    if (!file) return;
    b.disabled = true; m.className = 'muted'; m.textContent = T.sending;
    const type = ${photo ? "types.includes(file.type) ? file.type : 'image/jpeg'" : JSON.stringify(CATALOG_IMPORT_MIME)};
    try {
      const r = await fetch(location.pathname, { method: 'POST', headers: { 'content-type': type }, body: file });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) { m.className = 'ok'; m.textContent = T.done; }
      else { m.className = 'error'; m.textContent = T.failed + (j.code ? ' (' + j.code + ')' : ''); b.disabled = false; }
    } catch { m.className = 'error'; m.textContent = T.failed; b.disabled = false; }
  });
})();
</script>`;
    const accept = photo ? PHOTO_TYPES.join(',') : `.xlsx,${CATALOG_IMPORT_MIME}`;
    res
      .status(200)
      .set({
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
        'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'`,
      })
      .type('html')
      .send(
        shell(
          lang,
          `<h1>${esc(t.what[link.target] ?? t.title)}</h1>
<p class="muted">${esc(photo ? t.photoHint : t.bookHint)}</p>
<label for="file">${esc(t.pick)}</label>
<input id="file" type="file" accept="${esc(accept)}">
<button id="send" type="button" disabled>${esc(t.send)}</button>
<p id="msg" role="status"></p>
${script}`,
          t.title,
        ),
      );
  }

  @Post('mcp/files/:secret')
  async post(@Param('secret') secret: string, @Req() req: Request, @Res() res: Response) {
    const opened = await this.files.open(secret);
    if ('refusal' in opened) {
      res.status(404).json({ ok: false, code: opened.refusal });
      return;
    }
    const { link } = opened;
    const body: unknown = req.body;
    if (link.direction !== 'upload' || !Buffer.isBuffer(body) || body.length === 0) {
      res.status(415).json({ ok: false, code: 'invalid' });
      return;
    }
    const type = String(req.headers['content-type'] ?? '')
      .split(';')[0]!
      .trim();
    const out = await this.files.upload(link, loopbackOrigin(req), body, type);
    const code = (out.body as { code?: string } | null)?.code;
    res
      .status(out.status < 400 ? 200 : out.status)
      .json({ ok: out.status < 400, ...(code ? { code } : {}) });
  }
}
