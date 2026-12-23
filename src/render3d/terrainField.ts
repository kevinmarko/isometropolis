/**
 * Terrain/water helper fields shared by terrain3d, water3d and vegetation3d (render-only, no sim data).
 *
 * - Signed shore distance field (SDF) on tile centres: + inside water (tiles to nearest land),
 *   − on land (tiles to nearest water), blurred so coastlines read as smooth rounded contours.
 * - Low-frequency value noise / fbm for large-scale grass and grove variation.
 * - Terraced natural surface: untouched "natural" tiles (no structure / zone / deck / tunnel, not a pad)
 *   have their slopes quantised into grass plateaus with steep limestone risers. The terracing weight is
 *   per mesh vertex (0 where any adjacent tile is not natural), so edges shared with roads, pads, walls,
 *   water and map skirts stay exactly linear — no cracks against other builders' geometry.
 */
import { MAP_SIZE, Tile } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import { ELEV_UNIT, groundHeightAt, isWaterTile, tileCornerHeights } from './coords3d.ts';
import { GAUSS_K0, GAUSS_SPAN, smoothWindowAt } from './smoothField.ts';
import { perfOn } from './perf/perfFlags.ts';

// ---------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------

function lattice(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in [0,1). */
export function valueNoise2(x: number, y: number, seed = 0): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = lattice(ix, iy, seed), b = lattice(ix + 1, iy, seed);
  const c = lattice(ix, iy + 1, seed), d = lattice(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Two-octave fbm in [0,1). */
export function fbm2(x: number, y: number, seed = 0): number {
  return valueNoise2(x, y, seed) * 0.65 + valueNoise2(x * 2.03 + 17.1, y * 2.03 - 9.4, seed + 1) * 0.35;
}

// ---------------------------------------------------------------------------
// Meadow fields (3D polish pass): hue variation on open grass and the density of grass tufts
// ---------------------------------------------------------------------------

/** Broad meadow field 0..1 (~36-tile features): sun-bleached hay patches (high) and deep damp grass (low). */
export function meadowField(x: number, y: number): number {
  return fbm2(x * 0.028 + 31, y * 0.028 - 7, 81);
}

/** Mid-scale clump field 0..1 (~9-tile patches): seed-head colour patches; also drives grass tuft density. */
export function meadowClump(x: number, y: number): number {
  return fbm2(x * 0.11 + 5, y * 0.11 + 9, 82);
}

// ---------------------------------------------------------------------------
// Signed shore distance field
// ---------------------------------------------------------------------------

const SDF_R = 7;
/** Tiles of influence of the shore field (SDF radius + blur): water/land edits this far away change a chunk's look. */
export const SHORE_HALO = SDF_R + 2;

/** Cheap hash of water/deep-water bits over a tile rectangle [xs,xe)×[ys,ye) (clamped to the map). */
export function waterBitsHash(tiles: Tile[][], xs: number, xe: number, ys: number, ye: number): number {
  let h = 0x9e3779b1 | 0;
  const x0 = Math.max(0, xs), x1 = Math.min(MAP_SIZE, xe);
  const y0 = Math.max(0, ys), y1 = Math.min(MAP_SIZE, ye);
  for (let y = y0; y < y1; y++) {
    const row = tiles[y];
    for (let x = x0; x < x1; x++) {
      const t = row?.[x];
      const v = isWaterTile(t) ? (t!.terrain === 'deep_water' ? 2 : 1) : 0;
      h = Math.imul(h ^ v, 16777619);
    }
  }
  return h;
}

/** True when a tile is water or touches water orthogonally (an edit here can move the coastline). */
export function isCoastalTile(tiles: Tile[][], tx: number, ty: number): boolean {
  if (isWaterTile(tiles[ty]?.[tx])) return true;
  return isWaterTile(tiles[ty - 1]?.[tx]) || isWaterTile(tiles[ty + 1]?.[tx]) || isWaterTile(tiles[ty]?.[tx - 1]) || isWaterTile(tiles[ty]?.[tx + 1]);
}

interface ShoreField {
  sdf: Float32Array;
  deep: Float32Array;
}

let cacheTiles: Tile[][] | null = null;
let cacheMesh: TerrainMeshCache | null = null;
let cacheVersion = Number.NaN;
let cacheSig = 0;
let cacheField: ShoreField | null = null;

function waterSignature(tiles: Tile[][]): number {
  let h = 0x811c9dc5 | 0;
  const N = MAP_SIZE;
  for (let y = 0; y < N; y++) {
    const row = tiles[y];
    for (let x = 0; x < N; x++) {
      const t = row?.[x];
      const v = isWaterTile(t) ? (t!.terrain === 'deep_water' ? 2 : 1) : 0;
      h = Math.imul(h ^ v, 16777619);
    }
  }
  return h;
}

function blur3(src: Float32Array, N: number, passes: number): Float32Array {
  let a = src;
  const b = new Float32Array(N * N);
  for (let p = 0; p < passes; p++) {
    // horizontal
    for (let y = 0; y < N; y++) {
      const r = y * N;
      for (let x = 0; x < N; x++) {
        const l = a[r + (x > 0 ? x - 1 : x)];
        const c = a[r + x];
        const rr = a[r + (x < N - 1 ? x + 1 : x)];
        b[r + x] = (l + 2 * c + rr) * 0.25;
      }
    }
    // vertical
    for (let y = 0; y < N; y++) {
      const up = (y > 0 ? y - 1 : y) * N;
      const dn = (y < N - 1 ? y + 1 : y) * N;
      const r = y * N;
      for (let x = 0; x < N; x++) a[r + x] = (b[up + x] + 2 * b[r + x] + b[dn + x]) * 0.25;
    }
  }
  return a;
}

function computeField(tiles: Tile[][]): ShoreField {
  const N = MAP_SIZE;
  const wet = new Uint8Array(N * N);
  const deep = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const t = tiles[y]?.[x];
      const w = isWaterTile(t);
      wet[y * N + x] = w ? 1 : 0;
      deep[y * N + x] = w && t!.terrain === 'deep_water' ? 1 : 0;
    }
  }
  const sdf = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const me = wet[y * N + x];
      let best = SDF_R;
      for (let r = 1; r <= SDF_R; r++) {
        if (r - 0.5 > best) break;
        for (let dy = -r; dy <= r; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= N) continue;
          const ady = Math.abs(dy);
          const step = ady === r ? 1 : 2 * r;
          for (let dx = -r; dx <= r; dx += step) {
            const nx = x + dx;
            if (nx < 0 || nx >= N) continue;
            if (wet[ny * N + nx] === me) continue;
            // distance from our tile centre to the neighbour's square
            const ex = Math.max(Math.abs(dx) - 0.5, 0);
            const ez = Math.max(ady - 0.5, 0);
            const d = Math.sqrt(ex * ex + ez * ez);
            if (d < best) best = d;
          }
        }
      }
      sdf[y * N + x] = me ? best : -best;
    }
  }
  return { sdf: blur3(sdf, N, 2), deep: blur3(deep, N, 3) };
}

