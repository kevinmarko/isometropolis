import { getServiceStrength } from './serviceCapacity.ts';
import { getDepartmentBudgetMult, isMultiTile, isMultiTilePrimary } from './constants.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { evaluateFloodBarrierShield } from './canalsAndFlood.ts';
import { getActiveDisasterModifiers, stepTelegraphedDisasterTick } from './telegraphedDisasters.ts';
import { getSeaLevelSurgeProfile } from './seaLevel.ts';
import type {
  Civilization,
  Coord,
  EmergencyResponseMode,
  HazardResilienceReport,
  StructureType,
  Tile,
  WorldContext,
} from '../types.ts';

export interface EmergencyModeDef {
  id: EmergencyResponseMode;
  label: string;
  shortLabel: string;
  icon: string;
  baseUpkeepGold: number;
  summary: string;
}

export const EMERGENCY_MODE_ORDER: readonly EmergencyResponseMode[] = [
  'standby',
  'flood_mobilization',
  'quarantine_protocol',
  'fire_brigade_surge',
];

export const EMERGENCY_MODE_DEFS: Record<EmergencyResponseMode, EmergencyModeDef> = {
  standby: {
    id: 'standby',
    label: '🛡️ Standby Readiness',
    shortLabel: '🛡️ Standby',
    icon: '🛡️',
    baseUpkeepGold: 0,
    summary: 'Standard municipal readiness with zero emergency treasury upkeep.',
  },
  flood_mobilization: {
    id: 'flood_mobilization',
    label: '🌊 Floodwall & Sandbag Mobilization',
    shortLabel: '🌊 Flood Crews',
    icon: '🌊',
    baseUpkeepGold: 8,
    summary:
      'Deploys sandbag levees and pump crews: shields half of exposed lowland shore (+25% resilience) and halves storm surge inundation chance.',
  },
  quarantine_protocol: {
    id: 'quarantine_protocol',
    label: '☣️ Transit Quarantine Protocol',
    shortLabel: '☣️ Quarantine',
    icon: '☣️',
    baseUpkeepGold: 10,
    summary:
      'Screens crowded transit hubs: cuts epidemic risk by 65% and blocks transit-corridor plague contagion.',
  },
  fire_brigade_surge: {
    id: 'fire_brigade_surge',
    label: '🚒 Fire Brigade Surge',
    shortLabel: '🚒 Fire Surge',
    icon: '🚒',
    baseUpkeepGold: 9,
    summary:
      'Stations reserve engine companies around factories and power works, preventing uncovered industrial fires from cascading into substation grid outages.',
  },
};

