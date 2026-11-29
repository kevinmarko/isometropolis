import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine';
import { centerCameraOnTile, screenToTileElevated, tileToScreenElevated } from '../render/isoMath.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { BRIDGE_DECK_Y, ELEV_UNIT, HIGHWAY_DECK_H } from '../render3d/coords3d.ts';
import { surfaceViewTileCorners } from '../render3d/renderer3d.ts';
import { TILE_H, type CameraRotation, type CameraState } from '../types.ts';

function setup(autoBuild = false, waterCols = [2, 3, 4]) {
  const world = new WorldState('living_pantheon', 2026);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = autoBuild;
  civ.era = 2;
  const sx = 34;
  const sy = 52;
  for (let yy = sy - 3; yy <= sy + 3; yy++) {
    for (let xx = sx - 1; xx <= sx + 8; xx++) {
      const t = world.tiles[yy][xx];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = civ.id;
    }
  }
  for (const c of waterCols) {
    world.tiles[sy][sx + c].elevation = 0;
    world.tiles[sy][sx + c].terrain = 'water';
  }
  const line = Array.from({ length: 7 }, (_, i) => ({ x: sx + i, y: sy }));
  world.applyToolToTiles('civ_road', line);
  return { world, civ, sx, sy, line };
}


function pickDeckCentres(deckH: number, mark: (w: WorldState, x: number, y: number) => void): string[] {
  const { world, sx, sy } = setup(false, [2, 3, 4]);
  for (let xx = sx; xx <= sx + 6; xx++) mark(world, xx, sy);
  world.markAllRenderDirty();
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const bad: string[] = [];
  for (const rot of [0, 1, 2, 3] as CameraRotation[]) {
    const cam = { x: 0, y: 0, zoom: 1.2, rotation: rot } as CameraState;
    centerCameraOnTile(cam, sx + 3, sy);
    const vw = 1200;
    const vh = 800;
    for (const xx of [sx + 2, sx + 3, sx + 4]) {
      // Where the 3D renderer draws the deck's centre: tile centre lifted by the deck height.
      const top = tileToScreenElevated(xx, sy, deckH / ELEV_UNIT, cam, vw, vh);
      const px = top.x;
      const py = top.y + (TILE_H * cam.zoom) / 2;
      const got = screenToTileElevated(px, py, world.tiles, cam, vw, vh, mesh, (t, x, y, r) =>
        surfaceViewTileCorners(mesh, t, x, y, r)
      );
      if (got.tx !== xx || got.ty !== sy) bad.push(`rot${rot} deck ${xx},${sy} picked ${got.tx},${got.ty}`);
    }
  }
  return bad;
}

describe('pointer picking on raised decks (3D, main.ts pickTileAtScreen -> screenToTileElevated)', () => {
  // Root cause: isoMath.ts screenToTileElevated tests each tile's footprint at t.elevation / ground corners only.
  // Neither the cornerProvider (renderer3d surfaceViewTileCorners) nor the mesh knows BRIDGE_DECK_Y (0.42) or
  // HIGHWAY_DECK_H (0.58) so a raised deck is never hit; the click lands on the water/ground tile behind it.
  it('clicking a raised bridge deck picks the bridge tile', () => {
    const bad = pickDeckCentres(BRIDGE_DECK_Y, (w, x, y) => {
      if (w.tiles[y][x].elevation === 0) w.tiles[y][x].structure = 'bridge';
    });
    expect(bad).toEqual([]);
  });
  it('clicking an elevated highway deck picks the deck tile', () => {
    const bad = pickDeckCentres(HIGHWAY_DECK_H, (w, x, y) => {
      w.tiles[y][x].elevatedDeck = { kind: 'highway', roadDir: 2, partnerOffset: { x: 0, y: 1 } };
    });
    expect(bad).toEqual([]);
  });
});

