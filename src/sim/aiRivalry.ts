/**
 * Rivalry, war and field campaigns for computer-run civilisations.
 *
 * Every AI civ (never the player's `chosenCivId`) keeps a tension score toward each other civ. Tension grows from an
 * old rivalry with the leading non-allied realm, touching borders, nearby cities, the other realm pulling ahead and
 * the other realm being militarily weak; it decays while at peace, faster under trade or alliance. Doctrine scales the
 * growth (conquest > balanced > peaceful) and peaceful civs never declare war at all.
 *
 * Past a threshold, once the gates are open (Age II, tick 40, no truce) and the civ's army is comparable to the
 * target's, it declares war. While at war it sends a field army (a share of its land troops; a home guard stays)
 * along a land route computed by BFS toward the enemy's nearest town hall and assaults it with the normal unit
 * combat code in units.ts. Wars end by treaty when exhaustion reaches 100, when the AI is losing badly (it sues for
 * peace), or, between two AI civs, with the loser kneeling as a vassal after a decisive defeat.
 *
 * When no land route links the two realms, a civ with a port can still go to war by sea: the field army gathers at
 * the port, rides across on its warships (plus transports bought with Gold), lands near the enemy's nearest town hall
 * and then fights on with the same land campaign code. See aiNaval.ts.
 *
 * Persistent state lives in `Civilization.aiRivalry` (saved with the civ); route caches and army bookkeeping are
 * transient and rebuilt on demand.
 *
 * Entry point: {@link stepAiRivalryForCiv}, called once per civ per world tick from the diplomacy step in civAi.ts.
 */
import { isCombatUnitRole, eraWeight } from './constants.ts';
import { pruneInvalidJointPacts } from './regionalMegaprojects.ts';
import {
  abandonSeaInvasion,
  cloneAiNavalVoyage,
  isSeaSearchPending,
  navalAbroadIds,
  planSeaInvasion,
  startSeaInvasion,
  stepAiNaval,
  type SeaRoute,
} from './aiNaval.ts';
import { isNavigableWater, isRoadPassable } from './maritime.ts';
import { subjugateVassal } from './warfare.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { describeCalendarSpan } from './calendar.ts';
import {
  AiRivalryState,
  AiWarRecord,
  Civilization,
  CivDoctrine,
  Coord,
  MAP_SIZE,
  RelationState,
  Tile,
  UnitAgent,
  UnitRole,
  WorldContext,
} from '../types.ts';

/** Tunables. Tension values are on a 0..100 scale and gains/decays are applied once per evaluation. */
export const AI_RIVALRY_CFG = {
  /** World ticks between tension / war evaluations (campaign orders are refreshed every tick). */
  evalInterval: 5,
  /** No AI war declarations before this world tick or before this era. */
  minWarTick: 40,
  minWarEra: 2,
  /**
   * New-game grace: no AI civ declares war on the player's civ before this world tick (about 4 min at 1x). Applies
   * to the showcase and to organic starts alike (both begin at tick 0); loaded games past it are unaffected. It only
   * protects the player; AI-vs-AI wars still follow `minWarTick`. Kept local on purpose so a later world-tension
   * pacing setting can raise or replace it.
   */
  newGamePlayerGraceTick: 180,

  // ---- Tension growth per evaluation (multiplied by the doctrine factor) ----
  /** Toward the "main rival": the highest-scoring living civ we are not allied with. */
  rivalFocusGain: 3.0,
  /** Territories touching: flat gain plus a bit per shared border edge (capped). */
  borderContactGain: 1.5,
  borderContactPerEdge: 1 / 20,
  borderContactMaxExtra: 2.5,
  /** Cities within this many tiles of each other: gain (range - distance) / divisor. */
  proximityRange: 100,
  proximityDivisor: 40,
  /** The other civ's score leads ours: gain (ratio - 1) * mult, capped. */
  leadGainMult: 10,
  leadGainMax: 3,
  /** We are this much stronger: gain base + (ratio - threshold) * mult, capped ("opportunity"). */
  opportunityRatio: 1.2,
  opportunityBase: 1,
  opportunityMult: 4,
  opportunityMax: 3,
  doctrineGainMult: { conquest: 1.5, balanced: 1.0, peaceful: 0.3 } as Record<CivDoctrine, number>,
  /** Growth is damped by the current relation, so trade and alliance cool things down overall. */
  relationGainMult: { neutral: 1.0, trade: 0.6, alliance: 0.25, war: 0 } as Record<RelationState, number>,
  /** Tension decay per evaluation by current relation. */
  decay: { neutral: 0.75, trade: 2.5, alliance: 5.0, war: 0 } as Record<RelationState, number>,
  /** Tension added toward a civ that declares war on us. */
  attackedTensionBoost: 25,

  // ---- Declarations ----
  /** Tension needed to declare on a neutral / trade partner (allies are never attacked). */
  declareThreshold: { neutral: 60, trade: 80 },
  /** Chance per evaluation to act once every condition holds (keeps timing less mechanical). */
  declareChance: 0.5,
  /** Own strength must be at least this multiple of the target's. Peaceful civs never declare. */
  strengthRatioToDeclare: { conquest: 0.75, balanced: 0.9, peaceful: Infinity } as Record<CivDoctrine, number>,
  /** Need at least this many land combat units to even consider a war. */
  minLandUnitsToDeclare: 4,
  /** After finding no land route to a target, do not look again for this many ticks. */
  unreachableRetryTicks: 50,

  // ---- War and peace ----
  /** No treaty (or vassalage) before a war is this old. */
  minWarTicks: 30,
  /** Exhaustion per evaluation: base, + mult x share of own starting strength lost, + per own city lost. */
  exhaustionBase: 3,
  exhaustionCasualtyMult: 8,
  exhaustionPerCityLost: 6,
  /** Exhaustion relief per evaluation while we hold enemy cities captured during this war. */
  exhaustionWinningRelief: 2,
  /** Sue for peace when own strength drops below this share of the enemy's. */
  sueForPeaceStrengthRatio: 0.35,
  /** Gifts and envoys end an AI's war only once the war is this old and the AI is exhausted or outmatched... */
  peaceExhaustion: 60,
  peaceStrengthRatio: 0.8,
  /** ...or when the offered gold is at least this share of the aggressor's treasury (min `peaceMinGold`). */
  peaceGoldShare: 0.25,
  peaceMinGold: 300,
  /** Ticks both sides refuse to declare on each other after a treaty. */
  truceTicks: 60,
  /** Tension toward the former enemy after a treaty. */
  postWarTension: 20,
  /** Decisive win (AI vs AI only): the loser lost a city, or its army fell below this share of ours. */
  decisiveEnemyStrengthRatio: 0.2,
  decisiveMinWarTicks: 30,

  // ---- Peace offers to the player (the player answers; AI-vs-AI peace is automatic) ----
  /** An unanswered offer is accepted automatically after this many world ticks (the old automatic behaviour). */
  peaceOfferExpiryTicks: 40,
  /** After a refusal the AI does not offer again for this many ticks. */
  peaceRefuseCooldown: 25,
  /** A refusal drops the AI's exhaustion to this value, so it needs time to wear down again. */
  peaceRefusedExhaustion: 60,
  /** Indemnity paid by a suing AI: base + per year of war, scaled up by 50% per earlier refusal, capped by its purse. */
  indemnityBase: 150,
  indemnityPerYear: 60,
  indemnityMaxPurseShare: 0.5,
  /** Refusals after which a still-losing AI submits as the player's vassal instead of asking again. */
  maxPeaceRefusals: 3,

  // ---- Campaigns ----
  /** Share of land combat units sent into the field by doctrine; at least `minHomeGuard` stay home. */
  fieldShare: { conquest: 0.8, balanced: 0.7, peaceful: 0.5 } as Record<CivDoctrine, number>,
  minHomeGuard: 2,
  minFieldArmy: 3,
  /** A civ that did not start the war counter-attacks only when this much stronger (never if peaceful). */
  counterOffensiveRatio: 1.25,
  /** Rebuild the route (distance field) at least this often. */
  routeRefreshTicks: 25,
  /** Within this route distance of the target, units switch from marching to assaulting the town hall. */
  approachDist: 10,
  /** Units with an enemy combat unit this close stop marching and fight. */
  engageRadius: 8,
  /** Units further ahead than this (route tiles) of the army's median wait for the rest. */
  cohesionGap: 8,
  /** Route steps a unit looks ahead when picking its next waypoint. */
  waypointLookahead: 10,
  /** Warn the player when an AI army's median gets this close (route tiles) to their city. */
  gatesWarningDist: 25,
} as const;

