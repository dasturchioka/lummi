/**
 * The branded share picture of the referral (1080 × 1350, 4:5): the wordmark, «Подарок от друга»
 * and the amount, Graphite on Milk. Drawn on a canvas in the browser: no service, no personal data
 * and no code of the customer on it (the link travels in the message). Loaded on demand, so the
 * entry bundle does not carry it.
 */
const W = 1080;
const H = 1350;
const MILK = '#f5f2ec';
const GRAPHITE = '#2a2a2a';
const SAGE = '#9aa592';

export interface ShareCardText {
  title: string;
  amount: string;
  sub: string;
}

async function fontReady(spec: string): Promise<void> {
  try {
    await document.fonts?.load(spec);
  } catch {
    /* a fallback face is fine */
  }
}

/** Letter-spaced caps: canvas has no tracking in every engine, so the letters are placed by hand. */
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

export async function drawShareCard(text: ShareCardText): Promise<Blob | null> {
  await Promise.all([
    fontReady('400 72px "Tenor Sans"'),
    fontReady('italic 400 150px "Cormorant Garamond"'),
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
  tracked(ctx, 'LUMMI.', W / 2, 250, 26);

  ctx.fillStyle = SAGE;
  ctx.fillRect(W / 2 - 60, 330, 120, 3);

  ctx.fillStyle = GRAPHITE;
  ctx.font = '400 40px "Tenor Sans", serif';
  tracked(ctx, text.title.toUpperCase(), W / 2, 560, 8);

  ctx.textAlign = 'center';
  ctx.font = 'italic 400 168px "Cormorant Garamond", serif';
  ctx.fillText(text.amount, W / 2, 780);

  ctx.font = '500 44px Manrope, sans-serif';
  ctx.fillText(text.sub, W / 2, 880);

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
}
