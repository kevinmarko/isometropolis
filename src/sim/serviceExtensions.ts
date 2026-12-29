/**
 * Modular Service Building Extensions.
 *
 * Zero-pointer spatial cluster pattern (mirrors `src/sim/campusSynergy.ts`, `src/sim/aviation.ts`,
 * and `src/sim/seaport.ts`): extensions carry no `Tile` save fields or parent pointers. Each city-systems
 * pass links finished, standing extensions to their nearest matching owned parent within `EXT_LINK_GAP`
 * (using exact footprint `boxGap`, so direct snap = gap 1 and across a single street = gap 2) and enforces
 * `maxPerParent`. Derived bonuses live in a transient `WeakMap` keyed by the `tiles` grid.
 */
import type { EraId, StructureType, Tile, ToolId, WorldContext } from '../types.ts';
import { MAP_SIZE } from '../types.ts';
import {
  STRUCTURE_DEFS,
  getFixedMultiTileDims,
  getMultiTileSize,
  getStructureZoneCategory,
  isMultiTilePrimary,
} from './constants.ts';

/** Max footprint gap between an extension and its parent: 1 = touching (incl. diagonally), 2 = across a single road/tile. */
export const EXT_LINK_GAP = 2;

export type ServiceExtensionType =
  | 'hospital_ambulance_bay'
  | 'hospital_research_wing'
  | 'hospital_helipad'
  | 'school_sports_field'
  | 'school_library_annex'
  | 'fire_extra_bay'
  | 'fire_hazmat_unit'
  | 'landfill_sorting_plant';

export type ServiceExtensionCapability = 'helipad' | 'hazmat' | 'sorting_plant';

export interface ServiceExtensionBonusSpec {
  extraVehicles?: number;
  capacityMultAdd?: number;
  radiusAdd?: number;
  eduPeakAdd?: number;
  landValueAdd?: number;
  lorePerTick?: number;
  healthCeilingAdd?: number;
  dispatchRangeAdd?: number;
  driveSpeedMultAdd?: number;
  indFireWorkMult?: number;
  indFireDamageMult?: number;
  indFireSpreadMult?: number;
  enablesRecycleStamp?: boolean;
  recycleDivertFrac?: number;
  recycleDivertCap?: number;
  landfillNuisanceMult?: number;
  capability?: ServiceExtensionCapability;
}

export interface ServiceExtensionDef {
  type: ServiceExtensionType;
  label: string;
  toolId: ToolId;
  w: number;
  h: number;
  minEra: EraId;
  parents: readonly StructureType[];
  maxPerParent: number;
  bonuses: ServiceExtensionBonusSpec;
  summary: string;
}

