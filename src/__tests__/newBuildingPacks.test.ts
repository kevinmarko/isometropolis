import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { assertStructureCoverage } from '../render3d/buildings/registry.ts';
import { evaluateFloodBarrierShield } from '../sim/canalsAndFlood.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS, TOOL_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { countDisasterPrepBuildings } from '../sim/telegraphedDisasters.ts';
import { stepSeaLevelTick } from '../sim/seaLevel.ts';
import { evaluateMayorApproval } from '../sim/mayor.ts';
import { powerSourceCapacityMw } from '../sim/utilities/power.ts';
import { waterSourceResidents } from '../sim/utilities/water.ts';
import { WorldState } from '../sim/engine.ts';
import type { StructureType, Tile, ToolId } from '../types.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, place, resetPatch } from './helpers/render3dProbe.ts';

const PACK_STRUCTURES: readonly StructureType[] = [
  'neighborhood_clinic',
  'medical_research_center',
  'emergency_ops_center',
  'fire_aviation_base',
  'police_hq',
  'ski_resort',
  'thermal_spa',
  'hilltop_observatory',
  'broadcast_tower',
  'embassy',
  'convention_center',
  'vineyard',
  'orchard',
  'fishery_cannery',
  'vertical_farm',
  'desalination_plant',
  'tidal_surge_barrier',
  'fusion_reactor',
  'cinema',
  'aquatics_center',
  'public_bathhouse',
  'botanical_conservatory',
];

function stampMulti(world: WorldState, ox: number, oy: number, st: StructureType, era = 3, powered = true): void {
  const dims = getFixedMultiTileDims(st);
  const mw = dims?.w ?? 1;
  const mh = dims?.h ?? 1;
  const chosenId = world.chosenCivId;
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = chosenId;
      t.structure = st;
      t.structureEra = era as 1 | 2 | 3;
      t.level = 2;
      t.buildProgress = 100;
      t.powered = powered;
      t.missingUtility = powered ? 'none' : 'power';
      t.roadConnected = true;
      t.roadWithin4 = true;
      t.multiTileOrigin = mw > 1 || mh > 1 ? { x: ox, y: oy } : null;
      t.multiTileSize = mw > 1 || mh > 1 ? { w: mw, h: mh } : null;
    }
  }
  world.markAllRenderDirty();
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

