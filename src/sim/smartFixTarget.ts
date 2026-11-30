import { CONGESTED_TRAFFIC_LOAD } from './trafficThresholds.ts';
import type { SmartTileRecommendation } from './smartTools.ts';
import type { Coord, Tile } from '../types.ts';

/**
 * Where a Smart Fix should actually be carried out. The inspected tile shows the symptom (a jammed lot, a dark
 * house); the fix is often elsewhere: the junction that needs the roundabout, the whole corridor to widen, the
 * cluster of homes without water, the gap to the nearest street.
 */
export interface SmartFixTarget {
  /** Tiles showing the problem (outlined amber). Empty when the problem tiles are themselves the spot. */
  area: Coord[];
  /** Tiles where the recommended tool should be used (outlined cyan). May be empty when the area is the spot. */
  spot: Coord[];
  /** Camera focus: the middle of spot when there is one, else of area. */
  focus: Coord;
  /** Short caption for the announcement, e.g. "busiest junction nearby". */
  hint: string;
}

type Grid = readonly (readonly Tile[])[];

const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const N8: readonly [number, number][] = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]];

const MAX_AREA = 64;
const JUNCTION_RADIUS = 6;
const SPOT_RADIUS = 10;
const ROAD_SEARCH_RADIUS = 10;

function at(grid: Grid, x: number, y: number): Tile | undefined {
  return grid[y]?.[x];
}

function isRoadLike(t: Tile | undefined): boolean {
  return !!t && (t.structure === 'road' || t.structure === 'bridge' || t.structure === 'roundabout');
}

function isWater(t: Tile): boolean {
  return t.terrain === 'water' || t.terrain === 'deep_water';
}

/** Vacant land a building can go on: no structure, dry, not a peak, not burning. */
function isVacantLand(t: Tile | undefined): boolean {
  return (
    !!t &&
    t.structure === 'none' &&
    !isWater(t) &&
    t.terrain !== 'mountain' &&
    t.terrain !== 'lava' &&
    t.elevation < 3 &&
    !(t.onFire > 0)
  );
}

function touchesRoad(grid: Grid, t: Tile): boolean {
  return N4.some(([dx, dy]) => isRoadLike(at(grid, t.x + dx, t.y + dy)));
}

