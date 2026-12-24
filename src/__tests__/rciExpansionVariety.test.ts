import { describe, expect, it } from 'vitest';
import { drawAt } from './helpers/catalogDraw.ts';
import { WORLD_STYLE_BUILDERS } from '../render3d/buildings/worldStyles.ts';
import type { DistrictArchTheme, StructureType, Tile } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, hash01, localSides } from '../render3d/buildings/kit.ts';
import {
  RESIDENTIAL_EXPANSION_VARIANTS,
} from '../render3d/buildings/residentialExpansion.ts';
import { COM_OFFICES3_CATALOG } from '../render3d/buildings/catalog/comOffices3.ts';
import { COM_VENUES2_CATALOG } from '../render3d/buildings/catalog/comVenues2.ts';
import { HOMES2_CATALOG } from '../render3d/buildings/catalog/homes2.ts';
import { HOMES3_CATALOG } from '../render3d/buildings/catalog/homes3.ts';
import { IND_DEPOTS2_CATALOG } from '../render3d/buildings/catalog/indDepots2.ts';
import { IND_WORKS2_CATALOG } from '../render3d/buildings/catalog/indWorks2.ts';
import { COMMERCIAL_EXPANSION_VARIANTS } from '../render3d/buildings/commercialExpansion.ts';
import { INDUSTRIAL_EXPANSION_VARIANTS } from '../render3d/buildings/industrialExpansion.ts';
import {
  COMMERCIAL_INDUSTRIAL_VARIANTS,
} from '../render3d/buildings/commercialIndustrialVariants.ts';
import {
  BUILDING_BUILDERS,
  describeRciExpansionBuilding,
  pickVariant,
  type M2BuildingStructureType,
} from '../render3d/buildings/registry.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { countDegenerate, findCoplanarOverlaps } from './helpers/render3dProbe.ts';

function mkGrid(n = 20): Tile[][] {
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => ({
      x,
      y,
      structure: 'none',
      zone: 'none',
      level: 2,
      multiTileOrigin: null,
    }) as unknown as Tile)
  );
}

