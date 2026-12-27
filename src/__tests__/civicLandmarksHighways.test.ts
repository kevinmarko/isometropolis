/**
 * Civic, landmark and highway-services expansion (docs/features/civic-landmarks-highways.md):
 * courthouse, post office, museum, lighthouse, cathedral, Sky Needle and motorway service plaza.
 * Covers placement rules, their sim effects, save/load, the elevated-highway regional link, and the
 * T5-01 / T5-07 / dark-lot render rules for every new model.
 */
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { computeEconomyBreakdown, servicePlazaGoldAt } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { scanBorderConnections } from '../sim/regional.ts';
import type { StructureType, Tile, ToolId } from '../types.ts';
import {
  OX,
  OY,
  build,
  countDegenerate,
  findCoplanarOverlaps,
  maxEmis,
  resetPatch,
  resetTile,
} from './helpers/render3dProbe.ts';

const NEW_TYPES: Array<[StructureType, ToolId]> = [
  ['courthouse', 'civ_courthouse'],
  ['post_office', 'civ_post_office'],
  ['museum', 'civ_museum'],
  ['lighthouse', 'civ_lighthouse'],
  ['cathedral', 'civ_cathedral'],
  ['observation_tower', 'civ_observation_tower'],
  ['service_plaza', 'civ_service_plaza'],
];
const TWO_BY_TWO = new Set<StructureType>(['museum', 'cathedral']);

