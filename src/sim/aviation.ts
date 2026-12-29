/**
 * Modular airports (docs/features/aviation.md).
 *
 * An airport is an `airfield` (4×2 runway, taxiway, windsock and apron) plus pieces placed touching it or one tile
 * away: `control_tower`, `air_terminal` (2×1), `hangar` and `jet_bridge`. Pieces chain, so a jet bridge may touch a
 * terminal that touches the airfield. This mirrors the theme park cluster rule (themeParkSynergy.ts): separate
 * buildings that the sim recognises as one complex by box distance.
 *
 * Tier (0 none, 1 airfield, 2 regional, 3 international) depends on which pieces exist, are finished and powered,
 * and on the complex touching a road:
 *   1  an operating airfield (finished, powered, road next to the airfield or one of its pieces)
 *   2  + a control tower and at least one terminal
 *   3  + a second terminal, a hangar and a jet bridge
 * The classic one-piece airports keep working and count too: `regional_airport` is tier 2 and
 * `international_airport` tier 3 while finished and powered.
 *
 * Effects (all small, all capped):
 *   - tourism: a modular complex adds arrival weight to the airport gateway (tourism.ts); classic airports already add
 *     their own weight there, so they are not counted twice.
 *   - high-tech demand: `airportTechDemandMult(tier)` scales the office tower / business park / data center weights
 *     of downtown commercial growth (civAi.ts). Diminishing per tier, never above 1 + AIRPORT_TECH_DEMAND.cap.
 *   - noise: homes within AIRPORT_NOISE.radius tiles of a runway lower the "Clean air & quiet" need (happiness.ts) by
 *     at most AIRPORT_NOISE.maxPenalty points.
 *
 * Everything here is a pure function of the tiles, except `refreshCivAviation`, which stores the derived summary on
 * the civ once per city-systems pass so other systems can read `airportTier(civ)` without scanning the map.
 */
import type { CivAviationSummary, Civilization, StructureType, Tile } from '../types.ts';
import { getMultiTileSize, getStructureZoneCategory, isMultiTilePrimary } from './constants.ts';
import { hasRefinedFuelSupply } from './businessEcosystem.ts';

export type AirportTier = 0 | 1 | 2 | 3;

export const AVIATION_PIECES = ['airfield', 'control_tower', 'air_terminal', 'hangar', 'jet_bridge'] as const;
export type AviationPieceType = (typeof AVIATION_PIECES)[number];

const PIECE_SET: ReadonlySet<StructureType> = new Set<StructureType>(AVIATION_PIECES);

export function isAviationPiece(st: StructureType): st is AviationPieceType {
  return PIECE_SET.has(st);
}

/** Any structure the airport tier reads: the modular pieces and the two classic airports. */
export function isAirportStructure(st: StructureType): boolean {
  return PIECE_SET.has(st) || st === 'regional_airport' || st === 'international_airport';
}

/**
 * [review-fix] True when building `st` on a tile that holds `existing` would silently demolish another airport piece
 * (a Hangar clicked on an Airfield used to delete all eight runway tiles for the Hangar's 12 gold). Re-placing the same
 * piece type keeps the old replace behaviour; every other building type keeps the generic replace rule.
 */
export function airportPieceOverlap(st: StructureType, existing: StructureType): boolean {
  return st !== existing && isAirportStructure(st) && isAirportStructure(existing);
}

/** Message the placement preview shows when `airportPieceOverlap` blocks a site. */
export const AIRPORT_OVERLAP_REASON = 'Overlaps another airport piece';

/** Max box gap between linked pieces: 1 = touching (incl. diagonally), 2 = one tile between (e.g. a road). */
export const AIRPORT_LINK_GAP = 2;

export const AIRPORT_TIER_LABELS: Record<AirportTier, string> = {
  0: 'No airport',
  1: 'Airfield',
  2: 'Regional airport',
  3: 'International airport',
};

/** Tourism arrival weight a modular complex adds at each tier (same scale as the classic airports: 58 / 135). */
export const AIRPORT_TOURISM_WEIGHT: Record<AirportTier, number> = { 0: 0, 1: 18, 2: 58, 3: 135 };

