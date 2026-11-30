/**
 * Ground-rail grading: a continuous, slope-limited height profile along the ground rail network, written into the
 * terrain mesh vertices of the rail corridor so terrain, track, trains and overlays all agree (they all read
 * `TerrainMeshCache.vertexH`). Without it every rail tile took the raw per-vertex terrain heights, so track over a
 * hill stepped and kinked with each tile's elevation (and the cliff snap in rebuildIfNeeded made it worse).
 *
 * Corridor ("graded") tiles: ground `rail_track` (not a tunnel interior, no elevated deck) and level crossings
 * (road tiles with `hasRailCrossing`). Per corridor tile we compute a grade value `g` (elevation units):
 *   1. start from the tile's natural mean corner height,
 *   2. smooth along the network (a few weighted Jacobi passes over 8-connected corridor neighbours),
 *   3. make it MAX_GRADE-Lipschitz: the mean of the largest Lipschitz minorant (cut only) and the smallest Lipschitz
 *      majorant (fill only), so cut and fill balance,
 *   4. smooth lightly again, then clamp into the cones of hard anchors: pins (tunnel portals, rail-building pads at
 *      the track end) and caps (a viaduct end / el-rail ramp joined along its axis: graded ground there never rises
 *      above the level deck, and grades down into a cutting from it).
 * Each corridor vertex then takes the mean `g` of the corridor tiles touching it, so both corners of a tile edge
 * across the track get the same value (no cross-bank) and the profile is continuous across tile seams. Vertices a
 * building pad, water, bridge, canal or tunnel portal owns keep their height. Natural neighbours read the same
 * vertices, so they form the embankment / cutting beside the track.
 *
 * El-rail ramp tiles (deck `isRamp`) get flat ground at or below the ramp's low edge (and never above the deck),
 * since the ramp deck is drawn as an eased line from that low edge up to the deck. Any written vertex touching a
 * level el-rail deck tile is kept at or below that tile's elevation (the deck height reads the ground under it).
 *
 * Deterministic: fixed visiting order, no randomness. Cost is linear-ish in the number of corridor tiles.
 */
import { MAP_SIZE, type Tile } from '../types.ts';
import { ELEV_UNIT, HIGHWAY_DECK_H, ROAD_LIFT } from '../render3d/coords3d.ts';

/** Largest grade along the track, in elevation levels per tile (~10% in world units). */
export const RAIL_MAX_GRADE = 0.3;
/** Height of an el-rail deck above its tile's base, in elevation units, minus the road lift (ground stays under it). */
const DECK_E = (HIGHWAY_DECK_H - ROAD_LIFT) / ELEV_UNIT;
const SMOOTH_PRE = 4;
const SMOOTH_POST = 2;
const SQRT2 = Math.SQRT2;

const RAIL_BUILDINGS = new Set<string>(['train_station', 'grand_central', 'freight_depot', 'transit_depot', 'transit_portal']);
const FIXED_STRUCTURES = new Set<string>(['rail_bridge', 'bridge', 'drawbridge', 'canal', 'aqueduct']);

const DIR_VEC: Record<number, readonly [number, number]> = { 0: [0, -1], 2: [1, 0], 4: [0, 1], 6: [-1, 0] };

function isWater(t: Tile): boolean {
  return (t.terrain === 'water' || t.terrain === 'deep_water') && t.elevation === 0;
}

function isPortal(t: Tile | undefined): boolean {
  return Boolean(t && t.tunnelTube?.isPortal);
}

/** A ground corridor tile: plain ground track (or a tunnel portal on it) or a level crossing. */
export function isGradedRailTile(t: Tile | undefined): boolean {
  if (!t || t.elevatedDeck) return false;
  if (t.structure === 'rail_track') return !t.isTunnel || isPortal(t);
  return t.structure === 'road' && Boolean(t.hasRailCrossing) && !t.isTunnel && !t.tunnelTube;
}

function isLevelElRail(t: Tile | undefined): boolean {
  return Boolean(t && t.elevatedDeck?.kind === 'el_rail' && !t.elevatedDeck.isRamp);
}

function isElRailRamp(t: Tile | undefined): boolean {
  return Boolean(t && t.elevatedDeck?.kind === 'el_rail' && t.elevatedDeck.isRamp);
}

/**
 * Small per-tile key of everything the grading reads from a tile besides elevation / water / pad (which
 * rebuildIfNeeded already keys): rebuildIfNeeded re-derives the height field when it changes.
 */
