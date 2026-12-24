/**
 * The Architecture Catalog: every named building design the game can draw, which of them the Mayor's city shows, and
 * the Reroll / Pick search for a single lot.
 *
 * Nothing here is saved. "Seen in your city" is worked out when the catalog opens by asking the same describers the
 * Living Inspector uses about every finished building, so it always matches what is drawn.
 */
import type { Coord, DistrictArchTheme, StructureType, Tile } from '../../types.ts';
import { tileStyleEra } from '../../render/styleEra.ts';
import { effectiveDesignSeed, MAX_DESIGN_SEED } from '../../sim/designSeed.ts';
import { getMultiTileSize, getStructureZoneCategory, isMultiTilePrimary } from '../../sim/constants.ts';
import { isNightlifeVenue } from '../../sim/nightlife.ts';
import { CIVIC_STYLE_TYPES, CIVIC_STYLE_VARIANTS } from './civicStyleCatalog.ts';
import { COMMERCIAL_EXPANSION_VARIANTS } from './commercialExpansion.ts';
import { COMMERCIAL_INDUSTRIAL_VARIANTS } from './commercialIndustrialVariants.ts';
import { INDUSTRIAL_EXPANSION_VARIANTS } from './industrialExpansion.ts';
import { REAL_WORLD_DESIGNS } from './realWorld/index.ts';
import { RESIDENTIAL_EXPANSION_VARIANTS } from './residentialExpansion.ts';
import { describeCivicWaterfrontBuilding, describeRciExpansionBuilding, describeRealWorldBuilding } from './registry.ts';
import { WORLD_STYLE_BUILDERS, describeExplicitWorldStyleBuilding } from './worldStyles.ts';

export type DesignGroup = 'Real-world landmarks' | 'Homes & housing' | 'Shops & offices' | 'Industry & works' | 'City styles' | 'Civic & transit' | 'Nightlife & lofts';

export interface DesignEntry {
  /** The name the Inspector shows; the catalog is keyed by it. */
  label: string;
  /** Where it comes from: the real building, the architectural style or the city. */
  detail: string;
  group: DesignGroup;
  structures: readonly StructureType[];
  minEra: number;
}

/** Creative-quarter types that share the civic style pool but are not civic buildings. */
const LOFT_TYPES: ReadonlySet<StructureType> = new Set<StructureType>(['loft_apartments', 'gallery_loft', 'craft_market']);

let cached: DesignEntry[] | null = null;

/** Every named design, de-duplicated by label, in a stable order. */
export function buildDesignCatalog(): readonly DesignEntry[] {
  if (cached) return cached;
  const out = new Map<string, DesignEntry>();
  const add = (e: DesignEntry): void => {
    if (e.label && !out.has(e.label)) out.set(e.label, e);
  };
  for (const d of REAL_WORLD_DESIGNS) {
    add({ label: d.label, detail: `after ${d.inspiredBy}`, group: 'Real-world landmarks', structures: [d.structure], minEra: d.minEra });
  }
  for (const e of RESIDENTIAL_EXPANSION_VARIANTS) {
    add({ label: e.label, detail: e.style, group: 'Homes & housing', structures: e.structures, minEra: e.minEra });
  }
  const comInd = (arr: readonly { name: string; label?: string; style?: string; structures: readonly StructureType[]; minEra: number }[], industrial: boolean | 'auto'): void => {
    for (const e of arr) {
      if (!e.label && industrial === 'auto') continue; // skip unlabeled internal camelCase entries
      const label = e.label ?? e.name;
      const isInd =
        industrial === 'auto'
          ? e.structures.some((s) => getStructureZoneCategory(s) === 'industrial')
          : industrial;
      add({ label, detail: e.style ?? '', group: isInd ? 'Industry & works' : 'Shops & offices', structures: e.structures, minEra: e.minEra });
    }
  };
  comInd(COMMERCIAL_INDUSTRIAL_VARIANTS, 'auto');
  comInd(COMMERCIAL_EXPANSION_VARIANTS, false);
  comInd(INDUSTRIAL_EXPANSION_VARIANTS, true);
  for (const w of WORLD_STYLE_BUILDERS) {
    add({ label: w.label, detail: w.city, group: 'City styles', structures: [w.st], minEra: 1 });
  }
  for (const c of CIVIC_STYLE_VARIANTS) {
    add({ label: c.label, detail: c.style, group: isNightlifeVenue(c.structure) || LOFT_TYPES.has(c.structure) ? 'Nightlife & lofts' : 'Civic & transit', structures: [c.structure], minEra: c.minEra });
  }
  cached = [...out.values()];
  return cached;
}

