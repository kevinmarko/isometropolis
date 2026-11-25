/**
 * Live UnitAgent & continuous TransitLine rolling stock, trams, buses, vessels, wakes,
 * and curved night light trails for DynamicLayer3D.
 */
import { MAP_SIZE, Tile, TransitLine, UnitAgent, UnitRole } from '../../types.ts';
import type { WorldState } from '../../sim/engine.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { WATER_Y, isWaterTile } from '../coords3d.ts';
import { getBridgeSpanInfo } from '../roads/splines.ts';
import { ArchetypeId, DynamicEmitter, LayerHint } from './types.ts';
import {
  HeightSample,
  SplinePath,
  buildFilletedSpline,
  clamp,
  getRightHandLaneOffset,
  sampleWorldHeight,
} from './paths.ts';

interface UnitTrack {
  hx: number;
  hz: number;
  lastX: number;
  lastZ: number;
  lastAnimPhase: number;
  wakeActive: number;
  lastSeenStamp: number;
  /** Circular history of world positions [x0,y0,z0,...] for curved night trails */
  hist: Float32Array;
  histHead: number;
  histCount: number;
  histAccum: number;
}

const ARCH_MAP: Partial<Record<UnitRole, ArchetypeId>> = {
  bus: 'bus',
  tram: 'tram',
  fire_engine: 'fire_engine',
  medic_cart: 'medic_cart',
  sanitation_truck: 'sanitation_truck',
  delivery_van: 'delivery_van',
  ferry: 'ferry',
  cargo_ship: 'cargo_ship',
  boat: 'boat',
  airship: 'airship',
};

function isBlockedWaterBridge(tiles: Tile[][], tx: number, ty: number, strictTowers: boolean): boolean {
  const t = tiles[ty]?.[tx];
  if (!t || !isWaterTile(t)) return true;
  if (
    t.structure === 'dock' ||
    t.structure === 'ferry_terminal' ||
    t.structure === 'cargo_seaport' ||
    t.structure === 'quay' ||
    t.structure === 'sea_fort' ||
    t.structure === 'poseidon_harbor'
  ) {
    return true;
  }
  if (t.structure === 'drawbridge' && !t.drawbridgeOpen) return true;
  if (t.structure === 'bridge' || t.structure === 'rail_bridge') {
    if (t.bridgeKind === 'causeway' || t.bridgeKind === 'wooden_trestle') return true;
    if (strictTowers) {
      if (t.bridgeKind === 'stone_arch') return true;
      const info = getBridgeSpanInfo(tiles, tx, ty);
      if (info.towerIndices.includes(info.indexInSpan)) return true;
      if ((info.isStartShore && info.indexInSpan === 0) || (info.isEndShore && info.indexInSpan === info.spanLen - 1)) {
        return true;
      }
    }
  }
  return false;
}

export function isNavigableWaterForVessel(tiles: Tile[][], wx: number, wz: number): boolean {
  if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
  if (wx < 0 || wx >= MAP_SIZE || wz < 0 || wz >= MAP_SIZE) return false;
  const tx = Math.floor(wx);
  const ty = Math.floor(wz);
  const t = tiles[ty]?.[tx];
  if (!t || !isWaterTile(t)) return false;
  return !isBlockedWaterBridge(tiles, tx, ty, true);
}

function isVesselHullNavigable(
  tiles: Tile[][],
  px: number,
  pz: number,
  dx: number,
  dz: number,
  clearance: number
): boolean {
  if (!isNavigableWaterForVessel(tiles, px, pz)) return false;
  const hLen = Math.hypot(dx, dz) || 1;
  const ndx = dx / hLen;
  const ndz = dz / hLen;
  return (
    isNavigableWaterForVessel(tiles, px + ndx * clearance, pz + ndz * clearance) &&
    isNavigableWaterForVessel(tiles, px - ndx * clearance, pz - ndz * clearance)
  );
}

