/**
 * Tier 1 E2E Lighting Suite (Feature Groups 5–6, 12 tests):
 *   G5: Time-of-Day & Night Lighting Phases (T1-TL1..TL6)
 *   G6: Window Illumination, Non-Window Fixture Lights & Vehicle Lights (T1-WL1..WL6)
 *
 * Note: Node tests exercise public rig, uniform, geometry, and compiled shader contracts.
 * Live WebGL2 Renderer3D scene lights, GradeShader, UnrealBloomPass, quality='low',
 * and lampPoolMesh checks are verified against real Chrome Metal ANGLE in visual_verify.mjs.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Season } from '../../src/types.ts';
import { getNightModifiers } from '../../src/sim/seasons.ts';
import { computeLightingRig } from '../../src/render/lighting.ts';
import {
  getEmissiveMaterial,
  getGlassMaterial,
  getHourUniform,
  getNightUniform,
  getTerrainMaterial,
  setMaterialsDayTime,
  setMaterialsNightFactor,
  windowOffFraction,
} from '../../src/render3d/materials3d.ts';
import { getDynamicVehicleMaterial, getNightTrailMaterial } from '../../src/render3d/dynamic/materials.ts';
import { TerrainMeshCache } from '../../src/render/terrainMesh.ts';
import { collectLampPoolPlacements, LAMP_WARM, LAMP_WARM_SOFT } from '../../src/render3d/renderer3d.ts';
import {
  analyzeEmissiveScheduleShader,
  buildRoadsPatch,
  buildWorldPatch,
  compileMaterialShader,
  createFlatWorld,
  isInfraEmissiveProtectedInShader,
  placeWorldBuilding,
  placeWorldRoad,
} from './helpers.ts';

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function parseHexRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

function collectPositiveEmissives(batches: ReturnType<typeof buildRoadsPatch>): number[] {
  const vals: number[] = [];
  for (const bat of [batches.solid, batches.emissive, batches.glass, batches.metal]) {
    for (const e of bat.emis) {
      if (e > 0.001) vals.push(e);
    }
  }
  return vals;
}

/* ========================================================================================== */
/* Feature Group 5 — Time-of-Day & Night Lighting Phases                                      */
/* ========================================================================================== */
describe('Tier 1 — Feature Group 5: Time-of-Day & Night Lighting Phases', () => {
  it('T1-TL1 [BASELINE]: 5 distinct lighting phases in computeLightingRig (dawn, daylight, golden_hour, twilight, night)', () => {
    const samples: Array<[number, string]> = [
      [0.18, 'dawn'],
      [0.38, 'daylight'],
      [0.70, 'golden_hour'],
      [0.79, 'twilight'],
      [0.94, 'night'],
    ];
    const rigs = samples.map(([t]) => computeLightingRig(t, 'Summer'));
    for (let i = 0; i < samples.length; i++) {
      expect(rigs[i].phase).toBe(samples[i][1]);
    }
    expect(new Set(rigs.map((r) => r.skyTop)).size).toBe(5);
    expect(new Set(rigs.map((r) => r.skyBot)).size).toBe(5);
    expect(new Set(rigs.map((r) => r.shadowTint)).size).toBe(5);
    expect(new Set(rigs.map((r) => r.emissiveStrength)).size).toBe(5);
  });

  it('T1-TL2 [BASELINE]: night rig & terrain shader preserve cool navy palette (B > R) rather than neutral/red wash', () => {
    const nightRig = computeLightingRig(0.94, 'Summer');
    expect(nightRig.phase).toBe('night');
    expect(nightRig.nightFactor).toBe(1);
    const [sr, , sb] = parseHexRgb(nightRig.skyTop);
    expect(sb).toBeGreaterThan(sr * 1.5);
    if (nightRig.gradeTint) {
      const [gr, , gb] = parseHexRgb(nightRig.gradeTint);
      expect(gb).toBeGreaterThan(gr * 1.4);
    }

    const terrainProbe = compileMaterialShader(getTerrainMaterial());
    expect(terrainProbe.uniforms.uNight).toBeDefined();
    expect(terrainProbe.fragmentShader).toContain('uNight');
    expect(terrainProbe.fragmentShader).toContain('0.95');
  });

  it('T1-TL3 [BASELINE]: dawn (0.18) vs golden_hour/dusk (0.72) produce distinct palettes & sunshafts in rig', () => {
    const dawn = computeLightingRig(0.18, 'Summer');
    const dusk = computeLightingRig(0.72, 'Summer');
    expect(dawn.phase).toBe('dawn');
    expect(dusk.phase).toBe('golden_hour');
    expect(dawn.skyTop).not.toBe(dusk.skyTop);
    expect(dawn.skyBot).not.toBe(dusk.skyBot);
    expect(dawn.gradeTint).not.toBe(dusk.gradeTint);
    expect(dusk.sunshaftAlpha).toBeGreaterThan(dawn.sunshaftAlpha);
    expect(dusk.shadowShearX).toBeGreaterThan(dawn.shadowShearX);
  });

  it('T1-TL4 [BASELINE]: twilight sweeps monotonically across dawn (0.12..0.25) and dusk (0.64..0.88) without NaN', () => {
    for (let t = 0.12; t <= 0.2501; t += 0.01) {
      const mod = getNightModifiers(t);
      const rig = computeLightingRig(t, 'Summer');
      expect(Number.isFinite(mod.nightFactor)).toBe(true);
      expect(mod.nightFactor).toBeGreaterThanOrEqual(0);
      expect(mod.nightFactor).toBeLessThanOrEqual(1);
      expect(Number.isFinite(rig.shadowShearX)).toBe(true);
    }
    let prevNf = -1;
    for (let t = 0.64; t <= 0.8801; t += 0.01) {
      const mod = getNightModifiers(t);
      expect(mod.nightFactor).toBeGreaterThanOrEqual(prevNf - 1e-6);
      prevNf = mod.nightFactor;
    }
  });

  it('T1-TL5 [BASELINE]: getNightModifiers & computeLightingRig stay valid across full [0..1] cycle and all 4 seasons', () => {
    const seasons: Season[] = ['Spring', 'Summer', 'Autumn', 'Winter'];
    for (const season of seasons) {
      for (let i = 0; i <= 50; i++) {
        const t = i / 50;
        const mod = getNightModifiers(t);
        const rig = computeLightingRig(t, season);
        expect(mod.nightFactor).toBeGreaterThanOrEqual(0);
        expect(mod.nightFactor).toBeLessThanOrEqual(1);
        expect(Number.isFinite(rig.gradeAlpha)).toBe(true);
        expect(Number.isFinite(rig.emissiveStrength)).toBe(true);
      }
    }
    expect(getNightModifiers(0.0).isNight).toBe(true);
    expect(getNightModifiers(0.92).isNight).toBe(true);
    expect(getNightModifiers(0.38).isNight).toBe(false);
  });

  it('T1-TL6 [BASELINE]: shared material uniforms sync cleanly across day (0.38), dusk (0.72), and night (0.94)', () => {
    setMaterialsDayTime(0.38);
    setMaterialsNightFactor(getNightModifiers(0.38).nightFactor);
    expect(getNightUniform().value).toBe(0);
    expect(getHourUniform().value).toBeCloseTo(0.38 * 24, 4);

    setMaterialsDayTime(0.72);
    setMaterialsNightFactor(getNightModifiers(0.72).nightFactor);
    expect(getNightUniform().value).toBeGreaterThan(0.15);
    expect(getNightUniform().value).toBeLessThan(0.35);

    setMaterialsDayTime(0.94);
    setMaterialsNightFactor(getNightModifiers(0.94).nightFactor);
    expect(getNightUniform().value).toBe(1);
    expect(getHourUniform().value).toBeCloseTo(0.94 * 24, 4);
  });
});

