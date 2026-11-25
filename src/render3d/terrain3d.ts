/**
 * Terrain chunk builder: faceted low-poly heightfield, terraced limestone cliffs,
 * dressed seawalls and diorama edge skirts. Water tiles are skipped (water3d draws them).
 */
import { MAP_SIZE, Season, Tile } from '../types.ts';
import type { ChunkBuildContext } from './chunkTypes.ts';
import { ELEV_UNIT, WATER_Y, hash01, isWaterTile, tileBaseY, tileCornerHeights } from './coords3d.ts';
import { GeoBatch, RGB, mix, rgb, shade, V3 } from './geoKit.ts';
import { fbm2, isNaturalTile, naturalTileSurface, shoreSdfAt, tileShoreSdf, valueNoise2 } from './terrainField.ts';
import { computeRoadTileTopology, getBridgeSpanInfo, getRoadDeckHeightAt } from './roads/splines.ts';
import { emitTerraceGrid } from './perf/terrainLod.ts';
import { farStrataGroup, farTerrainMergeOn, mergePlainTiles, quadFoldOk } from './perf/farTerrainMerge.ts';

// Grass family shifted toward olive (AD round 3, item 10: lit grass ~#7a9a48 instead of ~#85b04e)
const C = {
  grassA: rgb('#66983a'),
  grassB: rgb('#538731'),
  grassC: rgb('#7baa46'),
  fertile: rgb('#72a342'),
  forestFloor: rgb('#46792b'),
  hill: rgb('#619138'),
  dryGrass: rgb('#9fb35a'),
  sand: rgb('#f1dc9c'),
  sandWet: rgb('#c9ad72'),
  lava: rgb('#d9480f'),
  scorched: rgb('#4b4038'),
  rock: rgb('#cfc2a6'),
  rockDark: rgb('#b6a684'),
  rockLight: rgb('#ddd2bb'),
  limeA: rgb('#e6dcc4'),
  limeB: rgb('#b9a888'),
  limeLedge: rgb('#8f7f62'),
  ledgeShadow: rgb('#7e705a'),
  cliffLip: rgb('#84b249'),
  rockC: rgb('#76736c'),
  earth: rgb('#755c38'),
  earthDark: rgb('#55402b'),
  paving: rgb('#bdb7a8'),
  pavingDark: rgb('#a6a092'),
  seawall: rgb('#c4b393'),
  seawallTop: rgb('#e6dcc4'),
  waterline: rgb('#8a8670'),
  bank: rgb('#bfa576'),
  riprapA: rgb('#a89f8c'),
  riprapB: rgb('#bdb4a0'),
  snow: rgb('#eef3f7'),
  autumn: rgb('#b8a548'),
  springTint: rgb('#86cc5a'),
  plaza: rgb('#d8d2c3'),
  farm: rgb('#c8b26a'),
};

const URBAN_GROUND = new Set<string>([
  'house', 'townhouse', 'villa', 'apartment', 'market', 'tavern', 'bank', 'emporium', 'office_tower',
  'town_hall', 'mayors_manor', 'grand_central', 'stock_exchange', 'hospital', 'school', 'university',
  'academy', 'fire_station', 'police_station', 'metro_station', 'train_station', 'transit_depot',
  'parking_garage', 'opera_house', 'stadium', 'pedestrian_street', 'shrine', 'workshop', 'warehouse',
  'factory', 'forge', 'power_plant', 'recycling_center', 'freight_depot', 'cargo_seaport', 'ferry_terminal',
  'quay', 'dock', 'substation', 'toll_booth', 'granary', 'barracks', 'amphitheater', 'mage_tower',
  'transit_portal', 'airdock', 'spaceport', 'botanical_dome',
]);

function seasonGrass(base: RGB, season: Season, h: number): RGB {
  if (season === 'Winter') return mix(base, C.snow, 0.82);
  if (season === 'Autumn') return mix(base, C.autumn, 0.45 + h * 0.1);
  if (season === 'Spring') return mix(base, C.springTint, 0.25);
  return base;
}

function groundColor(t: Tile, season: Season, steep: number, avgH: number): RGB {
  const v = hash01(t.x, t.y, 7);
  if (t.terrain === 'lava') return C.lava;
  if (t.terrain === 'scorched') return C.scorched;
  if (t.structure !== 'none' && URBAN_GROUND.has(t.structure)) return mix(C.paving, C.pavingDark, v * 0.5);
  if (t.structure === 'farm') return seasonGrass(mix(C.farm, C.grassA, (t.x + t.y) % 2 === 0 ? 0.15 : 0.45), season, 0);
  if (t.structure === 'park') return seasonGrass(mix(C.grassC, C.grassA, v * 0.4), season, 0);
  if (steep >= 1.35) {
    const band = Math.floor(avgH / (ELEV_UNIT * 0.5)) % 3;
    const rock = band === 0 ? C.rock : band === 1 ? C.rockLight : C.rockDark;
    return season === 'Winter' && steep < 2 ? mix(rock, C.snow, 0.4) : shade(rock, 0.94 + v * 0.1);
  }
  if (t.terrain === 'sand') return mix(C.sand, C.sandWet, v * 0.35);
  let base: RGB;
  if (t.terrain === 'forest') base = mix(C.forestFloor, C.grassB, v * 0.5);
  else if (t.terrain === 'fertile') base = mix(C.fertile, C.grassA, v * 0.5);
  else if (t.terrain === 'hill' || t.terrain === 'mountain') base = mix(C.hill, C.grassB, v * 0.6);
  else base = v < 0.33 ? C.grassA : v < 0.66 ? mix(C.grassA, C.grassB, 0.5) : mix(C.grassA, C.grassC, 0.6);
  if (steep >= 0.8) base = mix(base, C.rock, (steep - 0.8) * 0.9);
  // Subtle altitude brightening for terraced highlands
  base = shade(base, 1 + Math.min(0.04, avgH * 0.03));
  return seasonGrass(base, season, avgH);
}

/** Ground that should read as continuous grass/beach (natural land, roads, rails, empty zones). */
function isGrassyGround(t: Tile): boolean {
  if (t.terrain === 'lava' || (t.terrain === 'scorched' && t.onFire > 0)) return false;
  if (t.structure === 'farm' || t.structure === 'park') return false;
  return !(t.structure !== 'none' && URBAN_GROUND.has(t.structure));
}

/** Height of one limestone stratum (world units). Risers and cliff walls share the same global bands. */
const STRATA_H = ELEV_UNIT * 0.25;
const STRATA: RGB[] = [rgb('#e6d8b8'), rgb('#cbb38a'), rgb('#ddcca8'), rgb('#a8916c')];

/** Colour of stratum k (global band index), with a faint per-band value drift so the layers don't tile. */
function strataColor(k: number): RGB {
  const base = STRATA[((k % 4) + 4) % 4];
  return shade(base, 0.97 + hash01(k, 7, 41) * 0.06);
}

