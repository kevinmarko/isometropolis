import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  STRUCTURE_DEFS,
  TOOL_DEFS,
  getFixedMultiTileDims,
  getMultiTileSize,
  isMultiTilePrimary,
} from '../sim/constants.ts';
import {
  canPlaceUniqueMegaFactory,
  evaluateModularIndustryClusters,
  isUniqueMegaFactory,
  isValidOreExtractorSite,
} from '../sim/industryChains.ts';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { buildFreightComponents } from '../sim/freightComponents.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { buildIndustryLinksGeometry } from '../render3d/industryLinks3d.ts';
import { BUILDING_BUILDERS, STRUCTURE_COVERAGE } from '../render3d/buildings/registry.ts';
import { Frame as FrameCls, type Batches, type Frame, type Lot } from '../render3d/buildings/kit.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { renderSupplyChain } from '../ui/supplyChainView.ts';
import type { StructureType, Tile } from '../types.ts';
import type { ModularIndustryStructureType } from '../render3d/buildings/modularIndustry.ts';

const NEW_STRUCTS: readonly ModularIndustryStructureType[] = [
  'sawmill',
  'paper_mill',
  'ore_extractor',
  'grand_bakery',
  'printing_press_works',
  'mega_gigafactory',
];

function makeFlatWorld(era: 1 | 2 | 3 = 3): WorldState {
  const w = new WorldState();
  const civ = w.getChosenCiv();
  civ.era = era;
  civ.wood = 5000;
  civ.stone = 5000;
  civ.gold = 5000;
  civ.food = 5000;
  const cx = 120;
  const cy = 120;
  for (let y = cy - 16; y <= cy + 16; y++) {
    for (let x = cx - 16; x <= cx + 16; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.multiTileOrigin = undefined;
      t.multiTileSize = undefined;
      t.buildProgress = 100;
      t.roadConnected = true;
      t.powered = true;
      t.watered = true;
      t.missingUtility = undefined;
    }
  }
  return w;
}

function rectCoords(ox: number, oy: number, w: number, h: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push({ x: ox + dx, y: oy + dy });
  return out;
}

function placeRaw(w: WorldState, st: StructureType, ox: number, oy: number, mw: number, mh: number): Tile {
  const civ = w.getChosenCiv();
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const t = w.tiles[oy + dy][ox + dx];
      t.structure = st;
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      t.missingUtility = undefined;
      t.multiTileOrigin = { x: ox, y: oy };
      t.multiTileSize = { w: mw, h: mh };
    }
  }
  return w.tiles[oy][ox];
}

function buildProbeLot(st: StructureType, era: 1 | 2 | 3, litVal: number): { lot: Lot; batches: Batches } {
  const dims = getFixedMultiTileDims(st) ?? { w: 1, h: 1 };
  const batches: Batches = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  const f: Frame = new FrameCls(batches, 0, 0, 0, 0);
  const lot: Lot = {
    f,
    hu: dims.w * 0.5,
    hv: dims.h * 0.5,
    y0: 0,
    tx: 120,
    ty: 120,
    w: dims.w,
    h: dims.h,
    era,
    level: 1,
    density: 3,
    style: 'brick',
    theme: 'auto_era',
    district: null,
    lit: litVal,
    abandoned: false,
    damaged: false,
    scorched: false,
    waterSides: [false, false, false, false],
    railSides: [false, false, false, false],
    waterWorld: [false, false, false, false],
    railWorld: [false, false, false, false],
    r: (salt: number) => {
      const s = Math.sin(salt * 12.9898 + 78.233) * 43758.5453;
      return s - Math.floor(s);
    },
    civCol: [0.2, 0.4, 0.8],
  } as unknown as Lot;
  return { lot, batches };
}

