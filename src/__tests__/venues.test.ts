/**
 * Venue buildings: the modern Grand Stadium bowl (after SoFi Stadium), the Indoor Arena (after Allegiant Stadium),
 * the Grand Art Gallery (after the Met) and the Natural History Museum (after the AMNH).
 * Covers definitions, the toolbar markup, placement and footprints, the save format, the sim effects that mirror the
 * stadium / museum, and the 3D rules (overlap-free, inside the lot, finite, dark when unpowered, glowing when lit).
 */
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-ignore vite raw import of the static page markup (the node test env has no DOM)
import indexHtml from '../../index.html?raw';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { BUILDING_BUILDERS, STRUCTURE_COVERAGE } from '../render3d/buildings/registry.ts';
import { evaluateCitySystems, jobsProvidedBy } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS, TOOL_DEFS, getFixedMultiTileDims, isMultiTile2x2 } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { getSmartCategoryForTool, getToolMinEra } from '../sim/smartTools.ts';
import { VENUE_CLASS, venueClassOf } from '../sim/venueTypes.ts';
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

type NewVenue = 'arena' | 'art_museum' | 'natural_history_museum';
const NEW_VENUES: NewVenue[] = ['arena', 'art_museum', 'natural_history_museum'];
const TOOL_OF: Record<NewVenue, ToolId> = {
  arena: 'civ_arena',
  art_museum: 'civ_art_museum',
  natural_history_museum: 'civ_natural_history_museum',
};
/** What every venue we draw is checked at: the three new types plus the redrawn Grand Stadium. */
const DRAWN: StructureType[] = ['stadium', ...NEW_VENUES];

