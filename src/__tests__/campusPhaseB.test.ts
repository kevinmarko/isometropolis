import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  CAMPUS_TIER_EFFECTS,
  campusOfficeDesirabilityPct,
  campusSynergyInspectorText,
  campusTransitRidershipMult,
  evaluateCampusSynergy,
} from '../sim/campusSynergy.ts';
import { computeDesirability } from '../sim/desirability.ts';
import { getStationLoad, tileHousingCapacity } from '../sim/serviceCapacity.ts';
import { PedestrianManager } from '../render3d/dynamic/pedestrians.ts';
import { setCivicVariantOverride } from '../render3d/buildings/civicKit.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import type { GeoBatch } from '../render3d/geoKit.ts';
import type { StructureType, Tile } from '../types.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, resetPatch } from './helpers/render3dProbe.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

/** Vertices of a built chunk outside the lot [OX, OX + w] x [OY, OY + h] by more than 0.02 (the lot-bounds guard). */
function outsideLot(b: { solid: GeoBatch; emissive: GeoBatch; glass: GeoBatch; metal: GeoBatch }, w: number, h: number): number {
  let n = 0;
  for (const g of [b.solid, b.emissive, b.glass, b.metal]) {
    const pos = g.pos as ArrayLike<number>;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i];
      const z = pos[i + 2];
      if (x < OX - 0.02 || x > OX + w + 0.02 || z < OY - 0.02 || z > OY + h + 0.02) n++;
    }
  }
  return n;
}

type CampusKind = 'university' | 'library' | 'campus_dorm' | 'science_hall' | 'campus_quad' | 'campus_field';

function setup(): { world: WorldState; civId: number } {
  const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.gold = 99999;
  resetPatch(world);
  for (let y = OY - 2; y <= OY + 12; y++) {
    for (let x = OX - 2; x <= OX + 14; x++) world.tiles[y][x].ownerCivId = civ.id;
  }
  return { world, civId: civ.id };
}

/** A finished 1x1 campus building placed straight onto a tile. */
function put(world: WorldState, x: number, y: number, st: StructureType, level = 1): Tile {
  const t = world.tiles[y][x];
  t.structure = st;
  t.structureEra = 2;
  t.buildProgress = 100;
  t.level = level as Tile['level'];
  t.powered = true;
  return t;
}

function campus(world: WorldState, kinds: CampusKind[], at = OX): Tile[] {
  // two rows of 1x1 lots two tiles apart, all inside one cluster radius
  return kinds.map((k, i) => put(world, at + (i % 3) * 2, OY + Math.floor(i / 3) * 2, k));
}

