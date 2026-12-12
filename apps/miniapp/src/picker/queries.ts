import type { PickerAnswers, PickerResultDto } from '@lummi/contracts';
import { pickerMessages } from '@lummi/i18n/picker';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '../lib/api';
import { usePrefs } from '../lib/prefs';

/** «Подобрать аромат» strings: their own namespace, so only what shows the feature carries them. */
export function usePickerText() {
  const { language } = usePrefs();
  return pickerMessages[language].picker;
}

export const PICKER_KEY = ['me', 'picker'] as const;

/** Whether the picker is on, the requests left today and the last result (the aroma profile). */
export function useMyPicker() {
  return useQuery({
    queryKey: PICKER_KEY,
    staleTime: 60_000,
    refetchOnMount: 'always',
    queryFn: async () => unwrap(await api.me.picker(), 200),
  });
}

/** What a start or a refinement came to; a refusal is a normal outcome the screen words itself. */
export type PickerFailure =
  'daily_limit' | 'clarifications_exhausted' | 'no_more' | 'disabled' | 'invalid' | 'network';
export type PickerOutcome =
  { ok: true; result: PickerResultDto } | { ok: false; failure: PickerFailure };

const KNOWN = new Set(['daily_limit', 'clarifications_exhausted', 'no_more', 'disabled']);
const refusal = (body: unknown): PickerFailure => {
  const code = (body as { code?: string } | null)?.code;
  return code && KNOWN.has(code) ? (code as PickerFailure) : 'invalid';
};

/** Both calls: a 200 is the result, any other status a refusal, a thrown error the network. */
export function usePickerRequests() {
  const qc = useQueryClient();
  const settle = (o: PickerOutcome): PickerOutcome => {
    void qc.invalidateQueries({ queryKey: PICKER_KEY });
    return o;
  };
  const start = useMutation({
    mutationFn: async (v: {
      answers: PickerAnswers;
      question?: string;
    }): Promise<PickerOutcome> => {
      try {
        const res = await api.me.startPicker({ body: v });
        return settle(
          res.status === 200
            ? { ok: true, result: res.body }
            : { ok: false, failure: refusal(res.body) },
        );
      } catch {
        return { ok: false, failure: 'network' };
      }
    },
  });
  const refine = useMutation({
    mutationFn: async (v: {
      id: number;
      kind: 'fresher' | 'cheaper' | 'more' | 'text';
      text?: string;
    }): Promise<PickerOutcome> => {
      try {
        const res = await api.me.refinePicker({
          params: { id: v.id },
          body: { kind: v.kind, ...(v.text ? { text: v.text } : {}) },
        });
        return settle(
          res.status === 200
            ? { ok: true, result: res.body }
            : { ok: false, failure: refusal(res.body) },
        );
      } catch {
        return { ok: false, failure: 'network' };
      }
    },
  });
  return { start, refine };
}
