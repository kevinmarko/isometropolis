/**
 * Elevated-highway construction shared by the player's El-Hwy / On-Ramp decrees and the AI.
 *
 * An El-Hwy is two parallel one-way decks: the "spine" tile carries `roadDir = dir` and its partner (one tile to
 * the side) carries the opposite direction. Each deck tile stores `partnerOffset` pointing at the other lane, which
 * is how the renderer pairs them into one dual carriageway (`render3d/roads/elevated.ts`).
 *
 * Ground traffic joins a deck through a `highway_ramp`: a ground structure that also carries an `isRamp` deck, so the
 * traffic solver lets cars cross the ground/deck boundary there without the 6.0 deck penalty
 * (`trafficSolver.ts`). Ramps carry no one-way direction, so both lanes need their own ramp at each end:
 * the outbound lane enters from one, the inbound lane leaves through the other.
 *
 * The AI planner (`aiBuildElevatedHighway`) lays a straight "bypass" over roads and open land near its busiest
 * streets, with four ramps (two per end). It never routes a deck over a building.
 */
import { STRUCTURE_DEFS, getEffectiveRoadStyle } from './constants.ts';
import type { CardinalDir8, Civilization, Coord, EraId, Tile, WorldContext } from '../types.ts';
import { MAP_SIZE } from '../types.ts';

export const DIR8_VEC: Record<CardinalDir8, readonly [number, number]> = {
  0: [0, -1],
  1: [1, -1],
  2: [1, 0],
  3: [1, 1],
  4: [0, 1],
  5: [-1, 1],
  6: [-1, 0],
  7: [-1, -1],
};

/** The partner lane sits one tile south of an east/west spine and one tile east of a north/south spine. */
export function partnerOffsetFor(dir: CardinalDir8): Coord {
  const horiz = dir === 2 || dir === 6 || dir === 1 || dir === 5;
  return horiz ? { x: 0, y: 1 } : { x: 1, y: 0 };
}

/**
 * Stamp one El-Hwy cross-section: the spine deck at (x, y) heading `dir`, and its opposite-direction partner.
 * Returns how many deck tiles were written (0..2). Lava is skipped; forest under an empty tile is cleared.
 */
export function stampElevatedHighwayPair(
  tiles: Tile[][],
  x: number,
  y: number,
  dir: CardinalDir8,
  civId: number,
  markDirty?: (x: number, y: number) => void
): number {
  const pOff = partnerOffsetFor(dir);
  const oppDir = ((dir + 4) % 8) as CardinalDir8;
  let applied = 0;
  const lanes: Array<[number, number, CardinalDir8, Coord]> = [
    [x, y, dir, pOff],
    // `0 - 0` is +0 (a bare `-0` would be stored as negative zero)
    [x + pOff.x, y + pOff.y, oppDir, { x: 0 - pOff.x, y: 0 - pOff.y }],
  ];
  for (const [lx, ly, ldir, lpOff] of lanes) {
    const t = tiles[ly]?.[lx];
    if (!t || t.terrain === 'lava') continue;
    if (t.terrain === 'forest' && t.structure === 'none') t.terrain = 'grass';
    t.ownerCivId = civId;
    t.elevatedDeck = { kind: 'highway', roadDir: ldir, partnerOffset: lpOff };
    markDirty?.(t.x, t.y);
    applied++;
  }
  return applied;
}

/** Turn a tile into a finished on/off ramp whose high end points at `connectDir` (towards the deck). */
export function stampHighwayRamp(
  t: Tile,
  connectDir: CardinalDir8,
  civId: number,
  era: EraId,
  markDirty?: (x: number, y: number) => void
): void {
  if (t.terrain === 'forest') t.terrain = 'grass';
  const def = STRUCTURE_DEFS.highway_ramp;
  t.ownerCivId = civId;
  t.structure = 'highway_ramp';
  t.structureEra = era;
  t.level = 1;
  t.maxHp = Math.round(def.maxHp * (1 + (era - 1) * 0.35));
  t.hp = t.maxHp;
  t.buildProgress = 100;
  t.zone = 'none';
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: connectDir };
  markDirty?.(t.x, t.y);
}

