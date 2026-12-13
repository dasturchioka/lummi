import { API_BASE, withSession } from '../lib/api';

/**
 * Sends the drawn card to the shop, which answers with a prepared message for `shareMessage`; null
 * when it cannot make one, and the share falls back to the link.
 */
export async function prepareShare(card: File): Promise<string | null> {
  const res = await withSession(async (token) => {
    const r = await fetch(`${API_BASE}/me/picker/card`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'image/jpeg' },
      body: card,
    });
    return { status: r.status, body: (await r.json().catch(() => null)) as unknown };
  });
  if (res.status !== 200) return null;
  return (res.body as { preparedId: string | null }).preparedId;
}
