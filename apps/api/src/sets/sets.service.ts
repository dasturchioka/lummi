import type { Builder, DiscoverySet } from '@lummi/contracts';
import {
  asDiscoveryVialMl,
  isSetComplete,
  MAIN_SET_KEY,
  SET_SIZE,
} from '@lummi/contracts/constants';
import type { Db } from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import { CatalogService } from '../catalog/catalog.service';
import { DB } from '../tokens';
import {
  findDiscoverySet,
  listDiscoverySets,
  isConstructor,
  readDiscoverySet,
  tenMlOf,
  withState,
  type DiscoveryState,
} from './sets';

/** The sets the customer sees (ADR 0009, 0042, 0044): the Discovery sets on sale, each at its own price, and the builder at the main one's. */
@Injectable()
export class SetsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  /** The sets on sale (not hidden, composition complete), in the owner's order. */
  async list(): Promise<DiscoverySet[]> {
    const rows = await listDiscoverySets(this.db);
    const states = await Promise.all(
      rows.filter((r) => !r.hidden).map((r) => withState(this.db, r)),
    );
    // a constructor set has no composition: it sells while enough fragrances have a 10 ml
    const tenMl = states.some((s) => isConstructor(s.row))
      ? await tenMlOf(this.db, { all: true })
      : [];
    return states
      .filter((s) => isConstructor(s.row) || isSetComplete(s.key, s.composition.length))
      .map((s) => toShop(s, tenMl));
  }

  /** One set; null for a hidden or unknown key (the shop never confirms a hidden set exists). */
  async discovery(key: string): Promise<DiscoverySet | null> {
    const row = await findDiscoverySet(this.db, key);
    if (!row || row.hidden) return null;
    const state = await withState(this.db, row);
    return toShop(state, isConstructor(row) ? await tenMlOf(this.db, { all: true }) : []);
  }

  /** A constructor set's picker: its price and size and the fragrances offered; null for a hidden, fixed or unknown key. */
  async builderOf(key: string): Promise<Builder | null> {
    const row = await findDiscoverySet(this.db, key);
    if (!row || row.hidden || row.builderSize === null) return null;
    return this.builderFor(row.price, row.builderSize);
  }

  /** The fragrances the builder offers: a visible one with a 10 ml bottle available, best sellers first. */
  async builder(): Promise<Builder> {
    const row = await readDiscoverySet(this.db, MAIN_SET_KEY);
    return this.builderFor(row.price, SET_SIZE);
  }

  private async builderFor(price: number, size: number): Promise<Builder> {
    const [rank, tenMl] = await Promise.all([
      this.catalog.topSellersOrder(),
      tenMlOf(this.db, { all: true }),
    ]);
    const offered = new Set(tenMl.filter((t) => t.available > 0).map((t) => t.fragranceId));
    // `rank` holds every visible fragrance in top-sellers order
    const ids = rank.filter((id) => offered.has(id));
    return { price, size, options: await this.catalog.listItems(ids) };
  }
}

/**
 * How many sets of `size` fragrances the best picks allow: the `size`-th largest 10 ml count of the
 * fragrances on offer, 0 while fewer than `size` have one. A constructor set's «available».
 */
export function constructorAvailable(
  tenMl: readonly { available: number }[],
  size: number,
): number {
  const counts = tenMl
    .map((t) => t.available)
    .filter((n) => n > 0)
    .sort((a, b) => b - a);
  return counts.length >= size ? counts[size - 1]! : 0;
}

function toShop(
  { row, composition, available: own }: DiscoveryState,
  tenMl: readonly { available: number }[],
): DiscoverySet {
  const available = row.builderSize === null ? own : constructorAvailable(tenMl, row.builderSize);
  // only sets on sale get here; a hidden one is refused before
  return {
    builderSize: row.builderSize,
    key: row.key,
    vialMl: asDiscoveryVialMl(row.vialMl),
    name: { ru: row.nameRu, uz: row.nameUz },
    price: row.price,
    available,
    soldOut: available === 0,
    photo: row.photoHash,
    uzumUrl: row.uzumUrl,
    description: { ru: row.descriptionRu ?? '', uz: row.descriptionUz ?? '' },
    // The box stays on sale on its own stock, but a fragrance hidden from the catalog shows as
    // its name and attribution only: no card to open, no notes to read.
    fragrances: composition.map((f) => ({
      slug: f.hidden ? null : f.slug,
      name: f.name,
      brand: f.brand,
      keyNotes: f.hidden ? { ru: [], uz: [] } : { ru: f.keyNotesRu, uz: f.keyNotesUz },
    })),
  };
}
