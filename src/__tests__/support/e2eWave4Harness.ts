/**
 * Shared opaque-box E2E test harness for Wave 4
 * (Citizen Lifepaths, Skilled Labor & Demographics; Tourism, Archaeology & Nightlife).
 *
 * Strictly opaque-box: imports ONLY public simulation/UI entry points and types.
 * Never imports `src/sim/workforce.ts`, `src/sim/tourism.ts`, or internal helpers
 * of `citySystems.ts`, `trafficSolver.ts`, or `civAi.ts`.
 * Never accesses `.year` or `.month` on world/sim state (`paceYear`/`paceMonth`/`totalTicks` only).
 */
import { expect } from 'vitest';
import type { CitySystemsReport } from '../../sim/citySystems.ts';
import {
  STRUCTURE_DEFS,
  getFixedMultiTileDims,
  getStructureZoneCategory,
  isMultiTile2x2,
} from '../../sim/constants.ts';
import { WorldState, type ToolApplyOutcome } from '../../sim/engine.ts';
import type {
  Civilization,
  Coord,
  ElevationLevel,
  EraId,
  MapPreset,
  RoadStyle,
  StructureType,
  TerrainType,
  Tile,
  ToolId,
  WorldSnapshot,
} from '../../types.ts';
import { HudView } from '../../ui/hud.ts';
import { ModalsController, type ModalsDependencies } from '../../ui/modals.ts';
import { yieldToEventLoop } from './eventLoop.ts';
import { isEventVenue } from '../../sim/events.ts';

// ---------------------------------------------------------------------------
// Opaque-Box Contract Interfaces (mirrored from PROJECT.md § Interface Contracts)
// ---------------------------------------------------------------------------

export interface StaffingBottleneckEntryContract {
  structure: StructureType;
  buildingCount: number;
  requiredScholars: number;
  assignedScholars: number;
  requiredArtisans: number;
  assignedArtisans: number;
  staffingRatio: number;
  bottlenecked: boolean;
}

export interface WorkforceTiersContract {
  laborers: number;
  artisans: number;
  scholarsEngineers: number;
  artisanCapacity: number;
  scholarCapacity: number;
  artisanSharePct: number;
  scholarSharePct: number;
  staffingBottlenecks: StaffingBottleneckEntryContract[];
  highEraStaffingMult: number;
  migratedArtisans?: number;
  migratedScholars?: number;
  universitiesCount?: number;
  academiesCount?: number;
}

export interface DistrictDemographicSummaryContract {
  districtId: number;
  districtName: string;
  population: number;
  cohorts: {
    youth: number;
    workingAge: number;
    seniors: number;
  };
  seniorSharePct: number;
  avgCohortAgeYears: number;
  schoolDemandFactor: number;
  seniorCareDemandFactor: number;
  hospitalAccessPct: number;
  parkAccessPct: number;
  transitAccessPct: number;
}

export interface DemographicsReportContract {
  youth: number;
  workingAge: number;
  seniors: number;
  youthSharePct: number;
  workingSharePct: number;
  seniorSharePct: number;
  avgCohortAgeYears: number;
  schoolDemandFactor: number;
  seniorCareDemandFactor: number;
  hospitalAccessPct: number;
  parkAccessPct: number;
  transitAccessPct: number;
  pensionCostGold: number;
  netPensionBalanceGold: number;
  agingAccumulator?: number;
  districtCohorts?: DistrictDemographicSummaryContract[];
}

export interface MigrationReportContract {
  brainDrainOut: number;
  talentInflow: number;
  netSkilledDelta: number;
  pushScore: number;
  pullScore: number;
  drivers: string[];
}

export type ArtifactThemeContract =
  | 'ancient_solar'
  | 'sunken_maritime'
  | 'arcane_astral'
  | 'imperial_civic';

export interface ArchaeologicalArtifactContract {
  id: string;
  name: string;
  theme: ArtifactThemeContract;
  source: 'ruins' | 'tunnel';
  discoveredTick: number;
  originTile?: Coord;
  slottedAt?: { x: number; y: number; structure: 'museum' | 'art_museum' | 'natural_history_museum' | 'cathedral' };
}

export interface CurationSlotSummaryContract {
  x: number;
  y: number;
  structure: 'museum' | 'art_museum' | 'natural_history_museum' | 'cathedral';
  capacity: number;
  slottedArtifactIds: string[];
  activeThemeSet: ArtifactThemeContract | null;
  setBonusActive: boolean;
  tourismBonus: number;
  loreBonus: number;
  faithBonus: number;
  lvBonus: number;
}

export interface CurationStateContract {
  artifacts: ArchaeologicalArtifactContract[];
  slots: CurationSlotSummaryContract[];
  activeSetCount: number;
  totalTourismBonus: number;
  totalLoreBonus: number;
  totalFaithBonus: number;
  tunnelTilesExcavated?: number;
  lastTunnelArtifactTileCount?: number;
}

export interface EventSurgeVenueContract {
  x: number;
  y: number;
  structure: 'stadium' | 'opera_house';
  phase: 'event' | 'post_event_surge' | 'idle';
  ticksRemaining: number;
  roadSurgeLoad: number;
  transitRidershipBoost: number;
}

export interface TourismReportContract {
  visitorsTotal: number;
  arrivalsByGateway: {
    ferry: number;
    grandCentral: number;
    highway: number;
    airdock: number;
  };
  culturalAppealScore: number;
  curationSetCount: number;
  heritageBoostMult: number;
  leisureDistrictGold: number;
  nightlifeGold: number;
  totalTourismGold: number;
  isNightlifeActive: boolean;
  crimeNightlifeDamping: number;
  activeEventSurges: EventSurgeVenueContract[];
  eventTransitRidershipBoost: number;
  eventSurgeCongestionTiles: number;
  lastEventTick?: number;
}

export const ARTIFACT_THEMES: readonly ArtifactThemeContract[] = [
  'ancient_solar',
  'sunken_maritime',
  'arcane_astral',
  'imperial_civic',
] as const;

export const HIGH_ERA_BOTTLENECK_STRUCTURES: readonly StructureType[] = [
  'office_tower',
  'mage_tower',
  'botanical_dome',
  'spaceport',
] as const;

// ---------------------------------------------------------------------------
// Defensive Typed Runtime Accessors (safe before and after M1/M2/M3 merge)
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isWorkforceObject(value: unknown): value is WorkforceTiersContract {
  return (
    isRecord(value) &&
    typeof value.laborers === 'number' &&
    typeof value.artisans === 'number' &&
    typeof value.scholarsEngineers === 'number'
  );
}

export function readWorkforce(
  civ: Civilization | undefined,
  report?: CitySystemsReport
): WorkforceTiersContract | undefined {
  if (report) {
    const rRec = report as unknown as Record<string, unknown>;
    if (isWorkforceObject(rRec.workforce)) return rRec.workforce;
    if (isWorkforceObject(rRec.workforceTiers)) return rRec.workforceTiers;
  }
  if (civ) {
    const cRec = civ as unknown as Record<string, unknown>;
    if (isWorkforceObject(cRec.workforce)) return cRec.workforce;
  }
  return undefined;
}

function isDemographicsObject(value: unknown): value is DemographicsReportContract {
  return (
    isRecord(value) &&
    typeof value.youth === 'number' &&
    typeof value.workingAge === 'number' &&
    typeof value.seniors === 'number'
  );
}

