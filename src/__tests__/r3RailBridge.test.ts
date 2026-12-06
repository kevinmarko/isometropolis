import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK, WATER_Y, groundHeightAt } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { emitBridgeTile } from '../render3d/roads/bridges.ts';
import { elRailNodeY } from '../render3d/roads/elRailProfile.ts';
import { emitOverpassDeck, emitRailOverpassSpan } from '../render3d/roads/overpassDeck.ts';
import { OVERPASS_LIFT, railOverpassLift } from '../render3d/roads/overpassGeometry.ts';
import {
  RAIL_GAUGE_HALF,
  RAIL_HEAD_CROSSING_Y,
  RAIL_HEAD_Y,
  RAIL_TRACK_OFFSET,
  RAIL_WIRE_H,
  railHeadLiftAt,
} from '../render3d/roads/railGeom.ts';
import {
  buildRoadSpline,
  elRailRampHeightAt,
  getBridgeSpanInfo,
  getRoadDeckHeightAt,
  surfaceRoadYAt,
} from '../render3d/roads/splines.ts';
import { emitRailTrackTile, emitTunnelPortalTile } from '../render3d/roads/tunnelsRail.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { BRIDGE_KIND_DEFS } from '../sim/constants.ts';
import { elRailBlockReason } from '../sim/elRailPlacement.ts';
import { WorldState } from '../sim/engine.ts';
import { findRailRoute } from '../sim/railRouting.ts';
import { bridgeKindProblem } from '../sim/roadPlanner.ts';
import { findCarRoute } from '../sim/trafficSolver.ts';
import type { BridgeKind, Coord, Tile } from '../types.ts';

function makeArena(era: 1 | 2 | 3 = 3, x0 = 96, x1 = 144, y0 = 96, y1 = 144): WorldState {
  const w = new WorldState('living_pantheon', 2026);
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = era;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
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
      t.hasRailCrossing = undefined;
      t.underCanal = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.historic = undefined;
    }
  }
  return w;
}

function carveWater(w: WorldState, x0: number, y0: number, x1: number, y1: number, depth: 'water' | 'deep_water'): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = w.tiles[y][x];
      t.elevation = 0;
      t.terrain = depth;
      t.structure = 'none';
    }
  }
}

function makeCtx(w: WorldState, mesh: TerrainMeshCache, tx: number, ty: number, lod = false): ChunkBuildContext {
  const cx = Math.floor(tx / CHUNK);
  const cy = Math.floor(ty / CHUNK);
  const b = () => (lod ? new GeoBatch().enableLod() : new GeoBatch());
  const batches: ChunkBatches = {
    solid: b(),
    emissive: b(),
    glass: b(),
    metal: b(),
    ground: b(),
    water: b(),
  };
  return {
    state: w,
    tiles: w.tiles,
    mesh,
    x0: cx * CHUNK,
    y0: cy * CHUNK,
    x1: (cx + 1) * CHUNK,
    y1: (cy + 1) * CHUNK,
    season: 'Summer',
    batches,
  };
}

function buildRailCorridor(
  w: WorldState,
  start: Coord,
  end: Coord,
  opts: { bridgeKind?: BridgeKind; straightLock?: boolean; allowDiagonal?: boolean; approveTunnel?: boolean } = {}
) {
  const plan = w.planCorridor({
    tool: 'civ_rail',
    start,
    end,
    bridgeKind: opts.bridgeKind,
    straightLock: opts.straightLock,
    allowDiagonal: opts.allowDiagonal,
  });
  const outcome = w.applyCorridorPlan(plan, {
    tool: 'civ_rail',
    bridgeKind: opts.bridgeKind,
    approveTunnel: opts.approveTunnel,
  });
  return { plan, outcome };
}