/** A flat, owned 30x30 arena at (30..59, 30..59) in a fresh world with AI auto-building off. */
function arena(): WorldState {
  const w = cachedWorldFromKey('default', () => new WorldState());
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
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

function setBuilt(w: WorldState, x: number, y: number, st: StructureType): Tile {
  const t = w.tiles[y][x];
  t.structure = st;
  t.buildProgress = 100;
  t.ownerCivId = w.getChosenCiv().id;
  t.level = 2;
  return t;
}

describe('civic / landmark / highway expansion: sim', () => {
  it('places every new building, with a fixed 2x2 footprint for the museum and cathedral', () => {
    const w = arena();
    // Shore for the lighthouse, highway for the service plaza
    for (let y = 30; y < 60; y++) {
      const t = w.tiles[y][59];
      t.terrain = 'water';
      t.elevation = 0;
      t.ownerCivId = null;
    }
    for (let x = 30; x < 50; x++) {
      w.tiles[50][x].structure = 'road';
      w.tiles[50][x].roadStyle = 'highway';
    }
    const at: Record<StructureType, [number, number]> = {
      courthouse: [32, 32],
      post_office: [35, 32],
      museum: [38, 32],
      lighthouse: [58, 40],
      cathedral: [42, 32],
      observation_tower: [47, 32],
      service_plaza: [40, 51],
    } as Record<StructureType, [number, number]>;
    for (const [st, tool] of NEW_TYPES) {
      const [x, y] = at[st];
      const res = w.applyToolToTiles(tool, [{ x, y }]);
      expect(res.appliedCount, `${tool}: ${res.reason ?? ''}`).toBeGreaterThan(0);
      expect(w.tiles[y][x].structure).toBe(st);
      if (TWO_BY_TWO.has(st)) {
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const c = w.tiles[y + dy][x + dx];
          expect(c.structure).toBe(st);
          expect(c.multiTileSize).toEqual({ w: 2, h: 2 });
          expect(c.multiTileOrigin).toEqual({ x, y });
        }
      }
    }
  });

  it('a lighthouse needs a shore tile and a service plaza needs a highway beside it', () => {
    const w = arena();
    expect(w.applyToolToTiles('civ_lighthouse', [{ x: 40, y: 40 }]).appliedCount).toBe(0);
    expect(w.applyToolToTiles('civ_service_plaza', [{ x: 40, y: 40 }]).appliedCount).toBe(0);
    // An ordinary street is not enough for highway services
    w.tiles[40][41].structure = 'road';
    w.tiles[40][41].roadStyle = 'street';
    expect(w.applyToolToTiles('civ_service_plaza', [{ x: 40, y: 40 }]).appliedCount).toBe(0);
    // An elevated highway deck next door is
    const plan = w.planCorridor({ tool: 'civ_highway', start: { x: 35, y: 44 }, end: { x: 45, y: 44 } });
    expect(w.applyCorridorPlan(plan, { tool: 'civ_highway' }).appliedCount).toBeGreaterThan(0);
    expect(w.applyToolToTiles('civ_service_plaza', [{ x: 40, y: 43 }]).appliedCount).toBe(1);
    // Water beside the tile makes the lighthouse legal
    const wt = w.tiles[40][39];
    wt.terrain = 'water';
    wt.elevation = 0;
    wt.structure = 'none';
    expect(w.applyToolToTiles('civ_lighthouse', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
  });

  it('respects era gates when mana is finite', () => {
    const w = arena();
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.era = 1;
    civ.wood = civ.stone = civ.gold = 999;
    expect(w.applyToolToTiles('civ_courthouse', [{ x: 34, y: 34 }]).appliedCount).toBe(0);
    expect(w.applyToolToTiles('civ_observation_tower', [{ x: 36, y: 34 }]).appliedCount).toBe(0);
    civ.era = 3;
    expect(STRUCTURE_DEFS.observation_tower.minEra).toBe(3);
    expect(w.applyToolToTiles('civ_courthouse', [{ x: 34, y: 34 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_observation_tower', [{ x: 36, y: 34 }]).appliedCount).toBe(1);
  });

  it('the courthouse extends safety coverage like a precinct', () => {
    const w = arena();
    setBuilt(w, 40, 40, 'courthouse');
    evaluateCitySystems(w);
    expect(w.tiles[40][46].safetyCoverage).toBe(true);
    expect(w.tiles[48][40].safetyCoverage).toBe(true);
  });

  it('each building adds its gold, lore or faith to the realm economy', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    civ.population = 40;
    civ.residents = 40;
    const base = computeEconomyBreakdown(w, civ);
    const cases: Array<[StructureType, 'goldPerTick' | 'lorePerTick' | 'faithPerTick']> = [
      ['courthouse', 'goldPerTick'],
      ['post_office', 'lorePerTick'],
      ['museum', 'lorePerTick'],
      ['cathedral', 'faithPerTick'],
      ['observation_tower', 'lorePerTick'],
      ['lighthouse', 'goldPerTick'],
    ];
    for (const [st, field] of cases) {
      const t = setBuilt(w, 44, 44, st);
      const after = computeEconomyBreakdown(w, civ);
      expect(after[field], `${st} ${field}`).toBeGreaterThan(base[field]);
      t.structure = 'none';
    }
  });

  it('service plaza income follows the traffic on the highway beside it, capped at 6 gold', () => {
    const w = arena();
    expect(servicePlazaGoldAt(w.tiles, 40, 40)).toBe(0);
    const hw = w.tiles[40][41];
    hw.structure = 'road';
    hw.roadStyle = 'highway';
    hw.trafficLoad = 0;
    expect(servicePlazaGoldAt(w.tiles, 40, 40)).toBeCloseTo(1, 5);
    hw.trafficLoad = 90;
    expect(servicePlazaGoldAt(w.tiles, 40, 40)).toBeCloseTo(2.5, 5);
    for (let dy = -1; dy <= 1; dy++) {
      const t = w.tiles[40 + dy][41];
      t.structure = 'road';
      t.roadStyle = 'highway';
      t.trafficLoad = 100;
    }
    expect(servicePlazaGoldAt(w.tiles, 40, 40)).toBe(6);
  });

  it('new structures survive save / load', () => {
    const w = arena();
    for (let i = 0; i < NEW_TYPES.length; i++) setBuilt(w, 32 + i * 2, 36, NEW_TYPES[i][0]);
    const loaded = WorldState.deserialize(w.serialize());
    for (let i = 0; i < NEW_TYPES.length; i++) expect(loaded.tiles[36][32 + i * 2].structure).toBe(NEW_TYPES[i][0]);
  });

  it('an elevated highway that runs off the map edge opens a regional motorway link', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const before = scanBorderConnections(w.tiles).filter((c) => c.civId === civ.id && c.kind === 'highway').length;
    for (const y of [40, 41]) {
      const t = w.tiles[y][0];
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.buildProgress = 0;
      t.elevatedDeck = { kind: 'highway', roadDir: 6 };
    }
    const conns = scanBorderConnections(w.tiles).filter((c) => c.civId === civ.id && c.kind === 'highway');
    expect(conns.length).toBeGreaterThan(before);
    expect(conns.some((c) => c.side === 'W')).toBe(true);
  });
});

describe('civic / landmark / highway expansion: 3D models', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = cachedWorldFromKey('default', () => new WorldState());
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });

  function setup(st: StructureType, era: number, powered: boolean): void {
    resetPatch(world);
    const size = TWO_BY_TWO.has(st) ? 2 : 1;
    // Street along the front (+y) edge
    for (let x = OX - 1; x <= OX + size; x++) world.tiles[OY + size][x].structure = 'road';
    if (st === 'service_plaza') {
      world.tiles[OY][OX + 1].structure = 'road';
      world.tiles[OY][OX + 1].roadStyle = 'highway';
    }
    if (st === 'lighthouse') {
      for (let y = OY - 2; y <= OY + 2; y++) {
        const t = world.tiles[y][OX - 1];
        t.terrain = 'water';
        t.elevation = 0;
        t.ownerCivId = null;
      }
    }
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        const t = world.tiles[OY + dy][OX + dx];
        t.structure = st;
        t.structureEra = era as Tile['structureEra'];
        t.level = 2;
        t.powered = powered;
        if (size > 1) {
          t.multiTileOrigin = { x: OX, y: OY };
          t.multiTileSize = { w: size, h: size };
        }
      }
    }
  }

  it('every new model × era × power state is overlap-free, non-degenerate, inside its lot and dark when unlit', () => {
    const failures: string[] = [];
    for (const [st] of NEW_TYPES) {
      const size = TWO_BY_TWO.has(st) ? 2 : 1;
      for (let era = STRUCTURE_DEFS[st].minEra; era <= 5; era++) {
        for (const powered of [true, false]) {
          setup(st, era, powered);
          const b = build(world, mesh);
          const label = `${st} era=${era} powered=${powered}`;
          const all = [b.solid, b.emissive, b.glass, b.metal];
          const tris = all.reduce((n, x) => n + x.pos.length / 9, 0);
          if (tris < 60) failures.push(`${label}: only ${tris} triangles`);
          const hits = findCoplanarOverlaps(all);
          if (hits.length) {
            failures.push(`${label}: ${hits.map((h) => `n=${h.normal.map((x) => x.toFixed(2))} d=${h.planeDist.toFixed(3)} a=${h.area.toFixed(4)}`).join(' | ')}`);
          }
          for (const batch of all) if (countDegenerate(batch) > 0) failures.push(`${label}: degenerate triangles`);
          if (!powered && maxEmis(b) > 0) failures.push(`${label}: emissive on a dark lot`);
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          for (const batch of all) {
            for (let i = 0; i < batch.pos.length; i += 3) {
              minX = Math.min(minX, batch.pos[i]);
              maxX = Math.max(maxX, batch.pos[i]);
              minZ = Math.min(minZ, batch.pos[i + 2]);
              maxZ = Math.max(maxZ, batch.pos[i + 2]);
            }
          }
          if (minX < OX - 0.03 || maxX > OX + size + 0.03 || minZ < OY - 0.03 || maxZ > OY + size + 0.03) {
            failures.push(`${label}: outside lot x ${minX.toFixed(3)}..${maxX.toFixed(3)} z ${minZ.toFixed(3)}..${maxZ.toFixed(3)}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('night lights: lighthouse lantern, Sky Needle band and lit rose window glow at e >= 0.9', () => {
    for (const st of ['lighthouse', 'observation_tower', 'cathedral'] as StructureType[]) {
      setup(st, 4, true);
      const b = build(world, mesh);
      expect(maxEmis(b), st).toBeGreaterThanOrEqual(0.9);
    }
  });
});
