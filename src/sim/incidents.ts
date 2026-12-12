/**
 * City emergencies: fires and crimes at commercial and industrial buildings (SimCity-style).
 *
 * Fires start at buildings a Fire Station does not protect, grow while nobody fights them, damage the building and can
 * spread to a neighbour. Crimes start at shops in blocks with high `crimeRisk` that no Police Precinct holds down, and
 * cost gold and stock until police arrive. A covered building is far less likely to have either, and when one does
 * happen the nearest idle `fire_engine` / `police_car` is dispatched, drives out along the streets and puts it right.
 *
 * Two clocks:
 *  - `stepIncidentsTick` runs once per world tick (1.35 s at 1x): starts incidents, grows them, applies damage.
 *  - `stepIncidentsRealtime` runs every frame: dispatches responders and fades resolved incidents out.
 *    The responder's own driving and on-scene work live in `stepEmergencyResponder` (units.ts), which reports progress
 *    here through `advanceResponse` / `resolveIncident`.
 *
 * Only the chosen civ has incidents (AI cities are not simulated at this level). The 'disasters' crisis toggle switches
 * fires off. State is transient and not saved: `incidents` starts empty on load.
 *
 * Civic hazards (feat-budget-emergency): power cuts (`blackout`, answered by a `repair_crew`), `flood`s at lowland
 * waterside buildings (`repair_crew`) and `medical` emergencies in homes and shops (the Ambulance, `medic_cart`).
 * They start in `scanForCivicHazards` under the crisis switches (blackout: power grid and disasters; flood and
 * medical: disasters), checked before anything else, and roll with a hash of tick and tile, never `ctx.rng`, so they do
 * not shift the random stream other systems draw from. Warm-up HAZARD_CFG.warmupTicks, a cooldown and a cap per kind.
 * Funding and service strength scale the response (sim/emergencyResponse.ts). Serious fires also get an ambulance
 * standing by when a Hospital is in range (`supportId`).
 */
import {
  MAP_SIZE,
  type CityIncident,
  type IncidentKind,
  type StructureType,
  type Tile,
  type UnitAgent,
  type UnitRole,
  type WorldContext,
} from '../types.ts';
import { STRUCTURE_DEFS, getMultiTileSize, getStructureZoneCategory, isMultiTilePrimary } from './constants.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { isRoadPassable } from './maritime.ts';
import { isNightlifeVenue } from './nightlife.ts';
import { getServiceStrength } from './serviceCapacity.ts';
// [feat-budget-emergency]
import { getDepartmentBudgetMult } from './constants.ts';
import { fundingEffect, fundingPct } from './budget.ts';
import {
  type CivicHazardKind,
  civicHazardAllowed,
  dispatchDelaySec,
  incidentWorkMult,
  isCivicHazardKind,
  respondersPerStation,
  MUNICIPAL_UNIT_CAP,
  addHealthDrain,
} from './emergencyResponse.ts';
// [/feat-budget-emergency]

/** Real seconds a resolved incident stays in `ctx.incidents` so the renderer can fade smoke and play the arrest. */
export const INCIDENT_RESOLVED_LINGER_SEC = 3;
/** After an arrest the police car stays parked this long (real seconds) so the suspect animation has someone to walk to. */
export const ARREST_HOLD_SEC = 1.6;
/** Ticks of grace at the start of a game before anything catches fire or gets robbed. */
export const INCIDENT_WARMUP_TICKS = 90;
/** Chance per scan visit that an unprotected building (factory-grade risk 2) catches fire, before the multipliers. */
export const FIRE_BASE_RISK = 0.0016;
/** A building holds `crimeRisk` below this and is never robbed. */
export const CRIME_RISK_FLOOR = 40;
/** Rows of the map scanned for new incidents per tick (a full pass takes MAP_SIZE / this ticks). */
const SCAN_ROWS_PER_TICK = 16;
/** Most simultaneous incidents of one kind. */
const MAX_ACTIVE_FIRES = 3;
const MAX_ACTIVE_CRIMES = 3;
/** Ticks after a new incident of a kind before another of that kind may start. */
const FIRE_COOLDOWN_TICKS = 20;
const CRIME_COOLDOWN_TICKS = 10;
/** Unattended fires reach severity 2 and 3 after this many ticks each. */
const FIRE_GROW_TICKS = 7;
/** Hit points a burning building loses per tick, as a share of its max, per severity step. */
const FIRE_DAMAGE_PER_SEVERITY = 0.025;
/** A crime nobody answers ends (the culprits get away) after this many ticks plus the per-severity extra. */
const CRIME_ESCAPE_TICKS = 30;
/** Responders further than this from an incident are not dispatched. */
const DISPATCH_RANGE = 44;
/** Most fire engines / police cars per civ, however many stations. */
const MAX_RESPONDERS_PER_ROLE = 6;
/** Responders per station that get spawned on demand when everything is busy. */
const RESPONDERS_PER_STATION = 2;
/** How often (real seconds) the dispatcher looks at unanswered incidents. */
const DISPATCH_INTERVAL_SEC = 0.4;

export type EmergencyRole = Extract<UnitRole, 'fire_engine' | 'police_car'>
  // [feat-budget-emergency]
  | Extract<UnitRole, 'medic_cart' | 'repair_crew'>
  // [/feat-budget-emergency]
  ;

interface IncidentRuntime {
  scanRow: number;
  nextFireTick: number;
  nextCrimeTick: number;
  dispatchClock: number;
  stations: {
    tick: number;
    tiles: Tile[][];
    fire: Tile[];
    police: Tile[];
    // [feat-budget-emergency]
    hospital: Tile[];
    depot: Tile[];
    // [/feat-budget-emergency]
  } | null;
  // [feat-budget-emergency]
  hazardRow: number;
  nextHazardTick: Record<CivicHazardKind, number>;
  // [/feat-budget-emergency]
  // [review-fix] stuck-responder rescue (see steerStuckResponder)
  watch: Map<number, { uid: number; x: number; y: number; t: number }>;
  routes: Map<number, { uid: number; pts: { x: number; y: number }[]; i: number; goal: { x: number; y: number }; tries: number }>;
}

const RUNTIME = new WeakMap<object, IncidentRuntime>();

function runtimeOf(ctx: WorldContext): IncidentRuntime {
  let rt = RUNTIME.get(ctx);
  if (!rt) {
    rt = {
      scanRow: 0,
      nextFireTick: 0,
      nextCrimeTick: 0,
      dispatchClock: 0,
      stations: null,
      // [feat-budget-emergency]
      hazardRow: 0,
      nextHazardTick: { blackout: 0, flood: 0, medical: 0 },
      // [/feat-budget-emergency]
      watch: new Map(),
      routes: new Map(),
    };
    RUNTIME.set(ctx, rt);
  }
  return rt;
}

/** Drops the cached incident runtime (station cache, spawn cooldowns). Call when the world is replaced or restored. */
export function resetIncidentRuntime(ctx: object): void {
  RUNTIME.delete(ctx);
}

export function responderRoleFor(kind: IncidentKind): EmergencyRole {
  // [feat-budget-emergency]
  if (kind === 'medical') return 'medic_cart';
  if (kind === 'blackout' || kind === 'flood') return 'repair_crew';
  // [/feat-budget-emergency]
  return kind === 'fire' ? 'fire_engine' : 'police_car';
}