export function readDemographics(
  civ: Civilization | undefined,
  report?: CitySystemsReport
): DemographicsReportContract | undefined {
  if (report) {
    const rRec = report as unknown as Record<string, unknown>;
    if (isDemographicsObject(rRec.demographics)) return rRec.demographics;
  }
  if (civ) {
    const cRec = civ as unknown as Record<string, unknown>;
    if (isDemographicsObject(cRec.demographics)) return cRec.demographics;
  }
  return undefined;
}

function isMigrationObject(value: unknown): value is MigrationReportContract {
  return (
    isRecord(value) &&
    typeof value.brainDrainOut === 'number' &&
    typeof value.talentInflow === 'number' &&
    typeof value.pushScore === 'number'
  );
}

export function readMigration(
  civ: Civilization | undefined,
  report?: CitySystemsReport
): MigrationReportContract | undefined {
  if (report) {
    const rRec = report as unknown as Record<string, unknown>;
    if (isMigrationObject(rRec.migration)) return rRec.migration;
  }
  if (civ) {
    const cRec = civ as unknown as Record<string, unknown>;
    if (isMigrationObject(cRec.migration)) return cRec.migration;
  }
  return undefined;
}

function isArchaeologyObject(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && Array.isArray(value.artifacts);
}

function parseCurationState(raw: unknown): CurationStateContract | undefined {
  if (!raw) return undefined;

  if (Array.isArray(raw)) {
    return {
      artifacts: raw as ArchaeologicalArtifactContract[],
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
    };
  }
  if (isArchaeologyObject(raw)) {
    const artifacts = raw.artifacts as ArchaeologicalArtifactContract[];
    const slotsRaw = Array.isArray(raw.slots)
      ? raw.slots
      : Array.isArray(raw.curations)
        ? raw.curations
        : Array.isArray(raw.slotSummaries)
          ? raw.slotSummaries
          : [];
    const slots = slotsRaw as CurationSlotSummaryContract[];
    const out: CurationStateContract = {
      artifacts,
      slots,
      activeSetCount:
        typeof raw.activeSetCount === 'number'
          ? raw.activeSetCount
          : slots.filter((s) => s.setBonusActive).length,
      totalTourismBonus:
        typeof raw.totalTourismBonus === 'number'
          ? raw.totalTourismBonus
          : slots.reduce((sum, s) => sum + (s.tourismBonus ?? 0), 0),
      totalLoreBonus:
        typeof raw.totalLoreBonus === 'number'
          ? raw.totalLoreBonus
          : slots.reduce((sum, s) => sum + (s.loreBonus ?? 0), 0),
      totalFaithBonus:
        typeof raw.totalFaithBonus === 'number'
          ? raw.totalFaithBonus
          : slots.reduce((sum, s) => sum + (s.faithBonus ?? 0), 0),
    };
    if (typeof raw.tunnelTilesExcavated === 'number') {
      out.tunnelTilesExcavated = raw.tunnelTilesExcavated;
    }
    if (typeof raw.lastTunnelArtifactTileCount === 'number') {
      out.lastTunnelArtifactTileCount = raw.lastTunnelArtifactTileCount;
    }
    return out;
  }
  return undefined;
}

export function readArchaeology(
  civ: Civilization | undefined,
  report?: CitySystemsReport
): CurationStateContract | undefined {
  if (report) {
    const rRec = report as unknown as Record<string, unknown>;
    const parsed = parseCurationState(rRec.archaeology);
    if (parsed) return parsed;
  }
  if (civ) {
    const cRec = civ as unknown as Record<string, unknown>;
    const parsed = parseCurationState(cRec.archaeology);
    if (parsed) return parsed;
  }
  return undefined;
}

function isTourismObject(value: unknown): value is TourismReportContract {
  return (
    isRecord(value) &&
    typeof value.visitorsTotal === 'number' &&
    isRecord(value.arrivalsByGateway)
  );
}

export function readTourism(
  civ: Civilization | undefined,
  report?: CitySystemsReport
): TourismReportContract | undefined {
  if (report) {
    const rRec = report as unknown as Record<string, unknown>;
    if (isTourismObject(rRec.tourism)) return rRec.tourism;
  }
  if (civ) {
    const cRec = civ as unknown as Record<string, unknown>;
    if (isTourismObject(cRec.tourism)) return cRec.tourism;
  }
  return undefined;
}

export function slotArtifactViaApi(
  world: WorldState,
  civId: number,
  artifactId: string,
  x: number,
  y: number
): boolean {
  const api = world as unknown as {
    slotArtifact?: (cId: number, aId: string, tx: number, ty: number) => boolean;
  };
  if (typeof api.slotArtifact !== 'function') {
    throw new Error('WorldState.slotArtifact(civId, artifactId, x, y) is not implemented yet (pending M2).');
  }
  return api.slotArtifact.call(world, civId, artifactId, x, y);
}

export function unslotArtifactViaApi(
  world: WorldState,
  civId: number,
  artifactId: string
): boolean {
  const api = world as unknown as {
    unslotArtifact?: (cId: number, aId: string) => boolean;
  };
  if (typeof api.unslotArtifact !== 'function') {
    throw new Error('WorldState.unslotArtifact(civId, artifactId) is not implemented yet (pending M2).');
  }
  return api.unslotArtifact.call(world, civId, artifactId);
}

export function autoCurateArtifactsViaApi(world: WorldState, civId: number): number {
  return world.autoCurateArtifacts(civId);
}

// ---------------------------------------------------------------------------
// Fast Deterministic World & Arena Builders
// ---------------------------------------------------------------------------

const SNAP_CACHE = new Map<string, WorldSnapshot>();

export interface IsolatedWorldOptions {
  rivals?: boolean;
  autoBuild?: boolean;
  treasury?: Partial<{
    food: number;
    wood: number;
    stone: number;
    gold: number;
    knowledge: number;
    faith: number;
  }>;
}

export function createIsolatedWorld(
  preset: MapPreset = 'living_pantheon',
  seed = 2026,
  opts: IsolatedWorldOptions = {}
): WorldState {
  const rivals = opts.rivals !== false;
  const key = `${preset}:${seed}:${rivals ? 'rivals' : 'solo'}`;
  let snap = SNAP_CACHE.get(key);
  if (!snap) {
    const base = new WorldState(preset, seed, false, { rivals });
    snap = base.toSnapshot();
    SNAP_CACHE.set(key, snap);
  }
  const world = new WorldState(preset, seed, true, { rivals });
  world.restoreFromSnapshot(snap, true);
  const autoBuild = opts.autoBuild ?? false;
  for (const civ of world.civs) {
    civ.autoBuild = autoBuild;
  }
  if (opts.treasury) {
    const chosen = world.getChosenCiv();
    if (opts.treasury.food !== undefined) chosen.food = opts.treasury.food;
    if (opts.treasury.wood !== undefined) chosen.wood = opts.treasury.wood;
    if (opts.treasury.stone !== undefined) chosen.stone = opts.treasury.stone;
    if (opts.treasury.gold !== undefined) chosen.gold = opts.treasury.gold;
    if (opts.treasury.knowledge !== undefined) chosen.knowledge = opts.treasury.knowledge;
    if (opts.treasury.faith !== undefined) world.faith = opts.treasury.faith;
  }
  return world;
}

export function createMatchedCityPair(
  preset: MapPreset = 'living_pantheon',
  seed = 2026,
  opts: IsolatedWorldOptions = {}
): [WorldState, WorldState] {
  return [
    createIsolatedWorld(preset, seed, opts),
    createIsolatedWorld(preset, seed, opts),
  ];
}

