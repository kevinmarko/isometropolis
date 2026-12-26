/**
 * "Day in the Life" Citizen & Commuter Trip Card tests.
 * Covers role-aware day phases, commute minute estimation, nearby bottleneck detection,
 * and FollowCamController.describeCommuteDiary HTML rendering for tracked & procedural citizens.
 */
import { describe, expect, it } from 'vitest';
import { FollowCamController } from '../render/followCam.ts';
import {
  buildProceduralCitizenLifeStory,
  buildUnitLifeStory,
  computeCitizenDayPhase,
  detectCommuteBottleneck,
  estimateCommuteMinutes,
} from '../sim/citizenLifeStory.ts';
import { MAP_SIZE, type Tile, type UnitAgent, type WorldContext } from '../types.ts';

function makeTile(x: number, y: number, over: Partial<Tile> = {}): Tile {
  return {
    x,
    y,
    terrain: 'grass',
    elevation: 0,
    resource: 'none',
    resourceAmount: 0,
    structure: 'none',
    buildProgress: 100,
    ownerCivId: 1,
    districtId: null,
    trafficLoad: 15,
    bottleneckDelaySec: 0,
    transitCoverage: 20,
    noiseLevel: 20,
    pollution: 5,
    crimeRisk: 5,
    ...over,
  } as Tile;
}

function makeWorld(opts?: {
  dayTime?: number;
  tileOverrides?: Array<Partial<Tile> & { x: number; y: number }>;
  units?: UnitAgent[];
}): WorldContext {
  const tiles: Tile[][] = Array.from({ length: MAP_SIZE }, () => []);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      tiles[y][x] = makeTile(x, y);
    }
  }
  for (const ov of opts?.tileOverrides ?? []) {
    tiles[ov.y][ov.x] = makeTile(ov.x, ov.y, ov);
  }
  const civ = { id: 1, name: 'Aurelia', festivalTimer: 0 };
  return {
    chosenCivId: 1,
    dayTime: opts?.dayTime ?? 0.35,
    tiles,
    units: opts?.units ?? [],
    districts: [],
    transitLines: [],
    getCiv: (id: number | null) => (id === 1 ? civ : undefined),
  } as unknown as WorldContext;
}

describe('computeCitizenDayPhase', () => {
  it('maps dawn, midday, afternoon, evening rush, and night for commuters', () => {
    expect(computeCitizenDayPhase(0.15)).toBe('🌅 Morning Commute');
    expect(computeCitizenDayPhase(0.35)).toBe('💼 Midday Shift');
    expect(computeCitizenDayPhase(0.62)).toBe('🛍️ Afternoon Errands');
    expect(computeCitizenDayPhase(0.75)).toBe('🌇 Evening Rush Home');
    expect(computeCitizenDayPhase(0.90)).toBe('🌙 Night Shift & Leisure');
    expect(computeCitizenDayPhase(0.03)).toBe('🌙 Night Shift & Leisure');
  });

  it('normalizes wrapped and non-finite dayTime values', () => {
    expect(computeCitizenDayPhase(1.15)).toBe('🌅 Morning Commute');
    expect(computeCitizenDayPhase(-0.05)).toBe('🌙 Night Shift & Leisure');
    expect(computeCitizenDayPhase(Number.NaN)).toBe('💼 Midday Shift');
  });

  it('produces role-aware labels for hunters, boats, and freight', () => {
    expect(computeCitizenDayPhase(0.14, 'hunter')).toBe('🌅 Dawn Track');
    expect(computeCitizenDayPhase(0.40, 'hunter')).toBe('🏹 Field Hunt');
    expect(computeCitizenDayPhase(0.18, 'boat')).toBe('🌅 Early Cast');
    expect(computeCitizenDayPhase(0.42, 'boat')).toBe('⛵ Open-Water Haul');
    expect(computeCitizenDayPhase(0.16, 'freight_truck')).toBe('🌅 Morning Dispatch');
    expect(computeCitizenDayPhase(0.45, 'cargo_ship')).toBe('📦 Midday Freight');
    expect(computeCitizenDayPhase(0.74, 'freight_truck')).toBe('🌇 Evening Freight Run');
    expect(computeCitizenDayPhase(0.92, 'boat')).toBe('🌙 Moored at Dock');
  });
});

