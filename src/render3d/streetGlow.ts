/**
 * Street glow: one faint warm wash per lit road tile, so the whole road network reads at night between the lamp
 * pools and at far zoom. Each tile gets exactly one quad of its own size, so washes never overlap and cannot sum into
 * a bright blanket. Sides that do not join another road fade out, which keeps the light on the street.
 * One instanced mesh (one draw call), rebuilt together with the lamp pools.
 */
import * as THREE from 'three';
import type { Tile } from '../types.ts';
import { isOverpassTile, overpassLift } from './roads/overpassGeometry.ts';
import { getDimUniform, getWeatherUniforms } from './materials3d.ts';

export const MAX_STREET_GLOW = 32768;

/** Linear HDR colours of the wash: the colour is the strength. */
export const GLOW_WARM: readonly [number, number, number] = [0.052, 0.031, 0.014];
export const GLOW_COOL: readonly [number, number, number] = [0.028, 0.037, 0.05];
export const GLOW_DIM: readonly [number, number, number] = [0.031, 0.018, 0.007];
const GLOW_COLORS: readonly (readonly [number, number, number])[] = [GLOW_WARM, GLOW_COOL, GLOW_DIM];

/** What the wash is laid on; the renderer turns this into a height. */
export type GlowSurface = 'ground' | 'bridge' | 'overpass';

/** Struct-of-arrays output of `collectStreetGlowInto`, reused between rebuilds. */
export interface StreetGlowSoA {
  count: number;
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
  nx: Float64Array;
  ny: Float64Array;
  nz: Float64Array;
  /** Bit set = that side joins another road (1 north -z, 2 east +x, 4 south +z, 8 west -x). */
  open: Uint8Array;
  color: Uint8Array;
}

function createSoA(cap: number): StreetGlowSoA {
  return {
    count: 0,
    x: new Float64Array(cap),
    y: new Float64Array(cap),
    z: new Float64Array(cap),
    nx: new Float64Array(cap),
    ny: new Float64Array(cap),
    nz: new Float64Array(cap),
    open: new Uint8Array(cap),
    color: new Uint8Array(cap),
  };
}

const JOINS = new Set<string>(['road', 'bridge', 'drawbridge', 'roundabout', 'toll_booth', 'pedestrian_street', 'highway_ramp']);

/** Colour index of the wash on this tile, or -1 when the tile gets none (not a street, or no power). */
export function streetGlowColor(t: Tile): number {
  if (t.isTunnel || (t.tunnelTube && !t.tunnelTube.isPortal)) return -1;
  if (t.powered === false) return -1;
  const st = t.structure;
  if (st === 'road') {
    if (t.parkCapStyle) return -1;
    const rs = t.roadStyle ?? 'cobble';
    // Dirt tracks have no lamps; elevated highways are lit on their deck, not on the ground under it.
    if (rs === 'dirt' || rs === 'highway_elevated') return -1;
    return rs === 'highway' ? 1 : rs === 'cobble' ? 2 : 0;
  }
  if (st === 'roundabout' || st === 'pedestrian_street') return 0;
  if (st === 'toll_booth') return 1;
  if (st === 'bridge' || st === 'drawbridge') {
    if (t.drawbridgeOpen) return -1;
    return t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated' ? 1 : 0;
  }
  return -1;
}

