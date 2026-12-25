/**
 * The 700-design catalog wave: 20 files of 35 designs each (6 district themes, 9 RCI catalogs, 2 civic catalogs and
 * 3 real-world catalogs). Every design is built on 1x1..3x3 lots, powered and dark, and must stay inside its lot, emit
 * nothing when dark, glow when powered, keep its crown in the far LOD, stay under 12k triangles, have no degenerate
 * triangles or coplanar z-fighting, and differ from every other design in its file. The zoning pickers must reach
 * every new design somewhere on a 64x64 map. The Pride & 400 buildings wave (9 files adding up to 400 designs, plus the
 * gay bar looks) is held to the same rules, with its own count per file.
 *
 * One file at a time: CATALOG_ONLY=<key> npx vitest run src/__tests__/catalog700.test.ts (keys in GROUPS below).
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { Frame, type Lot } from '../render3d/buildings/kit.ts';
import type { DistrictArchTheme, StructureType } from '../types.ts';
import { findCoplanarOverlaps } from './helpers/render3dProbe.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { WORLD_STYLE_BUILDERS, describeExplicitWorldStyleBuilding } from '../render3d/buildings/worldStyles.ts';
import { RESIDENTIAL_EXPANSION_VARIANTS, selectResidentialExpansionEntry } from '../render3d/buildings/residentialExpansion.ts';
import { COMMERCIAL_INDUSTRIAL_VARIANTS, selectCommercialIndustrialVariantEntry } from '../render3d/buildings/commercialIndustrialVariants.ts';
import { CIVIC_STYLE_VARIANTS, selectCivicStyleEntry } from '../render3d/buildings/civicStyleCatalog.ts';
import { REAL_WORLD_DESIGNS, selectRealWorldDesign } from '../render3d/buildings/realWorld/index.ts';
import { BUILDING_BUILDERS } from '../render3d/buildings/registry.ts';
import { hash01 } from '../render3d/buildings/kit.ts';
import { HONG_KONG_ENTRIES } from '../render3d/buildings/world/hongKongBuildings.ts';
import { CHICAGO_ENTRIES } from '../render3d/buildings/world/chicagoBuildings.ts';
import { GULF_ENTRIES } from '../render3d/buildings/world/gulfBuildings.ts';
import { LATIN_COLONIAL_ENTRIES } from '../render3d/buildings/world/latinColonialBuildings.ts';
import { DUTCH_ENTRIES } from '../render3d/buildings/world/dutchBuildings.ts';
import { OTTOMAN_ENTRIES } from '../render3d/buildings/world/ottomanBuildings.ts';
import { RES_HOUSES_CATALOG } from '../render3d/buildings/catalog/resHouses.ts';
import { RES_TOWNHOUSES_CATALOG } from '../render3d/buildings/catalog/resTownhouses.ts';
import { RES_VILLAS_CATALOG } from '../render3d/buildings/catalog/resVillas.ts';
import { RES_APARTMENTS_CATALOG } from '../render3d/buildings/catalog/resApartments.ts';
import { COM_SHOPS_FOOD_CATALOG } from '../render3d/buildings/catalog/comShopsFood.ts';
import { COM_RETAIL_BANKS_CATALOG } from '../render3d/buildings/catalog/comRetailBanks.ts';
import { COM_OFFICES_CATALOG } from '../render3d/buildings/catalog/comOffices.ts';
import { IND_HEAVY_CATALOG } from '../render3d/buildings/catalog/indHeavy.ts';
import { IND_LOGISTICS_CATALOG } from '../render3d/buildings/catalog/indLogistics.ts';
import { CIVIC_SERVICES_CATALOG } from '../render3d/buildings/catalog/civicServices.ts';
import { CIVIC_CULTURE_TRANSIT_CATALOG } from '../render3d/buildings/catalog/civicCultureTransit.ts';
import { RES_HOUSES2_CATALOG } from '../render3d/buildings/catalog/resHouses2';
import { RES_TOWNHOUSES2_CATALOG } from '../render3d/buildings/catalog/resTownhouses2';
import { RES_VILLAS2_CATALOG } from '../render3d/buildings/catalog/resVillas2';
import { RES_APARTMENTS2_CATALOG } from '../render3d/buildings/catalog/resApartments2';
import { COM_SHOPS_FOOD2_CATALOG } from '../render3d/buildings/catalog/comShopsFood2';
import { COM_RETAIL_BANKS2_CATALOG } from '../render3d/buildings/catalog/comRetailBanks2';
import { COM_OFFICES2_CATALOG } from '../render3d/buildings/catalog/comOffices2';
import { INDUSTRY2_CATALOG } from '../render3d/buildings/catalog/industry2';
import { CIVIC_SERVICES2_CATALOG } from '../render3d/buildings/catalog/civicServices2';
import { CIVIC_CULTURE_TRANSIT2_CATALOG } from '../render3d/buildings/catalog/civicCultureTransit2';
import { HOMES2_CATALOG } from '../render3d/buildings/catalog/homes2.ts';
import { HOMES3_CATALOG } from '../render3d/buildings/catalog/homes3.ts';
import { COM_VENUES2_CATALOG } from '../render3d/buildings/catalog/comVenues2.ts';
import { COM_OFFICES3_CATALOG } from '../render3d/buildings/catalog/comOffices3.ts';
import { IND_WORKS2_CATALOG } from '../render3d/buildings/catalog/indWorks2.ts';
import { IND_DEPOTS2_CATALOG } from '../render3d/buildings/catalog/indDepots2.ts';
import { CIVIC_LEARNING2_CATALOG } from '../render3d/buildings/catalog/civicLearning2.ts';
import { CIVIC_TOWN2_CATALOG } from '../render3d/buildings/catalog/civicTown2.ts';
import { NIGHT_VENUES2_CATALOG } from '../render3d/buildings/catalog/nightVenues2.ts';
import { PRIDE_VENUES_CATALOG } from '../render3d/buildings/catalog/prideVenues.ts';
import { GLOBAL_HOME_DESIGNS } from '../render3d/buildings/realWorld/globalHomes.ts';
import { GLOBAL_COMMERCE_DESIGNS } from '../render3d/buildings/realWorld/globalCommerce.ts';
import { GLOBAL_CIVIC_DESIGNS } from '../render3d/buildings/realWorld/globalCivic.ts';

type Kind = 'theme' | 'residential' | 'comind' | 'civic' | 'realworld';

interface Item {
  id: string;
  label: string;
  structures: readonly StructureType[];
  minEra: number;
  maxEra: number;
  sizes: number[];
  /** Stands on a 2x1 lot (the nightclub's fixed footprint) instead of a square one. */
  wide?: boolean;
  density?: 1 | 2 | 3;
  skyscraper?: boolean;
  theme?: DistrictArchTheme;
  fn: (lot: Lot) => void;
  hasStyle: boolean;
}