/** Land combat roles that can join a field army. Ships, airships and avatars keep their own behaviour. */
const FIELD_ROLES: ReadonlySet<UnitRole> = new Set<UnitRole>([
  'soldier',
  'archer',
  'ranger',
  'cavalry',
  'sapper',
  'siege',
  'mage',
  'paladin',
]);

export function isFieldArmyRole(role: UnitRole): boolean {
  return FIELD_ROLES.has(role);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// ============================================================================
// Persistent state
// ============================================================================

export function createAiRivalryState(): AiRivalryState {
  return { tension: {}, wars: {}, truceUntil: {} };
}

export function ensureAiRivalryState(civ: Civilization): AiRivalryState {
  if (!civ.aiRivalry) civ.aiRivalry = createAiRivalryState();
  return civ.aiRivalry;
}

function finiteOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function cloneNumberRecord(raw: unknown, lo: number, hi: number): Record<number, number> {
  const out: Record<number, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const id = Number(k);
    if (!Number.isInteger(id) || typeof v !== 'number' || !Number.isFinite(v)) continue;
    out[id] = clamp(v, lo, hi);
  }
  return out;
}

/**
 * Deep copy (and sanitize) rivalry state for snapshots, undo and save/load. Returns undefined when there is none, so
 * old saves and the player's civ stay without the field.
 */
export function cloneAiRivalryState(raw: unknown): AiRivalryState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Partial<AiRivalryState>;
  const wars: Record<number, AiWarRecord> = {};
  if (src.wars && typeof src.wars === 'object') {
    for (const [k, v] of Object.entries(src.wars as Record<string, unknown>)) {
      const id = Number(k);
      if (!Number.isInteger(id) || !v || typeof v !== 'object') continue;
      const w = v as Partial<AiWarRecord>;
      wars[id] = {
        startTick: finiteOr(w.startTick, 0),
        aggressor: Boolean(w.aggressor),
        exhaustion: clamp(finiteOr(w.exhaustion, 0), 0, 100),
        startStrength: Math.max(0, finiteOr(w.startStrength, 0)),
        enemyStartStrength: Math.max(0, finiteOr(w.enemyStartStrength, 0)),
        startCities: Math.max(0, Math.floor(finiteOr(w.startCities, 0))),
        enemyStartCities: Math.max(0, Math.floor(finiteOr(w.enemyStartCities, 0))),
        ...(w.peaceRefusals !== undefined ? { peaceRefusals: Math.max(0, Math.floor(finiteOr(w.peaceRefusals, 0))) } : {}),
        ...(w.peaceRefusedUntil !== undefined ? { peaceRefusedUntil: finiteOr(w.peaceRefusedUntil, 0) } : {}),
      };
    }
  }
  const out: AiRivalryState = {
    tension: cloneNumberRecord(src.tension, 0, 100),
    wars,
    truceUntil: cloneNumberRecord(src.truceUntil, 0, Number.MAX_SAFE_INTEGER),
  };
  // Sea invasion fields are optional and only written when present, so old saves round-trip unchanged.
  const naval = cloneAiNavalVoyage(src.naval);
  if (naval) out.naval = naval;
  if (typeof src.navalCooldownUntil === 'number' && Number.isFinite(src.navalCooldownUntil)) {
    out.navalCooldownUntil = Math.max(0, src.navalCooldownUntil);
  }
  return out;
}

// ============================================================================
// Measurements (cached per world tick)
// ============================================================================

export interface CivMilitary {
  /** Weighted combat strength of every combat unit (ships and airships count partly). */
  strength: number;
  /** Living land units that can join a field army, in id order. */
  land: UnitAgent[];
}

function unitPower(u: UnitAgent): number {
  const hpFrac = u.maxHp > 0 ? clamp(u.hp / u.maxHp, 0, 1) : 1;
  const base = (u.attack + u.maxHp / 12) * (0.4 + 0.6 * hpFrac);
  if (u.role === 'warship') return base * 0.5;
  if (u.role === 'airship') return base * 0.75;
  return base;
}

interface TickCache {
  tick: number;
  unitsRef: UnitAgent[];
  military: Map<number, CivMilitary>;
  contacts: Map<string, number> | null;
}
const tickCaches = new WeakMap<WorldContext, TickCache>();

function getTickCache(ctx: WorldContext): TickCache {
  let c = tickCaches.get(ctx);
  if (!c || c.tick !== ctx.totalTicks || c.unitsRef !== ctx.units) {
    c = { tick: ctx.totalTicks, unitsRef: ctx.units, military: computeMilitary(ctx), contacts: null };
    tickCaches.set(ctx, c);
  }
  return c;
}

function computeMilitary(ctx: WorldContext): Map<number, CivMilitary> {
  const out = new Map<number, CivMilitary>();
  for (const civ of ctx.civs) out.set(civ.id, { strength: 0, land: [] });
  for (const u of ctx.units) {
    if (u.hp <= 0 || u.civId === null || u.isRaider || !isCombatUnitRole(u.role)) continue;
    const m = out.get(u.civId);
    if (!m) continue;
    m.strength += unitPower(u);
    if (FIELD_ROLES.has(u.role)) m.land.push(u);
  }
  for (const m of out.values()) m.land.sort((a, b) => a.id - b.id);
  return out;
}

/** Living land units of a civ that can join a field army this tick, in id order (shared; do not mutate). */
export function getCivFieldUnits(ctx: WorldContext, civId: number): UnitAgent[] {
  return getTickCache(ctx).military.get(civId)?.land ?? [];
}

/** Military strength of one civ this tick (sum of weighted unit power). */
export function getCivMilitaryStrength(ctx: WorldContext, civId: number): number {
  return getTickCache(ctx).military.get(civId)?.strength ?? 0;
}

