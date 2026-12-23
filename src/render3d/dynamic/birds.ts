/**
 * Gulls and shorebirds: small flocks circling over the water and coast.
 * Three InstancedMeshes (wings up / glide / wings down); each bird is routed into one of them per
 * frame from its flap phase, so no shader or per-vertex animation is needed. ~3 draw calls total.
 */
import * as THREE from 'three';
import type { Tile } from '../../types.ts';
import { MAP_SIZE } from '../../types.ts';
import { WATER_Y, groundHeightAt, isWaterTile } from '../coords3d.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { MiniGeo, makeLifeMaterial, makeRng } from './lifeGeo.ts';
import type { DynamicEmitter } from './types.ts';

/** Tuning knobs. */
export const BIRD_CFG = {
  maxFlocks: 7,
  birdsPerFlock: [4, 8] as const,
  /** Overall instance cap per pose mesh. */
  poseCap: 72,
  altitude: [0.42, 0.95] as const,
  radius: [0.9, 2.6] as const,
  /** Birds roost (hide) once the night factor passes this. */
  roostNight: 0.62,
  scale: 1.6,
};

interface Flock {
  cx: number;
  cz: number;
  driftA: number;
  driftB: number;
  driftPh: number;
  radius: number;
  omega: number;
  alt: number;
  birds: Array<{ ph: number; dr: number; da: number; flap: number; speedMul: number }>;
}

function wingGeo(tipY: number): THREE.BufferGeometry {
  const g = new MiniGeo();
  const white = 0xf4f6f8;
  const grey = 0x9aa3ad;
  const dark = 0x3b4046;
  // body (z forward)
  g.box(0, -0.005, 0, 0.018, 0.016, 0.06, white);
  g.box(0, 0.004, 0.034, 0.012, 0.012, 0.016, white); // head
  g.tri([0, 0.0, 0.043], [0.004, 0.0, 0.056], [-0.004, 0.0, 0.056], 0xf2b24a); // beak
  g.tri([-0.006, 0, -0.03], [0.006, 0, -0.03], [0, 0, -0.07], white); // tail
  for (const sgn of [-1, 1]) {
    const x1 = sgn * 0.045, x2 = sgn * 0.11;
    g.quad([sgn * 0.008, 0, 0.022], [x1, tipY * 0.45, 0.03], [x1, tipY * 0.45, -0.025], [sgn * 0.008, 0, -0.02], white);
    g.quad([x1, tipY * 0.45, 0.03], [x2, tipY, 0.012], [x2 - sgn * 0.004, tipY, -0.035], [x1, tipY * 0.45, -0.025], grey);
    g.tri([x2, tipY, 0.012], [x2 + sgn * 0.006, tipY, -0.01], [x2 - sgn * 0.004, tipY, -0.035], dark);
  }
  return g.build();
}

export class BirdFlocks {
  private readonly meshes: THREE.InstancedMesh[];
  private readonly geos: THREE.BufferGeometry[];
  private readonly mat = makeLifeMaterial();
  private readonly counts = [0, 0, 0];
  private flocks: Flock[] = [];
  private tilesRef: unknown = null;
  private readonly _m = new THREE.Matrix4();
  private readonly _p = new THREE.Vector3();
  private readonly _q = new THREE.Quaternion();
  private readonly _e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _s = new THREE.Vector3(BIRD_CFG.scale, BIRD_CFG.scale, BIRD_CFG.scale);
  public lastActive = 0;

  constructor(parent: THREE.Group) {
    this.geos = [wingGeo(0.034), wingGeo(0.0), wingGeo(-0.028)];
    this.meshes = this.geos.map((geo, i) => {
      const mesh = new THREE.InstancedMesh(geo, this.mat, BIRD_CFG.poseCap);
      mesh.name = `dynamic-birds-${i}`;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      parent.add(mesh);
      return mesh;
    });
  }

  public invalidate(): void {
    this.tilesRef = null;
  }

