import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { stepElementsTick } from '../sim/elements.ts';
import { startIncident, stepIncidentsRealtime, stepIncidentsTick } from '../sim/incidents.ts';
import {
  BLIGHT_FX_THRESHOLD,
  COLLAPSE_BURST_SEC,
  blightMoteCount,
  blightPlumeCount,
  classifyDecayTile,
  collapseBurstPhase,
  damageWispCount,
  electricalSparkPulse,
} from '../render3d/dynamic/decayFxLogic.ts';
import { smokeIntensity, steamIntensity } from '../render3d/dynamic/incidentFxLogic.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import {
  OX,
  OY,
  build,
  countDegenerate,
  findCoplanarOverlaps,
  maxEmis,
  place,
  resetPatch,
} from './helpers/render3dProbe.ts';

describe('fires actually burn buildings down', () => {
  it('tile fire (onFire > 0) burns down high-HP buildings into scorched ruins instead of fizzling out', () => {
    const world = new WorldState('living_pantheon', 1337);
    const civ = world.getChosenCiv();
    const t = world.tiles[60][60];
    t.ownerCivId = civ.id;
    t.elevation = 1;
    t.terrain = 'grass';
    t.moisture = 30;
    t.structure = 'office_tower';
    t.maxHp = STRUCTURE_DEFS.office_tower.maxHp; // high HP (> 400)
    t.hp = t.maxHp;
    t.buildProgress = 100;
    t.multiTileOrigin = null;
    t.multiTileSize = null;
    t.onFire = 5; // previously 5 * 28 = 140 dmg, never burned down an office tower!

    for (let i = 0; i < 8 && (t.structure as string) !== 'ruins'; i++) {
      stepElementsTick(world);
    }
    expect(t.structure).toBe('ruins');
    expect(t.terrain).toBe('scorched');
    expect(t.onFire).toBe(0); // immediately hands off to collapse burst + smoldering ember bed
  });

  it('multi-tile building fire propagates to primary anchor, deduplicates per-tick damage, and burns down into scorched ruins', () => {
    const world = new WorldState('living_pantheon', 1338);
    const civ = world.getChosenCiv();
    const ox = 58, oy = 58;
    const maxHp = STRUCTURE_DEFS.factory.maxHp;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const cell = world.tiles[oy + dy][ox + dx];
        cell.ownerCivId = civ.id;
        cell.elevation = 1;
        cell.terrain = 'grass';
        cell.moisture = 30;
        cell.structure = 'factory';
        cell.maxHp = maxHp;
        cell.hp = maxHp;
        cell.buildProgress = 100;
        cell.multiTileOrigin = { x: ox, y: oy };
        cell.multiTileSize = { w: 2, h: 2 };
        cell.onFire = 0;
      }
    }
    // Ignite only a secondary cell — should propagate to primary and burn down in ~4-5 ticks, not 1 tick!
    world.tiles[oy + 1][ox + 1].onFire = 5;
    stepElementsTick(world);
    const primary = world.tiles[oy][ox];
    expect(primary.onFire).toBeGreaterThan(0);
    expect(primary.hp).toBeGreaterThan(0); // deduplicated, did not vaporize in 1 tick
    expect(primary.hp).toBeLessThan(maxHp);

    for (let i = 0; i < 6 && (primary.structure as string) !== 'ruins'; i++) stepElementsTick(world);
    expect(primary.structure).toBe('ruins');
    expect(primary.terrain).toBe('scorched');
    expect(primary.onFire).toBe(0);
    expect(world.tiles[oy + 1][ox + 1].structure).toBe('ruins');
    expect(world.tiles[oy + 1][ox + 1].terrain).toBe('scorched');
    expect(world.tiles[oy + 1][ox + 1].onFire).toBe(0);
  });

  it('unattended CityIncident fire burns down a factory with burnedDown=true and scorched ruins', () => {
    const world = new WorldState('living_pantheon', 2027);
    const civ = world.getChosenCiv();
    civ.era = 3;
    const t = world.tiles[62][62];
    t.ownerCivId = civ.id;
    t.elevation = 1;
    t.terrain = 'grass';
    t.structure = 'factory';
    t.maxHp = STRUCTURE_DEFS.factory.maxHp;
    t.hp = t.maxHp;
    t.buildProgress = 100;
    t.multiTileOrigin = null;
    t.multiTileSize = null;
    t.onFire = 0;

    const inc = startIncident(world, 'fire', t, 1, { quiet: true })!;
    let ticks = 0;
    while (inc.phase !== 'resolved' && ticks < 40) {
      world.totalTicks++;
      ticks++;
      stepIncidentsTick(world);
      stepIncidentsRealtime(world, 0.25);
    }
    expect(ticks).toBeLessThanOrEqual(25);
    expect(inc.burnedDown).toBe(true);
    expect(t.structure).toBe('ruins');
    expect(t.terrain).toBe('scorched');

    // Burned-down incident produces collapse smoke and zero extinguishing steam
    expect(steamIntensity({ ...inc, resolvedSec: 0.5 })).toBe(0);
    expect(smokeIntensity({ ...inc, resolvedSec: 0.5 })).toBeGreaterThan(
      smokeIntensity({ ...inc, burnedDown: false, resolvedSec: 0.5 })
    );
  });
});

