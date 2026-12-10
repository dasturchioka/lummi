import type { PickerAnswers } from '@lummi/contracts';
import type { pickerMessages } from '@lummi/i18n/picker';

export type PickerText = (typeof pickerMessages)['ru']['picker'];

/** The customer's answers as short words, for the profile chips: audience, season, tastes, sillage, budget. */
export function answerLabels(t: PickerText, a: PickerAnswers): string[] {
  return [
    t.audience[a.audience],
    t.season[a.season],
    ...a.tastes.map((x) => t.tastes[x]),
    t.intensity[a.intensity],
    t.budget[a.budget],
  ];
}
