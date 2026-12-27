/**
 * Harbor Tugboats (zero-idle-cost InstancedMesh pool, 0 ARCHETYPE_IDS changes).
 *
 * When a container ship (`cargo_ship`) approaches or berths near a seaport / quay,
 * 1–2 compact escort tugboats appear alongside its bow/stern quarters (validated
 * over navigable water), pushing gently inward while berthed and emitting wakes
 * and warm wheelhouse/nav lights.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import type { Tile } from '../../types.ts';
import { WATER_Y } from '../coords3d.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { getDynamicVehicleMaterial } from './materials.ts';
import type { DynamicEmitter } from './types.ts';
import { isNavigableWaterForVessel } from './transit.ts';

export const TUG_CAP = 24;
const QUAY_SEARCH_RADIUS = 7;

function buildTugboatGeo(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const emis: number[] = [];
  const anim: number[] = [];
  const tmpCol = new THREE.Color();

  const pushBox = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    hex: number,
    em = 0
  ): void => {
    tmpCol.setHex(hex);
    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;
    const faces: Array<[number, number, number, number[][]]> = [
      [0, 1, 0, [[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz]]],
      [0, -1, 0, [[-hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz]]],
      [1, 0, 0, [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]]],
      [-1, 0, 0, [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]]],
      [0, 0, 1, [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]],
      [0, 0, -1, [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]]],
    ];
    for (const [nx, ny, nz, v] of faces) {
      for (const idx of [0, 1, 2, 0, 2, 3]) {
        pos.push(cx + v[idx][0], cy + v[idx][1], cz + v[idx][2]);
        nor.push(nx, ny, nz);
        col.push(tmpCol.r, tmpCol.g, tmpCol.b);
        emis.push(em);
        anim.push(0, 0, 0, 0);
      }
    }
  };

  // Classic red/black harbor tug with cream wheelhouse, black rubber fenders, orange stack & tow arch
  pushBox(0, 0.025, 0, 0.13, 0.055, 0.25, 0xb91c1c); // hull
  pushBox(0, 0.02, 0, 0.145, 0.02, 0.265, 0x1e293b); // tire fender belt
  pushBox(0, 0.055, 0, 0.11, 0.012, 0.22, 0x475569); // deck
  pushBox(0, 0.09, 0.025, 0.088, 0.062, 0.11, 0xf1f5f9); // wheelhouse
  pushBox(0, 0.096, 0.045, 0.092, 0.022, 0.055, 0xfef3c7, 2.2); // lit cabin windows
  pushBox(0, 0.126, 0.025, 0.098, 0.01, 0.12, 0x334155); // bridge roof
  pushBox(0, 0.115, -0.05, 0.036, 0.075, 0.042, 0xea580c); // exhaust stack
  pushBox(0, 0.152, -0.05, 0.04, 0.012, 0.046, 0x1f2937); // stack cap
  pushBox(0, 0.075, -0.085, 0.08, 0.025, 0.012, 0xf59e0b); // tow arch

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aEmis', new THREE.Float32BufferAttribute(emis, 1));
  geo.setAttribute('aAnim', new THREE.Float32BufferAttribute(anim, 4));
  geo.computeBoundingSphere();
  return geo;
}

function isQuayTile(t: Tile | undefined): boolean {
  return Boolean(
    t && (t.structure === 'cargo_seaport' || t.structure === 'cargo_quay' || t.structure === 'quay')
  );
}

function nearQuay(tiles: Tile[][], x: number, y: number): boolean {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  for (let dy = -QUAY_SEARCH_RADIUS; dy <= QUAY_SEARCH_RADIUS; dy++) {
    const row = tiles[cy + dy];
    if (!row) continue;
    for (let dx = -QUAY_SEARCH_RADIUS; dx <= QUAY_SEARCH_RADIUS; dx++) {
      if (isQuayTile(row[cx + dx])) return true;
    }
  }
  return false;
}

export class HarborTugboats3D {
  public readonly mesh: THREE.InstancedMesh;
  private readonly geo: THREE.BufferGeometry;
  public activeCount = 0;

  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _scale = new THREE.Vector3(1, 1, 1);
  private readonly _mat = new THREE.Matrix4();

  constructor(parent: THREE.Object3D) {
    this.geo = buildTugboatGeo();
    this.mesh = new THREE.InstancedMesh(this.geo, getDynamicVehicleMaterial(), TUG_CAP);
    this.mesh.name = 'harbor-tugboats';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    parent.add(this.mesh);
  }

  public invalidate(): void {
    this.activeCount = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  public update(
    state: WorldState,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter,
    seaRiseY = 0
  ): void {
    let count = 0;
    const cullR2 = (cullR + 6) * (cullR + 6);
    const tiles = state.tiles;
    const units = state.units;
    const waterY = WATER_Y + seaRiseY;

    for (let i = 0; i < units.length && count < TUG_CAP; i++) {
      const u = units[i];
      if (u.role !== 'cargo_ship' || !(u.hp > 0)) continue;
      const d2 = (u.x - targetX) * (u.x - targetX) + (u.y - targetZ) * (u.y - targetZ);
      if (d2 > cullR2) continue;

      const berthing = (u.berthTimer ?? 0) > 0;
      if (!berthing && !nearQuay(tiles, u.x, u.y)) continue;

      const rawDx = u.tx - u.x;
      const rawDz = u.ty - u.y;
      const hLen = Math.hypot(rawDx, rawDz);
      const hx = hLen > 0.01 ? rawDx / hLen : 1;
      const hz = hLen > 0.01 ? rawDz / hLen : 0;
      const rx = -hz;
      const rz = hx;

      const escorts = berthing ? 2 : 1;
      for (let e = 0; e < escorts && count < TUG_CAP; e++) {
        const side = e === 0 ? 1 : -1;
        const along = e === 0 ? 0.34 : -0.32;
        const bob = Math.sin(timeSec * 2.4 + u.id * 1.7 + e * 2.1) * 0.008;
        const lat = (berthing ? 0.36 : 0.44) + Math.sin(timeSec * 0.9 + e) * 0.02;
        const tx = u.x + hx * along + rx * side * lat;
        const tz = u.y + hz * along + rz * side * lat;
        if (!isNavigableWaterForVessel(tiles, tx, tz)) continue;

        // While berthing, nose slightly inward toward the container ship hull
        const yawOffset = berthing ? -side * 0.55 : -side * 0.14;
        const yaw = Math.atan2(hx, hz) + yawOffset;
        this._pos.set(tx, waterY + bob, tz);
        this._euler.set(Math.sin(timeSec * 2.1 + u.id + e) * 0.025, yaw, 0, 'YXZ');
        this._quat.setFromEuler(this._euler);
        this._mat.compose(this._pos, this._quat, this._scale);
        this.mesh.setMatrixAt(count, this._mat);
        count++;

        if (!berthing) {
          emitter.emitWake(tx, waterY, tz, hx, hz, 0.55, 0.28);
        }
        if (nightFactor > 0.2) {
          emitter.emitLight(tx, waterY + 0.11, tz, 1.0, 0.85, 0.55, 0.06 * nightFactor);
        }
      }
    }

    this.activeCount = count;
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count > 0) markUsedRange(this.mesh.instanceMatrix, count);
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
  }
}
