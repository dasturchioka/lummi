import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAIN_SET_KEY } from '@lummi/contracts/constants';
import { setsMessages } from '@lummi/i18n/sets';
import { CART_KEY } from '../cart/queries';
import { api, unwrap } from '../lib/api';
import { usePrefs } from '../lib/prefs';
import { DISCOVERY_KEY } from './queries';

export const BUILDER_KEY = ['sets', 'builder'] as const;
const builderKeyOf = (setKey?: string) =>
  setKey ? ([...BUILDER_KEY, setKey] as const) : BUILDER_KEY;

/** The set strings: their own namespace, so only the screens that show sets carry them. */
export function useSetsText() {
  const { language } = usePrefs();
  return setsMessages[language].sets;
}

/**
 * The builder's price, size and the fragrances that have a 10 ml bottle available: the main set's,
 * or the constructor set `setKey`'s (2026-12-08).
 */
export function useBuilder(setKey?: string) {
  return useQuery({
    queryKey: builderKeyOf(setKey),
    staleTime: 15_000,
    queryFn: async () =>
      unwrap(
        setKey ? await api.sets.builderOf({ params: { key: setKey } }) : await api.sets.builder(),
        200,
      ),
  });
}

export function useAddDiscovery(key: string = MAIN_SET_KEY) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => unwrap(await api.cart.addDiscovery({ body: { qty: 1, key } }), 200),
    onSuccess: (cart) => qc.setQueryData(CART_KEY, cart),
    // stock moved under the customer (409): show what is true now
    onError: () => void qc.invalidateQueries({ queryKey: DISCOVERY_KEY }),
  });
}

/** The builder's 409: these chosen fragrances have no 10 ml left (the server names them by slug). */
export class SetUnavailableError extends Error {
  constructor(readonly slugs: string[]) {
    super('HTTP 409');
  }
}

export function useAddBuilder(setKey?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (slugs: string[]) => {
      const res = await api.cart.addBuilder({ body: { slugs, qty: 1, key: setKey } });
      if (res.status === 409) throw new SetUnavailableError(res.body.slugs ?? []);
      return unwrap(res, 200);
    },
    onSuccess: (cart) => qc.setQueryData(CART_KEY, cart),
    onError: () => void qc.invalidateQueries({ queryKey: builderKeyOf(setKey) }),
  });
}
