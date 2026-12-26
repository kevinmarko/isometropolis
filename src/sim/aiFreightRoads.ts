/**
 * The computer player joins its factories up. A city run by the computer places workshops, granaries and warehouses
 * wherever they fit, and `connectSiteToRoadNetwork` only tries a straight or L-shaped street to the nearest road, so
 * many ended up with no road, or on a scrap of street that leads nowhere. Goods need a real connection
 * (`freightNetwork.ts`), so those factories supplied nobody.
 *
 * Every few ticks each computer-run city looks for freight buildings with no partner they can reach and lays the
 * shortest street that joins them, going round whatever is in the way. It only paves open land. The buildings take
 * turns by tick, so one that cannot be reached never holds up the rest and nothing needs saving.
 */
import { MAP_SIZE, type Civilization, type Coord, type Tile, type WorldContext } from '../types.ts';
import { STRUCTURE_DEFS, getMultiTileSize, isMultiTilePrimary } from './constants.ts';
import { isPlayerCleared, wouldCreateRoad2x2 } from './citySystems.ts';
import { type FreightComponents, buildFreightComponents } from './freightComponents.ts';
import { isFreightRailTile, isStage1ExtractorOrPort, isStage2Processor, isStage3Commercial } from './freightNetwork.ts';
import { isReservedDeposit } from './mineSites.ts';

export const AI_FREIGHT_ROADS = {
  /** Ticks between passes (each city on its own tick). */
  everyTicks: 3,
  /** Streets laid, and buildings looked at, in one pass. */
  linksPerPass: 2,
  searchesPerPass: 6,
  /** The longest new street, in tiles. */
  maxNewTiles: 14,
} as const;

/** Tiles round the building that a street may wander through: the longest street plus a way round an obstacle. */
const SEARCH_MARGIN = AI_FREIGHT_ROADS.maxNewTiles + 2;
const OPEN_LAND = 2;
/** Zoned lots grow homes and shops, and woods soak up carbon: go round them when it costs little. */
const ZONED_LAND = 3;
const FOREST = 3;
/** A street two tiles from the building still serves it, but one at its edge looks right and serves it better. */
const NOT_TOUCHING = 4;
const MAX_TRIES = 3;

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

type Role = 'raw' | 'factory' | 'shop';

function roleOf(t: Tile): Role | null {
  if (isStage2Processor(t.structure)) return 'factory';
  if (isStage1ExtractorOrPort(t.structure)) return 'raw';
  return isStage3Commercial(t.structure) ? 'shop' : null;
}

/** Which partners a building needs, in the order it goes looking for them. */
const PARTNERS: Record<Role, ReadonlyArray<ReadonlyArray<Role>>> = {
  factory: [['raw'], ['shop']],
  shop: [['raw', 'factory']],
  raw: [['factory', 'shop']],
};
const ROLE_ORDER: readonly Role[] = ['factory', 'shop', 'raw'];

interface Wish {
  building: Tile;
  /** Freight groups worth reaching. */
  goals: ReadonlySet<number>;
}

/** The buildings that cannot reach a partner they need, factories first, with the groups that would fix it. */
function buildingsToJoin(freight: FreightComponents, civStructTiles: readonly Tile[], civId: number): Wish[] {
  const byRole: Record<Role, Tile[]> = { factory: [], shop: [], raw: [] };
  const groupsWith: Record<Role, Set<number>> = { factory: new Set(), shop: new Set(), raw: new Set() };
  for (const t of civStructTiles) {
    if (t.ownerCivId !== civId || !isMultiTilePrimary(t)) continue;
    const role = roleOf(t);
    if (!role) continue;
    byRole[role].push(t);
    for (const g of freight.groupsOf(t)) groupsWith[role].add(g);
  }
  const wishes: Wish[] = [];
  for (const role of ROLE_ORDER) {
    for (const building of byRole[role]) {
      const mine = freight.groupsOf(building);
      for (const partners of PARTNERS[role]) {
        const goals = new Set<number>();
        for (const p of partners) for (const g of groupsWith[p]) goals.add(g);
        if (goals.size === 0 || mine.some((g) => goals.has(g))) continue;
        wishes.push({ building, goals });
        break;
      }
    }
  }
  return wishes;
}

