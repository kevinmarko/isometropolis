/**
 * Phase 2 B4 tests:
 *  - Dynamic maxFaith scaling (500 -> 1,500) across Ages, milestones & sacred/civic landmarks
 *  - Soft Faith overflow (grantFaithWithOverflow up to maxFaith + 500) & non-clobbering passive regen
 *  - Save/load compatibility for maxFaith recomputation and preserved overflow Faith
 *  - UI overflow indicators (MilestoneBannerQueue, renderMilestonesSection)
 *  - Verified 10,000-resident Age III metropolis growth path earning `great_metropolis` via real ticks
 */
import { describe, expect, it } from 'vitest';
import {
  FAITH_CAP_BASE,
  FAITH_CAP_MAX,
  FAITH_OVERFLOW_MAX,
  WorldState,
  computeMaxFaith,
  computeMaxFaithBreakdown,
} from '../sim/engine.ts';
import { evaluateCitySystems, getLatestCitySystemsReport } from '../sim/citySystems.ts';
import { MILESTONES, getMilestoneNoticeFaithInfo, stepMilestonesTick } from '../sim/milestones.ts';
import { applyEditPatch, captureForEdit, diffSinceCapture } from '../sim/editHistory.ts';
import { MilestoneBannerQueue, renderMilestonesSection } from '../ui/milestonesView.ts';
import type { StructureType } from '../types.ts';

function stampLot(
  world: WorldState,
  civId: number,
  x: number,
  y: number,
  w: number,
  h: number,
  structure: StructureType,
  opts: {
    era?: 1 | 2 | 3;
    level?: 1 | 2 | 3 | 4;
    buildProgress?: number;
    zone?: 'none' | 'residential' | 'commercial' | 'industrial';
  } = {}
): void {
  const era = opts.era ?? 3;
  const level = opts.level ?? 1;
  const buildProgress = opts.buildProgress ?? 100;
  const zone = opts.zone ?? 'none';
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[y + dy][x + dx];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civId;
      t.structure = structure;
      t.structureEra = era;
      t.level = level;
      t.hp = 250;
      t.maxHp = 250;
      t.buildProgress = buildProgress;
      t.zone = zone;
      t.zoneDensity = structure === 'apartment' || structure === 'office_tower' ? 3 : 1;
      t.waterPipe = true;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      t.multiTileOrigin = w > 1 || h > 1 ? { x, y } : null;
      t.multiTileSize = w > 1 || h > 1 ? { w, h } : null;
    }
  }
}

