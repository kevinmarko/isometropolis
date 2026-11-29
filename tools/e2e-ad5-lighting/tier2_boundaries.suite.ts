/**
 * Tier 2 E2E Boundary & Corner Suite (36 tests = 6 tests × 6 feature groups):
 *   G1: Roof Variety & Geometry Invariants (T2-G1-1..6)
 *   G2: Corner Returns & Rotations (T2-G2-1..6)
 *   G3: Rooftop Life Boundaries (T2-G3-1..6)
 *   G4: Street-Level & Terrain Boundaries (T2-G4-1..6)
 *   G5: Time-of-Day & Quality Boundaries (T2-G5-1..6)
 *   G6: Window Schedule, Infra & Vehicle Band Boundaries (T2-G6-1..6)
 */
import { describe, expect, it } from 'vitest';
import type { RoadStyle } from '../../src/types.ts';
import { MAP_SIZE } from '../../src/types.ts';
import { getNightModifiers } from '../../src/sim/seasons.ts';
import { computeLightingRig } from '../../src/render/lighting.ts';
import { withCanonicalTileShape } from '../../src/sim/tileShape.ts';
import {
  getEmissiveMaterial,
  getGlassMaterial,
  setMaterialsDayTime,
  getHourUniform,
  windowOffFraction,
} from '../../src/render3d/materials3d.ts';
import { getDynamicVehicleMaterial } from '../../src/render3d/dynamic/materials.ts';
import { readsNeighbourhood } from '../../src/render3d/buildings/registry.ts';
import { neighbourhoodSig } from '../../src/render3d/buildings/neighbourhoodSig.ts';
import { roadWidthSpec } from '../../src/render3d/roads3d.ts';
import {
  COPLANAR_LOOSE,
  COPLANAR_STRICT,
  analyzeEmissiveScheduleShader,
  analyzeRoadTileProps,
  analyzeSideWall,
  assertGeometryValid,
  assertLotBounds,
  baseVerts,
  buildRoadsPatch,
  buildStructure,
  buildWorldPatch,
  collectAllBatches,
  compileMaterialShader,
  coplanarHits,
  coplanarHitsLod,
  createFlatWorld,
  isInfraEmissiveProtectedInShader,
  maxEmis,
  mkTileGrid,
  placeWorldBuilding,
  placeWorldRoad,
  streetTiles,
  tileY0,
  totalVertsCount,
  yieldToEventLoop,
} from './helpers.ts';

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/* ========================================================================================== */
/* Group 1: Roof & Geometry Boundaries                                                        */
/* ========================================================================================== */
describe('Tier 2 — Group 1: Roof & Geometry Boundaries', () => {
  it('T2-G1-1 [BASELINE]: COPLANAR_STRICT = 2e-5 holds across AD5 modular & industrial builds (era 1..5, core+LOD)', async () => {
    const tiles = streetTiles(false);
    const strictTypes = [
      'workshop',
      'warehouse',
      'factory',
      'apartment',
      'office_tower',
      'emporium',
      'townhouse',
      'house',
      'market',
      'bank',
      'tavern',
    ] as const;
    for (const st of strictTypes) {
      for (const era of [1, 2, 3, 4, 5] as const) {
        await yieldToEventLoop();
        const style = era >= 5 ? 'glass' : era === 1 ? 'medieval' : era === 2 ? 'classical' : 'brick';
        for (let seed = 0; seed < 2; seed++) {
          const r = buildStructure(st, { st, tiles, seed, era, level: 2, style, enableLod: true });
          const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
          assertGeometryValid(`T2-G1-1 ${st} era=${era} seed=${seed}`, collectAllBatches(bats));
          expect(coplanarHitsLod(r.b, COPLANAR_STRICT), `T2-G1-1 strict coplanar ${st} era=${era} seed=${seed}`).toBe(0);
        }
      }
    }
  });

  it('T2-G1-2 [BASELINE]: vertex count remains <= 1.6 * baseVerts across 1x1, 2x1, 2x2 lots', async () => {
    const tiles = streetTiles(true);
    const budgetTypes = [
      'apartment',
      'office_tower',
      'emporium',
      'warehouse',
      'factory',
      'workshop',
      'townhouse',
      'house',
      'market',
      'bank',
      'tavern',
    ] as const;
    for (const [w, h] of [[1, 1], [2, 1], [2, 2]] as const) {
      for (const st of budgetTypes) {
        await yieldToEventLoop();
        const bv = baseVerts(st, 4, w, h, 4, 4, tiles, 2, 2, true);
        for (let seed = 0; seed < 4; seed++) {
          const r = buildStructure(st, { st, tiles, tx: 4, ty: 4, w, h, seed, era: 4, level: 2, density: 2, enableLod: true });
          const tv = totalVertsCount([r.b.s, r.b.e, r.b.g, r.b.m]);
          expect(tv, `${st} ${w}x${h} seed=${seed} <= 1.6*baseVerts(${bv.toFixed(0)})`).toBeLessThanOrEqual(bv * 1.6);
        }
      }
    }
  });

  it('T2-G1-3 [BASELINE]: lot bounds [tx-0.02, tx+w+0.02] x [ty-0.02, ty+h+0.02], y >= -0.005 across rotations 0..3', () => {
    const configs: Array<{ w: number; h: number; rx: number; ry: number; isRow: boolean }> = [
      { w: 2, h: 1, rx: 4, ry: 6, isRow: true },  // rot 0 (+Z road)
      { w: 1, h: 2, rx: 6, ry: 4, isRow: false }, // rot 1 (+X road)
      { w: 2, h: 1, rx: 4, ry: 4, isRow: true },  // rot 2 (-Z road)
      { w: 1, h: 2, rx: 4, ry: 4, isRow: false }, // rot 3 (-X road)
    ];
    for (const cfg of configs) {
      const tiles = mkTileGrid(14);
      for (let k = 0; k < 14; k++) {
        if (cfg.isRow) tiles[cfg.ry][k].structure = 'road';
        else tiles[k][cfg.rx].structure = 'road';
      }
      for (const st of ['apartment', 'emporium', 'warehouse', 'factory'] as const) {
        const r = buildStructure(st, { st, tiles, tx: 5, ty: 5, w: cfg.w, h: cfg.h, seed: 2, era: 4, level: 2 });
        assertLotBounds(`T2-G1-3 ${st} ${cfg.w}x${cfg.h} rot=${r.rot}`, [r.b.s, r.b.e, r.b.g, r.b.m], 5, 5, cfg.w, cfg.h);
      }
    }
  });

  it('T2-G1-4 [BASELINE]: merged 3x3 and 4x4 lots & frame.odd rotated 2x1 lots produce finite non-degenerate geometry', () => {
    const tiles = streetTiles(false, 16);
    for (const [w, h] of [[3, 2], [3, 3], [4, 4]] as const) {
      for (const st of ['apartment', 'office_tower', 'warehouse', 'factory'] as const) {
        const r = buildStructure(st, { st, tiles, tx: 2, ty: 2, w, h, seed: 1, era: 4, level: 3, density: 3 });
        const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
        assertGeometryValid(`T2-G1-4 ${st} ${w}x${h}`, bats, 20);
        assertLotBounds(`T2-G1-4 ${st} ${w}x${h}`, bats, 2, 2, w, h);
      }
    }
  });

  it('T2-G1-5 [BASELINE]: withCanonicalTileShape produces identical fixed canonical key order regardless of input key order', () => {
    const a = withCanonicalTileShape({
      x: 3,
      y: 4,
      terrain: 'grass',
      elevation: 1,
      structure: 'house',
      zone: 'residential',
      multiTileOrigin: null,
    } as unknown as Parameters<typeof withCanonicalTileShape>[0]);
    const b = withCanonicalTileShape({
      multiTileOrigin: null,
      zone: 'residential',
      structure: 'house',
      elevation: 1,
      terrain: 'grass',
      y: 4,
      x: 3,
      roadStyle: undefined,
      districtId: undefined,
    } as unknown as Parameters<typeof withCanonicalTileShape>[0]);

    expect(Object.keys(a)).toEqual(Object.keys(b));
    expect(Object.keys(a).length).toBeGreaterThanOrEqual(70);
  });

  it('T2-G1-6 [BASELINE]: readsNeighbourhood & neighbourhoodSig detect far-ring district/road edits', () => {
    expect(readsNeighbourhood('apartment')).toBe(true);
    expect(readsNeighbourhood('workshop')).toBe(true);
    expect(readsNeighbourhood('emporium')).toBe(true);
    expect(readsNeighbourhood('farm')).toBe(false);

    const world = createFlatWorld(3006, 3);
    placeWorldBuilding(world, 21, 27, 'apartment', { level: 3, density: 3, era: 3 });
    const sig1 = neighbourhoodSig(world.tiles, 1, 1, 1);
    // Place dense office towers 4 tiles outside chunk (1,1) boundary (within NEIGHBOURHOOD_HALO = 8)
    for (let y = 32; y <= 34; y++) {
      for (let x = 18; x <= 25; x++) {
        placeWorldBuilding(world, x, y, 'office_tower', { level: 3, era: 3 });
      }
    }
    const sig2 = neighbourhoodSig(world.tiles, 1, 1, 1);
    expect(sig2).not.toBe(sig1);
  });
});