/**
 * Finished rail nobody owns: trains use it like the city's own, so buildings it joins need no street. The census lists
 * only owned tiles, so this reads the map, and only for a city that runs trains (no other city can use the rail).
 */
function ownerlessRail(tiles: Tile[][], civId: number, civStructTiles: readonly Tile[]): Tile[] | undefined {
  if (!civStructTiles.some((t) => t.ownerCivId === civId && isFreightRailTile(t, civId))) return undefined;
  const rail: Tile[] = [];
  for (const row of tiles) {
    for (const t of row) if (t.ownerCivId === null && isFreightRailTile(t, civId)) rail.push(t);
  }
  return rail;
}

/** Cost of paving `t`, or 0 when a street may not go there. */
function pavingCost(ctx: WorldContext, civId: number, t: Tile | undefined): number {
  if (!t || !Number.isFinite(t.elevation) || t.structure !== 'none' || t.elevation <= 0 || t.elevation >= 3 || t.terrain === 'lava') return 0;
  if (t.ownerCivId !== null && t.ownerCivId !== civId) return 0;
  if (t.elevatedDeck || t.tunnelTube || isReservedDeposit(t) || isPlayerCleared(ctx, t.x, t.y)) return 0;
  if (wouldCreateRoad2x2(ctx.tiles, t.x, t.y)) return 0;
  return t.terrain === 'forest' ? FOREST : t.zone !== 'none' ? ZONED_LAND : OPEN_LAND;
}

/**
 * The cheapest run of new street tiles from `building` to a street in one of `goals`, or null. The city's own streets
 * on the way are used as they are.
 */
function findStreet(ctx: WorldContext, civId: number, freight: FreightComponents, wish: Wish): Tile[] | null {
  const { building, goals } = wish;
  const { tiles } = ctx;
  const { w, h } = getMultiTileSize(building);
  const x0 = Math.max(0, building.x - SEARCH_MARGIN);
  const y0 = Math.max(0, building.y - SEARCH_MARGIN);
  const x1 = Math.min(MAP_SIZE - 1, building.x + w - 1 + SEARCH_MARGIN);
  const y1 = Math.min(MAP_SIZE - 1, building.y + h - 1 + SEARCH_MARGIN);
  const width = x1 - x0 + 1;
  const cells = width * (y1 - y0 + 1);
  const own = freight.groupsOf(building);
  const refused = new Set<number>();

  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    const cost = new Float64Array(cells).fill(Infinity);
    const from = new Int32Array(cells).fill(-1);
    // Steps cost 0 to 7, so a list per total cost is a sorted queue
    const byCost: number[][] = [];
    const reach = (x: number, y: number, base: number, prev: number): void => {
      if (x < x0 || y < y0 || x > x1 || y > y1) return;
      const cell = (y - y0) * width + (x - x0);
      if (cost[cell] <= base || refused.has(cell)) return;
      const t = tiles[y][x];
      const step = freight.roadGroup(t) !== null ? 0 : pavingCost(ctx, civId, t) || Infinity;
      const total = base + step;
      if (!(total < cost[cell])) return;
      cost[cell] = total;
      from[cell] = prev;
      (byCost[total] ??= []).push(cell);
    };

    // Leave by any edge of the lot, one tile further out across dry land, or along a street that already serves it
    for (let i = 0; i < 2 * (w + h); i++) {
      const onX = i < 2 * w;
      const k = onX ? i >> 1 : (i - 2 * w) >> 1;
      const side = (i & 1) === 0 ? -1 : 1;
      const edge = onX
        ? { x: building.x + k, y: side < 0 ? building.y - 1 : building.y + h }
        : { x: side < 0 ? building.x - 1 : building.x + w, y: building.y + k };
      reach(edge.x, edge.y, 0, -1);
      const between = tiles[edge.y]?.[edge.x];
      if (!between || between.elevation <= 0 || between.terrain === 'lava' || freight.roadGroup(between) !== null) continue;
      if (between.ownerCivId !== null && between.ownerCivId !== civId) continue;
      reach(edge.x + (onX ? 0 : side), edge.y + (onX ? side : 0), NOT_TOUCHING, -1);
    }
    if (own.length > 0) {
      for (let y = Math.max(y0, building.y - 2); y <= Math.min(y1, building.y + h + 1); y++) {
        for (let x = Math.max(x0, building.x - 2); x <= Math.min(x1, building.x + w + 1); x++) {
          const g = freight.roadGroup(tiles[y][x]);
          if (g !== null && own.includes(g)) reach(x, y, 0, -1);
        }
      }
    }

    let end = -1;
    for (let c = 0; c < byCost.length && end < 0; c++) {
      const list = byCost[c];
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const cell = list[i];
        if (cost[cell] !== c) continue;
        const x = x0 + (cell % width);
        const y = y0 + ((cell / width) | 0);
        const g = freight.roadGroup(tiles[y][x]);
        if (g !== null && goals.has(g)) {
          end = cell;
          break;
        }
        for (const [dx, dy] of DIRS) reach(x + dx, y + dy, c, cell);
      }
    }
    if (end < 0) return null;

    const street: Tile[] = [];
    const planned = new Set<string>();
    let block = -1;
    for (let cell = end; cell >= 0; cell = from[cell]) {
      const t = tiles[y0 + ((cell / width) | 0)][x0 + (cell % width)];
      if (freight.roadGroup(t) !== null) continue;
      if (wouldCreateRoad2x2(tiles, t.x, t.y, planned)) {
        block = cell;
        break;
      }
      planned.add(`${t.x},${t.y}`);
      street.push(t);
    }
    if (block >= 0) {
      refused.add(block); // two new tiles beside two old ones: go another way
      continue;
    }
    return street.length <= AI_FREIGHT_ROADS.maxNewTiles ? street : null;
  }
  return null;
}

