/**
 * Tier 1 E2E Variety Suite (Feature Groups 1–4, 24 tests):
 *   G1: Industrial & Modular Roof Silhouette Variety (T1-R1..R6)
 *   G2: Corner Side-Street Returns & Facade Articulation (T1-C1..C6)
 *   G3: Rooftop Life Details (T1-RL1..RL6)
 *   G4: Street-Level & Lot-Frontage Life (T1-SL1..SL6)
 */
import { describe, expect, it } from 'vitest';
import type { RoadStyle, StructureType } from '../../src/types.ts';
import { GeoBatch } from '../../src/render3d/geoKit.ts';
import { Frame, Style, frontRot } from '../../src/render3d/buildings/kit.ts';
import { MODULAR_BUILDERS } from '../../src/render3d/buildings/modular.ts';
import { roadWidthSpec } from '../../src/render3d/roads3d.ts';
import {
  COPLANAR_STRICT,
  analyzeRoadTileProps,
  analyzeRooftopProps,
  analyzeSideWall,
  assertGeometryValid,
  assertLotBounds,
  baseVerts,
  buildRoadsPatch,
  buildStructure,
  buildWithFn,
  buildWorldPatch,
  classifyRoofSilhouette,
  collectAllBatches,
  coplanarHits,
  coplanarHitsLod,
  createFlatWorld,
  estimateMainWallTopY,
  maxEmis,
  mkCityDistrict,
  mkTileGrid,
  placeWorldBuilding,
  placeWorldRoad,
  streetTiles,
  tileY0,
  totalVertsCount,
  yieldToEventLoop,
} from './helpers.ts';

