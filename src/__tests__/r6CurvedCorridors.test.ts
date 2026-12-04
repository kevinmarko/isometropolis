import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { buildCurvePreviewGeometry } from '../render3d/curvePreview3d.ts';
import { expandCurveTilePoints } from '../render3d/dynamic/paths.ts';
import { TrafficManager } from '../render3d/dynamic/traffic.ts';
import { SPLINE_TILE_FIELDS, TransitManager } from '../render3d/dynamic/transit.ts';
import type { ArchetypeId, DynamicEmitter } from '../render3d/dynamic/types.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { tileSig } from '../render3d/renderer3d.ts';
import { emitBridgeTile } from '../render3d/roads/bridges.ts';
import { RAIL_HEAD_Y, railHeadLiftAt } from '../render3d/roads/railGeom.ts';
import { buildRoadSpline, getBridgeSpanInfo, getRoadDeckHeightAt, surfaceRoadYAt } from '../render3d/roads/splines.ts';
import { emitSurfaceRoadTile } from '../render3d/roads/surfaceRoads.ts';
import { emitTramwayTile } from '../render3d/roads/tramway.ts';
import { emitRailTrackTile, emitTunnelPortalTile } from '../render3d/roads/tunnelsRail.ts';
import { evaluateCitySystems, isPavedSlabTile } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { findRailRoute } from '../sim/railRouting.ts';
import { withCanonicalTileShape } from '../sim/tileShape.ts';
import { findCarRoute } from '../sim/trafficSolver.ts';
import { type CurveTileGeom, type Tile, type TransitLine, getRailCurveGeom } from '../types.ts';
import { HudView } from '../ui/hud.ts';
import { resetTile } from './helpers/render3dProbe.ts';

function makeFlatWorld(era: 1 | 2 | 3 = 3): WorldState {
  const w = new WorldState('living_pantheon', 2026);
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = era;
  for (let y = 90; y <= 144; y++) {
    for (let x = 96; x <= 156; x++) {
      const t = w.tiles[y][x];
      resetTile(t);
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
    }
  }
  return w;
}

function makeChunkCtx(w: WorldState, mesh: TerrainMeshCache, tx: number, ty: number): ChunkBuildContext {
  const cx = Math.floor(tx / CHUNK);
  const cy = Math.floor(ty / CHUNK);
  const batches: ChunkBatches = {
    solid: new GeoBatch(),
    emissive: new GeoBatch(),
    glass: new GeoBatch(),
    metal: new GeoBatch(),
    ground: new GeoBatch(),
    water: new GeoBatch(),
  };
  return {
    state: w,
    tiles: w.tiles,
    mesh,
    x0: cx * CHUNK,
    y0: cy * CHUNK,
    x1: (cx + 1) * CHUNK,
    y1: (cy + 1) * CHUNK,
    batches,
    season: w.season,
  };
}

function assertCurveGeomFinite(g: CurveTileGeom | undefined): asserts g is CurveTileGeom {
  expect(g).toBeDefined();
  if (!g) return;
  for (const v of [...g.inPt, ...g.ctrlPt, ...g.outPt, ...g.tIn, ...g.tOut, ...g.tangent, g.curvature, g.t0, g.t1]) {
    expect(Number.isFinite(v)).toBe(true);
  }
  if (g.s0 !== undefined) expect(Number.isFinite(g.s0)).toBe(true);
  if (g.seq !== undefined) expect(Number.isFinite(g.seq)).toBe(true);
}

function assertAllBatchVertsFinite(batches: ChunkBatches): number {
  let totalPos = 0;
  for (const batch of Object.values(batches)) {
    const pos = batch.pos;
    totalPos += pos.length;
    for (let i = 0; i < pos.length; i++) {
      expect(Number.isFinite(pos[i])).toBe(true);
    }
  }
  return totalPos;
}

let sharedRemediationWorld: WorldState | null = null;
let sharedRemediationMesh: TerrainMeshCache | null = null;
const getSharedRemediationWorld = (): WorldState => (sharedRemediationWorld ??= makeFlatWorld(3));
const getSharedRemediationMesh = (): TerrainMeshCache => (sharedRemediationMesh ??= new TerrainMeshCache());
const getReadOnlyArena = getSharedRemediationWorld;