  /** Pick flock centres: water tiles that sit within a few tiles of land (the coast), spread out. */
  private seed(tiles: Tile[][]): void {
    this.flocks = [];
    const rng = makeRng(0x91d5);
    const cands: Array<{ x: number; y: number; score: number }> = [];
    const mid = MAP_SIZE / 2;
    for (let y = 6; y < MAP_SIZE - 6; y += 3) {
      for (let x = 6; x < MAP_SIZE - 6; x += 3) {
        const t = tiles[y]?.[x];
        if (!t || !isWaterTile(t)) continue;
        let land = 0;
        for (let dy = -4; dy <= 4; dy += 2)
          for (let dx = -4; dx <= 4; dx += 2) {
            const n = tiles[y + dy]?.[x + dx];
            if (n && !isWaterTile(n)) land++;
          }
        if (land === 0 || land > 18) continue;
        const dist = Math.hypot(x - mid, y - mid);
        cands.push({ x, y, score: dist + rng() * 14 });
      }
    }
    cands.sort((a, b) => a.score - b.score);
    const chosen: typeof cands = [];
    for (const c of cands) {
      if (chosen.length >= BIRD_CFG.maxFlocks) break;
      if (chosen.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < 11)) continue;
      chosen.push(c);
    }
    for (const c of chosen) {
      const n = BIRD_CFG.birdsPerFlock[0] + Math.floor(rng() * (BIRD_CFG.birdsPerFlock[1] - BIRD_CFG.birdsPerFlock[0] + 1));
      const birds: Flock['birds'] = [];
      for (let i = 0; i < n; i++) {
        birds.push({
          ph: rng() * Math.PI * 2,
          dr: (rng() - 0.5) * 0.9,
          da: (rng() - 0.5) * 0.3,
          flap: 3.5 + rng() * 1.6,
          speedMul: 0.9 + rng() * 0.2,
        });
      }
      this.flocks.push({
        cx: c.x + 0.5,
        cz: c.y + 0.5,
        driftA: 1 + rng() * 2,
        driftB: 1 + rng() * 2,
        driftPh: rng() * 6.28,
        radius: BIRD_CFG.radius[0] + rng() * (BIRD_CFG.radius[1] - BIRD_CFG.radius[0]),
        omega: (0.13 + rng() * 0.11) * (rng() < 0.5 ? -1 : 1),
        alt: BIRD_CFG.altitude[0] + rng() * (BIRD_CFG.altitude[1] - BIRD_CFG.altitude[0]),
        birds,
      });
    }
  }

  public update(
    tiles: Tile[][],
    timeSec: number,
    nightFactor: number,
    tx: number,
    tz: number,
    cullR: number,
    emitter?: DynamicEmitter,
    terrainMesh?: TerrainMeshCache | null,
    seaRiseY = 0
  ): void {
    if (this.tilesRef !== tiles) {
      this.tilesRef = tiles;
      this.seed(tiles);
    }
    this.counts[0] = this.counts[1] = this.counts[2] = 0;
    this.lastActive = 0;
    const cull2 = cullR <= 0 ? -1 : (cullR + 4) * (cullR + 4);
    if (cullR > 0 && nightFactor < BIRD_CFG.roostNight) {
      for (const fl of this.flocks) {
        const cx = fl.cx + Math.sin(timeSec * 0.025 * fl.driftA + fl.driftPh) * 2.2;
        const cz = fl.cz + Math.cos(timeSec * 0.02 * fl.driftB + fl.driftPh) * 2.2;
        if (cull2 > 0 && (cx - tx) ** 2 + (cz - tz) ** 2 > cull2) continue;
        for (const b of fl.birds) {
          const ang = timeSec * fl.omega * b.speedMul + b.ph;
          const r = fl.radius + b.dr;
          const x = cx + Math.cos(ang) * r;
          const z = cz + Math.sin(ang) * r * 0.8;
          const dirSgn = Math.sign(fl.omega);
          // tangent heading
          const hx = -Math.sin(ang) * dirSgn;
          const hz = Math.cos(ang) * 0.8 * dirSgn;
          const yaw = Math.atan2(hx, hz);
          const y = WATER_Y + fl.alt + b.da + Math.sin(timeSec * 0.7 + b.ph * 2) * 0.05;
          const flapS = Math.sin(timeSec * b.flap + b.ph * 3);
          // gulls glide for stretches: flap only during part of the cycle
          const flapping = Math.sin(timeSec * 0.35 + b.ph) > -0.25;
          const pose = !flapping ? 1 : flapS > 0.35 ? 0 : flapS < -0.35 ? 2 : 1;
          const bank = -dirSgn * 0.28;
          const mesh = this.meshes[pose];
          const i = this.counts[pose];
          if (i >= BIRD_CFG.poseCap) continue;
          this.counts[pose] = i + 1;
          this._p.set(x, y, z);
          this._e.set(0, yaw, bank, 'YXZ');
          this._q.setFromEuler(this._e);
          this._m.compose(this._p, this._q, this._s);
          mesh.setMatrixAt(i, this._m);
          this.lastActive++;
          if (emitter?.emitContactShadow) {
            const gTile = tiles[Math.floor(z)]?.[Math.floor(x)];
            const groundY = !gTile || isWaterTile(gTile) ? WATER_Y + seaRiseY : terrainMesh ? groundHeightAt(terrainMesh, tiles, x, z) : WATER_Y;
            const alt = Math.max(0.15, y - groundY);
            const alpha = Math.max(0.06, 0.22 - alt * 0.10);
            const rSh = 0.085 + alt * 0.05;
            emitter.emitContactShadow(x, groundY + 0.008, z, hx, 0, hz, rSh * 1.4, rSh * 0.9, alpha);
          }
        }
      }
    }
    for (let k = 0; k < 3; k++) {
      const m = this.meshes[k];
      m.count = this.counts[k];
      m.visible = this.counts[k] > 0;
      if (this.counts[k] > 0) m.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (const m of this.meshes) {
      m.dispose();
      m.removeFromParent();
    }
    for (const g of this.geos) g.dispose();
    this.mat.dispose();
  }
}
