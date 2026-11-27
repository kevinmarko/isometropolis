/**
 * Sea invasions for computer-run civilisations, so island maps get wars too.
 *
 * When no land route links a computer civ to its enemy, aiRivalry.ts asks this module for a *sea route*: a launch
 * site with navigable water beside it, a water path from there, and a free land tile near the enemy's nearest town
 * hall to come ashore on. The launch site is one of the civ's ports (dock, seaport or sea fort) or, when its ports face
 * other waters (a dock on a lake), a stretch of its own coast; either way a civ needs at least one port. The invasion then runs in four phases, saved with the
 * civ as `AiRivalryState.naval`:
 *
 *   1. muster    - the field army marches to the launch site; the civ's warships gather on the water beside it.
 *   2. sailing   - troops board (a few per ship; transports are bought with Gold when the navy is too small). A
 *                  boarded unit rides its ship (`UnitAgent.embarkedOn`, followed in units.ts) and is lost if the
 *                  ship sinks. Ships sail tile by tile along a water distance field; escorts stop to fight enemy
 *                  ships. A carrier that reaches the landing puts its troops ashore on free land tiles.
 *   3. ashore    - the landed troops are an ordinary field army: the land campaign in aiRivalry.ts marches them on
 *                  the nearest enemy town hall. The ships sail home.
 *   4. returning - after peace (or a failed landing) the ships sail home and put any troops still aboard ashore
 *                  at the port. Troops already ashore when peace is signed are shipped home at once.
 *
 * Every exit path releases the ships and leaves no unit aboard: a voyage that takes too long, a lost port, a target
 * that vanishes, peace or the civ's fall all end with the troops on land (home port, landing site or capital) or
 * drowned with their ship. Never runs for the player's civ (the caller, `stepAiRivalryForCiv`, skips it).
 */
import {
  AI_RIVALRY_CFG,
  RouteField,
  buildRouteField,
  civCities,
  clearUnitOrder,
  getCivFieldUnits,
  getCivMilitaryStrength,
  holdInPlace,
  isPassableLandTile,
  nearestCityTo,
  pickRouteWaypoint,
  routeDistanceAt,
} from './aiRivalry.ts';
import { isNavigableWater } from './maritime.ts';
import {
  AiNavalPhase,
  AiNavalVoyage,
  AiRivalryState,
  Civilization,
  Coord,
  MAP_SIZE,
  StructureType,
  Tile,
  UnitAgent,
  WorldContext,
} from '../types.ts';
import { eraWeight } from './constants.ts';

/** Tunables for sea invasions. Distances are in tiles; timings in world ticks. */
export const AI_NAVAL_CFG = {
  /** Master switch: false restores the old "no land route, no war" behaviour. */
  enabled: true,
  /** Structures that count as a port to sail from. */
  portStructures: ['dock', 'cargo_seaport', 'sea_fort'] as readonly StructureType[],

  // ---- Declaring a war by sea (on top of the land requirements in AI_RIVALRY_CFG) ----
  /** Warships needed before declaring; 0 lets a civ rely on transports bought with Gold. */
  minWarshipsToDeclare: 0,
  /** Gold needed before declaring (pays for the transports). */
  minGoldToDeclare: 600,
  /** An amphibious war needs this much more strength than a land war (multiplies strengthRatioToDeclare). */
  strengthRatioMult: 1.15,

  // ---- Route ----
  /** Longest water route (tiles) a fleet will take. */
  maxSeaRouteTiles: 340,
  /** Landing sites are searched this far around the enemy town hall... */
  landingSearchRadius: 44,
  /** ...and must be at most this far from it by land. */
  maxLandingRouteDist: 48,
  /** Landing score = land distance to the town hall + this x water distance from the port. */
  seaLegWeight: 0.15,
  /** Routes up to this long are "across the strait" in the chronicle, longer ones "across the sea". */
  straitTiles: 45,
  /** Ports tried per route search, launch sites (ports or coast, one per body of water) searched, and enemy towns
   *  tried per site. */
  portsTried: 2,
  launchSitesTried: 4,
  citiesTried: 3,
  /** Distance fields (~3-4 ms each on a full map) one route search may build before giving up; bounds the spike. */
  maxFieldsPerSearch: 8,
  /** Fields built per call by the time-sliced search the AI uses (a search then takes several ticks, not one spike). */
  fieldsPerSlice: 2,
  /** A found (or failed) route is reused this many ticks unless a port or the target's towns change. */
  routeCacheTicks: 40,
  /** Free (unowned) coast within this many tiles of one of the civ's towns also counts as a launch site. */
  coastLaunchRadius: 24,

  // ---- Fleet ----
  /** Troops carried per ship. */
  troopsPerShip: 5,
  /** Transports a civ may buy per voyage, and their Gold cost. Bought transports are scrapped when the voyage ends. */
  maxTransports: 8,
  transportGoldCost: 250,
  transportHp: 190,
  transportHpPerEra: 35,
  transportAttack: 26,
  transportAttackPerEra: 8,

  // ---- Muster ----
  /** Share of the land army sent by sea, by doctrine (at least `minHomeGuard` stay home). */
  musterShare: { conquest: 0.9, balanced: 0.85, peaceful: 0.7 } as Record<string, number>,
  /**
   * Marines: the computer civs' rosters are usually full of villagers, so the fleet's own army would be a handful of
   * troops. While mustering, a civ that is rich enough hires marines at the port (Gold per era each, no food, like
   * mercenaries) until its field army reaches `marineTarget`, at most `maxMarines` per voyage.
   */
  marineTarget: 20,
  maxMarines: 18,
  marinesPerTick: 3,
  marineGoldPerEra: 100,
  marineReserveGold: 2000,
  /** Marines are not hired once this many people and soldiers (all civs) are on the map, plus `maxMarines` of slack:
   *  the world cap (AI_GROWTH_CFG.civUnitCap) is usually reached, and an invasion's few marines are worth the overshoot. */
  unitCap: 240,
  /** The fleet does not sail with fewer troops than this (mercenaries hired during the war join the muster). */
  minLandingForce: 8,
  /** A muster that has not reached `minLandingForce` after this many ticks is cancelled (and retried later). */
  musterMaxTicks: 90,
  /** Troops within this land-route distance of the port are ready to board. */
  musterRadius: 4,
  /** Board once this share of the army is ready... */
  musterReadyShare: 0.9,
  /** ...or after this many ticks with at least `minLandingForce` ready. */
  musterTimeoutTicks: 30,
  /** Ships this close (tiles) to the port's water can take troops aboard. */
  boardingDist: 3.5,

  // ---- Voyage ----
  /** A carrier this close to the landing (water route tiles, or straight-line tiles) puts its troops ashore. */
  landingDist: 2,
  unloadRadius: 3.5,
  /** Ticks without progress before a ship steps tile by tile; 3x this and a carrier lands its troops where it is. */
  stuckTicks: 6,
  /** A voyage (or the trip home) longer than max(maxVoyageTicks, voyageTicksPerTile x route length) is abandoned:
   *  ships are released, troops put ashore. */
  maxVoyageTicks: 120,
  voyageTicksPerTile: 0.6,
  /** Warn the player once when an enemy fleet gets this close (water route tiles) to the landing. */
  fleetWarningDist: 25,
  /** Carriers wait offshore for each other, then land together; the wait for stragglers is capped at this. */
  assembleTicks: 12,
  /** Ships this close (water route tiles) to the port are home. */
  homeArrivalDist: 3,
  /** Escorts with an enemy unit this close stop and fight. */
  escortEngageRadius: 8,

  // ---- Cooldowns ----
  /** After a failed route search or a cancelled muster, wait this long before planning again. */
  replanCooldownTicks: 20,
  /** After a voyage ends, wait this long before the next one. */
  relaunchCooldownTicks: 30,
} as const;

const PHASES: readonly AiNavalPhase[] = ['muster', 'sailing', 'ashore', 'returning'];

// ============================================================================
// Persistent state
// ============================================================================

function finite(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function cloneCoord(raw: unknown): Coord | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<Coord>;
  const x = finite(c.x, NaN);
  const y = finite(c.y, NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x: Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(x))),
    y: Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(y))),
  };
}

function cloneIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is number => typeof v === 'number' && Number.isInteger(v));
}

