import type { AdminDiscoverySet } from '@lummi/contracts';
import type { Language } from '@lummi/i18n';

export type BoxSet = { key: string; name: string; available: number };

/** The sets with boxes of their own on the shelf (not a constructor, not filled from bottles). */
export const boxSetsOf = (sets: readonly AdminDiscoverySet[], language: Language): BoxSet[] =>
  sets
    .filter((s) => !s.fromBottles && s.builderSize === null)
    .map((s) => ({ key: s.key, name: s.name[language], available: s.available }));
