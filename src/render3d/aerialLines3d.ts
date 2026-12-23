/**
 * Static 3D layer for Aerial Gondolas, Cable Cars, and Mountain Funiculars (`ctx.aerialLines`).
 * Draws steel lattice support pylons, twin parabolic catenary haul/track cables, red aviation beacons,
 * and hillside funicular cog rail + midpoint passing loop. Rebuilt only on `aerialLinesVersion` change.
 */
import * as THREE from 'three';
import type { AerialTransitLine, Tile } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { PYLON_TOWER_LIFT, sampleAerialCatenary } from '../sim/aerialTransit.ts';
import { GeoBatch, rgb, type V3 } from './geoKit.ts';
import { groundHeightAt } from './coords3d.ts';
import { AVIATION_BEACON_EMIS, getEmissiveMaterial, getMetalMaterial, getStdMaterial } from './materials3d.ts';

const PYLON_STEEL = rgb('#64748b');
const PYLON_CAP = rgb('#cbd5e1');
const FOOTING_CONCRETE = rgb('#94a3b8');
const CABLE_DARK = rgb('#1e293b');
const BEACON_RED = rgb('#ff3b30');
const BEACON_AMBER = rgb('#f59e0b');
const FUNICULAR_BED = rgb('#6b7280');
const FUNICULAR_RAIL = rgb('#e2e8f0');
const FUNICULAR_RACK = rgb('#dc2626');

export class AerialLines3D {
  public readonly group = new THREE.Group();
  private lastSig = '';
  private lastTilesRef: Tile[][] | null = null;
  private geoVersion = 0;

  constructor(parent: THREE.Scene) {
    this.group.name = 'aerialLines3d';
    parent.add(this.group);
  }

  public invalidate(): void {
    this.lastSig = '';
    this.lastTilesRef = null;
    this.geoVersion++;
  }

  public update(lines: readonly AerialTransitLine[] | undefined, tiles: Tile[][], version: number): void {
    const list = lines ?? [];
    const meshCache: TerrainMeshCache = getTerrainMeshCache();
    const holdMask = list.map((l) => (l.windHold ? '1' : '0')).join('');
    const sig = `${version}|${list.length}|${holdMask}|${meshCache.builtVersion}|${this.geoVersion}`;
    if (sig === this.lastSig && this.lastTilesRef === tiles) return;
    this.lastSig = sig;
    this.lastTilesRef = tiles;
    this.clearMeshes();

    if (list.length === 0) {
      this.group.visible = false;
      return;
    }

    const gSolid = new GeoBatch();
    const gMetal = new GeoBatch();
    const gEmis = new GeoBatch();

    for (const line of list) {
      const tA = tiles[line.from.y]?.[line.from.x];
      const tB = tiles[line.to.y]?.[line.to.x];
      if (!tA || !tB) continue;

      if (line.kind === 'funicular') {
        this.emitFunicularTrack(gSolid, gMetal, line, tiles, meshCache);
        continue;
      }

      // Steel lattice support pylons along gondola / cable car chord
      for (const p of line.pylons) {
        this.emitPylon(gSolid, gMetal, gEmis, p.x + 0.5, p.y + 0.5, line, tiles, meshCache);
      }

      // Twin parabolic catenary cables (outbound + inbound tracks)
      const dx = line.to.x - line.from.x;
      const dz = line.to.y - line.from.y;
      const dist = Math.hypot(dx, dz);
      const steps = Math.max(12, Math.min(48, Math.round(dist * 2)));
      for (const side of [-1, 1] as const) {
        let prev: V3 | null = null;
        const sideOff = side * (line.kind === 'cable_car' ? 0.18 : 0.14);
        for (let i = 0; i <= steps; i++) {
          const s = i / steps;
          const pt = sampleAerialCatenary(tiles, line, s, sideOff, (wx, wz) => groundHeightAt(meshCache, tiles, wx, wz));
          const cur: V3 = [pt.x, pt.y, pt.z];
          if (prev) {
            emitCableSpan(gMetal, prev, cur, 0.014, CABLE_DARK);
          }
          prev = cur;
        }
      }
    }

    const addBatch = (batch: GeoBatch, mat: THREE.Material, castShadow: boolean): void => {
      const m = batch.toMesh(mat, castShadow, false);
      if (m) this.group.add(m);
      batch.release();
    };
    addBatch(gSolid, getStdMaterial(), true);
    addBatch(gMetal, getMetalMaterial(), true);
    addBatch(gEmis, getEmissiveMaterial(), false);
    this.group.visible = this.group.children.length > 0;
  }