/** 'commercial' / 'industrial' for buildings that can have a fire or crime, else null. */
export function incidentCategory(st: StructureType): 'commercial' | 'industrial' | null {
  const cat = getStructureZoneCategory(st);
  if (cat === 'commercial' || cat === 'industrial') return cat;
  if (isNightlifeVenue(st)) return 'commercial';
  switch (st) {
    case 'stock_exchange':
    case 'emporium':
    case 'grand_central':
      return 'commercial';
    case 'freight_depot':
    case 'titan_foundry':
    case 'granary':
    case 'power_plant':
    case 'cargo_seaport':
      return 'industrial';
    default:
      return null;
  }
}

/** Relative chance of catching fire (1 = an ordinary workshop). Heavy industry burns most, shops least. */
export function fireRiskWeight(st: StructureType): number {
  switch (st) {
    case 'factory':
    case 'forge':
    case 'titan_foundry':
    case 'power_plant':
      return 2;
    case 'warehouse':
    case 'freight_depot':
    case 'granary':
      return 1.4;
    default:
      return incidentCategory(st) === 'industrial' ? 1 : isNightlifeVenue(st) ? 0.7 : 0.55;
  }
}

/** Chance per scan visit of a fire at a building, given how well a Fire Station covers it (0..1). Pure, for tests. */
export function fireStartChance(st: StructureType, fireStrength01: number): number {
  const q = Math.max(0, Math.min(1, fireStrength01));
  return FIRE_BASE_RISK * fireRiskWeight(st) * (1 - 0.8 * q);
}

/** Chance per scan visit of a crime at a shop with this crime risk and police strength (0..1). Pure, for tests. */
export function crimeStartChance(crimeRisk: number, policeStrength01: number): number {
  if (crimeRisk < CRIME_RISK_FLOOR) return 0;
  const q = Math.max(0, Math.min(1, policeStrength01));
  return (0.0005 + (crimeRisk - CRIME_RISK_FLOOR) * 0.00016) * (1 - 0.7 * q);
}

/** Real seconds a responder needs on scene to finish an incident. */
export function responseSeconds(kind: IncidentKind, severity: number): number {
  // [feat-budget-emergency]
  if (kind === 'blackout') return 8 + 3 * severity;
  if (kind === 'flood') return 9 + 3 * severity;
  if (kind === 'medical') return 3 + 2 * severity;
  // [/feat-budget-emergency]
  return kind === 'fire' ? 6 + 3 * severity : 4 + 2 * severity;
}

function labelOf(st: StructureType): string {
  return STRUCTURE_DEFS[st]?.label ?? st.replace(/_/g, ' ');
}

function footprintOf(t: Tile): { w: number; h: number } {
  return getMultiTileSize(t);
}

function eachFootprintTile(ctx: WorldContext, inc: CityIncident, fn: (t: Tile) => void): void {
  for (let dy = 0; dy < inc.h; dy++) {
    for (let dx = 0; dx < inc.w; dx++) {
      const t = ctx.tiles[inc.y + dy]?.[inc.x + dx];
      if (t) fn(t);
    }
  }
}

function newIncident(ctx: WorldContext, kind: IncidentKind, t: Tile, severity: 1 | 2 | 3, covered: boolean): CityIncident {
  const { w, h } = footprintOf(t);
  return {
    id: ctx.nextId(),
    kind,
    civId: t.ownerCivId ?? ctx.chosenCivId,
    x: t.x,
    y: t.y,
    w,
    h,
    structure: t.structure,
    startedAtTick: ctx.totalTicks,
    severity,
    phase: 'active',
    progress: 0,
    covered,
  };
}

/** Starts an incident (also used by tests and the debug API). Returns it, or null when one is already there. */
export function startIncident(
  ctx: WorldContext,
  kind: IncidentKind,
  t: Tile,
  severity: 1 | 2 | 3 = 1,
  opts?: { quiet?: boolean }
): CityIncident | null {
  const incs = (ctx.incidents ??= []);
  if (incs.some((i) => i.phase !== 'resolved' && i.kind === kind && i.x === t.x && i.y === t.y)) return null;
  const covered = kind === 'fire' ? Boolean(t.fireCoverage) : Boolean(t.safetyCoverage);
  // [feat-budget-emergency]
  if (isCivicHazardKind(kind)) return startCivicHazard(ctx, kind, t, severity, opts);
  // [/feat-budget-emergency]
  const inc = newIncident(ctx, kind, t, severity, covered);
  incs.push(inc);
  const civ = ctx.getCiv(inc.civId);
  const where = `the ${labelOf(inc.structure)}`; // [review-fix] name the building; the {x,y} payload still drives jump-to-location
  if (civ && civ.id === ctx.chosenCivId && !opts?.quiet) {
    if (kind === 'fire') {
      ctx.addChronicle(
        covered
          ? `🔥 Fire at ${where}! A fire engine is on its way.`
          : `🔥 Fire at ${where}! No Fire Station covers it - build one within 12 tiles or it will spread.`,
        covered ? 'warn' : 'urgent',
        { x: inc.x, y: inc.y }
      );
    } else {
      ctx.addChronicle(
        covered
          ? `🚨 ${inc.severity >= 2 ? 'Robbery' : 'Shoplifting'} at ${where}. Police are responding.`
          : `🚨 ${inc.severity >= 2 ? 'Robbery' : 'Shoplifting'} at ${where}. No Police Precinct covers it - build one within 12 tiles.`,
        covered ? 'info' : 'warn',
        { x: inc.x, y: inc.y }
      );
    }
  }
  return inc;
}

/** Ends an incident: it lingers `INCIDENT_RESOLVED_LINGER_SEC` for the renderer, then is dropped. */
export function finishIncident(ctx: WorldContext, inc: CityIncident): void {
  if (inc.phase === 'resolved') return;
  inc.phase = 'resolved';
  inc.progress = 1;
  inc.resolvedSec = 0;
  const u = inc.responderId !== undefined ? ctx.units.find((o) => o.id === inc.responderId) : undefined;
  if (u) {
    u.orderTargetId = undefined;
    u.orderX = undefined;
    u.orderY = undefined;
    u.state = 'return';
  }
  inc.responderId = undefined;
  // [feat-budget-emergency]
  releaseSupport(ctx, inc);
  // [/feat-budget-emergency]
}

/** A responder finished the job on scene: applies the result (fire out, arrest) and finishes the incident. */
export function resolveIncident(ctx: WorldContext, inc: CityIncident): void {
  if (inc.phase === 'resolved') return;
  const civ = ctx.getCiv(inc.civId);
  const mine = civ !== undefined && civ.id === ctx.chosenCivId;
  const where = `the ${labelOf(inc.structure)}`; // [review-fix] name the building; the {x,y} payload still drives jump-to-location
  // [feat-budget-emergency]
  if (isCivicHazardKind(inc.kind)) {
    if (mine) ctx.addChronicle(civicHazardResolvedText(inc.kind, where), 'good', { x: inc.x, y: inc.y });
    finishIncident(ctx, inc);
    return;
  }
  // [/feat-budget-emergency]
  if (inc.kind === 'fire') {
    eachFootprintTile(ctx, inc, (t) => {
      if (t.onFire > 0) t.onFire = 0;
      ctx.markTileDirty?.(t.x, t.y);
    });
    if (mine) ctx.addChronicle(`🚒 Fire at ${where} is out.`, 'good', { x: inc.x, y: inc.y });
  } else {
    eachFootprintTile(ctx, inc, (t) => {
      t.crimeRisk = Math.max(0, (t.crimeRisk ?? 0) - 18);
    });
    if (civ) civ.gold += 2 * inc.severity;
    if (mine) ctx.addChronicle(`🚓 Police arrested the culprits at ${where}.`, 'good', { x: inc.x, y: inc.y });
  }
  const responderId = inc.responderId;
  finishIncident(ctx, inc);
  if (inc.kind === 'crime' && responderId !== undefined) {
    const u = ctx.units.find((o) => o.id === responderId);
    if (u && u.hp > 0) {
      // Keep the car parked while the arrest plays out; stepIncidentsRealtime releases it after ARREST_HOLD_SEC.
      u.state = 'work';
      inc.holdingResponderId = u.id;
    }
  }
}

