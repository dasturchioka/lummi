import type { DiscoverySet } from '@lummi/contracts';
import { Money } from './Money';

/** A set's price, after what its bottles cost one by one, struck through (TZ Etap 2 §2.2). */
export function SetPrice({ set }: { set: Pick<DiscoverySet, 'price' | 'separateTotal'> }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      {set.separateTotal ? (
        <s className="text-muted" data-testid="separate-total">
          <Money amount={set.separateTotal} />
        </s>
      ) : null}
      <Money amount={set.price} />
    </span>
  );
}
