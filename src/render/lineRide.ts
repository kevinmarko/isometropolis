/**
 * Ride (City Hall > Transit): where the follow camera looks while it rides a transit or aerial line.
 *
 * It takes the line's own sim vehicle if there is one, else the vehicle the renderer draws from the timetable (a
 * `LineSampler`, answered for vehicles that are off screen too), else it moves along the route by itself at the mode's
 * cruise speed. Time comes only from the caller, so the ride holds still while the game is paused, and the point it
 * hands out glides from one source to the next instead of jumping.
 */
import type { AerialTransitLine, Coord, Tile, TransitLine, UnitAgent, WorldContext } from '../types.ts';
import { ELEV_UNIT } from '../render3d/coords3d.ts';
import { TRANSIT_MODE_SPECS, metroComesUp, planLineRoute } from '../render3d/dynamic/transitService.ts';
import type { LinePose } from '../render3d/dynamic/types.ts';

export type RideSource = 'unit' | 'timetable' | 'path' | 'none';
/** Where vehicle `vehicleIdx` of a line is drawn right now, or null when nothing draws it. */
export type LineSampler = (lineId: string, vehicleIdx: number) => LinePose | null;
/** World height a sim unit is drawn at (0 = sea level), so the camera centres on it on hills and bridges. */
export type UnitHeight = (u: UnitAgent) => number;

/** An aerial line's two stations are finished from this build progress on (as in render3d/dynamic/aerialCabins3d.ts). */
const AERIAL_BUILT = 80;
/** Tiles per second along an aerial line that nothing draws. */
const AERIAL_SPEED = 0.36;
/** Catching up with a new source: at least this many tiles a second, and never more than this in one frame. */
const GLIDE_SPEED = 14;
const GLIDE_STEP = 0.9;

function pathLength(path: readonly Coord[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  return total;
}

/** Writes the point `tiles` along `path` into `out`: out and back again, or round and round on a loop. */
function pointAlong(path: readonly Coord[], tiles: number, loop: boolean, out: { x: number; y: number }): void {
  const n = path.length;
  if (n === 0) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const open = pathLength(path);
  const closing = loop ? Math.hypot(path[0].x - path[n - 1].x, path[0].y - path[n - 1].y) : 0;
  const cycle = loop ? open + closing : open * 2;
  if (!(cycle > 0)) {
    out.x = path[0].x;
    out.y = path[0].y;
    return;
  }
  let s = ((tiles % cycle) + cycle) % cycle;
  if (!loop && s > open) s = cycle - s;
  for (let i = 1; i <= n; i++) {
    const a = path[i - 1];
    const b = path[i % n];
    if (i === n && !loop) break;
    const leg = Math.hypot(b.x - a.x, b.y - a.y);
    if (s <= leg && leg > 0) {
      out.x = a.x + ((b.x - a.x) * s) / leg;
      out.y = a.y + ((b.y - a.y) * s) / leg;
      return;
    }
    s -= leg;
  }
  const end = loop ? path[0] : path[n - 1];
  out.x = end.x;
  out.y = end.y;
}

/** The point `tiles` along a path, in the path's own coordinates: back and forth, or round and round on a loop. */
export function advanceAlongPath(path: readonly Coord[], tiles: number, loop: boolean): { x: number; y: number } {
  const out = { x: 0, y: 0 };
  pointAlong(path, tiles, loop, out);
  return out;
}

/** Distance along `path` of its nearest point to (x, y). */
function nearestAlong(path: readonly Coord[], x: number, y: number): number {
  let best = Infinity;
  let bestS = 0;
  let s = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const dx = path[i].x - a.x;
    const dy = path[i].y - a.y;
    const leg = Math.hypot(dx, dy);
    const u = leg > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (leg * leg))) : 0;
    const d = Math.hypot(a.x + dx * u - x, a.y + dy * u - y);
    if (d < best) {
      best = d;
      bestS = s + leg * u;
    }
    s += leg;
  }
  return bestS;
}

export function findTransitLine(state: WorldContext, lineId: string): TransitLine | undefined {
  const lines = state.transitLines;
  for (let i = 0; i < lines.length; i++) if (lines[i].id === lineId) return lines[i];
  return undefined;
}

export function findAerialLine(state: WorldContext, lineId: string): AerialTransitLine | undefined {
  const lines = state.aerialLines;
  if (lines) for (let i = 0; i < lines.length; i++) if (lines[i].id === lineId) return lines[i];
  return undefined;
}

/** A metro line whose trains never come up: nothing of it can be seen from above. */
export function isUndergroundOnlyLine(line: Pick<TransitLine, 'mode' | 'path'>, tiles: Tile[][]): boolean {
  return line.mode === 'metro' && !metroComesUp(line, tiles);
}

/** The lines X-Ray draws trains on: every metro line, and rail lines with a tunnel or a portal. */
export function lineUsesTunnels(line: Pick<TransitLine, 'mode' | 'path'>, tiles: Tile[][]): boolean {
  if (line.mode === 'metro') return true;
  if (line.mode !== 'rail' && line.mode !== 'el_rail') return false;
  const path = line.path;
  if (path) {
    for (let i = 0; i < path.length; i++) {
      const t = tiles[path[i].y]?.[path[i].x];
      if (t && (t.subwayTunnel || t.structure === 'transit_portal')) return true;
    }
  }
  return false;
}

export type AerialService = 'running' | 'building' | 'no-power';