export const SERVICE_EXTENSION_DEFS: Record<ServiceExtensionType, ServiceExtensionDef> = {
  hospital_ambulance_bay: {
    type: 'hospital_ambulance_bay',
    label: 'Ambulance Bay',
    toolId: 'civ_hospital_ambulance_bay',
    w: 1,
    h: 1,
    minEra: 2,
    parents: ['hospital', 'neighborhood_clinic'],
    maxPerParent: 2,
    bonuses: { extraVehicles: 2, capacityMultAdd: 0.15 },
    summary: 'Adds 2 ambulance slots and +15% patient capacity to a nearby Hospital or Clinic (max 2 per parent).',
  },
  hospital_research_wing: {
    type: 'hospital_research_wing',
    label: 'Medical Research Wing',
    toolId: 'civ_hospital_research_wing',
    w: 2,
    h: 1,
    minEra: 3,
    parents: ['hospital'],
    maxPerParent: 1,
    bonuses: { capacityMultAdd: 0.25, lorePerTick: 6, healthCeilingAdd: 4 },
    summary: 'Adds +25% patient capacity, +6 Lore/tick, and +4 civic health ceiling to a nearby Hospital (max 1 per Hospital).',
  },
  hospital_helipad: {
    type: 'hospital_helipad',
    label: 'Hospital Helipad',
    toolId: 'civ_hospital_helipad',
    w: 1,
    h: 1,
    minEra: 3,
    parents: ['hospital'],
    maxPerParent: 1,
    bonuses: { dispatchRangeAdd: 22, driveSpeedMultAdd: 0.4, capability: 'helipad' },
    summary: 'Extends emergency medical dispatch reach by +22 tiles and speeds up ambulance response by +40% (max 1 per Hospital).',
  },
  school_sports_field: {
    type: 'school_sports_field',
    label: 'School Sports Field',
    toolId: 'civ_school_sports_field',
    w: 2,
    h: 1,
    minEra: 2,
    parents: ['school', 'high_school'],
    maxPerParent: 1,
    bonuses: { capacityMultAdd: 0.25, radiusAdd: 3, landValueAdd: 8 },
    summary: 'Adds +25% student capacity, +3 coverage radius, and +8 nearby Land Value to a School or High School (max 1 per parent).',
  },
  school_library_annex: {
    type: 'school_library_annex',
    label: 'Library Annex',
    toolId: 'civ_school_library_annex',
    w: 1,
    h: 1,
    minEra: 2,
    parents: ['school', 'high_school'],
    maxPerParent: 1,
    bonuses: { capacityMultAdd: 0.2, eduPeakAdd: 2, lorePerTick: 3 },
    summary: 'Adds +20% student capacity, +2 education strength, and +3 Lore/tick to a School or High School (max 1 per parent).',
  },
  fire_extra_bay: {
    type: 'fire_extra_bay',
    label: 'Fire Engine Bay',
    toolId: 'civ_fire_extra_bay',
    w: 1,
    h: 1,
    minEra: 2,
    parents: ['fire_station'],
    maxPerParent: 2,
    bonuses: { extraVehicles: 2, capacityMultAdd: 0.2, radiusAdd: 2 },
    summary: 'Adds 2 fire engine slots, +20% station capacity, and +2 coverage radius to a nearby Fire Station (max 2 per station).',
  },
  fire_hazmat_unit: {
    type: 'fire_hazmat_unit',
    label: 'Hazmat Unit',
    toolId: 'civ_fire_hazmat_unit',
    w: 1,
    h: 1,
    minEra: 3,
    parents: ['fire_station'],
    maxPerParent: 1,
    bonuses: { indFireWorkMult: 1.8, indFireDamageMult: 0.5, indFireSpreadMult: 0.5, capability: 'hazmat' },
    summary: 'Fights industrial fires 1.8× faster while cutting industrial fire damage and spread chance in half (max 1 per station).',
  },
  landfill_sorting_plant: {
    type: 'landfill_sorting_plant',
    label: 'Waste Sorting Plant',
    toolId: 'civ_landfill_sorting_plant',
    w: 2,
    h: 1,
    minEra: 2,
    parents: ['landfill'],
    maxPerParent: 1,
    bonuses: {
      enablesRecycleStamp: true,
      recycleDivertFrac: 0.35,
      recycleDivertCap: 350,
      landfillNuisanceMult: 0.65,
      capability: 'sorting_plant',
    },
    summary: 'Adds recycling coverage to a Landfill, diverts up to 35% (max 350 t/tick) of its waste load to recycling, and cuts nuisance by 35%.',
  },
};

export const SERVICE_EXTENSION_LIST: readonly ServiceExtensionDef[] = [
  SERVICE_EXTENSION_DEFS.hospital_ambulance_bay,
  SERVICE_EXTENSION_DEFS.hospital_research_wing,
  SERVICE_EXTENSION_DEFS.hospital_helipad,
  SERVICE_EXTENSION_DEFS.school_sports_field,
  SERVICE_EXTENSION_DEFS.school_library_annex,
  SERVICE_EXTENSION_DEFS.fire_extra_bay,
  SERVICE_EXTENSION_DEFS.fire_hazmat_unit,
  SERVICE_EXTENSION_DEFS.landfill_sorting_plant,
];

const EXT_TYPE_SET: ReadonlySet<StructureType> = new Set<StructureType>(
  SERVICE_EXTENSION_LIST.map((d) => d.type)
);