export function collectStreetGlowInto(
  tiles: Tile[][],
  surfaceY: (surface: GlowSurface, x: number, z: number) => number,
  out: StreetGlowSoA | null
): StreetGlowSoA {
  const buf = out ?? createSoA(MAX_STREET_GLOW);
  let n = 0;
  for (let ty = 0; ty < tiles.length && n < MAX_STREET_GLOW; ty++) {
    const row = tiles[ty];
    for (let tx = 0; tx < row.length && n < MAX_STREET_GLOW; tx++) {
      const t = row[tx];
      const color = streetGlowColor(t);
      if (color < 0) continue;
      const isBridge = t.structure === 'bridge' || t.structure === 'drawbridge';
      const isOverpass =
        !isBridge &&
        t.structure === 'road' &&
        (isOverpassTile(t) || overpassLift(tiles, tx + 0.5, ty + 0.5) > 0.01);
      const surface: GlowSurface = isBridge ? 'bridge' : isOverpass ? 'overpass' : 'ground';
      const x = tx + 0.5;
      const z = ty + 0.5;
      const hx = surfaceY(surface, x + 0.4, z) - surfaceY(surface, x - 0.4, z);
      const hz = surfaceY(surface, x, z + 0.4) - surfaceY(surface, x, z - 0.4);
      const len = Math.hypot(hx, 0.8, hz) || 1;
      let open = 0;
      if (ty > 0 && JOINS.has(tiles[ty - 1][tx].structure)) open |= 1;
      if (tx + 1 < row.length && JOINS.has(row[tx + 1].structure)) open |= 2;
      if (ty + 1 < tiles.length && JOINS.has(tiles[ty + 1][tx].structure)) open |= 4;
      if (tx > 0 && JOINS.has(row[tx - 1].structure)) open |= 8;
      buf.x[n] = x;
      buf.y[n] = surfaceY(surface, x, z);
      buf.z[n] = z;
      buf.nx[n] = -hx / len;
      buf.ny[n] = 0.8 / len;
      buf.nz[n] = -hz / len;
      buf.open[n] = open;
      buf.color[n] = color;
      n++;
    }
  }
  buf.count = n;
  return buf;
}

const BRIDGE_KIND_TAG: Record<string, number> = {
  stone_arch: 1,
  covered_bridge: 2,
  truss: 3,
  box_girder: 4,
  suspension: 5,
  cable_stayed: 6,
  drawbridge: 7,
};

/**
 * Fingerprint of everything a wash depends on: which tiles are lit streets, their surface, bridge style/abutments,
 * and the terrain level on and beside them. Lets the rebuild skip its height sampling when only buildings changed.
 */
export function streetGlowSignature(tiles: Tile[][]): number {
  let h = 0x811c9dc5;
  for (let ty = 0; ty < tiles.length; ty++) {
    const row = tiles[ty];
    for (let tx = 0; tx < row.length; tx++) {
      const t = row[tx];
      const color = streetGlowColor(t);
      if (color < 0) continue;
      const bridge = t.structure === 'bridge' || t.structure === 'drawbridge' ? 1 : 0;
      const bKind = bridge ? (BRIDGE_KIND_TAG[t.bridgeKind ?? ''] ?? 8) : 0;
      const surfFlags =
        color +
        bridge * 4 +
        (t.sunkenHighway ? 8 : 0) +
        (t.hasOverpass ? 16 : 0) +
        (bKind << 5);
      const nBridgeMask =
        (tiles[ty - 1]?.[tx]?.structure === 'bridge' || tiles[ty - 1]?.[tx]?.structure === 'drawbridge' ? 16 : 0) |
        (row[tx + 1]?.structure === 'bridge' || row[tx + 1]?.structure === 'drawbridge' ? 32 : 0) |
        (tiles[ty + 1]?.[tx]?.structure === 'bridge' || tiles[ty + 1]?.[tx]?.structure === 'drawbridge' ? 64 : 0) |
        (row[tx - 1]?.structure === 'bridge' || row[tx - 1]?.structure === 'drawbridge' ? 128 : 0);
      for (const v of [
        ty * row.length + tx,
        surfFlags,
        t.elevation,
        tiles[ty - 1]?.[tx]?.elevation ?? 0,
        row[tx + 1]?.elevation ?? 0,
        tiles[ty + 1]?.[tx]?.elevation ?? 0,
        row[tx - 1]?.elevation ?? 0,
        nBridgeMask |
          (JOINS.has(tiles[ty - 1]?.[tx]?.structure ?? '') ? 1 : 0) |
          (JOINS.has(row[tx + 1]?.structure ?? '') ? 2 : 0) |
          (JOINS.has(tiles[ty + 1]?.[tx]?.structure ?? '') ? 4 : 0) |
          (JOINS.has(row[tx - 1]?.structure ?? '') ? 8 : 0),
      ]) {
        h = Math.imul(h ^ v, 0x01000193);
      }
    }
  }
  return h >>> 0;
}

const _up = new THREE.Vector3(0, 1, 0);
const _norm = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3(1, 1, 1);
const _mat = new THREE.Matrix4();

