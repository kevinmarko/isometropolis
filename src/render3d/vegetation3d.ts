/**
 * Vegetation: low-poly broadleaf and conifer trees for forests, parks, hills and scattered meadows.
 * Trees clump into groves via a low-frequency grove mask (dense cores, open meadows), sit on the
 * terraced natural surface, and avoid terrace risers.
 */
import { MAP_SIZE, type Season, type Tile } from '../types.ts';
import type { ChunkBuildContext } from './chunkTypes.ts';
import { getClimateTerrainPalette, getClimateVegetationPalette } from './climatePalettes.ts';
import { CHUNK, CHUNKS_PER_SIDE, groundHeightAt, hash01, isWaterTile } from './coords3d.ts';
import { GeoBatch, RGB, V3, mix, rgb, shade } from './geoKit.ts';
import { perfOn } from './perf/perfFlags.ts';
import { fbm2, meadowClump, meadowField } from './terrainField.ts';
import { MEADOW_WARM_HI, MEADOW_WARM_LO, MEADOW_WARM_MAX, chunkHasLava, isNearLava, streamBedTest } from './terrain3d.ts';
// [review-fix] underfunded parks yellow their planted trees
import { getParkDrynessBucket } from '../sim/budget.ts';
import { makeSurfaceHeightSampler, type SurfaceHeightFn } from './perf/surfaceMemo.ts';
import { emitSummerBeachTile, isSummerBeachTile } from './buildings/seasonProps.ts';

const SAKURA: RGB[] = [rgb('#f7b8cc'), rgb('#f29bb8'), rgb('#fbd4e0'), rgb('#eca2be')];
const AUTUMN_LEAF: RGB[] = [rgb('#e39a2b'), rgb('#d96b27'), rgb('#c43e2b'), rgb('#ecc13d'), rgb('#cf5c2e')];
const AUTUMN_DEEP = rgb('#b53d24');
const AUTUMN_GOLD = rgb('#f2c849');
const WINTER_LEAF = rgb('#7f8a7c');
const WINTER_FROST = rgb('#d8e4ee');
const WINTER_PINE_FROST = rgb('#4b6c63');

/** Shift a broadleaf canopy color for the active season (Summer returns `base` unchanged). */
export function seasonalLeafCol(base: RGB, season: Season | string | undefined, snowyWinter: boolean, h: number): RGB {
  if (!season || season === 'Summer') return base;
  if (season === 'Spring') {
    const f = (((h * 0.6180339887) % 1) + 1) % 1;
    if (f < 0.44) return SAKURA[Math.abs(Math.floor(h)) % SAKURA.length];
    return base;
  }
  if (season === 'Autumn') return AUTUMN_LEAF[Math.abs(Math.floor(h)) % AUTUMN_LEAF.length];
  return snowyWinter ? mix(WINTER_LEAF, WINTER_FROST, 0.55) : WINTER_LEAF;
}

const smooth = (e0: number, e1: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Forest stands (forest-stands, 2026-11-30). At wide zoom a tree is ~5 px, so colour and species picked per tree
 * averaged out into one uniform speckled carpet. Real forests seen from the air are a patchwork of stands, so three
 * low-frequency fields (~15-25 tile features; fbm2 quartiles are ~0.37 / 0.61) now vary things per area instead:
 * - `conifer` / `broad` (0..1): a stand leans to dark conifers or to broadleaf trees (about a quarter of the land each);
 * - `tint` (0..1): broadleaf canopy runs from deep green (0) to young yellow-green (1);
 * - `clearing` (0..1): open meadows inside forest tiles, away from grove cores.
 * Smoothstep ramps (no hard thresholds) so stands blend instead of meeting at seams. Visual only: tiles keep
 * their terrain, so gameplay (lumber, fertility) is unchanged.
 */
export function forestStand(tx: number, ty: number): { conifer: number; broad: number; tint: number; clearing: number } {
  const stand = fbm2(tx * 0.045 + 13, ty * 0.045 + 5, 123);
  return {
    conifer: smooth(0.42, 0.32, stand),
    broad: smooth(0.56, 0.66, stand),
    tint: smooth(0.3, 0.7, fbm2(tx * 0.06 - 40, ty * 0.06 + 22, 211)),
    clearing: smooth(0.6, 0.68, fbm2(tx * 0.11 + 71, ty * 0.11 - 19, 313)),
  };
}
/**
 * `wideCalm`: share of a far-LOD tree's colour that comes from its stand (area) colour instead of its own pick. Trees are
 * ~5 px wide below TREE_LOD_ZOOM, so the per-tree palette pick / dark-pine roll reads as speckle; near trees keep it.
 */
export const FAR_TREE_AREA_MIX = 0.7;
/** Far-LOD colour of a tree: its own colour pulled `FAR_TREE_AREA_MIX` of the way to the colour of its stand. */
export function farTreeColour(col: RGB, area: RGB): RGB {
  return mix(col, area, FAR_TREE_AREA_MIX);
}
const BLOB = rgb('#4f7f2f');
const TRUNK = rgb('#6b4a2e');

/** Tapered open frustum (side quads only): optional `eTop` interpolates `aEmis` from base (`e`) to top (`eTop`), and optional `dxTop`/`dzTop` shift top center for leaning trunks. */
function emitConeSkirt(
  g: GeoBatch,
  x: number,
  y0: number,
  z: number,
  r0: number,
  r1: number,
  h: number,
  col: RGB,
  seg: number,
  e = 0,
  eTop = e,
  dxTop = 0,
  dzTop = 0
): void {
  const grad = eTop !== e;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const ca0 = Math.cos(a0), sa0 = Math.sin(a0), ca1 = Math.cos(a1), sa1 = Math.sin(a1);
    const p0: V3 = [x + ca0 * r0, y0, z + sa0 * r0];
    const p1: V3 = [x + dxTop + ca0 * r1, y0 + h, z + dzTop + sa0 * r1];
    const p2: V3 = [x + dxTop + ca1 * r1, y0 + h, z + dzTop + sa1 * r1];
    const p3: V3 = [x + ca1 * r0, y0, z + sa1 * r0];
    if (grad) {
      g.triGrad(p0, p1, p2, col, e, eTop, eTop);
      g.triGrad(p0, p2, p3, col, e, eTop, e);
    } else {
      g.quad(p0, p1, p2, p3, col, e);
    }
  }
}

/**
 * Broadleaf tree: trunk + under-skirt + main dome (+ offset secondary dome), seam-welded at every joint.
 * `lite` drops the secondary dome: used on alternate trees of dense stands, where neighbouring canopies
 * overlap so heavily the lumpy second dome never reads (saves ~30% of the tree).
 */
export function emitBroadleafTree(g: GeoBatch, x: number, y: number, z: number, s: number, col: RGB, lite = false, sway = 0): void {
  const trunkTopSway = 0.25 * sway;
  const skirtTopSway = 0.68 * sway;
  g.cylinder(x, y, z, 0.032 * s, 0.17 * s, TRUNK, 4, 0, undefined, 0, trunkTopSway);
  const r = 0.135 * s;
  const cy = y + 0.12 * s;
  // Closed lumpy canopy: shaded under-cone + main dome + offset secondary dome, welded across joints
  emitConeSkirt(g, x, cy, z, r * 0.35, r, r * 0.62, shade(col, 0.8), 5, trunkTopSway, skirtTopSway);
  g.dome(x, cy + r * 0.62, z, r, col, 6, 2, 1.1, skirtTopSway, 0.92 * sway);
  if (lite) return;
  const a = (x * 7.3 + z * 3.1) % (Math.PI * 2);
  const ox = Math.cos(a) * r * 0.45, oz = Math.sin(a) * r * 0.45;
  g.dome(x + ox, cy + r * 0.85, z + oz, r * 0.62, shade(col, 1.07), 5, 2, 1.15, 0.84 * sway, sway);
}

export function emitConifer(g: GeoBatch, x: number, y: number, z: number, s: number, col: RGB, sway = 0): void {
  const trunkTopSway = 0.22 * sway;
  emitConeSkirt(g, x, y, z, 0.021 * s, 0.021 * s, 0.08 * s, TRUNK, 3, 0, trunkTopSway);
  g.cylinder(x, y + 0.06 * s, z, 0.12 * s, 0.22 * s, shade(col, 0.82), 5, 0, undefined, trunkTopSway, 0.72 * sway);
  g.cylinder(x, y + 0.17 * s, z, 0.085 * s, 0.2 * s, col, 5, 0, undefined, 0.55 * sway, sway);
}