export function railGradeTileKey(t: Tile): number {
  const d = t.elevatedDeck;
  if (!d && !t.tunnelTube && t.structure === 'none') return 0; // hot path: rebuildIfNeeded keys every tile
  if (d && d.kind === 'el_rail') {
    if (d.isRamp) return 8 | (((d.rampConnectDir ?? 15) & 15) << 4) | ((d.rampStep ?? 0) << 8) | ((d.rampLen ?? 1) << 9);
    return 4 | (((d.roadDir ?? 15) & 15) << 4);
  }
  if (isGradedRailTile(t)) return isPortal(t) ? 2 : 1;
  if (isPortal(t)) return 3;
  if (FIXED_STRUCTURES.has(t.structure)) return 5;
  if (RAIL_BUILDINGS.has(t.structure)) return 6;
  return 0;
}

/** Level-deck height (elevation units) a ramp tile climbs to: the first level el-rail deck uphill of it. */
function rampDeckE(tiles: Tile[][], t: Tile): number {
  const dir = t.elevatedDeck?.rampConnectDir ?? 4;
  const v = DIR_VEC[dir] ?? DIR_VEC[4];
  for (let k = 1; k <= 3; k++) {
    const n = tiles[t.y - v[1] * k]?.[t.x - v[0] * k];
    if (isLevelElRail(n)) return n!.elevation + DECK_E;
    if (!isElRailRamp(n)) break;
  }
  return t.elevation + DECK_E;
}

/** Whether a level deck tile runs along the x axis (EW), z axis (NS), or unknown (both). */
function deckAxis(t: Tile): 'NS' | 'EW' | 'both' {
  const r = t.elevatedDeck?.roadDir;
  if (r === 0 || r === 4) return 'NS';
  if (r === 2 || r === 6) return 'EW';
  return 'both';
}

export class RailGrader {
  private readonly N = MAP_SIZE;
  private readonly S = MAP_SIZE + 1;
  /** Corridor index of each tile, or -1. */
  private readonly gIdx = new Int32Array(MAP_SIZE * MAP_SIZE).fill(-1);
  private list: number[] = [];
  /** Vertex flags: 1 = fixed (owned by a pad / water / bridge / portal), 2 = written this pass. */
  private readonly vFlag = new Uint8Array((MAP_SIZE + 1) * (MAP_SIZE + 1));
  private readonly vCap = new Float32Array((MAP_SIZE + 1) * (MAP_SIZE + 1));
  /** Vertices touched in the last pass (to reset flags cheaply). */
  private touched: number[] = [];