/* ========================================================================================== */
/* Feature Group 1 — Industrial & Modular Roof Silhouette Variety                              */
/* ========================================================================================== */
describe('Tier 1 — Feature Group 1: Industrial & Modular Roof Silhouette Variety', () => {
  it('T1-R1 [M1]: industrial workshop (eras 3-5) breaks single-gable / single-sawtooth repetition', async () => {
    const tiles = streetTiles(false);
    for (const era of [3, 4, 5] as const) {
      const profiles = new Map<string, number>();
      const sigs = new Set<string>();
      for (let seed = 0; seed < 20; seed++) {
        if (seed % 5 === 0) await yieldToEventLoop();
        const r = buildStructure('workshop', {
          st: 'workshop',
          tiles,
          seed,
          era,
          district: seed % 2 === 0 ? 'port' : 'mixed',
          level: 1 + (seed % 3),
          enableLod: true,
        });
        const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
        assertGeometryValid(`T1-R1 workshop era=${era} seed=${seed}`, collectAllBatches(bats));
        assertLotBounds(`T1-R1 workshop era=${era} seed=${seed}`, bats, 5, 5, 1, 1);
        expect(coplanarHitsLod(r.b, COPLANAR_STRICT), `T1-R1 coplanar era=${era} seed=${seed}`).toBe(0);

        const wallTop = estimateMainWallTopY(bats, 5, 5, 1, 1, 0);
        const roof = classifyRoofSilhouette(r.b, 5, 5, 1, 1, 0, Math.max(0.1, wallTop - 0.03));
        profiles.set(roof.profile, (profiles.get(roof.profile) ?? 0) + 1);
        sigs.add(roof.signature);
      }
      const maxShare = Math.max(...profiles.values()) / 20;
      expect(
        profiles.size,
        `workshop era=${era} should span >=3 distinct roof profiles (got ${[...profiles.keys()].join(', ')})`
      ).toBeGreaterThanOrEqual(3);
      expect(maxShare, `workshop era=${era} single roof profile share <= 0.60`).toBeLessThanOrEqual(0.6);
      expect(sigs.size, `workshop era=${era} distinct roof signatures`).toBeGreaterThanOrEqual(4);
    }
  });

  it('T1-R2 [M1]: industrial warehouse & factory break repetitive gable/sawtooth stretches', async () => {
    const tiles = streetTiles(false);
    for (const st of ['warehouse', 'factory'] as const) {
      const profiles = new Set<string>();
      const sigs = new Set<string>();
      for (const era of [3, 4, 5] as const) {
        for (let seed = 0; seed < 12; seed++) {
          if (seed % 4 === 0) await yieldToEventLoop();
          const r = buildStructure(st, {
            st,
            tiles,
            seed,
            era,
            district: seed % 2 === 0 ? 'port' : 'mixed',
            level: 2,
            enableLod: true,
          });
          const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
          assertGeometryValid(`T1-R2 ${st} era=${era} seed=${seed}`, collectAllBatches(bats));
          expect(coplanarHitsLod(r.b, COPLANAR_STRICT), `T1-R2 coplanar ${st} era=${era} seed=${seed}`).toBe(0);
          const wallTop = estimateMainWallTopY(bats, 5, 5, 1, 1, 0);
          const roof = classifyRoofSilhouette(r.b, 5, 5, 1, 1, 0, Math.max(0.12, wallTop - 0.03));
          profiles.add(roof.profile);
          sigs.add(roof.signature);
        }
      }
      expect(
        profiles.size,
        `${st} eras 3..5 should exhibit >=3 distinct roof profiles (got ${[...profiles].join(', ')})`
      ).toBeGreaterThanOrEqual(3);
      expect(sigs.size, `${st} eras 3..5 distinct signatures`).toBeGreaterThanOrEqual(5);

      // 6-lot adjacent strip in era 3 (styleEra 4/5) must not produce 6 identical roof signatures
      const world = createFlatWorld(701, 3);
      for (let x = 20; x < 26; x++) {
        placeWorldRoad(world, x, 21, 'street');
        placeWorldBuilding(world, x, 20, st, { era: 3, level: 2 });
      }
      const stripSigs = new Set<string>();
      const batches = buildWorldPatch(world, 20, 20, 26, 21, { evaluateSystems: true });
      const y0 = tileY0(1);
      for (let x = 20; x < 26; x++) {
        const wallTop = estimateMainWallTopY([batches.solid], x, 20, 1, 1, y0);
        const roof = classifyRoofSilhouette(
          { s: batches.solid, e: batches.emissive, g: batches.glass, m: batches.metal },
          x,
          20,
          1,
          1,
          y0,
          Math.max(0.12, wallTop - 0.03)
        );
        stripSigs.add(roof.signature);
      }
      expect(stripSigs.size, `6-lot ${st} strip must have >=2 distinct roof signatures`).toBeGreaterThanOrEqual(2);
    }
  });

  it('T1-R3 [M1]: level-3 apartment & office_tower non-brick_art_deco crowns break flat parapet stretches', async () => {
    const world = createFlatWorld(801, 3);
    const dId = 1;
    world.districts.push(mkCityDistrict(dId, 'Midtown', world.getChosenCiv().id, '#60a5fa', 'classical_mediterranean'));
    const y0 = tileY0(1);
    for (const st of ['apartment', 'office_tower'] as const) {
      const profiles = new Set<string>();
      let flatCount = 0;
      const total = 16;
      for (let i = 0; i < total; i++) {
        if (i % 4 === 0) await yieldToEventLoop();
        const tx = 18 + (i % 8) * 2;
        const ty = 18 + Math.floor(i / 8) * 4;
        placeWorldRoad(world, tx, ty + 1, 'street');
        placeWorldBuilding(world, tx, ty, st, {
          level: 3,
          density: 3,
          era: 3,
          districtId: i < 8 ? dId : null,
        });
        const b = buildWorldPatch(world, tx, ty, tx + 1, ty + 1, { enableLod: true });
        const bats = [b.solid, b.emissive, b.glass, b.metal];
        assertGeometryValid(`T1-R3 ${st} #${i}`, collectAllBatches(bats));
        expect(
          coplanarHitsLod({ s: b.solid, e: b.emissive, g: b.glass, m: b.metal }, COPLANAR_STRICT),
          `T1-R3 coplanar ${st} #${i}`
        ).toBe(0);
        const wallTop = estimateMainWallTopY(bats, tx, ty, 1, 1, y0);
        const roof = classifyRoofSilhouette(
          { s: b.solid, e: b.emissive, g: b.glass, m: b.metal },
          tx,
          ty,
          1,
          1,
          y0,
          Math.max(0.2, wallTop - 0.04)
        );
        profiles.add(roof.profile);
        if (roof.profile === 'flat_or_terrace') flatCount++;
      }
      expect(
        profiles.size,
        `level-3 ${st} should yield >=3 crown profiles (got ${[...profiles].join(', ')})`
      ).toBeGreaterThanOrEqual(3);
      expect(
        flatCount / total,
        `level-3 ${st} plain flat roof ratio (${flatCount}/${total}) must be < 0.55`
      ).toBeLessThan(0.55);
    }
  });

  it('T1-R4 [BASELINE]: pinned level-3 brick_art_deco silhouettes remain strictly intact', () => {
    const world = createFlatWorld(900, 3);
    const dId = 7;
    world.districts.push(mkCityDistrict(dId, 'Brick Core', world.getChosenCiv().id, '#b45309', 'brick_art_deco'));
    const y0 = tileY0(1);

    const officeCoords: Array<[number, number, string]> = [
      [18, 18, 'chamfered'],
      [18, 22, 'L-shape'],
      [18, 19, 'U-shape'],
      [18, 20, 'offset-terrace'],
    ];
    const officeVerts: number[] = [];

    for (const [tx, ty, tag] of officeCoords) {
      for (let yy = 17; yy <= 24; yy++) for (let xx = 17; xx <= 21; xx++) {
        world.tiles[yy][xx].structure = 'none';
        world.tiles[yy][xx].multiTileOrigin = null;
        world.tiles[yy][xx].multiTileSize = null;
      }
      placeWorldBuilding(world, tx, ty, 'office_tower', { level: 3, density: 3, era: 3, districtId: dId });
      const b = buildWorldPatch(world, 16, 16, 32, 32);
      const bats = [b.solid, b.emissive, b.glass, b.metal];
      assertGeometryValid(`T1-R4 office ${tag}`, bats);
      officeVerts.push(bats.reduce((acc, x) => acc + x.vertexCount, 0));

      const pos = b.solid.pos;
      const nor = b.solid.nor;
      const col = b.solid.col;
      const rot = frontRot(world.tiles, tx, ty, 1, 1);
      const frame = new Frame({ s: b.solid, e: b.emissive, g: b.glass, m: b.metal }, tx + 0.5, ty + 0.5, y0, rot);
      const toLocal = (wx: number, wz: number): [number, number] => [
        (wx - frame.cx) * frame.Ux + (wz - frame.cz) * frame.Uz,
        (wx - frame.cx) * frame.Vx + (wz - frame.cz) * frame.Vz,
      ];

      if (tag === 'chamfered') {
        let diag = 0;
        for (let i = 0; i < pos.length; i += 3) {
          if (pos[i + 1] > y0 + 0.25 && Math.abs(nor[i + 1]) < 0.05 && Math.abs(Math.abs(nor[i]) - Math.SQRT1_2) < 0.05 && Math.abs(Math.abs(nor[i + 2]) - Math.SQRT1_2) < 0.05) {
            diag++;
          }
        }
        expect(diag, 'chamfered office_tower 45-deg normals').toBeGreaterThan(0);
      } else if (tag === 'L-shape') {
        let qPos = 0;
        for (let i = 0; i < pos.length; i += 3) {
          const [u, v] = toLocal(pos[i], pos[i + 2]);
          if (u > 0.12 && v > 0.12 && pos[i + 1] > y0 + 0.48) qPos++;
        }
        expect(qPos, 'L-shape open corner plaza').toBe(0);
      } else if (tag === 'U-shape') {
        let notch = 0;
        for (let i = 0; i < pos.length; i += 3) {
          const [u, v] = toLocal(pos[i], pos[i + 2]);
          if (Math.abs(u) < 0.11 && v > 0.12 && pos[i + 1] > y0 + 0.15) notch++;
        }
        expect(notch, 'U-shape forecourt notch open').toBe(0);
      } else if (tag === 'offset-terrace') {
        let green = 0;
        for (let i = 0; i < pos.length; i += 3) {
          const [, v] = toLocal(pos[i], pos[i + 2]);
          if (v > 0.25 && col[i + 1] > col[i] + 0.04 && col[i + 1] > col[i + 2] + 0.04) green++;
        }
        expect(green, 'offset-terrace green podium').toBeGreaterThan(0);
      }
    }
    expect(new Set(officeVerts).size, '4 distinct pinned office_tower silhouettes').toBe(4);
    expect(officeVerts, 'pinned brick_art_deco office_tower vertex counts must remain exact').toEqual([2256, 5391, 4884, 2940]);

    // Pinned apartments: 2x2 courtyard (18,22), 1x1 L (20,18), 1x1 U (20,22), 2x2 H (20,22), 2x2 chamfer (21,27)
    const aptVerts: number[] = [];
    const aptCases: Array<[number, number, number, number, boolean]> = [
      [18, 22, 2, 2, false],
      [20, 18, 1, 1, false],
      [20, 22, 1, 1, false],
      [20, 22, 2, 2, false],
      [21, 27, 2, 2, true],
    ];
    for (const [tx, ty, w, h, seedDense] of aptCases) {
      for (let yy = 17; yy <= 34; yy++) for (let xx = 17; xx <= 28; xx++) {
        world.tiles[yy][xx].structure = 'none';
        world.tiles[yy][xx].multiTileOrigin = null;
        world.tiles[yy][xx].multiTileSize = null;
      }
      if (seedDense) {
        for (let ny = 32; ny <= 34; ny++) for (let nx = 18; nx <= 25; nx++) world.tiles[ny][nx].structure = 'office_tower';
      }
      placeWorldBuilding(world, tx, ty, 'apartment', { w, h, level: 3, density: 3, era: 3, districtId: dId });
      const b = buildWorldPatch(world, 16, 16, 32, 32);
      const bats = [b.solid, b.emissive, b.glass, b.metal];
      assertGeometryValid(`T1-R4 apt ${tx},${ty} ${w}x${h}`, bats);
      aptVerts.push(bats.reduce((acc, x) => acc + x.vertexCount, 0));

      if (tx === 18 && ty === 22 && w === 2 && h === 2) {
        let centerHigh = 0;
        for (let i = 0; i < b.solid.pos.length; i += 3) {
          const u = b.solid.pos[i] - 19;
          const y = b.solid.pos[i + 1];
          const v = b.solid.pos[i + 2] - 23;
          if (Math.abs(u) < 0.22 && Math.abs(v) < 0.22 && y > y0 + 0.15) centerHigh++;
        }
        let fountainWater = 0;
        for (let i = 0; i < b.glass.pos.length; i += 3) {
          const u = b.glass.pos[i] - 19;
          const v = b.glass.pos[i + 2] - 23;
          if (Math.abs(u) < 0.25 && Math.abs(v) < 0.25) fountainWater++;
        }
        expect(centerHigh, '2x2 courtyard center stays open above 0.15').toBe(0);
        expect(fountainWater, '2x2 courtyard emits central fountain water').toBeGreaterThan(0);
      } else if (tx === 20 && ty === 22 && w === 1 && h === 1) {
        const rot = frontRot(world.tiles, tx, ty, 1, 1);
        const frame = new Frame({ s: b.solid, e: b.emissive, g: b.glass, m: b.metal }, 20.5, 22.5, y0, rot);
        let uCenterHigh = 0;
        for (let i = 0; i < b.solid.pos.length; i += 3) {
          const dx = b.solid.pos[i] - frame.cx;
          const dz = b.solid.pos[i + 2] - frame.cz;
          const u = dx * frame.Ux + dz * frame.Uz;
          const v = dx * frame.Vx + dz * frame.Vz;
          if (Math.abs(u) < 0.1 && v > 0.26 && b.solid.pos[i + 1] > y0 + 0.15) uCenterHigh++;
        }
        expect(uCenterHigh, '1x1 U/H-shape apartment front-center recess stays open').toBe(0);
      } else if (tx === 21 && ty === 27 && w === 2 && h === 2) {
        let aptDiag = 0;
        for (let i = 0; i < b.solid.pos.length; i += 3) {
          if (b.solid.pos[i + 1] > y0 + 0.25) {
            const nx = Math.abs(b.solid.nor[i]);
            const ny = Math.abs(b.solid.nor[i + 1]);
            const nz = Math.abs(b.solid.nor[i + 2]);
            if (ny < 0.05 && Math.abs(nx - Math.SQRT1_2) < 0.05 && Math.abs(nz - Math.SQRT1_2) < 0.05) aptDiag++;
          }
        }
        expect(aptDiag, '2x2 chamfered apartment emits 45-degree diagonal normals').toBeGreaterThan(0);
      }
    }
    expect(new Set(aptVerts).size, '5 distinct pinned apartment silhouettes').toBe(5);
    expect(aptVerts, 'pinned brick_art_deco apartment vertex counts must remain exact').toEqual([9447, 3825, 4464, 7776, 3498]);
  });

  it('T1-R5 [M1]: classical townhouse & modern house produce >=3 distinct roof profiles each', () => {
    const tiles = streetTiles(false);
    const classicalProfiles = new Set<string>();
    const classicalSigs = new Set<string>();
    for (let seed = 0; seed < 16; seed++) {
      const r = buildStructure('townhouse', { st: 'townhouse', tiles, seed, style: 'classical', era: 3, level: 2, enableLod: true });
      const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
      assertGeometryValid(`T1-R5 classical townhouse seed=${seed}`, collectAllBatches(bats));
      expect(coplanarHitsLod(r.b, COPLANAR_STRICT), `T1-R5 classical coplanar seed=${seed}`).toBe(0);
      const wallTop = estimateMainWallTopY(bats, 5, 5, 1, 1, 0);
      const roof = classifyRoofSilhouette(r.b, 5, 5, 1, 1, 0, Math.max(0.15, wallTop - 0.03));
      classicalProfiles.add(roof.profile);
      classicalSigs.add(roof.signature);
    }
    expect(
      classicalProfiles.size,
      `classical townhouse should have >=3 roof profiles (got ${[...classicalProfiles].join(', ')})`
    ).toBeGreaterThanOrEqual(3);
    expect(classicalSigs.size).toBeGreaterThanOrEqual(4);

    const modernProfiles = new Set<string>();
    const modernSigs = new Set<string>();
    for (let seed = 0; seed < 16; seed++) {
      const r = buildStructure('house', { st: 'house', tiles, seed, style: 'glass', era: 5, level: 2, enableLod: true });
      const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
      assertGeometryValid(`T1-R5 modern house seed=${seed}`, collectAllBatches(bats));
      expect(coplanarHitsLod(r.b, COPLANAR_STRICT), `T1-R5 modern coplanar seed=${seed}`).toBe(0);
      const wallTop = estimateMainWallTopY(bats, 5, 5, 1, 1, 0);
      const roof = classifyRoofSilhouette(r.b, 5, 5, 1, 1, 0, Math.max(0.1, wallTop - 0.03));
      modernProfiles.add(roof.profile);
      modernSigs.add(roof.signature);
    }
    expect(
      modernProfiles.size,
      `modern house pool should have >=3 distinct roof profiles (got ${[...modernProfiles].join(', ')})`
    ).toBeGreaterThanOrEqual(3);
    expect(modernSigs.size).toBeGreaterThanOrEqual(4);
  });

  it('T1-R6 [M1]: base emporium & commercial buildings (market, bank, tavern) vary roof silhouettes in eras 3-5', () => {
    const tiles = streetTiles(false);
    // Base emporium itself must break out of the strict 2-way barrel/dome split
    const baseEmpProfiles = new Set<string>();
    for (let seed = 0; seed < 16; seed++) {
      const r = buildWithFn(MODULAR_BUILDERS.emporium, {
        st: 'emporium',
        tiles,
        seed,
        style: seed % 2 === 0 ? 'brick' : 'classical',
        era: 4,
        level: 2,
      });
      const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
      assertGeometryValid(`T1-R6 base emporium seed=${seed}`, bats);
      const wallTop = estimateMainWallTopY(bats, 5, 5, 1, 1, 0);
      const roof = classifyRoofSilhouette(r.b, 5, 5, 1, 1, 0, Math.max(0.2, wallTop - 0.04));
      baseEmpProfiles.add(roof.profile);
    }
    expect(
      baseEmpProfiles.size,
      `base emporium should produce >=3 roof profiles (got ${[...baseEmpProfiles].join(', ')})`
    ).toBeGreaterThanOrEqual(3);

    for (const st of ['emporium', 'market', 'bank', 'tavern'] as const) {
      const profiles = new Set<string>();
      for (let seed = 0; seed < 16; seed++) {
        const r = buildStructure(st, {
          st,
          tiles,
          seed,
          era: 3 + (seed % 3),
          style: seed % 2 === 0 ? 'brick' : 'classical',
          level: 2,
          enableLod: true,
        });
        const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
        assertGeometryValid(`T1-R6 ${st} seed=${seed}`, collectAllBatches(bats));
        expect(coplanarHitsLod(r.b, COPLANAR_STRICT), `T1-R6 coplanar ${st} seed=${seed}`).toBe(0);
        const wallTop = estimateMainWallTopY(bats, 5, 5, 1, 1, 0);
        const roof = classifyRoofSilhouette(r.b, 5, 5, 1, 1, 0, Math.max(0.12, wallTop - 0.03));
        profiles.add(roof.profile);
      }
      expect(
        profiles.size,
        `${st} era 3-5 should have >=3 roof profiles (got ${[...profiles].join(', ')})`
      ).toBeGreaterThanOrEqual(3);
    }
  });
});