/** A rough "who is winning the game" score: population, knowledge, era, wonder and cities. */
export function computeCivScore(civ: Civilization): number {
  return Math.max(
    1,
    civ.population / 40 + civ.knowledge / 60 + eraWeight(civ.era) * 25 + (civ.wonderBuilt ? 40 : 0) + civ.cities.length * 20
  );
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/** Shared border edges between every pair of civs (one map pass, cached for the tick). */
function getBorderContacts(ctx: WorldContext): Map<string, number> {
  const cache = getTickCache(ctx);
  if (cache.contacts) return cache.contacts;
  const contacts = new Map<string, number>();
  const tiles = ctx.tiles;
  const h = Math.min(MAP_SIZE, tiles.length);
  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    const next = y + 1 < h ? tiles[y + 1] : null;
    const w = Math.min(MAP_SIZE, row.length);
    for (let x = 0; x < w; x++) {
      const a = row[x].ownerCivId;
      if (a === null) continue;
      if (x + 1 < w) {
        const b = row[x + 1].ownerCivId;
        if (b !== null && b !== a) {
          const k = pairKey(a, b);
          contacts.set(k, (contacts.get(k) ?? 0) + 1);
        }
      }
      if (next) {
        const b = next[x].ownerCivId;
        if (b !== null && b !== a) {
          const k = pairKey(a, b);
          contacts.set(k, (contacts.get(k) ?? 0) + 1);
        }
      }
    }
  }
  cache.contacts = contacts;
  return contacts;
}

export function civCities(civ: Civilization): Coord[] {
  if (civ.cities.length > 0) return civ.cities;
  return civ.capital ? [civ.capital] : [];
}

function nearestCityDistance(a: Civilization, b: Civilization): number {
  let best = Infinity;
  for (const ca of civCities(a)) {
    for (const cb of civCities(b)) {
      const d = Math.hypot(ca.x - cb.x, ca.y - cb.y);
      if (d < best) best = d;
    }
  }
  return best;
}

function isVassalPair(a: Civilization, b: Civilization): boolean {
  return a.vassalOf === b.id || b.vassalOf === a.id;
}

function isAiCiv(ctx: WorldContext, civ: Civilization): boolean {
  return civ.id !== ctx.chosenCivId;
}

// ============================================================================
// Tension
// ============================================================================

export interface TensionFactors {
  rival: number;
  border: number;
  proximity: number;
  lead: number;
  opportunity: number;
}

const REASON_TEXT: Record<keyof TensionFactors, string> = {
  rival: 'an old rivalry',
  border: 'border disputes',
  proximity: 'contested frontiers',
  lead: 'fear of their rising power',
  opportunity: 'the weakness of their armies',
};

export function describeTensionReason(f: TensionFactors | undefined): string {
  if (!f) return REASON_TEXT.rival;
  let bestKey: keyof TensionFactors = 'rival';
  let best = -Infinity;
  for (const k of Object.keys(REASON_TEXT) as (keyof TensionFactors)[]) {
    if (f[k] > best) {
      best = f[k];
      bestKey = k;
    }
  }
  return REASON_TEXT[bestKey];
}

/**
 * One tension evaluation for `civ` toward every other living civ. Returns the growth factors (before the doctrine
 * multiplier) per civ id, which also explain a later declaration.
 */
export function evaluateTension(ctx: WorldContext, civ: Civilization): Map<number, TensionFactors> {
  const state = ensureAiRivalryState(civ);
  const cfg = AI_RIVALRY_CFG;
  const military = getTickCache(ctx).military;
  const contacts = getBorderContacts(ctx);
  const myStr = military.get(civ.id)?.strength ?? 0;
  const myScore = computeCivScore(civ);
  const gainMult = cfg.doctrineGainMult[civ.doctrine] ?? 1;

  let rivalId: number | null = null;
  let rivalScore = -Infinity;
  for (const other of ctx.civs) {
    if (other.id === civ.id || !other.isAlive || isVassalPair(civ, other)) continue;
    if (civ.relations[other.id] === 'alliance') continue;
    const s = computeCivScore(other);
    if (s > rivalScore) {
      rivalScore = s;
      rivalId = other.id;
    }
  }

  const out = new Map<number, TensionFactors>();
  for (const other of ctx.civs) {
    if (other.id === civ.id || !other.isAlive) continue;
    if (isVassalPair(civ, other)) {
      state.tension[other.id] = 0;
      continue;
    }
    const rel: RelationState = civ.relations[other.id] ?? 'neutral';
    if (rel === 'war') continue; // frozen while fighting; the war record tracks the rest

    const contact = contacts.get(pairKey(civ.id, other.id)) ?? 0;
    const dist = nearestCityDistance(civ, other);
    const scoreRatio = computeCivScore(other) / myScore;
    const theirStr = military.get(other.id)?.strength ?? 0;
    const strRatio = myStr / Math.max(1, theirStr);

    const f: TensionFactors = {
      rival: other.id === rivalId ? cfg.rivalFocusGain : 0,
      border:
        contact > 0 ? cfg.borderContactGain + Math.min(cfg.borderContactMaxExtra, contact * cfg.borderContactPerEdge) : 0,
      proximity: dist < cfg.proximityRange ? (cfg.proximityRange - dist) / cfg.proximityDivisor : 0,
      lead: scoreRatio > 1 ? Math.min(cfg.leadGainMax, (scoreRatio - 1) * cfg.leadGainMult) : 0,
      opportunity:
        myStr > 0 && strRatio > cfg.opportunityRatio
          ? Math.min(cfg.opportunityMax, cfg.opportunityBase + (strRatio - cfg.opportunityRatio) * cfg.opportunityMult)
          : 0,
    };
    out.set(other.id, f);
    const resourceTension = (civ.diplomacyStandings?.[other.id]?.resourceFriction ?? 0) * 0.12;
    const gain =
      (f.rival + f.border + f.proximity + f.lead + f.opportunity + resourceTension) *
      gainMult *
      cfg.relationGainMult[rel];
    const prev = state.tension[other.id] ?? 0;
    state.tension[other.id] = Math.round(clamp(prev + gain - cfg.decay[rel], 0, 100) * 100) / 100;
  }
  return out;
}

// ============================================================================
// Routes (BFS distance field toward a target town hall)
// ============================================================================

export function isPassableLandTile(t: Tile): boolean {
  if (t.terrain === 'lava' || t.structure === 'canal') return false;
  if (t.elevation === 0 && !isRoadPassable(t) && t.structure !== 'sea_fort') return false;
  if (t.elevation >= 3 && !isRoadPassable(t) && !t.isTunnel && !t.tunnelTube) return false;
  return true;
}

export interface RouteField {
  targetX: number;
  targetY: number;
  builtTick: number;
  tilesRef: Tile[][];
  dist: Int32Array;
  pass: Uint8Array;
}

/**
 * BFS (4-connected) distance from every tile to the tile next to (tx, ty); -1 where unreachable. `mode` picks the
 * terrain: 'land' for marching armies, 'water' (navigable water) for fleets.
 */