export function isValidEmergencyResponseMode(v: unknown): v is EmergencyResponseMode {
  return (
    v === 'standby' ||
    v === 'flood_mobilization' ||
    v === 'quarantine_protocol' ||
    v === 'fire_brigade_surge'
  );
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function finiteOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function cloneHazardReport(report: HazardResilienceReport): HazardResilienceReport;
export function cloneHazardReport(
  report: HazardResilienceReport | undefined | null
): HazardResilienceReport | undefined;
export function cloneHazardReport(report: unknown): HazardResilienceReport | undefined;
export function cloneHazardReport(report: unknown): HazardResilienceReport | undefined {
  if (!report || typeof report !== 'object') return undefined;
  const r = report as Partial<HazardResilienceReport>;
  return {
    civId: Math.round(finiteOr(r.civId, 1)),
    emergencyMode: isValidEmergencyResponseMode(r.emergencyMode) ? r.emergencyMode : 'standby',
    floodResiliencePct: clamp(Math.round(finiteOr(r.floodResiliencePct, 100)), 0, 100),
    seawallProtectedTiles: Math.max(0, Math.round(finiteOr(r.seawallProtectedTiles, 0))),
    vulnerableLowlandTiles: Math.max(0, Math.round(finiteOr(r.vulnerableLowlandTiles, 0))),
    activeFloodedTiles: Math.max(0, Math.round(finiteOr(r.activeFloodedTiles, 0))),
    epidemicRiskPct: clamp(Math.round(finiteOr(r.epidemicRiskPct, 0)), 0, 100),
    activePlagueTiles: Math.max(0, Math.round(finiteOr(r.activePlagueTiles, 0))),
    substationOutageTicks: Math.max(0, Math.round(finiteOr(r.substationOutageTicks, 0))),
    mobilizationUpkeepGold: Math.max(0, Math.round(finiteOr(r.mobilizationUpkeepGold, 0))),
  };
}

/** Per-tick treasury upkeep of an emergency mode (0 for standby): base fee + 0.02 per resident. */
export function getEmergencyModeUpkeepGold(
  civ: Pick<Civilization, 'population'>,
  mode: EmergencyResponseMode | undefined
): number {
  if (!mode || mode === 'standby' || !isValidEmergencyResponseMode(mode)) return 0;
  return EMERGENCY_MODE_DEFS[mode].baseUpkeepGold + Math.round(Math.max(0, civ.population) * 0.02);
}

/**
 * Emergency crews only work while they are paid. Before this tick's hazards roll, any civ that can't cover its
 * mode's upkeep together with this tick's peaking-fuel bill (both are charged from the same treasury) stands its
 * crews down to Standby, so an unpaid mode never gives free flood, quarantine or fire-brigade protection.
 */
export function standDownUnpaidEmergencyModes(ctx: WorldContext): void {
  for (let i = 0; i < ctx.civs.length; i++) {
    const civ = ctx.civs[i];
    const mode = civ.emergencyMode;
    if (!civ.isAlive || !mode || mode === 'standby') continue;
    const upkeep = getEmergencyModeUpkeepGold(civ, mode);
    const fuel = Math.max(0, civ.utilityPeakReport?.peakingFuelCostGold ?? 0);
    if (civ.gold >= upkeep + fuel) continue;
    civ.emergencyMode = 'standby';
    if (civ.hazardReport) {
      civ.hazardReport.emergencyMode = 'standby';
      civ.hazardReport.mobilizationUpkeepGold = 0;
    }
    if (civ.id === ctx.chosenCivId) {
      ctx.addChronicle(
        `${EMERGENCY_MODE_DEFS[mode].label} stood down: the treasury can't cover its ${upkeep}🪙/t upkeep${fuel > 0 ? ` on top of ${fuel}🪙 peaking fuel` : ''}. Emergency dispatch is back on Standby.`,
        'warn',
        civ.capital ?? undefined
      );
    }
  }
}

const UPGRADABLE_CONTAGION_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'house',
  'townhouse',
  'villa',
  'apartment',
  'farm',
  'market',
  'tavern',
  'bank',
  'emporium',
  'office_tower',
  'workshop',
  'warehouse',
  'factory',
  'jazz_club',
  'izakaya_alley',
  'rooftop_bar',
  'karaoke_tower',
  'nightclub',
  'cabaret_theater',
  'night_market',
  'neon_casino',
  'pool_hall',
  'card_room',
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'department_store',
  'food_plant',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'business_park',
  'showroom',
  'data_center',
  'logistics_hub',
  'pharma_lab',
  'auto_plant',
]);

function isGridCascadeFireStructure(st: StructureType): boolean {
  return st === 'factory' || st === 'power_plant' || st === 'substation';
}

/**
 * True when `t` is a low-lying (`elevation === 1`) land tile within Chebyshev distance <= 2
 * of coastal or river water (`terrain === 'water' || terrain === 'deep_water'`).
 */
function isVulnerableLowlandTile(tiles: Tile[][], t: Tile, reachBonus = 0, allowElev2AtEdge = false): boolean {
  if (t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'lava') return false;
  if (t.elevation === 0 || t.elevation > (allowElev2AtEdge ? 2 : 1)) return false;

  const h = tiles.length;
  const rad = t.elevation === 2 ? 1 : 2 + Math.max(0, reachBonus);
  const minY = Math.max(0, t.y - rad);
  const maxY = Math.min(h - 1, t.y + rad);
  for (let ny = minY; ny <= maxY; ny++) {
    const row = tiles[ny];
    if (!row) continue;
    const minX = Math.max(0, t.x - rad);
    const maxX = Math.min(row.length - 1, t.x + rad);
    for (let nx = minX; nx <= maxX; nx++) {
      const nt = row[nx];
      if (nt.terrain === 'water' || nt.terrain === 'deep_water') {
        return true;
      }
    }
  }
  return false;
}

interface LocalFloodProtection {
  protected: boolean;
  byQuayOrCanal: boolean;
}

/**
 * Evaluates local engineered & natural watershed flood defenses around `(x, y)`:
 * - Completed `quay` or `canal` within Chebyshev radius <= 3
 * - Completed `poseidon_harbor` within Chebyshev radius <= 6
 * - At least 2 upland `forest` watershed tiles (`elevation >= 2 && terrain === 'forest'`) within radius <= 4
 */