describe('estimateCommuteMinutes', () => {
  it('strictly increases under heavier trafficLoad and bottleneckDelaySec', () => {
    const home = { x: 4, y: 4 };
    const work = { x: 14, y: 10 };
    const clear = makeTile(8, 6, { trafficLoad: 10, bottleneckDelaySec: 0, transitCoverage: 10 });
    const heavy = makeTile(8, 6, { trafficLoad: 85, bottleneckDelaySec: 0, transitCoverage: 10 });
    const delayed = makeTile(8, 6, { trafficLoad: 85, bottleneckDelaySec: 25, transitCoverage: 10 });

    const minClear = estimateCommuteMinutes(home, work, clear);
    const minHeavy = estimateCommuteMinutes(home, work, heavy);
    const minDelayed = estimateCommuteMinutes(home, work, delayed);

    expect(minHeavy).toBeGreaterThan(minClear);
    expect(minDelayed).toBeGreaterThan(minHeavy);
  });

  it('drops on transit lines and under high transitCoverage', () => {
    const home = { x: 4, y: 4 };
    const work = { x: 14, y: 10 };
    const road = makeTile(8, 6, { trafficLoad: 60, bottleneckDelaySec: 10, transitCoverage: 15 });
    const covered = makeTile(8, 6, { trafficLoad: 60, bottleneckDelaySec: 10, transitCoverage: 70 });

    const driveMin = estimateCommuteMinutes(home, work, road);
    const lineMin = estimateCommuteMinutes(home, work, road, { onTransitLine: true });
    const covMin = estimateCommuteMinutes(home, work, covered);

    expect(lineMin).toBeLessThan(driveMin);
    expect(covMin).toBeLessThan(driveMin);
    expect(covMin).toBe(lineMin);
  });

  it('clamps strictly to [3, 95] and defaults distance when coords match or are missing', () => {
    const extremeTile = makeTile(0, 0, { trafficLoad: 100, bottleneckDelaySec: 120, transitCoverage: 0 });
    expect(estimateCommuteMinutes({ x: 0, y: 0 }, { x: 120, y: 120 }, extremeTile)).toBe(95);

    const fastTile = makeTile(0, 0, { trafficLoad: 0, bottleneckDelaySec: 0, transitCoverage: 90 });
    const shortMin = estimateCommuteMinutes({ x: 2, y: 2 }, { x: 2, y: 3 }, fastTile, {
      onTransitLine: true,
      speed: 8,
    });
    expect(shortMin).toBeGreaterThanOrEqual(3);
    expect(shortMin).toBeLessThanOrEqual(95);

    const missing = estimateCommuteMinutes(null, null, undefined);
    const same = estimateCommuteMinutes({ x: 5, y: 5 }, { x: 5, y: 5 }, undefined);
    expect(missing).toBe(same);
    expect(estimateCommuteMinutes({ x: 2, y: 2 }, { x: 10, y: 2 }, undefined, { isWalker: true })).toBeGreaterThan(
      estimateCommuteMinutes({ x: 2, y: 2 }, { x: 10, y: 2 }, undefined)
    );
  });
});