function getField(tiles: Tile[][], mesh: TerrainMeshCache): ShoreField {
  if (cacheField && cacheTiles === tiles && cacheMesh === mesh && mesh.builtVersion >= 0 && cacheVersion === mesh.geoVersion) {
    return cacheField;
  }
  const sig = waterSignature(tiles);
  if (!cacheField || cacheTiles !== tiles || sig !== cacheSig) {
    cacheField = computeField(tiles);
    cacheSig = sig;
  }
  cacheTiles = tiles;
  cacheMesh = mesh;
  cacheVersion = mesh.builtVersion >= 0 ? mesh.geoVersion : Number.NaN;
  return cacheField;
}

function sampleCentres(arr: Float32Array, x: number, z: number): number {
  const N = MAP_SIZE;
  const u = Math.max(0, Math.min(N - 1, x - 0.5));
  const v = Math.max(0, Math.min(N - 1, z - 0.5));
  const ix = Math.min(N - 2, Math.floor(u)), iy = Math.min(N - 2, Math.floor(v));
  const fx = u - ix, fy = v - iy;
  const a = arr[iy * N + ix], b = arr[iy * N + ix + 1];
  const c = arr[(iy + 1) * N + ix], d = arr[(iy + 1) * N + ix + 1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Signed distance to the coastline at a continuous world (X,Z): + water, − land (tiles). */
export function shoreSdfAt(tiles: Tile[][], mesh: TerrainMeshCache, x: number, z: number): number {
  return sampleCentres(getField(tiles, mesh).sdf, x, z);
}

/** Smooth water depth (tiles from shore, plus a bathymetry bonus over deep_water) at world (X,Z). */
export function waterDepthAt(tiles: Tile[][], mesh: TerrainMeshCache, x: number, z: number): number {
  const f = getField(tiles, mesh);
  return Math.max(0, sampleCentres(f.sdf, x, z)) + sampleCentres(f.deep, x, z) * 1.6;
}

/** Tile-centre signed shore distance (cheap, unblurred-position lookup). */
export function tileShoreSdf(tiles: Tile[][], mesh: TerrainMeshCache, tx: number, ty: number): number {
  return getField(tiles, mesh).sdf[ty * MAP_SIZE + tx];
}

// ---------------------------------------------------------------------------
// Terraced natural surface
// ---------------------------------------------------------------------------

export const TERRACE_SUB = 5;
const RISER = 0.09;
/** A riser climbs from level n to n + 1 while the smooth field (in levels) runs from n + RISER_LO to n + RISER_HI. */
export const RISER_LO = 0.5 - RISER / 2;
export const RISER_HI = 0.5 + RISER / 2;
/** Natural relief above the first level is exaggerated so hills/mountains read as tall cliffed massifs. */
const HILL_GAIN = 1.5;

/** Exaggerate height above one elevation unit (only applied to purely natural terrain; vertex weight blends back to linear). */
function liftRelief(h: number): number {
  return h <= ELEV_UNIT ? h : ELEV_UNIT + (h - ELEV_UNIT) * HILL_GAIN;
}

/** Bored tunnel interior: the road runs underground, so the hill surface above it stays natural. */
function isTunnelInteriorTile(t: Tile): boolean {
  return Boolean((t.isTunnel || t.tunnelTube) && !t.tunnelTube?.isPortal && !t.elevatedDeck && t.zone === 'none');
}

export function isNaturalTile(mesh: TerrainMeshCache, t: Tile | undefined): boolean {
  if (!t) return false;
  if (isWaterTile(t)) return false;
  // Tunnel interiors keep the terraced (relief-exaggerated) hill surface; treating them as linear
  // ground used to sink a flat-faced trench ("ghost box") into the hill above every bore.
  if (isTunnelInteriorTile(t)) return t.terrain !== 'lava' && t.terrain !== 'scorched' && mesh.isPad[t.y * MAP_SIZE + t.x] !== 1;
  if (t.structure !== 'none' || t.zone !== 'none') return false;
  if (t.elevatedDeck || t.isTunnel || t.tunnelTube) return false;
  if (t.terrain === 'lava' || t.terrain === 'scorched') return false;
  return mesh.isPad[t.y * MAP_SIZE + t.x] !== 1;
}

/** Natural (bit 0) / sand (bit 1) flags of a tile: the only per-tile inputs of naturalTileSurface besides the mesh. */
export function tileFlags(mesh: TerrainMeshCache, t: Tile | undefined): number {
  return (isNaturalTile(mesh, t) ? 1 : 0) | (t?.terrain === 'sand' ? 2 : 0);
}

/**
 * Cache key of tile (tx, ty) computed from the live tiles: the flags of its 3x3 neighbourhood and its one-tile-beach
 * corners (which read further out). Together with the mesh's `blockStamp` for the tile's block, this covers every
 * input of naturalTileSurface (see TileHeightCache in overlays3d.ts and the corner cache behind
 * surfaceViewTileCorners in renderer3d.ts).
 */
export function liveTileKey(mesh: TerrainMeshCache, tiles: Tile[][], tx: number, ty: number): number {
  let key = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) key = (key << 2) | tileFlags(mesh, tiles[ty + dy]?.[tx + dx]);
  return surfaceKey(key, isNaturalTile(mesh, tiles[ty]?.[tx]), tiles, tx, ty);
}

/**
 * Completes a tile's cache key from the packed flags of its 3x3 neighbourhood, for callers that keep their own flag
 * snapshot (the tint job). Only natural tiles have a surface that depends on anything further out.
 */
export function surfaceKey(flagsKey: number, natural: boolean, tiles: Tile[][], tx: number, ty: number): number {
  return (flagsKey << 4) | (natural ? beachRampCorners(tiles, tx, ty) : 0);
}

/** 1 when every tile touching mesh vertex (vx,vy) is natural (and the vertex is not on the map border). */
export function vertexTerraceWeight(mesh: TerrainMeshCache, tiles: Tile[][], vx: number, vy: number): number {
  const N = MAP_SIZE;
  if (vx <= 0 || vy <= 0 || vx >= N || vy >= N) return 0;
  return isNaturalTile(mesh, tiles[vy - 1]?.[vx - 1]) &&
    isNaturalTile(mesh, tiles[vy - 1]?.[vx]) &&
    isNaturalTile(mesh, tiles[vy]?.[vx - 1]) &&
    isNaturalTile(mesh, tiles[vy]?.[vx])
    ? 1
    : 0;
}

/** Quantise a height into plateaus at whole elevation levels joined by steep risers. */
export function terraceH(h: number): number {
  const u = h / ELEV_UNIT;
  const n = Math.floor(u);
  const f = u - n;
  const g = Math.min(1, Math.max(0, (f - 0.5) / RISER + 0.5));
  return (n + g) * ELEV_UNIT;
}

const BEACH_NONE = 99;
const BEACH_W = 1.9;
const SAND_BEACH_W = 1.15;
const SAND_BLUFF_W = 0.9;
/** Strand kept flat at the waterline behind a one-tile beach (stair-step corners sit this far "inland" on the field). */
const SOFT_STRAND_W = 0.6;

/**
 * True when mesh vertex (vx,vy) is the inland edge of a one-tile-wide beach: bare sand meets other bare land there
 * and every sand tile at the vertex itself touches water (8 neighbours). A wider beach's inland sand does not, and
 * sand islands and spits have no other land at the vertex. Vertices on the waterline are never one, so the shore
 * edge stays exactly where the shore walls expect it.
 */
export function isThinBeachEdge(tiles: Tile[][], vx: number, vy: number): boolean {
  let sand = false;
  let other = false;
  for (let dy = -1; dy <= 0; dy++) {
    for (let dx = -1; dx <= 0; dx++) {
      const t = tiles[vy + dy]?.[vx + dx];
      if (!t || isWaterTile(t) || !isBareLand(t)) return false;
      if (t.terrain !== 'sand') other = true;
      else if (touchesWater(tiles, vx + dx, vy + dy)) sand = true;
      else return false;
    }
  }
  return sand && other;
}

/** Open ground: nothing built or zoned on it, and not lava or burnt earth. */
function isBareLand(t: Tile): boolean {
  return t.structure === 'none' && t.zone === 'none' && !t.elevatedDeck && t.terrain !== 'lava' && t.terrain !== 'scorched';
}

/** How far (in mesh vertices) the gentle one-tile-beach ramp spreads from a strip's inland edge. */
const RAMP_REACH = 1;

/**
 * Which corners of tile (tx, ty) take the gentle ramp instead of the sand bluff: bit 0 = (0,0), 1 = (1,0),
 * 2 = (1,1), 3 = (0,1). A corner does when it, or a vertex next to it, is a one-tile strip's inland edge, so the
 * bluff never survives as loose stubs where a stair-stepped coast alternates between one and two tiles of sand.
 */
export function beachRampCorners(tiles: Tile[][], tx: number, ty: number): number {
  // No sand in the window the test reads: the common inland case, answered without walking the vertices
  let sand = false;
  for (let y = ty - RAMP_REACH - 1; y <= ty + RAMP_REACH + 1 && !sand; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = tx - RAMP_REACH - 1; x <= tx + RAMP_REACH + 1; x++) {
      if (row[x]?.terrain === 'sand') { sand = true; break; }
    }
  }
  if (!sand) return 0;
  let mask = 0;
  for (let dy = -RAMP_REACH; dy <= 1 + RAMP_REACH; dy++) {
    for (let dx = -RAMP_REACH; dx <= 1 + RAMP_REACH; dx++) {
      if (!isThinBeachEdge(tiles, tx + dx, ty + dy)) continue;
      if (dx <= RAMP_REACH && dy <= RAMP_REACH) mask |= 1;
      if (dx >= 1 - RAMP_REACH && dy <= RAMP_REACH) mask |= 2;
      if (dx >= 1 - RAMP_REACH && dy >= 1 - RAMP_REACH) mask |= 4;
      if (dx <= RAMP_REACH && dy >= 1 - RAMP_REACH) mask |= 8;
    }
  }
  return mask;
}