/* ------------------------------------------------------------------------------------------ */
/* AI planner                                                                                   */
/* ------------------------------------------------------------------------------------------ */

export const AI_HIGHWAY_CFG = {
  /** Shortest and longest bypass the AI will lay, in deck cross-sections. */
  minLen: 6,
  maxLen: 14,
  /** How far from a city centre the bypass may start. */
  searchRadius: 16,
  /** Each end must lie within this many tiles of a street; the AI lays the link road. */
  linkDist: 6,
  /** A road tile counts as congested at this trafficLoad (0..100). */
  congestedLoad: 55,
  /** Congested road tiles needed before an Age III civ bothers (Age IV+ always builds one). */
  congestedTiles: 3,
  minEra: 3,
  minPopulation: 40,
  /** Run the (relatively costly) search every N AI ticks. */
  everyTicks: 12,
  /**
   * AI civs are stone-poor but gold-rich, so a bypass may import missing wood/stone at this many Gold per unit,
   * keeping `goldReserve` untouched.
   */
  importGoldPerUnit: 5,
  goldReserve: 200,
};

/** Gold needed to import the wood/stone a civ lacks for `cost` (Infinity if gold itself falls short). */
export function importGoldNeeded(civ: Civilization, cost: { wood: number; stone: number; gold: number }): number {
  const missing = Math.max(0, cost.wood - civ.wood) + Math.max(0, cost.stone - civ.stone);
  const goldNeed = cost.gold + missing * AI_HIGHWAY_CFG.importGoldPerUnit;
  // Paying in kind needs only the listed gold; importing must leave the reserve intact
  if (missing === 0) return civ.gold >= cost.gold ? goldNeed : Infinity;
  return civ.gold - goldNeed >= AI_HIGHWAY_CFG.goldReserve ? goldNeed : Infinity;
}

/** Pay `cost`, importing any wood/stone shortfall with Gold. Returns false (and spends nothing) if it can't. */
export function payWithImports(civ: Civilization, cost: { wood: number; stone: number; gold: number }): boolean {
  const goldNeed = importGoldNeeded(civ, cost);
  if (!Number.isFinite(goldNeed)) return false;
  civ.wood = Math.max(0, civ.wood - cost.wood);
  civ.stone = Math.max(0, civ.stone - cost.stone);
  civ.gold -= goldNeed;
  return true;
}

/** Cost of an AI bypass: El-Hwy per cross-section (as the player's tool) plus four ramps. */
export function aiHighwayCost(len: number): { wood: number; stone: number; gold: number } {
  const r = STRUCTURE_DEFS.highway_ramp;
  return {
    wood: len * 4 + r.woodCost * 4,
    stone: len * 10 + r.stoneCost * 4,
    gold: len * 10 + r.goldCost * 4,
  };
}

function ownedOrFree(t: Tile, civId: number): boolean {
  return t.ownerCivId === null || t.ownerCivId === civId;
}

function isGroundRoad(t: Tile | undefined): boolean {
  return !!t && !t.elevatedDeck && (t.structure === 'road' || t.structure === 'roundabout' || t.structure === 'pedestrian_street');
}

/** Can a deck pass over this tile? Open land, streets, rail, canals and shallow water only; never buildings. */
export function canCarryDeck(t: Tile | undefined, civId: number): boolean {
  if (!t || t.terrain === 'lava' || t.elevatedDeck || t.tunnelTube || t.isTunnel) return false;
  if (!ownedOrFree(t, civId) || t.elevation >= 3 || t.multiTileOrigin) return false;
  if (t.elevation === 0) return t.terrain === 'water' && t.structure === 'none';
  if (t.structure === 'none') return t.zone === 'none';
  return t.structure === 'road' || t.structure === 'rail_track' || t.structure === 'canal';
}

