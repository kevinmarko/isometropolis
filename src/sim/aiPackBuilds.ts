/**
 * Rival AI autonomous building for the 6 building packs (22 structures):
 *   1. Healthcare & Emergency: neighborhood_clinic, emergency_ops_center, police_hq, medical_research_center, fire_aviation_base
 *   2. Alpine & Winter: thermal_spa, ski_resort, hilltop_observatory
 *   3. Civic Media, Diplomacy & Expo: broadcast_tower, embassy, convention_center
 *   4. Countryside Agriculture & Age III Food: orchard, vineyard, fishery_cannery, vertical_farm
 *   5. Age III Late-Game & Coastal Defense: desalination_plant, tidal_surge_barrier, fusion_reactor
 *   6. Everyday Community & Culture: public_bathhouse, cinema, botanical_conservatory, aquatics_center
 *
 * Design guarantees (mirroring `stepAiLeisureBuild` in civAi.ts):
 *   - Computer rivals only (`civ.id !== ctx.chosenCivId`, `civ.isAlive`, `civ.autoBuild !== false`).
 *   - Zero draws from `ctx.rng()` (pure positional hashing breaks ties) so world RNG streams stay untouched.
 *   - Strict placement parity with player decrees (`engine.ts`): flat dry land for inland footprints,
 *     shoreline/water-intake adjacency for coastal structures, elevation 2 uplands for alpine ski resorts
 *     and hilltop observatories, and never overwrites existing structures, zones, deposits, shoals, ruins,
 *     historic tiles, waterfalls, natural setpieces, elevated decks, or foreign land.
 *   - Gentle staggered cadence, per-civ unfinished cap, safe resource reserves (preserving town charter savings),
 *     and site-miss cooldowns so unbuildable geography (e.g. inland civs checking coastal packs) costs ~0 CPU.
 */
import {
  MAP_SIZE,
  type Civilization,
  type Coord,
  type StructureType,
  type Tile,
  type WorldContext,
} from '../types.ts';
import { isCanalOrWaterEdge } from './canalsAndFlood.ts';
import { ROAD_LINK_MAX_REACH, connectSiteToRoadNetwork } from './citySystems.ts';
import { STRUCTURE_DEFS, getAiDefaultMultiTileDims, isMultiTilePrimary } from './constants.ts';
import { isElevatedDeckOverhead } from './elRailPlacement.ts';
import { isRoadPassable } from './maritime.ts';
import { findNaturalSetpieces, reefClimateOf } from './natureReserve.ts';
import { touchesIntakeWater } from './utilities/common.ts';

export type AiPackKind =
  | 'neighborhood_clinic'
  | 'medical_research_center'
  | 'emergency_ops_center'
  | 'fire_aviation_base'
  | 'police_hq'
  | 'ski_resort'
  | 'thermal_spa'
  | 'hilltop_observatory'
  | 'broadcast_tower'
  | 'embassy'
  | 'convention_center'
  | 'vineyard'
  | 'orchard'
  | 'fishery_cannery'
  | 'vertical_farm'
  | 'desalination_plant'
  | 'tidal_surge_barrier'
  | 'fusion_reactor'
  | 'cinema'
  | 'aquatics_center'
  | 'public_bathhouse'
  | 'botanical_conservatory';

export const AI_PACK_KINDS: readonly AiPackKind[] = [
  'neighborhood_clinic',
  'medical_research_center',
  'emergency_ops_center',
  'fire_aviation_base',
  'police_hq',
  'ski_resort',
  'thermal_spa',
  'hilltop_observatory',
  'broadcast_tower',
  'embassy',
  'convention_center',
  'vineyard',
  'orchard',
  'fishery_cannery',
  'vertical_farm',
  'desalination_plant',
  'tidal_surge_barrier',
  'fusion_reactor',
  'cinema',
  'aquatics_center',
  'public_bathhouse',
  'botanical_conservatory',
];

const AI_PACK_SET: ReadonlySet<StructureType> = new Set<StructureType>(AI_PACK_KINDS);

/** Affordable Age I–II civic & rural pieces use a lighter reserve so young rivals develop flavor early. */
const EARLY_PACK_KINDS: ReadonlySet<AiPackKind> = new Set<AiPackKind>([
  'neighborhood_clinic',
  'vineyard',
  'orchard',
  'fishery_cannery',
  'public_bathhouse',
]);

