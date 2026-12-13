import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../lib/api';
import { usePrefs } from '../lib/prefs';

/**
 * The line under every product card. The owner's text when it has arrived; the built-in one before
 * that and when the shop cannot be reached, so a card is never without it.
 */
export function useDisclaimer(): string {
  const { t, language } = usePrefs();
  const { data } = useQuery({
    queryKey: ['content', 'disclaimer'],
    queryFn: async () => unwrap(await api.content.disclaimer(), 200),
    staleTime: 5 * 60_000,
    retry: false,
  });
  return data?.[language] || t.card.disclaimer;
}