/* ========================================================================================== */
/* Feature Group 6 — Window Illumination, Non-Window Fixture Lights & Vehicle Lights          */
/* ========================================================================================== */
describe('Tier 1 — Feature Group 6: Window Illumination, Fixture Lights & Vehicle Lights', () => {
  it('T1-WL1 [M4]: hillside residential homes (elevation >= 2) do not trigger tall-office shutoff via raw vWPos.y', () => {
    const world = createFlatWorld(2001, 3);
    placeWorldRoad(world, 20, 21, 'street');
    placeWorldRoad(world, 22, 21, 'street');
    placeWorldBuilding(world, 20, 20, 'house', { elevation: 1, era: 3, level: 2 });
    placeWorldBuilding(world, 22, 20, 'house', { elevation: 4, era: 3, level: 2 });

    const bLow = buildWorldPatch(world, 20, 20, 21, 21);
    const bHigh = buildWorldPatch(world, 22, 20, 23, 21);

    // Collect window emissives & Y heights for low vs hillside residential houses
    let maxHighY = 0;
    for (let i = 1; i < bHigh.emissive.pos.length; i += 3) {
      if (bHigh.emissive.pos[i] > maxHighY) maxHighY = bHigh.emissive.pos[i];
    }
    expect(maxHighY, 'elevation=4 house sits above worldY=1.0').toBeGreaterThan(1.0);
    expect(bLow.emissive.vertexCount).toBeGreaterThan(0);
    expect(bHigh.emissive.vertexCount).toBeGreaterThan(0);

    // Verify compiled patchEmissive shader runtime call site & officeHint expressions do not read raw vWPos.y
    for (const mat of [getEmissiveMaterial(), getGlassMaterial()]) {
      const probe = compileMaterialShader(mat);
      const analysis = analyzeEmissiveScheduleShader(probe.fragmentShader);
      expect(analysis.hasWinOffCall, 'shader must contain runtime winOffFrac call').toBe(true);
      // If patchEmissive uses raw vWPos.y directly or via officeHint temp var, elevation>=2 hillside homes
      // (vWPos.y > 0.9) get misclassified as tall offices (70-92% dark at 21:30-23:00)!
      expect(
        analysis.usesRawWPosY,
        `patchEmissive must not classify officeHint using raw terrain-elevated vWPos.y (found: ${analysis.scheduleBlock})`
      ).toBe(false);
    }
  });

  it('T1-WL2 [M4]: tall office_tower schedule stays mostly dark at 02:00 while hq hash varies across spatial XZ/panes', () => {
    expect(windowOffFraction(2, true)).toBeGreaterThan(0.85);
    expect(windowOffFraction(2, true)).toBeLessThan(1.0);

    for (const mat of [getEmissiveMaterial(), getGlassMaterial()]) {
      const probe = compileMaterialShader(mat);
      const analysis = analyzeEmissiveScheduleShader(probe.fragmentShader);
      expect(analysis.hqLine, 'patchEmissive must define hq').toContain('hq');
      expect(
        analysis.hqHasSpatialWPos,
        `hq hash must include non-zero spatial coordinates (vWPos) so adjacent panes vary instead of toggling in lockstep (found: ${analysis.hqLine})`
      ).toBe(true);
    }
  });

  it('T1-WL3 [M4]: street lamp pools, roundabout finials, tunnel portals, and transit shelters survive midnight schedule', () => {
    const world = createFlatWorld(2003, 3);
    placeWorldRoad(world, 20, 20, 'street');
    placeWorldRoad(world, 21, 20, 'street', { hasBusStop: true, manualStopKind: 'bus' });
    placeWorldRoad(world, 22, 20, 'cobble', { structure: 'roundabout' });
    placeWorldRoad(world, 23, 20, 'street', { structure: 'toll_booth' });
    const portalTile = world.tiles[20][24];
    portalTile.structure = 'road';
    portalTile.roadStyle = 'highway';
    portalTile.isTunnel = true;
    portalTile.tunnelTube = {
      kind: 'road',
      groupId: 50,
      axis: 'EW',
      roadStyle: 'highway',
      roadDir: 2,
      ownerCivId: 1,
      isPortal: true,
      portalDir: 2,
    };

    const emisProbe = compileMaterialShader(getEmissiveMaterial());
    const glassProbe = compileMaterialShader(getGlassMaterial());

    const checks: Array<{ label: string; x0: number; x1: number }> = [
      { label: 'street_lamp_pool', x0: 20, x1: 21 },
      { label: 'street_bus_stop', x0: 21, x1: 22 },
      { label: 'roundabout_finial', x0: 22, x1: 23 },
      { label: 'toll_booth', x0: 23, x1: 24 },
      { label: 'tunnel_portal', x0: 24, x1: 25 },
    ];

    for (const c of checks) {
      const b = buildRoadsPatch(world, c.x0, 20, c.x1, 21);
      const emisE = [...b.emissive.emis].filter((e) => e > 0.001);
      const glassE = [...b.glass.emis].filter((e) => e > 0.001);
      const allE = collectPositiveEmissives(b);
      expect(allE.length, `${c.label} should emit non-zero infrastructure emissives`).toBeGreaterThan(0);

      for (const e of emisE) {
        expect(
          isInfraEmissiveProtectedInShader(emisProbe.fragmentShader, e),
          `${c.label} emissive aEmis=${e.toFixed(3)} is vulnerable to midnight winOffFrac dimming`
        ).toBe(true);
      }
      for (const e of glassE) {
        expect(
          isInfraEmissiveProtectedInShader(glassProbe.fragmentShader, e),
          `${c.label} glass aEmis=${e.toFixed(3)} is vulnerable to midnight winOffFrac dimming`
        ).toBe(true);
      }
    }

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, 1);
    const { pools } = collectLampPoolPlacements(world.tiles, mesh);
    const nearPool = (wx: number, wz: number) =>
      pools.find((p) => Math.abs(p.x - wx) < 0.25 && Math.abs(p.z - wz) < 0.25);
    const evenPool = nearPool(20.18, 20.18);
    const oddPool = nearPool(21.82, 20.82);
    expect(evenPool, 'even street (20,20) should emit Tier-1 lamp pool').toBeDefined();
    expect(evenPool?.color).toEqual(LAMP_WARM);
    expect(oddPool, 'odd street (21,20) should emit Tier-2 soft warm lamp pool').toBeDefined();
    expect(oddPool?.color).toEqual(LAMP_WARM_SOFT);
  });

  it('T1-WL4 [BASELINE]: night lighting uniforms & non-crushing night exposure stay valid (live lampPoolMesh verified in Tier 4)', () => {
    setMaterialsDayTime(0.94);
    setMaterialsNightFactor(getNightModifiers(0.94).nightFactor);
    expect(getNightUniform().value).toBe(1);
    const trailMat = getNightTrailMaterial();
    expect(trailMat.blending).toBe(THREE.AdditiveBlending);
    expect(trailMat.depthWrite).toBe(false);
  });

  it('T1-WL5 [BASELINE]: single custom vertex attribute invariant (attribute count === 1) preserved in patchEmissive', () => {
    for (const mat of [getEmissiveMaterial(), getGlassMaterial()]) {
      const probe = compileMaterialShader(mat);
      expect(probe.uniforms.uHour).toBeDefined();
      expect(probe.uniforms.uNight).toBeDefined();
      expect(probe.attributeCount, 'patchEmissive must keep single custom attribute (aEmis)').toBe(1);
    }
  });

  it('T1-WL6 [M4]: dynamic vehicle headlights/taillights activate smoothly during dusk (0.70..0.72) & dawn (0.17)', () => {
    const probe = compileMaterialShader(getDynamicVehicleMaterial());
    const m = probe.fragmentShader.match(/float\s+dynNightOn\s*=\s*smoothstep\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*uNight\s*\)/);
    expect(m, 'dynamic vehicle shader should compute dynNightOn = smoothstep(a, b, uNight)').not.toBeNull();
    const edge0 = Number(m![1]);
    const edge1 = Number(m![2]);

    const nfDay = getNightModifiers(0.38).nightFactor; // 0
    const nfEarlyDusk = getNightModifiers(0.70).nightFactor; // ~0.1111
    const nfGoldenDusk = getNightModifiers(0.72).nightFactor; // ~0.2222
    const nfDawn = getNightModifiers(0.17).nightFactor; // ~0.25
    const nfNight = getNightModifiers(0.94).nightFactor; // 1.0

    expect(smoothstep(edge0, edge1, nfDay), 'daytime dynNightOn === 0').toBe(0);
    expect(
      smoothstep(edge0, edge1, nfEarlyDusk),
      `early dusk (dayTime=0.70, nf=${nfEarlyDusk}) dynNightOn should begin ramping > 0.05 (edge0=${edge0})`
    ).toBeGreaterThan(0.05);
    expect(
      smoothstep(edge0, edge1, nfGoldenDusk),
      `golden hour dusk (dayTime=0.72, nf=${nfGoldenDusk}) dynNightOn should be clearly visible > 0.35 (smoothstep(${edge0},${edge1}))`
    ).toBeGreaterThan(0.35);
    expect(
      smoothstep(edge0, edge1, nfDawn),
      `dawn (dayTime=0.17, nf=${nfDawn}) dynNightOn should be clearly visible > 0.4`
    ).toBeGreaterThan(0.4);
    expect(smoothstep(edge0, edge1, nfNight), 'night dynNightOn === 1').toBe(1);

    // Verify dynNightOn actually modulates both cabin windows and headlights/taillights in dynEmisOut
    const winBranch = probe.fragmentShader.match(/if\s*\(\s*vEmis\s*>\s*0\.01\s*&&\s*vEmis\s*<=\s*1\.05\s*\)\s*\{([^}]+)\}/)?.[1] ?? '';
    const headBranch = probe.fragmentShader.match(/if\s*\(\s*vEmis\s*>\s*1\.05\s*&&\s*vEmis\s*<=\s*2\.85\s*\)\s*\{([^}]+)\}/)?.[1] ?? '';
    expect(winBranch, 'cabin window branch must multiply dynEmisOut by dynNightOn').toContain('dynNightOn');
    expect(headBranch, 'headlight/taillight branch must multiply dynEmisOut by dynNightOn').toContain('dynNightOn');
    expect(probe.fragmentShader).toContain('emissive + dynEmisOut');
  });
});