export function buildRouteField(
  ctx: WorldContext,
  tx: number,
  ty: number,
  mode: 'land' | 'water' = 'land',
  /** Passability grids to reuse (read-only) across several fields of one search: the grid costs about half a field. */
  shared?: { land?: Uint8Array; water?: Uint8Array }
): RouteField {
  const N = MAP_SIZE * MAP_SIZE;
  const dist = new Int32Array(N).fill(-1);
  const tiles = ctx.tiles;
  let pass = shared?.[mode];
  if (!pass) {
    pass = new Uint8Array(N);
    const passable = mode === 'water' ? isNavigableWater : isPassableLandTile;
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      if (!row) continue;
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        if (t && passable(t)) pass[y * MAP_SIZE + x] = 1;
      }
    }
    if (shared) shared[mode] = pass;
  }
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = tx + dx;
      const y = ty + dy;
      if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) continue;
      const i = y * MAP_SIZE + x;
      if (!pass[i] || dist[i] >= 0) continue;
      dist[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % MAP_SIZE;
    const y = (i - x) / MAP_SIZE;
    const nd = dist[i] + 1;
    if (x > 0 && pass[i - 1] && dist[i - 1] < 0) {
      dist[i - 1] = nd;
      queue[tail++] = i - 1;
    }
    if (x < MAP_SIZE - 1 && pass[i + 1] && dist[i + 1] < 0) {
      dist[i + 1] = nd;
      queue[tail++] = i + 1;
    }
    if (y > 0 && pass[i - MAP_SIZE] && dist[i - MAP_SIZE] < 0) {
      dist[i - MAP_SIZE] = nd;
      queue[tail++] = i - MAP_SIZE;
    }
    if (y < MAP_SIZE - 1 && pass[i + MAP_SIZE] && dist[i + MAP_SIZE] < 0) {
      dist[i + MAP_SIZE] = nd;
      queue[tail++] = i + MAP_SIZE;
    }
  }
  return { targetX: tx, targetY: ty, builtTick: ctx.totalTicks, tilesRef: ctx.tiles, dist, pass };
}

/** Route distance at (fx, fy), falling back to the best of the 8 neighbours (units can stand on a shore edge). */
export function routeDistanceAt(field: RouteField, fx: number, fy: number): number {
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return -1;
  const d = field.dist[y * MAP_SIZE + x];
  if (d >= 0) return d;
  let best = -1;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nd = field.dist[ny * MAP_SIZE + nx];
      if (nd >= 0 && (best < 0 || nd < best)) best = nd;
    }
  }
  return best;
}

function lineClear(field: RouteField, x0: number, y0: number, x1: number, y1: number): boolean {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(len / 0.4));
  for (let s = 1; s <= steps; s++) {
    const px = Math.floor(x0 + ((x1 - x0) * s) / steps);
    const py = Math.floor(y0 + ((y1 - y0) * s) / steps);
    if (px < 0 || py < 0 || px >= MAP_SIZE || py >= MAP_SIZE) return false;
    if (!field.pass[py * MAP_SIZE + px]) return false;
  }
  return true;
}

/** Next waypoint for a unit at (ux, uy): the furthest of the next few downhill route steps it can walk to straight. */
export function pickRouteWaypoint(field: RouteField, ux: number, uy: number, lookahead: number): Coord | null {
  let cx = Math.floor(ux);
  let cy = Math.floor(uy);
  if (cx < 0 || cy < 0 || cx >= MAP_SIZE || cy >= MAP_SIZE) return null;
  let cd = field.dist[cy * MAP_SIZE + cx];
  if (cd < 0) {
    // Standing just off the route (e.g. on a shore edge): step onto the best neighbouring route tile.
    let best: Coord | null = null;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
        const nd = field.dist[ny * MAP_SIZE + nx];
        if (nd >= 0 && (cd < 0 || nd < cd)) {
          cd = nd;
          best = { x: nx, y: ny };
        }
      }
    }
    return best;
  }
  const path: Coord[] = [];
  for (let i = 0; i < lookahead && cd > 0; i++) {
    let bx = -1;
    let by = -1;
    let bd = cd;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nd = field.dist[ny * MAP_SIZE + nx];
      if (nd >= 0 && nd < bd) {
        bd = nd;
        bx = nx;
        by = ny;
      }
    }
    if (bx < 0) break;
    cx = bx;
    cy = by;
    cd = bd;
    path.push({ x: cx, y: cy });
  }
  for (let j = path.length - 1; j > 0; j--) {
    if (lineClear(field, ux, uy, path[j].x + 0.5, path[j].y + 0.5)) return path[j];
  }
  return path[0] ?? null;
}

export function capitalReachable(field: RouteField, civ: Civilization): boolean {
  const home = civ.capital ?? civ.cities[0];
  if (!home) return false;
  return routeDistanceAt(field, home.x + 0.5, home.y + 0.5) >= 0;
}

// ============================================================================
// Campaign bookkeeping (transient)
// ============================================================================

interface CampaignState {
  enemyId: number;
  field: RouteField | null;
  /** Units assigned to the field army (kept stable between ticks). */
  members: Set<number>;
  /** Per-unit progress toward the town hall during march/assault, to spot units stuck at a wall. */
  progress: Map<number, { best: number; bestRoute: number; stuck: number }>;
  warnedForWarStart: number | null;
  /** False when no land route links our capital to the target (the campaign fizzles). */
  reachable: boolean;
}

interface WorldCampaigns {
  byCiv: Map<number, CampaignState>;
  /** "civId:targetId" -> tick until which the target is known to be out of land reach. */
  unreachableUntil: Map<string, number>;
  /**
   * "civId:targetId" -> tick until which the target is known to have no land route (cached BFS verdict, so the
   * second and later war candidates of an evaluation do not rebuild a route field each time).
   */
  landUnreachableUntil: Map<string, number>;
}
/** Counters for tests: how many land route fields `considerDeclaration` has built. */
export const aiRivalryPerf = { landRouteFields: 0 };
const campaignsByWorld = new WeakMap<WorldContext, WorldCampaigns>();

function getWorldCampaigns(ctx: WorldContext): WorldCampaigns {
  let w = campaignsByWorld.get(ctx);
  if (!w) {
    w = { byCiv: new Map(), unreachableUntil: new Map(), landUnreachableUntil: new Map() };
    campaignsByWorld.set(ctx, w);
  }
  return w;
}

/** Transient view of a civ's campaign for tests and UI: enemy, target town hall, field army unit ids. */
export function getAiCampaignInfo(
  ctx: WorldContext,
  civId: number
): { enemyId: number; target: Coord | null; memberIds: number[]; routeFound: boolean } | null {
  const c = campaignsByWorld.get(ctx)?.byCiv.get(civId);
  if (!c) return null;
  return {
    enemyId: c.enemyId,
    target: c.field ? { x: c.field.targetX, y: c.field.targetY } : null,
    memberIds: [...c.members],
    routeFound: c.field !== null && c.reachable,
  };
}

export function clearUnitOrder(u: UnitAgent): void {
  u.orderType = undefined;
  u.orderX = undefined;
  u.orderY = undefined;
  u.orderTargetId = undefined;
}

/** Hold position for this tick (no order; units still fight foes in their own sight range). */
export function holdInPlace(u: UnitAgent): void {
  clearUnitOrder(u);
  u.tx = u.x;
  u.ty = u.y;
  u.stateTimer = Math.max(u.stateTimer, 3);
}

