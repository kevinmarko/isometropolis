import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  evaluateAerialTransitNetwork,
  isAerialLineWindHeld,
  sampleAerialCatenary,
  validateAerialLineDrag,
} from '../sim/aerialTransit.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { evaluateCivTourism } from '../sim/tourism.ts';
import type { AerialLineKind, AerialTransitLine, Coord, WeatherCell, WeatherType } from '../types.ts';

function setupMountainAndRiverWorld(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;

  for (let y = 20; y < 50; y++) {
    for (let x = 20; x < 50; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.powered = true;
      t.watered = true;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
    }
  }
  // Mountain ridge for alpine gondola & funicular
  for (let y = 24; y <= 34; y++) {
    for (let x = 32; x <= 38; x++) {
      w.tiles[y][x].elevation = x >= 34 ? 4 : 3;
      w.tiles[y][x].terrain = 'hill';
    }
  }
  // River channel between island/banks
  for (let y = 20; y < 50; y++) {
    w.tiles[y][27].terrain = 'water';
    w.tiles[y][27].elevation = 0;
    w.tiles[y][28].terrain = 'water';
    w.tiles[y][28].elevation = 0;
  }
  // City power plants so valley & summit stations stay energized across evaluateCitySystems()
  for (const [px, py] of [
    [29, 26],
    [35, 25],
    [24, 31],
  ]) {
    w.tiles[py][px].structure = 'power_plant';
    w.tiles[py][px].powered = true;
    w.tiles[py][px].buildProgress = 100;
  }
  return w;
}

describe('Transit & Engineering Pillar 1 — Aerial Gondolas, Cable Cars & Funiculars', () => {
  it('auto-places valley & summit stations on bare endpoints and snaps to existing stations', () => {
    const w = setupMountainAndRiverWorld();
    const civ = w.getChosenCiv();

    // Auto valley & summit across river + cliff (24,28) -> (35,28)
    const start = { x: 24, y: 28 };
    const end = { x: 35, y: 28 };
    const coords = w.computeDragTiles('civ_gondola_line', start, end);
    expect(coords[0]).toEqual(start);
    expect(coords[coords.length - 1]).toEqual(end);

    const out = w.applyToolToTiles('civ_gondola_line', coords);
    expect(out.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[start.y][start.x].structure).toBe('gondola_station');
    expect(w.tiles[end.y][end.x].structure).toBe('gondola_station');
    expect(w.aerialLines).toHaveLength(1);
    expect(w.aerialLines[0].kind).toBe('gondola');
    expect(w.aerialLines[0].pylons.length).toBeGreaterThan(0);

    // Snapping to an existing summit gondola_station (35,28) while auto-placing a new valley station at (35,20)
    const branchStart = { x: 35, y: 22 };
    const branchPlan = validateAerialLineDrag(w.tiles, civ.id, 'gondola', branchStart, end, w.aerialLines);
    expect(branchPlan.valid).toBe(true);
    expect(branchPlan.placeStartStation).toBe(true);
    expect(branchPlan.placeEndStation).toBe(false);

    const out2 = w.applyToolToTiles('civ_gondola_line', [branchStart, end]);
    expect(out2.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[branchStart.y][branchStart.x].structure).toBe('gondola_station');
    expect(w.aerialLines).toHaveLength(2);
  });

  it('enforces straight axis & climb on mountain funiculars and models catenary clearance & passing turnout', () => {
    const w = setupMountainAndRiverWorld();
    const civ = w.getChosenCiv();

    // Diagonal funicular rejected
    const diagPlan = validateAerialLineDrag(w.tiles, civ.id, 'funicular', { x: 30, y: 28 }, { x: 34, y: 31 });
    expect(diagPlan.valid).toBe(false);

    // Flat funicular rejected
    const flatPlan = validateAerialLineDrag(w.tiles, civ.id, 'funicular', { x: 22, y: 22 }, { x: 22, y: 30 });
    expect(flatPlan.valid).toBe(false);

    // Straight valley -> summit climb accepted & auto-stations created
    const fStart = { x: 30, y: 26 }; // elev 1
    const fEnd = { x: 36, y: 26 }; // elev 4
    const fPlan = validateAerialLineDrag(w.tiles, civ.id, 'funicular', fStart, fEnd);
    expect(fPlan.valid).toBe(true);
    w.applyToolToTiles('civ_funicular_line', [fStart, fEnd]);
    expect(w.tiles[fStart.y][fStart.x].structure).toBe('funicular_station');
    expect(w.tiles[fEnd.y][fEnd.x].structure).toBe('funicular_station');

    const line = w.aerialLines[0];
    expect(line.kind).toBe('funicular');
    // Midpoint passing turnout separates side -1 and side +1 cars laterally
    const midL = sampleAerialCatenary(w.tiles, line, 0.5, -1);
    const midR = sampleAerialCatenary(w.tiles, line, 0.5, 1);
    expect(Math.hypot(midL.x - midR.x, midL.z - midR.z)).toBeGreaterThan(0.2);

    // Cable car across river maintains safe height above ground/water
    w.applyToolToTiles('civ_cable_car_line', [
      { x: 24, y: 32 },
      { x: 35, y: 32 },
    ]);
    const cable = w.aerialLines[1];
    const midCable = sampleAerialCatenary(w.tiles, cable, 0.5, 0.14);
    expect(midCable.y).toBeGreaterThan(0.25);

    const reports = evaluateCitySystems(w);
    const sys = reports.get(civ.id)!;
    expect(w.aerialLines[0].dailyTourists ?? 0).toBeGreaterThan(0);
    expect(civ.aerialRiders ?? 0).toBeGreaterThanOrEqual(0);
    const tour = evaluateCivTourism(w, civ, {
      ownedTiles: [],
      borderConnections: [],
      transitLines: w.transitLines,
      ferryLinesCount: 0,
      avgCrime: 0,
      activeCruiseShips: 0,
    });
    expect(tour.totalTourismGold).toBeGreaterThan(0);
    expect(sys).toBeDefined();
  });
});