export interface ClearArenaOptions {
  ownerCivId?: number | null;
  elevation?: ElevationLevel;
  terrain?: TerrainType;
  moisture?: number;
  roadSpineY?: number;
  waterPipe?: boolean;
}

function clearMultiTileStructureFields(t: Tile): void {
  t.zone = 'none';
  t.zoneDensity = 1;
  t.structure = 'none';
  t.structureEra = 1;
  t.level = 1;
  t.hp = 0;
  t.maxHp = 0;
  t.buildProgress = 100;
  t.roadStyle = undefined;
  t.waterPipe = false;
  t.subwayTunnel = false;
  t.hasSubwayStation = false;
  t.hasRailCrossing = false;
  t.hasOverpass = false;
  t.isTunnel = false;
  t.tunnelTube = undefined;
  t.historic = false;
  t.blockaded = false;
  t.drawbridgeOpen = false;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.roadConnected = false;
  t.powered = false;
  t.watered = false;
  t.missingUtility = 'none';
  t.builtYear = undefined;
}

export function clearRectArena(
  world: WorldState,
  ox: number,
  oy: number,
  w: number,
  h: number,
  opts: ClearArenaOptions = {}
): void {
  const ownerCivId = opts.ownerCivId === undefined ? 1 : opts.ownerCivId;
  const elevation = opts.elevation ?? 1;
  const terrain = opts.terrain ?? 'grass';
  const moisture = opts.moisture ?? 25;

  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[oy + dy]?.[ox + dx];
      if (!t || (!t.multiTileOrigin && !t.multiTileSize)) continue;
      const origin = t.multiTileOrigin ?? { x: ox + dx, y: oy + dy };
      const size =
        t.multiTileSize ??
        getFixedMultiTileDims(t.structure) ??
        (isMultiTile2x2(t.structure) ? { w: 2, h: 2 } : { w: 1, h: 1 });
      for (let fy = origin.y; fy < origin.y + size.h; fy++) {
        for (let fx = origin.x; fx < origin.x + size.w; fx++) {
          const ft = world.tiles[fy]?.[fx];
          if (ft) clearMultiTileStructureFields(ft);
        }
      }
    }
  }

  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[oy + dy]?.[ox + dx];
      if (!t) continue;
      t.elevation = elevation;
      t.terrain = terrain;
      t.moisture = moisture;
      t.fertility = 60;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = ownerCivId;
      clearMultiTileStructureFields(t);
      t.blessedTimer = 0;
      t.plagueTimer = 0;
      t.onFire = 0;
      t.lavaAge = 0;
      t.transitCoverage = 0;
      t.fireCoverage = false;
      t.safetyCoverage = false;
      t.sanitationCoverage = false;
      t.transferHub = false;
      t.pollution = 0;
      t.crimeRisk = 0;
      t.blightLevel = 0;
      t.districtId = null;

      const tRec = t as unknown as Record<string, unknown>;
      tRec.ruinArtifactSeed = undefined;
      tRec.excavated = undefined;
      tRec.eventSurgeLoad = undefined;
    }
  }

  if (opts.roadSpineY !== undefined && h > 0) {
    const spineY = Math.max(oy, Math.min(oy + h - 1, opts.roadSpineY));
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[spineY]?.[ox + dx];
      if (!t) continue;
      t.structure = 'road';
      t.roadStyle = 'street';
      t.roadCondition = 100;
      t.hp = STRUCTURE_DEFS.road.maxHp;
      t.maxHp = STRUCTURE_DEFS.road.maxHp;
      t.buildProgress = 100;
      t.waterPipe = opts.waterPipe ?? false;
    }
  }
}

export interface SeedLotOptions {
  era?: EraId;
  level?: 1 | 2 | 3;
  powered?: boolean;
  watered?: boolean;
  roadConnected?: boolean;
  historic?: boolean;
  districtId?: number | null;
  builtYear?: number;
}

export function seedCompletedLot(
  world: WorldState,
  civId: number | null,
  x: number,
  y: number,
  structure: StructureType,
  opts: SeedLotOptions = {}
): Tile {
  const fixed = getFixedMultiTileDims(structure);
  const dims = fixed ?? (isMultiTile2x2(structure) ? { w: 2, h: 2 } : { w: 1, h: 1 });
  const isMulti = dims.w * dims.h > 1;
  const def = STRUCTURE_DEFS[structure];
  const era = opts.era ?? def.minEra;
  const level = opts.level ?? 1;
  const zone = getStructureZoneCategory(structure);
  const builtYear = opts.builtYear ?? world.paceYear;

  const anchor = world.tiles[y]?.[x];
  if (!anchor) {
    throw new Error(`seedCompletedLot: out-of-bounds origin (${x}, ${y}) for ${structure}`);
  }

  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const t = world.tiles[y + dy]?.[x + dx];
      if (!t) {
        throw new Error(
          `seedCompletedLot: footprint ${dims.w}x${dims.h} out of bounds at (${x + dx}, ${y + dy}) for ${structure}`
        );
      }
      t.ownerCivId = civId;
      t.structure = structure;
      t.structureEra = era;
      t.level = level;
      t.maxHp = def.maxHp;
      t.hp = def.maxHp;
      t.buildProgress = 100;
      t.zone = zone;
      t.builtYear = builtYear;
      t.multiTileOrigin = isMulti ? { x, y } : null;
      t.multiTileSize = isMulti ? { w: dims.w, h: dims.h } : null;
      if (structure === 'aqueduct') t.waterPipe = true;
      if (structure === 'metro_station') t.subwayTunnel = true;
      if (structure === 'road' || structure === 'bridge') t.roadCondition = 100;
      if (opts.powered !== undefined) t.powered = opts.powered;
      if (opts.watered !== undefined) t.watered = opts.watered;
      if (opts.roadConnected !== undefined) t.roadConnected = opts.roadConnected;
      if (opts.historic !== undefined) t.historic = opts.historic;
      if (opts.districtId !== undefined) t.districtId = opts.districtId;
    }
  }

  return anchor;
}

export function placeTool(
  world: WorldState,
  tool: ToolId,
  coords: Coord[],
  opts: { allowPartial?: boolean } = {}
): ToolApplyOutcome {
  const outcome = world.applyToolToTiles(tool, coords);
  if (!opts.allowPartial && outcome.appliedCount <= 0) {
    const first = coords[0] ? `(${coords[0].x},${coords[0].y})` : '(empty)';
    throw new Error(`placeTool(${tool}) applied 0 tiles starting at ${first}`);
  }
  return outcome;
}

export function boreTunnelSegment(
  world: WorldState,
  civId: number,
  entry: Coord,
  exit: Coord,
  kind: 'road' | 'rail' = 'road',
  roadStyle: RoadStyle = 'street'
): number {
  let axis: 'NS' | 'EW';
  const interior: Coord[] = [];
  if (entry.y === exit.y) {
    axis = 'EW';
    const step = entry.x <= exit.x ? 1 : -1;
    for (let x = entry.x + step; x !== exit.x; x += step) {
      interior.push({ x, y: entry.y });
    }
  } else if (entry.x === exit.x) {
    axis = 'NS';
    const step = entry.y <= exit.y ? 1 : -1;
    for (let y = entry.y + step; y !== exit.y; y += step) {
      interior.push({ x: entry.x, y });
    }
  } else {
    throw new Error(
      `boreTunnelSegment requires cardinal alignment: got (${entry.x},${entry.y}) -> (${exit.x},${exit.y})`
    );
  }
  return world.applyTunnelBore({ entry, exit, interior, axis }, kind, roadStyle, civId);
}

