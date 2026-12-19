import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { WorldState } from '../sim/engine.ts';
import { SEAPORT_OVERLAP_REASON, collectSeaportComplexes, refreshCivSeaport, seaportPieceOverlap } from '../sim/seaport.ts';
import { computeSeaportExportReport, findCargoShipTargets, findCruiseShipTargets } from '../sim/maritime.ts';
import { evaluateCivTourism } from '../sim/tourism.ts';
import { isStage1ExtractorOrPort, isStage2LogisticsBuffer } from '../sim/supplyChain.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { seaportInspectorHtml } from '../ui/seaportInspector.ts';
import { getMultiTileSize } from '../sim/constants.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import type { Tile } from '../types.ts';

function makeShoreWorld(): WorldState {
  const w = new WorldState('living_pantheon', 202, false, { rivals: false });
  w.infiniteMana = true;
  const civ = w.getChosenCiv()!;
  civ.era = 2;

  for (let y = 14; y <= 34; y++) {
    for (let x = 14; x <= 34; x++) {
      const t = w.tiles[y][x];
      t.terrain = y >= 24 ? 'water' : 'grass';
      t.elevation = y >= 24 ? 0 : 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = civ.id;
      t.powered = true;
      t.watered = true;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.underCanal = undefined;
    }
  }
  // Nuclear plant at (16,16) so powered grid stays live when applyToolToTiles refreshes utilities
  w.tiles[16][16].structure = 'nuclear_plant';
  w.tiles[16][16].buildProgress = 100;
  w.tiles[16][16].powered = true;
  w.tiles[23][20].structure = 'road';
  w.tiles[23][20].buildProgress = 100;
  w.tiles[22][20].structure = 'road';
  w.tiles[22][20].buildProgress = 100;
  w.tiles[20][22].structure = 'rail_track';
  w.tiles[20][22].buildProgress = 100;
  return w;
}