/** Emergency & coastal defense pieces may still be built even when a rival is at war. */
const WAR_ALLOWED_PACK_KINDS: ReadonlySet<AiPackKind> = new Set<AiPackKind>([
  'neighborhood_clinic',
  'emergency_ops_center',
  'police_hq',
  'fire_aviation_base',
  'tidal_surge_barrier',
]);

/** Structures that sit directly on the coastline/seawall edge without needing an inland road link. */
const NO_ROAD_LINK_PACK_KINDS: ReadonlySet<AiPackKind> = new Set<AiPackKind>(['tidal_surge_barrier']);

const CHRONICLE_FLAGSHIPS: Readonly<Partial<Record<AiPackKind, string>>> = {
  medical_research_center: 'broke ground on a Medical Research Center',
  fire_aviation_base: 'established a Fire Aviation Base',
  ski_resort: 'opened an alpine Ski Resort & Chalet',
  hilltop_observatory: 'built a Hilltop Observatory',
  embassy: 'established a diplomatic Embassy',
  convention_center: 'unveiled a Convention & Expo Center',
  desalination_plant: 'commissioned a coastal Desalination Plant',
  tidal_surge_barrier: 'constructed a Tidal Surge Barrier along its coast',
  fusion_reactor: 'ignited a clean-tech Fusion Reactor',
  botanical_conservatory: 'opened a Botanical Conservatory & Market Hall',
};

const PACK_BUCKETS: readonly (readonly AiPackKind[])[] = [
  ['neighborhood_clinic', 'emergency_ops_center', 'police_hq', 'medical_research_center', 'fire_aviation_base'],
  ['orchard', 'vineyard', 'fishery_cannery', 'vertical_farm'],
  ['public_bathhouse', 'cinema', 'botanical_conservatory', 'aquatics_center'],
  ['thermal_spa', 'ski_resort', 'hilltop_observatory'],
  ['broadcast_tower', 'embassy', 'convention_center'],
  ['desalination_plant', 'tidal_surge_barrier', 'fusion_reactor'],
];

export const AI_PACK_CFG = {
  /** Each rival civ evaluates pack builds once every this many ticks (staggered by civ id). */
  everyTicks: 12,
  civStagger: 5,
  turnOffset: 4,
  /** Maximum unfinished pack buildings a rival keeps under construction at once. */
  maxUnfinished: 2,
  /** Radius around each town anchor searched for candidate build sites. */
  searchRadius: 16,
  /** Ticks before retrying a kind whose site search failed (e.g. inland civ looking for coast). */
  missCooldownTicks: 60,
  /** Safe reserves kept in hand after paying for flagship Age II–III pack buildings (mirrors AI_LEISURE_CFG). */
  reserveGold: 300,
  reserveGoldPerPop: 1.0,
  reserveWood: 45,
  reserveStone: 45,
  /** Reserves for smaller Age I–II civic & rural pack pieces (never drains early town-founding stockpiles). */
  earlyReserveGold: 220,
  earlyReserveGoldPerPop: 0.8,
  earlyReserveWood: 40,
  earlyReserveStone: 40,
  /** Population gate per building (era gate is at least Age II, matching `stepAiLeisureBuild`). */
  minPop: {
    neighborhood_clinic: 42,
    medical_research_center: 120,
    emergency_ops_center: 65,
    fire_aviation_base: 125,
    police_hq: 85,
    ski_resort: 60,
    thermal_spa: 46,
    hilltop_observatory: 68,
    broadcast_tower: 55,
    embassy: 65,
    convention_center: 130,
    vineyard: 44,
    orchard: 42,
    fishery_cannery: 44,
    vertical_farm: 110,
    desalination_plant: 115,
    tidal_surge_barrier: 105,
    fusion_reactor: 155,
    cinema: 48,
    aquatics_center: 75,
    public_bathhouse: 44,
    botanical_conservatory: 70,
  } satisfies Record<AiPackKind, number>,
  /** Base hard caps per civ (some scale slightly with population via `packCapFor`). */
  caps: {
    neighborhood_clinic: 3,
    medical_research_center: 1,
    emergency_ops_center: 1,
    fire_aviation_base: 1,
    police_hq: 1,
    ski_resort: 1,
    thermal_spa: 1,
    hilltop_observatory: 1,
    broadcast_tower: 1,
    embassy: 1,
    convention_center: 1,
    vineyard: 2,
    orchard: 2,
    fishery_cannery: 2,
    vertical_farm: 2,
    desalination_plant: 1,
    tidal_surge_barrier: 4,
    fusion_reactor: 1,
    cinema: 2,
    aquatics_center: 1,
    public_bathhouse: 2,
    botanical_conservatory: 1,
  } satisfies Record<AiPackKind, number>,
} as const;