describe('dynamic maxFaith scaling (500 -> 1,500)', () => {
  it('stays at exactly 500 on a brand-new Age I city with 0 milestones and 0 sacred landmarks', () => {
    const world = new WorldState('archipelago_realms', 19, false, { rivals: false });
    const chosen = world.getChosenCiv();
    expect(chosen.era).toBe(1);
    expect(world.maxFaith).toBe(FAITH_CAP_BASE);
    expect(computeMaxFaith(world)).toBe(500);
    expect(computeMaxFaithBreakdown(world)).toEqual({
      base: 500,
      eraBonus: 0,
      milestoneBonus: 0,
      landmarkBonus: 0,
      total: 500,
    });
  });

  it('scales cleanly with Age progression, earned milestones, and sacred/civic landmarks up to 1,500', () => {
    const world = new WorldState('archipelago_realms', 23, false, { rivals: false });
    const chosen = world.getChosenCiv();
    const cap = chosen.capital!;

    // Age II via grantEpiphany (+250)
    expect(world.grantEpiphany(chosen.id)).toBe(true);
    expect(chosen.era).toBe(2);
    expect(world.maxFaith).toBe(750);

    // Age III via grantEpiphany (+500 total era bonus)
    expect(world.grantEpiphany(chosen.id)).toBe(true);
    expect(chosen.era).toBe(3);
    expect(world.maxFaith).toBe(1000);

    // Earned milestones (+25 each, up to +350 across all 14)
    chosen.milestones = {};
    for (let i = 0; i < 6; i++) chosen.milestones[MILESTONES[i].id] = 10 + i;
    expect(world.syncMaxFaith()).toBe(1150);

    for (const m of MILESTONES) chosen.milestones[m.id] = 20;
    expect(world.syncMaxFaith()).toBe(1350);

    // Sacred/civic landmarks (unfinished ignored; multi-tile counted once; capped at +150)
    const bx = Math.max(10, Math.min(200, cap.x + 8));
    const by = Math.max(10, Math.min(200, cap.y + 8));
    // Unfinished shrine (< 80% built) must not add cap yet
    stampLot(world, chosen.id, bx, by, 1, 1, 'shrine', { buildProgress: 50 });
    expect(computeMaxFaithBreakdown(world).landmarkBonus).toBe(0);

    // Finish shrine (+15)
    world.tiles[by][bx].buildProgress = 100;
    expect(computeMaxFaithBreakdown(world).landmarkBonus).toBe(15);

    // Add 2x2 cathedral (+35, counted once not 4x)
    stampLot(world, chosen.id, bx + 2, by, 2, 2, 'cathedral');
    expect(computeMaxFaithBreakdown(world).landmarkBonus).toBe(50);

    // Add Grand Wonder (+50) and 3x3 Mega-Wonder (+50) -> 150 cap reached
    stampLot(world, chosen.id, bx + 5, by, 1, 1, 'wonder');
    stampLot(world, chosen.id, bx + 7, by, 3, 3, 'solar_colossus');
    expect(computeMaxFaithBreakdown(world).landmarkBonus).toBe(150);

    // Extra shrines cannot push landmark bonus past +150 or total past 1,500
    stampLot(world, chosen.id, bx, by + 2, 1, 1, 'shrine');
    stampLot(world, chosen.id, bx + 1, by + 2, 1, 1, 'campus_chapel');
    const breakdown = computeMaxFaithBreakdown(world);
    expect(breakdown).toEqual({
      base: 500,
      eraBonus: 500,
      milestoneBonus: 350,
      landmarkBonus: 150,
      total: FAITH_CAP_MAX,
    });
    expect(world.syncMaxFaith()).toBe(1500);
  });

  it('refreshes maxFaith immediately when switching active civ via setChosenCiv()', () => {
    const world = new WorldState('archipelago_realms', 29, false, { rivals: true });
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    expect(civ2).toBeDefined();

    // Advance civ1 to Age III (+500) with 2 milestones (+50), leaving civ2 at Age I with 0 milestones
    world.grantEpiphany(civ1.id);
    world.grantEpiphany(civ1.id);
    civ1.milestones = { busy_town: 2, third_age: 4 };
    world.syncMaxFaith();
    expect(world.maxFaith).toBe(1050);

    // Switching to civ2 immediately refreshes maxFaith down to civ2's progression (500)
    expect(world.setChosenCiv(civ2.id)).toBe(true);
    expect(world.maxFaith).toBe(500);

    // Switching back to civ1 restores 1050 immediately
    expect(world.setChosenCiv(civ1.id)).toBe(true);
    expect(world.maxFaith).toBe(1050);
  });
});