const cell = (x: number, y: number, radius = 1, type: WeatherType = 'storm'): WeatherCell => ({
  id: 900,
  type,
  x,
  y,
  vx: 0,
  vy: 0,
  radius,
  duration: 100,
  maxDuration: 100,
});

describe('Aerial wind holds cover the whole cable', () => {
  const lineBetween = (from: Coord, to: Coord, kind: AerialLineKind = 'gondola'): AerialTransitLine => ({
    id: 'aerial-test',
    ownerCivId: 1,
    kind,
    name: 'Gondola 1',
    color: '#ea580c',
    from,
    to,
    pylons: [],
    cabins: 4,
    fareTier: 'standard',
    capacityLevel: 1,
  });
  const sky = (...weather: WeatherCell[]) => ({ weather, activeDisaster: null });

  it('a storm at any point on a long cable holds the line', () => {
    const spans: [Coord, Coord][] = [
      [{ x: 20, y: 30 }, { x: 56, y: 30 }],
      [{ x: 20, y: 20 }, { x: 45, y: 44 }],
    ];
    for (const [from, to] of spans) {
      const line = lineBetween(from, to);
      for (let i = 0; i <= 40; i++) {
        const u = i / 40;
        const storm = cell(from.x + (to.x - from.x) * u, from.y + (to.y - from.y) * u);
        expect(isAerialLineWindHeld(sky(storm), line), `${u} of the way from (${from.x},${from.y})`).toBe(true);
      }
    }
  });

  it('weather that misses the cable does not hold it', () => {
    const line = lineBetween({ x: 20, y: 30 }, { x: 56, y: 30 });
    expect(isAerialLineWindHeld(sky(cell(29, 36, 2)), line)).toBe(false);
    expect(isAerialLineWindHeld(sky(cell(61, 30, 2)), line)).toBe(false);
    expect(isAerialLineWindHeld(sky(cell(15, 30, 2)), line)).toBe(false);
    expect(isAerialLineWindHeld(sky(cell(29, 30, 2, 'rain')), line)).toBe(false);
    // A funicular rides out storms but not a tornado, anywhere along its track.
    const funicular = lineBetween({ x: 20, y: 30 }, { x: 36, y: 30 }, 'funicular');
    expect(isAerialLineWindHeld(sky(cell(24, 30)), funicular)).toBe(false);
    expect(isAerialLineWindHeld(sky(cell(24, 30, 1, 'tornado')), funicular)).toBe(true);
  });

  it('a hurricane beside the cable holds the line even when both ends and the middle are out of reach', () => {
    const line = lineBetween({ x: 20, y: 30 }, { x: 56, y: 30 });
    const hurricane = (x: number, y: number) =>
      ({ weather: [], activeDisaster: { stage: 'impact', kind: 'hurricane', center: { x, y } } }) as never;
    expect(isAerialLineWindHeld(hurricane(29, 45), line)).toBe(true);
    expect(isAerialLineWindHeld(hurricane(29, 47), line)).toBe(false);
  });

  /** A powered gondola over the river, 11 tiles long; (26.5, 28) is on the cable but away from both ends and the middle. */
  function gondolaWorld(): WorldState {
    const w = setupMountainAndRiverWorld();
    w.applyToolToTiles('civ_gondola_line', [
      { x: 24, y: 28 },
      { x: 35, y: 28 },
    ]);
    expect(w.aerialLines).toHaveLength(1);
    w.weather = [];
    evaluateCitySystems(w);
    expect(w.aerialLines[0].windHold).toBe(false);
    return w;
  }
  const windLog = (w: WorldState): string[] =>
    w.chronicle.map((e) => e.text).filter((t) => /High winds|Winds have eased/.test(t));
  const overTheCable = (): WeatherCell => cell(26.5, 28, 0.5);

  it('the log records one stop and one reopening', () => {
    const w = gondolaWorld();
    w.weather = [overTheCable()];
    for (let i = 0; i < 3; i++) evaluateCitySystems(w);
    expect(w.aerialLines[0].windHold).toBe(true);
    expect(windLog(w)).toHaveLength(1);
    expect(windLog(w)[0]).toContain('High winds');
    expect(windLog(w)[0]).toContain('Gondola 1');

    w.weather = [];
    for (let i = 0; i < 3; i++) evaluateCitySystems(w);
    expect(w.aerialLines[0].windHold).toBe(false);
    expect(windLog(w)).toHaveLength(2);
    expect(windLog(w)[0]).toContain('running again'); // newest first
  });

  it('a power cut during the storm does not log the stop twice', () => {
    const w = gondolaWorld();
    w.weather = [overTheCable()];
    evaluateAerialTransitNetwork(w);
    const station = w.tiles[28][24];
    station.powered = false;
    evaluateAerialTransitNetwork(w);
    station.powered = true;
    evaluateAerialTransitNetwork(w);
    expect(windLog(w)).toHaveLength(1);
  });

  it('loading a save made during the storm does not log the stop again', () => {
    const w = gondolaWorld();
    w.weather = [overTheCable()];
    evaluateCitySystems(w);
    const loaded = WorldState.deserialize(w.serialize());
    evaluateCitySystems(loaded);
    expect(loaded.aerialLines[0].windHold).toBe(true);
    // The log itself is not saved, so anything in it now was written after the load.
    expect(windLog(loaded)).toHaveLength(0);
    loaded.weather = [];
    evaluateCitySystems(loaded);
    expect(windLog(loaded)).toHaveLength(1);
    expect(windLog(loaded)[0]).toContain('running again');
  });

  it("a rival's line is held without filling the player's log", () => {
    const w = gondolaWorld();
    w.aerialLines[0].ownerCivId = w.chosenCivId + 1;
    w.weather = [overTheCable()];
    evaluateAerialTransitNetwork(w);
    expect(w.aerialLines[0].windHold).toBe(true);
    expect(windLog(w)).toHaveLength(0);
  });
});