function touchesWater(tiles: Tile[][], tx: number, ty: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const t = tiles[ty + dy]?.[tx + dx];
      if (t && isWaterTile(t)) return true;
    }
  }
  return false;
}

/**
 * Beach-cap eligibility of mesh vertex (vx,vy): every touching land tile is natural and at most elevation 1
 * (water-touching vertices are eligible and cap to the waterline). Returns -1 when not eligible, else
 * 1 for sand-touching vertices (strand + bluff profile) and 0 for grass shores (gentle ramp).
 */
function beachVertexKind(mesh: TerrainMeshCache, tiles: Tile[][], vx: number, vy: number): number {
  const N = MAP_SIZE;
  if (vx <= 0 || vy <= 0 || vx >= N || vy >= N) return -1;
  let sandy = 0;
  for (let dy = -1; dy <= 0; dy++) {
    for (let dx = -1; dx <= 0; dx++) {
      const t = tiles[vy + dy]?.[vx + dx];
      if (!t) return -1;
      if (isWaterTile(t)) continue;
      if (!isNaturalTile(mesh, t) || t.elevation > 1) return -1;
      if (t.terrain === 'sand') sandy = 1;
    }
  }
  return sandy;
}

/**
 * The ramp that replaces the sand bluff behind a one-tile beach: flat at the waterline (so the shore edge stays on the
 * water), then a gentle climb that tops out where the bluff profile does.
 */