interface Group {
  /** Designs the file must register (default `PER_FILE`). */
  count?: number;
  key: string;
  kind: Kind;
  allowed: readonly StructureType[];
  theme?: DistrictArchTheme;
  items: () => Item[];
}

const RCI_SIZES = [1, 2];
const BIG_SIZES = [1, 2, 3];
const ONE_TILE_VENUES = new Set<StructureType>(['jazz_club', 'izakaya_alley', 'rooftop_bar', 'karaoke_tower', 'pool_hall', 'card_room', 'gay_bar']);

function counted(count: number, g: Group): Group {
  return { ...g, count };
}

function themeGroup(key: string, theme: DistrictArchTheme, own: readonly { name: string }[]): Group {
  return {
    key,
    kind: 'theme',
    theme,
    allowed: ['house', 'townhouse', 'villa', 'apartment', 'market', 'tavern', 'bank', 'emporium', 'office_tower'],
    items: () => {
      const names = new Set(own.map((e) => e.name));
      return WORLD_STYLE_BUILDERS.filter((e) => names.has(e.name)).map((e) => ({
        id: e.name,
        label: e.label,
        structures: [e.st],
        minEra: 1,
        maxEra: 5,
        sizes: e.skyscraper ? BIG_SIZES : RCI_SIZES,
        density: e.density,
        skyscraper: e.skyscraper,
        theme: e.theme,
        fn: e.fn,
        hasStyle: !!e.city,
      }));
    },
  };
}