/** Deep copy (and sanitize) a saved voyage; undefined when absent or unusable. */
export function cloneAiNavalVoyage(raw: unknown): AiNavalVoyage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Partial<AiNavalVoyage>;
  const port = cloneCoord(v.port);
  const homeWater = cloneCoord(v.homeWater);
  const landing = cloneCoord(v.landing);
  const landingWater = cloneCoord(v.landingWater);
  const target = cloneCoord(v.target);
  if (!port || !homeWater || !landing || !landingWater || !target) return undefined;
  if (typeof v.enemyId !== 'number' || !Number.isInteger(v.enemyId)) return undefined;
  return {
    enemyId: v.enemyId,
    phase: PHASES.includes(v.phase as AiNavalPhase) ? (v.phase as AiNavalPhase) : 'returning',
    startTick: finite(v.startTick, 0),
    phaseTick: finite(v.phaseTick, 0),
    port,
    homeWater,
    landing,
    landingWater,
    target,
    ...(v.fromCoast === true ? { fromCoast: true } : {}),
    seaTiles: Math.max(0, finite(v.seaTiles, 0)),
    shipIds: cloneIds(v.shipIds),
    troopIds: cloneIds(v.troopIds),
    boardedCount: Math.max(0, Math.floor(finite(v.boardedCount, 0))),
    warned: Boolean(v.warned),
    ...(Array.isArray(v.boughtShipIds) && cloneIds(v.boughtShipIds).length > 0 ? { boughtShipIds: cloneIds(v.boughtShipIds) } : {}),
    ...(typeof v.marinesHired === 'number' && v.marinesHired > 0 ? { marinesHired: Math.floor(v.marinesHired) } : {}),
    ...(typeof v.stagedTick === 'number' && Number.isFinite(v.stagedTick) ? { stagedTick: v.stagedTick } : {}),
  };
}

/** Troops that are away with the fleet (aboard or ashore): the land campaign leaves them alone. */
export function navalAbroadIds(state: AiRivalryState): Set<number> {
  const v = state.naval;
  if (!v || v.phase === 'muster') return new Set();
  return new Set(v.troopIds);
}

/** Read-only view of a civ's sea invasion for tests, UI and news. */
export function getAiNavalInfo(
  ctx: WorldContext,
  civId: number
): {
  phase: AiNavalPhase;
  enemyId: number;
  shipIds: number[];
  troopIds: number[];
  aboard: number;
  landing: Coord;
  target: Coord;
} | null {
  const v = ctx.getCiv(civId)?.aiRivalry?.naval;
  if (!v) return null;
  const troops = new Set(v.troopIds);
  let aboard = 0;
  for (const u of ctx.units) if (u.hp > 0 && troops.has(u.id) && u.embarkedOn !== undefined) aboard++;
  return {
    phase: v.phase,
    enemyId: v.enemyId,
    shipIds: [...v.shipIds],
    troopIds: [...v.troopIds],
    aboard,
    landing: { ...v.landing },
    target: { ...v.target },
  };
}

// ============================================================================
// Transient caches (rebuilt on demand, never saved)
// ============================================================================

interface RouteCacheEntry {
  /** Ports, target towns and map the answer was computed for; any change invalidates it. */
  sig: string;
  tilesRef: unknown;
  tick: number;
  /** The answer once the search has finished (null = no route). */
  done: boolean;
  route: SeaRoute | null;
  /** The unfinished search, resumed a few distance fields per call. */
  job?: Generator<void, SeaRoute | null, void>;
}

interface NavalTransient {
  fields: Map<string, RouteField>;
  progress: Map<number, { best: number; stuck: number }>;
  /** Sea routes by target civ (and launch site), see `cachedSeaRoute`. */
  routes: Map<string, RouteCacheEntry>;
}
const transientByWorld = new WeakMap<WorldContext, Map<number, NavalTransient>>();

function getTransient(ctx: WorldContext, civId: number): NavalTransient {
  let byCiv = transientByWorld.get(ctx);
  if (!byCiv) {
    byCiv = new Map();
    transientByWorld.set(ctx, byCiv);
  }
  let t = byCiv.get(civId);
  if (!t) {
    t = { fields: new Map(), progress: new Map(), routes: new Map() };
    byCiv.set(civId, t);
  }
  return t;
}

/** Cached distance field toward (x, y), rebuilt every `routeRefreshTicks` or when the map is replaced. */
function getField(ctx: WorldContext, civId: number, mode: 'land' | 'water', x: number, y: number): RouteField {
  const t = getTransient(ctx, civId);
  const key = `${mode}:${x},${y}`;
  const f = t.fields.get(key);
  if (
    f &&
    f.tilesRef === ctx.tiles &&
    ctx.totalTicks >= f.builtTick &&
    ctx.totalTicks - f.builtTick < AI_RIVALRY_CFG.routeRefreshTicks
  ) {
    return f;
  }
  if (t.fields.size >= 6) t.fields.clear();
  const nf = buildRouteField(ctx, x, y, mode);
  t.fields.set(key, nf);
  return nf;
}

// ============================================================================
// Ports and sea routes
// ============================================================================

export interface SeaRoute {
  port: Coord;
  homeWater: Coord;
  /** True when the fleet sets out from open coast rather than from a port. */
  fromCoast: boolean;
  landing: Coord;
  landingWater: Coord;
  /** The enemy town hall the army will march on. */
  target: Coord;
  /** Water distance from the port to the landing. */
  seaTiles: number;
  /** Words for the declaration, e.g. "launching a fleet across the strait". */
  chronicleNote: string;
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

function isOwnPort(t: Tile | undefined, civId: number): boolean {
  return Boolean(
    t && t.ownerCivId === civId && t.buildProgress >= 100 && AI_NAVAL_CFG.portStructures.includes(t.structure)
  );
}

/** A stretch of coast a fleet may still set out from: the civ's own land or free land, passable on foot. */
function isCoastSite(t: Tile | undefined, civId: number): boolean {
  return Boolean(
    t &&
      (t.ownerCivId === civId || t.ownerCivId === null) &&
      (t.elevation === 1 || t.elevation === 2) &&
      isPassableLandTile(t)
  );
}

/** Navigable water next to a port (orthogonal first, then within 2 tiles), or null. */
function waterBeside(ctx: WorldContext, x: number, y: number): Coord | null {
  if (isNavigableWater(ctx.tiles[y]?.[x])) return { x, y };
  for (const [dx, dy] of N4) {
    if (isNavigableWater(ctx.tiles[y + dy]?.[x + dx])) return { x: x + dx, y: y + dy };
  }
  for (let r = 1; r <= 2; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (isNavigableWater(ctx.tiles[y + dy]?.[x + dx])) return { x: x + dx, y: y + dy };
      }
    }
  }
  return null;
}

/** The civ's finished ports that have navigable water beside them. */
export function findPorts(ctx: WorldContext, civ: Civilization): { port: Coord; water: Coord }[] {
  const out: { port: Coord; water: Coord }[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    if (!row) continue;
    for (let x = 0; x < MAP_SIZE; x++) {
      if (!isOwnPort(row[x], civ.id)) continue;
      const water = waterBeside(ctx, x, y);
      if (water) out.push({ port: { x, y }, water });
    }
  }
  return out;
}

/**
 * Best landing near `city`: a free land tile (no structure) at most `maxLandingRouteDist` from the town hall by land,
 * beside water the fleet can reach from its port. Scored by land distance plus a little of the sea leg.
 */
function findLanding(
  ctx: WorldContext,
  city: Coord,
  landField: RouteField,
  waterFromPort: RouteField
): { landing: Coord; water: Coord; seaTiles: number } | null {
  const cfg = AI_NAVAL_CFG;
  const r = cfg.landingSearchRadius;
  let best: { landing: Coord; water: Coord; seaTiles: number } | null = null;
  let bestScore = Infinity;
  for (let y = Math.max(1, city.y - r); y <= Math.min(MAP_SIZE - 2, city.y + r); y++) {
    for (let x = Math.max(1, city.x - r); x <= Math.min(MAP_SIZE - 2, city.x + r); x++) {
      const ld = landField.dist[y * MAP_SIZE + x];
      if (ld < 0 || ld > cfg.maxLandingRouteDist) continue;
      const t = ctx.tiles[y][x];
      if (t.structure !== 'none' || (t.elevation !== 1 && t.elevation !== 2) || !isPassableLandTile(t)) continue;
      for (const [dx, dy] of N4) {
        const wd = waterFromPort.dist[(y + dy) * MAP_SIZE + (x + dx)];
        if (wd < 0 || wd > cfg.maxSeaRouteTiles) continue;
        const score = ld + wd * cfg.seaLegWeight;
        if (score < bestScore) {
          bestScore = score;
          best = { landing: { x, y }, water: { x: x + dx, y: y + dy }, seaTiles: wd };
        }
      }
    }
  }
  return best;
}