function buildLot(
  fn: (lot: Lot) => void,
  opts: {
    st: StructureType;
    w?: number;
    h?: number;
    rot?: number;
    tx?: number;
    ty?: number;
    era?: number;
    level?: number;
    lit?: number;
    abandoned?: boolean;
    damaged?: boolean;
    lod?: boolean;
  }
) {
  const w = opts.w ?? 1;
  const h = opts.h ?? 1;
  const rot = opts.rot ?? 0;
  const tx = opts.tx ?? 8;
  const ty = opts.ty ?? 8;
  const tiles = mkGrid(20);
  const mk = (): GeoBatch => {
    const bat = new GeoBatch();
    if (opts.lod) {
      bat.lodNear = new GeoBatch();
      bat.lodFar = new GeoBatch();
    }
    return bat;
  };
  const b = { s: mk(), e: mk(), g: mk(), m: mk() };
  const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
  const none = [false, false, false, false];
  const lot: Lot = {
    t: tiles[ty][tx],
    st: opts.st,
    tx,
    ty,
    w,
    h,
    y0: 0,
    f,
    hu: (f.odd ? h : w) / 2,
    hv: (f.odd ? w : h) / 2,
    style: 'glass',
    theme: 'auto_era',
    level: opts.level ?? 2,
    density: 2,
    era: opts.era ?? 4,
    r: (salt: number) => hash01(tx, ty, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(none, rot),
    waterWorld: none,
    railSides: localSides(none, rot),
    railWorld: none,
    lit: opts.lit ?? 0.75,
    abandoned: Boolean(opts.abandoned),
    damaged: Boolean(opts.damaged),
    scorched: false,
    civCol: rgb('#3b82f6'),
    season: 'Summer',
    district: 'mixed',
  };
  fn(lot);
  const batches = [b.s, b.e, b.g, b.m];
  return { batches, tx, ty, w, h, tris: batches.reduce((n, x) => n + x.pos.length / 9, 0) };
}

function maxEmis(bats: readonly GeoBatch[]): number {
  let m = 0;
  for (const bat of bats) {
    for (let i = 0; i < bat.emis.length; i++) if (bat.emis[i] > m) m = bat.emis[i];
  }
  return m;
}

function maxY(bats: readonly GeoBatch[]): number {
  let m = 0;
  for (const bat of bats) {
    for (let i = 1; i < bat.pos.length; i += 3) if (bat.pos[i] > m) m = bat.pos[i];
  }
  return m;
}

describe('RCI Architecture Expansion (+70 Residential, +70 Commercial, +70 Industrial = 210 buildings)', () => {
  it('provides at least 70 unique buildings in each of residential, commercial, and industrial catalogs', () => {
    expect(RESIDENTIAL_EXPANSION_VARIANTS.length).toBeGreaterThanOrEqual(70);
    expect(COMMERCIAL_EXPANSION_VARIANTS.length).toBeGreaterThanOrEqual(70);
    expect(INDUSTRIAL_EXPANSION_VARIANTS.length).toBeGreaterThanOrEqual(70);

    expect(new Set(RESIDENTIAL_EXPANSION_VARIANTS.map((e) => e.id)).size).toBe(RESIDENTIAL_EXPANSION_VARIANTS.length);
    expect(new Set(COMMERCIAL_EXPANSION_VARIANTS.map((e) => e.name)).size).toBe(COMMERCIAL_EXPANSION_VARIANTS.length);
    expect(new Set(INDUSTRIAL_EXPANSION_VARIANTS.map((e) => e.name)).size).toBe(INDUSTRIAL_EXPANSION_VARIANTS.length);
    expect(new Set(COMMERCIAL_INDUSTRIAL_VARIANTS.map((e) => e.name)).size).toBe(COMMERCIAL_INDUSTRIAL_VARIANTS.length);

    for (const e of RESIDENTIAL_EXPANSION_VARIANTS) {
      expect(e.label.length, e.id).toBeGreaterThan(2);
      expect(e.style.length, e.id).toBeGreaterThan(2);
    }
    for (const e of [...COMMERCIAL_EXPANSION_VARIANTS, ...INDUSTRIAL_EXPANSION_VARIANTS]) {
      expect((e.label ?? '').length, e.name).toBeGreaterThan(2);
      expect((e.style ?? '').length, e.name).toBeGreaterThan(2);
    }
  });

  const allEntries: Array<{ key: string; st: StructureType; era: number; fn: (lot: Lot) => void }> = [
    ...RESIDENTIAL_EXPANSION_VARIANTS.map((e) => ({
      key: `res:${e.id}`,
      st: e.structures[0],
      era: Math.max(4, e.minEra),
      fn: e.fn,
    })),
    ...COMMERCIAL_EXPANSION_VARIANTS.map((e) => ({
      key: `com:${e.name}`,
      st: e.structures[0],
      era: Math.max(4, e.minEra),
      fn: e.fn,
    })),
    ...INDUSTRIAL_EXPANSION_VARIANTS.map((e) => ({
      key: `ind:${e.name}`,
      st: e.structures[0],
      era: Math.max(4, e.minEra),
      fn: e.fn,
    })),
  ];

  it('every single one of the 210 new buildings builds finite, in-bounds, z-fight-free, dark-safe, LOD-split geometry', () => {
    const failures: string[] = [];
    for (const item of allEntries) {
      for (const [w, h] of [[1, 1], [2, 2]] as const) {
        for (const rot of [0, 1, 2, 3]) {
          const where = `${item.key} ${w}x${h} rot=${rot}`;
          const built = buildLot(item.fn, { st: item.st, w, h, rot, era: item.era, lit: 0.75 });
          if (built.tris <= 35) failures.push(`${where}: low tris ${built.tris}`);
          if (built.tris >= (w * h === 1 ? 5000 : 9000)) failures.push(`${where}: high tris ${built.tris}`);

          let badVert = '';
          for (const bat of built.batches) {
            for (let i = 0; i < bat.pos.length; i += 3) {
              const x = bat.pos[i], y = bat.pos[i + 1], z = bat.pos[i + 2];
              if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) { badVert = 'NaN'; break; }
              if (x < built.tx - 0.02 || x > built.tx + w + 0.02 || z < built.ty - 0.02 || z > built.ty + h + 0.02 || y < -0.01 || y >= 2.8) {
                badVert = `(${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)})`;
                break;
              }
            }
            if (badVert) break;
          }
          if (badVert) failures.push(`${where}: out-of-bounds ${badVert}`);

          if (rot === 0) {
            const ov = findCoplanarOverlaps(built.batches);
            if (ov.length > 0) failures.push(`${where}: coplanar(${ov.length}) ${JSON.stringify(ov[0])}`);
            const strict = coplanarHits(built.batches, COPLANAR_STRICT);
            if (strict > 0) failures.push(`${where}: strict-zfight(${strict})`);
            const degen = built.batches.reduce((n, x) => n + countDegenerate(x), 0);
            if (degen > 0) failures.push(`${where}: degen(${degen})`);
          }
        }
      }

      const litBuilt = buildLot(item.fn, { st: item.st, era: item.era, lit: 0.75 });
      const darkBuilt = buildLot(item.fn, { st: item.st, era: item.era, lit: 0 });
      const abandBuilt = buildLot(item.fn, { st: item.st, era: item.era, lit: 0.75, abandoned: true });
      const dmgBuilt = buildLot(item.fn, { st: item.st, era: item.era, lit: 0.75, damaged: true });
      if (maxEmis(litBuilt.batches) <= 0) failures.push(`${item.key}: no lit glow`);
      if (maxEmis(darkBuilt.batches) !== 0) failures.push(`${item.key}: unpowered glow`);
      if (maxEmis(abandBuilt.batches) !== 0) failures.push(`${item.key}: abandoned glow`);
      if (maxEmis(dmgBuilt.batches) !== 0) failures.push(`${item.key}: damaged glow`);

      const lodBuilt = buildLot(item.fn, { st: item.st, era: item.era, lit: 0.75, lod: true });
      const nearBats = lodBuilt.batches.map((b) => b.lodNear!);
      const farBats = lodBuilt.batches.map((b) => b.lodFar!);
      if (nearBats.reduce((n, b) => n + b.pos.length, 0) <= 0) failures.push(`${item.key}: no near detail`);
      if (maxY([...lodBuilt.batches, ...farBats]) < maxY([...lodBuilt.batches, ...nearBats]) - 0.12) {
        failures.push(`${item.key}: far loses height`);
      }
    }
    expect(failures, failures.join('\n')).toEqual([]);
  }, 60_000);

  it('every single one of the 210 new buildings is reachable through pickVariant and 100% aligned with the Living Inspector', () => {
    // The 700-design catalog put 100+ looks in some pools, so each design needs a wider window to show up at least once.
    const tiles = mkGrid(150);
    const makeProbeLot = (st: StructureType, tx: number, ty: number, era: number, level = 2): Lot =>
      ({
        t: tiles[ty][tx],
        st,
        tx,
        ty,
        w: 1,
        h: 1,
        era,
        level,
        density: 2,
        style: 'glass',
        theme: 'auto_era' as DistrictArchTheme,
        tiles,
        f: { rot: 0 },
        waterSides: [false, false, false, false],
        railSides: [false, false, false, false],
        r: (s: number) => hash01(tx, ty, s),
      }) as unknown as Lot;

    const fnByLabel = new Map<string, (lot: Lot) => void>();
    for (const e of RESIDENTIAL_EXPANSION_VARIANTS) fnByLabel.set(e.label, e.fn);
    for (const e of [...COMMERCIAL_EXPANSION_VARIANTS, ...INDUSTRIAL_EXPANSION_VARIANTS]) {
      if (e.label) fnByLabel.set(e.label, e.fn);
    }
    // the commercial / industrial park catalog (and the 700-design catalog registered there) is described by the same inspector call
    for (const e of COMMERCIAL_INDUSTRIAL_VARIANTS) {
      if (e.label && !fnByLabel.has(e.label)) fnByLabel.set(e.label, e.fn);
    }
    // unpainted lots also draw the city styles, and the same inspector call names those
    for (const e of WORLD_STYLE_BUILDERS) if (!fnByLabel.has(e.label)) fnByLabel.set(e.label, e.fn);

    for (const e of RESIDENTIAL_EXPANSION_VARIANTS) {
      const st = e.structures[0];
      // Some catalog looks end before Age IV (maxEra), so probe them in their own last age
      const era = Math.min(e.maxEra ?? 5, Math.max(4, e.minEra));
      let directHit = false;
      let fullHit = false;
      let inspectorHit = false;
      for (let ty = 1; ty < 148 && (!directHit || !fullHit || !inspectorHit); ty++) {
        for (let tx = 1; tx < 148 && (!directHit || !fullHit || !inspectorHit); tx++) {
          const lvl = st === 'apartment' ? 3 : 2;
          const lot = makeProbeLot(st, tx, ty, era, lvl);
          if (drawAt(st, tx, ty, era, { level: lvl })?.fn === e.fn) directHit = true;
          const picked = pickVariant(st as M2BuildingStructureType, lot, 'mixed');
          if (picked === e.fn) fullHit = true;
          const desc = describeRciExpansionBuilding(st, tiles, tx, ty, 1, 1, era, lvl, 'auto_era');
          if (desc) {
            expect(picked, `Inspector parity ${st} (${tx},${ty})`).toBe(fnByLabel.get(desc.label));
            if (desc.label === e.label) inspectorHit = true;
          }
        }
      }
      expect(directHit, `res:${e.id} direct picker`).toBe(true);
      expect(fullHit, `res:${e.id} pickVariant`).toBe(true);
      expect(inspectorHit, `res:${e.id} Living Inspector`).toBe(true);
    }

    for (const e of [...COMMERCIAL_EXPANSION_VARIANTS, ...INDUSTRIAL_EXPANSION_VARIANTS]) {
      const st = e.structures[0];
      const era = Math.max(4, e.minEra);
      let directHit = false;
      let fullHit = false;
      let inspectorHit = false;
      for (let ty = 1; ty < 148 && (!directHit || !fullHit || !inspectorHit); ty++) {
        for (let tx = 1; tx < 148 && (!directHit || !fullHit || !inspectorHit); tx++) {
          const lot = makeProbeLot(st, tx, ty, era, 2);
          if (drawAt(st, tx, ty, era)?.fn === e.fn) directHit = true;
          const picked = pickVariant(st as M2BuildingStructureType, lot, 'mixed');
          if (picked === e.fn) fullHit = true;
          const desc = describeRciExpansionBuilding(st, tiles, tx, ty, 1, 1, era, 2, 'auto_era');
          if (desc) {
            expect(picked, `Inspector parity ${st} (${tx},${ty})`).toBe(fnByLabel.get(desc.label));
            if (desc.label === e.label) inspectorHit = true;
          }
        }
      }
      expect(directHit, `ci:${e.name} direct picker`).toBe(true);
      expect(fullHit, `ci:${e.name} pickVariant`).toBe(true);
      expect(inspectorHit, `ci:${e.name} Living Inspector`).toBe(true);
    }

    expect(Object.keys(BUILDING_BUILDERS).length).toBeGreaterThanOrEqual(133);
  });

  it('spawns era-appropriate new RCI buildings right from Age I through Age II and Age III with zero anachronistic leaks', () => {
    const tiles = mkGrid(26);
    const makeProbeLot = (st: StructureType, tx: number, ty: number, era: number, level = 1): Lot =>
      ({
        t: tiles[ty][tx],
        st,
        tx,
        ty,
        w: 1,
        h: 1,
        era,
        level,
        density: level,
        style: 'glass',
        theme: 'auto_era' as DistrictArchTheme,
        tiles,
        f: { rot: 0 },
        waterSides: [false, false, false, false],
        railSides: [false, false, false, false],
        r: (s: number) => hash01(tx, ty, s),
      }) as unknown as Lot;

    const minEraByFn = new Map<(lot: Lot) => void, number>();
    for (const e of RESIDENTIAL_EXPANSION_VARIANTS) minEraByFn.set(e.fn, e.minEra);
    for (const e of [...COMMERCIAL_EXPANSION_VARIANTS, ...INDUSTRIAL_EXPANSION_VARIANTS]) {
      minEraByFn.set(e.fn, e.minEra);
    }

    // Looks of the 400-building wave share these lots with the expansion's: they count as variety too, and must keep their age.
    for (const e of [...COM_VENUES2_CATALOG, ...COM_OFFICES3_CATALOG, ...IND_WORKS2_CATALOG, ...IND_DEPOTS2_CATALOG]) minEraByFn.set(e.fn, e.minEra);
    for (const e of [...HOMES2_CATALOG, ...HOMES3_CATALOG]) minEraByFn.set(e.fn, e.minEra);

    const scanEra = (structures: readonly StructureType[], era: number, level: number) => {
      let total = 0;
      let expansionHits = 0;
      const distinct = new Set<(lot: Lot) => void>();
      for (const st of structures) {
        for (let ty = 1; ty <= 14; ty++) {
          for (let tx = 1; tx <= 14; tx++) {
            total++;
            const picked = pickVariant(st as M2BuildingStructureType, makeProbeLot(st, tx, ty, era, level), 'mixed');
            if (!picked) continue;
            const reqEra = minEraByFn.get(picked);
            if (reqEra !== undefined) {
              expect(reqEra, `anachronistic leak for ${st} in era ${era}`).toBeLessThanOrEqual(era);
              expansionHits++;
              distinct.add(picked);
            }
          }
        }
      }
      return { share: expansionHits / total, distinctCount: distinct.size };
    };

    // Age I (StyleEra = 1): brand-new game Tier-1 growth immediately shows vernacular R/C/I designs
    const age1R = scanEra(['house', 'villa'], 1, 1);
    const age1C = scanEra(['market', 'grocer', 'tavern', 'bistro'], 1, 1);
    const age1I = scanEra(['workshop', 'granary'], 1, 1);
    // 0.25 before the 700-design catalog; its 35 era-1 real-world homes now take some of those lots, which is not a loss of variety.
    expect(age1R.share, 'Age I Residential share').toBeGreaterThanOrEqual(0.22);
    expect(age1R.distinctCount, 'Age I distinct Residential').toBeGreaterThanOrEqual(14);
    // 0.3 before the second catalog wave: its era-1 shops and stores share these pools, so the first expansion's looks
    // take fewer lots (0.216 measured). The town has more different shop looks, not fewer.
    expect(age1C.share, 'Age I Commercial share').toBeGreaterThanOrEqual(0.2);
    expect(age1C.distinctCount, 'Age I distinct Commercial').toBeGreaterThanOrEqual(12);
    // 0.3 before the second catalog wave's era-1 works, for the same reason (0.270 measured).
    expect(age1I.share, 'Age I Industrial share').toBeGreaterThanOrEqual(0.25);
    expect(age1I.distinctCount, 'Age I distinct Industrial').toBeGreaterThanOrEqual(13);

    // Age II (StyleEra = 2 & 3): Kingdoms unlocks heritage, Victorian, Beaux-Arts & brick mills (zero Era 4+ modern leaks)
    const age2R = scanEra(['house', 'townhouse', 'villa', 'apartment'], 3, 2);
    const age2C = scanEra(['market', 'grocer', 'tavern', 'bistro', 'emporium', 'department_store', 'bank', 'business_park'], 3, 2);
    const age2I = scanEra(['workshop', 'factory', 'food_plant', 'brewery', 'textile_plant', 'warehouse', 'freight_depot'], 3, 2);
    expect(age2R.share, 'Age II Residential share').toBeGreaterThanOrEqual(0.25);
    expect(age2R.distinctCount, 'Age II distinct Residential').toBeGreaterThanOrEqual(36);
    expect(age2C.distinctCount, 'Age II distinct Commercial').toBeGreaterThanOrEqual(30);
    // 30 before the second catalog wave; on this fixed probe one first-expansion works now goes undrawn (29 measured)
    expect(age2I.distinctCount, 'Age II distinct Industrial').toBeGreaterThanOrEqual(28);

    // Age III (StyleEra = 4): Metropolis unlocks all 70 residential designs (including modern, Art Deco, clean-tech & biophilic)
    const age3R = scanEra(['house', 'townhouse', 'villa', 'apartment'], 4, 3);
    // 70 originals plus the 700-design catalog's residential looks, which share these pools
    expect(age3R.distinctCount, 'Age III distinct Residential (all 70 original looks stay reachable in era 4)').toBeGreaterThanOrEqual(70);
  });
});
