/**
 * War Memorial (Task 1.5 of docs/superpowers/plans/2026-12-20-war-economy-terrain-combat-battle-fx.md): definition,
 * toolbar placement, save/load, the sim helpers the weariness and happiness code read, and the 3D model rules.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { BUILDING_BUILDERS, STRUCTURE_COVERAGE } from '../render3d/buildings/registry.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { STRUCTURE_DEFS, TOOL_DEFS, getStructureServiceRadius } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { getToolMinEra } from '../sim/smartTools.ts';
import { WAR_MEMORIAL_COST_GOLD, WAR_MEMORIAL_HAPPINESS, WAR_MEMORIAL_RADIUS } from '../sim/war/warEconomyConfig.ts';
import {
  civHasWarMemorial,
  invalidateWarMemorialCache,
  warMemorialMoodBonus,
  warMemorialsOf,
} from '../sim/war/warMemorial.ts';
import type { StructureType, Tile } from '../types.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, resetPatch, resetTile } from './helpers/render3dProbe.ts';

/** A flat, owned 40x40 arena at (30..69, 30..69) with AI auto-building off. */
function arena(): WorldState {
  const w = new WorldState('living_pantheon', 5);
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  for (let y = 30; y < 70; y++) {
    for (let x = 30; x < 70; x++) {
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
    }
  }
  return w;
}

function setBuilt(w: WorldState, x: number, y: number, st: StructureType, civId = w.getChosenCiv().id): Tile {
  const t = w.tiles[y][x];
  t.structure = st;
  t.buildProgress = 100;
  t.ownerCivId = civId;
  t.level = 1;
  return t;
}

/** Remove every home the civ owns so the bonus tests count only the homes they place. */
function clearHomes(w: WorldState, civId: number): void {
  for (const row of w.tiles) {
    for (const t of row) {
      if (t.ownerCivId === civId && (STRUCTURE_DEFS[t.structure]?.housing ?? 0) > 0) t.structure = 'none';
      if (t.structure === 'war_memorial') t.structure = 'none';
    }
  }
}

describe('War Memorial: definition and placement', () => {
  it('is an Age II civic building costing the configured gold, with a toolbar tool', () => {
    const def = STRUCTURE_DEFS.war_memorial;
    expect(def.minEra).toBe(2);
    expect(def.goldCost).toBe(WAR_MEMORIAL_COST_GOLD);
    expect(WAR_MEMORIAL_COST_GOLD).toBe(180);
    expect(def.housing).toBe(0);
    expect(def.summary).not.toMatch(/WAR_MEMORIAL|undefined|NaN/);
    expect(def.summary).toMatch(/happier/);
    const tool = TOOL_DEFS.civ_war_memorial;
    expect(tool.goldCost).toBe(WAR_MEMORIAL_COST_GOLD);
    expect(getToolMinEra('civ_war_memorial')).toBe(2);
    expect(getStructureServiceRadius('war_memorial')).toBe(WAR_MEMORIAL_RADIUS);
    expect(STRUCTURE_COVERAGE.war_memorial).toBe('building');
    expect(typeof BUILDING_BUILDERS.war_memorial).toBe('function');
  });

  it('the player places it with its tool, 1x1, and it survives save / load', () => {
    const w = arena();
    const res = w.applyToolToTiles('civ_war_memorial', [{ x: 40, y: 40 }]);
    expect(res.appliedCount, res.reason ?? '').toBe(1);
    const t = w.tiles[40][40];
    expect(t.structure).toBe('war_memorial');
    expect(t.multiTileSize ?? null).toBeNull();
    t.buildProgress = 100;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[40][40].structure).toBe('war_memorial');
  });

  it('needs Age II and 180 gold when mana is finite', () => {
    const w = arena();
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.wood = civ.stone = 999;
    civ.era = 1;
    civ.gold = 9999;
    expect(w.applyToolToTiles('civ_war_memorial', [{ x: 42, y: 42 }]).appliedCount).toBe(0);
    civ.era = 2;
    civ.gold = WAR_MEMORIAL_COST_GOLD - 1;
    expect(w.applyToolToTiles('civ_war_memorial', [{ x: 42, y: 42 }]).appliedCount).toBe(0);
    civ.gold = WAR_MEMORIAL_COST_GOLD + 20;
    expect(w.applyToolToTiles('civ_war_memorial', [{ x: 42, y: 42 }]).appliedCount).toBe(1);
    expect(civ.gold).toBe(20);
  });
});

