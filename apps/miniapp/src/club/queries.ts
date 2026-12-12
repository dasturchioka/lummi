import { clubMessages } from '@lummi/i18n/club';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../lib/api';
import { usePrefs } from '../lib/prefs';

/** Profile «LUMMI Club» strings: their own namespace, so only the lazy Profile carries them. */
export function useClubText() {
  const { language } = usePrefs();
  return clubMessages[language].club;
}

export const CLUB_KEY = ['me', 'club'] as const;

/** The tier, the points and the certificate, as the server reads them from the ledger. */
export function useMyClub() {
  return useQuery({
    queryKey: CLUB_KEY,
    refetchOnMount: 'always',
    queryFn: async () => unwrap(await api.me.club(), 200),
  });
}