const PALM_TRUNK = rgb('#8a6845');

/** Lightweight tropical/oasis palm tree: gently leaning trunk + 5 arched frond blades welded at the crown. */
export function emitPalmTree(g: GeoBatch, x: number, y: number, z: number, s: number, col: RGB, leanAngle = 0, sway = 0): void {
  const h = 0.34 * s;
  const leanX = Math.cos(leanAngle) * 0.045 * s;
  const leanZ = Math.sin(leanAngle) * 0.045 * s;
  const midX = x + leanX * 0.45;
  const midZ = z + leanZ * 0.45;
  const topX = x + leanX;
  const topZ = z + leanZ;
  const topY = y + h;
  const midSway = 0.22 * sway;
  const crownSway = 0.48 * sway;
  const midBladeSway = 0.74 * sway;
  emitConeSkirt(g, x, y, z, 0.022 * s, 0.015 * s, h * 0.54, PALM_TRUNK, 4, 0, midSway, midX - x, midZ - z);
  emitConeSkirt(
    g,
    midX,
    y + h * 0.52,
    midZ,
    0.015 * s,
    0.011 * s,
    h * 0.48,
    shade(PALM_TRUNK, 1.06),
    4,
    midSway,
    crownSway,
    topX - midX,
    topZ - midZ
  );
  const crown: V3 = [topX, topY, topZ];
  for (let i = 0; i < 5; i++) {
    const a = leanAngle + (i / 5) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const px = -sa, pz = ca;
    const reach = 0.145 * s;
    const w = 0.028 * s;
    const mid: V3 = [topX + ca * reach * 0.52, topY + 0.036 * s, topZ + sa * reach * 0.52];
    const midL: V3 = [mid[0] + px * w, mid[1], mid[2] + pz * w];
    const midR: V3 = [mid[0] - px * w, mid[1], mid[2] - pz * w];
    const tip: V3 = [topX + ca * reach, topY - 0.022 * s, topZ + sa * reach];
    const fc = shade(col, i % 2 === 0 ? 1.04 : 0.92);
    if (sway > 0) {
      g.triGrad(crown, midL, midR, fc, crownSway, midBladeSway, midBladeSway);
      g.triGrad(midL, tip, midR, shade(fc, 0.9), midBladeSway, sway, midBladeSway);
    } else {
      g.tri(crown, midL, midR, fc);
      g.tri(midL, tip, midR, shade(fc, 0.9));
    }
  }
}

export function emitFarPalm(g: GeoBatch, x: number, y: number, z: number, s: number, col: RGB): void {
  emitPyramid(g, x, y + 0.18 * s, z, 0.14 * s, 0.16 * s, col);
}

/** Pre-perf-round far LODs, kept for the `__perfAB.farTrees = false` A/B switch. */
function emitFarConiferV1(g: GeoBatch, x: number, y: number, z: number, s: number, col: RGB): void {
  g.cylinder(x, y + 0.03 * s, z, 0.115 * s, 0.34 * s, shade(col, 0.92), 5, 0);
}
function emitFarBroadleafV1(g: GeoBatch, x: number, y: number, z: number, s: number, col: RGB): void {
  g.cylinder(x, y, z, 0.03 * s, 0.14 * s, TRUNK, 3, 0);
  const r = 0.14 * s;
  g.dome(x, y + 0.11 * s, z, r, col, 5, 2, 1.55);
}

// Far-LOD corner directions: on the diagonals, so every camera rotation (which looks down a diagonal) sees two
// faces (one sunlit, one shaded) and the full 2r silhouette width.
const DIAG = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75].map((a) => [Math.cos(a), Math.sin(a)] as const);

/** Four-sided pyramid side faces (no base). */
function emitPyramid(g: GeoBatch, x: number, y0: number, z: number, r: number, h: number, col: RGB): void {
  const apex: V3 = [x, y0 + h, z];
  for (let i = 0; i < 4; i++) {
    const [c0, s0] = DIAG[i], [c1, s1] = DIAG[(i + 1) & 3];
    g.tri([x + c0 * r, y0, z + s0 * r], apex, [x + c1 * r, y0, z + s1 * r], col);
  }
}

/**
 * Far-zoom LOD (trees are ~5 px wide there): one 4-sided pyramid, 4 triangles
 * (the pre-perf-round version was a 5-sided cone; see `__perfAB.farTrees`).
 */
export function emitFarConifer(g: GeoBatch, x: number, y: number, z: number, s: number, col: RGB, wide = 1, tall = 1): void {
  if (!perfOn('farTrees')) return emitFarConiferV1(g, x, y, z, s, col);
  emitPyramid(g, x, y + 0.03 * s, z, 0.12 * s * wide, 0.34 * s * tall, shade(col, 0.92));
}

/**
 * Far-zoom LOD: a 4-sided bipyramid canopy whose lower point doubles as the trunk, 8 triangles
 * (the pre-perf-round version was a stub trunk + 2-ring dome, 18 triangles; see `__perfAB.farTrees`).
 */
export function emitFarBroadleaf(g: GeoBatch, x: number, y: number, z: number, s: number, col: RGB, wide = 1, tall = 1): void {
  if (!perfOn('farTrees')) return emitFarBroadleafV1(g, x, y, z, s, col);
  // Low-pitched top (a steep one catches the full sun and reads as a bright yellow spike) over a deep underside.
  const r = 0.155 * s * wide;
  const ye = y + (0.1 + 0.12 * tall) * s;
  const top: V3 = [x, y + (0.1 + 0.21 * tall) * s, z];
  const bot: V3 = [x, y + 0.03 * s, z];
  const under = shade(col, 0.82);
  for (let i = 0; i < 4; i++) {
    const [c0, s0] = DIAG[i], [c1, s1] = DIAG[(i + 1) & 3];
    const a: V3 = [x + c0 * r, ye, z + s0 * r], b: V3 = [x + c1 * r, ye, z + s1 * r];
    g.tri(a, top, b, col);
    g.tri(b, bot, a, under);
  }
}

/** Soft dark contact patch under a tree (flat fan on the ground batch). */
function emitBlob(g: GeoBatch, x: number, y: number, z: number, r: number): void {
  const n = 5;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    g.tri([x, y, z], [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r], [x + Math.cos(a0) * r, y, z + Math.sin(a0) * r], BLOB);
  }
}

/** Circumradius ratio of a triangle with the same area as the 5-gon blob fan (2.378 r^2 = 1.299 R^2). */
const FAR_BLOB_R = 1.353;

/**
 * Contact blob with a far LOD. On renderer chunks (ground batch with LOD children) the 5-triangle fan goes to
 * the near-only range and, when the tree survives far-LOD thinning, a single area-matched triangle goes to the
 * far-only range; the ground switches LOD together with the trees (TERRAIN_LOD_ZOOM == TREE_LOD_ZOOM). Batches
 * without LOD children (tests, tools) get the fan in the core, byte-identical to before. See `__perfAB.farBlobs`.
 */
function emitTreeBlob(g: GeoBatch, x: number, y: number, z: number, r: number, farKeep: boolean, farR: number, salt: number): void {
  if (!g.lodNear || !g.lodFar || g.sink || !perfOn('farBlobs')) {
    emitBlob(g, x, y, z, r);
    return;
  }
  emitBlob(g.lodNear, x, y, z, r);
  if (!farKeep) return;
  const R = farR * FAR_BLOB_R;
  const a = salt * Math.PI * 2;
  const p = (k: number): [number, number, number] => [x + Math.cos(a + (k * Math.PI * 2) / 3) * R, y, z + Math.sin(a + (k * Math.PI * 2) / 3) * R];
  g.lodFar.tri(p(2), p(1), p(0), BLOB); // decreasing angle = upward normal (same winding as the fan)
}

/** Canopy growth of the far-LOD survivors when dense stands are thinned (2/3 of the trees, ~1.22x the area each). */
const FAR_THIN_GROW = 1.1;

/** [review-fix] Wilted canopy tones for dry parks (dryness step 1..4 mixes up to 0.55 of it into the leaf colour). */
const DRY_LEAF = rgb('#a89c45');
const DRY_PINE = rgb('#5d6b3a');
/** [ad11] How far an olive stand (see `planStandTile`) pulls its broadleaf area colour toward olive. */
export const OLIVE_STAND_MIX = 0.6;

