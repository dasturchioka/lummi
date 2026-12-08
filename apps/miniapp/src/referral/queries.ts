import { useQuery } from '@tanstack/react-query';
import { clubMessages } from '@lummi/i18n/club';
import { api, unwrap } from '../lib/api';
import { usePrefs } from '../lib/prefs';

/** Referral strings live in the Club namespace, so only the lazy Profile and the cart's quiet line carry them. */
export function useReferralText() {
  const { language } = usePrefs();
  return clubMessages[language].referral;
}

export const REFERRAL_KEY = ['me', 'referral'] as const;

/** The personal link, the counts and the gift this customer holds as a friend, as the server reads them. */
export function useMyReferral(enabled = true) {
  return useQuery({
    queryKey: REFERRAL_KEY,
    enabled,
    refetchOnMount: 'always',
    queryFn: async () => unwrap(await api.me.referral(), 200),
  });
}