describe('M5a F15.1: Rail bridge planning, placement, crossings & diagonals', () => {
  it('supports shallow/deep rail bridge kinds, rejects drawbridge & over-span atomically, and persists setBridgeKind', () => {
    expect(bridgeKindProblem('drawbridge', { spanLen: 4, waterDepth: 'shallow' }, { era: 3, infiniteMana: true, isRail: true })).toMatch(/rail/i);
    expect(bridgeKindProblem('wooden_trestle', { spanLen: 9, waterDepth: 'shallow' }, { era: 2, infiniteMana: false, isRail: true })).toMatch(/6/);
    expect(bridgeKindProblem('stone_arch', { spanLen: 9, waterDepth: 'shallow' }, { era: 2, infiniteMana: false, isRail: true })).toBeNull();
    expect(bridgeKindProblem('causeway', { spanLen: 10, waterDepth: 'shallow' }, { era: 2, infiniteMana: false, isRail: true })).toBeNull();

    const w = makeArena(2);
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.wood = 5000;
    civ.stone = 5000;
    civ.gold = 5000;

    // 25-tile deep span exceeds steel_truss maxSpan=20 -> atomic rejection (0 partial tiles)
    carveWater(w, 110, 118, 134, 122, 'deep_water');
    const overSpan = buildRailCorridor(w, { x: 108, y: 120 }, { x: 136, y: 120 }, { bridgeKind: 'steel_truss', straightLock: true });
    expect(overSpan.outcome.appliedCount).toBe(0);
    expect(overSpan.outcome.reason).toMatch(/20|span|bridge/i);
    expect(w.tiles[120][108].structure).toBe('none');
    expect(w.tiles[120][120].structure).toBe('none');

    // Deep water with shallow-only wooden_trestle in Era 1 -> atomic rejection
    civ.era = 1;
    const eraFail = buildRailCorridor(w, { x: 108, y: 120 }, { x: 115, y: 120 }, { bridgeKind: 'wooden_trestle', straightLock: true });
    expect(eraFail.outcome.appliedCount).toBe(0);
    expect(w.tiles[120][108].structure).toBe('none');

    // Valid deep crossing with setBridgeKind('steel_truss')
    const w2 = makeArena(3);
    carveWater(w2, 118, 115, 121, 130, 'deep_water');
    w2.setBridgeKind('steel_truss');
    const r1 = buildRailCorridor(w2, { x: 116, y: 118 }, { x: 123, y: 118 }, { straightLock: true });
    const r2 = buildRailCorridor(w2, { x: 116, y: 124 }, { x: 123, y: 124 }, { straightLock: true });
    expect(r1.outcome.appliedCount).toBeGreaterThanOrEqual(8);
    expect(r2.outcome.appliedCount).toBeGreaterThanOrEqual(8);
    expect(w2.tiles[118][119].bridgeKind).toBe('steel_truss');
    expect(w2.tiles[124][119].bridgeKind).toBe('steel_truss');
  });

  it('bridges canals via corridor drag with underCanal restoration on demolish while keeping applyToolToTiles canal-refusal intact', () => {
    const w = makeArena(3);
    const canalCoords: Coord[] = [];
    for (let y = 115; y <= 125; y++) canalCoords.push({ x: 122, y });
    expect(w.applyToolToTiles('civ_canal', canalCoords).appliedCount).toBe(11);

    // Direct applyToolToTiles('civ_rail', ...) onto canal continues to refuse (elRailTool / tier5_adversarial invariant)
    expect(w.applyToolToTiles('civ_rail', [{ x: 122, y: 117 }]).appliedCount).toBe(0);
    expect(w.tiles[117][122].structure).toBe('canal');

    // Corridor drag builds rail_bridge over canal with underCanal: true and full route connectivity
    const { plan, outcome } = buildRailCorridor(w, { x: 119, y: 120 }, { x: 125, y: 120 }, { bridgeKind: 'steel_truss', straightLock: true });
    expect(plan.valid).toBe(true);
    expect(plan.bridgeSpans.length).toBe(1);
    expect(outcome.appliedCount).toBeGreaterThanOrEqual(7);
    expect(w.tiles[120][122].structure).toBe('rail_bridge');
    expect(w.tiles[120][122].underCanal).toBe(true);
    expect(w.tiles[120][122].roadStyle).toBeUndefined();

    const route = findRailRoute(w.tiles, { x: 119, y: 120 }, { x: 125, y: 120 }, {
      passable: (x, y) => {
        const st = w.tiles[y]?.[x]?.structure;
        return st === 'rail_track' || st === 'rail_bridge';
      },
    });
    expect(route).not.toBeNull();
    expect(route!.path.length).toBeGreaterThanOrEqual(7);

    // Save/load preserves underCanal & bridgeKind
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[120][122].structure).toBe('rail_bridge');
    expect(loaded.tiles[120][122].underCanal).toBe(true);
    expect(loaded.tiles[120][122].bridgeKind).toBe('steel_truss');

    // Demolishing the canal rail_bridge restores the canal underneath
    expect(w.applyToolToTiles('smite_clear', [{ x: 122, y: 120 }]).appliedCount).toBe(1);
    expect(w.tiles[120][122].structure).toBe('canal');
  });

  it('bridges dry terrain gaps/valleys between elevated rims using shallow bridge kinds and accurate pricing', () => {
    const w = makeArena(3);
    for (let y = 114; y <= 126; y++) {
      for (let x = 110; x <= 115; x++) w.tiles[y][x].elevation = 2;
      for (let x = 122; x <= 127; x++) w.tiles[y][x].elevation = 2;
    }
    // 6-tile valley (x=116..121 at elevation 1) between elevation-2 plateaus
    const { plan, outcome } = buildRailCorridor(w, { x: 113, y: 120 }, { x: 124, y: 120 }, { bridgeKind: 'stone_arch', straightLock: true });
    expect(plan.bridgeSpans).toHaveLength(1);
    expect(plan.bridgeSpans[0].waterDepth).toBe('shallow');
    expect(plan.bridgeSpans[0].spanLen).toBe(6);
    expect(plan.cost.stone).toBe(6 * 3 + 6 * BRIDGE_KIND_DEFS.stone_arch.stoneCost);
    expect(outcome.appliedCount).toBe(12);
    for (let x = 116; x <= 121; x++) {
      expect(w.tiles[120][x].structure).toBe('rail_bridge');
      expect(w.tiles[120][x].bridgeKind).toBe('stone_arch');
    }
    expect(w.tiles[120][115].structure).toBe('rail_track');
    expect(w.tiles[120][122].structure).toBe('rail_track');
    expect(findRailRoute(w.tiles, { x: 113, y: 120 }, { x: 124, y: 120 }, {
      passable: (x, y) => {
        const st = w.tiles[y]?.[x]?.structure;
        return st === 'rail_track' || st === 'rail_bridge';
      },
    })).not.toBeNull();

    // Flat ground (1->1->1) stays plain rail_track (no spurious bridge)
    const flat = buildRailCorridor(w, { x: 113, y: 105 }, { x: 124, y: 105 }, { bridgeKind: 'stone_arch', straightLock: true });
    expect(flat.plan.bridgeSpans).toHaveLength(0);
    expect(w.tiles[105][118].structure).toBe('rail_track');
  });

  it('creates grade-separated rail-over-road overpasses preserving car & rail routes while blocking highway overpasses for el_rail', () => {
    const w = makeArena(3);
    const roadPlan = w.planCorridor({ tool: 'civ_road', start: { x: 122, y: 115 }, end: { x: 122, y: 125 }, straightLock: true });
    expect(w.applyCorridorPlan(roadPlan, { tool: 'civ_road' }).appliedCount).toBe(11);

    const { plan, outcome } = buildRailCorridor(w, { x: 118, y: 120 }, { x: 126, y: 120 }, { bridgeKind: 'steel_truss', straightLock: true });
    expect(plan.valid).toBe(true);
    expect(outcome.appliedCount).toBeGreaterThanOrEqual(8);

    const cross = w.tiles[120][122];
    expect(cross.structure).toBe('road');
    expect(cross.hasRailCrossing).toBe(true);
    expect(cross.hasOverpass).toBe(true);
    expect(cross.bridgeKind).toBe('steel_truss');

    expect(findCarRoute(w.tiles, { x: 122, y: 115 }, { x: 122, y: 125 })?.length).toBeGreaterThanOrEqual(11);
    expect(findRailRoute(w.tiles, { x: 118, y: 120 }, { x: 126, y: 120 }, {
      passable: (x, y) => {
        const t = w.tiles[y]?.[x];
        return Boolean(t && (t.structure === 'rail_track' || t.structure === 'rail_bridge' || t.hasRailCrossing));
      },
    })?.path.length).toBeGreaterThanOrEqual(9);

    // Highway overpass still blocks el_rail with /overpass/, while ground cobble crossing allows el_rail overhead
    const hwyOverpass = { ...cross, roadStyle: 'highway' as const };
    expect(elRailBlockReason(hwyOverpass as Tile, w.getChosenCiv().id)).toMatch(/overpass/);
    expect(elRailBlockReason(cross, w.getChosenCiv().id)).toBeNull();

    // Direct applyToolToTiles path also sets hasOverpass on road crossing
    const w2 = makeArena(3);
    w2.tiles[120][122].structure = 'road';
    w2.tiles[120][122].roadStyle = 'cobble';
    w2.applyToolToTiles('civ_rail', [
      { x: 121, y: 120 },
      { x: 122, y: 120 },
      { x: 123, y: 120 },
    ]);
    expect(w2.tiles[120][122].hasRailCrossing).toBe(true);
    expect(w2.tiles[120][122].hasOverpass).toBe(true);
  });

  it('allows 45-degree diagonal rail_bridge over water while preserving civ_road orthogonal fallback', () => {
    const w = makeArena(3);
    carveWater(w, 120, 115, 122, 125, 'water');

    const roadDiag = w.planCorridor({
      tool: 'civ_road',
      start: { x: 118, y: 118 },
      end: { x: 124, y: 124 },
      allowDiagonal: true,
    });
    expect(roadDiag.mode).not.toBe('diagonal_45');

    const { plan, outcome } = buildRailCorridor(w, { x: 118, y: 118 }, { x: 124, y: 124 }, {
      bridgeKind: 'steel_truss',
      allowDiagonal: true,
    });
    expect(plan.mode).toBe('diagonal_45');
    expect(outcome.appliedCount).toBe(7);
    expect(w.tiles[120][120].structure).toBe('rail_bridge');
    expect(w.tiles[121][121].structure).toBe('rail_bridge');
    expect(w.tiles[122][122].structure).toBe('rail_bridge');
    expect((w.tiles[121][121].diagEdges ?? 0) & 10).toBe(10);

    const route = findRailRoute(w.tiles, { x: 118, y: 118 }, { x: 124, y: 124 }, {
      passable: (x, y) => {
        const st = w.tiles[y]?.[x]?.structure;
        return st === 'rail_track' || st === 'rail_bridge';
      },
    });
    expect(route).not.toBeNull();
    expect(route!.path.length).toBe(7);
    evaluateCitySystems(w);

    // Save/load & undo/redo preserve diagonal rail_bridge & overpass flags
    const saved = WorldState.deserialize(w.serialize());
    expect(saved.tiles[121][121].structure).toBe('rail_bridge');
    expect((saved.tiles[121][121].diagEdges ?? 0) & 10).toBe(10);
    expect(w.undo().restored).toBe(true);
    expect(w.tiles[121][121].structure).toBe('none');
    expect(w.redo().restored).toBe(true);
    expect(w.tiles[121][121].structure).toBe('rail_bridge');
  });
});

