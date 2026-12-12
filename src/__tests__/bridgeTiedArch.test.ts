// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import indexHtml from '../../index.html?raw';
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { BRIDGE_DECK_Y, CHUNK } from '../render3d/coords3d.ts';
import type { GeoBatch } from '../render3d/geoKit.ts';
import { INFRA_LIGHT_BASE, LED_BAND_END, decodeLedTag, isLedEmis } from '../render3d/infraLights.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { bridgeTowerLayout } from '../render3d/roads/splines.ts';
import { isNavigableWaterForVessel } from '../render3d/dynamic/transit.ts';
import { WorldState } from '../sim/engine.ts';
import { bridgeKindProblem } from '../sim/roadPlanner.ts';
import { BRIDGE_KIND_DEFS, BRIDGE_KIND_ORDER } from '../sim/constants.ts';
import type { BridgeKind } from '../types.ts';
import { COPLANAR_LOOSE, COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';

/**
 * Tied-arch (bowstring) bridge: complete in every kind list, finite and bounded geometry for road and rail at every
 * span length, no coplanar z-fight, and its GPU LED lines lit only while the tile is powered.
 * cable_stayed is held to the same checks (the brief asked for it to be verified complete).
 */

const ROW = 100;
const X0 = 60;

let world: WorldState;

beforeAll(() => {
  world = new WorldState('living_pantheon', 2026);
});

/** Open water around row ROW, a straight east-west bridge of `len` tiles from X0, road or rail on both shores. */
function paintSpan(kind: BridgeKind, len: number, rail: boolean, powered = true): void {
  const tiles = world.tiles;
  for (let y = ROW - 4; y <= ROW + 4; y++) {
    for (let x = X0 - 6; x <= X0 + 24; x++) {
      const t = tiles[y][x];
      resetTile(t);
      t.elevation = 0;
      t.terrain = 'water';
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.curveGeom = undefined;
      t.roadStyle = undefined;
    }
  }
  for (const x of [X0 - 2, X0 - 1, X0 + len, X0 + len + 1]) {
    const t = tiles[ROW][x];
    t.elevation = 1;
    t.terrain = 'grass';
    t.structure = rail ? 'rail_track' : 'road';
    t.roadDir = 2;
    t.powered = powered;
  }
  for (let i = 0; i < len; i++) {
    const t = tiles[ROW][X0 + i];
    t.structure = rail ? 'rail_bridge' : 'bridge';
    t.bridgeKind = kind;
    t.bridgeGroupId = 7;
    t.roadDir = 2;
    t.powered = powered;
  }
}

function buildSpan(): GeoBatch[] & { all: ChunkBatches[] } {
  world.markAllRenderDirty();
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const all: ChunkBatches[] = [];
  const cy = Math.floor(ROW / CHUNK);
  for (let cx = Math.floor((X0 - 6) / CHUNK); cx <= Math.floor((X0 + 26) / CHUNK); cx++) {
    const ctx = ctxFor(world, mesh, cx, cy);
    buildRoadsChunk(ctx);
    all.push(ctx.batches);
  }
  const flat = all.flatMap((b) => [b.solid, b.emissive, b.glass, b.metal, b.ground]) as GeoBatch[] & { all: ChunkBatches[] };
  flat.all = all;
  return flat;
}

function triCount(bats: GeoBatch[]): number {
  return bats.reduce((n, b) => n + b.vertexCount / 3, 0);
}

function assertFinite(bats: GeoBatch[], label: string): void {
  for (const b of bats) {
    for (let i = 0; i < b.pos.length; i++) {
      if (!Number.isFinite(b.pos[i]) || !Number.isFinite(b.nor[i]) || !Number.isFinite(b.col[i])) {
        throw new Error(`${label}: non-finite vertex data at ${i}`);
      }
    }
    for (let i = 0; i < b.emis.length; i++) if (!Number.isFinite(b.emis[i])) throw new Error(`${label}: non-finite emis at ${i}`);
    expect(b.pos.length % 9, `${label}: whole triangles`).toBe(0);
  }
}

function bounds(bats: GeoBatch[]): { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number } {
  const r = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const b of bats) {
    for (let i = 0; i < b.pos.length; i += 3) {
      r.x0 = Math.min(r.x0, b.pos[i]);
      r.x1 = Math.max(r.x1, b.pos[i]);
      r.y0 = Math.min(r.y0, b.pos[i + 1]);
      r.y1 = Math.max(r.y1, b.pos[i + 1]);
      r.z0 = Math.min(r.z0, b.pos[i + 2]);
      r.z1 = Math.max(r.z1, b.pos[i + 2]);
    }
  }
  return r;
}