function ownedTilesOf(w: WorldState, civId: number): Tile[] {
  const out: Tile[] = [];
  for (const row of w.tiles) {
    for (const t of row) {
      if (t.ownerCivId === civId) out.push(t);
    }
  }
  return out;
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

describe('Modular Seaports & Container Terminals', () => {
  it('progresses cleanly from Tier 0 -> Tier 1 -> Tier 2 -> Tier 3 and prevents piece overlap', () => {
    const w = makeShoreWorld();
    const civ = w.getChosenCiv()!;

    // Tier 0 initially
    expect(collectSeaportComplexes(w.tiles, civ.id)).toHaveLength(0);

    // Place first 2x1 Cargo Quay along shoreline (y=23 borders water y=24) paired with road at (20,22)
    w.activeDecreeRotation = 0;
    const rQuay1 = w.applyToolToTiles('civ_cargo_quay', [{ x: 21, y: 23 }]);
    expect(rQuay1.appliedCount).toBe(1);
    expect(w.tiles[23][21].structure).toBe('cargo_quay');
    expect(w.tiles[23][22].structure).toBe('cargo_quay');
    for (const t of [w.tiles[23][21], w.tiles[23][22]]) {
      t.powered = true;
      t.buildProgress = 100;
    }

    let complexes = collectSeaportComplexes(w.tiles, civ.id);
    expect(complexes).toHaveLength(1);
    expect(complexes[0].tier).toBe(1);

    // Overlap guard: gantry_crane cannot overwrite existing cargo_quay
    expect(seaportPieceOverlap('gantry_crane', 'cargo_quay')).toBe(true);
    const rOverlap = w.applyToolToTiles('civ_gantry_crane', [{ x: 21, y: 23 }]);
    expect(rOverlap.appliedCount).toBe(0);
    const overlapPreview = w.previewToolDetails('civ_gantry_crane', [{ x: 21, y: 23 }]);
    expect(overlapPreview.label).toBe(SEAPORT_OVERLAP_REASON);

    // Place Gantry Crane + Container Yard -> Tier 2 (at y=21 so 1x2 or 2x1 clears cargo_quay)
    const rCrane1 = w.applyToolToTiles('civ_gantry_crane', [{ x: 23, y: 23 }]);
    expect(rCrane1.appliedCount).toBe(1);
    const rYard = w.applyToolToTiles('civ_container_yard', [{ x: 21, y: 21 }]);
    expect(rYard.reason, rYard.reason).toBeUndefined();
    expect(rYard.appliedCount).toBe(1);
    for (const c of [
      { x: 23, y: 23 },
      { x: 21, y: 21 },
      { x: 22, y: 21 },
      { x: 21, y: 22 },
    ]) {
      w.tiles[c.y][c.x].powered = true;
      w.tiles[c.y][c.x].buildProgress = 100;
    }

    for (const row of w.tiles) {
      for (const t of row) {
        if (t.structure !== 'none') {
          t.powered = true;
          t.buildProgress = 100;
        }
      }
    }

    complexes = collectSeaportComplexes(w.tiles, civ.id);
    expect(complexes[0].tier).toBe(2);

    // Add 2nd Cargo Quay, 2nd Gantry Crane, and Rail Transfer Yard -> Tier 3 Intermodal Megaport
    w.activeDecreeRotation = 0;
    const rQuay2 = w.applyToolToTiles('civ_cargo_quay', [{ x: 24, y: 23 }]);
    expect(rQuay2.appliedCount).toBe(1);
    const rCrane2 = w.applyToolToTiles('civ_gantry_crane', [{ x: 26, y: 23 }]);
    expect(rCrane2.appliedCount).toBe(1);
    const rRailYard = w.applyToolToTiles('civ_rail_transfer_yard', [{ x: 23, y: 21 }]);
    expect(rRailYard.appliedCount).toBe(1);
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.structure !== 'none') {
          t.powered = true;
          t.buildProgress = 100;
        }
      }
    }

    const summary = refreshCivSeaport(civ, w.tiles, ownedTilesOf(w, civ.id));
    expect(summary.tier).toBe(3);
    expect(summary.cargoQuays).toBe(2);
    expect(summary.gantryCranes).toBe(2);
    expect(summary.railTransferYards).toBe(1);
    expect(summary.containerYards).toBe(1);
    expect(summary.exportCapacityBonus).toBeGreaterThan(60);

    // Inspector HTML shows Tier 3 and checklists
    const html = seaportInspectorHtml(w.tiles, w.tiles[23][21]);
    expect(html).toContain('data-seaport-tier="3"');
    expect(html).toContain('Intermodal Megaport');
  });

  it('integrates cargo_quay, rail_transfer_yard, cruise_pier and berthing cargo_ship into sim', () => {
    const w = makeShoreWorld();
    const civ = w.getChosenCiv()!;
    w.activeDecreeRotation = 0;
    w.applyToolToTiles('civ_cargo_quay', [{ x: 21, y: 23 }]);
    w.applyToolToTiles('civ_rail_transfer_yard', [{ x: 21, y: 21 }]);
    w.applyToolToTiles('civ_cruise_pier', [{ x: 24, y: 23 }]);
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.structure !== 'none') {
          t.powered = true;
          t.buildProgress = 100;
        }
      }
    }
    refreshCivSeaport(civ, w.tiles, ownedTilesOf(w, civ.id));

    expect(isStage1ExtractorOrPort('cargo_quay')).toBe(true);
    expect(isStage2LogisticsBuffer('rail_transfer_yard')).toBe(true);

    const exportReport = computeSeaportExportReport(w, civ, 120, 40, 1.0);
    expect(exportReport.activeSeaports).toBeGreaterThanOrEqual(1);
    expect(exportReport.exportedGoods).toBeGreaterThan(0);

    // Open water edge at y=34 -> findCargoShipTargets & findCruiseShipTargets find exits
    expect(findCargoShipTargets(w, civ.id, { x: 21, y: 23 }).length).toBeGreaterThan(0);
    expect(findCruiseShipTargets(w.tiles, 24, 23, civ.id, w.civs).length).toBeGreaterThan(0);

    const tour = evaluateCivTourism(w, civ, {
      ownedTiles: ownedTilesOf(w, civ.id),
      borderConnections: [{ id: 'sea_s', side: 'S', civId: civ.id, kind: 'sea', x: 24, y: 34 }],
      transitLines: w.transitLines,
      ferryLinesCount: 0,
      avgCrime: 5,
    });
    expect(tour.arrivalsByGateway.cruise).toBeGreaterThan(0);

    // Cargo ship returning home to cargo_quay enters berthTimer loading dwell
    const ship = w.spawnUnit({
      role: 'cargo_ship',
      civId: civ.id,
      x: 21.5,
      y: 24.5,
      tx: 21.5,
      ty: 24.5,
      state: 'return',
      homeX: 21,
      homeY: 23,
      railDestX: 21,
      railDestY: 24,
      carryType: 'none',
      carryAmount: 0,
      hp: 150,
      maxHp: 150,
      attack: 0,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 0,
    });
    stepUnitsRealtime(w, 0.1);
    expect(ship.hp).toBeGreaterThan(0);
    expect(ship.berthTimer ?? 0).toBeGreaterThan(0);
  });

  it('builds finite non-empty 3D geometry for all 5 modular seaport pieces', () => {
    const w = makeShoreWorld();
    const civ = w.getChosenCiv()!;
    w.activeDecreeRotation = 0;
    w.applyToolToTiles('civ_cargo_quay', [{ x: 18, y: 23 }]);
    w.applyToolToTiles('civ_gantry_crane', [{ x: 20, y: 23 }]);
    w.applyToolToTiles('civ_container_yard', [{ x: 18, y: 22 }]);
    w.applyToolToTiles('civ_rail_transfer_yard', [{ x: 22, y: 21 }]);
    w.applyToolToTiles('civ_cruise_pier', [{ x: 24, y: 23 }]);
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.structure !== 'none') {
          t.ownerCivId = civ.id;
          t.powered = true;
          t.buildProgress = 100;
        }
      }
    }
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
    buildBuildingsChunk(ctx);

    const pos = batches.solid.pos;
    expect(pos.length).toBeGreaterThan(100);
    for (let i = 0; i < pos.length; i++) {
      expect(Number.isFinite(pos[i])).toBe(true);
    }
    // Check getMultiTileSize for pieces
    expect(getMultiTileSize(w.tiles[23][24])).toEqual({ w: 2, h: 1 });
    expect(getMultiTileSize(w.tiles[21][22])).toEqual({ w: 2, h: 2 });
  });

  it('keeps modular complex active on secondary operating quay and renders Cruise Pier Terminal inspector', () => {
    const w = makeShoreWorld();
    const civ = w.getChosenCiv()!;
    w.activeDecreeRotation = 0;
    w.applyToolToTiles('civ_cargo_quay', [{ x: 18, y: 23 }]);
    w.applyToolToTiles('civ_cargo_quay', [{ x: 20, y: 23 }]);
    for (let dx = 0; dx < 2; dx++) {
      w.tiles[23][18 + dx].powered = false;
      w.tiles[23][18 + dx].buildProgress = 100;
      w.tiles[23][20 + dx].powered = true;
      w.tiles[23][20 + dx].buildProgress = 100;
    }

    const complexes = collectSeaportComplexes(w.tiles, civ.id, ownedTilesOf(w, civ.id));
    expect(complexes).toHaveLength(1);
    expect(complexes[0].kind).toBe('modular');
    expect(complexes[0].tier).toBeGreaterThanOrEqual(1);
    expect(complexes[0].powered).toBe(true);
    expect(complexes[0].quayOk).toBe(true);

    // Standalone cruise pier inspector
    const cw = makeShoreWorld();
    const cciv = cw.getChosenCiv()!;
    cw.activeDecreeRotation = 0;
    cw.applyToolToTiles('civ_cruise_pier', [{ x: 24, y: 23 }]);
    cw.tiles[23][24].powered = true;
    cw.tiles[23][24].buildProgress = 100;
    cw.tiles[23][25].powered = true;
    cw.tiles[23][25].buildProgress = 100;
    const cruiseComplexes = collectSeaportComplexes(cw.tiles, cciv.id, ownedTilesOf(cw, cciv.id));
    expect(cruiseComplexes).toHaveLength(1);
    expect(cruiseComplexes[0].kind).toBe('cruise_pier');
    const html = seaportInspectorHtml(cw.tiles, cw.tiles[23][24]);
    expect(html).toContain('Cruise Pier Terminal');
    expect(html).toContain('Tourism Pier');
    expect(html).not.toContain('Gantry Cranes');
    expect(html).not.toContain('Cargo Quays');
  });
});