/**
 * A responder is on scene and has worked for `dt` real seconds: moves the incident's progress on and resolves it when
 * it reaches 1. Called by `stepEmergencyResponder` (units.ts) every frame.
 */
export function advanceResponse(ctx: WorldContext, inc: CityIncident, dt: number): void {
  if (inc.phase === 'resolved') return;
  inc.phase = 'on_scene';
  // [feat-budget-emergency]
  // Funding (and, for civic hazards, service strength) scales the work rate; exactly dt at 100 % funding.
  const workMult = incidentWorkMult(ctx, inc, responderRoleFor(inc.kind));
  if (workMult !== 1) {
    inc.progress = Math.min(1, inc.progress + (dt * workMult) / responseSeconds(inc.kind, inc.severity));
    if (inc.progress >= 1) resolveIncident(ctx, inc);
    return;
  }
  // [/feat-budget-emergency]
  inc.progress = Math.min(1, inc.progress + dt / responseSeconds(inc.kind, inc.severity));
  if (inc.progress >= 1) resolveIncident(ctx, inc);
}

// [review-fix] Municipal responders are exempt from the 260-unit ambient cap (fixes repair crews and ambulances never
// spawning in a busy city). They may use MUNICIPAL_UNIT_RESERVE extra slots; if even those are taken (other spawners do
// not all honour the cap) one idle villager or wildlife of the same civ is retired to make room.
function roomForResponder(ctx: WorldContext, civId: number | null): boolean {
  if (ctx.units.length < MUNICIPAL_UNIT_CAP) return true;
  for (const pass of ['villager', 'wildlife'] as const) {
    for (let i = ctx.units.length - 1; i >= 0; i--) {
      const u = ctx.units[i];
      if (u.role !== pass || u.hp <= 0 || u.orderTargetId !== undefined || u.carryAmount > 0) continue;
      if (pass === 'villager' && u.civId !== civId) continue;
      ctx.units.splice(i, 1);
      return true;
    }
  }
  return false;
}

/** The tile a responder should drive to: a street tile touching the building's footprint, nearest to (fromX, fromY). */
export function approachPoint(
  ctx: WorldContext,
  inc: Pick<CityIncident, 'x' | 'y' | 'w' | 'h'>,
  fromX: number,
  fromY: number
): { x: number; y: number } {
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  const consider = (x: number, y: number): void => {
    const t = ctx.tiles[y]?.[x];
    if (!t || !isRoadPassable(t)) return;
    const d = Math.hypot(x + 0.5 - fromX, y + 0.5 - fromY);
    if (d < bestD) {
      bestD = d;
      best = { x, y };
    }
  };
  for (let x = inc.x - 1; x <= inc.x + inc.w; x++) {
    consider(x, inc.y - 1);
    consider(x, inc.y + inc.h);
  }
  for (let y = inc.y; y < inc.y + inc.h; y++) {
    consider(inc.x - 1, y);
    consider(inc.x + inc.w, y);
  }
  return best ?? { x: inc.x + Math.floor(inc.w / 2), y: inc.y + Math.floor(inc.h / 2) };
}

/** Distance in tiles from a point to the edge of the incident's footprint (0 inside it). */
export function distanceToFootprint(inc: Pick<CityIncident, 'x' | 'y' | 'w' | 'h'>, px: number, py: number): number {
  const dx = Math.max(inc.x - px, 0, px - (inc.x + inc.w));
  const dy = Math.max(inc.y - py, 0, py - (inc.y + inc.h));
  return Math.hypot(dx, dy);
}

function stationsOf(ctx: WorldContext): { fire: Tile[]; police: Tile[] } {
  const rt = runtimeOf(ctx);
  if (
    rt.stations &&
    rt.stations.tiles === ctx.tiles &&
    ctx.totalTicks >= rt.stations.tick &&
    ctx.totalTicks - rt.stations.tick < 6
  ) {
    return rt.stations;
  }
  const fire: Tile[] = [];
  const police: Tile[] = [];
  // [feat-budget-emergency]
  const hospital: Tile[] = [];
  const depot: Tile[] = [];
  // [/feat-budget-emergency]
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId !== ctx.chosenCivId || t.buildProgress < 100) continue;
      if (t.structure === 'fire_station') fire.push(t);
      else if (t.structure === 'police_station') police.push(t);
      // [feat-budget-emergency]
      else if (t.structure === 'hospital' && isMultiTilePrimary(t)) hospital.push(t);
      else if (isRepairDepot(t.structure) && isMultiTilePrimary(t)) depot.push(t);
      // [/feat-budget-emergency]
    }
  }
  rt.stations = { tick: ctx.totalTicks, tiles: ctx.tiles, fire, police, hospital, depot };
  return rt.stations;
}

/** True when the chosen civ has a finished Fire Station / Police Precinct. */
export function hasStationFor(ctx: WorldContext, kind: IncidentKind): boolean {
  const s = stationsOf(ctx);
  // [feat-budget-emergency]
  if (isCivicHazardKind(kind)) return stationListFor(ctx, kind).length > 0;
  // [/feat-budget-emergency]
  return (kind === 'fire' ? s.fire : s.police).length > 0;
}

function assignResponder(ctx: WorldContext, inc: CityIncident, u: UnitAgent): void {
  const ap = approachPoint(ctx, inc, u.x, u.y);
  inc.responderId = u.id;
  u.orderTargetId = inc.id;
  u.orderX = ap.x;
  u.orderY = ap.y;
  u.state = 'move';
  u.stateTimer = 70;
}

/** True while a resolved incident keeps this responder parked (arrest hold). */
export function isHeld(ctx: WorldContext, unitId: number): boolean {
  const incs = ctx.incidents;
  if (!incs) return false;
  for (const i of incs) if (i.holdingResponderId === unitId) return true;
  return false;
}

