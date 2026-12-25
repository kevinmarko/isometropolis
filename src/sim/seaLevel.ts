/**
 * Rising Sea Levels, Active Carbon Sequestration & Coastal Flood Defense simulation.
 *
 * Tracks global sea level rise (`ctx.seaLevelCm`, 0..150 cm) driven by fossil carbon emitters
 * vs. active biological/engineered sequestration sinks (separated cleanly from zero-carbon
 * power generators like wind/solar/nuclear, which produce 0 emissions without draining oceans
 * backward). Tracks per-civ emissions (`byCiv`), applies Climate Accord efficiency bonuses,
 * and exposes compound Hurricane Storm Surge multipliers when sea levels are elevated.
 */
import type {
  CivEmissionsSummary,
  Coord,
  SeaLevelReport,
  SeaLevelStage,
  StructureType,
  Tile,
  WorldContext,
} from '../types.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { MAX_UPGRADE_LEVEL, STRUCTURE_DEFS, getMultiTileSize, isMultiTilePrimary, lotAreaRatio } from './constants.ts';
import { evaluateFloodBarrierShield } from './canalsAndFlood.ts';
import { hpVisualCrossed } from './war/damageBucket.ts';

export const SEA_LEVEL_MAX_CM = 150;
export const SEA_LEVEL_ADVISORY_CM = 30;
export const SEA_LEVEL_KING_TIDE_CM = 60;
export const SEA_LEVEL_SURGE_CM = 100;

// The sea is a long game: an unmanaged world meets king tides after decades of pace years, not minutes. Measured on
// starter worlds with rivals (96-tick years), when every realm industrialises: king tides (60 cm) around year 22,
// damage (100 cm) around year 35. A player who stays clean puts both off by more than ten years.
/** Centimetres per tick for each point of a realm's net carbon, up to the two limits below (tops out near net 14). */
export const SEA_CM_PER_NET_CARBON = 0.0025;
/** Fastest the sea rises, however dirty the world is. */
export const SEA_RISE_MAX_CM_PER_TICK = 0.036;
/** Fastest clean sinks draw it back down. */
export const SEA_FALL_MAX_CM_PER_TICK = 0.025;
/** The sea the storm-surge scenario starts with. */
export const STORM_SURGE_SCENARIO_SEA_CM = 65;
/** Net carbon this close to zero leaves the sea where it is. */
const SEA_CARBON_DEADZONE = 0.1;
/** Decimals kept on the stored level: two would round the small per-tick steps away. */
const SEA_LEVEL_DECIMALS = 6;
/** Saves written since the sea was slowed carry this; older ones are pulled back once when loaded. */
export const CLIMATE_PACE_VERSION = 2;
export const SEA_LEVEL_OLD_SAVE_CAP_CM = SEA_LEVEL_ADVISORY_CM;

/** How far one realm's net carbon pushes the sea in one tick (negative = falling). */
export function seaLevelDeltaPerTick(net: number): number {
  if (!(Math.abs(net) > SEA_CARBON_DEADZONE)) return 0;
  return clamp(net * SEA_CM_PER_NET_CARBON, -SEA_FALL_MAX_CM_PER_TICK, SEA_RISE_MAX_CM_PER_TICK);
}

/**
 * How far the sea moves in one tick: the average of each realm's own push. A realm's push tops out by itself, so
 * what the player burns or cuts still counts however dirty the rivals are. With one realm it is that realm's push.
 * Pass the net carbon of every living realm that has a town.
 */
export function worldSeaDeltaPerTick(realmNets: readonly number[]): number {
  if (realmNets.length === 0) return 0;
  let sum = 0;
  for (const net of realmNets) sum += seaLevelDeltaPerTick(net);
  return sum / realmNets.length;
}

/**
 * The level a saved game resumes at. Saves from before the slower sea restart no higher than the advisory line,
 * except the storm-surge scenario, whose threat is the high sea it starts with.
 */
