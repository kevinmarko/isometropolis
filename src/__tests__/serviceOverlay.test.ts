import { describe, expect, it } from 'vitest';
import {
  SERVICE_OVERLAY_KINDS,
  forecastText,
  nextServiceOverlayKind,
  serviceOverlayTint,
} from '../render/serviceOverlay.ts';
import { getStructureServiceRadius } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  buildServiceStations,
  computeServiceCapacity,
  forecastServiceStation,
  getStationLoad,
  serviceKindOf,
  type HousingEntry,
  type ServiceStation,
} from '../sim/serviceCapacity.ts';
import { MAP_SIZE, type Tile } from '../types.ts';

const idx = (x: number, y: number): number => y * MAP_SIZE + x;

function worldWith(residents: number): WorldState {
  const world = new WorldState();
  world.getChosenCiv().residents = residents;
  return world;
}

function station(world: WorldState, x: number, y: number, capacity = 1200): ServiceStation {
  const tile = world.tiles[y][x];
  tile.ownerCivId = world.chosenCivId;
  tile.structure = 'police_station';
  if (tile.elevation <= 0) tile.elevation = 1;
  return { tile, civId: world.chosenCivId, kind: 'police', radius: 12, capacity };
}

/** `count` housing tiles along row y from x0, each holding `cap` residents, owned by `civId`. */
function housingRow(world: WorldState, x0: number, y: number, count: number, cap: number, civId = world.chosenCivId): HousingEntry[] {
  const out: HousingEntry[] = [];
  for (let i = 0; i < count; i++) {
    const t = world.tiles[y][x0 + i];
    t.ownerCivId = civId;
    if (t.elevation <= 0) t.elevation = 1;
    out.push({ idx: idx(x0 + i, y), cap });
  }
  return out;
}

describe('Services overlay: placement forecast', () => {
  it('predicts the load the next pass gives the station, to the resident', () => {
    const world = worldWith(2400);
    const civ = world.getChosenCiv();
    const housing = new Map([[civ.id, housingRow(world, 40, 60, 10, 240)]]);
    computeServiceCapacity(world, [], housing); // a pass with no police yet
    const f = forecastServiceStation(world, civ, 'police_station', 45, 62);
    expect(f).not.toBeNull();
    expect(f!.kind).toBe('police');
    expect(f!.radius).toBe(getStructureServiceRadius('police_station', civ));
    expect(f!.residentsInRange).toBeCloseTo(2400);
    expect(f!.underservedInRange).toBeCloseTo(2400); // nobody has police yet

    const built = station(world, 45, 62, f!.capacity);
    built.radius = f!.radius;
    computeServiceCapacity(world, [built], housing);
    const real = getStationLoad(world, 45, 62)!;
    expect(f!.load).toBeCloseTo(real.load);
    expect(f!.ratio).toBeCloseTo(real.ratio);
  });

  it('splits homes an existing station already reaches, and names who it would help', () => {
    const world = worldWith(2400);
    const civ = world.getChosenCiv();
    const housing = new Map([[civ.id, housingRow(world, 40, 60, 10, 240)]]);
    const existing = station(world, 44, 62, 1200); // 2,400 residents on 1,200 capacity: 50%
    computeServiceCapacity(world, [existing], housing);
    const f = forecastServiceStation(world, civ, 'police_station', 45, 62)!;
    expect(f.residentsInRange).toBeCloseTo(2400);
    expect(f.load).toBeCloseTo(1200); // every home shared with the existing station
    expect(f.underservedInRange).toBeCloseTo(2400); // all of them are at 50% today
    expect(forecastText(f)).toContain('(shared)');
    expect(forecastText(f)).toContain('helps 2,400 underserved');
  });

  it("does not count a rival's residents, whom the station could not serve", () => {
    const world = worldWith(1200);
    const civ = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== civ.id);
    expect(rival).toBeDefined();
    rival!.residents = 1200;
    const mine = housingRow(world, 40, 60, 5, 240);
    const theirs = housingRow(world, 45, 60, 5, 240, rival!.id);
    computeServiceCapacity(world, [], new Map([[civ.id, mine], [rival!.id, theirs]]));
    const f = forecastServiceStation(world, civ, 'police_station', 45, 62)!;
    expect(f.residentsInRange).toBeCloseTo(1200);
  });

  it('is null for buildings that are not services; empty reach reads as no residents', () => {
    const world = worldWith(0);
    const civ = world.getChosenCiv();
    computeServiceCapacity(world, [], new Map());
    expect(forecastServiceStation(world, civ, 'house', 45, 62)).toBeNull();
    const f = forecastServiceStation(world, civ, 'university', 45, 62)!;
    expect(f.ratio).toBe(1);
    expect(forecastText(f)).toMatch(/^No residents in reach yet/);
  });

  it('the ring and the sim use one radius for every capacity service (hospitals 10, courthouses 12)', () => {
    const world = new WorldState();
    const civ = world.getChosenCiv();
    const civById = new Map([[civ.id, civ]]);
    const make = (st: Tile['structure']): Tile => ({ ...world.tiles[10][10], structure: st, level: 1 }) as Tile;
    const fire = [make('fire_station')];
    const police = [make('police_station'), make('courthouse'), make('citadel')];
    const hospitals = [make('hospital')];
    const out = buildServiceStations(civById, new Map([[civ.id, fire]]), new Map([[civ.id, police]]), new Map([[civ.id, hospitals]]), []);
    expect(out).toHaveLength(5);
    for (const st of out) {
      expect(st.radius, st.tile.structure).toBe(getStructureServiceRadius(st.tile.structure, civ));
      expect(serviceKindOf(st.tile.structure)).toBe(st.kind);
    }
    expect(getStructureServiceRadius('hospital', civ)).toBe(10);
    expect(getStructureServiceRadius('courthouse', civ)).toBe(12);
  });
});