function tryDispatch(ctx: WorldContext, inc: CityIncident): void {
  const role = responderRoleFor(inc.kind);
  const cx = inc.x + inc.w / 2;
  const cy = inc.y + inc.h / 2;
  let best: UnitAgent | null = null;
  let bestD = DISPATCH_RANGE;
  let fleet = 0;
  for (const u of ctx.units) {
    if (u.role !== role || u.civId !== inc.civId || u.hp <= 0) continue;
    fleet++;
    if (u.orderTargetId !== undefined) continue;
    if (isHeld(ctx, u.id)) continue;
    const d = Math.hypot(u.x - cx, u.y - cy);
    if (d < bestD) {
      bestD = d;
      best = u;
    }
  }
  if (!best) {
    // Everything is out: roll another one out of the nearest station.
    const stations = inc.kind === 'fire' ? stationsOf(ctx).fire : stationsOf(ctx).police;
    // [feat-budget-emergency]
    // Civic hazards, and fire / police at a funding other than 100 % (1, 2 or 3 responders per station), spawn here.
    const perStation = respondersPerStation(ctx.getCiv(inc.civId), role);
    if (isCivicHazardKind(inc.kind) || perStation !== RESPONDERS_PER_STATION) {
      const list = isCivicHazardKind(inc.kind) ? stationListFor(ctx, inc.kind) : stations;
      best = spawnFromStation(ctx, inc, role, list, fleet, cx, cy, perStation);
      if (best) assignResponder(ctx, inc, best);
      return;
    }
    // [/feat-budget-emergency]
    // [review-fix] municipal responders ignore the ambient 260 cap
    if (stations.length === 0) return;
    if (fleet >= Math.min(MAX_RESPONDERS_PER_ROLE, stations.length * RESPONDERS_PER_STATION)) return;
    let home: Tile | null = null;
    let homeD = DISPATCH_RANGE;
    for (const s of stations) {
      const d = Math.hypot(s.x + 0.5 - cx, s.y + 0.5 - cy);
      if (d < homeD) {
        homeD = d;
        home = s;
      }
    }
    if (!home) return;
    if (!roomForResponder(ctx, inc.civId)) return; // [review-fix]
    const civ = ctx.getCiv(inc.civId);
    best = ctx.spawnUnit({
      role,
      civId: inc.civId,
      x: home.x + 0.5,
      y: home.y + 0.5,
      tx: home.x + 0.5,
      ty: home.y + 0.5,
      state: 'idle',
      homeX: home.x,
      homeY: home.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 95,
      maxHp: 95,
      attack: 0,
      cooldown: 0,
      era: civ?.era ?? 1,
      animPhase: ctx.rng() * 6,
      stateTimer: 0.1,
    });
  }
  assignResponder(ctx, inc, best);
}

// [review-fix] The street follower in units.ts steers greedily toward its target and can park at a dead end of the grid
// (a medical call 20 tiles away sat 70 s at a blocked block while the road network did connect). When a dispatched
// responder has not moved for STUCK_SEC, plan a street route (BFS over road tiles) and feed it waypoint by waypoint
// through the unit's order point; an unreachable site releases the responder so the dispatcher can try another.
const STUCK_SEC = 3;
const STUCK_MOVE_TILES = 0.6;
/** Most street routes planned for one responder on one call before it is released. */
const MAX_ROUTE_TRIES = 6;
/** A waypoint counts as reached within this many tiles (units.ts stops a unit 0.9 short of its order point). */
const WAYPOINT_REACHED_TILES = 0.95;

export function planStreetRoute(
  ctx: WorldContext,
  fromX: number,
  fromY: number,
  goal: { x: number; y: number }
): { x: number; y: number }[] | null {
  const fx = Math.floor(fromX);
  const fy = Math.floor(fromY);
  let start: Tile | null = null;
  let startD = Infinity;
  for (let y = fy - 4; y <= fy + 4; y++) {
    for (let x = fx - 4; x <= fx + 4; x++) {
      const t = ctx.tiles[y]?.[x];
      if (!t || !isRoadPassable(t)) continue;
      const d = Math.hypot(x + 0.5 - fromX, y + 0.5 - fromY);
      if (d < startD) {
        startD = d;
        start = t;
      }
    }
  }
  if (!start) return null;
  const goalT = ctx.tiles[goal.y]?.[goal.x];
  if (!goalT || !isRoadPassable(goalT)) return null;
  const N = MAP_SIZE * MAP_SIZE;
  const parent = new Int32Array(N).fill(-2);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;
  const s0 = start.y * MAP_SIZE + start.x;
  const g0 = goal.y * MAP_SIZE + goal.x;
  parent[s0] = -1;
  queue[tail++] = s0;
  while (head < tail && parent[g0] === -2) {
    const cur = queue[head++];
    const cx = cur % MAP_SIZE;
    const cy = (cur - cx) / MAP_SIZE;
    for (let k = 0; k < 4; k++) {
      const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0);
      const ny = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const ni = ny * MAP_SIZE + nx;
      if (parent[ni] !== -2) continue;
      const nt = ctx.tiles[ny][nx];
      if (!isRoadPassable(nt)) continue;
      parent[ni] = cur;
      queue[tail++] = ni;
    }
  }
  if (parent[g0] === -2) return null;
  const tiles: { x: number; y: number }[] = [];
  for (let c = g0; c !== -1; c = parent[c]) tiles.push({ x: c % MAP_SIZE, y: Math.floor(c / MAP_SIZE) });
  tiles.reverse();
  // Waypoints: the first tile, every corner, the last tile. A corner is aimed at 0.45 tile PAST its centre (still inside the corner tile), so the unit
  // (which units.ts stops 0.9 short of its order point) ends up inside the corner tile, wherever the frame step lands, and its street follower can
  // take the next leg; the first and last tiles are aimed at exactly.
  const pts: { x: number; y: number }[] = [tiles[0]];
  for (let i = 1; i < tiles.length - 1; i++) {
    const a = tiles[i - 1];
    const b = tiles[i];
    const c = tiles[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (dx !== c.x - b.x || dy !== c.y - b.y) pts.push({ x: b.x + dx * 0.45, y: b.y + dy * 0.45 });
  }
  if (tiles.length > 1) pts.push(tiles[tiles.length - 1]);
  return pts;
}

function steerStuckResponder(ctx: WorldContext, rt: IncidentRuntime, inc: CityIncident, u: UnitAgent, dt: number): void {
  let route = rt.routes.get(inc.id);
  if (route && route.uid !== u.id) {
    rt.routes.delete(inc.id);
    route = undefined;
  }
  // units.ts starts work as soon as the unit is within 0.9 of its order point, which on a mid-route waypoint is not the
  // incident: undo that false arrival (the work a frame or two did is negligible).
  if (route && route.i < route.pts.length - 1 && inc.phase === 'on_scene' && distanceToFootprint(inc, u.x, u.y) > 1.7) {
    inc.phase = 'active';
    inc.progress = 0;
    u.state = 'move';
  }
  if (u.state !== 'move' || inc.phase === 'on_scene') {
    rt.watch.delete(inc.id);
    rt.routes.delete(inc.id);
    return;
  }
  if (route) {
    while (
      route.i < route.pts.length - 1 &&
      Math.hypot(route.pts[route.i].x + 0.5 - u.x, route.pts[route.i].y + 0.5 - u.y) <= WAYPOINT_REACHED_TILES
    ) {
      route.i++;
    }
    u.orderX = route.pts[route.i].x;
    u.orderY = route.pts[route.i].y;
  }
  // Stuck check (also on a route: a big frame step can overshoot a corner, so plan again from where the unit is).
  const w = rt.watch.get(inc.id);
  if (!w || w.uid !== u.id || Math.hypot(u.x - w.x, u.y - w.y) > STUCK_MOVE_TILES) {
    rt.watch.set(inc.id, { uid: u.id, x: u.x, y: u.y, t: 0 });
    return;
  }
  w.t += dt;
  if (w.t < STUCK_SEC) return;
  rt.watch.delete(inc.id);
  const goal = route ? route.goal : u.orderX !== undefined && u.orderY !== undefined ? { x: u.orderX, y: u.orderY } : null;
  const tries = route ? route.tries + 1 : 1;
  const pts = goal && tries <= MAX_ROUTE_TRIES ? planStreetRoute(ctx, u.x, u.y, goal) : null;
  if (!pts || !goal) {
    // Cannot reach the site by street: give up this unit, the dispatcher may pick another.
    rt.routes.delete(inc.id);
    u.stateTimer = 0;
    return;
  }
  rt.routes.set(inc.id, { uid: u.id, pts, i: 0, goal, tries });
}