/** Where a fleet sets out from: a port, or (when no port faces the right sea) a stretch of the civ's own coast. */
interface LaunchSite {
  port: Coord;
  water: Coord;
  coast: boolean;
}

function nearOwnTown(civ: Civilization, x: number, y: number): boolean {
  const r = AI_NAVAL_CFG.coastLaunchRadius;
  for (const c of civ.cities) if (Math.abs(c.x - x) <= r && Math.abs(c.y - y) <= r && Math.hypot(c.x - x, c.y - y) <= r) return true;
  return false;
}

/**
 * Free tiles of the civ's own coast, or unowned coast within `coastLaunchRadius` of its towns (land beside navigable
 * water), nearest the capital first.
 */
function coastSites(ctx: WorldContext, civ: Civilization): LaunchSite[] {
  const out: LaunchSite[] = [];
  const cap = civ.capital ?? civ.cities[0] ?? { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };
  for (let y = 1; y < MAP_SIZE - 1; y++) {
    const row = ctx.tiles[y];
    if (!row) continue;
    for (let x = 1; x < MAP_SIZE - 1; x++) {
      const t = row[x];
      const own = t.ownerCivId === civ.id;
      if (
        (!own && t.ownerCivId !== null) ||
        (t.elevation !== 1 && t.elevation !== 2) ||
        (t.structure !== 'none' && t.structure !== 'road')
      ) {
        continue;
      }
      if (!own && !nearOwnTown(civ, x, y)) continue; // free coast only counts near the civ's towns
      if (!isPassableLandTile(t)) continue;
      for (const [dx, dy] of N4) {
        if (isNavigableWater(ctx.tiles[y + dy]?.[x + dx])) {
          out.push({ port: { x, y }, water: { x: x + dx, y: y + dy }, coast: true });
          break;
        }
      }
    }
  }
  const d = (s: LaunchSite): number => Math.hypot(s.port.x - cap.x, s.port.y - cap.y);
  out.sort((a, b) => d(a) - d(b) || a.port.y - b.port.y || a.port.x - b.port.x);
  return out;
}

/**
 * A sea route from `civ` to a landing near one of `target`'s towns, or null. The civ must own a port (dock, seaport or
 * sea fort). The fleet sails from the port nearest the enemy whose waters reach it; when every port lies on a lake or
 * the wrong sea, it sets out from the civ's own coast nearest its capital instead. A launch site counts only if some
 * of the civ's land troops can march to it. `only` restricts the search to one launch site (used to refresh the route
 * of a voyage in progress).
 */
export function findSeaRoute(
  ctx: WorldContext,
  civ: Civilization,
  target: Civilization,
  only?: { port: Coord; coast: boolean }
): SeaRoute | null {
  const job = seaRouteJob(ctx, civ, target, only);
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
  }
}

/**
 * The route search as a resumable job: it yields between its distance fields, so a caller can spread the
 * ~3-4 ms fields over several ticks (`cachedSeaRoute`) instead of paying for all of them in one.
 */
function* seaRouteJob(
  ctx: WorldContext,
  civ: Civilization,
  target: Civilization,
  only?: { port: Coord; coast: boolean }
): Generator<void, SeaRoute | null, void> {
  const cfg = AI_NAVAL_CFG;
  const cities = civCities(target);
  if (cities.length === 0) return null;
  const ports = findPorts(ctx, civ);
  if (ports.length === 0) return null;
  const nearestEnemy = (p: Coord): number => {
    let d = Infinity;
    for (const c of cities) d = Math.min(d, Math.hypot(c.x - p.x, c.y - p.y));
    return d;
  };
  let sites: LaunchSite[];
  if (only) {
    const t = ctx.tiles[only.port.y]?.[only.port.x];
    const water = t ? waterBeside(ctx, only.port.x, only.port.y) : null;
    const ok = only.coast ? isCoastSite(t, civ.id) : isOwnPort(t, civ.id);
    if (!ok || !water) return null;
    sites = [{ port: { ...only.port }, water, coast: only.coast }];
  } else {
    ports.sort((a, b) => nearestEnemy(a.port) - nearestEnemy(b.port) || a.port.y - b.port.y || a.port.x - b.port.x);
    sites = [...ports.slice(0, cfg.portsTried).map((p) => ({ ...p, coast: false })), ...coastSites(ctx, civ)];
  }
  const troops = getCivFieldUnits(ctx, civ.id);
  const tried = new Uint8Array(MAP_SIZE * MAP_SIZE); // water already searched from an earlier site
  // Land fields are only used to tell landmasses apart here, so one per landmass (and one per enemy town) will do.
  const musters: { field: RouteField; reach: number }[] = [];
  const cityFields = new Map<number, RouteField>();
  let searches = 0;
  let fields = 0;
  const shared: { land?: Uint8Array; water?: Uint8Array } = {}; // passability grids, built once per search
  let built = false; // a job yields between distance fields, so each resume does at most one
  yield; // finding the ports and coast sites is a slice of its own
  for (const { port, water, coast } of sites) {
    if (searches >= cfg.launchSitesTried || fields >= cfg.maxFieldsPerSearch) break;
    if (tried[water.y * MAP_SIZE + water.x]) continue;
    let m = musters.find((e) => e.field.dist[port.y * MAP_SIZE + port.x] >= 0);
    if (!m) {
      fields++;
      if (built) yield;
      built = true;
      const field = buildRouteField(ctx, port.x, port.y, 'land', shared);
      let reach = 0;
      for (const u of troops) if (routeDistanceAt(field, u.x, u.y) >= 0) reach++;
      m = { field, reach };
      musters.push(m);
    }
    if (m.reach < AI_RIVALRY_CFG.minFieldArmy) continue;
    const muster = m.field;
    if (fields >= cfg.maxFieldsPerSearch) break;
    searches++;
    fields++;
    if (built) yield;
    built = true;
    const sea = buildRouteField(ctx, water.x, water.y, 'water', shared);
    for (let i = 0; i < sea.dist.length; i++) if (sea.dist[i] >= 0) tried[i] = 1;
    const byDist = [...cities].sort(
      (a, b) => Math.hypot(a.x - port.x, a.y - port.y) - Math.hypot(b.x - port.x, b.y - port.y)
    );
    for (const city of byDist.slice(0, cfg.citiesTried)) {
      // A town on the launch site's own landmass is a land war, not a sea one.
      if (routeDistanceAt(muster, city.x + 0.5, city.y + 0.5) >= 0) continue;
      const key = city.y * MAP_SIZE + city.x;
      let landField = cityFields.get(key);
      if (!landField) {
        if (fields >= cfg.maxFieldsPerSearch) break;
        fields++;
        if (built) yield;
        built = true;
        landField = buildRouteField(ctx, city.x, city.y, 'land', shared);
        cityFields.set(key, landField);
      }
      const found = findLanding(ctx, city, landField, sea);
      if (!found) continue;
      return {
        port,
        homeWater: water,
        fromCoast: coast,
        landing: found.landing,
        landingWater: found.water,
        target: { x: city.x, y: city.y },
        seaTiles: found.seaTiles,
        chronicleNote:
          found.seaTiles <= cfg.straitTiles ? 'launching a fleet across the strait' : 'launching a fleet across the sea',
      };
    }
  }
  return null;
}

// ---- Cached, time-sliced route search ----

function routeKey(target: Civilization, only?: { port: Coord; coast: boolean }): string {
  return only ? `${target.id}|${only.port.x},${only.port.y},${only.coast ? 1 : 0}` : `${target.id}|*`;
}

/** What a cached answer depends on: the civ's ports and the target's towns. */
function routeSignature(ctx: WorldContext, civ: Civilization, target: Civilization): string {
  const ports = findPorts(ctx, civ)
    .map((p) => `${p.port.x},${p.port.y}`)
    .join(';');
  const towns = civCities(target)
    .map((c) => `${c.x},${c.y}`)
    .join(';');
  return `${ports}|${towns}`;
}