describe('campus synergy tiers (evaluateCampusSynergy)', () => {
  it('rates Tier I, II and III from distinct campus types with the plan effects', () => {
    const { world } = setup();
    const t1 = campus(world, ['university', 'campus_quad']);
    const e1 = evaluateCampusSynergy(t1);
    expect(e1.summary.tier).toBe(1);
    expect(e1.summary.eduCapacityMult).toBe(1.15);
    expect(e1.summary.eduReachMult).toBe(1.15);
    expect(e1.summary.loreMult).toBe(1.2);
    expect(e1.summary.scholarBonusPct).toBe(0);

    const { world: w2 } = setup();
    const t2 = campus(w2, ['university', 'campus_quad', 'library']);
    const e2 = evaluateCampusSynergy(t2);
    expect(e2.summary.tier).toBe(2);
    expect(e2.summary.eduCapacityMult).toBe(1.25);
    expect(e2.summary.loreMult).toBe(1.35);
    expect(e2.summary.scholarBonusPct).toBe(10);
    expect(e2.summary.landValueBonus).toBe(8);

    const { world: w3 } = setup();
    const t3 = campus(w3, ['university', 'library', 'campus_dorm', 'science_hall', 'campus_field']);
    const e3 = evaluateCampusSynergy(t3);
    expect(e3.summary.tier).toBe(3);
    expect(e3.summary.eduCapacityMult).toBe(1.35);
    expect(e3.summary.eduReachMult).toBe(1.35);
    expect(e3.summary.loreMult).toBe(1.5);
    expect(e3.summary.officeDesirabilityPct).toBe(15);
    expect(e3.summary.transitRidershipPct).toBeGreaterThan(0);
    expect(e3.techZones.length).toBe(1);
    // A Quad also completes Tier III in place of the Field
    const { world: w4 } = setup();
    expect(evaluateCampusSynergy(campus(w4, ['university', 'library', 'campus_dorm', 'science_hall', 'campus_quad'])).summary.tier).toBe(3);
    // Four types without the full set stays Tier II
    const { world: w5 } = setup();
    expect(evaluateCampusSynergy(campus(w5, ['university', 'library', 'campus_dorm', 'campus_quad'])).summary.tier).toBe(2);
    expect(CAMPUS_TIER_EFFECTS[3].eduCapacityMult).toBe(1.35);
  });

  it('clusters around each university: a far-away university does not borrow another campus', () => {
    const { world } = setup();
    const near = campus(world, ['university', 'library', 'campus_dorm', 'science_hall', 'campus_field'], OX);
    const far = put(world, OX + 40, OY, 'university');
    world.tiles[OY][OX + 40].ownerCivId = world.getChosenCiv().id;
    const ev = evaluateCampusSynergy([...near, far]);
    expect(ev.summary.tier).toBe(3);
    expect(ev.tileTier.get(far)).toBe(0);
    expect(ev.tileTier.get(near[0])).toBe(3);
    expect(ev.clusters.length).toBe(2);
  });

  it('boosts the education capacity of campus stations, and only theirs', () => {
    const { world } = setup();
    const uni = put(world, OX, OY, 'university');
    evaluateCitySystems(world);
    const alone = getStationLoad(world, OX, OY)!;
    expect(alone).toBeDefined();
    put(world, OX + 2, OY, 'library');
    put(world, OX + 4, OY, 'campus_quad');
    evaluateCitySystems(world);
    expect(world.getChosenCiv().campusSynergy?.tier).toBe(2);
    const synergy = getStationLoad(world, OX, OY)!;
    expect(synergy.capacity / alone.capacity).toBeCloseTo(1.25, 2);
    expect(uni.structure).toBe('university');
  });

  it('adds scholars from libraries and science halls and the tier bonus to graduation', () => {
    const readScholars = (kinds: CampusKind[]): number => {
      const { world } = setup();
      const civ = world.getChosenCiv();
      civ.population = 900;
      campus(world, kinds);
      evaluateCitySystems(world);
      return civ.workforce?.scholarsEngineers ?? 0;
    };
    const none = readScholars([]);
    const lib = readScholars(['library']);
    expect(lib).toBeGreaterThanOrEqual(none);
    const solo = readScholars(['university']);
    const tier2 = readScholars(['university', 'library', 'campus_quad']);
    expect(tier2).toBeGreaterThan(solo);
  });

  it('Tier III lifts commercial desirability near the University and student transit ridership', () => {
    const { world, civId } = setup();
    campus(world, ['university', 'library', 'campus_dorm', 'science_hall', 'campus_field']);
    evaluateCitySystems(world);
    expect(world.getChosenCiv().campusSynergy?.tier).toBe(3);
    const nearX = OX + 3;
    const nearY = OY + 5;
    expect(campusOfficeDesirabilityPct(world.tiles, nearX, nearY, civId)).toBe(15);
    expect(campusOfficeDesirabilityPct(world.tiles, OX + 40, OY, civId)).toBe(0);
    const t = world.tiles[nearY][nearX];
    t.zone = 'commercial';
    const withCampus = computeDesirability(world, t, 'commercial');
    expect(withCampus.factors.some((f) => f.key === 'campus' && f.points > 0)).toBe(true);
    const line = { civId, mode: 'bus' as const, from: { x: OX + 5, y: OY + 5 }, to: { x: OX + 30, y: OY + 5 }, stops: [] };
    expect(campusTransitRidershipMult(world.tiles, line)).toBeCloseTo(1.12, 5);
    const farLine = { ...line, from: { x: OX + 60, y: OY + 60 }, to: { x: OX + 70, y: OY + 60 } };
    expect(campusTransitRidershipMult(world.tiles, farLine)).toBe(1);
    expect(campusTransitRidershipMult(world.tiles, { ...line, mode: 'ferry' as const })).toBe(1);
  });

  it('shows the effects in the Inspector text and survives a district + save/load round trip', () => {
    const { world } = setup();
    const civ = world.getChosenCiv();
    const dist = world.createDistrict(civ.id, 'Ivory Commons');
    expect(world.setDistrictSpecialization(dist.id, 'university_campus')).toBe(true);
    for (let y = OY - 1; y <= OY + 2; y++) for (let x = OX - 1; x <= OX + 12; x++) world.tiles[y][x].districtId = dist.id;
    campus(world, ['university', 'library', 'campus_dorm', 'science_hall', 'campus_quad']);
    evaluateCitySystems(world);
    const text = campusSynergyInspectorText(civ.campusSynergy!);
    expect(text).toContain('Tier III');
    expect(text).toContain('Edu +35% cap & reach');
    expect(text).toContain('Lore +50%');
    expect(text).toContain('+8 LV');
    expect(text).toContain('+15% office demand');

    const reloaded = WorldState.deserialize(world.serialize());
    const d2 = reloaded.districts.find((d) => d.id === dist.id);
    expect(d2?.specialization).toBe('university_campus');
    evaluateCitySystems(reloaded);
    const rc = reloaded.getChosenCiv();
    expect(rc.campusSynergy?.tier).toBe(3);
    expect(rc.campusSynergy?.loreMult).toBe(1.5);
    expect(campusSynergyInspectorText(rc.campusSynergy!)).toBe(text);
    // the district text no longer promises effects that are not there
    expect(d2?.name).toBe('Ivory Commons');
  });
});