export interface AiPackOpts {
  /** Power is online (or not yet gated) for powered Age II–III flagships. */
  powerReady: boolean;
  /** Gold held back for a town charter (`aiTownSavingGoal`). */
  savingFor?: number;
  /** True when the civ's power grid is heavily loaded or under-powered. */
  powerTight?: boolean;
  /** True when the civ's water network is short. */
  waterShort?: boolean;
  /** True when food reserves are tight relative to consumption. */
  foodTight?: boolean;
  /** Callback to place the chosen structure (injected from `civAi.ts` `placeAiStructure` to avoid circular imports). */
  placeStructure: (ctx: WorldContext, civ: Civilization, site: Tile, kind: StructureType, opts?: { link?: boolean }) => void;
}

export interface AiPackBuild {
  kind: AiPackKind;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Per-civ cooldown map for failed site searches (GC-friendly WeakMap, zero save footprint). */
const PACK_SITE_MISSES = new WeakMap<Civilization, Map<AiPackKind, number>>();

function packSiteMisses(civ: Civilization): Map<AiPackKind, number> {
  let m = PACK_SITE_MISSES.get(civ);
  if (!m) {
    m = new Map();
    PACK_SITE_MISSES.set(civ, m);
  }
  return m;
}

/** Deterministic turn gate for rival pack building (staggered by civ id, never uses `ctx.rng`). */
export function aiPackTurn(ctx: Pick<WorldContext, 'totalTicks'>, civ: Pick<Civilization, 'id'>): boolean {
  return (ctx.totalTicks + civ.id * AI_PACK_CFG.civStagger + AI_PACK_CFG.turnOffset) % AI_PACK_CFG.everyTicks === 0;
}

/** Gold reserve a rival keeps in hand after paying for `kind`. */
export function aiPackReserveGold(civ: Pick<Civilization, 'population'>, kind: AiPackKind, savingFor = 0): number {
  const pop = Math.max(0, civ.population);
  const base = EARLY_PACK_KINDS.has(kind)
    ? AI_PACK_CFG.earlyReserveGold + AI_PACK_CFG.earlyReserveGoldPerPop * pop
    : AI_PACK_CFG.reserveGold + AI_PACK_CFG.reserveGoldPerPop * pop;
  return base + Math.max(0, savingFor);
}

/** Dynamic per-civ cap for `kind` (small civic/rural buildings scale gradually with population). */
export function aiPackCap(kind: AiPackKind, pop: number): number {
  const hardCap = AI_PACK_CFG.caps[kind];
  if (kind === 'neighborhood_clinic') return Math.min(hardCap, 1 + Math.floor(pop / 180));
  if (kind === 'vineyard' || kind === 'orchard' || kind === 'public_bathhouse') {
    return Math.min(hardCap, 1 + Math.floor(pop / 140));
  }
  if (kind === 'fishery_cannery' || kind === 'cinema' || kind === 'vertical_farm') {
    return Math.min(hardCap, 1 + Math.floor(pop / 220));
  }
  if (kind === 'tidal_surge_barrier') return Math.min(hardCap, 1 + Math.floor(pop / 110));
  return hardCap;
}

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

/** Pure deterministic hash for site tie-breaking (never calls `ctx.rng`). */
function packHash(x: number, y: number, salt: number): number {
  let h = (Math.imul(x + 37, 374761393) ^ Math.imul(y + 17, 668265263) ^ Math.imul(salt + 11, 2147483647)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function isWaterTerrain(t: Tile): boolean {
  return t.terrain === 'water' || t.terrain === 'deep_water';
}

function tileFreeForPack(ctx: WorldContext, civ: Civilization, c: Tile, allowUnclaimed: boolean): boolean {
  if (
    c.structure !== 'none' ||
    c.zone !== 'none' ||
    c.elevatedDeck ||
    c.historic ||
    c.hasWaterfall ||
    c.terrain === 'lava' ||
    c.resourceNode !== 'none'
  ) {
    return false;
  }
  if (c.ownerCivId !== civ.id && (!allowUnclaimed || c.ownerCivId !== null)) return false;
  return !isElevatedDeckOverhead(c, ctx.tiles);
}

function footprintFitsFlatDry(
  ctx: WorldContext,
  civ: Civilization,
  x: number,
  y: number,
  w: number,
  h: number,
  allowUnclaimed: boolean,
  minElev: 1 | 2 = 1
): boolean {
  if (!inBounds(x, y) || !inBounds(x + w - 1, y + h - 1)) return false;
  const e = ctx.tiles[y][x].elevation;
  if (e < minElev || e > 2) return false;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const c = ctx.tiles[y + dy][x + dx];
      if (c.elevation !== e || isWaterTerrain(c) || !tileFreeForPack(ctx, civ, c, allowUnclaimed)) {
        return false;
      }
    }
  }
  return true;
}

function hasRoadWithin(tiles: Tile[][], x: number, y: number, w: number, h: number, radius: number): boolean {
  const y0 = Math.max(0, y - radius);
  const y1 = Math.min(MAP_SIZE - 1, y + h - 1 + radius);
  const x0 = Math.max(0, x - radius);
  const x1 = Math.min(MAP_SIZE - 1, x + w - 1 + radius);
  for (let ty = y0; ty <= y1; ty++) {
    const row = tiles[ty];
    for (let tx = x0; tx <= x1; tx++) {
      const t = row[tx];
      if (isRoadPassable(t) || t.structure === 'town_hall' || t.structure === 'pedestrian_street') return true;
    }
  }
  return false;
}

function countNearbyStructure(
  tiles: Tile[][],
  civId: number,
  x: number,
  y: number,
  radius: number,
  pred: (t: Tile) => boolean
): number {
  let n = 0;
  const y0 = Math.max(0, y - radius);
  const y1 = Math.min(MAP_SIZE - 1, y + radius);
  const x0 = Math.max(0, x - radius);
  const x1 = Math.min(MAP_SIZE - 1, x + radius);
  for (let ty = y0; ty <= y1; ty++) {
    const row = tiles[ty];
    for (let tx = x0; tx <= x1; tx++) {
      const t = row[tx];
      if (t.ownerCivId === civId && pred(t)) n++;
    }
  }
  return n;
}

function hasFishShoalNearby(tiles: Tile[][], x: number, y: number, radius: number): boolean {
  const y0 = Math.max(0, y - radius);
  const y1 = Math.min(MAP_SIZE - 1, y + radius);
  const x0 = Math.max(0, x - radius);
  const x1 = Math.min(MAP_SIZE - 1, x + radius);
  for (let ty = y0; ty <= y1; ty++) {
    const row = tiles[ty];
    for (let tx = x0; tx <= x1; tx++) {
      const t = row[tx];
      if (t.resourceNode === 'fish' && t.resourceAmount > 0) return true;
    }
  }
  return false;
}

function touchesTidalWaterEdge(tiles: Tile[][], x: number, y: number): boolean {
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  for (const [dx, dy] of dirs) {
    const nx = x + dx;
    const ny = y + dy;
    if (!inBounds(nx, ny)) continue;
    const nt = tiles[ny][nx];
    if (isCanalOrWaterEdge(nt) || nt.structure === 'seawall' || nt.structure === 'tidal_surge_barrier') return true;
  }
  return false;
}

function isResidential(st: StructureType): boolean {
  return st === 'house' || st === 'townhouse' || st === 'villa' || st === 'apartment';
}

function isCommercialOrHospitality(st: StructureType): boolean {
  return (
    st === 'market' ||
    st === 'emporium' ||
    st === 'tavern' ||
    st === 'grand_hotel' ||
    st === 'office_tower' ||
    st === 'bank' ||
    st === 'department_store'
  );
}

function civAtWar(ctx: WorldContext, civ: Civilization): boolean {
  for (const other of ctx.civs) {
    if (other.id !== civ.id && other.isAlive && civ.relations[other.id] === 'war') return true;
  }
  return false;
}

function countAliveCivs(ctx: WorldContext): number {
  let n = 0;
  for (const c of ctx.civs) if (c.isAlive) n++;
  return n;
}

function canAffordPackKind(civ: Civilization, kind: AiPackKind, savingFor: number): boolean {
  const def = STRUCTURE_DEFS[kind];
  const isEarly = EARLY_PACK_KINDS.has(kind);
  const woodRes = isEarly ? AI_PACK_CFG.earlyReserveWood : AI_PACK_CFG.reserveWood;
  const stoneRes = isEarly ? AI_PACK_CFG.earlyReserveStone : AI_PACK_CFG.reserveStone;
  const goldRes = aiPackReserveGold(civ, kind, savingFor);
  return (
    civ.wood >= def.woodCost + woodRes &&
    civ.stone >= def.stoneCost + stoneRes &&
    civ.gold >= def.goldCost + goldRes
  );
}

/** Find the best legal site for `kind` around `anchors`, with zero `ctx.rng()` calls. */
function findPackSite(
  ctx: WorldContext,
  civ: Civilization,
  kind: AiPackKind,
  anchors: readonly Coord[],
  existingSameKind: readonly Coord[],
  setpieceKeys: ReadonlySet<number>
): Tile | null {
  const dims = getAiDefaultMultiTileDims(kind) ?? { w: 1, h: 1 };
  const w = dims.w;
  const h = dims.h;
  const tiles = ctx.tiles;
  const r = AI_PACK_CFG.searchRadius;
  const requireUpland = kind === 'ski_resort' || kind === 'hilltop_observatory';
  const allowUnclaimed =
    kind === 'ski_resort' ||
    kind === 'thermal_spa' ||
    kind === 'hilltop_observatory' ||
    kind === 'vineyard' ||
    kind === 'orchard' ||
    kind === 'fishery_cannery' ||
    kind === 'tidal_surge_barrier' ||
    kind === 'desalination_plant';
  const minSpacing =
    kind === 'tidal_surge_barrier'
      ? 5
      : kind === 'neighborhood_clinic'
        ? 8
        : kind === 'vineyard' || kind === 'orchard'
          ? 3
          : 6;

  // Deduplicate candidate origins across overlapping town anchor boxes.
  const seen = new Set<number>();
  let bestTile: Tile | null = null;
  let bestScore = -Infinity;
  const salt = civ.id * 97 + kind.length * 13 + ctx.totalTicks;

  for (const anchor of anchors) {
    const y0 = Math.max(1, anchor.y - r);
    const y1 = Math.min(MAP_SIZE - h - 1, anchor.y + r);
    const x0 = Math.max(1, anchor.x - r);
    const x1 = Math.min(MAP_SIZE - w - 1, anchor.x + r);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const key = y * MAP_SIZE + x;
        if (seen.has(key)) continue;
        seen.add(key);

        if (!footprintFitsFlatDry(ctx, civ, x, y, w, h, allowUnclaimed, requireUpland ? 2 : 1)) continue;

        // Protect natural setpieces across the whole footprint.
        let hitsSetpiece = false;
        for (let dy = 0; dy < h && !hitsSetpiece; dy++) {
          for (let dx = 0; dx < w && !hitsSetpiece; dx++) {
            if (setpieceKeys.has((y + dy) * MAP_SIZE + (x + dx))) hitsSetpiece = true;
          }
        }
        if (hitsSetpiece) continue;

        // Coastal placement rules (exact mirror of engine.ts canPlaceDecreeAt / canPlaceMultiTileAt).
        if (kind === 'fishery_cannery' && !touchesIntakeWater(tiles, x, y, 1, 1)) continue;
        if (kind === 'desalination_plant' && !touchesIntakeWater(tiles, x, y, w, h)) continue;
        if (kind === 'tidal_surge_barrier' && !touchesTidalWaterEdge(tiles, x, y)) continue;

        // Keep multiple copies spread out so they cover different neighborhoods or coastline stretches.
        let tooClose = false;
        for (const ex of existingSameKind) {
          if (Math.hypot(ex.x - x, ex.y - y) < minSpacing) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        const t = tiles[y][x];
        const distAnchor = Math.hypot(x - anchor.x, y - anchor.y);
        const nearRoad = hasRoadWithin(tiles, x, y, w, h, 3);
        let score = (nearRoad ? 12 : 0) - distAnchor * 0.65;

        if (t.ownerCivId === civ.id) score += 6;

        const poll = t.pollution ?? 0;

        // Pack-specific site scoring so each building lands where it looks and performs best.
        if (kind === 'ski_resort') {
          score += 24; // already guaranteed elevation === 2
          const gondolas = countNearbyStructure(tiles, civ.id, x, y, 6, (nt) => nt.structure === 'gondola_station');
          score += gondolas * 18;
          if (t.terrain === 'forest') score += 4;
        } else if (kind === 'thermal_spa') {
          score += t.elevation === 2 ? 22 : 0;
          if (ctx.climate === 'nordic' || ctx.climate === 'temperate') score += 4;
        } else if (kind === 'hilltop_observatory') {
          score += 24;
          score -= Math.min(20, poll * 0.5);
        } else if (kind === 'broadcast_tower') {
          score += t.elevation === 2 ? 14 : 0;
          score -= Math.abs(distAnchor - 5) * 0.4;
        } else if (kind === 'vineyard') {
          if (poll >= 25) continue;
          score += t.elevation === 2 ? 14 : 0;
          score += Math.min(12, (t.fertility ?? 50) * 0.16);
          score -= poll * 0.5;
        } else if (kind === 'orchard') {
          if (poll >= 25) continue;
          score += Math.min(14, (t.fertility ?? 50) * 0.18);
          if (distAnchor >= 5 && distAnchor <= 12) score += 6;
          score -= poll * 0.5;
        } else if (kind === 'fishery_cannery') {
          if (hasFishShoalNearby(tiles, x, y, 8)) score += 26;
          else score += 4;
        } else if (kind === 'tidal_surge_barrier') {
          // Prioritize low-lying elevation 1 shoreline tiles near civic/residential coastal buildings.
          score += t.elevation === 1 ? 18 : 2;
          const coastBuildings = countNearbyStructure(tiles, civ.id, x, y, 7, (nt) => nt.structure !== 'none' && nt.structure !== 'road');
          score += Math.min(18, coastBuildings * 2);
        } else if (kind === 'desalination_plant') {
          score += t.elevation === 1 ? 10 : 4;
          score -= poll * 0.2;
        } else if (kind === 'fusion_reactor') {
          // Prefer outskirts of the city with a clean 3x3 pad.
          if (distAnchor >= 6 && distAnchor <= 14) score += 10;
          const homes = countNearbyStructure(tiles, civ.id, x, y, 3, (nt) => isResidential(nt.structure));
          score -= homes * 3;
        } else if (kind === 'neighborhood_clinic' || kind === 'public_bathhouse' || kind === 'aquatics_center') {
          const homes = countNearbyStructure(tiles, civ.id, x, y, 5, (nt) => isResidential(nt.structure));
          score += Math.min(20, homes * 4);
        } else if (kind === 'cinema' || kind === 'convention_center') {
          const biz = countNearbyStructure(tiles, civ.id, x, y, 6, (nt) => isCommercialOrHospitality(nt.structure));
          score += Math.min(22, biz * 4);
        } else if (kind === 'embassy' || kind === 'emergency_ops_center' || kind === 'police_hq') {
          const civic = countNearbyStructure(
            tiles,
            civ.id,
            x,
            y,
            6,
            (nt) => nt.structure === 'town_hall' || nt.structure === 'police_station' || isCommercialOrHospitality(nt.structure)
          );
          score += Math.min(20, civic * 4);
        } else if (kind === 'medical_research_center') {
          const hubs = countNearbyStructure(
            tiles,
            civ.id,
            x,
            y,
            7,
            (nt) => nt.structure === 'hospital' || nt.structure === 'university' || isResidential(nt.structure)
          );
          score += Math.min(22, hubs * 3.5);
        } else if (kind === 'vertical_farm') {
          const homes = countNearbyStructure(tiles, civ.id, x, y, 5, (nt) => isResidential(nt.structure));
          score += Math.min(18, homes * 3);
        } else if (kind === 'botanical_conservatory') {
          const green = countNearbyStructure(
            tiles,
            civ.id,
            x,
            y,
            6,
            (nt) => nt.structure === 'park' || nt.structure === 'market' || isResidential(nt.structure)
          );
          score += Math.min(18, green * 3);
        } else if (kind === 'fire_aviation_base') {
          if (distAnchor >= 5 && distAnchor <= 13) score += 10;
        }

        // Tiny deterministic hash tie-breaker (zero ctx.rng calls).
        score += (packHash(x, y, salt) & 0xff) * 0.001;
        if (score > bestScore) {
          bestScore = score;
          bestTile = t;
        }
      }
    }
  }