/** Stratified limestone colour at world height y (salt adds a small per-facet value jitter for walls). */
function limestoneAt(y: number, salt: number): RGB {
  return shade(strataColor(Math.floor(y / STRATA_H)), 0.98 + salt * 0.04);
}

/** Pushes one triangle with a shared normal and per-vertex colours. */
function pushTri(g: GeoBatch, a: V3, b: V3, c: V3, n: V3, ca: RGB, cb: RGB, cc: RGB): void {
  if (g.sink) g = g.sink; // LOD scopes (perf/terrainLod.ts)
  // Strata clipping can produce collinear/duplicate points; never emit zero-area slivers
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) <= 1e-7) return;
  g.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  const cols = [ca, cb, cc];
  for (let i = 0; i < 3; i++) {
    g.nor.push(n[0], n[1], n[2]);
    const cl = cols[i];
    g.col.push(Math.min(1, cl[0]), Math.min(1, cl[1]), Math.min(1, cl[2]));
    g.emis.push(0);
  }
}

/** Clips a convex polygon to y in [y0, y1]. */
function clipPolyY(poly: V3[], y0: number, y1: number): V3[] {
  const clip = (pts: V3[], keep: (p: V3) => boolean, yC: number): V3[] => {
    const out: V3[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      const pin = keep(p), qin = keep(q);
      if (pin) out.push(p);
      if (pin !== qin) {
        const u = (yC - p[1]) / (q[1] - p[1]);
        out.push([p[0] + (q[0] - p[0]) * u, yC, p[2] + (q[2] - p[2]) * u]);
      }
    }
    return out;
  };
  let r = clip(poly, (p) => p[1] >= y0, y0);
  if (r.length >= 3) r = clip(r, (p) => p[1] <= y1, y1);
  return r;
}

function faceNormal(a: V3, b: V3, c: V3): V3 | null {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz);
  return len < 1e-12 ? null : [nx / len, ny / len, nz / len];
}

/**
 * Ground triangle with per-vertex colours. Steep facets (terrace risers / cliff slopes / beach bluffs)
 * become horizontal limestone strata: the triangle is sliced at the global stratum heights so every
 * layer is a crisp horizontal band, and both triangles of a riser quad share one normal (`quadN`) so the
 * face shades evenly instead of as an alternating sawtooth.
 * `terraced` = the tile uses the terraced natural surface; linear slopes (roads, zones, tunnel mouths)
 * keep their grass and only darken a touch with slope instead of blending toward pale rock.
 */
function triGround(
  g: GeoBatch, a: V3, b: V3, c: V3, ca: RGB, cb: RGB, cc: RGB, jit: number,
  sandy: boolean, terraced: boolean, quadN: V3 | null, farGroup = 1
): void {
  const fn = faceNormal(a, b, c);
  if (!fn) return;
  const n = quadN ?? fn;
  const ny = n[1];
  if (ny < 0.84 && (terraced || sandy || ny < 0.6)) {
    if (farGroup > 1) {
      farStrata(g, [a, b, c], n, farGroup); // far LOD only (perf/farTerrainMerge.ts)
      return;
    }
    const minY = Math.min(a[1], b[1], c[1]), maxY = Math.max(a[1], b[1], c[1]);
    const k0 = Math.floor(minY / STRATA_H), k1 = Math.floor(maxY / STRATA_H);
    // Fake AO at the riser toe: the lowest stratum of each riser is a little darker
    for (let k = k0; k <= k1; k++) {
      const poly = k0 === k1 ? [a, b, c] : clipPolyY([a, b, c], k * STRATA_H, (k + 1) * STRATA_H);
      if (poly.length < 3) continue;
      const col = shade(strataColor(k), k === k0 && k1 > k0 ? 0.9 : 1);
      for (let i = 1; i < poly.length - 1; i++) pushTri(g, poly[0], poly[i], poly[i + 1], n, col, col, col);
    }
    return;
  }
  if (ny < 0.93 && !sandy) {
    // Riser shoulders / linear slopes: keep the grass hue and only deepen it a touch so the slope reads.
    // (Blending toward pale limestone here produced the washed-out triangles at terrace corners.)
    const f = 1 - ((0.93 - ny) / 0.09) * (terraced ? 0.08 : 0.1);
    ca = shade(ca, f); cb = shade(cb, f); cc = shade(cc, f);
  }
  const j = (cl: RGB): RGB => [cl[0] * jit, cl[1] * jit, cl[2] * jit];
  pushTri(g, a, b, c, n === fn ? fn : (ny >= 0.93 ? fn : n), j(ca), j(cb), j(cc));
}

/**
 * Far-LOD riser strata (perf/farTerrainMerge.ts). Slices a steep convex polygon like `triGround` does, but at
 * `G` strata per band (FAR_STRATA_GROUP; 1 = the exact strata): at far zoom one stratum is under ~2 px tall, so
 * the far mesh can draw fewer, taller bands, each coloured with the mean of the strata it replaces (toe darkening
 * included), so the riser keeps its average tone and still reads as layered rock.
 */
function farStrata(g: GeoBatch, poly: V3[], n: V3, G: number): void {
  let minY = Infinity, maxY = -Infinity;
  for (const p of poly) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
  const k0 = Math.floor(minY / STRATA_H), k1 = Math.floor(maxY / STRATA_H);
  const m0 = Math.floor(k0 / G), m1 = Math.floor(k1 / G);
  for (let m = m0; m <= m1; m++) {
    const piece = m0 === m1 ? poly : clipPolyY(poly, m * G * STRATA_H, (m + 1) * G * STRATA_H);
    if (piece.length < 3) continue;
    const col: RGB = [0, 0, 0];
    const ka = Math.max(k0, m * G), kb = Math.min(k1, m * G + G - 1);
    for (let k = ka; k <= kb; k++) {
      const c = shade(strataColor(k), k === k0 && k1 > k0 ? 0.9 : 1);
      col[0] += c[0] / (kb - ka + 1); col[1] += c[1] / (kb - ka + 1); col[2] += c[2] / (kb - ka + 1);
    }
    for (let i = 1; i < piece.length - 1; i++) pushTri(g, piece[0], piece[i], piece[i + 1], n, col, col, col);
  }
}

/** True when shared normal `n` makes a ground facet a strata (rock) face in `triGround`. */
function isStrataFace(n: V3, sandy: boolean, terraced: boolean): boolean {
  return n[1] < 0.84 && (terraced || sandy || n[1] < 0.6);
}

/**
 * Far-LOD riser quad (a, b, c, d in winding order): when it is a strata face folded by at most FAR_STRATA_FOLD,
 * slices it as one polygon (about half the triangles of slicing its two halves). Returns false otherwise.
 */
