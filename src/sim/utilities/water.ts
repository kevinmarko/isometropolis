/**
 * Water supply & sewage (workstream B — see docs/features/utilities-overhaul.md §2 "Water" / "Sewage").
 *
 * - `waterSourceResidents` is summed into gridCrises' water supply (well / pump / treatment output).
 * - Water towers add a pressure buffer (`waterTowerBufferPct`) and stop Summer drawdown (`towersCoverCity`).
 * - Sewage outfalls contaminate nearby water (`Tile.waterContam`, 0-100); pumps lose output to it.
 * - Untreated sewage (`civ.sewageStress`) costs health / land value and raises the plague chance.
 *
 * Everything per tick is O(outfalls + contaminated tiles); the map is only rescanned once in a while.
 */
import type { Civilization, Tile, WorldContext } from '../../types.ts';
import { isCrisisEnabled } from '../crisisSettings.ts';
import { isIntakeWater } from './common.ts';

/** Final tuned numbers (see docs §7 "B — Water & Sewage results"). */
export const WATER_CFG = {
  wellResidents: 350,
  /** A well's output is halved when the pollution on its tile is above this. */
  wellPollutionLimit: 40,
  pumpResidents: 2500,
  treatmentResidents: 6000,
  desalinationResidents: 11000,
  towerSeedRadius: 6,
  sourceSeedRadius: 4,
  /** Each tower adds this much to supply (pressure buffer), up to `towerBufferCapPct`. */
  towerBufferPct: 10,
  towerBufferCapPct: 40,
  /** One tower holds off Summer drawdown for this many residents. */
  towerResidentsEach: 3000,
  outfallResidents: 3000,
  sewagePlantResidents: 9000,
  /** Outfall contamination: reach (tiles), peak at the outfall, and rise per tick (both fade with distance). */
  outfallRadius: 8,
  outfallPeak: 85,
  outfallRisePerTick: 3,
  /** Contamination lost per tick on every contaminated tile (slow). */
  decayPerTick: 0.2,
  /** Untreated sewage (Age II+, pop >= 60), each at 100% untreated. */
  sewageHealthMax: 7,
  sewagePlagueExtra: 2,
  sewageLandValueMax: 2,
  sewageMinPop: 60,
  /** The registry is rebuilt from the map this often (ticks), so edits made outside the tick are picked up. */
  rescanEveryTicks: 300,
} as const;

/** Max contamination of the open water orthogonally next to a 1x1 building (0 when none). */
export function intakeContamination(tiles: ReadonlyArray<ReadonlyArray<Tile>>, t: Tile): number {
  let m = 0;
  const ns = [tiles[t.y - 1]?.[t.x], tiles[t.y + 1]?.[t.x], tiles[t.y]?.[t.x - 1], tiles[t.y]?.[t.x + 1]];
  for (let i = 0; i < 4; i++) {
    const n = ns[i];
    if (n && isIntakeWater(n) && (n.waterContam ?? 0) > m) m = n.waterContam!;
  }
  return m;
}

/** Residents served by one finished water source on tile `t` (before the Utilities budget). */
export function waterSourceResidents(ctx: WorldContext, _civ: Civilization | null, t: Tile): number {
  switch (t.structure) {
    case 'water_well':
      return (t.pollution ?? 0) > WATER_CFG.wellPollutionLimit ? WATER_CFG.wellResidents / 2 : WATER_CFG.wellResidents;
    case 'water_pump': {
      const c = Math.min(100, intakeContamination(ctx.tiles, t));
      return Math.round(WATER_CFG.pumpResidents * (1 - c / 100));
    }
    case 'water_treatment':
      return WATER_CFG.treatmentResidents; // ignores contamination
    case 'desalination_plant':
      return WATER_CFG.desalinationResidents; // reverse-osmosis coastal supply, immune to river contam
    case 'water_tower':
      return 0; // pressure buffer only
    default:
      return 0;
  }
}

/** True for a pump whose intake water is contaminated (for the ledger's `contaminatedPumps`). */
export function isPumpContaminated(ctx: WorldContext, t: Tile): boolean {
  return t.structure === 'water_pump' && intakeContamination(ctx.tiles, t) >= 1;
}

/** Radius (tiles) a water source spreads `watered` over in the seeding BFS. */
export function waterSourceSeedRadius(st: Tile['structure']): number {
  if (st === 'water_tower' || st === 'desalination_plant') return WATER_CFG.towerSeedRadius;
  return WATER_CFG.sourceSeedRadius;
}

/** Pressure buffer (percent added to water supply) of `n` finished water towers. */
export function waterTowerBufferPct(n: number): number {
  return Math.min(WATER_CFG.towerBufferCapPct, Math.max(0, n) * WATER_CFG.towerBufferPct);
}

/** Enough towers (about 1 per 3,000 residents) to hold off Summer drawdown. */
export function towersCoverCity(towerCount: number, population: number): boolean {
  return towerCount >= 1 && towerCount * WATER_CFG.towerResidentsEach >= population;
}

/** Residents of wastewater one finished sewage building treats. */
export function sewageCapacityResidents(_ctx: WorldContext, _civ: Civilization | null, t: Tile): number {
  if (t.structure === 'sewage_outfall') return WATER_CFG.outfallResidents;
  if (t.structure === 'sewage_plant') return WATER_CFG.sewagePlantResidents;
  return 0;
}

// ---- contamination ------------------------------------------------------------------------------

