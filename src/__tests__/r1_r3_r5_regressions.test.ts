import { describe, expect, it } from 'vitest';
import { clampZoom, MIN_ZOOM } from '../render/isoMath.ts';
import { CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { stepElementsTick, stepWeatherRealtime } from '../sim/elements.ts';
import { WorldState } from '../sim/engine.ts';
import { SHOWCASE_OFFSET } from '../sim/showcaseCity.ts';
import { MAP_SIZE, ToolId } from '../types.ts';
import { cachedShowcaseWorld } from './helpers/fastWorldClone.ts';

function clearFlatGrass(world: WorldState, x0: number, y0: number, x1: number, y1: number): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.moisture = 40;
      t.fertility = 50;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.onFire = 0;
      t.lavaAge = 0;
      t.blessedTimer = 0;
    }
  }
}

describe('M1 Regressions — R1, R3, R4, R5, R6', () => {
  // =========================================================================
  // R1 — Road Creation Hook Fix
  // =========================================================================
  it('R1: planCorridor keeps straight drags straight despite ±1 tile wobble (both flipBend modes)', () => {
    const world = new WorldState('living_pantheon', 101);
    world.infiniteMana = true;
    clearFlatGrass(world, 15, 15, 35, 35);

    const cases: Array<{ start: { x: number; y: number }; end: { x: number; y: number }; fixedAxis: 'x' | 'y'; fixedVal: number }> = [
      { start: { x: 20, y: 20 }, end: { x: 30, y: 21 }, fixedAxis: 'y', fixedVal: 20 },
      { start: { x: 20, y: 20 }, end: { x: 30, y: 19 }, fixedAxis: 'y', fixedVal: 20 },
      { start: { x: 20, y: 20 }, end: { x: 21, y: 30 }, fixedAxis: 'x', fixedVal: 20 },
      { start: { x: 20, y: 20 }, end: { x: 19, y: 30 }, fixedAxis: 'x', fixedVal: 20 },
    ];

    for (const c of cases) {
      for (const flipBend of [false, true]) {
        const plan = world.planCorridor({
          tool: 'civ_road',
          start: c.start,
          end: c.end,
          flipBend,
          allowDiagonal: true,
          snap: true,
        });
        expect(plan.coords).toHaveLength(11);
        for (const pt of plan.coords) {
          expect(pt[c.fixedAxis]).toBe(c.fixedVal);
        }
      }
    }
  });

  it('R1: findSnapEndpoint only snaps collinearly forward on straight drags and clamps wobble before snap', () => {
    const world = new WorldState('living_pantheon', 102);
    world.infiniteMana = true;
    clearFlatGrass(world, 15, 15, 35, 35);

    // Perpendicular neighbors at (26,21) and (26,19) must NOT deflect straight drag (20,20)->(26,20)
    world.tiles[21][26].structure = 'road';
    world.tiles[19][26].structure = 'road';
    const noDeflect = world.planCorridor({
      tool: 'civ_road',
      start: { x: 20, y: 20 },
      end: { x: 26, y: 20 },
      snap: true,
    });
    expect(noDeflect.snapTarget).toBeUndefined();
    expect(noDeflect.coords).toHaveLength(7);
    expect(noDeflect.coords.every((p) => p.y === 20)).toBe(true);

    // Adjacent perpendicular road at (26,22) must NOT amplify a 1-tile wobble (20,20)->(26,21)
    world.tiles[22][26].structure = 'road';
    const clampedBeforeSnap = world.planCorridor({
      tool: 'civ_road',
      start: { x: 20, y: 20 },
      end: { x: 26, y: 21 },
      snap: true,
    });
    expect(clampedBeforeSnap.coords).toHaveLength(7);
    expect(clampedBeforeSnap.coords.every((p) => p.y === 20)).toBe(true);

    // Collinear forward road segment at (27,20)-(28,20) SHOULD snap straight forward along y === 20
    world.tiles[20][27].structure = 'road';
    world.tiles[20][28].structure = 'road';
    const forwardSnap = world.planCorridor({
      tool: 'civ_road',
      start: { x: 20, y: 20 },
      end: { x: 26, y: 20 },
      snap: true,
    });
    expect(forwardSnap.snapTarget).toEqual({ x: 27, y: 20 });
    expect(forwardSnap.coords).toHaveLength(8);
    expect(forwardSnap.coords.every((p) => p.y === 20)).toBe(true);
  });

  it('R1: computeDragTiles fallback straightens ±1 drift while preserving L-bends, 1x1 corners, block rings, diagonals & straightLock', () => {
    const world = new WorldState('living_pantheon', 103);
    world.infiniteMana = true;
    clearFlatGrass(world, 15, 15, 35, 35);

    const lineTools: ToolId[] = ['civ_road', 'civ_rail', 'civ_wall', 'civ_aqueduct', 'civ_plaza', 'civ_canal'];
    for (const tool of lineTools) {
      const pts = world.computeDragTiles(tool, { x: 20, y: 20 }, { x: 28, y: 21 });
      expect(pts, tool).toHaveLength(9);
      expect(pts.every((p) => p.y === 20), tool).toBe(true);
    }

    // Preserved L-bend when min(|dx|, |dy|) >= 2
    const lA = world.computeDragTiles('civ_road', { x: 20, y: 20 }, { x: 24, y: 22 }, { flipBend: false });
    const lB = world.computeDragTiles('civ_road', { x: 20, y: 20 }, { x: 24, y: 22 }, { flipBend: true });
    expect(lA).not.toEqual(lB);
    expect(lA.some((p) => p.y === 22)).toBe(true);

    // Preserved 1x1 corner
    const corner = world.computeDragTiles('civ_road', { x: 20, y: 20 }, { x: 21, y: 21 });
    expect(corner).toHaveLength(3);

    // Preserved blockGrid 2-row ring
    const ring = world.computeDragTiles('civ_road', { x: 20, y: 20 }, { x: 28, y: 21 }, { blockGrid: true });
    expect(ring).toHaveLength(18);
    expect(ring.some((p) => p.y === 21)).toBe(true);

    // Preserved diagonal_45
    const diag = world.planCorridor({
      tool: 'civ_road',
      start: { x: 20, y: 20 },
      end: { x: 25, y: 25 },
      allowDiagonal: true,
    });
    expect(diag.mode).toBe('diagonal_45');
    expect(diag.coords).toHaveLength(6);

    // Preserved Shift straightLock
    const locked = world.planCorridor({
      tool: 'civ_road',
      start: { x: 20, y: 20 },
      end: { x: 30, y: 21 },
      straightLock: true,
    });
    expect(locked.mode).toBe('straight_lock');
    expect(locked.coords.every((p) => p.y === 20)).toBe(true);
  });

  // =========================================================================
  // R3 — Autobuild Assistant Persistence Fix
  // =========================================================================
  it('R3: restoreFromSnapshot defaults missing autoBuild to true and preserves explicit false', () => {
    const world = new WorldState('living_pantheon', 104);
    const snap = world.toSnapshot();
    const chosenIdx = snap.civs.findIndex((c) => c.id === snap.chosenCivId);
    expect(chosenIdx).toBeGreaterThanOrEqual(0);

    // Strip autoBuild to simulate legacy/corrupt snapshot
    delete (snap.civs[chosenIdx] as unknown as Record<string, unknown>).autoBuild;
    const restoredDefault = WorldState.deserialize(JSON.stringify(snap));
    expect(restoredDefault.getChosenCiv().autoBuild).toBe(true);

    // Explicit false remains false
    snap.civs[chosenIdx].autoBuild = false;
    const restoredFalse = WorldState.deserialize(JSON.stringify(snap));
    expect(restoredFalse.getChosenCiv().autoBuild).toBe(false);
  });

  it('R3: undo() and redo() preserve current civ.autoBuild instead of reverting it', () => {
    const world = new WorldState('living_pantheon', 105);
    world.infiniteMana = true;
    clearFlatGrass(world, 30, 30, 40, 40);
    const chosen = world.getChosenCiv();
    chosen.autoBuild = true;

    // Make an undoable edit while autoBuild is true
    const res1 = world.applyToolToTiles('civ_road', [{ x: 32, y: 32 }]);
    expect(res1.appliedCount).toBe(1);

    // User toggles autoBuild off, then hits undo -> must stay false
    chosen.autoBuild = false;
    expect(world.undo().restored).toBe(true);
    expect(world.getChosenCiv().autoBuild).toBe(false);

    // User toggles autoBuild back on, then hits redo -> must stay true
    world.getChosenCiv().autoBuild = true;
    expect(world.redo().restored).toBe(true);
    expect(world.getChosenCiv().autoBuild).toBe(true);
  });

  it('R3 & R6: static contracts for HUD switch blur, Space guard, and modal/debug coordinates', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      readFileSync(filePath: string, encoding: string): string;
    };
    const repoRoot = decodeURIComponent(new URL('../../', import.meta.url).pathname);
    const mainTs = fsMod.readFileSync(`${repoRoot}src/main.ts`, 'utf8');
    const debugBridgeTs = fsMod.readFileSync(`${repoRoot}src/app/debugBridge.ts`, 'utf8');
    const modalsTs = fsMod.readFileSync(`${repoRoot}src/ui/modals.ts`, 'utf8');

    // R3: HUD switches blur on change & Space is handled cleanly before INPUT return
    for (const sw of [
      'manaSwitch',
      'cycleSwitch',
      'audioSwitch',
      'sfxMutedSwitch',
      'problemBadgesSwitch',
      'autoBuildSwitch',
      'autoGridSwitch',
    ]) {
      expect(mainTs).toMatch(new RegExp(`blurSwitchIfPointerFocused\\(hud\\.${sw}\\)`));
    }
    expect(mainTs).toContain('isHudSwitch');
    expect(mainTs).toMatch(/if \(e\.code === 'Space' && isHudSwitch && !switchKeyboardFocused\)/);
    expect(mainTs).toMatch(/activeEl\.closest\([^)]*button/);

    // R6: modals.ts Wrath quick-cast & main.ts loadShowcase
    expect(modalsTs).not.toContain('Math.min(52,');
    expect(modalsTs).toContain('Math.min(MAP_SIZE - 2, center.x + 6)');
    expect(mainTs).not.toContain('{ x: 58, y: 58 }');
    expect(debugBridgeTs).not.toContain('{ x: 58, y: 58 }');
    expect(debugBridgeTs).toContain('Math.floor(MAP_SIZE / 2)');
    expect(debugBridgeTs).toMatch(/loadShowcase:\s*\(\)\s*=>\s*\{[\s\S]*?syncHudPlannerToggles\(\)/);
  });

  // =========================================================================
  // R4 — Map Expansion (256x256), Zoom, Compact Save & Legacy Migration
  // =========================================================================
  it('R4: map constants, MIN_ZOOM, compact showcase save < 2.5 MB, and lossless tile round-trip', () => {
    expect(MAP_SIZE).toBe(256);
    expect(CHUNKS_PER_SIDE).toBe(16);
    expect(SHOWCASE_OFFSET).toBe(64);
    expect(MIN_ZOOM).toBe(0.13);
    expect(clampZoom(0.05)).toBe(0.13);

    const showcase = cachedShowcaseWorld();
    // Inject rich edge-case fields on a couple tiles to test lossless packed_b64_v1 encoding
    const edgeTile = showcase.tiles[100][100];
    edgeTile.dirFlow = [1.5, 2.25, 0.5, 3.75];
    edgeTile.bridgeGroupId = 42;
    edgeTile.roadCondition = 67;
    edgeTile.tollFee = 2;
    edgeTile.tollRevenue = 18;
    edgeTile.noiseLevel = 44;
    edgeTile.parkingOccupancyPct = 73;
    edgeTile.bottleneckDelaySec = 14;
    edgeTile.historic = true;

    const compactJson = showcase.serialize();
    expect(compactJson.length).toBeLessThan(2_500_000);
    const parsedMeta = JSON.parse(compactJson) as { tileEncoding?: string; mapSize?: number };
    expect(parsedMeta.tileEncoding).toBe('packed_b64_v1');
    expect(parsedMeta.mapSize).toBe(256);

    const fromCompact = WorldState.deserialize(compactJson);
    const fromFull = WorldState.deserialize(JSON.stringify(showcase.toSnapshot()));

    expect(fromCompact.tiles.length).toBe(256);
    expect(fromCompact.tiles[0].length).toBe(256);
    expect(fromCompact.units.length).toBe(fromFull.units.length);
    expect(fromCompact.transitLines.length).toBe(fromFull.transitLines.length);

    // Check edge tile properties specifically
    const rtEdge = fromCompact.tiles[100][100];
    expect(rtEdge.dirFlow).toEqual([1.5, 2.25, 0.5, 3.75]);
    expect(rtEdge.bridgeGroupId).toBe(42);
    expect(rtEdge.roadCondition).toBe(67);
    expect(rtEdge.tollFee).toBe(2);
    expect(rtEdge.tollRevenue).toBe(18);
    expect(rtEdge.noiseLevel).toBe(44);
    expect(rtEdge.parkingOccupancyPct).toBe(73);
    expect(rtEdge.bottleneckDelaySec).toBe(14);
    expect(rtEdge.historic).toBe(true);

    // Verify all 82,944 tiles match between compact deserialize and full snapshot deserialize
    const mismatches: string[] = [];
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const a = fromCompact.tiles[y][x];
        const b = fromFull.tiles[y][x];
        if (
          a.terrain !== b.terrain ||
          a.elevation !== b.elevation ||
          a.structure !== b.structure ||
          a.roadStyle !== b.roadStyle ||
          a.bridgeKind !== b.bridgeKind ||
          a.landValue !== b.landValue ||
          (a.multiTileOrigin?.x ?? null) !== (b.multiTileOrigin?.x ?? null) ||
          (a.multiTileOrigin?.y ?? null) !== (b.multiTileOrigin?.y ?? null)
        ) {
          mismatches.push(`(${x},${y})`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('R4: expandLegacySnapshot centers 192x192 and 128x128 saves onto 256x256 including transitLines[].stops', () => {
    const base = new WorldState('living_pantheon', 106);

    for (const oldSize of [192, 128]) {
      const snap = base.toSnapshot();
      const offset = Math.floor((MAP_SIZE - oldSize) / 2);
      snap.tiles = Array.from({ length: oldSize }, (_, oy) =>
        Array.from({ length: oldSize }, (_, ox) => ({
          ...snap.tiles[oy][ox],
          x: ox,
          y: oy,
          multiTileOrigin: null,
          multiTileSize: null,
        }))
      );
      snap.tiles[20][25].terrain = 'grass';
      snap.tiles[20][25].elevation = 1;
      snap.tiles[20][25].structure = 'road';
      snap.tiles[20][25].ownerCivId = snap.chosenCivId;
      snap.transitLines = [
        {
          id: 'legacy-bus',
          civId: snap.chosenCivId,
          customEdited: true,
          from: { x: 20, y: 20 },
          to: { x: 30, y: 20 },
          mode: 'bus',
          riders: 12,
          path: [{ x: 20, y: 20 }, { x: 25, y: 20 }, { x: 30, y: 20 }],
          stops: [{ x: 25, y: 20 }],
        },
      ];

      const restored = WorldState.deserialize(JSON.stringify(snap));
      expect(restored.tiles.length).toBe(256);
      const line = restored.transitLines.find((l) => l.id === 'legacy-bus');
      expect(line).toBeDefined();
      expect(line?.from).toEqual({ x: 20 + offset, y: 20 + offset });
      expect(line?.to).toEqual({ x: 30 + offset, y: 20 + offset });
      expect(line?.stops).toEqual([{ x: 25 + offset, y: 20 + offset }]);
    }
  });

  // =========================================================================
  // R5-sim — Miracle Visual Highlight Contract & Scorched Recovery
  // =========================================================================
  it('R5-sim: miracles emit transient MiracleHighlights that decay in real time (unpaused & paused) without erasing blessedTimer', () => {
    const world = new WorldState('living_pantheon', 107);
    world.infiniteMana = true;
    clearFlatGrass(world, 60, 60, 80, 80);

    // 1) Cast bless_fertility and verify highlight + blessedTimer
    const resBless = world.applyToolToTiles('bless_fertility', [{ x: 70, y: 70 }, { x: 71, y: 70 }]);
    expect(resBless.appliedCount).toBe(2);
    expect(world.miracleHighlights).toHaveLength(1);
    const hBless = world.miracleHighlights[0];
    expect(hBless.kind).toBe('bless_fertility');
    expect(hBless.maxDuration).toBeGreaterThanOrEqual(1.5);
    expect(hBless.maxDuration).toBeLessThanOrEqual(2.2);
    expect(world.tiles[70][70].blessedTimer).toBeGreaterThan(0);

    // Decay while PAUSED via stepVisualEffectsRealtime
    world.stepVisualEffectsRealtime(1.0);
    expect(world.miracleHighlights).toHaveLength(1);
    expect(world.miracleHighlights[0].timer).toBeCloseTo(hBless.maxDuration - 1.0, 5);
    world.stepVisualEffectsRealtime(1.5);
    expect(world.miracleHighlights).toHaveLength(0);
    // Gameplay blessedTimer remains intact
    expect(world.tiles[70][70].blessedTimer).toBeGreaterThan(0);

    // 2) Cast additional divine powers and verify unpaused stepRealtime decays them cleanly
    const powers: ToolId[] = [
      'spawn_ore',
      'rain_cloud',
      'sun_inspire',
      'heal_shield',
      'spark_settlers',
      'summon_avatar',
      'lightning_bolt',
      'meteor_strike',
      'tornado',
      'volcano',
      'spawn_dragon',
      'spawn_behemoth',
      'spawn_kraken',
    ];
    for (const power of powers) {
      clearFlatGrass(world, 65, 65, 75, 75);
      world.miracleHighlights = [];
      const res = world.applyToolToTiles(power, [{ x: 70, y: 70 }]);
      expect(res.appliedCount, power).toBeGreaterThan(0);
      expect(world.miracleHighlights.length, power).toBe(1);
      expect(world.miracleHighlights[0].kind).toBe(power);
      expect(world.miracleHighlights[0].maxDuration).toBeGreaterThanOrEqual(1.5);
      expect(world.miracleHighlights[0].maxDuration).toBeLessThanOrEqual(2.2);

      world.stepRealtime(2.5);
      expect(world.miracleHighlights, power).toHaveLength(0);
    }
  });

  it('R5-sim: amphitheater and solar_blessing weather do NOT emit miracleHighlights, and dry scorched tiles recover to grass', () => {
    const world = new WorldState('living_pantheon', 108);
    world.infiniteMana = true;
    clearFlatGrass(world, 50, 50, 62, 62);
    const chosen = world.getChosenCiv();
    chosen.autoBuild = false;

    // Place amphitheater
    for (let y = 54; y <= 58; y++) {
      for (let x = 54; x <= 58; x++) {
        world.tiles[y][x].ownerCivId = chosen.id;
      }
    }
    world.tiles[56][56].structure = 'amphitheater';
    world.tiles[56][56].buildProgress = 100;
    world.tiles[56][57].blessedTimer = 0;

    world.miracleHighlights = [];
    world.stepWorldTick();
    expect(world.tiles[56][57].blessedTimer).toBeGreaterThan(0);
    expect(world.miracleHighlights).toHaveLength(0);

    // Active solar_blessing weather cell steps without re-triggering highlights
    world.weather = [
      {
        id: world.nextId(),
        type: 'solar_blessing',
        x: 56.5,
        y: 56.5,
        vx: 0,
        vy: 0,
        radius: 4.5,
        duration: 10,
        maxDuration: 10,
      },
    ];
    stepWeatherRealtime(world, 1.0);
    expect(world.miracleHighlights).toHaveLength(0);

    // Dry scorched tile (onFire === 0, moisture <= 35) recovers to grass over macro element ticks
    const scorched = world.tiles[52][52];
    scorched.terrain = 'scorched';
    scorched.onFire = 0;
    scorched.moisture = 30;
    for (let i = 0; i < 120 && scorched.terrain === 'scorched'; i++) {
      stepElementsTick(world);
    }
    expect(scorched.terrain).toBe('grass');
    expect(scorched.fertility).toBeGreaterThanOrEqual(48);
  });

  // =========================================================================
  // Iteration 2 Regressions — Challenger Edge-Case Fixes
  // =========================================================================
  it('R1 Iter2: computeDragTiles straightLock locks civ_subway/civ_canal/civ_wall/civ_aqueduct/civ_plaza to cardinal axis', () => {
    const world = new WorldState('living_pantheon', 109);
    clearFlatGrass(world, 120, 120, 145, 145);

    const tools: ToolId[] = ['civ_subway', 'civ_canal', 'civ_wall', 'civ_aqueduct', 'civ_plaza'];
    for (const tool of tools) {
      const horiz = world.computeDragTiles(
        tool,
        { x: 130, y: 130 },
        { x: 135, y: 129 },
        { straightLock: true }
      );
      expect(horiz, `${tool} horizontal straightLock`).toHaveLength(6);
      expect(horiz.every((p) => p.y === 130), `${tool} y locked`).toBe(true);

      const vert = world.computeDragTiles(
        tool,
        { x: 130, y: 130 },
        { x: 132, y: 137 },
        { straightLock: true }
      );
      expect(vert, `${tool} vertical straightLock`).toHaveLength(8);
      expect(vert.every((p) => p.x === 130), `${tool} x locked`).toBe(true);
    }
  });

  it('R1 Iter2: findSnapEndpoint skips snapping when ending on rail_track, rail_bridge, roundabout, or elevated highway', () => {
    const world = new WorldState('living_pantheon', 110);
    clearFlatGrass(world, 95, 95, 120, 120);

    // Rail ending ON rail_track at (102,101) with adjacent rail_track at (102,102)
    world.tiles[101][102].structure = 'rail_track';
    world.tiles[102][102].structure = 'rail_track';
    const railPlan = world.planCorridor({
      tool: 'civ_rail',
      start: { x: 100, y: 100 },
      end: { x: 102, y: 101 },
      snap: true,
    });
    expect(railPlan.snapTarget).toBeUndefined();
    expect(railPlan.coords[railPlan.coords.length - 1]).toEqual({ x: 102, y: 101 });

    // Road ending ON roundabout at (105,105) with adjacent 3-way road
    world.tiles[105][105].structure = 'roundabout';
    world.tiles[105][106].structure = 'road';
    world.tiles[104][106].structure = 'road';
    world.tiles[106][106].structure = 'road';
    world.tiles[105][107].structure = 'road';
    const roundaboutPlan = world.planCorridor({
      tool: 'civ_road',
      start: { x: 102, y: 105 },
      end: { x: 105, y: 105 },
      snap: true,
    });
    expect(roundaboutPlan.snapTarget).toBeUndefined();

    // Highway ending ON elevated highway at (110,102) with partner deck at (110,103)
    world.tiles[102][110].elevatedDeck = {
      kind: 'highway',
      roadDir: 2,
      partnerOffset: { x: 0, y: 1 },
    };
    world.tiles[103][110].elevatedDeck = {
      kind: 'highway',
      roadDir: 2,
      partnerOffset: { x: 0, y: -1 },
    };
    const hwyPlan = world.planCorridor({
      tool: 'civ_highway',
      start: { x: 108, y: 100 },
      end: { x: 110, y: 102 },
      snap: true,
    });
    expect(hwyPlan.snapTarget).toBeUndefined();
  });

  it('R1 Iter2: allowDiagonal + snap keeps near-45 degree diagonal drags in diagonal_45 mode', () => {
    const world = new WorldState('living_pantheon', 111);
    clearFlatGrass(world, 95, 95, 115, 115);

    // Adjacent deg=1 road at (107,105)-(108,105) must not pull (100,100)->(106,105) into ortho_l
    world.tiles[105][107].structure = 'road';
    world.tiles[105][108].structure = 'road';
    const plan = world.planCorridor({
      tool: 'civ_road',
      start: { x: 100, y: 100 },
      end: { x: 106, y: 105 },
      allowDiagonal: true,
      snap: true,
    });
    expect(plan.mode).toBe('diagonal_45');
    expect(plan.snapTarget).toBeUndefined();
  });

  it('R4 Iter2: packed_b64_v1 preserves explicit wasteLoad: 0 and crimeRisk: 0 identically to toSnapshot across all 82,944 showcase tiles', () => {
    const showcase = cachedShowcaseWorld();
    const compactJson = showcase.serialize();
    expect(compactJson.length).toBeLessThan(2_500_000);

    const fromCompact = WorldState.deserialize(compactJson);
    const fromFull = WorldState.deserialize(JSON.stringify(showcase.toSnapshot()));
    expect(fromCompact.tiles).toEqual(fromFull.tiles);
  });
});