function inspectLocalFloodProtection(tiles: Tile[][], x: number, y: number): LocalFloodProtection {
  const h = tiles.length;

  // 1. Quay / Canal / Seawall / Flood Dam barrier check
  const barrier = evaluateFloodBarrierShield(tiles, x, y);
  if (barrier.protected) {
    return { protected: true, byQuayOrCanal: true };
  }

  const minY3 = Math.max(0, y - 3);
  const maxY3 = Math.min(h - 1, y + 3);
  for (let ny = minY3; ny <= maxY3; ny++) {
    const row = tiles[ny];
    if (!row) continue;
    const minX3 = Math.max(0, x - 3);
    const maxX3 = Math.min(row.length - 1, x + 3);
    for (let nx = minX3; nx <= maxX3; nx++) {
      const s = row[nx];
      if (s.buildProgress >= 100 && (s.structure === 'quay' || s.structure === 'canal')) {
        return { protected: true, byQuayOrCanal: true };
      }
    }
  }

  // 2. Upland forest watershed retention check (>= 2 tiles within Chebyshev r <= 4)
  let watershedForests = 0;
  const minY4 = Math.max(0, y - 4);
  const maxY4 = Math.min(h - 1, y + 4);
  for (let ny = minY4; ny <= maxY4; ny++) {
    const row = tiles[ny];
    if (!row) continue;
    const minX4 = Math.max(0, x - 4);
    const maxX4 = Math.min(row.length - 1, x + 4);
    for (let nx = minX4; nx <= maxX4; nx++) {
      const s = row[nx];
      if (s.elevation >= 2 && s.terrain === 'forest') {
        watershedForests++;
        if (watershedForests >= 2) {
          return { protected: true, byQuayOrCanal: false };
        }
      }
    }
  }

  // 3. Poseidon Grand Harbor breakwater check (Chebyshev r <= 6)
  const minY6 = Math.max(0, y - 6);
  const maxY6 = Math.min(h - 1, y + 6);
  for (let ny = minY6; ny <= maxY6; ny++) {
    const row = tiles[ny];
    if (!row) continue;
    const minX6 = Math.max(0, x - 6);
    const maxX6 = Math.min(row.length - 1, x + 6);
    for (let nx = minX6; nx <= maxX6; nx++) {
      const s = row[nx];
      if (s.buildProgress >= 100 && s.structure === 'poseidon_harbor') {
        return { protected: true, byQuayOrCanal: false };
      }
    }
  }

  return { protected: false, byQuayOrCanal: false };
}

function hasCompletedHospitalWithin(tiles: Tile[][], x: number, y: number, radius: number): boolean {
  const h = tiles.length;
  const minY = Math.max(0, y - radius);
  const maxY = Math.min(h - 1, y + radius);
  for (let ny = minY; ny <= maxY; ny++) {
    const row = tiles[ny];
    if (!row) continue;
    const minX = Math.max(0, x - radius);
    const maxX = Math.min(row.length - 1, x + radius);
    for (let nx = minX; nx <= maxX; nx++) {
      const s = row[nx];
      if (s.structure === 'hospital' && s.buildProgress >= 100) {
        return true;
      }
    }
  }
  return false;
}

// --- Transit contagion tuning (stepCascadingDisastersTick section 2) ---

/** Per-tick chance a crowded line carries plague from an infected station area (it was 0.42 / 0.18). */
export const CONTAGION_SPREAD_CHANCE = 0.12;
export const CONTAGION_SPREAD_CHANCE_CLINICS = 0.05;
/** A line only carries contagion when it is flagged overcrowded or running at >= this peak load. */
export const CONTAGION_CROWDED_LOAD_PCT = 95;
/** A completed hospital this close (Chebyshev) to either station contains the outbreak (it was 5, destination only). */
export const CONTAGION_HOSPITAL_RADIUS = 8;
/** Spreads one outbreak can make before it burns out. */
export const CONTAGION_MAX_SPREADS_PER_OUTBREAK = 2;
/** Ticks after an outbreak burns out before transit can start a new one for that civ. */
export const CONTAGION_COOLDOWN_TICKS = 48;

export function normalizeContagionCounter(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}

function isContagionCrowdedLine(line: { overcrowded?: boolean; peakLoadPct?: number }): boolean {
  return Boolean(line.overcrowded) || (line.peakLoadPct ?? 0) >= CONTAGION_CROWDED_LOAD_PCT;
}