/**
 * [review-fix] Diminishing returns across modular airports: the best complex counts in full, the next ones less, so a
 * second airport helps and a fifth is not worth building. A single airport keeps exactly its AIRPORT_TOURISM_WEIGHT.
 */
export const AIRPORT_STACK_FACTORS: readonly number[] = [1, 0.6, 0.35, 0.2];
/** Factor for the fifth and every later modular airport. */
export const AIRPORT_STACK_TAIL = 0.1;

/** Factor for the n-th best (0-based) operating modular airport. */
export function airportStackFactor(n: number): number {
  return n < AIRPORT_STACK_FACTORS.length ? AIRPORT_STACK_FACTORS[n] : AIRPORT_STACK_TAIL;
}

/**
 * High-tech demand bonus: `cap * (1 - 0.5^tier)` gives +12.5%, +18.75%, +21.9% (each tier adds half of the last
 * step), so it diminishes and can never reach the cap however many airports a civ builds (tier is the best complex).
 */
export const AIRPORT_TECH_DEMAND = { cap: 0.25 } as const;

/** Runway noise: radius (tiles, Chebyshev, from the runway footprint), points per share of homes, and the cap. */
/** (`homesForTwoThirds` is the e-folding count: at that many noisy homes the absolute penalty is 63 % of maxPenalty.) */
export const AIRPORT_NOISE = { radius: 3, pointsPerShare: 30, maxPenalty: 6, homesForTwoThirds: 40 } as const;

export interface AirportComplex {
  kind: 'modular' | 'regional_airport' | 'international_airport';
  civId: number;
  /** Primary tile of the airfield (or classic airport). */
  anchorX: number;
  anchorY: number;
  /** Runway footprint (inclusive tile box). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  tier: AirportTier;
  /** The airfield itself is finished, powered and not burning or wrecked. */
  airfieldOk: boolean;
  powered: boolean;
  roadConnected: boolean;
  towers: number;
  terminals: number;
  hangars: number;
  jetBridges: number;
  /** Pieces counted for this complex (operating only), as primary tiles. */
  pieces: Tile[];
  /** Every piece linked to the complex, operating or not (primary tiles; includes the airfield). */
  linked: Tile[];
}

interface Lot {
  t: Tile;
  st: StructureType;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** True for a finished, powered piece that is not burning, wrecked or sick. */
export function isAirportPieceOperating(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.buildProgress < 80) return false;
  if (t.powered !== true || t.missingUtility === 'power') return false;
  if (t.maxHp > 0 && t.hp < t.maxHp * 0.45) return false;
  if ((t.onFire ?? 0) > 0) return false;
  if ((t.plagueTimer ?? 0) > 0) return false;
  return true;
}

const ROAD_LIKE: ReadonlySet<StructureType> = new Set<StructureType>([
  'road',
  'bridge',
  'drawbridge',
  'roundabout',
  'toll_booth',
  'highway_ramp',
  'highway_interchange',
]);

function lotTouchesRoad(tiles: Tile[][], l: Lot): boolean {
  for (let y = l.y0; y <= l.y1; y++) {
    for (let x = l.x0; x <= l.x1; x++) {
      if (tiles[y]?.[x]?.roadConnected) return true;
    }
  }
  for (let x = l.x0; x <= l.x1; x++) {
    if (isRoadTile(tiles[l.y0 - 1]?.[x]) || isRoadTile(tiles[l.y1 + 1]?.[x])) return true;
  }
  for (let y = l.y0; y <= l.y1; y++) {
    if (isRoadTile(tiles[y]?.[l.x0 - 1]) || isRoadTile(tiles[y]?.[l.x1 + 1])) return true;
  }
  return false;
}

function isRoadTile(t: Tile | undefined): boolean {
  return !!t && ROAD_LIKE.has(t.structure) && t.buildProgress >= 100;
}

function boxGap(a: Lot, b: Lot): number {
  const gx = Math.max(0, Math.max(a.x0 - b.x1, b.x0 - a.x1));
  const gy = Math.max(0, Math.max(a.y0 - b.y1, b.y0 - a.y1));
  return Math.max(gx, gy);
}

