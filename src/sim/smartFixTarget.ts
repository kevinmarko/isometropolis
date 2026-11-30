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
/** Structures a civic building may be placed over when no empty lot is in reach, most expendable first. */
const REPLACEABLE: readonly ReadonlySet<string>[] = [new Set(['ruins']), new Set(['house', 'villa', 'townhouse'])];
const JUNCTION_RADIUS = 6;
/** How far the ring search for a free lot looks; each building's own reach below filters the candidates. */
const SPOT_RADIUS = 16;
/** Base service radii from citySystems (budget and upgrades only widen them). */
const FIRE_POLICE_REACH = 12;
const RECYCLING_REACH = 14;
/** A park scrubs smog within 3 tiles of itself. */
const PARK_REACH = 3;
/** Power travels along the streets; keep the works close so the link is short. */
const POWER_REACH = 10;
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

/** Vacant land a building can go on: no structure, no elevated rail/highway overhead, dry, not a peak, not burning. */
function isVacantLand(t: Tile | undefined): boolean {
  return (
    !!t &&
    t.structure === 'none' &&
    !t.elevatedDeck &&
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

/** Middle of the bounding box of everything outlined, so the problem and the spot are both in frame. */
function frameCentre(cs: readonly Coord[]): Coord {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of cs) {
    x0 = Math.min(x0, c.x);
    y0 = Math.min(y0, c.y);
    x1 = Math.max(x1, c.x);
    y1 = Math.max(y1, c.y);
  }
  return { x: Math.round((x0 + x1) / 2), y: Math.round((y0 + y1) / 2) };
}

function make(area: Coord[], spot: Coord[], hint: string): SmartFixTarget {
  // A lone corridor or spot snaps to a real member tile; a problem plus a separate spot frames both.
  const focus = area.length && spot.length ? frameCentre([...area, ...spot]) : centroid(spot.length ? spot : area);
  return { area, spot, focus, hint };
}

/** Streets touching the area: where to drag a water main so it feeds those lots. */
function streetsAlong(grid: Grid, area: Coord[]): Coord[] {
  const seen = new Set<number>();
  const out: Coord[] = [];
  for (const c of area) {
    for (const [dx, dy] of N4) {
      const t = at(grid, c.x + dx, c.y + dy);
      const k = (c.y + dy) * 100000 + (c.x + dx);
      if (!t || seen.has(k) || t.structure !== 'road' || t.elevatedDeck) continue;
      seen.add(k);
      out.push({ x: t.x, y: t.y });
    }
  }
  return out;
}

/**
 * The closest vacant road-side lot to the middle of `area` from which the building still does its job:
 * a coverage building (fire, police, recycling) must reach the middle of the area; a park, whose effect is
 * local, must sit inside or right next to the problem.
 */
function serviceLot(grid: Grid, area: Coord[], reach: number, local: boolean): { lot: Coord[]; overbuild: boolean } {
  const c = centroid(area);
  const r2 = reach * reach;
  const inArea = new Set(area.map((a) => a.y * 100000 + a.x));
  const inReach = local
    ? (u: Tile): boolean => area.some((a) => (a.x - u.x) ** 2 + (a.y - u.y) ** 2 <= r2)
    : (u: Tile): boolean => (c.x - u.x) ** 2 + (c.y - u.y) ** 2 <= r2;
  const vacant = nearest(grid, c.x, c.y, SPOT_RADIUS, (u) => isVacantLand(u) && touchesRoad(grid, u) && inReach(u));
  if (vacant) return { lot: [{ x: vacant.x, y: vacant.y }], overbuild: false };
  // Civic buildings can go straight over existing lots: offer ruins first, then a small home, never one of the
  // homes the fix is for (a park may replace a smoggy home, since that is where it does the most good).
  for (const kinds of REPLACEABLE) {
    const t = nearest(
      grid,
      c.x,
      c.y,
      SPOT_RADIUS,
      (u) =>
        kinds.has(u.structure) &&
        !u.elevatedDeck &&
        !(u.onFire > 0) &&
        (local || !inArea.has(u.y * 100000 + u.x)) &&
        touchesRoad(grid, u) &&
        inReach(u)
    );
    if (t) return { lot: [{ x: t.x, y: t.y }], overbuild: true };
  }
  return { lot: [], overbuild: false };
}

/** Area plus a lot for the service building; the caption says when it means building over something. */
function withServiceLot(
  grid: Grid,
  area: Coord[],
  problem: string,
  building: string,
  reach: number,
  local = false
): SmartFixTarget {
  const { lot, overbuild } = serviceLot(grid, area, reach, local);
  const hint = !lot.length
    ? `${problem}; no lot in reach for the ${building}`
    : overbuild
      ? `${problem}; build the ${building} over this small lot`
      : `${problem}, and a free lot for the ${building}`;
  return make(area, lot, hint);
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
      return withServiceLot(grid, fire.length ? fire : self, 'fire', 'station', FIRE_POLICE_REACH);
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
      if (need === 'water') {
        // Every tile of a water main is a source, so the main belongs on the street right beside the dry homes.
        const streets = streetsAlong(grid, area);
        if (streets.length) return make(area, streets, 'homes without water; drag the main along these streets');
      }
      return withServiceLot(grid, area, `homes without ${need}`, 'works', POWER_REACH);
    }
    case 'civ_police': {
      const hot = flood(grid, x, y, (t) => (t.crimeRisk ?? 0) >= 55, N8);
      const area = hot.length ? hot : self;
      return withServiceLot(grid, area, 'crime hot spot', 'precinct', FIRE_POLICE_REACH);
    }
    case 'civ_sanitation': {
      const dirty = flood(grid, x, y, (t) => (t.wasteLoad ?? 0) >= 55, N8);
      const area = dirty.length ? dirty : self;
      return withServiceLot(grid, area, 'littered blocks', 'works', RECYCLING_REACH);
    }
    case 'civ_park': {
      const smog = flood(grid, x, y, (t) => (t.pollution ?? 0) >= 45, N8);
      const area = smog.length ? smog : self;
      return withServiceLot(grid, area, 'smoggy blocks', 'park', PARK_REACH, true);
    }
    default:
      return make(self, [], 'this tile');
  }
}