function findNearestWaterCoord(tiles: Tile[][], cx: number, cy: number): { x: number; y: number } | null {
  const sx = clamp(Math.floor(cx), 0, MAP_SIZE - 1);
  const sy = clamp(Math.floor(cy), 0, MAP_SIZE - 1);
  if (!isBlockedWaterBridge(tiles, sx, sy, true)) return { x: sx, y: sy };
  for (let r = 1; r <= 4; r++) {
    let best: { x: number; y: number } | null = null;
    let bestD2 = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = sx + dx;
        const ny = sy + dy;
        if (nx < 0 || nx >= MAP_SIZE || ny < 0 || ny >= MAP_SIZE) continue;
        if (!isBlockedWaterBridge(tiles, nx, ny, true)) {
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = { x: nx, y: ny };
          }
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function hasWaterLineOfSight(
  tiles: Tile[][],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  strictTowers: boolean
): boolean {
  const dist = Math.hypot(bx - ax, bz - az);
  if (dist < 1e-4) return true;
  const steps = Math.max(2, Math.ceil(dist * 4));
  const rx = -(bz - az) / dist;
  const rz = (bx - ax) / dist;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = ax + (bx - ax) * u;
    const z = az + (bz - az) * u;
    const tx = clamp(Math.floor(x), 0, MAP_SIZE - 1);
    const ty = clamp(Math.floor(z), 0, MAP_SIZE - 1);
    if (isBlockedWaterBridge(tiles, tx, ty, strictTowers)) return false;
    // Check lateral hull clearance (±0.28) so chords don't clip shorelines or piers
    for (const side of [-0.28, 0.28]) {
      const lx = clamp(Math.floor(x + rx * side), 0, MAP_SIZE - 1);
      const lz = clamp(Math.floor(z + rz * side), 0, MAP_SIZE - 1);
      if (isBlockedWaterBridge(tiles, lx, lz, strictTowers)) return false;
    }
  }
  return true;
}

function runWaterAStar(
  tiles: Tile[][],
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  strictTowers: boolean
): Array<readonly [number, number]> | null {
  const N = MAP_SIZE;
  const total = N * N;
  const gScore = new Float32Array(total);
  gScore.fill(1e9);
  const parent = new Int32Array(total);
  parent.fill(-1);
  const closed = new Uint8Array(total);

  // Binary min-heap of [f, idx]
  const heapIdx: number[] = [];
  const heapF: number[] = [];
  const pushHeap = (idx: number, f: number): void => {
    let i = heapIdx.length;
    heapIdx.push(idx);
    heapF.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p] <= f) break;
      heapIdx[i] = heapIdx[p];
      heapF[i] = heapF[p];
      i = p;
    }
    heapIdx[i] = idx;
    heapF[i] = f;
  };
  const popHeap = (): number => {
    const top = heapIdx[0];
    const lastIdx = heapIdx.pop()!;
    const lastF = heapF.pop()!;
    if (heapIdx.length > 0) {
      let i = 0;
      const n = heapIdx.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let sm = i;
        if (l < n && heapF[l] < lastF) sm = l;
        if (r < n && heapF[r] < (sm === i ? lastF : heapF[sm])) sm = r;
        if (sm === i) break;
        heapIdx[i] = heapIdx[sm];
        heapF[i] = heapF[sm];
        i = sm;
      }
      heapIdx[i] = lastIdx;
      heapF[i] = lastF;
    }
    return top;
  };

  const startIdx = sy * N + sx;
  const goalIdx = gy * N + gx;
  gScore[startIdx] = 0;
  pushHeap(startIdx, Math.hypot(gx - sx, gy - sy));

  const dirs: ReadonlyArray<readonly [number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];

  let found = false;
  let expanded = 0;
  while (heapIdx.length > 0 && expanded++ < total) {
    const cur = popHeap();
    if (cur === goalIdx) {
      found = true;
      break;
    }
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % N;
    const cy = (cur / N) | 0;
    const curG = gScore[cur];

    for (let d = 0; d < 8; d++) {
      const [dx, dy, baseCost] = dirs[d];
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= N || ny < 0 || ny >= N) continue;
      const nIdx = ny * N + nx;
      if (closed[nIdx]) continue;
      if (isBlockedWaterBridge(tiles, nx, ny, strictTowers)) continue;
      // Prevent diagonal corner-cutting across land or piers
      if (dx !== 0 && dy !== 0) {
        if (
          isBlockedWaterBridge(tiles, cx + dx, cy, strictTowers) ||
          isBlockedWaterBridge(tiles, cx, cy + dy, strictTowers)
        ) {
          continue;
        }
      }

      // Shoreline clearance penalty so vessels prefer open water away from beaches/quays
      let penalty = 0;
      if (
        !isWaterTile(tiles[ny - 1]?.[nx]) ||
        !isWaterTile(tiles[ny + 1]?.[nx]) ||
        !isWaterTile(tiles[ny]?.[nx - 1]) ||
        !isWaterTile(tiles[ny]?.[nx + 1])
      ) {
        penalty += 2.2;
      }
      const nt = tiles[ny][nx];
      if (nt.structure === 'bridge' || nt.structure === 'rail_bridge') {
        penalty += strictTowers ? 1.5 : 40;
      }

      const ng = curG + baseCost + penalty;
      if (ng < gScore[nIdx]) {
        gScore[nIdx] = ng;
        parent[nIdx] = cur;
        pushHeap(nIdx, ng + Math.hypot(gx - nx, gy - ny));
      }
    }
  }

  if (!found) return null;
  const raw: Array<readonly [number, number]> = [];
  let p = goalIdx;
  while (p !== -1) {
    const px = p % N;
    const py = (p / N) | 0;
    raw.push([px + 0.5, py + 0.5]);
    p = parent[p];
  }
  raw.reverse();
  if (raw.length <= 2) return raw;

  // String-pull / smooth grid path into clean maritime chords
  const smoothed: Array<readonly [number, number]> = [raw[0]];
  let i = 0;
  while (i < raw.length - 1) {
    let farthest = i + 1;
    for (let j = raw.length - 1; j > i + 1; j--) {
      if (hasWaterLineOfSight(tiles, raw[i][0], raw[i][1], raw[j][0], raw[j][1], strictTowers)) {
        farthest = j;
        break;
      }
    }
    smoothed.push(raw[farthest]);
    i = farthest;
  }
  return smoothed;
}