const PARENT_TYPE_SET: ReadonlySet<StructureType> = (() => {
  const s = new Set<StructureType>();
  for (const d of SERVICE_EXTENSION_LIST) {
    for (const p of d.parents) s.add(p);
  }
  return s;
})();

const EXTENSIONS_BY_PARENT: ReadonlyMap<StructureType, readonly ServiceExtensionDef[]> = (() => {
  const m = new Map<StructureType, ServiceExtensionDef[]>();
  for (const d of SERVICE_EXTENSION_LIST) {
    for (const p of d.parents) {
      const list = m.get(p) ?? [];
      list.push(d);
      m.set(p, list);
    }
  }
  return m;
})();

export const SERVICE_EXTENSION_OVERLAP_REASON = 'Overlaps a service building or extension';

export interface ServiceExtensionBonus {
  parentTile: Tile;
  extensions: Tile[];
  counts: Partial<Record<ServiceExtensionType, number>>;
  extraVehicles: number;
  capacityMultAdd: number;
  radiusAdd: number;
  eduPeakAdd: number;
  landValueAdd: number;
  lorePerTick: number;
  healthCeilingAdd: number;
  dispatchRangeAdd: number;
  driveSpeedMultAdd: number;
  indFireWorkMult: number;
  indFireDamageMult: number;
  indFireSpreadMult: number;
  enablesRecycleStamp: boolean;
  recycleDivertFrac: number;
  recycleDivertCap: number;
  landfillNuisanceMult: number;
  capabilities: ServiceExtensionCapability[];
}

export interface ActiveFieldExtensionBonus {
  parentTile: Tile;
  extTile: Tile;
  landValueAdd: number;
}

export interface CivServiceExtensionTotals {
  lorePerTick: number;
  healthCeilingAdd: number;
  extraFireVehicles: number;
  extraMedicalVehicles: number;
  maxHospitalDispatchRangeAdd: number;
  maxHospitalDriveSpeedMultAdd: number;
  hasHelipad: boolean;
  hasHazmat: boolean;
  indFireWorkMult: number;
  indFireDamageMult: number;
  indFireSpreadMult: number;
  sortingPlants: number;
}

interface ExtensionState {
  byParent: Map<Tile, ServiceExtensionBonus>;
  byCiv: Map<number, CivServiceExtensionTotals>;
  fieldBonuses: ActiveFieldExtensionBonus[];
}

const EXT_STATE = new WeakMap<Tile[][], ExtensionState>();

const EMPTY_CIV_TOTALS: CivServiceExtensionTotals = {
  lorePerTick: 0,
  healthCeilingAdd: 0,
  extraFireVehicles: 0,
  extraMedicalVehicles: 0,
  maxHospitalDispatchRangeAdd: 0,
  maxHospitalDriveSpeedMultAdd: 0,
  hasHelipad: false,
  hasHazmat: false,
  indFireWorkMult: 1,
  indFireDamageMult: 1,
  indFireSpreadMult: 1,
  sortingPlants: 0,
};

function emptyBonus(parentTile: Tile): ServiceExtensionBonus {
  return {
    parentTile,
    extensions: [],
    counts: {},
    extraVehicles: 0,
    capacityMultAdd: 0,
    radiusAdd: 0,
    eduPeakAdd: 0,
    landValueAdd: 0,
    lorePerTick: 0,
    healthCeilingAdd: 0,
    dispatchRangeAdd: 0,
    driveSpeedMultAdd: 0,
    indFireWorkMult: 1,
    indFireDamageMult: 1,
    indFireSpreadMult: 1,
    enablesRecycleStamp: false,
    recycleDivertFrac: 0,
    recycleDivertCap: 0,
    landfillNuisanceMult: 1,
    capabilities: [],
  };
}

function emptyCivTotals(): CivServiceExtensionTotals {
  return { ...EMPTY_CIV_TOTALS };
}

export function isServiceExtension(st: StructureType): st is ServiceExtensionType {
  return EXT_TYPE_SET.has(st);
}