describe('R6 Curved Corridors — F16 Planner, Persistence & UI', () => {
  it('plans contiguous 8-connected curved roads/rails, supports flipBend & explicit control, and never downgrades mode', () => {
    const world = getReadOnlyArena();

    const autoPlan = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 108, y: 112 },
      end: { x: 120, y: 124 },
      flipBend: false,
    });
    const flippedPlan = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 108, y: 112 },
      end: { x: 120, y: 124 },
      flipBend: true,
    });
    expect(autoPlan.mode).toBe('curve');
    expect(flippedPlan.mode).toBe('curve');
    expect(autoPlan.curve).toBeDefined();
    expect(flippedPlan.curve).toBeDefined();
    expect(flippedPlan.curve!.control).not.toEqual(autoPlan.curve!.control);
    expect(autoPlan.coords.length).toBeGreaterThan(8);
    for (let i = 1; i < autoPlan.coords.length; i++) {
      const a = autoPlan.coords[i - 1];
      const b = autoPlan.coords[i];
      expect(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))).toBeLessThanOrEqual(1);
    }

    // Tight 2-tile U-turn (T2-049) must remain strictly 8-connected
    const uTurn = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 120, y: 120 },
      control: { x: 124, y: 126 },
      end: { x: 121, y: 120 },
    });
    expect(uTurn.mode).toBe('curve');
    for (let i = 1; i < uTurn.coords.length; i++) {
      const a = uTurn.coords[i - 1];
      const b = uTurn.coords[i];
      expect(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))).toBeLessThanOrEqual(1);
    }

    // Collinear curve (T2-046) must produce zero NaNs and curvature === 0
    const collinear = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 110, y: 130 },
      control: { x: 115, y: 130 },
      end: { x: 120, y: 130 },
    });
    expect(collinear.mode).toBe('curve');
    for (const c of collinear.coords) {
      const g = collinear.curveGeomByKey?.get(`${c.x},${c.y}`);
      assertCurveGeomFinite(g);
      expect(g.curvature).toBe(0);
    }
  });

  it('maintains C1 boundary continuity across tiles, enforces water bridge rules, and preserves/clears curveGeom on serialize/undo/overwrite', () => {
    const world = getSharedRemediationWorld();
    const plan = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 108, y: 120 },
      control: { x: 116, y: 114 },
      end: { x: 124, y: 120 },
    });
    const outcome = world.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: 'avenue_4lane' });
    expect(outcome.appliedCount).toBe(plan.coords.length);

    // Check C1 continuity between consecutive tiles' CurveTileGeom
    for (let i = 0; i < plan.coords.length - 1; i++) {
      const a = plan.coords[i];
      const b = plan.coords[i + 1];
      const ga = world.tiles[a.y][a.x].curveGeom;
      const gb = world.tiles[b.y][b.x].curveGeom;
      assertCurveGeomFinite(ga);
      assertCurveGeomFinite(gb);
      const outWx = a.x + ga.outPt[0];
      const outWz = a.y + ga.outPt[1];
      const inWx = b.x + gb.inPt[0];
      const inWz = b.y + gb.inPt[1];
      expect(Math.hypot(outWx - inWx, outWz - inWz)).toBeLessThan(0.01);
      expect(ga.tOut[0] * gb.tIn[0] + ga.tOut[1] * gb.tIn[1]).toBeGreaterThan(0.99);
      expect(isPavedSlabTile(world.tiles[a.y][a.x])).toBe(false);
    }

    // tileSig detects curveGeom changes, withCanonicalTileShape preserves field
    const mid = plan.coords[Math.floor(plan.coords.length / 2)];
    const midTile = world.tiles[mid.y][mid.x];
    const sigWithCurve = tileSig(midTile);
    expect(withCanonicalTileShape(midTile).curveGeom).toEqual(midTile.curveGeom);

    // One-way flip preserves curveGeom; serialize -> deserialize preserves curveGeom
    world.reverseOneWayAt(mid.x, mid.y);
    expect(world.tiles[mid.y][mid.x].curveGeom).toBeDefined();
    const roundTrip = WorldState.deserialize(world.serialize());
    expect(roundTrip.tiles[mid.y][mid.x].curveGeom).toEqual(midTile.curveGeom);

    // Undo / Redo restores curveGeom & clears cleanly
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[mid.y][mid.x].curveGeom).toBeUndefined();
    expect(world.redo().restored).toBe(true);
    expect(world.tiles[mid.y][mid.x].curveGeom).toEqual(midTile.curveGeom);

    // Plain clear removes curveGeom and shifts tileSig
    world.applyToolToTiles('smite_clear', [mid]);
    expect(world.tiles[mid.y][mid.x].curveGeom).toBeUndefined();
    expect(tileSig(world.tiles[mid.y][mid.x])).not.toBe(sigWithCurve);

    // Water behavior: civ_road inserts orthogonal corners (keeping curve mode), civ_rail allows curved bridges (T3-006)
    for (const c of plan.coords) {
      resetTile(world.tiles[c.y][c.x]);
      world.tiles[c.y][c.x].terrain = 'grass';
      world.tiles[c.y][c.x].elevation = 1;
      world.tiles[c.y][c.x].ownerCivId = world.chosenCivId;
      world.tiles[c.y][c.x].buildProgress = 100;
    }
    const waterWorld = world;
    for (let y = 108; y <= 130; y++) {
      for (let x = 113; x <= 118; x++) {
        waterWorld.tiles[y][x].elevation = 0;
        waterWorld.tiles[y][x].terrain = 'water';
      }
    }
    const roadBridgePlan = waterWorld.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 110, y: 116 },
      control: { x: 115, y: 114 },
      end: { x: 121, y: 122 },
      bridgeKind: 'stone_arch',
    });
    expect(roadBridgePlan.mode).toBe('curve');
    for (let i = 1; i < roadBridgePlan.coords.length; i++) {
      const a = roadBridgePlan.coords[i - 1];
      const b = roadBridgePlan.coords[i];
      if (waterWorld.tiles[a.y][a.x].elevation === 0 || waterWorld.tiles[b.y][b.x].elevation === 0) {
        expect(Math.abs(b.x - a.x) + Math.abs(b.y - a.y)).toBe(1);
      }
    }

    const railBridgePlan = waterWorld.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 110, y: 125 },
      control: { x: 115, y: 123 },
      end: { x: 121, y: 128 },
      bridgeKind: 'steel_truss',
    });
    expect(railBridgePlan.mode).toBe('curve');
    const railOut = waterWorld.applyCorridorPlan(railBridgePlan, { tool: 'civ_rail', bridgeKind: 'steel_truss' });
    expect(railOut.appliedCount).toBe(railBridgePlan.coords.length);
    const hasCurvedRailBridge = railBridgePlan.coords.some(
      (c) => waterWorld.tiles[c.y][c.x].structure === 'rail_bridge' && Boolean(waterWorld.tiles[c.y][c.x].curveGeom)
    );
    expect(hasCurvedRailBridge).toBe(true);

    for (let y = 108; y <= 130; y++) {
      for (let x = 110; x <= 122; x++) {
        const t = waterWorld.tiles[y][x];
        resetTile(t);
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = waterWorld.chosenCivId;
        t.buildProgress = 100;
      }
    }
  });

  it('supports findCarRoute, findRailRoute, and roadConnected propagation along anchored curved roads', () => {
    const world = getSharedRemediationWorld();
    // Anchor road with town_hall inside arena so evaluateCitySystems seeds Pass 2A BFS
    world.tiles[120][111].structure = 'town_hall';
    world.tiles[120][111].ownerCivId = world.chosenCivId;
    world.tiles[120][111].buildProgress = 100;

    const roadPlan = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 112, y: 120 },
      control: { x: 120, y: 120 },
      end: { x: 120, y: 128 },
    });
    world.applyCorridorPlan(roadPlan, { tool: 'civ_road' });
    world.applyToolToTiles('civ_house', [{ x: 112, y: 119 }]);
    world.applyToolToTiles('civ_market', [{ x: 121, y: 128 }]);
    evaluateCitySystems(world);

    expect(world.tiles[120][112].roadConnected).toBe(true);
    expect(world.tiles[128][120].roadConnected).toBe(true);
    expect(world.tiles[119][112].roadConnected).toBe(true);
    expect(world.tiles[128][121].roadConnected).toBe(true);

    const carRoute = findCarRoute(world.tiles, { x: 112, y: 120 }, { x: 120, y: 128 });
    expect(carRoute && carRoute.length).toBeGreaterThanOrEqual(8);

    const railPlan = world.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 105, y: 132 },
      control: { x: 114, y: 132 },
      end: { x: 118, y: 139 },
    });
    world.applyCorridorPlan(railPlan, { tool: 'civ_rail' });
    const railRoute = findRailRoute(world.tiles, { x: 105, y: 132 }, { x: 118, y: 139 }, {
      passable: (x, y) => world.tiles[y]?.[x]?.structure === 'rail_track',
    });
    expect(railRoute && railRoute.path.length).toBeGreaterThanOrEqual(10);

    for (const c of [{ x: 111, y: 120 }, { x: 112, y: 119 }, { x: 121, y: 128 }, ...roadPlan.coords, ...railPlan.coords]) {
      const t = world.tiles[c.y][c.x];
      resetTile(t);
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = world.chosenCivId;
      t.buildProgress = 100;
    }
  });

  it('exposes visible #btn-road-curve-mode in #active-tool-banner above canvas and syncs HudView state', async () => {
    const fsMod = (await import('node:fs' as string)) as { readFileSync: (p: string, enc: 'utf8') => string };
    const repoRoot = decodeURIComponent(new URL('../../', import.meta.url).pathname);
    const html = fsMod.readFileSync(`${repoRoot}index.html`, 'utf8');
    const css = fsMod.readFileSync(`${repoRoot}src/style.css`, 'utf8');

    const bannerStart = html.indexOf('id="active-tool-banner"');
    const bannerEnd = html.indexOf('</div>', bannerStart + 350);
    expect(bannerStart).toBeGreaterThan(-1);
    expect(bannerEnd).toBeGreaterThan(bannerStart);
    const bannerSection = html.slice(bannerStart, bannerEnd);
    expect(bannerSection).toContain('id="btn-road-curve-mode"');
    expect(bannerSection).toContain('id="btn-rotate-building"');
    expect(bannerSection).toContain('data-drag-mode="curve"');
    expect(bannerSection).toContain('data-road-mode="curve"');
    expect(bannerSection).toMatch(/id="btn-road-curve-mode"[\s\S]*z-index:\s*2/);
    expect(bannerSection).toMatch(/id="btn-road-curve-mode"[\s\S]*pointer-events:\s*auto/);
    expect(bannerSection).not.toMatch(/id="btn-road-curve-mode"[^>]*data-tool=/);

    const flyoutStart = html.indexOf('id="flyout-roads"');
    const flyoutEnd = html.indexOf('</button>', html.indexOf('id="btn-flyout-road-curve"', flyoutStart)) + 9;
    expect(flyoutStart).toBeGreaterThan(-1);
    const flyoutSection = html.slice(flyoutStart, flyoutEnd);
    expect(flyoutSection).not.toContain('data-drag-mode="curve"');
    expect(flyoutSection).not.toContain('data-road-mode="curve"');

    expect(css).toContain(".tool-hint-pill .mini-btn[aria-pressed='true']");

    const mkBtn = () => ({
      hidden: true,
      textContent: '',
      attrs: new Map<string, string>(),
      setAttribute(k: string, v: string) {
        this.attrs.set(k, v);
      },
    });
    const btnCurve = mkBtn();
    const btnFlyout = mkBtn();
    const fakeHud = {
      roadCurveModeBtn: btnCurve,
      flyoutRoadCurveBtn: btnFlyout,
      roadCurveEnabled: false,
    };
    HudView.prototype.syncRoadCurveMode.call(fakeHud, true, 'civ_road');
    expect(btnCurve.hidden).toBe(false);
    expect(btnCurve.attrs.get('aria-pressed')).toBe('true');
    expect(btnCurve.textContent).toContain('Curve ON');
    expect(btnFlyout.attrs.get('aria-pressed')).toBe('true');

    HudView.prototype.syncRoadCurveMode.call(fakeHud, false, 'civ_house');
    expect(btnCurve.hidden).toBe(true);
    expect(btnCurve.attrs.get('aria-pressed')).toBe('false');
    expect(btnCurve.textContent).toContain('Curve');
  });
});