function findWaterRoute(
  tiles: Tile[][],
  from: { x: number; y: number },
  to: { x: number; y: number }
): Array<readonly [number, number]> {
  const s = findNearestWaterCoord(tiles, from.x, from.y);
  const g = findNearestWaterCoord(tiles, to.x, to.y);
  if (!s || !g) return [];
  return (
    runWaterAStar(tiles, s.x, s.y, g.x, g.y, true) ??
    runWaterAStar(tiles, s.x, s.y, g.x, g.y, false) ??
    []
  );
}

function isValidFerryPath(tiles: Tile[][], path: Array<{ x: number; y: number }> | undefined): boolean {
  if (!path || path.length < 2) return false;
  for (let i = 0; i < path.length; i++) {
    const px = path[i].x + 0.5;
    const pz = path[i].y + 0.5;
    if (!isNavigableWaterForVessel(tiles, px, pz)) return false;
    if (i > 0) {
      const prev = path[i - 1];
      if (!hasWaterLineOfSight(tiles, prev.x + 0.5, prev.y + 0.5, px, pz, true)) {
        return false;
      }
    }
  }
  return true;
}

function distToSplineXZ(px: number, pz: number, spl: SplinePath): number {
  let best2 = Infinity;
  const n = spl.count;
  for (let i = 0; i < n - 1; i++) {
    const ax = spl.xs[i];
    const az = spl.zs[i];
    const bx = spl.xs[i + 1];
    const bz = spl.zs[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 1e-6 ? clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1) : 0;
    const cx = ax + dx * t - px;
    const cz = az + dz * t - pz;
    const d2 = cx * cx + cz * cz;
    if (d2 < best2) best2 = d2;
  }
  return Math.sqrt(best2);
}

interface CachedTransitSpline {
  line: TransitLine;
  spline: SplinePath;
  layerHint: LayerHint;
  tintHex: number;
}

const TRAIL_SLOTS = 9;

function parseHexColor(hex: string | undefined, fallback: number): number {
  if (!hex || !hex.startsWith('#')) return fallback;
  const n = Number.parseInt(hex.slice(1), 16);
  return Number.isFinite(n) ? n : fallback;
}

function is3DRenderedUnitRole(role: UnitRole): boolean {
  return (
    role === 'bus' ||
    role === 'tram' ||
    role === 'train' ||
    role === 'freight_train' ||
    role === 'fire_engine' ||
    role === 'medic_cart' ||
    role === 'sanitation_truck' ||
    role === 'delivery_van' ||
    role === 'ferry' ||
    role === 'cargo_ship' ||
    role === 'boat' ||
    role === 'airship'
  );
}

function getUnitLayerHint(u: UnitAgent, t: Tile | undefined): LayerHint {
  if (u.role === 'ferry' || u.role === 'cargo_ship' || u.role === 'boat') return 'water';
  if (u.role === 'airship') return 'air';
  if (u.role === 'train' || u.role === 'freight_train') return 'rail';
  if (u.role === 'tram') return 'surface';
  if (t?.elevatedDeck?.kind === 'highway' && t.structure === 'none') return 'elevated';
  return 'surface';
}