/* ========================================================================================== */
/* Feature Group 2 — Corner Side-Street Returns & Facade Articulation                          */
/* ========================================================================================== */
describe('Tier 1 — Feature Group 2: Corner Side-Street Returns & Facade Articulation', () => {
  it('T1-C1 [M1]: corner townhouse & emporium emit active shopfront returns on side street (+X)', () => {
    const midTiles = streetTiles(false);
    const cornerTiles = streetTiles(true);
    for (const st of ['townhouse', 'emporium'] as const) {
      let cornerEmisHits = 0;
      let cornerProtHits = 0;
      for (let seed = 0; seed < 8; seed++) {
        const mid = buildStructure(st, { st, tiles: midTiles, seed, era: 4, style: 'brick', level: 2, lit: 0.75 });
        const cor = buildStructure(st, { st, tiles: cornerTiles, seed, era: 4, style: 'brick', level: 2, lit: 0.75 });
        const midSide = analyzeSideWall(mid.b, 5, 5, 1, 1, 0, mid.rot, 1);
        const corSide = analyzeSideWall(cor.b, 5, 5, 1, 1, 0, cor.rot, 1);
        if (corSide.groundEmissiveVerts > midSide.groundEmissiveVerts) cornerEmisHits++;
        if (corSide.protrudingTris > midSide.protrudingTris && corSide.maxProtrusion >= 0.003) cornerProtHits++;
      }
      expect(cornerProtHits, `${st} corner lots should protrude side-street shopfront geometry`).toBeGreaterThanOrEqual(4);
      expect(cornerEmisHits, `${st} corner lots should emit side-street lit shopfront signage/windows`).toBeGreaterThanOrEqual(4);
    }
  });

  it('T1-C2 [M1]: corner apartment articulates side-street facade with protruding bays/balconies/shopfronts', () => {
    const midTiles = streetTiles(false);
    const cornerTiles = streetTiles(true);
    let articulated = 0;
    for (let seed = 0; seed < 12; seed++) {
      const mid = buildStructure('apartment', { st: 'apartment', tiles: midTiles, seed, era: 4, district: 'mixed', level: 2 });
      const cor = buildStructure('apartment', { st: 'apartment', tiles: cornerTiles, seed, era: 4, district: 'mixed', level: 2 });
      const midSide = analyzeSideWall(mid.b, 5, 5, 1, 1, 0, mid.rot, 1);
      const corSide = analyzeSideWall(cor.b, 5, 5, 1, 1, 0, cor.rot, 1);
      if (corSide.protrudingTris > midSide.protrudingTris && corSide.maxProtrusion >= 0.012) articulated++;
    }
    expect(
      articulated,
      'corner apartments should articulate side-street facade (bays/balconies/shopfronts >=0.012) over mid-block'
    ).toBeGreaterThanOrEqual(4);
  });

  it('T1-C3 [M1]: corner side-street return picks street-facing side and never bleeds into party wall', () => {
    // Main road along y=6 (x=0..13), short side street on x=6 (y=4..7), adjacent building at (4,5) on -X side
    const tiles = mkTileGrid(14);
    for (let x = 0; x < 14; x++) {
      tiles[6][x].structure = 'road';
      tiles[6][x].roadStyle = 'street';
    }
    for (let y = 4; y <= 7; y++) {
      tiles[y][6].structure = 'road';
      tiles[y][6].roadStyle = 'street';
    }
    tiles[5][4].structure = 'townhouse';

    let streetSideHits = 0;
    for (let seed = 0; seed < 8; seed++) {
      const r = buildWithFn(MODULAR_BUILDERS.townhouse, { st: 'townhouse', tiles, tx: 5, ty: 5, seed, era: 4, style: 'brick', level: 2 });
      const streetSide = analyzeSideWall(r.b, 5, 5, 1, 1, 0, r.rot, 1); // +X road
      const partySide = analyzeSideWall(r.b, 5, 5, 1, 1, 0, r.rot, 3); // -X adjacent building
      expect(partySide.protrudingTris, `party wall side must have 0 protruding tris`).toBe(0);
      expect(partySide.protrudingOutsideLot, `party wall side must not bleed across x=5.0`).toBe(0);
      expect(partySide.groundEmissiveVerts, `party wall side must have 0 shopfront emissive`).toBe(0);
      if (streetSide.protrudingTris > 0 && streetSide.groundEmissiveVerts > 0) streetSideHits++;
    }
    expect(streetSideHits, 'corner side-street returns must appear on street-facing side').toBeGreaterThanOrEqual(4);
  });

  it('T1-C4 [M1]: corner shopfront returns pass COPLANAR_STRICT = 2e-5 across brick, classical, glass', () => {
    const cornerTiles = streetTiles(true);
    const styles: Style[] = ['brick', 'classical', 'glass'];
    let anyArticulated = 0;
    for (let seed = 0; seed < 16; seed++) {
      const style = styles[seed % styles.length];
      const era = style === 'glass' ? 5 : style === 'classical' ? 3 : 4;
      const st = seed % 2 === 0 ? 'townhouse' : 'emporium';
      const r = buildStructure(st, { st, tiles: cornerTiles, seed, style, era, level: 2, enableLod: true });
      const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
      assertGeometryValid(`T1-C4 ${st} ${style} seed=${seed}`, collectAllBatches(bats));
      expect(coplanarHitsLod(r.b, COPLANAR_STRICT), `T1-C4 coplanar ${st} ${style} seed=${seed}`).toBe(0);
      const side = analyzeSideWall(r.b, 5, 5, 1, 1, 0, r.rot, 1);
      if (side.protrudingTris > 0) anyArticulated++;
    }
    expect(anyArticulated, 'corner lots must emit side-street articulation while remaining z-fight free').toBeGreaterThanOrEqual(6);
  });

  it('T1-C5 [M1]: mid-block vs corner lots are distinguishable on side elevation', () => {
    const midTiles = streetTiles(false);
    const cornerTiles = streetTiles(true);
    let diffs = 0;
    for (const st of ['townhouse', 'emporium', 'apartment'] as const) {
      for (let seed = 0; seed < 6; seed++) {
        const mid = buildStructure(st, { st, tiles: midTiles, seed, era: 4, style: 'brick', level: 2, lit: 0.75 });
        const cor = buildStructure(st, { st, tiles: cornerTiles, seed, era: 4, style: 'brick', level: 2, lit: 0.75 });
        const mSide = analyzeSideWall(mid.b, 5, 5, 1, 1, 0, mid.rot, 1);
        const cSide = analyzeSideWall(cor.b, 5, 5, 1, 1, 0, cor.rot, 1);
        if (cSide.protrudingTris > mSide.protrudingTris || cSide.groundEmissiveVerts > mSide.groundEmissiveVerts) {
          diffs++;
        }
      }
    }
    expect(diffs, 'corner lots must show distinct side-elevation articulation over identical mid-block lots').toBeGreaterThanOrEqual(8);
  });

  it('T1-C6 [M1]: multi-tile 2x1, 1x2, 2x2 corner lots keep outward normals & bounds across rotations 0..3', () => {
    const configs: Array<{ w: number; h: number; tx: number; ty: number; front: [number, number]; side: [number, number]; expectedRot: number }> = [
      { w: 2, h: 1, tx: 5, ty: 5, front: [5, 6], side: [7, 5], expectedRot: 0 },
      { w: 1, h: 2, tx: 5, ty: 5, front: [6, 5], side: [5, 4], expectedRot: 1 },
      { w: 2, h: 1, tx: 5, ty: 5, front: [5, 4], side: [4, 5], expectedRot: 2 },
      { w: 2, h: 2, tx: 5, ty: 5, front: [4, 5], side: [5, 7], expectedRot: 3 },
    ];
    let sideArticulated = 0;
    for (const cfg of configs) {
      const tiles = mkTileGrid(14);
      // Fill street along front and side edges
      for (let k = 3; k <= 9; k++) {
        if (cfg.expectedRot === 0) {
          tiles[6][k].structure = 'road';
          tiles[k][7].structure = 'road';
        } else if (cfg.expectedRot === 1) {
          tiles[k][6].structure = 'road';
          tiles[4][k].structure = 'road';
        } else if (cfg.expectedRot === 2) {
          tiles[4][k].structure = 'road';
          tiles[k][4].structure = 'road';
        } else {
          tiles[k][4].structure = 'road';
          tiles[7][k].structure = 'road';
        }
      }
      for (const st of ['emporium', 'apartment'] as const) {
        const r = buildStructure(st, { st, tiles, tx: cfg.tx, ty: cfg.ty, w: cfg.w, h: cfg.h, seed: 3, era: 4, style: 'brick', level: 2 });
        const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
        assertGeometryValid(`T1-C6 ${st} rot=${r.rot}`, bats);
        assertLotBounds(`T1-C6 ${st} rot=${r.rot}`, bats, cfg.tx, cfg.ty, cfg.w, cfg.h);
        const s1 = analyzeSideWall(r.b, cfg.tx, cfg.ty, cfg.w, cfg.h, 0, r.rot, 1);
        const s3 = analyzeSideWall(r.b, cfg.tx, cfg.ty, cfg.w, cfg.h, 0, r.rot, 3);
        expect(s1.outwardNormalFraction, `${st} rot=${r.rot} +u outward normals`).toBeGreaterThanOrEqual(0.95);
        expect(s3.outwardNormalFraction, `${st} rot=${r.rot} -u outward normals`).toBeGreaterThanOrEqual(0.95);
        if (s1.protrudingTris > 0 || s3.protrudingTris > 0) sideArticulated++;
      }
    }
    expect(sideArticulated, 'multi-tile corner lots should exhibit side-street facade articulation').toBeGreaterThanOrEqual(4);
  });
});