describe('detectCommuteBottleneck', () => {
  it('returns null when curTile is missing or roads are clear', () => {
    const state = makeWorld({
      tileOverrides: [
        { x: 10, y: 10, structure: 'road', trafficLoad: 45, bottleneckDelaySec: 4 },
        { x: 12, y: 10, structure: 'bridge', trafficLoad: 64, bottleneckDelaySec: 11 },
      ],
    });
    expect(detectCommuteBottleneck(state, undefined)).toBeNull();
    expect(detectCommuteBottleneck(state, state.tiles[10][10])).toBeNull();
  });

  it('finds the worst congested road/bridge/roundabout within radius 4 and ignores beyond radius 4', () => {
    const state = makeWorld({
      tileOverrides: [
        { x: 10, y: 10, structure: 'road', trafficLoad: 68, bottleneckDelaySec: 5 }, // score 78
        { x: 13, y: 12, structure: 'bridge', trafficLoad: 72, bottleneckDelaySec: 14 }, // score 100 (worst in r=4)
        { x: 11, y: 11, structure: 'house', trafficLoad: 99, bottleneckDelaySec: 40 }, // not a road corridor
        { x: 15, y: 10, structure: 'roundabout', trafficLoad: 98, bottleneckDelaySec: 35 }, // outside r=4 (dx=5)
      ],
    });
    const hit = detectCommuteBottleneck(state, state.tiles[10][10], 4);
    expect(hit).toEqual({
      coord: { x: 13, y: 12 },
      label: 'Congested Bridge (72% load)',
    });
  });

  it('labels roundabouts and favors curTile on score ties', () => {
    const state = makeWorld({
      tileOverrides: [
        { x: 8, y: 8, structure: 'roundabout', trafficLoad: 80, bottleneckDelaySec: 10 },
        { x: 9, y: 8, structure: 'road', trafficLoad: 80, bottleneckDelaySec: 10 },
      ],
    });
    const hit = detectCommuteBottleneck(state, state.tiles[8][8], 4);
    expect(hit).toEqual({
      coord: { x: 8, y: 8 },
      label: 'Congested Roundabout (80% load)',
    });
  });

  it('clamps cleanly at map edges', () => {
    const state = makeWorld({
      tileOverrides: [{ x: 0, y: 0, structure: 'road', trafficLoad: 75, bottleneckDelaySec: 0 }],
    });
    expect(detectCommuteBottleneck(state, state.tiles[0][0], 4)).toEqual({
      coord: { x: 0, y: 0 },
      label: 'Congested Road (75% load)',
    });
  });
});

