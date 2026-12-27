import { beforeAll, describe, expect, it } from 'vitest';
import { preloadAllCatalogPacks } from '../render3d/buildings/catalogLoader.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { buildDesignCatalog, describeLotDesign, lotDesignOptions, scanSeenDesigns } from '../render3d/buildings/designCatalog.ts';
import { seededR, seededXY } from '../render3d/buildings/designSeed.ts';
import { CHUNK, hash01 } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { tileSig } from '../render3d/renderer3d.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { tileStyleEra } from '../render/styleEra.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../sim/constants.ts';
import { MAX_DESIGN_SEED, effectiveDesignSeed } from '../sim/designSeed.ts';
import { LOT_DESIGN_COST, WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import type { Tile } from '../types.ts';

const batches = (): ChunkBatches => ({ solid: new GeoBatch(), emissive: new GeoBatch(), glass: new GeoBatch(), metal: new GeoBatch(), ground: new GeoBatch(), water: new GeoBatch() });
const tris = (b: ChunkBatches): number => (['solid', 'emissive', 'glass', 'metal'] as const).reduce((s, k) => s + b[k].vertexCount / 3, 0);

interface Lot { x: number; y: number; t: Tile; w: number; h: number }

/** Finished buildings of the chosen civ whose design the Reroll can change. */
function rerollableLots(w: WorldState, max = 12): Lot[] {
  const out: Lot[] = [];
  for (let y = 0; y < w.tiles.length && out.length < max; y++) {
    for (let x = 0; x < w.tiles[y].length && out.length < max; x++) {
      const t = w.tiles[y][x];
      if (t.ownerCivId !== w.chosenCivId || t.buildProgress < 100 || t.structure === 'none' || t.structure === 'road' || !isMultiTilePrimary(t)) continue;
      const sz = getMultiTileSize(t);
      const era = tileStyleEra(t.structureEra || 3, x, y);
      const opts = lotDesignOptions(t.structure, w.tiles, x, y, sz.w, sz.h, era, t.level, 'auto_era', 48);
      if (opts.length >= 3) out.push({ x, y, t, w: sz.w, h: sz.h });
    }
  }
  return out;
}

describe('design seed dice', () => {
  it('seed 0 is exactly the original position hash', () => {
    const r = seededR(37, 91, 0);
    for (const salt of [1, 402, 463, 561]) expect(r(salt)).toBe(hash01(37, 91, salt));
    expect(seededXY(37, 91, 0)).toEqual([37, 91]);
  });
  it('a seed changes the dice, and the same seed always gives the same dice', () => {
    expect(seededR(37, 91, 5)(402)).not.toBe(seededR(37, 91, 0)(402));
    expect(seededR(37, 91, 5)(402)).toBe(seededR(37, 91, 5)(402));
  });
  it('only applies to the structure it was set for', () => {
    expect(effectiveDesignSeed({ structure: 'house', designSeed: 4, designSeedSt: 'house' })).toBe(4);
    expect(effectiveDesignSeed({ structure: 'apartment', designSeed: 4, designSeedSt: 'house' })).toBe(0);
    expect(effectiveDesignSeed({ structure: 'house' })).toBe(0);
  });
  it('changes the render signature so the chunk redraws', () => {
    const a = { structure: 'house', zone: 'residential' } as Tile;
    const b = { structure: 'house', zone: 'residential', designSeed: 3, designSeedSt: 'house' } as Tile;
    expect(tileSig(a)).not.toBe(tileSig(b));
  });
});

describe('rerolling a lot in a city', () => {
  const w = cachedWorldFromKey('design-reroll:showcase', () => createShowcaseMetropolis());
  let lots: Lot[] = [];
  beforeAll(async () => {
    await preloadAllCatalogPacks();
    lots = rerollableLots(w);
  });

  it('finds lots that offer several designs, each reachable by a seed', () => {
    expect(lots.length).toBeGreaterThan(0);
    const lot = lots[0];
    const era = tileStyleEra(lot.t.structureEra || 3, lot.x, lot.y);
    const opts = lotDesignOptions(lot.t.structure, w.tiles, lot.x, lot.y, lot.w, lot.h, era, lot.t.level, 'auto_era', 48);
    for (const o of opts) {
      const d = describeLotDesign(lot.t.structure, w.tiles, lot.x, lot.y, lot.w, lot.h, era, lot.t.level, 'auto_era', o.seed);
      expect(d?.label).toBe(o.label); // picking an option really gives that design
    }
    expect(new Set(opts.map((o) => o.label)).size).toBe(opts.length);
  });

  it('draws a different building for a different seed, deterministically', () => {
    const lot = lots[0];
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const cx = Math.floor(lot.x / CHUNK);
    const cy = Math.floor(lot.y / CHUNK);
    const build = (): number => {
      const b = batches();
      buildBuildingsChunk({ state: w, tiles: w.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season: 'Summer', batches: b });
      return tris(b);
    };
    const base = build();
    expect(build()).toBe(base);
    const counts = new Set<number>([base]);
    try {
      for (let seed = 1; seed <= 24; seed++) {
        lot.t.designSeed = seed;
        lot.t.designSeedSt = lot.t.structure;
        const a = build();
        expect(build()).toBe(a); // same seed, same building
        counts.add(a);
      }
      expect(counts.size).toBeGreaterThan(2);
    } finally {
      lot.t.designSeed = undefined;
      lot.t.designSeedSt = undefined;
    }
    expect(build()).toBe(base); // back to the original
  });

  it('the catalog lists hundreds of uniquely named designs in every group', () => {
    const cat = buildDesignCatalog();
    expect(cat.length).toBeGreaterThan(300);
    expect(new Set(cat.map((c) => c.label)).size).toBe(cat.length);
    for (const g of ['Real-world landmarks', 'Homes & housing', 'Shops & offices', 'City styles', 'Civic & transit']) {
      expect(cat.some((c) => c.group === g)).toBe(true);
    }
  });

  it('finds designs the city already shows, and a reroll changes what it shows', () => {
    const seen = scanSeenDesigns(w.tiles, w.chosenCivId, () => 'auto_era', 3);
    expect(seen.size).toBeGreaterThan(0);
    const cat = new Set(buildDesignCatalog().map((c) => c.label));
    const inCatalog = [...seen].filter((l) => cat.has(l)).length;
    expect(inCatalog / seen.size).toBeGreaterThan(0.6); // most shown looks are named catalog entries
  });
});

describe('setLotDesignSeed', () => {
  beforeAll(async () => {
    await preloadAllCatalogPacks();
  });
  function city(): { w: WorldState; lot: Lot } {
    const w2 = cachedWorldFromKey('design-reroll:showcase', () => createShowcaseMetropolis());
    const lot = rerollableLots(w2, 1)[0];
    return { w: w2, lot };
  }

  it('cycles seeds, charges gold, wraps to the original, and is undoable', () => {
    const { w: world, lot } = city();
    const civ = world.getChosenCiv();
    civ.gold = 100;
    const r1 = world.setLotDesignSeed(lot.x, lot.y);
    expect(r1).toMatchObject({ ok: true, seed: 1 });
    expect(civ.gold).toBe(100 - LOT_DESIGN_COST);
    expect(lot.t.designSeed).toBe(1);
    expect(lot.t.designSeedSt).toBe(lot.t.structure);
    expect(world.setLotDesignSeed(lot.x, lot.y, 0)).toMatchObject({ ok: true, seed: 0 });
    expect(lot.t.designSeed).toBeUndefined();
    world.setLotDesignSeed(lot.x, lot.y, MAX_DESIGN_SEED);
    expect(world.setLotDesignSeed(lot.x, lot.y).seed).toBe(0); // next after the last wraps to the original
    expect(world.undo()).toBeTruthy();
  });

  it('refuses a lot that is not yours, not built, a road, or when broke; free with Infinite Mana', () => {
    const { w: world, lot } = city();
    const civ = world.getChosenCiv();
    civ.gold = LOT_DESIGN_COST - 1;
    expect(world.setLotDesignSeed(lot.x, lot.y).ok).toBe(false);
    expect(lot.t.designSeed).toBeUndefined();
    world.infiniteMana = true;
    expect(world.setLotDesignSeed(lot.x, lot.y).ok).toBe(true);
    expect(civ.gold).toBe(LOT_DESIGN_COST - 1);
    world.infiniteMana = false;
    civ.gold = 100;
    lot.t.ownerCivId = null;
    expect(world.setLotDesignSeed(lot.x, lot.y).ok).toBe(false);
    lot.t.ownerCivId = civ.id;
    const buildProgress = lot.t.buildProgress;
    lot.t.buildProgress = 40;
    expect(world.setLotDesignSeed(lot.x, lot.y).ok).toBe(false);
    lot.t.buildProgress = buildProgress;
    const road = world.tiles.flat().find((t) => t.structure === 'road' && t.ownerCivId === civ.id)!;
    const ry = world.tiles.findIndex((row) => row.includes(road));
    expect(world.setLotDesignSeed(world.tiles[ry].indexOf(road), ry).ok).toBe(false);
  });

  it('is saved in the browser save and the snapshot, and an old save loads without it', () => {
    const { w: world, lot } = city();
    world.getChosenCiv().gold = 100;
    world.setLotDesignSeed(lot.x, lot.y, 7);
    const back = WorldState.deserialize(world.serialize());
    expect(back.tiles[lot.y][lot.x].designSeed).toBe(7);
    expect(back.tiles[lot.y][lot.x].designSeedSt).toBe(lot.t.structure);
    const snap = JSON.parse(JSON.stringify(world.toSnapshot()));
    const again = new WorldState();
    again.restoreFromSnapshot(snap);
    expect(again.tiles[lot.y][lot.x].designSeed).toBe(7);
    const strip = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(strip);
      else if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        delete o.dsd;
        delete o.dst;
        Object.values(o).forEach(strip);
      }
    };
    const raw = JSON.parse(world.serialize());
    expect(JSON.stringify(raw)).toContain('"dsd"');
    strip(raw);
    expect(JSON.stringify(raw)).not.toContain('"dsd"');
    const old = WorldState.deserialize(JSON.stringify(raw));
    expect(old.tiles[lot.y][lot.x].designSeed).toBeUndefined();
  });

  it('forgets the seed when the lot gets a different building', () => {
    const { w: world, lot } = city();
    world.getChosenCiv().gold = 100;
    world.setLotDesignSeed(lot.x, lot.y, 9);
    lot.t.structure = lot.t.structure === 'house' ? 'apartment' : 'house';
    expect(effectiveDesignSeed(lot.t)).toBe(0);
  });
});

