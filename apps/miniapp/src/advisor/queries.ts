import type { AdvisorReplyDto, AdvisorStateDto, PickerResultDto } from '@lummi/contracts';
import { advisorMessages } from '@lummi/i18n/advisor';
import { useQuery } from '@tanstack/react-query';
import { API_BASE, api, unwrap, withSession } from '../lib/api';
import { usePrefs } from '../lib/prefs';
import type { PickerOutcome } from '../picker/queries';
import { shrinkPhoto } from './photo';

/** The advisor's own strings: a namespace of their own, so only the lazy chat chunk carries them. */
export function useAdvisorText() {
  const { language } = usePrefs();
  return advisorMessages[language].advisor;
}

export const ADVISOR_KEY = ['me', 'advisor'] as const;

/** What one message came to. A refusal is a normal outcome the screen words itself. */
export type SayOutcome =
  { ok: true; reply: AdvisorReplyDto } | { ok: false; failure: 'disabled' | 'invalid' | 'network' };
export type ResetOutcome =
  { ok: true; state: AdvisorStateDto } | { ok: false; failure: 'disabled' | 'network' };
export type RefineKind = 'fresher' | 'cheaper' | 'more';

/** The four calls of the chat. The default speaks to the API; `/dev/advisor` swaps in a script. */
export interface AdvisorTransport {
  state: () => Promise<AdvisorStateDto>;
  say: (text: string) => Promise<SayOutcome>;
  photo: (file: File) => Promise<SayOutcome>;
  reset: () => Promise<ResetOutcome>;
  refine: (id: number, kind: RefineKind) => Promise<PickerOutcome>;
}

const REFINE_REFUSALS = new Set(['daily_limit', 'clarifications_exhausted', 'no_more', 'disabled']);

const apiTransport: AdvisorTransport = {
  state: async () => unwrap(await api.me.advisor(), 200),
  say: async (text) => {
    try {
      const res = await api.me.advisorSay({ body: { text } });
      if (res.status === 200) return { ok: true, reply: res.body };
      return { ok: false, failure: res.status === 403 ? 'disabled' : 'invalid' };
    } catch {
      return { ok: false, failure: 'network' };
    }
  },
  photo: async (file) => {
    try {
      const body = await shrinkPhoto(file);
      // raw bytes, outside the contract, like the receipt upload
      const res = await withSession(async (token) => {
        const r = await fetch(`${API_BASE}/me/advisor/photo`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': body.type || 'image/jpeg',
          },
          body,
        });
        return { status: r.status, body: (await r.json().catch(() => null)) as unknown };
      });
      if (res.status === 200) return { ok: true, reply: res.body as AdvisorReplyDto };
      return { ok: false, failure: res.status === 403 ? 'disabled' : 'invalid' };
    } catch {
      return { ok: false, failure: 'network' };
    }
  },
  reset: async () => {
    try {
      const res = await api.me.advisorReset({ body: {} });
      if (res.status === 200) return { ok: true, state: res.body };
      return { ok: false, failure: res.status === 403 ? 'disabled' : 'network' };
    } catch {
      return { ok: false, failure: 'network' };
    }
  },
  refine: async (id, kind): Promise<PickerOutcome> => {
    try {
      const res = await api.me.refinePicker({ params: { id }, body: { kind } });
      if (res.status === 200) return { ok: true, result: res.body as PickerResultDto };
      const code = (res.body as { code?: string } | null)?.code;
      return {
        ok: false,
        failure: code && REFINE_REFUSALS.has(code) ? (code as 'no_more') : 'invalid',
      };
    } catch {
      return { ok: false, failure: 'network' };
    }
  },
};

let transport: AdvisorTransport = apiTransport;
/** DEV ONLY (`/dev/advisor`): answer from a script instead of the API. `null` puts the API back. */
export function setAdvisorTransport(next: AdvisorTransport | null): void {
  transport = next ?? apiTransport;
}
export const advisorTransport = (): AdvisorTransport => transport;

/** On/off, the talk so far, the last pick and the day's messages left. Shared by the ✦ button and the chat. */
export function useAdvisor() {
  return useQuery({
    queryKey: ADVISOR_KEY,
    staleTime: 60_000,
    refetchOnMount: 'always',
    queryFn: () => transport.state(),
  });
}
