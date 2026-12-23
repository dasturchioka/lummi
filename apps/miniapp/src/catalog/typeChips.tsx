import type { FragranceType } from './filters';
import { TYPE_ART } from './typeArt';

/** The type chips of Home and the catalog: the label and a picture in the round slot. */
export function typeChipOptions<V extends FragranceType | 'all' | 'sets'>(
  values: readonly V[],
  labels: Record<V, string>,
) {
  return values.map((value) => ({ value, label: labels[value], icon: TYPE_ART[value] }));
}