function resGroup(key: string, own: readonly { id: string }[], sts: StructureType | StructureType[]): Group {
  const allowed = Array.isArray(sts) ? sts : [sts];
  return {
    key,
    kind: 'residential',
    allowed,
    items: () => {
      const ids = new Set(own.map((e) => e.id));
      return RESIDENTIAL_EXPANSION_VARIANTS.filter((e) => ids.has(e.id)).map((e) => ({
        id: e.id,
        label: e.label,
        structures: e.structures,
        minEra: e.minEra,
        maxEra: e.maxEra ?? 5,
        sizes: e.structures.some((st) => st === 'house' || st === 'townhouse') ? RCI_SIZES : BIG_SIZES,
        fn: e.fn,
        hasStyle: !!e.style,
      }));
    },
  };
}

function comGroup(key: string, own: readonly { name: string }[], allowed: StructureType[]): Group {
  return {
    key,
    kind: 'comind',
    allowed,
    items: () => {
      const names = new Set(own.map((e) => e.name));
      return COMMERCIAL_INDUSTRIAL_VARIANTS.filter((e) => names.has(e.name)).map((e) => ({
        id: e.name,
        label: e.label ?? '',
        structures: e.structures,
        minEra: e.minEra,
        maxEra: 5,
        sizes: BIG_SIZES,
        fn: e.fn,
        hasStyle: !!e.style && !!e.label,
      }));
    },
  };
}

function civicGroup(key: string, own: readonly { id: string }[], allowed: StructureType[]): Group {
  return {
    key,
    kind: 'civic',
    allowed,
    items: () => {
      const ids = new Set(own.map((e) => e.id));
      return CIVIC_STYLE_VARIANTS.filter((e) => ids.has(e.id)).map((e) => ({
        id: e.id,
        label: e.label,
        structures: [e.structure],
        minEra: e.minEra,
        maxEra: e.maxEra ?? 5,
        ...(e.structure === 'nightclub' ? { sizes: [1], wide: true } : { sizes: ONE_TILE_VENUES.has(e.structure) ? RCI_SIZES : BIG_SIZES }),
        fn: e.fn,
        hasStyle: !!e.style,
      }));
    },
  };
}

function realGroup(key: string, own: readonly { id: string }[], allowed: StructureType[]): Group {
  return {
    key,
    kind: 'realworld',
    allowed,
    items: () => {
      const ids = new Set(own.map((e) => e.id));
      // REAL_WORLD_DESIGNS wraps each build in keepColours, as the renderer sees it
      return REAL_WORLD_DESIGNS.filter((d) => ids.has(d.id)).map((d) => ({
        id: d.id,
        label: d.label,
        structures: [d.structure],
        minEra: d.minEra,
        maxEra: d.maxEra ?? 5,
        sizes: BIG_SIZES.filter((s) => s * s >= (d.minArea ?? 1) && s * s <= (d.maxArea ?? Infinity)),
        fn: d.build,
        hasStyle: !!d.inspiredBy,
      }));
    },
  };
}

const HOMES: StructureType[] = ['house', 'townhouse', 'villa', 'apartment'];
const CIVIC_REAL: StructureType[] = [
  'school', 'hospital', 'fire_station', 'police_station', 'train_station', 'library', 'courthouse', 'post_office',
  'museum', 'cathedral', 'town_hall', 'university', 'opera_house', 'stadium', 'shrine', 'amphitheater', 'lighthouse',
  'observation_tower', 'art_museum', 'natural_history_museum', 'arena', 'mayors_manor', 'metro_station', 'ferry_terminal',
];

function of40(g: Group): Group {
  return { ...g, count: 40 };
}

