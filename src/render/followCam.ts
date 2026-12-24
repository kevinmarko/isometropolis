import {
  CameraState,
  Coord,
  FollowTarget,
  MAP_SIZE,
  TILE_H,
  TILE_W,
  UnitAgent,
  WorldContext,
} from '../types.ts';
import { getCameraRotation, rotateGridCoord } from './isoMath.ts';
import { towardCameraDir, worldToViewGrid } from '../render3d/isoCamera.ts';
import { buildProceduralCitizenLifeStory, buildUnitLifeStory } from '../sim/citizenLifeStory.ts';
import type { CitizenLifeStory } from '../types.ts';

/** cot(30 deg): horizontal run of the iso view ray per unit of height. */
const VIEW_RAY_RUN = Math.sqrt(3);

/**
 * Ground-plane (Y=0) point whose screen position matches world point (x, y, z) at heading `rot`. The camera's
 * look target lives on Y=0, so centring on an elevated car (bridge deck, hill) must slide back along the view ray.
 */
export function groundPointUnder(x: number, y: number, z: number, rot: number): [number, number] {
  const [dx, dz] = towardCameraDir(rot);
  const k = (Math.max(0, y) * VIEW_RAY_RUN) / Math.SQRT2;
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

export class FollowCamController {
  public target: FollowTarget | null = null;
  /** Click-picked car/pedestrian from the 3D dynamic layer (no sim unit behind it). */
  public procedural: ProceduralFollowTarget | null = null;
  private tracker: ProceduralTracker | null = null;
  private paused = false;

  public get isActive(): boolean {
    return this.target !== null || this.procedural !== null;
  }

  public stop(): void {
    this.target = null;
    this.procedural = null;
  }

  public setProceduralTracker(fn: ProceduralTracker | null): void {
    this.tracker = fn;
  }

  /** Lock onto a picked 3D car/pedestrian. */
  public followProcedural(hit: { kind: string; x: number; y: number; z: number }): void {
    this.target = null;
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
    this.target = { kind: 'unit', unitId };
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
        this.procedural = null; // despawned / culled: release the camera
        return false;
      }
    }
    return true;
  }

  public pickTarget(state: WorldContext, nearCoord?: Coord): FollowTarget | null {
    this.procedural = null;
    const alive = state.units.filter((u) => u.hp > 0);
    if (alive.length === 0) {
      const routedLine = state.transitLines.find((l) => l.civId === state.chosenCivId && l.path && l.path.length >= 2)
        ?? state.transitLines.find((l) => l.path && l.path.length >= 2);
      if (routedLine) {
        this.target = { kind: 'transit_line', lineId: routedLine.id, vehicleIdx: 0 };
        return this.target;
      }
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
        this.target = { kind: 'unit', unitId: near.id };
        return this.target;
      }
    }

    const sorted = [...alive].sort((a, b) => {
      const ac = a.civId === state.chosenCivId ? 0 : 1;
      const bc = b.civId === state.chosenCivId ? 0 : 1;
      if (ac !== bc) return ac - bc;
      const ai = PRIORITY_ROLES.indexOf(a.role);
      const bi = PRIORITY_ROLES.indexOf(b.role);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });
    this.target = { kind: 'unit', unitId: sorted[0].id };
    return this.target;
  }

  /**
   * Step to another of the player's own units. A rival's is only followed by clicking it. Returns null, leaving the
   * camera where it is, when nothing of yours is on the move.
   */
  public cycleTarget(state: WorldContext, delta = 1): FollowTarget | null {
    const candidates = state.units.filter((u) => u.hp > 0 && u.civId === state.chosenCivId);
    if (candidates.length === 0) return null;
    this.procedural = null;
    candidates.sort((a, b) => {
      const ai = PRIORITY_ROLES.indexOf(a.role);
      const bi = PRIORITY_ROLES.indexOf(b.role);
      const pDiff = (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      return pDiff !== 0 ? pDiff : a.id - b.id;
    });
    const realIdx =
      this.target?.kind === 'unit'
        ? candidates.findIndex((u) => u.id === (this.target as { kind: 'unit'; unitId: number }).unitId)
        : -1;
    const nextIdx =
      realIdx >= 0
        ? (realIdx + delta + candidates.length) % candidates.length
        : 0;
    this.target = { kind: 'unit', unitId: candidates[nextIdx].id };
    return this.target;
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
      const u = this.resolveTargetUnit(state);
      if (!u) {
        if (!this.pickTarget(state)) return null;
        const next = this.resolveTargetUnit(state);
        return next ? { x: next.x, y: next.y } : null;
      }
      return { x: u.x, y: u.y };
    }
    const exactLine = state.transitLines.find(
      (l) => l.id === (this.target as { kind: 'transit_line'; lineId: string }).lineId
    );
    if (!exactLine?.path || exactLine.path.length === 0) return exactLine?.from ?? null;
    const pt = exactLine.path[Math.floor((Date.now() / 600) % exactLine.path.length)];
    return pt ? { x: pt.x + 0.5, y: pt.y + 0.5 } : exactLine.from;
  }

  public updateCamera(cam: CameraState, state: WorldContext, dt: number): boolean {
    if (this.procedural && !this.paused) {
      if (!this.stepProcedural(dt)) return false;
      const rot = getCameraRotation(cam);
      const p = this.procedural;
      const [gx, gz] = groundPointUnder(p.x, p.y, p.z, rot);
      const [rx, ry] = worldToViewGrid(gx, gz, rot);
      const alpha = Math.min(1, 1 - Math.exp(-9 * Math.max(0.01, dt)));
      cam.x += ((rx - ry) * 24 - cam.x) * alpha;
      cam.y += ((rx + ry) * 12 - cam.y) * alpha;
      return true;
    }
    if (!this.target || this.paused) return false;
    const pos = this.getWorldCoord(state);
    if (!pos) return false;
    const tx = Math.max(0, Math.min(MAP_SIZE - 1, pos.x - 0.5));
    const ty = Math.max(0, Math.min(MAP_SIZE - 1, pos.y - 0.5));
    const rot = getCameraRotation(cam);
    const { rx, ry } = rotateGridCoord(tx, ty, rot);
    const targetCamX = (rx - ry) * (TILE_W / 2);
    const targetCamY = (rx + ry + 1) * (TILE_H / 2);
    const alpha = Math.min(1, 1 - Math.exp(-7 * Math.max(0.01, dt)));
    cam.x += (targetCamX - cam.x) * alpha;
    cam.y += (targetCamY - cam.y) * alpha;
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
    return `
      <div class="story-header">
        <strong>${esc(story.roleIcon)} ${esc(story.name)}</strong>
        <span class="story-role">${esc(story.roleLabel)} · ${esc(story.realmName)}</span>
        <span class="story-mood">${esc(story.moodEmoji)} ${esc(story.moodLabel)}</span>
      </div>
      <div class="story-places">${homeBtn} ${workBtn}</div>
      <div>${esc(story.routeSummary)}</div>
      <div>${esc(story.activityLine)}</div>
      ${extraHtml}
      <div class="story-feedback" style="border-left:3px solid ${toneColor};padding-left:6px;margin-top:4px;">
        <div><strong>${story.topFeedbackKind === 'complaint' ? '🗯️ Top Complaint' : story.topFeedbackKind === 'praise' ? '💚 Civic Praise' : '📝 Field Note'}: ${esc(story.topFeedbackTitle)}</strong></div>
        <div>${esc(story.topFeedbackDetail)}</div>
        ${story.actionTip ? `<div style="opacity:0.85;"><em>Tip: ${esc(story.actionTip)}</em></div>` : ''}
      </div>
    `;
  }

  public describeCommuteDiary(state: WorldContext): { title: string; html: string } {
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
    const line = state.transitLines.find(
      (l) => l.id === (this.target as { kind: 'transit_line'; lineId: string }).lineId
    );
    return {
      title: `🎥 ${line?.name ?? 'Transit Corridor'}`,
      html: line
        ? `<div>Mode: <strong>${esc(line.mode.toUpperCase())}</strong> · Riders: <strong>${line.riders}</strong> · Fleet: <strong>${line.fleetSize ?? 1}</strong></div>`
        : '<div>Transit line inactive.</div>',
    };
  }
}