describe('soft Faith overflow & non-clobbering passive regen', () => {
  it('fills regular pool first, preserves excess up to maxFaith + 500, and draws down naturally when spent', () => {
    const world = new WorldState('archipelago_realms', 31, false, { rivals: false });
    expect(world.maxFaith).toBe(500);
    world.faith = 420;

    // 80 into pool + 20 into overflow = 520
    const r1 = world.grantFaithWithOverflow(100, 'Milestone reward');
    expect(r1).toEqual({ addedToPool: 80, overflowGranted: 20, totalGranted: 100 });
    expect(world.faith).toBe(520);

    // Passive addFaith stops adding at maxFaith and NEVER truncates overflow back down to 500
    world.addFaith(25);
    expect(world.faith).toBe(520);

    // Full world macro tick passive regen also preserves overflow Faith
    world.stepWorldTick();
    expect(world.faith).toBe(520);

    // Stacking another grant respects hard overflow ceiling (maxFaith + 500)
    const capNow = world.maxFaith;
    const r2 = world.grantFaithWithOverflow(600, 'Arc reward');
    expect(r2.addedToPool).toBe(0);
    expect(r2.overflowGranted).toBe(capNow + FAITH_OVERFLOW_MAX - 520);
    expect(world.faith).toBe(capNow + FAITH_OVERFLOW_MAX);

    // Spending Faith draws down overflow cleanly; passive regen resumes only once below maxFaith
    expect(world.spendFaith(100)).toBe(true);
    expect(world.faith).toBe(capNow + FAITH_OVERFLOW_MAX - 100);
    world.addFaith(10);
    expect(world.faith).toBe(capNow + FAITH_OVERFLOW_MAX - 100);

    expect(world.spendFaith(FAITH_OVERFLOW_MAX)).toBe(true);
    expect(world.faith).toBe(capNow - 100);
    world.addFaith(15);
    expect(world.faith).toBe(capNow - 85);
  });

  it('updates maxFaith BEFORE paying milestone Faith rewards and exposes overflow info to banner & City Hall', () => {
    const world = new WorldState('archipelago_realms', 37, false, { rivals: false });
    const chosen = world.getChosenCiv();
    chosen.milestones = {};
    chosen.wonderBuilt = true;
    world.faith = 500;
    expect(world.maxFaith).toBe(500);

    const notice = stepMilestonesTick(world, chosen)!;
    expect(notice).not.toBeNull();
    expect(notice.ids).toEqual(['grand_wonder']);
    // 1 milestone earned -> maxFaith raised 500 -> 525 FIRST, then +100 Faith fills 25 into pool and 75 into overflow!
    expect(world.maxFaith).toBe(525);
    expect(world.faith).toBe(600);

    const info = getMilestoneNoticeFaithInfo(notice);
    expect(info).toEqual({
      addedToPool: 25,
      overflowGranted: 75,
      totalGranted: 100,
      maxFaithDelta: 25,
      newMaxFaith: 525,
    });

    // Banner queue surfaces preserved overflow Faith
    const q = new MilestoneBannerQueue(MILESTONES);
    q.push([notice]);
    const { card } = q.step(0, { blocked: false, held: false });
    expect(card?.faithOverflow).toBe(true);
    expect(card?.lines.some((l) => l.includes('+75 overflow Faith'))).toBe(true);

    // City Hall section communicates the earned Faith cap bonus & overflow guarantee
    const html = renderMilestonesSection(
      [{ def: MILESTONES[0], have: 400, need: 400, earnedYear: 5 }, { def: MILESTONES[1], have: 1, need: 3 }],
      false
    );
    expect(html).toContain('+25 earned so far');
    expect(html).toContain('overflow');
  });

  it('preserves soft-overflow Faith across Undo and Redo after spending Faith', () => {
    const world = new WorldState('archipelago_realms', 39, false, { rivals: false });
    expect(world.maxFaith).toBe(500);
    world.faith = 500;
    world.grantFaithWithOverflow(200, 'Milestone');
    expect(world.faith).toBe(700); // +200 soft overflow

    // Record an edit that spends 50 Faith from overflow (700 -> 650)
    const before = captureForEdit(world);
    expect(world.spendFaith(50)).toBe(true);
    expect(world.faith).toBe(650);
    const patch = diffSinceCapture(world, before);
    expect(patch.faithDelta).toBe(-50);

    // Undo must restore full 700 (not clamp down to maxFaith=500!)
    applyEditPatch(world, patch, 'before');
    expect(world.faith).toBe(700);

    // Redo must re-apply the 50 Faith spend cleanly (700 -> 650)
    applyEditPatch(world, patch, 'after');
    expect(world.faith).toBe(650);
  });
});

