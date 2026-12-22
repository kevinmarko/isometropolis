/**
 * Leisure boats: a handful of sailboats (open water) and kayaks (near shore) wandering the bay
 * slowly, alongside the sim's ferries and ships. Two InstancedMeshes, tinted per instance; small
 * wakes go through the shared WakePool.
 */
import * as THREE from 'three';
import type { Season, Tile } from '../../types.ts';
import { WATER_Y, isWaterTile } from '../coords3d.ts';
import { REGATTA_FLEET } from './eventFxLogic.ts';
import { MiniGeo, makeLifeMaterial, makeRng } from './lifeGeo.ts';
import { isNavigableWaterForVessel } from './transit.ts';
import type { DynamicEmitter } from './types.ts';

export const BOAT_CFG = {
  sailboats: 6,
  regattaSailboats: 14,
  kayaks: 5,
  sailSpeed: 0.22,
  kayakSpeed: 0.13,
  /** Candidate spots are sampled within this many tiles of the map centre. */
  nearCentre: 38,
  /** World-scale of the models (they read small at city zoom). */
  scale: 2,
  centreX: 116,
  centreZ: 140,
};

const SAIL_TINTS = [0xffffff, 0xfff1dc, 0xe6f1ff, 0xffe0dc, 0xfdf6c8];
export const REGATTA_TINTS = [0xef4444, 0x3b82f6, 0xfacc15, 0x10b981, 0xf97316, 0xec4899, 0x38bdf8, 0xa855f7];
const KAYAK_TINTS = [0xf97316, 0xfacc15, 0xef4444, 0x22c55e, 0x38bdf8];

/**
 * [feat-living-waterfronts] The race boats of regatta events. Each `EventFx` instance owns one feed (see
 * `createRegattaFeed`), refills it every frame it updates, and the fleet draws every live feed on its own instanced sail
 * mesh: no extra meshes, and the race boats share the ambient fleet's geometry, material and wakes.
 *
 * The hand-off does not depend on call order or on both sides seeing the same clock: a feed carries a global, increasing
 * sequence stamp (`seq`) that its owner bumps on every refill (even when it holds no race), and the fleet draws a feed's
 * current contents for as long as its stamp keeps moving. A feed whose owner stops updating (or is disposed) goes quiet
 * after `REGATTA_FEED_IDLE` fleet updates, so a finished regatta can never leave boats behind.
 */
export interface RegattaFeed {
  readonly id: number;
  /** Increasing stamp of the owner's last refill. */
  seq: number;
  /** Boats filled this refill (a whole number of races of `REGATTA_FLEET`). */
  count: number;
  boats: Array<{ x: number; z: number; heading: number; heel: number; scale: number }>;
}

/** Races one feed can carry (events drawn at once is 3; two regattas on the water at once is plenty). */
export const MAX_REGATTA_RACES = 2;
/**
 * Race boats are drawn bigger than the ambient fleet (1.5x, a little more or less per boat): at city zoom the ambient size is a
 * 4 px speck, which made the regatta read as dots on the water rather than a fleet of sails.
 */
export const REGATTA_BOAT_SCALE = 1.5;
/** Fleet updates a feed may go without a new stamp before it is treated as gone. */
export const REGATTA_FEED_IDLE = 3;

const regattaFeeds = new Map<number, RegattaFeed>();
let regattaFeedSerial = 0;
let regattaSeq = 0;

export function createRegattaFeed(): RegattaFeed {
  const feed: RegattaFeed = {
    id: ++regattaFeedSerial,
    seq: 0,
    count: 0,
    boats: Array.from({ length: REGATTA_FLEET * MAX_REGATTA_RACES }, () => ({ x: 0, z: 0, heading: 0, heel: 0, scale: 1 })),
  };
  regattaFeeds.set(feed.id, feed);
  return feed;
}

/** Start a refill: forget last frame's boats and stamp the feed as freshly written. */
export function beginRegattaFeed(feed: RegattaFeed): void {
  feed.count = 0;
  feed.seq = ++regattaSeq;
}

export function releaseRegattaFeed(feed: RegattaFeed): void {
  regattaFeeds.delete(feed.id);
}

interface Boat {
  kind: 0 | 1; // 0 sail, 1 kayak
  x: number;
  z: number;
  hd: number; // heading radians (yaw: dir = sin, cos)
  speed: number;
  wander: number;
  ph: number;
  tint: number;
  turnSgn: number;
}