function softCap(d: number): number {
  const u = Math.min(1, Math.max(0, (d - SOFT_STRAND_W) / (SAND_BEACH_W + SAND_BLUFF_W - SOFT_STRAND_W)));
  return ELEV_UNIT * u * u * (3 - 2 * u);
}

/** Cap height for shore distance d (tiles inland); `sandy` in [0,1] blends the two shore profiles. */
function beachProfile(d: number, sandy: number): number {
  // Beyond the shore band there is no cap at all (land above the first level near hills must stay free).
  if (d >= (sandy > 0 ? Math.max(BEACH_W, SAND_BEACH_W + SAND_BLUFF_W) : BEACH_W)) return BEACH_NONE;
  // Grass shores: smooth ramp over BEACH_W. Sand coves: a flat strand at the waterline, then a crisp
  // low bluff (the caller terraces the cap) instead of a broad pyramid/trapezoid ramp.
  const ug = Math.min(1, Math.max(0, d / BEACH_W));
  const us = Math.min(1, Math.max(0, (d - SAND_BEACH_W) / SAND_BLUFF_W));
  const g = ug * ug * (3 - 2 * ug), sd = us * us * (3 - 2 * us);
  return ELEV_UNIT * (g + (sd - g) * sandy);
}

export interface TileSurface {
  /** Sub-grid resolution (1 = plain two-triangle tile). */
  sub: number;
  /** Diagonal choice: true → split along (0,0)-(1,1). */
  diag00_11: boolean;
  /** Height at sub-grid sample (i, j), i along X, j along Z, 0..sub. */
  sample(i: number, j: number): number;
  /** Set only when asked for (`contour`), on terraced tiles with `gfxCliffs` on: see `TerraceContour`. */
  contour?: TerraceContour;
}

