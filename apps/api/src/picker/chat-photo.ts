import sharp from 'sharp';

const MAX_SIDE = 1024;
const MAX_INPUT_PIXELS = 50_000_000;

/**
 * A customer's photo as the chat's AI sees it: upright, at most 1024 px, a JPEG without metadata
 * (a photo's location never leaves). Null when the bytes are no readable image. Nothing is stored.
 */
export async function chatPhoto(
  bytes: Uint8Array,
): Promise<{ base64: string; mime: 'image/jpeg' } | null> {
  try {
    const data = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
      .rotate()
      .resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 82 })
      .toBuffer();
    return { base64: data.toString('base64'), mime: 'image/jpeg' };
  } catch {
    return null;
  }
}