export class TransitManager {
  private readonly unitTracks = new Map<number, UnitTrack>();
  private transitSplines: CachedTransitSpline[] = [];
  private lastLineCount = -1;
  private lastDirtyVersion = -1;
  private lastStateRef: WorldState | null = null;
  private lastTilesRef: unknown = null;
  private frameStamp = 0;

  private readonly sampleOut = new Float64Array(6);
  private readonly carSampleOut = new Float64Array(6);
  private readonly trailPts = new Float32Array(TRAIL_SLOTS * 3);
  private readonly heightScratch: HeightSample = { y: 0, hidden: false };
  private readonly lineUnitCounts = new Map<string, number>();

  public invalidate(): void {
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastDirtyVersion = -1;
  }

  public dispose(): void {
    this.unitTracks.clear();
    this.transitSplines.length = 0;
    this.lineUnitCounts.clear();
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastDirtyVersion = -1;
  }

  private rebuildTransitSplinesIfNeeded(state: WorldState, mesh: TerrainMeshCache): void {
    const lineCount = state.transitLines.length;
    if (
      this.lastStateRef === state &&
      this.lastTilesRef === state.tiles &&
      this.lastDirtyVersion === state.renderDirtyVersion &&
      this.lastLineCount === lineCount
    ) {
      return;
    }
    this.lastStateRef = state;
    this.lastTilesRef = state.tiles;
    this.lastDirtyVersion = state.renderDirtyVersion;
    this.lastLineCount = lineCount;
    this.transitSplines.length = 0;

    const tiles = state.tiles;
    let autoFerryCount = 0;
    for (let i = 0; i < state.transitLines.length; i++) {
      const line = state.transitLines[i];
      // Skip underground metro lines on surface 3D view
      if (line.mode === 'metro') continue;
      // Avoid flooding the bay with duplicate auto-generated dock-to-dock ferry lines
      if (line.mode === 'ferry' && !line.customEdited) {
        autoFerryCount++;
        if (autoFerryCount > 3) continue;
      }

      let pts: Array<readonly [number, number]>;
      if (line.mode === 'ferry') {
        if (isValidFerryPath(tiles, line.path) && line.path) {
          pts = [];
          for (let k = 0; k < line.path.length; k++) {
            pts.push([line.path[k].x + 0.5, line.path[k].y + 0.5]);
          }
        } else {
          // Compute water-only maritime path avoiding dry land, docks, beaches, quays, and bridge piers
          pts = findWaterRoute(tiles, line.from, line.to);
        }
      } else {
        const rawCoords =
          line.path && line.path.length >= 2
            ? line.path
            : [line.from, ...(line.stops ?? []), line.to];
        if (rawCoords.length < 2) continue;
        pts = [];
        for (let k = 0; k < rawCoords.length; k++) {
          pts.push([rawCoords[k].x + 0.5, rawCoords[k].y + 0.5]);
        }
      }
      if (pts.length < 2) continue;

      const layerHint: LayerHint =
        line.mode === 'ferry'
          ? 'water'
          : line.mode === 'el_rail' || line.mode === 'rail' || line.mode === 'freight_rail'
            ? 'rail'
            : 'surface';

      const spl = buildFilletedSpline(pts, mesh, tiles, layerHint, false, line.mode === 'ferry' ? 0.35 : 0.28);
      if (spl.totalLen < 0.5) continue;

      const defaultTint =
        line.mode === 'tram'
          ? i % 2 === 0
            ? 0xe6b333 // yellow/cream streetcar matching ref2
            : 0xb8382f // red/cream streetcar matching ref4
          : line.mode === 'el_rail' || line.mode === 'rail'
            ? 0x2563eb
            : line.mode === 'bus'
              ? 0x0284c7
              : 0x0284c7;

      this.transitSplines.push({
        line,
        spline: spl,
        layerHint,
        tintHex: parseHexColor(line.color, defaultTint),
      });
    }
  }

