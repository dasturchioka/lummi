import { z } from 'zod';
import {
  CART_MAX_QTY,
  DISCOVERY_VIAL_MLS,
  MAIN_SET_KEY,
  MAX_PRICE,
  SET_KEY,
  SET_MAX_SIZE,
  SET_MIN_SIZE,
} from './constants';
import { fragranceListItemSchema } from './catalog';
import { uzumUrlSchema } from './uzum';

/**
 * Sets (ADR 0009, 0042, 0044). Each Discovery set (its 2 to 10 vials, 10 or 5 ml) is a product with
 * its own name, price, photo and stock, named by its key; the owner adds as many as he likes. A
 * builder set is any five different fragrances with 10 ml available, at the main set's price.
 * Money is integer so'm and comes from the server (ADR 0001).
 */

/** The ml of a Discovery set's vials (`DISCOVERY_VIAL_MLS`). */
export const discoveryVialMlSchema = z.union([
  z.literal(DISCOVERY_VIAL_MLS[0]),
  z.literal(DISCOVERY_VIAL_MLS[1]),
  z.literal(DISCOVERY_VIAL_MLS[2]),
]);

/** Which Discovery set: its key (`SET_KEY`). */
export const setKeySchema = z.string().max(40).regex(SET_KEY);

/** `?key=discovery-5` names that set; without it, the main one. */
export const discoveryQuerySchema = z.object({
  key: setKeySchema.default(MAIN_SET_KEY),
});

/** A set's name in both languages: the owner's (ADR 0044). */
export const setNameSchema = z.object({ ru: z.string(), uz: z.string() });
export type SetName = z.infer<typeof setNameSchema>;
export const setFragranceSchema = z.object({
  /** Null for a fragrance hidden from the catalog: the box stays on sale, but it has no card to open. */
  slug: z.string().nullable(),
  name: z.string(),
  brand: z.string(),
  keyNotes: z.object({ ru: z.array(z.string()), uz: z.array(z.string()) }),
});
export type SetFragrance = z.infer<typeof setFragranceSchema>;

export const discoverySetSchema = z.object({
  key: setKeySchema,
  vialMl: discoveryVialMlSchema,
  name: setNameSchema,
  price: z.number().int().nonnegative(),
  /**
   * What a full-volume set's bottles cost bought one by one today, shown struck through next to its
   * price (TZ Etap 2 §2.2); null on any other set, and when that is not more than the set.
   */
  separateTotal: z.number().int().positive().nullable(),
  /** The set's own on hand minus its reserve (a full-volume set: what its bottles allow). 0 = sold out. */
  available: z.number().int().nonnegative(),
  soldOut: z.boolean(),
  /** Content hash of the owner's photo; null = the box photo shipped with the app. */
  photo: z.string().nullable(),
  /** The set's page on Uzum Market; null hides the button. */
  uzumUrl: z.string().nullable(),
  /** The owner's text; an empty language shows nothing. */
  description: z.object({ ru: z.string(), uz: z.string() }),
  /** The set's fragrances in the owner's order; empty on a constructor set. */
  fragrances: z.array(setFragranceSchema),
  /**
   * Set on a constructor set (2026-12-08): the customer picks this many different 10 ml fragrances
   * (`GET /sets/:key/builder` offers them) at the set's price; null on a fixed set.
   */
  builderSize: z.number().int().min(SET_MIN_SIZE).max(SET_MAX_SIZE).nullable(),
});
export type DiscoverySet = z.infer<typeof discoverySetSchema>;

/** The sets on sale, in the owner's order: the Mini App's «Наборы» lists them. */
export const discoverySetListSchema = z.array(discoverySetSchema);

export const builderSchema = z.object({
  price: z.number().int().nonnegative(),
  /** How many fragrances the customer picks: five for the main set's builder, the set's own for a constructor set. */
  size: z.number().int().min(SET_MIN_SIZE).max(SET_MAX_SIZE),
  /** The bottle size each pick is: 10 for the main set's builder, the set's vial size for a constructor set. */
  ml: z.number().int().positive().default(10),
  /** Only fragrances with a bottle of `ml` available, in top-sellers order. */
  options: z.array(fragranceListItemSchema),
});
export type Builder = z.infer<typeof builderSchema>;

export const setsErrorSchema = z.object({ code: z.enum(['unauthorized', 'not_found']) });

export const addDiscoveryBodySchema = z.object({
  qty: z.number().int().min(1).max(CART_MAX_QTY).default(1),
  key: setKeySchema.default(MAIN_SET_KEY),
});

/**
 * Different slugs, 2 to 10: the count must be the set's (five for the main set's builder, which an
 * omitted `key` means), judged by the server; a repeat is refused before it reaches the DB.
 */
