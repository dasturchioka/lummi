import type { Builder, DiscoverySet } from '@lummi/contracts';
import {
  asDiscoveryVialMl,
  isSetComplete,
  MAIN_SET_KEY,
  SET_SIZE,
  SET_VIAL_ML,
} from '@lummi/contracts/constants';
import { and, eq, inArray, volumes, type Db } from '@lummi/db';
import { Inject, Injectable } from '@nestjs/common';
import { CatalogService } from '../catalog/catalog.service';
import type { Edges } from '../edges';
import { activeMarkdown, volumePrice } from '../pricing/quote';
import { DB, EDGES } from '../tokens';
import {
  findDiscoverySet,
  listDiscoverySets,
  isConstructor,
  isFullVolumeSet,
  readDiscoverySet,
  tenMlOf,
  withState,
  type DiscoveryState,
  type TenMl,
} from './sets';

/** The sets the customer sees (ADR 0009, 0042, 0044): the Discovery sets on sale, each at its own price, and the builder at the main one's. */
@Injectable()
export class SetsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(EDGES) private readonly edges: Edges,
  ) {}

  /** The sets on sale (not hidden, composition complete), in the owner's order. */
  async list(): Promise<DiscoverySet[]> {
    const rows = await listDiscoverySets(this.db);
    const states = await Promise.all(
      rows.filter((r) => !r.hidden).map((r) => withState(this.db, r)),
    );
    // a constructor set has no composition: it sells while enough fragrances have a bottle of its
    // vial size (5, 10 or 30 ml, so the stock is read once per size)
    const byMl = new Map<number, TenMl[]>();
    for (const ml of new Set(states.filter((s) => isConstructor(s.row)).map((s) => s.row.vialMl)))
      byMl.set(ml, await tenMlOf(this.db, { all: true }, ml));
    return Promise.all(
      states
        .filter((s) => isConstructor(s.row) || isSetComplete(s.key, s.composition.length))
        .map(async (s) => toShop(s, byMl.get(s.row.vialMl) ?? [], await this.separateTotal(s))),
    );
  }

  /** One set; null for a hidden or unknown key (the shop never confirms a hidden set exists). */
  async discovery(key: string): Promise<DiscoverySet | null> {
    const row = await findDiscoverySet(this.db, key);
    if (!row || row.hidden) return null;
    const state = await withState(this.db, row);
    return toShop(
      state,
      isConstructor(row) ? await tenMlOf(this.db, { all: true }, row.vialMl) : [],
      await this.separateTotal(state),
    );
  }

  /** A full-volume set's bottles at today's own prices, markdowns included; null when it saves nothing. */
  private async separateTotal({ row, composition }: DiscoveryState): Promise<number | null> {
    if (!isFullVolumeSet(row) || composition.length === 0) return null;
    const bottles = await this.db
      .select({
        price: volumes.price,
        salePrice: volumes.salePrice,
        saleEndsAt: volumes.saleEndsAt,
      })
      .from(volumes)
      .where(
        and(
          eq(volumes.ml, row.vialMl),
          inArray(
            volumes.fragranceId,
            composition.map((f) => f.id),
          ),
        ),
      );
    const now = this.edges.clock.now();
    const sum = bottles.reduce(
      (total, b) => total + (activeMarkdown(volumePrice(b), now) ?? b.price),
      0,
    );
    return bottles.length === composition.length && sum > row.price ? sum : null;
  }

  /** A constructor set's picker: its price and size and the fragrances offered; null for a hidden, fixed or unknown key. */
  async builderOf(key: string): Promise<Builder | null> {
    const row = await findDiscoverySet(this.db, key);
    if (!row || row.hidden || row.builderSize === null) return null;
    return this.builderFor(row.price, row.builderSize, row.vialMl);
  }

  /** The fragrances the builder offers: a visible one with a 10 ml bottle available, best sellers first. */
  async builder(): Promise<Builder> {
    const row = await readDiscoverySet(this.db, MAIN_SET_KEY);
    return this.builderFor(row.price, SET_SIZE, SET_VIAL_ML);
  }

  private async builderFor(price: number, size: number, ml: number): Promise<Builder> {
    const [rank, tenMl] = await Promise.all([
      this.catalog.topSellersOrder(),
      tenMlOf(this.db, { all: true }, ml),
    ]);
    const offered = new Set(tenMl.filter((t) => t.available > 0).map((t) => t.fragranceId));
    // `rank` holds every visible fragrance in top-sellers order
    const ids = rank.filter((id) => offered.has(id));
    return { price, size, ml, options: await this.catalog.listItems(ids) };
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
  separateTotal: number | null,
): DiscoverySet {
  const available = row.builderSize === null ? own : constructorAvailable(tenMl, row.builderSize);
  // only sets on sale get here; a hidden one is refused before
  return {
    builderSize: row.builderSize,
    key: row.key,
    vialMl: asDiscoveryVialMl(row.vialMl),
    name: { ru: row.nameRu, uz: row.nameUz },
    price: row.price,
    separateTotal,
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