export interface StepTicksOptions {
  dayTime?: number;
  yieldEvery?: number;
}

export async function stepTicks(
  world: WorldState,
  count: number,
  opts: StepTicksOptions = {}
): Promise<void> {
  const yieldEvery = opts.yieldEvery ?? 15;
  for (let i = 0; i < count; i++) {
    if (opts.dayTime !== undefined) {
      world.dayTime = opts.dayTime;
    }
    world.stepWorldTick();
    if (yieldEvery > 0 && (i + 1) % yieldEvery === 0) {
      await yieldToEventLoop();
    }
  }
}

export function roundTripSnapshot(
  world: WorldState,
  mode: 'snapshot' | 'serialize' = 'serialize',
  skipCityEval = true
): WorldState {
  if (mode === 'serialize') {
    const json = world.serialize();
    const restored = WorldState.deserialize(json);
    if (!skipCityEval) {
      restored.stepWorldTick();
    }
    return restored;
  }
  const snap = world.toSnapshot();
  const copy = new WorldState('living_pantheon', world.worldSeed, true);
  copy.restoreFromSnapshot(snap, skipCityEval);
  return copy;
}

// ---------------------------------------------------------------------------
// Headless UI / DOM Stubbing (HudView & ModalsController)
// ---------------------------------------------------------------------------

const VOID_HTML_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

function decodeHtmlEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos|nbsp|#39);/g,
    (full, entity: string) => {
      switch (entity) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
        case '#39':
          return "'";
        case 'nbsp':
          return '\u00a0';
        default: {
          if (entity.startsWith('#x') || entity.startsWith('#X')) {
            const code = Number.parseInt(entity.slice(2), 16);
            return Number.isFinite(code) ? String.fromCodePoint(code) : full;
          }
          if (entity.startsWith('#')) {
            const code = Number.parseInt(entity.slice(1), 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : full;
          }
          return full;
        }
      }
    }
  );
}

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeHtmlAttr(text: string): string {
  return escapeHtmlText(text).replace(/"/g, '&quot;');
}

function dataAttrToDatasetKey(attrName: string): string {
  return attrName
    .slice(5)
    .replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

function findHtmlTagClose(html: string, start: number): number {
  let quote: string | null = null;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function splitSelectorBranches(selector: string): string[] {
  const branches: string[] = [];
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      parenDepth++;
    } else if (ch === ')') {
      if (parenDepth > 0) parenDepth--;
    } else if (ch === '[') {
      bracketDepth++;
    } else if (ch === ']') {
      if (bracketDepth > 0) bracketDepth--;
    } else if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      const part = selector.slice(start, i).trim();
      if (part) branches.push(part);
      start = i + 1;
    }
  }
  const tail = selector.slice(start).trim();
  if (tail) branches.push(tail);
  return branches;
}

interface SelectorSegment {
  compound: string;
  combinatorToNext: ' ' | '>' | null;
}

function tokenizeSelectorBranch(branch: string): SelectorSegment[] {
  const tokens: Array<{ type: 'compound' | 'comb'; value: string }> = [];
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote: string | null = null;
  let start = -1;

  const flush = (end: number): void => {
    if (start >= 0 && end > start) {
      tokens.push({ type: 'compound', value: branch.slice(start, end) });
    }
    start = -1;
  };

  for (let i = 0; i < branch.length; i++) {
    const ch = branch[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (start === -1) start = i;
      quote = ch;
      continue;
    }
    if (ch === '(') {
      if (start === -1) start = i;
      parenDepth++;
      continue;
    }
    if (ch === ')') {
      if (parenDepth > 0) parenDepth--;
      continue;
    }
    if (ch === '[') {
      if (start === -1) start = i;
      bracketDepth++;
      continue;
    }
    if (ch === ']') {
      if (bracketDepth > 0) bracketDepth--;
      continue;
    }
    if (parenDepth === 0 && bracketDepth === 0) {
      if (/\s/.test(ch)) {
        flush(i);
        continue;
      }
      if (ch === '>') {
        flush(i);
        tokens.push({ type: 'comb', value: '>' });
        continue;
      }
    }
    if (start === -1) start = i;
  }
  flush(branch.length);

  const segments: SelectorSegment[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.type !== 'compound') continue;
    let comb: ' ' | '>' | null = null;
    if (i + 1 < tokens.length) {
      comb = tokens[i + 1].type === 'comb' ? '>' : ' ';
    }
    segments.push({ compound: tok.value, combinatorToNext: comb });
  }
  return segments;
}

export class FakeTestDomElement {
  public id = '';
  public tagName = 'DIV';
  public className = '';
  public hidden = false;
  public disabled = false;
  public checked = false;
  public value = '';
  public min = '0';
  public max = '100';
  public title = '';
  public open = false;
  public returnValue = '';
  public childElementCount = 0;
  public dataset: Record<string, string> = {};
  public attrs = new Map<string, string>();
  public parentElement: FakeTestDomElement | null = null;
  public children: FakeTestDomElement[] = [];
  public listeners = new Map<string, Array<(e: unknown) => void>>();

  private nodes: Array<FakeTestDomElement | string> = [];
  private classSet = new Set<string>();
  private styleMap = new Map<string, string>();
  private queryResolver: ((selector: string) => FakeTestDomElement[]) | null = null;

  public style = {
    width: '',
    background: '',
    borderColor: '',
    display: '',
    color: '',
    setProperty: (k: string, v: string) => {
      this.styleMap.set(k, v);
    },
    getPropertyValue: (k: string) => this.styleMap.get(k) ?? '',
  };

  public classList = {
    add: (...tokens: string[]) => {
      for (const tok of tokens) {
        if (tok) this.classSet.add(tok);
      }
      this.className = Array.from(this.classSet).join(' ');
      if (this.attrs.has('class')) this.attrs.set('class', this.className);
    },
    remove: (...tokens: string[]) => {
      for (const tok of tokens) this.classSet.delete(tok);
      this.className = Array.from(this.classSet).join(' ');
      if (this.attrs.has('class')) this.attrs.set('class', this.className);
    },
    toggle: (token: string, force?: boolean) => {
      const next = force === undefined ? !this.classSet.has(token) : force;
      if (next) this.classSet.add(token);
      else this.classSet.delete(token);
      this.className = Array.from(this.classSet).join(' ');
      if (this.attrs.has('class')) this.attrs.set('class', this.className);
      return next;
    },
    contains: (token: string) => this.classSet.has(token),
  };

  constructor(
    id = '',
    tagName = 'DIV',
    queryResolver: ((selector: string) => FakeTestDomElement[]) | null = null
  ) {
    this.id = id;
    this.tagName = tagName;
    this.queryResolver = queryResolver;
  }

  public get nextSibling(): FakeTestDomElement | null {
    if (!this.parentElement) return null;
    const siblings = this.parentElement.children;
    const idx = siblings.indexOf(this);
    return idx >= 0 && idx + 1 < siblings.length ? siblings[idx + 1] : null;
  }

  public get textContent(): string {
    return this.nodes
      .map((n) => (typeof n === 'string' ? n : n.textContent))
      .join('');
  }

  public set textContent(val: string) {
    for (const child of [...this.children]) {
      child.parentElement = null;
    }
    this.children = [];
    this.childElementCount = 0;
    const s = val === null || val === undefined ? '' : String(val);
    this.nodes = s.length > 0 ? [s] : [];
  }

