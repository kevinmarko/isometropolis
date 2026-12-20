import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { WorldState } from '../sim/engine.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import type { StructureType } from '../types.ts';

/** Land for x < 20 (elevation 1), shallow water for x >= 20, a deep-water column at x = 30. */
function makeWorld(withLinks = false): WorldState {
  const w = new WorldState('living_pantheon', 303, false, { rivals: false });
  w.infiniteMana = true;
  const civ = w.getChosenCiv()!;
  civ.era = 3;
  for (let y = 14; y <= 34; y++) {
    for (let x = 10; x <= 34; x++) {
      const t = w.tiles[y][x];
      const land = x < 20;
      t.terrain = land ? 'grass' : x === 30 ? 'deep_water' : 'water';
      t.elevation = land ? 1 : 0;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = civ.id;
      t.powered = true;
      t.watered = true;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  w.tiles[16][12].structure = 'nuclear_plant';
  w.tiles[16][12].buildProgress = 100;
  // Waterfront link rules: an arcade pier needs a road or boardwalk beside it and a berth needs shore or a boardwalk beside it.
  // Only the pier/berth cases ask for links (a road beside the shore end would also steer a 2x1 piece into a 1x2).
  if (withLinks) {
    for (const [x, y, st] of [[21, 22, 'shore_boardwalk'], [23, 22, 'shore_boardwalk'], [28, 26, 'shore_boardwalk']] as const) {
      w.tiles[y][x].structure = st;
      w.tiles[y][x].buildProgress = 100;
      w.tiles[y][x].ownerCivId = civ.id;
    }
  }
  return w;
}

function makeBatches(): ChunkBatches {
  return {
    ground: new GeoBatch(),
    solid: new GeoBatch(),
    metal: new GeoBatch(),
    glass: new GeoBatch(),
    emissive: new GeoBatch(),
    water: new GeoBatch(),
  };
}

describe('over-water placement for arcade piers and marina berths', () => {
  for (const tool of ['civ_marina_berth', 'civ_arcade_pier'] as const) {
    const st: StructureType = tool === 'civ_marina_berth' ? 'marina_berth' : 'arcade_pier';

    it(`${st} can stand half on shore and half on shallow water, and its chunk builds`, () => {
      const w = makeWorld(true);
      const r = w.applyToolToTiles(tool, [{ x: 19, y: 22 }]);
      expect(r.appliedCount).toBeGreaterThan(0);
      expect(w.tiles[22][19].structure).toBe(st);
      expect(w.tiles[22][20].structure).toBe(st);
      // the water tile keeps its water and elevation: nothing was filled in
      expect(w.tiles[22][20].elevation).toBe(0);
      expect(w.tiles[22][20].terrain).toBe('water');

      w.tiles[22][19].buildProgress = 100;
      w.tiles[22][20].buildProgress = 100;
      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion + 1);
      const batches = makeBatches();
      const ctx: ChunkBuildContext = {
        state: w,
        tiles: w.tiles,
        mesh,
        x0: CHUNK,
        y0: CHUNK,
        x1: CHUNK * 2,
        y1: CHUNK * 2,
        season: 'Summer',
        batches,
      };
      expect(() => buildBuildingsChunk(ctx)).not.toThrow();
      const pos = batches.solid.pos;
      expect(pos.length).toBeGreaterThan(30);
      for (let i = 0; i < pos.length; i++) expect(Number.isFinite(pos[i])).toBe(true);

      // the sim keeps running with a structure on a water tile
      expect(() => {
        for (let i = 0; i < 3; i++) w.stepWorldTick();
        stepUnitsRealtime(w, 0.1);
      }).not.toThrow();
    });

    it(`${st} can stand fully on shallow water but not on deep water`, () => {
      const w = makeWorld(true);
      expect(w.applyToolToTiles(tool, [{ x: 24, y: 22 }]).appliedCount).toBeGreaterThan(0);
      expect(w.tiles[22][24].structure).toBe(st);
      const deep = w.applyToolToTiles(tool, [{ x: 29, y: 26 }]); // (29,26) shallow + (30,26) deep
      expect(deep.appliedCount).toBe(0);
      expect(w.tiles[26][30].structure).toBe('none');
    });
  }

  it('yacht_club stays land-only', () => {
    const w = makeWorld();
    expect(w.applyToolToTiles('civ_yacht_club', [{ x: 19, y: 22 }]).appliedCount).toBe(0);
    expect(w.tiles[22][19].structure).toBe('none');
    expect(w.applyToolToTiles('civ_yacht_club', [{ x: 14, y: 22 }]).appliedCount).toBeGreaterThan(0);
  });

  it('other multi-tile pieces still need one flat elevation', () => {
    const w = makeWorld();
    expect(w.applyToolToTiles('civ_reserve_lodge', [{ x: 19, y: 22 }]).appliedCount).toBe(0);
  });
});
