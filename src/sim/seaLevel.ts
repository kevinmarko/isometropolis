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
  SeaLevelReport,
  SeaLevelStage,
  StructureType,
  Tile,
  WorldContext,
} from '../types.ts';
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
  incinerator: 0.45,
};

/** Zero-carbon power & storage structures: 0 emissions, 0 carbon removal. */
export const ZERO_CARBON_GENERATORS: ReadonlySet<StructureType> = new Set([
  'wind_turbine',
  'offshore_wind',
  'solar_farm',
  'heliostat_tower',
  'nuclear_plant',
  'battery_park',
  'plasma_gasifier',
]);

/** Active carbon sequestration & ecological sinks that actually remove CO2 from the atmosphere. */
export const ACTIVE_SEQUESTRATION_SINKS: Readonly<Partial<Record<StructureType, number>>> = {
  world_tree_sanctum: 1.2,
  eco_arcology: 0.9,
  botanical_dome: 0.5,
  reserve_lodge: 0.35,
  wildlife_enclosure: 0.25,
  nature_boardwalk: 0.22,
  compost_yard: 0.18,
  park: 0.14,
};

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
    });
  }

  let vulnerableCoastalTiles = 0;
  let shieldedCoastalTiles = 0;
  let activeTideFloodedTiles = 0;

  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (!t) continue;

      if (t.ownerCivId !== null) {
        const cAcc = accByCiv.get(t.ownerCivId);
        if (cAcc) {
          if (t.structure === 'none' && t.terrain === 'forest') {
            cAcc.forestTiles++;
          } else if (t.buildProgress >= 100 && isMultiTilePrimary(t)) {
            const owner = ctx.getCiv(t.ownerCivId);
            const emit = FOSSIL_EMITTERS[t.structure];
            if (emit) {
              const cleanAirMult = owner?.ordinances?.clean_air ? 0.65 : 1.0;
              const greenRoofMult = owner?.ordinances?.green_roof_mandate ? 0.9 : 1.0;
              const accordMult = cAcc.climateAccordActive ? 0.85 : 1.0;
              cAcc.grossCarbon += emit * cleanAirMult * greenRoofMult * accordMult;
              cAcc.fossilEmitters++;
            } else if (ZERO_CARBON_GENERATORS.has(t.structure)) {
              cAcc.zeroCarbonGenerators++;
            }
            const sink = ACTIVE_SEQUESTRATION_SINKS[t.structure];
            if (sink) {
              const extra = owner?.ordinances?.zero_waste ? 1.15 : 1.0;
              cAcc.sequestration += sink * extra;
              cAcc.sequestrationSites++;
            }
          }
        }
      }

      if (t.ownerCivId !== null && isCoastalLowlandTile(tiles, t)) {
        const shielded = isTileProtectedFromSeaLevel(tiles, t);
        if (shielded) {
          shieldedCoastalTiles++;
        } else {
          vulnerableCoastalTiles++;
          if ((t.floodTimer ?? 0) > 0) activeTideFloodedTiles++;
        }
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
    };
  }

  const netCarbonPerTick = Number((grossCarbon - sequestrationOffset).toFixed(2));
  let seaLevelCm = clamp(
    typeof ctx.seaLevelCm === 'number' && Number.isFinite(ctx.seaLevelCm) ? ctx.seaLevelCm : 0,
    0,
    SEA_LEVEL_MAX_CM
  );

  if (advanceTick) {
    if (netCarbonPerTick > 0.1) {
      seaLevelCm = clamp(seaLevelCm + Math.min(0.55, netCarbonPerTick * 0.12), 0, SEA_LEVEL_MAX_CM);
    } else if (netCarbonPerTick < -0.1) {
      seaLevelCm = clamp(seaLevelCm + Math.max(-0.35, netCarbonPerTick * 0.1), 0, SEA_LEVEL_MAX_CM);
    }
    seaLevelCm = Number(seaLevelCm.toFixed(2));
    ctx.seaLevelCm = seaLevelCm;

    if (disastersOn && seaLevelCm >= SEA_LEVEL_KING_TIDE_CM) {
      const prevFlooded = activeTideFloodedTiles;
      activeTideFloodedTiles = 0;
      const tideProb = seaLevelCm >= SEA_LEVEL_SURGE_CM ? 0.35 : 0.14;
      for (let y = 0; y < h; y++) {
        const row = tiles[y];
        if (!row) continue;
        for (let x = 0; x < w; x++) {
          const t = row[x];
          if (!t || t.ownerCivId === null || !isCoastalLowlandTile(tiles, t)) continue;
          if (isTileProtectedFromSeaLevel(tiles, t)) continue;

          if ((t.floodTimer ?? 0) > 0) {
            activeTideFloodedTiles++;
          } else if (seaHashRoll(tick * 73 + x, y * 139 + 19) < tideProb) {
            t.floodTimer = Math.max(t.floodTimer ?? 0, 3);
            ctx.markTileDirty?.(x, y);
            activeTideFloodedTiles++;
          }

          if (
            seaLevelCm >= SEA_LEVEL_SURGE_CM &&
            (t.floodTimer ?? 0) > 0 &&
            t.structure !== 'none' &&
            t.structure !== 'ruins' &&
            t.maxHp > 0 &&
            t.hp > t.maxHp * 0.35 &&
            seaHashRoll(tick + 11, x * 29 + y) < 0.25
          ) {
            const beforeHp = t.hp;
            t.hp = Math.max(Math.round(t.maxHp * 0.35), t.hp - 3);
            if (hpVisualCrossed(beforeHp, t.hp, t.maxHp)) ctx.markTileDirty?.(x, y);
          }
        }
      }
      if (prevFlooded === 0 && activeTideFloodedTiles > 0) {
        const chosen = ctx.getCiv(ctx.chosenCivId);
        if (chosen) {
          ctx.addChronicle(
            `🌊 Rising seas (+${seaLevelCm.toFixed(0)} cm) brought King Tide flooding to ${activeTideFloodedTiles} unprotected coastal tile(s). Build Seawalls or Flood Dams!`,
            'warn',
            chosen.capital ?? undefined
          );
        }
      }
    } else if (!disastersOn) {
      for (let y = 0; y < h; y++) {
        const row = tiles[y];
        if (!row) continue;
        for (let x = 0; x < w; x++) {
          const t = row[x];
          if (t && (t.floodTimer ?? 0) > 0 && isCoastalLowlandTile(tiles, t)) {
            t.floodTimer = 0;
            ctx.markTileDirty?.(x, y);
          }
        }
      }
    }
  }
  if (!disastersOn) {
    activeTideFloodedTiles = 0;
  }

  const surge = getSeaLevelSurgeProfile(seaLevelCm);
  const stage = seaLevelStageOf(seaLevelCm);
  let summary = `Sea level steady at +${seaLevelCm.toFixed(1)} cm.`;
  if (stage === 'surge') {
    summary = `Coastal Surge (+${seaLevelCm.toFixed(0)} cm · Hurricane Surge ×${surge.surgeMult.toFixed(2)}): ${vulnerableCoastalTiles} unprotected coastal lots face tide inundation. Build Seawalls & active carbon sinks.`;
  } else if (stage === 'king_tide') {
    summary = `King Tide Alert (+${seaLevelCm.toFixed(0)} cm · Hurricane Surge ×${surge.surgeMult.toFixed(2)}): ${vulnerableCoastalTiles} unprotected coastal tiles risk flooding (${shieldedCoastalTiles} shielded).`;
  } else if (stage === 'advisory') {
    summary = `Advisory (+${seaLevelCm.toFixed(1)} cm · Hurricane Surge ×${surge.surgeMult.toFixed(2)}): Net carbon (${netCarbonPerTick >= 0 ? '+' : ''}${netCarbonPerTick.toFixed(1)}/t) is pushing seas toward King Tides (60 cm).`;
  }

  const report: SeaLevelReport = {
    seaLevelCm,
    stage,
    netCarbonPerTick,
    fossilEmitters,
    cleanOffsetCount: sequestrationSites,
    zeroCarbonGenerators,
    sequestrationSites,
    sequestrationOffset: Number(sequestrationOffset.toFixed(2)),
    surgeMultiplier: surge.surgeMult,
    surgeLabel: surge.label,
    byCiv,
    vulnerableCoastalTiles,
    shieldedCoastalTiles,
    activeTideFloodedTiles,
    summary,
  };
  ctx.seaLevelReport = report;
  return report;
}