  public get innerHTML(): string {
    return this.nodes
      .map((node) => {
        if (typeof node === 'string') return escapeHtmlText(node);
        const tag = node.tagName.toLowerCase();
        const attrParts: string[] = [];
        for (const [k, v] of node.attrs.entries()) {
          if (
            v === '' &&
            (k === 'disabled' || k === 'hidden' || k === 'checked' || k === 'open')
          ) {
            attrParts.push(k);
          } else {
            attrParts.push(`${k}="${escapeHtmlAttr(v)}"`);
          }
        }
        if (node.id && !node.attrs.has('id')) {
          attrParts.push(`id="${escapeHtmlAttr(node.id)}"`);
        }
        if (node.className && !node.attrs.has('class')) {
          attrParts.push(`class="${escapeHtmlAttr(node.className)}"`);
        }
        if (node.disabled && !node.attrs.has('disabled')) attrParts.push('disabled');
        if (node.hidden && !node.attrs.has('hidden')) attrParts.push('hidden');
        if (node.checked && !node.attrs.has('checked')) attrParts.push('checked');
        if (node.open && !node.attrs.has('open')) attrParts.push('open');
        const openTag = attrParts.length > 0 ? `<${tag} ${attrParts.join(' ')}>` : `<${tag}>`;
        if (VOID_HTML_TAGS.has(tag)) return openTag;
        return `${openTag}${node.innerHTML}</${tag}>`;
      })
      .join('');
  }

  public set innerHTML(html: string) {
    for (const child of [...this.children]) {
      child.parentElement = null;
    }
    this.children = [];
    this.nodes = [];
    this.childElementCount = 0;
    if (html) {
      this.parseHtmlIntoSelf(String(html));
    }
  }

  private appendParsedText(text: string): void {
    if (!text) return;
    const last = this.nodes[this.nodes.length - 1];
    if (typeof last === 'string') {
      this.nodes[this.nodes.length - 1] = last + text;
    } else {
      this.nodes.push(text);
    }
  }

  private parseAttributesIntoElement(attrStr: string, el: FakeTestDomElement): boolean {
    let selfClosing = false;
    let i = 0;
    const len = attrStr.length;
    while (i < len) {
      while (i < len && /\s/.test(attrStr[i])) i++;
      if (i >= len) break;
      if (attrStr[i] === '/') {
        selfClosing = true;
        i++;
        continue;
      }
      const nameStart = i;
      while (i < len && !/[\s=/>]/.test(attrStr[i])) i++;
      const name = attrStr.slice(nameStart, i);
      if (!name) {
        i++;
        continue;
      }
      while (i < len && /\s/.test(attrStr[i])) i++;
      if (i < len && attrStr[i] === '=') {
        i++;
        while (i < len && /\s/.test(attrStr[i])) i++;
        let val = '';
        if (i < len && (attrStr[i] === '"' || attrStr[i] === "'")) {
          const q = attrStr[i++];
          const valStart = i;
          while (i < len && attrStr[i] !== q) i++;
          val = attrStr.slice(valStart, i);
          if (i < len && attrStr[i] === q) i++;
        } else {
          const valStart = i;
          while (i < len && !/[\s>]/.test(attrStr[i])) {
            if (attrStr[i] === '/' && i + 1 === len) break;
            i++;
          }
          val = attrStr.slice(valStart, i);
        }
        el.setAttribute(name, decodeHtmlEntities(val));
      } else {
        el.setAttribute(name, '');
      }
    }
    return selfClosing;
  }

  private parseHtmlIntoSelf(html: string): void {
    const stack: FakeTestDomElement[] = [this];
    let pos = 0;
    while (pos < html.length) {
      const lt = html.indexOf('<', pos);
      if (lt === -1) {
        stack[stack.length - 1].appendParsedText(decodeHtmlEntities(html.slice(pos)));
        break;
      }
      if (lt > pos) {
        stack[stack.length - 1].appendParsedText(decodeHtmlEntities(html.slice(pos, lt)));
      }
      if (html.startsWith('<!--', lt)) {
        const commentEnd = html.indexOf('-->', lt + 4);
        pos = commentEnd === -1 ? html.length : commentEnd + 3;
        continue;
      }
      if (html[lt + 1] === '/') {
        const gt = html.indexOf('>', lt + 2);
        if (gt === -1) break;
        const closeTag = html.slice(lt + 2, gt).trim().toUpperCase();
        for (let idx = stack.length - 1; idx >= 1; idx--) {
          if (stack[idx].tagName === closeTag) {
            stack.length = idx;
            break;
          }
        }
        pos = gt + 1;
        continue;
      }
      const tagMatch = /^[a-zA-Z][a-zA-Z0-9_-]*/.exec(html.slice(lt + 1));
      if (!tagMatch) {
        stack[stack.length - 1].appendParsedText('<');
        pos = lt + 1;
        continue;
      }
      const rawTag = tagMatch[0];
      const attrStart = lt + 1 + rawTag.length;
      const gt = findHtmlTagClose(html, attrStart);
      if (gt === -1) {
        stack[stack.length - 1].appendParsedText(decodeHtmlEntities(html.slice(lt)));
        break;
      }
      const child = new FakeTestDomElement('', rawTag.toUpperCase(), this.queryResolver);
      const selfClosing = this.parseAttributesIntoElement(html.slice(attrStart, gt), child);
      stack[stack.length - 1].appendChild(child);
      if (!selfClosing && !VOID_HTML_TAGS.has(rawTag.toLowerCase())) {
        stack.push(child);
      }
      pos = gt + 1;
    }
  }

