/**
 * Modular Seaports & Container Terminals (`src/sim/seaport.ts`, mirroring `src/sim/aviation.ts`).
 *
 * A modular seaport complex anchors on one or more `cargo_quay` (2×1) wharves and links nearby
 * pieces within `SEAPORT_LINK_GAP = 2` tiles (touching or separated by a single road/rail tile):
 *   - `gantry_crane` (1×1): ship-to-shore container crane
 *   - `rail_transfer_yard` (2×2): intermodal freight-rail-to-ship transfer yard
 *   - `container_yard` (2×1): ISO container stack storage
 *   - `cruise_pier` (2×1): waterfront passenger cruise berth
 *
 * Tiers (0 none, 1 Cargo Wharf, 2 Container Terminal, 3 Intermodal Megaport):
 *   1: >= 1 operating `cargo_quay` touching navigable water + road/rail
 *   2: Tier 1 + >= 1 `gantry_crane` + (>= 1 `container_yard` or `rail_transfer_yard`)
 *   3: >= 2 `cargo_quay`, >= 2 `gantry_crane`, >= 1 `rail_transfer_yard`, >= 1 `container_yard`
 */
import type { CivSeaportSummary, Civilization, StructureType, Tile } from '../types.ts';
import { getMultiTileSize, isMultiTilePrimary } from './constants.ts';
import { isNavigableWater } from './maritime.ts';

export type SeaportTier = 0 | 1 | 2 | 3;

export const SEAPORT_PIECES = [
  'cargo_quay',
  'gantry_crane',
  'rail_transfer_yard',
  'container_yard',
  'cruise_pier',
] as const;
export type SeaportPieceType = (typeof SEAPORT_PIECES)[number];

const PIECE_SET: ReadonlySet<StructureType> = new Set<StructureType>(SEAPORT_PIECES);

export function isSeaportPiece(st: StructureType): st is SeaportPieceType {
  return PIECE_SET.has(st);
}

export function isSeaportStructure(st: StructureType): boolean {
  return PIECE_SET.has(st) || st === 'cargo_seaport' || st === 'cruise_terminal';
}

export function seaportPieceOverlap(st: StructureType, existing: StructureType): boolean {
  return st !== existing && isSeaportStructure(st) && isSeaportStructure(existing);
}

export const SEAPORT_OVERLAP_REASON = 'Overlaps another seaport piece';
export const SEAPORT_LINK_GAP = 2;

export const SEAPORT_TIER_LABELS: Record<SeaportTier, string> = {
  0: 'No seaport',
  1: 'Cargo Wharf',
  2: 'Container Terminal',
  3: 'Intermodal Megaport',
};

export const SEAPORT_STACK_FACTORS: readonly number[] = [1, 0.7, 0.45, 0.3];
export const SEAPORT_STACK_TAIL = 0.2;
export const CRUISE_PIER_TOURISM_WEIGHT = 48;

export interface SeaportComplex {
  kind: 'modular' | 'cargo_seaport' | 'cruise_pier';
  civId: number;
  anchorX: number;
  anchorY: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  tier: SeaportTier;
  quayOk: boolean;
  powered: boolean;
  waterConnected: boolean;
  roadOrRailConnected: boolean;
  cargoQuays: number;
  gantryCranes: number;
  railTransferYards: number;
  containerYards: number;
  cruisePiers: number;
  exportCapacity: number;
  cruiseArrivalWeight: number;
  pieces: Tile[];
  linked: Tile[];
}

interface Lot {
  t: Tile;
  st: StructureType;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const ROAD_OR_RAIL_LINK: ReadonlySet<StructureType> = new Set<StructureType>([
  'road',
  'bridge',
  'drawbridge',
  'roundabout',
  'toll_booth',
  'highway_ramp',
  'highway_interchange',
  'rail_track',
  'rail_bridge',
  'train_station',
  'freight_depot',
]);

export function isSeaportPieceOperating(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.buildProgress < 80) return false;
  if (t.powered !== true || t.missingUtility === 'power') return false;
  if (t.blockaded) return false;
  if (t.maxHp > 0 && t.hp < t.maxHp * 0.45) return false;
  if ((t.onFire ?? 0) > 0) return false;
  if ((t.plagueTimer ?? 0) > 0) return false;
  return true;
}