function toLot(t: Tile): Lot {
  const ox = t.multiTileOrigin ? t.multiTileOrigin.x : t.x;
  const oy = t.multiTileOrigin ? t.multiTileOrigin.y : t.y;
  const sz = getMultiTileSize(t);
  return { t, st: t.structure, x0: ox, y0: oy, x1: ox + sz.w - 1, y1: oy + sz.h - 1 };
}

/** Pure tier rule for a modular complex from its piece counts. */
export function modularAirportTier(c: {
  airfieldOk: boolean;
  powered: boolean;
  roadConnected: boolean;
  towers: number;
  terminals: number;
  hangars: number;
  jetBridges: number;
}): AirportTier {
  if (!c.airfieldOk || !c.powered || !c.roadConnected) return 0;
  if (c.towers >= 1 && c.terminals >= 2 && c.hangars >= 1 && c.jetBridges >= 1) return 3;
  if (c.towers >= 1 && c.terminals >= 1) return 2;
  return 1;
}

/**
 * Every airport complex of `civId`. With `candidates` (e.g. the civ's owned tiles) only those tiles are read as
 * pieces, so a city-systems pass does not rescan the map; without it the whole map is scanned (tests, tools).
 * Deterministic: airfields are processed in row-major order and each piece joins the first airfield that reaches it.
 */
export function collectAirportComplexes(
  tiles: Tile[][],
  civId: number,
  candidates?: readonly Tile[]
): AirportComplex[] {
  const lots: Lot[] = [];
  const consider = (t: Tile | undefined): void => {
    if (!t || t.ownerCivId !== civId || !isAirportStructure(t.structure) || !isMultiTilePrimary(t)) return;
    lots.push(toLot(t));
  };
  if (candidates) {
    for (let i = 0; i < candidates.length; i++) consider(candidates[i]);
  } else {
    for (let y = 0; y < tiles.length; y++) {
      const row = tiles[y];
      for (let x = 0; x < row.length; x++) consider(row[x]);
    }
  }
  lots.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  const out: AirportComplex[] = [];
  const claimed = new Set<Lot>();
  for (const l of lots) {
    if (l.st !== 'regional_airport' && l.st !== 'international_airport') continue;
    const ok = isAirportPieceOperating(l.t);
    const tier: AirportTier = ok ? (l.st === 'international_airport' ? 3 : 2) : 0;
    out.push({
      kind: l.st,
      civId,
      anchorX: l.x0,
      anchorY: l.y0,
      x0: l.x0,
      y0: l.y0,
      x1: l.x1,
      y1: l.y1,
      tier,
      airfieldOk: ok,
      powered: l.t.powered === true,
      roadConnected: true,
      towers: 0,
      terminals: 0,
      hangars: 0,
      jetBridges: 0,
      pieces: ok ? [l.t] : [],
      linked: [l.t],
    });
  }

  for (const field of lots) {
    if (field.st !== 'airfield') continue;
    const members: Lot[] = [field];
    claimed.add(field);
    for (let head = 0; head < members.length; head++) {
      const cur = members[head];
      for (const other of lots) {
        if (claimed.has(other) || !isAviationPiece(other.st) || other.st === 'airfield') continue;
        if (boxGap(cur, other) <= AIRPORT_LINK_GAP) {
          claimed.add(other);
          members.push(other);
        }
      }
    }
    const airfieldOk = isAirportPieceOperating(field.t);
    let roadConnected = false;
    let towers = 0;
    let terminals = 0;
    let hangars = 0;
    let jetBridges = 0;
    const pieces: Tile[] = airfieldOk ? [field.t] : [];
    for (const m of members) {
      if (!roadConnected && lotTouchesRoad(tiles, m)) roadConnected = true;
      if (m === field || !isAirportPieceOperating(m.t)) continue;
      pieces.push(m.t);
      if (m.st === 'control_tower') towers++;
      else if (m.st === 'air_terminal') terminals++;
      else if (m.st === 'hangar') hangars++;
      else if (m.st === 'jet_bridge') jetBridges++;
    }
    const c = {
      airfieldOk,
      powered: field.t.powered === true,
      roadConnected,
      towers,
      terminals,
      hangars,
      jetBridges,
    };
    out.push({
      kind: 'modular',
      civId,
      anchorX: field.x0,
      anchorY: field.y0,
      x0: field.x0,
      y0: field.y0,
      x1: field.x1,
      y1: field.y1,
      tier: modularAirportTier(c),
      ...c,
      pieces,
      linked: members.map((m) => m.t),
    });
  }
  return out;
}

