import { queryClient } from '../app/queryClient';
import { CART_KEY } from '../cart/queries';
import { api, session } from './api';

/**
 * The launch carried `r_<code>` (ADR 0053): a friend opened an invitation. The API links them to
 * the inviter once they are signed in; the shop stays on Home whatever the outcome, and a refused
 * or stale link never shows an error page. Loaded on demand, like the campaign launch.
 */
export async function openReferralLaunch(code: string): Promise<void> {
  try {
    await session.start();
    const res = await api.referrals.open({ body: { code } });
    // the cart may already be cached without the gift
    if (res.status === 200 && res.body.linked)
      void queryClient.invalidateQueries({ queryKey: CART_KEY });
  } catch {
    /* the shop opens on Home */
  }
}