/* ========================================================================================== */
/* Feature Group 3 — Rooftop Life Details                                                     */
/* ========================================================================================== */
describe('Tier 1 — Feature Group 3: Rooftop Life Details', () => {
  it('T1-RL1 [M2]: eliminates bare flat lids across modular apartment, office_tower, emporium, townhouse', async () => {
    const tiles = streetTiles(false);
    let flatLots = 0;
    let bareFlatLots = 0;

    for (const st of ['apartment', 'office_tower', 'emporium', 'townhouse'] as const) {
      for (let seed = 0; seed < 12; seed++) {
        if (seed % 6 === 0) await yieldToEventLoop();
        const r = buildStructure(st, {
          st,
          tiles,
          seed,
          era: seed % 2 === 0 ? 4 : 5,
          style: seed % 3 === 0 ? 'glass' : 'brick',
          level: 2,
        });
        const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
        assertGeometryValid(`T1-RL1 ${st} seed=${seed}`, bats);
        const wallTop = estimateMainWallTopY(bats, 5, 5, 1, 1, 0);
        const roof = classifyRoofSilhouette(r.b, 5, 5, 1, 1, 0, Math.max(0.18, wallTop - 0.03));
        if (roof.profile === 'flat_or_terrace') {
          flatLots++;
          const props = analyzeRooftopProps(r.b, 5, 5, 1, 1, 0, Math.max(0.18, wallTop + 0.002));
          if (props.propTris === 0 || props.protruding3dTris === 0) bareFlatLots++;
        }
      }
    }
    expect(flatLots, 'sample should include flat-roofed lots').toBeGreaterThan(0);
    expect(bareFlatLots, `bare flat lids without rooftop life (${bareFlatLots}/${flatLots}) must be 0`).toBe(0);
  });

  it('T1-RL2 [M2]: emits >=4 distinct era/zone-appropriate rooftop life archetypes across city', async () => {
    const tiles = streetTiles(false);
    const categories = new Set<string>();
    const samples: Array<{ st: 'house' | 'townhouse' | 'apartment' | 'emporium' | 'tavern' | 'office_tower' | 'warehouse' | 'factory'; era: number }> = [
      { st: 'house', era: 5 },
      { st: 'townhouse', era: 4 },
      { st: 'apartment', era: 4 },
      { st: 'apartment', era: 5 },
      { st: 'emporium', era: 4 },
      { st: 'tavern', era: 4 },
      { st: 'office_tower', era: 5 },
      { st: 'warehouse', era: 4 },
      { st: 'factory', era: 4 },
    ];
    for (const s of samples) {
      await yieldToEventLoop();
      for (let seed = 0; seed < 8; seed++) {
        const r = buildStructure(s.st, { st: s.st, tiles, seed, era: s.era, level: 2, lit: 0.75 });
        const wallTop = estimateMainWallTopY([r.b.s, r.b.e, r.b.g, r.b.m], 5, 5, 1, 1, 0);
        const props = analyzeRooftopProps(r.b, 5, 5, 1, 1, 0, Math.max(0.15, wallTop + 0.002));
        if (props.hasGreenery) categories.add('greenery_garden_pergola');
        if (props.hasSolarOrGlass) categories.add('solar_or_solarium');
        if (props.hasMetalOrMechanical) categories.add('mechanical_cooling_telecom');
        if (props.hasWarmWoodOrTerrace) categories.add('wood_terrace_dining');
        if (props.emissiveHighTris > 0) categories.add('lit_rooftop_sign_or_lantern');
      }
    }
    expect(
      categories.size,
      `expected >=4 rooftop life archetypes, found ${categories.size}: ${[...categories].join(', ')}`
    ).toBeGreaterThanOrEqual(4);
  });

  it('T1-RL3 [M2]: powered commercial/apartment rooftop life emits night lighting (e >= 0.9)', () => {
    const tiles = streetTiles(false);
    let litRoofLots = 0;
    for (const st of ['emporium', 'tavern', 'apartment', 'office_tower'] as const) {
      for (let seed = 0; seed < 6; seed++) {
        const r = buildStructure(st, { st, tiles, seed, era: 4, style: 'brick', level: 2, lit: 0.75 });
        const wallTop = estimateMainWallTopY([r.b.s, r.b.e, r.b.g, r.b.m], 5, 5, 1, 1, 0);
        const props = analyzeRooftopProps(r.b, 5, 5, 1, 1, 0, Math.max(0.15, wallTop + 0.002));
        if (props.emissiveHighTris > 0) litRoofLots++;
      }
    }
    expect(litRoofLots, 'powered commercial/apartment lots should emit >= 0.9 rooftop lights/signs/pergolas').toBeGreaterThanOrEqual(4);
  });

  it('T1-RL4 [BASELINE]: unpowered, abandoned, and damaged lots emit zero rooftop or facade emissive', () => {
    const world = createFlatWorld(950, 3);
    const states: Array<{ name: string; opts: Parameters<typeof placeWorldBuilding>[4] }> = [
      { name: 'unpowered', opts: { powered: false, missingUtility: 'power' } },
      { name: 'no_road', opts: { powered: true, missingUtility: 'road' } },
      { name: 'damaged', opts: { powered: true, hp: 15, maxHp: 100 } },
    ];
    for (const st of ['emporium', 'tavern', 'apartment', 'office_tower', 'warehouse', 'townhouse'] as const) {
      for (const s of states) {
        world.tiles[20][20].structure = 'none';
        placeWorldBuilding(world, 20, 20, st, { era: 3, level: 2, ...s.opts });
        const b = buildWorldPatch(world, 20, 20, 21, 21);
        expect(maxEmis([b.emissive, b.solid, b.glass, b.metal]), `${st} ${s.name} maxEmis`).toBe(0);
        expect(b.emissive.useEmis, `${st} ${s.name} useEmis`).toBe(false);
      }
    }
  });

  it('T1-RL5 [M2]: lodFar preserves rooftop color/silhouette patches within 1.6x vertex budget', async () => {
    const tiles = streetTiles(false);
    let farRoofPatchHits = 0;
    for (const st of ['apartment', 'office_tower', 'emporium'] as const) {
      for (let seed = 0; seed < 8; seed++) {
        if (seed % 4 === 0) await yieldToEventLoop();
        const r = buildStructure(st, { st, tiles, seed, era: 4, style: 'brick', level: 2, enableLod: true });
        const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
        assertGeometryValid(`T1-RL5 ${st} seed=${seed}`, collectAllBatches(bats));
        const bv = baseVerts(st, 4, 1, 1, 5, 5, tiles, 2, 2);
        expect(totalVertsCount(bats), `${st} seed=${seed} <= 1.6x baseVerts`).toBeLessThanOrEqual(bv * 1.6);

        const wallTop = estimateMainWallTopY(bats, 5, 5, 1, 1, 0);
        const farBats = {
          s: r.b.s.lodFar ?? new GeoBatch(),
          e: r.b.e.lodFar ?? new GeoBatch(),
          g: r.b.g.lodFar ?? new GeoBatch(),
          m: r.b.m.lodFar ?? new GeoBatch(),
        };
        const farRoof = analyzeRooftopProps(farBats, 5, 5, 1, 1, 0, Math.max(0.15, wallTop + 0.002));
        if (farRoof.propTris >= 2) farRoofPatchHits++;
      }
    }
    expect(farRoofPatchHits, 'lodFar should carry simplified rooftop color/terrace patches').toBeGreaterThanOrEqual(6);
  });

  it('T1-RL6 [BASELINE]: rooftop life never overlaps setback upper towers (COPLANAR_STRICT === 0)', () => {
    const tiles = streetTiles(false);
    for (const st of ['office_tower', 'apartment', 'emporium'] as const) {
      for (let seed = 0; seed < 12; seed++) {
        const r = buildStructure(st, { st, tiles, seed, era: 4 + (seed % 2), level: 3, density: 3, enableLod: true });
        const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
        assertGeometryValid(`T1-RL6 ${st} seed=${seed}`, collectAllBatches(bats));
        expect(coplanarHitsLod(r.b, COPLANAR_STRICT), `T1-RL6 coplanar ${st} seed=${seed}`).toBe(0);
      }
    }
  });
});