  /**
   * Grade the corridor in place: `vertexH` holds the natural heights on entry, the graded ones on exit.
   * `isPad` is the mesh's pad flag per tile. Returns whether any corridor or ramp tile exists.
   */
  public apply(tiles: Tile[][], vertexH: Float32Array, isPad: Uint8Array): boolean {
    const N = this.N;
    const S = this.S;
    // Reset previous state
    for (const i of this.list) this.gIdx[i] = -1;
    for (const v of this.touched) {
      this.vFlag[v] = 0;
      this.vCap[v] = 0;
    }
    this.touched = [];
    const list: number[] = [];
    const ramps: Tile[] = [];
    for (let y = 0; y < N; y++) {
      const row = tiles[y];
      if (!row) continue;
      for (let x = 0; x < N; x++) {
        const t = row[x];
        if (!t) continue;
        if (isGradedRailTile(t)) {
          this.gIdx[y * N + x] = list.length;
          list.push(y * N + x);
        } else if (isElRailRamp(t)) {
          ramps.push(t);
        }
      }
    }
    this.list = list;
    if (list.length === 0 && ramps.length === 0) return false;

    const tileAt = (x: number, y: number): Tile | undefined =>
      x < 0 || y < 0 || x >= N || y >= N ? undefined : tiles[y]?.[x];

    // Per-vertex flags for the corridor's and ramps' vertices: fixed, and the level-deck cap.
    const prepVertex = (vx: number, vy: number): void => {
      const v = vy * S + vx;
      if (this.vFlag[v] & 4) return;
      this.vFlag[v] |= 4;
      this.touched.push(v);
      let fixed = false;
      let cap = Infinity;
      for (let dy = -1; dy <= 0; dy++) {
        for (let dx = -1; dx <= 0; dx++) {
          const tx = vx + dx;
          const ty = vy + dy;
          const t = tileAt(tx, ty);
          if (!t) continue;
          if (isPad[ty * N + tx] === 1 || isWater(t) || isPortal(t) || FIXED_STRUCTURES.has(t.structure)) fixed = true;
          if (isLevelElRail(t)) cap = Math.min(cap, t.elevation);
        }
      }
      if (fixed) this.vFlag[v] |= 1;
      this.vCap[v] = cap;
    };

    const n = list.length;
    const base = new Float64Array(n);
    const pin = new Float64Array(n).fill(NaN);
    const cap = new Float64Array(n).fill(Infinity);
    for (let k = 0; k < n; k++) {
      const x = list[k] % N;
      const y = (list[k] / N) | 0;
      const h00 = vertexH[y * S + x];
      const h10 = vertexH[y * S + x + 1];
      const h11 = vertexH[(y + 1) * S + x + 1];
      const h01 = vertexH[(y + 1) * S + x];
      base[k] = (h00 + h10 + h11 + h01) * 0.25;
      prepVertex(x, y);
      prepVertex(x + 1, y);
      prepVertex(x + 1, y + 1);
      prepVertex(x, y + 1);
      const t = tiles[y][x];
      if (isPortal(t)) {
        pin[k] = base[k];
        continue;
      }
      // Track running into a rail building (station, depot): its edge is the pad height, pin the tile to it.
      for (const d of [0, 2, 4, 6]) {
        const [vx, vy] = DIR_VEC[d];
        const nb = tileAt(x + vx, y + vy);
        if (nb && RAIL_BUILDINGS.has(nb.structure) && isPad[nb.y * N + nb.x] === 1) {
          // The two vertices on the shared edge
          const ax = vx === 1 ? x + 1 : x;
          const ay = vy === 1 ? y + 1 : y;
          const bx = vx === 0 ? ax + 1 : ax;
          const by = vy === 0 ? ay + 1 : ay;
          pin[k] = (vertexH[ay * S + ax] + vertexH[by * S + bx]) * 0.5;
          break;
        }
      }
      // A viaduct end joined along its axis: never above the level deck.
      for (const d of [0, 2, 4, 6]) {
        const [vx, vy] = DIR_VEC[d];
        const nb = tileAt(x + vx, y + vy);
        if (!nb) continue;
        if (isLevelElRail(nb)) {
          const ax = deckAxis(nb);
          if (ax === 'both' || (ax === 'NS') === (vx === 0)) cap[k] = Math.min(cap[k], nb.elevation + DECK_E);
        } else if (isElRailRamp(nb)) {
          // This tile is the ramp's downhill neighbour when the ramp points at it
          const rd = DIR_VEC[nb.elevatedDeck?.rampConnectDir ?? -1];
          if (rd && rd[0] === -vx && rd[1] === -vy) cap[k] = Math.min(cap[k], rampDeckE(tiles, nb));
        }
      }
    }

    // Neighbour lists (8-connected within the corridor)
    const nbStart = new Int32Array(n + 1);
    const nbIdx: number[] = [];
    const nbDist: number[] = [];
    for (let k = 0; k < n; k++) {
      nbStart[k] = nbIdx.length;
      const x = list[k] % N;
      const y = (list[k] / N) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
          const j = this.gIdx[ny * N + nx];
          if (j < 0) continue;
          nbIdx.push(j);
          nbDist.push(dx !== 0 && dy !== 0 ? SQRT2 : 1);
        }
      }
    }
    nbStart[n] = nbIdx.length;

    const smooth = (g: Float64Array, passes: number): Float64Array => {
      let cur: Float64Array = g;
      for (let p = 0; p < passes; p++) {
        const next = new Float64Array(n);
        for (let k = 0; k < n; k++) {
          if (!Number.isNaN(pin[k])) {
            next[k] = pin[k];
            continue;
          }
          let sum = cur[k] * 2;
          let w = 2;
          for (let e = nbStart[k]; e < nbStart[k + 1]; e++) {
            const ww = nbDist[e] > 1 ? 0.5 : 1;
            sum += cur[nbIdx[e]] * ww;
            w += ww;
          }
          next[k] = sum / w;
        }
        cur = next;
      }
      return cur;
    };

    const L = RAIL_MAX_GRADE;
    /** Lipschitz envelope in place: sign 1 = min_j(a_j + L d), sign -1 = max_j(a_j - L d). */
    const envelope = (a: Float64Array, sign: 1 | -1): void => {
      const queue: number[] = [];
      const inQ = new Uint8Array(n);
      for (let k = 0; k < n; k++) {
        if (Number.isFinite(a[k])) {
          queue.push(k);
          inQ[k] = 1;
        }
      }
      for (let qi = 0; qi < queue.length; qi++) {
        const k = queue[qi];
        inQ[k] = 0;
        const ak = a[k];
        for (let e = nbStart[k]; e < nbStart[k + 1]; e++) {
          const j = nbIdx[e];
          const cand = ak + sign * L * nbDist[e];
          if (sign === 1 ? cand < a[j] - 1e-9 : cand > a[j] + 1e-9) {
            a[j] = cand;
            if (!inQ[j]) {
              inQ[j] = 1;
              queue.push(j);
            }
          }
        }
      }
    };

    let g: Float64Array = new Float64Array(n);
    if (n > 0) {
      for (let k = 0; k < n; k++) g[k] = Number.isNaN(pin[k]) ? base[k] : pin[k];
      g = smooth(g, SMOOTH_PRE);
      const lo = Float64Array.from(g);
      const hi = Float64Array.from(g);
      envelope(lo, 1);
      envelope(hi, -1);
      for (let k = 0; k < n; k++) g[k] = (lo[k] + hi[k]) * 0.5;
      g = smooth(g, SMOOTH_POST);
      // Hard anchors: cones of pins (both ways) and caps (upper only)
      const ub = new Float64Array(n);
      const lb = new Float64Array(n);
      for (let k = 0; k < n; k++) {
        const p = pin[k];
        ub[k] = Math.min(Number.isNaN(p) ? Infinity : p, cap[k]);
        lb[k] = Number.isNaN(p) ? -Infinity : p;
      }
      envelope(ub, 1);
      envelope(lb, -1);
      for (let k = 0; k < n; k++) {
        if (!Number.isNaN(pin[k])) {
          g[k] = Math.min(pin[k], cap[k]);
          continue;
        }
        let v = g[k];
        if (v < lb[k]) v = lb[k];
        if (v > ub[k]) v = ub[k];
        g[k] = v;
      }
    }

    // Corridor vertices: mean g of the corridor tiles touching them
    for (let k = 0; k < n; k++) {
      const x = list[k] % N;
      const y = (list[k] / N) | 0;
      for (let c = 0; c < 4; c++) {
        const vx = x + (c === 1 || c === 2 ? 1 : 0);
        const vy = y + (c >= 2 ? 1 : 0);
        const v = vy * S + vx;
        if (this.vFlag[v] & 3) continue; // fixed, or already written
        this.vFlag[v] |= 2;
        let sum = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 0; dy++) {
          for (let dx = -1; dx <= 0; dx++) {
            const tx = vx + dx;
            const ty = vy + dy;
            if (tx < 0 || ty < 0 || tx >= N || ty >= N) continue;
            const j = this.gIdx[ty * N + tx];
            if (j < 0) continue;
            sum += g[j];
            cnt++;
          }
        }
        vertexH[v] = Math.min(sum / cnt, this.vCap[v]);
      }
    }

    // El-rail ramp tiles: ground at or below the ramp's low edge (and the deck), never above the eased ramp line,
    // level across the track. Lower tiles first, so an upper tile's low edge is the lower tile's finished top edge.
    ramps.sort((a, b) => (a.elevatedDeck?.rampStep ?? 0) - (b.elevatedDeck?.rampStep ?? 0) || a.y - b.y || a.x - b.x);
    for (const t of ramps) {
      const x = t.x;
      const y = t.y;
      prepVertex(x, y);
      prepVertex(x + 1, y);
      prepVertex(x + 1, y + 1);
      prepVertex(x, y + 1);
      const rd = DIR_VEC[t.elevatedDeck?.rampConnectDir ?? 4] ?? DIR_VEC[4];
      const ax = rd[0] === 1 ? x + 1 : x;
      const ay = rd[1] === 1 ? y + 1 : y;
      const bx = rd[0] === 0 ? ax + 1 : ax;
      const by = rd[1] === 0 ? ay + 1 : ay;
      const lowA = ay * S + ax;
      const lowB = by * S + bx;
      const floor = Math.min(vertexH[lowA], vertexH[lowB], rampDeckE(tiles, t));
      const corners = [y * S + x, y * S + x + 1, (y + 1) * S + x + 1, (y + 1) * S + x];
      let top = floor;
      for (const v of corners) {
        if (v === lowA || v === lowB || this.vFlag[v] & 1) continue;
        top = Math.min(top, vertexH[v], this.vCap[v]);
      }
      for (const v of corners) {
        if (this.vFlag[v] & 1) continue;
        if (v === lowA || v === lowB) vertexH[v] = Math.min(vertexH[v], floor, this.vCap[v]);
        else vertexH[v] = top;
      }
    }
    return true;
  }
}
