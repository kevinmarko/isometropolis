/**
 * Read-only forecast of the interchanges an expressway drag will auto-build (see highwayJunctions.ts and
 * WorldState.gradeSeparateExpressways), so the drag preview can show their price and say what will happen at each
 * junction. It never touches the world: the dragged tiles are laid over a copy of the rows they sit in.
 */
import { STRUCTURE_DEFS, isGroundExpressway } from './constants.ts';
import { findExpresswayJunctions, junctionOrigins } from './highwayJunctions.ts';
import { copyTilePlain } from './tileShape.ts';
import type { CardinalDir8, Coord, Tile } from '../types.ts';

export interface Cost3 {
  wood: number;
  stone: number;
  gold: number;
}

/** What the junction code charges: the Interchange decree price, x1.5 for the 4x4 cloverleaf, x1 for the 3x3 T. */
export function interchangeCost(size: 3 | 4): Cost3 {
  const def = STRUCTURE_DEFS.highway_interchange;
  const mult = size === 4 ? 1.5 : 1.0;
  return {
    wood: Math.round(def.woodCost * mult),
    stone: Math.round(def.stoneCost * mult),
    gold: Math.round(def.goldCost * mult),
  };
}

export interface JunctionForecast {
  x: number;
  y: number;
  kind: 'X' | 'T';
  /** Interchange footprint side. */
  size: 3 | 4;
  /** true: an interchange is built; false: it falls back to an unconnected overpass. */
  built: boolean;
  /** Why it falls back (only when `built` is false). */
  why?: 'no_site' | 'unaffordable';
  /** Price charged (zero when it falls back). */
  cost: Cost3;
}

export interface JunctionForecastDeps {
  tiles: Tile[][];
  /** Can the drag lay a ground road on this tile (the engine's own placement rules)? */
  canBuildRoadAt: (t: Tile) => boolean;
  /** The engine's auto-interchange site test for a size x size footprint at (ox, oy). */
  canAutoInterchangeAt: (ox: number, oy: number, size: number) => boolean;
  /** Stock left once the drag itself is paid for; null means unlimited. */
  budget: Cost3 | null;
}

const dirOf = (dx: number, dy: number): CardinalDir8 | null => {
  if (dx === 0 && dy === -1) return 0;
  if (dx === 1 && dy === 0) return 2;
  if (dx === 0 && dy === 1) return 4;
  if (dx === -1 && dy === 0) return 6;
  return null;
};

/** The tile as the drag will leave it, as far as junction detection can tell. */
function laidTile(t: Tile, roadDir: CardinalDir8 | undefined): Tile {
  if (isGroundExpressway(t)) return t; // an existing expressway is kept as is
  const crossRoad = t.structure === 'road' && (t.roadStyle ?? 'cobble') !== 'highway';
  const overpass = t.elevation > 0 && t.elevation < 3 && (crossRoad || t.structure === 'rail_track' || Boolean(t.hasRailCrossing));
  const out = copyTilePlain(t);
  out.structure = t.elevation <= 0 ? 'bridge' : 'road';
  out.roadStyle = 'highway';
  out.hasOverpass = overpass || undefined;
  out.isTunnel = t.elevation >= 3 || undefined;
  out.tunnelTube = undefined;
  out.elevatedDeck = undefined;
  out.hasRailCrossing = undefined;
  out.roadDir = roadDir;
  return out;
}

/** Interchanges a highway-style road drag over `drag` (in drag order) would build, or turn into overpasses. */
export function forecastExpresswayJunctions(deps: JunctionForecastDeps, drag: Coord[]): JunctionForecast[] {
  if (drag.length < 2) return [];
  const { tiles } = deps;
  // Only the rows the drag touches are copied; the rest of the world is shared untouched.
  const rows = new Map<number, Tile[]>();
  const view: Tile[][] = new Proxy(tiles, {
    get(target, prop, recv) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        const y = Number(prop);
        return rows.get(y) ?? target[y];
      }
      return Reflect.get(target, prop, recv);
    },
  });
  const laid: Coord[] = [];
  drag.forEach((c, i) => {
    const t = tiles[c.y]?.[c.x];
    if (!t || (!deps.canBuildRoadAt(t) && !isGroundExpressway(t))) return;
    const next = drag[i + 1];
    const prev = drag[i - 1];
    const dir = next ? dirOf(next.x - c.x, next.y - c.y) : prev ? dirOf(c.x - prev.x, c.y - prev.y) : null;
    let row = rows.get(c.y);
    if (!row) {
      row = tiles[c.y].slice();
      rows.set(c.y, row);
    }
    row[c.x] = laidTile(t, dir ?? undefined);
    laid.push(c);
  });
  if (laid.length < 2) return [];

  const taken = new Set<number>(); // footprints claimed by earlier junctions of this drag
  const key = (x: number, y: number): number => y * 100000 + x;
  let stock = deps.budget ? { ...deps.budget } : null;
  const out: JunctionForecast[] = [];
  for (const j of findExpresswayJunctions(view, laid)) {
    if (taken.has(key(j.x, j.y))) continue;
    const size = j.kind === 'X' ? 4 : 3;
    const cost = interchangeCost(size);
    const affordable = !stock || (stock.wood >= cost.wood && stock.stone >= cost.stone && stock.gold >= cost.gold);
    const origin = junctionOrigins(j).find((o) => {
      for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) if (taken.has(key(o.x + dx, o.y + dy))) return false;
      return deps.canAutoInterchangeAt(o.x, o.y, size);
    });
    if (!origin || !affordable) {
      out.push({ x: j.x, y: j.y, kind: j.kind, size, built: false, why: !origin ? 'no_site' : 'unaffordable', cost: { wood: 0, stone: 0, gold: 0 } });
      continue;
    }
    if (stock) {
      stock.wood -= cost.wood;
      stock.stone -= cost.stone;
      stock.gold -= cost.gold;
    }
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) taken.add(key(origin.x + dx, origin.y + dy));
    out.push({ x: j.x, y: j.y, kind: j.kind, size, built: true, cost });
  }
  return out;
}

/** Label suffix for the drag preview: " + cloverleaf", " + T-interchange", " (overpass, no room for interchange)". */
export function junctionLabelSuffix(f: JunctionForecast[]): string {
  if (f.length === 0) return '';
  const count = (pred: (j: JunctionForecast) => boolean): number => f.filter(pred).length;
  const parts: string[] = [];
  const x = count((j) => j.built && j.kind === 'X');
  const t = count((j) => j.built && j.kind === 'T');
  if (x > 0) parts.push(x > 1 ? `${x} cloverleafs` : 'cloverleaf');
  if (t > 0) parts.push(t > 1 ? `${t} T-interchanges` : 'T-interchange');
  let suffix = parts.length > 0 ? ` + ${parts.join(' + ')}` : '';
  const noRoom = count((j) => !j.built && j.why === 'no_site');
  const broke = count((j) => !j.built && j.why === 'unaffordable');
  if (noRoom > 0) suffix += `${suffix ? ',' : ''} ${noRoom > 1 ? `${noRoom} overpasses` : 'overpass'} (no room for interchange)`;
  if (broke > 0) suffix += `${suffix || noRoom > 0 ? ',' : ''} ${broke > 1 ? `${broke} overpasses` : 'overpass'} (can't afford interchange)`;
  return suffix;
}