describe('War Memorial: sim helpers', () => {
  it('civHasWarMemorial finds a finished memorial of that civ only', () => {
    const w = arena();
    const me = w.getChosenCiv().id;
    const other = w.civs.find((c) => c.id !== me)!.id;
    clearHomes(w, me);
    expect(civHasWarMemorial(w.tiles, me)).toBe(false);
    const t = setBuilt(w, 45, 45, 'war_memorial');
    t.buildProgress = 40;
    expect(civHasWarMemorial(w.tiles, me)).toBe(false); // still under construction
    t.buildProgress = 100;
    expect(civHasWarMemorial(w.tiles, me)).toBe(true);
    expect(civHasWarMemorial(w.tiles, other)).toBe(false);
  });

  it('gives the full bonus when every home is in reach, a share when some are, none without a memorial', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    clearHomes(w, civ.id);
    invalidateWarMemorialCache(w);
    // Four houses near (45,45), four far away at the other end of the arena.
    for (let i = 0; i < 4; i++) setBuilt(w, 44 + i, 48, 'house');
    for (let i = 0; i < 4; i++) setBuilt(w, 64 + i, 32, 'house');
    expect(warMemorialMoodBonus(w, civ)).toBe(0);

    setBuilt(w, 45, 45, 'war_memorial');
    invalidateWarMemorialCache(w);
    expect(warMemorialsOf(w, civ.id)).toEqual([{ x: 45, y: 45 }]);
    expect(warMemorialMoodBonus(w, civ)).toBe(Math.round(WAR_MEMORIAL_HAPPINESS / 2));

    // A second memorial by the far houses covers everyone; the two do not stack past the cap.
    setBuilt(w, 65, 34, 'war_memorial');
    invalidateWarMemorialCache(w);
    expect(warMemorialMoodBonus(w, civ)).toBe(WAR_MEMORIAL_HAPPINESS);
    setBuilt(w, 46, 46, 'war_memorial');
    invalidateWarMemorialCache(w);
    expect(warMemorialMoodBonus(w, civ)).toBe(WAR_MEMORIAL_HAPPINESS);
  });

  it('counts homes just inside the radius and not those just outside', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    clearHomes(w, civ.id);
    setBuilt(w, 40, 40, 'war_memorial');
    setBuilt(w, 40 + WAR_MEMORIAL_RADIUS, 40, 'house');
    setBuilt(w, 40 + WAR_MEMORIAL_RADIUS + 1, 41, 'house');
    invalidateWarMemorialCache(w);
    expect(warMemorialMoodBonus(w, civ)).toBe(Math.round(WAR_MEMORIAL_HAPPINESS / 2));
  });

  it('a memorial with no homes, or another civ\u2019s memorial, gives nothing', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const other = w.civs.find((c) => c.id !== civ.id)!;
    clearHomes(w, civ.id);
    setBuilt(w, 40, 40, 'war_memorial');
    invalidateWarMemorialCache(w);
    expect(warMemorialMoodBonus(w, civ)).toBe(0);
    w.tiles[40][40].ownerCivId = other.id;
    setBuilt(w, 41, 41, 'house');
    invalidateWarMemorialCache(w);
    expect(warMemorialMoodBonus(w, civ)).toBe(0);
  });
});

describe('War Memorial: 3D model', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });

  function setup(era: number, powered: boolean, frontDx = 0, frontDy = 1): void {
    resetPatch(world);
    const rt = world.tiles[OY + frontDy][OX + frontDx];
    rt.structure = 'road';
    const t = world.tiles[OY][OX];
    t.structure = 'war_memorial';
    t.structureEra = era as Tile['structureEra'];
    t.level = 1;
    t.powered = powered;
    t.hp = STRUCTURE_DEFS.war_memorial.maxHp;
    t.maxHp = STRUCTURE_DEFS.war_memorial.maxHp;
  }

  it('every era × power state × facing is overlap-free, non-degenerate, finite, inside its lot and dark when unlit', () => {
    const failures: string[] = [];
    const facings: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
    for (let era = 2; era <= 5; era++) {
      for (const powered of [true, false]) {
        for (const [fx, fy] of facings) {
          setup(era, powered, fx, fy);
          const b = build(world, mesh);
          const label = `era=${era} powered=${powered} front=${fx},${fy}`;
          const all = [b.solid, b.emissive, b.glass, b.metal];
          const tris = all.reduce((n, x) => n + x.pos.length / 9, 0);
          if (tris < 60) failures.push(`${label}: only ${tris} triangles`);
          const hits = findCoplanarOverlaps(all);
          if (hits.length) failures.push(`${label}: ${hits.length} coplanar overlaps`);
          for (const batch of all) if (countDegenerate(batch) > 0) failures.push(`${label}: degenerate triangles`);
          if (!powered && maxEmis(b) > 0) failures.push(`${label}: emissive on a dark lot`);
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxY = -Infinity;
          for (const batch of all) {
            for (let i = 0; i < batch.pos.length; i += 3) {
              const x = batch.pos[i], yv = batch.pos[i + 1], z = batch.pos[i + 2];
              if (!Number.isFinite(x) || !Number.isFinite(yv) || !Number.isFinite(z)) failures.push(`${label}: NaN`);
              minX = Math.min(minX, x);
              maxX = Math.max(maxX, x);
              minZ = Math.min(minZ, z);
              maxZ = Math.max(maxZ, z);
              maxY = Math.max(maxY, yv);
            }
          }
          if (minX < OX - 0.03 || maxX > OX + 1.03 || minZ < OY - 0.03 || maxZ > OY + 1.03) {
            failures.push(`${label}: outside lot x ${minX.toFixed(3)}..${maxX.toFixed(3)} z ${minZ.toFixed(3)}..${maxZ.toFixed(3)}`);
          }
          if (powered && maxEmis(b) <= 0) failures.push(`${label}: the eternal flame and lamps should glow`);
          if (!(maxY > 0.4)) failures.push(`${label}: obelisk too short (top y ${maxY.toFixed(3)})`);
        }
      }
    }
    expect(failures).toEqual([]);
  });
});