/** A cached route still makes sense: the town is still the enemy's, the landing is free and the launch site is usable. */
function routeStillValid(ctx: WorldContext, civ: Civilization, target: Civilization, r: SeaRoute): boolean {
  const hall = ctx.tiles[r.target.y]?.[r.target.x];
  if (!hall || hall.ownerCivId !== target.id || hall.structure !== 'town_hall') return false;
  const land = ctx.tiles[r.landing.y]?.[r.landing.x];
  if (!land || land.structure !== 'none') return false;
  const site = ctx.tiles[r.port.y]?.[r.port.x];
  return r.fromCoast ? isCoastSite(site, civ.id) : isOwnPort(site, civ.id);
}

/**
 * `findSeaRoute` for the per-tick AI code: the answer (a route or "none") is kept per (civ, target, launch site) for
 * `routeCacheTicks`, and dropped early when the civ's ports or the target's towns change. A search that is not cached
 * runs `fieldsPerSlice` distance fields per call and reports `pending` until it finishes, so no single tick pays for
 * a whole search. `sliced = false` finishes the search now.
 */
function cachedSeaRoute(
  ctx: WorldContext,
  civ: Civilization,
  target: Civilization,
  only?: { port: Coord; coast: boolean },
  sliced = true
): { route: SeaRoute | null; pending: boolean } {
  const cfg = AI_NAVAL_CFG;
  const t = getTransient(ctx, civ.id);
  const key = routeKey(target, only);
  const sig = routeSignature(ctx, civ, target);
  let e = t.routes.get(key);
  if (
    e &&
    (e.sig !== sig ||
      e.tilesRef !== ctx.tiles ||
      ctx.totalTicks < e.tick ||
      (e.done && ctx.totalTicks - e.tick >= cfg.routeCacheTicks) ||
      (e.done && e.route && !routeStillValid(ctx, civ, target, e.route)))
  ) {
    t.routes.delete(key);
    e = undefined;
  }
  if (!e) {
    if (t.routes.size >= 12) t.routes.clear();
    e = { sig, tilesRef: ctx.tiles, tick: ctx.totalTicks, done: false, route: null, job: seaRouteJob(ctx, civ, target, only) };
    t.routes.set(key, e);
  }
  let steps = 0;
  while (!e.done && (!sliced || steps < cfg.fieldsPerSlice)) {
    steps++;
    const r = e.job!.next();
    if (r.done) {
      e.done = true;
      e.route = r.value;
      e.tick = ctx.totalTicks;
      e.job = undefined;
    }
  }
  return e.done ? { route: e.route, pending: false } : { route: null, pending: true };
}

/** True while the time-sliced search for a route from `civ` to `target` is still running. */
export function isSeaSearchPending(ctx: WorldContext, civ: Civilization, target: Civilization): boolean {
  const e = getTransient(ctx, civ.id).routes.get(routeKey(target));
  return Boolean(e && !e.done);
}

function civWarships(ctx: WorldContext, civId: number): UnitAgent[] {
  const out: UnitAgent[] = [];
  for (const u of ctx.units) {
    if (u.hp > 0 && u.civId === civId && u.role === 'warship' && !u.isRaider && u.embarkedOn === undefined) out.push(u);
  }
  return out;
}

/** Enough Gold and ships to launch a fleet at all (route not checked). */
function canLaunchFleet(ctx: WorldContext, civ: Civilization): boolean {
  const cfg = AI_NAVAL_CFG;
  if (!cfg.enabled || civ.id === ctx.chosenCivId) return false;
  if (civ.gold < cfg.minGoldToDeclare) return false;
  return civWarships(ctx, civ.id).length >= cfg.minWarshipsToDeclare;
}

/**
 * Declaration check for a war by sea: the civ (an AI) needs a port, Gold, warships per `minWarshipsToDeclare` and
 * `strengthRatioMult` times the strength a land war would need. Returns the route, or null.
 */
export function planSeaInvasion(
  ctx: WorldContext,
  civ: Civilization,
  target: Civilization,
  targetStrength: number,
  sliced = false
): SeaRoute | null {
  if (!canLaunchFleet(ctx, civ)) return null;
  const ratio = (AI_RIVALRY_CFG.strengthRatioToDeclare[civ.doctrine] ?? Infinity) * AI_NAVAL_CFG.strengthRatioMult;
  if (!(getCivMilitaryStrength(ctx, civ.id) >= targetStrength * ratio)) return null;
  // The AI's own declaration check searches a few fields per call (see `isSeaSearchPending`); callers that want an
  // answer now (tests, tools) get the whole search at once.
  return sliced ? cachedSeaRoute(ctx, civ, target).route : findSeaRoute(ctx, civ, target);
}

/** Begin a sea invasion (muster phase) along `route`. */
export function startSeaInvasion(ctx: WorldContext, civ: Civilization, target: Civilization, route: SeaRoute): void {
  const state = civ.aiRivalry ?? (civ.aiRivalry = { tension: {}, wars: {}, truceUntil: {} });
  state.naval = {
    enemyId: target.id,
    phase: 'muster',
    startTick: ctx.totalTicks,
    phaseTick: ctx.totalTicks,
    port: { ...route.port },
    homeWater: { ...route.homeWater },
    ...(route.fromCoast ? { fromCoast: true } : {}),
    landing: { ...route.landing },
    landingWater: { ...route.landingWater },
    target: { ...route.target },
    seaTiles: route.seaTiles,
    shipIds: [],
    troopIds: [],
    boardedCount: 0,
    warned: false,
  };
  getTransient(ctx, civ.id).progress.clear();
}

// ============================================================================
// Unit helpers
// ============================================================================

/** Keep a ship where it is (it still fires on foes within close range). */
function holdShip(u: UnitAgent): void {
  u.orderType = 'hold';
  u.orderX = undefined;
  u.orderY = undefined;
  u.orderTargetId = undefined;
  u.tx = u.x;
  u.ty = u.y;
}

/** Hand a ship back to its normal behaviour (patrolling around `home`, which becomes its home water). */
function releaseShip(u: UnitAgent, home: Coord): void {
  if (u.orderType !== undefined) clearUnitOrder(u);
  u.state = 'idle';
  u.homeX = home.x;
  u.homeY = home.y;
}

/** Retire a ship bought for a voyage (its riders must already be ashore): it leaves the navy, so the fleet cap holds. */
function scrapShip(s: UnitAgent): void {
  s.hp = 0;
  s.orderType = undefined;
  s.orderX = undefined;
  s.orderY = undefined;
  s.orderTargetId = undefined;
}

/**
 * Scrap the voyage's bought ships (just `only` when given) that carry nobody. Called once a ship is home or the voyage
 * is over, so bought transports do not pile up in the navy after the war.
 */
function scrapBought(ctx: WorldContext, v: AiNavalVoyage, only?: UnitAgent): void {
  if (!v.boughtShipIds || v.boughtShipIds.length === 0) return;
  const carrying = new Set<number>();
  for (const u of ctx.units) if (u.hp > 0 && u.embarkedOn !== undefined) carrying.add(u.embarkedOn);
  const byId = unitsById(ctx);
  const keep: number[] = [];
  for (const id of v.boughtShipIds) {
    const s = byId.get(id);
    if (!s || s.hp <= 0) continue; // sunk already
    if ((only && s !== only) || carrying.has(id)) {
      keep.push(id);
      continue;
    }
    scrapShip(s);
  }
  if (keep.length > 0) v.boughtShipIds = keep;
  else delete v.boughtShipIds;
}

/**
 * Order `u` to the next waypoint on `field`. A ship that reaches a close waypoint (at a bend) before the tick is out
 * falls back to patrolling around its home, so a voyage ship's home is moved to the waypoint after that: the patrol
 * then carries it onward instead of back toward port. Ships get their home back when released.
 */
function orderAlong(u: UnitAgent, field: RouteField, lookahead: number): boolean {
  const wp = pickRouteWaypoint(field, u.x, u.y, lookahead);
  if (!wp) return false;
  u.orderType = 'move';
  u.orderX = wp.x + 0.5;
  u.orderY = wp.y + 0.5;
  u.orderTargetId = undefined;
  if (u.role === 'warship') {
    const next = pickRouteWaypoint(field, wp.x + 0.5, wp.y + 0.5, lookahead) ?? wp;
    u.homeX = next.x;
    u.homeY = next.y;
  }
  return true;
}