/** Can an on-ramp go here? Dry, buildable, empty or an existing street (the ramp replaces it and stays driveable). */
function canHoldRamp(t: Tile | undefined, civId: number): boolean {
  if (!t || t.terrain === 'lava' || t.elevatedDeck || t.tunnelTube || t.isTunnel) return false;
  if (!ownedOrFree(t, civId) || t.elevation <= 0 || t.elevation >= 3 || t.multiTileOrigin) return false;
  if (t.structure === 'none') return t.zone === 'none';
  return t.structure === 'road' && !t.hasSubwayStation;
}

export interface HighwayBypassPlan {
  /** First spine cross-section. */
  x: number;
  y: number;
  /** Spine direction (2 = east or 4 = south); the partner lane runs the other way. */
  dir: CardinalDir8;
  len: number;
  score: number;
  /** Link-road tiles to lay at the start and end (empty when a ramp already touches a street). */
  links: [Coord[], Coord[]];
}

/**
 * Search the area around the civ's cities for the best straight bypass.
 *
 * Both lanes must be deck-able for the whole length and the four ramp tiles must be free. AI cities are compact
 * cores whose streets end against buildings, so a deck usually cannot run through the middle of town; instead each
 * end only has to lie within `linkDist` tiles of a street, and `aiBuildElevatedHighway` lays the short link road.
 * Score rewards following and running beside existing streets (especially busy ones), running alongside the town,
 * short link roads and length, and penalises water spans and straying from the city.
 */
