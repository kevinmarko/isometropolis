import {
  AerialLineKind,
  AerialTransitLine,
  CameraState,
  Coord,
  FollowTarget,
  MAP_SIZE,
  TransitLine,
  TransitMode,
  UnitAgent,
  WorldContext,
} from '../types.ts';
import { clampZoom, getCameraRotation } from './isoMath.ts';
import {
  LineRide,
  type LineSampler,
  type RideSource,
  type UnitHeight,
  aerialService,
  findAerialLine,
  findTransitLine,
  isUndergroundOnlyLine,
  lineUsesTunnels,
} from './lineRide.ts';
import { towardCameraDir, worldToViewGrid } from '../render3d/isoCamera.ts';
import { buildProceduralCitizenLifeStory, buildUnitLifeStory } from '../sim/citizenLifeStory.ts';
import type { CitizenLifeStory } from '../types.ts';

/** cot(30 deg): horizontal run of the iso view ray per unit of height. */
const VIEW_RAY_RUN = Math.sqrt(3);

/**
 * Ground-plane (Y=0) point whose screen position matches world point (x, y, z) at heading `rot`. The camera's
 * look target lives on Y=0, so centring on an elevated car (bridge deck, hill) must slide back along the view ray.
 * Heights under `minY` count as `minY`; an X-Ray train is well below the ground.
 */
export function groundPointUnder(x: number, y: number, z: number, rot: number, minY = 0): [number, number] {
  const [dx, dz] = towardCameraDir(rot);
  const k = (Math.max(minY, y) * VIEW_RAY_RUN) / Math.SQRT2;
  return [x - dx * k, z - dz * k];
}
export function esc(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** A procedural (renderer-owned) car / pedestrian being followed; tracked frame to frame by `tracker`. */
export interface ProceduralFollowTarget {
  kind: string;
  x: number;
  y: number;
  z: number;
  /** Estimated ground speed in tiles per second. */
  speed: number;
  /** Smoothed ground velocity (tiles/s); predicts where to look for the instance next frame. */
  vx: number;
  vz: number;
  /**
   * The previous step's frame time (s), 0 before the first step. The tracker reads instance positions written by
   * the previous frame's render, which moved them over the PREVIOUS frame's dt, not this one's.
   */
  prevDt: number;
  /** Seconds since the instance was last found. */
  lostSec: number;
  ageSec: number;
  /** Fixed seed & origin captured when follow begins so citizen identity never shifts mid-drive. */
  storySeed: number;
  originX: number;
  originZ: number;
}
export type ProceduralTracker = (kind: string, x: number, z: number) => { x: number; y: number; z: number } | null;

const PRIORITY_ROLES: ReadonlyArray<UnitAgent['role']> = [
  'train',
  'freight_train',
  'tram',
  'bus',
  'ferry',
  'water_taxi',
  'freight_truck',
  'fire_engine',
  'police_car',
  'medic_cart',
  // [feat-budget-emergency]
  'repair_crew',
  // [/feat-budget-emergency]
  'hearse',
  'cargo_ship',
  'airship',
  'trader',
  'hunter',
  'boat',
  'villager',
];

function byPriority(a: UnitAgent, b: UnitAgent): number {
  const ai = PRIORITY_ROLES.indexOf(a.role);
  const bi = PRIORITY_ROLES.indexOf(b.role);
  return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi) || a.id - b.id;
}

/** What Next and Prev visit. */
export type FollowFilter = 'all' | 'transit' | 'freight' | 'emergency' | 'people';
export const FOLLOW_FILTERS: readonly FollowFilter[] = ['all', 'transit', 'freight', 'emergency', 'people'];

/** Vehicles and people outside these groups (hearses, soldiers, airships...) are visited under All. */
const FILTER_ROLES: Record<Exclude<FollowFilter, 'all'>, ReadonlySet<UnitAgent['role']>> = {
  transit: new Set(['bus', 'tour_bus', 'school_bus', 'tram', 'train', 'ferry', 'water_taxi', 'cruise_ship']),
  freight: new Set(['freight_train', 'freight_truck', 'cargo_ship', 'delivery_van', 'dump_truck', 'sanitation_truck', 'trader', 'boat']),
  emergency: new Set(['fire_engine', 'police_car', 'medic_cart', 'repair_crew']),
  people: new Set(['villager', 'builder', 'priest', 'scholar', 'hunter']),
};

