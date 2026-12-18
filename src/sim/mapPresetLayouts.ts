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
export const LAYOUT_PRESETS: ReadonlySet<MapPreset> = new Set<MapPreset>([
  'alpine_fjord',
  'river_delta',
  'twin_peninsula',
  'atoll_lagoon',
  'canyon_gorge',
  'coastal_highlands',
]);

/** Presets that get the coastline / reachability guarantees (the new ones plus the two deliberately tuned ones). */
export const GUARANTEED_PRESETS: ReadonlySet<MapPreset> = new Set<MapPreset>([
  'alpine_fjord',
  'river_delta',
  'twin_peninsula',
  'atoll_lagoon',
  'canyon_gorge',
  'coastal_highlands',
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
  /** [review-fix] fu3/S: places (fjord heads) whose shore `finalizePresetMap` grades into soft banks. Optional. */
  softSpots?: Coord[];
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

/** [review-fix] fu3/S: a seeded shoreline wobble in [-amp, +amp] tiles with a wavelength of about three tiles. */
function shoreJag(x: number, y: number, seed: number, amp: number): number {
  return (vnoise(x * 0.33 + 7.1, y * 0.33 - 3.7, seed + 613) - 0.5) * 2 * amp;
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

  // [review-fix] One main crest runs north to south a little inland of the capitals' valley: elevation 4 peaks sit along
  // this line, with elevation 3 shoulders and hills on the flanks, so a snow line by elevation reads as a mountain range.
  const crestKeys: Coord[] = [
    { x: basinCentres[0].x + 18, y: 0.02 * N },
    ...basinCentres.map((c, k) => ({ x: c.x + 17 + (hash2(k, 91, seed) - 0.5) * 8, y: c.y })),
    { x: basinCentres[3].x + 14, y: 0.98 * N },
  ];
  const crestPts: Array<{ x: number; y: number; w: number }> = [];
  for (let k = 0; k + 1 < crestKeys.length; k++) {
    const seg = meander(crestKeys[k].x, crestKeys[k].y, crestKeys[k + 1].x, crestKeys[k + 1].y, 3.5, 2.2, phase(seed, 50 + k), 8, 8);
    crestPts.push(...(k === 0 ? seg : seg.slice(1)));
  }
  const crest = makePath(crestPts);

  const shape: HeightShaper = (x, y, base) => {
    const edge = Math.max(Math.abs(x - half) / half, Math.abs(y - half) / half);
    const fall = Math.pow(edge, 2.4) * 0.55;
    const f = 0.036;
    const r1 = 1 - Math.abs(2 * fbm3(x * f, y * f, seed + 31) - 1);
    const r2 = 1 - Math.abs(2 * fbm3(x * f * 2.1 + 50, y * f * 2.1, seed + 57) - 1);
    const ridge = Math.pow(r1 * 0.7 + r2 * 0.3, 1.5);
    const cx = coastX(y);
    const inland = smoothstep(cx - 2, cx + 14, x);
    // [review-fix] The ridge noise alone tops out at elevation 3 now (hills and shoulders); the crest adds the peaks.
    let land = 0.39 + 0.42 * ridge * (0.55 + 0.45 * inland) + (base - 0.55) * 0.15 - fall;
    const nearCrest = nearestOnPath(crest, x, y, 20);
    if (nearCrest) {
      // The crest pulls the ground up to a peak height of its own (mostly elevation 4, with saddles at 3), blended
      // in over a few tiles, so the summit line is narrow no matter how high the surrounding ridge noise already is.
      const crestH = 0.35 + 1.15 * fbm3(x * 0.05 + 9, y * 0.05, seed + 63);
      const ends = smoothstep(0.03 * N, 0.15 * N, y) * (1 - smoothstep(0.86 * N, 0.97 * N, y));
      const mask = Math.exp(-Math.pow(nearCrest.d / 5.5, 2)) * (0.4 + 0.6 * inland) * ends;
      land = lerp(land, Math.max(land, crestH), mask);
    }
    const coast = smoothstep(cx - 3, cx + 3, x);
    let h = lerp(0.08, land, coast);

    for (const fj of fjords) {
      const near = nearestOnPath(fj, x, y, 3.4);
      // [review-fix] fu3/S: a small seeded wobble on the distance keeps the fjord's walls from running ruler-straight along
      // 45 degree tile staircases (the straight edges read as flat tan and green slabs at the head).
      if (near && near.d + shoreJag(x, y, seed, 0.9) < near.w + 3.2) {
        const wall = smoothstep(near.w, near.w + 3.2, near.d + shoreJag(x, y, seed, 0.9));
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
  return { spawns, shape, softSpots: heads };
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
    // [review-fix] fu3/S: the ponds were a hard noise threshold (everything above 0.7 dropped to the same shallow 0.22), so
    // each one came out as a small flat-bottomed, straight-edged shallow polygon that the water shader paints as a pale
    // pad. Now the pond floor sinks smoothly with the noise: a sand rim, a shallow ring, and a deep core in the bigger ones.
    if (py > 0.52 && py < 0.8) {
      const pn = fbm3(x * 0.09 + 40, y * 0.09, seed + 23);
      if (pn > 0.63) h = Math.min(h, lerp(h, 0.03, smoothstep(0.63, 0.75, pn)));
    }
    for (const s of segs) {
      const near = nearestOnPath(s.path, x, y, 2.4);
      // [review-fix] fu3/S: ragged banks (see the fjords): the wobble is small against the channel widths of 1.7 to 3.5
      if (near && near.d + shoreJag(x, y, seed, 0.7) < near.w + 2) {
        const bank = smoothstep(near.w, near.w + 2, near.d + shoreJag(x, y, seed, 0.7));
        h = Math.min(h, lerp(s.depthH, h, bank));
      }
    }
    return h;
  };
  return { spawns, shape };
}

// ---------------------------------------------------------------------------------------------------------------
// twin_peninsula: two curving peninsulas on a northern landmass, a bay between them, an isthmus, harbour coves
// ---------------------------------------------------------------------------------------------------------------

// [review-fix] The first version drew two ruler-straight capsules, a rectangle for the northern land and a dead-straight
// isthmus. The shapes are now signed-distance curves (bent, tapering, bulging and necking with seeded noise) merged with a
// smooth union so inner corners come out as fillets, the isthmus arcs and narrows in the middle, and the hill spine is
// broken into separate clusters.

/** A centreline with a radius at every vertex. */
interface Curve {
  xs: number[];
  ys: number[];
  rs: number[];
}

/** Signed distance to the curve's fat capsule chain (negative inside), plus the plain distance to the centreline. */
function curveSdf(c: Curve, x: number, y: number): { sdf: number; d: number; r: number } {
  let bestSdf = Infinity;
  let bestD = Infinity;
  let bestR = 0;
  for (let i = 0; i + 1 < c.xs.length; i++) {
    const ax = c.xs[i];
    const ay = c.ys[i];
    const vx = c.xs[i + 1] - ax;
    const vy = c.ys[i + 1] - ay;
    const len2 = vx * vx + vy * vy;
    const u = len2 === 0 ? 0 : clampN(((x - ax) * vx + (y - ay) * vy) / len2, 0, 1);
    const d = Math.hypot(x - (ax + vx * u), y - (ay + vy * u));
    const r = lerp(c.rs[i], c.rs[i + 1], u);
    if (d - r < bestSdf) {
      bestSdf = d - r;
      bestD = d;
      bestR = r;
    }
  }
  return { sdf: bestSdf, d: bestD, r: bestR };
}

/** The point at parameter t (0..1) along the curve, with the unit normal (pointing to +x side) and the radius there. */
function curveAt(c: Curve, t: number): { x: number; y: number; nx: number; ny: number; r: number } {
  const f = clampN(t, 0, 1) * (c.xs.length - 1);
  const i = Math.min(c.xs.length - 2, Math.floor(f));
  const u = f - i;
  const x = lerp(c.xs[i], c.xs[i + 1], u);
  const y = lerp(c.ys[i], c.ys[i + 1], u);
  const tx = c.xs[i + 1] - c.xs[i];
  const ty = c.ys[i + 1] - c.ys[i];
  const len = Math.hypot(tx, ty) || 1;
  let nx = -ty / len;
  let ny = tx / len;
  if (nx < 0) {
    nx = -nx;
    ny = -ny;
  }
  return { x, y, nx, ny, r: lerp(c.rs[i], c.rs[i + 1], u) };
}

/** Smooth minimum (a polynomial union): like min(a, b) but fillets the join over about `k` tiles. */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Signed distance to a rounded box. */
function roundedBox(x: number, y: number, cx: number, cy: number, hx: number, hy: number, rad: number): number {
  const qx = Math.abs(x - cx) - hx + rad;
  const qy = Math.abs(y - cy) - hy + rad;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
}

function twinPeninsulaLayout(seed: number): PresetLayout {
  const N = MAP_SIZE;
  const half = N / 2;

  /** A peninsula centreline from y0 to y1 that bends, bulges and tapers to a rounded tip. */
  const peninsula = (ax: number, y0: number, y1: number, r0: number, r1: number, salt: number): Curve => {
    const pa = phase(seed, salt);
    const pb = phase(seed, salt + 1);
    const steps = Math.ceil((y1 - y0) / 3);
    const c: Curve = { xs: [], ys: [], rs: [] };
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = lerp(y0, y1, t);
      // Swing grows toward the tip (the root is pinned to the northern land).
      const swing = smoothstep(0, 0.35, t);
      c.xs.push(ax + swing * (8 * Math.sin(t * 4.1 + pa) + 3.5 * Math.sin(t * 10.5 + pb)));
      c.ys.push(y);
      const bulge = 1 + 0.3 * (fbm3(t * 3.2 + salt, salt * 0.7, seed + 301) - 0.5) * 2;
      c.rs.push(lerp(r0, r1, smoothstep(0.3, 1, t)) * bulge);
    }
    return c;
  };
  const westC = peninsula(0.27 * N, 0.14 * N, 0.82 * N, 0.092 * N, 0.056 * N, 1);
  const eastC = peninsula(0.73 * N, 0.14 * N, 0.74 * N, 0.09 * N, 0.054 * N, 4);

  // The isthmus arcs from the west arm to the east arm, widest where it joins them and narrowest in the middle.
  const isthmus = ((): Curve => {
    const pI = phase(seed, 9);
    const yMid = 0.46 * N;
    const xa = curveAt(westC, 0.5).x;
    const xb = curveAt(eastC, 0.5).x;
    const steps = 40;
    const c: Curve = { xs: [], ys: [], rs: [] };
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      c.xs.push(lerp(xa, xb, s));
      c.ys.push(yMid + 6.5 * Math.sin(s * Math.PI * 1.35 + pI) * Math.sin(s * Math.PI) + (fbm3(s * 4, 9.1, seed + 311) - 0.5) * 5);
      const mid = Math.abs(s - 0.5) * 2;
      c.rs.push(3.1 + 2.6 * mid * mid + 0.7 * (fbm3(s * 6, 3.3, seed + 313) - 0.5) * 2);
    }
    return c;
  })();

  // Harbour coves follow the arms' own faces (inner faces mostly, a larger one on each outer face).
  const coves: Array<{ x: number; y: number; r: number }> = [];
  const addCove = (c: Curve, t: number, side: number, r: number): void => {
    const p = curveAt(c, t);
    coves.push({ x: p.x + side * p.nx * p.r * 0.9, y: p.y + side * p.ny * p.r * 0.9, r });
  };
  for (let k = 0; k < 4; k++) {
    const jt = (hash2(k, 77, seed) - 0.5) * 0.07;
    addCove(westC, 0.5 + k * 0.12 + jt, 1, 4.5);
    addCove(eastC, 0.58 + k * 0.1 + jt, -1, 4.5);
  }
  addCove(westC, 0.66, -1, 5);
  addCove(eastC, 0.6, 1, 5);

  // Capitals sit on the broad part of each arm, a little toward the bay, and in the middle of the northern land.
  const spawnOn = (c: Curve, t: number, side: number): Coord => {
    const p = curveAt(c, t);
    const off = Math.max(0, p.r - 11);
    return { x: Math.round(p.x + side * p.nx * off), y: Math.round(p.y + side * p.ny * off) };
  };
  const spawns: Coord[] = [
    spawnOn(westC, 0.7, 1),
    spawnOn(eastC, 0.6, -1),
    { x: Math.round(half + (hash2(3, 3, seed) - 0.5) * 12), y: Math.round(0.27 * N) },
  ].map((c) => ({ x: clampN(c.x, 8, N - 9), y: clampN(c.y, 8, N - 9) }));

  const pSpine = phase(seed, 12);
  const shape: HeightShaper = (x, y, base) => {
    // Coast roughness at two scales (broad headlands, then small points).
    const coastNoise = (fbm3(x * 0.035, y * 0.035, seed + 71) - 0.5) * 16 + (fbm3(x * 0.09 + 20, y * 0.09, seed + 73) - 0.5) * 6;
    const w = curveSdf(westC, x, y);
    const e = curveSdf(eastC, x, y);
    // The northern land: a rounded box whose southern shore sways.
    const sway = 6 * Math.sin(x * 0.043 + pSpine) + 4 * Math.sin(x * 0.11 + pSpine * 1.7);
    const band = roundedBox(x, y - sway * 0.5, half, 0.185 * N, 0.4 * N, 0.115 * N, 0.07 * N);
    const isth = curveSdf(isthmus, x, y);
    let d = smin(smin(w.sdf, e.sdf, 14), band, 16);
    d = smin(d, isth.sdf, 7) + coastNoise;
    // d < 0 inside land. Flat top, beach slope, then sea.
    let h = lerp(0.5, 0.1, smoothstep(-9, 2.5, d));
    // Hills along each arm: a broken chain of clusters that wander off the centreline, not a straight spine.
    if (d < -4) {
      const nearW = w.d < e.d;
      const arm = nearW ? w : e;
      const lateral = arm.d + (fbm3(x * 0.07, y * 0.07, seed + 83) - 0.5) * 9;
      const gate = smoothstep(0.5, 0.66, fbm3(x * 0.045 + 11, y * 0.045, seed + 87));
      const spine = Math.exp(-Math.pow(lateral / 6, 2)) * gate;
      h += 0.17 * spine * (0.6 + 0.8 * fbm3(x * 0.08, y * 0.08, seed + 79));
    }
    h += (base - 0.55) * 0.12;
    // Harbour coves.
    for (const c of coves) {
      const dc = Math.hypot(x - c.x, y - c.y);
      if (dc < c.r + 2.5) h = Math.min(h, lerp(0.2, h, smoothstep(c.r - 1, c.r + 2.5, dc)));
    }
    // The isthmus keeps a low sandy crown (only where it stands free of the arms and the northern land).
    if (isth.sdf < -0.5) {
      h = Math.max(h, 0.33);
      if (w.sdf > 1 && e.sdf > 1 && band > 1) h = Math.min(h, 0.43);
    }
    return h;
  };
  return { spawns, shape };
}

// ---------------------------------------------------------------------------------------------------------------
// atoll_lagoon: coral ring enclosing a sheltered lagoon, deep reef channels, and a central motu peak
// ---------------------------------------------------------------------------------------------------------------

function atollLagoonLayout(seed: number): PresetLayout {
  const N = MAP_SIZE;
  const half = N / 2;
  const rot = phase(seed, 91);
  // Three capitals sit at 0, 2pi/3, 4pi/3 around the atoll ring; reef channels sit halfway between them.
  const capAngles = [rot + 0.18, rot + 0.18 + (Math.PI * 2) / 3, rot + 0.18 + (Math.PI * 4) / 3];
  const passAngles = capAngles.map((a) => a + Math.PI / 3);
  const ringR = 0.295 * N;

  const spawns: Coord[] = capAngles.map((a) => ({
    x: clampN(Math.round(half + Math.cos(a) * ringR), 10, N - 11),
    y: clampN(Math.round(half + Math.sin(a) * ringR), 10, N - 11),
  }));

  const angDiff = (a: number, b: number): number => {
    let d = Math.abs(a - b) % (Math.PI * 2);
    if (d > Math.PI) d = Math.PI * 2 - d;
    return d;
  };

  const shape: HeightShaper = (x, y, base) => {
    const dx = x - half;
    const dy = y - half;
    const r = Math.hypot(dx, dy);
    const a = Math.atan2(dy, dx);
    const wobble =
      (fbm3(x * 0.032, y * 0.032, seed + 211) - 0.5) * 14 +
      (fbm3(x * 0.085 + 9, y * 0.085, seed + 223) - 0.5) * 5;
    // Slightly thicker around capital arcs, narrower near pass angles
    let passCut = 0;
    for (const pa of passAngles) {
      passCut = Math.max(passCut, Math.exp(-Math.pow(angDiff(a, pa) / 0.23, 2)));
    }
    const bandWidth = 0.115 * N * (1 - 0.85 * passCut);
    const ringDist = Math.abs(r - (ringR + wobble * 0.45)) - bandWidth;
    // Central motu peak islet + two small outer barrier cays
    const motuDist = r - (0.068 * N + wobble * 0.25);
    const d = smin(ringDist, motuDist, 6);

    let h = lerp(0.49, 0.12, smoothstep(-6, 3.5, d));
    // Coral limestone bluffs along high crest of the ring & central peak
    if (d < -3 && passCut < 0.35) {
      const crest = smoothstep(0.52, 0.72, fbm3(x * 0.055 + 4, y * 0.055, seed + 229));
      h += 0.16 * crest;
    }
    if (r < 0.05 * N) {
      h += 0.22 * (1 - r / (0.05 * N));
    }
    h += (base - 0.52) * 0.11;
    // Carve clean navigable deep-water reef passes through the ring
    if (passCut > 0.45 && r > 0.14 * N && r < 0.45 * N) {
      h = Math.min(h, lerp(0.22, 0.09, smoothstep(0.45, 0.85, passCut)));
    }
    return h;
  };
  return { spawns, shape };
}

// ---------------------------------------------------------------------------------------------------------------
// canyon_gorge: terraced desert/alpine plateaus bisected by a winding gorge river into a broad southern bay
// ---------------------------------------------------------------------------------------------------------------

function canyonGorgeLayout(seed: number): PresetLayout {
  const N = MAP_SIZE;
  const half = N / 2;
  const p0 = phase(seed, 31);
  const p1 = phase(seed, 32);

  // Main winding canyon river from NE uplands to SW harbour bay
  const trunk = makePath([
    ...meander(0.84 * N, 0.12 * N, 0.52 * N, 0.46 * N, 16, 2.0, p0, 2.8, 3.8),
    ...meander(0.52 * N, 0.46 * N, 0.28 * N, 0.88 * N, 15, 2.0, p1, 3.8, 6.4),
  ]);
  const tributary = makePath(meander(0.14 * N, 0.22 * N, 0.52 * N, 0.46 * N, 11, 2.0, p0 + 1.4, 2.2, 3.2));

  const spawns: Coord[] = [
    { x: Math.round(0.39 * N), y: Math.round(0.57 * N) }, // Central gorge terrace
    { x: Math.round(0.71 * N), y: Math.round(0.28 * N) }, // Upper NE canyon bend
    { x: Math.round(0.68 * N), y: Math.round(0.74 * N) }, // Southern coastal headland bench
  ].map((c) => ({ x: clampN(c.x, 10, N - 11), y: clampN(c.y, 10, N - 11) }));

  const shape: HeightShaper = (x, y, base) => {
    const edge = Math.max(Math.abs(x - half) / half, Math.abs(y - half) / half);
    const coastNoise = (fbm3(x * 0.04, y * 0.04, seed + 313) - 0.5) * 0.14;
    // Broad landmass dropping cleanly into southern harbor & western bay
    const southBay = Math.max(0, (y - 0.77 * N) / (0.23 * N));
    let h = 0.52 + (base - 0.5) * 0.18 + coastNoise - Math.pow(Math.max(0, edge - 0.74) / 0.26, 1.8) * 0.42;
    h -= Math.pow(southBay, 1.5) * 0.34;

    // Canyon mesa walls flanking the gorge, leaving broad valley terraces and outer plains
    const nt = nearestOnPath(trunk, x, y, 26);
    const nb = nearestOnPath(tributary, x, y, 20);
    let dMin = Infinity;
    let wAt = 3;
    if (nt && nt.d - nt.w < dMin) {
      dMin = nt.d - nt.w;
      wAt = nt.w;
    }
    if (nb && nb.d - nb.w < dMin) {
      dMin = nb.d - nb.w;
      wAt = nb.w;
    }

    if (dMin < Infinity) {
      if (dMin <= 0) {
        h = 0.14 + Math.max(0, (dMin + wAt) / Math.max(1, wAt)) * 0.05;
      } else if (dMin < 7) {
        // Build-friendly fertile riverbank terrace
        h = lerp(0.28, 0.47, smoothstep(0, 5.5, dMin));
      } else if (dMin < 17) {
        // Dramatic canyon mesa ridge overlooking the river terrace
        const wall = Math.sin(smoothstep(7, 17, dMin) * Math.PI);
        const strata = smoothstep(0.42, 0.68, fbm3(x * 0.055, y * 0.055, seed + 331));
        h = Math.max(h, 0.58 + wall * 0.22 * (0.45 + 0.55 * strata));
      }
    }

    // Keep southern plateau coastal bench reachable & fertile around third spawn
    for (const s of spawns) {
      const ds = Math.hypot(x - s.x, y - s.y);
      if (ds < 14) {
        h = lerp(h, 0.44, 0.72 * (1 - smoothstep(4, 14, ds)));
      }
    }
    return h;
  };
  return { spawns, shape };
}

// ---------------------------------------------------------------------------------------------------------------
// coastal_highlands: rolling green highlands cascading into scalloped eastern/southern bays & offshore islets
// ---------------------------------------------------------------------------------------------------------------

function coastalHighlandsLayout(seed: number): PresetLayout {
  const N = MAP_SIZE;
  const p0 = phase(seed, 51);
  const p1 = phase(seed, 52);

  // Coast runs SW -> NE diagonally across the lower-right half with broad scalloped harbour coves
  const coastYAt = (x: number): number =>
    N * (0.82 - 0.36 * (x / N)) +
    14 * Math.sin((x / N) * 10 + p0) +
    7 * Math.sin((x / N) * 23 + p1);

  const spawns: Coord[] = [
    { x: Math.round(0.24 * N), y: Math.round(coastYAt(0.24 * N) - 9) },
    { x: Math.round(0.52 * N), y: Math.round(coastYAt(0.52 * N) - 9) },
    { x: Math.round(0.77 * N), y: Math.round(coastYAt(0.77 * N) - 9) },
  ].map((c) => ({ x: clampN(c.x, 10, N - 11), y: clampN(c.y, 10, N - 11) }));

  // Two scenic barrier islets offshore to frame the bays
  const islets = [
    { x: Math.round(0.42 * N), y: Math.round(0.82 * N), r: 15 },
    { x: Math.round(0.76 * N), y: Math.round(0.72 * N), r: 17 },
  ];

  const shape: HeightShaper = (x, y, base) => {
    const cy = coastYAt(x);
    const inland = (cy - y) / (N * 0.42);
    const ridgeNoise = fbm3(x * 0.045, y * 0.045, seed + 409);
    const coveWobble = (fbm3(x * 0.08 + 7, y * 0.08, seed + 419) - 0.5) * 10;

    // Gentle beach slope across coastline, terraced coastal plains, then high green bluffs inland
    let h = lerp(0.11, 0.48, smoothstep(-7, 13, cy - y + coveWobble));
    if (inland > 0.16) {
      const climb = smoothstep(0.16, 0.95, inland);
      h += climb * (0.14 + 0.24 * smoothstep(0.38, 0.72, ridgeNoise));
    }
    h += (base - 0.5) * 0.16;

    // Trim far NW corner gently so interior ridges feel natural without hitting hard borders everywhere
    const nwDist = Math.hypot(x - 0.05 * N, y - 0.05 * N);
    if (nwDist < 12) h -= (1 - nwDist / 12) * 0.1;

    // Offshore barrier islets
    for (const isl of islets) {
      const di = Math.hypot(x - isl.x, y - isl.y) + coveWobble * 0.35;
      if (di < isl.r + 5) {
        const islH = lerp(0.56, 0.14, smoothstep(isl.r - 4, isl.r + 4, di));
        h = Math.max(h, islH);
      }
    }

    // Coastal plains around spawns stay gently graded for founding harbours
    for (const s of spawns) {
      const ds = Math.hypot(x - s.x, y - s.y);
      if (ds < 14) {
        h = lerp(h, 0.43, 0.75 * (1 - smoothstep(4, 14, ds)));
      }
    }
    return h;
  };
  return { spawns, shape };
}

/** Capital positions and the height shaper for a layout preset, or null for the four original presets. */
export function getPresetLayout(preset: MapPreset, seed: number): PresetLayout | null {
  if (preset === 'alpine_fjord') return alpineFjordLayout(seed);
  if (preset === 'river_delta') return riverDeltaLayout(seed);
  if (preset === 'twin_peninsula') return twinPeninsulaLayout(seed);
  if (preset === 'atoll_lagoon') return atollLagoonLayout(seed);
  if (preset === 'canyon_gorge') return canyonGorgeLayout(seed);
  if (preset === 'coastal_highlands') return coastalHighlandsLayout(seed);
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

// [review-fix] Harbours, shores and island separation ---------------------------------------------------------------

/** Cap a land tile's elevation (only ever lowers it) and settle its terrain and resources to match. */
function lowerLandTo(t: Tile, cap: number): void {
  if (t.elevation <= cap || t.elevation === 0) return;
  t.elevation = cap as Tile['elevation'];
  if (cap === 1) {
    if (t.terrain === 'hill' || t.terrain === 'mountain') t.terrain = 'grass';
    if (t.resourceNode === 'stone' || t.resourceNode === 'gold_ore') {
      t.resourceNode = 'none';
      t.resourceAmount = 0;
    }
  } else if (t.terrain === 'mountain') {
    t.terrain = 'hill';
  }
}

/**
 * Grade the land around freshly cut water so it reads as a shore and not as a cut-out: a ragged strip of beach sand at
 * elevation 1 next to the water, then the ground climbs back one level at a time (cap 2, then 3) instead of dropping
 * off a wall. Only lowers land; `keep` tiles (a capital's clearing) are left alone.
 */
function gradeShore(
  tiles: Tile[][],
  water: ReadonlyArray<number>,
  seed: number,
  keep: ReadonlyArray<Coord>,
  thin = false
): void {
  // [review-fix] fu3/S: the beach used to be a uniform 1.5 to 2.8 tile ring of sand at elevation 1 and the ground then
  // stepped up 1-2-3 every two tiles. In the 3D view the sand tiles read as a flat tan slab (the renderer gives sand a
  // flat strand and a crisp bluff), with straight 45 degree edges wherever the water edge was a tile staircase. Now the
  // beach is a thin, patchy strand (1 to 2.2 tiles, widest only where a slow noise says so), the bank behind it is grass or fertile
  // land, and the climb back to the ridge is spread over about nine tiles (caps 1, 2, 3, each band about 2.4 tiles) so the bank is graded.
  const REACH = 9;
  const dist = new Map<number, number>();
  for (const p of water) {
    const wx = p % MAP_SIZE;
    const wy = (p - wx) / MAP_SIZE;
    for (let dy = -REACH; dy <= REACH; dy++) {
      for (let dx = -REACH; dx <= REACH; dx++) {
        const x = wx + dx;
        const y = wy + dy;
        if (x < 2 || y < 2 || x >= MAP_SIZE - 2 || y >= MAP_SIZE - 2) continue;
        const d = Math.hypot(dx, dy);
        if (d > REACH) continue;
        const k = y * MAP_SIZE + x;
        const prev = dist.get(k);
        if (prev === undefined || d < prev) dist.set(k, d);
      }
    }
  }
  for (const [k, d] of dist) {
    const x = k % MAP_SIZE;
    const y = (k - x) / MAP_SIZE;
    const t = tiles[y][x];
    if (t.elevation === 0 || t.terrain === 'lava') continue;
    if (keep.some((s) => Math.hypot(s.x - x, s.y - y) < 6.4)) continue;
    const patch = smoothstep(0.35, 0.72, vnoise(x * 0.13, y * 0.13, seed + 433));
    const fine = vnoise(x * 0.45, y * 0.45, seed + 401);
    // Harbours and straits: a one-tile strand all round, wider in patches (1.0 to 2.2 tiles). Fjord heads (`thin`): only
    // patches of beach (0.6 to 1.7 tiles, so many stretches are plain grass bank), the rest of the bank is natural ground.
    const sandR = thin ? 0.6 + 1.1 * patch * (0.4 + 0.8 * fine) : 1.0 + 1.0 * patch * (0.4 + 0.8 * fine);
    if (d <= sandR) {
      lowerLandTo(t, 1);
      if (t.terrain !== 'sand') {
        t.terrain = 'sand';
        t.fertility = 24;
        t.moisture = Math.max(t.moisture, 40);
      }
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      continue;
    }
    if (d <= sandR + 1.6) lowerLandTo(t, 1);
    else if (d <= sandR + 4.0) lowerLandTo(t, 2);
    else lowerLandTo(t, 3);
    // A leftover sand tile behind the strand turns to grass, so the bank is not a tan plateau.
    if (t.terrain === 'sand' && t.elevation >= 1 && d > sandR + (thin ? 0 : 0.6)) {
      t.terrain = 'grass';
      t.fertility = 60;
      t.moisture = Math.max(t.moisture, 55);
    }
  }
}

/**
 * Carve a short tapering channel and an oval harbour basin so that open water lies within `maxDist` of the capital.
 * The channel is widest at the sea and narrows toward the basin, wanders a little and has ragged edges; the basin is an
 * ellipse with a deep core and shallows round the rim; the shore is graded by `gradeShore`.
 */
function ensureHarbour(tiles: Tile[][], s: Coord, maxDist: number, seed: number, allSpawns: ReadonlyArray<Coord>): void {
  const water = labelRegions(tiles, isWaterTile);
  const sea = nearestSea(tiles, water, s, 90);
  if (!sea) return;
  if (sea.d <= maxDist) return;
  const len = Math.hypot(s.x - sea.x, s.y - sea.y);
  const ux = (s.x - sea.x) / len;
  const uy = (s.y - sea.y) / len;
  const px = -uy;
  const py = ux;
  // The basin sits ten tiles from the capital on the line to the sea (nearer the sea if the sea is already close).
  const back = Math.min(10.5, Math.max(3, len - 3));
  const bx = s.x - ux * back;
  const by = s.y - uy * back;
  const ph = phase(seed + s.x * 31 + s.y * 17, 5);
  const chanLen = Math.hypot(bx - sea.x, by - sea.y);
  const cut: number[] = [];
  const mark = (x: number, y: number, deep: boolean): void => {
    if (x < 2 || y < 2 || x >= MAP_SIZE - 2 || y >= MAP_SIZE - 2) return;
    if (Math.hypot(x - s.x, y - s.y) < 6.2) return;
    const t = tiles[y][x];
    if (t.terrain === 'lava') return;
    const wasWater = t.elevation === 0;
    toWater(t, deep || (wasWater && t.terrain === 'deep_water'));
    if (!wasWater) cut.push(y * MAP_SIZE + x);
  };
  // Channel: a gently swaying centreline, wide at the sea and tapering to the basin, with ragged edges.
  const x0 = Math.max(2, Math.floor(Math.min(sea.x, bx) - 6));
  const x1 = Math.min(MAP_SIZE - 3, Math.ceil(Math.max(sea.x, bx) + 6));
  const y0 = Math.max(2, Math.floor(Math.min(sea.y, by) - 6));
  const y1 = Math.min(MAP_SIZE - 3, Math.ceil(Math.max(sea.y, by) + 6));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      // Position along the channel (0 at the sea, 1 at the basin) and the sideways offset from the straight line.
      const along = ((x - sea.x) * ux + (y - sea.y) * uy) / (chanLen || 1);
      if (along < -0.08 || along > 1.02) continue;
      const side = (x - sea.x) * px + (y - sea.y) * py;
      const sway = 2.4 * Math.sin(along * Math.PI * 1.6 + ph) * Math.sin(Math.PI * clampN(along, 0, 1));
      const hw = lerp(3.0, 1.7, clampN(along, 0, 1)) * (0.78 + 0.5 * vnoise(x * 0.33, y * 0.33, seed + 411));
      const off = Math.abs(side - sway);
      if (off < hw) mark(x, y, off < hw * 0.4 && along > 0.08);
    }
  }
  // Basin: an ellipse (long axis along the channel), deep in the middle, with a ragged rim.
  const a = 4.9;
  const b = 3.5;
  for (let y = Math.floor(by - 7); y <= Math.ceil(by + 7); y++) {
    for (let x = Math.floor(bx - 7); x <= Math.ceil(bx + 7); x++) {
      const du = (x - bx) * ux + (y - by) * uy;
      const dp = (x - bx) * px + (y - by) * py;
      const rho = Math.hypot(du / a, dp / b) / (0.82 + 0.36 * vnoise(x * 0.4, y * 0.4, seed + 421));
      if (rho < 1) mark(x, y, rho < 0.5);
    }
  }
  gradeShore(tiles, cut, seed, allSpawns);
}

/**
 * Archipelago guarantee, the reverse of `ensureReachable`: capitals that share one landmass get a winding strait cut
 * between them so every realm has an island of its own. Each landmass holding several capitals is divided Voronoi-style
 * (distance to the capital plus low-frequency seeded noise, so the dividing line wanders) and a strait of 2-4 tiles is
 * cut along the boundary, deep in the middle. Land on the far side of a strait that ends up too small is left to
 * `pruneIslets`. Returns the number of tiles turned to water.
 */
export function separateCapitalIslands(tiles: Tile[][], spawns: Coord[], seed: number): number {
  const land = labelRegions(tiles, (t) => t.elevation >= 1);
  const capsIn = new Map<number, number[]>();
  spawns.forEach((s, i) => {
    const id = land.comp[s.y * MAP_SIZE + s.x];
    if (id < 0) return;
    const list = capsIn.get(id);
    if (list) list.push(i);
    else capsIn.set(id, [i]);
  });
  const cut: number[] = [];
  for (const [id, caps] of capsIn) {
    if (caps.length < 2) continue;
    for (let y = 2; y < MAP_SIZE - 2; y++) {
      for (let x = 2; x < MAP_SIZE - 2; x++) {
        if (land.comp[y * MAP_SIZE + x] !== id) continue;
        let best = Infinity;
        let second = Infinity;
        for (const k of caps) {
          const warp = (fbm3(x * 0.045 + k * 13.7, y * 0.045 - k * 7.3, seed + 501 + k) - 0.5) * 34;
          const sc = Math.hypot(x - spawns[k].x, y - spawns[k].y) + warp;
          if (sc < best) {
            second = best;
            best = sc;
          } else if (sc < second) second = sc;
        }
        const strait = 7.5 + 4.0 * vnoise(x * 0.11, y * 0.11, seed + 509);
        const margin = second - best;
        if (margin >= strait) continue;
        // Never cut into a capital's own clearing.
        if (spawns.some((s) => Math.hypot(s.x - x, s.y - y) < 8)) continue;
        toWater(tiles[y][x], margin < strait * 0.3);
        cut.push(y * MAP_SIZE + x);
      }
    }
  }
  if (cut.length > 0) gradeShore(tiles, cut, seed, spawns);
  return cut.length;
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

/**
 * [review-fix] fu3/S: water bodies of 1 to 11 tiles (the leftovers of pond noise and of channels that crossed a pond) are
 * filled with fertile ground: at that size they only ever drew as a tiny flat pale pad with straight edges.
 */
function fillPuddles(tiles: Tile[][], maxTiles: number): void {
  const water = labelRegions(tiles, isWaterTile);
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const id = water.comp[y * MAP_SIZE + x];
      if (id < 0 || water.sizes[id] > maxTiles) continue;
      const t = tiles[y][x];
      if (t.structure !== 'none') continue;
      toLand(t, 'fertile');
    }
  }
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
export function finalizePresetMap(preset: MapPreset, tiles: Tile[][], spawns: Coord[], seed = 0): void {
  if (!GUARANTEED_PRESETS.has(preset)) return;
  // [review-fix] fu3/S: grade the bank round every fjord head (thin strand, grass behind it, a gradual climb) so the head is
  // not a flat tan plateau under a wall.
  const soft = getPresetLayout(preset, seed)?.softSpots;
  if (soft) {
    for (const c of soft) {
      const water: number[] = [];
      for (let dy = -8; dy <= 8; dy++) {
        for (let dx = -8; dx <= 8; dx++) {
          const x = c.x + dx;
          const y = c.y + dy;
          if (x < 2 || y < 2 || x >= MAP_SIZE - 2 || y >= MAP_SIZE - 2) continue;
          if (Math.hypot(dx, dy) <= 8 && tiles[y][x].elevation === 0) water.push(y * MAP_SIZE + x);
        }
      }
      gradeShore(tiles, water, seed, spawns, true);
    }
  }
  // [review-fix] every realm gets an island of its own (they used to share one landmass on most seeds)
  if (preset === 'archipelago_realms') {
    separateCapitalIslands(tiles, spawns, seed);
    pruneIslets(tiles, spawns, 90);
  }
  if (preset === 'river_delta' || preset === 'canyon_gorge') {
    fillPuddles(tiles, 11); // [review-fix] fu3/S
    fertilizeBanks(tiles, 5);
  }
  for (const s of spawns) ensureHarbour(tiles, s, GUARANTEED_COAST_TILES, seed, spawns);
  ensureReachable(tiles, spawns);
}
