/**
 * Articulated 3D people, units, wildlife, and ambient sidewalk/plaza/park/quay pedestrians
 * for DynamicLayer3D. Zero per-frame heap allocations in update().
 */
import { MAP_SIZE, Tile, UnitAgent, UnitRole } from '../../types.ts';
import type { WorldState } from '../../sim/engine.ts';
import { isUnitGarrisoned } from '../../sim/units.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { WATER_Y, groundHeightAt, hash01, isWaterTile } from '../coords3d.ts';
import { isNaturalTile, terrainSurfaceHeightAt } from '../terrainField.ts';
import { roadWidthSpec, surfaceRoadYAt } from '../roads/splines.ts';
import { ArchetypeId, DynamicEmitter } from './types.ts';
import { clamp } from './paths.ts';

const UNIT_ARCH_MAP: Partial<Record<UnitRole, ArchetypeId>> = {
  villager: 'pedestrian',
  trader: 'commuter',
  builder: 'worker',
  scholar: 'scholar',
  priest: 'priest',
  soldier: 'soldier',
  sapper: 'soldier',
  archer: 'archer',
  ranger: 'archer',
  mage: 'mage',
  cavalry: 'cavalry',
  paladin: 'cavalry',
  avatar: 'avatar',
  wildlife: 'wildlife',
  warship: 'warship',
  siege: 'siege',
  parade_float: 'parade_float',
  dragon: 'dragon',
  behemoth: 'behemoth',
  kraken: 'kraken',
};

const WARDROBE_PALETTE = [
  0xc85a48, // terracotta coat
  0x3b6e8c, // slate blue
  0xd49b3b, // ochre mustard
  0x4f7d58, // sage green
  0x8b4c65, // plum
  0xd9cdb8, // warm stone
  0x5b6b7c, // charcoal blue
  0xb86f3d, // rust
  0x2e6f73, // teal
  0x7a5c43, // chestnut
];

const COMMUTER_PALETTE = [
  0x2c3e50, // navy suit
  0x3f4756, // charcoal
  0x5c4738, // espresso
  0x36556b, // slate
  0x4b5563, // graphite
];

const WORKER_PALETTE = [
  0xea580c, // safety orange
  0xd97706, // amber vest
  0x2563eb, // utility blue
];

interface PersonTrack {
  hx: number;
  hz: number;
  lastX: number;
  lastZ: number;
  moving: boolean;
  lastSeenStamp: number;
}

type AmbientKind = 'sidewalk' | 'plaza_line' | 'park_orbit' | 'promenade_loop';

interface AmbientWalker {
  kind: AmbientKind;
  archetype: ArchetypeId;
  tintHex: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  radius: number;
  yOffset: number;
  speed: number;
  phase: number;
  isRoadSurface: boolean;
}

const MAX_AMBIENT_WALKERS = 480;
const AMBIENT_REBUILD_MIN_SEC = 2.5;

function parseHexColor(hex: string | undefined, fallback: number): number {
  if (!hex || !hex.startsWith('#')) return fallback;
  const n = Number.parseInt(hex.slice(1), 16);
  return Number.isFinite(n) ? n : fallback;
}

function isSidewalkRoad(t: Tile | undefined): boolean {
  if (!t || t.structure !== 'road') return false;
  if (t.isTunnel || t.tunnelTube || t.elevatedDeck) return false;
  const spec = roadWidthSpec(t.roadStyle ?? 'cobble', t.level);
  return spec.hasSidewalk;
}

function hasNearStructure(tiles: Tile[][], tx: number, ty: number, r: number, match: (st: string) => boolean): boolean {
  for (let dy = -r; dy <= r; dy++) {
    const row = tiles[ty + dy];
    if (!row) continue;
    for (let dx = -r; dx <= r; dx++) {
      const nt = row[tx + dx];
      if (nt && match(nt.structure)) return true;
    }
  }
  return false;
}