  public hasAttribute(k: string): boolean {
    if (k === 'disabled') return this.disabled || this.attrs.has(k);
    if (k === 'hidden') return this.hidden || this.attrs.has(k);
    if (k === 'checked') return this.checked || this.attrs.has(k);
    if (k === 'open') return this.open || this.attrs.has(k);
    return this.attrs.has(k);
  }
  public setAttribute(k: string, v: string): void {
    const strVal = String(v);
    this.attrs.set(k, strVal);
    const key = k.toLowerCase();
    if (key.startsWith('data-')) {
      this.dataset[dataAttrToDatasetKey(key)] = strVal;
    } else if (key === 'disabled') {
      this.disabled = true;
    } else if (key === 'hidden') {
      this.hidden = true;
    } else if (key === 'checked') {
      this.checked = true;
    } else if (key === 'open') {
      this.open = true;
    } else if (key === 'id') {
      this.id = strVal;
    } else if (key === 'class') {
      this.className = strVal;
      this.classSet = new Set(strVal.split(/\s+/).filter(Boolean));
    } else if (key === 'value') {
      this.value = strVal;
    } else if (key === 'title') {
      this.title = strVal;
    } else if (key === 'min') {
      this.min = strVal;
    } else if (key === 'max') {
      this.max = strVal;
    }
  }
  public getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  public removeAttribute(k: string): void {
    this.attrs.delete(k);
    const key = k.toLowerCase();
    if (key.startsWith('data-')) {
      delete this.dataset[dataAttrToDatasetKey(key)];
    } else if (key === 'disabled') {
      this.disabled = false;
    } else if (key === 'hidden') {
      this.hidden = false;
    } else if (key === 'checked') {
      this.checked = false;
    } else if (key === 'open') {
      this.open = false;
    } else if (key === 'id') {
      this.id = '';
    } else if (key === 'class') {
      this.className = '';
      this.classSet.clear();
    } else if (key === 'value') {
      this.value = '';
    } else if (key === 'title') {
      this.title = '';
    }
  }
  public getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
    right: number;
    bottom: number;
  } {
    return { left: 0, top: 0, width: 560, height: 180, right: 560, bottom: 180 };
  }
  public addEventListener(type: string, fn: (e: unknown) => void): void {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  public dispatchEvent(type: string, event: Record<string, unknown> = {}): void {
    const target = event.target ?? this;
    const bubbles = event.bubbles !== false;
    let stopped = false;
    const userStop =
      typeof event.stopPropagation === 'function'
        ? (event.stopPropagation as () => void)
        : null;
    const stopPropagation = (): void => {
      stopped = true;
      userStop?.();
    };
    const preventDefault =
      typeof event.preventDefault === 'function'
        ? (event.preventDefault as () => void)
        : () => {};

    const evtObj: Record<string, unknown> = {
      type,
      preventDefault,
      ...event,
      target,
      currentTarget: event.currentTarget !== undefined ? event.currentTarget : this,
      stopPropagation,
    };

    let cur: FakeTestDomElement | null = this;
    while (cur && !stopped) {
      evtObj.currentTarget =
        cur === this && event.currentTarget !== undefined ? event.currentTarget : cur;
      for (const fn of [...(cur.listeners.get(type) ?? [])]) {
        fn(evtObj);
        if (stopped) break;
      }
      cur = bubbles ? cur.parentElement : null;
    }
  }
  public click(): void {
    if (this.disabled) return;
    this.dispatchEvent('click');
  }
  public focus(): void {}
  public blur(): void {}
  public appendChild(child: FakeTestDomElement): FakeTestDomElement {
    if (child.parentElement) child.remove();
    child.parentElement = this;
    this.children.push(child);
    this.nodes.push(child);
    this.childElementCount = this.children.length;
    return child;
  }
  public insertBefore(
    child: FakeTestDomElement,
    ref: FakeTestDomElement | null
  ): FakeTestDomElement {
    if (ref === child) return child;
    if (child.parentElement) child.remove();
    child.parentElement = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) {
      this.children.splice(idx, 0, child);
      const nodeIdx = ref ? this.nodes.indexOf(ref) : -1;
      if (nodeIdx >= 0) this.nodes.splice(nodeIdx, 0, child);
      else this.nodes.push(child);
    } else {
      this.children.push(child);
      this.nodes.push(child);
    }
    this.childElementCount = this.children.length;
    return child;
  }
  public remove(): void {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) {
      this.parentElement.children.splice(idx, 1);
      this.parentElement.childElementCount = this.parentElement.children.length;
    }
    const nodeIdx = this.parentElement.nodes.indexOf(this);
    if (nodeIdx >= 0) {
      this.parentElement.nodes.splice(nodeIdx, 1);
    }
    this.parentElement = null;
  }
  public querySelectorAll(selector: string): FakeTestDomElement[] {
    const out: FakeTestDomElement[] = [];
    const seen = new Set<FakeTestDomElement>();
    const visit = (node: FakeTestDomElement): void => {
      if (!seen.has(node) && node.matches(selector)) {
        seen.add(node);
        out.push(node);
      }
      for (const child of node.children) {
        visit(child);
      }
    };
    for (const child of this.children) {
      visit(child);
    }
    if (this.queryResolver) {
      for (const stub of this.queryResolver(selector)) {
        if (!seen.has(stub)) {
          seen.add(stub);
          out.push(stub);
        }
      }
    }
    return out;
  }
  public querySelector(selector: string): FakeTestDomElement | null {
    const hits = this.querySelectorAll(selector);
    return hits[0] ?? null;
  }
  private getAttrForSelector(attrName: string): string | null {
    if (attrName === 'disabled') return this.disabled ? (this.attrs.get('disabled') ?? '') : null;
    if (attrName === 'hidden') return this.hidden ? (this.attrs.get('hidden') ?? '') : null;
    if (attrName === 'checked') return this.checked ? (this.attrs.get('checked') ?? '') : null;
    if (attrName === 'open') return this.open ? (this.attrs.get('open') ?? '') : null;
    if (this.attrs.has(attrName)) return this.attrs.get(attrName) ?? '';
    if (attrName.startsWith('data-')) {
      const camel = dataAttrToDatasetKey(attrName);
      if (camel in this.dataset) return String(this.dataset[camel]);
    }
    if (attrName === 'id' && this.id) return this.id;
    if (attrName === 'class' && this.className) return this.className;
    if (attrName === 'value' && this.value) return this.value;
    if (attrName === 'title' && this.title) return this.title;
    return null;
  }
  private matchesCompoundSelector(compound: string): boolean {
    if (!compound) return false;
    let rest = compound.trim();
    if (!rest) return false;

    const tagMatch = /^(\*|[a-zA-Z][a-zA-Z0-9_-]*)/.exec(rest);
    if (tagMatch) {
      const tag = tagMatch[1];
      if (tag !== '*' && this.tagName.toUpperCase() !== tag.toUpperCase()) {
        return false;
      }
      rest = rest.slice(tag.length);
    }

    while (rest.length > 0) {
      if (rest[0] === '#') {
        const m = /^#([a-zA-Z0-9_-]+)/.exec(rest);
        if (!m || this.id !== m[1]) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '.') {
        const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
        if (!m) return false;
        const cls = m[1];
        const hasClass =
          this.classSet.has(cls) ||
          (this.className ? this.className.split(/\s+/).includes(cls) : false);
        if (!hasClass) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '[') {
        const m = /^\[([^\]]+)\]/.exec(rest);
        if (!m) return false;
        const inner = m[1].trim();
        const eqIdx = inner.indexOf('=');
        if (eqIdx === -1) {
          if (this.getAttrForSelector(inner) === null) return false;
        } else {
          const attrName = inner.slice(0, eqIdx).trim();
          let expected = inner.slice(eqIdx + 1).trim();
          if (
            (expected.startsWith('"') && expected.endsWith('"')) ||
            (expected.startsWith("'") && expected.endsWith("'"))
          ) {
            expected = expected.slice(1, -1);
          }
          if (this.getAttrForSelector(attrName) !== expected) return false;
        }
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith(':not(')) {
        let depth = 0;
        let end = -1;
        for (let i = 4; i < rest.length; i++) {
          if (rest[i] === '(') depth++;
          else if (rest[i] === ')') {
            depth--;
            if (depth === 0) {
              end = i;
              break;
            }
          }
        }
        if (end === -1) return false;
        const innerSel = rest.slice(5, end).trim();
        if (!innerSel) return false;
        for (const innerBranch of splitSelectorBranches(innerSel)) {
          if (this.matchesCompoundSelector(innerBranch)) return false;
        }
        rest = rest.slice(end + 1);
      } else if (rest.startsWith(':popover-open')) {
        if (!this.open) return false;
        rest = rest.slice(':popover-open'.length);
      } else {
        return false;
      }
    }
    return true;
  }
  public closest(selector: string): FakeTestDomElement | null {
    let cur: FakeTestDomElement | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  public matches(selector: string): boolean {
    const branches = splitSelectorBranches(selector);
    for (const branch of branches) {
      const segments = tokenizeSelectorBranch(branch);
      if (segments.length === 0) continue;
      if (!this.matchesCompoundSelector(segments[segments.length - 1].compound)) continue;
      if (segments.length === 1) return true;

      let cur: FakeTestDomElement | null = this.parentElement;
      let idx = segments.length - 2;
      while (cur && idx >= 0) {
        const comb = segments[idx].combinatorToNext;
        if (comb === '>') {
          if (!cur.matchesCompoundSelector(segments[idx].compound)) {
            cur = null;
            break;
          }
          cur = cur.parentElement;
          idx--;
        } else {
          if (cur.matchesCompoundSelector(segments[idx].compound)) {
            idx--;
          }
          cur = cur.parentElement;
        }
      }
      if (idx < 0) return true;
    }
    return false;
  }
  public showModal(): void {
    this.open = true;
  }
  public close(val?: string): void {
    if (val !== undefined) this.returnValue = val;
    this.open = false;
    this.attrs.delete('open');
    this.dispatchEvent('close', { bubbles: false });
  }
  public showPopover(): void {
    this.open = true;
  }
  public hidePopover(): void {
    this.open = false;
    this.attrs.delete('open');
  }
}