export function isExtensibleService(st: StructureType): boolean {
  return PARENT_TYPE_SET.has(st);
}

export function getExtensionsForParentType(st: StructureType): readonly ServiceExtensionDef[] {
  return EXTENSIONS_BY_PARENT.get(st) ?? [];
}

/** Shared industrial-fire category predicate (avoids circular imports between incidents.ts and emergencyResponse.ts). */
export function isIndustrialFireStructure(st: StructureType): boolean {
  if (getStructureZoneCategory(st) === 'industrial') return true;
  return (
    st === 'freight_depot' ||
    st === 'titan_foundry' ||
    st === 'granary' ||
    st === 'power_plant' ||
    st === 'cargo_seaport'
  );
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function boxGap(a: Box, b: Box): number {
  const gx = Math.max(0, Math.max(a.x0 - b.x1, b.x0 - a.x1));
  const gy = Math.max(0, Math.max(a.y0 - b.y1, b.y0 - a.y1));
  return Math.max(gx, gy);
}

function tileBox(t: Tile): Box {
  const ox = t.multiTileOrigin ? t.multiTileOrigin.x : t.x;
  const oy = t.multiTileOrigin ? t.multiTileOrigin.y : t.y;
  const sz = getMultiTileSize(t);
  return { x0: ox, y0: oy, x1: ox + sz.w - 1, y1: oy + sz.h - 1 };
}

function resolvePrimary(tiles: Tile[][], t: Tile): Tile {
  if (!t.multiTileOrigin) return t;
  return tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] ?? t;
}

function isExtensionOperating(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.buildProgress < 80) return false;
  if ((t.onFire ?? 0) > 0) return false;
  if (t.maxHp > 0 && t.hp < t.maxHp * 0.45) return false;
  return true;
}

function formatParentList(parents: readonly StructureType[]): string {
  const labels = parents.map((p) => STRUCTURE_DEFS[p]?.label ?? p.replace(/_/g, ' '));
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} or ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')}, or ${labels[labels.length - 1]}`;
}

/**
 * True when placing `st` at `(x, y, w, h)` would overwrite an extensible parent service with an extension,
 * or overwrite any existing extension of a different type. Matches `airportPieceOverlap` / `seaportPieceOverlap`.
 */
export function serviceExtensionOverlap(
  tiles: Tile[][],
  x: number,
  y: number,
  w: number,
  h: number,
  st: StructureType
): boolean {
  const placingExt = isServiceExtension(st);
  const placingParent = isExtensibleService(st);
  if (!placingExt && !placingParent) return false;
  for (let dy = 0; dy < h; dy++) {
    const row = tiles[y + dy];
    if (!row) continue;
    for (let dx = 0; dx < w; dx++) {
      const cell = row[x + dx];
      if (!cell || cell.structure === 'none' || cell.structure === st) continue;
      if (placingExt && (isServiceExtension(cell.structure) || isExtensibleService(cell.structure))) {
        return true;
      }
      if (placingParent && isServiceExtension(cell.structure)) {
        return true;
      }
    }
  }
  return false;
}

function findNearestMatchingParentInTiles(
  tiles: Tile[][],
  box: Box,
  parents: readonly StructureType[],
  civId: number,
  operatingOnly: boolean
): Tile | null {
  const parentSet = new Set<StructureType>(parents);
  // Landfill can be up to 6x6; searching 6 tiles further guarantees we hit its primary origin from any corner.
  const pad = EXT_LINK_GAP + 6;
  const y0 = Math.max(0, box.y0 - pad);
  const y1 = Math.min(tiles.length - 1, box.y1 + pad);
  let best: Tile | null = null;
  let bestGap = EXT_LINK_GAP + 1;
  const seen = new Set<Tile>();
  for (let y = y0; y <= y1; y++) {
    const row = tiles[y];
    if (!row) continue;
    const x0 = Math.max(0, box.x0 - pad);
    const x1 = Math.min(row.length - 1, box.x1 + pad);
    for (let x = x0; x <= x1; x++) {
      const raw = row[x];
      if (!raw || raw.ownerCivId !== civId || !parentSet.has(raw.structure)) continue;
      const p = resolvePrimary(tiles, raw);
      if (seen.has(p)) continue;
      seen.add(p);
      if (!isMultiTilePrimary(p) || p.ownerCivId !== civId || !parentSet.has(p.structure)) continue;
      if (operatingOnly && !isExtensionOperating(p)) continue;
      const gap = boxGap(box, tileBox(p));
      if (gap > EXT_LINK_GAP) continue;
      if (
        !best ||
        gap < bestGap ||
        (gap === bestGap && (p.y < best.y || (p.y === best.y && p.x < best.x)))
      ) {
        bestGap = gap;
        best = p;
      }
    }
  }
  return best;
}