const FILTER_NOUN: Record<FollowFilter, string> = {
  all: 'vehicles or people',
  transit: 'buses, trams, trains or ferries',
  freight: 'trucks, freight trains or cargo ships',
  emergency: 'fire engines, police cars, ambulances or repair crews',
  people: 'people',
};

/** Ids of the units Next and Prev step through, in order. `civId` null means every city. */
export function followRoster(state: WorldContext, filter: FollowFilter, civId: number | null): number[] {
  const roles = filter === 'all' ? null : FILTER_ROLES[filter];
  return state.units
    .filter((u) => u.hp > 0 && (civId === null || u.civId === civId) && (roles === null || roles.has(u.role)))
    .sort(byPriority)
    .map((u) => u.id);
}

/** Why Next, Prev or a filter chip left the camera where it was. */
export function emptyRosterMessage(filter: FollowFilter, allCities: boolean): string {
  return allCities
    ? `No city has any ${FILTER_NOUN[filter]} on the move right now.`
    : `Your city has no ${FILTER_NOUN[filter]} on the move right now.`;
}

/** How close Street zoom goes: near enough to read a vehicle, with the street around it still in view. */
export const STREET_ZOOM = 5;
/** Where Street zoom goes back to when it was switched on from close up. */
const CITY_ZOOM = 1.38;
/** Lowest height the camera looks at (X-Ray trains run below the ground). */
const DEEPEST_Y = -12;

const TRANSIT_MODE_NAME: Record<TransitMode, string> = {
  bus: 'Bus',
  tour_bus: 'Tour bus',
  tram: 'Tram',
  metro: 'Metro',
  el_rail: 'Elevated rail',
  rail: 'Rail',
  freight_rail: 'Freight rail',
  ferry: 'Ferry',
  water_taxi: 'Water taxi',
  hsr: 'Bullet train',
  gondola: 'Gondola',
};
const AERIAL_KIND_NAME: Record<AerialLineKind, string> = {
  gondola: 'Gondola',
  cable_car: 'Cable car',
  funicular: 'Funicular',
};

export class FollowCamController {
  public target: FollowTarget | null = null;
  /** Click-picked car/pedestrian from the 3D dynamic layer (no sim unit behind it). */
  public procedural: ProceduralFollowTarget | null = null;
  /** The filter chip in use. Set it through `selectFilter`; letting go of the camera clears it. */
  public filter: FollowFilter = 'all';
  /** Next and Prev visit other cities too. */
  public allCities = false;
  /** Ride the vehicle that is drawn, not the sim's own: X-Ray draws its trains from the timetable. */
  public preferDrawn = false;
  private tracker: ProceduralTracker | null = null;
  private lineSampler: LineSampler | null = null;
  private unitHeight: UnitHeight | null = null;
  private ride: LineRide | null = null;
  private endNotice: string | null = null;
  /** Where the followed unit was last seen, so the camera moves on to the nearest one when it retires. */
  private lastX = 0;
  private lastZ = 0;
  private hasLast = false;
  private street = false;
  private zoomBack = CITY_ZOOM;
  /** Zoom being eased to, or null when there; `zoomSeen` is what this class last left the camera at. */
  private zoomGoal: number | null = null;
  private zoomSeen = 0;
  private paused = false;

  public get isActive(): boolean {
    return this.target !== null || this.procedural !== null;
  }

  public stop(): void {
    this.target = null;
    this.procedural = null;
    this.ride = null;
    this.hasLast = false;
    this.filter = 'all';
    this.street = false;
    this.zoomGoal = null;
  }

  public setProceduralTracker(fn: ProceduralTracker | null): void {
    this.tracker = fn;
  }

  /** Where the renderer draws a line's vehicle (null: no renderer, the ride moves along the route by itself). */
  public setLineSampler(fn: LineSampler | null): void {
    this.lineSampler = fn;
  }

  /** The height sim units are drawn at, so one on a hill or a viaduct stays centred from close up. */
  public setUnitHeight(fn: UnitHeight | null): void {
    this.unitHeight = fn;
  }

  /** What a ride is following right now ('none' when nothing is being ridden, or the line has stopped). */
  public get rideSource(): RideSource {
    return this.ride?.source ?? 'none';
  }

  /** Why the last ride ended by itself, once. */
  public takeEndNotice(): string | null {
    const notice = this.endNotice;
    this.endNotice = null;
    return notice;
  }

