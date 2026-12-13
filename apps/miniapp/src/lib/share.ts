import { isShareMessageError, openLink, shareMessage, shareURL } from '@telegram-apps/sdk-react';

/**
 * The bot's link, no trailing slash. A deploy build must set `VITE_BOT_LINK` (the Dockerfile refuses an
 * empty one); the dev bot is only the local fallback, never the customer's production bot (ADR 0023).
 */
const botLink = (import.meta.env.VITE_BOT_LINK || 'https://t.me/lummi_dev_bot').replace(/\/$/, '');

/** The bot's plain link: what a share carries when no personal link applies (the picker's share, ADR 0066). */
export const botHomeLink = () => botLink;

/** `p_<slug>` is the Mini App deep link of a fragrance (ADR 0016). */
export const fragranceLink = (slug: string) => `${botLink}?startapp=p_${slug}`;

/** `set_discovery` is the deep link of the Discovery set screen (`STATIC_START_TARGETS`). */
export const discoveryLink = () => `${botLink}?startapp=set_discovery`;

/** Telegram's share sheet; outside Telegram the Web Share API, then the clipboard. */
export const shareFragrance = (slug: string, text: string): Promise<void> =>
  shareLink(fragranceLink(slug), text);

export const shareDiscovery = (text: string): Promise<void> => shareLink(discoveryLink(), text);

/**
 * A message the bot prepared with its picture (Bot API 8.0): Telegram asks for the chat and sends
 * it. False where the client cannot, so the caller falls back; a closed dialog counts as done.
 */
export async function sharePrepared(prepare: () => Promise<string | null>): Promise<boolean> {
  try {
    if (!shareMessage.isAvailable()) return false;
    const id = await prepare();
    if (!id) return false;
    await shareMessage(id);
    return true;
  } catch (e) {
    return isShareMessageError(e) && e.message.includes('USER_DECLINED');
  }
}

/**
 * The referral's share (ADR 0053): with the branded picture where the platform shares files (the
 * link rides in the message text), else Telegram's share sheet with the link, else the clipboard.
 * Says what happened so the screen can tell «Ссылка скопирована».
 */
export async function shareReferral(
  url: string,
  text: string,
  image?: File | null,
): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (image && navigator.canShare?.({ files: [image] })) {
      await navigator.share({ files: [image], text: `${text} ${url}` });
      return 'shared';
    }
  } catch (e) {
    // the customer dismissed the sheet: nothing more to do; any other failure falls through
    if (e instanceof DOMException && e.name === 'AbortError') return 'shared';
  }
  try {
    if (shareURL.isAvailable()) {
      shareURL(url, text);
      return 'shared';
    }
  } catch {
    /* fall through */
  }
  try {
    if (navigator.share) {
      await navigator.share({ url, text });
      return 'shared';
    }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return 'shared';
  }
  const { copyText } = await import('./clipboard');
  return (await copyText(url)) ? 'copied' : 'failed';
}

async function shareLink(url: string, text: string): Promise<void> {
  try {
    if (shareURL.isAvailable()) return void shareURL(url, text);
  } catch {
    /* fall through */
  }
  try {
    if (navigator.share) return await navigator.share({ url, text });
    await navigator.clipboard.writeText(url);
  } catch {
    /* the customer dismissed the sheet */
  }
}

/** An external page (the Uzum shop): Telegram's in-app browser, or a new tab outside Telegram. */
export function openExternal(url: string): void {
  try {
    if (openLink.isAvailable()) return openLink(url);
  } catch {
    /* fall through */
  }
  window.open(url, '_blank', 'noopener');
}