describe('save/load compatibility for dynamic maxFaith and soft overflow', () => {
  it('round-trips dynamic maxFaith and preserved soft-overflow Faith losslessly', () => {
    const world = new WorldState('archipelago_realms', 41, false, { rivals: false });
    const chosen = world.getChosenCiv();
    world.grantEpiphany(chosen.id);
    chosen.milestones = { busy_town: 4, third_age: 8 };
    world.syncMaxFaith();
    expect(world.maxFaith).toBe(800);

    world.faith = 780;
    world.grantFaithWithOverflow(120);
    expect(world.faith).toBe(900); // +100 overflow above 800

    const loaded = WorldState.deserialize(world.serialize());
    expect(loaded.maxFaith).toBe(800);
    expect(loaded.faith).toBe(900);
    // Passive tick after load still preserves overflow
    loaded.stepWorldTick();
    expect(loaded.faith).toBe(900);
  });

  it('recomputes stale or missing maxFaith on legacy saves without discarding saved overflow Faith', () => {
    const world = new WorldState('archipelago_realms', 43, false, { rivals: false });
    const chosen = world.getChosenCiv();
    world.grantEpiphany(chosen.id);
    world.grantEpiphany(chosen.id); // Age III (+500)
    chosen.milestones = { busy_town: 2, third_age: 6, full_granaries: 9, big_city: 15 }; // +100
    world.faith = 1280; // overflow above 1100

    const payload = JSON.parse(world.serialize());
    // Simulate older save that stored stale fixed maxFaith = 500
    payload.maxFaith = 500;
    const loadedStale = WorldState.deserialize(JSON.stringify(payload));
    expect(loadedStale.maxFaith).toBe(1100);
    expect(loadedStale.faith).toBe(1280);

    // Simulate legacy save omitting maxFaith entirely
    delete payload.maxFaith;
    const loadedMissing = WorldState.deserialize(JSON.stringify(payload));
    expect(loadedMissing.maxFaith).toBe(1100);
    expect(loadedMissing.faith).toBe(1280);
  });
});

