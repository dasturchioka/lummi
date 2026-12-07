import type { DiscoverySet } from '@lummi/contracts';
import { FIVE_ML_SET_KEY, fixedSetSize } from '@lummi/contracts/constants';
import { fill } from '@lummi/i18n';

/**
 * The line under a set's name: the approved «пять ароматов» for the sets that hold five (the main
 * one and the 5 × 5 ml one), a count-free line for the owner's own, which hold 2 to 10 (ADR 0047).
 */
export function setLead(
  s: {
    leadAny: string;
    discovery: Record<5 | 10, { lead: string }>;
  },
  set: Pick<DiscoverySet, 'key' | 'vialMl'>,
): string {
  return fixedSetSize(set.key) === null
    ? fill(s.leadAny, { ml: String(set.vialMl) })
    : s.discovery[set.key === FIVE_ML_SET_KEY ? 5 : 10].lead;
}