function toLot(t: Tile): Lot {
  const ox = t.multiTileOrigin ? t.multiTileOrigin.x : t.x;
  const oy = t.multiTileOrigin ? t.multiTileOrigin.y : t.y;
  const sz = getMultiTileSize(t);
  return { t, st: t.structure, x0: ox, y0: oy, x1: ox + sz.w - 1, y1: oy + sz.h - 1 };
}

function boxGap(a: Lot, b: Lot): number {
  const gx = Math.max(0, Math.max(a.x0 - b.x1, b.x0 - a.x1));
  const gy = Math.max(0, Math.max(a.y0 - b.y1, b.y0 - a.y1));
  return Math.max(gx, gy);
}

function lotTouchesWater(tiles: Tile[][], l: Lot): boolean {
  for (let x = l.x0; x <= l.x1; x++) {
    if (isNavigableWater(tiles[l.y0 - 1]?.[x]) || isNavigableWater(tiles[l.y1 + 1]?.[x])) return true;
  }
  for (let y = l.y0; y <= l.y1; y++) {
    if (isNavigableWater(tiles[y]?.[l.x0 - 1]) || isNavigableWater(tiles[y]?.[l.x1 + 1])) return true;
  }
  return false;
}

function lotTouchesRoadOrRail(tiles: Tile[][], l: Lot): boolean {
  for (let y = l.y0; y <= l.y1; y++) {
    for (let x = l.x0; x <= l.x1; x++) {
      if (tiles[y]?.[x]?.roadConnected) return true;
    }
  }
  for (let x = l.x0; x <= l.x1; x++) {
    const n = tiles[l.y0 - 1]?.[x];
    const s = tiles[l.y1 + 1]?.[x];
    if ((n && ROAD_OR_RAIL_LINK.has(n.structure)) || (s && ROAD_OR_RAIL_LINK.has(s.structure))) return true;
  }
  for (let y = l.y0; y <= l.y1; y++) {
    const w = tiles[y]?.[l.x0 - 1];
    const e = tiles[y]?.[l.x1 + 1];
    if ((w && ROAD_OR_RAIL_LINK.has(w.structure)) || (e && ROAD_OR_RAIL_LINK.has(e.structure))) return true;
  }
  return false;
}

export function modularSeaportTier(c: {
  quayOk: boolean;
  powered: boolean;
  waterConnected: boolean;
  roadOrRailConnected: boolean;
  cargoQuays: number;
  gantryCranes: number;
  railTransferYards: number;
  containerYards: number;
}): SeaportTier {
  if (!c.quayOk || !c.powered || !c.waterConnected || !c.roadOrRailConnected || c.cargoQuays < 1) return 0;
  if (c.cargoQuays >= 2 && c.gantryCranes >= 2 && c.railTransferYards >= 1 && c.containerYards >= 1) return 3;
  if (c.gantryCranes >= 1 && (c.containerYards >= 1 || c.railTransferYards >= 1)) return 2;
  return 1;
}

