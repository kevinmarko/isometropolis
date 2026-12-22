/**
 * Rising Sea Levels & Coastal Flood Defense simulation.
 *
 * Tracks global sea level rise (`ctx.seaLevelCm`, 0..150 cm) driven by coal/gas/oil/factory carbon
 * emissions vs. clean energy & forest/park carbon sinks. Once sea level reaches King Tide (>= 60 cm),
 * unprotected coastal lowland tiles (`elevation === 1` bordering water) face deterministic tide inundation
 * unless shielded by Seawalls (`seawall`), Flood Dams (`flood_dam`), Canals, or Quays. Strictly gated
 * on `isCrisisEnabled(ctx, 'disasters')` so relaxed mode never floods buildings.
 */
import type { Civilization, Coord, SeaLevelReport, SeaLevelStage, StructureType, Tile, WorldContext } from '../types.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { isMultiTilePrimary } from './constants.ts';
import { evaluateFloodBarrierShield } from './canalsAndFlood.ts';
import { hpVisualCrossed } from './war/damageBucket.ts';

export const SEA_LEVEL_MAX_CM = 150;
export const SEA_LEVEL_ADVISORY_CM = 30;
export const SEA_LEVEL_KING_TIDE_CM = 60;
export const SEA_LEVEL_SURGE_CM = 100;

const FOSSIL_EMITTERS: Readonly<Partial<Record<StructureType, number>>> = {
  power_plant: 1.8,
  gas_plant: 0.7,
  coal_mine: 0.8,
  oil_derrick: 0.7,
  refinery: 1.1,
  factory: 0.55,
  steel_mill: 0.9,
};

const CLEAN_SINKS: Readonly<Partial<Record<StructureType, number>>> = {
  wind_turbine: 0.35,
  offshore_wind: 0.5,
  solar_farm: 0.45,
  heliostat_tower: 0.65,
  nuclear_plant: 0.85,
  eco_arcology: 0.9,
  botanical_dome: 0.5,
  park: 0.14,
  world_tree_sanctum: 1.2,
};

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