export const GROUPS: Group[] = [
  themeGroup('hongKong', 'hong_kong_kowloon', HONG_KONG_ENTRIES),
  themeGroup('chicago', 'chicago_prairie', CHICAGO_ENTRIES),
  themeGroup('gulf', 'gulf_arabesque', GULF_ENTRIES),
  themeGroup('latinColonial', 'latin_colonial', LATIN_COLONIAL_ENTRIES),
  themeGroup('dutch', 'dutch_canal', DUTCH_ENTRIES),
  themeGroup('ottoman', 'ottoman_bosphorus', OTTOMAN_ENTRIES),
  resGroup('resHouses', RES_HOUSES_CATALOG, 'house'),
  resGroup('resTownhouses', RES_TOWNHOUSES_CATALOG, 'townhouse'),
  resGroup('resVillas', RES_VILLAS_CATALOG, 'villa'),
  resGroup('resApartments', RES_APARTMENTS_CATALOG, 'apartment'),
  comGroup('comShopsFood', COM_SHOPS_FOOD_CATALOG, ['market', 'tavern', 'bistro', 'grocer', 'taproom', 'cocktail_bar']),
  comGroup('comRetailBanks', COM_RETAIL_BANKS_CATALOG, ['emporium', 'boutique_arcade', 'department_store', 'showroom', 'bank']),
  comGroup('comOffices', COM_OFFICES_CATALOG, ['office_tower', 'business_park', 'data_center']),
  comGroup('indHeavy', IND_HEAVY_CATALOG, ['factory', 'food_plant', 'brewery', 'textile_plant', 'auto_plant', 'pharma_lab']),
  comGroup('indLogistics', IND_LOGISTICS_CATALOG, ['warehouse', 'logistics_hub', 'freight_depot', 'workshop', 'electronics_plant', 'furniture_mill', 'granary']),
  civicGroup('civicServices', CIVIC_SERVICES_CATALOG, ['school', 'hospital', 'fire_station', 'police_station']),
  civicGroup('civicCultureTransit', CIVIC_CULTURE_TRANSIT_CATALOG, ['train_station', 'library', 'courthouse', 'post_office']),
  // Second wave: 40 designs per file.
  of40(resGroup('resHouses2', RES_HOUSES2_CATALOG, 'house')),
  of40(resGroup('resTownhouses2', RES_TOWNHOUSES2_CATALOG, 'townhouse')),
  of40(resGroup('resVillas2', RES_VILLAS2_CATALOG, 'villa')),
  of40(resGroup('resApartments2', RES_APARTMENTS2_CATALOG, 'apartment')),
  of40(comGroup('comShopsFood2', COM_SHOPS_FOOD2_CATALOG, ['market', 'tavern', 'bistro', 'grocer', 'taproom', 'cocktail_bar'])),
  of40(comGroup('comRetailBanks2', COM_RETAIL_BANKS2_CATALOG, ['emporium', 'boutique_arcade', 'department_store', 'showroom', 'bank'])),
  of40(comGroup('comOffices2', COM_OFFICES2_CATALOG, ['office_tower', 'business_park', 'data_center'])),
  of40(comGroup('industry2', INDUSTRY2_CATALOG, [
    'factory', 'food_plant', 'brewery', 'textile_plant', 'auto_plant', 'pharma_lab', 'warehouse', 'logistics_hub', 'freight_depot',
    'workshop', 'electronics_plant', 'furniture_mill', 'granary',
  ])),
  of40(civicGroup('civicServices2', CIVIC_SERVICES2_CATALOG, ['school', 'hospital', 'fire_station', 'police_station'])),
  of40(civicGroup('civicCultureTransit2', CIVIC_CULTURE_TRANSIT2_CATALOG, ['train_station', 'library', 'courthouse', 'post_office'])),
  realGroup('rwHomes', GLOBAL_HOME_DESIGNS, HOMES),
  realGroup('rwCommerce', GLOBAL_COMMERCE_DESIGNS, [
    'office_tower', 'emporium', 'market', 'tavern', 'bank', 'bistro', 'grocer', 'taproom', 'cocktail_bar', 'boutique_arcade',
    'department_store', 'showroom', 'business_park', 'data_center', 'factory', 'warehouse', 'workshop', 'stock_exchange',
  ]),
  realGroup('rwCivic', GLOBAL_CIVIC_DESIGNS, CIVIC_REAL),
];