function countExtensionsLinkedToParent(
  tiles: Tile[][],
  parent: Tile,
  extType: ServiceExtensionType
): number {
  const def = SERVICE_EXTENSION_DEFS[extType];
  const pBox = tileBox(parent);
  const pad = EXT_LINK_GAP + 6;
  const y0 = Math.max(0, pBox.y0 - pad);
  const y1 = Math.min(tiles.length - 1, pBox.y1 + pad);
  const seen = new Set<Tile>();
  let count = 0;
  for (let y = y0; y <= y1; y++) {
    const row = tiles[y];
    if (!row) continue;
    const x0 = Math.max(0, pBox.x0 - pad);
    const x1 = Math.min(row.length - 1, pBox.x1 + pad);
    for (let x = x0; x <= x1; x++) {
      const raw = row[x];
      if (!raw || raw.structure !== extType || raw.ownerCivId !== parent.ownerCivId) continue;
      const ext = resolvePrimary(tiles, raw);
      if (seen.has(ext)) continue;
      seen.add(ext);
      if (!isMultiTilePrimary(ext) || ext.structure !== extType || ext.ownerCivId !== parent.ownerCivId) continue;
      const extBox = tileBox(ext);
      if (boxGap(extBox, pBox) > EXT_LINK_GAP) continue;
      const nearest = findNearestMatchingParentInTiles(tiles, extBox, def.parents, parent.ownerCivId!, false);
      if (nearest === parent) count++;
    }
  }
  return count;
}

/**
 * Plain-language placement veto for modular service extensions.
 * Requires a matching owned parent within `EXT_LINK_GAP = 2` (touching or across a single street)
 * and enforces `maxPerParent` against that nearest parent.
 */
export function serviceExtensionPlacementVeto(
  tiles: Tile[][],
  x: number,
  y: number,
  w: number,
  h: number,
  st: StructureType,
  civId: number | null
): string | null {
  if (!isServiceExtension(st)) return null;
  const def = SERVICE_EXTENSION_DEFS[st];
  if (civId === null) {
    return `${def.label} must be built inside your city territory next to a ${formatParentList(def.parents)}.`;
  }
  const fixed = getFixedMultiTileDims(st);
  const fw = w > 0 ? w : fixed?.w ?? def.w;
  const fh = h > 0 ? h : fixed?.h ?? def.h;
  const box: Box = { x0: x, y0: y, x1: x + fw - 1, y1: y + fh - 1 };
  const nearest = findNearestMatchingParentInTiles(tiles, box, def.parents, civId, false);
  if (!nearest) {
    return `${def.label} must be placed next to a ${formatParentList(def.parents)} (touching or across a single street).`;
  }
  const existing = countExtensionsLinkedToParent(tiles, nearest, st);
  if (existing >= def.maxPerParent) {
    const parentLabel = STRUCTURE_DEFS[nearest.structure]?.label ?? nearest.structure.replace(/_/g, ' ');
    const plural = def.maxPerParent === 1 ? '' : 's';
    return `That ${parentLabel} already has the maximum of ${def.maxPerParent} ${def.label}${plural}.`;
  }
  return null;
}