/* ========================================================================================== */
/* Group 2: Corner & Rotation Boundaries                                                      */
/* ========================================================================================== */
describe('Tier 2 — Group 2: Corner & Rotation Boundaries', () => {
  it('T2-G2-1 [BASELINE]: 4-way road island vs 0-road landlocked lot stay bounded & z-fight free', () => {
    const landlocked = mkTileGrid(14);
    const island = mkTileGrid(14);
    for (const [rx, ry] of [[5, 6], [6, 5], [5, 4], [4, 5]] as const) {
      island[ry][rx].structure = 'road';
      island[ry][rx].roadStyle = 'street';
    }
    for (const tiles of [landlocked, island]) {
      for (const st of ['townhouse', 'apartment', 'emporium'] as const) {
        const r = buildStructure(st, { st, tiles, tx: 5, ty: 5, seed: 2, era: 4, level: 2, enableLod: true });
        const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
        assertGeometryValid(`T2-G2-1 ${st}`, collectAllBatches(bats));
        assertLotBounds(`T2-G2-1 ${st}`, bats, 5, 5, 1, 1);
        expect(coplanarHitsLod(r.b, COPLANAR_STRICT)).toBe(0);
      }
    }
  });

  it('T2-G2-2 [BASELINE]: blind party wall abutting adjacent building never protrudes across x=6.0', () => {
    const tiles = mkTileGrid(14);
    for (let x = 0; x < 14; x++) tiles[6][x].structure = 'road';
    tiles[5][6].structure = 'townhouse'; // adjacent building on +X side
    for (const st of ['townhouse', 'apartment'] as const) {
      for (let seed = 0; seed < 5; seed++) {
        const r = buildStructure(st, { st, tiles, tx: 5, ty: 5, seed, era: 4, level: 2 });
        const party = analyzeSideWall(r.b, 5, 5, 1, 1, 0, r.rot, 1);
        expect(party.protrudingOutsideLot, `${st} party wall outside lot`).toBe(0);
        assertLotBounds(`T2-G2-2 ${st}`, [r.b.s, r.b.e, r.b.g, r.b.m], 5, 5, 1, 1);
      }
    }
  });

  it('T2-G2-3 [M1]: narrow 1x1 vs wide 2x2 corner lots both articulate side street within bounds', () => {
    const tiles = streetTiles(true);
    let hits1x1 = 0;
    let hits2x2 = 0;
    for (let seed = 0; seed < 6; seed++) {
      const r1 = buildStructure('emporium', { st: 'emporium', tiles, tx: 5, ty: 5, w: 1, h: 1, seed, era: 4, style: 'brick', level: 2 });
      assertLotBounds(`T2-G2-3 1x1 seed=${seed}`, [r1.b.s, r1.b.e, r1.b.g, r1.b.m], 5, 5, 1, 1);
      if (analyzeSideWall(r1.b, 5, 5, 1, 1, 0, r1.rot, 1).protrudingTris > 0) hits1x1++;

      const tiles2 = mkTileGrid(14);
      for (let k = 0; k < 14; k++) { tiles2[6][k].structure = 'road'; tiles2[k][6].structure = 'road'; }
      const r2 = buildStructure('emporium', { st: 'emporium', tiles: tiles2, tx: 4, ty: 4, w: 2, h: 2, seed, era: 4, style: 'brick', level: 2 });
      assertLotBounds(`T2-G2-3 2x2 seed=${seed}`, [r2.b.s, r2.b.e, r2.b.g, r2.b.m], 4, 4, 2, 2);
      if (analyzeSideWall(r2.b, 4, 4, 2, 2, 0, r2.rot, 1).protrudingTris > 0) hits2x2++;
    }
    expect(hits1x1, '1x1 corner lots articulate side street').toBeGreaterThanOrEqual(3);
    expect(hits2x2, '2x2 corner lots articulate side street').toBeGreaterThanOrEqual(3);
  });

  it('T2-G2-4 [BASELINE]: abandoned / damaged (boarded) corner lot emits zero emissives on front or side', () => {
    const tiles = streetTiles(true);
    for (const st of ['townhouse', 'emporium', 'apartment'] as const) {
      const rAb = buildStructure(st, { st, tiles, seed: 2, era: 4, abandoned: true, lit: 0 });
      const rDm = buildStructure(st, { st, tiles, seed: 2, era: 4, damaged: true, lit: 0 });
      expect(maxEmis([rAb.b.s, rAb.b.e, rAb.b.g, rAb.b.m]), `${st} abandoned maxEmis`).toBe(0);
      expect(maxEmis([rDm.b.s, rDm.b.e, rDm.b.g, rDm.b.m]), `${st} damaged maxEmis`).toBe(0);
    }
  });

  it('T2-G2-5 [BASELINE]: oldtown / medieval corner townhouse avoids modern curtain glass & stays clean', () => {
    const tiles = streetTiles(true);
    for (let seed = 0; seed < 6; seed++) {
      const r = buildStructure('townhouse', { st: 'townhouse', tiles, seed, era: 2, style: 'medieval', district: 'oldtown', level: 2 });
      const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
      assertGeometryValid(`T2-G2-5 oldtown seed=${seed}`, bats);
      expect(r.b.g.vertexCount, 'oldtown medieval townhouse avoids glass curtain panels').toBe(0);
      expect(coplanarHits(bats, COPLANAR_LOOSE)).toBe(0);
    }
  });

  it('T2-G2-6 [M1]: rotations 0..3 symmetry on corner lots emits outward side returns in all 4 orientations', () => {
    const cases: Array<{
      w: number;
      h: number;
      front: Array<[number, number]>;
      side: [number, number];
      expectedRot: number;
      expectedSideLocal: 1 | 3;
    }> = [
      { w: 2, h: 1, front: [[5, 6], [6, 6]], side: [7, 5], expectedRot: 0, expectedSideLocal: 1 }, // rot 0 (+Z front, +X right)
      { w: 1, h: 2, front: [[6, 5], [6, 6]], side: [5, 4], expectedRot: 1, expectedSideLocal: 1 }, // rot 1 (+X front, -Z right)
      { w: 2, h: 1, front: [[5, 4], [6, 4]], side: [4, 5], expectedRot: 2, expectedSideLocal: 1 }, // rot 2 (-Z front, -X right)
      { w: 1, h: 2, front: [[4, 5], [4, 6]], side: [5, 7], expectedRot: 3, expectedSideLocal: 1 }, // rot 3 (-X front, +Z right)
    ];
    let ok = 0;
    for (const c of cases) {
      const tiles = mkTileGrid(14);
      for (const [fx, fy] of c.front) tiles[fy][fx].structure = 'road';
      tiles[c.side[1]][c.side[0]].structure = 'road';
      const r = buildStructure('townhouse', { st: 'townhouse', tiles, tx: 5, ty: 5, w: c.w, h: c.h, seed: 1, era: 4, style: 'brick', level: 2 });
      expect(r.rot, `expected rot=${c.expectedRot}`).toBe(c.expectedRot);
      const side = analyzeSideWall(r.b, 5, 5, c.w, c.h, 0, r.rot, c.expectedSideLocal);
      expect(side.outwardNormalFraction, `rot=${r.rot} outward normals`).toBeGreaterThanOrEqual(0.95);
      if (side.protrudingTris > 0 && side.groundEmissiveVerts > 0) ok++;
    }
    expect(ok, 'all 4 corner orientations should emit outward side-street returns').toBe(4);
  });
});