describe('campus dorm, quad and field levels', () => {
  it('upgrade Lv1 to Lv4 for gold, and dorm housing grows with level and lot size', () => {
    const { world } = setup();
    const civ = world.getChosenCiv();
    for (const [i, st] of (['campus_dorm', 'campus_quad', 'campus_field'] as const).entries()) {
      const x = OX + i * 2;
      put(world, x, OY, st);
      const gold0 = civ.gold;
      world.infiniteMana = false;
      for (let next = 2; next <= 4; next++) {
        const res = world.upgradeServiceBuilding(x, OY);
        expect(res.ok, `${st} -> Lv ${next}`).toBe(true);
        expect(world.tiles[OY][x].level).toBe(next);
      }
      expect(civ.gold).toBeLessThan(gold0);
      expect(world.upgradeServiceBuilding(x, OY).ok).toBe(false);
      world.infiniteMana = true;
    }
    const dorm = world.tiles[OY][OX];
    dorm.level = 1;
    const h1 = tileHousingCapacity(dorm);
    dorm.level = 4;
    const h4 = tileHousingCapacity(dorm);
    expect(h4).toBeGreaterThan(h1);
    // 2x2 dorm of the same level houses far more than a 1x1
    const big = world.tiles[OY + 4][OX];
    big.structure = 'campus_dorm';
    big.buildProgress = 100;
    big.level = 4;
    big.ownerCivId = civ.id;
    big.multiTileOrigin = { x: OX, y: OY + 4 };
    big.multiTileSize = { w: 2, h: 2 };
    expect(tileHousingCapacity(big)).toBeGreaterThan(h4 * 2);
  });

  // One test per building and lot size (each still checks all four levels): together they ran past the time limit on a
  // busy machine
  const renderCases = (['campus_dorm', 'campus_quad', 'campus_field'] as const).flatMap((st) => [1, 2, 3].map((size) => ({ st, size })));
  it.each(renderCases)('$st at lot size $size renders at every level without overlaps, escapes or glow when unlit', ({ st, size }) => {
    const mesh = getTerrainMeshCache();
    for (const level of [1, 2, 3, 4]) {
      const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
      resetPatch(world);
      for (let dy = 0; dy < size; dy++) {
        for (let dx = 0; dx < size; dx++) {
          const t = world.tiles[OY + dy][OX + dx];
          t.structure = st;
          t.structureEra = 3;
          t.buildProgress = 100;
          t.powered = true;
          t.level = level as Tile['level'];
          t.multiTileOrigin = size > 1 ? { x: OX, y: OY } : null;
          t.multiTileSize = size > 1 ? { w: size, h: size } : null;
        }
      }
      const tag = `${st} ${size}x${size} Lv${level}`;
      const lit = build(world, mesh);
      expect(outsideLot(lit, size, size), `${tag} escapes the lot`).toBe(0);
      expect(findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal]), tag).toEqual([]);
      for (const b of [lit.solid, lit.emissive, lit.glass, lit.metal]) expect(countDegenerate(b), tag).toBe(0);
      for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) world.tiles[OY + dy][OX + dx].powered = false;
      expect(maxEmis(build(world, mesh)), `dark ${tag}`).toBe(0);
    }
  });
});

