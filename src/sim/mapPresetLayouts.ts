/**
 * Height-field layouts and post-processing for the map presets added with the world-gen wave
 * (alpine_fjord, river_delta, twin_peninsula) and the guarantees shared with the tuned Archipelago and Caldera.
 *
 * Pure and deterministic: everything derives from `seed` and `MAP_SIZE`, no Math.random, no DOM. `mapGen.ts` asks
 * `getPresetLayout` for the capital positions and a height shaper, runs its normal terrain classification on the
 * shaped height, then calls `finalizePresetMap` for the coastline / reachability guarantees.
 */
import { Coord, MAP_SIZE, MapPreset, Tile } from '../types.ts';

/** The presets this module shapes. The four original presets keep their inline code in mapGen.ts. */
export const LAYOUT_PRESETS: ReadonlySet<MapPreset> = new Set<MapPreset>(['alpine_fjord', 'river_delta', 'twin_peninsula']);

/** Presets that get the coastline / reachability guarantees (the new ones plus the two deliberately tuned ones). */
export const GUARANTEED_PRESETS: ReadonlySet<MapPreset> = new Set<MapPreset>([
  'alpine_fjord',
  'river_delta',
  'twin_peninsula',
  'archipelago_realms',
  'volcanic_caldera',
]);

/** A capital is guaranteed sea (or river) water within this many tiles on the guaranteed presets. */
export const GUARANTEED_COAST_TILES = 12;
/** A water body counts as a sea (not a pond) from this many tiles. */
export const SEA_MIN_TILES = 150;

export type HeightShaper = (x: number, y: number, baseHeight: number) => number;

export interface PresetLayout {
  spawns: Coord[];
  shape: HeightShaper;
}

// ---------------------------------------------------------------------------------------------------------------
// Small noise helpers (a private copy, so this module does not import mapGen.ts and form a cycle)
// ---------------------------------------------------------------------------------------------------------------

function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function vnoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  return (
    hash2(ix, iy, seed) * (1 - u) * (1 - v) +
    hash2(ix + 1, iy, seed) * u * (1 - v) +
    hash2(ix, iy + 1, seed) * (1 - u) * v +
    hash2(ix + 1, iy + 1, seed) * u * v
  );
}