function farStrataQuad(g: GeoBatch, a: V3, b: V3, c: V3, d: V3, n: V3, sandy: boolean, terraced: boolean, G: number): boolean {
  if (!isStrataFace(n, sandy, terraced)) return false;
  const quad = [a, b, c, d];
  if (!quadFoldOk(quad)) return false;
  farStrata(g, quad, n, G);
  return true;
}

/** Vertical wall between two ground edges (higher side a0/a1, lower side b0/b1). */
function emitWall(
  g: GeoBatch,
  p0: [number, number],
  p1: [number, number],
  hiA: number,
  hiB: number,
  loA: number,
  loB: number,
  facing: [number, number],
  kind: 'cliff' | 'seawall' | 'pad' | 'edge' | 'bank',
  tx: number,
  ty: number,
  lip: RGB | null = null
): void {
  // Ensure wall faces `facing` (outward toward the low side)
  const dx = p1[0] - p0[0];
  const dz = p1[1] - p0[1];
  // Normal of quad (p0lo, p1lo, p1hi, p0hi) with our tri winding = (-dz, 0, dx)
  let a = p0, b = p1, ha = hiA, hb = hiB, la = loA, lb = loB;
  if (-dz * facing[0] + dx * facing[1] < 0) {
    a = p1; b = p0; ha = hiB; hb = hiA; la = loB; lb = loA;
  }
  if (ha < la - 1e-4 && hb < lb - 1e-4) return;
  if (ha < la) ha = la;
  if (hb < lb) hb = lb;
  const da = ha - la;
  const db = hb - lb;
  const total = Math.max(da, db);
  if (total <= 0.004) return;
  const emitSegment = (
    target: GeoBatch,
    ax: number,
    az: number,
    bx: number,
    bz: number,
    y0a: number,
    y1a: number,
    y0b: number,
    y1b: number,
    col: RGB
  ): void => {
    const hA = y1a - y0a;
    const hB = y1b - y0b;
    if (hA <= 1e-5 && hB <= 1e-5) return;
    const A0: V3 = [ax, y0a, az];
    const B0: V3 = [bx, y0b, bz];
    const B1: V3 = [bx, y1b, bz];
    const A1: V3 = [ax, y1a, az];
    if (hA <= 1e-5) target.tri(A0, B0, B1, col);
    else if (hB <= 1e-5) target.tri(A0, B0, A1, col);
    else target.quad(A0, B0, B1, A1, col);
  };
  if (kind === 'cliff' || kind === 'edge') {
    // Stratified limestone (cliff) / earth (diorama skirt) bands with chiselled ledges
    const bandH = ELEV_UNIT * (kind === 'cliff' ? 0.22 : 0.42);
    const nb = Math.max(1, Math.ceil(total / bandH));
    const lipH = lip && kind === 'cliff' && total > 0.08 ? 0.06 : 0;
    const ledgeH = lipH > 0 ? 0.05 : 0;
    for (let i = 0; i < nb; i++) {
      const f0 = i / nb, f1 = (i + 1) / nb;
      let y0a = la + da * f0, y1a = la + da * f1;
      let y0b = lb + db * f0, y1b = lb + db * f1;
      if (lipH > 0 && i === nb - 1) {
        y1a = Math.max(y0a, ha - lipH - ledgeH);
        y1b = Math.max(y0b, hb - lipH - ledgeH);
      }
      let col: RGB;
      if (kind === 'edge') {
        col = i === nb - 1 ? C.earth : mix(C.earthDark, C.rockDark, (i % 2) * 0.35);
      } else {
        const r = hash01(tx * 3 + i, ty * 5 + i, 11);
        const midY = (y0a + y1a + y0b + y1b) * 0.25;
        col = limestoneAt(midY, r);
        if (i === 0 && total > ELEV_UNIT * 0.8) col = shade(col, 0.78); // shaded toe (fake AO)
        else if (i === 1 && total > ELEV_UNIT * 1.2) col = shade(col, 0.9);
      }
      // Craggy horizontal offset per band for a chiselled look
      const jut = kind === 'cliff' ? (hash01(tx + i, ty - i, 3) - 0.5) * 0.035 : 0;
      const ox = facing[0] * jut, oz = facing[1] * jut;
      emitSegment(g, a[0] + ox, a[1] + oz, b[0] + ox, b[1] + oz, y0a, y1a, y0b, y1b, col);
    }
    if (lipH > 0 && lip) {
      // Grass overhang on the cliff crest
      const o = 0.02;
      // dark ledge shadow under the grass lip, then the bright lip itself
      emitSegment(g, a[0] + facing[0] * 0.004, a[1] + facing[1] * 0.004, b[0] + facing[0] * 0.004, b[1] + facing[1] * 0.004,
        Math.max(la, ha - lipH - ledgeH), Math.max(la, ha - lipH), Math.max(lb, hb - lipH - ledgeH), Math.max(lb, hb - lipH), C.ledgeShadow);
      emitSegment(g, a[0] + facing[0] * o, a[1] + facing[1] * o, b[0] + facing[0] * o, b[1] + facing[1] * o,
        Math.max(la, ha - lipH), ha, Math.max(lb, hb - lipH), hb, mix(lip, C.cliffLip, 0.6));
    }
  } else {
    const col = kind === 'seawall' ? C.seawall : kind === 'bank' ? C.sandWet : C.pavingDark;
    emitSegment(g, a[0], a[1], b[0], b[1], la, ha, lb, hb, col);
    if (kind === 'seawall') {
      // Masonry coping line
      const cop = 0.025;
      const c0a = Math.max(la, ha - cop);
      const c0b = Math.max(lb, hb - cop);
      emitSegment(
        g,
        a[0] + facing[0] * 0.012,
        a[1] + facing[1] * 0.012,
        b[0] + facing[0] * 0.012,
        b[1] + facing[1] * 0.012,
        c0a,
        ha,
        c0b,
        hb,
        C.seawallTop
      );
      // Dark wet contact strip at the waterline
      const wlA = Math.min(ha, WATER_Y + 0.04);
      const wlB = Math.min(hb, WATER_Y + 0.04);
      if (wlA > la && wlB > lb) {
        emitSegment(g, a[0] + facing[0] * 0.004, a[1] + facing[1] * 0.004, b[0] + facing[0] * 0.004, b[1] + facing[1] * 0.004,
          la, wlA, lb, wlB, C.waterline);
      }
    }
  }
}