/**
 * The smooth field behind a terraced tile, so the mesh can cut its triangles along the riser lines instead of
 * stepping over them on the sample grid. A riser is 0.09 levels wide, much narrower than the 0.2-tile sample
 * spacing, so on a cliff that runs diagonally the grid turned alternate facets toward +X (away from the sun) and
 * +Z (toward it): a chain of dark and pale diamonds.
 */
export interface TerraceContour {
  /** Unsampled surface height at (fx, fz). Valid only until the next naturalTileSurface call. */
  exactAt(fx: number, fz: number): number;
  /** The field whose n + 0.5 contours are the risers, in levels, at the (sub + 1)^2 samples (row by row). */
  key: Float64Array;
  /** The two fields behind `key` (its minimum): the smooth land field, and the beach cap's (equal to it off the shore). */
  land: Float64Array;
  shore: Float64Array;
  /** Surface height at tile-local (fx, fz) where the two fields read `land` and `shore` levels. */
  heightAt(fx: number, fz: number, land: number, shore: number): number;
  /** Terracing weight at (fx, fz): 1 on open ground, falling to 0 toward a road, pad or wall that keeps it linear. */
  weight(fx: number, fz: number): number;
  /** Height between the tile's highest and lowest mesh corner: how steep the untouched, linear ground is. */
  baseDrop: number;
}

const WIN_SCRATCH = new Float64Array(GAUSS_SPAN * GAUSS_SPAN);

/**
 * Exact description of how a natural tile's ground is triangulated. Non-natural tiles return a
 * plain linear surface (sub = 1) that matches the legacy terrain triangles.
 */