const PARK_QUADRANTS: ReadonlyArray<[number, number]> = [
  [-0.29, -0.29],
  [0.29, -0.29],
  [-0.29, 0.29],
  [0.29, 0.29],
];

// ---------------------------------------------------------------------------
// Grass tufts (3D polish pass, design section 3b)
// ---------------------------------------------------------------------------

/** Most tufts one meadow tile gets (lower to 3 if `perfBudget.test.ts` shows `trees near` over its headroom). */
export const TUFT_MAX_PER_TILE = 4;
/** A tuft is a three-sided tent: three triangles, no base. */
export const TUFT_TRIS = 3;
/** Triangles one 16x16 chunk may spend on tufts (200 tufts). */
export const TUFT_CHUNK_TRI_CAP = 600;
/** Triangles all tufts of the showcase map may add (asserted by grassTufts.test.ts). */
export const TUFT_MAP_TRI_CAP = 150_000;

/** One planned tuft: base centre (x, y, z), tent height `h`, base radius `r`, yaw `rot` and flat colour. */
export interface TuftPlan { x: number; y: number; z: number; h: number; r: number; rot: number; col: RGB }

/** Per-chunk helpers the vegetation builder already has; passing them saves the planner rebuilding them. */
export interface TuftEnv {
  surfH: SurfaceHeightFn;
  onStream: (x: number, z: number) => boolean;
  lavaChunk: boolean;
}

/** Sub-ULP tie-break step (< 2^-32 hash01 resolution, >= 2 ULPs in [0, 1)) for unique per-tile tuft priority keys. */
const TUFT_PRIO_TIE_STEP = 2 ** -52;

/**
 * Tufts for one chunk, in tile order, thinned deterministically by per-tile coordinate-hash priority to the chunk cap.
 * Because each candidate's priority depends only on its own `(tx, ty, localIdx)` (never on chunk length or neighbour
 * tiles), clearing or building on a tile in a capped chunk preserves 100% of all previously-surviving tufts on
 * unmodified tiles instead of reshuffling the whole chunk. Pure: reads only the tiles wild trees already read, plus
 * the season and the climate palette. Open meadow only (grass, fertile, hill, and mountain below the rock line): never
 * on water, sand, forest, lava or burnt ground, built / zoned / deck / tunnel tiles, scenic streams, the lava shore or
 * terrace risers; none at all in a snowy Winter.
 */
export function planGrassTufts(ctx: ChunkBuildContext, env?: TuftEnv): TuftPlan[] {
  const { tiles, mesh, x0, y0, x1, y1, season } = ctx;
  if (season === 'Winter' && (ctx.snowyWinter ?? (typeof ctx.state?.getSnowyWinter !== 'function' || ctx.state.getSnowyWinter()))) return [];
  const pal = getClimateTerrainPalette(ctx.state?.climate);
  const surfH = env?.surfH ?? makeSurfaceHeightSampler(mesh, tiles);
  const onStream = env?.onStream ?? streamBedTest(tiles, mesh, Math.floor(y0 / CHUNK) * CHUNKS_PER_SIDE + Math.floor(x0 / CHUNK));
  const lavaChunk = env?.lavaChunk ?? chunkHasLava(tiles, x0, y0, x1, y1, 2);
  const hayOn = perfOn('meadowTint'); // the ground's hay patches (terrain3d applyMeadowTint): tufts follow them
  const out: TuftPlan[] = [];
  const prios: number[] = [];
  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty][tx];
      if (t.structure !== 'none' || t.zone !== 'none' || t.elevatedDeck || t.isTunnel || t.tunnelTube) continue;
      const terr = t.terrain;
      // (sand, and with it the Summer beach tiles, water, forest, lava and scorched earth all fall out here)
      if (terr !== 'grass' && terr !== 'fertile' && terr !== 'hill' && !(terr === 'mountain' && t.elevation < 3)) continue;
      const dens = smooth(0.38, 0.7, meadowClump(tx, ty)) * (terr === 'fertile' ? 1.2 : 1);
      const n = Math.min(TUFT_MAX_PER_TILE, Math.floor(dens * 4.99));
      if (n <= 0) continue;
      if (lavaChunk && isNearLava(tiles, tx, ty, 2)) continue;
      for (let i = 0; i < n; i++) {
        const x = tx + 0.1 + hash01(tx, ty, 401 + i) * 0.8;
        const z = ty + 0.1 + hash01(tx, ty, 411 + i) * 0.8;
        if (onStream(x, z)) continue;
        const y = surfH(x, z);
        // Keep tufts off terrace risers / cliff faces (same slope test as the wild trees)
        const hx = surfH(x + 0.07, z), hx2 = surfH(x - 0.07, z);
        const hz = surfH(x, z + 0.07), hz2 = surfH(x, z - 0.07);
        if (Math.max(Math.abs(hx - hx2), Math.abs(hz - hz2)) > 0.07) continue;
        // Darker than the ground so the tuft reads as texture, never as a light speckle
        const warm = hayOn ? smooth(MEADOW_WARM_LO, MEADOW_WARM_HI, meadowField(x, z)) * MEADOW_WARM_MAX : 0;
        let base = mix(pal.grassA, pal.dryGrass, warm);
        if (season === 'Autumn') base = mix(base, pal.dryGrass, 0.45);
        else if (season === 'Winter') base = mix(base, WINTER_LEAF, 0.5); // (a snowy Winter returned above)
        out.push({
          x, y: y - 0.002, z, // sunk a hair so the base never floats on a slope
          h: 0.034 + hash01(tx, ty, 421 + i) * 0.024,
          r: 0.018 + hash01(tx, ty, 431 + i) * 0.008,
          rot: hash01(tx, ty, 441 + i) * Math.PI * 2,
          col: shade(base, 0.8 + 0.12 * hash01(tx, ty, 451 + i)),
        });
        const tileSlot = (ty * MAP_SIZE + tx) * TUFT_MAX_PER_TILE + i;
        prios.push(hash01(tx, ty, 461 + i) + tileSlot * TUFT_PRIO_TIE_STEP);
      }
    }
  }
  const sliceFrac = Math.max(1 / CHUNK, (y1 - y0) / CHUNK);
  return thinByPriority(out, prios, Math.max(1, Math.floor((TUFT_CHUNK_TRI_CAP / TUFT_TRIS) * sliceFrac)));
}

/** In-place O(n) quickselect returning the k-th smallest value (0-indexed) of `arr`. */
function nthSmallest(arr: Float64Array, k: number): number {
  let lo = 0;
  let hi = arr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    // Median-of-three pivot avoids worst-case quadratic behavior on ordered inputs
    if (arr[mid] < arr[lo]) {
      const t = arr[lo]; arr[lo] = arr[mid]; arr[mid] = t;
    }
    if (arr[hi] < arr[lo]) {
      const t = arr[lo]; arr[lo] = arr[hi]; arr[hi] = t;
    }
    if (arr[mid] < arr[hi]) {
      const t = arr[mid]; arr[mid] = arr[hi]; arr[hi] = t;
    }
    const pivot = arr[hi];
    let i = lo;
    for (let j = lo; j < hi; j++) {
      if (arr[j] < pivot) {
        const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
        i++;
      }
    }
    arr[hi] = arr[i];
    arr[i] = pivot;
    if (k === i) return arr[i];
    if (k < i) hi = i - 1;
    else lo = i + 1;
  }
  return arr[lo];
}

/**
 * Keeps exactly `cap` of `items` (all when they fit) with the lowest `priorities`, preserving original order.
 * Monotonic under deletion: removing items from `items` can only raise or keep equal the cutoff threshold, so every
 * remaining item that previously survived is guaranteed to survive.
 */
export function thinByPriority<T>(items: readonly T[], priorities: readonly number[] | Float64Array, cap: number): T[] {
  if (cap <= 0) return [];
  if (items.length <= cap) return items.slice();
  const scratch = Float64Array.from(priorities);
  const threshold = nthSmallest(scratch, cap - 1);
  let strictlyLess = 0;
  for (let k = 0; k < items.length; k++) {
    if (priorities[k] < threshold) strictlyLess++;
  }
  let equalQuota = cap - strictlyLess;
  const kept: T[] = [];
  for (let k = 0; k < items.length; k++) {
    const p = priorities[k];
    if (p < threshold) {
      kept.push(items[k]);
    } else if (p === threshold && equalQuota > 0) {
      kept.push(items[k]);
      equalQuota--;
    }
  }
  return kept;
}