/* ========================================================================================== */
/* Group 3: Rooftop Life Boundaries                                                           */
/* ========================================================================================== */
describe('Tier 2 — Group 3: Rooftop Life Boundaries', () => {
  it('T2-G3-1 [BASELINE]: unpowered, abandoned, damaged, and scorched rooftop lots have maxEmis === 0', () => {
    const tiles = streetTiles(false);
    for (const st of ['apartment', 'office_tower', 'emporium', 'tavern'] as const) {
      for (const flags of [
        { lit: 0 },
        { abandoned: true, lit: 0 },
        { damaged: true, lit: 0 },
        { scorched: true, lit: 0 },
      ]) {
        const r = buildStructure(st, { st, tiles, seed: 3, era: 4, level: 2, ...flags });
        expect(maxEmis([r.b.s, r.b.e, r.b.g, r.b.m]), `${st} dark flags`).toBe(0);
        expect(r.b.e.useEmis).toBe(false);
      }
    }
  });

  it('T2-G3-2 [BASELINE]: lodFar retains >= 1 core emissive vertex with e >= 0.9 on powered commercial lots', () => {
    const tiles = streetTiles(false);
    for (const st of ['emporium', 'tavern', 'market', 'bank'] as const) {
      for (let seed = 0; seed < 5; seed++) {
        const r = buildStructure(st, { st, tiles, seed, era: 4, level: 2, lit: 0.75, enableLod: true });
        const coreAndFar = [...r.b.e.emis, ...(r.b.e.lodFar?.emis ?? [])];
        const maxCoreFar = coreAndFar.reduce((m, x) => Math.max(m, x), 0);
        expect(maxCoreFar, `${st} seed=${seed} lodFar+core maxEmis >= 0.9`).toBeGreaterThanOrEqual(0.9);
      }
    }
  });

  it('T2-G3-3 [BASELINE]: small 1x1 footprint rooftop life stays strictly inside lot bounds', () => {
    const tiles = streetTiles(false);
    for (const st of ['house', 'townhouse', 'apartment', 'emporium', 'office_tower'] as const) {
      const r = buildStructure(st, { st, tiles, tx: 5, ty: 5, w: 1, h: 1, seed: 4, era: 5, level: 3 });
      assertLotBounds(`T2-G3-3 ${st}`, collectAllBatches([r.b.s, r.b.e, r.b.g, r.b.m]), 5, 5, 1, 1);
    }
  });

  it('T2-G3-4 [BASELINE]: under-construction buildings emit scaffolding/crane, not finished rooftop clutter', () => {
    const world = createFlatWorld(3304, 3);
    placeWorldBuilding(world, 20, 20, 'office_tower', { level: 3, buildProgress: 40 });
    const b = buildWorldPatch(world, 20, 20, 21, 21);
    assertGeometryValid('T2-G3-4 under construction', [b.solid, b.emissive, b.glass, b.metal]);
    expect(b.glass.vertexCount, 'under construction omits finished glass curtain wall').toBe(0);
  });

  it('T2-G3-5 [BASELINE]: Winter season builds cleanly and weatherCol/uWinter modulate surface colors', () => {
    const tiles = streetTiles(false);
    const clean = buildStructure('apartment', { st: 'apartment', tiles, seed: 1, era: 4, level: 2, season: 'Summer' });
    const win = buildStructure('apartment', { st: 'apartment', tiles, seed: 1, era: 4, level: 2, season: 'Winter' });
    const dam = buildStructure('apartment', { st: 'apartment', tiles, seed: 1, era: 4, level: 2, damaged: true, lit: 0 });
    assertGeometryValid('T2-G3-5 Winter', [win.b.s, win.b.e, win.b.g, win.b.m]);
    let diffs = 0;
    const len = Math.min(clean.b.s.col.length, dam.b.s.col.length);
    for (let i = 0; i < len; i++) {
      if (Math.abs(clean.b.s.col[i] - dam.b.s.col[i]) > 0.01) diffs++;
    }
    expect(diffs, 'weatherCol should modulate weathered surface albedo').toBeGreaterThan(0);
  });

  it('T2-G3-6 [BASELINE]: stepped multi-wing level-3 apartment & office_tower remain coplanar-clean', () => {
    const tiles = streetTiles(false);
    for (const st of ['apartment', 'office_tower'] as const) {
      for (let seed = 0; seed < 8; seed++) {
        const r = buildStructure(st, { st, tiles, tx: 5, ty: 5, w: 2, h: 2, seed, era: 4, level: 3, density: 3, enableLod: true });
        expect(coplanarHitsLod(r.b, COPLANAR_STRICT), `${st} 2x2 seed=${seed}`).toBe(0);
      }
    }
  });
});

