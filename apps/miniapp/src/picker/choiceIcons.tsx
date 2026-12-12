import { Icon, type P } from '../ui/icons-core';
import { CalendarIcon, MarsIcon, SunIcon, TagIcon, UnisexIcon, VenusIcon } from '../ui/icons';

/*
 * The picture beside each answer of the five questions, so an option is read at a glance. Same
 * line style as every icon (1.5 px, currentColor); only the picker's chunk carries them.
 */
const draw = (d: string) => (p: P) => <Icon d={d} {...p} />;

const Snow = draw(
  'M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5 12 6.5l2.5-2M9.5 19.5l2.5-2 2.5 2',
);
const Drop = draw('M12 3.5c3.5 4.2 6 7.4 6 10.5a6 6 0 0 1-12 0c0-3.1 2.5-6.3 6-10.5z');
const Flower = draw(
  'M12 14.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM12 9.8c-3-1-3-6.3 0-6.3s3 5.3 0 6.3zM14.1 11.3c1.9-2.6 6.9-.9 6 1.9s-6 1.3-6-1.9zM13.3 13.8c3 .9 2.7 6.2-.3 6.7M10.7 13.8c-3 .9-2.7 6.2.3 6.7M9.9 11.3c-1.900-2.6-6.9-.9-6 1.900s6 1.3 6-1.9z',
);
const Tree = draw('M12 3.5 6.5 11h3L5 17h14l-4.5-6h3zM12 17v4');
const Sweet = draw(
  'M12 16.500a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9zM8.2 9.600 3.500 7.500 5.200 12l-1.700 4.500 4.700-2.100M15.800 9.600l4.700-2.100L18.800 12l1.700 4.500-4.700-2.100',
);
const Flame = draw(
  'M12 3.500c.500 4-6 6.500-6 11.500a6 6 0 0 0 12 0c0-2.500-1-4-2.500-5.500-.500 1.500-1.200 2.200-2.200 2.500C14 9 13.500 6 12 3.500z',
);
const Cloud = draw(
  'M7 18.500a4 4 0 0 1-.500-8 5.500 5.500 0 0 1 10.700 1A3.500 3.500 0 0 1 17 18.500z',
);
/** Three rising bars, as many of them solid as the scent carries. */
const bars = (on: 1 | 2 | 3) =>
  function Bars({ size = 24 }: P) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <rect
            key={i}
            x={4 + i * 6}
            y={14 - i * 5}
            width="4"
            height={6 + i * 5}
            rx="1.5"
            opacity={i < on ? 1 : 0.25}
          />
        ))}
      </svg>
    );
  };
const One = draw(
  'M6 14c0-1.400 2.700-2.500 6-2.500s6 1.100 6 2.500-2.700 2.500-6 2.500-6-1.100-6-2.500zM6 14v3c0 1.400 2.700 2.500 6 2.500s6-1.100 6-2.500v-3',
);
const Two = draw(
  'M6 10c0-1.400 2.700-2.500 6-2.500s6 1.100 6 2.500-2.700 2.500-6 2.500-6-1.100-6-2.500zM6 10v7c0 1.400 2.700 2.500 6 2.500s6-1.100 6-2.500v-7M6 13.500c0 1.400 2.700 2.500 6 2.500s6-1.100 6-2.500',
);
const Three = draw(
  'M6 6c0-1.400 2.700-2.500 6-2.500s6 1.100 6 2.500-2.700 2.500-6 2.500S6 7.400 6 6zM6 6v12c0 1.400 2.700 2.500 6 2.500s6-1.100 6-2.500V6M6 10c0 1.400 2.700 2.500 6 2.500s6-1.100 6-2.500M6 14c0 1.400 2.700 2.500 6 2.500s6-1.100 6-2.500',
);

/** By the answer's value; `any` means something else for the season and for the budget. */
export const CHOICE_ICONS = {
  audience: { homme: MarsIcon, femme: VenusIcon, unisex: UnisexIcon },
  season: { warm: SunIcon, cold: Snow, any: CalendarIcon },
  tastes: { fresh: Drop, floral: Flower, woody: Tree, sweet: Sweet, spicy: Flame, musky: Cloud },
  intensity: { light: bars(1), medium: bars(2), strong: bars(3) },
  budget: { low: One, mid: Two, high: Three, any: TagIcon },
};