export function restoredSeaLevelCm(saved: unknown, climatePace: unknown, scenarioId?: string): number {
  const cm = typeof saved === 'number' && Number.isFinite(saved) ? clamp(saved, 0, SEA_LEVEL_MAX_CM) : 0;
  if (climatePace === CLIMATE_PACE_VERSION) return cm;
  return Math.min(cm, scenarioId === 'storm_surge_survival' ? STORM_SURGE_SCENARIO_SEA_CM : SEA_LEVEL_OLD_SAVE_CAP_CM);
}

/** The next warning line above `cm`, with what it brings. */
const SEA_STAGES_AHEAD = [
  { cm: SEA_LEVEL_ADVISORY_CM, brings: 'stronger storm surges' },
  { cm: SEA_LEVEL_KING_TIDE_CM, brings: 'king tides flood the open shore' },
  { cm: SEA_LEVEL_SURGE_CM, brings: 'flooding starts to damage buildings' },
] as const;

const FOSSIL_EMITTERS: Readonly<Partial<Record<StructureType, number>>> = {
  power_plant: 1.8,
  gas_plant: 0.7,
  coal_mine: 0.8,
  oil_derrick: 0.7,
  refinery: 1.1,
  factory: 0.55,
  steel_mill: 0.9,
  incinerator: 0.45,
};

/** Zero-carbon power & storage structures: 0 emissions, 0 carbon removal. */
export const ZERO_CARBON_GENERATORS: ReadonlySet<StructureType> = new Set([
  'wind_turbine',
  'offshore_wind',
  'solar_farm',
  'heliostat_tower',
  'nuclear_plant',
  'fusion_reactor',
  'battery_park',
  'plasma_gasifier',
]);

/** Active carbon sequestration & ecological sinks that actually remove CO2 from the atmosphere. */
export const ACTIVE_SEQUESTRATION_SINKS: Readonly<Partial<Record<StructureType, number>>> = {
  world_tree_sanctum: 1.2,
  eco_arcology: 0.9,
  botanical_dome: 0.5,
  botanical_conservatory: 0.45,
  reserve_lodge: 0.35,
  wildlife_enclosure: 0.25,
  orchard: 0.22,
  nature_boardwalk: 0.22,
  compost_yard: 0.18,
  park: 0.14,
};

/** How much of a bigger lot's extra area counts toward carbon at building levels 1 to 4 (never more than the area). */
const CARBON_LOT_SHARE_BY_LEVEL = [0.7, 0.8, 0.9, 1] as const;

/** 1 for a building on its base footprint; a bigger lot grows with its area and level, never past the area ratio. */
function carbonScale(t: Tile): number {
  const { w, h } = getMultiTileSize(t);
  const ratio = lotAreaRatio(t.structure, w, h);
  if (ratio <= 1) return 1;
  const level = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(t.level || 1)));
  return 1 + (ratio - 1) * CARBON_LOT_SHARE_BY_LEVEL[level - 1];
}

/** Carbon a finished building puts out per tick, before city laws and accords. Call it on the primary tile. */
export function emissionOf(t: Tile): number {
  const base = FOSSIL_EMITTERS[t.structure];
  return base ? base * carbonScale(t) : 0;
}

/** Carbon a finished building removes per tick, before city laws. Call it on the primary tile. */
export function sequestrationOf(t: Tile): number {
  const base = ACTIVE_SEQUESTRATION_SINKS[t.structure];
  return base ? base * carbonScale(t) : 0;
}

const TOP_EMITTER_LIMIT = 4;

function topEmittersOf(
  byStructure: ReadonlyMap<StructureType, { count: number; carbon: number }>
): CivEmissionsSummary['topEmitters'] {
  return [...byStructure]
    .map(([structure, e]) => ({ structure, count: e.count, carbon: Number(e.carbon.toFixed(2)) }))
    .sort((a, b) => b.carbon - a.carbon || a.structure.localeCompare(b.structure))
    .slice(0, TOP_EMITTER_LIMIT);
}