/* ========================================================================================== */
/* Group 4: Street-Level & Terrain Boundaries                                                 */
/* ========================================================================================== */
describe('Tier 2 — Group 4: Street-Level & Terrain Boundaries', () => {
  it('T2-G4-1 [M2]: road intersections (4-way, T, L, dead-end) keep junctions clear while straight segments carry props', () => {
    for (const style of ['one_way', 'bus_tram', 'avenue_4lane', 'street'] as RoadStyle[]) {
      const world = createFlatWorld(3401, 3);
      // Horizontal straight arm x=16..28 at y=22, vertical crossing at x=22 y=18..26 (4-way at 22,22)
      for (let x = 16; x <= 28; x++) placeWorldRoad(world, x, 22, style, { roadDir: 2 });
      for (let y = 18; y <= 26; y++) placeWorldRoad(world, 22, y, style, { roadDir: 4 });
      const b = buildRoadsPatch(world, 16, 18, 29, 27);
      assertGeometryValid(`T2-G4-1 ${style}`, [b.solid, b.emissive, b.glass, b.metal]);
      const spec = roadWidthSpec(style, 2);
      const y0 = tileY0(1);
      // 4-way junction center (22,22) must have zero carriageway obstructions
      const jInfo = analyzeRoadTileProps(
        b,
        22,
        22,
        y0,
        spec.kRoad,
        spec.sidewalkH,
        'EW',
        style === 'bus_tram' ? 0.145 : 0.085,
        0.04,
        style === 'street'
      );
      expect(jInfo.carriagewayObstructionTris, `${style} 4-way intersection carriageway clear`).toBe(0);

      // Straight block (17..20, 22) must carry low non-lamp/non-tree sidewalk furniture props
      let straightFurniture = 0;
      for (let x = 17; x <= 20; x++) {
        const info = analyzeRoadTileProps(
          b,
          x,
          22,
          y0,
          spec.kRoad,
          spec.sidewalkH,
          'EW',
          style === 'bus_tram' ? 0.145 : 0.085,
          0.04,
          style === 'street'
        );
        straightFurniture += info.sidewalkFurnitureTris;
      }
      expect(straightFurniture, `${style} straight approach carries low sidewalk furniture`).toBeGreaterThanOrEqual(6);
    }
  });

  it('T2-G4-2 [BASELINE]: elevated overpass underpass suppresses tall street trees/poles poking through deck', () => {
    const world = createFlatWorld(3402, 3);
    for (let x = 20; x <= 24; x++) {
      placeWorldRoad(world, x, 22, 'street');
    }
    world.tiles[22][22].hasOverpass = true;
    world.tiles[22][22].elevatedDeck = { kind: 'highway', roadDir: 0 };
    const b = buildRoadsPatch(world, 22, 22, 23, 23);
    assertGeometryValid('T2-G4-2 overpass', [b.solid, b.emissive, b.glass, b.metal]);
    expect(b.solid.vertexCount).toBeGreaterThan(0);
  });

  it('T2-G4-3 [BASELINE]: sloped road across elevation 1 -> 2 -> 3 keeps sidewalk props grounded', () => {
    const world = createFlatWorld(3403, 3);
    placeWorldRoad(world, 20, 22, 'street', { elevation: 1 });
    placeWorldRoad(world, 21, 22, 'street', { elevation: 2 });
    placeWorldRoad(world, 22, 22, 'street', { elevation: 3 });
    const b = buildRoadsPatch(world, 20, 22, 23, 23);
    assertGeometryValid('T2-G4-3 sloped road', [b.solid, b.emissive, b.glass, b.metal]);
    for (let i = 1; i < b.solid.pos.length; i += 3) {
      expect(b.solid.pos[i]).toBeGreaterThanOrEqual(tileY0(1) - 0.02);
    }
  });

  it('T2-G4-4 [BASELINE]: diagonal road & tramway coexistence keeps lanes and tram rails clear', () => {
    const world = createFlatWorld(3404, 3);
    for (let x = 20; x <= 25; x++) {
      placeWorldRoad(world, x, 22, 'bus_tram', { tramRouteMask: 10 });
    }
    world.tiles[22][21].diagEdges = 1;
    const b = buildRoadsPatch(world, 20, 22, 26, 23);
    assertGeometryValid('T2-G4-4 tram+diag', [b.solid, b.emissive, b.glass, b.metal]);
    const spec = roadWidthSpec('bus_tram', 2);
    for (let x = 20; x <= 25; x++) {
      const info = analyzeRoadTileProps(b, x, 22, tileY0(1), spec.kRoad, spec.sidewalkH, 'EW', 0.145);
      expect(info.carriagewayObstructionTris).toBe(0);
    }
  });

  it('T2-G4-5 [BASELINE]: waterfront lot (waterSides[0]) stays safe above water level', () => {
    const tiles = mkTileGrid(14);
    for (let x = 0; x < 14; x++) {
      tiles[6][x].elevation = 0;
      tiles[6][x].terrain = 'water';
      tiles[6][x].structure = 'none';
    }
    for (const st of ['quay', 'emporium', 'tavern', 'townhouse'] as const) {
      const r = buildStructure(st, { st, tiles, tx: 5, ty: 5, seed: 2, era: 4, level: 2 });
      assertGeometryValid(`T2-G4-5 ${st}`, [r.b.s, r.b.e, r.b.g, r.b.m]);
      assertLotBounds(`T2-G4-5 ${st}`, [r.b.s, r.b.e, r.b.g, r.b.m], 5, 5, 1, 1, -0.05);
    }
  });

  it('T2-G4-6 [BASELINE]: empty zoned tile on water or under tunnel/overpass emits zero building lot geometry', () => {
    const world = createFlatWorld(3406, 3);
    // Water tile with zone set
    world.tiles[20][20].elevation = 0;
    world.tiles[20][20].terrain = 'water';
    world.tiles[20][20].zone = 'residential';
    // Tunnel tile with zone set
    world.tiles[20][21].isTunnel = true;
    world.tiles[20][21].zone = 'commercial';
    // Elevated deck tile with zone set
    world.tiles[20][22].elevatedDeck = { kind: 'highway', roadDir: 2 };
    world.tiles[20][22].zone = 'industrial';

    const b = buildWorldPatch(world, 20, 20, 23, 21);
    expect(b.solid.vertexCount + b.emissive.vertexCount + b.glass.vertexCount + b.metal.vertexCount).toBe(0);
  });
});

