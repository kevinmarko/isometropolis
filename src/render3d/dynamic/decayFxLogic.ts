/**
 * Pure classification and particle-budget logic for `DecayFx` (decayFx.ts):
 * animated 3D visuals for blighted buildings, broken-down/damaged structures,
 * abandoned/boarded-up lots, smoldering ruins, tile fires (`t.onFire > 0`),
 * and building burn-down collapse bursts.
 *
 * Kept Three.js-free so every rule is fast and deterministic to unit test.
 */
import type { Tile } from '../../types.ts';
import { isAbandonedLook } from '../../sim/vacancy.ts';

/** Blight level at which animated blight haze & motes begin (matches `neighborhoods.ts` blightedBuildingCount). */
export const BLIGHT_FX_THRESHOLD = 35;
/** Maximum visible decay/fire sites rendered per frame (closest / highest-priority first). */
export const MAX_DECAY_SITES = 48;
/** Duration (real seconds) of the ash-cloud & ember burst when a burning building collapses. */
export const COLLAPSE_BURST_SEC = 3.5;

export interface DecayFlags {
  /** Tile is actively burning (`t.onFire > 0`) without an overlapping CityIncident fire. */
  tileFire: boolean;
  /** 0..1 intensity of the tile fire. */
  fire01: number;
  /** 0..1 blight intensity (`0` below `BLIGHT_FX_THRESHOLD`, `1` at `blightLevel >= 100`). */
  blight01: number;
  /** 0..1 structural damage intensity (`0` at >= 45% HP, `1` near 0% HP). */
  damage01: number;
  /** Boarded-up / abandoned / closed lot (`isAbandonedLook(t)`). */
  abandoned: boolean;
  /** Active plague on this lot (`t.plagueTimer > 0`). */
  plague: boolean;
  /** Collapsed ruins (`t.structure === 'ruins'`). */
  ruins: boolean;
  /** Freshly burned or breached ruins (smolders with embers). */
  smolderingRuins: boolean;
  /** Sorting priority (higher = kept first when over `MAX_DECAY_SITES`). */
  priority: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Deterministic hash in [0, 1) for particle layout. */
export function decayHash(a: number, b: number, c: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Classifies a primary tile for `DecayFx`. Returns `null` when the tile needs no decay/fire animation.
 * `coveredByIncidentFire` should be true when `IncidentFx` is already rendering flames for this footprint.
 */
export function classifyDecayTile(
  t: Pick<
    Tile,
    | 'structure'
    | 'buildProgress'
    | 'onFire'
    | 'blightLevel'
    | 'hp'
    | 'maxHp'
    | 'vacantSince'
    | 'missingUtility'
    | 'plagueTimer'
    | 'terrain'
    | 'breached'
    | 'ruinKind'
  >,
  coveredByIncidentFire = false
): DecayFlags | null {
  const tileFire = t.onFire > 0 && !coveredByIncidentFire;
  const isRuins = t.structure === 'ruins' && t.ruinKind !== 'archaeological_park';
  const isBuilding =
    t.structure !== 'none' &&
    !isRuins &&
    t.structure !== 'road' &&
    t.structure !== 'rail_track' &&
    t.structure !== 'bridge' &&
    t.structure !== 'drawbridge' &&
    t.structure !== 'rail_bridge' &&
    t.structure !== 'canal' &&
    t.structure !== 'aqueduct' &&
    t.buildProgress >= 100;

  const fire01 = tileFire ? clamp01(0.42 + Math.min(t.onFire, 6) * 0.095) : 0;
  const rawBlight = isBuilding ? (t.blightLevel ?? 0) : 0;
  const blight01 =
    rawBlight >= BLIGHT_FX_THRESHOLD
      ? clamp01(0.15 + 0.85 * ((rawBlight - BLIGHT_FX_THRESHOLD) / (100 - BLIGHT_FX_THRESHOLD)))
      : 0;
  const damage01 =
    isBuilding && t.maxHp > 0 && t.hp < t.maxHp * 0.45
      ? clamp01(1 - Math.max(0, t.hp) / (t.maxHp * 0.45))
      : 0;
  const abandoned = isBuilding && isAbandonedLook(t as Tile);
  const plague = isBuilding && t.plagueTimer > 0;
  const smolderingRuins = isRuins && (t.terrain === 'scorched' || Boolean(t.breached) || t.onFire > 0);

  if (!tileFire && blight01 <= 0 && damage01 <= 0 && !abandoned && !isRuins) return null;

  let priority = 0;
  if (tileFire) priority += 100 + fire01 * 20;
  if (smolderingRuins) priority += 60;
  if (damage01 > 0) priority += 45 + damage01 * 15;
  if (blight01 > 0) priority += 30 + blight01 * 20;
  if (plague) priority += 25;
  if (abandoned) priority += 15;
  if (isRuins && !smolderingRuins) priority += 8;

  return {
    tileFire,
    fire01,
    blight01,
    damage01,
    abandoned,
    plague,
    ruins: isRuins,
    smolderingRuins,
    priority,
  };
}

/** Number of sickly smog/miasma puffs for a blighted building (scales smoothly from 3 to 7). */
export function blightPlumeCount(blight01: number): number {
  if (blight01 <= 0) return 0;
  return Math.round(3 + blight01 * 4);
}

/** Number of swarming blight motes / grime flecks orbiting a blighted building (4 to 9). */
export function blightMoteCount(blight01: number): number {
  if (blight01 <= 0) return 0;
  return Math.round(4 + blight01 * 5);
}

/** Number of crumbling smoke/dust puffs for a broken-down/damaged building (3 to 6). */
export function damageWispCount(damage01: number): number {
  if (damage01 <= 0) return 0;
  return Math.round(3 + damage01 * 3);
}

/** Short-circuit spark burst intensity in [0, 1] at time `t` for a broken-down building (triple-crackle burst). */
export function electricalSparkPulse(t: number, seed: number): number {
  const period = 1.3 + seed * 0.85;
  const local = ((t + seed * 7.3) % period + period) % period;
  // Triple-crackle burst spanning ~35% of the cycle so faults read clearly in live play & captures
  if (local < 0.13) return Math.sin((local / 0.13) * Math.PI);
  if (local > 0.17 && local < 0.3) return 0.88 * Math.sin(((local - 0.17) / 0.13) * Math.PI);
  if (local > 0.35 && local < 0.47) return 0.72 * Math.sin(((local - 0.35) / 0.12) * Math.PI);
  return 0;
}

/** Collapse burst progress in [0, 1] for an elapsed time `ageSec`, or -1 once finished. */
export function collapseBurstPhase(ageSec: number): number {
  if (ageSec < 0 || ageSec >= COLLAPSE_BURST_SEC) return -1;
  return ageSec / COLLAPSE_BURST_SEC;
}