/** Plain-language lines for the climate panel: who is raising the sea, from what, and what to build instead. */
export function climateCauseLines(report: SeaLevelReport, civId: number, hasCleanAirLaw = false): string[] {
  const mine = report.byCiv?.[civId];
  if (!mine) return [];
  const signed = (v: number): string => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
  let rivals = 0;
  for (const c of Object.values(report.byCiv ?? {})) if (c.civId !== civId) rivals += c.netCarbonPerTick;
  const lines = [`Your city: ${signed(mine.netCarbonPerTick)} carbon/t · Rivals: ${signed(rivals)}/t.`];
  const next = SEA_STAGES_AHEAD.find((s) => s.cm > report.seaLevelCm);
  if (next && report.yearsToNextStage !== undefined) {
    const n = report.yearsToNextStage;
    const when = n > 100 ? 'more than 100 years' : `about ${n} ${n === 1 ? 'year' : 'years'}`;
    const what = report.floodsOff ? `the sea reaches ${next.cm} cm` : `${next.brings} (${next.cm} cm)`;
    lines.push(`At this rate: ${when} until ${what}.`);
  } else if ((report.cmPerPaceYear ?? 0) < 0) {
    lines.push('The sea is slowly going back down.');
  }
  if (mine.topEmitters.length === 0) {
    lines.push('Your city makes no smoke of its own.');
    return lines;
  }
  const sources = mine.topEmitters
    .map((e) => `${STRUCTURE_DEFS[e.structure].label} ×${e.count} (+${e.carbon.toFixed(1)})`)
    .join(', ');
  lines.push(`Your biggest sources: ${sources}.`);
  if (mine.netCarbonPerTick > 0) {
    const burnsForPower = mine.topEmitters.some((e) => e.structure === 'power_plant' || e.structure === 'gas_plant');
    const fixes = [
      ...(burnsForPower ? ['build wind, solar or nuclear power instead of coal and gas'] : []),
      ...(hasCleanAirLaw ? [] : ['pass the Clean Air & Filters law']),
      'add parks and green domes',
    ];
    lines.push(`To cut it: ${fixes.join(', ')}.`);
  }
  return lines;
}

export interface SeaLevelSurgeProfile {
  surgeMult: number;
  radiusBonus: number;
  reachBonus: number;
  durationBonus: number;
  label: string;
}

export function getSeaLevelSurgeProfile(seaLevelCm: number): SeaLevelSurgeProfile {
  const cm = Number.isFinite(seaLevelCm) ? Math.max(0, seaLevelCm) : 0;
  if (cm >= SEA_LEVEL_SURGE_CM) {
    return { surgeMult: 1.9, radiusBonus: 2.5, reachBonus: 2, durationBonus: 2, label: 'Extreme Surge (×1.90)' };
  }
  if (cm >= SEA_LEVEL_KING_TIDE_CM) {
    return { surgeMult: 1.55, radiusBonus: 1.75, reachBonus: 1, durationBonus: 1, label: 'King Tide Surge (×1.55)' };
  }
  if (cm >= SEA_LEVEL_ADVISORY_CM) {
    return { surgeMult: 1.25, radiusBonus: 1.0, reachBonus: 1, durationBonus: 1, label: 'Elevated Surge (×1.25)' };
  }
  return { surgeMult: 1.0, radiusBonus: 0, reachBonus: 0, durationBonus: 0, label: 'Baseline (×1.00)' };
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function seaHashRoll(a: number, b: number): number {
  let h = ((a * 374761393) ^ (b * 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 10000) / 10000;
}

export function seaLevelStageOf(cm: number): SeaLevelStage {
  if (cm >= SEA_LEVEL_SURGE_CM) return 'surge';
  if (cm >= SEA_LEVEL_KING_TIDE_CM) return 'king_tide';
  if (cm >= SEA_LEVEL_ADVISORY_CM) return 'advisory';
  return 'stable';
}

/** 1 for every water tile: the neighbour test of isCoastalLowlandTile, read once per tile for a whole-map pass. */
function waterMask(tiles: Tile[][], w: number): Uint8Array {
  const mask = new Uint8Array(tiles.length * w);
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < w; x++) {
      const terrain = row[x]?.terrain;
      if (terrain === 'water' || terrain === 'deep_water') mask[y * w + x] = 1;
    }
  }
  return mask;
}

