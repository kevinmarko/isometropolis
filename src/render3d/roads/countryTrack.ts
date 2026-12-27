/**
 * Dirt road as a country track (flag `gfxRoads`): muted earth with two soft wheel tracks, a grassy crown between them
 * and ragged verges that fade into the meadow. One vertex-coloured strip with no stacked decals, so every transition
 * is a gradient and nothing reads as a rail.
 *
 * The verge colour approximates the terrain under the tile (terrain3d `vertexColor`), so the track needs no grass
 * apron of its own. Widths and tones come from world position only: neighbouring tiles agree on their shared edge.
 */
import type { Season, Tile } from '../../types.ts';
import { getClimateTerrainPalette, type ClimateTerrainPalette } from '../climatePalettes.ts';
import { ELEV_UNIT } from '../coords3d.ts';
import { GeoBatch, RGB, mix, rgb, shade } from '../geoKit.ts';
import { applyAlpineRock, applyHillTint, applyMeadowTint } from '../terrain3d.ts';
import { fbm2, valueNoise2 } from '../terrainField.ts';
import type { RoadSplineResult } from './splines.ts';

/** Half width of the bare earth, its random swing, and the width of the worn verge outside it (tiles). */
export const TRACK_HALF_W = 0.205;
export const TRACK_JITTER = 0.07;
export const TRACK_VERGE_W = 0.075;
/** Wheel tracks: inner and outer offset from the centreline. */
const RUT_IN = 0.07;
const RUT_OUT = 0.135;
const CROWN = 0.025;
/** Lift between overlapping arms (diagonal and curved junctions only); above the 1 mm coplanar threshold. */
const ARM_LIFT = 0.0012;

export const TRACK_EARTH: RGB = rgb('#968567');
export const TRACK_RUT: RGB = rgb('#ab9a78');
/** Snowy winter: ruts dark enough for the weather shader to treat them as road, so the track stays visible. */
export const TRACK_RUT_SNOW: RGB = rgb('#6e6a63');
const TRACK_WORN: RGB = mix(TRACK_EARTH, TRACK_RUT, 0.5);

const FROST = rgb('#a9b3ad');
const AUTUMN = rgb('#b8a548');
const SPRING = rgb('#86cc5a');

/** The slice of surfaceRoads' per-tile height info the track needs. */
export interface TrackHeight {
  tx: number;
  ty: number;
  isFlat: boolean;
  diag00_11: boolean;
  yAt: (x: number, z: number) => number;
}

export interface TrackEnv {
  pal: ClimateTerrainPalette;
  terrain: Tile['terrain'];
  season: Season;
  snowy: boolean;
  /** Ground height in elevation levels at world (x, z), for the hillside tint. Set while a tile is drawn. */
  levelAt?: (x: number, z: number) => number;
  /** Sand away from any water: the terrain draws it as dry grass, not beach. */
  inland?: boolean;
  /** Climate id used to scale seasonal tinting on dirt-road verges (default keeps temperate unchanged). */
  climate?: string;
}

export function trackEnv(
  t: Tile,
  climate: Parameters<typeof getClimateTerrainPalette>[0],
  season: Season,
  snowy: boolean,
  inland = false
): TrackEnv {
  return { pal: getClimateTerrainPalette(climate), terrain: t.terrain, season, snowy, inland, climate };
}