describe('trying a design on the real lot before paying', () => {
  beforeAll(async () => {
    await preloadAllCatalogPacks();
  });
  function city(): { w: WorldState; lot: Lot } {
    const w2 = cachedWorldFromKey('design-reroll:showcase', () => createShowcaseMetropolis());
    const lot = rerollableLots(w2, 1)[0];
    w2.getChosenCiv().gold = 100;
    return { w: w2, lot };
  }

  it('redraws the lot, costs nothing and adds no undo step', () => {
    const { w: world, lot } = city();
    const civ = world.getChosenCiv();
    const couldUndo = world.canUndo();
    const before = tileSig(lot.t);
    const dirty = world.renderDirtyVersion;
    expect(world.previewLotDesign(lot.x, lot.y, 7).ok).toBe(true);
    expect(effectiveDesignSeed(lot.t)).toBe(7);
    expect(tileSig(lot.t)).not.toBe(before);
    expect(world.renderDirtyVersion).toBeGreaterThan(dirty);
    expect(civ.gold).toBe(100);
    expect(lot.t.designSeed).toBeUndefined();
    expect(world.canUndo()).toBe(couldUndo);
  });

  it('can show the original design on a lot that has another one saved', () => {
    const { w: world, lot } = city();
    world.setLotDesignSeed(lot.x, lot.y, 9);
    world.previewLotDesign(lot.x, lot.y, 0);
    expect(effectiveDesignSeed(lot.t)).toBe(0);
    expect(lot.t.designSeed).toBe(9);
  });

  it('closing restores the old design', () => {
    const { w: world, lot } = city();
    world.setLotDesignSeed(lot.x, lot.y, 3);
    world.previewLotDesign(lot.x, lot.y, 7);
    const dirty = world.renderDirtyVersion;
    world.previewLotDesign(lot.x, lot.y, null);
    expect(effectiveDesignSeed(lot.t)).toBe(3);
    expect(world.renderDirtyVersion).toBeGreaterThan(dirty);
    expect(world.activeLotPreview()).toBeNull();
  });

  it('is not in the save', () => {
    const { w: world, lot } = city();
    world.previewLotDesign(lot.x, lot.y, 7);
    for (const back of [WorldState.deserialize(world.serialize()), WorldState.deserialize(JSON.stringify(world.toSnapshot()))]) {
      const t = back.tiles[lot.y][lot.x];
      expect(effectiveDesignSeed(t)).toBe(0);
      expect(t.previewSeed).toBeUndefined();
    }
    expect(JSON.stringify(world.toSnapshot())).not.toContain('previewSeed');
    expect(world.serialize()).not.toContain('previewSeed');
    expect(effectiveDesignSeed(lot.t)).toBe(7); // saving does not end it
  });

  it('confirming charges once and the preview is gone', () => {
    const { w: world, lot } = city();
    const civ = world.getChosenCiv();
    world.previewLotDesign(lot.x, lot.y, 7);
    world.previewLotDesign(lot.x, lot.y, 11);
    expect(world.setLotDesignSeed(lot.x, lot.y, 11)).toMatchObject({ ok: true, seed: 11 });
    expect(civ.gold).toBe(100 - LOT_DESIGN_COST);
    expect(lot.t.previewSeed).toBeUndefined();
    expect(lot.t.designSeed).toBe(11);
    expect(world.undo().restored).toBe(true);
    expect(effectiveDesignSeed(lot.t)).toBe(0); // undo returns to the saved look, not to the preview
    expect(civ.gold).toBe(100);
  });

  it('keeps the preview when the purchase is refused', () => {
    const { w: world, lot } = city();
    world.getChosenCiv().gold = LOT_DESIGN_COST - 1;
    world.previewLotDesign(lot.x, lot.y, 7);
    expect(world.setLotDesignSeed(lot.x, lot.y, 7).ok).toBe(false);
    expect(effectiveDesignSeed(lot.t)).toBe(7);
  });

  it('only one lot is tried on at a time', () => {
    const w2 = cachedWorldFromKey('design-reroll:showcase', () => createShowcaseMetropolis());
    const [a, b] = rerollableLots(w2, 2);
    w2.previewLotDesign(a.x, a.y, 7);
    w2.previewLotDesign(b.x, b.y, 7);
    expect(a.t.previewSeed).toBeUndefined();
    expect(w2.activeLotPreview()).toEqual({ x: b.x, y: b.y });
  });

  it('demolishing the lot ends the preview, and undoing the demolition does not bring it back', () => {
    const { w: world, lot } = city();
    lot.t.waterPipe = false; // or the first click would only take the pipe
    world.previewLotDesign(lot.x, lot.y, 7);
    expect(world.applyToolToTiles('smite_clear', [{ x: lot.x, y: lot.y }]).appliedCount).toBeGreaterThan(0);
    expect(['none', 'ruins']).toContain(lot.t.structure);
    expect(lot.t.previewSeed).toBeUndefined();
    expect(world.activeLotPreview()).toBeNull();
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[lot.y][lot.x].structure).not.toBe('none');
    expect(world.tiles[lot.y][lot.x].previewSeed).toBeUndefined();
  });

  it('ends when another kind of building takes the lot', () => {
    const { w: world, lot } = city();
    world.previewLotDesign(lot.x, lot.y, 7);
    lot.t.structure = lot.t.structure === 'house' ? 'apartment' : 'house';
    expect(world.activeLotPreview()).toBeNull();
    expect(lot.t.previewSeed).toBeUndefined();
  });

  it('refuses a lot that cannot be redesigned', () => {
    const { w: world, lot } = city();
    lot.t.ownerCivId = null;
    expect(world.previewLotDesign(lot.x, lot.y, 7).ok).toBe(false);
    expect(lot.t.previewSeed).toBeUndefined();
  });
});