function hasLocalQuayOrCanal(tiles: Tile[][], x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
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

export function isTileProtectedFromSeaLevel(tiles: Tile[][], t: Tile): boolean {
  if (t.structure === 'seawall' || t.structure === 'flood_dam' || t.structure === 'quay' || t.structure === 'canal') {
    return true;
  }
  if (evaluateFloodBarrierShield(tiles, t.x, t.y).protected) return true;
  return hasLocalQuayOrCanal(tiles, t.x, t.y);
}

/** Local residential desirability penalty near rising seas (0, 4, or 8). */
export function seaLevelDesirabilityPenalty(tiles: Tile[][], t: Tile, seaLevelCm: number): number {
  if (seaLevelCm < SEA_LEVEL_KING_TIDE_CM) return 0;
  if (!isCoastalLowlandTile(tiles, t)) return 0;
  if (isTileProtectedFromSeaLevel(tiles, t)) return 0;
  return seaLevelCm >= SEA_LEVEL_SURGE_CM ? 8 : 4;
}

/**
 * Evaluates and (when `advanceTick` is true) advances global sea level and coastal King Tides.
 */
export function stepSeaLevelTick(ctx: WorldContext, advanceTick = true): SeaLevelReport {
  const tiles = ctx.tiles;
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  const disastersOn = isCrisisEnabled(ctx, 'disasters');
  const tick = ctx.totalTicks ?? 0;

  const civById = new Map<number, Civilization>();
  for (let i = 0; i < ctx.civs.length; i++) {
    const c = ctx.civs[i];
    civById.set(c.id, c);
  }

  let grossCarbon = 0;
  let sinkOffset = 0;
  let fossilEmitters = 0;
  let cleanOffsetCount = 0;

  const floodDams: Coord[] = [];
  const seawalls: Coord[] = [];
  const localBarriers: Coord[] = [];
  const ownedCoastal: Tile[] = [];

  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (!t) continue;

      if (t.structure === 'quay' || t.structure === 'canal' || t.structure === 'canal_footbridge') {
        localBarriers.push({ x, y });
      } else if (t.buildProgress >= 100) {
        if (t.structure === 'flood_dam') floodDams.push({ x, y });
        else if (t.structure === 'seawall') seawalls.push({ x, y });
      }

      if (t.ownerCivId !== null && t.buildProgress >= 100 && isMultiTilePrimary(t)) {
        const emit = FOSSIL_EMITTERS[t.structure];
        if (emit) {
          const owner = civById.get(t.ownerCivId);
          const cleanAirMult = owner?.ordinances?.clean_air ? 0.65 : 1.0;
          const greenRoofMult = owner?.ordinances?.green_roof_mandate ? 0.9 : 1.0;
          grossCarbon += emit * cleanAirMult * greenRoofMult;
          fossilEmitters++;
        }
        const sink = CLEAN_SINKS[t.structure];
        if (sink) {
          const owner = civById.get(t.ownerCivId);
          const extra = owner?.ordinances?.zero_waste ? 1.15 : 1.0;
          sinkOffset += sink * extra;
          cleanOffsetCount++;
        }
      }

      if (isCoastalLowlandTile(tiles, t)) {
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
      t.structure === 'flood_dam' ||
      t.structure === 'quay' ||
      t.structure === 'canal'
    ) {
      return true;
    }
    for (let i = 0; i < floodDams.length; i++) {
      const b = floodDams[i];
      if (Math.abs(b.x - t.x) <= 8 && Math.abs(b.y - t.y) <= 8) return true;
    }
    for (let i = 0; i < seawalls.length; i++) {
      const b = seawalls[i];
      if (Math.abs(b.x - t.x) <= 4 && Math.abs(b.y - t.y) <= 4) return true;
    }
    for (let i = 0; i < localBarriers.length; i++) {
      const b = localBarriers[i];
      if (Math.abs(b.x - t.x) <= 1 && Math.abs(b.y - t.y) <= 1) return true;
    }
    return false;
  };

  let vulnerableCoastalTiles = 0;
  let shieldedCoastalTiles = 0;
  let activeTideFloodedTiles = 0;
  let prevChosenFlooded = 0;
  const unprotectedCoastal: Tile[] = [];

  for (let i = 0; i < ownedCoastal.length; i++) {
    const t = ownedCoastal[i];
    if (isProtectedFast(t)) {
      shieldedCoastalTiles++;
    } else {
      vulnerableCoastalTiles++;
      unprotectedCoastal.push(t);
      if ((t.floodTimer ?? 0) > 0) {
        activeTideFloodedTiles++;
        if (t.ownerCivId === ctx.chosenCivId) prevChosenFlooded++;
      }
    }
  }

  const netCarbonPerTick = Number((grossCarbon - sinkOffset).toFixed(2));
  let seaLevelCm = clamp(typeof ctx.seaLevelCm === 'number' && Number.isFinite(ctx.seaLevelCm) ? ctx.seaLevelCm : 0, 0, SEA_LEVEL_MAX_CM);

  if (advanceTick) {
    if (netCarbonPerTick > 0.1) {
      seaLevelCm = clamp(seaLevelCm + Math.min(0.55, netCarbonPerTick * 0.12), 0, SEA_LEVEL_MAX_CM);
    } else if (netCarbonPerTick < -0.1) {
      seaLevelCm = clamp(seaLevelCm + Math.max(-0.35, netCarbonPerTick * 0.1), 0, SEA_LEVEL_MAX_CM);
    }
    seaLevelCm = Number(seaLevelCm.toFixed(2));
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
        const chosen = civById.get(ctx.chosenCivId) ?? ctx.getCiv(ctx.chosenCivId);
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

  const stage = seaLevelStageOf(seaLevelCm);
  let summary = `Sea level steady at +${seaLevelCm.toFixed(1)} cm.`;
  if (stage === 'surge') {
    summary = `Coastal Surge (+${seaLevelCm.toFixed(0)} cm): ${vulnerableCoastalTiles} unprotected coastal lots face tide inundation & HP wear. Build Seawalls & cut fossil emissions.`;
  } else if (stage === 'king_tide') {
    summary = `King Tide Alert (+${seaLevelCm.toFixed(0)} cm): ${vulnerableCoastalTiles} unprotected coastal tiles risk seasonal flooding (${shieldedCoastalTiles} shielded).`;
  } else if (stage === 'advisory') {
    if (netCarbonPerTick > 0.1) {
      summary = `Advisory (+${seaLevelCm.toFixed(1)} cm): Net carbon emissions (+${netCarbonPerTick.toFixed(1)}/t) are warming seas toward King Tides (60 cm).`;
    } else if (netCarbonPerTick < -0.1) {
      summary = `Advisory (+${seaLevelCm.toFixed(1)} cm): Clean carbon sinks (${netCarbonPerTick.toFixed(1)}/t) are drawing sea levels back down.`;
    } else {
      summary = `Advisory (+${seaLevelCm.toFixed(1)} cm): Net carbon is balanced (${netCarbonPerTick.toFixed(1)}/t).`;
    }
  }

  const report: SeaLevelReport = {
    seaLevelCm,
    stage,
    netCarbonPerTick,
    fossilEmitters,
    cleanOffsetCount,
    vulnerableCoastalTiles,
    shieldedCoastalTiles,
    activeTideFloodedTiles,
    summary,
  };
  ctx.seaLevelReport = report;
  return report;
}