/** Ground colour beside the track at world (x, z): the terrain builder's natural-ground recipe, without creases. */
export function verdureAt(env: TrackEnv, x: number, z: number): RGB {
  const { pal, terrain, season, snowy, climate } = env;
  const beach = terrain === 'sand' && !env.inland;
  const n = fbm2(x * 0.06, z * 0.06, 3);
  let c = n < 0.5 ? mix(pal.grassB, pal.grassA, n * 2) : mix(pal.grassA, pal.grassC, (n - 0.5) * 2);
  c = shade(c, 0.94 + 0.12 * fbm2(x * 0.04 + 50, z * 0.04 - 20, 9));
  if (beach) c = mix(c, pal.sand, 0.75);
  else if (terrain === 'sand') c = mix(c, pal.dryGrass, 0.3);
  else if (terrain === 'forest') c = mix(c, pal.forestFloor, 0.45);
  else if (terrain === 'hill' || terrain === 'mountain') c = mix(c, pal.hill, 0.2);
  else if (terrain === 'fertile') c = mix(c, pal.fertile, 0.2);
  if (!beach && terrain !== 'forest' && terrain !== 'mountain') c = applyMeadowTint(c, x, z, pal, season, snowy);
  // the ground's heath and pale grazing patches (gfxCliffs), or the verge shows as a band across them
  const level = env.levelAt?.(x, z) ?? 0;
  if (!beach) c = applyHillTint(c, x, z, level, pal, season, snowy);
  const seasonK = climate === 'arid' ? 0.22 : climate === 'tropical' ? 0.3 : climate === 'nordic' ? 1.0 : 1.0;
  if (season === 'Winter') c = snowy ? mix(c, pal.snow, 0.82) : mix(c, FROST, 0.5 * seasonK);
  else if (season === 'Autumn') c = mix(c, AUTUMN, 0.47 * (climate === 'arid' ? 0.18 : climate === 'tropical' ? 0.25 : 1.0));
  else if (season === 'Spring') c = mix(c, SPRING, 0.25 * (climate === 'arid' ? 0.18 : climate === 'tropical' ? 0.35 : climate === 'nordic' ? 0.65 : 1.0));
  // bare rock and the snow line on high mountain ground, or the verge shows green across a grey summit
  return terrain === 'mountain' ? applyAlpineRock(c, x, z, level, 1, pal, season, snowy) : c;
}

/** A point of a cross-section: world x/z and linear colour. */
type P = [number, number, number, number, number];

/**
 * A centreline sample. `fade` 0 = full profile, 1 = plain worn earth (junction end); `closed` also fades the verge
 * (arms that overlap another arm). `nominal` pins the widths, for ends that meet a junction square.
 */
interface Sample {
  x: number;
  z: number;
  nx: number;
  nz: number;
  fade?: number;
  closed?: boolean;
  nominal?: boolean;
}

const pt = (x: number, z: number, c: RGB): P => [x, z, c[0], c[1], c[2]];

const rutColour = (env: TrackEnv): RGB => (env.snowy && env.season === 'Winter' ? TRACK_RUT_SNOW : TRACK_RUT);

function toneAt(x: number, z: number): number {
  return 1 + 0.14 * (valueNoise2(x * 1.3, z * 1.3, 914) - 0.5);
}

function section(env: TrackEnv, s: Sample): P[] {
  const fade = s.fade ?? 0;
  const widths = (side: -1 | 1): [number, number] => {
    if (s.nominal) return [TRACK_HALF_W, TRACK_VERGE_W];
    const px = s.x + s.nx * side * TRACK_HALF_W;
    const pz = s.z + s.nz * side * TRACK_HALF_W;
    return [
      TRACK_HALF_W + TRACK_JITTER * (valueNoise2(px * 4.3, pz * 4.3, 911) - 0.5),
      TRACK_VERGE_W * (0.45 + 1.1 * valueNoise2(px * 6.7, pz * 6.7, 913)),
    ];
  };
  const [wl, fl] = widths(-1);
  const [wr, fr] = widths(1);
  const rut = rutColour(env);
  const at = (o: number, kind: 'verge' | 'edge' | 'rut' | 'crown'): P => {
    const x = s.x + s.nx * o;
    const z = s.z + s.nz * o;
    const grass = verdureAt(env, x, z);
    const tone = toneAt(x, z);
    if (kind === 'verge') return pt(x, z, s.closed && fade > 0 ? mix(grass, shade(TRACK_WORN, tone), fade) : grass);
    let c = kind === 'rut' ? rut : kind === 'crown' ? mix(TRACK_EARTH, grass, 0.52) : mix(TRACK_EARTH, grass, 0.34);
    if (fade > 0) c = mix(c, TRACK_WORN, fade);
    return pt(x, z, shade(c, tone));
  };
  return [
    at(-(wl + fl), 'verge'),
    at(-wl, 'edge'),
    at(-RUT_OUT, 'rut'),
    at(-RUT_IN, 'rut'),
    at(-CROWN, 'crown'),
    at(CROWN, 'crown'),
    at(RUT_IN, 'rut'),
    at(RUT_OUT, 'rut'),
    at(wr, 'edge'),
    at(wr + fr, 'verge'),
  ];
}