/** Every frame: dispatches responders to unanswered incidents, frees dead/lost ones, drops faded resolved incidents. */
export function stepIncidentsRealtime(ctx: WorldContext, dt: number): void {
  const incs = ctx.incidents;
  if (!incs || incs.length === 0 || dt <= 0) return;
  const rt = runtimeOf(ctx);
  rt.dispatchClock += dt;
  const dispatchNow = rt.dispatchClock >= DISPATCH_INTERVAL_SEC;
  if (dispatchNow) rt.dispatchClock = 0;
  for (let i = incs.length - 1; i >= 0; i--) {
    const inc = incs[i];
    if (inc.phase === 'resolved') {
      inc.resolvedSec = (inc.resolvedSec ?? 0) + dt;
      if (inc.holdingResponderId !== undefined && inc.resolvedSec >= ARREST_HOLD_SEC) {
        const held = ctx.units.find((o) => o.id === inc.holdingResponderId);
        if (held && held.hp > 0 && held.orderTargetId === undefined) held.state = 'return';
        inc.holdingResponderId = undefined;
      }
      if (inc.resolvedSec >= INCIDENT_RESOLVED_LINGER_SEC) incs.splice(i, 1);
      rt.watch.delete(inc.id); // [review-fix]
      rt.routes.delete(inc.id);
      continue;
    }
    if (inc.responderId !== undefined) {
      const u = ctx.units.find((o) => o.id === inc.responderId);
      if (!u || u.hp <= 0 || u.orderTargetId !== inc.id) {
        inc.responderId = undefined;
        if (inc.phase === 'on_scene') inc.phase = 'active';
      } else if (u.stateTimer <= 0 && inc.phase !== 'on_scene') {
        // Could not get there in time (blocked street): give up and let another unit try.
        u.orderTargetId = undefined;
        u.orderX = undefined;
        u.orderY = undefined;
        u.state = 'return';
        inc.responderId = undefined;
        rt.watch.delete(inc.id); // [review-fix]
        rt.routes.delete(inc.id);
      } else {
        steerStuckResponder(ctx, rt, inc, u, dt); // [review-fix]
      }
    } else if (rt.routes.size > 0 || rt.watch.size > 0) {
      rt.watch.delete(inc.id); // [review-fix]
      rt.routes.delete(inc.id);
    }
    // [feat-budget-emergency]
    if (inc.responderId === undefined) {
      // Underfunded services roll late: wait out the funding delay before the first dispatch (0 s at 100 %).
      const delay = dispatchDelaySec(incidentWorkMult(ctx, inc, responderRoleFor(inc.kind)));
      if (delay > 0) {
        inc.waitSec = (inc.waitSec ?? 0) + dt;
        if (inc.waitSec < delay) continue;
      }
    }
    if (inc.kind === 'fire' && dispatchNow) stepFireSupport(ctx, inc);
    // [/feat-budget-emergency]
    if (inc.responderId === undefined && dispatchNow) tryDispatch(ctx, inc);
  }
}

function burnDown(ctx: WorldContext, inc: CityIncident): void {
  inc.burnedDown = true;
  ctx.destroyStructureAt(inc.x, inc.y, true);
  // Clear onFire & scorch the burned footprint so freshly collapsed buildings hand off cleanly to collapse burst + smoldering charred rubble.
  eachFootprintTile(ctx, inc, (ft) => {
    ft.onFire = 0;
    if (ft.terrain === 'grass' || ft.terrain === 'fertile' || ft.terrain === 'forest') {
      ft.terrain = 'scorched';
    }
    ctx.markTileDirty?.(ft.x, ft.y);
  });
  const civ = ctx.getCiv(inc.civId);
  if (civ && civ.id === ctx.chosenCivId) {
    ctx.addChronicle(
      `🔥 The ${labelOf(inc.structure)} burned to the ground!`,
      'urgent',
      { x: inc.x, y: inc.y }
    );
  }
  finishIncident(ctx, inc);
}