/** Up to 12 passable land tiles around (cx, cy), nearest first, optionally restricted by `accept`. */
function landSpotsNear(
  ctx: WorldContext,
  cx: number,
  cy: number,
  maxR: number,
  accept?: (t: Tile) => boolean
): Tile[] {
  const out: Tile[] = [];
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  for (let r = 0; r <= maxR && out.length < 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = x0 + dx;
        const y = y0 + dy;
        if (!inBounds(x, y)) continue;
        const t = ctx.tiles[y]?.[x];
        if (!t || t.elevation < 1 || !isPassableLandTile(t)) continue;
        if (accept && !accept(t)) continue;
        out.push(t);
      }
    }
  }
  return out;
}

/** Put `troops` on land: near `near` if possible, else near the civ's port, else its capital. Clears embarkation. */
function putAshore(ctx: WorldContext, civ: Civilization, troops: UnitAgent[], near: Coord | null, fallback: Coord | null): void {
  if (troops.length === 0) return;
  let spots: Tile[] = near ? landSpotsNear(ctx, near.x, near.y, 6) : [];
  if (spots.length === 0 && fallback) spots = landSpotsNear(ctx, fallback.x, fallback.y, 8);
  const cap = civ.capital ?? civ.cities[0] ?? null;
  if (spots.length === 0 && cap) spots = landSpotsNear(ctx, cap.x, cap.y, 10);
  for (let i = 0; i < troops.length; i++) {
    const u = troops[i];
    u.embarkedOn = undefined;
    clearUnitOrder(u);
    u.state = 'idle';
    u.stateTimer = 1;
    const s = spots.length > 0 ? spots[i % spots.length] : null;
    if (s) {
      const jx = ((i * 37) % 7) / 10 - 0.3;
      const jy = ((i * 53) % 7) / 10 - 0.3;
      u.x = s.x + 0.5 + jx;
      u.y = s.y + 0.5 + jy;
    } else if (cap) {
      u.x = cap.x + 0.5;
      u.y = cap.y + 0.5;
    }
    u.tx = u.x;
    u.ty = u.y;
  }
}

function chronicle(ctx: WorldContext, text: string, vsPlayer: boolean, playerGood: boolean, at: Coord): void {
  ctx.addChronicle(text, vsPlayer ? (playerGood ? 'good' : 'warn') : 'info', { x: at.x, y: at.y });
}

// ============================================================================
// Ending a voyage
// ============================================================================

function endVoyage(ctx: WorldContext, civ: Civilization, state: AiRivalryState, cooldown: number): void {
  const v = state.naval;
  if (!v) return;
  const byId = unitsById(ctx);
  for (const id of v.shipIds) {
    const s = byId.get(id);
    if (s && s.hp > 0) releaseShip(s, v.homeWater);
  }
  // Safety net: nobody stays aboard once the voyage is over.
  const aboard: UnitAgent[] = [];
  for (const id of v.troopIds) {
    const u = byId.get(id);
    if (u && u.hp > 0 && u.embarkedOn !== undefined) aboard.push(u);
  }
  putAshore(ctx, civ, aboard, v.port, v.port);
  scrapBought(ctx, v);
  delete state.naval;
  state.navalCooldownUntil = Math.max(state.navalCooldownUntil ?? 0, ctx.totalTicks + cooldown);
  getTransient(ctx, civ.id).progress.clear();
}

/** Called when the civ has fallen (or anything else leaves the voyage without a commander): end it cleanly. */
export function abandonSeaInvasion(ctx: WorldContext, civ: Civilization, state: AiRivalryState): void {
  const v = state.naval;
  if (!v) return;
  const byId = unitsById(ctx);
  // Troops aboard are put on the nearest land to where they are, so nobody is left on the water.
  for (const id of v.troopIds) {
    const u = byId.get(id);
    if (u && u.hp > 0 && u.embarkedOn !== undefined) putAshore(ctx, civ, [u], { x: u.x, y: u.y }, v.port);
  }
  endVoyage(ctx, civ, state, AI_NAVAL_CFG.relaunchCooldownTicks);
}

/** The war this voyage was for is over (or the civ now fights someone else): bring everyone home. */
function windDown(ctx: WorldContext, civ: Civilization, state: AiRivalryState, v: AiNavalVoyage): void {
  const enemy = ctx.getCiv(v.enemyId);
  const vsPlayer = v.enemyId === ctx.chosenCivId;
  if (v.phase === 'muster') {
    const byId = unitsById(ctx);
    for (const id of v.troopIds) {
      const u = byId.get(id);
      if (u && u.hp > 0 && u.orderType !== undefined) clearUnitOrder(u);
    }
    endVoyage(ctx, civ, state, AI_NAVAL_CFG.relaunchCooldownTicks);
    return;
  }
  if (v.phase === 'sailing') {
    v.phase = 'returning';
    v.phaseTick = ctx.totalTicks;
    getTransient(ctx, civ.id).progress.clear();
    chronicle(ctx, `${civ.name}'s invasion fleet turned back for home.`, vsPlayer, true, v.landing);
    return;
  }
  if (v.phase === 'ashore') {
    // Under the treaty the expedition is shipped home at once (an abstraction: no second voyage to simulate).
    const byId = unitsById(ctx);
    const troops: UnitAgent[] = [];
    for (const id of v.troopIds) {
      const u = byId.get(id);
      if (u && u.hp > 0 && u.civId === civ.id) troops.push(u);
    }
    putAshore(ctx, civ, troops, v.port, v.port);
    v.troopIds = [];
    v.phase = 'returning';
    v.phaseTick = ctx.totalTicks;
    getTransient(ctx, civ.id).progress.clear();
    if (troops.length > 0) {
      chronicle(
        ctx,
        `${civ.name}'s expedition sailed home from ${enemy?.name ?? 'enemy'} shores.`,
        vsPlayer,
        true,
        v.landing
      );
    }
  }
}

// ============================================================================
// Per-tick step
// ============================================================================

function unitsById(ctx: WorldContext): Map<number, UnitAgent> {
  const m = new Map<number, UnitAgent>();
  for (const u of ctx.units) m.set(u.id, u);
  return m;
}

/** Put any stray rider of this civ (no voyage, or not part of it) back on land. */
function rescueStrays(ctx: WorldContext, civ: Civilization, state: AiRivalryState, land: UnitAgent[]): void {
  const troops = state.naval && state.naval.phase !== 'muster' ? new Set(state.naval.troopIds) : null;
  for (const u of land) {
    if (u.embarkedOn === undefined || troops?.has(u.id)) continue;
    putAshore(ctx, civ, [u], { x: u.x, y: u.y }, state.naval?.port ?? null);
  }
}

/**
 * Sea invasion step for one AI civ; called from the campaign step in aiRivalry.ts every tick when there is no land
 * route to `enemy`, or a voyage is under way. `enemy` is null when the civ is not (or no longer) fighting anyone it
 * can march on; a voyage then winds down. `drive` runs the land campaign for the troops once they are ashore.
 */
export function stepAiNaval(
  ctx: WorldContext,
  civ: Civilization,
  state: AiRivalryState,
  enemy: Civilization | null,
  drive: (members: UnitAgent[], field: RouteField, city: Coord) => void
): void {
  if (civ.id === ctx.chosenCivId) return;
  const land = getCivFieldUnits(ctx, civ.id);
  rescueStrays(ctx, civ, state, land);
  const v = state.naval;
  if (!v) {
    if (!enemy) return;
    // No voyage yet: the army waits at home (as before) while the civ looks for a way across.
    for (const u of land) if (u.orderType !== undefined) clearUnitOrder(u);
    if (ctx.totalTicks < (state.navalCooldownUntil ?? 0)) return;
    const found = canLaunchFleet(ctx, civ) ? cachedSeaRoute(ctx, civ, enemy) : { route: null, pending: false };
    if (found.pending) return; // the search carries on next tick
    const route = found.route;
    if (!route) {
      state.navalCooldownUntil = ctx.totalTicks + AI_NAVAL_CFG.replanCooldownTicks;
      return;
    }
    startSeaInvasion(ctx, civ, enemy, route);
    if (state.naval) stepMuster(ctx, civ, state, state.naval, enemy, land); // the army is on the march this very tick
    return;
  }

  const atWar =
    enemy !== null && enemy.id === v.enemyId && enemy.isAlive && civ.relations[v.enemyId] === 'war';
  if (!atWar) {
    windDown(ctx, civ, state, v);
    if (state.naval?.phase === 'returning') stepReturning(ctx, civ, state, state.naval);
    return;
  }
  if (v.phase === 'muster') stepMuster(ctx, civ, state, v, enemy, land);
  else if (v.phase === 'sailing') stepSailing(ctx, civ, state, v, enemy);
  else if (v.phase === 'ashore') stepAshore(ctx, civ, state, v, enemy, land, drive);
  else stepReturning(ctx, civ, state, v);
}