/** Keeps the part of a convex polygon where `side * s(p) >= 0`, interpolating colour along cut edges. */
function clip(poly: P[], s: (p: P) => number, side: 1 | -1): P[] {
  const out: P[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const sc = side * s(cur);
    const sp = side * s(prev);
    const cut = (): P => {
      const u = sp / (sp - sc);
      return prev.map((v, k) => v + (cur[k] - v) * u) as P;
    };
    if (sc >= -1e-9) {
      if (sp < -1e-9) out.push(cut());
      out.push(cur);
    } else if (sp >= -1e-9) {
      out.push(cut());
    }
  }
  return out;
}

function fan(g: GeoBatch, hi: TrackHeight, poly: P[], lift: number): void {
  for (let i = 2; i < poly.length; i++) {
    const a = poly[0];
    let b = poly[i - 1];
    let c = poly[i];
    const ay = hi.yAt(a[0], a[1]) + lift;
    let by = hi.yAt(b[0], b[1]) + lift;
    let cy = hi.yAt(c[0], c[1]) + lift;
    let ux = b[0] - a[0], uy = by - ay, uz = b[1] - a[1];
    let vx = c[0] - a[0], vy = cy - ay, vz = c[1] - a[1];
    let ny = uz * vx - ux * vz;
    if (ny < 0) {
      [b, c] = [c, b];
      [by, cy] = [cy, by];
      [ux, uy, uz, vx, vy, vz] = [vx, vy, vz, ux, uy, uz];
      ny = -ny;
    }
    const nx = uy * vz - uz * vy;
    const nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l <= 1e-7) continue;
    g.pushTriRaw(
      [a[0], ay, a[1]], [b[0], by, b[1]], [c[0], cy, c[1]], nx / l, ny / l, nz / l,
      a[2], a[3], a[4], b[2], b[3], b[4], c[2], c[3], c[4], 0
    );
  }
}

/** One gradient triangle laid on the tile, split along the terrain diagonal on slopes. */
function tri(g: GeoBatch, hi: TrackHeight, a: P, b: P, c: P, lift: number): void {
  if (hi.isFlat) {
    fan(g, hi, [a, b, c], lift);
    return;
  }
  const s = hi.diag00_11
    ? (p: P): number => p[0] - hi.tx - (p[1] - hi.ty)
    : (p: P): number => p[0] - hi.tx + (p[1] - hi.ty) - 1;
  fan(g, hi, clip([a, b, c], s, 1), lift);
  fan(g, hi, clip([a, b, c], s, -1), lift);
}

function quad(g: GeoBatch, hi: TrackHeight, a: P, b: P, c: P, d: P, lift: number): void {
  tri(g, hi, a, b, c, lift);
  tri(g, hi, a, c, d, lift);
}

function strip(g: GeoBatch, hi: TrackHeight, env: TrackEnv, samples: Sample[], lift = 0): void {
  let prev = section(env, samples[0]);
  for (let i = 1; i < samples.length; i++) {
    const cur = section(env, samples[i]);
    for (let k = 0; k + 1 < cur.length; k++) quad(g, hi, prev[k], cur[k], cur[k + 1], prev[k + 1], lift);
    prev = cur;
  }
}