function fbm3(x: number, y: number, seed: number): number {
  let val = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < 3; i++) {
    val += amp * vnoise(x * freq, y * freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return val / norm;
}

function smoothstep(e0: number, e1: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clampN(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** A phase in [0, 2pi) that depends only on the seed and a salt. */
function phase(seed: number, salt: number): number {
  return hash2(salt, salt * 7 + 3, seed + 12345) * Math.PI * 2;
}

// ---------------------------------------------------------------------------------------------------------------
// Polylines with a half-width at every vertex (rivers, fjords, valleys)
// ---------------------------------------------------------------------------------------------------------------

interface Path {
  xs: number[];
  ys: number[];
  /** Half-width of the channel (or corridor) at each vertex, in tiles. */
  ws: number[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  maxW: number;
}

function makePath(pts: Array<{ x: number; y: number; w: number }>): Path {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const ws = pts.map((p) => p.w);
  return {
    xs,
    ys,
    ws,
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
    maxW: Math.max(...ws),
  };
}

/** Distance to the nearest vertex of the path (vertices are 1.5 tiles apart) and that vertex's half-width. */
function nearestOnPath(p: Path, x: number, y: number, reach: number): { d: number; w: number } | null {
  const pad = p.maxW + reach;
  if (x < p.minX - pad || x > p.maxX + pad || y < p.minY - pad || y > p.maxY + pad) return null;
  let best = Infinity;
  let bw = 0;
  for (let i = 0; i < p.xs.length; i++) {
    const dx = p.xs[i] - x;
    const dy = p.ys[i] - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < best) {
      best = d2;
      bw = p.ws[i];
    }
  }
  return { d: Math.sqrt(best), w: bw };
}

/**
 * A meandering path from (x0,y0) to (x1,y1). `amp` is the side-to-side swing in tiles, `waves` how many swings,
 * `w0`/`w1` the half-width at the start and end. The swing is zero at both ends so paths join cleanly.
 */
function meander(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  amp: number,
  waves: number,
  ph: number,
  w0: number,
  w1: number
): Array<{ x: number; y: number; w: number }> {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(2, Math.ceil(len / 1.5));
  const nx = -(y1 - y0) / (len || 1);
  const ny = (x1 - x0) / (len || 1);
  const out: Array<{ x: number; y: number; w: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const swing = amp * Math.sin(t * Math.PI * waves + ph) * Math.sin(t * Math.PI);
    out.push({
      x: x0 + (x1 - x0) * t + nx * swing,
      y: y0 + (y1 - y0) * t + ny * swing,
      w: lerp(w0, w1, t),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// alpine_fjord: steep ridges, long fjord inlets from the western sea, flat valley floors, snow-line peaks
// ---------------------------------------------------------------------------------------------------------------

function alpineFjordLayout(seed: number): PresetLayout {
  const N = MAP_SIZE;
  const half = N / 2;
  const p0 = phase(seed, 1);
  const p1 = phase(seed, 2);
  const coastX = (y: number): number =>
    N * (0.095 + 0.035 * Math.sin((y / N) * 7 + p0) + 0.02 * Math.sin((y / N) * 17 + p1));

  const y0s = [0.18, 0.42, 0.66, 0.86].map((v) => v * N);
  const lens = [0.3, 0.38, 0.33, 0.28].map((v) => v * N);
  const fjords: Path[] = [];
  const heads: Coord[] = [];
  for (let k = 0; k < y0s.length; k++) {
    const pa = phase(seed, 10 + k);
    const pb = phase(seed, 20 + k);
    const pts: Array<{ x: number; y: number; w: number }> = [];
    const steps = Math.floor(lens[k] / 1.5);
    for (let i = 0; i <= steps; i++) {
      const s = i * 1.5;
      const head = smoothstep(lens[k] * 0.78, lens[k], s);
      pts.push({
        x: coastX(y0s[k]) - 6 + s,
        y: y0s[k] + 7 * Math.sin(s / 22 + pa) + 4 * Math.sin(s / 9 + pb),
        w: (3.2 + 0.9 * Math.sin(s / 15 + k)) * (1 - 0.45 * head),
      });
    }
    fjords.push(makePath(pts));
    const last = pts[pts.length - 1];
    heads.push({ x: Math.round(last.x), y: Math.round(last.y) });
  }

  // Capitals sit on the flat floor just past three fjord heads: coast about ten tiles away, the trunk valley links them.
  const spawnOf = (k: number): Coord => ({
    x: clampN(heads[k].x + 10, 8, N - 9),
    y: clampN(heads[k].y, 8, N - 9),
  });
  const spawns = [spawnOf(1), spawnOf(0), spawnOf(2)];
  const basinCentres = [spawnOf(0), spawnOf(1), spawnOf(2), spawnOf(3)];

  // Trunk valley: a narrow flat floor joining the basins from north to south, so every capital has a land route.
  const valleys: Path[] = [];
  for (let k = 0; k < basinCentres.length - 1; k++) {
    const a = basinCentres[k];
    const b = basinCentres[k + 1];
    valleys.push(makePath(meander(a.x, a.y, b.x, b.y, 5, 2.4, phase(seed, 40 + k), 2.4, 2.4)));
  }
  const basins = basinCentres.map((c) => ({ x: c.x, y: c.y }));

  const shape: HeightShaper = (x, y, base) => {
    const edge = Math.max(Math.abs(x - half) / half, Math.abs(y - half) / half);
    const fall = Math.pow(edge, 2.4) * 0.55;
    const f = 0.036;
    const r1 = 1 - Math.abs(2 * fbm3(x * f, y * f, seed + 31) - 1);
    const r2 = 1 - Math.abs(2 * fbm3(x * f * 2.1 + 50, y * f * 2.1, seed + 57) - 1);
    const ridge = Math.pow(r1 * 0.7 + r2 * 0.3, 1.5);
    const cx = coastX(y);
    const inland = smoothstep(cx - 2, cx + 14, x);
    const land = 0.32 + 0.66 * ridge * (0.55 + 0.45 * inland) + (base - 0.55) * 0.15 - fall;
    const coast = smoothstep(cx - 3, cx + 3, x);
    let h = lerp(0.08, land, coast);

    for (const fj of fjords) {
      const near = nearestOnPath(fj, x, y, 3.4);
      if (near && near.d < near.w + 3.2) {
        const wall = smoothstep(near.w, near.w + 3.2, near.d);
        h = Math.min(h, lerp(0.09, h, wall));
      }
    }
    const floorH = 0.44 + 0.03 * Math.sin(x * 0.21 + y * 0.17);
    for (const v of valleys) {
      const near = nearestOnPath(v, x, y, 2.6);
      if (near && near.d < near.w + 2.4) {
        const mask = 1 - smoothstep(near.w, near.w + 2.4, near.d);
        h = lerp(h, floorH, mask);
      }
    }
    for (const b of basins) {
      const d = Math.hypot(x - b.x, y - b.y);
      if (d < 16) h = lerp(h, floorH, 1 - smoothstep(10, 16, d));
    }
    return h;
  };
  return { spawns, shape };
}

// ---------------------------------------------------------------------------------------------------------------
// river_delta: a trunk river fanning into distributaries, flat fertile land, wetlands, a sea mouth to the south
// ---------------------------------------------------------------------------------------------------------------

function riverDeltaLayout(seed: number): PresetLayout {
  const N = MAP_SIZE;
  const half = N / 2;
  const p0 = phase(seed, 3);
  const p1 = phase(seed, 4);
  const ySea = (x: number): number => N * (0.8 + 0.025 * Math.sin((x / N) * 8 + p0) + 0.015 * Math.sin((x / N) * 21 + p1));

  type Seg = { path: Path; depthH: number };
  const segs: Seg[] = [];
  const add = (pts: Array<{ x: number; y: number; w: number }>, depthH: number): void => {
    segs.push({ path: makePath(pts), depthH });
  };
  const sway = (hash2(5, 6, seed) - 0.5) * 20;
  const bx = half + sway;
  const by = 0.5 * N;
  // Trunk (about 7 wide) from the north edge down to the branch point.
  add(meander(half, 0, bx, by, 9, 3.2, phase(seed, 5), 3.5, 3.3), 0.12);
  // Level one: west, centre and east arms.
  const westC = { x: bx - 28 + (hash2(7, 1, seed) - 0.5) * 8, y: 0.64 * N };
  const eastC = { x: bx + 28 + (hash2(7, 2, seed) - 0.5) * 8, y: 0.64 * N };
  const midC = { x: bx + (hash2(7, 3, seed) - 0.5) * 6, y: 0.66 * N };
  add(meander(bx, by, westC.x, westC.y, 4, 2, phase(seed, 6), 2.6, 2.1), 0.17);
  add(meander(bx, by, eastC.x, eastC.y, 4, 2, phase(seed, 7), 2.6, 2.1), 0.17);
  add(meander(bx, by, midC.x, midC.y, 4, 2, phase(seed, 8), 2.6, 2.2), 0.17);
  // Level two: each arm splits again; the mouths run a few tiles into the sea.
  const mouthY = (x: number): number => ySea(x) + 7;
  const mouths: Coord[] = [
    { x: westC.x - 16, y: mouthY(westC.x - 16) },
    { x: westC.x + 7, y: mouthY(westC.x + 7) },
    { x: midC.x - 8, y: mouthY(midC.x - 8) },
    { x: midC.x + 9, y: mouthY(midC.x + 9) },
    { x: eastC.x - 7, y: mouthY(eastC.x - 7) },
    { x: eastC.x + 16, y: mouthY(eastC.x + 16) },
  ];
  const arms = [westC, westC, midC, midC, eastC, eastC];
  for (let i = 0; i < mouths.length; i++) {
    add(meander(arms[i].x, arms[i].y, mouths[i].x, mouths[i].y, 3.4, 2.2, phase(seed, 20 + i), 2.0, 1.7), 0.2);
  }
  // Two cross-channels between neighbouring distributaries make islands and loops.
  const cross = (a: Coord, b: Coord, salt: number): void =>
    add(meander(a.x, a.y, b.x, b.y, 1.6, 1.4, phase(seed, salt), 1.2, 1.2), 0.21);
  cross({ x: lerp(westC.x, mouths[0].x, 0.55), y: lerp(westC.y, mouths[0].y, 0.55) }, { x: lerp(westC.x, mouths[1].x, 0.5), y: lerp(westC.y, mouths[1].y, 0.5) }, 60);
  cross({ x: lerp(eastC.x, mouths[4].x, 0.5), y: lerp(eastC.y, mouths[4].y, 0.5) }, { x: lerp(eastC.x, mouths[5].x, 0.55), y: lerp(eastC.y, mouths[5].y, 0.55) }, 61);

  // Capitals on dry ground near water: two on the trunk banks, one on the west plain by the lower delta.
  const trunkAt = (t: number): Coord => {
    const trunk = segs[0].path;
    const i = Math.min(trunk.xs.length - 1, Math.floor(t * (trunk.xs.length - 1)));
    return { x: trunk.xs[i], y: trunk.ys[i] };
  };
  const t1 = trunkAt(0.78);
  const t2 = trunkAt(0.42);
  // The third capital sits on the broad west plain beside the lower delta, a few tiles in from the westmost channel.
  const lobe = { x: Math.round(westC.x - 30), y: Math.round(0.7 * N) };
  const spawns: Coord[] = [
    { x: Math.round(t1.x - 12), y: Math.round(t1.y) },
    { x: Math.round(t2.x + 12), y: Math.round(t2.y) },
    lobe,
  ].map((c) => ({ x: clampN(c.x, 8, N - 9), y: clampN(c.y, 8, N - 9) }));

  const shape: HeightShaper = (x, y, base) => {
    const px = x / N;
    const py = y / N;
    const edgeX = Math.abs(x - half) / half;
    const fallX = Math.pow(edgeX, 2.4) * 0.5;
    const rise = (0.8 - py) * 0.16;
    const hillsN = 0.42 * smoothstep(0.2, 0.38, Math.abs(px - 0.5)) * (1 - smoothstep(0.1, 0.45, py));
    let h = 0.4 + 0.1 * (fbm3(x * 0.05, y * 0.05, seed + 11) - 0.5) * 2 + (base - 0.55) * 0.08 + rise + hillsN - fallX;
    const seaMask = smoothstep(-4, 6, y - ySea(x));
    h = lerp(h, 0.07, seaMask);
    if (py > 0.52 && py < 0.8 && fbm3(x * 0.09 + 40, y * 0.09, seed + 23) > 0.7) h = Math.min(h, 0.22);
    for (const s of segs) {
      const near = nearestOnPath(s.path, x, y, 2.4);
      if (near && near.d < near.w + 2) {
        const bank = smoothstep(near.w, near.w + 2, near.d);
        h = Math.min(h, lerp(s.depthH, h, bank));
      }
    }
    return h;
  };
  return { spawns, shape };
}

// ---------------------------------------------------------------------------------------------------------------
// twin_peninsula: two long peninsulas on a northern landmass, a bay between them, an isthmus, harbour coves
// ---------------------------------------------------------------------------------------------------------------

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : clampN(((px - ax) * vx + (py - ay) * vy) / len2, 0, 1);
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

function twinPeninsulaLayout(seed: number): PresetLayout {
  const N = MAP_SIZE;
  const half = N / 2;
  const r = 0.085 * N;
  const west = { ax: 0.27 * N, ay: 0.2 * N, bx: 0.27 * N, by: 0.8 * N };
  const east = { ax: 0.73 * N, ay: 0.2 * N, bx: 0.73 * N, by: 0.72 * N };
  const isthmusY = 0.46 * N;
  const isthmusHalf = 3.6;
  const coves: Array<{ x: number; y: number; r: number }> = [];
  for (let k = 0; k < 4; k++) {
    const yy = (0.42 + k * 0.1) * N;
    const jitter = (hash2(k, 77, seed) - 0.5) * 8;
    coves.push({ x: west.ax + r * 0.9 + 1, y: yy + jitter, r: 4.5 });
    coves.push({ x: east.ax - r * 0.9 - 1, y: yy + 12 + jitter, r: 4.5 });
  }
  coves.push({ x: west.ax - r * 0.9 - 1, y: 0.62 * N, r: 5 }, { x: east.ax + r * 0.9 + 1, y: 0.56 * N, r: 5 });

  const spawns: Coord[] = [
    { x: Math.round(west.ax + r - 9), y: Math.round(0.64 * N) },
    { x: Math.round(east.ax - r + 9), y: Math.round(0.58 * N) },
    { x: Math.round(half), y: Math.round(0.3 * N - 10) },
  ];

  const shape: HeightShaper = (x, y, base) => {
    const coastNoise = (fbm3(x * 0.06, y * 0.06, seed + 71) - 0.5) * 9;
    const dW = distToSegment(x, y, west.ax, west.ay, west.bx, west.by);
    const dE = distToSegment(x, y, east.ax, east.ay, east.bx, east.by);
    // Northern landmass joins both peninsulas: a band between y = 0.07N and y = 0.3N.
    const bandD = Math.max(
      Math.abs(y - 0.185 * N) - 0.115 * N,
      Math.abs(x - half) - 0.4 * N
    );
    // Isthmus across the bay.
    const isthD = Math.max(Math.abs(y - isthmusY) - isthmusHalf, Math.abs(x - half) - 0.3 * N);
    const d = Math.min(dW - r, dE - r, bandD, isthD) + coastNoise;
    // d < 0 inside land. Flat top, beach slope, then sea.
    let h = lerp(0.5, 0.1, smoothstep(-9, 2.5, d));
    // Spine of low hills down each peninsula.
    const spine = Math.exp(-Math.pow(Math.min(Math.abs(x - west.ax), Math.abs(x - east.ax)) / 7, 2));
    if (d < -4) h += 0.16 * spine * (0.6 + 0.8 * fbm3(x * 0.08, y * 0.08, seed + 79));
    h += (base - 0.55) * 0.12;
    // Harbour coves.
    for (const c of coves) {
      const dc = Math.hypot(x - c.x, y - c.y);
      if (dc < c.r + 2.5) h = Math.min(h, lerp(0.2, h, smoothstep(c.r - 1, c.r + 2.5, dc)));
    }
    // Isthmus keeps its low sandy crown.
    if (isthD < -1) h = Math.min(Math.max(h, 0.33), 0.43);
    return h;
  };
  return { spawns, shape };
}

/** Capital positions and the height shaper for a layout preset, or null for the four original presets. */
export function getPresetLayout(preset: MapPreset, seed: number): PresetLayout | null {
  if (preset === 'alpine_fjord') return alpineFjordLayout(seed);
  if (preset === 'river_delta') return riverDeltaLayout(seed);
  if (preset === 'twin_peninsula') return twinPeninsulaLayout(seed);
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Post-processing guarantees: a harbour near every capital and a route between every pair of capitals
// ---------------------------------------------------------------------------------------------------------------

const N4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

interface Regions {
  comp: Int32Array;
  sizes: number[];
}

/** 4-connected regions of tiles matching `pred`; `comp[i]` is the region id (or -1) of packed tile `y*N+x`. */
export function labelRegions(tiles: Tile[][], pred: (t: Tile) => boolean): Regions {
  const comp = new Int32Array(MAP_SIZE * MAP_SIZE).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const start = y * MAP_SIZE + x;
      if (comp[start] >= 0 || !pred(tiles[y][x])) continue;
      const id = sizes.length;
      let n = 0;
      comp[start] = id;
      stack.push(start);
      while (stack.length > 0) {
        const p = stack.pop() as number;
        n++;
        const px = p % MAP_SIZE;
        const py = (p - px) / MAP_SIZE;
        for (const [dx, dy] of N4) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
          const q = ny * MAP_SIZE + nx;
          if (comp[q] >= 0 || !pred(tiles[ny][nx])) continue;
          comp[q] = id;
          stack.push(q);
        }
      }
      sizes.push(n);
    }
  }
  return { comp, sizes };
}

export const isWaterTile = (t: Tile): boolean => t.elevation === 0;
export const isBuildableTile = (t: Tile): boolean => t.elevation >= 1 && t.elevation <= 2 && t.terrain !== 'lava';

function toWater(t: Tile, deep = false): void {
  t.elevation = 0;
  t.terrain = deep ? 'deep_water' : 'water';
  t.moisture = 100;
  t.fertility = 15;
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  t.watered = true;
  t.landValue = 45;
}

function toLand(t: Tile, terrain: 'sand' | 'grass' | 'fertile'): void {
  t.elevation = 1;
  t.terrain = terrain;
  t.moisture = terrain === 'fertile' ? 75 : terrain === 'sand' ? 30 : 55;
  t.fertility = terrain === 'fertile' ? 88 : terrain === 'grass' ? 60 : 24;
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  t.watered = t.moisture >= 45;
  t.landValue = 38;
}

function carveDisc(tiles: Tile[][], cx: number, cy: number, radius: number, apply: (t: Tile) => void): void {
  const r = Math.ceil(radius);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const x = Math.round(cx) + dx;
      const y = Math.round(cy) + dy;
      if (x < 2 || y < 2 || x >= MAP_SIZE - 2 || y >= MAP_SIZE - 2) continue;
      if (Math.hypot(x - cx, y - cy) <= radius) apply(tiles[y][x]);
    }
  }
}

function carveLine(
  tiles: Tile[][],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
  apply: (t: Tile) => void
): void {
  const len = Math.hypot(bx - ax, by - ay);
  const steps = Math.max(1, Math.ceil(len * 2));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    carveDisc(tiles, ax + (bx - ax) * t, ay + (by - ay) * t, radius, apply);
  }
}

/** Distance from `s` to the nearest tile of a sea-sized water body, with that tile; null if none within `reach`. */
export function nearestSea(
  tiles: Tile[][],
  water: Regions,
  s: Coord,
  reach: number
): { d: number; x: number; y: number } | null {
  let best: { d: number; x: number; y: number } | null = null;
  const x0 = Math.max(0, s.x - reach);
  const x1 = Math.min(MAP_SIZE - 1, s.x + reach);
  const y0 = Math.max(0, s.y - reach);
  const y1 = Math.min(MAP_SIZE - 1, s.y + reach);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (tiles[y][x].elevation !== 0) continue;
      const id = water.comp[y * MAP_SIZE + x];
      if (id < 0 || water.sizes[id] < SEA_MIN_TILES) continue;
      const d = Math.hypot(x - s.x, y - s.y);
      if (!best || d < best.d) best = { d, x, y };
    }
  }
  return best;
}