/** The Pride & 400 buildings wave: these nine files hold exactly 400 designs; the gay bar looks come on top. */
export const WAVE_400: Group[] = [
  counted(43, resGroup('homes2', HOMES2_CATALOG, ['house', 'townhouse'])),
  counted(42, resGroup('homes3', HOMES3_CATALOG, ['villa', 'apartment'])),
  counted(43, comGroup('comVenues2', COM_VENUES2_CATALOG, ['market', 'tavern', 'bistro', 'grocer', 'taproom', 'cocktail_bar'])),
  counted(42, comGroup('comOffices3', COM_OFFICES3_CATALOG, ['emporium', 'boutique_arcade', 'department_store', 'showroom', 'bank', 'office_tower', 'business_park', 'data_center'])),
  counted(40, comGroup('indWorks2', IND_WORKS2_CATALOG, ['factory', 'food_plant', 'brewery', 'textile_plant', 'auto_plant', 'pharma_lab'])),
  counted(40, comGroup('indDepots2', IND_DEPOTS2_CATALOG, ['warehouse', 'logistics_hub', 'freight_depot', 'workshop', 'electronics_plant', 'furniture_mill', 'granary'])),
  counted(43, civicGroup('civicLearning2', CIVIC_LEARNING2_CATALOG, ['school', 'high_school', 'academy', 'university', 'library'])),
  counted(42, civicGroup('civicTown2', CIVIC_TOWN2_CATALOG, ['courthouse', 'post_office', 'fire_station', 'police_station', 'hospital', 'train_station'])),
  counted(65, civicGroup('nightVenues2', NIGHT_VENUES2_CATALOG, ['jazz_club', 'izakaya_alley', 'rooftop_bar', 'karaoke_tower', 'pool_hall', 'card_room', 'nightclub', 'loft_apartments', 'gallery_loft', 'craft_market'])),
];
GROUPS.push(...WAVE_400, counted(7, civicGroup('prideVenues', PRIDE_VENUES_CATALOG, ['gay_bar'])));

const ENV = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const ONLY = ENV.CATALOG_ONLY?.split(',').map((s: string) => s.trim()).filter(Boolean);
const ACTIVE = ONLY?.length ? GROUPS.filter((g) => ONLY.includes(g.key)) : GROUPS;
const PER_FILE = 35;


function makeWorld(): WorldState {
  const w = new WorldState('archipelago_realms', 107);
  w.infiniteMana = true;
  for (let y = 30; y < 50; y++) {
    for (let x = 30; x < 50; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
    }
  }
  return w;
}

interface BuildResult {
  verts: number;
  maxNearY: number;
  maxFarY: number;
  maxEmis: number;
  colSum: number;
  outOfLot: number;
  nonFinite: number;
  degen: number;
  overlaps: number;
  strict: number;
  overlapSample: string;
  /** The batches as built, for checks that need the faces themselves. */
  near: GeoBatch[];
}

function buildOnce(w: WorldState, mesh: TerrainMeshCache, item: Item, size: number, lit: boolean, era: number, [tx, ty]: readonly [number, number] = [40, 40], derelict = false): BuildResult {
  const w2 = item.wide ? size * 2 : size;
  const st = item.structures[0];
  const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  for (const bat of Object.values(b)) bat.enableLod();
  const f = new Frame(b, tx + w2 * 0.5, ty + size * 0.5, 0, 0);
  const tile = w.tiles[ty][tx];
  tile.structure = st;
  tile.level = item.skyscraper || size >= 2 ? 3 : 2;
  tile.buildProgress = 100;
  tile.powered = lit;
  tile.roadConnected = lit;
  const lot = {
    t: tile,
    st,
    tx,
    ty,
    w: w2,
    h: size,
    hu: w2 * 0.5,
    hv: size * 0.5,
    y0: 0,
    f,
    era,
    level: tile.level,
    density: item.density ?? (size >= 2 ? 2 : 1),
    style: 'glass',
    theme: item.theme ?? 'auto_era',
    lit: lit ? 0.72 : 0,
    abandoned: derelict,
    damaged: false,
    scorched: false,
    waterSides: [false, false, false, false],
    railSides: [false, false, false, false],
    waterWorld: [false, false, false, false],
    railWorld: [false, false, false, false],
    season: 'Summer',
    r: (salt: number) => hash01(tx * 7 + size, ty * 13 + salt, salt),
    civCol: [0.3, 0.6, 0.9],
    tiles: w.tiles,
    mesh,
    state: w,
  } as unknown as Lot;
  item.fn(lot);
  const near = [b.s, b.e, b.g, b.m, b.s.lodNear!, b.e.lodNear!, b.g.lodNear!, b.m.lodNear!];
  const far = [b.s, b.e, b.g, b.m, b.s.lodFar!, b.e.lodFar!, b.g.lodFar!, b.m.lodFar!];
  const res: BuildResult = { verts: 0, maxNearY: 0, maxFarY: 0, maxEmis: 0, colSum: 0, outOfLot: 0, nonFinite: 0, degen: 0, overlaps: 0, strict: 0, overlapSample: '', near };
  const minX = tx - 0.025;
  const maxX = tx + w2 + 0.025;
  const minZ = ty - 0.025;
  const maxZ = ty + size + 0.025;
  for (const bat of near) {
    res.verts += bat.vertexCount;
    const pos = bat.pos;
    for (let i = 0; i < pos.length; i += 9) {
      const ax = pos[i + 3] - pos[i], ay = pos[i + 4] - pos[i + 1], az = pos[i + 5] - pos[i + 2];
      const bx = pos[i + 6] - pos[i], by = pos[i + 7] - pos[i + 1], bz = pos[i + 8] - pos[i + 2];
      if (Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) <= 1e-8) res.degen++;
    }
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i], y = pos[i + 1], z = pos[i + 2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        res.nonFinite++;
        continue;
      }
      if (x < minX || x > maxX || z < minZ || z > maxZ || y < -1e-5) res.outOfLot++;
      if (y > res.maxNearY) res.maxNearY = y;
    }
    for (let i = 0; i < bat.col.length; i++) res.colSum += bat.col[i];
  }
  for (const bat of far) for (let i = 1; i < bat.pos.length; i += 3) if (bat.pos[i] > res.maxFarY) res.maxFarY = bat.pos[i];
  for (const eb of [b.e, b.e.lodNear!, b.e.lodFar!, b.g, b.g.lodNear!, b.g.lodFar!, b.s, b.m]) {
    for (let i = 0; i < eb.emis.length; i++) if (eb.emis[i] > res.maxEmis) res.maxEmis = eb.emis[i];
  }
  if (lit) {
    const hits = findCoplanarOverlaps([b.s, b.e, b.g, b.m, b.s.lodNear!, b.e.lodNear!, b.g.lodNear!, b.m.lodNear!]);
    res.overlaps = hits.length;
    // the same 2e-5 m2 bar the older variety suites hold their designs to (rciExpansionVariety, realWorldBuildings)
    res.strict = coplanarHits(near, COPLANAR_STRICT);
    if (hits.length) res.overlapSample = JSON.stringify(hits[0]);
  }
  return res;
}