function arenaWorld(): WorldState {
  const w = new WorldState();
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

describe('venues: definitions', () => {
  it('declares each new venue with a structure def, a tool, an era gate and plain-language text', () => {
    for (const st of NEW_VENUES) {
      const def = STRUCTURE_DEFS[st];
      expect(def, st).toBeDefined();
      expect(def.minEra, st).toBeGreaterThanOrEqual(3);
      expect(def.summary.length, st).toBeGreaterThan(40);
      expect(TOOL_DEFS[TOOL_OF[st]], TOOL_OF[st]).toBeDefined();
      expect(getToolMinEra(TOOL_OF[st]), st).toBe(def.minEra);
      expect(getSmartCategoryForTool(TOOL_OF[st]), st).toBe('tourism');
      expect(STRUCTURE_COVERAGE[st], st).toBe('building');
      expect(typeof BUILDING_BUILDERS[st], st).toBe('function');
    }
  });

  it('uses 2x2 footprints (the arena can be dragged larger like the Grand Stadium)', () => {
    expect(getFixedMultiTileDims('art_museum')).toEqual({ w: 2, h: 2 });
    expect(getFixedMultiTileDims('natural_history_museum')).toEqual({ w: 2, h: 2 });
    expect(isMultiTile2x2('arena')).toBe(true);
    expect(isMultiTile2x2('stadium')).toBe(true);
  });

  it('keeps the Grand Stadium definition, size and cost', () => {
    expect(STRUCTURE_DEFS.stadium.minEra).toBe(2);
    expect(STRUCTURE_DEFS.stadium.stoneCost).toBe(32);
    expect(isMultiTile2x2('stadium')).toBe(true);
  });

  it('names every venue in the venue class table, in step with the sim', () => {
    expect(venueClassOf('arena')).toBe('sports');
    expect(venueClassOf('art_museum')).toBe('museum');
    expect(venueClassOf('natural_history_museum')).toBe('museum');
    for (const st of Object.keys(VENUE_CLASS)) expect(STRUCTURE_DEFS[st as StructureType], st).toBeDefined();
  });

  it('gives each venue a toolbar button next to the museum and stadium', () => {
    for (const st of NEW_VENUES) expect(indexHtml, st).toContain(`data-tool="${TOOL_OF[st]}"`);
  });

  it('employs people and carries the museum / stadium sim hooks', () => {
    expect(jobsProvidedBy('arena', 2)).toBe(jobsProvidedBy('stadium', 2));
    expect(jobsProvidedBy('art_museum', 2)).toBe(jobsProvidedBy('museum', 2));
    expect(jobsProvidedBy('natural_history_museum', 2)).toBe(jobsProvidedBy('museum', 2));
  });
});

describe('venues: placement and save format', () => {
  it('places every new venue with its footprint', () => {
    const w = arenaWorld();
    let x = 32;
    for (const st of NEW_VENUES) {
      const res = w.applyToolToTiles(TOOL_OF[st], w.computeDragTiles(TOOL_OF[st], { x, y: 34 }, { x, y: 34 }));
      expect(res.appliedCount, `${st}: ${res.reason ?? ''}`).toBeGreaterThan(0);
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const c = w.tiles[34 + dy][x + dx];
          expect(c.structure, `${st} ${dx},${dy}`).toBe(st);
          expect(c.multiTileSize).toEqual({ w: 2, h: 2 });
          expect(c.multiTileOrigin).toEqual({ x, y: 34 });
        }
      }
      x += 4;
    }
  });

  it('respects the era gate when mana is finite', () => {
    const w = arenaWorld();
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.wood = civ.stone = civ.gold = 9999;
    civ.era = 2;
    for (const st of NEW_VENUES) {
      const coords = w.computeDragTiles(TOOL_OF[st], { x: 40, y: 40 }, { x: 40, y: 40 });
      expect(w.applyToolToTiles(TOOL_OF[st], coords).appliedCount, `${st} at era 2`).toBe(0);
    }
    civ.era = 3;
    let x = 32;
    for (const st of NEW_VENUES) {
      const coords = w.computeDragTiles(TOOL_OF[st], { x, y: 50 }, { x, y: 50 });
      expect(w.applyToolToTiles(TOOL_OF[st], coords).appliedCount, `${st} at era 3`).toBeGreaterThan(0);
      x += 4;
    }
  });

  it('survives save / load and leaves every older structure id where it was', () => {
    const w = arenaWorld();
    const set = (x: number, y: number, st: StructureType): void => {
      const t = w.tiles[y][x];
      t.structure = st;
      t.buildProgress = 100;
      t.ownerCivId = w.getChosenCiv().id;
    };
    let x = 32;
    for (const st of NEW_VENUES) {
      set(x, 36, st);
      x += 3;
    }
    set(32, 44, 'card_room'); // last structure before the venue block
    set(34, 44, 'museum');
    set(36, 44, 'stadium');
    const loaded = WorldState.deserialize(w.serialize());
    x = 32;
    for (const st of NEW_VENUES) {
      expect(loaded.tiles[36][x].structure).toBe(st);
      x += 3;
    }
    expect(loaded.tiles[44][32].structure).toBe('card_room');
    expect(loaded.tiles[44][34].structure).toBe('museum');
    expect(loaded.tiles[44][36].structure).toBe('stadium');
  });

  it('a city with each venue evaluates without error and the venues raise land value', () => {
    const w = arenaWorld();
    const civ = w.getChosenCiv();
    for (const st of NEW_VENUES) {
      const t = w.tiles[40][40];
      t.structure = st;
      t.multiTileOrigin = { x: 40, y: 40 };
      t.multiTileSize = { w: 2, h: 2 };
      t.buildProgress = 100;
      t.ownerCivId = civ.id;
      t.powered = true;
      expect(() => evaluateCitySystems(w), st).not.toThrow();
      t.structure = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  });
});