  public update(
    state: WorldState,
    mesh: TerrainMeshCache,
    dt: number,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter
  ): void {
    this.rebuildTransitSplinesIfNeeded(state, mesh);
    const tiles = state.tiles;
    const cullR2 = cullR <= 0 ? -1 : cullR * cullR;
    const drawTrails = nightFactor > 0.15;
    const stepDt = clamp(dt, 0, 0.1);
    const stamp = ++this.frameStamp;

    this.lineUnitCounts.clear();

    // 1. Live UnitAgents
    for (let i = 0; i < state.units.length; i++) {
      const u = state.units[i];
      if (!is3DRenderedUnitRole(u.role)) continue;

      // Track line occupancy so TransitLine fleet doesn't duplicate live UnitAgents
      if (u.lineId !== undefined) {
        this.lineUnitCounts.set(u.lineId, (this.lineUnitCounts.get(u.lineId) ?? 0) + 1);
      } else if (u.role === 'bus' || u.role === 'tram' || u.role === 'train' || u.role === 'freight_train' || u.role === 'ferry') {
        // Match showcase/sim units spawned with homeX/homeY matching a line's endpoints,
        // even when u.tx/u.ty shifts to intermediate waypoints as sim advances
        for (let li = 0; li < this.transitSplines.length; li++) {
          const ts = this.transitSplines[li];
          const line = ts.line;
          const roleMatch =
            (u.role === 'tram' && line.mode === 'tram') ||
            (u.role === 'bus' && line.mode === 'bus') ||
            (u.role === 'ferry' && line.mode === 'ferry') ||
            (u.role === 'train' && (line.mode === 'rail' || line.mode === 'el_rail')) ||
            (u.role === 'freight_train' && line.mode === 'freight_rail');
          if (!roleMatch) continue;
          const homeAtFrom = Math.hypot(u.homeX - line.from.x, u.homeY - line.from.y) <= 2.5;
          const homeAtTo = Math.hypot(u.homeX - line.to.x, u.homeY - line.to.y) <= 2.5;
          if (!homeAtFrom && !homeAtTo) continue;

          const other = homeAtFrom ? line.to : line.from;
          const destMatchesOther =
            (u.railDestX !== undefined &&
              u.railDestY !== undefined &&
              Math.hypot(u.railDestX - other.x, u.railDestY - other.y) <= 2.5) ||
            Math.hypot(u.tx - other.x, u.ty - other.y) <= 2.5 ||
            distToSplineXZ(u.x, u.y, ts.spline) <= 3.0;
          if (destMatchesOther) {
            this.lineUnitCounts.set(line.id, (this.lineUnitCounts.get(line.id) ?? 0) + 1);
            break;
          }
        }
      }

      // Compute smoothed heading, motion wake gating & history ring buffer
      const distToTarget = Math.hypot(u.tx - u.x, u.ty - u.y);
      let track = this.unitTracks.get(u.id);
      if (!track) {
        let ix = u.tx - u.x;
        let iz = u.ty - u.y;
        const il = Math.hypot(ix, iz);
        if (il > 0.01) {
          ix /= il;
          iz /= il;
        } else {
          ix = 1;
          iz = 0;
        }
        track = {
          hx: ix,
          hz: iz,
          lastX: u.x,
          lastZ: u.y,
          lastAnimPhase: u.animPhase,
          wakeActive: u.state !== 'idle' && distToTarget > 0.05 ? 1 : 0,
          lastSeenStamp: stamp,
          hist: new Float32Array(TRAIL_SLOTS * 3),
          histHead: 0,
          histCount: 0,
          histAccum: 0,
        };
        this.unitTracks.set(u.id, track);
      } else {
        track.lastSeenStamp = stamp;
        const mdx = u.x - track.lastX;
        const mdz = u.y - track.lastZ;
        const mLen = Math.hypot(mdx, mdz);
        let targetHx = track.hx;
        let targetHz = track.hz;
        if (mLen > 0.002) {
          targetHx = mdx / mLen;
          targetHz = mdz / mLen;
        } else {
          if (distToTarget > 0.05) {
            targetHx = (u.tx - u.x) / distToTarget;
            targetHz = (u.ty - u.y) / distToTarget;
          }
        }
        const blend = clamp(stepDt * 8.0, 0.08, 0.35);
        track.hx += (targetHx - track.hx) * blend;
        track.hz += (targetHz - track.hz) * blend;
        const hl = Math.hypot(track.hx, track.hz) || 1;
        track.hx /= hl;
        track.hz /= hl;

        // Gate water wakes on actual movement or active moving state when sim is paused (shotMode)
        if (mLen > 0.0005) {
          track.wakeActive = 1;
        } else if (u.state === 'idle' || distToTarget <= 0.02) {
          track.wakeActive = 0;
        } else if (u.animPhase !== track.lastAnimPhase) {
          track.wakeActive = Math.max(0, track.wakeActive - stepDt * 3.0);
        }

        track.lastX = u.x;
        track.lastZ = u.y;
        track.lastAnimPhase = u.animPhase;
      }

      // Cull by distance to target
      const ddx = u.x - targetX;
      const ddz = u.y - targetZ;
      if (ddx * ddx + ddz * ddz > cullR2) continue;

      const tileX = clamp(Math.floor(u.x), 0, MAP_SIZE - 1);
      const tileY = clamp(Math.floor(u.y), 0, MAP_SIZE - 1);
      const tile = tiles[tileY]?.[tileX];
      const layerHint = getUnitLayerHint(u, tile);

      // Right-hand lane offset for road vehicles (not trams, trains, ships, airships)
      let laneOff = 0;
      if (
        u.role === 'bus' ||
        u.role === 'fire_engine' ||
        u.role === 'medic_cart' ||
        u.role === 'sanitation_truck' ||
        u.role === 'delivery_van'
      ) {
        laneOff = getRightHandLaneOffset(tile, layerHint, 1);
      }

      const rx = -track.hz;
      const rz = track.hx;
      const px = u.x + rx * laneOff;
      const pz = u.y + rz * laneOff;

      // Validate navigable water bounds (center + bow/stern hull clearance) before emitting maritime vessels or wakes
      const isWater = layerHint === 'water';
      const hullClearance = u.role === 'boat' ? 0.16 : 0.28;
      if (isWater && !isVesselHullNavigable(tiles, px, pz, track.hx, track.hz, hullClearance)) continue;

      sampleWorldHeight(mesh, tiles, px, pz, layerHint, this.heightScratch);
      if (this.heightScratch.hidden) continue;

      let py = this.heightScratch.y;
      const isAir = layerHint === 'air';
      if (isWater) {
        py = WATER_Y + Math.sin(timeSec * 2.2 + u.id * 1.3 + u.animPhase) * 0.008;
      } else if (isAir) {
        py += Math.sin(timeSec * 2.5 + u.id + u.animPhase) * 0.06;
      }

      const civ = state.getCiv(u.civId);
      const civColor = parseHexColor(civ?.color, 0x2563eb);

      // Record position ring buffer for night trails on road/tram units
      if (
        drawTrails &&
        (u.role === 'bus' ||
          u.role === 'tram' ||
          u.role === 'fire_engine' ||
          u.role === 'medic_cart' ||
          u.role === 'delivery_van')
      ) {
        track.histAccum += stepDt;
        if (track.histCount === 0 || track.histAccum >= 0.08) {
          track.histAccum = 0;
          track.histHead = (track.histHead + 1) % TRAIL_SLOTS;
          const off = track.histHead * 3;
          track.hist[off] = px;
          track.hist[off + 1] = py + 0.022;
          track.hist[off + 2] = pz;
          if (track.histCount < TRAIL_SLOTS) track.histCount++;
        }
        if (track.histCount >= 2) {
          for (let k = 0; k < track.histCount; k++) {
            const idx = ((track.histHead - k + TRAIL_SLOTS) % TRAIL_SLOTS) * 3;
            this.trailPts[k * 3] = track.hist[idx];
            this.trailPts[k * 3 + 1] = track.hist[idx + 1];
            this.trailPts[k * 3 + 2] = track.hist[idx + 2];
          }
          emitter.emitTrailFromPoints(this.trailPts, track.histCount, 2.1, 1.5, 0.58, 0.032);
        }
      }

      // Emit 3D vehicle / consist / vessel
      if (u.role === 'train' || u.role === 'freight_train') {
        const coachId: ArchetypeId = u.role === 'freight_train' ? 'freight_car' : 'train_coach';
        emitter.emitVehicle('train_loco', px, py, pz, track.hx, 0, track.hz, civColor, 1);
        for (let c = 1; c <= 2; c++) {
          const cx = px - track.hx * (c * 0.39);
          const cz = pz - track.hz * (c * 0.39);
          sampleWorldHeight(mesh, tiles, cx, cz, 'rail', this.heightScratch);
          if (!this.heightScratch.hidden) {
            const carColor =
              u.role === 'freight_train'
                ? c === 1
                  ? 0xb8442f
                  : 0x3d8a52
                : civColor;
            emitter.emitVehicle(coachId, cx, this.heightScratch.y, cz, track.hx, 0, track.hz, carColor, 1);
          }
        }
      } else {
        const arch = ARCH_MAP[u.role];
        if (!arch) continue;
        const tint = u.role === 'tram' ? 0xe6b333 : civColor;
        emitter.emitVehicle(arch, px, py, pz, track.hx, 0, track.hz, tint, 1);

        // Emit Kelvin V-wakes behind moving water vessels only (validating wake emission coord in navigable water)
        if (isWater && track.wakeActive > 0.1) {
          const wInt = track.wakeActive;
          const bowOffset = u.role === 'cargo_ship' ? 0.28 : u.role === 'ferry' ? 0.12 : 0.06;
          const wakeX = px + track.hx * bowOffset;
          const wakeZ = pz + track.hz * bowOffset;
          if (isNavigableWaterForVessel(tiles, wakeX, wakeZ)) {
            if (u.role === 'cargo_ship') {
              emitter.emitWake(wakeX, wakeZ, track.hx, track.hz, 1.7, 0.78, 0.92 * wInt);
            } else if (u.role === 'ferry') {
              emitter.emitWake(wakeX, wakeZ, track.hx, track.hz, 1.05, 0.58, 0.88 * wInt);
            } else {
              emitter.emitWake(wakeX, wakeZ, track.hx, track.hz, 0.6, 0.32, 0.72 * wInt);
            }
          }
        }
      }
    }

    // Periodically prune stale unitTracks entries for despawned UnitAgents
    if (this.unitTracks.size > state.units.length + 16 || stamp % 120 === 0) {
      for (const [id, tr] of this.unitTracks) {
        if (tr.lastSeenStamp !== stamp) {
          this.unitTracks.delete(id);
        }
      }
    }

    // 2. Continuous TransitLine fleets (rail, el_rail, freight_rail, tram, bus, ferry)
    for (let li = 0; li < this.transitSplines.length; li++) {
      const ts = this.transitSplines[li];
      const line = ts.line;
      const spl = ts.spline;
      const desired = Math.max(1, line.fleetSize ?? 1);
      const alreadyBound = this.lineUnitCounts.get(line.id) ?? 0;
      const remaining = desired - alreadyBound;
      if (remaining <= 0) continue;

      const isTrainLine = line.mode === 'rail' || line.mode === 'el_rail' || line.mode === 'freight_rail';
      const speedTilesPerSec =
        line.mode === 'el_rail' || line.mode === 'rail'
          ? 2.8
          : line.mode === 'freight_rail'
            ? 2.1
            : line.mode === 'tram'
              ? 1.75
              : line.mode === 'bus'
                ? 1.5
                : 1.15; // ferry

      // Keep 3-car train locomotives within [0.80, totalLen - 0.80] so coaches never stack at endpoints
      const minS = isTrainLine && spl.totalLen > 1.65 ? 0.8 : 0;
      const maxS = isTrainLine && spl.totalLen > 1.65 ? spl.totalLen - 0.8 : spl.totalLen;
      const span = Math.max(0.5, maxS - minS);
      const periodLen = span * 2;

      for (let v = 0; v < remaining; v++) {
        const phaseOffset = (v / desired + li * 0.19) * periodLen;
        const cycleDist = ((timeSec * speedTilesPerSec + phaseOffset) % periodLen + periodLen) % periodLen;
        const forward = cycleDist <= span;
        const s = minS + (forward ? cycleDist : periodLen - cycleDist);
        const dir = forward ? 1 : -1;

        spl.sampleAt(s, this.sampleOut);
        const wx = this.sampleOut[0];
        let wy = this.sampleOut[1];
        const wz = this.sampleOut[2];
        const dx = this.sampleOut[3] * dir;
        const dy = this.sampleOut[4] * dir;
        const dz = this.sampleOut[5] * dir;

        const ddx = wx - targetX;
        const ddz = wz - targetZ;
        if (ddx * ddx + ddz * ddz > cullR2) continue;

        const tileX = clamp(Math.floor(wx), 0, MAP_SIZE - 1);
        const tileY = clamp(Math.floor(wz), 0, MAP_SIZE - 1);
        const curTile = tiles[tileY]?.[tileX];
        const laneOff = line.mode === 'bus' ? getRightHandLaneOffset(curTile, ts.layerHint, 1) : 0;
        const hLen = Math.hypot(dx, dz) || 1;
        const ndx = dx / hLen;
        const ndz = dz / hLen;
        const rx = -ndz;
        const rz = ndx;
        const px = wx + rx * laneOff;
        const pz = wz + rz * laneOff;

        if (line.mode === 'ferry' && !isVesselHullNavigable(tiles, px, pz, ndx, ndz, 0.28)) continue;

        sampleWorldHeight(mesh, tiles, px, pz, ts.layerHint, this.heightScratch);
        if (this.heightScratch.hidden) continue;
        wy = this.heightScratch.y;

        if (line.mode === 'ferry') {
          wy = WATER_Y + Math.sin(timeSec * 2.2 + li + v * 1.7) * 0.008;
          emitter.emitVehicle('ferry', px, wy, pz, ndx, 0, ndz, ts.tintHex, 1);
          const wakeX = px + ndx * 0.12;
          const wakeZ = pz + ndz * 0.12;
          if (isNavigableWaterForVessel(tiles, wakeX, wakeZ)) {
            emitter.emitWake(wakeX, wakeZ, ndx, ndz, 1.05, 0.58, 0.88);
          }
        } else if (isTrainLine) {
          const coachArch: ArchetypeId = line.mode === 'freight_rail' ? 'freight_car' : 'train_coach';
          emitter.emitVehicle('train_loco', px, wy, pz, dx, dy, dz, ts.tintHex, 1);
          for (let c = 1; c <= 2; c++) {
            const rawCs = s - dir * c * 0.39;
            if (rawCs < 0 || rawCs > spl.totalLen) continue;
            spl.sampleAt(rawCs, this.carSampleOut);
            sampleWorldHeight(mesh, tiles, this.carSampleOut[0], this.carSampleOut[2], 'rail', this.heightScratch);
            if (!this.heightScratch.hidden) {
              const carCol =
                line.mode === 'freight_rail'
                  ? c === 1
                    ? 0xb8442f
                    : 0x3d8a52
                  : ts.tintHex;
              emitter.emitVehicle(
                coachArch,
                this.carSampleOut[0],
                this.heightScratch.y,
                this.carSampleOut[2],
                this.carSampleOut[3] * dir,
                this.carSampleOut[4] * dir,
                this.carSampleOut[5] * dir,
                carCol,
                1
              );
            }
          }
          if (drawTrails && line.mode !== 'freight_rail') {
            this.emitSplineTrail(spl, s, dir, 0, 1.35, 2.2, 1.55, 0.6, 0.036, ts.layerHint, mesh, tiles, emitter);
          }
        } else if (line.mode === 'tram') {
          emitter.emitVehicle('tram', px, wy, pz, dx, dy, dz, ts.tintHex, 1);
          if (drawTrails) {
            this.emitSplineTrail(spl, s, dir, 0, 0.95, 2.2, 1.5, 0.55, 0.032, ts.layerHint, mesh, tiles, emitter);
          }
        } else if (line.mode === 'bus') {
          emitter.emitVehicle('bus', px, wy, pz, dx, dy, dz, ts.tintHex, 1);
          if (drawTrails) {
            this.emitSplineTrail(spl, s, dir, laneOff, 0.85, 2.0, 1.4, 0.55, 0.03, ts.layerHint, mesh, tiles, emitter);
          }
        }
      }
    }
  }