function igniteNeighbour(ctx: WorldContext, inc: CityIncident, active: ReadonlySet<number>): void {
  const candidates: Tile[] = [];
  for (let y = inc.y - 2; y <= inc.y + inc.h + 1; y++) {
    for (let x = inc.x - 2; x <= inc.x + inc.w + 1; x++) {
      const t = ctx.tiles[y]?.[x];
      if (!t || t.ownerCivId !== inc.civId || t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
      if (!incidentCategory(t.structure) || active.has(t.y * MAP_SIZE + t.x)) continue;
      if (t.x === inc.x && t.y === inc.y) continue;
      candidates.push(t);
    }
  }
  if (candidates.length === 0) return;
  const victim = candidates[Math.floor(ctx.rng() * candidates.length)];
  const started = startIncident(ctx, 'fire', victim, 1, { quiet: true });
  if (started) {
    const tail = started.covered ? 'A fire engine is on its way.' : 'No Fire Station covers it - build one within 12 tiles.';
    ctx.addChronicle(`🔥 The blaze spread to the neighbouring ${labelOf(victim.structure)}! ${tail}`, 'urgent', {
      x: victim.x,
      y: victim.y,
    });
  }
}

function advanceIncident(ctx: WorldContext, inc: CityIncident, active: ReadonlySet<number>): void {
  if (inc.phase === 'resolved') return;
  const t = ctx.tiles[inc.y]?.[inc.x];
  const civ = ctx.getCiv(inc.civId);
  if (!t || t.structure !== inc.structure || !civ || !civ.isAlive) {
    finishIncident(ctx, inc);
    return;
  }
  const age = ctx.totalTicks - inc.startedAtTick;
  // [feat-budget-emergency]
  if (isCivicHazardKind(inc.kind)) {
    advanceCivicHazard(ctx, inc, inc.kind, civ, t, age);
    return;
  }
  // [/feat-budget-emergency]
  if (inc.kind === 'fire') {
    if (inc.phase === 'active') {
      inc.severity = Math.max(inc.severity, Math.min(3, 1 + Math.floor(age / FIRE_GROW_TICKS))) as 1 | 2 | 3;
    }
    const rate = inc.phase === 'on_scene' ? 0.35 : 1;
    const wasBattered = t.maxHp > 0 && t.hp < t.maxHp * 0.45;
    t.hp -= (t.maxHp || 100) * FIRE_DAMAGE_PER_SEVERITY * inc.severity * rate;
    // The renderer draws a building scorched once it is below 45% health, so repaint the lot when it crosses that line.
    if (!wasBattered && t.maxHp > 0 && t.hp < t.maxHp * 0.45) ctx.markTileDirty?.(t.x, t.y);
    if (incidentCategory(inc.structure) === 'commercial') {
      t.retailStock = Math.max(0, (t.retailStock ?? 50) - 2);
    }
    if (t.hp <= 0) {
      burnDown(ctx, inc);
      return;
    }
    if (inc.phase === 'active' && inc.severity === 3 && age % 3 === 0 && ctx.rng() < 0.35) {
      const fires = countActive(ctx, 'fire');
      if (fires < MAX_ACTIVE_FIRES + 1) igniteNeighbour(ctx, inc, active);
    }
    return;
  }
  // Crime: until police arrive the shop loses cash and stock.
  if (inc.phase === 'active') {
    civ.gold = Math.max(0, civ.gold - 0.5 * inc.severity);
    t.retailStock = Math.max(0, (t.retailStock ?? 50) - 3);
    if (age >= CRIME_ESCAPE_TICKS + 6 * inc.severity) {
      civ.gold = Math.max(0, civ.gold - 6 * inc.severity);
      eachFootprintTile(ctx, inc, (ft) => {
        ft.crimeRisk = Math.min(100, (ft.crimeRisk ?? 0) + 8);
      });
      if (civ.id === ctx.chosenCivId) {
        ctx.addChronicle(
          `🚨 The culprits got away from the ${labelOf(inc.structure)}. More police patrols would help.`,
          'warn',
          { x: inc.x, y: inc.y }
        );
      }
      inc.escaped = true;
      finishIncident(ctx, inc);
    }
  }
}

function countActive(ctx: WorldContext, kind: IncidentKind): number {
  let n = 0;
  for (const i of ctx.incidents ?? []) if (i.kind === kind && i.phase !== 'resolved') n++;
  return n;
}

function scanForNewIncidents(ctx: WorldContext, rt: IncidentRuntime, active: Set<number>): void {
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.isAlive || ctx.totalTicks < INCIDENT_WARMUP_TICKS) return;
  const firesOn = civ.era >= 2 && isCrisisEnabled(ctx, 'disasters');
  const crimesOn = civ.era >= 2;
  if (!firesOn && !crimesOn) return;
  let fires = countActive(ctx, 'fire');
  let crimes = countActive(ctx, 'crime');
  const canFire = firesOn && fires < MAX_ACTIVE_FIRES && ctx.totalTicks >= rt.nextFireTick;
  const canCrime = crimesOn && crimes < MAX_ACTIVE_CRIMES && ctx.totalTicks >= rt.nextCrimeTick;
  const y0 = rt.scanRow;
  rt.scanRow = (rt.scanRow + SCAN_ROWS_PER_TICK) % MAP_SIZE;
  if (!canFire && !canCrime) return;
  const y1 = Math.min(MAP_SIZE, y0 + SCAN_ROWS_PER_TICK);
  for (let y = y0; y < y1; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId !== ctx.chosenCivId || t.buildProgress < 100 || t.structure === 'none') continue;
      const cat = incidentCategory(t.structure);
      if (!cat || !isMultiTilePrimary(t) || active.has(y * MAP_SIZE + x)) continue;
      if (canFire && fires < MAX_ACTIVE_FIRES && ctx.totalTicks >= rt.nextFireTick) {
        const q = getServiceStrength(ctx, 'fire', x, y) / 100;
        if (ctx.rng() < fireStartChance(t.structure, q)) {
          if (startIncident(ctx, 'fire', t, 1)) {
            fires++;
            rt.nextFireTick = ctx.totalTicks + FIRE_COOLDOWN_TICKS;
            active.add(y * MAP_SIZE + x);
            continue;
          }
        }
      }
      if (canCrime && crimes < MAX_ACTIVE_CRIMES && cat === 'commercial' && ctx.totalTicks >= rt.nextCrimeTick) {
        const risk = t.crimeRisk ?? 0;
        if (risk >= CRIME_RISK_FLOOR) {
          const q = getServiceStrength(ctx, 'police', x, y) / 100;
          if (ctx.rng() < crimeStartChance(risk, q)) {
            const rich = t.structure === 'bank' || t.structure === 'stock_exchange' || t.structure === 'emporium';
            const roll = ctx.rng();
            const severity: 1 | 2 | 3 = roll < (rich ? 0.35 : 0.7) ? 1 : roll < (rich ? 0.85 : 0.95) ? 2 : 3;
            if (startIncident(ctx, 'crime', t, severity)) {
              crimes++;
              rt.nextCrimeTick = ctx.totalTicks + CRIME_COOLDOWN_TICKS;
              active.add(y * MAP_SIZE + x);
            }
          }
        }
      }
    }
  }
}

/** Once per world tick: starts new fires and crimes, grows and damages the live ones. */
export function stepIncidentsTick(ctx: WorldContext): void {
  const incs = (ctx.incidents ??= []);
  const rt = runtimeOf(ctx);
  const active = new Set<number>();
  for (const inc of incs) if (inc.phase !== 'resolved') active.add(inc.y * MAP_SIZE + inc.x);
  for (const inc of incs.slice()) advanceIncident(ctx, inc, active);
  scanForNewIncidents(ctx, rt, active);
  // [feat-budget-emergency]
  scanForCivicHazards(ctx, rt, active);
  // [/feat-budget-emergency]
}

/** Per-building warning for the inspector: what protects (or does not protect) a commercial / industrial building. */
export function protectionStatus(
  t: Pick<Tile, 'structure' | 'fireCoverage' | 'safetyCoverage'>
): { fireOk: boolean; policeOk: boolean; needsFire: boolean; needsPolice: boolean } | null {
  const cat = incidentCategory(t.structure);
  if (!cat) return null;
  return {
    fireOk: Boolean(t.fireCoverage),
    policeOk: Boolean(t.safetyCoverage),
    needsFire: true,
    needsPolice: cat === 'commercial',
  };
}

// [feat-budget-emergency]
// ---- civic hazards: blackouts, floods and medical emergencies ----------------------------------------------------

/** Tuning for the civic hazards. `enabled` exists for tests (it lets a test prove the hazards leave no trace when off). */
export const HAZARD_CFG = {
  enabled: true,
  /** Ticks of grace at the start of a game (on top of being Age II or later). */
  warmupTicks: 120,
  minEra: 2,
  /** Rows scanned per tick for new hazards (a full pass takes MAP_SIZE / this ticks). */
  scanRowsPerTick: 16,
  maxActive: { blackout: 2, flood: 2, medical: 3 } as Record<CivicHazardKind, number>,
  cooldownTicks: { blackout: 36, flood: 48, medical: 18 } as Record<CivicHazardKind, number>,
  /** Chance per scan visit of a qualifying building, before the multipliers. */
  // [review-fix] blackout and medical doubled: at 0.00001 / 0.00003 a 3 game-hour session saw 2 blackouts and 4 calls.
  baseChance: { blackout: 0.00002, flood: 0.0002, medical: 0.00006 } as Record<CivicHazardKind, number>,
  /** An unanswered blackout / flood gets one step worse after this many ticks (medical calls do not grow). */
  growTicks: { blackout: 12, flood: 10, medical: 0 } as Record<CivicHazardKind, number>,
  /** An unanswered hazard ends by itself (with a penalty) after this many ticks plus 4 per severity. */
  giveUpTicks: { blackout: 55, flood: 60, medical: 26 } as Record<CivicHazardKind, number>,
  minPopulation: { blackout: 40, flood: 0, medical: 60 } as Record<CivicHazardKind, number>,
};

/** [review-fix] Gold lost per severity step when a hazard ends unanswered (blackout: stock and trade, flood: clean-up, medical: bills). */
const UNANSWERED_COST: Record<CivicHazardKind, number> = { blackout: 120, flood: 100, medical: 80 };

/** Buildings repair crews roll out of (the public works yards). */
export function isRepairDepot(st: StructureType): boolean {
  return st === 'power_plant' || st === 'substation' || st === 'water_tower' || st === 'town_hall';
}

/** Stations that answer a civic hazard: hospitals for medical calls, repair depots for blackouts and floods. */
export function stationListFor(ctx: WorldContext, kind: CivicHazardKind): Tile[] {
  const s = stationsOf(ctx) as NonNullable<IncidentRuntime['stations']>;
  return kind === 'medical' ? s.hospital : s.depot;
}