export function naturalTileSurface(mesh: TerrainMeshCache, tiles: Tile[][], tx: number, ty: number, contour = false): TileSurface {
  const [h00, h10, h11, h01] = tileCornerHeights(mesh, tiles, tx, ty);
  const diag = Math.abs(h00 - h11) <= Math.abs(h10 - h01);
  const t = tiles[ty]?.[tx];
  const nat = isNaturalTile(mesh, t);
  const w00 = nat ? vertexTerraceWeight(mesh, tiles, tx, ty) : 0;
  const w10 = nat ? vertexTerraceWeight(mesh, tiles, tx + 1, ty) : 0;
  const w11 = nat ? vertexTerraceWeight(mesh, tiles, tx + 1, ty + 1) : 0;
  const w01 = nat ? vertexTerraceWeight(mesh, tiles, tx, ty + 1) : 0;
  const anyW = w00 + w10 + w11 + w01 > 0;
  const flat = h00 === h10 && h10 === h11 && h11 === h01;
  const hLin = (fx: number, fz: number): number => {
    if (diag) {
      if (fx <= fz) return h00 + (h01 - h00) * fz + (h11 - h01) * fx;
      return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
    }
    if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  };
  if (!anyW) {
    const c = [h00, h10, h01, h11];
    return { sub: 1, diag00_11: diag, sample: (i, j) => c[i + j * 2] };
  }
  // Smooth height over the shared vertex grid: rounded, organic terrace contours. A Gaussian-weighted mean of the
  // vertex heights (smoothField.ts), so a cliff diagonal to the grid gets straight contours; it depends only on
  // the sample's world position, so neighbouring tiles agree exactly along shared edges.
  const N = MAP_SIZE;
  const S = mesh.stride;
  const R = (vx: number, vy: number): number =>
    mesh.vertexH[Math.max(0, Math.min(N, vy)) * S + Math.max(0, Math.min(N, vx))] * ELEV_UNIT;
  // Raw vertex heights of the window tx-2..tx+3 x ty-2..ty+3 (the reach of the old [1 2 1]^2 blur + Catmull-Rom).
  const win = WIN_SCRATCH;
  let winFlat = true;
  const r0 = R(tx, ty);
  for (let j = 0; j < GAUSS_SPAN; j++) {
    for (let i = 0; i < GAUSS_SPAN; i++) {
      const h = R(tx + i + GAUSS_K0, ty + j + GAUSS_K0);
      win[j * GAUSS_SPAN + i] = h;
      if (h !== r0) winFlat = false;
    }
  }
  const hSmooth = (fx: number, fz: number): number => smoothWindowAt(win, fx, fz);
  // Beach cap: low land within ~2 tiles of water follows the smooth shore field so diagonal / stair-stepped
  // coastlines ramp gently instead of forming single-corner wedges. Per-vertex, so tile edges still agree.
  // Sampled from the smooth shore field at every sub-sample (not bilinear between corners), so the bluff
  // follows the rounded coastline instead of a tile staircase. Tile edges agree: same world positions.
  const b00 = beachVertexKind(mesh, tiles, tx, ty), b10 = beachVertexKind(mesh, tiles, tx + 1, ty);
  const b11 = beachVertexKind(mesh, tiles, tx + 1, ty + 1), b01 = beachVertexKind(mesh, tiles, tx, ty + 1);
  const shoreF = nat && Math.max(b00, b10, b11, b01) >= 0 ? getField(tiles, mesh).sdf : null;
  // Only tiles whose corners reach into the shore band are capped
  const anyCap =
    shoreF !== null &&
    (-sampleCentres(shoreF, tx, ty) < BEACH_W + 0.6 ||
      -sampleCentres(shoreF, tx + 1, ty) < BEACH_W + 0.6 ||
      -sampleCentres(shoreF, tx, ty + 1) < BEACH_W + 0.6 ||
      -sampleCentres(shoreF, tx + 1, ty + 1) < BEACH_W + 0.6);
  const e00 = b00 >= 0 ? 1 : 0, e10 = b10 >= 0 ? 1 : 0, e11 = b11 >= 0 ? 1 : 0, e01 = b01 >= 0 ? 1 : 0;
  const s00 = Math.max(0, b00), s10 = Math.max(0, b10), s11 = Math.max(0, b11), s01 = Math.max(0, b01);
  const sdfArr = anyCap ? shoreF : null;
  // Corners that trade the sand bluff for the grass shore's smooth, unterraced ramp (one-tile beaches)
  const ramp = sdfArr ? beachRampCorners(tiles, tx, ty) : 0;
  const n00 = ramp & 1, n10 = (ramp >> 1) & 1, n11 = (ramp >> 2) & 1, n01 = (ramp >> 3) & 1;
  const blend = (fx: number, fz: number): number => {
    const h = hLin(fx, fz);
    const w = w00 * (1 - fx) * (1 - fz) + w10 * fx * (1 - fz) + w11 * fx * fz + w01 * (1 - fx) * fz;
    const v = w <= 0 ? h : h + (terraceH(liftRelief(hSmooth(fx, fz))) - h) * w;
    if (!anyCap || !sdfArr) return v;
    const d = -sampleCentres(sdfArr, tx + fx, ty + fz);
    const sandy = s00 * (1 - fx) * (1 - fz) + s10 * fx * (1 - fz) + s11 * fx * fz + s01 * (1 - fx) * fz;
    // Eligibility blends per vertex (bilinear), so along any tile edge it depends only on that edge's corners
    const elig = e00 * (1 - fx) * (1 - fz) + e10 * fx * (1 - fz) + e11 * fx * fz + e01 * (1 - fx) * fz;
    // Terrace the cap too: the beach stays a flat strand and the climb to the plateau is one crisp riser.
    const prof = beachProfile(d, sandy);
    if (prof >= BEACH_NONE) return v;
    let cap = terraceH(prof);
    // Behind a one-tile strip the riser fades into a smooth ramp: it would read as a stray tan line. The weight is
    // bilinear between the corners, so neighbouring tiles agree along their shared edge.
    const soft = n00 * (1 - fx) * (1 - fz) + n10 * fx * (1 - fz) + n11 * fx * fz + n01 * (1 - fx) * fz;
    if (soft > 0) cap += (softCap(d) - cap) * soft;
    return Math.min(v, cap + (1 - elig) * BEACH_NONE);
  };
  // Corner-only shortcut only when the smooth field is flat over the tile too (every vertex in the window equal):
  // a "flat" tile beside a terraced riser is not linear along its shared edges, and assuming so tore triangular
  // holes next to terraced neighbours.
  if (flat && !anyCap && winFlat) {
    const c = [blend(0, 0), blend(1, 0), blend(0, 1), blend(1, 1)];
    return { sub: 1, diag00_11: diag, sample: (i, j) => c[i + j * 2] };
  }
  const sub = TERRACE_SUB;
  const cache = new Float32Array((sub + 1) * (sub + 1));
  for (let j = 0; j <= sub; j++) for (let i = 0; i <= sub; i++) cache[j * (sub + 1) + i] = blend(i / sub, j / sub);
  // Collapse to two triangles when the terraced samples are planar (e.g. a whole plateau)
  const q00 = cache[0], q10 = cache[sub], q01 = cache[sub * (sub + 1)], q11 = cache[(sub + 1) * (sub + 1) - 1];
  const cDiag = Math.abs(q00 - q11) <= Math.abs(q10 - q01);
  let planar = true;
  for (let j = 0; j <= sub && planar; j++) {
    for (let i = 0; i <= sub; i++) {
      const fx = i / sub, fz = j / sub;
      let lin: number;
      if (cDiag) lin = fx <= fz ? q00 + (q01 - q00) * fz + (q11 - q01) * fx : q00 + (q10 - q00) * fx + (q11 - q10) * fz;
      else lin = fx + fz <= 1 ? q00 + (q10 - q00) * fx + (q01 - q00) * fz : q11 + (q01 - q11) * (1 - fx) + (q10 - q11) * (1 - fz);
      if (Math.abs(lin - cache[j * (sub + 1) + i]) > 1e-4) { planar = false; break; }
    }
  }
  if (planar) {
    const c = [q00, q10, q01, q11];
    return { sub: 1, diag00_11: cDiag, sample: (i, j) => c[i + j * 2] };
  }
  const surface: TileSurface = { sub, diag00_11: diag, sample: (i, j) => cache[j * (sub + 1) + i] };
  if (contour && perfOn('gfxCliffs')) {
    // The fields blend() terraces, sampled now because `win` is a shared scratch buffer. Where the beach cap applies
    // it is terraced too (the climb behind a strand), so the visible riser is a contour of the lower of the two.
    const n = (sub + 1) * (sub + 1);
    const key = new Float64Array(n), land = new Float64Array(n), shore = new Float64Array(n);
    const elig = (fx: number, fz: number): number =>
      e00 * (1 - fx) * (1 - fz) + e10 * fx * (1 - fz) + e11 * fx * fz + e01 * (1 - fx) * fz;
    for (let j = 0; j <= sub; j++) {
      for (let i = 0; i <= sub; i++) {
        const fx = i / sub, fz = j / sub, k = j * (sub + 1) + i;
        const l = liftRelief(hSmooth(fx, fz)) / ELEV_UNIT;
        let c = l;
        if (anyCap && sdfArr && elig(fx, fz) > 0.999) {
          const sandy = s00 * (1 - fx) * (1 - fz) + s10 * fx * (1 - fz) + s11 * fx * fz + s01 * (1 - fx) * fz;
          const prof = beachProfile(-sampleCentres(sdfArr, tx + fx, ty + fz), sandy);
          if (prof < BEACH_NONE) c = prof / ELEV_UNIT;
        }
        land[k] = l;
        shore[k] = c;
        key[k] = Math.min(l, c);
      }
    }
    const weight = (fx: number, fz: number): number =>
      w00 * (1 - fx) * (1 - fz) + w10 * fx * (1 - fz) + w11 * fx * fz + w01 * (1 - fx) * fz;
    surface.contour = {
      // Reads the shared window scratch: only valid until the next naturalTileSurface call.
      exactAt: blend,
      key,
      land,
      shore,
      weight,
      baseDrop: Math.max(h00, h10, h11, h01) - Math.min(h00, h10, h11, h01),
      heightAt: (fx, fz, l, c) => {
        const h = hLin(fx, fz);
        const w = weight(fx, fz);
        const v = w <= 0 ? h : h + (terraceH(l * ELEV_UNIT) - h) * w;
        if (!anyCap || !sdfArr || elig(fx, fz) <= 0.999) return v;
        let cap = terraceH(c * ELEV_UNIT);
        const soft = n00 * (1 - fx) * (1 - fz) + n10 * fx * (1 - fz) + n11 * fx * fz + n01 * (1 - fx) * fz;
        if (soft > 0) cap += (softCap(-sampleCentres(sdfArr, tx + fx, ty + fz)) - cap) * soft;
        return Math.min(v, cap);
      },
    };
  }
  return surface;
}