describe('DecayFx classification and animation budgets', () => {
  const baseTile = () => ({
    structure: 'house' as const,
    buildProgress: 100,
    onFire: 0,
    blightLevel: 0,
    hp: 100,
    maxHp: 100,
    vacantSince: undefined as number | undefined,
    missingUtility: 'none' as const,
    plagueTimer: 0,
    terrain: 'grass' as const,
    breached: false,
  });

  it('returns null for healthy standing buildings', () => {
    expect(classifyDecayTile(baseTile())).toBeNull();
  });

  it('activates blight FX at BLIGHT_FX_THRESHOLD and scales smoothly to 100', () => {
    expect(classifyDecayTile({ ...baseTile(), blightLevel: BLIGHT_FX_THRESHOLD - 1 })).toBeNull();
    const low = classifyDecayTile({ ...baseTile(), blightLevel: BLIGHT_FX_THRESHOLD })!;
    const mid = classifyDecayTile({ ...baseTile(), blightLevel: 68 })!;
    const high = classifyDecayTile({ ...baseTile(), blightLevel: 100 })!;
    expect(low).not.toBeNull();
    expect(low.blight01).toBeGreaterThan(0);
    expect(mid.blight01).toBeGreaterThan(low.blight01);
    expect(high.blight01).toBe(1);
    expect(blightPlumeCount(high.blight01)).toBeGreaterThan(blightPlumeCount(mid.blight01));
    expect(blightMoteCount(high.blight01)).toBeGreaterThan(blightMoteCount(mid.blight01));
  });

  it('activates damaged FX below 45% HP with smoke wisps and electrical spark pulses', () => {
    const damaged = classifyDecayTile({ ...baseTile(), hp: 20, maxHp: 100 })!;
    expect(damaged).not.toBeNull();
    expect(damaged.damage01).toBeGreaterThan(0.5);
    expect(damageWispCount(damaged.damage01)).toBeGreaterThanOrEqual(4);
    let sawSpark = false;
    for (let t = 0; t < 6; t += 0.03) {
      if (electricalSparkPulse(t, 0.35) > 0.5) {
        sawSpark = true;
        break;
      }
    }
    expect(sawSpark).toBe(true);
  });

  it('activates abandoned, plague, smoldering ruins, and deduplicated tile fires', () => {
    expect(classifyDecayTile({ ...baseTile(), vacantSince: 12 })?.abandoned).toBe(true);
    expect(classifyDecayTile({ ...baseTile(), plagueTimer: 5 })?.plague).toBe(true);

    const scorchedRuins = classifyDecayTile({ ...baseTile(), structure: 'ruins', terrain: 'scorched' })!;
    expect(scorchedRuins.ruins).toBe(true);
    expect(scorchedRuins.smolderingRuins).toBe(true);

    const oldRuins = classifyDecayTile({ ...baseTile(), structure: 'ruins', terrain: 'grass' })!;
    expect(oldRuins.ruins).toBe(true);
    expect(oldRuins.smolderingRuins).toBe(false);

    const fire = classifyDecayTile({ ...baseTile(), onFire: 4 }, false)!;
    expect(fire.tileFire).toBe(true);
    expect(fire.fire01).toBeGreaterThan(0.7);
    // Deduplicated when covered by an active CityIncident fire
    expect(classifyDecayTile({ ...baseTile(), onFire: 4 }, true)).toBeNull();
  });

  it('collapseBurstPhase runs in [0, 1) and expires at COLLAPSE_BURST_SEC', () => {
    expect(collapseBurstPhase(0)).toBe(0);
    expect(collapseBurstPhase(COLLAPSE_BURST_SEC * 0.5)).toBeCloseTo(0.5);
    expect(collapseBurstPhase(COLLAPSE_BURST_SEC)).toBe(-1);
  });
});