// ---- Muster ----

function stepMuster(
  ctx: WorldContext,
  civ: Civilization,
  state: AiRivalryState,
  v: AiNavalVoyage,
  enemy: Civilization,
  land: UnitAgent[]
): void {
  const cfg = AI_NAVAL_CFG;
  const rcfg = AI_RIVALRY_CFG;
  const cancel = (): void => {
    for (const u of land) if (u.orderType !== undefined) clearUnitOrder(u);
    endVoyage(ctx, civ, state, cfg.replanCooldownTicks);
  };
  const portTile = ctx.tiles[v.port.y]?.[v.port.x];
  const portOk = v.fromCoast ? isCoastSite(portTile, civ.id) : isOwnPort(portTile, civ.id);
  if (!portOk || !isNavigableWater(ctx.tiles[v.homeWater.y]?.[v.homeWater.x])) {
    cancel(); // the port (or stretch of coast) was lost or destroyed
    return;
  }
  const age = ctx.totalTicks - v.phaseTick;
  const muster = getField(ctx, civ.id, 'land', v.port.x, v.port.y);
  const water = getField(ctx, civ.id, 'water', v.homeWater.x, v.homeWater.y);

  const ships = civWarships(ctx, civ.id).filter((s) => routeDistanceAt(water, s.x, s.y) >= 0);
  const levyable = Math.min(cfg.maxTransports, Math.floor(Math.max(0, civ.gold) / cfg.transportGoldCost));
  const capacity = (ships.length + levyable) * cfg.troopsPerShip;
  const reach = land.filter((u) => u.embarkedOn === undefined && routeDistanceAt(muster, u.x, u.y) >= 0);
  const share = cfg.musterShare[civ.doctrine] ?? rcfg.fieldShare[civ.doctrine] ?? 0.6;
  const size = Math.min(Math.round(land.length * share), land.length - rcfg.minHomeGuard, reach.length, capacity);

  const hiring = hireMarines(ctx, civ, v, enemy, land.length);

  // Warm the route for the launch site while the army gathers, so setting sail never waits on a search.
  cachedSeaRoute(ctx, civ, enemy, { port: v.port, coast: v.fromCoast === true });

  if (size < rcfg.minFieldArmy) {
    for (const u of land) if (u.orderType !== undefined) clearUnitOrder(u);
    v.troopIds = [];
    if (age >= cfg.musterMaxTicks) cancel();
    return;
  }

  // Members: keep current ones, top up by id (same rule as the land campaign).
  const reachById = new Map(reach.map((u) => [u.id, u]));
  const members: UnitAgent[] = [];
  for (const id of v.troopIds) {
    const u = reachById.get(id);
    if (u && members.length < size) members.push(u);
  }
  if (members.length < size) {
    const chosen = new Set(members.map((u) => u.id));
    for (const u of reach) {
      if (members.length >= size) break;
      if (!chosen.has(u.id)) members.push(u);
    }
  }
  const memberIds = new Set(members.map((u) => u.id));
  for (const u of land) if (!memberIds.has(u.id) && u.orderType !== undefined) clearUnitOrder(u);

  const ready: UnitAgent[] = [];
  for (const u of members) {
    const d = routeDistanceAt(muster, u.x, u.y);
    if (d <= cfg.musterRadius) {
      ready.push(u);
      holdInPlace(u);
    } else if (!orderAlong(u, muster, rcfg.waypointLookahead)) {
      holdInPlace(u);
    }
  }
  for (const s of ships) {
    const d = routeDistanceAt(water, s.x, s.y);
    if (d <= 1 || !orderAlong(s, water, rcfg.waypointLookahead)) holdShip(s);
  }
  v.troopIds = members.map((u) => u.id);
  v.shipIds = ships.map((s) => s.id);

  // The fleet needs a real landing force: with fewer troops than `minLandingForce` it keeps waiting (mercenaries hired
  // for the war march to the port and join), and gives up after `musterMaxTicks`.
  // A civ that is still hiring marines waits for them (up to the muster timeout) rather than sailing short-handed.
  const enough =
    !hiring && ready.length >= Math.max(cfg.minLandingForce, Math.ceil(members.length * cfg.musterReadyShare));
  const late = age >= cfg.musterTimeoutTicks && ready.length >= cfg.minLandingForce;
  if (enough || late) {
    embark(ctx, civ, state, v, enemy, ready, ships);
  } else if (age >= cfg.musterMaxTicks) {
    cancel();
  }
}

/** Hire marines at the port while the field army is below `marineTarget` (Gold only; never for the player's civ). */
function hireMarines(ctx: WorldContext, civ: Civilization, v: AiNavalVoyage, enemy: Civilization, have: number): boolean {
  const cfg = AI_NAVAL_CFG;
  if (civ.id === ctx.chosenCivId) return false;
  const price = cfg.marineGoldPerEra * Math.max(1, civ.era);
  const era = Math.max(0, eraWeight(civ.era) - 1);
  let world = 0;
  for (const u of ctx.units) if (u.civId !== null && u.hp > 0) world++;
  const hiredBefore = v.marinesHired ?? 0;
  let hired = 0;
  while (
    hired < cfg.marinesPerTick &&
    hiredBefore + hired < cfg.maxMarines &&
    have + hired < cfg.marineTarget &&
    world + hired < cfg.unitCap + cfg.maxMarines &&
    civ.gold - price >= cfg.marineReserveGold
  ) {
    const spots = landSpotsNear(ctx, v.port.x, v.port.y, 5);
    const spot = spots.length > 0 ? spots[(hiredBefore + hired) % spots.length] : null;
    const x = (spot ? spot.x : v.port.x) + 0.5;
    const y = (spot ? spot.y : v.port.y) + 0.5;
    const hp = 115 + era * 20;
    civ.gold -= price;
    ctx.spawnUnit({
      role: 'soldier',
      civId: civ.id,
      x,
      y,
      tx: x,
      ty: y,
      state: 'idle',
      homeX: v.port.x,
      homeY: v.port.y,
      carryType: 'none',
      carryAmount: 0,
      hp,
      maxHp: hp,
      attack: 16 + era * 5,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 0.2,
    });
    hired++;
  }
  const more = have + hired < cfg.marineTarget && hiredBefore + hired < cfg.maxMarines && world + hired < cfg.unitCap + cfg.maxMarines && civ.gold - price >= cfg.marineReserveGold;
  if (hired === 0) return more;
  v.marinesHired = hiredBefore + hired;
  if (hiredBefore === 0) {
    chronicle(
      ctx,
      `${civ.name} is hiring marines for its invasion of ${enemy.name}.`,
      enemy.id === ctx.chosenCivId,
      false,
      v.port
    );
  }
  return more;
}