/** `isCoastalLowlandTile` for the tile at (`t.x`, `t.y`), with its neighbours' water looked up in `water`. */
function isCoastalLowlandMasked(water: Uint8Array, w: number, h: number, t: Tile): boolean {
  if (t.elevation !== 1) return false;
  if (t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'lava') return false;
  const { x, y } = t;
  for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
    // the centre cell is dry (tested above), so it needs no skipping
    for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
      if (water[ny * w + nx]) return true;
    }
  }
  return false;
}

export function isCoastalLowlandTile(tiles: Tile[][], t: Tile | undefined): boolean {
  if (!t || t.elevation !== 1) return false;
  if (t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'lava') return false;
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const ny = t.y + dy;
      const nx = t.x + dx;
      if (ny < 0 || nx < 0 || ny >= h || nx >= w) continue;
      const nt = tiles[ny][nx];
      if (nt && (nt.terrain === 'water' || nt.terrain === 'deep_water')) return true;
    }
  }
  return false;
}

function hasLocalQuayOrCanal(tiles: Tile[][], x: number, y: number, radius = 2): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const nt = tiles[y + dy]?.[x + dx];
      if (!nt) continue;
      if (
        nt.structure === 'quay' ||
        nt.structure === 'canal' ||
        nt.structure === 'canal_footbridge'
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Canonical coastal flood & surge shield check shared by Sea Level rise and Coastal Storms:
 * Flood Dam (r<=8), Poseidon Grand Harbor (r<=6), Seawall (r<=4), Quay/Canal/Footbridge (r<=2),
 * or >=2 upland watershed forest tiles (r<=4).
 */
export function isCoastalTileShielded(
  tiles: Tile[][],
  x: number,
  y: number
): { protected: boolean; byQuayOrCanal: boolean } {
  const t = tiles[y]?.[x];
  if (
    t &&
    (t.structure === 'seawall' ||
      t.structure === 'tidal_surge_barrier' ||
      t.structure === 'flood_dam' ||
      t.structure === 'quay' ||
      t.structure === 'canal' ||
      t.structure === 'canal_footbridge')
  ) {
    return { protected: true, byQuayOrCanal: true };
  }
  if (evaluateFloodBarrierShield(tiles, x, y).protected) {
    return { protected: true, byQuayOrCanal: true };
  }
  if (hasLocalQuayOrCanal(tiles, x, y, 2)) {
    return { protected: true, byQuayOrCanal: true };
  }
  const h = tiles.length;
  let watershedForests = 0;
  for (let ny = Math.max(0, y - 4); ny <= Math.min(h - 1, y + 4); ny++) {
    const row = tiles[ny];
    if (!row) continue;
    for (let nx = Math.max(0, x - 4); nx <= Math.min(row.length - 1, x + 4); nx++) {
      const s = row[nx];
      if (s.elevation >= 2 && s.terrain === 'forest') {
        watershedForests++;
        if (watershedForests >= 2) return { protected: true, byQuayOrCanal: false };
      }
    }
  }
  for (let ny = Math.max(0, y - 6); ny <= Math.min(h - 1, y + 6); ny++) {
    const row = tiles[ny];
    if (!row) continue;
    for (let nx = Math.max(0, x - 6); nx <= Math.min(row.length - 1, x + 6); nx++) {
      const s = row[nx];
      if (s.buildProgress >= 100 && s.structure === 'poseidon_harbor') {
        return { protected: true, byQuayOrCanal: false };
      }
    }
  }
  return { protected: false, byQuayOrCanal: false };
}

export function isTileProtectedFromSeaLevel(tiles: Tile[][], t: Tile): boolean {
  return isCoastalTileShielded(tiles, t.x, t.y).protected;
}

/** Local residential desirability penalty near rising seas (0, 4, or 8). */
export function seaLevelDesirabilityPenalty(tiles: Tile[][], t: Tile, seaLevelCm: number): number {
  if (seaLevelCm < SEA_LEVEL_KING_TIDE_CM) return 0;
  if (!isCoastalLowlandTile(tiles, t)) return 0;
  if (isTileProtectedFromSeaLevel(tiles, t)) return 0;
  return seaLevelCm >= SEA_LEVEL_SURGE_CM ? 8 : 4;
}

/**
 * Evaluates and (when `advanceTick` is true) advances global sea level, per-civ emissions, and coastal King Tides.
 */
export function stepSeaLevelTick(ctx: WorldContext, advanceTick = true): SeaLevelReport {
  const tiles = ctx.tiles;
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  const disastersOn = isCrisisEnabled(ctx, 'disasters');
  const tick = ctx.totalTicks ?? 0;

  interface CivCarbonAcc {
    civId: number;
    civName: string;
    grossCarbon: number;
    sequestration: number;
    forestTiles: number;
    fossilEmitters: number;
    zeroCarbonGenerators: number;
    sequestrationSites: number;
    climateAccordActive: boolean;
    shieldedCoastalTiles: number;
    vulnerableCoastalTiles: number;
    byEmitter: Map<StructureType, { count: number; carbon: number }>;
  }

  const accByCiv = new Map<number, CivCarbonAcc>();
  for (const c of ctx.civs) {
    if (!c.isAlive) continue;
    const hasAccord = Object.values(c.diplomacyStandings ?? {}).some((st) => Boolean(st?.climateAccordActive));
    accByCiv.set(c.id, {
      civId: c.id,
      civName: c.name,
      grossCarbon: 0,
      sequestration: 0,
      forestTiles: 0,
      fossilEmitters: 0,
      zeroCarbonGenerators: 0,
      sequestrationSites: 0,
      climateAccordActive: hasAccord,
      shieldedCoastalTiles: 0,
      vulnerableCoastalTiles: 0,
      byEmitter: new Map(),
    });
  }

  const floodDams: Coord[] = [];
  const tidalBarriers: Coord[] = [];
  const seawalls: Coord[] = [];
  const harborBreakwaters: Coord[] = [];
  const localBarriers: Coord[] = [];
  const ownedCoastal: Tile[] = [];
  const water = waterMask(tiles, w); // the loop below changes no tile's terrain

  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (!t) continue;

      if (t.structure === 'quay' || t.structure === 'canal' || t.structure === 'canal_footbridge') {
        localBarriers.push({ x, y });
      } else if (t.buildProgress >= 100) {
        if (t.structure === 'tidal_surge_barrier') tidalBarriers.push({ x, y });
        else if (t.structure === 'flood_dam') floodDams.push({ x, y });
        else if (t.structure === 'poseidon_harbor') harborBreakwaters.push({ x, y });
        else if (t.structure === 'seawall') seawalls.push({ x, y });
      }

      if (t.ownerCivId !== null) {
        const cAcc = accByCiv.get(t.ownerCivId);
        if (cAcc) {
          if (t.structure === 'none' && t.terrain === 'forest') {
            cAcc.forestTiles++;
          } else if (t.buildProgress >= 100 && isMultiTilePrimary(t)) {
            const owner = ctx.getCiv(t.ownerCivId);
            const emit = emissionOf(t);
            if (emit) {
              const cleanAirMult = owner?.ordinances?.clean_air ? 0.65 : 1.0;
              const greenRoofMult = owner?.ordinances?.green_roof_mandate ? 0.9 : 1.0;
              const accordMult = cAcc.climateAccordActive ? 0.85 : 1.0;
              const carbon = emit * cleanAirMult * greenRoofMult * accordMult;
              cAcc.grossCarbon += carbon;
              cAcc.fossilEmitters++;
              let source = cAcc.byEmitter.get(t.structure);
              if (!source) cAcc.byEmitter.set(t.structure, (source = { count: 0, carbon: 0 }));
              source.count++;
              source.carbon += carbon;
            } else if (ZERO_CARBON_GENERATORS.has(t.structure)) {
              cAcc.zeroCarbonGenerators++;
            }
            const sink = sequestrationOf(t);
            if (sink) {
              const extra = owner?.ordinances?.zero_waste ? 1.15 : 1.0;
              cAcc.sequestration += sink * extra;
              cAcc.sequestrationSites++;
            }
          }
        }
      }

      if (isCoastalLowlandMasked(water, w, h, t)) {
        if (!disastersOn && advanceTick && (t.floodTimer ?? 0) > 0) {
          t.floodTimer = 0;
          ctx.markTileDirty?.(x, y);
        }
        if (t.ownerCivId !== null) {
          ownedCoastal.push(t);
        }
      }
    }
  }

  const isProtectedFast = (t: Tile): boolean => {
    if (
      t.structure === 'seawall' ||
      t.structure === 'tidal_surge_barrier' ||
      t.structure === 'flood_dam' ||
      t.structure === 'quay' ||
      t.structure === 'canal'
    ) {
      return true;
    }
    for (let i = 0; i < tidalBarriers.length; i++) {
      const b = tidalBarriers[i];
      if (Math.abs(b.x - t.x) <= 10 && Math.abs(b.y - t.y) <= 10) return true;
    }
    for (let i = 0; i < floodDams.length; i++) {
      const b = floodDams[i];
      if (Math.abs(b.x - t.x) <= 8 && Math.abs(b.y - t.y) <= 8) return true;
    }
    for (let i = 0; i < harborBreakwaters.length; i++) {
      const b = harborBreakwaters[i];
      if (Math.abs(b.x - t.x) <= 6 && Math.abs(b.y - t.y) <= 6) return true;
    }
    for (let i = 0; i < seawalls.length; i++) {
      const b = seawalls[i];
      if (Math.abs(b.x - t.x) <= 4 && Math.abs(b.y - t.y) <= 4) return true;
    }
    for (let i = 0; i < localBarriers.length; i++) {
      const b = localBarriers[i];
      if (Math.abs(b.x - t.x) <= 2 && Math.abs(b.y - t.y) <= 2) return true;
    }
    return false;
  };

  let vulnerableCoastalTiles = 0;
  let shieldedCoastalTiles = 0;
  let activeTideFloodedTiles = 0;
  let prevChosenFlooded = 0;
  const unprotectedCoastal: Tile[] = [];

  const hasWatershedForestCover = (tx: number, ty: number): boolean => {
    let forestCount = 0;
    const minY4 = Math.max(0, ty - 4);
    const maxY4 = Math.min(h - 1, ty + 4);
    for (let ny = minY4; ny <= maxY4; ny++) {
      const r = tiles[ny];
      if (!r) continue;
      const minX4 = Math.max(0, tx - 4);
      const maxX4 = Math.min(w - 1, tx + 4);
      for (let nx = minX4; nx <= maxX4; nx++) {
        const s = r[nx];
        if (s && s.terrain === 'forest' && s.elevation >= 1 && s.structure === 'none') {
          forestCount++;
          if (forestCount >= 2) return true;
        }
      }
    }
    return false;
  };

  for (let i = 0; i < ownedCoastal.length; i++) {
    const t = ownedCoastal[i];
    const cAcc = t.ownerCivId !== null ? accByCiv.get(t.ownerCivId) : undefined;
    if (isProtectedFast(t) || hasWatershedForestCover(t.x, t.y)) {
      shieldedCoastalTiles++;
      if (cAcc) cAcc.shieldedCoastalTiles++;
    } else {
      vulnerableCoastalTiles++;
      if (cAcc) cAcc.vulnerableCoastalTiles++;
      unprotectedCoastal.push(t);
      if ((t.floodTimer ?? 0) > 0) {
        activeTideFloodedTiles++;
        if (t.ownerCivId === ctx.chosenCivId) prevChosenFlooded++;
      }
    }
  }

  let grossCarbon = 0;
  let sequestrationOffset = 0;
  let fossilEmitters = 0;
  let zeroCarbonGenerators = 0;
  let sequestrationSites = 0;
  const byCiv: Record<number, CivEmissionsSummary> = {};

  for (const [cid, cAcc] of accByCiv.entries()) {
    // Passive wild forests absorb up to half of that civ's gross emissions (they never drain global seas on turn 1).
    const forestSink = Math.min(cAcc.grossCarbon * 0.5, cAcc.forestTiles * 0.015);
    const totalSeq = cAcc.sequestration + forestSink;
    const net = Number((cAcc.grossCarbon - totalSeq).toFixed(2));
    grossCarbon += cAcc.grossCarbon;
    sequestrationOffset += totalSeq;
    fossilEmitters += cAcc.fossilEmitters;
    zeroCarbonGenerators += cAcc.zeroCarbonGenerators;
    sequestrationSites += cAcc.sequestrationSites;
    byCiv[cid] = {
      civId: cAcc.civId,
      civName: cAcc.civName,
      grossCarbon: Number(cAcc.grossCarbon.toFixed(2)),
      sequestration: Number(totalSeq.toFixed(2)),
      netCarbonPerTick: net,
      fossilEmitters: cAcc.fossilEmitters,
      zeroCarbonGenerators: cAcc.zeroCarbonGenerators,
      sequestrationSites: cAcc.sequestrationSites,
      climateAccordActive: cAcc.climateAccordActive,
      shieldedCoastalTiles: cAcc.shieldedCoastalTiles,
      vulnerableCoastalTiles: cAcc.vulnerableCoastalTiles,
      topEmitters: topEmittersOf(cAcc.byEmitter),
    };
  }

  const netCarbonPerTick = Number((grossCarbon - sequestrationOffset).toFixed(2));
  let seaLevelCm = clamp(
    typeof ctx.seaLevelCm === 'number' && Number.isFinite(ctx.seaLevelCm) ? ctx.seaLevelCm : 0,
    0,
    SEA_LEVEL_MAX_CM
  );

  const townNets: number[] = [];
  for (const c of ctx.civs) if (c.isAlive && c.cities.length > 0) townNets.push(byCiv[c.id].netCarbonPerTick);
  // the tick step and the "years until" forecast below both move by this
  const delta = worldSeaDeltaPerTick(townNets);
  if (advanceTick) {
    seaLevelCm = Number(clamp(seaLevelCm + delta, 0, SEA_LEVEL_MAX_CM).toFixed(SEA_LEVEL_DECIMALS));
    ctx.seaLevelCm = seaLevelCm;

    if (disastersOn && seaLevelCm >= SEA_LEVEL_KING_TIDE_CM) {
      activeTideFloodedTiles = 0;
      let chosenFloodedCount = 0;
      let firstChosenFlooded: Coord | undefined;
      const tideProb = seaLevelCm >= SEA_LEVEL_SURGE_CM ? 0.35 : 0.14;

      for (let i = 0; i < unprotectedCoastal.length; i++) {
        const t = unprotectedCoastal[i];
        if ((t.floodTimer ?? 0) > 0) {
          activeTideFloodedTiles++;
          if (t.ownerCivId === ctx.chosenCivId) {
            chosenFloodedCount++;
            firstChosenFlooded ??= { x: t.x, y: t.y };
          }
        } else if (seaHashRoll(tick * 73 + t.x, t.y * 139 + 19) < tideProb) {
          t.floodTimer = Math.max(t.floodTimer ?? 0, 3);
          ctx.markTileDirty?.(t.x, t.y);
          activeTideFloodedTiles++;
          if (t.ownerCivId === ctx.chosenCivId) {
            chosenFloodedCount++;
            firstChosenFlooded ??= { x: t.x, y: t.y };
          }
        }

        if (
          seaLevelCm >= SEA_LEVEL_SURGE_CM &&
          (t.floodTimer ?? 0) > 0 &&
          t.structure !== 'none' &&
          t.structure !== 'ruins' &&
          t.maxHp > 0 &&
          t.hp > t.maxHp * 0.35 &&
          seaHashRoll(tick + 11, t.x * 29 + t.y) < 0.25
        ) {
          const beforeHp = t.hp;
          t.hp = Math.max(Math.round(t.maxHp * 0.35), t.hp - 3);
          if (hpVisualCrossed(beforeHp, t.hp, t.maxHp)) ctx.markTileDirty?.(t.x, t.y);
        }
      }

      if (prevChosenFlooded === 0 && chosenFloodedCount > 0) {
        const chosen = ctx.getCiv(ctx.chosenCivId);
        if (chosen) {
          ctx.addChronicle(
            `🌊 Rising seas (+${seaLevelCm.toFixed(0)} cm) brought King Tide flooding to ${chosenFloodedCount} unprotected coastal tile(s). Build Seawalls or Flood Dams!`,
            'warn',
            firstChosenFlooded ?? chosen.capital ?? undefined
          );
        }
      }
    }
  }
  if (!disastersOn) {
    activeTideFloodedTiles = 0;
  }

  // Storms and tides are disasters: with that switch off the sea still moves, but nothing floods.
  const surge = getSeaLevelSurgeProfile(disastersOn ? seaLevelCm : 0);
  const stage = seaLevelStageOf(seaLevelCm);
  // at 0 cm there is nothing left to draw down
  const moving = delta < 0 && seaLevelCm <= 0 ? 0 : delta;
  const falling = moving < 0 ? ', falling' : '';
  let summary =
    moving === 0
      ? `Sea level steady at +${seaLevelCm.toFixed(1)} cm.`
      : `Sea level +${seaLevelCm.toFixed(1)} cm and slowly ${moving > 0 ? 'rising' : 'falling'}.`;
  if (!disastersOn) {
    summary += ' Disasters are switched off, so the sea will not flood anything.';
  } else if (stage === 'surge') {
    summary = `Coastal Surge (+${seaLevelCm.toFixed(0)} cm${falling} · Hurricane Surge ×${surge.surgeMult.toFixed(2)}): ${vulnerableCoastalTiles} unprotected coastal lots face tide inundation. Build Seawalls & active carbon sinks.`;
  } else if (stage === 'king_tide') {
    summary = `King Tide Alert (+${seaLevelCm.toFixed(0)} cm${falling} · Hurricane Surge ×${surge.surgeMult.toFixed(2)}): ${vulnerableCoastalTiles} unprotected coastal tiles risk flooding (${shieldedCoastalTiles} shielded).`;
  } else if (stage === 'advisory') {
    const trend =
      moving > 0
        ? 'Carbon emissions are warming the seas toward King Tides (60 cm).'
        : moving < 0
          ? 'Clean sinks are drawing the sea back down: it is slowly falling.'
          : 'Carbon is in balance, so the sea is steady.';
    summary = `Advisory (+${seaLevelCm.toFixed(1)} cm · Hurricane Surge ×${surge.surgeMult.toFixed(2)}): ${trend}`;
  }

  const cmPerPaceYear = Number((moving * ctx.paceYearTicks).toFixed(3));
  const nextStage = SEA_STAGES_AHEAD.find((s) => s.cm > seaLevelCm);
  const yearsToNextStage =
    nextStage && moving > 0 ? Math.max(1, Math.ceil((nextStage.cm - seaLevelCm) / (moving * ctx.paceYearTicks))) : undefined;

  const report: SeaLevelReport = {
    seaLevelCm,
    stage,
    cmPerPaceYear,
    yearsToNextStage,
    netCarbonPerTick,
    fossilEmitters,
    cleanOffsetCount: sequestrationSites,
    zeroCarbonGenerators,
    sequestrationSites,
    sequestrationOffset: Number(sequestrationOffset.toFixed(2)),
    surgeMultiplier: surge.surgeMult,
    surgeLabel: surge.label,
    floodsOff: !disastersOn,
    byCiv,
    vulnerableCoastalTiles,
    shieldedCoastalTiles,
    activeTideFloodedTiles,
    summary,
  };
  ctx.seaLevelReport = report;
  return report;
}