export class PedestrianManager {
  private readonly tracks = new Map<number, PersonTrack>();
  private readonly ambient: AmbientWalker[] = [];
  private lastStateRef: WorldState | null = null;
  private lastTilesRef: unknown = null;
  private lastDirtyVersion = -1;
  private lastAmbientRebuildSec = -Infinity;
  private frameStamp = 0;
  /** Scratch result for sampleUnitGroundY (keeps update() allocation-free). */
  private readonly _groundY = { y: 0, skip: false };

  public invalidate(): void {
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastDirtyVersion = -1;
    this.lastAmbientRebuildSec = -Infinity;
  }

  public dispose(): void {
    this.tracks.clear();
    this.ambient.length = 0;
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastDirtyVersion = -1;
  }

  private rebuildAmbientIfNeeded(state: WorldState, timeSec: number): void {
    const sameWorld = this.lastStateRef === state && this.lastTilesRef === state.tiles;
    if (sameWorld && this.lastDirtyVersion === state.renderDirtyVersion) {
      return;
    }
    // The full-map ambient scan costs ~10-15 ms on a 288² map and renderDirtyVersion bumps on every sim
    // tick, so rebuilding on each bump hitches a frame per tick. Same world → refresh at most every 2.5 s.
    if (sameWorld && timeSec - this.lastAmbientRebuildSec >= 0 && timeSec - this.lastAmbientRebuildSec < AMBIENT_REBUILD_MIN_SEC) {
      return;
    }
    this.lastAmbientRebuildSec = timeSec;
    this.lastStateRef = state;
    this.lastTilesRef = state.tiles;
    this.lastDirtyVersion = state.renderDirtyVersion;
    this.ambient.length = 0;

    const tiles = state.tiles;
    const candidates: AmbientWalker[] = [];

    // 1. Horizontal & vertical paved sidewalk runs
    const usedH = new Uint8Array(MAP_SIZE * MAP_SIZE);
    const usedV = new Uint8Array(MAP_SIZE * MAP_SIZE);

    const pickSidewalkArchetype = (tx: number, ty: number, salt: number): { arch: ArchetypeId; tint: number } => {
      const h = hash01(tx, ty, salt);
      if (h < 0.12 && hasNearStructure(tiles, tx, ty, 3, (s) => s === 'school' || s === 'university' || s === 'academy')) {
        return { arch: 'scholar', tint: 0x1d4ed8 };
      }
      if (h < 0.14 && hasNearStructure(tiles, tx, ty, 3, (s) => s === 'factory' || s === 'warehouse' || s === 'cargo_seaport' || s === 'workshop')) {
        return { arch: 'worker', tint: WORKER_PALETTE[(tx + ty + salt) % WORKER_PALETTE.length] };
      }
      if (h < 0.45) {
        return { arch: 'commuter', tint: COMMUTER_PALETTE[(tx * 3 + ty + salt) % COMMUTER_PALETTE.length] };
      }
      return { arch: 'pedestrian', tint: WARDROBE_PALETTE[(tx * 7 + ty * 13 + salt) % WARDROBE_PALETTE.length] };
    };

    for (let y = 0; y < MAP_SIZE; y++) {
      let x = 0;
      while (x < MAP_SIZE) {
        const t = tiles[y][x];
        if (isSidewalkRoad(t) && !usedH[y * MAP_SIZE + x]) {
          const spec = roadWidthSpec(t.roadStyle ?? 'cobble', t.level);
          let ex = x;
          while (ex < MAP_SIZE) {
            const ct = tiles[y][ex];
            if (!isSidewalkRoad(ct) || usedH[y * MAP_SIZE + ex]) break;
            const cSpec = roadWidthSpec(ct.roadStyle ?? 'cobble', ct.level);
            if (
              Math.abs(cSpec.kRoad - spec.kRoad) > 1e-4 ||
              Math.abs(cSpec.sidewalkH - spec.sidewalkH) > 1e-4
            ) {
              break;
            }
            usedH[y * MAP_SIZE + ex] = 1;
            ex++;
          }
          const len = ex - x;
          if (len >= 2) {
            const lat = spec.kRoad + (0.5 - spec.kRoad) * 0.34;
            const count = Math.min(8, Math.max(1, Math.floor(len * 0.65)));
            for (let k = 0; k < count; k++) {
              const side = k % 2 === 0 ? 1 : -1;
              const zPos = y + 0.5 + side * lat;
              const sampleX = x + Math.min(len - 1, Math.floor(((k + 0.5) / count) * len));
              const picked = pickSidewalkArchetype(sampleX, y, 17 + k);
              candidates.push({
                kind: 'sidewalk',
                archetype: picked.arch,
                tintHex: picked.tint,
                ax: x + 0.15,
                az: zPos,
                bx: ex - 0.15,
                bz: zPos,
                radius: 0,
                yOffset: spec.sidewalkH,
                speed: 0.34 + hash01(sampleX, y, 31 + k) * 0.18,
                phase: hash01(sampleX, y, 53 + k),
                isRoadSurface: true,
              });
            }
          }
          x = ex;
        } else {
          x++;
        }
      }
    }

    for (let x = 0; x < MAP_SIZE; x++) {
      let y = 0;
      while (y < MAP_SIZE) {
        const t = tiles[y][x];
        if (isSidewalkRoad(t) && !usedV[y * MAP_SIZE + x]) {
          const spec = roadWidthSpec(t.roadStyle ?? 'cobble', t.level);
          let ey = y;
          while (ey < MAP_SIZE) {
            const ct = tiles[ey][x];
            if (!isSidewalkRoad(ct) || usedV[ey * MAP_SIZE + x]) break;
            const cSpec = roadWidthSpec(ct.roadStyle ?? 'cobble', ct.level);
            if (
              Math.abs(cSpec.kRoad - spec.kRoad) > 1e-4 ||
              Math.abs(cSpec.sidewalkH - spec.sidewalkH) > 1e-4
            ) {
              break;
            }
            usedV[ey * MAP_SIZE + x] = 1;
            ey++;
          }
          const len = ey - y;
          if (len >= 2) {
            const lat = spec.kRoad + (0.5 - spec.kRoad) * 0.34;
            const count = Math.min(8, Math.max(1, Math.floor(len * 0.65)));
            for (let k = 0; k < count; k++) {
              const side = k % 2 === 0 ? 1 : -1;
              const xPos = x + 0.5 + side * lat;
              const sampleY = y + Math.min(len - 1, Math.floor(((k + 0.5) / count) * len));
              const picked = pickSidewalkArchetype(x, sampleY, 71 + k);
              candidates.push({
                kind: 'sidewalk',
                archetype: picked.arch,
                tintHex: picked.tint,
                ax: xPos,
                az: y + 0.15,
                bx: xPos,
                bz: ey - 0.15,
                radius: 0,
                yOffset: spec.sidewalkH,
                speed: 0.34 + hash01(x, sampleY, 97 + k) * 0.18,
                phase: hash01(x, sampleY, 113 + k),
                isRoadSurface: true,
              });
            }
          }
          y = ey;
        } else {
          y++;
        }
      }
    }

    // 2. Pedestrian streets, parks, quays & transit plazas
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        const st = t.structure;
        if (st === 'pedestrian_street') {
          for (let k = 0; k < 2; k++) {
            const off = k === 0 ? -0.09 : 0.09;
            candidates.push({
              kind: 'plaza_line',
              archetype: k === 0 ? 'pedestrian' : 'commuter',
              tintHex: WARDROBE_PALETTE[(x * 5 + y * 9 + k) % WARDROBE_PALETTE.length],
              ax: x + 0.18,
              az: y + 0.5 + off,
              bx: x + 0.82,
              bz: y + 0.5 + off,
              radius: 0,
              yOffset: 0,
              speed: 0.28 + hash01(x, y, 131 + k) * 0.14,
              phase: hash01(x, y, 149 + k),
              isRoadSurface: true,
            });
          }
        } else if (st === 'park') {
          candidates.push({
            kind: 'park_orbit',
            archetype: 'pedestrian',
            tintHex: WARDROBE_PALETTE[(x * 11 + y * 3) % WARDROBE_PALETTE.length],
            ax: x + 0.5,
            az: y + 0.5,
            bx: x + 0.5,
            bz: y + 0.5,
            radius: 0.172,
            yOffset: 0.012,
            speed: 0.24 + hash01(x, y, 173) * 0.1,
            phase: hash01(x, y, 181),
            isRoadSurface: false,
          });
        } else if (st === 'quay' || st === 'ferry_terminal' || st === 'grand_central' || st === 'train_station') {
          const isQuay = st === 'quay' || st === 'ferry_terminal';
          candidates.push({
            kind: 'promenade_loop',
            archetype: isQuay ? 'pedestrian' : 'commuter',
            tintHex: isQuay
              ? WARDROBE_PALETTE[(x * 3 + y * 17) % WARDROBE_PALETTE.length]
              : COMMUTER_PALETTE[(x + y) % COMMUTER_PALETTE.length],
            ax: x + 0.5,
            az: y + 0.5,
            bx: x + 0.5,
            bz: y + 0.5,
            radius: isQuay ? 0.24 : 0.28,
            yOffset: isQuay ? 0.022 : 0.015,
            speed: 0.28 + hash01(x, y, 193) * 0.12,
            phase: hash01(x, y, 211),
            isRoadSurface: false,
          });
        }
      }
    }

    if (candidates.length <= MAX_AMBIENT_WALKERS) {
      for (let i = 0; i < candidates.length; i++) this.ambient.push(candidates[i]);
    } else {
      const step = candidates.length / MAX_AMBIENT_WALKERS;
      for (let i = 0; i < MAX_AMBIENT_WALKERS; i++) {
        this.ambient.push(candidates[Math.floor(i * step)]);
      }
    }
  }

  private groundResult(y: number, skip: boolean): { y: number; skip: boolean } {
    const r = this._groundY;
    r.y = y;
    r.skip = skip;
    return r;
  }

  private sampleUnitGroundY(
    mesh: TerrainMeshCache,
    tiles: Tile[][],
    u: UnitAgent,
    px: number,
    pz: number,
    timeSec: number
  ): { y: number; skip: boolean } {
    const tx = clamp(Math.floor(px), 0, MAP_SIZE - 1);
    const ty = clamp(Math.floor(pz), 0, MAP_SIZE - 1);
    const tile = tiles[ty]?.[tx];

    if (u.role === 'warship' || u.role === 'kraken') {
      if (!tile || !isWaterTile(tile)) return this.groundResult(WATER_Y, true);
      if (tile.structure !== 'none' && !(tile.structure === 'drawbridge' && tile.drawbridgeOpen)) {
        return this.groundResult(WATER_Y, true);
      }
      return this.groundResult(WATER_Y + Math.sin(timeSec * 2.1 + u.id * 1.1 + u.animPhase) * 0.006, false);
    }

    if (u.role === 'dragon') {
      const base = terrainSurfaceHeightAt(mesh, tiles, px, pz);
      return this.groundResult(base + 0.95 + Math.sin(timeSec * 3.5 + u.id) * 0.12, false);
    }

    if (tile) {
      if (tile.structure === 'drawbridge' && tile.drawbridgeOpen) {
        return this.groundResult(WATER_Y, true);
      }
      if ((tile.isTunnel || tile.tunnelTube) && !tile.tunnelTube?.isPortal) {
        return this.groundResult(groundHeightAt(mesh, tiles, px, pz), true);
      }
    }

    if (isUnitGarrisoned(tiles, u) && tile) {
      const battlementH =
        tile.structure === 'citadel'
          ? 0.45
          : tile.structure === 'watchtower'
            ? 0.42
            : tile.structure === 'sea_fort'
              ? 0.36
              : 0.28;
      return this.groundResult(groundHeightAt(mesh, tiles, px, pz) + battlementH, false);
    }

    if (isNaturalTile(mesh, tile)) {
      return this.groundResult(terrainSurfaceHeightAt(mesh, tiles, px, pz), false);
    }

    if (tile) {
      const st = tile.structure;
      if (st === 'pedestrian_street' || st === 'roundabout' || st === 'toll_booth') {
        return this.groundResult(surfaceRoadYAt(mesh, tiles, px, pz), false);
      }
      if (st === 'road' || st === 'bridge' || st === 'drawbridge') {
        const spec = roadWidthSpec(tile.roadStyle ?? 'cobble', tile.level);
        const fx = px - tx;
        const fz = pz - ty;
        const onSidewalk = spec.hasSidewalk && Math.max(Math.abs(fx - 0.5), Math.abs(fz - 0.5)) > spec.kRoad;
        return this.groundResult(surfaceRoadYAt(mesh, tiles, px, pz) + (onSidewalk ? spec.sidewalkH : 0), false);
      }
      if (st === 'park') {
        const fx = px - tx;
        const fz = pz - ty;
        const onPlaza = Math.abs(fx - 0.5) < 0.19 || Math.abs(fz - 0.5) < 0.19;
        return this.groundResult(groundHeightAt(mesh, tiles, px, pz) + (onPlaza ? 0.012 : 0.002), false);
      }
      if (st === 'quay' || st === 'dock' || st === 'ferry_terminal') {
        return this.groundResult(groundHeightAt(mesh, tiles, px, pz) + 0.022, false);
      }
      if (st === 'grand_central' || st === 'train_station') {
        return this.groundResult(groundHeightAt(mesh, tiles, px, pz) + 0.015, false);
      }
    }

    return this.groundResult(groundHeightAt(mesh, tiles, px, pz), false);
  }

  private getUnitTint(state: WorldState, u: UnitAgent): number {
    if (u.role === 'ranger') return 0x2f6b3c;
    if (u.role === 'sapper') return 0xb45309;
    if (u.role === 'paladin') return 0xeab308;
    if (u.role === 'villager') return WARDROBE_PALETTE[u.id % WARDROBE_PALETTE.length];
    if (u.isRaider) return 0xb8382f;
    const civ = state.getCiv(u.civId);
    return parseHexColor(civ?.color, 0x2563eb);
  }

  public update(
    state: WorldState,
    mesh: TerrainMeshCache,
    dt: number,
    timeSec: number,
    _nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter
  ): void {
    this.rebuildAmbientIfNeeded(state, timeSec);
    const tiles = state.tiles;
    const cullR2 = cullR <= 0 ? -1 : cullR * cullR;
    const stepDt = clamp(dt, 0, 0.1);
    const stamp = ++this.frameStamp;

    // 1. Live non-vehicle UnitAgents (all 20 humanoid / wildlife / boss / warship / siege roles)
    for (let i = 0; i < state.units.length; i++) {
      const u = state.units[i];
      if (u.hp <= 0) continue;
      const arch = UNIT_ARCH_MAP[u.role];
      if (!arch) continue;

      const distToTarget = Math.hypot(u.tx - u.x, u.ty - u.y);
      let track = this.tracks.get(u.id);
      if (!track) {
        let ix = u.tx - u.x;
        let iz = u.ty - u.y;
        const il = Math.hypot(ix, iz);
        if (il > 0.01) {
          ix /= il;
          iz /= il;
        } else {
          ix = 0;
          iz = 1;
        }
        track = {
          hx: ix,
          hz: iz,
          lastX: u.x,
          lastZ: u.y,
          moving: u.state !== 'idle' && distToTarget > 0.03,
          lastSeenStamp: stamp,
        };
        this.tracks.set(u.id, track);
      } else {
        track.lastSeenStamp = stamp;
        const mdx = u.x - track.lastX;
        const mdz = u.y - track.lastZ;
        const mLen = Math.hypot(mdx, mdz);
        let thX = track.hx;
        let thZ = track.hz;
        if (mLen > 0.001) {
          thX = mdx / mLen;
          thZ = mdz / mLen;
          track.moving = true;
        } else if (u.state !== 'idle' && distToTarget > 0.03) {
          thX = (u.tx - u.x) / distToTarget;
          thZ = (u.ty - u.y) / distToTarget;
          track.moving = true;
        } else {
          track.moving = false;
        }
        const blend = clamp(stepDt * 9.0, 0.1, 0.4);
        track.hx += (thX - track.hx) * blend;
        track.hz += (thZ - track.hz) * blend;
        const hl = Math.hypot(track.hx, track.hz) || 1;
        track.hx /= hl;
        track.hz /= hl;
        track.lastX = u.x;
        track.lastZ = u.y;
      }

      const ddx = u.x - targetX;
      const ddz = u.y - targetZ;
      if (ddx * ddx + ddz * ddz > cullR2) continue;

      const sampled = this.sampleUnitGroundY(mesh, tiles, u, u.x, u.y, timeSec);
      if (sampled.skip) continue;

      const isWinged = u.role === 'dragon' || u.role === 'avatar';
      const swing = track.moving || isWinged ? Math.sin(timeSec * (isWinged ? 7.0 : 8.5) + u.id * 1.7) : 0;
      const bounce = track.moving && u.role !== 'warship' && u.role !== 'siege' && u.role !== 'parade_float' && !isWinged
        ? Math.abs(Math.cos(timeSec * 8.5 + u.id * 1.7)) * 0.0025
        : 0;
      const tint = this.getUnitTint(state, u);
      emitter.emitVehicle(arch, u.x, sampled.y + bounce, u.y, track.hx, 0, track.hz, tint, 1, swing);
    }

    // Prune stale tracks
    if (this.tracks.size > state.units.length + 16 || stamp % 120 === 0) {
      for (const [id, tr] of this.tracks) {
        if (tr.lastSeenStamp !== stamp) this.tracks.delete(id);
      }
    }

    // 2. Ambient sidewalk / plaza / park / quay pedestrians
    if (cullR2 < 0) return;
    for (let i = 0; i < this.ambient.length; i++) {
      const w = this.ambient[i];
      let px = w.ax;
      let pz = w.az;
      let dx = 0;
      let dz = 1;

      if (w.kind === 'sidewalk' || w.kind === 'plaza_line') {
        const segX = w.bx - w.ax;
        const segZ = w.bz - w.az;
        const segLen = Math.hypot(segX, segZ) || 1;
        const raw = ((timeSec * w.speed) / segLen + w.phase) % 2;
        const forward = raw <= 1;
        const u = forward ? raw : 2 - raw;
        px = w.ax + segX * u;
        pz = w.az + segZ * u;
        const sgn = forward ? 1 : -1;
        dx = (segX / segLen) * sgn;
        dz = (segZ / segLen) * sgn;
      } else {
        const ang = (timeSec * w.speed * 1.8 + w.phase * Math.PI * 2);
        px = w.ax + Math.cos(ang) * w.radius;
        pz = w.az + Math.sin(ang) * w.radius;
        dx = -Math.sin(ang);
        dz = Math.cos(ang);
      }

      const ddx = px - targetX;
      const ddz = pz - targetZ;
      if (ddx * ddx + ddz * ddz > cullR2) continue;

      const tx = clamp(Math.floor(px), 0, MAP_SIZE - 1);
      const ty = clamp(Math.floor(pz), 0, MAP_SIZE - 1);
      const tile = tiles[ty]?.[tx];
      if (!tile || isWaterTile(tile) || (tile.structure === 'drawbridge' && tile.drawbridgeOpen)) continue;

      const baseY = w.isRoadSurface
        ? surfaceRoadYAt(mesh, tiles, px, pz)
        : groundHeightAt(mesh, tiles, px, pz);
      const swing = Math.sin(timeSec * 8.2 + w.phase * 19.0 + i * 0.7);
      const bounce = Math.abs(Math.cos(timeSec * 8.2 + w.phase * 19.0 + i * 0.7)) * 0.0022;

      emitter.emitVehicle(w.archetype, px, baseY + w.yOffset + bounce, pz, dx, 0, dz, w.tintHex, 1, swing);
    }
  }
}