  /**
   * Rides a transit or aerial line: its own sim vehicle, else the one drawn from the timetable, else its route.
   * Returns 'none', leaving the camera on whatever it was following, when there is nothing to ride (`whyNoRide`).
   */
  public followLine(state: WorldContext, lineId: string): RideSource {
    const ride = new LineRide(lineId, 0);
    if (!ride.step(state, this.lineSampler, this.unitHeight, 0, 0, this.preferDrawn) || ride.source === 'none') return 'none';
    this.procedural = null;
    this.target = { kind: 'transit_line', lineId, vehicleIdx: 0 };
    this.ride = ride;
    this.endNotice = null;
    return ride.source;
  }

  /** Plain words for why `followLine` found nothing to ride. */
  public whyNoRide(state: WorldContext, lineId: string): string {
    const aerial = findAerialLine(state, lineId);
    if (aerial) {
      const service = aerialService(aerial, state.tiles);
      if (service === 'building') return `${aerial.name} is still being built. You can ride it once both stations are finished.`;
      if (service === 'no-power') return `${aerial.name} has no power. Connect both stations to electricity to ride it.`;
    }
    const line = findTransitLine(state, lineId);
    if (!line) return 'That line was removed.';
    return `${this.lineName(line)} has no connected route, so nothing runs on it. Join its stops up to ride it.`;
  }

  private lineName(line: TransitLine): string {
    return line.name ?? `${TRANSIT_MODE_NAME[line.mode]} line`;
  }

  /**
   * The X-Ray button on the card while riding a line: 'enter' for a line with tunnels, 'leave' to come back up, null
   * when there is nothing underground to see.
   */
  public xrayOffer(state: WorldContext, inXray: boolean): 'enter' | 'leave' | null {
    if (this.target?.kind !== 'transit_line') return null;
    if (inXray) return 'leave';
    const line = findTransitLine(state, this.target.lineId);
    return line && lineUsesTunnels(line, state.tiles) ? 'enter' : null;
  }

  /** Lock onto a picked 3D car/pedestrian. */
  public followProcedural(hit: { kind: string; x: number; y: number; z: number }): void {
    this.target = null;
    this.ride = null;
    const ox = Math.floor(hit.x);
    const oz = Math.floor(hit.z);
    const storySeed = ox * 257 + oz * 17 + hit.kind.length * 41;
    this.procedural = {
      kind: hit.kind,
      x: hit.x,
      y: hit.y,
      z: hit.z,
      speed: 0,
      vx: 0,
      vz: 0,
      prevDt: 0,
      lostSec: 0,
      ageSec: 0,
      storySeed,
      originX: hit.x,
      originZ: hit.z,
    };
  }

  /** Lock onto a specific sim unit (e.g., hunter, fishing boat, freight truck, bus). */
  public followUnit(unitId: number): void {
    this.procedural = null;
    this.ride = null;
    this.hasLast = false;
    this.target = { kind: 'unit', unitId };
  }

  /** The unit the camera is on: the one followed, or the vehicle a ride is on. */
  private currentUnitId(): number | null {
    if (this.procedural || !this.target) return null;
    return this.target.kind === 'unit' ? this.target.unitId : (this.ride?.unitId ?? null);
  }

  private stepProcedural(dt: number): boolean {
    const p = this.procedural;
    if (!p) return false;
    // A zero/negative frame time (stale rAF timestamp) would turn the velocity filter below backwards: skip it.
    if (!(dt > 0)) return true;
    p.ageSec += dt;
    // The instances we can see were placed by the last render, i.e. moved over the previous frame's dt. Using this
    // frame's dt instead overshot after a hitch (16 ms then 100 ms: ~0.8 tile at 10 tiles/s) and could latch onto
    // the next carriage of a train.
    const h = p.prevDt > 0 ? p.prevDt : dt;
    p.prevDt = dt;
    // Search where it should be now, not where it was: in a queue of identical cars the nearest instance to the
    // old spot is often the car behind.
    const px = p.x + p.vx * h;
    const pz = p.z + p.vz * h;
    const found = this.tracker ? this.tracker(p.kind, px, pz) : null;
    if (found) {
      const idt = 1 / Math.max(0.005, h);
      const k = Math.min(1, dt * 4);
      p.vx += ((found.x - p.x) * idt - p.vx) * k;
      p.vz += ((found.z - p.z) * idt - p.vz) * k;
      p.speed = Math.hypot(p.vx, p.vz);
      p.x = found.x;
      p.y = found.y;
      p.z = found.z;
      p.lostSec = 0;
    } else {
      // Dead-reckon while unmatched, so the search window keeps up with a fast vehicle across missed frames.
      p.x = px;
      p.z = pz;
      p.lostSec += dt;
      if (p.lostSec > 1.2) {
        this.stop(); // despawned / culled: release the camera
        return false;
      }
    }
    return true;
  }

