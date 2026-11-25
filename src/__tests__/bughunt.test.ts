import { describe, expect, it } from 'vitest';
import { centerCameraOnTile, screenToTileElevated, tileToScreenElevated } from '../render/isoMath.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { ELEV_UNIT } from '../render3d/coords3d.ts';
import { surfaceViewTileCorners } from '../render3d/renderer3d.ts';
import { terrainSurfaceHeightAt } from '../render3d/terrainField.ts';
import { WorldState } from '../sim/engine.ts';
import { PedestrianManager } from '../render3d/dynamic/pedestrians.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { TILE_H, type CameraRotation, type CameraState } from '../types.ts';

let cachedWorld: WorldState | null = null;
function baseWorld(): WorldState {
  if (!cachedWorld) cachedWorld = new WorldState('living_pantheon', 2026);
  const w = new WorldState('living_pantheon', 2026, true);
  w.restoreFromSnapshot(cachedWorld.toSnapshot(), true);
  for (const c of w.civs) c.autoBuild = false;
  return w;
}

function makeMountain(world: WorldState, cx: number, cy: number, r: number): void {
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      const t = world.tiles[y][x];
      const d = Math.max(Math.abs(x - cx), Math.abs(y - cy));
      t.terrain = d <= 2 ? 'mountain' : 'hill';
      t.elevation = (d <= 2 ? 4 : d <= 4 ? 3 : 2) as 2 | 3 | 4;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = null;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.isTunnel = undefined;
      t.tunnelTube = undefined;
    }
  }
  world.markAllRenderDirty();
}

describe('bughunt: 3D picking on relief-lifted hills', () => {
  it('surfaceViewTileCorners lets screenToTileElevated pick the tile actually rendered under the cursor', () => {
    const world = baseWorld();
    const cx = 140;
    const cy = 140;
    makeMountain(world, cx, cy, 6);
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    for (const rot of [0, 1, 2, 3] as CameraRotation[]) {
      const cam: CameraState = { x: 0, y: 0, zoom: 1.2, rotation: rot } as CameraState;
      centerCameraOnTile(cam, cx, cy);
      const vw = 1200;
      const vh = 800;
      let wrongLinear = 0;
      for (let ty = cy - 2; ty <= cy + 2; ty++) {
        for (let tx = cx - 2; tx <= cx + 2; tx++) {
          // Rendered surface height at the tile centre, in elevation levels.
          const hLevels = terrainSurfaceHeightAt(mesh, world.tiles, tx + 0.5, ty + 0.5) / ELEV_UNIT;
          const top = tileToScreenElevated(tx, ty, hLevels, cam, vw, vh);
          const sx = top.x;
          const sy = top.y + (TILE_H * cam.zoom) / 2;
          const picked = screenToTileElevated(sx, sy, world.tiles, cam, vw, vh, mesh, (tiles, x, y, r) =>
            surfaceViewTileCorners(mesh, tiles, x, y, r)
          );
          expect(picked, `rot ${rot} tile ${tx},${ty}`).toEqual({ tx, ty });
          const linear = screenToTileElevated(sx, sy, world.tiles, cam, vw, vh, mesh);
          if (linear.tx !== tx || linear.ty !== ty) wrongLinear++;
        }
      }
      // Documents the original bug: linear (unlifted) corners mis-pick on the lifted summit.
      expect(wrongLinear, `rot ${rot}`).toBeGreaterThan(0);
    }
  });
});

describe('bughunt: miracle highlight fade uses wall-clock time', () => {
  it('stepRealtime(simDt, realDt) decays highlights by real time at 4× sim speed', () => {
    const world = baseWorld();
    world.miracleHighlights = [
      { id: 1, kind: 'rain_cloud', x: 50, y: 50, radius: 3, color: '#38bdf8', timer: 1.8, maxDuration: 1.8 },
    ];
    // 0.5 s of wall-clock at ultra speed = 1.8 s of sim time
    world.stepRealtime(0.5 * 3.6, 0.5);
    expect(world.miracleHighlights).toHaveLength(1);
    expect(world.miracleHighlights[0].timer).toBeCloseTo(1.3, 5);
    // Default (no visualDt) keeps the old contract: decays by sim dt
    world.stepRealtime(1.5);
    expect(world.miracleHighlights).toHaveLength(0);
  });
});