/** The instanced wash mesh. `nightUniform` is the shared night factor, so it fades in with the lamps. */
export class StreetGlowLayer {
  readonly mesh: THREE.InstancedMesh;
  private readonly colorAttr: THREE.InstancedBufferAttribute;
  private readonly openAttr: THREE.InstancedBufferAttribute;
  private buf: StreetGlowSoA | null = null;
  private signature = -1;

  constructor(nightUniform: { value: number }) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this.colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_STREET_GLOW * 3), 3);
    this.openAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_STREET_GLOW * 4), 4);
    geo.setAttribute('aColor', this.colorAttr);
    geo.setAttribute('aOpen', this.openAttr);
    const wx = getWeatherUniforms();
    const mat = new THREE.ShaderMaterial({
      uniforms: { uNight: nightUniform, uDim: getDimUniform(), uWet: wx.uWet },
      vertexShader: `
attribute vec3 aColor;
attribute vec4 aOpen;
varying vec2 vLocal;
varying vec3 vColor;
varying vec4 vOpen;
varying vec3 vWPos;
void main() {
  vLocal = position.xz + 0.5;
  vColor = aColor;
  vOpen = aOpen;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
      fragmentShader: `
uniform float uNight;
uniform float uDim;
uniform float uWet;
varying vec2 vLocal;
varying vec3 vColor;
varying vec4 vOpen;
varying vec3 vWPos;
float sgH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float sgN(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(sgH(i),sgH(i+vec2(1.0,0.0)),f.x), mix(sgH(i+vec2(0.0,1.0)),sgH(i+vec2(1.0,1.0)),f.x), f.y); }
void main() {
  // vOpen = north, east, south, west: closed sides fade to nothing so the wash stays on the street.
  vec4 edge = vec4(vLocal.y, 1.0 - vLocal.x, 1.0 - vLocal.y, vLocal.x);
  vec4 f = mix(smoothstep(vec4(0.0), vec4(0.24), edge), vec4(1.0), vOpen);
  float fade = f.x * f.y * f.z * f.w;
  float night = uNight * smoothstep(0.3, 0.8, uNight);
  float wetBoost = 1.0;
  if (uWet > 0.001) {
    float pud = smoothstep(0.54, 0.72, sgN(vWPos.xz * 0.55 + 3.7));
    float laneStreak = 0.72 + 0.28 * sgN(vWPos.xz * vec2(1.4, 3.8));
    wetBoost = 1.0 + uWet * (0.28 + 0.92 * pud) * laneStreak;
  }
  gl_FragColor = vec4(vColor * (fade * night * mix(1.0, 0.35, uDim) * wetBoost), 1.0);
}`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_STREET_GLOW);
    this.mesh.name = 'night-street-glow';
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
  }

  get count(): number {
    return this.mesh.count;
  }

  /** Returns false when nothing the wash depends on has changed (no sampling, no upload). */
  rebuild(tiles: Tile[][], surfaceY: (surface: GlowSurface, x: number, z: number) => number): boolean {
    const signature = streetGlowSignature(tiles);
    if (signature === this.signature) return false;
    this.signature = signature;
    const b = (this.buf = collectStreetGlowInto(tiles, surfaceY, this.buf));
    const col = this.colorAttr.array as Float32Array;
    const open = this.openAttr.array as Float32Array;
    for (let i = 0; i < b.count; i++) {
      _norm.set(b.nx[i], b.ny[i], b.nz[i]);
      _quat.setFromUnitVectors(_up, _norm);
      _pos.set(b.x[i], b.y[i], b.z[i]);
      this.mesh.setMatrixAt(i, _mat.compose(_pos, _quat, _scale));
      const c = GLOW_COLORS[b.color[i]];
      col[i * 3] = c[0];
      col[i * 3 + 1] = c[1];
      col[i * 3 + 2] = c[2];
      const m = b.open[i];
      open[i * 4] = m & 1 ? 1 : 0;
      open[i * 4 + 1] = m & 2 ? 1 : 0;
      open[i * 4 + 2] = m & 4 ? 1 : 0;
      open[i * 4 + 3] = m & 8 ? 1 : 0;
    }
    this.mesh.count = b.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    this.openAttr.needsUpdate = true;
    return true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