for (const group of ACTIVE) {
  const perFile = group.count ?? PER_FILE;
  describe(`700-design catalog: ${group.key}`, () => {
    const items = group.items();

    it(`has ${perFile} registered designs with unique ids, labels, allowed structures and eras`, () => {
      expect(items.length, `${group.key} registered designs`).toBe(perFile);
      expect(new Set(items.map((i) => i.id)).size, 'unique ids').toBe(items.length);
      expect(new Set(items.map((i) => i.label)).size, 'unique labels').toBe(items.length);
      for (const i of items) {
        expect(i.label.length, `${i.id} label`).toBeGreaterThan(3);
        expect(i.hasStyle, `${i.id} has a style / city / inspiredBy for the inspector`).toBe(true);
        expect(i.minEra >= 1 && i.minEra <= 5 && i.maxEra >= i.minEra && i.maxEra <= 5, `${i.id} era range`).toBe(true);
        expect(i.sizes.length, `${i.id} fits at least one of 1x1, 2x2, 3x3`).toBeGreaterThan(0);
        for (const st of i.structures) {
          expect(group.allowed, `${i.id} structure ${st}`).toContain(st);
          expect(st in BUILDING_BUILDERS, `${i.id} structure ${st} has a base builder`).toBe(true);
        }
      }
    });

    if (group.kind === 'theme') {
      it('has the 8 D1 / 11 D2 / 16 D3 mix and every district lot type resolves to one of its designs', () => {
        expect(items.filter((i) => i.density === 1).length, 'D1').toBe(8);
        expect(items.filter((i) => i.density === 2).length, 'D2').toBe(11);
        expect(items.filter((i) => i.density === 3).length, 'D3').toBe(16);
        for (const i of items) {
          expect(i.theme, `${i.id} theme`).toBe(group.theme);
          expect(i.skyscraper, `${i.id} skyscraper flag matches D3`).toBe(i.density === 3);
        }
        const reached = new Set<string>();
        const probes: Array<[StructureType, number, number]> = [
          ['house', 1, 1], ['market', 1, 1], ['tavern', 1, 1], ['townhouse', 1, 1], ['villa', 1, 1], ['bank', 2, 1],
          ['emporium', 2, 1], ['emporium', 3, 4], ['apartment', 2, 1], ['apartment', 3, 4], ['office_tower', 3, 4],
          // Round-plan towers (Hong Kong, Gulf, Ottoman) only stand on single-tile lots, so tall 1x1 lots are probed too.
          ['apartment', 3, 1], ['office_tower', 3, 1], ['bank', 3, 1], ['emporium', 3, 1],
        ];
        for (const [st, level, area] of probes) {
          for (let y = 0; y < 24; y++) {
            for (let x = 0; x < 24; x++) {
              const side = area >= 4 ? 2 : 1;
              const d = describeExplicitWorldStyleBuilding(st, x, y, side, side, level, group.theme!);
              expect(d, `${group.theme} ${st} level ${level} resolves`).not.toBeNull();
              const hit = items.find((i) => i.label === d!.label);
              if (hit) reached.add(hit.id);
            }
          }
        }
        const missing = items.filter((i) => !reached.has(i.id)).map((i) => i.id);
        expect(missing, 'every theme design is picked by some district lot').toEqual([]);
      });
    } else {
      it('every design is picked by the zoning / civic picker somewhere on a 64x64 map', () => {
        const reached = new Set<string>();
        const want = new Set(items.map((i) => i.id));
        for (const i of items) {
          for (const st of i.structures) {
            for (let y = 0; y < 64 && !reached.has(i.id); y++) {
              for (let x = 0; x < 64 && !reached.has(i.id); x++) {
                const r = (salt: number) => hash01(x, y, salt);
                const era = Math.max(i.minEra, Math.min(i.maxEra, 5));
                let id: string | undefined;
                if (group.kind === 'residential') id = selectResidentialExpansionEntry(st, x, y, era, 'mixed', 'auto_era', r)?.id;
                else if (group.kind === 'comind') id = selectCommercialIndustrialVariantEntry(st, x, y, era, 2, 'mixed', 'auto_era', r)?.name;
                else if (group.kind === 'civic') id = selectCivicStyleEntry(st, x, y, era, 'auto_era', r)?.id;
                else id = selectRealWorldDesign(st, r, i.sizes[i.sizes.length - 1] ** 2, era, 'mixed', 'auto_era', x, y)?.id;
                if (id && want.has(id)) reached.add(id);
              }
            }
          }
        }
        const missing = items.filter((i) => !reached.has(i.id)).map((i) => i.id);
        expect(missing, 'designs no lot on a 64x64 map ever picks').toEqual([]);
      });
    }

    it('builds clean geometry on every footprint, powered and dark, and every design looks different', () => {
      const w = makeWorld();
      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
      const failures: string[] = [];
      const sigs = new Map<string, string>();
      for (const item of items) {
        const eras = [...new Set([Math.max(item.minEra, Math.min(item.maxEra, 5)), item.minEra])];
        for (const size of item.sizes) {
          for (const lit of [true, false]) {
            for (const era of lit && size === item.sizes[0] ? eras : [eras[0]]) {
              const tag = `${item.id} ${size}x${size} ${lit ? 'lit' : 'dark'} era${era}`;
              const r = buildOnce(w, mesh, item, size, lit, era);
              if (r.nonFinite) failures.push(`${tag}: ${r.nonFinite} non-finite vertices`);
              if (r.outOfLot) failures.push(`${tag}: ${r.outOfLot} vertices outside the lot or below ground`);
              if (r.verts <= 60) failures.push(`${tag}: only ${r.verts} vertices`);
              if (r.verts / 3 >= 12000) failures.push(`${tag}: ${Math.round(r.verts / 3)} triangles (budget 12,000)`);
              if (r.maxFarY < r.maxNearY - 0.09) failures.push(`${tag}: far LOD loses the crown (near ${r.maxNearY.toFixed(2)}, far ${r.maxFarY.toFixed(2)})`);
              if (!lit && r.maxEmis > 0) failures.push(`${tag}: emissive ${r.maxEmis} on an unpowered lot`);
              if (lit && r.maxEmis <= 0) failures.push(`${tag}: no emissive at all when powered`);
              if (lit && r.degen) failures.push(`${tag}: ${r.degen} degenerate triangles`);
              if (lit && r.strict) failures.push(`${tag}: ${r.strict} strict z-fight overlaps (coplanar faces over 2e-5 m2; run with CPDBG=1 for positions)`);
              if (lit && r.overlaps) failures.push(`${tag}: ${r.overlaps} coplanar overlaps (z-fighting), e.g. ${r.overlapSample}`);
              if (group.kind === 'theme' && lit && size === 2) {
                if (item.density === 3 && r.maxNearY <= 1.0) failures.push(`${tag}: D3 skyscraper only ${r.maxNearY.toFixed(2)} tall (needs > 1.0)`);
                if (item.density === 1 && r.maxNearY > 0.85) failures.push(`${tag}: D1 building ${r.maxNearY.toFixed(2)} tall (keep D1 under ~0.85)`);
              }
              if (lit && size === item.sizes[Math.min(1, item.sizes.length - 1)] && era === eras[0]) {
                const sig = `${Math.round(r.verts / 3)}|${Math.round(r.maxNearY * 100)}|${Math.round(r.colSum)}`;
                const prev = sigs.get(sig);
                if (prev) failures.push(`${item.id} looks identical to ${prev} (same triangles, height and colours)`);
                else sigs.set(sig, item.id);
              }
            }
          }
        }
      }
      if (failures.length) console.log(`CATALOG_FAILURES ${group.key}\n${failures.join('\n')}`);
      expect(failures).toEqual([]);
    }, 600_000);
  });
}