describe('10,000-resident milestone (great_metropolis) reachability', () => {
  it(
    'grows a realistic serviced Age III metropolis naturally past 10,000 residents and earns great_metropolis with preserved overflow Faith',
    () => {
      const world = new WorldState('living_pantheon', 77, false, { rivals: false });
      const chosen = world.getChosenCiv();
      chosen.autoBuild = false;
      chosen.era = 3;
      chosen.gold = 250_000;
      chosen.food = 15_000;
      chosen.wood = 20_000;
      chosen.stone = 20_000;
      chosen.knowledge = 5_000;
      chosen.health = 95;
      chosen.taxRate = 6;
      // Pre-mark earlier milestones so we isolate earning `great_metropolis` cleanly on the natural crossing.
      chosen.milestones = {
        busy_town: 1,
        third_age: 2,
        open_for_business: 2,
        lights_and_taps: 3,
        full_granaries: 3,
        green_streets: 4,
        all_aboard: 4,
        safe_streets: 5,
        happy_city: 5,
        job_for_everyone: 6,
        grand_wonder: 7,
        deep_coffers: 8,
        big_city: 10,
      };
      // Disable random disasters & raids so this verifies the core growth economy deterministically.
      world.crisisSettings.disasters = false;
      world.crisisSettings.raids = false;
      world.crisisSettings.aiWars = false;

      // Build a compact, realistic 64x64 serviced Age III metropolis district on flat claimed land.
      // Use a 5-tile road grid (4x4 interior lots) so 4x4 Eco-Arcologies and 1x1 towers never overwrite roads.
      const ox = 92;
      const oy = 92;
      for (let y = oy - 2; y < oy + 64; y++) {
        for (let x = ox - 2; x < ox + 64; x++) {
          const t = world.tiles[y][x];
          t.terrain = 'grass';
          t.elevation = 1;
          t.ownerCivId = chosen.id;
          t.structure = 'none';
          t.zone = 'none';
          t.multiTileOrigin = null;
          t.multiTileSize = null;
          t.waterPipe = true;
          t.pollution = 0;
          t.plagueTimer = 0;
          t.onFire = 0;
        }
      }

      // Lay a gridded avenue network every 5 tiles (leaving clean 4x4 buildable city blocks).
      for (let dy = 0; dy <= 60; dy++) {
        for (let dx = 0; dx <= 60; dx++) {
          if (dx % 5 === 0 || dy % 5 === 0) {
            const t = world.tiles[oy + dy][ox + dx];
            t.structure = 'road';
            t.roadStyle = 'avenue_4lane';
            t.structureEra = 3;
            t.buildProgress = 100;
            t.hp = 120;
            t.maxHp = 120;
            t.roadCondition = 100;
            t.waterPipe = true;
          }
        }
      }

      // 4 Eco-Arcologies spaced >= 25 tiles apart inside full 4x4 blocks (4 * 1,200 = 4,800 homes, 1,200 jobs, 160 MW).
      const arcologySpots = [
        [ox + 1, oy + 1],
        [ox + 31, oy + 1],
        [ox + 1, oy + 31],
        [ox + 31, oy + 31],
      ] as const;
      for (const [ax, ay] of arcologySpots) {
        stampLot(world, chosen.id, ax, ay, 4, 4, 'eco_arcology', { era: 3, level: 1 });
      }

      // High-density Age III Lv 4 apartments (58 homes each): 145 apartments = 8,410 homes.
      // Combined with 4 Eco-Arcologies (4,800 homes), housing capacity exceeds 12,000 on a compact urban core!
      let placedApartments = 0;
      for (let by = 0; by < 8 && placedApartments < 145; by++) {
        for (let bx = 0; bx < 8 && placedApartments < 145; bx++) {
          const sx = ox + bx * 5 + 1;
          const sy = oy + by * 5 + 1;
          if (world.tiles[sy][sx].structure !== 'none') continue;
          for (let dy = 0; dy < 4 && placedApartments < 145; dy++) {
            for (let dx = 0; dx < 4 && placedApartments < 145; dx++) {
              // Leave interior 2x2 center for parks, transit, substations & civic services.
              if ((dx === 1 || dx === 2) && (dy === 1 || dy === 2)) continue;
              const tx = sx + dx;
              const ty = sy + dy;
              if (world.tiles[ty][tx].structure !== 'none') continue;
              stampLot(world, chosen.id, tx, ty, 1, 1, 'apartment', {
                era: 3,
                level: 4,
                zone: 'residential',
              });
              placedApartments++;
            }
          }
        }
      }

      // Utilities: 4 nuclear plants (3x3, distributed east & west), 6 water treatment plants (2x2), 10 plasma gasifiers
      stampLot(world, chosen.id, ox + 46, oy + 1, 3, 3, 'nuclear_plant', { era: 3 });
      stampLot(world, chosen.id, ox + 51, oy + 1, 3, 3, 'nuclear_plant', { era: 3 });
      stampLot(world, chosen.id, ox + 56, oy + 1, 3, 3, 'nuclear_plant', { era: 3 });
      stampLot(world, chosen.id, ox + 41, oy + 11, 3, 3, 'nuclear_plant', { era: 3 });
      for (let i = 0; i < 6; i++) {
        stampLot(world, chosen.id, ox + 46 + (i % 3) * 5, oy + 6 + Math.floor(i / 3) * 5, 2, 2, 'water_treatment', { era: 3 });
      }
      for (let i = 0; i < 10; i++) {
        stampLot(world, chosen.id, ox + 46 + (i % 4), oy + 16 + Math.floor(i / 4), 1, 1, 'plasma_gasifier', { era: 3 });
      }

      // Food belt: 36 Age III Lv 4 farms (~662 food/tick > ~449 consumed at 10,000 pop) + 6 granaries
      let farmsPlaced = 0;
      for (let by = 4; by < 12 && farmsPlaced < 36; by++) {
        for (let bx = 9; bx < 12 && farmsPlaced < 36; bx++) {
          const sx = ox + bx * 5 + 1;
          const sy = oy + by * 5 + 1;
          for (let dy = 0; dy < 4 && farmsPlaced < 36; dy++) {
            for (let dx = 0; dx < 4 && farmsPlaced < 36; dx++) {
              if (world.tiles[sy + dy][sx + dx].structure !== 'none') continue;
              stampLot(world, chosen.id, sx + dx, sy + dy, 1, 1, 'farm', { era: 3, level: 4 });
              farmsPlaced++;
            }
          }
        }
      }
      for (let i = 0; i < 6; i++) {
        const gx = ox + 46 + (i % 3);
        const gy = oy + 56 + Math.floor(i / 3);
        if (world.tiles[gy][gx].structure === 'none') {
          stampLot(world, chosen.id, gx, gy, 1, 1, 'granary', { era: 3, level: 3 });
        }
      }

      // Civic services, substations (100% power reach), parks, transit & schools in residential block centers
      const civicCycle: StructureType[] = [
        'substation',
        'park',
        'fire_station',
        'police_station',
        'hospital',
        'university',
        'metro_station',
        'park',
      ];
      let civicIdx = 0;
      for (let by = 0; by < 8; by++) {
        for (let bx = 0; bx < 8; bx++) {
          const sx = ox + bx * 5 + 2;
          const sy = oy + by * 5 + 2;
          for (let dy = 0; dy < 2; dy++) {
            for (let dx = 0; dx < 2; dx++) {
              if (world.tiles[sy + dy][sx + dx].structure !== 'none') continue;
              const st = civicCycle[civicIdx++ % civicCycle.length];
              stampLot(world, chosen.id, sx + dx, sy + dy, 1, 1, st, { era: 3, level: 4 });
            }
          }
        }
      }

      // Commercial/Office & clean industry job district (~7,000+ jobs for a 10,000-resident workforce)
      for (let by = 8; by < 12; by++) {
        for (let bx = 0; bx < 9; bx++) {
          const sx = ox + bx * 5 + 1;
          const sy = oy + by * 5 + 1;
          for (let dy = 0; dy < 4; dy++) {
            for (let dx = 0; dx < 4; dx++) {
              if (world.tiles[sy + dy][sx + dx].structure !== 'none') continue;
              if (dx === 1 && dy === 1) {
                stampLot(world, chosen.id, sx + dx, sy + dy, 1, 1, 'substation', { era: 3 });
                continue;
              }
              if (dx === 2 && dy === 2) {
                stampLot(world, chosen.id, sx + dx, sy + dy, 1, 1, 'metro_station', { era: 3 });
                continue;
              }
              const st: StructureType = (bx + by + dx + dy) % 4 === 0 ? 'emporium' : 'office_tower';
              stampLot(world, chosen.id, sx + dx, sy + dy, 1, 1, st, {
                era: 3,
                level: 4,
                zone: 'commercial',
              });
            }
          }
        }
      }

      // Grand Wonder & Cathedral for full sacred/civic Faith cap bonus
      stampLot(world, chosen.id, ox + 41, oy + 1, 1, 1, 'wonder', { era: 3 });
      stampLot(world, chosen.id, ox + 41, oy + 6, 2, 2, 'cathedral', { era: 3 });

      // Start as an established Big City (~7,500 residents) and verify natural growth crosses 10,000!
      chosen.residents = 7500;
      chosen.population = 7500;
      world.recalculatePopAndCap();
      evaluateCitySystems(world);
      expect(chosen.housingCap).toBeGreaterThanOrEqual(11_500);

      // Fill Faith completely to cap BEFORE crossing 10,000 so we prove the +250 Faith reward overflows cleanly!
      world.syncMaxFaith();
      const capBefore = world.maxFaith;
      world.faith = capBefore;

      let earnedTick = -1;
      for (let step = 1; step <= 20; step++) {
        world.stepWorldTick();
        if (chosen.milestones?.great_metropolis !== undefined) {
          earnedTick = step;
          break;
        }
      }

      const sys = getLatestCitySystemsReport(world, chosen.id);
      expect(earnedTick).toBeGreaterThan(0);
      expect(chosen.population).toBeGreaterThanOrEqual(10_000);
      expect(chosen.food).toBeGreaterThan(5_000); // sustained food surplus at 10k residents
      expect(sys?.poweredPct ?? 0).toBeGreaterThanOrEqual(95);
      expect(sys?.wateredPct ?? 0).toBeGreaterThanOrEqual(95);

      // maxFaith expanded by +25 for the 14th milestone and full +250 Faith reward was preserved via soft overflow!
      const greatDef = MILESTONES.find((m) => m.id === 'great_metropolis')!;
      expect(greatDef.reward.faith).toBe(250);
      expect(world.maxFaith).toBeGreaterThanOrEqual(capBefore + 25);
      expect(world.faith).toBeCloseTo(capBefore + greatDef.reward.faith!, 2);
      expect(world.faith).toBeGreaterThan(world.maxFaith);

      // Subsequent passive regen tick must NOT truncate the overcharged Faith
      const faithAfterReward = world.faith;
      world.stepWorldTick();
      expect(world.faith).toBe(faithAfterReward);
    },
    45_000
  );
});