export interface UiHarnessContext {
  hud: HudView;
  modals: ModalsController;
  getEl: (id: string) => FakeTestDomElement;
  hasEl: (id: string) => boolean;
  registerQueryStub: (selector: string, stubs: FakeTestDomElement[]) => void;
  getQueryStubs: (selector: string) => FakeTestDomElement[];
  activeWorld: () => WorldState;
  setActiveWorld: (next: WorldState) => void;
}

export async function withUiHarness<T>(
  initialWorld: WorldState,
  fn: (ctx: UiHarnessContext) => T | Promise<T>
): Promise<T> {
  const elements = new Map<string, FakeTestDomElement>();
  const queryStubs = new Map<string, FakeTestDomElement[]>();
  let currentWorld = initialWorld;

  const resolveQueryStub = (selector: string): FakeTestDomElement[] =>
    queryStubs.get(selector) ?? [];

  const searchElementsRoots = (selector: string): FakeTestDomElement[] => {
    const out: FakeTestDomElement[] = [];
    const seen = new Set<FakeTestDomElement>();
    const visit = (node: FakeTestDomElement): void => {
      if (seen.has(node)) return;
      seen.add(node);
      if (node.matches(selector)) out.push(node);
      for (const child of node.children) {
        visit(child);
      }
    };
    for (const el of elements.values()) {
      if (!el.parentElement) visit(el);
    }
    for (const el of elements.values()) {
      visit(el);
    }
    return out;
  };

  const resolveDocumentSelector = (selector: string): FakeTestDomElement[] =>
    queryStubs.has(selector) ? queryStubs.get(selector)! : searchElementsRoots(selector);

  const getEl = (id: string): FakeTestDomElement => {
    let el = elements.get(id);
    if (!el) {
      const tag = id.endsWith('-dialog')
        ? 'DIALOG'
        : id.endsWith('-section')
          ? 'SECTION'
          : 'DIV';
      el = new FakeTestDomElement(id, tag, resolveQueryStub);
      elements.set(id, el);
    }
    return el;
  };

  const cityDialog = getEl('city-dialog');
  const cityWorkforceSection = getEl('city-workforce-section');
  const cityWorkforceBody = getEl('city-workforce-body');
  cityWorkforceSection.appendChild(cityWorkforceBody);
  cityDialog.appendChild(cityWorkforceSection);

  const cityTourismSection = getEl('city-tourism-curation-section');
  const cityTourismBody = getEl('city-tourism-curation-body');
  cityTourismSection.appendChild(cityTourismBody);
  cityDialog.appendChild(cityTourismSection);

  const g = globalThis as unknown as { document?: unknown };
  const prevDoc = g.document;
  g.document = {
    getElementById: (id: string) => getEl(id),
    createElement: (tag: string) =>
      new FakeTestDomElement('', tag.toUpperCase(), resolveQueryStub),
    querySelectorAll: (selector: string) => resolveDocumentSelector(selector),
    querySelector: (selector: string) => resolveDocumentSelector(selector)[0] ?? null,
  };

  try {
    const hud = new HudView();
    const deps: ModalsDependencies = {
      getState: () => currentWorld,
      replaceState: (next) => {
        currentWorld = next;
      },
      focusTile: () => {},
      onStateMutated: () => {},
      saveToLocalStorage: () => {},
      loadFromLocalStorage: () => false,
    };
    const modals = new ModalsController(deps);

    return await fn({
      hud,
      modals,
      getEl,
      hasEl: (id: string) => elements.has(id),
      registerQueryStub: (selector: string, stubs: FakeTestDomElement[]) => {
        queryStubs.set(selector, stubs);
      },
      getQueryStubs: (selector: string) => resolveQueryStub(selector),
      activeWorld: () => currentWorld,
      setActiveWorld: (next: WorldState) => {
        currentWorld = next;
      },
    });
  } finally {
    g.document = prevDoc;
  }
}

// ---------------------------------------------------------------------------
// Contractual Invariant Assertion Helpers
// ---------------------------------------------------------------------------

function expectFiniteNonNegative(val: number, label: string): void {
  expect(Number.isFinite(val), `${label} must be finite (got ${val})`).toBe(true);
  expect(val, `${label} must be >= 0 (got ${val})`).toBeGreaterThanOrEqual(0);
}

export function requireWave4R1(
  civ: Civilization,
  report?: CitySystemsReport
): {
  workforce: WorkforceTiersContract;
  demographics: DemographicsReportContract;
  migration: MigrationReportContract;
} {
  const workforce = readWorkforce(civ, report);
  if (!workforce) {
    throw new Error('Wave 4 R1 contract missing: WorkforceTiers not present on Civilization/CitySystemsReport.');
  }
  const demographics = readDemographics(civ, report);
  if (!demographics) {
    throw new Error('Wave 4 R1 contract missing: DemographicsReport not present on Civilization/CitySystemsReport.');
  }
  const migration = readMigration(civ, report);
  if (!migration) {
    throw new Error('Wave 4 R1 contract missing: MigrationReport not present on Civilization/CitySystemsReport.');
  }
  return { workforce, demographics, migration };
}

export function requireWave4R2(
  civ: Civilization,
  report?: CitySystemsReport
): {
  archaeology: CurationStateContract;
  tourism: TourismReportContract;
} {
  const archaeology = readArchaeology(civ, report);
  if (!archaeology) {
    throw new Error('Wave 4 R2 contract missing: CurationState/archaeology not present on Civilization.');
  }
  const tourism = readTourism(civ, report);
  if (!tourism) {
    throw new Error('Wave 4 R2 contract missing: TourismReport not present on Civilization/CitySystemsReport.');
  }
  return { archaeology, tourism };
}