/** Carve a short channel and a small harbour basin so that open water lies within `maxDist` of the capital. */
function ensureHarbour(tiles: Tile[][], s: Coord, maxDist: number): void {
  const water = labelRegions(tiles, isWaterTile);
  const sea = nearestSea(tiles, water, s, 90);
  if (!sea) return;
  if (sea.d <= maxDist) return;
  const len = Math.hypot(s.x - sea.x, s.y - sea.y);
  const ux = (s.x - sea.x) / len;
  const uy = (s.y - sea.y) / len;
  // The basin sits eight tiles from the capital on the line to the sea; the channel runs from the sea to it.
  const bx = s.x - ux * 8;
  const by = s.y - uy * 8;
  carveLine(tiles, sea.x, sea.y, bx, by, 1.5, (t) => toWater(t));
  carveDisc(tiles, bx, by, 3.2, (t) => toWater(t));
  // A sandy shore ring so docks have a landing.
  for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      const x = Math.round(bx) + dx;
      const y = Math.round(by) + dy;
      if (x < 2 || y < 2 || x >= MAP_SIZE - 2 || y >= MAP_SIZE - 2) continue;
      const d = Math.hypot(x - bx, y - by);
      const t = tiles[y][x];
      if (d > 3.2 && d <= 4.7 && t.elevation > 0 && Math.hypot(x - s.x, y - s.y) > 6.5) {
        if (t.elevation > 1 || t.terrain === 'mountain' || t.terrain === 'hill') {
          toLand(t, 'sand');
        } else if (t.terrain !== 'sand') {
          t.terrain = 'sand';
          t.fertility = 24;
          t.resourceNode = 'none';
          t.resourceAmount = 0;
        }
      }
    }
  }
}