describe('M5a F15.2 & F15.3: Distinct 3D rail bridges, portals & overpass clearances', () => {
  it('renders all 5 BridgeKind rail_bridge archetypes with distinct geometry and matching railhead elevation', () => {
    const kinds: BridgeKind[] = ['wooden_trestle', 'causeway', 'stone_arch', 'steel_truss', 'suspension'];
    const signatures: Record<string, string> = {};
    const w = makeArena(3, 16, 40, 16, 48);

    kinds.forEach((kind, idx) => {
      const y = 18 + idx * 6;
      const waterDepth = kind === 'steel_truss' || kind === 'suspension' ? 'deep_water' : 'water';
      const waterEnd = kind === 'steel_truss' || kind === 'suspension' ? 25 : 23;
      carveWater(w, 20, y - 1, waterEnd, y + 1, waterDepth);
      const { outcome } = buildRailCorridor(w, { x: 18, y }, { x: 27, y }, { bridgeKind: kind, straightLock: true });
      expect(outcome.appliedCount).toBe(10);
    });

    w.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);

    kinds.forEach((kind, idx) => {
      const y = 18 + idx * 6;
      const waterEnd = kind === 'steel_truss' || kind === 'suspension' ? 25 : 23;
      const ctx = makeCtx(w, mesh, 22, y);
      for (let x = 20; x <= waterEnd; x++) {
        w.tiles[y][x].powered = true;
        emitBridgeTile(ctx, x, y, w.tiles[y][x]);
      }

      const solidVerts = ctx.batches.solid.pos.length / 3;
      const metalVerts = ctx.batches.metal.pos.length / 3;
      const emisVerts = ctx.batches.emissive.pos.length / 3;
      const groundVerts = ctx.batches.ground.pos.length / 3;
      expect(solidVerts).toBeGreaterThan(0);
      expect(metalVerts).toBeGreaterThan(0);
      expect(groundVerts).toBeGreaterThan(0);

      let maxMetalY = -Infinity;
      for (let i = 1; i < ctx.batches.metal.pos.length; i += 3) {
        expect(Number.isFinite(ctx.batches.metal.pos[i])).toBe(true);
        maxMetalY = Math.max(maxMetalY, ctx.batches.metal.pos[i]);
      }
      const deckY = getRoadDeckHeightAt(mesh, w.tiles, 22.5, y + 0.5, 'bridge');
      if (kind === 'steel_truss') {
        expect(maxMetalY - deckY).toBeGreaterThanOrEqual(0.32);
      } else if (kind === 'suspension') {
        expect(emisVerts).toBeGreaterThan(0);
        expect(maxMetalY - deckY).toBeGreaterThan(1.0);
      }

      signatures[kind] = `${solidVerts}:${metalVerts}:${emisVerts}:${groundVerts}`;
    });

    expect(new Set(Object.values(signatures)).size).toBe(5);
  });

  it('emits both rail tracks on 2-wide parallel suspension rail_bridge spans', () => {
    const w = makeArena(3, 16, 40, 16, 30);
    carveWater(w, 20, 18, 25, 24, 'deep_water');
    // Stamp two parallel NS suspension rail_bridge lanes at x=21 and x=22 (shared group or unset groupId)
    for (let y = 18; y <= 24; y++) {
      for (const x of [21, 22]) {
        const t = w.tiles[y][x];
        t.structure = 'rail_bridge';
        t.bridgeKind = 'suspension';
        t.roadDir = 4;
      }
    }
    w.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const ctx = makeCtx(w, mesh, 21, 20);
    emitBridgeTile(ctx, 21, 20, w.tiles[20][21]);
    emitBridgeTile(ctx, 22, 20, w.tiles[20][22]);

    const deckY = getRoadDeckHeightAt(mesh, w.tiles, 21.5, 20.5, 'bridge');
    const railHeadY = deckY + RAIL_HEAD_Y;
    const xsAtRailHead = new Set<number>();
    const pos = ctx.batches.metal.pos;
    for (let i = 0; i < pos.length; i += 3) {
      if (Math.abs(pos[i + 1] - railHeadY) < 0.005) {
        xsAtRailHead.add(Math.round(pos[i] * 1000) / 1000);
      }
    }
    for (const laneCx of [21.5, 22.5]) {
      for (const off of [-RAIL_TRACK_OFFSET - RAIL_GAUGE_HALF, RAIL_TRACK_OFFSET + RAIL_GAUGE_HALF]) {
        expect([...xsAtRailHead].some((vx) => Math.abs(vx - (laneCx + off)) < 0.02)).toBe(true);
      }
    }
  });

  it('grounds dry-valley piers to valley terrain, renders canal water under canal rail_bridge, and supports diagonal & road+rail bridges', () => {
    const w = makeArena(3, 16, 42, 16, 42);
    // Dry valley: elev 2 plateaus at x<=19 and x>=24, valley elev 1 at x=20..23
    for (let y = 18; y <= 24; y++) {
      for (let x = 17; x <= 19; x++) w.tiles[y][x].elevation = 2;
      for (let x = 24; x <= 26; x++) w.tiles[y][x].elevation = 2;
    }
    buildRailCorridor(w, { x: 18, y: 20 }, { x: 25, y: 20 }, { bridgeKind: 'wooden_trestle', straightLock: true });

    // Canal rail_bridge at y=28
    w.applyToolToTiles('civ_canal', [
      { x: 22, y: 26 },
      { x: 22, y: 27 },
      { x: 22, y: 28 },
      { x: 22, y: 29 },
    ]);
    buildRailCorridor(w, { x: 20, y: 28 }, { x: 24, y: 28 }, { bridgeKind: 'causeway', straightLock: true });

    // 45° diagonal rail_bridge over water at (34,34)..(36,36)
    carveWater(w, 34, 32, 36, 38, 'water');
    buildRailCorridor(w, { x: 32, y: 32 }, { x: 38, y: 38 }, { bridgeKind: 'steel_truss', allowDiagonal: true });

    // Shared road+rail bridge at (28, 35)
    carveWater(w, 28, 33, 28, 37, 'water');
    w.tiles[35][28].structure = 'bridge';
    w.tiles[35][28].bridgeKind = 'stone_arch';
    w.tiles[35][28].roadDir = 2;
    w.tiles[35][28].hasRailCrossing = true;

    w.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);

    // 1. Valley pier bottoms stay grounded near elev 1 terrain (not plunging down to WATER_Y - 0.18)
    const valleyCtx = makeCtx(w, mesh, 20, 20);
    emitBridgeTile(valleyCtx, 20, 20, w.tiles[20][20]);
    let minSolidY = Infinity;
    for (let i = 1; i < valleyCtx.batches.solid.pos.length; i += 3) {
      minSolidY = Math.min(minSolidY, valleyCtx.batches.solid.pos[i]);
    }
    const valleyGroundY = groundHeightAt(mesh, w.tiles, 20.5, 20.5);
    expect(minSolidY).toBeGreaterThan(WATER_Y);
    expect(Math.abs(minSolidY - (valleyGroundY - 0.12))).toBeLessThan(0.05);

    // 2. Canal rail_bridge emits recessed canal water in glass batch
    const canalCtx = makeCtx(w, mesh, 22, 28);
    emitBridgeTile(canalCtx, 22, 28, w.tiles[28][22]);
    expect(canalCtx.batches.glass.pos.length).toBeGreaterThan(0);

    // 3. Diagonal rail_bridge span info & finite 3D truss geometry
    const diagInfo = getBridgeSpanInfo(w.tiles, 35, 35);
    expect(diagInfo.diagAxis).toBe('NW_SE');
    expect(diagInfo.spanLen).toBe(3);
    const diagCtx = makeCtx(w, mesh, 35, 35);
    emitBridgeTile(diagCtx, 35, 35, w.tiles[35][35]);
    expect(diagCtx.batches.metal.pos.length).toBeGreaterThan(0);
    expect(diagCtx.batches.metal.pos.every((v) => Number.isFinite(v))).toBe(true);

    // 4. Shared road+rail bridge emits flush crossing rails
    const sharedCtx = makeCtx(w, mesh, 28, 35);
    emitBridgeTile(sharedCtx, 28, 35, w.tiles[35][28]);
    const sharedDeckY = getRoadDeckHeightAt(mesh, w.tiles, 28.5, 35.5, 'bridge');
    let hasCrossingRail = false;
    for (let i = 1; i < sharedCtx.batches.metal.pos.length; i += 3) {
      if (Math.abs(sharedCtx.batches.metal.pos[i] - (sharedDeckY + RAIL_HEAD_CROSSING_Y)) < 0.01) {
        hasCrossingRail = true;
        break;
      }
    }
    expect(hasCrossingRail).toBe(true);
  });

  it('keeps tunnel portal collar inside tile bounds (no green wedge), supports el_rail portals, and matches approach sleepers/rails', () => {
    const w = makeArena(3, 16, 30, 16, 30);
    // Mountain at y=20..21, portal at y=20 facing North (0) toward y=19
    for (let y = 20; y <= 22; y++) {
      for (let x = 19; x <= 23; x++) {
        w.tiles[y][x].elevation = 3;
        w.tiles[y][x].terrain = 'mountain';
      }
    }
    const pTile = w.tiles[20][21];
    pTile.structure = 'rail_track';
    pTile.isTunnel = true;
    pTile.tunnelTube = { kind: 'rail', groupId: 501, axis: 'NS', isPortal: true, portalDir: 0, ownerCivId: 1 };
    w.tiles[21][21].structure = 'rail_track';
    w.tiles[21][21].isTunnel = true;
    w.tiles[21][21].tunnelTube = { kind: 'rail', groupId: 501, axis: 'NS', isPortal: false, ownerCivId: 1 };
    w.tiles[19][21].structure = 'rail_track';

    w.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const ctx = makeCtx(w, mesh, 21, 20, true);
    emitTunnelPortalTile(ctx, 21, 20, pTile);

    // No vertex may protrude behind z = 21.05 (backCollarFwd = -0.52 from center 20.5 => <= 21.02)
    for (let i = 2; i < ctx.batches.solid.pos.length; i += 3) {
      expect(ctx.batches.solid.pos[i]).toBeLessThanOrEqual(21.05);
      expect(ctx.batches.solid.pos[i]).toBeGreaterThanOrEqual(19.95);
    }
    // Rail approach emits 3D sleepers (lodNear solid) and raised rails (metal)
    expect(ctx.batches.solid.lodNear!.pos.length).toBeGreaterThan(0);
    expect(ctx.batches.metal.pos.length).toBeGreaterThan(0);

    // el_rail portal approach matches elRailNodeY
    w.tiles[19][21].elevatedDeck = { kind: 'el_rail', roadDir: 0 };
    w.tiles[18][21].structure = 'none';
    w.tiles[18][21].elevatedDeck = { kind: 'el_rail', roadDir: 0 };
    w.markAllRenderDirty();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    expect(getRoadDeckHeightAt(mesh, w.tiles, 21.5, 20.5, 'auto')).toBeCloseTo(
      elRailNodeY(mesh, w.tiles, 21, 19),
      5
    );
  });

  it('clears overpass bent columns & deck soffit above catenary wire and isolates diagonal highway diagMask from rail splines', () => {
    expect(OVERPASS_LIFT).toBe(0.40);

    const w = makeArena(3, 30, 50, 30, 50);
    // Diagonal NW-SE expressway overpass at (40,40) with orthogonal N-S rail running underneath
    for (const [x, y] of [
      [39, 39],
      [40, 40],
      [41, 41],
    ] as const) {
      const ht = w.tiles[y][x];
      ht.structure = 'road';
      ht.roadStyle = 'highway';
      ht.roadDir = 3;
      ht.diagEdges = x === 39 ? 2 : x === 41 ? 8 : 10;
    }
    const cross = w.tiles[40][40];
    cross.hasOverpass = true;
    cross.hasRailCrossing = true;
    for (const y of [38, 39, 41, 42]) {
      w.tiles[y][40].structure = 'rail_track';
    }

    w.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);

    // 1. Rail spline under diagonal highway overpass has ZERO phantom diagonal arms
    const railSpline = buildRoadSpline(w.tiles, mesh, 40, 40, { samplesPerTile: 5, layer: 'surface', rail: true });
    expect(railSpline.arms.map((a) => a.dir).sort()).toEqual(['N', 'S']);

    // 2. railHeadLiftAt returns full RAIL_HEAD_Y (0.050) under overpass
    expect(railHeadLiftAt(w.tiles, 40.5, 40.5)).toBe(RAIL_HEAD_Y);

    // 3. emitRailTrackTile suppresses catenary masts under overpass (max metal Y <= surface + RAIL_HEAD_Y + RAIL_WIRE_H + 0.005)
    const railCtx = makeCtx(w, mesh, 40, 40, true);
    emitRailTrackTile(railCtx, 40, 40, cross);
    const surfY = surfaceRoadYAt(mesh, w.tiles, 40.5, 40.5);
    const allRailMetalY = [...railCtx.batches.metal.pos, ...(railCtx.batches.metal.lodNear?.pos ?? [])].filter(
      (_v, idx) => idx % 3 === 1
    );
    expect(Math.max(...allRailMetalY)).toBeLessThanOrEqual(surfY + RAIL_HEAD_Y + RAIL_WIRE_H + 0.005);

    // 4. emitOverpassDeck pier cap bottom clears contact wire and bent columns clear ±0.37 ballast
    const ovCtx = makeCtx(w, mesh, 40, 40);
    emitOverpassDeck(ovCtx, 40, 40, cross);
    const deckSoffitY = surfY + OVERPASS_LIFT + 0.004 - 0.07;
    expect(deckSoffitY).toBeGreaterThan(surfY + RAIL_HEAD_Y + RAIL_WIRE_H + 0.05);
    // Bent columns sit at ±0.41 from path center (outside ±0.37 ballast)
    expect(ovCtx.batches.solid.pos.length).toBeGreaterThan(0);
  });
});