/** Keeps exactly `cap` of `items` (all when they fit), evenly spread through the list and in the same order. */
export function thinEvenly<T>(items: readonly T[], cap: number): T[] {
  if (items.length <= cap) return items.slice();
  const kept: T[] = [];
  for (let k = 0; k < items.length; k++) {
    if (Math.floor(((k + 1) * cap) / items.length) > Math.floor((k * cap) / items.length)) kept.push(items[k]);
  }
  return kept;
}

/**
 * One tuft: a three-sided tent (3 triangles, no base). The apex leans a quarter of the radius toward `rot`; the base
 * corners sit on a circle of radius `r` at angles `rot + k * 2pi / 3` (same winding as `emitPyramid`: faces point out and up).
 */
export function emitGrassTuft(g: GeoBatch, p: TuftPlan, sway = 0): void {
  const apex: V3 = [p.x + 0.25 * p.r * Math.cos(p.rot), p.y + p.h, p.z + 0.25 * p.r * Math.sin(p.rot)];
  for (let k = 0; k < 3; k++) {
    const a0 = p.rot + (k * Math.PI * 2) / 3, a1 = p.rot + ((k + 1) * Math.PI * 2) / 3;
    const v0: V3 = [p.x + Math.cos(a0) * p.r, p.y, p.z + Math.sin(a0) * p.r];
    const v1: V3 = [p.x + Math.cos(a1) * p.r, p.y, p.z + Math.sin(a1) * p.r];
    if (sway > 0) g.triGrad(v0, apex, v1, p.col, 0, sway, 0);
    else g.tri(v0, apex, v1, p.col);
  }
}

// ---------------------------------------------------------------------------
// Natural forests (graphics five-area pass, `__perfAB.gfxForest`)
//
// The old layout jittered every tree inside the middle 76% of its tile, which left an empty lane along every tile
// edge: the positions repeated on the tile grid and read as planted rows. Here a tile's trees use the whole tile
// (a low-discrepancy sequence with a random per-tile offset, so the average density is flat across tile edges),
// keeping a margin only toward roads, buildings, water and streams. Sizes, crown shapes, clumps and value vary by
// low-frequency fields so the variety still reads from far away, and forest edges thin into young trees and shrubs.
// ---------------------------------------------------------------------------

/** Crown forms: three broadleaf, three conifer, palm and the low shrub of forest edges. */
export type PlantForm = 'round' | 'spread' | 'tall' | 'pine' | 'spire' | 'parasol' | 'palm' | 'bush';

/** One planned wild plant. `s` is the size factor, `col` the near colour, `colFar` the far-LOD colour. */
export interface Plant {
  x: number;
  y: number;
  z: number;
  s: number;
  form: PlantForm;
  col: RGB;
  colFar: RGB;
  /** Drawn in the far LOD (dense stands drop the small ones; see `__perfAB.farThin`). */
  far: boolean;
  /** Far-LOD size factor: above 1 only where the tile's far set is thinned. */
  farGrow: number;
  /** Gets a contact patch on the ground. */
  blob: boolean;
  /** Per-plant random 0..1: crown yaw, lumpiness and palm lean. */
  salt: number;
}

/** What the tile rules of `buildVegetationChunk` already decided for a tile. */
export interface StandBase {
  count: number;
  pineBias: number;
  core: boolean;
  /** Tile grows palms (coast / oasis); `allPalm` = every tree of it. */
  palm: boolean;
}

export interface StandEnv {
  surfH: SurfaceHeightFn;
  onStream: (x: number, z: number) => boolean;
}

/** Crown width and height per form, relative to a plain round tree. */
export const PLANT_SHAPE: Record<PlantForm, { w: number; h: number }> = {
  round: { w: 1, h: 1 },
  spread: { w: 1.2, h: 0.84 },
  tall: { w: 0.84, h: 1.3 },
  pine: { w: 1, h: 1 },
  spire: { w: 0.86, h: 1.32 },
  parasol: { w: 1.18, h: 0.86 },
  palm: { w: 1, h: 1 },
  bush: { w: 1, h: 1 },
};

const R2_A = 0.7548776662466927;
const R2_B = 0.5698402909980532;
const frac = (v: number): number => v - Math.floor(v);

/**
 * Unit position (0..1 across the whole tile) of the `i`-th tree of a tile: the R2 sequence (well spread within the
 * tile) from a random per-tile start, plus a little jitter, with the axes swapped on half the tiles.
 */
export function standSpot(tx: number, ty: number, i: number): [number, number] {
  const u = frac(hash01(tx, ty, 901) + (i + 1) * R2_A + (hash01(tx, ty, 910 + i) - 0.5) * 0.22);
  const v = frac(hash01(tx, ty, 902) + (i + 1) * R2_B + (hash01(tx, ty, 930 + i) - 0.5) * 0.22);
  return hash01(tx, ty, 903) < 0.5 ? [u, v] : [v, u];
}

/** Tree size factor: young and old stands (~7-tile patches), a skewed per-tree spread, emergents and saplings. */
export function standTreeSize(tx: number, ty: number, i: number): number {
  const age = smooth(0.36, 0.64, fbm2(tx * 0.15 - 3, ty * 0.15 + 17, 517));
  const u = hash01(tx, ty, 30 + i);
  let s = 0.82 + 0.38 * age + 0.5 * u * u;
  const roll = hash01(tx, ty, 50 + i);
  if (roll < 0.09) s *= 1.38;
  else if (roll > 0.8) s *= 0.64;
  return Math.min(1.85, Math.max(0.52, s));
}

/** Trees on a tile after the clump field: ~4-tile thickets (one more) and thin spots or small glades (fewer). */
export function clumpedCount(tx: number, ty: number, count: number): number {
  if (count <= 1) return count;
  const d = fbm2(tx * 0.27 + 9, ty * 0.27 - 4, 431);
  if (d < 0.28) return Math.min(1, count);
  if (d < 0.36) return count - 2;
  if (d < 0.42) return count - 1;
  if (d > 0.66) return count + 2;
  return d > 0.53 ? count + 1 : count;
}

const STAND_SIDES: ReadonlyArray<readonly [number, number]> = [[-1, 0], [1, 0], [0, -1], [0, 1]];

/** Bare ground a canopy may hang over (nothing built, zoned, decked, wet or burning). */
function openGround(t: Tile | undefined): t is Tile {
  return !!t && !isWaterTile(t) && t.structure === 'none' && t.zone === 'none' && !t.elevatedDeck && !t.isTunnel && !t.tunnelTube;
}

/**
 * The wild plants of one open tile: its trees (`base.count`, clumped), and next to a forest a few young trees and
 * shrubs that soften the edge. Trees never leave their own tile, so roads, buildings and water stay clear and the
 * chunk signature (1-tile halo: the only neighbours read here) covers every input.
 */