describe('FollowCamController.describeCommuteDiary trip card', () => {
  it('renders schedule chips, trip minutes, arrow, and bottleneck jump button for tracked sim units', () => {
    const unit = {
      id: 42,
      civId: 1,
      role: 'freight_truck',
      hp: 100,
      maxHp: 100,
      x: 10,
      y: 10,
      homeX: 6,
      homeY: 10,
      tx: 18,
      ty: 10,
      state: 'move',
      carryAmount: 0,
      carryType: 'food',
    } as UnitAgent;

    const state = makeWorld({
      dayTime: 0.16,
      units: [unit],
      tileOverrides: [
        { x: 6, y: 10, structure: 'house' },
        { x: 18, y: 10, structure: 'warehouse' },
        { x: 10, y: 10, structure: 'road', trafficLoad: 50, bottleneckDelaySec: 2 },
        { x: 12, y: 11, structure: 'bridge', trafficLoad: 84, bottleneckDelaySec: 15 },
      ],
    });

    const story = buildUnitLifeStory(state, unit);
    expect(story.dayPhaseLabel).toBe('🌅 Morning Dispatch');
    expect(story.transitModeBadge).toBe('🚚 Freight');
    expect(story.commuteEstimateMin).toBeGreaterThanOrEqual(3);
    expect(story.commuteEstimateMin).toBeLessThanOrEqual(95);
    expect(story.bottleneckCoord).toEqual({ x: 12, y: 11 });
    expect(story.bottleneckLabel).toBe('Congested Bridge (84% load)');

    const fc = new FollowCamController();
    fc.followUnit(42);
    const diary = fc.describeCommuteDiary(state);
    expect(diary.html).toContain('class="story-schedule-row"');
    expect(diary.html).toContain('🌅 Morning Dispatch');
    expect(diary.html).toContain('🚚 Freight');
    expect(diary.html).toContain(`⏱️ ~${story.commuteEstimateMin} min trip`);
    expect(diary.html).toContain('→');
    expect(diary.html).toContain('class="mini-btn story-bottleneck-btn"');
    expect(diary.html).toContain('data-story-jump="12,11"');
    expect(diary.html).toContain('🚦 Congested Bridge (84% load)');
  });

  it('omits bottleneck button on clear corridors and leaves wildlife fields untouched', () => {
    const walker = {
      id: 7,
      civId: 1,
      role: 'villager',
      hp: 10,
      x: 10,
      y: 10,
      homeX: 8,
      homeY: 10,
      tx: 14,
      ty: 10,
      state: 'move',
    } as UnitAgent;
    const deer = {
      id: 9,
      civId: null,
      role: 'wildlife',
      hp: 10,
      x: 10,
      y: 10,
      homeX: 10,
      homeY: 10,
      tx: 12,
      ty: 12,
      state: 'move',
    } as UnitAgent;

    const state = makeWorld({
      dayTime: 0.72,
      units: [walker, deer],
      tileOverrides: [
        { x: 8, y: 10, structure: 'house' },
        { x: 14, y: 10, structure: 'market' },
        { x: 10, y: 10, structure: 'road', trafficLoad: 25, bottleneckDelaySec: 0 },
      ],
    });

    const walkerStory = buildUnitLifeStory(state, walker);
    expect(walkerStory.bottleneckCoord).toBeNull();
    expect(walkerStory.transitModeBadge).toBe('🚶 On Foot');

    const wildStory = buildUnitLifeStory(state, deer);
    expect(wildStory.dayPhaseLabel).toBeUndefined();
    expect(wildStory.bottleneckLabel).toBeUndefined();

    const fc = new FollowCamController();
    fc.followUnit(7);
    const diary = fc.describeCommuteDiary(state);
    expect(diary.html).not.toContain('story-bottleneck-btn');
    expect(diary.html).toContain('🌇 Evening Rush Home');
  });

  it('renders schedule chips, arrow, and bottleneck jump button for procedural commuters', () => {
    const state = makeWorld({
      dayTime: 0.75,
      tileOverrides: [
        { x: 7, y: 9, structure: 'house' },
        { x: 15, y: 9, structure: 'market' },
        { x: 10, y: 9, structure: 'road', trafficLoad: 78, bottleneckDelaySec: 16 },
      ],
    });

    const procStory = buildProceduralCitizenLifeStory(state, {
      kind: 'car',
      x: 10,
      z: 9,
      speed: 0,
      ageSec: 0,
      originX: 10,
      originZ: 9,
    });
    expect(procStory.dayPhaseLabel).toBe('🌇 Evening Rush Home');
    expect(procStory.transitModeBadge).toBe('🚗 Driving');
    expect(procStory.bottleneckCoord).toEqual({ x: 10, y: 9 });
    expect(procStory.bottleneckLabel).toBe('Congested Road (78% load)');

    const fc = new FollowCamController();
    fc.followProcedural({ kind: 'car', x: 10, y: 0, z: 9 });
    const diary = fc.describeCommuteDiary(state);
    expect(diary.html).toContain('class="story-schedule-row"');
    expect(diary.html).toContain('🌇 Evening Rush Home');
    expect(diary.html).toContain('🚗 Driving');
    expect(diary.html).toContain(`⏱️ ~${procStory.commuteEstimateMin} min trip`);
    expect(diary.html).toContain('→');
    expect(diary.html).toContain('class="mini-btn story-bottleneck-btn"');
    expect(diary.html).toContain('data-story-jump="10,9"');
    expect(diary.html).toContain('🚦 Congested Road (78% load)');
  });
});