/**
 * Pure scan of owned extensions & extensible parents. Links each finished, standing extension to its
 * nearest matching finished parent within `EXT_LINK_GAP`, enforces `maxPerParent`, and caches the
 * derived `Map<Tile, ServiceExtensionBonus>` in a transient `WeakMap` keyed by `ctx.tiles`.
 */
export function evaluateServiceExtensions(
  ctx: Pick<WorldContext, 'tiles'>,
  candidates?: readonly Tile[]
): Map<Tile, ServiceExtensionBonus> {
  const tiles = ctx.tiles;
  const parents: Tile[] = [];
  const extensions: Tile[] = [];
  const seen = new Set<Tile>();

  const consider = (raw: Tile | undefined): void => {
    if (!raw || raw.ownerCivId === null) return;
    const st = raw.structure;
    if (!isServiceExtension(st) && !isExtensibleService(st)) return;
    const t = resolvePrimary(tiles, raw);
    if (seen.has(t) || !isMultiTilePrimary(t) || t.ownerCivId === null) return;
    seen.add(t);
    if (!isExtensionOperating(t)) return;
    if (isServiceExtension(t.structure)) extensions.push(t);
    if (isExtensibleService(t.structure)) parents.push(t);
  };

  if (candidates) {
    for (let i = 0; i < candidates.length; i++) consider(candidates[i]);
  } else {
    for (let y = 0; y < tiles.length; y++) {
      const row = tiles[y];
      if (!row) continue;
      for (let x = 0; x < row.length; x++) consider(row[x]);
    }
  }

  parents.sort((a, b) => a.y - b.y || a.x - b.x);
  extensions.sort((a, b) => a.y - b.y || a.x - b.x);

  const byParent = new Map<Tile, ServiceExtensionBonus>();
  const byCiv = new Map<number, CivServiceExtensionTotals>();
  const fieldBonuses: ActiveFieldExtensionBonus[] = [];

  // Bucket parents by civId and structure for fast matching.
  const parentBoxes = new Map<Tile, Box>();
  const parentsByCivAndType = new Map<string, Tile[]>();
  for (let i = 0; i < parents.length; i++) {
    const p = parents[i];
    parentBoxes.set(p, tileBox(p));
    const key = `${p.ownerCivId}:${p.structure}`;
    const list = parentsByCivAndType.get(key) ?? [];
    list.push(p);
    parentsByCivAndType.set(key, list);
  }

  for (let i = 0; i < extensions.length; i++) {
    const ext = extensions[i];
    const extType = ext.structure as ServiceExtensionType;
    const def = SERVICE_EXTENSION_DEFS[extType];
    const extBox = tileBox(ext);
    const civId = ext.ownerCivId!;

    let nearest: Tile | null = null;
    let bestGap = EXT_LINK_GAP + 1;
    for (let pi = 0; pi < def.parents.length; pi++) {
      const pList = parentsByCivAndType.get(`${civId}:${def.parents[pi]}`);
      if (!pList) continue;
      for (let j = 0; j < pList.length; j++) {
        const p = pList[j];
        const gap = boxGap(extBox, parentBoxes.get(p)!);
        if (gap > EXT_LINK_GAP) continue;
        if (
          !nearest ||
          gap < bestGap ||
          (gap === bestGap && (p.y < nearest.y || (p.y === nearest.y && p.x < nearest.x)))
        ) {
          bestGap = gap;
          nearest = p;
        }
      }
    }
    if (!nearest) continue;

    let bonus = byParent.get(nearest);
    if (!bonus) {
      bonus = emptyBonus(nearest);
      byParent.set(nearest, bonus);
    }
    const curCount = bonus.counts[extType] ?? 0;
    if (curCount >= def.maxPerParent) continue;

    bonus.counts[extType] = curCount + 1;
    bonus.extensions.push(ext);

    let totals = byCiv.get(civId);
    if (!totals) {
      totals = emptyCivTotals();
      byCiv.set(civId, totals);
    }

    const b = def.bonuses;
    if (b.extraVehicles) {
      bonus.extraVehicles += b.extraVehicles;
      if (nearest.structure === 'fire_station') totals.extraFireVehicles += b.extraVehicles;
      else if (nearest.structure === 'hospital' || nearest.structure === 'neighborhood_clinic') {
        totals.extraMedicalVehicles += b.extraVehicles;
      }
    }
    if (b.capacityMultAdd) bonus.capacityMultAdd += b.capacityMultAdd;
    if (b.radiusAdd) bonus.radiusAdd += b.radiusAdd;
    if (b.eduPeakAdd) bonus.eduPeakAdd += b.eduPeakAdd;
    if (b.landValueAdd) {
      bonus.landValueAdd += b.landValueAdd;
      fieldBonuses.push({ parentTile: nearest, extTile: ext, landValueAdd: b.landValueAdd });
    }
    if (b.lorePerTick) {
      bonus.lorePerTick += b.lorePerTick;
      totals.lorePerTick += b.lorePerTick;
    }
    if (b.healthCeilingAdd) {
      bonus.healthCeilingAdd += b.healthCeilingAdd;
      totals.healthCeilingAdd += b.healthCeilingAdd;
    }
    if (b.dispatchRangeAdd) {
      bonus.dispatchRangeAdd += b.dispatchRangeAdd;
      if (nearest.structure === 'hospital' && b.dispatchRangeAdd > totals.maxHospitalDispatchRangeAdd) {
        totals.maxHospitalDispatchRangeAdd = b.dispatchRangeAdd;
      }
    }
    if (b.driveSpeedMultAdd) {
      bonus.driveSpeedMultAdd += b.driveSpeedMultAdd;
      if (nearest.structure === 'hospital' && b.driveSpeedMultAdd > totals.maxHospitalDriveSpeedMultAdd) {
        totals.maxHospitalDriveSpeedMultAdd = b.driveSpeedMultAdd;
      }
    }
    if (b.indFireWorkMult !== undefined) {
      bonus.indFireWorkMult = Math.max(bonus.indFireWorkMult, b.indFireWorkMult);
      totals.indFireWorkMult = Math.max(totals.indFireWorkMult, b.indFireWorkMult);
    }
    if (b.indFireDamageMult !== undefined) {
      bonus.indFireDamageMult = Math.min(bonus.indFireDamageMult, b.indFireDamageMult);
      totals.indFireDamageMult = Math.min(totals.indFireDamageMult, b.indFireDamageMult);
    }
    if (b.indFireSpreadMult !== undefined) {
      bonus.indFireSpreadMult = Math.min(bonus.indFireSpreadMult, b.indFireSpreadMult);
      totals.indFireSpreadMult = Math.min(totals.indFireSpreadMult, b.indFireSpreadMult);
    }
    if (b.enablesRecycleStamp) bonus.enablesRecycleStamp = true;
    if (b.recycleDivertFrac !== undefined) {
      bonus.recycleDivertFrac = Math.max(bonus.recycleDivertFrac, b.recycleDivertFrac);
    }
    if (b.recycleDivertCap !== undefined) {
      bonus.recycleDivertCap = Math.max(bonus.recycleDivertCap, b.recycleDivertCap);
    }
    if (b.landfillNuisanceMult !== undefined) {
      bonus.landfillNuisanceMult = Math.min(bonus.landfillNuisanceMult, b.landfillNuisanceMult);
    }
    if (b.capability && !bonus.capabilities.includes(b.capability)) {
      bonus.capabilities.push(b.capability);
      if (b.capability === 'helipad') totals.hasHelipad = true;
      else if (b.capability === 'hazmat') totals.hasHazmat = true;
      else if (b.capability === 'sorting_plant') totals.sortingPlants += 1;
    }
  }

  EXT_STATE.set(tiles, { byParent, byCiv, fieldBonuses });
  return byParent;
}