// The checks above build every design on one lot. Colours, wings and planting vary with the lot, and faces that share a plane
// can fall either side of a rounding edge there, so the Pride & 400 buildings designs are built on other lots too.
const OTHER_LOTS: ReadonlyArray<readonly [number, number, boolean]> = [[36, 44, false], [45, 32, false], [33, 35, false], [41, 38, true]];
/** Overlapping leaves and petals are allowed: they are smaller than this. */
const LEAF_AREA = 4e-4;
const NEW_GROUPS = GROUPS.slice(-(WAVE_400.length + 1));
for (const group of ONLY?.length ? NEW_GROUPS.filter((g) => ONLY.includes(g.key)) : NEW_GROUPS) {
  it(`700-design catalog: ${group.key} stays inside its lot and flicker-free on other lots, also when derelict`, () => {
    const w = makeWorld();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const failures: string[] = [];
    for (const item of group.items()) {
      for (const size of item.sizes) {
        for (const [x, y, derelict] of OTHER_LOTS) {
          const r = buildOnce(w, mesh, item, size, true, Math.max(item.minEra, Math.min(item.maxEra, 5)), [x, y], derelict);
          const tag = `${item.id} ${size}x${size} at ${x},${y}${derelict ? ' derelict' : ''}`;
          if (r.nonFinite) failures.push(`${tag}: ${r.nonFinite} non-finite vertices`);
          if (r.outOfLot) failures.push(`${tag}: ${r.outOfLot} vertices outside the lot or below ground`);
          if (derelict && r.maxEmis > 0) failures.push(`${tag}: emissive ${r.maxEmis} on a derelict lot`);
          // measured from the lot's own middle, so that the distance to the map's corner does not blur the planes
          for (const bat of r.near) {
            for (let i = 0; i < bat.pos.length; i += 3) {
              bat.pos[i] -= x + size / 2;
              bat.pos[i + 2] -= y + size / 2;
            }
          }
          const hits = coplanarHits(r.near, LEAF_AREA, true);
          if (hits) failures.push(`${tag}: ${hits} faces share a plane (CPDBG=1 for positions)`);
        }
      }
    }
    expect(failures).toEqual([]);
  }, 600_000);
}

describe('700-design catalog: ids are unique across every pool', () => {
  it('the Pride & 400 buildings wave adds exactly 400 building designs', () => {
    expect(WAVE_400.reduce((n, g) => n + (g.count ?? 0), 0)).toBe(400);
  });

  it('no id collides with an existing design', () => {
    const dup = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) !== i);
    expect(dup(WORLD_STYLE_BUILDERS.map((e) => e.name))).toEqual([]);
    expect(dup(RESIDENTIAL_EXPANSION_VARIANTS.map((e) => e.id))).toEqual([]);
    expect(dup(COMMERCIAL_INDUSTRIAL_VARIANTS.map((e) => e.name))).toEqual([]);
    expect(dup(CIVIC_STYLE_VARIANTS.map((e) => e.id))).toEqual([]);
    expect(dup(REAL_WORLD_DESIGNS.map((e) => e.id))).toEqual([]);
  });
});