describe('Services overlay: map tint', () => {
  it('colours stations by load, served tiles by strength, and unserved homes red', () => {
    const world = worldWith(2400);
    const civ = world.getChosenCiv();
    const housing = housingRow(world, 40, 60, 10, 240);
    const homeless = housingRow(world, 150, 150, 1, 0); // a home far away that nobody lives in yet
    const st = station(world, 45, 62, 1200);
    world.getChosenCiv().residents = 2640;
    const far = housingRow(world, 150, 140, 1, 240); // occupied, out of every station's reach
    computeServiceCapacity(world, [st], new Map([[civ.id, [...housing, ...far, ...homeless]]]));

    const stationTint = serviceOverlayTint(world, world.tiles[62][45], 'police')!;
    expect(stationTint.level).toBe('station');
    // 2,400 residents on 1,200 capacity: exactly half, the floor of the amber band (red is under half).
    expect(getStationLoad(world, 45, 62)!.ratio).toBeCloseTo(0.5);
    expect(stationTint.hex).toBe('#eab308');

    expect(serviceOverlayTint(world, world.tiles[60][42], 'police')!.level).toBe('half');
    // Out of every radius, but the civ has a police station: residents travel to it, slowly (violet, not red).
    expect(serviceOverlayTint(world, world.tiles[140][150], 'police')!.level).toBe('far');
    // An empty home nobody lives in yet: still far, drawn paler than the occupied one.
    const emptyFar = serviceOverlayTint(world, world.tiles[150][150], 'police')!;
    expect(emptyFar.level).toBe('far');
    expect(emptyFar.alpha).toBeLessThan(serviceOverlayTint(world, world.tiles[140][150], 'police')!.alpha);
    expect(serviceOverlayTint(world, world.tiles[200][200], 'police')).toBeNull(); // unclaimed: no tint
    // Fire was never built: the same homes read as a gap for fire.
    expect(serviceOverlayTint(world, world.tiles[60][42], 'fire')!.level).toBe('gap');
    // All services: each tile shows its worst one (fire is missing everywhere), the station its own load.
    expect(serviceOverlayTint(world, world.tiles[60][42], 'all')!).toMatchObject({ level: 'gap', kind: 'fire' });
    expect(serviceOverlayTint(world, world.tiles[62][45], 'all')!.level).toBe('station');
  });

  it('the overlay key cycles through the four kinds, then All, and wraps', () => {
    let k = SERVICE_OVERLAY_KINDS[0];
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      seen.push(k);
      k = nextServiceOverlayKind(k);
    }
    expect(seen).toEqual(['police', 'fire', 'education', 'health', 'all', 'police']);
  });
});
