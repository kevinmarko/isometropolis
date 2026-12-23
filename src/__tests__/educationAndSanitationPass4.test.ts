import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
// @ts-ignore vite ?raw imports (no vite/client types in this tsconfig)
import indexHtml from '../../index.html?raw';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { utilityLayerTint } from '../render/utilityOverlay.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { CONTACT_SHADOW_SPEC } from '../render3d/dynamic/contactShadows.ts';
import { EMERGENCY_BARS } from '../render3d/dynamic/emergencyLights.ts';
import { getDynamicDepthMaterial, getDynamicVehicleMaterial } from '../render3d/dynamic/materials.ts';
import { createArchetypeGeometries } from '../render3d/dynamic/models.ts';
import { ARCHETYPE_IDS } from '../render3d/dynamic/types.ts';
import { VEHICLE_LIGHTS } from '../render3d/dynamic/vehicleLights.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { getWaterMaterial, setWaterCameraDir } from '../render3d/water3d.ts';
import { stepCivilizationsTick } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS, TOOL_DEFS, getStructureServiceRadius } from '../sim/constants.ts';
import {
  EDUCATION_LADDER_LABELS,
  educationInspectorText,
  evaluateCivEducation,
} from '../sim/education.ts';
import { WorldState } from '../sim/engine.ts';
import { getServiceCoverage, serviceCapacityOf } from '../sim/serviceCapacity.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { heavyWasteSiteCount } from '../sim/utilities/waste.ts';
import { evaluateCivWorkforceAndDemographics } from '../sim/workforce.ts';
import { utilityInspectorInfo } from '../ui/utilityReport.ts';
import type { EraId, Season, Tile } from '../types.ts';