  public pickTarget(state: WorldContext, nearCoord?: Coord): FollowTarget | null {
    this.procedural = null;
    const alive = state.units.filter((u) => u.hp > 0);
    if (alive.length === 0) {
      const lines = state.transitLines.filter((l) => l.path && l.path.length >= 2);
      const own = lines.filter((l) => l.civId === state.chosenCivId);
      for (const l of own.length > 0 ? own : lines) if (this.followLine(state, l.id) !== 'none') return this.target;
      return null;
    }

    if (nearCoord) {
      const near = alive
        .filter((u) => Math.hypot(u.x - (nearCoord.x + 0.5), u.y - (nearCoord.y + 0.5)) <= 2.2)
        .sort(
          (a, b) =>
            Math.hypot(a.x - (nearCoord.x + 0.5), a.y - (nearCoord.y + 0.5)) -
            Math.hypot(b.x - (nearCoord.x + 0.5), b.y - (nearCoord.y + 0.5))
        )[0];
      if (near) {
        this.followUnit(near.id);
        return this.target;
      }
    }

    const sorted = [...alive].sort(
      (a, b) => (a.civId === state.chosenCivId ? 0 : 1) - (b.civId === state.chosenCivId ? 0 : 1) || byPriority(a, b)
    );
    this.followUnit(sorted[0].id);
    return this.target;
  }

  /**
   * Step to another unit, one way or the other: the player's own unless All cities is on, and only what the filter
   * lets through. A rival's is otherwise only followed by clicking it. Returns null, leaving the camera where it is,
   * when there is none (`emptyRosterMessage`).
   */
  public cycleTarget(
    state: WorldContext,
    delta: 1 | -1 = 1,
    opts: { filter?: FollowFilter; civId?: number | null } = {}
  ): FollowTarget | null {
    const civId = opts.civId !== undefined ? opts.civId : this.allCities ? null : state.chosenCivId;
    const roster = followRoster(state, opts.filter ?? this.filter, civId);
    if (roster.length === 0) return null;
    const current = this.currentUnitId();
    const at = current === null ? -1 : roster.indexOf(current);
    const next = at >= 0 ? (at + delta + roster.length) % roster.length : delta > 0 ? 0 : roster.length - 1;
    this.followUnit(roster[next]);
    return this.target;
  }

  /**
   * Uses a filter chip. The camera moves to the first match unless it is already on one. 'empty' means nothing
   * matches: the filter and the target stay as they were.
   */
  public selectFilter(state: WorldContext, filter: FollowFilter): 'kept' | 'moved' | 'empty' {
    if (filter === 'all') {
      this.filter = filter;
      return 'kept';
    }
    const roster = followRoster(state, filter, this.allCities ? null : state.chosenCivId);
    if (roster.length === 0) return 'empty';
    this.filter = filter;
    const current = this.currentUnitId();
    if (current !== null && roster.includes(current)) return 'kept';
    this.followUnit(roster[0]);
    return 'moved';
  }

  /** The followed unit, or once it has gone the nearest one Next could have reached; null when there is none. */
  private liveUnit(state: WorldContext): UnitAgent | null {
    return this.resolveTargetUnit(state) ?? (this.moveOn(state) ? this.resolveTargetUnit(state) : null);
  }

  private moveOn(state: WorldContext): boolean {
    const civId = this.allCities ? null : state.chosenCivId;
    let roster = followRoster(state, this.filter, civId);
    if (roster.length === 0) roster = followRoster(state, 'all', state.chosenCivId);
    if (roster.length === 0) return false;
    let next = roster[0];
    if (this.hasLast) {
      const ids = new Set(roster);
      let best = Infinity;
      for (const u of state.units) {
        if (!ids.has(u.id)) continue;
        const d = Math.hypot(u.x - this.lastX, u.y - this.lastZ);
        if (d < best) {
          best = d;
          next = u.id;
        }
      }
    }
    this.followUnit(next);
    return true;
  }

