import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { groundHeightAt } from '../render3d/coords3d.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import type { GeoBatch } from '../render3d/geoKit.ts';
import { emitElRailViaductTile } from '../render3d/roads/elevated.ts';
import { roadWidthSpec } from '../render3d/roads/splines.ts';
import { WorldState } from '../sim/engine.ts';
import { OX, OY, countDegenerate, ctxFor, findCoplanarOverlaps, resetTile } from './helpers/render3dProbe.ts';

/**
 * Viaduct Station ("halt"): tile flag `viaductHalt` on a straight el_rail deck tile (viaductHalt.ts, called from
 * emitElRailViaductTile). The tile's own structure stays whatever lies beneath.
 */

type Axis = 'x' | 'z';
type Under = 'bare' | 'along' | 'cross';
const AXES: Axis[] = ['x', 'z'];
const UNDERS: Under[] = ['bare', 'along', 'cross'];

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) for (const t of row) resetTile(t);
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.markAllRenderDirty();
  return w;
}

interface SceneOpts {
  halt?: boolean;
  powered?: boolean;
  /** Extra setup before emitting (e.g. corner / diagonal neighbours). */
  tweak?: (w: WorldState) => void;
}

function scene(axis: Axis, under: Under, opts: SceneOpts = {}) {
  const { halt = true, powered = true } = opts;
  const w = flatWorld();
  for (let y = OY - 3; y <= OY + 3; y++) for (let x = OX - 3; x <= OX + 3; x++) w.tiles[y][x].powered = powered;
  const along: Array<[number, number]> = axis === 'x' ? [[-1, 0], [1, 0]] : [[0, -1], [0, 1]];
  const perp: Array<[number, number]> = axis === 'x' ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
  for (const [dx, dy] of [[0, 0], ...along]) w.tiles[OY + dy][OX + dx].elevatedDeck = { kind: 'el_rail', roadDir: axis === 'x' ? 2 : 4 };
  if (under !== 'bare') {
    const cells = under === 'along' ? [[0, 0], ...along] : [[0, 0], ...perp];
    for (const [dx, dy] of cells) w.tiles[OY + dy][OX + dx].structure = 'road';
  }
  const t = w.tiles[OY][OX];
  if (halt) t.viaductHalt = true;
  opts.tweak?.(w);
  w.markAllRenderDirty();
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
  const ctx = ctxFor(w, mesh, 1, 1);
  emitElRailViaductTile(ctx, OX, OY, t);
  return { w, mesh, t, b: ctx.batches };
}