/** Remove islets (land regions not holding a capital) smaller than `minTiles`, turning them into shallows. */
export function pruneIslets(tiles: Tile[][], spawns: Coord[], minTiles: number): number {
  const land = labelRegions(tiles, (t) => t.elevation >= 1);
  const keep = new Set<number>();
  for (const s of spawns) {
    const id = land.comp[s.y * MAP_SIZE + s.x];
    if (id >= 0) keep.add(id);
  }
  let removed = 0;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const id = land.comp[y * MAP_SIZE + x];
      if (id < 0 || keep.has(id) || land.sizes[id] >= minTiles) continue;
      toWater(tiles[y][x]);
      removed++;
    }
  }
  return removed;
}

/**
 * Make sure every pair of capitals can reach each other by land (a buildable path) or by sea (the same sea-sized
 * water body). Only when neither holds, a three-tile land bridge is laid between them. Returns bridges laid.
 */
function ensureReachable(tiles: Tile[][], spawns: Coord[]): number {
  let laid = 0;
  for (let i = 0; i < spawns.length; i++) {
    for (let j = i + 1; j < spawns.length; j++) {
      const land = labelRegions(tiles, isBuildableTile);
      const a = land.comp[spawns[i].y * MAP_SIZE + spawns[i].x];
      const b = land.comp[spawns[j].y * MAP_SIZE + spawns[j].x];
      if (a >= 0 && a === b) continue;
      const water = labelRegions(tiles, isWaterTile);
      const sa = nearestSea(tiles, water, spawns[i], 40);
      const sb = nearestSea(tiles, water, spawns[j], 40);
      if (sa && sb && water.comp[sa.y * MAP_SIZE + sa.x] === water.comp[sb.y * MAP_SIZE + sb.x]) continue;
      carveLine(tiles, spawns[i].x, spawns[i].y, spawns[j].x, spawns[j].y, 1.5, (t) => {
        if (t.terrain === 'lava') return;
        toLand(t, 'grass');
      });
      laid++;
    }
  }
  return laid;
}

/** Wetland banks: grass next to open water turns fertile on the delta. */
function fertilizeBanks(tiles: Tile[][], radius: number): void {
  const mark = new Uint8Array(MAP_SIZE * MAP_SIZE);
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      if (tiles[y][x].elevation !== 0) continue;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
          mark[ny * MAP_SIZE + nx] = 1;
        }
      }
    }
  }
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = tiles[y][x];
      if (mark[y * MAP_SIZE + x] && t.elevation === 1 && t.terrain === 'grass') {
        t.terrain = 'fertile';
        t.fertility = 86;
        t.moisture = 76;
      }
    }
  }
}

/** The coastline and reachability guarantees for the new and the tuned presets. Mutates `tiles`. */
export function finalizePresetMap(preset: MapPreset, tiles: Tile[][], spawns: Coord[]): void {
  if (!GUARANTEED_PRESETS.has(preset)) return;
  if (preset === 'archipelago_realms') pruneIslets(tiles, spawns, 90);
  if (preset === 'river_delta') fertilizeBanks(tiles, 5);
  for (const s of spawns) ensureHarbour(tiles, s, GUARANTEED_COAST_TILES);
  ensureReachable(tiles, spawns);
}