  public resolveTargetUnit(state: WorldContext): UnitAgent | null {
    if (!this.target || this.target.kind !== 'unit') return null;
    const exact = state.units.find(
      (cand) => cand.id === (this.target as { kind: 'unit'; unitId: number }).unitId && cand.hp > 0
    );
    return exact ?? null;
  }

  public getWorldCoord(state: WorldContext): { x: number; y: number } | null {
    if (!this.target) return null;
    if (this.target.kind === 'unit') {
      const u = this.liveUnit(state);
      return u ? { x: u.x, y: u.y } : null;
    }
    return this.ride ? { x: this.ride.x, y: this.ride.z } : null;
  }

  /** Eases the camera so that world point (x, y, z) sits in the middle of the view. */
  private lookAt(cam: CameraState, x: number, y: number, z: number, rate: number, dt: number): void {
    const rot = getCameraRotation(cam);
    const [gx, gz] = groundPointUnder(x, y, z, rot, DEEPEST_Y);
    const [rx, ry] = worldToViewGrid(gx, gz, rot);
    const alpha = Math.min(1, 1 - Math.exp(-rate * Math.max(0.01, dt)));
    cam.x += ((rx - ry) * 24 - cam.x) * alpha;
    cam.y += ((rx + ry) * 12 - cam.y) * alpha;
  }

  /** Zoomed in to the street, or on the way there. */
  public get streetZoom(): boolean {
    return this.street;
  }

  /**
   * Street zoom on the followed target, and back to the zoom you had. It glides there (`instant` cuts, for reduced
   * motion). Zooming by hand switches it off. Returns whether it is on now.
   */
  public toggleStreetZoom(cam: CameraState, instant = false): boolean {
    const close = clampZoom(STREET_ZOOM);
    // Part way through our own glide the zoom is nobody's choice: keep the one to go back to
    const gliding = this.zoomGoal !== null && cam.zoom === this.zoomSeen;
    if (!this.street && !gliding) this.zoomBack = cam.zoom < close * 0.8 ? cam.zoom : CITY_ZOOM;
    this.street = !this.street;
    this.zoomGoal = this.street ? close : clampZoom(this.zoomBack);
    if (instant) {
      cam.zoom = this.zoomGoal;
      this.zoomGoal = null;
    }
    this.zoomSeen = cam.zoom;
    return this.street;
  }

  private stepZoom(cam: CameraState, dt: number): void {
    if (!this.street && this.zoomGoal === null) return;
    if (cam.zoom !== this.zoomSeen) {
      // The wheel, a pinch or a key: the player's zoom wins
      this.street = false;
      this.zoomGoal = null;
      return;
    }
    if (this.zoomGoal === null) return;
    const left = Math.log(this.zoomGoal / cam.zoom);
    if (Math.abs(left) < 0.002) {
      cam.zoom = this.zoomGoal;
      this.zoomGoal = null;
    } else {
      cam.zoom *= Math.exp(left * (1 - Math.exp(-5 * Math.max(0, dt))));
    }
    this.zoomSeen = cam.zoom;
  }

  /**
   * Keeps the camera on the target for one frame of `dt` seconds. `rideDt` is the game time that passed in it (0 while
   * paused), which is all that moves a ride along an undrawn line. Returns false when there is nothing to follow.
   */
  public updateCamera(cam: CameraState, state: WorldContext, dt: number, rideDt = dt): boolean {
    if (this.paused) return false;
    if (this.procedural) {
      if (!this.stepProcedural(rideDt)) return false;
      const p = this.procedural;
      this.lookAt(cam, p.x, Math.max(0, p.y), p.z, 9, dt);
      this.stepZoom(cam, dt);
      return true;
    }
    if (!this.target) return false;
    let x: number;
    let y: number;
    let z: number;
    if (this.target.kind === 'unit') {
      const u = this.liveUnit(state);
      if (!u) {
        this.stop();
        this.endNotice = 'It finished its trip, and nothing else in your city is on the move, so the camera let go.';
        return false;
      }
      this.lastX = x = u.x;
      this.lastZ = z = u.y;
      this.hasLast = true;
      y = this.unitHeight ? this.unitHeight(u) : 0;
    } else {
      if (this.ride?.lineId !== this.target.lineId) this.ride = new LineRide(this.target.lineId, this.target.vehicleIdx);
      const ride = this.ride;
      if (!ride.step(state, this.lineSampler, this.unitHeight, dt, rideDt, this.preferDrawn)) {
        this.stop();
        this.endNotice = 'The line you were riding was removed, so the camera let go.';
        return false;
      }
      x = ride.x;
      y = ride.y;
      z = ride.z;
    }
    const edge = MAP_SIZE - 0.5;
    this.lookAt(cam, Math.max(0.5, Math.min(edge, x)), y, Math.max(0.5, Math.min(edge, z)), 7, dt);
    this.stepZoom(cam, dt);
    return true;
  }