/** Samples along a polyline of [x, z], with optional end tangents. */
function polySamples(pts: ReadonlyArray<readonly [number, number]>, startTan?: [number, number], endTan?: [number, number]): Sample[] {
  return pts.map(([x, z], i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b[0] - a[0];
    let dz = b[1] - a[1];
    if (i === 0 && startTan) [dx, dz] = startTan;
    else if (i === pts.length - 1 && endTan) [dx, dz] = endTan;
    const l = Math.hypot(dx, dz) || 1;
    return { x, z, nx: -dz / l, nz: dx / l };
  });
}

const SIDES: ReadonlyArray<readonly [number, number, number]> = [
  // ortho mask bit, direction x, direction z
  [1, 0, -1],
  [2, 1, 0],
  [4, 0, 1],
  [8, -1, 0],
];

/** Junctions and dead ends: a worn square in the middle, a strip to each connected edge, soft verges elsewhere. */
function hub(g: GeoBatch, hi: TrackHeight, env: TrackEnv, mask: number): void {
  const cx = hi.tx + 0.5;
  const cz = hi.ty + 0.5;
  const w = TRACK_HALF_W;
  const d = w + TRACK_VERGE_W;
  const worn = (x: number, z: number): P => pt(x, z, shade(TRACK_WORN, toneAt(x, z)));
  const grass = (x: number, z: number): P => pt(x, z, verdureAt(env, x, z));
  const centre = pt(cx, cz, shade(rutColour(env), toneAt(cx, cz)));
  for (const [bit, dx, dz] of SIDES) {
    const rx = -dz;
    const rz = dx;
    const open = (mask & bit) !== 0;
    // inner square: one wedge per side
    const i0 = worn(cx + dx * w - rx * w, cz + dz * w - rz * w);
    const i1 = worn(cx + dx * w + rx * w, cz + dz * w + rz * w);
    tri(g, hi, centre, i0, i1, 0);
    const outer = open ? worn : grass;
    const o0 = outer(cx + dx * d - rx * w, cz + dz * d - rz * w);
    const o1 = outer(cx + dx * d + rx * w, cz + dz * d + rz * w);
    quad(g, hi, i0, o0, o1, i1, 0);
    if (open) {
      strip(g, hi, env, [
        { x: cx + dx * 0.5, z: cz + dz * 0.5, nx: rx, nz: rz },
        { x: cx + dx * d, z: cz + dz * d, nx: rx, nz: rz, fade: 1, nominal: true },
      ]);
    }
  }
  // corner squares between neighbouring sides
  for (const [bit, dx, dz] of SIDES) {
    const next = bit === 8 ? 1 : bit * 2;
    const ex = -dz;
    const ez = dx;
    const inner = worn(cx + (dx + ex) * w, cz + (dz + ez) * w);
    const alongA = ((mask & bit) !== 0 ? worn : grass)(cx + dx * d + ex * w, cz + dz * d + ez * w);
    const far = grass(cx + (dx + ex) * d, cz + (dz + ez) * d);
    const alongB = ((mask & next) !== 0 ? worn : grass)(cx + dx * w + ex * d, cz + dz * w + ez * d);
    quad(g, hi, inner, alongA, far, alongB, 0);
  }
}

const PATCH_SEGS = 16;

/**
 * Worn round patch under arms that meet at an angle: their square ends would otherwise leave a notch on the outside of
 * the turn, and a diagonal dead end would be cut off at 45 degrees.
 */
function patch(g: GeoBatch, hi: TrackHeight, env: TrackEnv, cx: number, cz: number): void {
  const worn = (x: number, z: number): P => pt(x, z, shade(TRACK_WORN, toneAt(x, z)));
  const centre = pt(cx, cz, shade(rutColour(env), toneAt(cx, cz)));
  const at = (k: number, r: number): [number, number] => {
    const a = (k / PATCH_SEGS) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  };
  for (let k = 0; k < PATCH_SEGS; k++) {
    const i0 = worn(...at(k, TRACK_HALF_W));
    const i1 = worn(...at(k + 1, TRACK_HALF_W));
    tri(g, hi, centre, i0, i1, 0);
    const [ax, az] = at(k, TRACK_HALF_W + TRACK_VERGE_W);
    const [bx, bz] = at(k + 1, TRACK_HALF_W + TRACK_VERGE_W);
    quad(g, hi, i0, pt(ax, az, verdureAt(env, ax, az)), pt(bx, bz, verdureAt(env, bx, bz)), i1, 0);
  }
}