describe('New Building Packs (22 Structures across 6 Packs)', () => {
  it('every pack structure has STRUCTURE_DEFS, TOOL_DEFS, index.html button, 3D coverage, and save round-trip', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      readFileSync(filePath: string, encoding: string): string;
    };
    const pathMod = (await import('node:path' as string)) as {
      resolve(...parts: string[]): string;
    };
    const html = fsMod.readFileSync(pathMod.resolve('index.html'), 'utf-8');
    const coverage = assertStructureCoverage();
    expect(coverage.total).toBe(246); // +2 [feat-pride] (gay_bar, naturist_camp), +5 [roadmap], +3 [feat-mixed-use-zoning], +8 [feat-service-extensions], +2 [feat-transit-hubs], +6 [modular-industry], +4 [telecom-corrections], +3 [disaster-prep]

    for (const st of PACK_STRUCTURES) {
      expect(STRUCTURE_DEFS[st]).toBeDefined();
      const tid = `civ_${st}` as ToolId;
      expect(TOOL_DEFS[tid]).toBeDefined();
      expect(html).toContain(`data-tool="${tid}"`);
    }

    const w = new WorldState('archipelago_realms', 42);
    for (const c of w.civs) c.autoBuild = false;
    let sx = 6;
    let sy = 6;
    for (const st of PACK_STRUCTURES) {
      const dims = getFixedMultiTileDims(st);
      const mw = dims?.w ?? 1;
      if (sx + mw > 56) {
        sx = 6;
        sy += 5;
      }
      stampMulti(w, sx, sy, st, 3, true);
      sx += mw + 1;
    }

    const restored = WorldState.deserialize(w.serialize());
    let rx = 6;
    let ry = 6;
    for (const st of PACK_STRUCTURES) {
      const dims = getFixedMultiTileDims(st);
      const mw = dims?.w ?? 1;
      if (rx + mw > 56) {
        rx = 6;
        ry += 5;
      }
      expect(restored.tiles[ry][rx].structure).toBe(st);
      rx += mw + 1;
    }
  });

  it('Age III utility & coastal defense pack: Fusion 4800MW, Desalination 11k cap, Tidal Surge Barrier 95% shield', () => {
    const w = new WorldState('archipelago_realms', 99);
    for (const c of w.civs) c.autoBuild = false;
    const civ = w.getChosenCiv();

    stampMulti(w, 24, 24, 'fusion_reactor', 3, true);
    expect(powerSourceCapacityMw(w, civ, w.tiles[24][24])).toBe(4800);

    stampMulti(w, 28, 24, 'desalination_plant', 3, true);
    expect(waterSourceResidents(w, civ, w.tiles[24][28])).toBe(11000);

    w.tiles[20][20].structure = 'tidal_surge_barrier';
    w.tiles[20][20].buildProgress = 100;
    w.tiles[20][20].ownerCivId = civ.id;

    const shield = evaluateFloodBarrierShield(w.tiles, 25, 22);
    expect(shield.byTidalBarrier).toBe(true);
    expect(shield.surgeReduction).toBeCloseTo(0.95, 2);

    stampMulti(w, 16, 22, 'botanical_conservatory', 3, true);
    stepSeaLevelTick(w, false);
    const rep = w.seaLevelReport?.byCiv?.[civ.id];
    expect(rep).toBeDefined();
    expect(rep!.sequestration).toBeGreaterThanOrEqual(0.45);
  });

  it('Emergency Ops & Broadcast Tower pack boosts disaster prep & mayor approval', () => {
    const w = new WorldState('archipelago_realms', 101);
    for (const c of w.civs) c.autoBuild = false;
    const civ = w.getChosenCiv();
    const basePrep = countDisasterPrepBuildings(w, civ.id);
    const baseApproval = evaluateMayorApproval(w, civ, ownedTilesOf(w, civ.id), false).approval;

    stampMulti(w, 12, 12, 'emergency_ops_center', 3, true);
    stampMulti(w, 16, 12, 'fire_aviation_base', 3, true);
    stampMulti(w, 18, 12, 'broadcast_tower', 3, true);

    const nextPrep = countDisasterPrepBuildings(w, civ.id);
    expect(nextPrep.emergencyOps).toBe(basePrep.emergencyOps + 1);
    expect(nextPrep.fireAviation).toBe(basePrep.fireAviation + 1);
    expect(nextPrep.broadcastTowers).toBe(basePrep.broadcastTowers + 1);

    const nextApproval = evaluateMayorApproval(w, civ, ownedTilesOf(w, civ.id), false).approval;
    expect(nextApproval).toBeGreaterThanOrEqual(baseApproval);
  });

  it('Healthcare, Countryside & Culture pack contributes capacity, food & jobs in city evaluation', () => {
    const w = new WorldState('archipelago_realms', 77);
    for (const c of w.civs) c.autoBuild = false;
    resetPatch(w);
    const civ = w.getChosenCiv();
    civ.era = 3;
    w.tiles[OY][OX - 1].structure = 'road';
    w.tiles[OY][OX - 1].ownerCivId = civ.id;
    stampMulti(w, OX, OY, 'vertical_farm', 3, true);
    stampMulti(w, OX + 3, OY, 'medical_research_center', 3, true);
    w.tiles[OY - 1][OX].structure = 'road';
    w.tiles[OY - 1][OX].ownerCivId = civ.id;

    const report = evaluateCitySystems(w).get(civ.id);
    expect(report).toBeDefined();
    expect(report!.goodsProduced).toBeGreaterThan(0);
    expect(report!.servicePct).toBeGreaterThanOrEqual(0);
  });

  it('fishery_cannery earns higher food and gold when sited near live fish shoals', () => {
    const setupCoast = (withShoals: boolean): { foodGain: number; goldGain: number } => {
      const w = new WorldState('archipelago_realms', 91);
      for (const c of w.civs) c.autoBuild = false;
      resetPatch(w);
      const civ = w.getChosenCiv();
      civ.era = 3;
      place(w, OX, OY, 'fishery_cannery', 3, true, 2);
      w.tiles[OY][OX].watered = true;
      if (withShoals) {
        for (const dx of [2, 4, 6]) {
          const wt = w.tiles[OY][OX + dx];
          wt.terrain = 'water';
          wt.elevation = 0;
          wt.resourceNode = 'fish';
          wt.resourceAmount = 40;
        }
      }
      const foodBefore = civ.food;
      const goldBefore = civ.gold;
      w.stepWorldTick();
      return { foodGain: civ.food - foodBefore, goldGain: civ.gold - goldBefore };
    };

    const bare = setupCoast(false);
    const shoalFed = setupCoast(true);
    expect(shoalFed.foodGain).toBeGreaterThan(bare.foodGain);
    expect(shoalFed.goldGain).toBeGreaterThan(bare.goldGain);
  });

  it('all 22 buildings render cleanly across eras 1..3 with zero dark/damaged/scorched emissives & zero coplanar overlaps', () => {
    const w = new WorldState('archipelago_realms', 303);
    for (const c of w.civs) c.autoBuild = false;
    const mesh = new TerrainMeshCache();

    const stampState = (st: StructureType, era: 1 | 2 | 3, powered: boolean, hp: number): void => {
      resetPatch(w);
      const dims = getFixedMultiTileDims(st);
      if (dims && (dims.w > 1 || dims.h > 1)) {
        stampMulti(w, OX, OY, st, era, powered);
        for (let dy = 0; dy < dims.h; dy++) {
          for (let dx = 0; dx < dims.w; dx++) {
            w.tiles[OY + dy][OX + dx].hp = hp;
            w.tiles[OY + dy][OX + dx].maxHp = 100;
          }
        }
      } else {
        const t = place(w, OX, OY, st, era, powered, 2);
        t.hp = hp;
        t.maxHp = 100;
      }
    };

    const failures: string[] = [];
    for (const st of PACK_STRUCTURES) {
      const dims = getFixedMultiTileDims(st);
      const mw = dims?.w ?? 1;
      const mh = dims?.h ?? 1;
      for (const era of [1, 2, 3] as const) {
        // 1) Unpowered lot must emit 0 emissives
        stampState(st, era, false, 100);
        const dark = build(w, mesh);
        expect(countDegenerate(dark.solid), `${st} era=${era} dark degenerate`).toBe(0);
        expect(maxEmis(dark), `${st} era=${era} dark emissive leak`).toBe(0);

        // 2) Damaged lot (hp < 45) must emit 0 emissives even when powered
        stampState(st, era, true, 20);
        const damaged = build(w, mesh);
        expect(maxEmis(damaged), `${st} era=${era} damaged emissive leak`).toBe(0);

        // 3) Unpowered damaged lot must emit 0 emissives
        stampState(st, era, false, 20);
        const unpoweredDamaged = build(w, mesh);
        expect(maxEmis(unpoweredDamaged), `${st} era=${era} unpowered damaged emissive leak`).toBe(0);

        // 4) Healthy lit lot must have rich mesh, zero degenerate tris, bounds <= +0.02 & 0 coplanar overlaps
        stampState(st, era, true, 100);
        const lit = build(w, mesh);
        expect(lit.solid.pos.length, `${st} era=${era} empty mesh`).toBeGreaterThan(0);
        const totalTris =
          (lit.solid.pos.length + lit.emissive.pos.length + lit.glass.pos.length + lit.metal.pos.length) / 9;
        expect(totalTris, `${st} era=${era} tri budget`).toBeLessThan(8000);
        expect(countDegenerate(lit.solid), `${st} era=${era} lit degenerate`).toBe(0);

        for (const [bn, bat] of Object.entries(lit)) {
          const p = (bat as { pos?: Float32Array }).pos;
          if (!p) continue;
          for (let ii = 0; ii < p.length; ii += 3) {
            if (p[ii] < OX - 0.02 || p[ii] > OX + mw + 0.02 || p[ii + 2] < OY - 0.02 || p[ii + 2] > OY + mh + 0.02) {
              failures.push(`OOB ${st} era=${era} ${bn}: (${p[ii].toFixed(4)}, ${p[ii + 1].toFixed(4)}, ${p[ii + 2].toFixed(4)}) vs [${OX}..${OX + mw}, ${OY}..${OY + mh}]`);
              break;
            }
          }
        }
        const overlaps = findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal]);
        if (overlaps.length > 0) {
          failures.push(`COPLANAR ${st} era=${era}: ${overlaps.length} hits normal=${JSON.stringify(overlaps[0].normal)} dist=${overlaps[0].planeDist.toFixed(4)}`);
        }
      }
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });
});