export function planElevatedBypass(tiles: Tile[][], civ: Civilization, maxAffordableLen = AI_HIGHWAY_CFG.maxLen): HighwayBypassPlan | null {
  const anchors = civ.cities.length > 0 ? civ.cities : civ.capital ? [civ.capital] : [];
  const maxLen = Math.min(AI_HIGHWAY_CFG.maxLen, maxAffordableLen);
  if (anchors.length === 0 || maxLen < AI_HIGHWAY_CFG.minLen) return null;
  const at = (x: number, y: number): Tile | undefined =>
    x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE ? tiles[y][x] : undefined;
  const R = AI_HIGHWAY_CFG.searchRadius;
  const L = AI_HIGHWAY_CFG.linkDist;
  const cands: Array<Omit<HighwayBypassPlan, 'links'>> = [];
  const seen = new Set<number>();

  /** Manhattan distance from either ramp of an end to the nearest street this civ may use (Infinity if > linkDist). */
  const endLinkDist = (ax: number, ay: number, bx: number, by: number): number => {
    let bestD = Infinity;
    for (let dy = -L; dy <= L; dy++) {
      for (let dx = -L; dx <= L; dx++) {
        const t = at(ax + dx, ay + dy);
        if (!isGroundRoad(t) || !ownedOrFree(t!, civ.id)) continue;
        const d = Math.min(Math.abs(dx) + Math.abs(dy), Math.abs(ax + dx - bx) + Math.abs(ay + dy - by));
        if (d < bestD) bestD = d;
      }
    }
    return bestD <= L ? bestD : Infinity;
  };
  const isOwnBuilding = (t: Tile | undefined): boolean =>
    !!t && t.ownerCivId === civ.id && t.structure !== 'none' && !isGroundRoad(t);

  for (const anchor of anchors) {
    for (let sy = anchor.y - R; sy <= anchor.y + R; sy++) {
      for (let sx = anchor.x - R; sx <= anchor.x + R; sx++) {
        for (const dir of [2, 4] as CardinalDir8[]) {
          const key = (sy * MAP_SIZE + sx) * 2 + (dir === 2 ? 0 : 1);
          if (seen.has(key)) continue;
          seen.add(key);
          const [vx, vy] = DIR8_VEC[dir];
          const p = partnerOffsetFor(dir);
          // Start ramps sit just behind the first cross-section
          const a0x = sx - vx, a0y = sy - vy;
          if (!canHoldRamp(at(a0x, a0y), civ.id) || !canHoldRamp(at(a0x + p.x, a0y + p.y), civ.id)) continue;
          const d0 = endLinkDist(a0x, a0y, a0x + p.x, a0y + p.y);
          if (d0 === Infinity) continue;
          let score = 0;
          for (let k = 0; k < maxLen; k++) {
            const cx = sx + vx * k, cy = sy + vy * k;
            const ta = at(cx, cy), tb = at(cx + p.x, cy + p.y);
            if (!canCarryDeck(ta, civ.id) || !canCarryDeck(tb, civ.id)) break;
            for (const t of [ta!, tb!]) {
              if (t.structure === 'road') score += 2 + (t.trafficLoad ?? 0) / 20;
              else if (t.elevation === 0) score -= 1.5;
            }
            // Streets alongside the strip (busy ones most) are what the bypass relieves; town alongside is who it serves
            let townBeside = false;
            for (const side of [-1, -2, 2, 3]) {
              const t = at(cx + p.x * side, cy + p.y * side);
              if (isGroundRoad(t)) score += 0.3 + (t!.trafficLoad ?? 0) / 30;
              else if (isOwnBuilding(t)) townBeside = true;
            }
            if (townBeside) score += 0.5;
            const len = k + 1;
            if (len < AI_HIGHWAY_CFG.minLen) continue;
            // End ramps just past the last cross-section
            const a1x = sx + vx * len, a1y = sy + vy * len;
            if (!canHoldRamp(at(a1x, a1y), civ.id) || !canHoldRamp(at(a1x + p.x, a1y + p.y), civ.id)) continue;
            const d1 = endLinkDist(a1x, a1y, a1x + p.x, a1y + p.y);
            if (d1 === Infinity) continue;
            const mx = sx + (vx * len) / 2, my = sy + (vy * len) / 2;
            const far = Math.max(0, Math.hypot(mx - anchor.x, my - anchor.y) - 10);
            const total = score + len * 0.6 - far * 1.2 - (d0 + d1) * 0.8;
            cands.push({ x: sx, y: sy, dir, len, score: total });
          }
        }
      }
    }
  }

  // Verify the best candidates with an exact link-road search (the Manhattan estimate ignores buildings)
  cands.sort((a, b) => b.score - a.score);
  for (let i = 0; i < Math.min(cands.length, 40); i++) {
    const c = cands[i];
    const strip = stripKeys(c);
    const [vx, vy] = DIR8_VEC[c.dir];
    const p = partnerOffsetFor(c.dir);
    const s0: Coord[] = [{ x: c.x - vx, y: c.y - vy }, { x: c.x - vx + p.x, y: c.y - vy + p.y }];
    const e0: Coord[] = [{ x: c.x + vx * c.len, y: c.y + vy * c.len }, { x: c.x + vx * c.len + p.x, y: c.y + vy * c.len + p.y }];
    const l0 = findLinkPath(tiles, civ.id, s0, strip);
    if (!l0) continue;
    const l1 = findLinkPath(tiles, civ.id, e0, strip);
    if (!l1) continue;
    return { ...c, links: [l0, l1] };
  }
  return null;
}

/** Tile keys (y * MAP_SIZE + x) covered by a bypass's decks and ramps. */
function stripKeys(c: { x: number; y: number; dir: CardinalDir8; len: number }): Set<number> {
  const [vx, vy] = DIR8_VEC[c.dir];
  const p = partnerOffsetFor(c.dir);
  const keys = new Set<number>();
  for (let k = -1; k <= c.len; k++) {
    for (const [ox, oy] of [[0, 0], [p.x, p.y]]) keys.add((c.y + vy * k + oy) * MAP_SIZE + (c.x + vx * k + ox));
  }
  return keys;
}