/** Arc round the inner corner of a 90 degree bend: the same curve the paved bends use. */
function bendSamples(tx: number, ty: number, mask: number): Sample[] {
  const east = (mask & 2) !== 0;
  const south = (mask & 4) !== 0;
  const sx = east ? -1 : 1;
  const sz = south ? -1 : 1;
  const ox = east ? tx + 1 : tx;
  const oz = south ? ty + 1 : ty;
  const out: Sample[] = [];
  const segs = 6;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const cu = 1 - t * t;
    const cv = t * (2 - t);
    const x = ox + sx * 0.5 * cu;
    const z = oz + sz * 0.5 * cv;
    // derivative of (cu, cv), mirrored into the tile's quadrant; the normal points away from the pivot
    const dx = sx * -2 * t;
    const dz = sz * (2 - 2 * t);
    const l = Math.hypot(dx, dz) || 1;
    let nx = -dz / l;
    let nz = dx / l;
    if (nx * (x - ox) + nz * (z - oz) < 0) {
      nx = -nx;
      nz = -nz;
    }
    out.push({ x, z, nx, nz });
  }
  return out;
}

/** Draws the track surface of dirt tile (hi.tx, hi.ty) into `g` (the flat ground batch). */
export function emitCountryTrack(
  g: GeoBatch,
  hi: TrackHeight,
  env: TrackEnv,
  spline: RoadSplineResult,
  curved: boolean
): void {
  const { tx, ty } = hi;
  env = { ...env, levelAt: (x, z) => hi.yAt(x, z) / ELEV_UNIT };
  const topo = spline.topology;
  const flat = (pts: ReadonlyArray<readonly [number, number, number]>): Array<[number, number]> => pts.map((p) => [p[0], p[2]]);

  /** Branches that overlap each other: each arm is all earth near the middle (verge too) and opens up outwards. */
  const branches = (): void => {
    spline.arms.forEach((arm, k) => {
      const pts = flat(arm.pts);
      const s = polySamples(pts);
      s[0].nominal = true; // the same width as the patch under the meeting point
      for (const near of s.slice(0, 2)) {
        near.fade = 1;
        near.closed = true;
      }
      strip(g, hi, env, s, ARM_LIFT * (k + 1));
    });
  };

  if (curved && spline.startTan && spline.endTan) {
    strip(g, hi, env, polySamples(flat(spline.centerline), spline.startTan, spline.endTan));
    branches();
    return;
  }
  if (topo.diagMask !== 0) {
    if (topo.orthoMask === 0 && (topo.diagMask === 5 || topo.diagMask === 10)) {
      strip(g, hi, env, polySamples(flat(spline.centerline)));
    } else {
      if (spline.arms.length > 0) patch(g, hi, env, spline.arms[0].pts[0][0], spline.arms[0].pts[0][2]);
      branches();
    }
    return;
  }
  const m = topo.orthoMask;
  if (m === 5 || m === 10) {
    const s: Sample[] = [];
    for (let i = 0; i <= 3; i++) {
      s.push(m === 5 ? { x: tx + 0.5, z: ty + i / 3, nx: -1, nz: 0 } : { x: tx + i / 3, z: ty + 0.5, nx: 0, nz: 1 });
    }
    strip(g, hi, env, s);
    return;
  }
  if (m === 3 || m === 6 || m === 12 || m === 9) {
    strip(g, hi, env, bendSamples(tx, ty, m));
    return;
  }
  hub(g, hi, env, m);
}