/**
 * Height sampler for one tile in tile-local (u, w) in 0..1. Builds the tile's terrain surface ONCE and interpolates
 * it exactly like terrainSurfaceHeightAt, which would otherwise rebuild naturalTileSurface on every call (that was
 * ~417 ms per land-value rebuild on the showcase city). Identical results to terrainSurfaceHeightAt inside the tile.
 */
export function tileHeightSampler(mesh: TerrainMeshCache, tiles: Tile[][], tx: number, ty: number): (u: number, w: number) => number {
  if (!isNaturalTile(mesh, tiles[ty]?.[tx])) return (u, w) => groundHeightAt(mesh, tiles, tx + u, ty + w);
  const s = naturalTileSurface(mesh, tiles, tx, ty);
  return (u, w) => {
    const fx = Math.max(0, Math.min(1, u)) * s.sub;
    const fz = Math.max(0, Math.min(1, w)) * s.sub;
    const i = Math.min(s.sub - 1, Math.floor(fx));
    const j = Math.min(s.sub - 1, Math.floor(fz));
    const uu = fx - i;
    const vv = fz - j;
    const a = s.sample(i, j);
    const b = s.sample(i + 1, j);
    const c = s.sample(i + 1, j + 1);
    const d = s.sample(i, j + 1);
    if (s.diag00_11) return uu <= vv ? a + (d - a) * vv + (c - d) * uu : a + (b - a) * uu + (c - b) * vv;
    if (uu + vv <= 1) return a + (b - a) * uu + (d - a) * vv;
    return c + (d - c) * (1 - uu) + (b - c) * (1 - vv);
  };
}