export function collectSeaportComplexes(
  tiles: Tile[][],
  civId: number,
  candidates?: readonly Tile[]
): SeaportComplex[] {
  const lots: Lot[] = [];
  const consider = (t: Tile | undefined): void => {
    if (!t || t.ownerCivId !== civId || !isSeaportStructure(t.structure) || !isMultiTilePrimary(t)) return;
    lots.push(toLot(t));
  };
  if (candidates) {
    for (let i = 0; i < candidates.length; i++) consider(candidates[i]);
  } else {
    for (let y = 0; y < tiles.length; y++) {
      const row = tiles[y];
      for (let x = 0; x < row.length; x++) consider(row[x]);
    }
  }
  lots.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  const out: SeaportComplex[] = [];
  const claimed = new Set<Lot>();

  for (const l of lots) {
    if (l.st !== 'cargo_seaport') continue;
    const ok = isSeaportPieceOperating(l.t) && lotTouchesWater(tiles, l);
    out.push({
      kind: 'cargo_seaport',
      civId,
      anchorX: l.x0,
      anchorY: l.y0,
      x0: l.x0,
      y0: l.y0,
      x1: l.x1,
      y1: l.y1,
      tier: ok ? 2 : 0,
      quayOk: ok,
      powered: l.t.powered === true,
      waterConnected: lotTouchesWater(tiles, l),
      roadOrRailConnected: true,
      cargoQuays: ok ? 1 : 0,
      gantryCranes: ok ? 2 : 0,
      railTransferYards: 0,
      containerYards: ok ? 1 : 0,
      cruisePiers: 0,
      exportCapacity: ok ? 32 : 0,
      cruiseArrivalWeight: 0,
      pieces: ok ? [l.t] : [],
      linked: [l.t],
    });
  }

  for (const anchor of lots) {
    if (anchor.st !== 'cargo_quay' || claimed.has(anchor)) continue;
    const members: Lot[] = [anchor];
    claimed.add(anchor);
    for (let head = 0; head < members.length; head++) {
      const cur = members[head];
      for (const other of lots) {
        if (claimed.has(other) || !isSeaportPiece(other.st)) continue;
        if (boxGap(cur, other) <= SEAPORT_LINK_GAP) {
          claimed.add(other);
          members.push(other);
        }
      }
    }

    let cargoQuays = 0;
    let gantryCranes = 0;
    let railTransferYards = 0;
    let containerYards = 0;
    let cruisePiers = 0;
    let waterConnected = false;
    let roadOrRailConnected = false;
    const pieces: Tile[] = [];

    for (const m of members) {
      if (!roadOrRailConnected && (lotTouchesRoadOrRail(tiles, m) || m.st === 'rail_transfer_yard')) {
        roadOrRailConnected = true;
      }
      if (!isSeaportPieceOperating(m.t)) continue;
      pieces.push(m.t);
      if (m.st === 'cargo_quay') {
        cargoQuays++;
        if (lotTouchesWater(tiles, m)) waterConnected = true;
      } else if (m.st === 'gantry_crane') {
        gantryCranes++;
      } else if (m.st === 'rail_transfer_yard') {
        railTransferYards++;
      } else if (m.st === 'container_yard') {
        containerYards++;
      } else if (m.st === 'cruise_pier') {
        if (lotTouchesWater(tiles, m)) {
          cruisePiers++;
          waterConnected = true;
        }
      }
    }

    const quayOk = cargoQuays >= 1;
    const powered = pieces.length > 0;
    const tier = modularSeaportTier({
      quayOk,
      powered,
      waterConnected,
      roadOrRailConnected,
      cargoQuays,
      gantryCranes,
      railTransferYards,
      containerYards,
    });
    const exportCapacity =
      tier === 0
        ? 0
        : cargoQuays * 20 + gantryCranes * 10 + railTransferYards * 16 + containerYards * 10 + tier * 6;
    const cruiseArrivalWeight = Math.min(2, cruisePiers) * CRUISE_PIER_TOURISM_WEIGHT;

    out.push({
      kind: 'modular',
      civId,
      anchorX: anchor.x0,
      anchorY: anchor.y0,
      x0: anchor.x0,
      y0: anchor.y0,
      x1: anchor.x1,
      y1: anchor.y1,
      tier,
      quayOk,
      powered,
      waterConnected,
      roadOrRailConnected,
      cargoQuays,
      gantryCranes,
      railTransferYards,
      containerYards,
      cruisePiers,
      exportCapacity,
      cruiseArrivalWeight,
      pieces,
      linked: members.map((m) => m.t),
    });
  }

  // Standalone operating cruise_pier not attached to any cargo_quay
  for (const pier of lots) {
    if (pier.st !== 'cruise_pier' || claimed.has(pier)) continue;
    const ok = isSeaportPieceOperating(pier.t) && lotTouchesWater(tiles, pier);
    if (!ok) continue;
    out.push({
      kind: 'cruise_pier',
      civId,
      anchorX: pier.x0,
      anchorY: pier.y0,
      x0: pier.x0,
      y0: pier.y0,
      x1: pier.x1,
      y1: pier.y1,
      tier: 1,
      quayOk: false,
      powered: pier.t.powered === true,
      waterConnected: true,
      roadOrRailConnected: lotTouchesRoadOrRail(tiles, pier),
      cargoQuays: 0,
      gantryCranes: 0,
      railTransferYards: 0,
      containerYards: 0,
      cruisePiers: 1,
      exportCapacity: 0,
      cruiseArrivalWeight: CRUISE_PIER_TOURISM_WEIGHT,
      pieces: [pier.t],
      linked: [pier.t],
    });
  }

  return out;
}