function flatOwnedWorld(era: EraId = 3): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  w.units = [];
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = era;
  civ.gold = 50000;
  civ.isAlive = true;
  for (let y = 0; y < w.tiles.length; y++) {
    for (let x = 0; x < w.tiles[y].length; x++) {
      const t = w.tiles[y][x];
      t.structure = 'none';
      t.ownerCivId = null;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  for (let y = 16; y < 56; y++) {
    for (let x = 16; x < 56; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.waterPipe = true;
      t.powered = true;
      t.missingUtility = 'none';
    }
  }
  const th = w.tiles[18][18];
  th.structure = 'town_hall';
  th.hp = th.maxHp = 400;
  th.buildProgress = 100;
  return w;
}

function ownedTilesOf(w: WorldState, civId: number): Tile[] {
  const out: Tile[] = [];
  for (let y = 0; y < w.tiles.length; y++) {
    for (let x = 0; x < w.tiles[y].length; x++) {
      const t = w.tiles[y][x];
      if (t.ownerCivId === civId) out.push(t);
    }
  }
  return out;
}

function makeBatches(): ChunkBatches {
  return {
    solid: new GeoBatch(),
    emissive: new GeoBatch(),
    glass: new GeoBatch(),
    metal: new GeoBatch(),
    ground: new GeoBatch(),
    water: new GeoBatch(),
  };
}

function makeChunkCtx(
  world: WorldState,
  mesh: TerrainMeshCache,
  cx: number,
  cy: number,
  season: Season = 'Summer'
): ChunkBuildContext {
  return {
    state: world,
    tiles: world.tiles,
    mesh,
    x0: cx * CHUNK,
    y0: cy * CHUNK,
    x1: (cx + 1) * CHUNK,
    y1: (cy + 1) * CHUNK,
    season,
    batches: makeBatches(),
  };
}

function compileStandardMaterial(mat: THREE.Material) {
  const shader = {
    uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return shader;
}

describe('High School & K-16 Education System', () => {
  it('wires high_school defs, toolbar button, placement, and save round-trip via PACKED_STRUCTURES', () => {
    expect(STRUCTURE_DEFS.high_school).toBeDefined();
    expect(STRUCTURE_DEFS.high_school.label).toBe('High School');
    expect(TOOL_DEFS.civ_high_school).toBeDefined();
    expect(TOOL_DEFS.civ_high_school.id).toBe('civ_high_school');
    expect(indexHtml).toContain('data-tool="civ_high_school"');

    const w = flatOwnedWorld(3);
    const out = w.applyToolToTiles('civ_high_school', [{ x: 24, y: 24 }]);
    expect(out.appliedCount).toBe(1);
    expect(w.tiles[24][24].structure).toBe('high_school');

    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[24][24].structure).toBe('high_school');
  });

  it('provides scaled education capacity, radius, coverage boost, and dark-when-unpowered 3D campus', () => {
    const w = flatOwnedWorld(3);
    const civ = w.getChosenCiv();

    for (let x = 20; x <= 28; x++) {
      const road = w.tiles[23][x];
      road.structure = 'road';
      road.roadStyle = 'street';
    }
    for (let x = 21; x <= 25; x++) {
      const house = w.tiles[22][x];
      house.structure = 'house';
      house.hp = house.maxHp = 100;
      house.buildProgress = 100;
    }

    evaluateCitySystems(w);
    const covBefore = getServiceCoverage(w, civ.id, 'education');

    const hs = w.tiles[24][24];
    hs.structure = 'high_school';
    hs.hp = hs.maxHp = STRUCTURE_DEFS.high_school.maxHp;
    hs.buildProgress = 100;
    hs.level = 1;
    hs.powered = true;
    hs.missingUtility = 'none';

    expect(serviceCapacityOf(hs, 1)).toBe(1800);
    expect(serviceCapacityOf(hs, 1.4)).toBeGreaterThan(2400);
    hs.level = 2;
    expect(serviceCapacityOf(hs, 1)).toBeGreaterThan(1800);
    hs.level = 1;

    expect(getStructureServiceRadius('high_school', civ)).toBeGreaterThanOrEqual(14);

    evaluateCitySystems(w);
    const covAfter = getServiceCoverage(w, civ.id, 'education');
    expect(covAfter).toBeGreaterThan(covBefore);

    // 1x1 powered vs unpowered 3D emission (restore utility flags after evaluateCitySystems without power plant)
    hs.powered = true;
    hs.missingUtility = 'none';
    hs.roadConnected = true;
    w.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const cx = Math.floor(24 / CHUNK);
    const cy = Math.floor(24 / CHUNK);
    const ctxPow = makeChunkCtx(w, mesh, cx, cy);
    buildBuildingsChunk(ctxPow);
    const powVerts = ctxPow.batches.solid.vertexCount + ctxPow.batches.glass.vertexCount;
    const powMaxEmis = Math.max(0, ...ctxPow.batches.emissive.emis, ...ctxPow.batches.glass.emis, ...ctxPow.batches.solid.emis);
    expect(powVerts).toBeGreaterThan(100);
    expect(powMaxEmis).toBeGreaterThan(0);

    hs.powered = false;
    w.markAllRenderDirty();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const ctxUnpow = makeChunkCtx(w, mesh, cx, cy);
    buildBuildingsChunk(ctxUnpow);
    const unpowMaxEmis = Math.max(0, ...ctxUnpow.batches.emissive.emis, ...ctxUnpow.batches.glass.emis, ...ctxUnpow.batches.solid.emis);
    expect(unpowMaxEmis).toBe(0);

    // 2x2 multi-tile High School campus builds cleanly without non-finite coordinates
    const o2 = w.applyToolToTiles(
      'civ_high_school',
      [
        { x: 34, y: 34 },
        { x: 35, y: 34 },
        { x: 34, y: 35 },
        { x: 35, y: 35 },
      ],
      { isDrag: true }
    );
    expect(o2.appliedCount).toBeGreaterThan(0);
    for (const [bx, by] of [
      [34, 34],
      [35, 34],
      [34, 35],
      [35, 35],
    ]) {
      w.tiles[by][bx].buildProgress = 100;
      w.tiles[by][bx].powered = true;
    }
    w.markAllRenderDirty();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const c2x2 = makeChunkCtx(w, mesh, Math.floor(34 / CHUNK), Math.floor(34 / CHUNK));
    buildBuildingsChunk(c2x2);
    for (const v of c2x2.batches.solid.pos) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('progresses through K-16 ladder tiers, reduces crime, boosts skilled workforce, and spawns school_bus units', () => {
    const w = flatOwnedWorld(3);
    const civ = w.getChosenCiv();
    civ.population = 420;
    civ.residents = 420;

    for (let y = 18; y <= 24; y++) {
      const link = w.tiles[y][19];
      link.structure = 'road';
      link.roadStyle = 'street';
    }
    for (let x = 19; x <= 32; x++) {
      const road = w.tiles[24][x];
      road.structure = 'road';
      road.roadStyle = 'street';
    }
    const pwr = w.tiles[25][19];
    pwr.structure = 'power_plant';
    pwr.buildProgress = 100;
    for (let x = 20; x <= 30; x++) {
      const h = w.tiles[23][x];
      h.structure = 'house';
      h.buildProgress = 100;
    }

    const owned0 = ownedTilesOf(w, civ.id);
    const r0 = evaluateCivEducation(w, civ, owned0, 0);
    expect(r0.ladderTier).toBe(0);
    expect(r0.ladderLabel).toBe(EDUCATION_LADDER_LABELS[0]);
    expect(r0.crimeReductionPct).toBe(0);

    // Tier 1: Elementary School
    const elem = w.tiles[25][22];
    elem.structure = 'school';
    elem.buildProgress = 100;
    evaluateCitySystems(w);
    const r1 = evaluateCivEducation(w, civ, ownedTilesOf(w, civ.id), 0);
    expect(r1.ladderTier).toBe(1);
    expect(r1.elementaryCount).toBe(1);

    // Tier 2: Elementary + High School (K-12 pipeline)
    const hs = w.tiles[25][26];
    hs.structure = 'high_school';
    hs.buildProgress = 100;
    evaluateCitySystems(w);
    const r2 = evaluateCivEducation(w, civ, ownedTilesOf(w, civ.id), 1);
    expect(r2.ladderTier).toBe(2);
    expect(r2.highSchoolCount).toBe(1);
    expect(r2.highSchoolSeats).toBeGreaterThanOrEqual(1800);
    expect(r2.graduationRatePct).toBeGreaterThan(r1.graduationRatePct);
    expect(r2.crimeReductionPct).toBeGreaterThan(r1.crimeReductionPct);
    const hsInsp = educationInspectorText(hs, civ, (x, y) => w.tiles[y]?.[x]);
    expect(hsInsp).toContain('K-12');
    expect(hsInsp).toContain('seats');

    // Utility-scaled seats & missing-Elementary diagnostic label
    hs.missingUtility = 'power';
    const rPowerCut = evaluateCivEducation(w, civ, ownedTilesOf(w, civ.id), 1);
    expect(rPowerCut.highSchoolSeats).toBeLessThan(r2.highSchoolSeats);
    hs.missingUtility = 'road';
    const rNoRoad = evaluateCivEducation(w, civ, ownedTilesOf(w, civ.id), 1);
    expect(rNoRoad.highSchoolSeats).toBe(0);
    hs.missingUtility = 'none';

    elem.structure = 'none';
    const rNoElem = evaluateCivEducation(w, civ, ownedTilesOf(w, civ.id), 1);
    expect(rNoElem.ladderTier).toBe(1);
    expect(rNoElem.ladderLabel).toBe('Secondary Only (Add Elementary)');
    elem.structure = 'school';

    // Tier 3: + University -> Full K-16 Ladder
    const uni = w.tiles[25][30];
    uni.structure = 'university';
    uni.buildProgress = 100;
    evaluateCitySystems(w);
    const r3 = evaluateCivEducation(w, civ, ownedTilesOf(w, civ.id), 2);
    expect(r3.ladderTier).toBe(3);
    expect(r3.ladderLabel).toBe(EDUCATION_LADDER_LABELS[3]);
    expect(r3.literacyIndex).toBeGreaterThanOrEqual(r2.literacyIndex);

    // Workforce artisan & scholar capacity boost from highSchools
    const baseWf = evaluateCivWorkforceAndDemographics(
      w,
      civ,
      {
        schools: 1,
        highSchools: 0,
        workshops: 1,
        academies: 0,
        universities: 0,
        domes: 0,
        spaceports: 0,
        officeCount: 0,
        mageTowers: 0,
        avgLandValue: 55,
        avgPollution: 5,
        avgCrime: 10,
        transitPct: 25,
        effHealth: 85,
      },
      ownedTilesOf(w, civ.id)
    );
    const hsWf = evaluateCivWorkforceAndDemographics(
      w,
      civ,
      {
        schools: 1,
        highSchools: 1,
        workshops: 1,
        academies: 0,
        universities: 0,
        domes: 0,
        spaceports: 0,
        officeCount: 0,
        mageTowers: 0,
        avgLandValue: 55,
        avgPollution: 5,
        avgCrime: 10,
        transitPct: 25,
        effHealth: 85,
      },
      ownedTilesOf(w, civ.id)
    );
    expect(hsWf.workforceTiers.highSchoolsCount).toBe(1);
    expect(hsWf.workforceTiers.artisanCapacity).toBeGreaterThan(baseWf.workforceTiers.artisanCapacity);
    expect(hsWf.workforceTiers.scholarCapacity).toBeGreaterThan(baseWf.workforceTiers.scholarCapacity);
    expect(hsWf.educationLevel).toBeGreaterThan(baseWf.educationLevel);

    // Fleet spawning & load-balanced distribution + realtime movement for school_bus during daytime school hours
    w.dayTime = 0.38;
    for (let i = 0; i < 6; i++) stepCivilizationsTick(w);
    const buses = w.units.filter((u) => u.civId === civ.id && u.role === 'school_bus');
    expect(buses.length).toBeGreaterThanOrEqual(2);
    expect(buses.some((b) => b.homeX === elem.x && b.homeY === elem.y)).toBe(true);
    expect(buses.some((b) => b.homeX === hs.x && b.homeY === hs.y)).toBe(true);
    const bx0 = buses[0].x;
    const by0 = buses[0].y;
    for (let i = 0; i < 16; i++) stepUnitsRealtime(w, 0.25);
    const moved = Math.hypot(buses[0].x - bx0, buses[0].y - by0);
    expect(moved).toBeGreaterThan(0.01);
  });
});

describe('Sanitation & Dump Trucks overhaul', () => {
  it('registers 89 archetypes, grounded truck geometries, lights, beacons, and contact shadows', () => {
    expect(ARCHETYPE_IDS).toHaveLength(89);
    expect(ARCHETYPE_IDS).toContain('dump_truck');
    expect(ARCHETYPE_IDS).toContain('dump_truck_loaded');
    expect(ARCHETYPE_IDS).toContain('school_bus');

    const geos = createArchetypeGeometries();
    for (const id of ['sanitation_truck', 'dump_truck', 'dump_truck_loaded', 'school_bus'] as const) {
      const g = geos[id];
      expect(g, `geometry ${id}`).toBeDefined();
      const pos = g.getAttribute('position');
      expect(pos.count).toBeGreaterThan(40);
      g.computeBoundingBox();
      expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(-0.02);
      expect(g.boundingBox!.min.y).toBeLessThan(0.05);
      expect(EMERGENCY_BARS[id]).toBeDefined();
      expect(VEHICLE_LIGHTS[id]).toBeDefined();
      expect(CONTACT_SHADOW_SPEC[id]).toBeDefined();
    }
  });

  it('counts heavyWasteSiteCount, spawns & operates dump_truck landfill mining, Trash overlay tint, and inspector rows', () => {
    const w = flatOwnedWorld(3);
    const civ = w.getChosenCiv();
    civ.population = 360;
    civ.residents = 360;

    for (let x = 18; x <= 34; x++) {
      const r = w.tiles[25][x];
      r.structure = 'road';
      r.roadStyle = 'street';
    }
    for (let x = 19; x <= 26; x++) {
      const h = w.tiles[24][x];
      h.structure = 'house';
      h.buildProgress = 100;
    }

    const lf = w.tiles[26][20];
    lf.structure = 'landfill';
    lf.buildProgress = 100;
    lf.landfillFill = 60;

    const inc = w.tiles[26][24];
    inc.structure = 'incinerator';
    inc.buildProgress = 100;

    const rec = w.tiles[26][28];
    rec.structure = 'recycling_center';
    rec.buildProgress = 100;

    const comp = w.tiles[26][30];
    comp.structure = 'compost_yard';
    comp.buildProgress = 100;

    const pg = w.tiles[26][32];
    pg.structure = 'plasma_gasifier';
    pg.buildProgress = 100;

    evaluateCitySystems(w);
    expect(heavyWasteSiteCount(civ)).toBe(3);

    // UI Trash overlay & Inspector telemetry
    const recTint = utilityLayerTint(rec, 'trash');
    expect(recTint).not.toBeNull();
    expect(recTint!.hex).toBe('#22d3ee');

    const tileAt = (x: number, y: number) => w.tiles[y]?.[x];
    const recInfo = utilityInspectorInfo(rec, tileAt);
    expect(recInfo?.label).toBe('Recycling');
    expect(recInfo?.value).toContain('-30% local trash');
    expect(utilityInspectorInfo(comp, tileAt)?.label).toBe('Compost');
    expect(utilityInspectorInfo(comp, tileAt)?.value).toContain('+Fertility');
    expect(utilityInspectorInfo(inc, tileAt)?.label).toBe('Waste-to-Energy');
    expect(utilityInspectorInfo(inc, tileAt)?.value).toContain('mines landfills');
    expect(utilityInspectorInfo(pg, tileAt)?.label).toBe('Plasma WTE');
    expect(utilityInspectorInfo(pg, tileAt)?.value).toContain('mines landfills');

    // Spawn expanded & load-balanced sanitation & dump truck fleets
    for (let i = 0; i < 8; i++) stepCivilizationsTick(w);
    const sanTrucks = w.units.filter((u) => u.civId === civ.id && u.role === 'sanitation_truck');
    const dumpTrucks = w.units.filter((u) => u.civId === civ.id && u.role === 'dump_truck');
    expect(sanTrucks.length).toBeGreaterThan(0);
    expect(dumpTrucks.length).toBeGreaterThanOrEqual(3);
    expect(dumpTrucks.some((d) => d.homeX === lf.x && d.homeY === lf.y)).toBe(true);
    expect(dumpTrucks.some((d) => d.homeX === inc.x && d.homeY === inc.y)).toBe(true);

    // Physical dump_truck landfill scooping strictly via stepUnitsRealtime (without running settleWaste)
    lf.landfillFill = 60;
    for (let i = 0; i < 80; i++) stepUnitsRealtime(w, 0.25);
    expect(lf.landfillFill ?? 60).toBeLessThan(60);

    // 2x2 Landfill chunk geometry (with leachate basin + weighbridge gate arm) produces finite verts
    for (const [lx, ly] of [
      [34, 34],
      [35, 34],
      [34, 35],
      [35, 35],
    ]) {
      const t = w.tiles[ly][lx];
      t.structure = 'landfill';
      t.buildProgress = 100;
      t.multiTileOrigin = { x: 34, y: 34 };
      t.multiTileSize = { w: 2, h: 2 };
      t.landfillFill = 65;
    }
    w.markAllRenderDirty();
    const lfMesh = new TerrainMeshCache();
    lfMesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const lfCtx = makeChunkCtx(w, lfMesh, Math.floor(34 / CHUNK), Math.floor(34 / CHUNK));
    buildBuildingsChunk(lfCtx);
    expect(lfCtx.batches.solid.vertexCount).toBeGreaterThan(40);
    for (const v of lfCtx.batches.solid.pos) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });
});

describe('Graphics Pass IV shaders (vehicle weather/clearcoat + water sun-path & whitecaps)', () => {
  it('injects vehicle shader patches in valid Three.js include order after #include <normal_fragment_maps>', () => {
    const dynMat = getDynamicVehicleMaterial();
    expect(dynMat.customProgramCacheKey()).toBe('iso-dyn-veh-v3');
    const compiled = compileStandardMaterial(dynMat);

    expect(compiled.uniforms.uCloud).toBeDefined();
    expect(compiled.uniforms.uWet).toBeDefined();
    expect(compiled.uniforms.uLightning).toBeDefined();
    expect(compiled.uniforms.uWxSky).toBeDefined();
    expect(compiled.uniforms.uSideShade).toBeDefined();

    const frag = compiled.fragmentShader;
    const idxNormBegin = frag.indexOf('#include <normal_fragment_begin>');
    const idxNormMaps = frag.indexOf('#include <normal_fragment_maps>');
    const idxDynVeh = frag.indexOf('float dynIsVeh');
    const idxDynSpec = frag.indexOf('float dynSpec = pow');
    expect(idxNormBegin).toBeGreaterThan(-1);
    expect(idxNormMaps).toBeGreaterThan(idxNormBegin);
    expect(idxDynVeh).toBeGreaterThan(idxNormMaps);
    expect(idxDynSpec).toBeGreaterThan(idxDynVeh);
    expect(frag).toContain('float dynLum');
    expect(frag).toContain('dynSpec * dynDay');

    // Depth shadow material must NOT emit vDynTint / vDynWPos varyings
    const depthMat = getDynamicDepthMaterial();
    expect(depthMat.customProgramCacheKey()).toBe('iso-dyn-depth-v1');
    const depthShader = {
      uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.depth.uniforms),
      vertexShader: THREE.ShaderLib.depth.vertexShader,
      fragmentShader: THREE.ShaderLib.depth.fragmentShader,
    };
    depthMat.onBeforeCompile(depthShader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(depthShader.vertexShader).not.toContain('vDynTint');
    expect(depthShader.vertexShader).not.toContain('vDynWPos');
  });

  it('injects view-centered sunPathGlow and stormWhitecaps into water3d while keeping iso-water-v9', () => {
    setWaterCameraDir(0.5, 0.5, 72.5, 96.25);
    const waterMat = getWaterMaterial();
    expect(waterMat.customProgramCacheKey()).toBe('iso-water-v9');
    const compiled = compileStandardMaterial(waterMat);

    expect(compiled.uniforms.uWaterSun).toBeDefined();
    expect(compiled.uniforms.uCamTarget).toBeDefined();
    expect(compiled.uniforms.uCamTarget.value.x).toBeCloseTo(72.5, 4);
    expect(compiled.uniforms.uCamTarget.value.y).toBeCloseTo(96.25, 4);
    expect(compiled.fragmentShader).toContain('stormWhitecaps');
    expect(compiled.fragmentShader).toContain('sunPathGlow');
    expect(compiled.fragmentShader).toContain('vWPos.xz - uCamTarget');
  });
});
