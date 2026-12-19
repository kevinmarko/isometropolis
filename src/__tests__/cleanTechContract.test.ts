import { describe, expect, it } from 'vitest';
// @ts-ignore: raw import of the static page markup (the node test env has no DOM)
import indexHtml from '../../index.html?raw';
import { WorldState } from '../sim/engine.ts';
import { SCENARIO_DEFS, SCENARIO_ORDER } from '../sim/scenarios.ts';
import { STRUCTURE_DEFS, TOOL_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { getToolMinEra } from '../sim/smartTools.ts';
import { canPlaceCleanTech } from '../sim/cleanTech/rules.ts';
import { storageCapacityMwh, stepGridStorage } from '../sim/cleanTech/storage.ts';
import {
  canLinkSkybridge,
  linkSkybridge,
  removeSkybridgesAt,
  skybridgeLinks,
  tickSkybridges,
} from '../sim/cleanTech/skybridge.ts';
import { ecoArcologyYield, tickEcoArcologies } from '../sim/cleanTech/ecoArcology.ts';
import { convertToReuse, reuseTargetFor, tickAdaptiveReuse } from '../sim/cleanTech/adaptiveReuse.ts';
import { BUILDING_BUILDERS } from '../render3d/buildings/registry.ts';
import type { StructureType, ToolId } from '../types.ts';

const NEW_TYPES: StructureType[] = [
  'offshore_wind',
  'heliostat_tower',
  'battery_park',
  'eco_arcology',
  'loft_apartments',
  'gallery_loft',
  'craft_market',
];
const NEW_TOOLS: ToolId[] = [
  'civ_offshore_wind',
  'civ_heliostat_tower',
  'civ_battery_park',
  'civ_skybridge',
  'civ_eco_arcology',
  'civ_adapt_reuse',
];
const PLACEABLE_TOOL_TYPES: Array<[ToolId, StructureType]> = [
  ['civ_offshore_wind', 'offshore_wind'],
  ['civ_heliostat_tower', 'heliostat_tower'],
  ['civ_battery_park', 'battery_park'],
  ['civ_eco_arcology', 'eco_arcology'],
];

describe('clean-tech contract (Wave 0)', () => {
  it('defines every new structure with an era and a footprint', () => {
    for (const st of NEW_TYPES) {
      const def = STRUCTURE_DEFS[st];
      expect(def, st).toBeTruthy();
      expect(def.minEra, st).toBe(st === 'loft_apartments' || st === 'gallery_loft' || st === 'craft_market' ? 2 : 3);
    }
    expect(getFixedMultiTileDims('offshore_wind')).toEqual({ w: 2, h: 2 });
    expect(getFixedMultiTileDims('heliostat_tower')).toEqual({ w: 4, h: 4 });
    expect(getFixedMultiTileDims('battery_park')).toEqual({ w: 3, h: 2 });
    expect(getFixedMultiTileDims('eco_arcology')).toEqual({ w: 4, h: 4 });
  });

  it('defines every new tool and maps placeable tools to their structure', () => {
    for (const id of NEW_TOOLS) expect(TOOL_DEFS[id], id).toBeTruthy();
    const w = new WorldState();
    for (const [tool, st] of PLACEABLE_TOOL_TYPES) {
      expect((w as unknown as { resolveDecreeStructure(t: ToolId, tile: unknown): StructureType }).resolveDecreeStructure(tool, w.tiles[60][60])).toBe(st);
      expect(getToolMinEra(tool), tool).toBe(3);
    }
  });

  it('has a toolbar button for every new tool', () => {
    for (const id of NEW_TOOLS) expect(indexHtml, id).toContain(`data-tool="${id}"`);
  });

  it('routes every new structure to a 3D builder', () => {
    for (const st of NEW_TYPES) {
      expect((BUILDING_BUILDERS as Record<string, unknown>)[st], st).toBeTypeOf('function');
    }
  });

  it('saves and loads every new structure (packed ids appended, never reordered)', () => {
    const w = new WorldState();
    NEW_TYPES.forEach((st, i) => {
      w.tiles[40][40 + i * 5].structure = st;
    });
    w.tiles[30][30].structure = 'semiconductor_fab'; // the last id before the new ones: must keep its meaning
    const loaded = WorldState.deserialize(w.serialize());
    NEW_TYPES.forEach((st, i) => expect(loaded.tiles[40][40 + i * 5].structure).toBe(st));
    expect(loaded.tiles[30][30].structure).toBe('semiconductor_fab');
  });

  it('saves skybridgeTo and adaptedFrom, and an old save without them loads', () => {
    const w = new WorldState();
    w.tiles[50][50].skybridgeTo = { x: 54, y: 50 };
    w.tiles[52][50].adaptedFrom = 'warehouse' as StructureType;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[50][50].skybridgeTo).toEqual({ x: 54, y: 50 });
    expect(loaded.tiles[52][50].adaptedFrom).toBe('warehouse');
    const plain = JSON.parse(new WorldState().serialize());
    expect(() => WorldState.deserialize(JSON.stringify(plain))).not.toThrow();
    const snapLoaded = new WorldState();
    snapLoaded.restoreFromSnapshot(w.toSnapshot());
    expect(snapLoaded.tiles[50][50].skybridgeTo).toEqual({ x: 54, y: 50 });
    expect(snapLoaded.tiles[52][50].adaptedFrom).toBe('warehouse');
  });

  it('saves grid storage on the civ and clamps bad values', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.gridStorageMwh = 321;
    expect(WorldState.deserialize(w.serialize()).getChosenCiv().gridStorageMwh).toBe(321);
    civ.gridStorageMwh = -50;
    expect(WorldState.deserialize(w.serialize()).getChosenCiv().gridStorageMwh ?? 0).toBeGreaterThanOrEqual(0);
  });

  it('registers both challenge scenarios in play order', () => {
    expect(SCENARIO_ORDER).toContain('canal_venice_zero_car');
    expect(SCENARIO_ORDER).toContain('delta_renewable_megaport');
    expect(SCENARIO_DEFS.canal_venice_zero_car.preset).toBe('atoll_lagoon');
    expect(SCENARIO_DEFS.delta_renewable_megaport.preset).toBe('river_delta');
  });

  it('exposes safe stub behaviour until the feature agents fill the modules in', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    expect(canPlaceCleanTech(w, 'battery_park', 60, 60).ok).toBe(true);
    expect(storageCapacityMwh(w, civ)).toBe(0);
    expect(stepGridStorage(w, civ, 100, 50)).toEqual({ servedMw: 0, storedMwh: 0 });
    expect(skybridgeLinks(w)).toEqual([]);
    expect(canLinkSkybridge(w, civ.id, { x: 60, y: 60 }, { x: 64, y: 60 }).ok).toBe(false);
    expect(linkSkybridge(w, civ, { x: 60, y: 60 }, { x: 64, y: 60 })).toBe(false);
    expect(() => removeSkybridgesAt(w, 60, 60)).not.toThrow();
    expect(() => tickSkybridges(w)).not.toThrow();
    expect(ecoArcologyYield(w, w.tiles[60][60])).toEqual({ housing: 0, jobs: 0, foodUnits: 0, powerMw: 0 });
    expect(() => tickEcoArcologies(w)).not.toThrow();
    expect(reuseTargetFor(w, w.tiles[60][60])).toBeNull();
    expect(convertToReuse(w, w.tiles[60][60], 'loft_apartments')).toBe(false);
    expect(() => tickAdaptiveReuse(w)).not.toThrow();
  });
});