/** Can a new link road go here? Empty, unzoned, dry, buildable land not under a deck. */
function canLayLinkRoad(t: Tile | undefined, civId: number): boolean {
  return (
    !!t &&
    t.structure === 'none' &&
    t.zone === 'none' &&
    t.elevation > 0 &&
    t.elevation < 3 &&
    t.terrain !== 'lava' &&
    !t.elevatedDeck &&
    !t.tunnelTube &&
    !t.isTunnel &&
    ownedOrFree(t, civId)
  );
}

/**
 * Shortest link road (breadth-first, 4-connected) from a pair of ramps to an existing street, at most `linkDist`
 * new tiles, never across the bypass itself. Returns the tiles to pave (empty if a ramp already touches a street),
 * or null when no street is reachable.
 */
export function findLinkPath(tiles: Tile[][], civId: number, ramps: Coord[], blocked: Set<number>): Coord[] | null {
  const at = (x: number, y: number): Tile | undefined =>
    x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE ? tiles[y][x] : undefined;
  const prev = new Map<number, number>();
  let frontier: number[] = [];
  for (const r of ramps) {
    const k = r.y * MAP_SIZE + r.x;
    prev.set(k, -1);
    frontier.push(k);
  }
  for (let depth = 0; depth <= AI_HIGHWAY_CFG.linkDist && frontier.length > 0; depth++) {
    const next: number[] = [];
    for (const k of frontier) {
      const x = k % MAP_SIZE, y = (k / MAP_SIZE) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        const nk = ny * MAP_SIZE + nx;
        if (prev.has(nk) || blocked.has(nk)) continue;
        const t = at(nx, ny);
        if (!t) continue;
        if (isGroundRoad(t) && ownedOrFree(t, civId)) {
          // Reached the network: walk back to the ramps, collecting the new tiles
          const path: Coord[] = [];
          for (let c = k; prev.get(c) !== -1; c = prev.get(c)!) path.push({ x: c % MAP_SIZE, y: (c / MAP_SIZE) | 0 });
          return path;
        }
        if (depth < AI_HIGHWAY_CFG.linkDist && canLayLinkRoad(t, civId)) {
          prev.set(nk, k);
          next.push(nk);
        }
      }
    }
    frontier = next;
  }
  return null;
}

/** Lay a planned bypass: decks, two ramps at each end (each pointing at its deck), and the planned link roads. */
export function applyElevatedBypass(
  tiles: Tile[][],
  plan: HighwayBypassPlan,
  civId: number,
  era: EraId,
  markDirty?: (x: number, y: number) => void
): void {
  const [vx, vy] = DIR8_VEC[plan.dir];
  const p = partnerOffsetFor(plan.dir);
  for (let k = 0; k < plan.len; k++) {
    stampElevatedHighwayPair(tiles, plan.x + vx * k, plan.y + vy * k, plan.dir, civId, markDirty);
  }
  const back = ((plan.dir + 4) % 8) as CardinalDir8;
  const a0x = plan.x - vx, a0y = plan.y - vy;
  const a1x = plan.x + vx * plan.len, a1y = plan.y + vy * plan.len;
  for (const [rx, ry, cd] of [
    [a0x, a0y, plan.dir],
    [a0x + p.x, a0y + p.y, plan.dir],
    [a1x, a1y, back],
    [a1x + p.x, a1y + p.y, back],
  ] as Array<[number, number, CardinalDir8]>) {
    const t = tiles[ry]?.[rx];
    if (t) stampHighwayRamp(t, cd, civId, era, markDirty);
  }
  for (const link of plan.links) {
    // Match the street the link joins (the last tile of the path sits next to it)
    const last = link[0];
    let style = undefined as ReturnType<typeof getEffectiveRoadStyle> | undefined;
    if (last) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = tiles[last.y + dy]?.[last.x + dx];
        if (isGroundRoad(n)) style = getEffectiveRoadStyle(n!);
      }
    }
    for (const c of link) {
      const t = tiles[c.y]?.[c.x];
      if (!t || !canLayLinkRoad(t, civId)) continue;
      if (t.terrain === 'forest') t.terrain = 'grass';
      t.ownerCivId = civId;
      t.structure = 'road';
      t.roadStyle = style && style !== 'highway' && style !== 'highway_elevated' ? style : 'cobble';
      t.structureEra = era;
      t.level = 1;
      t.maxHp = STRUCTURE_DEFS.road.maxHp;
      t.hp = t.maxHp;
      t.buildProgress = 100;
      markDirty?.(c.x, c.y);
    }
  }
}