describe('Gothic university quadrangle (3x3 / 4x4)', () => {
  it('composes arcades, quoins, portico and gatehouses cleanly in the forced Gothic variant', () => {
    const mesh = getTerrainMeshCache();
    try {
      for (const size of [2, 3, 4]) {
        const buildFor = (variant: number): { tris: number; clean: boolean; dark: number } => {
          setCivicVariantOverride(variant);
          const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
          resetPatch(world);
          for (let dy = 0; dy < size; dy++) {
            for (let dx = 0; dx < size; dx++) {
              const t = world.tiles[OY + dy][OX + dx];
              t.structure = 'university';
              t.structureEra = 3;
              t.buildProgress = 100;
              t.powered = true;
              t.level = 3;
              t.multiTileOrigin = { x: OX, y: OY };
              t.multiTileSize = { w: size, h: size };
            }
          }
          const lit = build(world, mesh);
          expect(outsideLot(lit, size, size), `variant ${variant} ${size}x${size} escapes the lot`).toBe(0);
          const overlaps = findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal]);
          const degen = [lit.solid, lit.emissive, lit.glass, lit.metal].reduce((n, b) => n + countDegenerate(b), 0);
          for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) world.tiles[OY + dy][OX + dx].powered = false;
          const dark = maxEmis(build(world, mesh));
          return { tris: lit.solid.pos.length / 9, clean: overlaps.length === 0 && degen === 0, dark };
        };
        const gothic = buildFor(1);
        expect(gothic.clean, `gothic ${size}x${size} overlaps/degenerate`).toBe(true);
        expect(gothic.dark, `gothic ${size}x${size} dark emissive`).toBe(0);
        const classical = buildFor(0);
        expect(classical.clean, `classical ${size}x${size}`).toBe(true);
        expect(gothic.tris, `gothic ${size}x${size} has geometry`).toBeGreaterThan(300);
      }
    } finally {
      setCivicVariantOverride(null);
    }
  });

  it('composes the modern research university (era 4+, variant 2) cleanly across 2x2..4x4 lots', () => {
    const mesh = getTerrainMeshCache();
    try {
      setCivicVariantOverride(2);
      for (const size of [2, 3, 4]) {
        const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
        resetPatch(world);
        for (let dy = 0; dy < size; dy++) {
          for (let dx = 0; dx < size; dx++) {
            const t = world.tiles[OY + dy][OX + dx];
            t.structure = 'university';
            t.structureEra = 3;
            t.buildProgress = 100;
            t.powered = true;
            t.level = 3;
            t.multiTileOrigin = { x: OX, y: OY };
            t.multiTileSize = { w: size, h: size };
          }
        }
        const lit = build(world, mesh);
        expect(outsideLot(lit, size, size), `modern uni ${size}x${size} escapes`).toBe(0);
        expect(findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal]), `modern uni ${size}x${size}`).toEqual([]);
        for (const b of [lit.solid, lit.emissive, lit.glass, lit.metal]) expect(countDegenerate(b)).toBe(0);
        for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) world.tiles[OY + dy][OX + dx].powered = false;
        expect(maxEmis(build(world, mesh)), `modern uni dark ${size}x${size}`).toBe(0);
      }
    } finally {
      setCivicVariantOverride(null);
    }
  });
});