/** Best tier among complexes (0 when none operate). */
export function bestAirportTier(complexes: readonly AirportComplex[]): AirportTier {
  let best: AirportTier = 0;
  for (const c of complexes) if (c.tier > best) best = c.tier;
  return best;
}

/** Pure scan: the best airport tier `civId` runs on `tiles` (whole map, or only `candidates`). */
export function computeAirportTier(tiles: Tile[][], civId: number, candidates?: readonly Tile[]): AirportTier {
  return bestAirportTier(collectAirportComplexes(tiles, civId, candidates));
}

/**
 * The airport tier other systems read: 0 none, 1 airfield, 2 regional, 3 international. Pure function of the civ
 * record (the summary `refreshCivAviation` stored this pass); safe on undefined and on old saves.
 */
export function airportTier(civ: Pick<Civilization, 'aviation'> | undefined | null): AirportTier {
  const t = civ?.aviation?.tier;
  return t === 1 || t === 2 || t === 3 ? t : 0;
}

/** Multiplier on high-tech growth weights for a tier: 1, 1.125, 1.1875, 1.21875; capped at 1 + cap. */
export function airportTechDemandMult(tier: number): number {
  const t = Number.isFinite(tier) ? Math.max(0, Math.min(3, Math.floor(tier))) : 0;
  const bonus = AIRPORT_TECH_DEMAND.cap * (1 - Math.pow(0.5, t));
  return 1 + Math.min(AIRPORT_TECH_DEMAND.cap, bonus);
}

/** Tourism arrival weight from modular complexes only (classic airports are counted by tourism.ts itself). */
export function aviationArrivalWeight(civ: Pick<Civilization, 'aviation'> | undefined | null): number {
  const w = civ?.aviation?.modularArrivalWeight ?? 0;
  return Number.isFinite(w) && w > 0 ? w : 0;
}

// [review-fix] Part of modularArrivalWeight that comes from international (tier 3) complexes. Kept beside the summary
// (keyed by it) so the saved shape does not change; it is rebuilt with the summary every systems pass.
const MODULAR_INTL_WEIGHT = new WeakMap<object, number>();
/** Arrival weight of modular tier-3 complexes (after diminishing returns); tourism.ts rates it as international. */
export function aviationIntlArrivalWeight(civ: Pick<Civilization, 'aviation'> | undefined | null): number {
  const a = civ?.aviation;
  if (!a) return 0;
  const w = MODULAR_INTL_WEIGHT.get(a) ?? 0;
  return Math.min(Number.isFinite(w) ? w : 0, aviationArrivalWeight(civ));
}