  private emitPylon(
    gSolid: GeoBatch,
    gMetal: GeoBatch,
    gEmis: GeoBatch,
    px: number,
    pz: number,
    line: AerialTransitLine,
    tiles: Tile[][],
    meshCache: TerrainMeshCache
  ): void {
    const gy = groundHeightAt(meshCache, tiles, px, pz);
    const dx = line.to.x - line.from.x;
    const dz = line.to.y - line.from.y;
    const rotY = Math.atan2(dx, -dz);
    const topY = gy + PYLON_TOWER_LIFT;
    const legH = topY - gy;

    const lowerH = Math.max(0.08, (legH - 0.04) * 0.55);
    const upperH = Math.max(0.06, legH - 0.04 - lowerH);
    const rx = Math.cos(rotY);
    const rz = Math.sin(rotY);

    // Concrete pier footing
    gSolid.box(px, gy - 0.04, pz, 0.17, 0.08, 0.17, FOOTING_CONCRETE, { rotY });
    // Tapered 2-tier lattice steel mast + cross-arm + twin bullwheel sheaves
    gMetal.box(px, gy + 0.04, pz, 0.088, lowerH, 0.088, PYLON_STEEL, { rotY });
    gMetal.box(px, gy + 0.04 + lowerH, pz, 0.056, upperH, 0.056, PYLON_STEEL, { rotY });
    const crossW = line.kind === 'cable_car' ? 0.44 : 0.36;
    gMetal.box(px, topY - 0.015, pz, crossW, 0.032, 0.052, PYLON_CAP, { rotY });
    for (const sgn of [-1, 1] as const) {
      const tipX = px + sgn * crossW * 0.44 * rx;
      const tipZ = pz + sgn * crossW * 0.44 * rz;
      gMetal.box(tipX, topY - 0.004, tipZ, 0.022, 0.044, 0.044, CABLE_DARK, { rotY });
    }
    // Aviation warning beacon seated flush atop mast crown (amber when paused under wind hold)
    gEmis.box(px, topY + 0.017, pz, 0.028, 0.028, 0.028, line.windHold ? BEACON_AMBER : BEACON_RED, {
      e: AVIATION_BEACON_EMIS,
    });
  }

  private emitFunicularTrack(
    gSolid: GeoBatch,
    gMetal: GeoBatch,
    line: AerialTransitLine,
    tiles: Tile[][],
    meshCache: TerrainMeshCache
  ): void {
    const dx = line.to.x - line.from.x;
    const dz = line.to.y - line.from.y;
    const dist = Math.hypot(dx, dz);
    const steps = Math.max(16, Math.min(48, Math.round(dist * 3)));

    for (const side of [-1, 1] as const) {
      let prevC: V3 | null = null;
      let prevBed: V3 | null = null;
      for (let i = 0; i <= steps; i++) {
        const s = i / steps;
        const pt = sampleAerialCatenary(tiles, line, s, side, (wx, wz) => groundHeightAt(meshCache, tiles, wx, wz));
        const cur: V3 = [pt.x, pt.y - 0.015, pt.z];
        const bedCur: V3 = [pt.x, pt.y - 0.032, pt.z];
        if (prevC) {
          emitCableSpan(gSolid, prevBed!, bedCur, 0.14, FUNICULAR_BED, 0.012);
          emitCableSpan(gMetal, prevC, cur, 0.018, FUNICULAR_RAIL);
        }
        prevC = cur;
        prevBed = bedCur;
      }
    }
    // Central cog rack along primary center spline
    let prevRack: V3 | null = null;
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const pL = sampleAerialCatenary(tiles, line, s, -1, (wx, wz) => groundHeightAt(meshCache, tiles, wx, wz));
      const pR = sampleAerialCatenary(tiles, line, s, 1, (wx, wz) => groundHeightAt(meshCache, tiles, wx, wz));
      const mid: V3 = [(pL.x + pR.x) * 0.5, (pL.y + pR.y) * 0.5 - 0.011, (pL.z + pR.z) * 0.5];
      if (prevRack) {
        emitCableSpan(gMetal, prevRack, mid, 0.022, FUNICULAR_RACK);
      }
      prevRack = mid;
    }
  }

  private clearMeshes(): void {
    for (const child of this.group.children) {
      (child as THREE.Mesh).geometry?.dispose();
    }
    this.group.clear();
  }

  public dispose(): void {
    this.clearMeshes();
    this.lastSig = '';
    this.lastTilesRef = null;
    this.group.parent?.remove(this.group);
  }
}

function emitCableSpan(
  g: GeoBatch,
  a: V3,
  b: V3,
  halfThick: number,
  col: ReturnType<typeof rgb>,
  halfH = halfThick * 0.7
): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  const hLen = Math.hypot(dx, dz) || 1;
  const nx = (-dz / hLen) * halfThick;
  const nz = (dx / hLen) * halfThick;
  const yOff = halfH;

  // Top & both side faces of rectangular cable prism
  const a0: V3 = [a[0] - nx, a[1] + yOff, a[2] - nz];
  const a1: V3 = [a[0] + nx, a[1] + yOff, a[2] + nz];
  const b0: V3 = [b[0] - nx, b[1] + yOff, b[2] - nz];
  const b1: V3 = [b[0] + nx, b[1] + yOff, b[2] + nz];
  const a2: V3 = [a[0] - nx, a[1] - yOff, a[2] - nz];
  const a3: V3 = [a[0] + nx, a[1] - yOff, a[2] + nz];
  const b2: V3 = [b[0] - nx, b[1] - yOff, b[2] - nz];
  const b3: V3 = [b[0] + nx, b[1] - yOff, b[2] + nz];
  // Outward CCW winding: top (+Y), right/front (+nx,+nz), left/back (-nx,-nz), bottom (-Y)
  g.quad(a0, a1, b1, b0, col);
  g.quad(a1, a3, b3, b1, col);
  g.quad(b0, b2, a2, a0, col);
  g.quad(b2, b3, a3, a2, col);
}
