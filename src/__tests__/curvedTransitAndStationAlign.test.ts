import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { isElRailDeck } from '../sim/elRailRamps.ts';
import {
  resolveBuildingPlacementRot,
  resolveStationElevationMode,
  stationAcceptsRailFromDir,
} from '../sim/stationAlignment.ts';
import { getElRailCurveGeom, getSubwayCurveGeom } from '../types.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { CHUNK, HIGHWAY_DECK_H, tileBaseY } from '../render3d/coords3d.ts';
import { sampleWorldHeight } from '../render3d/dynamic/paths.ts';

function flatWorld(): WorldState {
  const w = new WorldState('archipelago_realms', 99);
  w.infiniteMana = true;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.autoBuild = false;
  for (let y = 16; y < 80; y++) {
    for (let x = 16; x < 80; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.subwayTunnel = false;
      t.subwayCurveGeom = undefined;
      t.subwayDiagEdges = undefined;
      t.buildingRot = undefined;
    }
  }
  return w;
}

describe('Curved transit corridors, station rotation & automatic elevated hubs', () => {
  it('exposes explicit Curve and Rotate controls in #flyout-transit in index.html', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      readFileSync(filePath: string, encoding: string): string;
    };
    const html = fsMod.readFileSync(new URL('../../index.html', import.meta.url).pathname, 'utf-8');
    const transitMatch = html.match(/id="flyout-transit"[\s\S]*?<!-- Flyout: Utilities/);
    expect(transitMatch).not.toBeNull();
    expect(transitMatch![0]).toContain('id="btn-flyout-transit-curve"');
    expect(transitMatch![0]).toContain('id="btn-flyout-transit-rotate"');
  });

  it('plans, applies, isolates, and round-trips curved Elevated Rail and curved Subway lines', () => {
    const w = flatWorld();

    // Lay a curved road first on (30,30)->(36,36), then lay curved el_rail & curved subway crossing it
    const roadPlan = w.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 28, y: 32 },
      control: { x: 33, y: 30 },
      end: { x: 38, y: 35 },
      snap: false,
    });
    expect(roadPlan.valid).toBe(true);
    expect(w.applyCorridorPlan(roadPlan, { tool: 'civ_road' }).appliedCount).toBeGreaterThan(0);

    const elPlan = w.planCorridor({
      tool: 'civ_el_rail',
      mode: 'curve',
      start: { x: 28, y: 38 },
      control: { x: 34, y: 32 },
      end: { x: 40, y: 38 },
      snap: false,
    });
    expect(elPlan.valid).toBe(true);
    expect(elPlan.mode).toBe('curve');
    expect(w.applyCorridorPlan(elPlan, { tool: 'civ_el_rail' }).appliedCount).toBeGreaterThan(0);
    const elCurvedCount = elPlan.coords.filter((c) => Boolean(getElRailCurveGeom(w.tiles[c.y][c.x]))).length;
    expect(elCurvedCount).toBeGreaterThan(0);

    const subPlan = w.planCorridor({
      tool: 'civ_subway',
      mode: 'curve',
      start: { x: 26, y: 42 },
      control: { x: 33, y: 46 },
      end: { x: 40, y: 42 },
      snap: false,
    });
    expect(subPlan.valid).toBe(true);
    expect(subPlan.mode).toBe('curve');
    expect(w.applyCorridorPlan(subPlan, { tool: 'civ_subway' }).appliedCount).toBeGreaterThan(0);
    const subCurvedCount = subPlan.coords.filter((c) => Boolean(getSubwayCurveGeom(w.tiles[c.y][c.x]))).length;
    expect(subCurvedCount).toBeGreaterThan(0);

    // Save/load preserves isolated el_rail & subway curve geometry
    const loaded = WorldState.deserialize(w.serialize());
    const loadedElCurved = elPlan.coords.filter((c) => Boolean(getElRailCurveGeom(loaded.tiles[c.y][c.x]))).length;
    const loadedSubCurved = subPlan.coords.filter((c) => Boolean(getSubwayCurveGeom(loaded.tiles[c.y][c.x]))).length;
    expect(loadedElCurved).toBe(elCurvedCount);
    expect(loadedSubCurved).toBe(subCurvedCount);
  });

  it('auto-aligns stations to tracks, enforces axis-locked rail sockets, and auto-elevates stations/freight/portals placed onto el_rail viaducts', () => {
    const w = flatWorld();

    // Build an E-W el_rail viaduct from x=30..44 at y=40
    const elCoords = Array.from({ length: 15 }, (_, i) => ({ x: 30 + i, y: 40 }));
    expect(w.applyToolToTiles('civ_el_rail', elCoords).appliedCount).toBe(15);

    // Place a normal train_station DIRECTLY onto the el_rail viaduct at (37, 40)
    w.resetActiveDecreeRotation();
    expect(w.applyToolToTiles('civ_train_station', [{ x: 37, y: 40 }]).appliedCount).toBe(1);
    const stTile = w.tiles[40][37];
    expect(stTile.structure).toBe('train_station');
    expect(stTile.elevatedDeck).toBeUndefined();
    expect(isElRailDeck(w.tiles[40][36])).toBe(true);
    expect(isElRailDeck(w.tiles[40][38])).toBe(true);

    // Auto-oriented E-W (rot 0 or 2), accepting East (1) & West (3) only, never North (2) or South (0)
    const autoRot = resolveBuildingPlacementRot(w.tiles, 'train_station', 37, 40, 1, 1, null);
    expect(autoRot === 0 || autoRot === 2).toBe(true);
    expect(stationAcceptsRailFromDir(w.tiles, stTile, 1)).toBe(true);
    expect(stationAcceptsRailFromDir(w.tiles, stTile, 3)).toBe(true);
    expect(stationAcceptsRailFromDir(w.tiles, stTile, 0)).toBe(false);
    expect(stationAcceptsRailFromDir(w.tiles, stTile, 2)).toBe(false);
    expect(resolveStationElevationMode(w.tiles, 37, 40, 1, 1)).toBe('elevated');

    // Place a freight_depot directly onto the el_rail viaduct at (33..34, 40)
    expect(w.applyToolToTiles('civ_freight_depot', [{ x: 33, y: 40 }]).appliedCount).toBe(1);
    expect(w.tiles[40][33].structure).toBe('freight_depot');
    expect(resolveStationElevationMode(w.tiles, 33, 40, 2, 1)).toBe('elevated');

    // Place a transit_portal at the end (44, 40) facing the viaduct -> elevated portal mode
    w.activeDecreeRotation = 3; // West (+V faces x=43 el_rail)
    expect(w.applyToolToTiles('civ_transit_portal', [{ x: 44, y: 40 }]).appliedCount).toBe(1);
    expect(resolveStationElevationMode(w.tiles, 44, 40, 1, 1)).toBe('elevated');

    // Verify dynamic rail height stays at elevated deck height (~HIGHWAY_DECK_H) through the elevated station
    evaluateCitySystems(w);
    const mesh = new TerrainMeshCache();
    w.markAllRenderDirty();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const hs = sampleWorldHeight(mesh, w.tiles, 37.5, 40.5, 'rail');
    expect(hs.y).toBeCloseTo(tileBaseY(stTile) + HIGHWAY_DECK_H, 2);

    // Verify 3D buildings chunk builds cleanly with elevated station/freight/portal geometry
    const batches = {
      solid: new GeoBatch(),
      emissive: new GeoBatch(),
      glass: new GeoBatch(),
      metal: new GeoBatch(),
      ground: new GeoBatch(),
      water: new GeoBatch(),
    };
    buildBuildingsChunk({
      state: w,
      tiles: w.tiles,
      mesh,
      x0: 32,
      y0: 32,
      x1: 32 + CHUNK,
      y1: 32 + CHUNK,
      season: 'Summer',
      batches,
    });
    expect(batches.solid.pos.length).toBeGreaterThan(0);
    expect(batches.metal.pos.length).toBeGreaterThan(0);
  });
});