export function assertWorkforceInvariants(
  civ: Civilization,
  report?: CitySystemsReport
): WorkforceTiersContract {
  const wf = readWorkforce(civ, report);
  expect(wf, 'WorkforceTiers contract must be defined').toBeDefined();
  const w = wf!;

  expectFiniteNonNegative(w.laborers, 'workforce.laborers');
  expectFiniteNonNegative(w.artisans, 'workforce.artisans');
  expectFiniteNonNegative(w.scholarsEngineers, 'workforce.scholarsEngineers');
  expectFiniteNonNegative(w.artisanCapacity, 'workforce.artisanCapacity');
  expectFiniteNonNegative(w.scholarCapacity, 'workforce.scholarCapacity');
  expectFiniteNonNegative(w.artisanSharePct, 'workforce.artisanSharePct');
  expectFiniteNonNegative(w.scholarSharePct, 'workforce.scholarSharePct');

  expect(w.artisanSharePct).toBeLessThanOrEqual(100.01);
  expect(w.scholarSharePct).toBeLessThanOrEqual(100.01);
  const dm = readDemographics(civ, report);
  if (dm) {
    expect(w.laborers + w.artisans + w.scholarsEngineers).toBe(dm.workingAge);
  }
  expect(w.laborers + w.artisans + w.scholarsEngineers).toBeLessThanOrEqual(civ.population);
  expect(Number.isFinite(civ.residents)).toBe(true);
  expect(civ.population).toBe(Math.floor(civ.residents));

  expect(Number.isFinite(w.highEraStaffingMult)).toBe(true);
  expect(w.highEraStaffingMult).toBeGreaterThanOrEqual(0.25);
  expect(w.highEraStaffingMult).toBeLessThanOrEqual(1.0);

  expect(Array.isArray(w.staffingBottlenecks)).toBe(true);
  for (const entry of w.staffingBottlenecks) {
    expectFiniteNonNegative(entry.buildingCount, `bottleneck(${entry.structure}).buildingCount`);
    expectFiniteNonNegative(entry.requiredScholars, `bottleneck(${entry.structure}).requiredScholars`);
    expectFiniteNonNegative(entry.assignedScholars, `bottleneck(${entry.structure}).assignedScholars`);
    expectFiniteNonNegative(entry.requiredArtisans, `bottleneck(${entry.structure}).requiredArtisans`);
    expectFiniteNonNegative(entry.assignedArtisans, `bottleneck(${entry.structure}).assignedArtisans`);
    expectFiniteNonNegative(entry.staffingRatio, `bottleneck(${entry.structure}).staffingRatio`);
    expect(typeof entry.bottlenecked).toBe('boolean');
  }

  return w;
}

export function assertDemographicsInvariants(
  civ: Civilization,
  report?: CitySystemsReport
): DemographicsReportContract {
  const dm = readDemographics(civ, report);
  expect(dm, 'DemographicsReport contract must be defined').toBeDefined();
  const d = dm!;

  expectFiniteNonNegative(d.youth, 'demographics.youth');
  expectFiniteNonNegative(d.workingAge, 'demographics.workingAge');
  expectFiniteNonNegative(d.seniors, 'demographics.seniors');
  expect(d.youth + d.workingAge + d.seniors).toBe(civ.population);
  expect(Number.isFinite(civ.residents)).toBe(true);
  expect(civ.population).toBe(Math.floor(civ.residents));

  expectFiniteNonNegative(d.youthSharePct, 'demographics.youthSharePct');
  expectFiniteNonNegative(d.workingSharePct, 'demographics.workingSharePct');
  expectFiniteNonNegative(d.seniorSharePct, 'demographics.seniorSharePct');
  expect(d.youthSharePct).toBeLessThanOrEqual(100.01);
  expect(d.workingSharePct).toBeLessThanOrEqual(100.01);
  expect(d.seniorSharePct).toBeLessThanOrEqual(100.01);
  if (civ.population > 0) {
    const shareSum = d.youthSharePct + d.workingSharePct + d.seniorSharePct;
    expect(Math.abs(shareSum - 100)).toBeLessThanOrEqual(1.0);
  } else {
    expect(d.youthSharePct + d.workingSharePct + d.seniorSharePct).toBe(0);
  }

  expectFiniteNonNegative(d.avgCohortAgeYears, 'demographics.avgCohortAgeYears');
  expectFiniteNonNegative(d.schoolDemandFactor, 'demographics.schoolDemandFactor');
  expectFiniteNonNegative(d.seniorCareDemandFactor, 'demographics.seniorCareDemandFactor');
  expectFiniteNonNegative(d.hospitalAccessPct, 'demographics.hospitalAccessPct');
  expectFiniteNonNegative(d.parkAccessPct, 'demographics.parkAccessPct');
  expectFiniteNonNegative(d.transitAccessPct, 'demographics.transitAccessPct');
  expect(d.hospitalAccessPct).toBeLessThanOrEqual(100.01);
  expect(d.parkAccessPct).toBeLessThanOrEqual(100.01);
  expect(d.transitAccessPct).toBeLessThanOrEqual(100.01);
  expectFiniteNonNegative(d.pensionCostGold, 'demographics.pensionCostGold');
  expect(Number.isFinite(d.netPensionBalanceGold)).toBe(true);

  return d;
}

export function assertTourismInvariants(
  civ: Civilization,
  report?: CitySystemsReport
): TourismReportContract {
  const tm = readTourism(civ, report);
  expect(tm, 'TourismReport contract must be defined').toBeDefined();
  const t = tm!;

  expectFiniteNonNegative(t.visitorsTotal, 'tourism.visitorsTotal');
  expectFiniteNonNegative(t.arrivalsByGateway.ferry, 'tourism.arrivalsByGateway.ferry');
  expectFiniteNonNegative(t.arrivalsByGateway.grandCentral, 'tourism.arrivalsByGateway.grandCentral');
  expectFiniteNonNegative(t.arrivalsByGateway.highway, 'tourism.arrivalsByGateway.highway');
  expectFiniteNonNegative(t.arrivalsByGateway.airdock, 'tourism.arrivalsByGateway.airdock');

  const gatewaySum =
    t.arrivalsByGateway.ferry +
    t.arrivalsByGateway.grandCentral +
    t.arrivalsByGateway.highway +
    t.arrivalsByGateway.airdock;
  expect(Math.abs(t.visitorsTotal - gatewaySum)).toBeLessThanOrEqual(0.01);

  expectFiniteNonNegative(t.culturalAppealScore, 'tourism.culturalAppealScore');
  expectFiniteNonNegative(t.curationSetCount, 'tourism.curationSetCount');
  expectFiniteNonNegative(t.heritageBoostMult, 'tourism.heritageBoostMult');
  expectFiniteNonNegative(t.leisureDistrictGold, 'tourism.leisureDistrictGold');
  expectFiniteNonNegative(t.nightlifeGold, 'tourism.nightlifeGold');
  expectFiniteNonNegative(t.totalTourismGold, 'tourism.totalTourismGold');
  expect(typeof t.isNightlifeActive).toBe('boolean');

  expect(Number.isFinite(t.crimeNightlifeDamping)).toBe(true);
  expect(t.crimeNightlifeDamping).toBeGreaterThanOrEqual(0);
  expect(t.crimeNightlifeDamping).toBeLessThanOrEqual(1);

  expectFiniteNonNegative(t.eventTransitRidershipBoost, 'tourism.eventTransitRidershipBoost');
  expectFiniteNonNegative(t.eventSurgeCongestionTiles, 'tourism.eventSurgeCongestionTiles');

  expect(Array.isArray(t.activeEventSurges)).toBe(true);
  for (const venue of t.activeEventSurges) {
    // Sports and music venues run city events (sim/events.ts), so amphitheaters and arenas have entries too.
    expect(isEventVenue(venue.structure)).toBe(true);
    expect(
      venue.phase === 'event' || venue.phase === 'post_event_surge' || venue.phase === 'idle'
    ).toBe(true);
    expectFiniteNonNegative(venue.ticksRemaining, 'eventSurge.ticksRemaining');
    expectFiniteNonNegative(venue.roadSurgeLoad, 'eventSurge.roadSurgeLoad');
    expectFiniteNonNegative(venue.transitRidershipBoost, 'eventSurge.transitRidershipBoost');
  }

  return t;
}
