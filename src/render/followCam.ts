import { getDistrictForTile } from '../sim/districts.ts';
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

const PRIORITY_ROLES: ReadonlyArray<UnitAgent['role']> = [
  'train',
  'freight_train',
  'tram',
  'bus',
  'ferry',
  'fire_engine',
  'medic_cart',
  'cargo_ship',
  'airship',
  'trader',
];

export class FollowCamController {
  public target: FollowTarget | null = null;
  private paused = false;

  public get isActive(): boolean {
    return this.target !== null;
  }

  public stop(): void {
    this.target = null;
  }

  public pickTarget(state: WorldContext, nearCoord?: Coord): FollowTarget | null {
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

  public cycleTarget(state: WorldContext, delta = 1): FollowTarget | null {
    const candidates = state.units.filter((u) => u.hp > 0);
    if (candidates.length === 0) return this.pickTarget(state);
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

  public describeCommuteDiary(state: WorldContext): { title: string; html: string } {
    if (!this.target) {
      return { title: '🎥 Follow-Cam Inactive', html: '<div>Select a moving vehicle or unit and press Shift+F.</div>' };
    }
    if (this.target.kind === 'unit') {
      const u = this.resolveTargetUnit(state);
      if (!u) {
        return { title: '🎥 Reacquiring Target…', html: '<div>Target finished its route. Click Next to jump.</div>' };
      }
      const civ = state.getCiv(u.civId);
      const gx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.x)));
      const gy = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.y)));
      const t = state.tiles[gy]?.[gx];
      const district = t ? getDistrictForTile(state, t) : undefined;
      const line = u.lineId ? state.transitLines.find((l) => l.id === u.lineId) : undefined;
      const label = u.role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      const dist = Math.hypot(u.tx - u.x, u.ty - u.y).toFixed(1);
      return {
        title: `🎥 ${label} #${u.id}`,
        html: `
          <div>Realm: <strong>${civ?.name ?? 'Wild'}</strong> · State: <strong>${u.state}</strong></div>
          <div>Grid: <strong>(${gx}, ${gy})</strong>${district ? ` · Ward: <strong>${district.name}</strong>` : ''}</div>
          <div>Dest: <strong>(${Math.floor(u.tx)}, ${Math.floor(u.ty)})</strong> · Rem: <strong>${dist} tiles</strong></div>
          ${t ? `<div>Traffic: <strong>${t.trafficLoad ?? 0}%</strong> · Cond: <strong>${t.roadCondition ?? 100}%</strong> · Noise: <strong>${t.noiseLevel ?? 0} dB</strong></div>` : ''}
          ${line ? `<div>Route: <strong>${line.name ?? line.mode.toUpperCase()}</strong> (${line.riders} riders)</div>` : ''}
        `,
      };
    }
    const line = state.transitLines.find(
      (l) => l.id === (this.target as { kind: 'transit_line'; lineId: string }).lineId
    );
    return {
      title: `🎥 ${line?.name ?? 'Transit Corridor'}`,
      html: line
        ? `<div>Mode: <strong>${line.mode.toUpperCase()}</strong> · Riders: <strong>${line.riders}</strong> · Fleet: <strong>${line.fleetSize ?? 1}</strong></div>`
        : '<div>Transit line inactive.</div>',
    };
  }
}