function pave(ctx: WorldContext, civ: Civilization, t: Tile): void {
  t.ownerCivId = civ.id;
  t.structure = 'road';
  t.roadStyle = 'cobble';
  t.structureEra = civ.era;
  t.level = 1;
  t.maxHp = STRUCTURE_DEFS.road.maxHp;
  t.hp = t.maxHp;
  t.buildProgress = 100;
  ctx.markTileDirty?.(t.x, t.y);
}

/**
 * One computer-run city's turn. `civStructTiles` is every built-on tile it owns (the census the tick already makes).
 * Returns how many road tiles were laid.
 */
export function stepAiFreightRoads(ctx: WorldContext, civ: Civilization, civStructTiles: readonly Tile[]): number {
  const { everyTicks, linksPerPass, searchesPerPass } = AI_FREIGHT_ROADS;
  if ((ctx.totalTicks + civ.id) % everyTicks !== 0) return 0;
  const pass = Math.floor((ctx.totalTicks + civ.id) / everyTicks);
  const rail = ownerlessRail(ctx.tiles, civ.id, civStructTiles);
  let laid = 0;
  for (let link = 0; link < linksPerPass; link++) {
    // Read again after a street is laid: it may have joined more than one building
    const freight = buildFreightComponents(ctx.tiles, civ, civStructTiles, rail);
    const wishes = buildingsToJoin(freight, civStructTiles, civ.id);
    if (wishes.length === 0) return laid;
    let street: Coord[] | null = null;
    const looks = Math.min(searchesPerPass, wishes.length);
    for (let i = 0; i < looks && !street; i++) {
      const wish = wishes[(pass * searchesPerPass + i) % wishes.length];
      const found = findStreet(ctx, civ.id, freight, wish);
      if (!found || found.length === 0) continue;
      if (found.some((t) => pavingCost(ctx, civ.id, t) <= 0)) continue;
      for (const t of found) pave(ctx, civ, t);
      laid += found.length;
      street = found;
    }
    if (!street) return laid;
  }
  return laid;
}