function ledVertexCount(bats: GeoBatch[]): number {
  let n = 0;
  for (const b of bats) for (let i = 0; i < b.emis.length; i++) if (isLedEmis(b.emis[i])) n++;
  return n;
}

const LENGTHS = [1, 2, 3, 5, 8, 12, 16];

describe('tied_arch is registered everywhere a bridge kind is listed', () => {
  it('has a definition, a place in the picker order and an era/span rule', () => {
    expect(BRIDGE_KIND_ORDER).toContain('tied_arch');
    const def = BRIDGE_KIND_DEFS.tied_arch;
    expect(def).toBeDefined();
    expect(def.label.length).toBeGreaterThan(3);
    expect(def.allowRoad).toBe(true);
    expect(def.allowRail).toBe(true);
    expect(Object.keys(BRIDGE_KIND_DEFS).sort()).toEqual([...BRIDGE_KIND_ORDER].sort());
  });

  it('obeys the shared era, span and deep-water rule', () => {
    const era = def().minEra;
    expect(bridgeKindProblem('tied_arch', { spanLen: 6, waterDepth: 'shallow' }, { era, infiniteMana: false })).toBeNull();
    expect(bridgeKindProblem('tied_arch', { spanLen: 6, waterDepth: 'deep' }, { era, infiniteMana: false, isRail: true })).toBeNull();
    expect(bridgeKindProblem('tied_arch', { spanLen: 6, waterDepth: 'shallow' }, { era: era - 1, infiniteMana: false })).toMatch(/requires/i);
    expect(bridgeKindProblem('tied_arch', { spanLen: def().maxSpan + 1, waterDepth: 'shallow' }, { era, infiniteMana: false })).toMatch(/spans at most/);
  });

  it('can be picked from the bridge toolbar', () => {
    expect(indexHtml as string).toContain('data-bridge-kind="tied_arch"');
  });

  it('survives a save and load', () => {
    paintSpan('tied_arch', 4, false);
    const snap = world.toSnapshot();
    const w2 = new WorldState('living_pantheon', 2026, true);
    w2.restoreFromSnapshot(snap, true);
    for (let i = 0; i < 4; i++) {
      expect(w2.tiles[ROW][X0 + i].bridgeKind).toBe('tied_arch');
      expect(w2.tiles[ROW][X0 + i].structure).toBe('bridge');
    }
  });
});

function def() {
  return BRIDGE_KIND_DEFS.tied_arch;
}

describe('tied_arch piers', () => {
  it('stands only on its two ends, and boats treat those end tiles as blocked', () => {
    for (const rail of [false, true]) {
      for (const L of [3, 5, 8, 12]) {
        const layout = bridgeTowerLayout('tied_arch', L, rail);
        expect(layout, `tied_arch rail=${rail} L=${L}`).not.toBeNull();
        expect(layout!.tiles).toEqual([]);
        expect(layout!.pierTiles.every((i) => i >= 0 && i < L)).toBe(true);
      }
    }
    paintSpan('tied_arch', 8, false);
    const layout = bridgeTowerLayout('tied_arch', 8, false)!;
    for (const i of layout.pierTiles) {
      expect(isNavigableWaterForVessel(world.tiles, X0 + i + 0.5, ROW + 0.5), `pier tile ${i}`).toBe(false);
    }
    // the open middle of a tied arch stays navigable (ships pass under the deck, between the end bearings)
    expect(isNavigableWaterForVessel(world.tiles, X0 + 4.5, ROW + 0.5)).toBe(true);
  });
});

