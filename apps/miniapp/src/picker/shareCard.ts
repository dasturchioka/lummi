/**
 * The share picture of a pick (ADR 0066, 0053): 1080 × 1350, 4:5, Graphite on Milk like the
 * referral card. The wordmark, a title and the three fragrances (the «по мотивам» line over the
 * Cormorant name), their families and the friend's gift. No AI text, no customer data and no link on it: the link travels in the
 * message. Drawn on a canvas in the browser; loaded on demand.
 */
const W = 1080;
const H = 1350;
const MILK = '#f5f2ec';
const GRAPHITE = '#2a2a2a';
const SAGE = '#9aa592';
const MUTED = '#6b6b66';

export interface PickCardText {
  title: string;
  /** The picks' scent families, «Восточный · Древесный»; empty when none is set. */
  family: string;
  sub: string;
  /** What a friend gets by finding their own, while the referral is on. */
  gift: string | null;
  /** The condition of that gift, so the card promises nothing it does not give. */
  giftTerms: string | null;
  picks: { attribution: string; name: string }[];
}

async function fontReady(spec: string): Promise<void> {
  try {
    await document.fonts?.load(spec);
  } catch {
    /* a fallback face is fine */
  }
}

function tracked(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, gap: number) {
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (widths.length - 1);
  let x = cx - total / 2;
  ctx.textAlign = 'left';
  [...text].forEach((ch, i) => {
    ctx.fillText(ch, x, y);
    x += widths[i]! + gap;
  });
}

/** Shrinks the font until the line fits the width, so a long name never runs off the card. */
function fitted(ctx: CanvasRenderingContext2D, text: string, max: number, size: number): number {
  let s = size;
  for (; s > 40; s -= 4) {
    ctx.font = `italic 400 ${s}px "Cormorant Garamond", serif`;
    if (ctx.measureText(text).width <= max) break;
  }
  return s;
}

export async function drawPickCard(text: PickCardText): Promise<Blob | null> {
  await Promise.all([
    fontReady('400 72px "Tenor Sans"'),
    fontReady('italic 400 100px "Cormorant Garamond"'),
    fontReady('400 40px "Manrope"'),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = MILK;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = GRAPHITE;
  ctx.textBaseline = 'alphabetic';

  ctx.font = '400 84px "Tenor Sans", serif';
  tracked(ctx, 'LUMMI.', W / 2, 220, 26);

  ctx.fillStyle = SAGE;
  ctx.fillRect(W / 2 - 60, 290, 120, 3);

  ctx.fillStyle = GRAPHITE;
  ctx.font = '400 40px "Tenor Sans", serif';
  tracked(ctx, text.title.toUpperCase(), W / 2, 390, 8);
  if (text.family) {
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'center';
    ctx.font = '500 32px Manrope, sans-serif';
    ctx.fillText(text.family, W / 2, 450, W - 120);
  }

  const top = 540;
  const step = 230;
  text.picks.slice(0, 3).forEach((p, i) => {
    const y = top + i * step;
    ctx.fillStyle = MUTED;
    ctx.font = '500 28px Manrope, sans-serif';
    tracked(ctx, p.attribution.toUpperCase(), W / 2, y, 5);
    ctx.fillStyle = GRAPHITE;
    ctx.textAlign = 'center';
    fitted(ctx, p.name, W - 160, 104);
    ctx.fillText(p.name, W / 2, y + 100);
    if (i < 2) {
      ctx.fillStyle = SAGE;
      ctx.fillRect(W / 2 - 24, y + 150, 48, 2);
    }
  });

  ctx.fillStyle = MUTED;
  ctx.textAlign = 'center';
  ctx.font = '500 36px Manrope, sans-serif';
  ctx.fillText(text.sub, W / 2, text.gift ? 1190 : 1250);
  if (text.gift) {
    ctx.fillStyle = GRAPHITE;
    ctx.font = '600 40px Manrope, sans-serif';
    ctx.fillText(text.gift, W / 2, 1255, W - 120);
    ctx.fillStyle = MUTED;
    ctx.font = '500 30px Manrope, sans-serif';
    ctx.fillText(text.giftTerms ?? '', W / 2, 1305, W - 120);
  }

  // JPEG: Telegram takes nothing else for a shared photo by URL
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92));
}