export function planStandTile(ctx: ChunkBuildContext, env: StandEnv, tx: number, ty: number, base: StandBase): Plant[] {
  const { tiles, season } = ctx;
  const t = tiles[ty][tx];
  const forest = t.terrain === 'forest';
  const fringeGround = (t.terrain === 'grass' || t.terrain === 'fertile' || t.terrain === 'hill' || (t.terrain === 'mountain' && t.elevation < 3));
  const count = forest || t.terrain === 'hill' ? clumpedCount(tx, ty, base.count) : base.count;
  // Most open tiles grow nothing: leave before the neighbour and stream checks
  if (count <= 0 && !(fringeGround && STAND_SIDES.some(([dx, dy]) => tiles[ty + dy]?.[tx + dx]?.terrain === 'forest'))) return [];
  // Which sides are blocked (keep canopies back), open meadow (the forest ends here) or forest (we are its fringe)
  const blocked = [false, false, false, false];
  const meadow = [false, false, false, false];
  const woods = [false, false, false, false];
  for (let k = 0; k < 4; k++) {
    const nx = tx + STAND_SIDES[k][0], ny = ty + STAND_SIDES[k][1];
    const n = tiles[ny]?.[nx];
    if (!openGround(n) || env.onStream(nx + 0.5, ny + 0.5)) blocked[k] = true;
    else if (n.terrain === 'forest') woods[k] = true;
    else meadow[k] = true;
  }
  // Blocked corner neighbours: a tree close to that corner would hang its crown over the building or road there
  const corners: Array<[number, number]> = [];
  for (const dx of [0, 1]) {
    for (const dz of [0, 1]) {
      const nx = tx + dx * 2 - 1, ny = ty + dz * 2 - 1;
      if (!openGround(tiles[ny]?.[nx]) || env.onStream(nx + 0.5, ny + 0.5)) corners.push([tx + dx, ty + dz]);
    }
  }
  const fringe = fringeGround && (woods[0] || woods[1] || woods[2] || woods[3]);
  if (count <= 0 && !fringe) return [];

  const vPal = getClimateVegetationPalette(ctx.state?.climate);
  const snowyWinter = season === 'Winter' && (ctx.snowyWinter ?? (typeof ctx.state?.getSnowyWinter !== 'function' || ctx.state.getSnowyWinter()));
  const st = forestStand(tx, ty);
  const hueN = fbm2(tx * 0.13 + 31, ty * 0.13 - 7, 91);
  // Area-scale value patches (~5 tiles): they survive the far LOD, where per-tree differences would only speckle
  // [ad11] plus a second, larger value field (~15-tile groves): dense old stands run a step darker, young open ones lighter,
  // so a forest reads as a few masses of different weight and not as one even mid-green
  const grove = 0.84 + 0.26 * smooth(0.3, 0.7, fbm2(tx * 0.065 + 60, ty * 0.065 - 11, 811));
  const value = (0.82 + 0.26 * smooth(0.32, 0.68, fbm2(tx * 0.21 - 7, ty * 0.21 + 3, 733))) * grove;
  // [ad11] olive stands (~20-tile patches): a drier, warmer broadleaf family beside the lime and the deep green
  const olive = smooth(0.58, 0.7, fbm2(tx * 0.05 - 20, ty * 0.05 + 44, 877));
  // Birch / poplar groves: a share of the broadleaf trees is tall, narrow and pale
  const birch = smooth(0.55, 0.66, fbm2(tx * 0.12 + 44, ty * 0.12 - 31, 619));
  const thin = !!ctx.batches.treeNear && !!ctx.batches.treeFar && count >= 4 && perfOn('farThin');
  const calmFar = perfOn('wideCalm');

  const out: Plant[] = [];
  const put = (x: number, z: number, s: number, kind: 'tree' | 'bush', i: number): Plant | null => {
    const clear = Math.min(0.3, 0.14 * s);
    for (const [cx, cz] of corners) {
      if (Math.abs(x - cx) < clear && Math.abs(z - cz) < clear) x = cx === tx ? cx + clear : cx - clear;
    }
    if (x >= MAP_SIZE || z >= MAP_SIZE) return null;
    if (env.onStream(x, z)) return null;
    // Keep plants off terrace risers / cliff faces
    const y = env.surfH(x, z);
    const hx = env.surfH(Math.min(MAP_SIZE - 0.001, x + 0.07), z), hx2 = env.surfH(Math.max(0, x - 0.07), z);
    const hz = env.surfH(x, Math.min(MAP_SIZE - 0.001, z + 0.07)), hz2 = env.surfH(x, Math.max(0, z - 0.07));
    if (Math.max(Math.abs(hx - hx2), Math.abs(hz - hz2)) > 0.07) return null;

    const salt = hash01(tx, ty, 85 + i);
    const palm = base.palm && kind === 'tree' && (t.terrain === 'sand' || hash01(tx, ty, 195 + i) < vPal.palmChance);
    // Conifers clump within mixed stands instead of being sprinkled one by one
    const pineRoll = 0.45 * hash01(tx, ty, 40 + i) + 0.55 * smooth(0.28, 0.72, fbm2(x * 0.75, z * 0.75, 555));
    let form: PlantForm;
    let col: RGB;
    let area: RGB;
    if (palm) {
      form = 'palm';
      col = area = vPal.palmFrond[(tx + ty + i) % vPal.palmFrond.length];
    } else if (pineRoll < base.pineBias) {
      const shapeRoll = hash01(tx, ty, 62 + i);
      form = shapeRoll < 0.3 + st.conifer * 0.25 ? 'spire' : shapeRoll > 0.84 ? 'parasol' : 'pine';
      col = hash01(tx, ty, 55 + i) < 0.2 + st.conifer * 0.3 ? vPal.pineDark : vPal.pine[(tx + ty * 2 + i) % vPal.pine.length];
      if (st.conifer > 0) col = mix(col, vPal.pineStand, st.conifer * 0.6);
      area = mix(vPal.pine[1 % vPal.pine.length], vPal.pineStand, st.conifer * 0.6);
      if (snowyWinter) { col = mix(col, WINTER_PINE_FROST, 0.32); area = mix(area, WINTER_PINE_FROST, 0.32); }
      col = shade(col, (1.14 - 0.1 * st.conifer) * value);
      area = shade(area, (1.14 - 0.1 * st.conifer) * value);
    } else {
      const shapeRoll = hash01(tx, ty, 60 + i);
      const tall = shapeRoll < birch * 0.75;
      form = tall ? 'tall' : hash01(tx, ty, 61 + i) < 0.36 ? 'spread' : 'round';
      const pick = Math.floor(hash01(tx, ty, 45 + i) * vPal.leaf.length);
      col = vPal.leaf[pick];
      col = base.core ? mix(col, vPal.leaf[3], 0.25) : mix(col, vPal.leaf[4], hueN * 0.35);
      area = mix(vPal.standDeep, vPal.standYoung, tall ? Math.min(1, st.tint + 0.45) : st.tint);
      if (season === 'Spring' && vPal.blossomWeight >= 0.4 && hash01(tx, ty, 65 + i) < 0.38) {
        col = SAKURA[(tx + ty * 3 + i) % SAKURA.length];
      } else if (season === 'Autumn' && vPal.autumnLeafWeight >= 0.35) {
        area = mix(AUTUMN_DEEP, AUTUMN_GOLD, tall ? 0.9 : st.tint);
        col = mix(AUTUMN_LEAF[pick % AUTUMN_LEAF.length], area, 0.58);
      } else if (season === 'Winter') {
        area = snowyWinter ? mix(WINTER_LEAF, WINTER_FROST, 0.5 + st.tint * 0.25) : mix(WINTER_LEAF, vPal.standDeep, 0.25);
        col = area;
      } else {
        if (olive > 0) area = mix(area, mix(vPal.standDeep, DRY_LEAF, 0.6), olive * OLIVE_STAND_MIX);
        col = mix(col, area, 0.65);
      }
      col = shade(col, value);
      area = shade(area, value);
    }
    const jitter = 0.93 + 0.14 * hash01(tx, ty, 66 + i);
    const p: Plant = {
      x, y, z, s, salt,
      form: kind === 'bush' ? 'bush' : form,
      col: shade(col, jitter),
      colFar: calmFar ? farTreeColour(shade(col, jitter), area) : shade(col, jitter),
      far: true,
      farGrow: thin ? FAR_THIN_GROW : 1,
      blob: kind === 'tree',
    };
    out.push(p);
    return p;
  };

  for (let i = 0; i < count; i++) {
    const [u, v] = standSpot(tx, ty, i);
    let s = standTreeSize(tx, ty, i);
    if (count === 1 && !forest) s = Math.min(1.85, s * 1.12); // a lone field tree grows wide
    // Margin toward blocked sides grows with the crown; open sides use the whole tile
    const m = Math.min(0.3, 0.14 * s);
    const lx = blocked[0] ? m : 0, hx = blocked[1] ? 1 - m : 1;
    const lz = blocked[2] ? m : 0, hz = blocked[3] ? 1 - m : 1;
    const x = tx + lx + u * (hx - lx);
    const z = ty + lz + v * (hz - lz);
    // Forest edge: trees get younger toward open meadow
    if (forest) {
      let d = 1;
      if (meadow[0]) d = Math.min(d, x - tx);
      if (meadow[1]) d = Math.min(d, tx + 1 - x);
      if (meadow[2]) d = Math.min(d, z - ty);
      if (meadow[3]) d = Math.min(d, ty + 1 - z);
      s = Math.max(0.5, s * (0.62 + 0.38 * smooth(0, 0.6, d)));
    }
    const p = put(x, z, s, 'tree', i);
    if (!p) continue;
    p.far = !thin || s > 1.4 || (i % 3 !== 2 && s >= 0.68); // far-LOD thinning drops the small ones first
    p.blob = count < 3 || (i & 1) === 0 || s > 1.4;
  }

  if (fringe) {
    // Shrubs and saplings stepping out from the forest sides of this tile
    let n = 0;
    for (let k = 0; k < 4; k++) {
      if (!woods[k] || n >= 3) continue;
      const picks = hash01(tx, ty, 640 + k) < 0.45 ? 2 : 1;
      for (let j = 0; j < picks && n < 3; j++, n++) {
        const i = 16 + k * 2 + j;
        const along = 0.06 + 0.88 * hash01(tx, ty, 650 + i);
        const depth = hash01(tx, ty, 670 + i);
        const out1 = 0.04 + 0.5 * depth * depth; // most hug the forest, a few stray further
        const x = k === 0 ? tx + out1 : k === 1 ? tx + 1 - out1 : tx + along;
        const z = k === 2 ? ty + out1 : k === 3 ? ty + 1 - out1 : ty + along;
        const bush = hash01(tx, ty, 690 + i) < 0.55;
        const s = bush ? 0.8 + 0.55 * hash01(tx, ty, 700 + i) : 0.5 + 0.34 * hash01(tx, ty, 700 + i);
        const p = put(x, z, s, bush ? 'bush' : 'tree', i);
        if (!p) continue;
        p.far = bush ? s > 1.05 : false;
        p.blob = false;
        if (!bush) p.col = shade(p.col, 0.82);
      }
    }
  }
  return out;
}

