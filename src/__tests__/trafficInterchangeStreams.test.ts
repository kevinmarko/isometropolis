/**
 * TrafficManager stream build for elevated 4x4 highway interchanges: flyover direction comes from the multi-tile
 * ORIGIN tile (like getCloverleafPaths), and an isolated interchange gets exactly one stream per carriageway (the
 * standalone fallback) while a continuing corridor gets exactly one (walked) stream per carriageway.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { TrafficManager } from '../render3d/dynamic/traffic.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE, type CardinalDir8 } from '../types.ts';

const OX = 40;
const OY = 40;

function arena(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  for (let y = 28; y < 62; y++) {
    for (let x = 28; x < 62; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.hasOverpass = undefined;
    }
  }
  return w;
}

/** Freestanding 4x4 elevated interchange; only the origin tile carries roadDir when `originOnly`. */
function placeInterchange(w: WorldState, dir: CardinalDir8, originOnly: boolean): void {
  for (let dy = 0; dy < 4; dy++) {
    for (let dx = 0; dx < 4; dx++) {
      const t = w.tiles[OY + dy][OX + dx];
      const isOrigin = dx === 0 && dy === 0;
      t.structure = 'highway_interchange';
      t.multiTileOrigin = { x: OX, y: OY };
      t.multiTileSize = { w: 4, h: 4 };
      t.roadDir = undefined;
      t.elevatedDeck = {
        kind: 'highway',
        interchangeId: OY * MAP_SIZE + OX,
        ...(isOrigin || !originOnly ? { roadDir: dir } : {}),
      };
    }
  }
}

function deckTile(w: WorldState, x: number, y: number, dir: CardinalDir8): void {
  const t = w.tiles[y][x];
  t.structure = 'road';
  t.roadStyle = 'highway_elevated';
  t.buildProgress = 100;
  t.elevatedDeck = { kind: 'highway', roadDir: dir };
}

/** Two-wide NS corridor into both ends of the interchange: col OX+1 southbound (4), col OX+2 northbound (0). */
function addNsCorridor(w: WorldState): void {
  for (const y of [OY - 3, OY - 2, OY - 1, OY + 4, OY + 5, OY + 6]) {
    deckTile(w, OX + 1, y, 4);
    deckTile(w, OX + 2, y, 0);
  }
}

/** Two-wide EW corridor: row OY+1 westbound (6), row OY+2 eastbound (2). */
function addEwCorridor(w: WorldState): void {
  for (const x of [OX - 3, OX - 2, OX - 1, OX + 4, OX + 5, OX + 6]) {
    deckTile(w, x, OY + 1, 6);
    deckTile(w, x, OY + 2, 2);
  }
}

/** Net travel sign (+1 = increasing coordinate along the flyover axis) of each distinct straight spline on `lane`. */
function carriagewaySigns(w: WorldState, axis: 'NS' | 'EW', lane: number): number[] {
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
  const tm = new TrafficManager();
  const emitter: DynamicEmitter = { emitVehicle() {}, emitWake() {}, emitTrailFromPoints() {}, emitLight() {} };
  tm.update(w, mesh, 0.05, 0, 0, OX + 2, OY + 2, 1000, emitter);
  const streams = (
    tm as unknown as {
      streams: Array<{ spline: { xs: ArrayLike<number>; zs: ArrayLike<number> }; layerHint: string; isRamp: boolean }>;
    }
  ).streams;
  const seen = new Map<unknown, number>();
  for (const s of streams) {
    if (s.layerHint !== 'elevated' || s.isRamp) continue;
    const along = axis === 'NS' ? s.spline.zs : s.spline.xs;
    const across = axis === 'NS' ? s.spline.xs : s.spline.zs;
    const base = axis === 'NS' ? OY : OX;
    const inside: number[] = [];
    let straight = true;
    for (let i = 0; i < along.length; i++) {
      if (along[i] < base - 0.5 || along[i] > base + 4.5) continue;
      inside.push(i);
      if (Math.abs(across[i] - lane) > 0.3) straight = false;
    }
    if (inside.length < 2 || !straight) continue;
    seen.set(s.spline, Math.sign(along[inside[inside.length - 1]] - along[inside[0]]));
  }
  return [...seen.values()];
}

describe('TrafficManager elevated 4x4 interchange flyover streams', () => {
  it('isolated NS interchange: exactly one stream per carriageway (no corridor + fallback duplicates)', () => {
    const w = arena();
    placeInterchange(w, 4, false);
    // Fallback carriageways sit at fcx -/+ 0.5 = OX + 1.5 / OX + 2.5
    const a = carriagewaySigns(w, 'NS', OX + 1.5);
    const b = carriagewaySigns(w, 'NS', OX + 2.5);
    expect(a.length).toBe(1);
    expect(b.length).toBe(1);
    expect(a[0]).not.toBe(b[0]);
  });

  it('isolated EW interchange: exactly one stream per carriageway', () => {
    const w = arena();
    placeInterchange(w, 2, false);
    const a = carriagewaySigns(w, 'EW', OY + 1.5);
    const b = carriagewaySigns(w, 'EW', OY + 2.5);
    expect(a.length).toBe(1);
    expect(b.length).toBe(1);
    expect(a[0]).not.toBe(b[0]);
  });

  it('NS corridor continuing through the interchange: one stream per carriageway, opposite directions', () => {
    const w = arena();
    placeInterchange(w, 4, false);
    addNsCorridor(w);
    const sb = carriagewaySigns(w, 'NS', OX + 1.5);
    const nb = carriagewaySigns(w, 'NS', OX + 2.5);
    expect(sb).toEqual([1]); // dir 4 = south = +z
    expect(nb).toEqual([-1]); // dir 0 = north = -z
  });

  it('EW interchange where only the origin tile has roadDir: lanes keep the origin direction through the flyover', () => {
    const w = arena();
    placeInterchange(w, 2, true);
    addEwCorridor(w);
    expect(carriagewaySigns(w, 'EW', OY + 1.5)).toEqual([-1]); // dir 6 = west = -x
    expect(carriagewaySigns(w, 'EW', OY + 2.5)).toEqual([1]); // dir 2 = east = +x
  });
});