/** Deterministic roll in [0, 1) from a tick, a tile and a salt (does not touch `ctx.rng`). */
function hazardRoll(tick: number, x: number, y: number, salt: number): number {
  let h = Math.imul(tick | 0, 73856093) ^ Math.imul(x | 0, 19349663) ^ Math.imul(y | 0, 83492791) ^ Math.imul(salt | 0, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Rolls a responder out of the nearest station for a civic hazard (or for fire / police at a non-default funding),
 * within MAX_RESPONDERS_PER_ROLE and `stations x perStation`. The animation phase comes from the incident id, not
 * `ctx.rng`, so a hazard response does not shift the random stream.
 */
function spawnFromStation(
  ctx: WorldContext,
  inc: CityIncident,
  role: EmergencyRole,
  stations: Tile[],
  fleet: number,
  cx: number,
  cy: number,
  perStation: number
): UnitAgent | null {
  if (stations.length === 0) return null; // [review-fix] no ambient 260 cap for responders (roomForResponder)
  if (fleet >= Math.min(MAX_RESPONDERS_PER_ROLE, stations.length * perStation)) return null;
  let home: Tile | null = null;
  let homeD = DISPATCH_RANGE;
  for (const s of stations) {
    const d = Math.hypot(s.x + 0.5 - cx, s.y + 0.5 - cy);
    if (d < homeD) {
      homeD = d;
      home = s;
    }
  }
  if (!home) return null;
  if (!roomForResponder(ctx, inc.civId)) return null; // [review-fix]
  const civ = ctx.getCiv(inc.civId);
  return ctx.spawnUnit({
    role,
    civId: inc.civId,
    x: home.x + 0.5,
    y: home.y + 0.5,
    tx: home.x + 0.5,
    ty: home.y + 0.5,
    state: 'idle',
    homeX: home.x,
    homeY: home.y,
    carryType: 'none',
    carryAmount: 0,
    hp: 95,
    maxHp: 95,
    attack: 0,
    cooldown: 0,
    era: civ?.era ?? 1,
    animPhase: (inc.id % 600) / 100,
    stateTimer: 0.1,
  });
}

/** Sends a fire's standby ambulance home (if any). */
function releaseSupport(ctx: WorldContext, inc: CityIncident): void {
  if (inc.supportId === undefined) return;
  const u = ctx.units.find((o) => o.id === inc.supportId);
  if (u && u.orderTargetId === inc.id) {
    u.orderTargetId = undefined;
    u.orderX = undefined;
    u.orderY = undefined;
    u.state = 'return';
  }
  inc.supportId = undefined;
}

/**
 * A serious fire (severity 2+) gets an ambulance standing by when the city has a Hospital in dispatch range: an idle
 * one nearby, or one rolled out of the hospital. It parks at the scene until the fire is over.
 */
function stepFireSupport(ctx: WorldContext, inc: CityIncident): void {
  if (inc.phase === 'resolved') return;
  if (inc.supportId !== undefined) {
    const u = ctx.units.find((o) => o.id === inc.supportId);
    if (!u || u.hp <= 0 || u.orderTargetId !== inc.id || (u.stateTimer <= 0 && u.state !== 'work')) releaseSupport(ctx, inc);
    return;
  }
  if (inc.severity < 2) return;
  const hospitals = stationsOf(ctx) as NonNullable<IncidentRuntime['stations']>;
  if (hospitals.hospital.length === 0) return;
  const cx = inc.x + inc.w / 2;
  const cy = inc.y + inc.h / 2;
  let best: UnitAgent | null = null;
  let bestD = DISPATCH_RANGE;
  let fleet = 0;
  for (const u of ctx.units) {
    if (u.role !== 'medic_cart' || u.civId !== inc.civId || u.hp <= 0) continue;
    fleet++;
    if (u.orderTargetId !== undefined || isHeld(ctx, u.id)) continue;
    const d = Math.hypot(u.x - cx, u.y - cy);
    if (d < bestD) {
      bestD = d;
      best = u;
    }
  }
  if (!best) {
    best = spawnFromStation(
      ctx,
      inc,
      'medic_cart',
      hospitals.hospital,
      fleet,
      cx,
      cy,
      respondersPerStation(ctx.getCiv(inc.civId), 'medic_cart')
    );
  }
  if (!best) return;
  const ap = approachPoint(ctx, inc, best.x, best.y);
  inc.supportId = best.id;
  best.orderTargetId = inc.id;
  best.orderX = ap.x;
  best.orderY = ap.y;
  best.state = 'move';
  best.stateTimer = 70;
}

const HAZARD_TEXT: Record<CivicHazardKind, { icon: string; start: string; covered: string; uncovered: string }> = {
  blackout: {
    icon: '⚡',
    start: 'Power cut at',
    covered: 'A repair crew is on its way.',
    uncovered: 'No repair depot can send a crew - build a Power Plant, Substation, Water Tower or Town Hall nearby.',
  },
  flood: {
    icon: '🌊',
    start: 'Flooding at',
    covered: 'A repair crew is coming with pumps.',
    uncovered: 'No repair depot can send pumps - build a Power Plant, Substation, Water Tower or Town Hall nearby.',
  },
  medical: {
    icon: '🚑',
    start: 'Medical emergency at',
    covered: 'An ambulance is on its way.',
    uncovered: 'No Hospital can send an ambulance - build one within reach.',
  },
};

function startCivicHazard(
  ctx: WorldContext,
  kind: CivicHazardKind,
  t: Tile,
  severity: 1 | 2 | 3,
  opts?: { quiet?: boolean }
): CityIncident {
  const covered = stationListFor(ctx, kind).length > 0;
  const inc = newIncident(ctx, kind, t, severity, covered);
  (ctx.incidents ??= []).push(inc);
  const civ = ctx.getCiv(inc.civId);
  if (civ && civ.id === ctx.chosenCivId && !opts?.quiet) {
    const tx = HAZARD_TEXT[kind];
    ctx.addChronicle(
      `${tx.icon} ${tx.start} the ${labelOf(inc.structure)}. ${covered ? tx.covered : tx.uncovered}`,
      covered ? 'warn' : 'urgent',
      { x: inc.x, y: inc.y }
    );
  }
  return inc;
}

function civicHazardResolvedText(kind: CivicHazardKind, where: string): string {
  if (kind === 'blackout') return `⚡ The repair crew restored power at ${where}.`;
  if (kind === 'flood') return `🌊 The repair crew pumped out the water at ${where}.`;
  return `🚑 The ambulance crew treated the patient at ${where}.`;
}

/** Once per tick for a live civic hazard: grows it, applies its cost, or ends it (with a penalty) when nobody came. */
function advanceCivicHazard(
  ctx: WorldContext,
  inc: CityIncident,
  kind: CivicHazardKind,
  civ: NonNullable<ReturnType<WorldContext['getCiv']>>,
  t: Tile,
  age: number
): void {
  const grow = HAZARD_CFG.growTicks[kind];
  if (inc.phase === 'active' && grow > 0) {
    inc.severity = Math.max(inc.severity, Math.min(3, 1 + Math.floor(age / grow))) as 1 | 2 | 3;
  }
  if (kind === 'blackout' && inc.phase === 'active') {
    // Shops and homes in the dark lose business.
    // [review-fix] was 0.25 x severity: an unanswered blackout was a rounding error against the city's income.
    civ.gold = Math.max(0, civ.gold - 2 * inc.severity);
  } else if (kind === 'flood') {
    const rate = inc.phase === 'on_scene' ? 0.3 : 1;
    const maxHp = t.maxHp || 100;
    const floor = maxHp * 0.3; // a flood damages, it never knocks a building down
    if (t.hp > floor) {
      const wasBattered = t.maxHp > 0 && t.hp < t.maxHp * 0.45;
      t.hp = Math.max(floor, t.hp - maxHp * 0.012 * inc.severity * rate);
      if (!wasBattered && t.maxHp > 0 && t.hp < t.maxHp * 0.45) ctx.markTileDirty?.(t.x, t.y);
    }
    if (incidentCategory(inc.structure) === 'commercial') t.retailStock = Math.max(0, (t.retailStock ?? 50) - 2);
  }
  if (inc.phase !== 'active' || age < HAZARD_CFG.giveUpTicks[kind] + 4 * inc.severity) return;
  const where = `the ${labelOf(inc.structure)}`; // [review-fix] name the building; the {x,y} payload still drives jump-to-location
  let text: string;
  if (kind === 'blackout') {
    // [review-fix] an unanswered outage costs a few hundred gold (spoiled stock, idle shops) and a little health.
    civ.gold = Math.max(0, civ.gold - UNANSWERED_COST.blackout * inc.severity);
    addHealthDrain(civ, 3 * inc.severity);
    text = `⚡ Power at ${where} came back on its own after a long outage. Build a Power Plant, Substation, Water Tower or Town Hall nearby so repair crews can come, or raise the Water & Power budget.`;
  } else if (kind === 'flood') {
    civ.gold = Math.max(0, civ.gold - UNANSWERED_COST.flood * inc.severity); // [review-fix] clean-up bill
    text = `🌊 The water at ${where} drained away by itself and left damage. Repair crews need a depot (Power Plant, Substation, Water Tower or Town Hall) and a road to the site.`;
  } else {
    // [review-fix] was a one-point health dip that the 50/50 smoothing erased within two ticks; now a persistent drain
    // (which the Health need, and so the city mood, feels for about 30 ticks) plus the hospital bill.
    civ.health = Math.max(0, civ.health - inc.severity);
    addHealthDrain(civ, 5 * inc.severity);
    civ.gold = Math.max(0, civ.gold - UNANSWERED_COST.medical * inc.severity);
    text = `🚑 No ambulance reached the patient at ${where}; neighbours drove them in. Build a Hospital within reach or raise Health funding.`;
  }
  if (civ.id === ctx.chosenCivId) ctx.addChronicle(text, 'warn', { x: inc.x, y: inc.y });
  finishIncident(ctx, inc);
}

function hazardBuildingCategory(st: StructureType): 'residential' | 'commercial' | 'industrial' | null {
  const cat = getStructureZoneCategory(st);
  if (cat === 'residential' || cat === 'commercial' || cat === 'industrial') return cat;
  return incidentCategory(st);
}

function isWaterside(ctx: WorldContext, t: Tile): boolean {
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const n = ctx.tiles[t.y + dy]?.[t.x + dx];
    if (n && (n.terrain === 'water' || n.terrain === 'deep_water')) return true;
  }
  return false;
}

/**
 * Once per tick: rolls new civic hazards on a slice of rows. Every gate (switches, era, warm-up, population, caps,
 * cooldowns) is checked before the scan, and rolls hash the tick and tile, so with the switches off nothing here runs
 * and the sim is unchanged.
 */
function scanForCivicHazards(ctx: WorldContext, rt: IncidentRuntime, active: Set<number>): void {
  if (!HAZARD_CFG.enabled || !isCrisisEnabled(ctx, 'disasters')) return;
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.isAlive || civ.era < HAZARD_CFG.minEra || ctx.totalTicks < HAZARD_CFG.warmupTicks) return;
  const counts: Record<CivicHazardKind, number> = { blackout: 0, flood: 0, medical: 0 };
  for (const i of ctx.incidents ?? []) if (i.phase !== 'resolved' && isCivicHazardKind(i.kind)) counts[i.kind]++;
  const can = (k: CivicHazardKind): boolean =>
    civicHazardAllowed(ctx, k) &&
    civ.population >= HAZARD_CFG.minPopulation[k] &&
    counts[k] < HAZARD_CFG.maxActive[k] &&
    ctx.totalTicks >= rt.nextHazardTick[k];
  let canBlackout = can('blackout');
  let canFlood = can('flood');
  let canMedical = can('medical');
  if (!canBlackout && !canFlood && !canMedical) return;

  const healthEff = fundingEffect(fundingPct(civ, 'health'));
  const utilMult = getDepartmentBudgetMult(civ, 'utilities');
  const surge = (civ.hazardReport?.activeFloodedTiles ?? 0) > 0 ? 3 : 1;
  const tick = ctx.totalTicks;
  const y0 = rt.hazardRow;
  rt.hazardRow = (rt.hazardRow + HAZARD_CFG.scanRowsPerTick) % MAP_SIZE;
  const y1 = Math.min(MAP_SIZE, y0 + HAZARD_CFG.scanRowsPerTick);
  const started = (k: CivicHazardKind, t: Tile, severity: 1 | 2 | 3): boolean => {
    if (!startIncident(ctx, k, t, severity)) return false;
    rt.nextHazardTick[k] = tick + HAZARD_CFG.cooldownTicks[k];
    active.add(t.y * MAP_SIZE + t.x);
    return true;
  };
  for (let y = y0; y < y1 && (canBlackout || canFlood || canMedical); y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId !== ctx.chosenCivId || t.buildProgress < 100 || t.structure === 'none') continue;
      const cat = hazardBuildingCategory(t.structure);
      if (!cat || !isMultiTilePrimary(t) || active.has(y * MAP_SIZE + x)) continue;
      if (canMedical && (cat === 'residential' || cat === 'commercial')) {
        const q = getServiceStrength(ctx, 'health', x, y) / 100;
        const chance = HAZARD_CFG.baseChance.medical * (1.6 - 0.6 * q) * (2 - healthEff);
        if (hazardRoll(tick, x, y, 1) < chance && started('medical', t, hazardRoll(tick, x, y, 4) < 0.25 ? 2 : 1)) {
          canMedical = false;
          continue;
        }
      }
      if (canBlackout && t.powered === true) {
        const chance = HAZARD_CFG.baseChance.blackout * (2 - utilMult);
        if (hazardRoll(tick, x, y, 2) < chance && started('blackout', t, 1)) {
          canBlackout = false;
          continue;
        }
      }
      if (canFlood && t.elevation <= 1 && isWaterside(ctx, t)) {
        const chance = HAZARD_CFG.baseChance.flood * surge;
        if (hazardRoll(tick, x, y, 3) < chance && started('flood', t, 1)) {
          canFlood = false;
          continue;
        }
      }
    }
  }
}

/**
 * Ends live civic hazards of the given kinds at once (no penalty, no chronicle): used when the player switches a
 * crisis off (WorldState.setCrisisSettings), so nothing keeps costing gold under a switch that says it is off.
 */
export function standDownCivicHazards(ctx: WorldContext, kinds: readonly CivicHazardKind[]): number {
  let n = 0;
  for (const inc of ctx.incidents ?? []) {
    if (inc.phase === 'resolved' || !isCivicHazardKind(inc.kind) || !kinds.includes(inc.kind)) continue;
    finishIncident(ctx, inc);
    n++;
  }
  return n;
}
// [/feat-budget-emergency]
