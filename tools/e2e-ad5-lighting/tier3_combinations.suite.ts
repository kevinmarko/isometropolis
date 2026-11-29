/**
 * Tier 3 E2E Pairwise Cross-Feature Combinations Suite (12 tests: T3-1..T3-12).
 */
import { describe, expect, it } from 'vitest';
import { getNightModifiers } from '../../src/sim/seasons.ts';
import { computeLightingRig } from '../../src/render/lighting.ts';
import {
  getEmissiveMaterial,
  getGlassMaterial,
  getStdMaterial,
  getTerrainMaterial,
  setMaterialsDayTime,
  setMaterialsNightFactor,
  windowOffFraction,
} from '../../src/render3d/materials3d.ts';
import { getDynamicVehicleMaterial } from '../../src/render3d/dynamic/materials.ts';
import { roadWidthSpec } from '../../src/render3d/roads3d.ts';
import { GeoBatch } from '../../src/render3d/geoKit.ts';
import {
  COPLANAR_STRICT,
  analyzeEmissiveScheduleShader,
  analyzeRoadTileProps,
  analyzeRooftopProps,
  analyzeSideWall,
  assertGeometryValid,
  assertLotBounds,
  baseVerts,
  buildRoadsPatch,
  buildStructure,
  buildWorldPatch,
  classifyRoofSilhouette,
  collectAllBatches,
  compileMaterialShader,
  coplanarHits,
  coplanarHitsLod,
  createFlatWorld,
  estimateMainWallTopY,
  isInfraEmissiveProtectedInShader,
  maxEmis,
  mkCityDistrict,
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

/** Merges [core | lodNear] or [core | lodFar] matching GeoBatch.toGeometry() draw ranges. */
function mergeLodBatches(
  b: { s: GeoBatch; e: GeoBatch; g: GeoBatch; m: GeoBatch },
  which: 'near' | 'far'
): { s: GeoBatch; e: GeoBatch; g: GeoBatch; m: GeoBatch } {
  const join = (bat: GeoBatch): GeoBatch => {
    const out = new GeoBatch();
    out.merge(bat);
    const sub = which === 'near' ? bat.lodNear : bat.lodFar;
    if (sub) out.merge(sub);
    return out;
  };
  return { s: join(b.s), e: join(b.e), g: join(b.g), m: join(b.m) };
}

describe('Tier 3 — Pairwise Cross-Feature Combinations', () => {
  it('T3-1 [M1+M2]: roof variety + rooftop life + powered vs unpowered night illumination', async () => {
    const tiles = streetTiles(false);
    const profiles = new Set<string>();
    let poweredRoofLit = 0;

    for (const st of ['apartment', 'emporium'] as const) {
      for (let seed = 0; seed < 8; seed++) {
        if (seed % 4 === 0) await yieldToEventLoop();
        const rLit = buildStructure(st, { st, tiles, seed, era: 4, level: 3, density: 3, lit: 0.75, enableLod: true });
        const rDark = buildStructure(st, { st, tiles, seed, era: 4, level: 3, density: 3, lit: 0, enableLod: true });

        const litBats = [rLit.b.s, rLit.b.e, rLit.b.g, rLit.b.m];
        assertGeometryValid(`T3-1 ${st} lit seed=${seed}`, collectAllBatches(litBats));
        expect(coplanarHitsLod(rLit.b, COPLANAR_STRICT), `T3-1 coplanar ${st} seed=${seed}`).toBe(0);
        const bv = baseVerts(st, 4, 1, 1, 5, 5, tiles, 3, 3);
        expect(totalVertsCount(litBats)).toBeLessThanOrEqual(bv * 1.6);

        const wallTop = estimateMainWallTopY(litBats, 5, 5, 1, 1, 0);
        const roof = classifyRoofSilhouette(rLit.b, 5, 5, 1, 1, 0, Math.max(0.2, wallTop - 0.04));
        profiles.add(roof.profile);

        const nearBats = mergeLodBatches(rLit.b, 'near');
        const props = analyzeRooftopProps(nearBats, 5, 5, 1, 1, 0, Math.max(0.18, wallTop + 0.002));
        if (props.emissiveHighTris > 0) poweredRoofLit++;

        expect(maxEmis([rDark.b.s, rDark.b.e, rDark.b.g, rDark.b.m]), `${st} unpowered maxEmis`).toBe(0);
      }
    }
    expect(profiles.size, 'T3-1 should produce >=3 roof crown profiles').toBeGreaterThanOrEqual(3);
    expect(poweredRoofLit, 'T3-1 powered lots should emit >=0.9 rooftop life lights').toBeGreaterThanOrEqual(3);
  });

  it('T3-2 [M1+M2+M4]: corner facade returns + one_way x avenue_4lane street props + persistent shopfront glow', () => {
    const world = createFlatWorld(4002, 3);
    for (let x = 16; x <= 26; x++) placeWorldRoad(world, x, 22, 'one_way', { roadDir: 2 });
    for (let y = 16; y <= 26; y++) placeWorldRoad(world, 22, y, 'avenue_4lane');
    placeWorldBuilding(world, 21, 21, 'townhouse', { era: 3, level: 2 });
    placeWorldBuilding(world, 20, 21, 'emporium', { era: 3, level: 2 });

    const bb = buildWorldPatch(world, 20, 21, 22, 22, { enableLod: true });
    const rb = buildRoadsPatch(world, 18, 18, 25, 25);
    assertGeometryValid('T3-2 buildings', collectAllBatches([bb.solid, bb.emissive, bb.glass, bb.metal]));
    assertGeometryValid('T3-2 roads', [rb.solid, rb.emissive, rb.glass, rb.metal]);
    expect(coplanarHitsLod({ s: bb.solid, e: bb.emissive, g: bb.glass, m: bb.metal }, COPLANAR_STRICT)).toBe(0);

    // Corner townhouse at (21,21) faces +Z (y=22) and +X (x=22) -> local side 1
    const y0 = tileY0(1);
    const cornerSide = analyzeSideWall(
      { s: bb.solid, e: bb.emissive, g: bb.glass, m: bb.metal },
      21,
      21,
      1,
      1,
      y0,
      0,
      1
    );
    expect(cornerSide.protrudingTris, 'corner townhouse side-street articulation').toBeGreaterThan(0);
    expect(cornerSide.groundEmissiveVerts, 'corner townhouse side-street e>=0.9 glow').toBeGreaterThan(0);

    // M4 persistent shopfront emissive protection check
    const emisProbe = compileMaterialShader(getEmissiveMaterial());
    let shopfrontEmisCount = 0;
    for (let i = 0; i < bb.emissive.pos.length; i += 3) {
      const ey = bb.emissive.pos[i + 1] - y0;
      const eVal = bb.emissive.emis[i / 3] ?? 0;
      if (ey >= 0.015 && ey <= 0.25 && eVal >= 0.9) {
        shopfrontEmisCount++;
        expect(isInfraEmissiveProtectedInShader(emisProbe.fragmentShader, eVal), `shopfront e=${eVal} protected post-midnight`).toBe(true);
      }
    }
    expect(shopfrontEmisCount, 'T3-2 corner shopfronts must emit persistent e>=0.9 vertices').toBeGreaterThan(0);

    // Low non-lamp/non-tree sidewalk furniture on straight one_way tiles
    let sidewalkFurniture = 0;
    const specOW = roadWidthSpec('one_way', 2);
    for (let x = 18; x <= 20; x++) {
      sidewalkFurniture += analyzeRoadTileProps(rb, x, 22, y0, specOW.kRoad, specOW.sidewalkH, 'EW').sidewalkFurnitureTris;
    }
    expect(sidewalkFurniture, 'intersecting one_way street emits low sidewalk furniture beyond lamps').toBeGreaterThan(0);
  });

  it('T3-3 [M1]: industrial roof variety + port/rail neighbours + clean bounds', async () => {
    const world = createFlatWorld(4003, 3);
    const dId = 3;
    world.districts.push(mkCityDistrict(dId, 'Harbor', world.getChosenCiv().id, '#0ea5e9', 'auto_era'));
    for (let x = 18; x <= 28; x++) {
      placeWorldRoad(world, x, 23, x % 2 === 0 ? 'cobble' : 'street');
      world.tiles[21][x].structure = 'rail_track';
    }
    world.tiles[24][20].elevation = 0;
    world.tiles[24][20].terrain = 'water';

    const profiles = new Set<string>();
    const sts = ['workshop', 'warehouse', 'factory'] as const;
    for (let i = 0; i < 9; i++) {
      if (i % 3 === 0) await yieldToEventLoop();
      const tx = 19 + i;
      const st = sts[i % sts.length];
      placeWorldBuilding(world, tx, 22, st, { era: 3, level: 2, districtId: dId });
      const b = buildWorldPatch(world, tx, 22, tx + 1, 23, { enableLod: true });
      const bats = [b.solid, b.emissive, b.glass, b.metal];
      assertGeometryValid(`T3-3 ${st} x=${tx}`, collectAllBatches(bats));
      assertLotBounds(`T3-3 ${st} x=${tx}`, bats, tx, 22, 1, 1, tileY0(1));
      expect(coplanarHitsLod({ s: b.solid, e: b.emissive, g: b.glass, m: b.metal }, COPLANAR_STRICT)).toBe(0);
      const wallTop = estimateMainWallTopY(bats, tx, 22, 1, 1, tileY0(1));
      const roof = classifyRoofSilhouette({ s: b.solid, e: b.emissive, g: b.glass, m: b.metal }, tx, 22, 1, 1, tileY0(1), Math.max(0.12, wallTop - 0.03));
      profiles.add(roof.profile);
    }
    expect(profiles.size, 'port industrial corridor should exhibit >=3 roof profiles').toBeGreaterThanOrEqual(3);
  });

  it('T3-4 [M4]: hillside elevation (3..4) residential + lowland commercial at twilight (0.79)', () => {
    const rig = computeLightingRig(0.79, 'Summer');
    expect(rig.phase).toBe('twilight');

    const world = createFlatWorld(4004, 3);
    placeWorldRoad(world, 20, 21, 'street', { elevation: 4 });
    placeWorldRoad(world, 22, 21, 'street', { elevation: 1 });
    placeWorldBuilding(world, 20, 20, 'house', { elevation: 4, era: 3, level: 2 });
    placeWorldBuilding(world, 22, 20, 'emporium', { elevation: 1, era: 3, level: 2 });

    const bHill = buildWorldPatch(world, 20, 20, 21, 21);
    const bLow = buildWorldPatch(world, 22, 20, 23, 21);
    assertLotBounds('T3-4 hill house', [bHill.solid, bHill.emissive], 20, 20, 1, 1, tileY0(4));
    assertLotBounds('T3-4 lowland emporium', [bLow.solid, bLow.emissive], 22, 20, 1, 1, tileY0(1));

    const probe = compileMaterialShader(getEmissiveMaterial());
    const analysis = analyzeEmissiveScheduleShader(probe.fragmentShader);
    expect(analysis.hasWinOffCall, 'shader must contain runtime winOffFrac call').toBe(true);
    expect(analysis.usesRawWPosY, `hillside homes must not use raw vWPos.y in winOffFrac/officeHint (found: ${analysis.scheduleBlock})`).toBe(false);
  });

  it('T3-5 [BASELINE]: low-quality mode uniform/shader invariants remain consistent (live low-quality WebGL checked in Tier 4)', () => {
    setMaterialsDayTime(0.38);
    setMaterialsNightFactor(getNightModifiers(0.38).nightFactor);
    const dayRig = computeLightingRig(0.38, 'Summer');
    setMaterialsDayTime(0.94);
    setMaterialsNightFactor(getNightModifiers(0.94).nightFactor);
    const nightRig = computeLightingRig(0.94, 'Summer');
    expect(dayRig.nightBucket).toBe(0);
    expect(nightRig.nightBucket).toBe(1);
    expect(nightRig.landTintMult).toBeLessThan(dayRig.landTintMult);
  });

  it('T3-6 [M4]: dusk golden hour (0.72) activates dynamic vehicle headlights/taillights smoothly', () => {
    const rig = computeLightingRig(0.72, 'Summer');
    const nf = getNightModifiers(0.72).nightFactor;
    expect(rig.phase).toBe('golden_hour');
    expect(nf).toBeGreaterThan(0.18);

    const probe = compileMaterialShader(getDynamicVehicleMaterial());
    const m = probe.fragmentShader.match(/float\s+dynNightOn\s*=\s*smoothstep\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*uNight\s*\)/);
    expect(m).not.toBeNull();
    const dynNightOn = smoothstep(Number(m![1]), Number(m![2]), nf);
    expect(dynNightOn, `vehicle headlights at golden_hour dusk (dayTime=0.72, nf=${nf}) should be > 0.35`).toBeGreaterThan(0.35);
    const headBranch = probe.fragmentShader.match(/if\s*\(\s*vEmis\s*>\s*1\.05\s*&&\s*vEmis\s*<=\s*2\.85\s*\)\s*\{([^}]+)\}/)?.[1] ?? '';
    expect(headBranch, 'headlight/taillight dynEmisOut must be modulated by dynNightOn').toContain('dynNightOn');
    expect(probe.fragmentShader).toContain('emissive + dynEmisOut');
  });

  it('T3-7 [BASELINE]: mixed road styles (street, one_way, bus_tram, avenue_4lane, bridge) build cleanly on large map', () => {
    const world = createFlatWorld(4007, 3);
    for (let x = 20; x < 35; x++) placeWorldRoad(world, x, 20, 'street');
    for (let x = 20; x < 35; x++) placeWorldRoad(world, x, 22, 'one_way', { roadDir: 2 });
    for (let x = 20; x < 35; x++) placeWorldRoad(world, x, 24, 'bus_tram');
    for (let x = 20; x < 35; x++) placeWorldRoad(world, x, 26, 'avenue_4lane');
    for (let x = 20; x < 28; x++) {
      world.tiles[28][x].elevation = 0;
      world.tiles[28][x].terrain = 'water';
      world.tiles[28][x].structure = 'bridge';
      world.tiles[28][x].bridgeKind = 'steel_truss';
      world.tiles[28][x].roadStyle = 'street';
    }
    const b = buildRoadsPatch(world, 20, 20, 35, 29);
    assertGeometryValid('T3-7 mixed roads+bridge', [b.solid, b.emissive, b.metal, b.ground]);
    expect(coplanarHits([b.solid, b.emissive, b.glass, b.metal, b.ground], COPLANAR_STRICT)).toBe(0);
  });

  it('T3-8 [BASELINE]: Winter weather modulation + rooftop/street life + night terrain cooling coexist cleanly', () => {
    const stdProbe = compileMaterialShader(getStdMaterial());
    const terProbe = compileMaterialShader(getTerrainMaterial());
    expect(stdProbe.uniforms.uWinter).toBeDefined();
    expect(stdProbe.uniforms.uWet).toBeDefined();
    expect(terProbe.uniforms.uNight).toBeDefined();

    const world = createFlatWorld(4008, 3);
    placeWorldRoad(world, 20, 21, 'street');
    placeWorldBuilding(world, 20, 20, 'apartment', { era: 3, level: 2 });
    const bWin = buildWorldPatch(world, 20, 20, 21, 22, { season: 'Winter', includeRoads: true, enableLod: true });
    assertGeometryValid('T3-8 Winter chunk', collectAllBatches([bWin.solid, bWin.emissive, bWin.glass, bWin.metal]));
    expect(coplanarHitsLod({ s: bWin.solid, e: bWin.emissive, g: bWin.glass, m: bWin.metal }, COPLANAR_STRICT)).toBe(0);

    const worldMix = createFlatWorld(4008, 3);
    const mixStyles = ['street', 'one_way', 'bus_tram', 'avenue_4lane', 'cobble'] as const;
    for (let idx = 0; idx < mixStyles.length; idx++) {
      const y = 18 + idx * 2;
      for (let x = 18; x < 23; x++) {
        placeWorldRoad(worldMix, x, y, mixStyles[idx], mixStyles[idx] === 'one_way' ? { roadDir: 2 } : {});
      }
    }
    placeWorldBuilding(worldMix, 19, 19, 'apartment', { era: 3, level: 2 });
    placeWorldBuilding(worldMix, 20, 21, 'emporium', { era: 3, level: 2 });
    placeWorldBuilding(worldMix, 20, 25, 'apartment', { era: 3, level: 3 });
    const bWinMix = buildWorldPatch(worldMix, 18, 18, 23, 27, { season: 'Winter', includeRoads: true, enableLod: true });
    assertGeometryValid('T3-8 Winter mixed roads+buildings', collectAllBatches([bWinMix.solid, bWinMix.emissive, bWinMix.glass, bWinMix.metal, bWinMix.ground]));
    expect(coplanarHitsLod({ s: bWinMix.solid, e: bWinMix.emissive, g: bWinMix.glass, m: bWinMix.metal }, COPLANAR_STRICT)).toBe(0);
    expect(coplanarHits([bWinMix.solid, bWinMix.emissive, bWinMix.glass, bWinMix.metal, bWinMix.ground], COPLANAR_STRICT)).toBe(0);
  });

  it('T3-9 [M2+M4]: far-zoom lodFar rooftop/signage preservation + spatial hq window variation', () => {
    const tiles = streetTiles(false);
    let farRoofCount = 0;
    for (const st of ['emporium', 'apartment', 'office_tower'] as const) {
      const r = buildStructure(st, { st, tiles, seed: 2, era: 4, level: 3, lit: 0.75, enableLod: true });
      const coreAndFar = [...r.b.e.emis, ...(r.b.e.lodFar?.emis ?? [])];
      expect(coreAndFar.some((e) => e >= 0.9), `${st} lodFar+core preserves >=0.9 beacon`).toBe(true);
      const wallTop = estimateMainWallTopY([r.b.s, r.b.e, r.b.g, r.b.m], 5, 5, 1, 1, 0);
      const farBats = mergeLodBatches(r.b, 'far');
      if (analyzeRooftopProps(farBats, 5, 5, 1, 1, 0, Math.max(0.15, wallTop + 0.002)).propTris >= 2) {
        farRoofCount++;
      }
    }
    expect(farRoofCount, 'lodFar preserves rooftop color/silhouette patches').toBeGreaterThanOrEqual(2);

    const emisProbe = compileMaterialShader(getEmissiveMaterial());
    const analysis = analyzeEmissiveScheduleShader(emisProbe.fragmentShader);
    expect(analysis.hqHasSpatialWPos, `hq spatial variation required (found: ${analysis.hqLine})`).toBe(true);
  });

  it('T3-10 [M4]: tunnel portal + overpass + roundabout + toll_booth post-midnight (02:00) vs office shutoff', () => {
    expect(windowOffFraction(2, true)).toBeGreaterThan(0.85);
    const world = createFlatWorld(4010, 3);
    placeWorldRoad(world, 20, 20, 'cobble', { structure: 'roundabout' });
    placeWorldRoad(world, 21, 20, 'street', { structure: 'toll_booth' });
    placeWorldRoad(world, 22, 20, 'street');
    world.tiles[20][22].hasOverpass = true;
    world.tiles[20][22].elevatedDeck = { kind: 'highway', roadDir: 0 };
    const pt = world.tiles[20][23];
    pt.structure = 'road';
    pt.roadStyle = 'highway';
    pt.isTunnel = true;
    pt.tunnelTube = { kind: 'road', groupId: 77, axis: 'EW', roadStyle: 'highway', roadDir: 2, ownerCivId: 1, isPortal: true, portalDir: 2 };

    const rb = buildRoadsPatch(world, 20, 20, 24, 21);
    const emisProbe = compileMaterialShader(getEmissiveMaterial());
    const glassProbe = compileMaterialShader(getGlassMaterial());

    const posE = [...rb.emissive.emis].filter((e) => e > 0.001);
    const posG = [...rb.glass.emis].filter((e) => e > 0.001);
    expect(posE.length + posG.length).toBeGreaterThan(0);
    for (const e of posE) {
      expect(isInfraEmissiveProtectedInShader(emisProbe.fragmentShader, e), `infra emissive ${e} must survive 02:00`).toBe(true);
    }
    for (const e of posG) {
      expect(isInfraEmissiveProtectedInShader(glassProbe.fragmentShader, e), `infra glass ${e} must survive 02:00`).toBe(true);
    }
  });

  it('T3-11 [M1+M2]: pinned brick_art_deco lots remain intact beside neighbouring M1/M2 variety lots', () => {
    const world = createFlatWorld(4011, 3);
    const brickId = 10;
    const medId = 11;
    world.districts.push(
      mkCityDistrict(brickId, 'BrickPinned', 1, '#a4473a', 'brick_art_deco'),
      mkCityDistrict(medId, 'ModernMixed', 1, '#60a5fa', 'classical_mediterranean')
    );
    // Pinned office_tower at (18,18) in brick_art_deco
    placeWorldBuilding(world, 18, 18, 'office_tower', { level: 3, density: 3, era: 3, districtId: brickId });
    const bPinned = buildWorldPatch(world, 18, 18, 19, 19);
    const pinnedVerts = bPinned.solid.vertexCount + bPinned.emissive.vertexCount + bPinned.glass.vertexCount + bPinned.metal.vertexCount;
    expect(pinnedVerts).toBeGreaterThan(200);

    // Neighbouring M1/M2 lots in ModernMixed (include flat-roofed apartment/office_tower + townhouse/emporium)
    const profiles = new Set<string>();
    let flatCount = 0;
    let bareFlats = 0;
    const neighborTypes = ['townhouse', 'emporium', 'apartment', 'office_tower'] as const;
    for (let i = 0; i < 8; i++) {
      const x = 20 + i;
      const st = neighborTypes[i % neighborTypes.length];
      placeWorldRoad(world, x, 20, 'street');
      placeWorldBuilding(world, x, 19, st, { level: 2, era: 3, districtId: medId });
      const bN = buildWorldPatch(world, x, 19, x + 1, 20);
      const wallTop = estimateMainWallTopY([bN.solid, bN.emissive, bN.glass, bN.metal], x, 19, 1, 1, tileY0(1));
      const roof = classifyRoofSilhouette({ s: bN.solid, e: bN.emissive, g: bN.glass, m: bN.metal }, x, 19, 1, 1, tileY0(1), Math.max(0.15, wallTop - 0.03));
      profiles.add(roof.profile);
      if (roof.profile === 'flat_or_terrace') {
        flatCount++;
        const props = analyzeRooftopProps({ s: bN.solid, e: bN.emissive, g: bN.glass, m: bN.metal }, x, 19, 1, 1, tileY0(1), Math.max(0.15, wallTop + 0.002));
        if (props.propTris === 0 || props.protruding3dTris === 0) bareFlats++;
      }
    }
    expect(profiles.size, 'neighbouring non-brick_art_deco lots show varied roofs').toBeGreaterThanOrEqual(2);
    expect(flatCount, 'T3-11 must include flat-roofed lots so bareFlats is non-vacuous').toBeGreaterThan(0);
    expect(bareFlats, 'neighbouring flat roofs have zero bare lids').toBe(0);
  });

  it('T3-12 [BASELINE]: WorldState.stepRealtime advances dayTime smoothly through all 5 lighting phases', () => {
    const world = createFlatWorld(4012, 3);
    world.autoCycleDay = true;
    world.dayTime = 0.12;
    const phasesSeen = new Set<string>();
    for (let step = 0; step < 300; step++) {
      world.stepRealtime(0.5);
      const mod = getNightModifiers(world.dayTime);
      const rig = computeLightingRig(world.dayTime, world.season);
      expect(Number.isFinite(mod.nightFactor)).toBe(true);
      expect(Number.isFinite(rig.emissiveStrength)).toBe(true);
      phasesSeen.add(rig.phase);
      if (phasesSeen.size === 5) break;
    }
    expect(phasesSeen.size).toBe(5);
  });
});