  return bestTile;
}

/** Place the pack structure and link it to the civ's road network without paving over natural wonders. */
function placePackStructure(
  ctx: WorldContext,
  civ: Civilization,
  site: Tile,
  kind: AiPackKind,
  placeStructure: AiPackOpts['placeStructure']
): void {
  placeStructure(ctx, civ, site, kind, { link: false });
  if (NO_ROAD_LINK_PACK_KINDS.has(kind)) return;

  const r = Math.max(AI_PACK_CFG.searchRadius + 2, ROAD_LINK_MAX_REACH);
  const guarded: Tile[] = [];
  const guard = (t: Tile | undefined): void => {
    if (t && t.structure === 'none' && !guarded.includes(t)) guarded.push(t);
  };
  for (let y = Math.max(0, site.y - r); y <= Math.min(MAP_SIZE - 1, site.y + r); y++) {
    for (let x = Math.max(0, site.x - r); x <= Math.min(MAP_SIZE - 1, site.x + r); x++) {
      if (ctx.tiles[y][x].hasWaterfall) guard(ctx.tiles[y][x]);
    }
  }
  const climate = reefClimateOf(ctx.climate, ctx.mapPreset);
  for (const sp of findNaturalSetpieces(ctx.tiles, site.x - r, site.y - r, site.x + r, site.y + r, climate)) {
    guard(ctx.tiles[sp.y]?.[sp.x]);
  }
  for (const t of guarded) t.structure = 'ruins';
  try {
    connectSiteToRoadNetwork(ctx, civ, site);
  } finally {
    for (const t of guarded) t.structure = 'none';
  }
}