describe('Modular Industry Supply Chains (Wave 1)', () => {
  it('registers all 6 structures in STRUCTURE_DEFS, TOOL_DEFS, PACKED_STRUCTURES (appended), and registry', () => {
    for (const st of NEW_STRUCTS) {
      expect(STRUCTURE_DEFS[st]).toBeDefined();
      expect(TOOL_DEFS[`civ_${st}` as keyof typeof TOOL_DEFS]).toBeDefined();
      expect(STRUCTURE_COVERAGE[st]).toBe('building');
      expect(typeof BUILDING_BUILDERS[st]).toBe('function');
    }
    expect(getFixedMultiTileDims('sawmill')).toEqual({ w: 2, h: 1 });
    expect(getFixedMultiTileDims('paper_mill')).toEqual({ w: 2, h: 2 });
    expect(getFixedMultiTileDims('ore_extractor')).toEqual({ w: 2, h: 2 });
    expect(getFixedMultiTileDims('grand_bakery')).toEqual({ w: 3, h: 3 });
    expect(getFixedMultiTileDims('printing_press_works')).toEqual({ w: 3, h: 3 });
    expect(getFixedMultiTileDims('mega_gigafactory')).toEqual({ w: 3, h: 3 });
    expect(isUniqueMegaFactory('grand_bakery')).toBe(true);
    expect(isUniqueMegaFactory('printing_press_works')).toBe(true);
    expect(isUniqueMegaFactory('mega_gigafactory')).toBe(true);
    expect(isUniqueMegaFactory('sawmill')).toBe(false);
  });

  it('validates ore_extractor sites (stone/ore deposit or hill >= 2) and rejects flat empty grass', () => {
    const w = makeFlatWorld(3);
    expect(isValidOreExtractorSite(w.tiles, 120, 120, 2, 2)).toBe(false);
    const badRes = w.applyToolToTiles('civ_ore_extractor', rectCoords(120, 120, 2, 2));
    expect(badRes.appliedCount).toBe(0);
    expect(badRes.reason?.toLowerCase()).toContain('ore');

    w.tiles[121][121].resourceNode = 'gold_ore';
    expect(isValidOreExtractorSite(w.tiles, 120, 120, 2, 2)).toBe(true);
    const okRes = w.applyToolToTiles('civ_ore_extractor', rectCoords(120, 120, 2, 2));
    expect(okRes.appliedCount).toBeGreaterThan(0);

    // Hills (elevation 2) also work without deposit
    for (const c of rectCoords(126, 120, 2, 2)) w.tiles[c.y][c.x].elevation = 2;
    expect(isValidOreExtractorSite(w.tiles, 126, 120, 2, 2)).toBe(true);
  });

  it('enforces max 1 Unique Mega-Factory per civ and allows rebuilding after bulldoze', () => {
    const w = makeFlatWorld(3);
    const civ = w.getChosenCiv();
    const first = w.applyToolToTiles('civ_grand_bakery', rectCoords(118, 118, 3, 3));
    expect(first.appliedCount).toBeGreaterThan(0);
    expect(canPlaceUniqueMegaFactory(w, civ.id, 'grand_bakery').ok).toBe(false);

    const second = w.applyToolToTiles('civ_grand_bakery', rectCoords(124, 118, 3, 3));
    expect(second.appliedCount).toBe(0);
    expect(second.reason).toContain('Grand Bakery');

    // Clear first and verify second placement succeeds
    for (const c of rectCoords(118, 118, 3, 3)) {
      const t = w.tiles[c.y][c.x];
      t.structure = 'none';
      t.multiTileOrigin = undefined;
      t.multiTileSize = undefined;
    }
    w.renderDirtyVersion++;
    expect(canPlaceUniqueMegaFactory(w, civ.id, 'grand_bakery').ok).toBe(true);
    const third = w.applyToolToTiles('civ_grand_bakery', rectCoords(124, 118, 3, 3));
    expect(third.appliedCount).toBeGreaterThan(0);
  });

  it('runs 3-stage B2B chain matching, records freightLinks, and computes Cluster Tier 3 + export margins', () => {
    const w = makeFlatWorld(3);
    const civ = w.getChosenCiv();
    // Connect everything along one horizontal road corridor at y = 123
    for (let x = 114; x <= 130; x++) {
      const r = w.tiles[123][x];
      r.structure = 'road';
      r.roadStyle = 'cobble';
      r.buildProgress = 100;
    }
    // Forestry -> Sawmill + Paper Mill -> Warehouse -> Printing Press Works
    placeRaw(w, 'lumber_camp', 115, 122, 1, 1);
    placeRaw(w, 'sawmill', 116, 122, 2, 1);
    placeRaw(w, 'paper_mill', 118, 121, 2, 2);
    placeRaw(w, 'warehouse', 120, 122, 1, 1);
    const press = placeRaw(w, 'printing_press_works', 121, 120, 3, 3);
    // Also place a Farming cannery chain to test the chainFood regression fix
    placeRaw(w, 'farm', 125, 122, 1, 1);
    placeRaw(w, 'cannery', 126, 121, 2, 2);

    const owned: Tile[] = [];
    for (let y = 114; y <= 130; y++) {
      for (let x = 114; x <= 130; x++) {
        if (w.tiles[y][x].ownerCivId === civ.id) owned.push(w.tiles[y][x]);
      }
    }
    const freight = buildFreightComponents(w.tiles, civ, owned, []);
    const eco = evaluateBusinessEcosystem(w.tiles, civ, owned, freight, { listShortages: true });
    civ.businessEcosystem = eco.report;

    expect(eco.report.freightLinks && eco.report.freightLinks.length).toBeGreaterThan(0);
    expect(eco.report.buildingNotes[`${press.x},${press.y}`]).toContain('B2B Linked');

    const clusters = evaluateModularIndustryClusters(w, civ, owned);
    civ.industryChains = clusters;
    expect(clusters.chains.forestry_paper.clusterTier).toBe(3);
    expect(clusters.chains.forestry_paper.megaFactoryCount).toBe(1);
    expect(clusters.chains.forestry_paper.linkedMegaInputs).toBe(2);
    expect(clusters.chains.forestry_paper.exportMarginGoldPerTick).toBeGreaterThan(5);
    expect(clusters.totalExportMarginGoldPerTick).toBeGreaterThan(5);

    // City Hall supplyChainView renders the new modular chains card
    evaluateCitySystems(w);
    const html = renderSupplyChain(civ.supplyChainReport!, civ.businessEcosystem, civ);
    expect(html).toContain('Modular Industry Chains');
    expect(html).toContain('Printing Press Works');
    expect(html).toContain('Cluster Tier 3/3');
  });

  it('builds pure ground-draped freight link ribbon geometry cleanly', () => {
    const empty = buildIndustryLinksGeometry([], () => 1.0);
    expect(empty.timber.indices.length).toBe(0);

    const built = buildIndustryLinksGeometry(
      [{ fromX: 10, fromY: 10, toX: 18, toY: 12, chain: 'timber', commodity: 'planed_timber' }],
      (x, z) => 0.5 + x * 0.01 + z * 0.02
    );
    expect(built.timber.edgeCount).toBe(1);
    expect(built.timber.indices.length).toBeGreaterThan(0);
    expect(built.timber.positions.every(Number.isFinite)).toBe(true);
    expect(built.food.edgeCount).toBe(0);
  });

  it('round-trips all 6 new structures natively through compact serialize/deserialize and snapshot', () => {
    const w = makeFlatWorld(3);
    placeRaw(w, 'sawmill', 112, 112, 2, 1);
    placeRaw(w, 'paper_mill', 115, 112, 2, 2);
    placeRaw(w, 'ore_extractor', 118, 112, 2, 2);
    placeRaw(w, 'grand_bakery', 112, 116, 3, 3);
    placeRaw(w, 'printing_press_works', 116, 116, 3, 3);
    placeRaw(w, 'mega_gigafactory', 120, 116, 3, 3);

    const raw = w.serialize();
    expect(raw).not.toContain('"su":"sawmill"');
    expect(raw).not.toContain('"su":"mega_gigafactory"');

    const loaded = WorldState.deserialize(raw);
    expect(loaded.tiles[112][112].structure).toBe('sawmill');
    expect(loaded.tiles[112][115].structure).toBe('paper_mill');
    expect(loaded.tiles[112][118].structure).toBe('ore_extractor');
    expect(loaded.tiles[116][112].structure).toBe('grand_bakery');
    expect(loaded.tiles[116][116].structure).toBe('printing_press_works');
    expect(loaded.tiles[116][120].structure).toBe('mega_gigafactory');
    expect(isMultiTilePrimary(loaded.tiles[116][120])).toBe(true);
    expect(getMultiTileSize(loaded.tiles[116][120])).toEqual({ w: 3, h: 3 });

    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    const restored = new WorldState();
    restored.restoreFromSnapshot(snap);
    expect(restored.tiles[116][120].structure).toBe('mega_gigafactory');
  });

  it('produces valid, finite, bounds-checked, dark-when-unpowered 3D geometry for all 6 models', () => {
    for (const st of NEW_STRUCTS) {
      const dims = getFixedMultiTileDims(st) ?? { w: 1, h: 1 };
      const maxU = dims.w * 0.5 + 0.02;
      const maxV = dims.h * 0.5 + 0.02;
      const era: 1 | 2 | 3 = st === 'mega_gigafactory' ? 3 : st === 'sawmill' ? 1 : 2;

      const litRes = buildProbeLot(st, era, 0.75);
      BUILDING_BUILDERS[st](litRes.lot);
      const totalVerts =
        litRes.batches.s.vertexCount +
        litRes.batches.e.vertexCount +
        litRes.batches.g.vertexCount +
        litRes.batches.m.vertexCount;
      expect(totalVerts, `${st} emits geometry`).toBeGreaterThan(100);

      for (const batch of [litRes.batches.s, litRes.batches.e, litRes.batches.g, litRes.batches.m]) {
        for (let i = 0; i < batch.pos.length; i += 3) {
          const x = batch.pos[i], y = batch.pos[i + 1], z = batch.pos[i + 2];
          expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
          expect(Math.abs(x), `${st} x bounds`).toBeLessThanOrEqual(maxU);
          expect(Math.abs(z), `${st} z bounds`).toBeLessThanOrEqual(maxV);
          expect(y, `${st} y >= 0`).toBeGreaterThanOrEqual(-0.02);
        }
      }

      // Unpowered lot must emit zero emissive vertices
      const darkRes = buildProbeLot(st, era, 0);
      BUILDING_BUILDERS[st](darkRes.lot);
      expect(Array.from(darkRes.batches.e.emis).every((e) => e === 0), `${st} dark emissive batch`).toBe(true);
      expect(Array.from(darkRes.batches.g.emis).every((e) => e === 0), `${st} dark glass batch`).toBe(true);
    }
  });
});