describe('new college campus halls (student_union, lecture_hall, campus_chapel)', () => {
  it('place via tools, upgrade Lv1->4, participate in campus synergy, and survive save/load', () => {
    const { world } = setup();
    const civ = world.getChosenCiv();
    civ.era = 2;
    expect(world.applyToolToTiles('civ_student_union', [{ x: OX, y: OY }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_lecture_hall', [{ x: OX + 2, y: OY }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_campus_chapel', [{ x: OX + 4, y: OY }]).appliedCount).toBe(1);
    expect(world.tiles[OY][OX].structure).toBe('student_union');
    expect(world.tiles[OY][OX + 2].structure).toBe('lecture_hall');
    expect(world.tiles[OY][OX + 4].structure).toBe('campus_chapel');

    for (const x of [OX, OX + 2, OX + 4]) {
      world.tiles[OY][x].buildProgress = 100;
      world.tiles[OY][x].powered = true;
      world.infiniteMana = false;
      expect(world.upgradeServiceBuilding(x, OY).ok, `upgrade ${world.tiles[OY][x].structure}`).toBe(true);
      expect(world.tiles[OY][x].level).toBe(2);
      world.infiniteMana = true;
    }

    evaluateCitySystems(world);
    expect(civ.campusSynergy?.tier).toBeGreaterThanOrEqual(2);
    expect(getStationLoad(world, OX + 2, OY)?.capacity).toBeGreaterThan(1250);

    const back = WorldState.deserialize(world.serialize());
    expect(back.tiles[OY][OX].structure).toBe('student_union');
    expect(back.tiles[OY][OX + 2].structure).toBe('lecture_hall');
    expect(back.tiles[OY][OX + 4].structure).toBe('campus_chapel');
  });

  for (const st of ['student_union', 'lecture_hall', 'campus_chapel', 'science_hall'] as const) {
    it(`${st} renders cleanly across 1x1..3x3 and Lv1..4 with zero overlaps, inside lot, and dark when unpowered`, () => {
      const mesh = getTerrainMeshCache();
      const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
      for (const size of [1, 2, 3]) {
        for (const level of [1, 2, 3, 4]) {
          resetPatch(world);
          for (let dy = 0; dy < size; dy++) {
            for (let dx = 0; dx < size; dx++) {
              const t = world.tiles[OY + dy][OX + dx];
              t.structure = st;
              t.structureEra = 3;
              t.buildProgress = 100;
              t.powered = true;
              t.level = level as Tile['level'];
              t.multiTileOrigin = size > 1 ? { x: OX, y: OY } : null;
              t.multiTileSize = size > 1 ? { w: size, h: size } : null;
            }
          }
          const tag = `${st} ${size}x${size} Lv${level}`;
          const lit = build(world, mesh);
          expect(outsideLot(lit, size, size), `${tag} escapes the lot`).toBe(0);
          expect(findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal]), tag).toEqual([]);
          for (const b of [lit.solid, lit.emissive, lit.glass, lit.metal]) expect(countDegenerate(b), tag).toBe(0);
          for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) world.tiles[OY + dy][OX + dx].powered = false;
          expect(maxEmis(build(world, mesh)), `dark ${tag}`).toBe(0);
        }
      }
    });
  }
});