/** Operating modular complexes (added to the tourism report's active airport count). */
export function aviationModularAirportCount(civ: Pick<Civilization, 'aviation'> | undefined | null): number {
  const n = civ?.aviation?.modularAirports ?? 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Points off the "Clean air & quiet" need for homes near runways: share * 30, at most 6. */
export function aviationNoisePenalty(civ: Pick<Civilization, 'aviation'> | undefined | null): number {
  const a = civ?.aviation;
  if (!a || a.totalHomes <= 0 || a.noisyHomes <= 0) return 0;
  const share = Math.min(1, a.noisyHomes / Math.max(1, a.totalHomes));
  const byShare = share * AIRPORT_NOISE.pointsPerShare;
  // [review-fix] The share-only penalty vanished in a big city (20 noisy homes of 1000 cost 0.6 points). Noisy homes
  // now also count in absolute terms, saturating at maxPenalty: max * (1 - exp(-homes / homesForTwoThirds)).
  const byCount = AIRPORT_NOISE.maxPenalty * (1 - Math.exp(-a.noisyHomes / AIRPORT_NOISE.homesForTwoThirds));
  return Math.min(AIRPORT_NOISE.maxPenalty, Math.max(byShare, byCount));
}

function isHome(t: Tile): boolean {
  const cat = getStructureZoneCategory(t.structure);
  return t.buildProgress >= 100 && (cat === 'residential' || cat === 'mixed');
}

/** Homes (primary tiles) of `civId` within the noise radius of any operating runway; each home counted once. */
export function countNoisyHomes(tiles: Tile[][], civId: number, complexes: readonly AirportComplex[]): number {
  const R = AIRPORT_NOISE.radius;
  const seen = new Set<number>();
  for (const c of complexes) {
    if (c.tier <= 0) continue;
    for (let y = c.y0 - R; y <= c.y1 + R; y++) {
      const row = tiles[y];
      if (!row) continue;
      for (let x = c.x0 - R; x <= c.x1 + R; x++) {
        const t = row[x];
        if (!t || t.ownerCivId !== civId || !isHome(t) || !isMultiTilePrimary(t)) continue;
        seen.add(y * 4096 + x);
      }
    }
  }
  return seen.size;
}

/**
 * Rebuild `civ.aviation` from the civ's owned tiles (called once per civ per city-systems pass, from tourism.ts).
 * Cost: one pass over the owned tiles plus a (runway + 2*radius)^2 box per airport.
 */
export function refreshCivAviation(tiles: Tile[][], civ: Civilization, ownedTiles: readonly Tile[]): CivAviationSummary {
  const complexes = collectAirportComplexes(tiles, civ.id, ownedTiles);
  let operatingAirports = 0;
  let modularAirports = 0;
  let modularArrivalWeight = 0;
  let modularIntl = 0;
  const modularTiers: AirportTier[] = [];
  for (const c of complexes) {
    if (c.tier <= 0) continue;
    operatingAirports++;
    if (c.kind === 'modular') {
      modularAirports++;
      modularTiers.push(c.tier);
    }
  }
  // [review-fix] best complex first, each further one counts less (AIRPORT_STACK_FACTORS)
  modularTiers.sort((a, b) => AIRPORT_TOURISM_WEIGHT[b] - AIRPORT_TOURISM_WEIGHT[a]);
  for (let i = 0; i < modularTiers.length; i++) {
    const w = AIRPORT_TOURISM_WEIGHT[modularTiers[i]] * airportStackFactor(i);
    modularArrivalWeight += w;
    if (modularTiers[i] === 3) modularIntl += w;
  }
  let totalHomes = 0;
  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.ownerCivId === civ.id && isHome(t) && isMultiTilePrimary(t)) totalHomes++;
  }
  const summary: CivAviationSummary = {
    tier: bestAirportTier(complexes),
    operatingAirports,
    modularAirports,
    modularArrivalWeight,
    noisyHomes: operatingAirports > 0 ? countNoisyHomes(tiles, civ.id, complexes) : 0,
    totalHomes,
    fuelBoosted: hasRefinedFuelSupply(civ),
  };
  civ.aviation = summary;
  MODULAR_INTL_WEIGHT.set(summary, modularIntl); // [review-fix]
  return summary;
}

/** What a modular complex still needs for the next tier, in plain words (inspector). Empty at tier 3. */
export function nextTierAdvice(c: AirportComplex): string {
  if (c.kind !== 'modular') return '';
  if (!c.airfieldOk) {
    const f = c.linked.find((t) => t.structure === 'airfield');
    if (f && !c.powered) return 'Connect the airfield to power.';
    if (f && (f.onFire ?? 0) > 0) return 'The airfield is on fire. Put the fire out.';
    if (f && f.buildProgress >= 80 && f.maxHp > 0 && f.hp < f.maxHp * 0.45) return 'The airfield is badly damaged.';
    if (f && (f.plagueTimer ?? 0) > 0) return 'The airfield is closed by sickness.';
    return 'Finish building the airfield.';
  }
  if (!c.powered) return 'Connect the airfield to power.';
  if (!c.roadConnected) return 'Build a road next to the airfield or one of its buildings.';
  if (c.tier === 1) {
    const need: string[] = [];
    if (c.towers < 1) need.push('a Control Tower');
    if (c.terminals < 1) need.push('a Terminal');
    return `Add ${need.join(' and ')} beside the airfield to make it a regional airport.`;
  }
  if (c.tier === 2) {
    const need: string[] = [];
    if (c.terminals < 2) need.push('a second Terminal');
    if (c.hangars < 1) need.push('a Hangar');
    if (c.jetBridges < 1) need.push('a Jet Bridge (Age III)');
    return `Add ${need.join(', ')} to make it an international airport.`;
  }
  return '';
}