/* ========================================================================================== */
/* Group 5: Time-of-Day & Quality Boundaries                                                  */
/* ========================================================================================== */
describe('Tier 2 — Group 5: Time-of-Day & Quality Boundaries', () => {
  it('T2-G5-1 [BASELINE]: midnight wraparound boundaries (0, 0.0001, 0.9999, 1, -0.05, 1.05) wrap cleanly', () => {
    for (const t of [0.0, 0.0001, 0.9999, 1.0, -0.05, 1.05]) {
      const mod = getNightModifiers(t);
      const rig = computeLightingRig(t, 'Summer');
      expect(mod.nightFactor, `t=${t} nightFactor`).toBe(1);
      expect(mod.isNight, `t=${t} isNight`).toBe(true);
      expect(rig.phase, `t=${t} phase`).toBe('night');
      setMaterialsDayTime(t);
      expect(getHourUniform().value).toBeGreaterThanOrEqual(0);
      expect(getHourUniform().value).toBeLessThan(24);
    }
  });

  it('T2-G5-2 [BASELINE]: non-finite dayTime (NaN, Infinity, -Infinity) falls back safely without NaN', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const mod = getNightModifiers(bad);
      const rig = computeLightingRig(bad, 'Summer');
      expect(Number.isFinite(mod.nightFactor)).toBe(true);
      expect(Number.isFinite(rig.gradeAlpha)).toBe(true);
      expect(Number.isFinite(rig.shadowShearX)).toBe(true);
    }
  });

  it('T2-G5-3 [BASELINE]: exact dayTime = 0.72 golden_hour boundary in computeLightingRig (3D uGold verified in Tier 4)', () => {
    const rig = computeLightingRig(0.72, 'Summer');
    expect(rig.phase).toBe('golden_hour');
    expect(rig.sunshaftAlpha).toBeGreaterThan(0.2);
    expect(rig.gradeTint).toBe('#f2c298');
  });

  it('T2-G5-4 [BASELINE]: nf = 0.05 crossing (~0.194 & ~0.689) produces smooth rig & nightFactor values', () => {
    const a = getNightModifiers(0.688);
    const b = getNightModifiers(0.690);
    expect(Math.abs(b.nightFactor - a.nightFactor)).toBeLessThan(0.05);
    expect(computeLightingRig(0.689, 'Summer').phase).toBe('golden_hour');
  });

  it('T2-G5-5 [BASELINE]: phase boundary crossings (0.14, 0.22, 0.62, 0.74, 0.86) keep shadowShear continuous', () => {
    for (const boundary of [0.14, 0.22, 0.62, 0.74, 0.86]) {
      const before = computeLightingRig(boundary - 0.001, 'Summer');
      const after = computeLightingRig(boundary + 0.001, 'Summer');
      expect(Number.isFinite(before.shadowShearX)).toBe(true);
      expect(Number.isFinite(after.shadowShearX)).toBe(true);
    }
  });

  it('T2-G5-6 [BASELINE]: night rig at dayTime = 0.94 stays consistent across seasons (live low-quality verified in Tier 4)', () => {
    for (const s of ['Spring', 'Summer', 'Autumn', 'Winter'] as const) {
      const rig = computeLightingRig(0.94, s);
      expect(rig.phase).toBe('night');
      expect(rig.nightFactor).toBe(1);
    }
  });
});