describe('scorched ruins, damaged & abandoned 3D geometry invariants', () => {
  it('scorched burned-down ruins has zero coplanar overlaps, zero degenerate triangles, and zero emissives on dark lot', () => {
    const world = new WorldState('living_pantheon', 777);
    const mesh = new TerrainMeshCache();
    resetPatch(world);
    const t = place(world, OX, OY, 'ruins', 4, false, 1);
    t.terrain = 'scorched';
    const b = build(world, mesh);
    const all = [b.solid, b.emissive, b.glass, b.metal, ...(b.beam ? [b.beam] : [])];
    expect(findCoplanarOverlaps(all)).toEqual([]);
    for (const batch of all) expect(countDegenerate(batch)).toBe(0);
    expect(maxEmis(b)).toBe(0);
  });

  it('damagedAccents, abandonedAccents, and damaged+abandoned pass zero-coplanar, zero-degenerate, and dark-lot invariants across diverse buildings', () => {
    const world = new WorldState('living_pantheon', 778);
    const mesh = new TerrainMeshCache();
    const types = [
      'house',
      'townhouse',
      'villa',
      'apartment',
      'market',
      'tavern',
      'bank',
      'office_tower',
      'workshop',
      'warehouse',
      'factory',
      'farm',
      'hospital',
      'school',
      'police_station',
      'fire_station',
      'town_hall',
      'nightclub',
      'stadium',
    ] as const;
    for (const st of types) {
      resetPatch(world);
      const t = place(world, OX, OY, st, 4, false, 2);
      t.hp = Math.floor(t.maxHp * 0.2); // damaged
      const bDmg = build(world, mesh);
      const allDmg = [bDmg.solid, bDmg.emissive, bDmg.glass, bDmg.metal, ...(bDmg.beam ? [bDmg.beam] : [])];
      expect(findCoplanarOverlaps(allDmg), `${st} damaged coplanar`).toEqual([]);
      for (const batch of allDmg) expect(countDegenerate(batch)).toBe(0);
      expect(maxEmis(bDmg), `${st} damaged dark lot`).toBe(0);

      resetPatch(world);
      const tAb = place(world, OX, OY, st, 4, false, 2);
      tAb.vacantSince = 5; // abandoned
      const bAb = build(world, mesh);
      const allAb = [bAb.solid, bAb.emissive, bAb.glass, bAb.metal, ...(bAb.beam ? [bAb.beam] : [])];
      expect(findCoplanarOverlaps(allAb), `${st} abandoned coplanar`).toEqual([]);
      for (const batch of allAb) expect(countDegenerate(batch)).toBe(0);
      expect(maxEmis(bAb), `${st} abandoned dark lot`).toBe(0);

      resetPatch(world);
      const tBoth = place(world, OX, OY, st, 4, false, 2);
      tBoth.hp = Math.floor(tBoth.maxHp * 0.2);
      tBoth.vacantSince = 5; // both damaged + abandoned
      const bBoth = build(world, mesh);
      const allBoth = [bBoth.solid, bBoth.emissive, bBoth.glass, bBoth.metal, ...(bBoth.beam ? [bBoth.beam] : [])];
      expect(findCoplanarOverlaps(allBoth), `${st} damaged+abandoned coplanar`).toEqual([]);
      for (const batch of allBoth) expect(countDegenerate(batch)).toBe(0);
      expect(maxEmis(bBoth), `${st} damaged+abandoned dark lot`).toBe(0);
    }
  });
});