export const addBuilderBodySchema = z.object({
  slugs: z
    .array(z.string().min(1).max(100))
    .min(SET_MIN_SIZE)
    .max(SET_MAX_SIZE)
    .refine((s) => new Set(s).size === s.length, 'duplicate'),
  /** The constructor set the pick is for; omitted: the main set's builder. */
  key: setKeySchema.optional(),
  qty: z.number().int().min(1).max(CART_MAX_QTY).default(1),
});

export const addSetErrorSchema = z.object({
  code: z.enum(['unauthorized', 'not_found', 'sold_out', 'unavailable', 'invalid']),
  /** For `unavailable`: the chosen fragrances whose 10 ml is not available any more. */
  slugs: z.array(z.string()).optional(),
});

/* ---- admin ---- */

export const adminDiscoverySetSchema = z.object({
  key: setKeySchema,
  vialMl: discoveryVialMlSchema,
  name: setNameSchema,
  /** Off sale and out of the shop (never the main set). */
  hidden: z
    .boolean()
    .describe('Off sale and out of the shop; always false on the main set (key `discovery`)'),
  price: z.number().int().nonnegative(),
  onHand: z.number().int().nonnegative(),
  reserved: z.number().int().nonnegative(),
  available: z.number().int().nonnegative(),
  /** On hand is under the reserve (ADR 0010): allowed, and shown as a warning. */
  belowReserve: z.boolean(),
  photo: z.string().nullable(),
  uzumUrl: z.string().nullable(),
  /** Empty strings when the owner wrote none. */
  description: z.object({ ru: z.string(), uz: z.string() }),
  isPlaceholder: z.boolean(),
  /** A full-volume set: no boxes to count or assemble, `available` comes from its fragrances' concentrate. */
  fromBottles: z.boolean(),
  /** A constructor set (2026-12-08): how many fragrances the customer picks; null on a fixed set. A constructor set has no composition and no boxes. */
  builderSize: z.number().int().min(SET_MIN_SIZE).max(SET_MAX_SIZE).nullable(),
  /** Ordered; below the set's size (`isSetComplete`) until the owner completes it. `hidden`: the catalog hides it (the box still sells). */
  composition: z.array(z.object({ id: z.number().int(), name: z.string(), hidden: z.boolean() })),
});
export type AdminDiscoverySet = z.infer<typeof adminDiscoverySetSchema>;

const setNameText = z.string().trim().min(1).max(60);
/** A set's description in one language: up to 1000 characters; empty means none. */
const setDescriptionText = z.string().trim().max(1000);

/** The owner's edit of one Discovery set: its name, price (the main one's is the builder's too), whether it is on sale, and its fragrances, in order. */
export const discoverySetInputSchema = z.object({
  name: z.object({ ru: setNameText, uz: setNameText }),
  /** Takes it off sale; the main one too (the builder keeps its price). */
  hidden: z
    .boolean()
    .default(false)
    .describe(
      "Takes the set off sale: gone from the shop, the home slider and the catalog. Any set, the main one (key `discovery`) too; the builder keeps selling at the main set's price",
    ),
  price: z.number().int().min(0).max(MAX_PRICE),
  /** Omitted keeps the link as it is; empty clears it. */
  uzumUrl: uzumUrlSchema.optional(),
  /** Omitted keeps the description as it is; an empty language clears it. */
  description: z.object({ ru: setDescriptionText, uz: setDescriptionText }).optional(),
  /**
   * 2 to 10 different fragrances; the main set and the 5 × 5 ml set take exactly five (the service
   * judges that by key). Left out on a constructor set, which has none.
   */
  composition: z
    .array(z.number().int().positive())
    .min(SET_MIN_SIZE)
    .max(SET_MAX_SIZE)
    .refine((s) => new Set(s).size === s.length, 'duplicate')
    .optional(),
  /**
   * A constructor set (2026-12-08): how many different 10 ml fragrances the customer picks (2 to 10)
   * at this price, with no composition of the owner's. Set it when the set is made and keep it on
   * every edit (the service refuses turning a fixed set into a constructor one or back); only 10 ml
   * sets can be constructors.
   */
  builderSize: z.number().int().min(SET_MIN_SIZE).max(SET_MAX_SIZE).optional(),
});
export type DiscoverySetInput = z.infer<typeof discoverySetInputSchema>;

/** A new Discovery set (ADR 0044): what an edit takes, plus the ml of its vials, fixed from then on. */
export const newDiscoverySetSchema = discoverySetInputSchema.extend({
  vialMl: discoveryVialMlSchema,
});
export type NewDiscoverySet = z.infer<typeof newDiscoverySetSchema>;

export const adminSetsErrorSchema = z.object({
  code: z.enum(['unauthorized', 'forbidden', 'not_found', 'invalid', 'on_hand_changed']),
  fields: z.array(z.string()).optional(),
  /** With `on_hand_changed`: the count as it is now. */
  current: z.number().int().optional(),
});