function sailGeo(): THREE.BufferGeometry {
  const g = new MiniGeo();
  const hull = 0x2f4a6b, deck = 0xd9c9a3, trim = 0xf3f4f6;
  g.box(0, 0.0, -0.01, 0.062, 0.026, 0.17, hull);
  g.box(0, 0.026, -0.01, 0.052, 0.004, 0.15, deck);
  g.tri([-0.031, 0.026, 0.075], [0.031, 0.026, 0.075], [0, 0.026, 0.125], hull); // bow
  g.tri([-0.031, 0.0, 0.075], [0, 0.0, 0.125], [0, 0.026, 0.125], hull);
  g.box(0, 0.0, -0.01, 0.064, 0.004, 0.172, trim);
  g.box(0, 0.026, 0.02, 0.005, 0.24, 0.005, 0xe5e7eb); // mast
  g.tri([0.004, 0.06, 0.012], [0.004, 0.25, 0.018], [0.004, 0.06, -0.1], 0xffffff); // main
  g.tri([0.004, 0.06, 0.032], [0.004, 0.23, 0.026], [0.004, 0.05, 0.115], 0xf1f5f9); // jib
  return g.build();
}

function kayakGeo(): THREE.BufferGeometry {
  const g = new MiniGeo();
  const white = 0xffffff;
  g.box(0, 0.0, 0, 0.034, 0.014, 0.17, white);
  g.tri([-0.017, 0.014, 0.085], [0.017, 0.014, 0.085], [0, 0.012, 0.13], white);
  g.tri([-0.017, 0.014, -0.085], [0.017, 0.014, -0.085], [0, 0.012, -0.125], white);
  g.box(0, 0.014, 0.0, 0.026, 0.026, 0.026, 0x1f2937); // torso
  g.box(0, 0.04, 0.0, 0.016, 0.016, 0.016, 0xe5b98a); // head
  g.box(0, 0.032, 0.0, 0.17, 0.004, 0.006, 0x4b5563); // paddle shaft
  g.box(-0.085, 0.03, 0.0, 0.03, 0.006, 0.026, 0x1f2937);
  g.box(0.085, 0.03, 0.0, 0.03, 0.006, 0.026, 0x1f2937);
  return g.build();
}

export class BoatFleet {
  private readonly meshes: THREE.InstancedMesh[];
  private readonly geos: THREE.BufferGeometry[];
  private readonly mat = makeLifeMaterial();
  private boats: Boat[] = [];
  private tilesRef: unknown = null;
  private respawnN = 0;
  private lastT = -1;
  private readonly _m = new THREE.Matrix4();
  private readonly _p = new THREE.Vector3();
  private readonly _q = new THREE.Quaternion();
  private readonly _e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _s = new THREE.Vector3(BOAT_CFG.scale, BOAT_CFG.scale, BOAT_CFG.scale);
  private readonly _c = new THREE.Color();
  /** Per feed: the last stamp seen and how many fleet updates it has gone without a new one. */
  private readonly feedSeen = new Map<number, { seq: number; idle: number }>();
  public lastActive = 0;
  /** Race boats drawn last frame (a regatta event; not counted in `lastActive`). */
  public lastRegatta = 0;