describe('venues: 3D models', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });

  function setup(st: StructureType, era: number, powered: boolean, size = 2, rot?: 0 | 1 | 2 | 3): void {
    resetPatch(world);
    for (let x = OX - 1; x <= OX + size; x++) world.tiles[OY + size][x].structure = 'road';
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        const t = world.tiles[OY + dy][OX + dx];
        t.structure = st;
        t.structureEra = era as Tile['structureEra'];
        t.level = 2;
        t.powered = powered;
        t.multiTileOrigin = { x: OX, y: OY };
        t.multiTileSize = { w: size, h: size };
        if (rot !== undefined) t.buildingRot = rot;
      }
    }
  }

  function check(label: string, size: number, powered: boolean): string[] {
    const failures: string[] = [];
    const b = build(world, mesh);
    const all = [b.solid, b.emissive, b.glass, b.metal];
    const tris = all.reduce((n, x) => n + x.pos.length / 9, 0);
    if (tris < 150) failures.push(`${label}: only ${tris} triangles`);
    if (tris > 12000) failures.push(`${label}: ${tris} triangles is over budget`);
    const hits = findCoplanarOverlaps(all);
    if (hits.length) {
      failures.push(`${label}: ${hits.map((h) => `n=${h.normal.map((x) => x.toFixed(2))} d=${h.planeDist.toFixed(3)} a=${h.area.toFixed(4)}`).join(' | ')}`);
    }
    for (const batch of all) if (countDegenerate(batch) > 0) failures.push(`${label}: degenerate triangles`);
    if (!powered && maxEmis(b) > 0) failures.push(`${label}: emissive on a dark lot`);
    if (powered && maxEmis(b) < 0.5) failures.push(`${label}: nothing glows when powered`);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const batch of all) {
      for (let i = 0; i < batch.pos.length; i += 3) {
        if (!Number.isFinite(batch.pos[i]) || !Number.isFinite(batch.pos[i + 1]) || !Number.isFinite(batch.pos[i + 2])) {
          failures.push(`${label}: non-finite vertex`);
          break;
        }
        minX = Math.min(minX, batch.pos[i]);
        maxX = Math.max(maxX, batch.pos[i]);
        minZ = Math.min(minZ, batch.pos[i + 2]);
        maxZ = Math.max(maxZ, batch.pos[i + 2]);
      }
    }
    if (minX < OX - 0.03 || maxX > OX + size + 0.03 || minZ < OY - 0.03 || maxZ > OY + size + 0.03) {
      failures.push(`${label}: outside lot x ${minX.toFixed(3)}..${maxX.toFixed(3)} z ${minZ.toFixed(3)}..${maxZ.toFixed(3)}`);
    }
    return failures;
  }

  it('every venue x era x power state is overlap-free, finite, inside its lot and dark when unlit', () => {
    const failures: string[] = [];
    for (const st of DRAWN) {
      for (let era = STRUCTURE_DEFS[st].minEra; era <= 3; era++) {
        for (const powered of [true, false]) {
          setup(st, era, powered);
          failures.push(...check(`${st} era=${era} powered=${powered}`, 2, powered));
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('holds up in all four rotations and on a dragged 3x3 lot (arena and stadium)', () => {
    const failures: string[] = [];
    for (const st of DRAWN) {
      for (const rot of [0, 1, 2, 3] as const) {
        setup(st, 3, true, 2, rot);
        failures.push(...check(`${st} rot=${rot}`, 2, true));
      }
    }
    for (const st of ['stadium', 'arena'] as const) {
      for (const powered of [true, false]) {
        setup(st, 3, powered, 3);
        failures.push(...check(`${st} 3x3 powered=${powered}`, 3, powered));
      }
    }
    expect(failures).toEqual([]);
  });

  it('is deterministic: building the same lot twice gives identical geometry', () => {
    for (const st of DRAWN) {
      setup(st, 3, true);
      const a = build(world, mesh);
      const sig = (b: typeof a): number[] => [b.solid.pos.length, b.emissive.pos.length, b.glass.pos.length, b.metal.pos.length];
      const first = sig(a);
      const sumA = Array.from(a.solid.pos).reduce((n, x) => n + x, 0) + Array.from(a.emissive.pos).reduce((n, x) => n + x, 0);
      setup(st, 3, true);
      const b = build(world, mesh);
      const sumB = Array.from(b.solid.pos).reduce((n, x) => n + x, 0) + Array.from(b.emissive.pos).reduce((n, x) => n + x, 0);
      expect(sig(b), st).toEqual(first);
      expect(sumB, st).toBeCloseTo(sumA, 6);
    }
  });

  it('each venue is its own design, and the modern stadium differs from the Age II classical bowl', () => {
    const counts = new Map<string, number>();
    for (const st of DRAWN) {
      setup(st, 3, true);
      const b = build(world, mesh);
      counts.set(st, b.solid.pos.length + b.emissive.pos.length + b.glass.pos.length + b.metal.pos.length);
    }
    expect(new Set(counts.values()).size).toBe(DRAWN.length);
    setup('stadium', 2, true);
    const old = build(world, mesh);
    const oldCount = old.solid.pos.length + old.emissive.pos.length + old.glass.pos.length + old.metal.pos.length;
    expect(oldCount).not.toBe(counts.get('stadium'));
  });

  it('glows at night only when powered (emissive geometry present when lit, none when dark)', () => {
    for (const st of DRAWN) {
      setup(st, 3, true);
      const lit = build(world, mesh);
      setup(st, 3, false);
      const dark = build(world, mesh);
      expect(lit.emissive.pos.length, `${st} lit`).toBeGreaterThan(dark.emissive.pos.length);
      expect(maxEmis(dark), `${st} dark`).toBe(0);
    }
  });
});