/**
 * One computer rival's autonomous turn for the 6 new building packs (22 structures).
 * Runs at most one placement per staggered turn, strictly obeying reserves, era/pop gates,
 * site rules, and deterministic tie-breaking. Returns what was built, or null.
 */
export function stepAiPackBuild(
  ctx: WorldContext,
  civ: Civilization,
  civStructTiles: readonly Tile[],
  opts: AiPackOpts
): AiPackBuild | null {
  if (civ.id === ctx.chosenCivId || !civ.isAlive || civ.autoBuild === false || civ.era < 2 || civ.population < 42) {
    return null;
  }
  if (!aiPackTurn(ctx, civ)) return null;
  const anchors: readonly Coord[] = civ.cities.length > 0 ? civ.cities : civ.capital ? [civ.capital] : [];
  if (anchors.length === 0) return null;

  const savingFor = opts.savingFor ?? 0;
  // Fast exit when too poor even for the cheapest pack piece + early reserve.
  if (civ.gold < AI_PACK_CFG.earlyReserveGold + STRUCTURE_DEFS.neighborhood_clinic.goldCost + Math.max(0, savingFor)) {
    return null;
  }

  const have = new Map<AiPackKind, number>();
  const coordsByKind = new Map<AiPackKind, Coord[]>();
  let unfinishedPack = 0;
  let policeStations = 0;
  let hospitals = 0;
  let hasCoastalInfra = false;

  for (let i = 0; i < civStructTiles.length; i++) {
    const t = civStructTiles[i];
    if (t.ownerCivId !== civ.id || !isMultiTilePrimary(t)) continue;
    const st = t.structure;
    if (st === 'police_station') policeStations++;
    else if (st === 'hospital') hospitals++;
    else if (
      st === 'dock' ||
      st === 'ferry_terminal' ||
      st === 'ferry_transit_hub' ||
      st === 'cruise_terminal' ||
      st === 'seawall' ||
      st === 'quay' ||
      st === 'fishery_cannery'
    ) {
      hasCoastalInfra = true;
    }
    if (!AI_PACK_SET.has(st)) continue;
    const pk = st as AiPackKind;
    have.set(pk, (have.get(pk) ?? 0) + 1);
    const list = coordsByKind.get(pk);
    if (list) list.push({ x: t.x, y: t.y });
    else coordsByKind.set(pk, [{ x: t.x, y: t.y }]);
    if (t.buildProgress < 100) unfinishedPack++;
  }

  if (unfinishedPack >= AI_PACK_CFG.maxUnfinished) return null;

  const atWar = civAtWar(ctx, civ);
  const aliveCivs = countAliveCivs(ctx);
  const seaLevelCm = ctx.seaLevelCm ?? 0;

  // Build candidate priority order: urgent civic/utility needs first, then deterministic 6-pack rotation.
  const candidates: AiPackKind[] = [];
  const pushUnique = (k: AiPackKind): void => {
    if (!candidates.includes(k)) candidates.push(k);
  };

  if (hospitals === 0 && (have.get('neighborhood_clinic') ?? 0) === 0) pushUnique('neighborhood_clinic');
  if (opts.waterShort) pushUnique('desalination_plant');
  if (opts.powerTight) pushUnique('fusion_reactor');
  if (seaLevelCm >= 12) pushUnique('tidal_surge_barrier');
  if (opts.foodTight) {
    pushUnique('vertical_farm');
    pushUnique('fishery_cannery');
    pushUnique('orchard');
  }

  const bucketOffset = (Math.floor(ctx.totalTicks / AI_PACK_CFG.everyTicks) + civ.id) % PACK_BUCKETS.length;
  for (let b = 0; b < PACK_BUCKETS.length; b++) {
    const bucket = PACK_BUCKETS[(bucketOffset + b) % PACK_BUCKETS.length];
    for (let j = 0; j < bucket.length; j++) {
      pushUnique(bucket[j]);
    }
  }

  const misses = packSiteMisses(civ);
  let setpieceKeys: Set<number> | null = null;
  const getSetpieceKeys = (): Set<number> => {
    if (setpieceKeys) return setpieceKeys;
    setpieceKeys = new Set<number>();
    const climate = reefClimateOf(ctx.climate, ctx.mapPreset);
    const r = AI_PACK_CFG.searchRadius;
    for (const a of anchors) {
      for (const sp of findNaturalSetpieces(ctx.tiles, a.x - r, a.y - r, a.x + r, a.y + r, climate)) {
        setpieceKeys.add(sp.y * MAP_SIZE + sp.x);
      }
    }
    return setpieceKeys;
  };

  for (const kind of candidates) {
    if (atWar && !WAR_ALLOWED_PACK_KINDS.has(kind)) continue;
    const def = STRUCTURE_DEFS[kind];
    if (civ.era < def.minEra || civ.population < AI_PACK_CFG.minPop[kind]) continue;
    if ((have.get(kind) ?? 0) >= aiPackCap(kind, civ.population)) continue;
    if (!opts.powerReady && def.minEra >= 2 && kind !== 'fusion_reactor' && kind !== 'tidal_surge_barrier') continue;
    if (!canAffordPackKind(civ, kind, savingFor)) continue;

    // Contextual gating so rivals build specialized buildings where they make sense.
    if (kind === 'police_hq' && policeStations < 1 && civ.population < 95) continue;
    if (kind === 'embassy' && aliveCivs < 2) continue;
    if (kind === 'desalination_plant' && !opts.waterShort && civ.population < 130) continue;
    if (kind === 'tidal_surge_barrier' && seaLevelCm < 8 && !hasCoastalInfra && civ.population < 120) continue;
    if (kind === 'fusion_reactor' && !opts.powerTight && civ.population < 170) continue;

    const retryAt = misses.get(kind);
    if (retryAt !== undefined && ctx.totalTicks < retryAt) continue;

    const site = findPackSite(ctx, civ, kind, anchors, coordsByKind.get(kind) ?? [], getSetpieceKeys());
    if (!site) {
      misses.set(kind, ctx.totalTicks + AI_PACK_CFG.missCooldownTicks);
      continue;
    }

    civ.wood -= def.woodCost;
    civ.stone -= def.stoneCost;
    civ.gold -= def.goldCost;
    placePackStructure(ctx, civ, site, kind, opts.placeStructure);

    const headlineAction = CHRONICLE_FLAGSHIPS[kind];
    if (headlineAction && (have.get(kind) ?? 0) === 0) {
      ctx.addChronicle(`${civ.name} ${headlineAction}.`, 'info', { x: site.x, y: site.y });
    }

    const dims = getAiDefaultMultiTileDims(kind) ?? { w: 1, h: 1 };
    return { kind, x: site.x, y: site.y, w: dims.w, h: dims.h };
  }

  return null;
}