function all(b: ChunkBatches): GeoBatch[] {
  return [b.solid, b.emissive, b.glass, b.metal, b.ground];
}
function tris(b: ChunkBatches): number {
  return all(b).reduce((n, g) => n + g.pos.length / 9, 0);
}
function key(x: number, y: number, z: number): string {
  return `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`;
}
function vertexSet(g: GeoBatch): Set<string> {
  const s = new Set<string>();
  const p = g.pos as ArrayLike<number>;
  for (let i = 0; i < p.length; i += 3) s.add(key(p[i], p[i + 1], p[i + 2]));
  return s;
}
/** Vertices of `g` that do not exist in `base` (the halt-only geometry). */
function extraVerts(g: GeoBatch, base: GeoBatch): Array<[number, number, number, number]> {
  const known = vertexSet(base);
  const out: Array<[number, number, number, number]> = [];
  const p = g.pos as ArrayLike<number>;
  const e = g.emis as ArrayLike<number>;
  for (let i = 0; i < p.length; i += 3) if (!known.has(key(p[i], p[i + 1], p[i + 2]))) out.push([p[i], p[i + 1], p[i + 2], e[i / 3] ?? 0]);
  return out;
}
function signature(b: ChunkBatches): string {
  let hash = 2166136261;
  let verts = 0;
  for (const g of all(b)) {
    const pos = g.pos as ArrayLike<number>;
    for (let i = 0; i < pos.length; i++) {
      hash ^= Math.round(pos[i] * 1e6) | 0;
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    verts += pos.length / 3;
  }
  return `${verts}:${hash.toString(16)}`;
}
const BATCH_KEYS = ['solid', 'emissive', 'glass', 'metal', 'ground'] as const;

describe('Viaduct Station on an el_rail tile (viaductHalt)', () => {
  for (const axis of AXES) {
    for (const under of UNDERS) {
      const label = `axis ${axis}, ${under}`;

      it(`${label}: adds geometry, clean triangles, inside the tile, no overlaps`, () => {
        const halt = scene(axis, under);
        const plain = scene(axis, under, { halt: false });
        expect(tris(halt.b)).toBeGreaterThan(tris(plain.b));
        expect(all(halt.b).reduce((n, g) => n + countDegenerate(g), 0)).toBe(0);
        // the halt adds no coplanar overlaps of its own (the plain viaduct next to a street already has a few columns/beams
        // that touch; those are not ours and must simply not grow)
        const haltHits = findCoplanarOverlaps(all(halt.b));
        const plainHits = findCoplanarOverlaps(all(plain.b));
        expect(haltHits.length).toBe(plainHits.length);
        if (under !== 'along') expect(haltHits).toEqual([]);
        expect(tris(halt.b)).toBeLessThan(tris(plain.b) + 2500); // modest budget for a 1x1 stop
        for (const k of BATCH_KEYS) {
          for (const [x, , z] of extraVerts(halt.b[k], plain.b[k])) {
            expect(x, `${k} x`).toBeGreaterThanOrEqual(OX - 0.01);
            expect(x, `${k} x`).toBeLessThanOrEqual(OX + 1.01);
            expect(z, `${k} z`).toBeGreaterThanOrEqual(OY - 0.01);
            expect(z, `${k} z`).toBeLessThanOrEqual(OY + 1.01);
          }
        }
      });

      it(`${label}: ground access stays off the carriageway`, () => {
        const halt = scene(axis, under);
        const plain = scene(axis, under, { halt: false });
        const gy = groundHeightAt(halt.mesh, halt.w.tiles, OX + 0.5, OY + 0.5);
        const kRoad = roadWidthSpec('cobble', halt.t.level).kRoad;
        let low = 0;
        for (const k of BATCH_KEYS) {
          for (const [x, y, z] of extraVerts(halt.b[k], plain.b[k])) {
            if (y > gy + 0.3) continue; // above the street: platform / canopy / tower body
            low++;
            if (under === 'along') {
              const lateral = Math.abs((axis === 'x' ? z - (OY + 0.5) : x - (OX + 0.5)));
              expect(lateral, 'stairs / kiosk / tower foot must clear the carriageway').toBeGreaterThanOrEqual(kRoad);
            } else if (under === 'cross') {
              const along = Math.abs(axis === 'x' ? x - (OX + 0.5) : z - (OY + 0.5));
              expect(along, 'lift shaft must clear the crossing lane').toBeGreaterThanOrEqual(kRoad);
            }
          }
        }
        // ground access exists (stairs / kiosk when bare or along, a lift column when crossing)
        expect(low).toBeGreaterThan(0);
        if (under === 'bare') {
          // kiosk roof + sign: more ground geometry than the street-side variant
          const along = scene(axis, 'along');
          const alongPlain = scene(axis, 'along', { halt: false });
          const lowAlong = extraVerts(along.b.solid, alongPlain.b.solid).filter((v) => v[1] <= gy + 0.3).length;
          const lowBare = extraVerts(halt.b.solid, plain.b.solid).filter((v) => v[1] <= gy + 0.3).length;
          expect(lowBare).toBeGreaterThan(lowAlong);
        }
      });

      it(`${label}: glows only when lit`, () => {
        const lit = scene(axis, under);
        const litPlain = scene(axis, under, { halt: false });
        const dark = scene(axis, under, { powered: false });
        const darkPlain = scene(axis, under, { halt: false, powered: false });
        const litEmis = extraVerts(lit.b.emissive, litPlain.b.emissive).filter((v) => v[3] > 0);
        const darkEmis = extraVerts(dark.b.emissive, darkPlain.b.emissive).filter((v) => v[3] > 0);
        expect(litEmis.length).toBeGreaterThan(0);
        expect(darkEmis.length).toBe(0);
        expect(findCoplanarOverlaps(all(dark.b)).length).toBe(findCoplanarOverlaps(all(darkPlain.b)).length);
      });
    }
  }

  it('curved, corner and diagonal tiles ignore the flag', () => {
    const corner = (w: WorldState): void => {
      // viaduct arms to the west and south: a corner, not a straight run
      for (const [dx, dy] of [[-1, 0], [0, 1]]) w.tiles[OY + dy][OX + dx].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
      for (const [dx, dy] of [[1, 0], [0, -1]]) w.tiles[OY + dy][OX + dx].elevatedDeck = undefined;
    };
    const diag = (w: WorldState): void => {
      w.tiles[OY][OX].elevatedDeck = { kind: 'el_rail', roadDir: 2, diagEdges: 1 };
      w.tiles[OY - 1][OX + 1].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
    };
    const junction = (w: WorldState): void => {
      w.tiles[OY - 1][OX].elevatedDeck = { kind: 'el_rail', roadDir: 4 };
    };
    for (const [name, tweak] of [['corner', corner], ['diagonal', diag], ['junction', junction]] as const) {
      const a = scene('x', 'bare', { tweak });
      const b = scene('x', 'bare', { halt: false, tweak });
      expect(signature(a.b), name).toBe(signature(b.b));
    }
  });

  it('a viaduct tile WITHOUT the flag is unchanged by the feature', () => {
    const got: string[] = [];
    for (const axis of AXES) for (const under of UNDERS) got.push(`${axis}:${under}:${signature(scene(axis, under, { halt: false }).b)}`);
    expect(got).toEqual(UNFLAGGED_SIGNATURES);
  });
});

/** Recorded from the pre-feature emitter (git HEAD) for the same scenes. */
const UNFLAGGED_SIGNATURES: string[] = [
  'x:bare:2013:a3f3c246',
  'x:along:1461:190af768',
  'x:cross:1605:56ffb36c',
  'z:bare:2013:3200109e',
  'z:along:1461:4d19dd98',
  'z:cross:1605:2ef45454',
];