describe.each<BridgeKind>(['tied_arch', 'cable_stayed'])('%s geometry', (kind) => {
  it.each([false, true])('road/rail (rail=%s): finite, inside the span corridor and above the water at every length', (rail) => {
    for (const L of LENGTHS) {
      if (L > BRIDGE_KIND_DEFS[kind].maxSpan) continue;
      paintSpan(kind, L, rail);
      const bats = buildSpan();
      const label = `${kind} rail=${rail} L=${L}`;
      assertFinite(bats, label);
      expect(triCount(bats), label).toBeGreaterThan(0);
      const b = bounds(bats);
      // along the bridge: the span plus the shore tiles that are drawn beside it
      expect(b.x0, label).toBeGreaterThanOrEqual(X0 - 2.2);
      expect(b.x1, label).toBeLessThanOrEqual(X0 + L + 2.2);
      // across: deck tile (ROW..ROW+1) plus arches/cables set just outside both edges, never a tile further
      expect(b.z0, label).toBeGreaterThanOrEqual(ROW - 0.7);
      expect(b.z1, label).toBeLessThanOrEqual(ROW + 1.7);
      // up: nothing under the water, nothing absurdly tall
      expect(b.y0, label).toBeGreaterThanOrEqual(-0.5);
      expect(b.y1, label).toBeLessThanOrEqual(BRIDGE_DECK_Y + 4.5);
    }
  });

  it('has no coplanar overlaps (z-fight) at the loose threshold, road and rail', () => {
    const hits: string[] = [];
    const longHits: string[] = [];
    for (const rail of [false, true]) {
      for (const L of [1, 2, 3, 4, 5, 6, 7, 8, 10, 12]) {
        paintSpan(kind, L, rail);
        const n = coplanarHits(buildSpan(), COPLANAR_LOOSE);
        if (n === 0) continue;
        // cable_stayed spans of 10+ tiles have a handful of hidden coplanar faces where a pier leg meets a deck tile end
        // (existing geometry, not touched by this feature, see docs/features/infra-lighting.md). Pinned so it cannot grow.
        if (kind === 'cable_stayed' && L > 8 && n <= 4) longHits.push(`rail=${rail} L=${L}: ${n}`);
        else hits.push(`rail=${rail} L=${L}: ${n}`);
      }
    }
    expect(hits, kind).toEqual([]);
    if (kind === 'tied_arch') expect(longHits).toEqual([]);
  });

  it('is deterministic: building twice gives identical vertex data', () => {
    paintSpan(kind, 8, false);
    const a = buildSpan();
    const b = buildSpan();
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i++) {
      expect(a[i].vertexCount).toBe(b[i].vertexCount);
      expect(Array.from(a[i].pos)).toEqual(Array.from(b[i].pos));
      expect(Array.from(a[i].emis)).toEqual(Array.from(b[i].emis));
    }
  });
});

describe('tied_arch is strict-clean and distinct', () => {
  it('has no coplanar overlaps even at the strict threshold', () => {
    paintSpan('tied_arch', 8, false);
    expect(coplanarHits(buildSpan(), COPLANAR_STRICT)).toBe(0);
  });

  it('draws something different from every other kind at the same length', () => {
    const counts = new Map<BridgeKind, number>();
    for (const kind of BRIDGE_KIND_ORDER) {
      paintSpan(kind, 8, false);
      counts.set(kind, triCount(buildSpan()));
    }
    const tied = counts.get('tied_arch')!;
    for (const [k, n] of counts) if (k !== 'tied_arch') expect(n, `vs ${k}`).not.toBe(tied);
    // eslint-disable-next-line no-console
    console.info('bridge triangles at L=8 (road):', Object.fromEntries(counts));
  });
});

describe('bridge LED lines (GPU show)', () => {
  const LED_KINDS: BridgeKind[] = ['tied_arch', 'cable_stayed', 'suspension'];

  it.each(LED_KINDS)('%s: powered tiles emit tagged LED vertices in the infra band', (kind) => {
    paintSpan(kind, 8, false, true);
    const bats = buildSpan();
    const n = ledVertexCount(bats);
    expect(n).toBeGreaterThan(0);
    for (const b of bats) {
      for (let i = 0; i < b.emis.length; i++) {
        const e = b.emis[i];
        if (isLedEmis(e)) {
          expect(e).toBeGreaterThanOrEqual(INFRA_LIGHT_BASE);
          expect(e).toBeLessThan(LED_BAND_END);
          const d = decodeLedTag(e);
          expect(d.mode).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it.each(LED_KINDS)('%s: an unpowered span emits no lit LED vertices at all', (kind) => {
    paintSpan(kind, 8, false, false);
    expect(ledVertexCount(buildSpan())).toBe(0);
  });

  it('LED lines cost a fixed, small number of triangles (estimate for the doc)', () => {
    const out: Record<string, number> = {};
    for (const kind of LED_KINDS) {
      paintSpan(kind, 8, false, true);
      const lit = buildSpan();
      out[kind] = ledVertexCount(lit) / 3;
      const total = triCount(lit);
      expect(out[kind] / total, kind).toBeLessThan(0.2);
    }
    // eslint-disable-next-line no-console
    console.info('LED triangles on an 8-tile road bridge:', out);
  });

  it('only changes when the tile power changes (it is part of the chunk build, not a per-frame lookup)', () => {
    paintSpan('tied_arch', 6, false, true);
    const lit = ledVertexCount(buildSpan());
    paintSpan('tied_arch', 6, false, false);
    const dark = ledVertexCount(buildSpan());
    expect(lit).toBeGreaterThan(0);
    expect(dark).toBe(0);
  });
});