  private renderLifeStoryHtml(story: CitizenLifeStory, extraHtml = ''): string {
    const toneColor =
      story.topFeedbackKind === 'complaint'
        ? '#f87171'
        : story.topFeedbackKind === 'praise'
          ? '#34d399'
          : '#93c5fd';
    const homeSuffix =
      story.homeCoord && !story.homeLabel.includes(`(${story.homeCoord.x},`) ? ` (${story.homeCoord.x}, ${story.homeCoord.y})` : '';
    const workSuffix =
      story.workCoord && !story.workLabel.includes(`(${story.workCoord.x},`) ? ` (${story.workCoord.x}, ${story.workCoord.y})` : '';
    const homeBtn = story.homeCoord
      ? `<button type="button" class="mini-btn" data-story-jump="${story.homeCoord.x},${story.homeCoord.y}" title="Jump to Home">🏠 ${esc(story.homeLabel)}${homeSuffix}</button>`
      : `<span>🏠 <strong>${esc(story.homeLabel)}</strong></span>`;
    const workBtn = story.workCoord
      ? `<button type="button" class="mini-btn" data-story-jump="${story.workCoord.x},${story.workCoord.y}" title="Jump to Workplace/Target">💼 ${esc(story.workLabel)}${workSuffix}</button>`
      : `<span>💼 <strong>${esc(story.workLabel)}</strong></span>`;
    const scheduleChips: string[] = [];
    if (story.dayPhaseLabel) scheduleChips.push(`<span class="story-chip">${esc(story.dayPhaseLabel)}</span>`);
    if (story.transitModeBadge) scheduleChips.push(`<span class="story-chip">${esc(story.transitModeBadge)}</span>`);
    if (story.commuteEstimateMin !== undefined) {
      scheduleChips.push(`<span class="story-chip">⏱️ ~${esc(String(story.commuteEstimateMin))} min trip</span>`);
    }
    const scheduleHtml =
      scheduleChips.length > 0 ? `<div class="story-schedule-row">${scheduleChips.join(' ')}</div>` : '';
    const bottleneckHtml =
      story.bottleneckCoord && story.bottleneckLabel
        ? `<div class="story-bottleneck"><button type="button" class="mini-btn story-bottleneck-btn" data-story-jump="${story.bottleneckCoord.x},${story.bottleneckCoord.y}" title="Jump to congested bottleneck">🚦 ${esc(story.bottleneckLabel)}</button></div>`
        : '';
    return `
      <div class="story-header">
        <strong>${esc(story.roleIcon)} ${esc(story.name)}</strong>
        <span class="story-role">${esc(story.roleLabel)} · ${esc(story.realmName)}</span>
        <span class="story-mood">${esc(story.moodEmoji)} ${esc(story.moodLabel)}</span>
      </div>
      ${scheduleHtml}
      <div class="story-places">${homeBtn} <span class="story-arrow" aria-hidden="true">→</span> ${workBtn}</div>
      <div>${esc(story.routeSummary)}</div>
      <div>${esc(story.activityLine)}</div>
      ${bottleneckHtml}
      ${extraHtml}
      <div class="story-feedback" style="border-left:3px solid ${toneColor};padding-left:6px;margin-top:4px;">
        <div><strong>${story.topFeedbackKind === 'complaint' ? '🗯️ Top Complaint' : story.topFeedbackKind === 'praise' ? '💚 Civic Praise' : '📝 Field Note'}: ${esc(story.topFeedbackTitle)}</strong></div>
        <div>${esc(story.topFeedbackDetail)}</div>
        ${story.actionTip ? `<div style="opacity:0.85;"><em>Tip: ${esc(story.actionTip)}</em></div>` : ''}
      </div>
    `;
  }