function embark(
  ctx: WorldContext,
  civ: Civilization,
  state: AiRivalryState,
  v: AiNavalVoyage,
  enemy: Civilization,
  ready: UnitAgent[],
  ships: UnitAgent[]
): void {
  const cfg = AI_NAVAL_CFG;
  const fail = (): void => {
    for (const u of ready) if (u.orderType !== undefined) clearUnitOrder(u);
    endVoyage(ctx, civ, state, cfg.replanCooldownTicks);
  };
  // The target town may have changed hands since the war began: refresh the route from this port (warmed up during
  // the muster; a search that has expired takes a few ticks, the troops simply wait).
  const found = cachedSeaRoute(ctx, civ, enemy, { port: v.port, coast: v.fromCoast === true });
  if (found.pending) return;
  const route = found.route;
  if (!route) {
    fail();
    return;
  }
  const hwx = v.homeWater.x + 0.5;
  const hwy = v.homeWater.y + 0.5;
  const carriers = ships
    .filter((s) => Math.hypot(s.x - hwx, s.y - hwy) <= cfg.boardingDist)
    .sort((a, b) => a.id - b.id);
  const boarders = [...ready].sort((a, b) => a.id - b.id);
  const need = Math.ceil(boarders.length / cfg.troopsPerShip) - carriers.length;
  const levy = Math.max(
    0,
    Math.min(need, cfg.maxTransports, Math.floor(Math.max(0, civ.gold) / cfg.transportGoldCost))
  );
  // Too few seats for a real landing force: do not spend Gold on a voyage that cannot sail.
  if (Math.min(boarders.length, (carriers.length + levy) * cfg.troopsPerShip) < cfg.minLandingForce) {
    fail();
    return;
  }
  const bought: number[] = [];
  const era = Math.max(0, eraWeight(civ.era) - 1);
  for (let i = 0; i < levy; i++) {
    const hp = cfg.transportHp + era * cfg.transportHpPerEra;
    const ox = (i % 2) * 0.6 - 0.3;
    const oy = Math.floor(i / 2) * 0.6 - 0.3;
    const t = ctx.spawnUnit({
      role: 'warship',
      civId: civ.id,
      x: hwx + ox,
      y: hwy + oy,
      tx: hwx + ox,
      ty: hwy + oy,
      state: 'idle',
      homeX: v.homeWater.x,
      homeY: v.homeWater.y,
      carryType: 'none',
      carryAmount: 0,
      hp,
      maxHp: hp,
      attack: cfg.transportAttack + era * cfg.transportAttackPerEra,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 0.2,
    });
    // spawnUnit may place it exactly where asked; keep it on navigable water either way.
    if (!isNavigableWater(ctx.tiles[Math.floor(t.y)]?.[Math.floor(t.x)])) {
      t.x = hwx;
      t.y = hwy;
      t.tx = hwx;
      t.ty = hwy;
    }
    civ.gold -= cfg.transportGoldCost;
    carriers.push(t);
    bought.push(t.id);
  }
  boarders.length = Math.min(boarders.length, carriers.length * cfg.troopsPerShip);
  for (let i = 0; i < boarders.length; i++) {
    const u = boarders[i];
    const ship = carriers[Math.floor(i / cfg.troopsPerShip)];
    clearUnitOrder(u);
    u.embarkedOn = ship.id;
    u.state = 'idle';
    u.x = ship.x;
    u.y = ship.y;
    u.tx = ship.x;
    u.ty = ship.y;
  }
  const usedCarriers = carriers.slice(0, Math.ceil(boarders.length / cfg.troopsPerShip));
  const usedIds = new Set(usedCarriers.map((s) => s.id));
  // Every other warship on these waters escorts the fleet.
  const sea = getField(ctx, civ.id, 'water', route.landingWater.x, route.landingWater.y);
  const escorts = ships.filter((s) => !usedIds.has(s.id) && routeDistanceAt(sea, s.x, s.y) >= 0);
  for (const s of carriers) {
    if (usedIds.has(s.id) || escorts.includes(s)) continue;
    if (bought.includes(s.id)) scrapShip(s);
    else releaseShip(s, v.homeWater);
  }

  v.landing = { ...route.landing };
  v.landingWater = { ...route.landingWater };
  v.target = { ...route.target };
  v.seaTiles = route.seaTiles;
  v.shipIds = [...usedCarriers, ...escorts].map((s) => s.id);
  v.troopIds = boarders.map((u) => u.id);
  v.boardedCount = boarders.length;
  const boughtLive = bought.filter((id) => v.shipIds.includes(id));
  if (boughtLive.length > 0) v.boughtShipIds = boughtLive;
  delete v.stagedTick;
  v.phase = 'sailing';
  v.phaseTick = ctx.totalTicks;
  getTransient(ctx, civ.id).progress.clear();
  const vsPlayer = enemy.id === ctx.chosenCivId;
  chronicle(
    ctx,
    `${civ.name}'s invasion fleet (${v.shipIds.length} ship${v.shipIds.length === 1 ? '' : 's'}, ${boarders.length} troops) set sail for ${enemy.name}.`,
    vsPlayer,
    false,
    v.port
  );
}

// ---- Sailing ----

function shipProgress(ctx: WorldContext, civId: number, shipId: number, d: number): { best: number; stuck: number } {
  const t = getTransient(ctx, civId);
  let p = t.progress.get(shipId);
  if (!p) {
    p = { best: d, stuck: 0 };
    t.progress.set(shipId, p);
  } else if (d >= 0 && d < p.best) {
    p.best = d;
    p.stuck = 0;
  } else {
    p.stuck++;
  }
  return p;
}

function stepSailing(
  ctx: WorldContext,
  civ: Civilization,
  state: AiRivalryState,
  v: AiNavalVoyage,
  enemy: Civilization
): void {
  const cfg = AI_NAVAL_CFG;
  const byId = unitsById(ctx);
  const ships: UnitAgent[] = [];
  for (const id of v.shipIds) {
    const s = byId.get(id);
    if (s && s.hp > 0 && s.civId === civ.id && s.role === 'warship') ships.push(s);
  }
  const shipAlive = new Set(ships.map((s) => s.id));
  const aboard: UnitAgent[] = [];
  let ashore = 0;
  for (const id of v.troopIds) {
    const u = byId.get(id);
    if (!u || u.hp <= 0 || u.civId !== civ.id) continue;
    if (u.embarkedOn === undefined) {
      ashore++;
    } else if (!shipAlive.has(u.embarkedOn)) {
      u.hp = 0; // went down with the ship (units.ts does the same in real time)
    } else {
      aboard.push(u);
    }
  }
  v.troopIds = v.troopIds.filter((id) => (byId.get(id)?.hp ?? 0) > 0);
  v.shipIds = ships.map((s) => s.id);
  const vsPlayer = enemy.id === ctx.chosenCivId;

  if (aboard.length === 0 && ashore === 0) {
    chronicle(ctx, `${civ.name}'s invasion fleet was sunk on its way to ${enemy.name}.`, vsPlayer, true, v.landing);
    v.troopIds = [];
    toReturning(ctx, civ, state, v);
    return;
  }
  if (aboard.length === 0) {
    v.phase = 'ashore';
    v.phaseTick = ctx.totalTicks;
    getTransient(ctx, civ.id).progress.clear();
    chronicle(
      ctx,
      `${civ.name}'s army (${ashore} troops) landed on ${enemy.name}'s shores at (${v.landing.x}, ${v.landing.y}).`,
      vsPlayer,
      false,
      v.landing
    );
    return;
  }
  if (ctx.totalTicks - v.phaseTick > voyageTimeout(v)) {
    chronicle(ctx, `${civ.name}'s invasion fleet gave up and turned back for home.`, vsPlayer, true, v.landing);
    toReturning(ctx, civ, state, v);
    return;
  }

  // The town we were sailing for is no longer the enemy's: pick a new landing (or go home).
  const targetTile = ctx.tiles[v.target.y]?.[v.target.x];
  if (!targetTile || targetTile.ownerCivId !== enemy.id || targetTile.structure !== 'town_hall') {
    const route = findSeaRoute(ctx, civ, enemy, { port: v.port, coast: v.fromCoast === true });
    if (!route) {
      toReturning(ctx, civ, state, v);
      return;
    }
    v.landing = { ...route.landing };
    v.landingWater = { ...route.landingWater };
    v.target = { ...route.target };
    getTransient(ctx, civ.id).progress.clear();
  }

  const sea = getField(ctx, civ.id, 'water', v.landingWater.x, v.landingWater.y);
  const ashoreField = getField(ctx, civ.id, 'land', v.target.x, v.target.y);
  const ridersByShip = new Map<number, UnitAgent[]>();
  for (const u of aboard) {
    const list = ridersByShip.get(u.embarkedOn!) ?? [];
    list.push(u);
    ridersByShip.set(u.embarkedOn!, list);
  }
  const foes: UnitAgent[] = [];
  for (const o of ctx.units) {
    if (o.hp <= 0 || o.civId === null || o.civId === civ.id || o.embarkedOn !== undefined) continue;
    if (o.role === 'warship' && civ.relations[o.civId] === 'war') foes.push(o);
  }
  const lx = v.landing.x + 0.5;
  const ly = v.landing.y + 0.5;
  let closest = Infinity;
  // Beachhead: carriers that arrive wait offshore for the rest and everyone lands together (so the landing force is
  // one body, not a trickle), but the wait for stragglers is capped at `assembleTicks`.
  const atLanding = (s: UnitAgent): boolean => {
    const dd = routeDistanceAt(sea, s.x, s.y);
    return (dd >= 0 && dd <= cfg.landingDist) || Math.hypot(s.x - lx, s.y - ly) <= cfg.unloadRadius;
  };
  let carriersN = 0;
  let arrivedN = 0;
  for (const s of ships) {
    if (!ridersByShip.has(s.id)) continue;
    carriersN++;
    if (atLanding(s)) arrivedN++;
  }
  if (arrivedN > 0 && v.stagedTick === undefined) v.stagedTick = ctx.totalTicks;
  const together =
    arrivedN === carriersN || (v.stagedTick !== undefined && ctx.totalTicks - v.stagedTick >= cfg.assembleTicks);
  for (const s of ships) {
    const riders = ridersByShip.get(s.id);
    const d = routeDistanceAt(sea, s.x, s.y);
    if (riders) {
      if (d >= 0) closest = Math.min(closest, d);
      if (atLanding(s)) {
        if (together) putAshore(ctx, civ, riders, v.landing, v.landing);
        holdShip(s);
        continue;
      }
    } else {
      // Escort: fight enemy ships nearby, otherwise keep pace and wait offshore.
      let nearFoe = false;
      for (const f of foes) {
        if (Math.hypot(f.x - s.x, f.y - s.y) <= cfg.escortEngageRadius) {
          nearFoe = true;
          break;
        }
      }
      if (nearFoe) {
        releaseShip(s, { x: Math.floor(s.x), y: Math.floor(s.y) }); // fight here
        continue;
      }
      if (d >= 0 && d <= cfg.landingDist + 2) {
        holdShip(s);
        continue;
      }
    }
    const p = shipProgress(ctx, civ.id, s.id, d);
    if (riders && p.stuck >= cfg.stuckTicks * 3) {
      // Wedged somewhere: land the troops on the nearest shore that leads to the enemy town, if there is one.
      const spots = landSpotsNear(ctx, s.x, s.y, 6, (t) => ashoreField.dist[t.y * MAP_SIZE + t.x] >= 0);
      if (spots.length > 0) {
        putAshore(ctx, civ, riders, { x: spots[0].x, y: spots[0].y }, v.landing);
        holdShip(s);
        continue;
      }
    }
    const look = p.stuck >= cfg.stuckTicks ? 1 : AI_RIVALRY_CFG.waypointLookahead;
    if (d < 0 || !orderAlong(s, sea, look)) holdShip(s);
  }

  if (vsPlayer && !v.warned && closest <= cfg.fleetWarningDist) {
    v.warned = true;
    ctx.addChronicle(
      `${civ.name}'s invasion fleet is nearing your coast at (${v.landing.x}, ${v.landing.y})!`,
      'urgent',
      { x: v.landing.x, y: v.landing.y }
    );
  }
}

