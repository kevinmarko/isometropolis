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

export type EmergencyRole = Extract<UnitRole, 'fire_engine' | 'police_car'>;

interface IncidentRuntime {
  scanRow: number;
  nextFireTick: number;
  nextCrimeTick: number;
  dispatchClock: number;
  stations: { tick: number; tiles: Tile[][]; fire: Tile[]; police: Tile[] } | null;
}

const RUNTIME = new WeakMap<object, IncidentRuntime>();

function runtimeOf(ctx: WorldContext): IncidentRuntime {
  let rt = RUNTIME.get(ctx);
  if (!rt) {
    rt = { scanRow: 0, nextFireTick: 0, nextCrimeTick: 0, dispatchClock: 0, stations: null };
    RUNTIME.set(ctx, rt);
  }
  return rt;
}

/** Drops the cached incident runtime (station cache, spawn cooldowns). Call when the world is replaced or restored. */
export function resetIncidentRuntime(ctx: object): void {
  RUNTIME.delete(ctx);
}

export function responderRoleFor(kind: IncidentKind): EmergencyRole {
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
  const inc = newIncident(ctx, kind, t, severity, covered);
  incs.push(inc);
  const civ = ctx.getCiv(inc.civId);
  const where = `${labelOf(inc.structure)} at (${inc.x}, ${inc.y})`;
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
}

/** A responder finished the job on scene: applies the result (fire out, arrest) and finishes the incident. */
export function resolveIncident(ctx: WorldContext, inc: CityIncident): void {
  if (inc.phase === 'resolved') return;
  const civ = ctx.getCiv(inc.civId);
  const mine = civ !== undefined && civ.id === ctx.chosenCivId;
  const where = `${labelOf(inc.structure)} at (${inc.x}, ${inc.y})`;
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
  inc.progress = Math.min(1, inc.progress + dt / responseSeconds(inc.kind, inc.severity));
  if (inc.progress >= 1) resolveIncident(ctx, inc);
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
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId !== ctx.chosenCivId || t.buildProgress < 100) continue;
      if (t.structure === 'fire_station') fire.push(t);
      else if (t.structure === 'police_station') police.push(t);
    }
  }
  rt.stations = { tick: ctx.totalTicks, tiles: ctx.tiles, fire, police };
  return rt.stations;
}

/** True when the chosen civ has a finished Fire Station / Police Precinct. */
export function hasStationFor(ctx: WorldContext, kind: IncidentKind): boolean {
  const s = stationsOf(ctx);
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
    if (stations.length === 0 || ctx.units.length >= 260) return;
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
      }
    }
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
      `🔥 ${labelOf(inc.structure)} at (${inc.x}, ${inc.y}) burned to the ground!`,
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
          `🚨 The culprits got away from ${labelOf(inc.structure)} at (${inc.x}, ${inc.y}). More police patrols would help.`,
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