  /** The follow card's text. `underground` is true while the X-Ray view is open. */
  public describeCommuteDiary(state: WorldContext, underground = false): { title: string; html: string } {
    if (this.procedural) {
      const p = this.procedural;
      const story = buildProceduralCitizenLifeStory(state, {
        kind: p.kind,
        x: p.x,
        z: p.z,
        speed: p.speed,
        ageSec: p.ageSec,
        storySeed: p.storySeed,
        originX: p.originX,
        originZ: p.originZ,
      });
      return {
        title: `${story.roleIcon} ${story.name} · ${story.roleLabel} (${Math.floor(p.ageSec)}s)`,
        html: this.renderLifeStoryHtml(story),
      };
    }
    if (!this.target) {
      return { title: '🎥 Follow-Cam Inactive', html: '<div>Click any commuter, hunter, fishing boat, or press Shift+F to follow.</div>' };
    }
    if (this.target.kind === 'unit') {
      const u = this.resolveTargetUnit(state);
      if (!u) {
        return { title: '🎥 Reacquiring Target…', html: '<div>Target finished its route. Click Next to jump.</div>' };
      }
      const story = buildUnitLifeStory(state, u);
      const line = u.lineId ? state.transitLines.find((l) => l.id === u.lineId) : undefined;
      return {
        title: `${story.roleIcon} ${story.name} · ${story.roleLabel} #${u.id}`,
        html: this.renderLifeStoryHtml(
          story,
          line ? `<div>Transit Line: <strong>${esc(line.name ?? line.mode.toUpperCase())}</strong> (${line.riders} riders)</div>` : ''
        ),
      };
    }
    const line = findTransitLine(state, this.target.lineId);
    if (line) return this.describeRide(state, line, underground);
    const aerial = findAerialLine(state, this.target.lineId);
    if (aerial) return this.describeAerialRide(state, aerial, underground);
    return { title: '🎥 Line removed', html: '<div>This line no longer runs.</div>' };
  }

  private describeRide(state: WorldContext, line: TransitLine, underground: boolean): { title: string; html: string } {
    const fleet = line.fleetSize ?? 1;
    const notes: string[] = [];
    const tunnels = lineUsesTunnels(line, state.tiles);
    const hasMountainBore = line.path?.some((c) => Boolean(state.tiles[c.y]?.[c.x]?.tunnelTube)) ?? false;
    if (this.rideSource === 'none') {
      notes.push('Nothing is running on this line right now, so the camera is waiting here.');
    } else if (underground) {
      if (!tunnels) notes.push("You're looking underground, and this line runs above it. Leave X-Ray to see its vehicles.");
    } else if (isUndergroundOnlyLine(line, state.tiles)) {
      notes.push("This line runs underground, so its trains can't be seen from up here. Press X-Ray to ride along in the tunnel.");
    } else if (tunnels) {
      notes.push('Part of this line runs in a tunnel. Press X-Ray to see its trains down there.');
    } else if (hasMountainBore) {
      notes.push('Trains passing through a mountain bore travel inside the hill between portals.');
    } else if (this.rideSource === 'path') {
      notes.push("The map doesn't draw a vehicle for this line, so the camera moves along its route instead.");
    }
    return {
      title: `🎥 Riding ${this.lineName(line)}`,
      html:
        `<div>${esc(TRANSIT_MODE_NAME[line.mode])} · <strong>${Math.round(line.riders)}</strong> riders · ` +
        `<strong>${fleet}</strong> ${fleet === 1 ? 'vehicle' : 'vehicles'}</div>` +
        notes.map((n) => `<div class="ride-note">${esc(n)}</div>`).join(''),
    };
  }

  private describeAerialRide(state: WorldContext, line: AerialTransitLine, underground: boolean): { title: string; html: string } {
    const note =
      aerialService(line, state.tiles) !== 'running'
        ? this.whyNoRide(state, line.id)
        : underground
          ? "You're looking underground, and this line runs above it. Leave X-Ray to see its cabins."
          : line.windHold
            ? 'Strong wind has stopped the cabins. They move again when it passes.'
            : '';
    return {
      title: `🎥 Riding ${line.name}`,
      html:
        `<div>${esc(AERIAL_KIND_NAME[line.kind])} · <strong>${Math.round(line.riders ?? 0)}</strong> riders · ` +
        `<strong>${line.cabins}</strong> cabins</div>` +
        (note ? `<div class="ride-note">${esc(note)}</div>` : ''),
    };
  }
}