export function buildTerrainChunk(ctx: ChunkBuildContext): void {
  const { tiles, mesh, x0, y0, x1, y1, season } = ctx;
  const g = ctx.batches.ground;
  const walls = ctx.batches.solid;
  const N = MAP_SIZE;
  const EDGE_BOTTOM = -1.1;
  // Far-only terrain merging (perf/farTerrainMerge.ts): only on batches with LOD children
  const farMerge = !!g.lodNear && !!g.lodFar && farTerrainMergeOn();
  const farGroup = farMerge ? farStrataGroup() : 1;
  // Flat plain tiles collected for the far merge (local tile index (ty - y0) * CW + (tx - x0))
  const CW = x1 - x0, CH = y1 - y0;
  const plainOk = new Uint8Array(farMerge ? CW * CH : 0);
  const plainH = new Float64Array(farMerge ? CW * CH : 0);
  const plainDiag = new Uint8Array(farMerge ? CW * CH : 0);

  // Riprap: low rock clusters armouring seawalls along the waterline
  const emitRiprap = (p0: [number, number], p1: [number, number], facing: [number, number], hx: number, hy: number): void => {
    if (hash01(hx, hy, 61) > 0.4) return;
    const n = 4 + Math.floor(hash01(hx, hy, 62) * 2);
    const rocks = [C.riprapA, C.riprapB, C.rockC];
    for (let i = 0; i < n; i++) {
      const u = (i + 0.15 + hash01(hx, hy, 63 + i) * 0.7) / n;
      const off = 0.02 + hash01(hx, hy, 70 + i) * 0.07;
      const cx = p0[0] + (p1[0] - p0[0]) * u + facing[0] * off;
      const cz = p0[1] + (p1[1] - p0[1]) * u + facing[1] * off;
      const r = 0.06 + hash01(hx, hy, 80 + i) * 0.06;
      const col = rocks[Math.floor(hash01(hx, hy, 100 + i) * 3)];
      walls.dome(cx, WATER_Y - 0.03, cz, r, shade(col, 0.92 + hash01(hx, hy, 110 + i) * 0.16), 5, 1, 0.6 + hash01(hx, hy, 120 + i) * 0.3);
    }
  };

  // Per-vertex ground colour (smooth large-scale grass variation, coastal-only beaches, crease shading)
  const S = mesh.stride;
  const vcCache = new Map<number, RGB>();
  const vertexColor = (vx: number, vy: number): RGB => {
    const key = vy * S + vx;
    const hit = vcCache.get(key);
    if (hit) return hit;
    let cnt = 0, forest = 0, fertile = 0, hill = 0, beach = 0, dry = 0, scorched = 0;
    for (let dy = -1; dy <= 0; dy++) {
      for (let dx = -1; dx <= 0; dx++) {
        const nt = tiles[vy + dy]?.[vx + dx];
        if (!nt || isWaterTile(nt)) continue;
        cnt++;
        if (nt.terrain === 'forest') forest++;
        else if (nt.terrain === 'fertile') fertile++;
        else if (nt.terrain === 'hill' || nt.terrain === 'mountain') hill++;
        else if (nt.terrain === 'scorched' && nt.onFire <= 0) scorched++;
        else if (nt.terrain === 'sand') {
          if (tileShoreSdf(tiles, mesh, nt.x, nt.y) >= -1.7) beach++;
          else dry++;
        }
      }
    }
    const n = fbm2(vx * 0.06, vy * 0.06, 3);
    let c = n < 0.5 ? mix(C.grassB, C.grassA, n * 2) : mix(C.grassA, C.grassC, (n - 0.5) * 2);
    c = shade(c, 0.94 + 0.12 * fbm2(vx * 0.04 + 50, vy * 0.04 - 20, 9));
    if (cnt > 0) {
      if (forest) c = mix(c, C.forestFloor, 0.45 * (forest / cnt));
      if (hill) c = mix(c, C.hill, 0.2 * (hill / cnt));
      if (fertile) c = mix(c, C.fertile, 0.2 * (fertile / cnt));
      if (dry) c = mix(c, C.dryGrass, 0.3 * (dry / cnt));
      if (scorched) {
        c = mix(c, C.dryGrass, 0.35 * (scorched / cnt));
        c = mix(c, C.scorched, 0.20 * (scorched / cnt));
      }
    }
    // Concave creases slightly darker, convex ridges slightly lighter
    const hv = mesh.vertexH[key];
    const nb = (ox: number, oy: number): number => {
      const x = Math.max(0, Math.min(N, vx + ox)), y = Math.max(0, Math.min(N, vy + oy));
      return mesh.vertexH[y * S + x];
    };
    const lap = (nb(1, 0) + nb(-1, 0) + nb(0, 1) + nb(0, -1)) / 4 - hv;
    if (lap > 0.03) c = shade(c, 0.94);
    else if (lap < -0.03) c = shade(c, 1.04);
    c = shade(c, 1 + Math.min(0.04, hv * ELEV_UNIT * 0.03));
    c = seasonGrass(c, season, hv * ELEV_UNIT);
    if (beach > 0 && cnt > 0) {
      const sdf = shoreSdfAt(tiles, mesh, vx, vy);
      // narrow wet band hugging the waterline; beach tapers out by 2.5 tiles inland and fades off above elev 1.25
      const wet = Math.min(1, Math.max(0, (sdf + 0.75) / 0.7));
      const nz = valueNoise2(vx * 0.3, vy * 0.3, 5) - 0.5;
      const streak = valueNoise2(vx * 1.7 + 3, vy * 0.45, 8) - 0.5;
      const sandC = shade(mix(C.sand, C.sandWet, wet), 1 + nz * 0.08 + streak * 0.04);
      const taper = Math.min(1, Math.max(0, (sdf + 2.5) / 0.7));
      const lowBeach = Math.max(0, Math.min(1, (1.25 - hv) / 0.25));
      c = mix(c, sandC, Math.min(1, (beach / cnt) * 1.6) * taper * lowBeach);
    }
    vcCache.set(key, c);
    return c;
  };


  const isPrimaryDrawbridge = (tile: Tile | undefined): boolean => {
    if (!tile || tile.structure !== 'drawbridge') return false;
    const info = getBridgeSpanInfo(tiles, tile.x, tile.y);
    return !(info.latMax - info.latMin + 1 >= 2 && !info.isLatPrimary);
  };

  const isElevCanalOrDrawbridge = (tile: Tile | undefined): boolean =>
    Boolean(tile && tile.elevation > 0 && (tile.structure === 'canal' || isPrimaryDrawbridge(tile)));

  type WallBlock = { u0: number; u1: number; bot: number; top: number };

  const addTileMasonry = (
    blocks: WallBlock[],
    tile: Tile | undefined,
    eBit: 1 | 2 | 4 | 8,
    perp0Bit: 1 | 2 | 4 | 8,
    perp1Bit: 1 | 2 | 4 | 8
  ): void => {
    if (!tile) return;
    if (tile.structure === 'canal') {
      const bY = tileBaseY(tile);
      const topo = computeRoadTileTopology(tiles, tile.x, tile.y);
      const m = topo.canalMask;
      const mTop = bY + 0.055;
      const mBot = Math.min(WATER_Y - 0.15, bY - 0.15);
      if ((m & eBit) === 0) {
        blocks.push({ u0: 0, u1: 1, bot: mBot, top: mTop + 0.004 });
      } else {
        if ((m & perp0Bit) === 0) {
          blocks.push({ u0: 0, u1: 0.132, bot: mBot, top: mTop + 0.004 });
          blocks.push({ u0: 0.132, u1: 0.142, bot: mTop - 0.02, top: mTop + 0.004 });
        }
        if ((m & perp1Bit) === 0) {
          blocks.push({ u0: 0.868, u1: 1, bot: mBot, top: mTop + 0.004 });
          blocks.push({ u0: 0.858, u1: 0.868, bot: mTop - 0.02, top: mTop + 0.004 });
        }
      }
      return;
    }

    if (!isPrimaryDrawbridge(tile)) return;
    const bY = tileBaseY(tile);
    if (tile.elevation > 0) {
      const topo = computeRoadTileTopology(tiles, tile.x, tile.y);
      const m = topo.canalMask;
      const mTop = bY + 0.055;
      const mBot = bY - 0.15;
      if ((m & eBit) === 0) {
        blocks.push({ u0: 0, u1: 1, bot: mBot, top: mTop });
      } else {
        if ((m & perp0Bit) === 0) blocks.push({ u0: 0, u1: 0.122, bot: mBot, top: mTop });
        if ((m & perp1Bit) === 0) blocks.push({ u0: 0.878, u1: 1, bot: mBot, top: mTop });
      }
    }

    const info = getBridgeSpanInfo(tiles, tile.x, tile.y);
    const hasStart = info.indexInSpan === 0 || info.spanLen === 1;
    const hasEnd = info.indexInSpan === info.spanLen - 1 && info.spanLen > 1;
    const pierBot = tile.elevation > 0 ? bY - 0.12 : WATER_Y - 0.18;
    const pierTop = getRoadDeckHeightAt(mesh, tiles, tile.x + 0.5, tile.y + 0.5, 'bridge');
    const startBit: 1 | 2 | 4 | 8 = info.axis === 'EW' ? 8 : 1;
    const endBit: 1 | 2 | 4 | 8 = info.axis === 'EW' ? 2 : 4;
    if (eBit === startBit && hasStart) {
      blocks.push({ u0: 0, u1: 0.175, bot: pierBot, top: pierTop });
      blocks.push({ u0: 0.825, u1: 1, bot: pierBot, top: pierTop });
    } else if (eBit === endBit && hasEnd) {
      blocks.push({ u0: 0, u1: 0.175, bot: pierBot, top: pierTop });
      blocks.push({ u0: 0.825, u1: 1, bot: pierBot, top: pierTop });
    } else if (eBit !== startBit && eBit !== endBit) {
      if (hasStart) blocks.push({ u0: 0, u1: 0.185, bot: pierBot, top: pierTop });
      if (hasEnd) blocks.push({ u0: 0.815, u1: 1, bot: pierBot, top: pierTop });
    }

    // Closed road-deck soffit & curb end-caps on longitudinal span ends
    if (!tile.drawbridgeOpen && (eBit === startBit || eBit === endBit)) {
      const sx = eBit === 8 ? tile.x + 1e-4 : eBit === 2 ? tile.x + 1 - 1e-4 : tile.x + 0.5;
      const sz = eBit === 1 ? tile.y + 1e-4 : eBit === 4 ? tile.y + 1 - 1e-4 : tile.y + 0.5;
      const endY = getRoadDeckHeightAt(mesh, tiles, sx, sz, 'bridge');
      blocks.push({ u0: 0.098, u1: 0.902, bot: endY - 0.061, top: endY });
      blocks.push({ u0: 0.102, u1: 0.158, bot: endY - 0.005, top: endY + 0.055 });
      blocks.push({ u0: 0.842, u1: 0.898, bot: endY - 0.005, top: endY + 0.055 });
    }
  };

  const addNeighborOverhang = (
    blocks: WallBlock[],
    nt: Tile | undefined,
    atStart: boolean,
    edgeAxis: 'X_CONST' | 'Z_CONST',
    edgeCoord: number
  ): void => {
    if (!nt) return;
    if (nt.structure === 'canal') {
      const ntBit: 1 | 2 | 4 | 8 =
        edgeAxis === 'X_CONST' ? (nt.x === edgeCoord ? 8 : 2) : nt.y === edgeCoord ? 1 : 4;
      const topo = computeRoadTileTopology(tiles, nt.x, nt.y);
      if ((topo.canalMask & ntBit) === 0) {
        const mTop = tileBaseY(nt) + 0.055;
        if (atStart) blocks.push({ u0: 0, u1: 0.012, bot: mTop - 0.02, top: mTop + 0.004 });
        else blocks.push({ u0: 0.988, u1: 1, bot: mTop - 0.02, top: mTop + 0.004 });
      }
      return;
    }
    if (!isPrimaryDrawbridge(nt)) return;
    const info = getBridgeSpanInfo(tiles, nt.x, nt.y);
    const onAxisEnd =
      (edgeAxis === 'X_CONST' && info.axis === 'EW') ||
      (edgeAxis === 'Z_CONST' && info.axis === 'NS');
    if (!onAxisEnd) return;
    const isStartEdge = edgeAxis === 'X_CONST' ? nt.x === edgeCoord : nt.y === edgeCoord;
    const hasTower = isStartEdge
      ? info.indexInSpan === 0 || info.spanLen === 1
      : info.indexInSpan === info.spanLen - 1 && info.spanLen > 1;
    if (!hasTower) return;
    const bY = tileBaseY(nt);
    const pierBot = nt.elevation > 0 ? bY - 0.12 : WATER_Y - 0.18;
    const pierTop = getRoadDeckHeightAt(mesh, tiles, nt.x + 0.5, nt.y + 0.5, 'bridge');
    if (atStart) blocks.push({ u0: 0, u1: 0.015, bot: pierBot, top: pierTop });
    else blocks.push({ u0: 0.985, u1: 1, bot: pierBot, top: pierTop });
  };

  const emitClippedWall = (
    blocks: WallBlock[],
    p0: [number, number],
    p1: [number, number],
    hiA: number,
    hiB: number,
    loA: number,
    loB: number,
    facing: [number, number],
    kind: 'cliff' | 'seawall' | 'pad' | 'edge' | 'bank',
    hiX: number,
    hiY: number
  ): void => {
    if (blocks.length === 0) {
      emitWall(walls, p0, p1, hiA, hiB, loA, loB, facing, kind, hiX, hiY);
      return;
    }
    const cuts = [0, 1];
    const addCross = (a0: number, a1: number, b0: number, b1: number): void => {
      const d = (a1 - a0) - (b1 - b0);
      if (Math.abs(d) > 1e-6) {
        const u = (b0 - a0) / d;
        if (u > 0.001 && u < 0.999) cuts.push(u);
      }
    };
    addCross(hiA, hiB, loA, loB);
    for (const blk of blocks) {
      if (blk.u0 > 0.001 && blk.u0 < 0.999) cuts.push(blk.u0);
      if (blk.u1 > 0.001 && blk.u1 < 0.999) cuts.push(blk.u1);
      addCross(hiA, hiB, blk.bot - 0.002, blk.bot - 0.002);
      addCross(hiA, hiB, blk.top + 0.002, blk.top + 0.002);
      addCross(loA, loB, blk.bot - 0.002, blk.bot - 0.002);
      addCross(loA, loB, blk.top + 0.002, blk.top + 0.002);
    }
    cuts.sort((a, b) => a - b);

    for (let ci = 0; ci < cuts.length - 1; ci++) {
      const ua = cuts[ci];
      const ub = cuts[ci + 1];
      if (ub - ua < 0.002) continue;
      const um = (ua + ub) * 0.5;
      const active: Array<{ bot: number; top: number }> = [];
      for (const blk of blocks) {
        if (um >= blk.u0 && um <= blk.u1) {
          active.push({ bot: blk.bot, top: blk.top });
        }
      }
      const q0: [number, number] = [p0[0] + (p1[0] - p0[0]) * ua, p0[1] + (p1[1] - p0[1]) * ua];
      const q1: [number, number] = [p0[0] + (p1[0] - p0[0]) * ub, p0[1] + (p1[1] - p0[1]) * ub];
      const h0 = hiA + (hiB - hiA) * ua;
      const h1 = hiA + (hiB - hiA) * ub;
      const l0 = loA + (loB - loA) * ua;
      const l1 = loA + (loB - loA) * ub;

      if (active.length === 0) {
        if (h0 >= l0 - 1e-4 || h1 >= l1 - 1e-4) {
          emitWall(walls, q0, q1, Math.max(h0, l0), Math.max(h1, l1), l0, l1, facing, kind, hiX, hiY);
        }
        continue;
      }

      active.sort((a, b) => a.bot - b.bot);
      const merged: Array<{ bot: number; top: number }> = [active[0]];
      for (let ai = 1; ai < active.length; ai++) {
        const last = merged[merged.length - 1];
        if (active[ai].bot <= last.top + 0.004) {
          if (active[ai].top > last.top) last.top = active[ai].top;
        } else {
          merged.push({ bot: active[ai].bot, top: active[ai].top });
        }
      }

      let curLo0 = l0;
      let curLo1 = l1;
      for (const iv of merged) {
        const subHi0 = Math.min(h0, iv.bot - 0.002);
        const subHi1 = Math.min(h1, iv.bot - 0.002);
        if (subHi0 >= curLo0 - 1e-4 && subHi1 >= curLo1 - 1e-4 && Math.max(subHi0 - curLo0, subHi1 - curLo1) > 0.004) {
          emitWall(
            walls,
            q0,
            q1,
            Math.max(subHi0, curLo0),
            Math.max(subHi1, curLo1),
            curLo0,
            curLo1,
            facing,
            kind === 'seawall' ? 'pad' : kind,
            hiX,
            hiY
          );
        }
        curLo0 = Math.max(curLo0, iv.top + 0.002);
        curLo1 = Math.max(curLo1, iv.top + 0.002);
      }
      if (h0 >= curLo0 - 1e-4 && h1 >= curLo1 - 1e-4 && Math.max(h0 - curLo0, h1 - curLo1) > 0.004) {
        emitWall(walls, q0, q1, Math.max(h0, curLo0), Math.max(h1, curLo1), curLo0, curLo1, facing, kind, hiX, hiY);
      }
    }
  };

  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty][tx];
      const water = isWaterTile(t);
      const canal0 = t.structure === 'canal' && t.elevation === 0;
      const waterLike = water || canal0;
      const elevCanal = isElevCanalOrDrawbridge(t);
      const skipGround = waterLike || t.structure === 'canal' || elevCanal;
      const [h00, h10, h11, h01] = tileCornerHeights(mesh, tiles, tx, ty);
      const baseY = tileBaseY(t);

      if (!skipGround) {
        const maxH = Math.max(h00, h10, h11, h01);
        const minH = Math.min(h00, h10, h11, h01);
        const steep = (maxH - minH) / ELEV_UNIT;
        const grassy = isGrassyGround(t);
        if (grassy) {
          // Terraced (natural) or linear (roads/zones) surface. Beaches go through the natural surface too:
          // its shore-field cap gives flat strands + crisp bluffs (raw corner heights made sawtooth wedges).
          const surf = naturalTileSurface(mesh, tiles, tx, ty);
          const diag = surf.diag00_11;
          const sub = surf.sub;
          const sampleH = (i: number, j: number): number => surf.sample(i, j);
          const c00 = vertexColor(tx, ty), c10 = vertexColor(tx + 1, ty);
          const c11 = vertexColor(tx + 1, ty + 1), c01 = vertexColor(tx, ty + 1);
          const colAt = (fx: number, fz: number): RGB => {
            const w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w11 = fx * fz, w01 = (1 - fx) * fz;
            return [
              c00[0] * w00 + c10[0] * w10 + c11[0] * w11 + c01[0] * w01,
              c00[1] * w00 + c10[1] * w10 + c11[1] * w11 + c01[1] * w01,
              c00[2] * w00 + c10[2] * w10 + c11[2] * w11 + c01[2] * w01,
            ];
          };
          const P = (i: number, j: number): V3 => [tx + i / sub, sampleH(i, j), ty + j / sub];
          const terraced = surf.sub > 1 || isNaturalTile(mesh, t);
          const sandy = t.terrain === 'sand';
          const emit = (a: V3, b: V3, c: V3, salt: number, quadN: V3 | null, farGroup: number): void => {
            const jit = 1 + (hash01(tx * 8 + Math.round((a[0] + b[0] + c[0]) * 4), ty * 8 + Math.round((a[2] + b[2] + c[2]) * 4), 23 + salt) - 0.5) * 0.04;
            triGround(
              g, a, b, c,
              colAt(a[0] - tx, a[2] - ty), colAt(b[0] - tx, b[2] - ty), colAt(c[0] - tx, c[2] - ty),
              jit, sandy, terraced, quadN, farGroup
            );
          };
          const emitQuad = (t0: [V3, V3, V3], t1: [V3, V3, V3], poly: V3[] | null): void => {
            // One shared normal for steep quads (riser faces) so both halves shade identically
            const n0 = faceNormal(t0[0], t0[1], t0[2]), n1 = faceNormal(t1[0], t1[1], t1[2]);
            let qn: V3 | null = null;
            if (n0 && n1 && Math.min(n0[1], n1[1]) < 0.93) {
              const sx = n0[0] + n1[0], sy = n0[1] + n1[1], sz = n0[2] + n1[2];
              const l = Math.hypot(sx, sy, sz);
              if (l > 1e-6) qn = [sx / l, sy / l, sz / l];
            }
            // Far grid only (`poly` set): riser strata per whole quad and FAR_STRATA_GROUP strata per band
            // (perf/farTerrainMerge.ts)
            if (poly && qn && farStrataQuad(g, poly[0], poly[1], poly[2], poly[3], qn, sandy, terraced, farGroup)) return;
            const fg = poly ? farGroup : 1;
            emit(t0[0], t0[1], t0[2], 0, qn, fg);
            emit(t1[0], t1[1], t1[2], 1, qn, fg);
          };
          // Flat plain tile on a LOD chunk: the tile's quad goes near-only and the far LOD draws it as part of a
          // chunk-wide merged rectangle instead (perf/farTerrainMerge.ts, emitted after the tile loop).
          const plainY = sampleH(0, 0);
          const farPlain = farMerge && sub === 1 && sampleH(1, 0) === plainY && sampleH(0, 1) === plainY && sampleH(1, 1) === plainY;
          if (farPlain) {
            const li = (ty - y0) * CW + (tx - x0);
            plainOk[li] = 1;
            plainH[li] = plainY;
            plainDiag[li] = diag ? 1 : 0;
            g.sink = g.lodNear;
          }
          try {
            // Full grid (plus a merged far-LOD grid on renderer chunks: perf/terrainLod.ts)
            emitTerraceGrid(g, sub, diag, P, (q00, q10, q11, q01, dg) => {
              const poly = g.sink !== null && g.sink === g.lodFar && farMerge ? [q00, q01, q11, q10] : null;
              if (dg) emitQuad([q00, q01, q11], [q00, q11, q10], poly);
              else emitQuad([q00, q01, q10], [q10, q01, q11], poly);
            });
          } finally {
            if (farPlain) g.sink = null;
          }
        } else {
          const useDiag00_11 = Math.abs(h00 - h11) <= Math.abs(h10 - h01);
          const avg = (h00 + h10 + h11 + h01) / 4;
          const col = groundColor(t, season, steep, avg);
          const p00: V3 = [tx, h00, ty], p10: V3 = [tx + 1, h10, ty];
          const p11: V3 = [tx + 1, h11, ty + 1], p01: V3 = [tx, h01, ty + 1];
          // Split along the flatter diagonal for crisp facets
          const v = hash01(tx, ty, 21) * 0.03;
          const c1 = shade(col, 1.0 + v), c2 = shade(col, 0.985 + v);
          if (useDiag00_11) {
            g.tri(p00, p01, p11, c1);
            g.tri(p00, p11, p10, c2);
          } else {
            g.tri(p00, p01, p10, c1);
            g.tri(p10, p01, p11, c2);
          }
        }
      }

      // Walls toward +X / +Z neighbour
      const isPad = mesh.isPad[ty * N + tx] === 1 || elevCanal;
      const edgeX = (nx: number, ny: number, side: 'E' | 'S'): void => {
        const n = tiles[ny]?.[nx];
        if (!n) return;
        const nWater = isWaterTile(n);
        const nWaterLike = nWater || (n.structure === 'canal' && n.elevation === 0);
        const nElevCanal = isElevCanalOrDrawbridge(n);
        const [n00, n10, , n01] = tileCornerHeights(mesh, tiles, nx, ny);
        const nBaseY = tileBaseY(n);
        let aA: number, aB: number, bA: number, bB: number;
        let p0: [number, number], p1: [number, number];
        if (side === 'E') {
          aA = waterLike ? WATER_Y : elevCanal ? baseY : h10;
          aB = waterLike ? WATER_Y : elevCanal ? baseY : h11;
          bA = nWaterLike ? WATER_Y : nElevCanal ? nBaseY : n00;
          bB = nWaterLike ? WATER_Y : nElevCanal ? nBaseY : n01;
          p0 = [tx + 1, ty]; p1 = [tx + 1, ty + 1];
        } else {
          aA = waterLike ? WATER_Y : elevCanal ? baseY : h01;
          aB = waterLike ? WATER_Y : elevCanal ? baseY : h11;
          bA = nWaterLike ? WATER_Y : nElevCanal ? nBaseY : n00;
          bB = nWaterLike ? WATER_Y : nElevCanal ? nBaseY : n10;
          p0 = [tx, ty + 1]; p1 = [tx + 1, ty + 1];
        }
        if (waterLike && nWaterLike) return;
        const d0 = aA - bA, d1 = aB - bB;
        if (Math.abs(d0) < 0.01 && Math.abs(d1) < 0.01) return;
        const meHigher = d0 + d1 > 0;
        const hiTile = meHigher ? t : n;
        const loWater = meHigher ? nWaterLike : waterLike;
        const hiPad = meHigher ? isPad : mesh.isPad[ny * N + nx] === 1 || nElevCanal;
        const hiA = meHigher ? aA : bA, hiB = meHigher ? aB : bB;
        let loA = meHigher ? bA : aA, loB = meHigher ? bB : aB;
        if (loWater) { loA = WATER_Y - 0.12; loB = WATER_Y - 0.12; }
        const facing: [number, number] =
          side === 'E' ? (meHigher ? [1, 0] : [-1, 0]) : meHigher ? [0, 1] : [0, -1];
        const drop = Math.max(hiA - loA, hiB - loB) / ELEV_UNIT;
        const sandSeawallWing = loWater && !hiPad && hiTile.terrain === 'sand' && Math.max(hiA, hiB) > ELEV_UNIT * 0.35;
        const kind: 'cliff' | 'seawall' | 'pad' | 'bank' =
          loWater && (hiPad || sandSeawallWing)
            ? 'seawall'
            : hiPad && drop < 1.6
              ? 'pad'
              : loWater && !hiPad && hiTile.terrain === 'sand'
                ? 'bank'
                : 'cliff';

        const isCanalOrDrawbridge = (tile: Tile | undefined): boolean =>
          Boolean(tile && (tile.structure === 'canal' || isPrimaryDrawbridge(tile)));

        // Clip against M1 canal/drawbridge bank walls, tower piers & deck end-caps to prevent coplanar z-fighting
        const edgeBitT: 1 | 2 | 4 | 8 = side === 'E' ? 2 : 4;
        const edgeBitN: 1 | 2 | 4 | 8 = side === 'E' ? 8 : 1;
        const perp0Bit: 1 | 2 | 4 | 8 = side === 'E' ? 1 : 8;
        const perp1Bit: 1 | 2 | 4 | 8 = side === 'E' ? 4 : 2;
        const p0dx = side === 'E' ? 0 : -1;
        const p0dy = side === 'E' ? -1 : 0;
        const p1dx = side === 'E' ? 0 : 1;
        const p1dy = side === 'E' ? 1 : 0;
        const edgeAxis = side === 'E' ? 'X_CONST' : 'Z_CONST';
        const edgeCoord = side === 'E' ? nx : ny;

        const hasMasonry =
          isCanalOrDrawbridge(t) ||
          isCanalOrDrawbridge(n) ||
          isCanalOrDrawbridge(tiles[ty + p0dy]?.[tx + p0dx]) ||
          isCanalOrDrawbridge(tiles[ny + p0dy]?.[nx + p0dx]) ||
          isCanalOrDrawbridge(tiles[ty + p1dy]?.[tx + p1dx]) ||
          isCanalOrDrawbridge(tiles[ny + p1dy]?.[nx + p1dx]);

        if (loWater && (kind === 'seawall' || (kind === 'cliff' && hiTile.terrain !== 'sand' && hash01(hiTile.x, hiTile.y, 64) < 0.5))) emitRiprap(p0, p1, facing, hiTile.x * 7 + side.length, hiTile.y);
        if (!hasMasonry) {
          const lip = kind === 'cliff' && !hiPad && isGrassyGround(hiTile) && hiTile.terrain !== 'sand' ? seasonGrass(C.fertile, season, 0) : null;
          emitWall(walls, p0, p1, hiA, hiB, loA, loB, facing, kind, hiTile.x, hiTile.y, lip);
          return;
        }

        const blocks: WallBlock[] = [];
        addTileMasonry(blocks, t, edgeBitT, perp0Bit, perp1Bit);
        addTileMasonry(blocks, n, edgeBitN, perp0Bit, perp1Bit);
        addNeighborOverhang(blocks, tiles[ty + p0dy]?.[tx + p0dx], true, edgeAxis, edgeCoord);
        addNeighborOverhang(blocks, tiles[ny + p0dy]?.[nx + p0dx], true, edgeAxis, edgeCoord);
        addNeighborOverhang(blocks, tiles[ty + p1dy]?.[tx + p1dx], false, edgeAxis, edgeCoord);
        addNeighborOverhang(blocks, tiles[ny + p1dy]?.[nx + p1dx], false, edgeAxis, edgeCoord);

        emitClippedWall(blocks, p0, p1, hiA, hiB, loA, loB, facing, kind, hiTile.x, hiTile.y);
      };
      if (tx + 1 < N) edgeX(tx + 1, ty, 'E');
      if (ty + 1 < N) edgeX(tx, ty + 1, 'S');

      // Diorama edge skirts at map borders (clipped against canal/drawbridge bank walls & piers)
      const b00 = waterLike ? WATER_Y : elevCanal ? baseY : h00;
      const b10 = waterLike ? WATER_Y : elevCanal ? baseY : h10;
      const b11 = waterLike ? WATER_Y : elevCanal ? baseY : h11;
      const b01 = waterLike ? WATER_Y : elevCanal ? baseY : h01;
      const emitBorder = (
        p0: [number, number],
        p1: [number, number],
        hiA: number,
        hiB: number,
        facing: [number, number],
        eBit: 1 | 2 | 4 | 8,
        perp0Bit: 1 | 2 | 4 | 8,
        perp1Bit: 1 | 2 | 4 | 8,
        p0dx: number,
        p0dy: number,
        p1dx: number,
        p1dy: number,
        edgeAxis: 'X_CONST' | 'Z_CONST',
        edgeCoord: number
      ): void => {
        const nt0 = tiles[ty + p0dy]?.[tx + p0dx];
        const nt1 = tiles[ty + p1dy]?.[tx + p1dx];
        const selfActive = t.structure === 'canal' || isPrimaryDrawbridge(t);
        const n0Active = Boolean(nt0 && (nt0.structure === 'canal' || isPrimaryDrawbridge(nt0)));
        const n1Active = Boolean(nt1 && (nt1.structure === 'canal' || isPrimaryDrawbridge(nt1)));
        if (!selfActive && !n0Active && !n1Active) {
          emitWall(walls, p0, p1, hiA, hiB, EDGE_BOTTOM, EDGE_BOTTOM, facing, 'edge', tx, ty);
          return;
        }
        const blocks: WallBlock[] = [];
        addTileMasonry(blocks, t, eBit, perp0Bit, perp1Bit);
        addNeighborOverhang(blocks, nt0, true, edgeAxis, edgeCoord);
        addNeighborOverhang(blocks, nt1, false, edgeAxis, edgeCoord);
        emitClippedWall(blocks, p0, p1, hiA, hiB, EDGE_BOTTOM, EDGE_BOTTOM, facing, 'edge', tx, ty);
      };
      if (tx === 0) emitBorder([0, ty], [0, ty + 1], b00, b01, [-1, 0], 8, 1, 4, 0, -1, 0, 1, 'X_CONST', 0);
      if (ty === 0) emitBorder([tx, 0], [tx + 1, 0], b00, b10, [0, -1], 1, 8, 2, -1, 0, 1, 0, 'Z_CONST', 0);
      if (tx === N - 1) emitBorder([N, ty], [N, ty + 1], b10, b11, [1, 0], 2, 1, 4, 0, -1, 0, 1, 'X_CONST', N);
      if (ty === N - 1) emitBorder([tx, N], [tx + 1, N], b01, b11, [0, 1], 4, 8, 2, -1, 0, 1, 0, 'Z_CONST', N);
    }
  }

  // Far LOD: flat plain tiles merged across the chunk into rectangles (perf/farTerrainMerge.ts). Flat tiles have
  // an exactly upward normal and no slope shading, so a rectangle only interpolates the per-vertex ground colour.
  if (farMerge && g.lodFar) {
    const up: V3 = [0, 1, 0];
    const rects = mergePlainTiles(
      CW, CH,
      (i, j) => plainOk[j * CW + i] === 1,
      (i, j) => plainH[j * CW + i],
      (vi, vj) => vertexColor(x0 + vi, y0 + vj),
      (i, j) => plainDiag[j * CW + i] === 1
    );
    for (const [i0, j0, i1, j1, dg] of rects) {
      const y = plainH[j0 * CW + i0];
      const X0 = x0 + i0, Z0 = y0 + j0, X1 = x0 + i1, Z1 = y0 + j1;
      const q00: V3 = [X0, y, Z0], q10: V3 = [X1, y, Z0], q11: V3 = [X1, y, Z1], q01: V3 = [X0, y, Z1];
      const c00 = vertexColor(X0, Z0), c10 = vertexColor(X1, Z0), c11 = vertexColor(X1, Z1), c01 = vertexColor(X0, Z1);
      if (dg === 1) {
        pushTri(g.lodFar, q00, q01, q11, up, c00, c01, c11);
        pushTri(g.lodFar, q00, q11, q10, up, c00, c11, c10);
      } else {
        pushTri(g.lodFar, q00, q01, q10, up, c00, c01, c10);
        pushTri(g.lodFar, q10, q01, q11, up, c10, c01, c11);
      }
    }
  }
}
