import type { PickerAnswers, PickerResultDto } from '@lummi/contracts';
import type { PickerFailure, PickerOutcome } from './queries';

export type Phase =
  | { kind: 'survey'; step: number }
  | { kind: 'question' }
  | { kind: 'loading' }
  | { kind: 'result' }
  | { kind: 'error'; failure: PickerFailure };

interface Kept {
  phase: Phase;
  answers: Partial<PickerAnswers>;
  question: string;
  result: PickerResultDto | null;
  /** The language the AI wrote its texts in. */
  language?: string;
  /** A start request still on the way. */
  pending: Promise<PickerOutcome> | null;
}

const empty = (): Kept => ({
  phase: { kind: 'survey', step: 0 },
  answers: {},
  question: '',
  result: null,
  pending: null,
});

/**
 * The survey and its result outlive the screen: «Открыть» leaves to the fragrance page and back
 * must show the same three, not question 1 (and not cost another request).
 */
export const kept: Kept = empty();

export function forgetPicker() {
  delete kept.language;
  Object.assign(kept, empty());
}

/** Keeps the outcome even when the screen is gone by the time it arrives. */
export function keepRequest(request: Promise<PickerOutcome>) {
  kept.pending = request;
  void request.then((out) => {
    if (kept.pending !== request) return;
    kept.pending = null;
    if (!out.ok) return;
    kept.result = out.result;
    kept.phase = { kind: 'result' };
  });
}

/**
 * The kept cards with today's price and stock, taken from the profile of the same pick (the server
 * leaves sold-out fragrances out of it).
 */
export function freshen(
  result: PickerResultDto,
  profile: PickerResultDto | null | undefined,
  fetching: boolean,
): PickerResultDto {
  if (fetching || !profile || profile.id !== result.id) return result;
  const now = new Map(profile.picks.map((x) => [x.fragrance.slug, x.fragrance]));
  return {
    ...result,
    picks: result.picks.map((x) => ({
      ...x,
      fragrance: now.get(x.fragrance.slug) ?? { ...x.fragrance, soldOut: true },
    })),
  };
}