function voyageTimeout(v: AiNavalVoyage): number {
  return Math.max(AI_NAVAL_CFG.maxVoyageTicks, Math.ceil(v.seaTiles * AI_NAVAL_CFG.voyageTicksPerTile));
}

function toReturning(ctx: WorldContext, civ: Civilization, state: AiRivalryState, v: AiNavalVoyage): void {
  v.phase = 'returning';
  v.phaseTick = ctx.totalTicks;
  getTransient(ctx, civ.id).progress.clear();
  state.navalCooldownUntil = Math.max(state.navalCooldownUntil ?? 0, ctx.totalTicks + AI_NAVAL_CFG.relaunchCooldownTicks);
}

// ---- Ashore ----

function stepAshore(
  ctx: WorldContext,
  civ: Civilization,
  state: AiRivalryState,
  v: AiNavalVoyage,
  enemy: Civilization,
  land: UnitAgent[],
  drive: (members: UnitAgent[], field: RouteField, city: Coord) => void
): void {
  sailShipsHome(ctx, civ, v, false);
  const byId = unitsById(ctx);
  const troops: UnitAgent[] = [];
  for (const id of v.troopIds) {
    const u = byId.get(id);
    if (u && u.hp > 0 && u.civId === civ.id) troops.push(u);
  }
  v.troopIds = troops.map((u) => u.id);
  const abroad = new Set(v.troopIds);
  for (const u of land) if (!abroad.has(u.id) && u.orderType !== undefined) clearUnitOrder(u); // home guard rests
  const vsPlayer = enemy.id === ctx.chosenCivId;
  if (troops.length === 0) {
    chronicle(ctx, `${civ.name}'s landing force on ${enemy.name}'s shores was wiped out.`, vsPlayer, true, v.landing);
    finishOrReturn(ctx, civ, state, v);
    return;
  }
  let cx = 0;
  let cy = 0;
  for (const u of troops) {
    cx += u.x;
    cy += u.y;
  }
  const city = nearestCityTo(enemy, { x: cx / troops.length, y: cy / troops.length });
  if (!city) return;
  const field = getField(ctx, civ.id, 'land', city.x, city.y);
  if (!troops.some((u) => routeDistanceAt(field, u.x, u.y) >= 0)) {
    // No enemy town on this landmass any more: the expedition is shipped home.
    putAshore(ctx, civ, troops, v.port, v.port);
    chronicle(ctx, `${civ.name}'s expedition sailed home from ${enemy.name}'s shores.`, vsPlayer, true, v.landing);
    v.troopIds = [];
    finishOrReturn(ctx, civ, state, v);
    return;
  }
  v.target = { x: city.x, y: city.y };
  drive(troops, field, city);
}

function finishOrReturn(ctx: WorldContext, civ: Civilization, state: AiRivalryState, v: AiNavalVoyage): void {
  if (v.shipIds.length === 0) endVoyage(ctx, civ, state, AI_NAVAL_CFG.relaunchCooldownTicks);
  else toReturning(ctx, civ, state, v);
}

// ---- Returning ----

/**
 * Order the fleet home along the water field to the port. Ships that arrive put any troops aboard ashore at the port
 * and are released. With `force`, every remaining ship is released and its troops put ashore at the port now.
 */
function sailShipsHome(ctx: WorldContext, civ: Civilization, v: AiNavalVoyage, force: boolean): void {
  if (v.shipIds.length === 0) return;
  const cfg = AI_NAVAL_CFG;
  const byId = unitsById(ctx);
  const riders = new Map<number, UnitAgent[]>();
  for (const id of v.troopIds) {
    const u = byId.get(id);
    if (!u || u.hp <= 0 || u.embarkedOn === undefined) continue;
    const list = riders.get(u.embarkedOn) ?? [];
    list.push(u);
    riders.set(u.embarkedOn, list);
  }
  const home = getField(ctx, civ.id, 'water', v.homeWater.x, v.homeWater.y);
  const keep: number[] = [];
  for (const id of v.shipIds) {
    const s = byId.get(id);
    if (!s || s.hp <= 0 || s.civId !== civ.id) continue;
    const d = routeDistanceAt(home, s.x, s.y);
    const arrived = (d >= 0 && d <= cfg.homeArrivalDist) || Math.hypot(s.x - v.homeWater.x - 0.5, s.y - v.homeWater.y - 0.5) <= cfg.homeArrivalDist;
    if (force || arrived || d < 0) {
      putAshore(ctx, civ, riders.get(s.id) ?? [], v.port, v.port);
      releaseShip(s, v.homeWater);
      scrapBought(ctx, v, s);
      continue;
    }
    const p = shipProgress(ctx, civ.id, s.id, d);
    if (!orderAlong(s, home, p.stuck >= cfg.stuckTicks ? 1 : AI_RIVALRY_CFG.waypointLookahead)) holdShip(s);
    keep.push(s.id);
  }
  v.shipIds = keep;
}

function stepReturning(ctx: WorldContext, civ: Civilization, state: AiRivalryState, v: AiNavalVoyage): void {
  const byId = unitsById(ctx);
  // Riders of a ship that sank go down with it.
  const alive = new Set(v.shipIds.filter((id) => (byId.get(id)?.hp ?? 0) > 0));
  for (const id of v.troopIds) {
    const u = byId.get(id);
    if (u && u.hp > 0 && u.embarkedOn !== undefined && !alive.has(u.embarkedOn)) u.hp = 0;
  }
  const overdue = ctx.totalTicks - v.phaseTick > voyageTimeout(v);
  sailShipsHome(ctx, civ, v, overdue);
  if (v.shipIds.length === 0) endVoyage(ctx, civ, state, AI_NAVAL_CFG.relaunchCooldownTicks);
}