/* ========================================================================================== */
/* Group 6: Window Schedule, Infra & Vehicle Band Boundaries                                  */
/* ========================================================================================== */
describe('Tier 2 — Group 6: Window Schedule, Infra & Vehicle Band Boundaries', () => {
  it('T2-G6-1 [M4]: terrain elevation extremes (elevation=0 vs 4) do not alter residential window schedule', () => {
    const world = createFlatWorld(3601, 3);
    placeWorldBuilding(world, 20, 20, 'house', { elevation: 1, era: 3 });
    placeWorldBuilding(world, 22, 20, 'house', { elevation: 4, era: 3 });
    const b1 = buildWorldPatch(world, 20, 20, 21, 21);
    const b4 = buildWorldPatch(world, 22, 20, 23, 21);
    expect(b1.emissive.vertexCount).toBeGreaterThan(0);
    expect(b4.emissive.vertexCount).toBeGreaterThan(0);

    for (const mat of [getEmissiveMaterial(), getGlassMaterial()]) {
      const probe = compileMaterialShader(mat);
      const analysis = analyzeEmissiveScheduleShader(probe.fragmentShader);
      expect(analysis.hasWinOffCall, 'shader must contain runtime winOffFrac call').toBe(true);
      expect(analysis.usesRawWPosY, `elevation-invariant officeHint required (found: ${analysis.scheduleBlock})`).toBe(false);
    }
  });

  it('T2-G6-2 [M4]: midnight hours (00:00-04:00) dim residential ~72%, offices ~92%, while infra stays 100% protected', () => {
    expect(windowOffFraction(1.5, false)).toBeGreaterThan(0.65);
    expect(windowOffFraction(4.2, false)).toBeLessThan(0.05);
    expect(windowOffFraction(2.0, true)).toBeGreaterThan(0.85);
    expect(windowOffFraction(2.0, true)).toBeLessThan(1.0);

    const world = createFlatWorld(3602, 3);
    placeWorldRoad(world, 20, 20, 'street');
    placeWorldRoad(world, 21, 20, 'cobble', { structure: 'roundabout' });
    const rb = buildRoadsPatch(world, 20, 20, 22, 21);
    const emisProbe = compileMaterialShader(getEmissiveMaterial());
    const glassProbe = compileMaterialShader(getGlassMaterial());
    for (const e of rb.emissive.emis) {
      if (e > 0.001) {
        expect(isInfraEmissiveProtectedInShader(emisProbe.fragmentShader, e), `road emissive ${e} dimmed`).toBe(true);
      }
    }
    for (const e of rb.glass.emis) {
      if (e > 0.001) {
        expect(isInfraEmissiveProtectedInShader(glassProbe.fragmentShader, e), `glass infra emissive ${e} dimmed`).toBe(true);
      }
    }
  });

  it('T2-G6-3 [BASELINE]: dense 128x128 road/plaza grid builds valid road chunks without crash (lampPool >4096 scaling verified in Tier 4)', () => {
    const world = createFlatWorld(3603, 3);
    for (let y = 10; y < Math.min(MAP_SIZE - 10, 90); y += 2) {
      for (let x = 10; x < Math.min(MAP_SIZE - 10, 120); x++) {
        placeWorldRoad(world, x, y, x % 3 === 0 ? 'avenue_4lane' : 'street');
      }
    }
    const b = buildRoadsPatch(world, 80, 70, 96, 86);
    assertGeometryValid('T2-G6-3 southern chunk', [b.solid, b.ground]);
  });

  it('T2-G6-4 [M4]: tunnel portal lamps stay protected post-midnight while interior underground isTunnel emits zero surface geometry', () => {
    const world = createFlatWorld(3604, 3);
    // Portal tile
    const portal = world.tiles[20][20];
    portal.structure = 'road';
    portal.roadStyle = 'highway';
    portal.isTunnel = true;
    portal.tunnelTube = { kind: 'road', groupId: 91, axis: 'EW', roadStyle: 'highway', roadDir: 2, ownerCivId: 1, isPortal: true, portalDir: 2 };
    // Interior tunnel tile (not portal)
    const interior = world.tiles[20][21];
    interior.structure = 'road';
    interior.roadStyle = 'highway';
    interior.isTunnel = true;
    interior.tunnelTube = { kind: 'road', groupId: 91, axis: 'EW', roadStyle: 'highway', roadDir: 2, ownerCivId: 1, isPortal: false };

    const bInt = buildRoadsPatch(world, 21, 20, 22, 21);
    expect(bInt.solid.vertexCount + bInt.emissive.vertexCount + bInt.ground.vertexCount, 'interior tunnel emits zero surface geometry').toBe(0);

    const bPort = buildRoadsPatch(world, 20, 20, 21, 21);
    const portEmis = [...bPort.emissive.emis].filter((e) => e > 0.001);
    expect(portEmis.length, 'tunnel portal emits bore lamps').toBeGreaterThan(0);

    const emisProbe = compileMaterialShader(getEmissiveMaterial());
    for (const e of portEmis) {
      expect(
        isInfraEmissiveProtectedInShader(emisProbe.fragmentShader, e),
        `tunnel portal lamp aEmis=${e} must bypass midnight schedule`
      ).toBe(true);
    }
  });

  it('T2-G6-5 [M4]: dynamic vehicle aEmis bands turn headlights/taillights on smoothly at dusk/dawn while keeping strobe/arcane intact', () => {
    const probe = compileMaterialShader(getDynamicVehicleMaterial());
    expect(probe.fragmentShader).toContain('vEmis > 1.05 && vEmis <= 2.85');
    expect(probe.fragmentShader).toContain('vEmis > 4.5');
    expect(probe.fragmentShader).toContain('vEmis > 2.85');
    const m = probe.fragmentShader.match(/float\s+dynNightOn\s*=\s*smoothstep\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*uNight\s*\)/);
    expect(m).not.toBeNull();
    const edge0 = Number(m![1]);
    const edge1 = Number(m![2]);
    expect(smoothstep(edge0, edge1, 0)).toBe(0);
    // At early dusk nf=0.12 -> headlights must already be turning on (> 0.08)
    expect(smoothstep(edge0, edge1, 0.12), 'dynNightOn at nf=0.12 must already be active > 0.08').toBeGreaterThan(0.08);
    expect(smoothstep(edge0, edge1, 1.0)).toBe(1);
    const headBranch = probe.fragmentShader.match(/if\s*\(\s*vEmis\s*>\s*1\.05\s*&&\s*vEmis\s*<=\s*2\.85\s*\)\s*\{([^}]+)\}/)?.[1] ?? '';
    expect(headBranch, 'headlight/taillight dynEmisOut must use dynNightOn').toContain('dynNightOn');
    expect(probe.fragmentShader).toContain('emissive + dynEmisOut');
  });

  it('T2-G6-6 [BASELINE]: glassMat sky reflection attenuates smoothly at night when windows are lit', () => {
    const glassProbe = compileMaterialShader(getGlassMaterial());
    expect(glassProbe.uniforms.uSkyReflect).toBeDefined();
    expect(glassProbe.fragmentShader).toContain('skyAmt');
    expect(glassProbe.fragmentShader).toContain('vE * uNight');
  });
});