describe('bughunt: legacy 192² save migrates onto the 256² map', () => {
  it('embeds tiles centred and shifts civ/unit coordinates by the same offset', () => {
    const world = baseWorld();
    const snap = world.toSnapshot();
    const OLD = 192;
    const off0 = 48; // crop origin in the current map
    const tiles = [];
    for (let y = 0; y < OLD; y++) {
      const row = [];
      for (let x = 0; x < OLD; x++) {
        const t = { ...snap.tiles[y + off0][x + off0], x, y, multiTileOrigin: null, multiTileSize: null };
        row.push(t);
      }
      tiles.push(row);
    }
    const legacy = {
      ...snap,
      tiles,
      civs: snap.civs.map((c) => ({ ...c, capital: { x: 10, y: 20 }, cities: [{ x: 10, y: 20 }], rallyPoint: null })),
      units: [],
      weather: [],
      transitLines: [],
      invasions: [],
    };
    const restored = WorldState.deserialize(JSON.stringify(legacy));
    const shift = (256 - OLD) / 2;
    expect(restored.tiles.length).toBe(256);
    expect(restored.tiles[5 + shift][7 + shift].terrain).toBe(tiles[5][7].terrain);
    expect(restored.tiles[5 + shift][7 + shift].x).toBe(7 + shift);
    for (const c of restored.civs) {
      if (c.capital) expect(c.capital).toEqual({ x: 10 + shift, y: 20 + shift });
    }
  }, 60000);
});

describe('bughunt: ambient pedestrians do not rescan the whole map on every sim tick', () => {
  it('throttles same-world rebuilds to once per 2.5 s but rebuilds immediately on world switch', () => {
    const world = baseWorld();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const pm = new PedestrianManager();
    const em = { emitVehicle() {} } as unknown as DynamicEmitter;
    let scans = 0;
    const spyState = () => (pm as unknown as { lastAmbientRebuildSec: number }).lastAmbientRebuildSec;
    pm.update(world, mesh, 1 / 60, 10, 0, 144, 144, 40, em);
    let last = spyState();
    const bump = (t: number) => {
      world.markTileDirty(100, 100);
      pm.update(world, mesh, 1 / 60, t, 0, 144, 144, 40, em);
      if (spyState() !== last) { scans++; last = spyState(); }
    };
    bump(10.5);
    bump(11.0);
    bump(12.0);
    expect(scans).toBe(0);
    bump(12.6);
    expect(scans).toBe(1);
    const other = baseWorld();
    pm.update(other, mesh, 1 / 60, 12.7, 0, 144, 144, 40, em);
    expect(spyState()).toBe(12.7);
  });
});

describe('bughunt: 288² saves from the previous map size are centre-cropped onto the 256² map', () => {
  it('keeps the centre, shifts coordinates and drops units outside the crop', () => {
    const world = baseWorld();
    const snap = world.toSnapshot();
    const OLD = 288;
    const N = snap.tiles.length; // 256
    const pad = (OLD - N) / 2; // 16
    const tiles = [];
    for (let y = 0; y < OLD; y++) {
      const row = [];
      for (let x = 0; x < OLD; x++) {
        const sx = Math.min(N - 1, Math.max(0, x - pad));
        const sy = Math.min(N - 1, Math.max(0, y - pad));
        row.push({ ...snap.tiles[sy][sx], x, y, multiTileOrigin: null, multiTileSize: null });
      }
      tiles.push(row);
    }
    const unit = snap.units[0];
    const legacy = {
      ...snap,
      tiles,
      civs: snap.civs.map((c) => ({ ...c, capital: { x: 150, y: 140 }, cities: [{ x: 150, y: 140 }], rallyPoint: null })),
      units: unit
        ? [
            { ...unit, id: 900001, x: 150, y: 140, tx: 150, ty: 140, homeX: 150, homeY: 140 },
            { ...unit, id: 900002, x: 3, y: 3, tx: 3, ty: 3, homeX: 3, homeY: 3 },
          ]
        : [],
      weather: [],
      transitLines: [],
      invasions: [],
    };
    const restored = WorldState.deserialize(JSON.stringify(legacy));
    expect(restored.tiles.length).toBe(N);
    expect(restored.tiles[0].length).toBe(N);
    expect(restored.tiles[100][120].terrain).toBe(tiles[100 + pad][120 + pad].terrain);
    expect(restored.tiles[100][120].x).toBe(120);
    for (const c of restored.civs) {
      if (c.capital) expect(c.capital).toEqual({ x: 150 - pad, y: 140 - pad });
    }
    if (unit) {
      expect(restored.units.some((u) => u.id === 900002)).toBe(false);
    }
  }, 60000);
});