  constructor(parent: THREE.Group) {
    this.geos = [sailGeo(), kayakGeo()];
    // the sail mesh also carries the regatta event's race boats on top of the ambient (summer) fleet
    const caps = [BOAT_CFG.regattaSailboats + 2 + REGATTA_FLEET * MAX_REGATTA_RACES, BOAT_CFG.kayaks + 2];
    this.meshes = this.geos.map((geo, i) => {
      const mesh = new THREE.InstancedMesh(geo, this.mat, caps[i]);
      mesh.name = i === 0 ? 'dynamic-sailboats' : 'dynamic-kayaks';
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, this._c.setHex(0xffffff));
      if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      parent.add(mesh);
      return mesh;
    });
  }

  public invalidate(): void {
    this.tilesRef = null;
  }

  private openWater(tiles: Tile[][], x: number, z: number, r: number): boolean {
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) if (!isNavigableWaterForVessel(tiles, x + dx, z + dz)) return false;
    return true;
  }

  private nearLand(tiles: Tile[][], x: number, z: number): boolean {
    for (let dz = -4; dz <= 4; dz += 2)
      for (let dx = -4; dx <= 4; dx += 2) {
        const t = tiles[Math.floor(z + dz)]?.[Math.floor(x + dx)];
        if (t && !isWaterTile(t)) return true;
      }
    return false;
  }

  private spawn(tiles: Tile[][], kind: 0 | 1, rng: () => number): Boat | null {
    for (let tries = 0; tries < 400; tries++) {
      const x = BOAT_CFG.centreX + (rng() * 2 - 1) * BOAT_CFG.nearCentre;
      const z = BOAT_CFG.centreZ + (rng() * 2 - 1) * BOAT_CFG.nearCentre;
      if (!this.openWater(tiles, x, z, kind === 0 ? 2 : 1)) continue;
      const shore = this.nearLand(tiles, x, z);
      if (kind === 1 && !shore) continue;
      if (kind === 0 && shore && tries < 300) continue;
      const tints = kind === 0 ? SAIL_TINTS : KAYAK_TINTS;
      return {
        kind,
        x,
        z,
        hd: rng() * Math.PI * 2,
        speed: (kind === 0 ? BOAT_CFG.sailSpeed : BOAT_CFG.kayakSpeed) * (0.85 + rng() * 0.3),
        wander: rng() * 6.28,
        ph: rng() * 6.28,
        tint: tints[Math.floor(rng() * tints.length)],
        turnSgn: rng() < 0.5 ? -1 : 1,
      };
    }
    return null;
  }

  private seed(tiles: Tile[][]): void {
    this.boats = [];
    const rng = makeRng(0x5a11 + this.respawnN++);
    for (let i = 0; i < BOAT_CFG.regattaSailboats; i++) {
      const b = this.spawn(tiles, 0, rng);
      if (b) {
        if (i >= BOAT_CFG.sailboats) b.tint = REGATTA_TINTS[(i - BOAT_CFG.sailboats) % REGATTA_TINTS.length];
        this.boats.push(b);
      }
    }
    for (let i = 0; i < BOAT_CFG.kayaks; i++) {
      const b = this.spawn(tiles, 1, rng);
      if (b) this.boats.push(b);
    }
  }

  public get count(): number {
    return this.boats.length;
  }

  public update(
    tiles: Tile[][],
    timeSec: number,
    tx: number,
    tz: number,
    cullR: number,
    emitter: DynamicEmitter,
    season: Season = 'Summer',
    seaRiseY = 0,
    nightFactor = 0,
    activeDisaster?: { kind: string; stage: string } | null
  ): void {
    if (this.tilesRef !== tiles) {
      this.tilesRef = tiles;
      this.seed(tiles);
    }
    const dt = this.lastT < 0 ? 0 : Math.min(0.1, Math.max(0, timeSec - this.lastT));
    this.lastT = timeSec;
    const cull2 = cullR <= 0 ? -1 : (cullR + 4) * (cullR + 4);
    const n = [0, 0];
    this.lastActive = 0;
    const severeStorm =
      (activeDisaster?.kind === 'hurricane' || activeDisaster?.kind === 'blizzard' || activeDisaster?.kind === 'earthquake') &&
      activeDisaster.stage === 'impact';
    const maxSail = severeStorm ? 0 : season === 'Summer' ? BOAT_CFG.regattaSailboats : season === 'Winter' ? 1 : BOAT_CFG.sailboats;
    const maxKayak = severeStorm || season === 'Winter' ? 0 : BOAT_CFG.kayaks;
    let sailSeen = 0;
    let kayakSeen = 0;
    // cullR <= 0 means "show nothing" (matches traffic/transit/pedestrians)
    for (const b of cullR > 0 ? this.boats : []) {
      if (b.kind === 0) {
        if (sailSeen++ >= maxSail) continue;
      } else if (kayakSeen++ >= maxKayak) continue;
      const look = b.kind === 0 ? 0.75 : 0.5;
      const clear = (a: number): boolean =>
        isNavigableWaterForVessel(tiles, b.x + Math.sin(a) * look, b.z + Math.cos(a) * look) &&
        isNavigableWaterForVessel(tiles, b.x + Math.sin(a) * look * 0.5, b.z + Math.cos(a) * look * 0.5);
      if (dt > 0) {
        if (!isNavigableWaterForVessel(tiles, b.x, b.z)) {
          const nb = this.spawn(tiles, b.kind, makeRng(0xbeef + this.respawnN++));
          if (nb) Object.assign(b, nb);
          continue;
        }
        if (clear(b.hd)) {
          b.wander += dt * 0.35;
          b.hd += Math.sin(b.wander + b.ph) * 0.12 * dt;
          if (!clear(b.hd + 0.35)) b.hd -= 0.25 * dt;
          if (!clear(b.hd - 0.35)) b.hd += 0.25 * dt;
        } else {
          // steer toward whichever side is clear; otherwise keep turning
          const l = clear(b.hd - 0.7), r = clear(b.hd + 0.7);
          if (l && !r) b.turnSgn = -1;
          else if (r && !l) b.turnSgn = 1;
          b.hd += b.turnSgn * 1.3 * dt;
        }
        const sp = b.speed * (clear(b.hd) ? 1 : 0.35);
        b.x += Math.sin(b.hd) * sp * dt;
        b.z += Math.cos(b.hd) * sp * dt;
      }
      if (cull2 > 0 && (b.x - tx) ** 2 + (b.z - tz) ** 2 > cull2) continue;
      const k = b.kind;
      if (n[k] >= this.meshes[k].instanceMatrix.count) continue;
      const bob = Math.sin(timeSec * 1.9 + b.ph) * 0.006;
      const waterSurfaceY = WATER_Y + seaRiseY;
      const heel = k === 0 ? 0.14 + Math.sin(timeSec * 0.6 + b.ph) * 0.04 : Math.sin(timeSec * 1.4 + b.ph) * 0.04;
      this._p.set(b.x, waterSurfaceY + 0.004 + bob, b.z);
      this._e.set(Math.sin(timeSec * 1.5 + b.ph) * 0.03, b.hd, heel, 'YXZ');
      this._q.setFromEuler(this._e);
      this._m.compose(this._p, this._q, this._s);
      this.meshes[k].setMatrixAt(n[k], this._m);
      this.meshes[k].setColorAt(n[k], this._c.setHex(b.tint));
      n[k]++;
      this.lastActive++;
      if (k === 0) {
        emitter.emitWake(b.x + Math.sin(b.hd) * 0.06, b.z + Math.cos(b.hd) * 0.06, Math.sin(b.hd), Math.cos(b.hd), 0.4, 0.2, 0.45);
        if (nightFactor > 0.25) {
          emitter.emitLight(b.x, waterSurfaceY + 0.26 * BOAT_CFG.scale + bob, b.z, 1.35, 1.25, 0.98, 0.024);
        }
      } else emitter.emitWake(b.x + Math.sin(b.hd) * 0.07, b.z + Math.cos(b.hd) * 0.07, Math.sin(b.hd), Math.cos(b.hd), 0.28, 0.12, 0.4);
      emitter.emitContactShadow?.(
        b.x,
        waterSurfaceY + 0.005,
        b.z,
        Math.sin(b.hd),
        0,
        Math.cos(b.hd),
        k === 0 ? 0.24 : 0.16,
        k === 0 ? 0.48 : 0.34,
        k === 0 ? 0.30 : 0.26
      );
    }
    this.lastRegatta = 0;
    if (this.feedSeen.size > regattaFeeds.size) for (const id of this.feedSeen.keys()) if (!regattaFeeds.has(id)) this.feedSeen.delete(id);
    const sail = this.meshes[0];
    for (const rg of regattaFeeds.values()) {
      let seen = this.feedSeen.get(rg.id);
      if (!seen) this.feedSeen.set(rg.id, (seen = { seq: -1, idle: 0 }));
      if (rg.seq !== seen.seq) {
        seen.seq = rg.seq;
        seen.idle = 0;
      } else seen.idle++;
      if (cullR <= 0 || rg.count === 0 || seen.idle >= REGATTA_FEED_IDLE) continue;
      for (let i = 0; i < rg.count && i < rg.boats.length; i++) {
        const rb = rg.boats[i];
        if (cull2 > 0 && (rb.x - tx) ** 2 + (rb.z - tz) ** 2 > cull2) continue;
        if (n[0] >= sail.instanceMatrix.count || rb.scale <= 0.02) continue;
        const bob = Math.sin(timeSec * 1.9 + i * 1.3) * 0.006;
        const waterSurfaceY = WATER_Y + seaRiseY;
        this._p.set(rb.x, waterSurfaceY + 0.004 + bob, rb.z);
        this._e.set(Math.sin(timeSec * 1.5 + i) * 0.03, rb.heading, rb.heel, 'YXZ');
        this._q.setFromEuler(this._e);
        const boat = i % REGATTA_FLEET;
        const mastScale = BOAT_CFG.scale * rb.scale * REGATTA_BOAT_SCALE * (0.92 + 0.08 * ((boat * 5) % 3));
        this._s.setScalar(mastScale);
        this._m.compose(this._p, this._q, this._s);
        sail.setMatrixAt(n[0], this._m);
        sail.setColorAt(n[0], this._c.setHex(REGATTA_TINTS[(i % REGATTA_FLEET) % REGATTA_TINTS.length]));
        n[0]++;
        this.lastRegatta++;
        // a longer, whiter wake than the ambient boats leave: the race should leave a trail
        emitter.emitWake(rb.x + Math.sin(rb.heading) * 0.08, rb.z + Math.cos(rb.heading) * 0.08, Math.sin(rb.heading), Math.cos(rb.heading), 0.8, 0.32, 0.7);
        if (nightFactor > 0.25) {
          emitter.emitLight(rb.x, waterSurfaceY + 0.26 * mastScale + bob, rb.z, 1.35, 1.25, 0.98, 0.024);
        }
        const rs = rb.scale * REGATTA_BOAT_SCALE;
        emitter.emitContactShadow?.(
          rb.x,
          waterSurfaceY + 0.005,
          rb.z,
          Math.sin(rb.heading),
          0,
          Math.cos(rb.heading),
          0.24 * rs,
          0.48 * rs,
          0.30
        );
      }
    }
    this._s.setScalar(BOAT_CFG.scale);
    for (let k = 0; k < 2; k++) {
      const m = this.meshes[k];
      m.count = n[k];
      m.visible = n[k] > 0;
      if (n[k] > 0) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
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
