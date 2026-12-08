import { marketingMessages } from '@lummi/i18n/marketing';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '../lib/api';
import { usePrefs } from '../lib/prefs';
import { BellIcon } from '../ui/icons';
import { ListRow } from '../ui/Card';
import { Segmented } from '../ui/Segmented';

const KEY = ['me', 'marketing'] as const;

/**
 * Profile «Предложения от LUMMI» (ADR 0054, TZ Etap 2 §2.8): the customer's switch for the bot's
 * own-initiative messages. Order messages are not affected. The same switch is the button under
 * every message.
 */
export function MarketingRow() {
  const { language } = usePrefs();
  const t = marketingMessages[language].marketing.profile;
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: async () => unwrap(await api.me.marketing(), 200),
  });
  const set = useMutation({
    mutationFn: async (optOut: boolean) =>
      unwrap(await api.me.setMarketing({ body: { optOut } }), 200),
    onSuccess: (body) => qc.setQueryData(KEY, body),
  });
  if (!data) return null;
  return (
    <ListRow
      id="row-marketing"
      leading={<BellIcon size={20} />}
      label={t.row}
      hint={t.hint}
      trailing={
        <Segmented
          labelledBy="row-marketing"
          value={data.optOut ? 'off' : 'on'}
          onChange={(v) => set.mutate(v === 'off')}
          options={[
            { value: 'on', label: t.on },
            { value: 'off', label: t.off },
          ]}
        />
      }
    />
  );
}