/**
 * Triangles from a ring up to the next one (turned half a step, so the facets are even triangles rather than creased
 * quads) or up to an apex, sway tagged.
 */
function emitRingBand(g: GeoBatch, lower: V3[], upper: V3[] | V3, col: RGB, sway0: number, sway1: number): void {
  const n = lower.length;
  const apex = typeof upper[0] === 'number' ? (upper as V3) : null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = lower[i], b = lower[j];
    const ua = apex ?? (upper as V3[])[i];
    if (sway1 > 0) g.triGrad(a, ua, b, col, sway0, sway1, sway0);
    else g.tri(a, ua, b, col);
    if (apex) continue;
    const ub = (upper as V3[])[j];
    if (sway1 > 0) g.triGrad(ua, ub, b, col, sway1, sway1, sway0);
    else g.tri(ua, ub, b, col);
  }
}

const CROWN_SEG = 5;

/** Ring of `CROWN_SEG` points; `lump` pushes each point in or out so no two crowns have the same outline. */
function crownRing(x: number, y: number, z: number, r: number, yaw: number, lump: number, salt: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < CROWN_SEG; i++) {
    const a = yaw + (i / CROWN_SEG) * Math.PI * 2;
    const k = 1 + lump * (frac(salt * 37.7 + i * 0.6180339887) - 0.5);
    out.push([x + Math.cos(a) * r * k, y, z + Math.sin(a) * r * k]);
  }
  return out;
}

/**
 * Broadleaf tree of the natural forest: 3-sided trunk and a rounded, lumpy 5-sided crown (25 triangles, lit top and
 * shaded skirt so it keeps its shape at night), plus a side clump on big round and spreading trees (8 triangles).
 */
function emitCrownTree(g: GeoBatch, p: Plant, sway: number): void {
  const { x, y, z, s, col, salt } = p;
  const shape = PLANT_SHAPE[p.form];
  const r = 0.146 * s * shape.w;
  const h = 0.235 * s * shape.h;
  const base = y + (p.form === 'spread' ? 0.085 : 0.105) * s;
  const yaw = salt * Math.PI * 2;
  const half = Math.PI / CROWN_SEG;
  g.cylinder(x, y, z, 0.03 * s, base - y + 0.05 * s, TRUNK, 3, 0, undefined, 0, 0.25 * sway);
  const foot = crownRing(x, base, z, r * 0.6, yaw, 0.12, salt);
  const waist = crownRing(x, base + h * 0.34, z, r, yaw + half, 0.22, salt + 0.21);
  const oval = p.form === 'tall';
  const shoulder = crownRing(x, base + h * 0.76, z, r * (oval ? 0.82 : 0.73), yaw + 2 * half, 0.26, salt + 0.57);
  const apex: V3 = [x + Math.cos(yaw) * r * 0.12, base + h * (oval ? 1 : 1.08), z + Math.sin(yaw) * r * 0.12];
  emitRingBand(g, foot, waist, shade(col, 0.78), 0.25 * sway, 0.62 * sway);
  emitRingBand(g, waist, shoulder, col, 0.62 * sway, 0.86 * sway);
  emitRingBand(g, shoulder, apex, shade(col, 1.09), 0.86 * sway, sway);
  if (s < 1.08 || p.form === 'tall') return;
  // side clump of leaves that breaks the round outline
  const lx = x + Math.cos(yaw + 2.2) * r * 0.66, lz = z + Math.sin(yaw + 2.2) * r * 0.66;
  const ly = base + h * (0.42 + 0.34 * frac(salt * 13.1));
  const lr = r * 0.56;
  const ring: V3[] = [0, 1, 2, 3].map((i): V3 => {
    const a = yaw + (i / 4) * Math.PI * 2;
    return [lx + Math.cos(a) * lr, ly, lz + Math.sin(a) * lr];
  });
  emitRingBand(g, ring, [lx, ly + lr * 0.95, lz], shade(col, 1.04), 0.7 * sway, 0.95 * sway);
  const bottom: V3 = [lx, ly - lr * 0.7, lz];
  for (let i = 0; i < 4; i++) {
    const a = ring[(i + 1) % 4], b = ring[i];
    if (sway > 0) g.triGrad(a, bottom, b, shade(col, 0.84), 0.7 * sway, 0.6 * sway, 0.7 * sway);
    else g.tri(a, bottom, b, shade(col, 0.84));
  }
}

/** Conifer of the natural forest: trunk plus two cone tiers (three on big spires), darker below, lit tip. */
function emitTierConifer(g: GeoBatch, p: Plant, sway: number): void {
  const { x, y, z, col, salt } = p;
  const s = p.s * 1.1;
  const shape = PLANT_SHAPE[p.form];
  const w = shape.w, h = shape.h;
  const yaw = salt * Math.PI * 2;
  g.cylinder(x, y, z, 0.024 * s, 0.11 * s, TRUNK, 3, 0, undefined, 0, 0.22 * sway);
  const tier = (y0: number, r: number, th: number, c: RGB, lo: number, hi: number, turn: number): void => {
    const ring = crownRing(x, y + y0 * s, z, r * s * w, yaw + turn, 0.16, salt + turn);
    emitRingBand(g, ring, [x, y + (y0 + th) * s, z], c, lo * sway, hi * sway);
  };
  const big = p.form === 'spire' && p.s > 1.15;
  tier(0.055 * h, 0.158, 0.21 * h, shade(col, 0.82), 0.22, 0.6, 0);
  tier(0.165 * h, 0.118, 0.2 * h, shade(col, 1.06), 0.55, big ? 0.82 : 1, 0.63);
  if (big) tier(0.27 * h, 0.08, 0.17 * h, shade(col, 1.24), 0.8, 1, 1.26);
}

/** Forest-edge shrub: a low 5-sided clump, lit top fan over a shaded underside (10 triangles). */
function emitBush(g: GeoBatch, p: Plant, sway: number): void {
  const { x, y, z, s, salt } = p;
  const col = shade(p.col, 0.72);
  const ring = crownRing(x, y + 0.038 * s, z, 0.068 * s, salt * Math.PI * 2, 0.3, salt);
  const top: V3 = [x, y + 0.11 * s, z];
  emitRingBand(g, ring, top, col, 0.2 * sway, 0.45 * sway);
  const under = shade(col, 0.76);
  const foot: V3 = [x, y - 0.004, z];
  for (let i = 0; i < ring.length; i++) g.tri(ring[(i + 1) % ring.length], foot, ring[i], under);
}

/** Near geometry, far geometry and contact patch of one planned plant. */
export function emitPlant(gNear: GeoBatch, gFar: GeoBatch | null, gg: GeoBatch, p: Plant, sway: number): void {
  const { x, y, z, s, form } = p;
  const shape = PLANT_SHAPE[form];
  const grow = p.far && gFar ? p.farGrow : 1;
  if (form === 'bush') {
    emitBush(gNear, p, sway);
    if (gFar && p.far) emitPyramid(gFar, x, y, z, 0.082 * s, 0.1 * s, shade(p.colFar, 0.72));
    return;
  }
  if (form === 'palm') {
    emitPalmTree(gNear, x, y, z, s * 1.05, p.col, p.salt * Math.PI * 2, sway);
    if (gFar && p.far) emitFarPalm(gFar, x, y, z, s * 1.05 * grow, p.colFar);
  } else if (form === 'pine' || form === 'spire' || form === 'parasol') {
    emitTierConifer(gNear, p, sway);
    if (gFar && p.far) emitFarConifer(gFar, x, y, z, s * 1.1 * grow, p.colFar, shape.w, shape.h);
  } else {
    emitCrownTree(gNear, p, sway);
    if (gFar && p.far) emitFarBroadleaf(gFar, x, y, z, s * grow, p.colFar, shape.w, shape.h);
  }
  if (p.blob) {
    const br = (form === 'palm' ? 0.11 : 0.15) * s * shape.w;
    emitTreeBlob(gg, x, y + 0.012, z, br, p.far, br * grow, p.salt);
  }
}