function centroid(cs: readonly Coord[]): Coord {
  let sx = 0;
  let sy = 0;
  for (const c of cs) {
    sx += c.x;
    sy += c.y;
  }
  const cx = sx / cs.length;
  const cy = sy / cs.length;
  // Snap to the member closest to the mean so the camera lands on a real tile of an L-shaped area.
  let best = cs[0];
  let bd = Infinity;
  for (const c of cs) {
    const d = (c.x - cx) ** 2 + (c.y - cy) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return { x: best.x, y: best.y };
}

/** Flood fill from (x,y) over tiles passing `keep`, up to MAX_AREA tiles, nearest first. */
function flood(grid: Grid, x: number, y: number, keep: (t: Tile) => boolean, nbrs = N4): Coord[] {
  const start = at(grid, x, y);
  if (!start || !keep(start)) return [];
  const seen = new Set<number>([y * 100000 + x]);
  const out: Coord[] = [];
  const queue: Coord[] = [{ x, y }];
  for (let i = 0; i < queue.length && out.length < MAX_AREA; i++) {
    const c = queue[i];
    out.push(c);
    for (const [dx, dy] of nbrs) {
      const nx = c.x + dx;
      const ny = c.y + dy;
      const key = ny * 100000 + nx;
      if (seen.has(key)) continue;
      seen.add(key);
      const t = at(grid, nx, ny);
      if (t && keep(t)) queue.push({ x: nx, y: ny });
    }
  }
  return out;
}

/** Tiles in a square ring search around (x,y), nearest first (Chebyshev rings, then Euclidean within a ring). */
function nearest(grid: Grid, x: number, y: number, radius: number, pick: (t: Tile) => boolean): Tile | null {
  for (let r = 0; r <= radius; r++) {
    let best: Tile | null = null;
    let bd = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const t = at(grid, x + dx, y + dy);
        if (!t || !pick(t)) continue;
        const d = dx * dx + dy * dy;
        if (d < bd) {
          bd = d;
          best = t;
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function roadDegree(grid: Grid, t: Tile): number {
  let n = 0;
  for (const [dx, dy] of N4) if (isRoadLike(at(grid, t.x + dx, t.y + dy))) n++;
  return n;
}

/** Busiest junction (3+ road arms) near (x,y); falls back to the busiest road tile. */
function busiestJunction(grid: Grid, x: number, y: number): Tile | null {
  let best: Tile | null = null;
  let bestScore = -Infinity;
  for (let dy = -JUNCTION_RADIUS; dy <= JUNCTION_RADIUS; dy++) {
    for (let dx = -JUNCTION_RADIUS; dx <= JUNCTION_RADIUS; dx++) {
      const t = at(grid, x + dx, y + dy);
      if (!t || t.structure !== 'road' || t.elevatedDeck || t.isTunnel) continue;
      const deg = roadDegree(grid, t);
      // Junctions win outright; among equals, more traffic, then closer.
      const score = (deg >= 3 ? 1000 : 0) + (t.trafficLoad ?? 0) - Math.hypot(dx, dy);
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
  }
  return best;
}

/** Shortest path over vacant land from a tile next to `from` to a tile touching a road, excluding endpoints' roads. */
function pathToRoad(grid: Grid, from: Tile): Coord[] {
  if (touchesRoad(grid, from)) return [];
  const prev = new Map<number, number>();
  const key = (x: number, y: number): number => y * 100000 + x;
  const startKey = key(from.x, from.y);
  prev.set(startKey, -1);
  const queue: Coord[] = [{ x: from.x, y: from.y }];
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    if (Math.abs(c.x - from.x) > ROAD_SEARCH_RADIUS || Math.abs(c.y - from.y) > ROAD_SEARCH_RADIUS) continue;
    for (const [dx, dy] of N4) {
      const nx = c.x + dx;
      const ny = c.y + dy;
      const k = key(nx, ny);
      if (prev.has(k)) continue;
      const t = at(grid, nx, ny);
      if (!isVacantLand(t)) continue;
      prev.set(k, key(c.x, c.y));
      if (touchesRoad(grid, t!)) {
        const path: Coord[] = [];
        let cur = k;
        while (cur !== startKey && cur !== -1) {
          path.push({ x: cur % 100000, y: Math.floor(cur / 100000) });
          cur = prev.get(cur)!;
        }
        return path.reverse();
      }
      queue.push({ x: nx, y: ny });
    }
  }
  return [];
}

function make(area: Coord[], spot: Coord[], hint: string): SmartFixTarget {
  return { area, spot, focus: centroid(spot.length ? spot : area), hint };
}

/** A vacant road-side lot near the middle of `area`, for placing a service building. */
function serviceLot(grid: Grid, area: Coord[]): Coord[] {
  const c = centroid(area);
  const inArea = new Set(area.map((a) => a.y * 100000 + a.x));
  const t = nearest(
    grid,
    c.x,
    c.y,
    SPOT_RADIUS,
    (u) => isVacantLand(u) && touchesRoad(grid, u) && !inArea.has(u.y * 100000 + u.x)
  );
  return t ? [{ x: t.x, y: t.y }] : [];
}

/**
 * Works out where the recommended fix belongs for the inspected tile at (x,y). Returns null when there is
 * nothing to point at (a healthy lot).
 */
export function locateSmartFixTarget(
  grid: Grid,
  x: number,
  y: number,
  rec: SmartTileRecommendation
): SmartFixTarget | null {
  const tile = at(grid, x, y);
  if (!tile || rec.tool === 'inspect') return null;
  const self: Coord[] = [{ x, y }];

  switch (rec.tool) {
    case 'civ_roundabout': {
      const j = busiestJunction(grid, x, y);
      return j ? make(self, [{ x: j.x, y: j.y }], 'busiest junction nearby') : make(self, [], 'this tile');
    }
    case 'civ_subway': {
      const corridor = flood(grid, x, y, (t) => isRoadLike(t) && (t.trafficLoad ?? 0) >= CONGESTED_TRAFFIC_LOAD);
      // The corridor is both the problem and where to drag the line.
      return make([], corridor.length ? corridor : self, 'jammed corridor to run the line under');
    }
    case 'civ_road': {
      if (rec.roadStyle) {
        const keepBridge = tile.structure === 'bridge';
        const corridor = flood(
          grid,
          x,
          y,
          (t) =>
            (keepBridge ? t.structure === 'bridge' : t.structure === 'road') &&
            (t.trafficLoad ?? 0) >= CONGESTED_TRAFFIC_LOAD
        );
        return make([], corridor.length ? corridor : self, keepBridge ? 'jammed bridge span to upgrade' : 'jammed street to widen');
      }
      if (tile.missingUtility === 'road') {
        const path = pathToRoad(grid, tile);
        return make(self, path, path.length ? 'shortest link to the street' : 'this lot');
      }
      return make(self, [], 'this tile');
    }
    case 'civ_fire': {
      const fire = flood(grid, x, y, (t) => t.onFire > 0, N8);
      return make(fire.length ? fire : self, serviceLot(grid, fire.length ? fire : self), 'fire, and a free lot for the station');
    }
    case 'civ_aqueduct':
    case 'civ_power': {
      const need = rec.tool === 'civ_power' ? 'power' : 'water';
      // Neighbouring lots short of the same utility, hopping over streets between blocks.
      const cluster = flood(
        grid,
        x,
        y,
        (t) => t.missingUtility === need || (isRoadLike(t) && t.missingUtility !== 'road'),
        N8
      ).filter((c) => at(grid, c.x, c.y)!.missingUtility === need);
      const area = cluster.length ? cluster : self;
      return make(area, serviceLot(grid, area), `homes without ${need}, and a free lot for the works`);
    }
    case 'civ_police': {
      const hot = flood(grid, x, y, (t) => (t.crimeRisk ?? 0) >= 55, N8);
      const area = hot.length ? hot : self;
      return make(area, serviceLot(grid, area), 'crime hot spot, and a free lot for the precinct');
    }
    case 'civ_sanitation': {
      const dirty = flood(grid, x, y, (t) => (t.wasteLoad ?? 0) >= 55, N8);
      const area = dirty.length ? dirty : self;
      return make(area, serviceLot(grid, area), 'littered blocks, and a free lot for the works');
    }
    case 'civ_park': {
      const smog = flood(grid, x, y, (t) => (t.pollution ?? 0) >= 45, N8);
      const area = smog.length ? smog : self;
      return make(area, serviceLot(grid, area), 'smoggy blocks, and a free lot for the park');
    }
    default:
      return make(self, [], 'this tile');
  }
}
