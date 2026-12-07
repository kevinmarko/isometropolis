import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  applyMiniParkEdit,
  compileMiniParkBlueprint,
  createMiniParkRuntime,
  createPresetGrid,
  describeMiniParkCell,
  evaluateMiniPark,
  exportMiniParkData,
  getAttractionActivity,
  stepMiniParkRuntime,
  traceMiniCoaster,
  warmupMiniParkRuntime,
} from '../sim/themeParkMinigame.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { applyThemeParkLandValue, collectThemeParkLots, evaluateThemeParkSynergy, themeParkTransitRidershipMult } from '../sim/themeParkSynergy.ts';

describe('Mini-Park Builder Minigame & City Synergy Integration', () => {
  it('traces closed 360-degree coaster loops vs open shuttle layouts accurately', () => {
    const starter = createPresetGrid('starter');
    const c1 = traceMiniCoaster(starter);
    expect(c1.hasStation).toBe(true);
    expect(c1.closedLoop).toBe(true);
    expect(c1.loopCount).toBeGreaterThanOrEqual(1);
    expect(c1.liftCount).toBeGreaterThanOrEqual(1);
    expect(c1.excitement).toBeGreaterThan(5);

    const pro = createPresetGrid('pro_loop');
    const c2 = traceMiniCoaster(pro);
    expect(c2.hasStation).toBe(true);
    expect(c2.closedLoop).toBe(true);
    expect(c2.sceneryNearby).toBeGreaterThanOrEqual(2);
    expect(c2.excitement).toBeGreaterThanOrEqual(7);

    // Breaking a track piece opens the loop & flags disconnected orphan rails cleanly
    pro[0][3] = 'empty';
    const broken = traceMiniCoaster(pro);
    expect(broken.closedLoop).toBe(false);
    expect(broken.disconnectedCoords.length).toBeGreaterThan(0);
    expect(evaluateMiniPark(pro).tip).toContain('Loop');

    // Moving gate & bare coaster station check (station with 0 track tiles refuses riders)
    const emptyRt = createMiniParkRuntime();
    emptyRt.grid = createPresetGrid('empty');
    applyMiniParkEdit(emptyRt, 3, 6, 'path');
    applyMiniParkEdit(emptyRt, 3, 5, 'coaster_station');
    emptyRt.eval = evaluateMiniPark(emptyRt.grid);
    for (let i = 0; i < 40; i++) stepMiniParkRuntime(emptyRt, 0.1);
    expect(emptyRt.ridersServed).toBe(0);
  });

  it('spawns animated Peeps from Gate along paths to queue, ride, eat snacks, rest on benches & keep paths clean', () => {
    const rt = createMiniParkRuntime();
    rt.grid = createPresetGrid('pro_loop');
    rt.eval = evaluateMiniPark(rt.grid);
    expect(rt.eval.stars).toBe(5);
    expect(rt.eval.score).toBeGreaterThanOrEqual(90);
    expect(rt.eval.challenges.every((c) => c.done)).toBe(true);
    expect(describeMiniParkCell(rt, 3, 0)).toContain('Closed Loop');

    // Warmup populates live guests, rides, queues & ticket revenue
    warmupMiniParkRuntime(rt, 3.0);
    for (let i = 0; i < 90; i++) {
      stepMiniParkRuntime(rt, 0.1);
    }
    expect(rt.peeps.length).toBeGreaterThan(0);
    expect(rt.ridersServed).toBeGreaterThan(0);
    expect(rt.parkRevenue).toBeGreaterThan(0);
    expect(rt.coasterProgress).toBeGreaterThan(0);
    expect(rt.eval.cleanlinessPct).toBe(100);
    const activity = getAttractionActivity(rt);
    expect(activity.queueByCell.length).toBe(64);

    // Edit budget & refund works cleanly
    const prevBudget = rt.budgetLeft;
    const editRes = applyMiniParkEdit(rt, 7, 7, 'garden');
    expect(editRes.ok).toBe(true);
    expect(rt.budgetLeft).toBe(prevBudget - 40);
    expect(applyMiniParkEdit(rt, 7, 7, 'empty').ok).toBe(true);
    expect(rt.budgetLeft).toBe(prevBudget - 20); // 50% refund!

    // Bench & Bin sweeps nearby litter cleanly
    rt.litter[7 * 8 + 6] = 2;
    expect(applyMiniParkEdit(rt, 7, 7, 'bench_bin').ok).toBe(true);
    expect(rt.litter[7 * 8 + 6]).toBe(0);
  });

  it('applies Mini-Park Blueprint to WorldState, boosts Theme Park Synergy & survives binary save/load', () => {
    const w = new WorldState('living_pantheon', 8201);
    w.infiniteMana = true;
    const civ = w.getChosenCiv();
    civ.era = 3;
    for (let y = 14; y < 32; y++) {
      for (let x = 14; x < 32; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = civ.id;
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.powered = true;
        t.watered = true;
        t.roadConnected = true;
      }
    }

    w.applyToolToTiles('civ_roller_coaster', [{ x: 16, y: 16 }]);
    w.applyToolToTiles('civ_ferris_wheel', [{ x: 21, y: 16 }]);
    evaluateCitySystems(w);
    const baseTourGold = civ.themeParkSynergy?.tourismGoldBonus ?? 0;
    const baseAtt = civ.themeParkSynergy?.attendanceMult ?? 1;

    // Build and export a 4★/5★ Pro Loop park with Cyber Neon palette & Turbo dispatch
    const rt = createMiniParkRuntime();
    rt.grid = createPresetGrid('pro_loop');
    rt.palette = 'electric_neon';
    rt.dispatchMode = 'turbo';
    for (let i = 0; i < 60; i++) stepMiniParkRuntime(rt, 0.1);
    const design = exportMiniParkData(rt);
    expect(design.stars).toBeGreaterThanOrEqual(4);

    expect(w.applyThemeParkMiniGameDesign(civ.id, design)).toBe(true);
    expect(civ.themeParkSynergy?.tourismGoldBonus).toBeGreaterThan(baseTourGold + 10);
    expect(civ.themeParkSynergy?.attendanceMult).toBeGreaterThan(baseAtt);
    expect(civ.themeParkSynergy?.miniParkStars).toBe(design.stars);
    expect(civ.themeParkSynergy?.miniParkPalette).toBe('electric_neon');
    expect(civ.themeParkSynergy?.miniParkDispatch).toBe('turbo');

    // Verify LV & Transit ridership synergy wiring functions receive Studio bonus
    const lots = collectThemeParkLots(w.tiles, civ.id);
    const tpEv = evaluateThemeParkSynergy(lots, design);
    expect(tpEv.summary.miniParkDispatch).toBe('turbo');
    const transitBase = themeParkTransitRidershipMult({ from: { x: 16, y: 16 }, to: { x: 24, y: 24 } }, tpEv.zones, 0);
    const transitWithStudio = themeParkTransitRidershipMult({ from: { x: 16, y: 16 }, to: { x: 24, y: 24 } }, tpEv.zones, design.stars);
    expect(transitWithStudio).toBeGreaterThan(transitBase);
    applyThemeParkLandValue(w.tiles, tpEv.zones, design.stars);
    expect(w.tiles[16][16].landValue).toBeGreaterThan(40);

    // Persists through full serialize / deserialize save-game cycle!
    const w2 = WorldState.deserialize(w.serialize());
    const civ2 = w2.getChosenCiv();
    expect(civ2.themeParkMiniGame?.gridCode).toBe(design.gridCode);
    expect(civ2.themeParkMiniGame?.palette).toBe('electric_neon');
    expect(civ2.themeParkMiniGame?.dispatchMode).toBe('turbo');
    expect(civ2.themeParkSynergy?.miniParkStars).toBe(design.stars);
    expect(civ2.themeParkSynergy?.miniParkDispatch).toBe('turbo');
    expect(civ2.themeParkSynergy?.tourismGoldBonus).toBe(civ.themeParkSynergy?.tourismGoldBonus);
  });

  it('compiles Mini-Park layouts into non-overlapping rotatable 3D blueprints, builds them onto the map with road hookup & atomic Undo/Redo, and supports Auto-Build', () => {
    const proGrid = createPresetGrid('pro_loop');
    const bp0 = compileMiniParkBlueprint(proGrid, 0);
    const bp1 = compileMiniParkBlueprint(proGrid, 1);
    const bp2 = compileMiniParkBlueprint(proGrid, 2);
    const bp3 = compileMiniParkBlueprint(proGrid, 3);

    expect(bp0.width).toBeGreaterThanOrEqual(8);
    expect(bp0.height).toBeGreaterThanOrEqual(8);
    expect(bp1.width).toBe(bp0.height);
    expect(bp1.height).toBe(bp0.width);
    expect(bp2.width).toBe(bp0.width);
    expect(bp3.width).toBe(bp0.height);

    // Every rotation must have zero overlapping tiles and include all 5 hero theme park kinds
    for (const bp of [bp0, bp1, bp2, bp3]) {
      const seen = new Set<string>();
      const kinds = new Set(bp.pieces.map((p) => p.structure));
      expect(kinds.has('roller_coaster')).toBe(true);
      expect(kinds.has('ferris_wheel')).toBe(true);
      expect(kinds.has('water_park')).toBe(true);
      expect(kinds.has('theme_plaza')).toBe(true);
      expect(kinds.has('theme_park_gate')).toBe(true);
      expect(kinds.has('pedestrian_street')).toBe(true);
      expect(bp.entranceLocal.dx).toBeGreaterThanOrEqual(0);
      expect(bp.entranceLocal.dx).toBeLessThan(bp.width);
      expect(bp.entranceLocal.dy).toBeGreaterThanOrEqual(0);
      expect(bp.entranceLocal.dy).toBeLessThan(bp.height);
      for (const p of bp.pieces) {
        for (let dy = 0; dy < p.h; dy++) {
          for (let dx = 0; dx < p.w; dx++) {
            const key = `${p.dx + dx},${p.dy + dy}`;
            expect(seen.has(key), `overlap at ${key} rot=${bp.rot}`).toBe(false);
            seen.add(key);
          }
        }
      }
    }

    // Build a clean test world with an existing road & build out the Mini-Park interactively
    const w = new WorldState('living_pantheon', 8209);
    w.infiniteMana = true;
    const civ = w.getChosenCiv();
    civ.era = 3;
    for (let y = 10; y < 50; y++) {
      for (let x = 10; x < 50; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = civ.id;
        t.structure = 'none';
        t.zone = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.elevatedDeck = undefined;
        t.subwayTunnel = undefined;
      }
    }
    // Lay a road right south of the target stamp site so auto-road spur connects it
    const stampOx = 16;
    const stampOy = 16;
    const roadY = stampOy + bp0.height + 2;
    for (let x = 12; x < 44; x++) {
      w.tiles[roadY][x].structure = 'road';
      w.tiles[roadY][x].roadStyle = 'street';
      w.tiles[roadY][x].buildProgress = 100;
    }

    const rt = createMiniParkRuntime();
    rt.grid = proGrid;
    rt.palette = 'electric_neon';
    rt.dispatchMode = 'turbo';
    warmupMiniParkRuntime(rt, 2.0);
    const design = exportMiniParkData(rt);

    // Building over water on an occupied attraction tile must fail cleanly
    const waterX = stampOx + bp0.pieces[0].dx;
    const waterY = stampOy + bp0.pieces[0].dy;
    w.tiles[waterY][waterX].terrain = 'water';
    w.tiles[waterY][waterX].elevation = 0;
    expect(w.buildThemeParkBlueprintAt(civ.id, design, stampOx, stampOy, 0).ok).toBe(false);
    w.tiles[waterY][waterX].terrain = 'grass';
    w.tiles[waterY][waterX].elevation = 1;

    // Interactive map build stamps all structures, connects street spur, and achieves Tier 3 Kingdom!
    const built = w.buildThemeParkBlueprintAt(civ.id, design, stampOx, stampOy, 0, { connectRoad: true });
    expect(built.ok).toBe(true);
    expect(built.placedCount).toBe(bp0.pieces.length);
    expect(built.roadConnectedTiles).toBeGreaterThan(0);
    expect(civ.themeParkSynergy?.tier).toBe(3);
    expect(civ.themeParkSynergy?.miniParkPalette).toBe('electric_neon');

    // Verify 1-step atomic Undo clears all stamped structures cleanly and Redo restores them
    const focus = built.focusTile!;
    expect(w.tiles[focus.y][focus.x].structure).not.toBe('none');
    expect(w.undo().restored).toBe(true);
    expect(w.tiles[focus.y][focus.x].structure).toBe('none');
    expect(w.redo().restored).toBe(true);
    expect(w.tiles[focus.y][focus.x].structure).not.toBe('none');

    // Auto-Build finds a second open roadside spot automatically without overlapping the first park!
    const autoBuilt = w.autoBuildThemeParkBlueprint(civ.id, design);
    expect(autoBuilt.ok).toBe(true);
    expect(autoBuilt.placedCount).toBeGreaterThan(10);
    expect(autoBuilt.center).not.toBeNull();
  });
});