/** Reads the cached extension bonus for `parentTile` (resolving multi-tile secondary cells to their primary tile). */
export function getStationExtensionBonusByTiles(
  tiles: Tile[][],
  parentTile: Tile | undefined
): ServiceExtensionBonus | null {
  if (!parentTile) return null;
  const state = EXT_STATE.get(tiles);
  if (!state) return null;
  const primary = resolvePrimary(tiles, parentTile);
  return state.byParent.get(primary) ?? null;
}

export function getStationExtensionBonus(
  ctx: Pick<WorldContext, 'tiles'>,
  parentTile: Tile | undefined
): ServiceExtensionBonus | null {
  return getStationExtensionBonusByTiles(ctx.tiles, parentTile);
}

export function getCivExtensionTotals(
  ctx: Pick<WorldContext, 'tiles'>,
  civId: number | null
): CivServiceExtensionTotals {
  if (civId === null) return EMPTY_CIV_TOTALS;
  return EXT_STATE.get(ctx.tiles)?.byCiv.get(civId) ?? EMPTY_CIV_TOTALS;
}

export function getActiveFieldExtensionBonuses(
  ctx: Pick<WorldContext, 'tiles'>
): readonly ActiveFieldExtensionBonus[] {
  return EXT_STATE.get(ctx.tiles)?.fieldBonuses ?? [];
}