const PIECE_DISPLAY: Record<string, string> = {
  airfield: 'Airfield',
  control_tower: 'Control Tower',
  air_terminal: 'Airport Terminal',
  hangar: 'Aircraft Hangar',
  jet_bridge: 'Jet Bridge',
};

function pluralPiece(name: string, n: number): string {
  return n === 1 ? name : `${n} ${name}s`;
}

/** Why a placed piece is not working (no sentence), mirrors `isAirportPieceOperating`. */
function brokenWhy(t: Tile): { verb: string; verbPlural: string } {
  if ((t.onFire ?? 0) > 0) return { verb: 'is on fire', verbPlural: 'are on fire' };
  if (t.buildProgress < 80) return { verb: 'is still being built', verbPlural: 'are still being built' };
  if (t.maxHp > 0 && t.hp < t.maxHp * 0.45) return { verb: 'is badly damaged', verbPlural: 'are badly damaged' };
  if ((t.plagueTimer ?? 0) > 0) return { verb: 'is closed by sickness', verbPlural: 'are closed by sickness' };
  return { verb: 'has no power: connect it to power', verbPlural: 'have no power: connect them to power' };
}

/**
 * What is wrong with a modular airport, in plain words. `broken`: pieces that are built but not working, identical
 * reasons grouped ("2 Airport Terminals have no power: ..."). `advice`: what to add for the next tier; a piece that
 * is built but not working is never asked for again. Both are empty for classic airports.
 */
export function airportProblems(c: AirportComplex): { broken: string[]; advice: string } {
  if (c.kind !== 'modular') return { broken: [], advice: '' };
  const groups = new Map<string, { type: string; why: ReturnType<typeof brokenWhy>; n: number }>();
  for (const t of c.linked) {
    if (isAirportPieceOperating(t)) continue;
    const why = brokenWhy(t);
    const key = `${t.structure}|${why.verb}`;
    const g = groups.get(key);
    if (g) g.n++;
    else groups.set(key, { type: t.structure, why, n: 1 });
  }
  const broken = [...groups.values()].map((g) => {
    const name = PIECE_DISPLAY[g.type] ?? 'Airport building';
    return g.n === 1 ? `The ${name} ${g.why.verb}.` : `${pluralPiece(name, g.n)} ${g.why.verbPlural}.`;
  });
  if (!c.airfieldOk) return { broken, advice: '' };
  const built = (st: string): number => c.linked.filter((t) => t.structure === st).length;
  const all = {
    ...c,
    towers: built('control_tower'),
    terminals: built('air_terminal'),
    hangars: built('hangar'),
    jetBridges: built('jet_bridge'),
  };
  const nothingToAdd =
    c.roadConnected &&
    all.towers >= 1 &&
    (c.tier === 1 ? all.terminals >= 1 : all.terminals >= 2 && all.hangars >= 1 && all.jetBridges >= 1);
  return { broken, advice: nothingToAdd ? '' : nextTierAdvice(all) };
}

/** The complex (any civ) a tile belongs to, for the inspector. Scans a small box around the tile only. */
export function findComplexForTile(tiles: Tile[][], t: Tile): AirportComplex | null {
  if (t.ownerCivId === null || !isAirportStructure(t.structure)) return null;
  const R = 12;
  const near: Tile[] = [];
  for (let y = t.y - R; y <= t.y + R; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = t.x - R; x <= t.x + R; x++) {
      const c = row[x];
      if (c && isAirportStructure(c.structure)) near.push(c);
    }
  }
  const complexes = collectAirportComplexes(tiles, t.ownerCivId, near);
  const ox = t.multiTileOrigin ? t.multiTileOrigin.x : t.x;
  const oy = t.multiTileOrigin ? t.multiTileOrigin.y : t.y;
  for (const c of complexes) {
    if (c.anchorX === ox && c.anchorY === oy) return c;
    for (const p of c.linked) {
      const px = p.multiTileOrigin ? p.multiTileOrigin.x : p.x;
      const py = p.multiTileOrigin ? p.multiTileOrigin.y : p.y;
      if (px === ox && py === oy) return c;
    }
  }
  return null;
}