interface ContamRegistry {
  tiles: Set<Tile>;
  lastTick: number;
  lastScan: number;
  /** Outfalls already spread this world tick (evaluateCitySystems runs 2+ times per tick). */
  spreadDone: Set<Tile>;
}
const REGISTRIES = new WeakMap<object, ContamRegistry>();

/** Seeds the contamination registry timestamp on freshly cloned tile grids so tick 0 does not prematurely decay. */
export function seedWaterContamRegistryTick(tiles: Tile[][], totalTicks: number, scan = false): void {
  const reg: ContamRegistry = { tiles: new Set(), lastTick: totalTicks, lastScan: totalTicks, spreadDone: new Set() };
  if (scan) {
    for (let y = 0; y < tiles.length; y++) {
      const row = tiles[y];
      for (let x = 0; x < row.length; x++) {
        if ((row[x].waterContam ?? 0) > 0) reg.tiles.add(row[x]);
      }
    }
  }
  REGISTRIES.set(tiles, reg);
}

function scanContaminated(ctx: WorldContext, reg: ContamRegistry): void {
  reg.tiles.clear();
  const rows = ctx.tiles;
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      if ((row[x].waterContam ?? 0) > 0) reg.tiles.add(row[x]);
    }
  }
  reg.lastScan = ctx.totalTicks;
}

function registryFor(ctx: WorldContext): ContamRegistry {
  let reg = REGISTRIES.get(ctx.tiles);
  if (!reg) {
    reg = { tiles: new Set(), lastTick: -1, lastScan: -1, spreadDone: new Set() };
    REGISTRIES.set(ctx.tiles, reg);
    scanContaminated(ctx, reg);
  } else if (ctx.totalTicks - reg.lastScan >= WATER_CFG.rescanEveryTicks || ctx.totalTicks < reg.lastScan) {
    scanContaminated(ctx, reg);
  }
  return reg;
}

function decayContamination(reg: ContamRegistry): void {
  for (const t of reg.tiles) {
    const v = (t.waterContam ?? 0) - WATER_CFG.decayPerTick;
    if (v <= 0.05) {
      t.waterContam = undefined;
      reg.tiles.delete(t);
    } else {
      t.waterContam = Math.round(v * 10) / 10;
    }
  }
}

function spreadFromOutfall(ctx: WorldContext, reg: ContamRegistry, o: Tile): void {
  const R = WATER_CFG.outfallRadius;
  const tiles = ctx.tiles;
  for (let dy = -R; dy <= R; dy++) {
    const row = tiles[o.y + dy];
    if (!row) continue;
    for (let dx = -R; dx <= R; dx++) {
      const t = row[o.x + dx];
      if (!t || !isIntakeWater(t)) continue;
      const d = Math.hypot(dx, dy);
      if (d > R) continue;
      const fade = 1 - d / (R + 1);
      const cap = WATER_CFG.outfallPeak * fade;
      const cur = t.waterContam ?? 0;
      if (cur >= cap) continue;
      t.waterContam = Math.round(Math.min(cap, cur + WATER_CFG.outfallRisePerTick * fade) * 10) / 10;
      reg.tiles.add(t);
    }
  }
}

// ---- untreated sewage -------------------------------------------------------------------------

/** 0..1: how much of the city's sewage goes untreated (Age II+, pop >= 60), off with the water crisis switch. */
function computeSewageStress(ctx: WorldContext, civ: Civilization): number {
  if (civ.era < 2 || civ.population < WATER_CFG.sewageMinPop) return 0;
  if (!isCrisisEnabled(ctx, 'waterPressure')) return 0;
  const pct = civ.utilityLedger?.sewage.untreatedPct ?? 0;
  return pct > 0 ? Math.min(1, pct / 100) : 0;
}

export function sewageHealthPenalty(civ: Civilization): number {
  return Math.round((civ.sewageStress ?? 0) * WATER_CFG.sewageHealthMax);
}

/** Multiplier on every plague / blight outbreak roll. */
export function sewagePlagueMult(civ: Civilization): number {
  return 1 + (civ.sewageStress ?? 0) * WATER_CFG.sewagePlagueExtra;
}

/** Land value points lost on the civ's homes (house, townhouse, villa, apartment). */
export function sewageLandValuePenalty(civ: Civilization, st: Tile['structure']): number {
  const stress = civ.sewageStress;
  if (!stress) return 0;
  return st === 'house' || st === 'townhouse' || st === 'villa' || st === 'apartment'
    ? stress * WATER_CFG.sewageLandValueMax
    : 0;
}

/** Per-tick water/sewage hook: outfall contamination, its slow decay, and the civ's untreated-sewage stress. */
export function tickWaterAndSewage(ctx: WorldContext, civ: Civilization, sources: ReadonlyArray<Tile>): void {
  const reg = registryFor(ctx);
  if (reg.lastTick !== ctx.totalTicks) {
    reg.lastTick = ctx.totalTicks;
    reg.spreadDone.clear();
    decayContamination(reg);
  }
  for (let i = 0; i < sources.length; i++) {
    const t = sources[i];
    if (t.structure === 'sewage_outfall' && t.buildProgress >= 80 && !reg.spreadDone.has(t)) {
      reg.spreadDone.add(t);
      spreadFromOutfall(ctx, reg, t);
    }
  }
  const stress = computeSewageStress(ctx, civ);
  civ.sewageStress = Math.round(stress * 100) / 100;
}