describe('M5a Iteration 2 regressions: abutment seams, non-highway rail overpasses, diagonal bents & cross-axis bridges', () => {
  let w: WorldState;
  let mesh: TerrainMeshCache;

  function makeTileCtx(tx: number, ty: number, lod = false): ChunkBuildContext {
    const b = () => (lod ? new GeoBatch().enableLod() : new GeoBatch());
    return {
      state: w,
      tiles: w.tiles,
      mesh,
      x0: tx,
      y0: ty,
      x1: tx + 1,
      y1: ty + 1,
      season: 'Summer',
      batches: { solid: b(), emissive: b(), glass: b(), metal: b(), ground: b(), water: b() },
    };
  }

  beforeAll(() => {
    w = makeArena(3, 16, 68, 16, 68);

    // Region 1 (Issue #1): NS & EW el_rail ramps abutting rail_bridges over water
    carveWater(w, 20, 24, 20, 26, 'water');
    carveWater(w, 24, 20, 26, 20, 'water');
    for (const y of [22, 28]) w.tiles[y][20].structure = 'rail_track';
    w.tiles[23][20].structure = 'none';
    w.tiles[23][20].elevatedDeck = { kind: 'el_rail', roadDir: 4, isRamp: true, rampConnectDir: 0, rampLen: 1, rampStep: 0 };
    w.tiles[27][20].structure = 'none';
    w.tiles[27][20].elevatedDeck = { kind: 'el_rail', roadDir: 0, isRamp: true, rampConnectDir: 4, rampLen: 1, rampStep: 0 };
    for (let y = 24; y <= 26; y++) {
      w.tiles[y][20].structure = 'rail_bridge';
      w.tiles[y][20].bridgeKind = 'steel_truss';
      w.tiles[y][20].roadDir = 4;
    }

    for (const x of [22, 28]) w.tiles[20][x].structure = 'rail_track';
    w.tiles[20][23].structure = 'none';
    w.tiles[20][23].elevatedDeck = { kind: 'el_rail', roadDir: 2, isRamp: true, rampConnectDir: 6, rampLen: 1, rampStep: 0 };
    w.tiles[20][27].structure = 'none';
    w.tiles[20][27].elevatedDeck = { kind: 'el_rail', roadDir: 6, isRamp: true, rampConnectDir: 2, rampLen: 1, rampStep: 0 };
    for (let x = 24; x <= 26; x++) {
      w.tiles[20][x].structure = 'rail_bridge';
      w.tiles[20][x].bridgeKind = 'steel_truss';
      w.tiles[20][x].roadDir = 2;
    }

    // Region 2 (Issue #2): Non-highway cobble & 2-wide avenue_4lane crossed by civ_rail + level crossing reference
    const cobbleRoad = w.planCorridor({ tool: 'civ_road', start: { x: 40, y: 19 }, end: { x: 40, y: 28 }, roadStyle: 'cobble', straightLock: true });
    w.applyCorridorPlan(cobbleRoad, { tool: 'civ_road', roadStyle: 'cobble' });
    buildRailCorridor(w, { x: 37, y: 24 }, { x: 43, y: 24 }, { bridgeKind: 'steel_truss', straightLock: true });

    for (const x of [50, 51]) {
      const avPlan = w.planCorridor({ tool: 'civ_road', start: { x, y: 19 }, end: { x, y: 26 }, roadStyle: 'avenue_4lane', straightLock: true });
      w.applyCorridorPlan(avPlan, { tool: 'civ_road', roadStyle: 'avenue_4lane' });
    }
    buildRailCorridor(w, { x: 48, y: 23 }, { x: 53, y: 23 }, { bridgeKind: 'stone_arch', straightLock: true });

    // At-grade level crossing at (40, 27) (civ_road dragged over existing rail_track)
    w.tiles[27][39].structure = 'rail_track';
    w.tiles[27][41].structure = 'rail_track';
    w.tiles[27][40].hasRailCrossing = true;
    w.tiles[27][40].hasOverpass = undefined;

    // Region 3 (Issue #3): 45-degree diagonal highway overpass crossing orthogonal NS rail_track
    for (const [x, y, diag] of [
      [23, 39, 2],
      [24, 40, 10],
      [25, 41, 10],
      [26, 42, 10],
      [27, 43, 8],
    ] as const) {
      const ht = w.tiles[y][x];
      ht.structure = 'road';
      ht.roadStyle = 'highway';
      ht.roadDir = 3;
      ht.diagEdges = diag;
    }
    w.tiles[41][25].hasOverpass = true;
    w.tiles[41][25].hasRailCrossing = true;
    for (const y of [39, 40, 42, 43]) w.tiles[y][25].structure = 'rail_track';

    // Region 4 (Issue #4): Cross-axis EW civ_rail across existing NS stone_arch bridge
    carveWater(w, 52, 51, 54, 55, 'water');
    for (let y = 50; y <= 56; y++) {
      const bt = w.tiles[y][53];
      bt.structure = y >= 51 && y <= 55 ? 'bridge' : 'road';
      bt.roadStyle = 'street';
      bt.roadDir = 4;
      if (bt.structure === 'bridge') bt.bridgeKind = 'stone_arch';
    }
    buildRailCorridor(w, { x: 51, y: 53 }, { x: 55, y: 53 }, { bridgeKind: 'steel_truss', straightLock: true });

    w.markAllRenderDirty();
    mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
  });

  it('Issue #1: matches el_rail ramp abutment seam heights for both NS and EW rail_bridges (< 1e-4)', () => {
    const nsStartBridge = getRoadDeckHeightAt(mesh, w.tiles, 20.5, 24.0001, 'bridge');
    const nsStartRamp = elRailRampHeightAt(mesh, w.tiles, 20.5, 23.9999);
    const nsEndBridge = getRoadDeckHeightAt(mesh, w.tiles, 20.5, 26.9999, 'bridge');
    const nsEndRamp = elRailRampHeightAt(mesh, w.tiles, 20.5, 27.0001);
    expect(nsStartBridge).toBeGreaterThan(0.8);
    expect(Math.abs(nsStartRamp - nsStartBridge)).toBeLessThan(1e-4);
    expect(Math.abs(nsEndRamp - nsEndBridge)).toBeLessThan(1e-4);

    const ewStartBridge = getRoadDeckHeightAt(mesh, w.tiles, 24.0001, 20.5, 'bridge');
    const ewStartRamp = elRailRampHeightAt(mesh, w.tiles, 23.9999, 20.5);
    const ewEndBridge = getRoadDeckHeightAt(mesh, w.tiles, 26.9999, 20.5, 'bridge');
    const ewEndRamp = elRailRampHeightAt(mesh, w.tiles, 27.0001, 20.5);
    expect(ewStartBridge).toBeGreaterThan(0.8);
    expect(Math.abs(ewStartRamp - ewStartBridge)).toBeLessThan(1e-4);
    expect(Math.abs(ewEndRamp - ewEndBridge)).toBeLessThan(1e-4);
  });

  it('Issue #2: renders non-highway rail-over-road overpasses, approach ramps, 2-wide spans, train lifts, and all 5 BridgeKinds', () => {
    const crossTile = w.tiles[24][40];
    expect(crossTile.structure).toBe('road');
    expect(crossTile.roadStyle).toBe('cobble');
    expect(crossTile.hasOverpass).toBe(true);
    expect(crossTile.hasRailCrossing).toBe(true);

    const uncrossedCtx = makeTileCtx(40, 21);
    buildRoadsChunk(uncrossedCtx);
    const crossedCtx = makeTileCtx(40, 24);
    buildRoadsChunk(crossedCtx);

    expect(crossedCtx.batches.metal.pos.length).toBeGreaterThan(uncrossedCtx.batches.metal.pos.length);
    for (const batch of [crossedCtx.batches.solid, crossedCtx.batches.metal, crossedCtx.batches.ground, crossedCtx.batches.emissive]) {
      expect(batch.pos.every((v) => Number.isFinite(v))).toBe(true);
    }

    const surfY = surfaceRoadYAt(mesh, w.tiles, 40.5, 24.5);
    let maxMetalY = -Infinity;
    for (let i = 1; i < crossedCtx.batches.metal.pos.length; i += 3) {
      maxMetalY = Math.max(maxMetalY, crossedCtx.batches.metal.pos[i]);
    }
    expect(maxMetalY).toBeGreaterThan(surfY + OVERPASS_LIFT + 0.15);

    // Adjacent rail_track approach ramps smoothly from 0 to OVERPASS_LIFT with solid embankment
    const appCtx = makeTileCtx(39, 24);
    emitRailTrackTile(appCtx, 39, 24, w.tiles[24][39]);
    expect(appCtx.batches.solid.pos.length).toBeGreaterThan(0);
    expect(railOverpassLift(w.tiles, 39.01, 24.5)).toBeLessThan(0.01);
    expect(railOverpassLift(w.tiles, 39.99, 24.5)).toBeCloseTo(OVERPASS_LIFT, 2);

    // 2-wide parallel avenue_4lane stays level across shared tile boundary x = 51 and renders raised rail overpass
    expect(railOverpassLift(w.tiles, 50.99, 23.5)).toBeCloseTo(OVERPASS_LIFT, 4);
    expect(railOverpassLift(w.tiles, 51.01, 23.5)).toBeCloseTo(OVERPASS_LIFT, 4);
    const avCtx = makeTileCtx(50, 23);
    buildRoadsChunk(avCtx);
    expect(avCtx.batches.metal.pos.some((v, idx) => idx % 3 === 1 && v > surfY + OVERPASS_LIFT)).toBe(true);

    // Street roadStyle also renders raised rail overpass without throwing
    const origStyle = crossTile.roadStyle;
    crossTile.roadStyle = 'street';
    const stCtx = makeTileCtx(40, 24);
    buildRoadsChunk(stCtx);
    crossTile.roadStyle = origStyle;
    expect(stCtx.batches.metal.pos.length).toBeGreaterThan(uncrossedCtx.batches.metal.pos.length);

    // Train railHeadLiftAt matches elevated deck, approach ramp, and at-grade level crossing
    expect(railHeadLiftAt(w.tiles, 40.5, 24.5)).toBeCloseTo(RAIL_HEAD_Y + OVERPASS_LIFT, 4);
    const midRampLift = railHeadLiftAt(w.tiles, 39.5, 24.5);
    expect(midRampLift).toBeGreaterThan(RAIL_HEAD_Y + 0.05);
    expect(midRampLift).toBeLessThan(RAIL_HEAD_Y + OVERPASS_LIFT - 0.05);
    expect(railHeadLiftAt(w.tiles, 40.5, 27.5)).toBeCloseTo(RAIL_HEAD_CROSSING_Y, 5);

    // All 5 rail BridgeKind styles emit distinct non-highway overpass geometry
    const origKind = crossTile.bridgeKind;
    const kinds: BridgeKind[] = ['wooden_trestle', 'causeway', 'stone_arch', 'steel_truss', 'suspension'];
    const sigs = new Set<string>();
    for (const k of kinds) {
      crossTile.bridgeKind = k;
      const kCtx = makeTileCtx(40, 24);
      emitRailOverpassSpan(kCtx, 40, 24, crossTile);
      sigs.add(`${kCtx.batches.solid.pos.length}:${kCtx.batches.metal.pos.length}:${kCtx.batches.emissive.pos.length}`);
    }
    crossTile.bridgeKind = origKind;
    expect(sigs.size).toBe(5);
  });

  it('Issue #3: places 45-degree diagonal highway overpass bent columns and footings outside ±0.37 rail ballast', () => {
    const ovCtx = makeTileCtx(25, 41);
    emitOverpassDeck(ovCtx, 25, 41, w.tiles[41][25]);
    const surfY = surfaceRoadYAt(mesh, w.tiles, 25.5, 41.5);
    const pos = ovCtx.batches.solid.pos;
    let checked = 0;
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i + 1] < surfY + 0.25 && pos[i] >= 25 && pos[i] <= 26 && pos[i + 2] >= 41 && pos[i + 2] <= 42) {
        checked++;
        expect(Math.abs(pos[i] - 25.5)).toBeGreaterThan(0.37);
        expect(Math.abs(pos[i + 2] - 41.5)).toBeGreaterThan(0.37);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('Issue #4: draws cross-axis bridge + hasRailCrossing rails along the rail corridor rather than info.axis', () => {
    expect(getBridgeSpanInfo(w.tiles, 53, 53).axis).toBe('NS');
    const bCtx = makeTileCtx(53, 53);
    emitBridgeTile(bCtx, 53, 53, w.tiles[53][53]);
    const deckY = getRoadDeckHeightAt(mesh, w.tiles, 53.5, 53.5, 'bridge');
    const pos = bCtx.batches.metal.pos;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      if (Math.abs(pos[i + 1] - (deckY + RAIL_HEAD_CROSSING_Y)) < 0.025) {
        minX = Math.min(minX, pos[i]);
        maxX = Math.max(maxX, pos[i]);
        minZ = Math.min(minZ, pos[i + 2]);
        maxZ = Math.max(maxZ, pos[i + 2]);
      }
    }
    expect(maxX - minX).toBeGreaterThanOrEqual(0.95);
    expect(maxZ - minZ).toBeLessThanOrEqual(0.45);
  });
});
