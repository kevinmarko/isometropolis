import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { getTileCommodityKinds, isStage2TrueProcessor, isStage3Commercial } from '../sim/supplyChain.ts';
import { pickArchetypeForZone } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { getStructureDensityTier, getStructureZoneCategory } from '../sim/constants.ts';
import type { StructureType } from '../types.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, place, resetPatch } from './helpers/render3dProbe.ts';

const NEW_COMMERCIAL: readonly StructureType[] = [
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'department_store',
];

const NEW_INDUSTRIAL: readonly StructureType[] = [
  'food_plant',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
];

function createFlatTestWorld(seed = 4242): WorldState {
  const w = new WorldState('living_pantheon', seed);
  w.infiniteMana = true;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.autoBuild = false;
  for (let y = 12; y < 44; y++) {
    for (let x = 12; x < 44; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.ownerCivId = civ.id;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.roadConnected = true;
      t.powered = true;
      t.watered = true;
      t.buildProgress = 100;
      t.vacantSince = undefined;
    }
  }
  return w;
}

describe('Diverse Businesses & Supply Chain Ecosystem', () => {
  it('classifies every new business cleanly for zones, commodities, supply stages and save packing', () => {
    for (const st of NEW_COMMERCIAL) {
      expect(getStructureZoneCategory(st)).toBe('commercial');
      expect(isStage3Commercial(st)).toBe(true);
    }
    for (const st of NEW_INDUSTRIAL) {
      expect(getStructureZoneCategory(st)).toBe('industrial');
      expect(isStage2TrueProcessor(st)).toBe(true);
    }
    expect(getStructureDensityTier('bistro')).toBe(1);
    expect(getStructureDensityTier('grocer')).toBe(1);
    expect(getStructureDensityTier('taproom')).toBe(2);
    expect(getStructureDensityTier('boutique_arcade')).toBe(2);
    expect(getStructureDensityTier('department_store')).toBe(3);
    expect(getStructureDensityTier('electronics_plant')).toBe(3);

    expect(getTileCommodityKinds({ structure: 'food_plant', resourceNode: 'none', blockaded: false })).toEqual([
      'processed_food',
    ]);
    expect(getTileCommodityKinds({ structure: 'brewery', resourceNode: 'none', blockaded: false })).toEqual([
      'brewed_goods',
    ]);
    expect(getTileCommodityKinds({ structure: 'furniture_mill', resourceNode: 'none', blockaded: false })).toEqual([
      'furniture_goods',
      'manufactured_goods',
    ]);
    expect(getTileCommodityKinds({ structure: 'textile_plant', resourceNode: 'none', blockaded: false })).toEqual([
      'apparel_goods',
      'manufactured_goods',
    ]);
    expect(getTileCommodityKinds({ structure: 'electronics_plant', resourceNode: 'none', blockaded: false })).toEqual([
      'tech_goods',
      'manufactured_goods',
    ]);
  });

  it('connects upstream raw producers to specialty processors and downstream hospitality/retail halos', () => {
    const w = createFlatTestWorld(4243);
    const civ = w.getChosenCiv();

    // Lay a connected main avenue
    for (let x = 18; x <= 34; x++) {
      const rt = w.tiles[25][x];
      rt.structure = 'road';
      rt.roadStyle = 'street';
      rt.waterPipe = true;
    }

    // Raw extractors & matched processors
    const setTile = (x: number, y: number, st: StructureType) => {
      const t = w.tiles[y][x];
      t.structure = st;
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      return t;
    };

    setTile(19, 24, 'farm');
    setTile(20, 24, 'lumber_camp');
    setTile(21, 24, 'mine');
    const bakery = setTile(22, 24, 'food_plant');
    const brewery = setTile(23, 24, 'brewery');
    const furniture = setTile(24, 24, 'furniture_mill');
    setTile(25, 24, 'textile_plant');
    setTile(26, 24, 'electronics_plant');

    // Homes, park & office for footfall + anchor department store lifting neighbor shops
    setTile(19, 26, 'house');
    setTile(20, 26, 'townhouse');
    setTile(21, 26, 'park');
    setTile(22, 26, 'office_tower');
    const dept = setTile(24, 26, 'department_store');
    const bistro = setTile(23, 26, 'bistro');
    const boutique = setTile(25, 26, 'boutique_arcade');
    const taproom = setTile(26, 26, 'taproom');

    evaluateCitySystems(w);
    expect(civ.businessEcosystem).toBeDefined();
    const eco = evaluateBusinessEcosystem(w.tiles, civ);

    expect(eco.report.distinctCommoditiesProduced).toBeGreaterThanOrEqual(8);
    expect(eco.report.b2bMatchedProcessors).toBe(5);
    expect(eco.report.anchorStoreHalos).toBeGreaterThanOrEqual(2);
    expect(eco.report.hospitalityFootfallBonusPct).toBeGreaterThan(0);
    expect(eco.report.commodityVarietyMult).toBeGreaterThan(1.1);

    expect(eco.tileBonuses.get(bakery)?.note).toContain('Grain');
    expect(eco.tileBonuses.get(brewery)?.note).toContain('Craft Brews');
    expect(eco.tileBonuses.get(furniture)?.note).toContain('Timber');
    expect(eco.tileBonuses.get(boutique)?.note).toContain('Anchor Halo');
    expect(eco.tileBonuses.get(bistro)?.note).toContain('Stocked:');
    expect(eco.tileBonuses.get(taproom)?.note).toContain('Craft Brews');
    expect(eco.tileBonuses.get(dept)?.note).toContain('Anchor Halo:');
  });

  it('grows diverse low/mid/high-rise commercial and specialty industrial buildings on zoned blocks', () => {
    const w = createFlatTestWorld(4244);
    const seenCom = new Set<StructureType>();
    const seenInd = new Set<StructureType>();
    const sampleTile = w.tiles[24][24];
    sampleTile.landValue = 70;
    sampleTile.roadConnected = true;

    for (let i = 0; i < 60; i++) {
      const r = () => ((i * 73 + 19) % 97) / 97;
      seenCom.add(pickArchetypeForZone(w, sampleTile, 'commercial', 1, undefined, undefined, r));
      seenCom.add(pickArchetypeForZone(w, sampleTile, 'commercial', 2, undefined, undefined, r));
      seenCom.add(pickArchetypeForZone(w, sampleTile, 'commercial', 3, undefined, undefined, r));
      seenInd.add(pickArchetypeForZone(w, sampleTile, 'industrial', 2, undefined, undefined, r));
      seenInd.add(pickArchetypeForZone(w, sampleTile, 'industrial', 3, undefined, undefined, r));
    }

    expect(seenCom.has('bistro')).toBe(true);
    expect(seenCom.has('grocer')).toBe(true);
    expect(seenCom.has('boutique_arcade')).toBe(true);
    expect(seenCom.has('department_store')).toBe(true);
    expect(seenInd.has('food_plant')).toBe(true);
    expect(seenInd.has('brewery')).toBe(true);
    expect(seenInd.has('furniture_mill')).toBe(true);
    expect(seenInd.has('textile_plant')).toBe(true);
    expect(seenInd.has('electronics_plant')).toBe(true);
  });

  it('places every new business via decrees and preserves binary save/load packing', () => {
    const w = createFlatTestWorld(4245);
    const pairs: Array<[Parameters<WorldState['applyToolToTiles']>[0], StructureType]> = [
      ['civ_bistro', 'bistro'],
      ['civ_grocer', 'grocer'],
      ['civ_taproom', 'taproom'],
      ['civ_cocktail_bar', 'cocktail_bar'],
      ['civ_boutique_arcade', 'boutique_arcade'],
      ['civ_department_store', 'department_store'],
      ['civ_food_plant', 'food_plant'],
      ['civ_brewery', 'brewery'],
      ['civ_furniture_mill', 'furniture_mill'],
      ['civ_textile_plant', 'textile_plant'],
      ['civ_electronics_plant', 'electronics_plant'],
    ];
    for (let i = 0; i < pairs.length; i++) {
      const [tool, st] = pairs[i];
      const res = w.applyToolToTiles(tool, [{ x: 14 + i * 2, y: 18 }]);
      expect(res.appliedCount, tool).toBeGreaterThan(0);
      expect(w.tiles[18][14 + i * 2].structure).toBe(st);
    }
    const w2 = WorldState.deserialize(w.serialize());
    for (let i = 0; i < pairs.length; i++) {
      expect(w2.tiles[18][14 + i * 2].structure).toBe(pairs[i][1]);
    }
  });

  it('renders all 11 business models cleanly with zero degenerate or coplanar overlap triangles and zero dark-lot glow', () => {
    const w = new WorldState('living_pantheon', 4246);
    const mesh = new TerrainMeshCache();
    for (const st of [...NEW_COMMERCIAL, ...NEW_INDUSTRIAL]) {
      resetPatch(w);
      place(w, OX, OY, st, 3, true, 2);
      const lit = build(w, mesh);
      expect(countDegenerate(lit.solid), `${st} lit solid degen`).toBe(0);
      expect(findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal]), `${st} coplanar`).toEqual([]);
      expect(maxEmis(lit), `${st} lit glow`).toBeGreaterThan(0);

      resetPatch(w);
      place(w, OX, OY, st, 3, false, 2);
      const dark = build(w, mesh);
      expect(maxEmis(dark), `${st} dark glow`).toBe(0);
    }
  });
});