export function nearestCityTo(enemy: Civilization, from: Coord | null): Coord | null {
  let best: Coord | null = null;
  let bestD = Infinity;
  for (const c of civCities(enemy)) {
    const d = from ? Math.hypot(c.x - from.x, c.y - from.y) : 0;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

// ============================================================================
// War declaration and peace
// ============================================================================

function newWarRecord(ctx: WorldContext, civ: Civilization, enemy: Civilization, aggressor: boolean): AiWarRecord {
  return {
    startTick: ctx.totalTicks,
    aggressor,
    exhaustion: 0,
    startStrength: getCivMilitaryStrength(ctx, civ.id),
    enemyStartStrength: getCivMilitaryStrength(ctx, enemy.id),
    startCities: civ.cities.length,
    enemyStartCities: enemy.cities.length,
  };
}

/**
 * `civ` (an AI) declares war on `target`: both relations, war records, cut shared transit lines, chronicle.
 * `seaNote` (e.g. "launching a fleet across the strait") is appended to the chronicle line for wars by sea.
 */
export function declareAiWar(
  ctx: WorldContext,
  civ: Civilization,
  target: Civilization,
  reason: string,
  seaNote?: string
): void {
  civ.relations[target.id] = 'war';
  target.relations[civ.id] = 'war';
  if (ctx.activeRegionalMegaproject) {
    pruneInvalidJointPacts(ctx, ctx.activeRegionalMegaproject);
  }
  const state = ensureAiRivalryState(civ);
  state.wars[target.id] = newWarRecord(ctx, civ, target, true);
  if (isAiCiv(ctx, target)) {
    const ts = ensureAiRivalryState(target);
    ts.wars[civ.id] = newWarRecord(ctx, target, civ, false);
    ts.tension[civ.id] = clamp((ts.tension[civ.id] ?? 0) + AI_RIVALRY_CFG.attackedTensionBoost, 0, 100);
  }
  if (Array.isArray(ctx.transitLines) && ctx.transitLines.length > 0) {
    ctx.transitLines = ctx.transitLines.filter((l) => {
      const fromOwner = ctx.tiles[l.from.y]?.[l.from.x]?.ownerCivId ?? l.civId;
      const toOwner = ctx.tiles[l.to.y]?.[l.to.x]?.ownerCivId ?? l.civId;
      return !(
        (fromOwner === civ.id && toOwner === target.id) ||
        (fromOwner === target.id && toOwner === civ.id)
      );
    });
  }
  const vsPlayer = target.id === ctx.chosenCivId;
  ctx.addChronicle(
    seaNote
      ? `${civ.name} declared war on ${target.name}, citing ${reason}, and is ${seaNote}!`
      : `${civ.name} declared war on ${target.name}, citing ${reason}!`,
    vsPlayer ? 'urgent' : 'warn',
    civ.capital ?? undefined
  );
}

export function endWarBookkeeping(ctx: WorldContext, a: Civilization, b: Civilization): void {
  const until = ctx.totalTicks + AI_RIVALRY_CFG.truceTicks;
  for (const [self, other] of [
    [a, b],
    [b, a],
  ] as const) {
    if (!self.aiRivalry && !isAiCiv(ctx, self)) continue;
    const s = ensureAiRivalryState(self);
    delete s.wars[other.id];
    s.truceUntil[other.id] = Math.max(s.truceUntil[other.id] ?? 0, until);
    s.tension[other.id] = Math.min(s.tension[other.id] ?? 0, AI_RIVALRY_CFG.postWarTension);
  }
}

/** Treaty: back to neutral, truce on both sides, chronicle. `suedBy` names the side that asked for peace. */
export function makeAiPeace(ctx: WorldContext, a: Civilization, b: Civilization, suedBy: Civilization | null): void {
  const rec = a.aiRivalry?.wars[b.id] ?? b.aiRivalry?.wars[a.id];
  // Told in pace (gameplay) years, the year on the HUD: "3 years" is 288 ticks in production, 36 on a 12-tick year.
  const span = describeCalendarSpan(rec ? ctx.totalTicks - rec.startTick : ctx.paceYearTicks, ctx.paceYearTicks);
  a.relations[b.id] = 'neutral';
  b.relations[a.id] = 'neutral';
  endWarBookkeeping(ctx, a, b);
  const involvesPlayer = a.id === ctx.chosenCivId || b.id === ctx.chosenCivId;
  const other = suedBy ? (suedBy.id === a.id ? b : a) : b;
  const text = suedBy
    ? `${suedBy.name} sued ${other.name} for peace after ${span} of war.`
    : `${a.name} and ${b.name} signed a peace treaty after ${span} of war.`;
  ctx.addChronicle(text, involvesPlayer ? 'good' : 'info', a.capital ?? b.capital ?? undefined);
}

/**
 * An AI that started a war with the player asks for peace; the player answers (see peaceOffers.ts). No-op while an
 * offer is pending or cooling down after a refusal. A still-losing AI that was refused `maxPeaceRefusals` times
 * submits as the player's vassal instead.
 */
function proposePeaceToPlayer(
  ctx: WorldContext,
  civ: Civilization,
  player: Civilization,
  rec: AiWarRecord,
  kind: 'sues' | 'exhausted'
): void {
  const cfg = AI_RIVALRY_CFG;
  if (ctx.pendingPeaceOffer || ctx.totalTicks < (rec.peaceRefusedUntil ?? 0)) return;
  const refusals = rec.peaceRefusals ?? 0;
  if (kind === 'sues' && refusals >= cfg.maxPeaceRefusals) {
    ctx.addChronicle(`${civ.name}, broken by repeated defeats, submits to you.`, 'good', civ.capital ?? undefined);
    subjugateVassal(ctx, player.id, civ.id);
    endWarBookkeeping(ctx, civ, player);
    return;
  }
  // Indemnity per pace year of war (`paceYearTicks`, 96 in production; sim/calendar.ts): a yearly rule, so it follows
  // the gameplay year shown on the HUD, not the season cycle.
  const years = Math.max(1, Math.round((ctx.totalTicks - rec.startTick) / ctx.paceYearTicks));
  const purse = Math.max(0, civ.gold) * cfg.indemnityMaxPurseShare;
  const indemnity =
    kind === 'sues'
      ? Math.floor(Math.min(purse, (cfg.indemnityBase + cfg.indemnityPerYear * years) * (1 + 0.5 * refusals)))
      : 0;
  ctx.pendingPeaceOffer = {
    id: ctx.nextId(),
    fromCivId: civ.id,
    kind,
    indemnity,
    createdTick: ctx.totalTicks,
    expiresTick: ctx.totalTicks + cfg.peaceOfferExpiryTicks,
  };
  ctx.addChronicle(
    kind === 'sues'
      ? `${civ.name} begs for peace${indemnity > 0 ? `, offering ${indemnity} Gold` : ''}. Accept or refuse?`
      : `${civ.name} is spent and proposes a white peace. Accept or refuse?`,
    'urgent',
    civ.capital ?? undefined
  );
}

/**
 * Ends every war an AI declared on the player (AI-side war record with `aggressor`), as a treaty with the usual
 * truce. Called when "AI wars on you" is switched off. Wars the player declared, and AI-vs-AI wars, are untouched.
 * Returns how many wars ended.
 */
export function endAiWarsOnPlayer(ctx: WorldContext): number {
  const player = ctx.getCiv(ctx.chosenCivId);
  if (!player || !player.isAlive) return 0;
  let ended = 0;
  for (const ai of ctx.civs) {
    if (ai.id === player.id || !ai.isAlive) continue;
    if (ai.relations[player.id] !== 'war' && player.relations[ai.id] !== 'war') continue;
    if (!ai.aiRivalry?.wars[player.id]?.aggressor) continue;
    makeAiPeace(ctx, ai, player, null);
    ended++;
  }
  return ended;
}

/**
 * Does an AI that declared war on the player accept a peace offer (a gift or envoy) right now? Wars the player
 * started, or that the AI did not start, are not gated. Otherwise the AI accepts when it is exhausted
 * (`peaceExhaustion`) or outmatched (`peaceStrengthRatio`) and the war has run `minWarTicks`, or when `offerGold`
 * covers a share of its treasury. A token gift therefore cannot switch off a war the AI is winning.
 */
export function aiAcceptsPeaceOffer(ctx: WorldContext, ai: Civilization, player: Civilization, offerGold: number): boolean {
  const rec = ai.aiRivalry?.wars[player.id];
  if (!rec || !rec.aggressor) return true;
  const cfg = AI_RIVALRY_CFG;
  const price = Math.max(cfg.peaceMinGold, ai.gold * cfg.peaceGoldShare);
  if (offerGold >= price) return true;
  if (ctx.totalTicks - rec.startTick < cfg.minWarTicks) return false;
  const myStr = getCivMilitaryStrength(ctx, ai.id);
  const enStr = getCivMilitaryStrength(ctx, player.id);
  return rec.exhaustion >= cfg.peaceExhaustion || (enStr > 0 && myStr < enStr * cfg.peaceStrengthRatio);
}

/** Make the AI's war records match its relations (wars started elsewhere, wars ended elsewhere). */
function syncWarRecords(ctx: WorldContext, civ: Civilization, state: AiRivalryState): void {
  for (const key of Object.keys(state.wars)) {
    const id = Number(key);
    const enemy = ctx.getCiv(id);
    if (!enemy || !enemy.isAlive || civ.relations[id] !== 'war') {
      delete state.wars[id];
      if (enemy && enemy.isAlive) {
        state.truceUntil[id] = Math.max(state.truceUntil[id] ?? 0, ctx.totalTicks + AI_RIVALRY_CFG.truceTicks);
      }
    }
  }
  for (const other of ctx.civs) {
    if (other.id === civ.id || !other.isAlive) continue;
    if (civ.relations[other.id] === 'war' && !state.wars[other.id]) {
      state.wars[other.id] = newWarRecord(ctx, civ, other, false);
      state.tension[other.id] = clamp((state.tension[other.id] ?? 0) + AI_RIVALRY_CFG.attackedTensionBoost, 0, 100);
    }
  }
}

function citiesLost(rec: AiWarRecord, civ: Civilization): number {
  return Math.max(0, rec.startCities - civ.cities.length);
}

/** Exhaustion, treaties, suing for peace and decisive wins. Runs on evaluation ticks. */
function evaluateWars(ctx: WorldContext, civ: Civilization, state: AiRivalryState): void {
  const cfg = AI_RIVALRY_CFG;
  for (const key of Object.keys(state.wars)) {
    const enemyId = Number(key);
    const rec = state.wars[enemyId];
    const enemy = ctx.getCiv(enemyId);
    if (!rec || !enemy || !enemy.isAlive) continue;
    const myStr = getCivMilitaryStrength(ctx, civ.id);
    const enStr = getCivMilitaryStrength(ctx, enemy.id);
    const casualty = rec.startStrength > 0 ? clamp(1 - myStr / rec.startStrength, 0, 1) : 0;
    const lost = citiesLost(rec, civ);
    const taken = Math.max(0, rec.enemyStartCities - enemy.cities.length);
    const delta =
      cfg.exhaustionBase +
      cfg.exhaustionCasualtyMult * casualty +
      cfg.exhaustionPerCityLost * lost -
      (taken > 0 ? cfg.exhaustionWinningRelief : 0);
    rec.exhaustion = clamp(rec.exhaustion + Math.max(1, delta), 0, 100);

    const age = ctx.totalTicks - rec.startTick;
    if (age < cfg.minWarTicks || civ.vassalOf != null) continue;

    // Decisive AI-vs-AI result: the loser kneels as a vassal (existing vassal mechanics: tribute, joins the
    // suzerain's wars). Checked from both sides so it does not depend on which civ evaluates first.
    if (isAiCiv(ctx, enemy) && age >= cfg.decisiveMinWarTicks) {
      const weWon = taken > 0 || (myStr > 0 && enStr < myStr * cfg.decisiveEnemyStrengthRatio);
      const theyWon = lost > 0 || (enStr > 0 && myStr < enStr * cfg.decisiveEnemyStrengthRatio);
      if (weWon && !theyWon && enemy.vassalOf == null) {
        subjugateVassal(ctx, civ.id, enemy.id);
        endWarBookkeeping(ctx, civ, enemy);
        continue;
      }
      if (theyWon && !weWon && enemy.vassalOf == null) {
        subjugateVassal(ctx, enemy.id, civ.id);
        endWarBookkeeping(ctx, civ, enemy);
        continue;
      }
    }

    // Never end a war the player started; the player makes peace through diplomacy.
    const canNegotiate = rec.aggressor || isAiCiv(ctx, enemy);
    if (!canNegotiate) continue;
    const losingBadly = enStr > 0 && myStr < enStr * cfg.sueForPeaceStrengthRatio;
    if (losingBadly) {
      if (enemy.id === ctx.chosenCivId) proposePeaceToPlayer(ctx, civ, enemy, rec, 'sues');
      else makeAiPeace(ctx, civ, enemy, civ);
    } else if (rec.exhaustion >= 100) {
      if (enemy.id === ctx.chosenCivId) proposePeaceToPlayer(ctx, civ, enemy, rec, 'exhausted');
      else makeAiPeace(ctx, civ, enemy, null);
    }
  }
}

/** Pick and (maybe) declare a war. Returns the target when war was declared. */
function considerDeclaration(
  ctx: WorldContext,
  civ: Civilization,
  state: AiRivalryState,
  factors: Map<number, TensionFactors>
): Civilization | null {
  const cfg = AI_RIVALRY_CFG;
  if (civ.doctrine === 'peaceful' || civ.vassalOf != null) return null;
  if (ctx.totalTicks < cfg.minWarTick || civ.era < cfg.minWarEra) return null;
  const playerGrace = ctx.totalTicks < cfg.newGamePlayerGraceTick;
  // "AI wars on you" switched off in Crisis settings: the player is never a candidate (like the new-game grace).
  const playerOffLimits = playerGrace || !isCrisisEnabled(ctx, 'aiWars');
  if (!civ.capital) return null;
  for (const other of ctx.civs) {
    if (other.id !== civ.id && other.isAlive && civ.relations[other.id] === 'war') return null; // one war at a time
  }
  const military = getTickCache(ctx).military;
  const mine = military.get(civ.id);
  if (!mine || mine.land.length < cfg.minLandUnitsToDeclare) return null;
  const ratioNeeded = cfg.strengthRatioToDeclare[civ.doctrine] ?? Infinity;

  const candidates: Civilization[] = [];
  for (const other of ctx.civs) {
    if (other.id === civ.id || !other.isAlive || isVassalPair(civ, other)) continue;
    if (civ.cities.length === 0 || other.cities.length === 0) continue;
    if (playerOffLimits && other.id === ctx.chosenCivId) continue;
    const rel = civ.relations[other.id] ?? 'neutral';
    if (rel !== 'neutral' && rel !== 'trade') continue;
    if (ctx.totalTicks < (state.truceUntil[other.id] ?? 0)) continue;
    if ((state.tension[other.id] ?? 0) < cfg.declareThreshold[rel]) continue;
    const theirStr = military.get(other.id)?.strength ?? 0;
    if (mine.strength < theirStr * ratioNeeded) continue;
    candidates.push(other);
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (state.tension[b.id] ?? 0) - (state.tension[a.id] ?? 0) || a.id - b.id);
  if (ctx.rng() >= cfg.declareChance) return null;

  const campaigns = getWorldCampaigns(ctx);
  let seaSearched = false; // at most one sea-route search per civ per evaluation (each costs up to ~30 ms)
  for (const target of candidates) {
    const key = `${civ.id}:${target.id}`;
    if ((campaigns.unreachableUntil.get(key) ?? -1) > ctx.totalTicks) continue;
    const city = nearestCityTo(target, civ.capital);
    if (!city) continue;
    // A cached "no land route" verdict skips the BFS (each costs about 3-4 ms) for a candidate we cannot sea-search now.
    const landKnownUnreachable = (campaigns.landUnreachableUntil.get(key) ?? -1) > ctx.totalTicks;
    if (landKnownUnreachable && seaSearched) continue;
    let field: RouteField | null = null;
    let landReachable = false;
    if (!landKnownUnreachable) {
      aiRivalryPerf.landRouteFields++;
      field = buildRouteField(ctx, city.x, city.y);
      landReachable = capitalReachable(field, civ);
      if (!landReachable) campaigns.landUnreachableUntil.set(key, ctx.totalTicks + cfg.unreachableRetryTicks);
    }
    if (!landReachable || field === null) {
      // No land route: a civ with a port (and enough Gold and strength for an amphibious war) can go by sea.
      if (seaSearched) continue;
      seaSearched = true;
      const route: SeaRoute | null = planSeaInvasion(ctx, civ, target, military.get(target.id)?.strength ?? 0, true);
      if (!route) {
        if (isSeaSearchPending(ctx, civ, target)) continue; // the time-sliced search carries on at the next evaluation
        campaigns.unreachableUntil.set(key, ctx.totalTicks + cfg.unreachableRetryTicks);
        continue;
      }
      declareAiWar(ctx, civ, target, describeTensionReason(factors.get(target.id)), route.chronicleNote);
      startSeaInvasion(ctx, civ, target, route);
      campaigns.byCiv.set(civ.id, {
        enemyId: target.id,
        field: null,
        members: new Set(),
        progress: new Map(),
        warnedForWarStart: null,
        reachable: false,
      });
      return target;
    }
    declareAiWar(ctx, civ, target, describeTensionReason(factors.get(target.id)));
    campaigns.byCiv.set(civ.id, {
      enemyId: target.id,
      field,
      members: new Set(),
      progress: new Map(),
      warnedForWarStart: null,
      reachable: true,
    });
    return target;
  }
  return null;
}

// ============================================================================
// Campaigns: field army orders (every tick)
// ============================================================================

function disbandCampaign(ctx: WorldContext, civ: Civilization, land: UnitAgent[]): void {
  getWorldCampaigns(ctx).byCiv.delete(civ.id);
  for (const u of land) {
    if (u.orderType !== undefined) clearUnitOrder(u);
  }
}

function chooseCampaignEnemy(ctx: WorldContext, civ: Civilization, state: AiRivalryState): Civilization | null {
  const cfg = AI_RIVALRY_CFG;
  const myStr = getCivMilitaryStrength(ctx, civ.id);
  let best: Civilization | null = null;
  let bestRank = Infinity;
  for (const other of ctx.civs) {
    if (other.id === civ.id || !other.isAlive || civ.relations[other.id] !== 'war') continue;
    if (civCities(other).length === 0) continue;
    const rec = state.wars[other.id];
    const aggressor = Boolean(rec?.aggressor);
    if (!aggressor) {
      if (civ.doctrine === 'peaceful') continue;
      if (myStr < getCivMilitaryStrength(ctx, other.id) * cfg.counterOffensiveRatio) continue;
    }
    const city = nearestCityTo(other, civ.capital);
    const d = city && civ.capital ? Math.hypot(city.x - civ.capital.x, city.y - civ.capital.y) : 0;
    const rank = (aggressor ? 0 : 10000) + d;
    if (rank < bestRank) {
      bestRank = rank;
      best = other;
    }
  }
  return best;
}

function findHostileWallNear(ctx: WorldContext, civ: Civilization, ux: number, uy: number): Tile | null {
  const cx = Math.floor(ux);
  const cy = Math.floor(uy);
  let best: Tile | null = null;
  let bestD = 3.2;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const t = ctx.tiles[cy + dy]?.[cx + dx];
      if (!t || t.ownerCivId === null || t.ownerCivId === civ.id) continue;
      if (
        t.structure !== 'wall' &&
        t.structure !== 'gate' &&
        t.structure !== 'citadel' &&
        t.structure !== 'sea_fort'
      ) {
        continue;
      }
      if (t.buildProgress < 100 || t.breached) continue;
      const owner = ctx.getCiv(t.ownerCivId);
      if (!owner || !owner.isAlive) continue;
      if (civ.relations[t.ownerCivId] !== 'war' && owner.relations[civ.id] !== 'war') continue;
      const d = Math.hypot(t.x + 0.5 - ux, t.y + 0.5 - uy);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
  }
  return best;
}

function stepCampaign(ctx: WorldContext, civ: Civilization, state: AiRivalryState): void {
  const cfg = AI_RIVALRY_CFG;
  const campaigns = getWorldCampaigns(ctx);
  const allLand = getTickCache(ctx).military.get(civ.id)?.land ?? [];
  const enemy = chooseCampaignEnemy(ctx, civ, state);

  // A sea invasion owns its troops and ships until it is over, even after peace (the fleet still has to come home).
  // Past the muster, the land campaign keeps out of its way.
  const navalBusy = state.naval !== undefined && state.naval.phase !== 'muster';
  const abroad = navalAbroadIds(state);
  const land = abroad.size > 0 ? allLand.filter((u) => !abroad.has(u.id)) : allLand;
  if (!enemy) {
    disbandCampaign(ctx, civ, land);
    if (state.naval) stepAiNaval(ctx, civ, state, null, NO_NAVAL_DRIVE);
    return;
  }

  let camp = campaigns.byCiv.get(civ.id);
  if (!camp || camp.enemyId !== enemy.id) {
    for (const u of land) if (u.orderType !== undefined) clearUnitOrder(u);
    camp = {
      enemyId: enemy.id,
      field: null,
      members: new Set(),
      progress: new Map(),
      warnedForWarStart: null,
      reachable: false,
    };
    campaigns.byCiv.set(civ.id, camp);
  }
  const activeCamp = camp;
  const drive = (members: UnitAgent[], f: RouteField, c: Coord): void =>
    driveFieldArmy(ctx, civ, enemy, state, activeCamp, members, f, c);

  const city = nearestCityTo(enemy, civ.capital);
  if (!city) {
    disbandCampaign(ctx, civ, land);
    if (state.naval) stepAiNaval(ctx, civ, state, enemy, drive);
    return;
  }
  const targetTile = ctx.tiles[city.y]?.[city.x];
  const stale =
    !camp.field ||
    camp.field.targetX !== city.x ||
    camp.field.targetY !== city.y ||
    camp.field.tilesRef !== ctx.tiles ||
    ctx.totalTicks - camp.field.builtTick >= cfg.routeRefreshTicks ||
    ctx.totalTicks < camp.field.builtTick;
  if (stale) {
    camp.field = buildRouteField(ctx, city.x, city.y);
    camp.progress.clear();
  }
  const field = camp.field!;
  camp.reachable = capitalReachable(field, civ);
  if (!camp.reachable || !targetTile || navalBusy) {
    // No land route (islands): go by sea if the civ can (aiNaval.ts); otherwise the campaign fizzles quietly and
    // exhaustion ends the war.
    camp.members.clear();
    stepAiNaval(ctx, civ, state, enemy, drive);
    return;
  }
  // A land route opened up while the fleet was still gathering: march instead.
  if (state.naval) stepAiNaval(ctx, civ, state, null, NO_NAVAL_DRIVE);

  // Field army: keep current members, top up by id; the rest is the home guard.
  const share = cfg.fieldShare[civ.doctrine] ?? 0.6;
  const size = Math.min(Math.round(land.length * share), land.length - cfg.minHomeGuard);
  if (size < cfg.minFieldArmy) {
    for (const u of land) if (u.orderType !== undefined) clearUnitOrder(u);
    camp.members.clear();
    return;
  }
  const byId = new Map(land.map((u) => [u.id, u]));
  const members: UnitAgent[] = [];
  for (const id of camp.members) {
    const u = byId.get(id);
    if (u && members.length < size) members.push(u);
  }
  if (members.length < size) {
    const chosen = new Set(members.map((u) => u.id));
    for (const u of land) {
      if (members.length >= size) break;
      if (!chosen.has(u.id)) members.push(u);
    }
  }
  camp.members = new Set(members.map((u) => u.id));
  for (const u of land) {
    if (!camp.members.has(u.id) && u.orderType !== undefined) clearUnitOrder(u);
  }
  driveFieldArmy(ctx, civ, enemy, state, camp, members, field, city);
}

/** Drive callback for naval steps that cannot reach the ashore phase (no enemy to march on). */
const NO_NAVAL_DRIVE = (): void => {};

/**
 * Orders for a field army on a land route toward `city`: march along waypoints, wait for stragglers, stop to fight
 * nearby enemies and assault the town hall (or a wall in the way) once close. Shared by the land campaign and by sea
 * invasions once ashore. Also warns the player once per war when the army is `gatesWarningDist` out.
 */
function driveFieldArmy(
  ctx: WorldContext,
  civ: Civilization,
  enemy: Civilization,
  state: AiRivalryState,
  camp: CampaignState,
  members: UnitAgent[],
  field: RouteField,
  city: Coord
): void {
  const cfg = AI_RIVALRY_CFG;
  const targetTile = ctx.tiles[city.y]?.[city.x];
  if (!targetTile) return;

  // Enemy combat units, for the "stop and fight" check.
  const foes: UnitAgent[] = [];
  for (const o of ctx.units) {
    if (o.hp <= 0 || o.civId === null || !isCombatUnitRole(o.role)) continue;
    if (o.role === 'warship' || o.civId === civ.id || civ.relations[o.civId] !== 'war') continue;
    foes.push(o);
  }

  const dists = members.map((u) => routeDistanceAt(field, u.x, u.y));
  const valid = dists.filter((d) => d >= 0).sort((a, b) => a - b);
  const median = valid.length > 0 ? valid[Math.floor(valid.length / 2)] : -1;

  const hallX = city.x + 0.5;
  const hallY = city.y + 0.5;
  const hallHostile =
    targetTile.structure === 'town_hall' && targetTile.ownerCivId === enemy.id && targetTile.buildProgress >= 100;

  for (let i = 0; i < members.length; i++) {
    const u = members[i];
    const d = dists[i];
    if (d < 0) {
      // Off the route (another landmass or afloat): leave it to its own behaviour.
      if (u.orderType !== undefined) clearUnitOrder(u);
      continue;
    }
    let nearFoe = false;
    for (const f of foes) {
      if (Math.abs(f.x - u.x) <= cfg.engageRadius && Math.abs(f.y - u.y) <= cfg.engageRadius) {
        if (Math.hypot(f.x - u.x, f.y - u.y) <= cfg.engageRadius) {
          nearFoe = true;
          break;
        }
      }
    }
    if (d <= cfg.approachDist && hallHostile) {
      // Assault the town hall; units stuck at an intact enemy wall batter it down first.
      const straight = Math.hypot(hallX - u.x, hallY - u.y);
      const prog = camp.progress.get(u.id) ?? { best: straight, bestRoute: d, stuck: 0 };
      if (straight < prog.best - 0.5 || d < prog.bestRoute) {
        prog.best = Math.min(prog.best, straight);
        prog.bestRoute = Math.min(prog.bestRoute, d);
        prog.stuck = 0;
      } else {
        prog.stuck++;
      }
      camp.progress.set(u.id, prog);
      const wall = prog.stuck >= 3 ? findHostileWallNear(ctx, civ, u.x, u.y) : null;
      u.orderType = 'attack_tile';
      u.orderX = wall ? wall.x + 0.5 : hallX;
      u.orderY = wall ? wall.y + 0.5 : hallY;
      u.orderTargetId = undefined;
      continue;
    }
    if (nearFoe) {
      holdInPlace(u); // their own sight range picks the fight
      continue;
    }
    if (median >= 0 && d < median - cfg.cohesionGap) {
      holdInPlace(u); // wait for the column to catch up
      continue;
    }
    const straight = Math.hypot(hallX - u.x, hallY - u.y);
    const prog = camp.progress.get(u.id) ?? { best: straight, bestRoute: d, stuck: 0 };
    if (d < prog.bestRoute || straight < prog.best - 0.5) {
      prog.best = Math.min(prog.best, straight);
      prog.bestRoute = Math.min(prog.bestRoute, d);
      prog.stuck = 0;
    } else {
      prog.stuck++;
    }
    camp.progress.set(u.id, prog);
    if (prog.stuck >= 2) {
      const outerWall = findHostileWallNear(ctx, civ, u.x, u.y);
      if (outerWall) {
        u.orderType = 'attack_tile';
        u.orderX = outerWall.x + 0.5;
        u.orderY = outerWall.y + 0.5;
        u.orderTargetId = undefined;
        continue;
      }
    }
    const wp = pickRouteWaypoint(field, u.x, u.y, cfg.waypointLookahead);
    if (!wp) {
      holdInPlace(u);
      continue;
    }
    u.orderType = 'move';
    u.orderX = wp.x + 0.5;
    u.orderY = wp.y + 0.5;
    u.orderTargetId = undefined;
  }

  const rec = state.wars[enemy.id];
  if (
    enemy.id === ctx.chosenCivId &&
    rec &&
    median >= 0 &&
    median <= cfg.gatesWarningDist &&
    camp.warnedForWarStart !== rec.startTick
  ) {
    camp.warnedForWarStart = rec.startTick;
    ctx.addChronicle(`${civ.name}'s army is closing on your city at (${city.x}, ${city.y})!`, 'urgent', {
      x: city.x,
      y: city.y,
    });
  }
}

// ============================================================================
// Entry point
// ============================================================================

/**
 * Rivalry, war and campaign step for one civ; call once per civ per world tick. No-op for the player's civ and for
 * dead civs. Tension and war bookkeeping run every `evalInterval` ticks; field army orders every tick.
 */
export function stepAiRivalryForCiv(ctx: WorldContext, civ: Civilization): void {
  // A fallen civ (or one the player has taken over) leaves no fleet adrift: everyone aboard is put ashore. Fallen
  // civs are no longer stepped by civAi, so any living civ's step sweeps them.
  for (const other of ctx.civs) {
    if ((!other.isAlive || !isAiCiv(ctx, other)) && other.aiRivalry?.naval) {
      abandonSeaInvasion(ctx, other, other.aiRivalry);
    }
  }
  if (!civ.isAlive || !isAiCiv(ctx, civ)) return;
  const state = ensureAiRivalryState(civ);
  syncWarRecords(ctx, civ, state);
  if (ctx.totalTicks % AI_RIVALRY_CFG.evalInterval === 0) {
    const factors = evaluateTension(ctx, civ);
    evaluateWars(ctx, civ, state);
    considerDeclaration(ctx, civ, state, factors);
  }
  stepCampaign(ctx, civ, state);
}