/* ========================================================================================== */
/* Feature Group 4 — Street-Level & Lot-Frontage Life                                         */
/* ========================================================================================== */
describe('Tier 1 — Feature Group 4: Street-Level & Lot-Frontage Life', () => {
  it('T1-SL1 [M2]: non-street road styles (one_way, bus_tram, avenue_4lane) carry sidewalk props', () => {
    for (const style of ['one_way', 'bus_tram', 'avenue_4lane'] as const) {
      const world = createFlatWorld(1001, 3);
      for (let x = 20; x < 32; x++) {
        placeWorldRoad(world, x, 24, style, { roadDir: 2, level: 2 });
      }
      const b = buildRoadsPatch(world, 20, 24, 32, 25);
      assertGeometryValid(`T1-SL1 ${style}`, [b.solid, b.emissive, b.glass, b.metal]);
      const spec = roadWidthSpec(style, 2);
      const y0 = tileY0(1);

      let sidewalkFurnitureTris = 0;
      let enrichedTiles = 0;
      let obstructionTris = 0;
      for (let x = 20; x < 32; x++) {
        const info = analyzeRoadTileProps(b, x, 24, y0, spec.kRoad, spec.sidewalkH, 'EW', style === 'bus_tram' ? 0.145 : 0.085);
        sidewalkFurnitureTris += info.sidewalkFurnitureTris;
        if (info.sidewalkFurnitureTris > 0) enrichedTiles++;
        obstructionTris += info.carriagewayObstructionTris;
      }
      expect(obstructionTris, `${style} carriageway must stay clear`).toBe(0);
      expect(
        sidewalkFurnitureTris,
        `${style} 12-tile stretch should emit low sidewalk furniture props (benches, planters, bollards, kiosks, bins)`
      ).toBeGreaterThanOrEqual(24);
      expect(enrichedTiles, `${style} >= 6/12 tiles should carry sidewalk furniture`).toBeGreaterThanOrEqual(6);
    }
  });

  it('T1-SL2 [M2]: street, cobble, and pedestrian_street corridors emit active streetscape furniture beyond lamps & trees', () => {
    for (const kind of [
      { structure: 'road' as StructureType, style: 'street' as RoadStyle },
      { structure: 'road' as StructureType, style: 'cobble' as RoadStyle },
      { structure: 'pedestrian_street' as StructureType, style: 'cobble' as RoadStyle },
    ]) {
      const world = createFlatWorld(1002, 3);
      for (let x = 20; x < 32; x++) {
        placeWorldRoad(world, x, 24, kind.style, { structure: kind.structure });
      }
      const b = buildRoadsPatch(world, 20, 24, 32, 25);
      assertGeometryValid(`T1-SL2 ${kind.structure}/${kind.style}`, [b.solid, b.emissive, b.glass, b.metal]);
      const spec = roadWidthSpec(kind.style, 2);
      const y0 = tileY0(1);

      let propTris = 0;
      let enrichedTiles = 0;
      for (let x = 20; x < 32; x++) {
        if (kind.structure === 'pedestrian_street') {
          // Count low non-lamp/non-tree pedestrian plaza furniture across the tile (benches, tables, planters)
          const info = analyzeRoadTileProps(b, x, 24, y0, 0.0, 0.0, 'EW', 0.0);
          propTris += info.sidewalkFurnitureTris;
          if (info.sidewalkFurnitureTris > 0) enrichedTiles++;
        } else {
          const info = analyzeRoadTileProps(
            b,
            x,
            24,
            y0,
            spec.kRoad,
            spec.sidewalkH,
            'EW',
            0.085,
            0.04,
            kind.style === 'street'
          );
          propTris += info.sidewalkFurnitureTris;
          if (info.sidewalkFurnitureTris > 0) enrichedTiles++;
        }
      }
      expect(propTris, `${kind.structure}/${kind.style} 12-tile block should emit active non-lamp/non-tree furniture props`).toBeGreaterThanOrEqual(36);
      expect(enrichedTiles, `${kind.structure}/${kind.style} >= 9/12 tiles should carry low sidewalk furniture`).toBeGreaterThanOrEqual(9);
    }
  });

  it('T1-SL3 [M2]: modular building lot frontages emit street-level life beyond central doorway stoop & plinth', () => {
    const tiles = streetTiles(false);
    let enrichedLots = 0;
    let totalLots = 0;
    for (const st of ['apartment', 'office_tower', 'emporium', 'bank', 'house'] as const) {
      for (let seed = 0; seed < 8; seed++) {
        totalLots++;
        const r = buildStructure(st, { st, tiles, seed, era: 4, style: 'brick', level: 2 });
        const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
        assertGeometryValid(`T1-SL3 ${st} seed=${seed}`, bats);
        assertLotBounds(`T1-SL3 ${st} seed=${seed}`, bats, 5, 5, 1, 1);

        // Find the primary front wall plane (+v) so main walls and <=0.012 plinths are excluded
        const frontInfo = analyzeSideWall(r.b, 5, 5, 1, 1, 0, r.rot, 0);
        const minPropZ = 5.5 + frontInfo.baseWallCoord + 0.013;
        // For houses with a perimeter picket fence at v=0.47 (z=5.97), stop before the fence
        const maxPropZ = st === 'house' ? 5.955 : 6.01;

        // Count flanking frontage prop clusters in front setback zone strictly in front of wall+plinth,
        // excluding central doorway stoop/portico zone (|cx - 5.5| <= 0.19)
        const hitX = new Set<number>();
        for (const bat of [r.b.s, r.b.m]) {
          const p = bat.pos;
          for (let i = 0; i < p.length; i += 9) {
            const cz = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
            const cy = (p[i + 1] + p[i + 4] + p[i + 7]) / 3;
            const cx = (p[i] + p[i + 3] + p[i + 6]) / 3;
            if (cz >= minPropZ && cz <= maxPropZ && cy >= 0.015 && cy <= 0.10 && Math.abs(cx - 5.5) > 0.19) {
              hitX.add(Math.round(cx * 25));
            }
          }
        }
        if (hitX.size >= 2) enrichedLots++;
      }
    }
    expect(
      enrichedLots / totalLots,
      `modular lot frontages should have active flanking street-level props on >=50% of lots (got ${enrichedLots}/${totalLots})`
    ).toBeGreaterThanOrEqual(0.5);
  });

  it('T1-SL4 [BASELINE]: empty zoned lots render tidy 3D lots inside bounds with zero emissives', () => {
    const world = createFlatWorld(1004, 3);
    for (const zone of ['residential', 'commercial', 'industrial'] as const) {
      world.tiles[20][20].structure = 'none';
      world.tiles[20][20].zone = zone;
      const b = buildWorldPatch(world, 20, 20, 21, 21);
      const bats = [b.solid, b.emissive, b.glass, b.metal];
      assertGeometryValid(`T1-SL4 empty ${zone}`, [b.solid], 4);
      assertLotBounds(`T1-SL4 empty ${zone}`, bats, 20, 20, 1, 1, tileY0(1));
      expect(maxEmis(bats), `empty ${zone} maxEmis`).toBe(0);
      expect(coplanarHits(bats, COPLANAR_STRICT), `empty ${zone} coplanar`).toBe(0);
    }
  });

  it('T1-SL5 [BASELINE]: street-level & building frontage props stay within bounds and clear of carriageways', () => {
    const world = createFlatWorld(1005, 3);
    const styles: RoadStyle[] = ['street', 'one_way', 'bus_tram', 'avenue_4lane', 'cobble'];
    const y0 = tileY0(1);
    for (let sIdx = 0; sIdx < styles.length; sIdx++) {
      const style = styles[sIdx];
      const ry = 20 + sIdx * 3;
      for (let x = 20; x < 28; x++) {
        placeWorldRoad(world, x, ry, style, { roadDir: 2 });
        placeWorldBuilding(world, x, ry - 1, x % 2 === 0 ? 'emporium' : 'apartment', { era: 3, level: 2 });
      }
      const rb = buildRoadsPatch(world, 20, ry, 28, ry + 1);
      const bb = buildWorldPatch(world, 20, ry - 1, 28, ry);
      const spec = roadWidthSpec(style, 2);
      for (let x = 20; x < 28; x++) {
        const info = analyzeRoadTileProps(
          rb,
          x,
          ry,
          y0,
          spec.kRoad,
          spec.sidewalkH,
          'EW',
          style === 'bus_tram' ? 0.145 : 0.085,
          0.04,
          style === 'street'
        );
        expect(info.carriagewayObstructionTris, `${style} x=${x} carriageway clear`).toBe(0);
      }
      assertLotBounds(`T1-SL5 buildings row ${ry}`, [bb.solid, bb.emissive, bb.glass, bb.metal], 20, ry - 1, 8, 1, y0);
    }
  });

  it('T1-SL6 [BASELINE]: transit stop tiles (hasBusStop, manualStopKind) render visible shelters without road encroachment', () => {
    for (const kind of ['bus', 'tram'] as const) {
      const world = createFlatWorld(1006, 3);
      for (let x = 20; x < 26; x++) {
        placeWorldRoad(world, x, 24, kind === 'tram' ? 'bus_tram' : 'street', {
          hasBusStop: x === 22,
          manualStopKind: x === 22 ? kind : undefined,
        });
      }
      const bNoStop = buildRoadsPatch(world, 21, 24, 22, 25);
      const bStop = buildRoadsPatch(world, 22, 24, 23, 25);
      const noStopVerts = bNoStop.solid.vertexCount + bNoStop.glass.vertexCount + bNoStop.emissive.vertexCount;
      const stopVerts = bStop.solid.vertexCount + bStop.glass.vertexCount + bStop.emissive.vertexCount;
      expect(stopVerts, `${kind} stop adds shelter geometry`).toBeGreaterThan(noStopVerts);
      const spec = roadWidthSpec(kind === 'tram' ? 'bus_tram' : 'street', 2);
      const info = analyzeRoadTileProps(bStop, 22, 24, tileY0(1), spec.kRoad, spec.sidewalkH, 'EW', kind === 'tram' ? 0.145 : 0.085);
      expect(info.carriagewayObstructionTris, `${kind} stop stays clear of carriageway`).toBe(0);
    }
  });
});