/** Bounded local lookup: returns the nearest owned matching parent tile within `EXT_LINK_GAP`, or null. */
export function findParentForExtension(tiles: Tile[][], extTile: Tile): Tile | null {
  if (!isServiceExtension(extTile.structure) || extTile.ownerCivId === null) return null;
  const primary = resolvePrimary(tiles, extTile);
  const def = SERVICE_EXTENSION_DEFS[primary.structure as ServiceExtensionType];
  return findNearestMatchingParentInTiles(tiles, tileBox(primary), def.parents, primary.ownerCivId!, false);
}

/** Bounded local lookup: returns all owned extension tiles linked to `parentTile` (respecting nearest parent & maxPerParent). */
export function findExtensionsForStation(tiles: Tile[][], parentTile: Tile): Tile[] {
  if (!isExtensibleService(parentTile.structure) || parentTile.ownerCivId === null) return [];
  const parent = resolvePrimary(tiles, parentTile);
  const pBox = tileBox(parent);
  const pad = EXT_LINK_GAP + 6;
  const y0 = Math.max(0, pBox.y0 - pad);
  const y1 = Math.min(Math.min(MAP_SIZE, tiles.length) - 1, pBox.y1 + pad);
  const seen = new Set<Tile>();
  const matched: Tile[] = [];
  for (let y = y0; y <= y1; y++) {
    const row = tiles[y];
    if (!row) continue;
    const x0 = Math.max(0, pBox.x0 - pad);
    const x1 = Math.min(Math.min(MAP_SIZE, row.length) - 1, pBox.x1 + pad);
    for (let x = x0; x <= x1; x++) {
      const raw = row[x];
      if (!raw || raw.ownerCivId !== parent.ownerCivId || !isServiceExtension(raw.structure)) continue;
      const ext = resolvePrimary(tiles, raw);
      if (seen.has(ext)) continue;
      seen.add(ext);
      if (!isMultiTilePrimary(ext) || ext.ownerCivId !== parent.ownerCivId || !isServiceExtension(ext.structure)) continue;
      const extType = ext.structure;
      const def = SERVICE_EXTENSION_DEFS[extType];
      if (!def.parents.includes(parent.structure)) continue;
      const extBox = tileBox(ext);
      if (boxGap(extBox, pBox) > EXT_LINK_GAP) continue;
      const nearest = findNearestMatchingParentInTiles(tiles, extBox, def.parents, parent.ownerCivId!, false);
      if (nearest === parent) matched.push(ext);
    }
  }
  matched.sort((a, b) => a.y - b.y || a.x - b.x);
  const counts: Partial<Record<ServiceExtensionType, number>> = {};
  const capped: Tile[] = [];
  for (const ext of matched) {
    const extType = ext.structure as ServiceExtensionType;
    const def = SERVICE_EXTENSION_DEFS[extType];
    const c = counts[extType] ?? 0;
    if (c >= def.maxPerParent) continue;
    counts[extType] = c + 1;
    capped.push(ext);
  }
  return capped;
}