function hasPlagueNearCoord(tiles: Tile[][], c: Coord, civId: number, radius: number): boolean {
  const h = tiles.length;
  const minY = Math.max(0, c.y - radius);
  const maxY = Math.min(h - 1, c.y + radius);
  for (let ny = minY; ny <= maxY; ny++) {
    const row = tiles[ny];
    if (!row) continue;
    const minX = Math.max(0, c.x - radius);
    const maxX = Math.min(row.length - 1, c.x + radius);
    for (let nx = minX; nx <= maxX; nx++) {
      const s = row[nx];
      if (s.plagueTimer > 0 && (s.ownerCivId === civId || s.ownerCivId === null)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Evaluates a civilization's coastal/riverfront flood resilience, epidemic contagion risk,
 * substation fire-cascade outage status, and emergency mobilization upkeep.
 *
 * Operates strictly on `opts.civOwnedTiles` when supplied so callers inside `evaluateCitySystems`
 * incur zero extra 256x256 map scans.
 */
export function evaluateHazardResilience(
  ctx: WorldContext,
  civ: Civilization,
  opts?: { civOwnedTiles?: ReadonlyArray<Tile> }
): HazardResilienceReport {
  const emergencyMode: EmergencyResponseMode = isValidEmergencyResponseMode(civ.emergencyMode)
    ? civ.emergencyMode
    : 'standby';
  const disastersOn = isCrisisEnabled(ctx, 'disasters');

  let vulnerableLowlandTiles = 0;
  let locallyProtectedLowlandTiles = 0;
  let activeFloodedTiles = 0;
  let activePlagueTiles = 0;
  let hospitalCount = 0;

  const visitOwnedTile = (t: Tile): void => {
    if (t.ownerCivId !== civ.id) return;
    if (disastersOn) {
      if ((t.floodTimer ?? 0) > 0) activeFloodedTiles++;
      if (t.plagueTimer > 0) activePlagueTiles++;
    }
    if (
      t.structure === 'hospital' &&
      t.buildProgress >= 100 &&
      (!isMultiTile(t) || isMultiTilePrimary(t))
    ) {
      hospitalCount++;
    }
    if (isVulnerableLowlandTile(ctx.tiles, t)) {
      vulnerableLowlandTiles++;
      if (inspectLocalFloodProtection(ctx.tiles, t.x, t.y).protected) {
        locallyProtectedLowlandTiles++;
      }
    }
  };

  if (opts?.civOwnedTiles !== undefined) {
    const owned = opts.civOwnedTiles;
    for (let i = 0; i < owned.length; i++) {
      visitOwnedTile(owned[i]);
    }
  } else {
    const rows = ctx.tiles;
    for (let y = 0; y < rows.length; y++) {
      const row = rows[y];
      for (let x = 0; x < row.length; x++) {
        visitOwnedTile(row[x]);
      }
    }
  }

  let seawallProtectedTiles = locallyProtectedLowlandTiles;
  let floodResiliencePct = 100;
  if (vulnerableLowlandTiles > 0) {
    const basePct = Math.round((locallyProtectedLowlandTiles / vulnerableLowlandTiles) * 100);
    if (emergencyMode === 'flood_mobilization') {
      const exposed = Math.max(0, vulnerableLowlandTiles - locallyProtectedLowlandTiles);
      const mobilizedShielded = Math.ceil(exposed * 0.5);
      seawallProtectedTiles = Math.min(
        vulnerableLowlandTiles,
        locallyProtectedLowlandTiles + mobilizedShielded
      );
      const shieldedPct = Math.round((seawallProtectedTiles / vulnerableLowlandTiles) * 100);
      floodResiliencePct = clamp(Math.max(shieldedPct, basePct + 25), 0, 100);
    } else {
      floodResiliencePct = clamp(basePct, 0, 100);
    }
  }

  let epidemicRiskPct = 0;
  if (disastersOn) {
    let overcrowdedLines = 0;
    const transitLines = ctx.transitLines ?? [];
    for (let i = 0; i < transitLines.length; i++) {
      const tl = transitLines[i];
      if (tl.civId !== civ.id) continue;
      if (tl.serviceKind === 'freight' || tl.mode === 'freight_rail' || tl.mode === 'tour_bus') continue;
      if (isContagionCrowdedLine(tl)) {
        overcrowdedLines++;
      }
    }

    const eduHealthMult = getDepartmentBudgetMult(civ, 'educationHealth', 'health'); // [review-fix]
    // Crowding counts up to 3 lines: a big transit network is not a bigger epidemic by itself
    const rawRisk = Math.min(3, overcrowdedLines) * 22 + activePlagueTiles * 24;
    const hospitalRelief = hospitalCount * 14 * eduHealthMult;
    const afterHospitals = Math.max(0, rawRisk - hospitalRelief);
    const budgetRiskMult = 1 - (eduHealthMult - 1) * 0.6; // 1.3x at 50% budget, 1.0x at 100%, 0.7x at 150%
    const clinicsMult = civ.ordinances?.free_clinics ? 0.65 : 1.0;
    const preQuarantineRisk = clamp(afterHospitals * budgetRiskMult * clinicsMult, 0, 100);
    const quarantineMult = emergencyMode === 'quarantine_protocol' ? 0.35 : 1.0; // -65% under quarantine_protocol
    epidemicRiskPct = clamp(Math.round(preQuarantineRisk * quarantineMult), 0, 100);
  }

  const substationOutageTicks = disastersOn
    ? Math.max(0, Math.round(civ.substationOutageTicks ?? 0))
    : 0;

  const mobilizationUpkeepGold = disastersOn ? getEmergencyModeUpkeepGold(civ, emergencyMode) : 0;

  const report: HazardResilienceReport = {
    civId: civ.id,
    emergencyMode,
    floodResiliencePct,
    seawallProtectedTiles,
    vulnerableLowlandTiles,
    activeFloodedTiles,
    epidemicRiskPct,
    activePlagueTiles,
    substationOutageTicks,
    mobilizationUpkeepGold,
  };
  civ.hazardReport = report;
  return report;
}

// --- Natural coastal storms (the storm half of Storm Surge & River Inundation) ---

/** No natural storms in a realm's first ticks, so a new city can settle before its shore is tested. */
export const NATURAL_STORM_GRACE_TICKS = 36;
/** Per-tick chance a natural storm forms while none is active (~one storm per 60-70 ticks). */
export const NATURAL_STORM_CHANCE_PER_TICK = 1 / 60;
/** Ticks a natural storm lasts. Stored as `expiresAtTick` so headless runs (no stepRealtime) still end it. */
export const NATURAL_STORM_TICKS = 6;
const NATURAL_STORM_RADIUS = 4.5;
const NATURAL_STORM_SEARCH_RADIUS = 12;
/** Real seconds per sim tick at 1x (main.ts), so the storm's visual duration matches its tick lifetime. */
const SECONDS_PER_TICK = 1.35;

/**
 * Deterministic [0, 1) roll keyed on the tick and a salt. Natural storms use this instead of `ctx.rng`, so
 * adding them leaves the main RNG stream (and every seeded run's other rolls) unchanged.
 */
function stormRoll(tick: number, salt: number): number {
  let h = (Math.imul(tick | 0, 374761393) + Math.imul(salt | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function isNaturalStorm(w: { type: string; expiresAtTick?: number }): boolean {
  return w.type === 'storm' && typeof w.expiresAtTick === 'number';
}

/**
 * Expires natural storms whose tick lifetime is over and, gated by the `disasters` crisis switch, occasionally
 * forms a new one over a vulnerable stretch of some realm's shoreline near one of its towns.
 */
export function stepNaturalStormsTick(ctx: WorldContext): void {
  const tick = ctx.totalTicks ?? 0;
  if (ctx.weather.some((w) => isNaturalStorm(w) && (w.expiresAtTick as number) <= tick)) {
    ctx.weather = ctx.weather.filter((w) => !isNaturalStorm(w) || (w.expiresAtTick as number) > tick);
  }
  if (!isCrisisEnabled(ctx, 'disasters')) {
    if (ctx.weather.some(isNaturalStorm)) ctx.weather = ctx.weather.filter((w) => !isNaturalStorm(w));
    return;
  }
  if (tick < NATURAL_STORM_GRACE_TICKS) return;
  if (ctx.weather.some(isNaturalStorm)) return;
  if (stormRoll(tick, 1) >= NATURAL_STORM_CHANCE_PER_TICK) return;

  const towns: { civ: Civilization; c: Coord }[] = [];
  for (const civ of ctx.civs) {
    if (!civ.isAlive) continue;
    for (const c of civ.cities) towns.push({ civ, c });
  }
  if (towns.length === 0) return;
  const town = towns[Math.min(towns.length - 1, Math.floor(stormRoll(tick, 2) * towns.length))];

  const rows = ctx.tiles;
  const candidates: Tile[] = [];
  const r = NATURAL_STORM_SEARCH_RADIUS;
  for (let y = Math.max(0, town.c.y - r); y <= Math.min(rows.length - 1, town.c.y + r); y++) {
    const row = rows[y];
    for (let x = Math.max(0, town.c.x - r); x <= Math.min(row.length - 1, town.c.x + r); x++) {
      if (isVulnerableLowlandTile(rows, row[x])) candidates.push(row[x]);
    }
  }
  if (candidates.length === 0) return;
  const eye = candidates[Math.min(candidates.length - 1, Math.floor(stormRoll(tick, 3) * candidates.length))];

  const duration = NATURAL_STORM_TICKS * SECONDS_PER_TICK;
  ctx.weather.push({
    id: ctx.nextId(),
    type: 'storm',
    x: eye.x + 0.5,
    y: eye.y + 0.5,
    vx: (stormRoll(tick, 4) - 0.5) * 0.3,
    vy: (stormRoll(tick, 5) - 0.5) * 0.3,
    radius: NATURAL_STORM_RADIUS,
    duration,
    maxDuration: duration,
    expiresAtTick: tick + NATURAL_STORM_TICKS,
  });
  if (town.civ.id === ctx.chosenCivId) {
    ctx.addChronicle(
      `🌀 A coastal storm is battering the shore near (${eye.x}, ${eye.y}): unprotected lowlands may flood. Quays, canals and Flood Crews hold the water back.`,
      'warn',
      { x: eye.x, y: eye.y }
    );
  }
}

export interface StepCascadingDisastersOpts {
  /** Hint set by `stepElementsTick` when it already cleared `t.floodTimer` in relaxed mode. */
  tilesFloodCleared?: boolean;
  /** Hint set by `stepElementsTick` listing active burning industrial/utility tiles from its shared scan. */
  burningTiles?: ReadonlyArray<Tile>;
}

/**
 * Advances Wave 3 cascading hazards by one simulation tick:
 * 1. Storm Surge & River Inundation inside active `storm` / `tornado` discs vs. Quay/Canal/Harbor/Watershed shields
 * 2. Overcrowded passenger TransitLine plague contagion vs. Hospital / Quarantine Protocol containment
 * 3. Uncovered Factory / Power Plant / Substation fire -> Substation Grid Outage cascade
 */
export function stepCascadingDisastersTick(
  ctx: WorldContext,
  opts?: StepCascadingDisastersOpts
): void {
  stepNaturalStormsTick(ctx);
  stepTelegraphedDisasterTick(ctx);
  if (!isCrisisEnabled(ctx, 'disasters')) {
    if (!opts?.tilesFloodCleared) {
      const rows = ctx.tiles;
      for (let y = 0; y < rows.length; y++) {
        const row = rows[y];
        for (let x = 0; x < row.length; x++) {
          if ((row[x].floodTimer ?? 0) > 0) {
            row[x].floodTimer = 0;
          }
        }
      }
    }
    for (let i = 0; i < ctx.civs.length; i++) {
      const civ = ctx.civs[i];
      civ.substationOutageTicks = 0;
      civ.contagionOutbreakSpreads = 0;
      civ.contagionCooldownTicks = 0;
      if (civ.hazardReport) {
        civ.hazardReport.activeFloodedTiles = 0;
        civ.hazardReport.activePlagueTiles = 0;
        civ.hazardReport.epidemicRiskPct = 0;
        civ.hazardReport.substationOutageTicks = 0;
        civ.hazardReport.mobilizationUpkeepGold = 0;
      }
    }
    return;
  }

  standDownUnpaidEmergencyModes(ctx);

  // Track which civs already had an active outage prior to this tick's decrement (to avoid chronicle spam)
  const hadPriorOutage = new Set<number>();
  for (let i = 0; i < ctx.civs.length; i++) {
    const civ = ctx.civs[i];
    const prev = civ.substationOutageTicks ?? 0;
    if (prev > 0) hadPriorOutage.add(civ.id);
    civ.substationOutageTicks = Math.max(0, prev - 1);
  }

  // 1. Storm Surge & River Inundation (bounded strictly to active storm/tornado discs)
  const rows = ctx.tiles;
  const mapH = rows.length;
  let structureDestroyed = false;
  const inundatedThisTick = new Set<number>();
  const seaCm = ctx.seaLevelCm ?? 0;
  const surge = getSeaLevelSurgeProfile(seaCm);
  const allowElev2AtEdge = seaCm >= 100;

  for (let wi = 0; wi < ctx.weather.length; wi++) {
    const w = ctx.weather[wi];
    if ((w.type !== 'storm' && w.type !== 'tornado') || w.duration <= 0) continue;

    const minX = Math.max(0, Math.floor(w.x - w.radius - 1));
    const maxX = Math.min((rows[0]?.length ?? 0) - 1, Math.ceil(w.x + w.radius + 1));
    const minY = Math.max(0, Math.floor(w.y - w.radius - 1));
    const maxY = Math.min(mapH - 1, Math.ceil(w.y + w.radius + 1));

    for (let y = minY; y <= maxY; y++) {
      const row = rows[y];
      if (!row) continue;
      for (let x = minX; x <= maxX; x++) {
        const dx = Math.min(Math.abs(x - w.x), Math.abs(x + 0.5 - w.x));
        const dy = Math.min(Math.abs(y - w.y), Math.abs(y + 0.5 - w.y));
        const dist = Math.hypot(dx, dy);
        if (dist > w.radius + 0.75) continue;

        const t = row[x];
        if (!isVulnerableLowlandTile(rows, t, w.type === 'storm' ? surge.reachBonus : 0, w.type === 'storm' && allowElev2AtEdge)) continue;

        const prot = inspectLocalFloodProtection(rows, x, y);
        if (prot.protected) {
          if (prot.byQuayOrCanal || (t.floodTimer ?? 0) > 0) {
            t.floodTimer = 0;
          }
          continue;
        }

        const owner = t.ownerCivId !== null ? ctx.getCiv(t.ownerCivId) : undefined;
        const mobilized = owner?.emergencyMode === 'flood_mobilization';
        const dMods = owner ? getActiveDisasterModifiers(ctx, owner.id) : undefined;
        const isTornadoCore =
          w.type === 'tornado' && dist <= Math.max(1.5, w.radius * 0.75);
        const baseChance = isTornadoCore ? 1.0 : w.type === 'tornado' ? 0.6 : 0.45;
        const chance = (mobilized ? baseChance * 0.5 : baseChance) * (dMods ? Math.min(2.0, dMods.floodDamageMult) : 1);
        const shouldFlood =
          chance >= 1.0
            ? true
            : (isNaturalStorm(w) ? stormRoll(ctx.totalTicks ?? 0, 100 + y * 4096 + x) : ctx.rng()) <
              chance;
        if (!shouldFlood) continue;

        t.floodTimer = Math.max(t.floodTimer ?? 0, 3 + (w.type === 'storm' ? surge.durationBonus : 0));
        ctx.markTileDirty?.(x, y);

        const key = y * 4096 + x;
        if (
          !inundatedThisTick.has(key) &&
          t.structure !== 'none' &&
          t.structure !== 'ruins' &&
          t.structure !== 'quay' &&
          t.structure !== 'canal' &&
          t.blessedTimer <= 0
        ) {
          inundatedThisTick.add(key);
          const dmg = Math.max(1, Math.round(6 * (dMods?.floodDamageMult ?? 1)));
          t.hp -= dmg;
          if (t.hp <= 0) {
            ctx.destroyStructureAt(x, y, true);
            structureDestroyed = true;
          }
        }
      }
    }
  }

  if (structureDestroyed) {
    ctx.recalculatePopAndCap();
  }

  // 2. Transit Contagion vs. Hospital / Quarantine Containment.
  // An outbreak is an occasional, self-limiting event: at most one spread per civ per tick, at most
  // CONTAGION_MAX_SPREADS_PER_OUTBREAK spreads, one chronicle headline, and once the civ's plague clears (or
  // the cap is hit) the outbreak burns out and no new one can start for CONTAGION_COOLDOWN_TICKS.
  const coolingDown = new Set<number>();
  for (let i = 0; i < ctx.civs.length; i++) {
    const civ = ctx.civs[i];
    const cooldown = normalizeContagionCounter(civ.contagionCooldownTicks);
    const spreads = normalizeContagionCounter(civ.contagionOutbreakSpreads);
    if (cooldown > 0) {
      civ.contagionCooldownTicks = cooldown - 1;
      coolingDown.add(civ.id);
    }
    if (
      spreads > 0 &&
      (spreads >= CONTAGION_MAX_SPREADS_PER_OUTBREAK || (civ.hazardReport?.activePlagueTiles ?? 0) === 0)
    ) {
      civ.contagionOutbreakSpreads = 0;
      civ.contagionCooldownTicks = CONTAGION_COOLDOWN_TICKS;
      coolingDown.add(civ.id);
    }
  }
  const spreadThisTick = new Set<number>();
  const transitLines = ctx.transitLines ?? [];
  for (let li = 0; li < transitLines.length; li++) {
    const line = transitLines[li];
    if (line.serviceKind === 'freight' || line.mode === 'freight_rail' || line.mode === 'tour_bus') continue;
    if (!isContagionCrowdedLine(line)) continue;

    const civ = ctx.getCiv(line.civId);
    if (!civ || !civ.isAlive) continue;
    if (spreadThisTick.has(civ.id)) continue;
    if (civ.emergencyMode === 'quarantine_protocol') continue;
    if (coolingDown.has(civ.id)) continue;

    const endpoints: ReadonlyArray<readonly [Coord, Coord]> = [
      [line.from, line.to],
      [line.to, line.from],
    ];

    for (let ei = 0; ei < endpoints.length; ei++) {
      const [src, dst] = endpoints[ei];
      if (!hasPlagueNearCoord(rows, src, civ.id, 2)) continue;
      // A hospital covering either station screens riders before they board or as they arrive
      if (hasCompletedHospitalWithin(rows, src.x, src.y, CONTAGION_HOSPITAL_RADIUS)) continue;
      if (hasCompletedHospitalWithin(rows, dst.x, dst.y, CONTAGION_HOSPITAL_RADIUS)) continue;

      const spreadProb = civ.ordinances?.free_clinics
        ? CONTAGION_SPREAD_CHANCE_CLINICS
        : CONTAGION_SPREAD_CHANCE;
      if (ctx.rng() >= spreadProb) continue;

      const candidates: Tile[] = [];
      const minY = Math.max(0, dst.y - 2);
      const maxY = Math.min(mapH - 1, dst.y + 2);
      for (let ny = minY; ny <= maxY; ny++) {
        const row = rows[ny];
        if (!row) continue;
        const minX = Math.max(0, dst.x - 2);
        const maxX = Math.min(row.length - 1, dst.x + 2);
        for (let nx = minX; nx <= maxX; nx++) {
          const nt = row[nx];
          if (nt.ownerCivId !== civ.id && nt.ownerCivId !== null) continue;
          if (nt.buildProgress < 100 || nt.blessedTimer > 0 || nt.plagueTimer > 0) continue;
          if (!UPGRADABLE_CONTAGION_STRUCTURES.has(nt.structure)) continue;
          if (hasCompletedHospitalWithin(rows, nx, ny, 5)) continue;
          candidates.push(nt);
        }
      }

      if (candidates.length > 0) {
        const idx =
          candidates.length === 1 ? 0 : Math.floor(ctx.rng() * candidates.length);
        const victim = candidates[idx];
        victim.plagueTimer = 4;
        ctx.markTileDirty?.(victim.x, victim.y);
        spreadThisTick.add(civ.id);
        const prevSpreads = normalizeContagionCounter(civ.contagionOutbreakSpreads);
        civ.contagionOutbreakSpreads = prevSpreads + 1;
        if (prevSpreads === 0) {
          // One headline per outbreak, not one per spread
          const lineName = line.name ?? `${line.mode.toUpperCase()} line`;
          ctx.addChronicle(
            `Plague outbreak: overcrowded ${lineName} carried plague to (${victim.x}, ${victim.y}) in ${civ.name}! Build a Hospital near its stations or enact Quarantine Protocol.`,
            'warn',
            { x: victim.x, y: victim.y }
          );
        }
        break;
      }
    }
  }

  // 3. Industrial Fire -> Substation Outage Cascade
  const triggeredCivs = new Set<number>();
  const handleBurningTile = (t: Tile): void => {
    // Contained when a fire station reaches it at half strength or more (an overloaded one responds too late).
    if (t.onFire <= 0 || t.ownerCivId === null) return;
    if (t.fireCoverage && getServiceStrength(ctx, 'fire', t.x, t.y) >= 50) return;
    if (!isGridCascadeFireStructure(t.structure)) return;
    if (triggeredCivs.has(t.ownerCivId)) return;

    const civ = ctx.getCiv(t.ownerCivId);
    if (!civ || !civ.isAlive) return;
    if (civ.emergencyMode === 'fire_brigade_surge') return;
    if (getActiveDisasterModifiers(ctx, civ.id).blockSubstationCascade) return;

    triggeredCivs.add(civ.id);
    civ.substationOutageTicks = Math.max(civ.substationOutageTicks ?? 0, 3);
    if (!hadPriorOutage.has(civ.id)) {
      ctx.addChronicle(
        `Uncontained ${t.structure.replace('_', ' ')} blaze at (${t.x}, ${t.y}) tripped ${civ.name}'s substation relays (-18% grid capacity)!`,
        'urgent',
        { x: t.x, y: t.y }
      );
    }
  };

  if (opts?.burningTiles !== undefined) {
    const burning = opts.burningTiles;
    for (let i = 0; i < burning.length; i++) {
      handleBurningTile(burning[i]);
    }
  } else {
    for (let y = 0; y < mapH; y++) {
      const row = rows[y];
      for (let x = 0; x < row.length; x++) {
        const t = row[x];
        if (t.onFire > 0) {
          handleBurningTile(t);
        }
      }
    }
  }
}