  private emitSplineTrail(
    spl: SplinePath,
    s: number,
    dir: number,
    laneOff: number,
    trailLen: number,
    r: number,
    g: number,
    b: number,
    width: number,
    layerHint: LayerHint,
    mesh: TerrainMeshCache,
    tiles: Tile[][],
    emitter: DynamicEmitter
  ): void {
    const step = trailLen / (TRAIL_SLOTS - 1);
    let count = 0;
    for (let k = 0; k < TRAIL_SLOTS; k++) {
      let ts = s - dir * k * step;
      let clampedEnd = false;
      if (ts <= 0) {
        ts = 0;
        clampedEnd = true;
      } else if (ts >= spl.totalLen) {
        ts = spl.totalLen;
        clampedEnd = true;
      }
      spl.sampleAt(ts, this.carSampleOut);
      const tdx = this.carSampleOut[3] * dir;
      const tdz = this.carSampleOut[5] * dir;
      const tHLen = Math.hypot(tdx, tdz) || 1;
      const px = this.carSampleOut[0] + (-tdz / tHLen) * laneOff;
      const pz = this.carSampleOut[2] + (tdx / tHLen) * laneOff;
      sampleWorldHeight(mesh, tiles, px, pz, layerHint, this.heightScratch);
      if (this.heightScratch.hidden) break;
      this.trailPts[count * 3] = px;
      this.trailPts[count * 3 + 1] = this.heightScratch.y + 0.022;
      this.trailPts[count * 3 + 2] = pz;
      count++;
      if (clampedEnd) break;
    }
    if (count >= 2) {
      emitter.emitTrailFromPoints(this.trailPts, count, r, g, b, width);
    }
  }
}