/**
 * terrainSurfaceHeightAt for many nearby points (a ray march, a contour walk): keeps the last tile's surface, so a
 * run of samples inside one tile derives it once instead of once per sample (~10 us each on hilly ground).
 * Results are identical. The returned function is only valid while the terrain is unchanged: make a new one per query.
 */
export function surfaceHeightSampler(mesh: TerrainMeshCache, tiles: Tile[][]): (x: number, z: number) => number {
  let lastTx = -1;
  let lastTy = -1;
  let hAt: ((u: number, w: number) => number) | null = null;
  return (x, z) => {
    const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(x)));
    const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(z)));
    if (!hAt || tx !== lastTx || ty !== lastTy) {
      hAt = tileHeightSampler(mesh, tiles, tx, ty);
      lastTx = tx;
      lastTy = ty;
    }
    return hAt(x - tx, z - ty);
  };
}

let boundMesh: TerrainMeshCache | null = null;
let boundTiles: Tile[][] | null = null;
let boundGeo = -1;
let boundVal = 0;

/**
 * Upper bound (world Y) of the rendered ground anywhere on the map: the relief lift of the highest tile, plus one
 * terrace step (terracing rounds up by less than ELEV_UNIT; smoothing and beach caps only lower it). Ray pickers
 * start marching here instead of at a fixed ceiling. Recomputed only when the height field changes.
 */
export function maxSurfaceHeight(mesh: TerrainMeshCache, tiles: Tile[][]): number {
  if (mesh === boundMesh && tiles === boundTiles && mesh.geoVersion === boundGeo) return boundVal;
  let maxE = 0;
  for (const row of tiles) for (const t of row ?? []) if (t && t.elevation > maxE) maxE = t.elevation;
  boundMesh = mesh;
  boundTiles = tiles;
  boundGeo = mesh.geoVersion;
  boundVal = liftRelief(maxE * ELEV_UNIT) + ELEV_UNIT;
  return boundVal;
}

/**
 * Height of the ground mesh as drawn. The same as terrainSurfaceHeightAt except inside terrace risers when
 * gfxCliffs is on, where the mesh follows the contour and the sampled surface does not (up to half a level).
 * For thin decoration lying on a slope (streams).
 */
export function drawnSurfaceHeightAt(mesh: TerrainMeshCache, tiles: Tile[][], x: number, z: number): number {
  const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(z)));
  if (perfOn('gfxCliffs') && isNaturalTile(mesh, tiles[ty]?.[tx])) {
    const c = naturalTileSurface(mesh, tiles, tx, ty, true).contour;
    if (c) return c.exactAt(Math.max(0, Math.min(1, x - tx)), Math.max(0, Math.min(1, z - ty)));
  }
  return terrainSurfaceHeightAt(mesh, tiles, x, z);
}

/**
 * Height of the rendered ground surface at world (X,Z); falls back to groundHeightAt off natural tiles.
 * Keep in sync with perf/surfaceMemo.ts (memoised copy used by vegetation; perfBudget.test.ts asserts equality).
 */
export function terrainSurfaceHeightAt(mesh: TerrainMeshCache, tiles: Tile[][], x: number, z: number): number {
  const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(z)));
  if (!isNaturalTile(mesh, tiles[ty]?.[tx])) return groundHeightAt(mesh, tiles, x, z);
  const s = naturalTileSurface(mesh, tiles, tx, ty);
  const fx = Math.max(0, Math.min(1, x - tx)) * s.sub;
  const fz = Math.max(0, Math.min(1, z - ty)) * s.sub;
  const i = Math.min(s.sub - 1, Math.floor(fx)), j = Math.min(s.sub - 1, Math.floor(fz));
  const u = fx - i, v = fz - j;
  const a = s.sample(i, j), b = s.sample(i + 1, j), c = s.sample(i + 1, j + 1), d = s.sample(i, j + 1);
  if (s.diag00_11) {
    // tris (a,d,c) for u<=v and (a,c,b) otherwise
    if (u <= v) return a + (d - a) * v + (c - d) * u;
    return a + (b - a) * u + (c - b) * v;
  }
  if (u + v <= 1) return a + (b - a) * u + (d - a) * v;
  return c + (d - c) * (1 - u) + (b - c) * (1 - v);
}