describe('beaches', () => {
  it('terra_beach flattens a bluff foot next to land into sand and leaves the high bluff alone', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = true;
    const tx = 60;
    const ty = 60;
    const bluff = world.tiles[ty][tx];
    const foot = world.tiles[ty][tx + 1];
    const sea = world.tiles[ty][tx + 2];
    for (const t of [bluff, foot, sea]) {
      t.structure = 'none';
      t.resourceNode = 'none';
    }
    bluff.elevation = 4;
    bluff.terrain = 'hill';
    foot.elevation = 2;
    foot.terrain = 'grass';
    sea.elevation = 0;
    sea.terrain = 'water';
    const res = world.applyToolToTiles('terra_beach', [
      { x: tx, y: ty },
      { x: tx + 1, y: ty },
      { x: tx + 2, y: ty },
    ]);
    expect(res.appliedCount).toBe(2);
    expect(bluff.elevation).toBe(4);
    expect(bluff.terrain).toBe('hill');
    expect(foot.terrain).toBe('sand');
    expect(foot.elevation).toBe(1);
    expect(sea.terrain).toBe('sand');
  });

  it('spawns strolling pedestrians on beach boardwalk parks (boardwalk and shoreline)', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    resetPatch(world);
    for (let dx = 0; dx < 2; dx++) {
      const t = world.tiles[OY][OX + dx];
      t.terrain = 'sand';
      t.structure = 'park';
      t.parkStyle = 'beach_boardwalk';
      t.buildProgress = 100;
      t.multiTileOrigin = { x: OX, y: OY };
      t.multiTileSize = { w: 2, h: 1 };
    }
    const mesh = getTerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const pm: any = new PedestrianManager();
    const emitter: any = { emitVehicle() {}, emitWake() {}, emitTrailFromPoints() {}, emitLight() {} };
    (world as any).units = [];
    pm.update(world, mesh, 0, 3, 0.4, OX + 1, OY, 40, emitter);
    const beachWalkers = pm.ambient.filter(
      (w: any) => w.ax >= OX - 0.5 && w.ax <= OX + 2.5 && w.az >= OY - 0.5 && w.az <= OY + 1.5
    );
    expect(beachWalkers.length).toBeGreaterThanOrEqual(3);
    const kinds = new Set(beachWalkers.map((w: any) => w.kind));
    expect(kinds.has('plaza_line')).toBe(true);
    // a boardwalk stroller walks on the raised deck
    expect(beachWalkers.some((w: any) => w.kind === 'plaza_line' && w.yOffset > 0.04)).toBe(true);
    // not the generic park furniture life
    expect(beachWalkers.some((w: any) => w.kind === 'seated')).toBe(false);
  });

  it('renders palms, sea oats and the volleyball court on 1x2, 2x1 and 2x2 beach lots cleanly', () => {
    const mesh = getTerrainMeshCache();
    for (const [w, h] of [
      [2, 1],
      [1, 2],
      [2, 2],
      [3, 2],
      [1, 1],
    ] as Array<[number, number]>) {
      const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
      resetPatch(world);
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const t = world.tiles[OY + dy][OX + dx];
          t.terrain = 'sand';
          t.structure = 'park';
          t.parkStyle = 'beach_boardwalk';
          t.buildProgress = 100;
          t.powered = true;
          t.multiTileOrigin = w * h > 1 ? { x: OX, y: OY } : null;
          t.multiTileSize = w * h > 1 ? { w, h } : null;
        }
      }
      const lit = build(world, mesh);
      expect(outsideLot(lit, w, h), `${w}x${h} escapes the lot`).toBe(0);
      expect(findCoplanarOverlaps([lit.solid, lit.emissive, lit.glass, lit.metal]), `${w}x${h}`).toEqual([]);
      for (const b of [lit.solid, lit.emissive, lit.glass, lit.metal]) expect(countDegenerate(b), `${w}x${h}`).toBe(0);
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) world.tiles[OY + dy][OX + dx].powered = false;
      expect(maxEmis(build(world, mesh)), `dark ${w}x${h}`).toBe(0);
    }
  });
});