export function aerialService(line: AerialTransitLine, tiles: Tile[][]): AerialService {
  const a = tiles[line.from.y]?.[line.from.x];
  const b = tiles[line.to.y]?.[line.to.x];
  if (!a || !b || a.buildProgress < AERIAL_BUILT || b.buildProgress < AERIAL_BUILT) return 'building';
  return a.powered === false || b.powered === false ? 'no-power' : 'running';
}

export class LineRide {
  /** What the camera is riding on this frame. */
  public source: RideSource = 'none';
  /** The line's own sim vehicle being ridden, if any. */
  public unitId: number | null = null;
  /** World point to look at. */
  public x = 0;
  public y = 0;
  public z = 0;

  /** Where the current source says the vehicle is; (x, y, z) glides after it. */
  private readonly goal = { x: 0, y: 0, z: 0 };
  private readonly along = { x: 0, y: 0 };
  private started = false;
  private pathS = 0;
  private routeKey: readonly Coord[] | null = null;
  private route: Coord[] | null = null;

  public constructor(
    public readonly lineId: string,
    private readonly vehicleIdx: number
  ) {}

  /**
   * Moves the ride on. `dt` is the frame's real time (for gliding), `rideDt` the game time that passed (0 while
   * paused). `drawnFirst` prefers the drawn vehicle to the sim one (X-Ray, where sim units are not drawn). Returns
   * false when the line no longer exists.
   */
  public step(
    state: WorldContext,
    sampler: LineSampler | null,
    height: UnitHeight | null,
    dt: number,
    rideDt: number,
    drawnFirst: boolean
  ): boolean {
    const line = findTransitLine(state, this.lineId);
    const aerial = line ? undefined : findAerialLine(state, this.lineId);
    if (!line && !aerial) return false;
    const was = this.source;
    if (aerial && aerialService(aerial, state.tiles) !== 'running') {
      this.source = 'none';
      return true;
    }
    if ((drawnFirst || was === 'timetable') && this.fromSampler(sampler)) this.source = 'timetable';
    else if (line && this.fromUnit(state, height)) this.source = 'unit';
    else if (this.fromSampler(sampler)) this.source = 'timetable';
    else {
      const route = line ? this.routeOf(line, state.tiles) : this.cableOf(aerial!);
      if (!route) {
        this.source = 'none';
        return true;
      }
      const first = route[0];
      const last = route[route.length - 1];
      const loop = Boolean(line?.loop) && Math.hypot(first.x - last.x, first.y - last.y) <= 2.5;
      if (was !== 'path') this.pathS = this.started ? nearestAlong(route, this.x - 0.5, this.z - 0.5) : 0;
      const speed = line ? TRANSIT_MODE_SPECS[line.mode].cruise : aerial!.windHold ? 0 : AERIAL_SPEED;
      this.pathS += speed * Math.max(0, rideDt);
      pointAlong(route, this.pathS, loop, this.along);
      const t = state.tiles[Math.round(this.along.y)]?.[Math.round(this.along.x)];
      this.goal.x = this.along.x + 0.5;
      this.goal.y = (t?.elevation ?? 0) * ELEV_UNIT;
      this.goal.z = this.along.y + 0.5;
      this.source = 'path';
    }
    this.glide(dt);
    return true;
  }

  private glide(dt: number): void {
    const g = this.goal;
    if (!this.started) {
      this.started = true;
      this.x = g.x;
      this.y = g.y;
      this.z = g.z;
      return;
    }
    const dx = g.x - this.x;
    const dy = g.y - this.y;
    const dz = g.z - this.z;
    const d = Math.hypot(dx, dy, dz);
    const most = Math.min(GLIDE_STEP, Math.max(GLIDE_SPEED, d * 1.5) * Math.max(0, dt));
    const k = d <= most ? 1 : most / d;
    this.x += dx * k;
    this.y += dy * k;
    this.z += dz * k;
  }

  private fromUnit(state: WorldContext, height: UnitHeight | null): boolean {
    let ride: UnitAgent | null = null;
    let best = Infinity;
    const units = state.units;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.lineId !== this.lineId || u.hp <= 0) continue;
      if (u.id === this.unitId) {
        ride = u;
        break;
      }
      // The first one to start with; after that the nearest, when the one being ridden has retired
      const d = this.started ? Math.hypot(u.x - this.x, u.y - this.z) : i;
      if (d < best) {
        best = d;
        ride = u;
      }
    }
    if (!ride) {
      this.unitId = null;
      return false;
    }
    this.unitId = ride.id;
    this.goal.x = ride.x;
    this.goal.y = height ? height(ride) : 0;
    this.goal.z = ride.y;
    return true;
  }

  private fromSampler(sampler: LineSampler | null): boolean {
    const p = sampler ? sampler(this.lineId, this.vehicleIdx) : null;
    if (!p) return false;
    this.unitId = null;
    this.goal.x = p.x;
    this.goal.y = p.y;
    this.goal.z = p.z;
    return true;
  }

  /** The route the line's vehicles run on, worked out again only when its path changes. */
  private routeOf(line: TransitLine, tiles: Tile[][]): Coord[] | null {
    const path = line.path;
    if (!path || path.length < 2) return null;
    if (path !== this.routeKey) {
      this.routeKey = path;
      const boat = line.mode === 'ferry' || line.mode === 'water_taxi';
      this.route = boat ? path : (planLineRoute(line, tiles)?.pts ?? null);
    }
    return this.route;
  }

  private cableOf(line: AerialTransitLine): Coord[] {
    if (!this.route || this.routeKey !== line.pylons) {
      this.routeKey = line.pylons;
      this.route = [line.from, line.to];
    }
    return this.route;
  }
}