export function buildVegetationChunk(ctx: ChunkBuildContext): void {
  const { tiles, mesh, x0, y0, x1, y1, season } = ctx;
  const vPal = getClimateVegetationPalette(ctx.state?.climate);
  const snowyWinter = season === 'Winter' && (ctx.snowyWinter ?? (typeof ctx.state?.getSnowyWinter !== 'function' || ctx.state.getSnowyWinter()));
  const g = ctx.batches.solid;
  const gg = ctx.batches.ground;
  // Wild trees use a near/far LOD pair when the renderer provides one (park trees always stay full detail in `solid`)
  const gNear = ctx.batches.treeNear && ctx.batches.treeFar ? ctx.batches.treeNear : g;
  const gFar = ctx.batches.treeNear && ctx.batches.treeFar ? ctx.batches.treeFar : null;
  const nearSway = gFar !== null ? 1 : 0;
  // terrainSurfaceHeightAt with each tile's surface built once per chunk (perf/surfaceMemo.ts; identical results)
  const surfH = makeSurfaceHeightSampler(mesh, tiles);
  // Scenic stream tiles and their bed stay tree-free (shared by the near and far LOD emits below)
  const onStream = streamBedTest(tiles, mesh, Math.floor(y0 / CHUNK) * CHUNKS_PER_SIDE + Math.floor(x0 / CHUNK));
  // [review-fix] lava shores stay tree-free (2 tiles): only chunks near a lava lake run the per-tile check
  const lavaChunk = chunkHasLava(tiles, x0, y0, x1, y1, 2);
  const natural = perfOn('gfxForest');
  const standEnv: StandEnv = { surfH, onStream };
  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty][tx];
      if (isWaterTile(t)) continue;

      if (t.structure === 'park') {
        // Styles that draw their own trees (planters) or fill the tile (courts, stalls) get no lawn trees here
        const ps = t.parkStyle ?? 'classic';
        if (ps !== 'classic' && ps !== 'garden') continue;
        // Place 3-4 trees in the 4 quadrant lawns outside r = 0.25 so central fountain/gazebo/pond stay clear
        // In Autumn, keep quadrant 0 clear when an Autumn harvest stall occupies it (matches seasonProps.ts hash 7611).
        const autumnMarket = season === 'Autumn' && ps === 'classic' && hash01(tx, ty, 7611) <= 0.55;
        const skipQuad = autumnMarket ? 0 : hash01(tx, ty, 51) > 0.35 ? Math.floor(hash01(tx, ty, 52) * 4) : -1;
        // [review-fix] dry park (sim/budget.ts steps 1..4): canopies wilt toward yellow-olive
        const dryK = Math.min(0.55, getParkDrynessBucket(t.ownerCivId) * 0.14);
        for (let q = 0; q < 4; q++) {
          if (q === skipQuad) continue;
          const [qx, qz] = PARK_QUADRANTS[q];
          const jx = (hash01(tx, ty, 60 + q) - 0.5) * 0.08;
          const jz = (hash01(tx, ty, 70 + q) - 0.5) * 0.08;
          const px = tx + 0.5 + qx + jx;
          const pz = ty + 0.5 + qz + jz;
          if (px >= MAP_SIZE || pz >= MAP_SIZE) continue;
          const py = groundHeightAt(mesh, tiles, px, pz);
          const s = 0.72 + hash01(tx, ty, 80 + q) * 0.35;
          if (hash01(tx, ty, 90 + q) < 0.18) {
            let pc = vPal.pine[q % vPal.pine.length];
            if (dryK > 0) pc = mix(pc, DRY_PINE, dryK);
            if (snowyWinter) pc = mix(pc, WINTER_PINE_FROST, 0.35);
            emitConifer(gNear, px, py, pz, s * 1.1, pc, nearSway);
            if (gFar) emitFarConifer(gFar, px, py, pz, s * 1.1, pc);
          } else {
            let lc = vPal.leaf[(tx * 3 + ty + q) % vPal.leaf.length];
            if (season === 'Spring' && vPal.blossomWeight >= 0.4 && hash01(tx, ty, 95 + q) < 0.52) lc = SAKURA[(tx + ty + q) % SAKURA.length];
            else if (season === 'Autumn' && vPal.autumnLeafWeight >= 0.35) lc = AUTUMN_LEAF[(tx * 3 + ty + q) % AUTUMN_LEAF.length];
            else if (season === 'Winter') lc = snowyWinter ? mix(WINTER_LEAF, WINTER_FROST, 0.55) : WINTER_LEAF;
            if (dryK > 0 && season !== 'Winter') lc = mix(lc, DRY_LEAF, dryK);
            emitBroadleafTree(gNear, px, py, pz, s, lc, false, nearSway);
            if (gFar) emitFarBroadleaf(gFar, px, py, pz, s, lc);
          }
        }
        continue;
      }

      if (t.structure !== 'none' || t.zone !== 'none' || t.elevatedDeck || t.isTunnel || t.tunnelTube) continue;
      if (lavaChunk && isNearLava(tiles, tx, ty, 2)) continue; // [review-fix]
      if (isSummerBeachTile(tiles, tx, ty, season)) {
        emitSummerBeachTile(g, ctx.batches.metal, tx, ty, groundHeightAt(mesh, tiles, tx + 0.5, ty + 0.5));
        continue;
      }
      // Grove mask: dense clumps on hillsides/forests, open meadows elsewhere
      const grove = fbm2(tx * 0.09, ty * 0.09, 77);
      const core = grove > 0.52;
      const edge = !core && grove > 0.44;
      const r0 = hash01(tx, ty, 1);
      let count = 0;
      let pineBias = 0.15;
      // Forest tiles are already clustered by the world generator: keep every forest tile a dense stand
      if (t.terrain === 'forest') count = core ? 5 + Math.floor(r0 * 3) : edge ? 4 + Math.floor(r0 * 2) : 3 + Math.floor(r0 * 2);
      else if (t.terrain === 'mountain') {
        count = core ? 3 + Math.floor(r0 * 3) : edge ? (r0 < 0.6 ? 2 : 1) : r0 < 0.3 ? 1 : 0;
        pineBias = 0.85;
        // [review-fix] treeline: the high mountain (elevation 3+) is rock and snow, not forest. Elevation 3 keeps a
        // thin scatter of conifers (~40% of tiles, at most 2 trees), elevation 4 peaks almost none.
        if (t.elevation >= 3) {
          const keep = t.elevation >= 4 ? 0.07 : 0.4;
          count = hash01(tx, ty, 6) < keep ? Math.min(count, t.elevation >= 4 ? 1 : 2) : 0;
        }
      }
      else if (t.terrain === 'hill') { count = core ? 3 + Math.floor(r0 * 3) : edge ? (r0 < 0.5 ? 1 : 0) : r0 < 0.1 ? 1 : 0; pineBias = 0.5; }
      else if (t.terrain === 'grass' || t.terrain === 'fertile') {
        count = core ? (r0 < 0.45 ? 1 + Math.floor(hash01(tx, ty, 4) * 3) : 0) : r0 < 0.03 ? 1 : 0;
      }
      // Tropical coasts & arid oases sprout palm groves on low sandy/fertile/coastal tiles
      let coastalOrOasisPalm = false;
      if (vPal.palmChance > 0 && t.elevation === 1) {
        const nearWater =
          isWaterTile(tiles[ty - 1]?.[tx]) ||
          isWaterTile(tiles[ty + 1]?.[tx]) ||
          isWaterTile(tiles[ty]?.[tx - 1]) ||
          isWaterTile(tiles[ty]?.[tx + 1]);
        if (t.terrain === 'sand' && nearWater && hash01(tx, ty, 191) < vPal.palmChance * 0.55) {
          count = Math.max(count, 1 + Math.floor(hash01(tx, ty, 192) * 2));
          coastalOrOasisPalm = true;
        } else if ((t.terrain === 'fertile' || (t.terrain === 'grass' && nearWater)) && hash01(tx, ty, 193) < vPal.palmChance * 0.65) {
          coastalOrOasisPalm = true;
          if (count === 0) count = 1;
        }
      }
      if (t.terrain === 'forest' && t.elevation >= 3) pineBias = 0.7;
      if (vPal.coniferBias !== 0) {
        pineBias = Math.min(0.95, Math.max(0.03, pineBias + vPal.coniferBias));
      }
      // Forest stands: species lean and clearings per area (see `forestStand`)
      const st = forestStand(tx, ty);
      if (t.terrain === 'forest' || t.terrain === 'hill') {
        pineBias = Math.min(0.95, Math.max(0.03, pineBias + st.conifer * 0.7 - st.broad * 0.3));
      }
      if (t.terrain === 'forest' && !core && st.clearing > 0) {
        // Meadow openings: thin the stand toward 0-1 trees as the clearing field rises
        const keep = 1 - st.clearing;
        count = Math.round(count * keep * keep);
        if (count === 0 && st.clearing < 1 && r0 < 0.3) count = 1;
      }
      // Cliff-top tiles: a couple of conifers hugging the edge
      let cliffTop = false;
      if (t.terrain !== 'forest' || count < 2) {
        const nb = [tiles[ty - 1]?.[tx], tiles[ty + 1]?.[tx], tiles[ty]?.[tx - 1], tiles[ty]?.[tx + 1]];
        for (const n of nb) if (n && !isWaterTile(n) && t.elevation - n.elevation >= 1) cliffTop = true;
        // Only near groves (rarely elsewhere): a conifer on every lip traces the contours as man-made bands
        const lipP = core || edge ? 0.7 : 0.1;
        if (cliffTop && count < 2 && t.terrain !== 'sand' && !(t.terrain === 'mountain' && t.elevation >= 3) && hash01(tx, ty, 5) < lipP) { count = core || edge ? 2 : 1; pineBias = 0.95; } // [review-fix] no lip conifers above the treeline
      }
      if (natural) {
        for (const p of planStandTile(ctx, standEnv, tx, ty, { count, pineBias, core, palm: coastalOrOasisPalm })) {
          emitPlant(gNear, gFar, gg, p, nearSway);
        }
        continue;
      }
      // Hue patches: yellow-green meadows, deeper greens in grove cores
      const hueN = fbm2(tx * 0.13 + 31, ty * 0.13 - 7, 91);
      // Far LOD of dense stands: every third tree is dropped and the survivors grow a little, so the canopy
      // still reads as closed at ~5 px per tree (see `__perfAB.farThin`).
      const thin = gFar !== null && count >= 4 && perfOn('farThin');
      const farGrow = thin ? FAR_THIN_GROW : 1;
      const calmFar = gFar !== null && perfOn('wideCalm');
      for (let i = 0; i < count; i++) {
        const px = tx + 0.12 + hash01(tx, ty, 10 + i) * 0.76;
        const pz = ty + 0.12 + hash01(tx, ty, 20 + i) * 0.76;
        if (px >= MAP_SIZE || pz >= MAP_SIZE) continue;
        if (onStream(px, pz)) continue;
        const py = surfH(px, pz);
        // Keep trees off terrace risers / cliff faces
        const hx = surfH(Math.min(MAP_SIZE - 0.001, px + 0.07), pz);
        const hz = surfH(px, Math.min(MAP_SIZE - 0.001, pz + 0.07));
        const hx2 = surfH(Math.max(0, px - 0.07), pz);
        const hz2 = surfH(px, Math.max(0, pz - 0.07));
        if (Math.max(Math.abs(hx - hx2), Math.abs(hz - hz2)) > 0.07) continue;
        const tall = hash01(tx, ty, 50 + i) < 0.1 ? 1.25 : 1;
        const s = (0.9 + hash01(tx, ty, 30 + i) * 0.45) * tall;
        const farKeep = !thin || i % 3 !== 2; // survives far-LOD thinning
        if (coastalOrOasisPalm && (t.terrain === 'sand' || hash01(tx, ty, 195 + i) < vPal.palmChance)) {
          const pCol = vPal.palmFrond[(tx + ty + i) % vPal.palmFrond.length];
          const lean = hash01(tx, ty, 196 + i) * Math.PI * 2;
          emitPalmTree(gNear, px, py, pz, s * 1.05, pCol, lean, nearSway);
          if (gFar && farKeep) emitFarPalm(gFar, px, py, pz, s * 1.05 * farGrow, pCol);
          const br = 0.11 * s;
          if (count < 3 || (i & 1) === 0) emitTreeBlob(gg, px, py + 0.012, pz, br, farKeep, br * farGrow, hash01(tx, ty, 85 + i));
        } else if (hash01(tx, ty, 40 + i) < pineBias) {
          let pc = hash01(tx, ty, 55 + i) < 0.2 + st.conifer * 0.3 ? vPal.pineDark : vPal.pine[(tx + ty * 2 + i) % vPal.pine.length];
          if (st.conifer > 0) pc = mix(pc, vPal.pineStand, st.conifer * 0.6);
          let pcFar = pc;
          if (gFar && calmFar) pcFar = farTreeColour(pc, mix(vPal.pine[1 % vPal.pine.length], vPal.pineStand, st.conifer * 0.6));
          if (snowyWinter) { pc = mix(pc, WINTER_PINE_FROST, 0.32); pcFar = mix(pcFar, WINTER_PINE_FROST, 0.32); }
          emitConifer(gNear, px, py, pz, s * 1.1, pc, nearSway);
          if (gFar && farKeep) emitFarConifer(gFar, px, py, pz, s * 1.1 * farGrow, pcFar);
          const br = 0.13 * s * (count >= 3 ? 1.25 : 1);
          if (count < 3 || (i & 1) === 0) emitTreeBlob(gg, px, py + 0.012, pz, br, farKeep, br * farGrow, hash01(tx, ty, 85 + i));
        } else {
          const pick = Math.floor(hash01(tx, ty, 45 + i) * vPal.leaf.length);
          let col = vPal.leaf[pick];
          if (core) col = mix(col, vPal.leaf[3], 0.25);
          else col = mix(col, vPal.leaf[4], hueN * 0.35);
          // Stand tint: most of the colour comes from the area (survives the distance haze at wide zoom), damping the
          // per-tree speckle; 0.5 was measured too subtle in the wide bookmark.
          let area = mix(vPal.standDeep, vPal.standYoung, st.tint);
          if (season === 'Spring' && vPal.blossomWeight >= 0.4 && hash01(tx, ty, 65 + i) < 0.38) {
            col = SAKURA[(tx + ty * 3 + i) % SAKURA.length];
          } else if (season === 'Autumn' && vPal.autumnLeafWeight >= 0.35) {
            area = mix(AUTUMN_DEEP, AUTUMN_GOLD, st.tint);
            col = mix(AUTUMN_LEAF[pick % AUTUMN_LEAF.length], area, 0.58);
          } else if (season === 'Winter') {
            area = snowyWinter ? mix(WINTER_LEAF, WINTER_FROST, 0.5 + st.tint * 0.25) : mix(WINTER_LEAF, vPal.standDeep, 0.25);
            col = area;
          } else {
            col = mix(col, area, 0.65);
          }
          emitBroadleafTree(gNear, px, py, pz, s, col, count >= 3 && (i & 1) === 1, nearSway);
          if (gFar && farKeep) emitFarBroadleaf(gFar, px, py, pz, s * farGrow, calmFar ? farTreeColour(col, area) : col);
          const br = 0.15 * s * (count >= 3 ? 1.25 : 1);
          if (count < 3 || (i & 1) === 0) emitTreeBlob(gg, px, py + 0.012, pz, br, farKeep, br * farGrow, hash01(tx, ty, 85 + i));
        }
      }
    }
  }
  // Grass tufts: near LOD only. They share the tree LOD gate (`gFar` exists only on renderer chunks), so the far
  // batch never changes and builds without the near/far tree pair (tests, tools) are untouched.
  if (gFar !== null && perfOn('grassTufts')) {
    for (const p of planGrassTufts(ctx, { surfH, onStream, lavaChunk })) emitGrassTuft(gNear, p, 0.55);
  }
}