export function refreshCivSeaport(
  civ: Civilization,
  tiles: Tile[][],
  candidates?: readonly Tile[]
): CivSeaportSummary {
  const complexes = collectSeaportComplexes(tiles, civ.id, candidates);
  let tier: SeaportTier = 0;
  let complexCount = 0;
  let cargoQuays = 0;
  let gantryCranes = 0;
  let railTransferYards = 0;
  let containerYards = 0;
  let cruisePiers = 0;
  let exportCapacityBonus = 0;
  let cruiseArrivalWeight = 0;

  const cargoModulars = complexes.filter((c) => c.kind !== 'cargo_seaport' && c.exportCapacity > 0);
  cargoModulars.sort((a, b) => b.exportCapacity - a.exportCapacity);
  for (let i = 0; i < cargoModulars.length; i++) {
    const c = cargoModulars[i];
    const sf = i < SEAPORT_STACK_FACTORS.length ? SEAPORT_STACK_FACTORS[i] : SEAPORT_STACK_TAIL;
    exportCapacityBonus += Math.round(c.exportCapacity * sf);
  }
  const cruiseModulars = complexes.filter((c) => c.kind !== 'cargo_seaport' && c.cruiseArrivalWeight > 0);
  cruiseModulars.sort((a, b) => b.cruiseArrivalWeight - a.cruiseArrivalWeight);
  for (let i = 0; i < cruiseModulars.length; i++) {
    const c = cruiseModulars[i];
    const sf = i < SEAPORT_STACK_FACTORS.length ? SEAPORT_STACK_FACTORS[i] : SEAPORT_STACK_TAIL;
    cruiseArrivalWeight += Math.round(c.cruiseArrivalWeight * sf);
  }

  for (const c of complexes) {
    if (c.tier > tier) tier = c.tier;
    if (c.tier > 0) complexCount++;
    cargoQuays += c.cargoQuays;
    gantryCranes += c.gantryCranes;
    railTransferYards += c.railTransferYards;
    containerYards += c.containerYards;
    cruisePiers += c.cruisePiers;
  }

  const summary: CivSeaportSummary = {
    tier,
    complexCount,
    cargoQuays,
    gantryCranes,
    railTransferYards,
    containerYards,
    cruisePiers,
    exportCapacityBonus,
    cruiseArrivalWeight,
  };
  civ.seaport = summary;
  return summary;
}

export function findSeaportComplexAt(
  tiles: Tile[][],
  tile: Tile
): SeaportComplex | null {
  if (tile.ownerCivId === null || !isSeaportStructure(tile.structure)) return null;
  const complexes = collectSeaportComplexes(tiles, tile.ownerCivId);
  const px = tile.multiTileOrigin?.x ?? tile.x;
  const py = tile.multiTileOrigin?.y ?? tile.y;
  for (const c of complexes) {
    for (const m of c.linked) {
      if (m.x === px && m.y === py) return c;
    }
  }
  return null;
}