export interface LotDesign {
  label: string;
  detail: string;
  /** False for lots the Reroll can change (the three families that read the seed), true for fixed civic looks. */
  fixed: boolean;
}

/** Same lookup order as the Living Inspector. `seed` 0 is the original design. */
export function describeLotDesign(
  st: StructureType,
  tiles: Tile[][],
  tx: number,
  ty: number,
  w: number,
  h: number,
  styleEra: number,
  level: number,
  theme: DistrictArchTheme,
  seed: number
): LotDesign | null {
  const world = describeExplicitWorldStyleBuilding(st, tx, ty, w, h, level, theme, seed);
  if (world) return { label: world.label, detail: world.city, fixed: false };
  const real = describeRealWorldBuilding(st, tiles, tx, ty, w, h, styleEra, theme, seed);
  if (real) return { label: real.label, detail: `after ${real.inspiredBy}`, fixed: false };
  const rci = describeRciExpansionBuilding(st, tiles, tx, ty, w, h, styleEra, level, theme, seed);
  if (rci) return { label: rci.label, detail: rci.style, fixed: false };
  const civic = describeCivicWaterfrontBuilding(st, tiles, tx, ty, w, h, styleEra, theme, seed);
  if (civic) return { label: civic.label, detail: civic.style, fixed: !CIVIC_STYLE_TYPES.has(st) };
  return null;
}

export interface LotOption {
  label: string;
  detail: string;
  seed: number;
}

/**
 * The designs this lot can take: scans seeds 0..`limit` and keeps the first seed for each distinct design. Pure and
 * cheap enough to run on a click (a few dozen describer calls). Empty when the lot has no rerollable look.
 */
export function lotDesignOptions(
  st: StructureType,
  tiles: Tile[][],
  tx: number,
  ty: number,
  w: number,
  h: number,
  styleEra: number,
  level: number,
  theme: DistrictArchTheme,
  limit = 96
): LotOption[] {
  const seen = new Map<string, LotOption>();
  for (let seed = 0; seed <= Math.min(limit, MAX_DESIGN_SEED); seed++) {
    const d = describeLotDesign(st, tiles, tx, ty, w, h, styleEra, level, theme, seed);
    if (!d) continue;
    if (d.fixed) return [];
    if (!seen.has(d.label)) seen.set(d.label, { label: d.label, detail: d.detail, seed });
  }
  return [...seen.values()];
}

/** True when this lot can cycle or pick between at least 2 distinct designs (or is currently pinned so it can reset). */
export function canLotRedesign(
  st: StructureType,
  tiles: Tile[][],
  tx: number,
  ty: number,
  w: number,
  h: number,
  styleEra: number,
  level: number,
  theme: DistrictArchTheme,
  currentSeed: number
): boolean {
  if (currentSeed > 0) return true;
  let firstLabel: string | null = null;
  for (let seed = 0; seed <= 32; seed++) {
    const d = describeLotDesign(st, tiles, tx, ty, w, h, styleEra, level, theme, seed);
    if (!d) continue;
    if (d.fixed) return false;
    if (firstLabel === null) firstLabel = d.label;
    else if (d.label !== firstLabel) return true;
  }
  return false;
}

export interface CatalogProgress {
  seen: ReadonlySet<string>;
  total: number;
}

/** Which catalog designs the player's finished buildings currently show, plus their lot coordinates for camera jump. */
export function scanSeenDesignCoords(
  tiles: Tile[][],
  civId: number,
  archThemeOf: (districtId: number | null | undefined) => DistrictArchTheme,
  fallbackEra: number
): Map<string, Coord[]> {
  const seen = new Map<string, Coord[]>();
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (t.ownerCivId !== civId || t.structure === 'none' || t.structure === 'road' || t.buildProgress < 100) continue;
      if (!isMultiTilePrimary(t)) continue;
      const sz = getMultiTileSize(t);
      const era = tileStyleEra(t.structureEra || fallbackEra || 1, x, y);
      const d = describeLotDesign(t.structure, tiles, x, y, sz.w, sz.h, era, t.level, archThemeOf(t.districtId), effectiveDesignSeed(t));
      if (d) {
        const list = seen.get(d.label);
        if (list) list.push({ x, y });
        else seen.set(d.label, [{ x, y }]);
      }
    }
  }
  return seen;
}

/** Which catalog designs the player's finished buildings currently show. */
export function scanSeenDesigns(
  tiles: Tile[][],
  civId: number,
  archThemeOf: (districtId: number | null | undefined) => DistrictArchTheme,
  fallbackEra: number
): Set<string> {
  return new Set(scanSeenDesignCoords(tiles, civId, archThemeOf, fallbackEra).keys());
}