/** Number of AI bypasses a civ already has (each has four ramps). */
export function countCivRamps(tiles: Tile[][], civId: number): number {
  let n = 0;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.structure === 'highway_ramp' && t.ownerCivId === civId) n++;
    }
  }
  return n;
}

/** Owned road tiles at or above the congestion threshold. */
export function countCongestedRoads(tiles: Tile[][], civId: number): number {
  let n = 0;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId === civId && t.structure === 'road' && (t.trafficLoad ?? 0) >= AI_HIGHWAY_CFG.congestedLoad) n++;
    }
  }
  return n;
}

/**
 * AI step: an Age III+ city of 40+ with congested streets (or any Age IV+ city) lays one elevated bypass per Age
 * from III (max 1 at Age III, 2 from Age IV). Computer-run civs only: the player's own roads are never touched.
 * Returns true when a bypass was built.
 */
export function aiBuildElevatedHighway(ctx: WorldContext, civ: Civilization): boolean {
  if (civ.id === ctx.chosenCivId || !civ.isAlive) return false;
  if (civ.era < AI_HIGHWAY_CFG.minEra || civ.population < AI_HIGHWAY_CFG.minPopulation) return false;
  const maxBypasses = civ.era >= 4 ? 2 : 1;
  if (countCivRamps(ctx.tiles, civ.id) >= maxBypasses * 4) return false;
  if (civ.era < 4 && countCongestedRoads(ctx.tiles, civ.id) < AI_HIGHWAY_CFG.congestedTiles) return false;

  // Longest bypass the treasury can pay for
  let affordable = 0;
  for (let len = AI_HIGHWAY_CFG.maxLen; len >= AI_HIGHWAY_CFG.minLen; len--) {
    if (Number.isFinite(importGoldNeeded(civ, aiHighwayCost(len)))) {
      affordable = len;
      break;
    }
  }
  if (affordable === 0) return false;

  const plan = planElevatedBypass(ctx.tiles, civ, affordable);
  if (!plan) return false;
  const cost = aiHighwayCost(plan.len);
  // Link roads are paid like any street (STRUCTURE_DEFS.road per tile)
  const linkTiles = plan.links[0].length + plan.links[1].length;
  cost.wood += linkTiles * STRUCTURE_DEFS.road.woodCost;
  cost.stone += linkTiles * STRUCTURE_DEFS.road.stoneCost;
  cost.gold += linkTiles * STRUCTURE_DEFS.road.goldCost;
  if (!payWithImports(civ, cost)) return false;
  // Wrap the method: passing `ctx.markTileDirty` bare would lose its `this`
  applyElevatedBypass(ctx.tiles, plan, civ.id, civ.era, (x, y) => ctx.markTileDirty?.(x, y));
  const [vx, vy] = DIR8_VEC[plan.dir];
  ctx.addChronicle(`${civ.name} opened a ${plan.len}-span elevated expressway bypass.`, 'good', {
    x: plan.x + Math.round((vx * plan.len) / 2),
    y: plan.y + Math.round((vy * plan.len) / 2),
  });
  return true;
}