describe('R6 Curved Corridors — F17 3D Geometry, Preview & Dynamic Traffic/Trains', () => {
  it('builds continuous tangent-matched splines, T-junction branches, tight U-turn sidewalks, curved rail & curved bridges with finite verts', () => {
    const world = getSharedRemediationWorld();
    const roadPlan = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 108, y: 120 },
      control: { x: 116, y: 115 },
      end: { x: 124, y: 120 },
    });
    world.applyCorridorPlan(roadPlan, { tool: 'civ_road', roadStyle: 'tree_avenue' });

    // Tee a straight branch into a curved midpoint to ensure main curve is preserved
    const mid = roadPlan.coords[Math.floor(roadPlan.coords.length / 2)];
    const tee = world.planCorridor({
      tool: 'civ_road',
      start: { x: mid.x, y: mid.y + 1 },
      end: { x: mid.x, y: mid.y + 4 },
      straightLock: true,
    });
    world.applyCorridorPlan(tee, { tool: 'civ_road' });

    for (let y = 106; y <= 118; y++) {
      for (let x = 114; x <= 115; x++) {
        world.tiles[y][x].elevation = 0;
        world.tiles[y][x].terrain = 'water';
      }
    }
    for (let y = 136; y <= 141; y++) {
      for (let x = 114; x <= 119; x++) {
        world.tiles[y][x].elevation = 0;
        world.tiles[y][x].terrain = 'water';
      }
    }
    // Pre-carve non-overlapping Test 8 & Test 9 terrain patches so TerrainMeshCache rebuilds minimally
    for (let y = 103; y <= 107; y++) {
      for (let x = 137; x <= 141; x++) {
        world.tiles[y][x].elevation = 0;
        world.tiles[y][x].terrain = 'water';
      }
    }
    for (let x = 104; x <= 108; x++) {
      world.tiles[126][x].elevation = 0;
      world.tiles[126][x].terrain = 'deep_water';
    }
    for (let y = 128; y <= 142; y++) {
      for (let x = 106; x <= 109; x++) {
        world.tiles[y][x].elevation = 0;
        world.tiles[y][x].terrain = 'water';
      }
    }
    for (let y = 120; y <= 140; y++) {
      for (let x = 128; x <= 133; x++) {
        world.tiles[y][x].elevation = 3;
        world.tiles[y][x].terrain = 'hill';
      }
    }
    for (let y = 90; y <= 104; y++) {
      for (let x = 110; x <= 114; x++) {
        world.tiles[y][x].elevation = 3;
        world.tiles[y][x].terrain = 'mountain';
      }
    }
    for (let y = 90; y <= 103; y++) {
      for (let x = 96; x <= 104; x++) {
        world.tiles[y][x].elevation = x <= 99 || x >= 102 ? 2 : 1;
      }
    }
    for (let y = 111; y <= 119; y++) {
      for (let x = 138; x <= 143; x++) {
        world.tiles[y][x].elevation = 2;
      }
    }
    for (let y = 98; y <= 110; y++) {
      for (let x = 147; x <= 155; x++) {
        if (x === 150 || x === 151) {
          world.tiles[y][x].elevation = 0;
          world.tiles[y][x].terrain = 'water';
        } else if (x >= 152) {
          world.tiles[y][x].elevation = 2;
        }
      }
    }
    const mesh = getSharedRemediationMesh();
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    const midSpline = buildRoadSpline(world.tiles, mesh, mid.x, mid.y);
    expect(midSpline).not.toBeNull();
    expect(midSpline!.centerline.length).toBeGreaterThanOrEqual(6);
    expect(midSpline!.startTan).toBeDefined();
    expect(midSpline!.endTan).toBeDefined();

    // Emit surface tiles + tight U-turn (T2-049) + curved steel_truss rail_bridge (T3-006)
    const uTurn = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 106, y: 130 },
      control: { x: 110, y: 136 },
      end: { x: 107, y: 130 },
    });
    world.applyCorridorPlan(uTurn, { tool: 'civ_road', roadStyle: 'avenue_4lane' });

    const railBridgePlan = world.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 112, y: 138 },
      control: { x: 117, y: 136 },
      end: { x: 121, y: 140 },
      bridgeKind: 'steel_truss',
    });
    world.applyCorridorPlan(railBridgePlan, { tool: 'civ_rail', bridgeKind: 'steel_truss' });

    const ctx = makeChunkCtx(world, mesh, mid.x, mid.y);
    for (const c of roadPlan.coords) {
      emitSurfaceRoadTile(ctx, c.x, c.y, world.tiles[c.y][c.x]);
    }
    for (const c of uTurn.coords) {
      emitSurfaceRoadTile(ctx, c.x, c.y, world.tiles[c.y][c.x]);
    }

    const railCtx = makeChunkCtx(world, mesh, 117, 138);
    let sawBridgeTile = false;
    for (const c of railBridgePlan.coords) {
      const t = world.tiles[c.y][c.x];
      if (t.structure === 'rail_bridge') {
        sawBridgeTile = true;
        const span = getBridgeSpanInfo(world.tiles, c.x, c.y);
        expect(span.spanCoords && span.spanCoords.length).toBeGreaterThanOrEqual(4);
        emitBridgeTile(railCtx, c.x, c.y, t);
      } else {
        emitRailTrackTile(railCtx, c.x, c.y, t);
      }
    }
    expect(sawBridgeTile).toBe(true);
    expect(assertAllBatchVertsFinite(ctx.batches)).toBeGreaterThan(0);
    expect(assertAllBatchVertsFinite(railCtx.batches)).toBeGreaterThan(0);

    // M5a contract guard: surface deck height must ignore hasOverpass
    const testTile: Tile = world.tiles[mid.y][mid.x];
    const hBefore = getRoadDeckHeightAt(mesh, world.tiles, mid.x + 0.5, mid.y + 0.5, 'surface');
    testTile.hasOverpass = true;
    const hAfter = getRoadDeckHeightAt(mesh, world.tiles, mid.x + 0.5, mid.y + 0.5, 'surface');
    testTile.hasOverpass = false;
    expect(hAfter).toBe(hBefore);

    for (const c of [...roadPlan.coords, ...tee.coords, ...uTurn.coords, ...railBridgePlan.coords]) {
      const t = world.tiles[c.y][c.x];
      resetTile(t);
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = world.chosenCivId;
      t.buildProgress = 100;
    }
    for (let y = 106; y <= 118; y++) {
      for (let x = 114; x <= 115; x++) {
        world.tiles[y][x].elevation = 0;
        world.tiles[y][x].terrain = 'water';
      }
    }
    for (let y = 136; y <= 141; y++) {
      for (let x = 114; x <= 119; x++) {
        const t = world.tiles[y][x];
        resetTile(t);
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = world.chosenCivId;
        t.buildProgress = 100;
      }
    }
  });

  it('builds finite vertex-colored CurvePreview3D geometry for empty, valid, and invalid plans', () => {
    const empty = buildCurvePreviewGeometry(null, () => 0);
    expect(empty.positions.length).toBe(0);
    expect(empty.indices.length).toBe(0);

    const world = getReadOnlyArena();
    const validPlan = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 108, y: 120 },
      control: { x: 116, y: 114 },
      end: { x: 124, y: 120 },
    });
    const validGeo = buildCurvePreviewGeometry(validPlan, () => 0.05, { valid: true });
    expect(validGeo.positions.length).toBeGreaterThan(0);
    expect(validGeo.indices.length).toBeGreaterThan(0);
    expect(validGeo.colors.length).toBe(validGeo.positions.length);
    for (let i = 0; i < validGeo.positions.length; i++) expect(Number.isFinite(validGeo.positions[i])).toBe(true);

    // Invalid plan triggers red color channel dominance
    const invalidGeo = buildCurvePreviewGeometry(validPlan, () => 0.05, { valid: false });
    expect(invalidGeo.colors[0]).toBeGreaterThan(invalidGeo.colors[1]);
  });

  it('expands dynamic curved splines forward/reverse, drives TrafficManager curved streams, and handles TransitManager curved rail & railOverpassLift pitch', () => {
    const world = getSharedRemediationWorld();
    const mesh = getSharedRemediationMesh();

    // Standalone curved road -> TrafficManager Step 5b stream (avoid y=106..118 water channel)
    const roadPlan = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 108, y: 120 },
      control: { x: 116, y: 119 },
      end: { x: 124, y: 120 },
    });
    world.applyCorridorPlan(roadPlan, { tool: 'civ_road' });

    const midIdx = Math.floor(roadPlan.coords.length / 2);
    const subSlice = roadPlan.coords.slice(Math.max(0, midIdx - 1), Math.min(roadPlan.coords.length, midIdx + 2));
    const fwdPts: Array<[number, number]> = [];
    const revPts: Array<[number, number]> = [];
    expandCurveTilePoints(world.tiles, subSlice, fwdPts);
    expandCurveTilePoints(world.tiles, [...subSlice].reverse(), revPts);
    expect(fwdPts.length).toBeGreaterThanOrEqual(4);
    expect(revPts.length).toBe(fwdPts.length);
    for (const p of [...fwdPts, ...revPts]) {
      expect(Number.isFinite(p[0]) && Number.isFinite(p[1])).toBe(true);
    }
    expect(Math.hypot(fwdPts[0][0] - revPts[revPts.length - 1][0], fwdPts[0][1] - revPts[revPts.length - 1][1])).toBeLessThan(1e-4);

    // Curved rail line with an elevated hasOverpass crossing middle tile
    const railPlan = world.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 108, y: 124 },
      control: { x: 116, y: 128 },
      end: { x: 124, y: 124 },
    });
    world.applyCorridorPlan(railPlan, { tool: 'civ_rail' });
    const overpassTile = railPlan.coords[Math.floor(railPlan.coords.length / 2)];
    world.tiles[overpassTile.y][overpassTile.x].hasOverpass = true;
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    expect(SPLINE_TILE_FIELDS).toContain('curveGeom');

    const line: TransitLine = {
      id: 'rail-curve-1',
      civId: world.chosenCivId,
      from: railPlan.coords[0],
      to: railPlan.coords[railPlan.coords.length - 1],
      mode: 'rail',
      riders: 40,
      fleetSize: 1,
      path: railPlan.coords,
    };
    world.transitLines = [line];

    const emittedIds: ArchetypeId[] = [];
    let trailEmits = 0;
    let firstTrailY = 0;
    const spyEmitter: DynamicEmitter = {
      emitVehicle: (id) => emittedIds.push(id),
      emitWake: () => {},
      emitTrailFromPoints: (pts) => {
        trailEmits++;
        firstTrailY = pts[1] ?? 0;
      },
      emitLight: () => {},
    };

    const traffic = new TrafficManager();
    traffic.update(world, mesh, 0.05, 1.0, 0.0, 116, 114, 80, spyEmitter);
    const streams = (traffic as unknown as { streams: Array<{ spline: { totalLen: number } }> }).streams;
    expect(streams.length).toBeGreaterThan(0);
    expect(streams.some((s) => s.spline.totalLen > 6)).toBe(true);

    const transit = new TransitManager();
    transit.update(world, mesh, 0.05, 1.0, 0.8, 116, 126, 80, spyEmitter);
    transit.update(world, mesh, 0.05, 1.1, 0.8, 116, 126, 80, spyEmitter);
    const splines = (transit as unknown as { transitSplines: Array<{ spline: { ys: Float32Array; totalLen: number } }> }).transitSplines;
    expect(splines.length).toBe(1);
    expect(splines[0].spline.totalLen).toBeGreaterThan(10);
    const baseY = surfaceRoadYAt(mesh, world.tiles, overpassTile.x + 0.5, overpassTile.y + 0.5);
    const liftY = railHeadLiftAt(world.tiles, overpassTile.x + 0.5, overpassTile.y + 0.5);
    expect(liftY).toBeGreaterThanOrEqual(RAIL_HEAD_Y);
    const maxSplineY = Math.max(...Array.from(splines[0].spline.ys));
    expect(maxSplineY).toBeGreaterThan(baseY);

    const trainSpecs = emittedIds.filter((id) => id === 'train_loco' || id === 'train_coach' || id === 'freight_loco');
    expect(trainSpecs.length).toBeGreaterThan(0);
    expect(trailEmits).toBeGreaterThan(0);
    expect(Number.isFinite(firstTrailY)).toBe(true);

    world.transitLines = [];
    for (const c of [...roadPlan.coords, ...railPlan.coords]) {
      const t = world.tiles[c.y][c.x];
      resetTile(t);
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = world.chosenCivId;
      t.buildProgress = 100;
    }
  });

  it('isolates railCurveGeom from road curveGeom on crossings, road_over_rail_bridge, and road overwrites, and keeps hairpin curves 8-connected & bounded', () => {
    const world = getSharedRemediationWorld();
    const mesh = getSharedRemediationMesh();

    // 1. Straight N-S road crossed by curved E-W rail -> road stays N-S (curveGeom undefined), rail keeps railCurveGeom
    const roadPlan = world.planCorridor({
      tool: 'civ_road',
      start: { x: 130, y: 98 },
      end: { x: 130, y: 106 },
      straightLock: true,
    });
    expect(world.applyCorridorPlan(roadPlan, { tool: 'civ_road' }).appliedCount).toBe(9);

    const curvedRail = world.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 126, y: 102 },
      control: { x: 130, y: 100 },
      end: { x: 134, y: 102 },
    });
    world.applyCorridorPlan(curvedRail, { tool: 'civ_rail' });

    const crossCoord = curvedRail.coords.find((c) => c.x === 130)!;
    const crossTile = world.tiles[crossCoord.y][crossCoord.x];
    expect(crossTile.structure).toBe('road');
    expect(crossTile.hasRailCrossing).toBe(true);
    expect(crossTile.curveGeom).toBeUndefined();
    expect(crossTile.railCurveGeom).toBeDefined();
    expect(getRailCurveGeom(crossTile)).toEqual(crossTile.railCurveGeom);
    expect(SPLINE_TILE_FIELDS).toContain('railCurveGeom');

    const roadSpline = buildRoadSpline(world.tiles, mesh, crossCoord.x, crossCoord.y, { layer: 'surface' });
    const railSpline = buildRoadSpline(world.tiles, mesh, crossCoord.x, crossCoord.y, { layer: 'surface', rail: true });
    expect(roadSpline).not.toBeNull();
    expect(railSpline).not.toBeNull();
    // Road centerline stays N-S (x ~ 130.5) while rail centerline runs E-W
    expect(Math.abs(roadSpline!.centerline[0][0] - (crossCoord.x + 0.5))).toBeLessThan(0.05);
    expect(Math.abs(railSpline!.centerline[railSpline!.centerline.length - 1][0] - railSpline!.centerline[0][0])).toBeGreaterThan(0.5);

    const crossCtx = makeChunkCtx(world, mesh, crossCoord.x, crossCoord.y);
    emitSurfaceRoadTile(crossCtx, crossCoord.x, crossCoord.y, crossTile);
    expect(assertAllBatchVertsFinite(crossCtx.batches)).toBeGreaterThan(0);

    // Serialize/deserialize & undo/redo preserve railCurveGeom
    const rt = WorldState.deserialize(world.serialize());
    expect(rt.tiles[crossCoord.y][crossCoord.x].railCurveGeom).toEqual(crossTile.railCurveGeom);
    const sigCross = tileSig(crossTile);
    expect(withCanonicalTileShape(crossTile).railCurveGeom).toEqual(crossTile.railCurveGeom);
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[crossCoord.y][crossCoord.x].railCurveGeom).toBeUndefined();
    expect(world.redo().restored).toBe(true);
    expect(world.tiles[crossCoord.y][crossCoord.x].railCurveGeom).toEqual(crossTile.railCurveGeom);
    expect(tileSig(world.tiles[crossCoord.y][crossCoord.x])).toBe(sigCross);

    // 2. Curved road over existing curved rail_track preserves railCurveGeom alongside road curveGeom
    const baseRail = world.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 126, y: 112 },
      control: { x: 130, y: 110 },
      end: { x: 134, y: 112 },
    });
    world.applyCorridorPlan(baseRail, { tool: 'civ_rail' });
    const overRoad = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 130, y: 108 },
      control: { x: 131, y: 111 },
      end: { x: 130, y: 115 },
    });
    world.applyCorridorPlan(overRoad, { tool: 'civ_road' });
    const sharedRoad = overRoad.coords.find((c) => world.tiles[c.y][c.x].hasRailCrossing);
    expect(sharedRoad).toBeDefined();
    if (sharedRoad) {
      const st = world.tiles[sharedRoad.y][sharedRoad.x];
      expect(st.curveGeom).toBeDefined();
      expect(st.railCurveGeom).toBeDefined();
    }

    // 3. Road crossing curved rail_bridge (road_over_rail_bridge)
    const rbPlan = world.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 135, y: 105 },
      control: { x: 139, y: 104 },
      end: { x: 143, y: 105 },
      bridgeKind: 'steel_truss',
    });
    world.applyCorridorPlan(rbPlan, { tool: 'civ_rail', bridgeKind: 'steel_truss' });
    const roadOverRb = world.planCorridor({
      tool: 'civ_road',
      start: { x: 139, y: 101 },
      end: { x: 139, y: 109 },
      straightLock: true,
      bridgeKind: 'steel_truss',
    });
    world.applyCorridorPlan(roadOverRb, { tool: 'civ_road', bridgeKind: 'steel_truss' });
    const bridgeCross = rbPlan.coords.find((c) => world.tiles[c.y][c.x].structure === 'bridge' && world.tiles[c.y][c.x].hasRailCrossing);
    expect(bridgeCross).toBeDefined();
    if (bridgeCross) {
      const bt = world.tiles[bridgeCross.y][bridgeCross.x];
      expect(bt.curveGeom).toBeUndefined();
      expect(bt.railCurveGeom).toBeDefined();
      const bCtx = makeChunkCtx(world, mesh, bridgeCross.x, bridgeCross.y);
      emitBridgeTile(bCtx, bridgeCross.x, bridgeCross.y, bt);
      expect(assertAllBatchVertsFinite(bCtx.batches)).toBeGreaterThan(0);
    }

    // 4. Hairpin & start==end curves: strict 8-connectedness, [-0.5, 1.5] bounds, and C0 seam continuity
    const checkCurvePlan = (start: { x: number; y: number }, control: { x: number; y: number }, end: { x: number; y: number }) => {
      const p = world.planCorridor({ tool: 'civ_road', mode: 'curve', start, control, end });
      for (let i = 1; i < p.coords.length; i++) {
        const a = p.coords[i - 1];
        const b = p.coords[i];
        expect(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))).toBeLessThanOrEqual(1);
      }
      for (let i = 0; i < p.coords.length; i++) {
        const c = p.coords[i];
        const g = p.curveGeomByKey?.get(`${c.x},${c.y}`);
        assertCurveGeomFinite(g);
        for (const [lx, lz] of [g.inPt, g.ctrlPt, g.outPt]) {
          expect(lx).toBeGreaterThanOrEqual(-0.5);
          expect(lx).toBeLessThanOrEqual(1.5);
          expect(lz).toBeGreaterThanOrEqual(-0.5);
          expect(lz).toBeLessThanOrEqual(1.5);
        }
        if (i > 0) {
          const prev = p.coords[i - 1];
          const pg = p.curveGeomByKey!.get(`${prev.x},${prev.y}`)!;
          expect(Math.hypot(prev.x + pg.outPt[0] - (c.x + g.inPt[0]), prev.y + pg.outPt[1] - (c.y + g.inPt[1]))).toBeLessThan(0.01);
        }
      }
    };
    checkCurvePlan({ x: 112, y: 107 }, { x: 134, y: 127 }, { x: 102, y: 97 });
    checkCurvePlan({ x: 108, y: 124 }, { x: 114, y: 132 }, { x: 108, y: 124 });
    // Deterministic 6-seed fuzz across hairpins and tight turns
    let rng = 9001;
    const nextInt = (lo: number, hi: number) => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return lo + (rng % (hi - lo + 1));
    };
    for (let k = 0; k < 6; k++) {
      checkCurvePlan(
        { x: nextInt(100, 130), y: nextInt(100, 130) },
        { x: nextInt(98, 136), y: nextInt(98, 136) },
        { x: nextInt(100, 130), y: nextInt(100, 130) }
      );
    }
  });

  it('keeps steel_truss rail headwalls inside span bounds, clamps high-curvature rail & tramway with 0 inverted tris, and aligns curved shallow bridges & mountain portals', () => {
    const countDownTris = (pos: Float64Array): number => {
      let down = 0;
      for (let i = 0; i + 8 < pos.length; i += 9) {
        const ux = pos[i + 3] - pos[i], uy = pos[i + 4] - pos[i + 1], uz = pos[i + 5] - pos[i + 2];
        const vx = pos[i + 6] - pos[i], vy = pos[i + 7] - pos[i + 1], vz = pos[i + 8] - pos[i + 2];
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        if (Math.hypot(nx, ny, nz) > 1e-8 && ny < -1e-9) down++;
      }
      return down;
    };

    const world = getSharedRemediationWorld();
    const mesh = getSharedRemediationMesh();

    // Terrain & mesh already prebuilt in Test 5 (water x=114..115, y=106..118, ridges & slopes)
    // 1. Rail steel_truss headwall X-extents strictly inside [104.0, 109.0]
    const trussPlan = world.planCorridor({
      tool: 'civ_rail',
      start: { x: 102, y: 126 },
      end: { x: 110, y: 126 },
      straightLock: true,
      bridgeKind: 'steel_truss',
    });
    world.applyCorridorPlan(trussPlan, { tool: 'civ_rail', bridgeKind: 'steel_truss' });
    for (const bx of [104, 108]) {
      const ctx = makeChunkCtx(world, mesh, bx, 126);
      emitBridgeTile(ctx, bx, 126, world.tiles[126][bx]);
      const pos = ctx.batches.solid.pos;
      let minX = Infinity;
      let maxX = -Infinity;
      for (let i = 0; i < pos.length; i += 3) {
        if (pos[i] < minX) minX = pos[i];
        if (pos[i] > maxX) maxX = pos[i];
      }
      expect(minX).toBeGreaterThanOrEqual(104.0 - 1e-6);
      expect(maxX).toBeLessThanOrEqual(109.0 + 1e-6);
    }

    // 2. High-curvature rail (Challenger repro) -> 0 downward ground or metal triangles
    const sharpRail = world.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 110, y: 124 },
      control: { x: 112, y: 100 },
      end: { x: 109, y: 115 },
    });
    world.applyCorridorPlan(sharpRail, { tool: 'civ_rail' });
    const sharpCtx = makeChunkCtx(world, mesh, 110, 112);
    for (const c of sharpRail.coords) {
      emitRailTrackTile(sharpCtx, c.x, c.y, world.tiles[c.y][c.x]);
    }
    expect(assertAllBatchVertsFinite(sharpCtx.batches)).toBeGreaterThan(0);
    expect(countDownTris(sharpCtx.batches.ground.pos)).toBe(0);
    expect(countDownTris(sharpCtx.batches.metal.pos)).toBe(0);

    // 3. Curved shallow road bridges (stone_arch, wooden_trestle, causeway)
    for (const [idx, kind] of (['stone_arch', 'wooden_trestle', 'causeway'] as const).entries()) {
      const yBase = 130 + idx * 4;
      const bPlan = world.planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 103, y: yBase },
        control: { x: 108, y: yBase - 1 },
        end: { x: 112, y: yBase + 1 },
        bridgeKind: kind,
      });
      expect(world.applyCorridorPlan(bPlan, { tool: 'civ_road', bridgeKind: kind }).appliedCount).toBeGreaterThan(0);
      const bCtx = makeChunkCtx(world, mesh, 108, yBase);
      for (const c of bPlan.coords) {
        const t = world.tiles[c.y][c.x];
        if (t.structure === 'bridge') emitBridgeTile(bCtx, c.x, c.y, t);
      }
      expect(assertAllBatchVertsFinite(bCtx.batches)).toBeGreaterThan(0);
    }

    // 4. Tight U-turn tramway & curved tram shelter -> 0 downward metal/ground tris
    const tramPlan = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 120, y: 100 },
      control: { x: 120, y: 112 },
      end: { x: 122, y: 100 },
      roadStyle: 'bus_tram',
    });
    world.applyCorridorPlan(tramPlan, { tool: 'civ_road', roadStyle: 'bus_tram' });
    const tramMid = tramPlan.coords[Math.floor(tramPlan.coords.length / 2)];
    world.tiles[tramMid.y][tramMid.x].manualStopKind = 'tram';
    for (const c of tramPlan.coords) {
      world.tiles[c.y][c.x].tramRouteMask = 5;
    }
    const tramCtx = makeChunkCtx(world, mesh, 121, 106);
    const roadShelterCtx = makeChunkCtx(world, mesh, tramMid.x, tramMid.y);
    emitSurfaceRoadTile(roadShelterCtx, tramMid.x, tramMid.y, world.tiles[tramMid.y][tramMid.x]);
    for (const c of tramPlan.coords) {
      emitTramwayTile(tramCtx, c.x, c.y, world.tiles[c.y][c.x]);
    }
    expect(assertAllBatchVertsFinite(roadShelterCtx.batches)).toBeGreaterThan(0);
    expect(countDownTris(tramCtx.batches.ground.pos)).toBe(0);
    expect(countDownTris(tramCtx.batches.metal.pos)).toBe(0);

    // 5. Curved mountain rail & road tunnel portals align with outward curved neighbor seam; twin-bore stays intact
    const tunnelRail = world.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 124, y: 126 },
      control: { x: 130, y: 123 },
      end: { x: 137, y: 126 },
      autoApproveTunnels: true,
    });
    expect(tunnelRail.tunnelBores.length).toBeGreaterThanOrEqual(1);
    world.applyCorridorPlan(tunnelRail, { tool: 'civ_rail', approveTunnel: true });
    const tunnelRoad = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 124, y: 135 },
      control: { x: 130, y: 132 },
      end: { x: 137, y: 135 },
      autoApproveTunnels: true,
    });
    expect(tunnelRoad.tunnelBores.length).toBeGreaterThanOrEqual(1);
    world.applyCorridorPlan(tunnelRoad, { tool: 'civ_road', approveTunnel: true });

    for (const [isRailPortal, plan] of [[true, tunnelRail], [false, tunnelRoad]] as const) {
      const bore = plan.tunnelBores[0];
      const exitTile = world.tiles[bore.exit.y][bore.exit.x];
      expect(exitTile.tunnelTube?.isPortal).toBe(true);
      expect(exitTile.curveGeom).toBeDefined();
      const exitIdx = plan.coords.findIndex((c) => c.x === bore.exit.x && c.y === bore.exit.y);
      const outCoord = plan.coords[exitIdx + 1];
      const outTile = world.tiles[outCoord.y][outCoord.x];
      expect(outTile.curveGeom).toBeDefined();
      const targetX = outCoord.x + outTile.curveGeom!.inPt[0];
      const targetZ = outCoord.y + outTile.curveGeom!.inPt[1];
      const pCtx = makeChunkCtx(world, mesh, bore.exit.x, bore.exit.y);
      emitTunnelPortalTile(pCtx, bore.exit.x, bore.exit.y, exitTile);
      expect(assertAllBatchVertsFinite(pCtx.batches)).toBeGreaterThan(0);
      expect(countDownTris(pCtx.batches.ground.pos)).toBe(0);
      expect(countDownTris(pCtx.batches.metal.pos)).toBe(0);
      const seamPos = isRailPortal ? pCtx.batches.metal.pos : pCtx.batches.ground.pos;
      let minDist = Infinity;
      for (let i = 0; i < seamPos.length; i += 3) {
        const d = Math.hypot(seamPos[i] - targetX, seamPos[i + 2] - targetZ);
        if (d < minDist) minDist = d;
      }
      expect(minDist).toBeLessThan(isRailPortal ? 0.06 : 0.02);
    }

    // Twin-bore straight portal remains unaffected by curved portal logic
    const twinA = world.tiles[122][128];
    const twinB = world.tiles[123][128];
    twinA.tunnelTube = { groupId: 777, kind: 'rail', axis: 'EW', roadDir: 6, ownerCivId: world.chosenCivId, isPortal: true, portalDir: 6 };
    twinB.tunnelTube = { groupId: 777, kind: 'rail', axis: 'EW', roadDir: 6, ownerCivId: world.chosenCivId, isPortal: true, portalDir: 6 };
    twinA.isTunnel = true;
    twinB.isTunnel = true;
    const twinCtx = makeChunkCtx(world, mesh, 128, 122);
    emitTunnelPortalTile(twinCtx, 128, 122, twinA);
    emitTunnelPortalTile(twinCtx, 128, 123, twinB);
    expect(assertAllBatchVertsFinite(twinCtx.batches)).toBeGreaterThan(0);

    // 6. Steep curved mountain portals (civ_rail & civ_road) + 8. Rail bore entry over existing straight road
    const nsRoad = world.planCorridor({
      tool: 'civ_road',
      start: { x: 109, y: 95 },
      end: { x: 109, y: 110 },
      straightLock: true,
    });
    world.applyCorridorPlan(nsRoad, { tool: 'civ_road' });
    for (const tool of ['civ_rail', 'civ_road'] as const) {
      const steepPlan = world.planCorridor({
        tool,
        mode: 'curve',
        start: { x: 105, y: 105 },
        control: { x: 112, y: 94 },
        end: { x: 119, y: 105 },
        autoApproveTunnels: true,
      });
      expect(steepPlan.tunnelBores.length).toBe(1);
      world.applyCorridorPlan(steepPlan, { tool, approveTunnel: true });
      const sb = steepPlan.tunnelBores[0];
      expect(sb.entry).toEqual({ x: 109, y: 100 });
      expect(world.tiles[sb.entry.y][sb.entry.x].tunnelTube?.portalDir).toBe(4);
      expect(world.tiles[sb.exit.y][sb.exit.x].tunnelTube?.portalDir).toBe(4);
      if (tool === 'civ_rail') {
        const entryRoadTile = world.tiles[100][109];
        expect(entryRoadTile.structure).toBe('road');
        expect(entryRoadTile.hasRailCrossing).toBe(true);
        expect(entryRoadTile.curveGeom).toBeUndefined();
        expect(entryRoadTile.railCurveGeom).toBeDefined();
        expect(entryRoadTile.tunnelTube?.kind).toBe('rail');
      }
      const sCtx = makeChunkCtx(world, mesh, sb.entry.x, sb.entry.y);
      emitTunnelPortalTile(sCtx, sb.entry.x, sb.entry.y, world.tiles[sb.entry.y][sb.entry.x]);
      emitTunnelPortalTile(sCtx, sb.exit.x, sb.exit.y, world.tiles[sb.exit.y][sb.exit.x]);
      expect(assertAllBatchVertsFinite(sCtx.batches)).toBeGreaterThan(0);
      expect(countDownTris(sCtx.batches.ground.pos)).toBe(0);
      expect(countDownTris(sCtx.batches.metal.pos)).toBe(0);
      for (const c of [...(tool === 'civ_rail' ? nsRoad.coords : []), ...steepPlan.coords]) {
        const t = world.tiles[c.y][c.x];
        const isRidge = c.x >= 110 && c.x <= 114 && c.y <= 104;
        const isChannel = c.y >= 106 && (c.x === 114 || c.x === 115);
        resetTile(t);
        t.terrain = isRidge ? 'mountain' : isChannel ? 'water' : 'grass';
        t.elevation = isChannel ? 0 : isRidge ? 3 : 1;
        t.ownerCivId = world.chosenCivId;
        t.buildProgress = 100;
      }
    }

    for (const tool of ['civ_road', 'civ_rail'] as const) {
      const slopePlan = world.planCorridor({
        tool,
        mode: 'curve',
        start: { x: 135, y: 111 },
        control: { x: 139, y: 119 },
        end: { x: 135, y: 114 },
      });
      world.applyCorridorPlan(slopePlan, { tool });
      for (let i = 0; i < slopePlan.coords.length - 1; i++) {
        const a = slopePlan.coords[i];
        const b = slopePlan.coords[i + 1];
        const sa = buildRoadSpline(world.tiles, mesh, a.x, a.y, { layer: 'surface', rail: tool === 'civ_rail' });
        const sb = buildRoadSpline(world.tiles, mesh, b.x, b.y, { layer: 'surface', rail: tool === 'civ_rail' });
        const pa = sa.centerline[sa.centerline.length - 1];
        const pb = sb.centerline[0];
        expect(Math.hypot(pa[0] - pb[0], pa[2] - pb[2])).toBeLessThan(1e-5);
        expect(Math.abs(pa[1] - pb[1])).toBeLessThan(1e-5);
      }
      for (const c of slopePlan.coords) {
        const t = world.tiles[c.y][c.x];
        resetTile(t);
        t.terrain = 'grass';
        t.elevation = c.y >= 111 && c.x >= 138 ? 2 : 1;
        t.ownerCivId = world.chosenCivId;
        t.buildProgress = 100;
      }
    }

    // 9. Curved bridge shore neighbor resolution & seam Y continuity (Repro A, Repro B, sloped-shore & dry-valley rail_bridge)

    // Repro A: diagonal exit tangent over water x=114..115 -> must resolve shore (116, 112), no 0.408 cliff drop
    const reproA = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 110, y: 116 },
      control: { x: 116, y: 115 },
      end: { x: 117, y: 106 },
      bridgeKind: 'stone_arch',
    });
    world.applyCorridorPlan(reproA, { tool: 'civ_road', bridgeKind: 'stone_arch', roadStyle: 'street' });
    const infoA = getBridgeSpanInfo(world.tiles, 115, 112);
    expect(infoA.isEndShore).toBe(true);
    const spABridge = buildRoadSpline(world.tiles, mesh, 115, 112, { layer: 'auto' });
    const spAShore = buildRoadSpline(world.tiles, mesh, 116, 112, { layer: 'surface' });
    const endA = spABridge.centerline[spABridge.centerline.length - 1];
    const startA = spAShore.centerline[0];
    expect(Math.hypot(endA[0] - startA[0], endA[2] - startA[2])).toBeLessThan(1e-5);
    expect(Math.abs(endA[1] - startA[1])).toBeLessThan(1e-5);
    const ctxABridge = makeChunkCtx(world, mesh, 115, 112);
    emitBridgeTile(ctxABridge, 115, 112, world.tiles[112][115]);
    const ctxAShore = makeChunkCtx(world, mesh, 116, 112);
    emitSurfaceRoadTile(ctxAShore, 116, 112, world.tiles[112][116]);
    const minGroundYNear = (pos: ArrayLike<number>, wx: number, wz: number): number => {
      let minY = Infinity;
      for (let i = 0; i < pos.length; i += 3) {
        const d = Math.hypot(pos[i] - wx, pos[i + 2] - wz);
        if (d <= 0.45 && pos[i + 1] < minY) {
          minY = pos[i + 1];
        }
      }
      return minY;
    };
    const bridgeGroundY = minGroundYNear(ctxABridge.batches.ground.pos, endA[0], endA[2]);
    const shoreGroundY = minGroundYNear(ctxAShore.batches.ground.pos, startA[0], startA[2]);
    expect(Math.abs(bridgeGroundY - endA[1])).toBeLessThan(1e-5);
    expect(Math.abs(shoreGroundY - startA[1])).toBeLessThan(1e-5);
    expect(Math.abs(bridgeGroundY - shoreGroundY)).toBeLessThan(1e-5);
    for (const c of reproA.coords) {
      const t = world.tiles[c.y][c.x];
      const isChannel = c.y >= 106 && (c.x === 114 || c.x === 115);
      resetTile(t);
      t.terrain = isChannel ? 'water' : 'grass';
      t.elevation = isChannel ? 0 : 1;
      t.ownerCivId = world.chosenCivId;
      t.buildProgress = 100;
    }

    // Repro B: seam lying inside shore tile (116, 112) -> exact curved seam Y continuity (no 0.052 tear)
    const reproB = world.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 112, y: 116 },
      control: { x: 114, y: 112 },
      end: { x: 118, y: 112 },
      bridgeKind: 'stone_arch',
    });
    world.applyCorridorPlan(reproB, { tool: 'civ_road', bridgeKind: 'stone_arch', roadStyle: 'street' });
    const infoB = getBridgeSpanInfo(world.tiles, 115, 112);
    expect(infoB.isEndShore).toBe(true);
    const spBBridge = buildRoadSpline(world.tiles, mesh, 115, 112, { layer: 'auto' });
    const spBShore = buildRoadSpline(world.tiles, mesh, 116, 112, { layer: 'surface' });
    expect(Math.abs(spBBridge.centerline[spBBridge.centerline.length - 1][1] - spBShore.centerline[0][1])).toBeLessThan(1e-5);

    // Dry-valley & sloped-shore curved rail_bridge seam continuity
    const valleyRail = world.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 97, y: 99 },
      control: { x: 101, y: 97 },
      end: { x: 104, y: 100 },
      bridgeKind: 'stone_arch',
    });
    world.applyCorridorPlan(valleyRail, { tool: 'civ_rail', bridgeKind: 'stone_arch' });
    const slopedRail = world.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 148, y: 106 },
      control: { x: 151, y: 102 },
      end: { x: 154, y: 104 },
      bridgeKind: 'stone_arch',
    });
    world.applyCorridorPlan(slopedRail, { tool: 'civ_rail', bridgeKind: 'stone_arch' });
    for (const rPlan of [valleyRail, slopedRail]) {
      expect(rPlan.bridgeSpans.length).toBeGreaterThanOrEqual(1);
      for (let i = 0; i < rPlan.coords.length - 1; i++) {
        const a = rPlan.coords[i];
        const b = rPlan.coords[i + 1];
        const sa = buildRoadSpline(world.tiles, mesh, a.x, a.y, { layer: 'auto', rail: true });
        const sb = buildRoadSpline(world.tiles, mesh, b.x, b.y, { layer: 'auto', rail: true });
        const pa = sa.centerline[sa.centerline.length - 1];
        const pb = sb.centerline[0];
        expect(Math.hypot(pa[0] - pb[0], pa[2] - pb[2])).toBeLessThan(1e-5);
        expect(Math.abs(pa[1] - pb[1])).toBeLessThan(1e-5);
      }
    }
  });
});
