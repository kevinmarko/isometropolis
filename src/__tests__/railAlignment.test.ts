/**
 * Rail pieces line up with what they sit next to: a lone el-rail tile infers its axis from adjacent ground track
 * (sim/elRailRamps.ts), and a subway-rail portal opens towards surface track, back to the subway
 * (render3d/buildings/kit.ts pickPortalRailDir).
 */
import { describe, expect, it } from 'vitest';
import { pickPortalRailDir, portalNeighbourSides } from '../render3d/buildings/kit.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { ensureElRailRamps, isElRailRamp } from '../sim/elRailRamps.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const X = 50;
const Y = 50;

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) for (const t of row) resetTile(t);
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.markAllRenderDirty();
  return w;
}

describe('single el-rail tile axis', () => {
  it('slopes toward N-S ground track even though a one-tile click defaults to roadDir EW', () => {
    const w = flatWorld();
    w.tiles[Y][X].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
    for (let y = Y + 1; y <= Y + 5; y++) w.tiles[y][X].structure = 'rail_track';
    w.markAllRenderDirty();
    evaluateCitySystems(w);
    const r = w.tiles[Y + 1][X];
    expect(isElRailRamp(r)).toBe(true);
    expect(r.elevatedDeck?.rampConnectDir).toBe(4); // downhill towards +y
    expect(ensureElRailRamps(w.tiles)).toEqual([]);
  });

  it('a lone tile east of E-W track still ramps east-west (unchanged)', () => {
    const w = flatWorld();
    w.tiles[Y][X].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
    for (let x = X + 1; x <= X + 5; x++) w.tiles[Y][x].structure = 'rail_track';
    w.markAllRenderDirty();
    evaluateCitySystems(w);
    expect(w.tiles[Y][X + 1].elevatedDeck?.rampConnectDir).toBe(2);
  });

  it('keeps roadDir when ground track touches on both axes', () => {
    const w = flatWorld();
    w.tiles[Y][X].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
    w.tiles[Y][X + 1].structure = 'rail_track';
    w.tiles[Y + 1][X].structure = 'rail_track';
    w.markAllRenderDirty();
    ensureElRailRamps(w.tiles);
    expect(w.tiles[Y][X + 1].elevatedDeck?.rampConnectDir).toBe(2);
  });
});

describe('pickPortalRailDir', () => {
  const none = [false, false, false, false];
  it('returns -1 with no rail', () => {
    expect(pickPortalRailDir(none, none)).toBe(-1);
  });
  it('faces the only track side', () => {
    expect(pickPortalRailDir([false, false, false, true], none)).toBe(3);
    expect(pickPortalRailDir([false, true, false, false], none)).toBe(1);
  });
  it('prefers a line end over mid-line, and a perpendicular spur over a through line', () => {
    // track +Z and -Z (through line) plus a spur on +X: open to the spur
    expect(pickPortalRailDir([true, true, true, false], none)).toBe(1);
  });
  it('mid-line with a subway neighbour behind: faces the track away from the subway', () => {
    // track +Z and -Z, subway on -Z side tile itself being track too: drop the subway-side candidate
    expect(pickPortalRailDir([true, false, true, false], [false, false, true, false])).toBe(0);
    // track +X and -X; subway tile is the -X neighbour: face +X
    expect(pickPortalRailDir([false, true, false, true], [false, false, false, true])).toBe(1);
  });
  it('end-of-line tie broken by facing away from a subway neighbour', () => {
    // rail +Z and +X (both ends), subway at -Z: face +Z (opposite the subway)
    expect(pickPortalRailDir([true, true, false, false], [false, false, true, false])).toBe(0);
    // subway at -X: face +X
    expect(pickPortalRailDir([true, true, false, false], [false, false, false, true])).toBe(1);
  });
  it('otherwise keeps the +Z, +X, -Z, -X order', () => {
    expect(pickPortalRailDir([false, true, true, false], none)).toBe(1);
  });
});

describe('portalNeighbourSides', () => {
  it('counts stations, depots, crossings, rail tunnel mouths and subway tiles', () => {
    const w = flatWorld();
    w.tiles[Y + 1][X].structure = 'train_station'; // +Z
    w.tiles[Y][X + 1].hasRailCrossing = true; // +X
    w.tiles[Y - 1][X].tunnelTube = { groupId: 1, kind: 'rail', axis: 'NS', ownerCivId: 1, isPortal: true, portalDir: 0 }; // -Z
    w.tiles[Y][X - 1].subwayTunnel = true; // -X
    const nb = portalNeighbourSides(w.tiles, X, Y);
    expect(nb.rail).toEqual([true, true, true, false]);
    expect(nb.subway).toEqual([false, false, false, true]);
    w.tiles[Y + 1][X].structure = 'transit_depot';
    expect(portalNeighbourSides(w.tiles, X, Y).rail[0]).toBe(true);
  });
});

describe('el-rail viaduct ending beside perpendicular ground track (T / L at the join)', () => {
  /** East-west viaduct x0..39 at row Y, ground track running north-south in column 40 (rows y0..y1). */
  function build(x0: number, y0: number, y1: number, over?: 'road'): WorldState {
    const w = flatWorld();
    for (let x = x0; x <= 39; x++) {
      const t = w.tiles[Y][x];
      t.elevatedDeck = { kind: 'el_rail', roadDir: 2 };
      if (over) t.structure = over;
    }
    for (let y = y0; y <= y1; y++) w.tiles[y][40].structure = 'rail_track';
    w.markAllRenderDirty();
    return w;
  }
  const level = (w: WorldState, x: number): boolean => w.tiles[Y][x].elevatedDeck?.isRamp !== true && w.tiles[Y][x].elevatedDeck?.kind === 'el_rail';

  it('T: the last two deck tiles slope down towards the track; the deck before stays level', () => {
    const w = build(30, Y - 3, Y + 3);
    ensureElRailRamps(w.tiles);
    expect(w.tiles[Y][39].elevatedDeck).toMatchObject({ isRamp: true, rampConnectDir: 2, rampLen: 2, rampStep: 0, rampOrigin: 'viaduct' });
    expect(w.tiles[Y][38].elevatedDeck).toMatchObject({ isRamp: true, rampConnectDir: 2, rampLen: 2, rampStep: 1, rampOrigin: 'viaduct' });
    for (let x = 32; x <= 37; x++) expect(level(w, x)).toBe(true);
    // the open west end comes down to the ground on its own
    expect(w.tiles[Y][30].elevatedDeck).toMatchObject({ isRamp: true, rampConnectDir: 6, rampStep: 0 });
    // the junction tile and its branches stay plain track
    for (let y = Y - 3; y <= Y + 3; y++) expect(w.tiles[y][40].elevatedDeck).toBeUndefined();
  });

  it('L: track curving off one side gets the same viaduct-side ramp', () => {
    const w = build(30, Y, Y + 3);
    ensureElRailRamps(w.tiles);
    expect(w.tiles[Y][39].elevatedDeck).toMatchObject({ isRamp: true, rampConnectDir: 2, rampLen: 2, rampStep: 0 });
    expect(w.tiles[Y][38].elevatedDeck).toMatchObject({ isRamp: true, rampStep: 1 });
    expect(level(w, 37)).toBe(true);
    expect(w.tiles[Y][40].elevatedDeck).toBeUndefined();
  });

  it('a two-tile viaduct (too short for a two-tile slope) ends in one steep ramp, the junction tile stays track', () => {
    const w = build(38, Y - 2, Y + 2);
    ensureElRailRamps(w.tiles);
    expect(w.tiles[Y][39].elevatedDeck).toMatchObject({ isRamp: true, rampConnectDir: 2, rampLen: 1, rampStep: 0, rampOrigin: 'viaduct' });
    expect(level(w, 38)).toBe(true);
    expect(w.tiles[Y][40].elevatedDeck).toBeUndefined();
    expect(w.tiles[Y][40].structure).toBe('rail_track');
  });

  it('never ramps the junction tile itself, even where the deck cannot slope (over a road): the join is left alone', () => {
    const w = build(30, Y - 2, Y + 2, 'road');
    ensureElRailRamps(w.tiles);
    expect(w.tiles[Y][40].elevatedDeck).toBeUndefined();
    for (let x = 30; x <= 39; x++) expect(level(w, x)).toBe(true);
  });

  it('a straight run is unaffected: the two-tile ramp still goes on the ground side', () => {
    const w = build(30, Y, Y);
    for (let x = 40; x <= 45; x++) w.tiles[Y][x].structure = 'rail_track';
    w.markAllRenderDirty();
    ensureElRailRamps(w.tiles);
    expect(w.tiles[Y][40].elevatedDeck).toMatchObject({ isRamp: true, rampOrigin: 'ground', rampStep: 1 });
    expect(level(w, 39)).toBe(true);
  });

  it('running the sync again is a no-op (T and L)', () => {
    for (const y0 of [Y - 3, Y]) {
      const w = build(30, y0, Y + 3);
      expect(ensureElRailRamps(w.tiles).length).toBeGreaterThan(0);
      expect(ensureElRailRamps(w.tiles)).toEqual([]);
      evaluateCitySystems(w);
      expect(ensureElRailRamps(w.tiles)).toEqual([]);
    }
  });

  it('removing the track restores the deck to level (viaduct tiles are never deleted)', () => {
    const w = build(30, Y - 3, Y + 3);
    ensureElRailRamps(w.tiles);
    expect(isElRailRamp(w.tiles[Y][39])).toBe(true);
    for (let y = Y - 3; y <= Y + 3; y++) w.tiles[y][40].structure = 'none';
    w.markAllRenderDirty();
    ensureElRailRamps(w.tiles);
    // Both ends are now open ends on empty ground: the whole viaduct is kept, level between its two end ramps
    for (let x = 30; x <= 39; x++) {
      expect(w.tiles[Y][x].elevatedDeck?.kind).toBe('el_rail');
      expect(level(w, x)).toBe(x >= 32 && x <= 37);
    }
    expect(w.tiles[Y][39].elevatedDeck).toMatchObject({ rampConnectDir: 2, rampStep: 0, rampOrigin: 'viaduct' });
    expect(ensureElRailRamps(w.tiles)).toEqual([]);
  });

  it('removing only the branch leaves a straight join and re-plans from scratch', () => {
    const w = build(30, Y - 3, Y + 3);
    ensureElRailRamps(w.tiles);
    for (const y of [Y - 3, Y - 2, Y - 1, Y + 1, Y + 2, Y + 3]) w.tiles[y][40].structure = 'none';
    for (let x = 41; x <= 45; x++) w.tiles[Y][x].structure = 'rail_track';
    w.markAllRenderDirty();
    ensureElRailRamps(w.tiles);
    expect(w.tiles[Y][40].elevatedDeck).toMatchObject({ isRamp: true, rampOrigin: 'ground', rampStep: 1 });
    expect(level(w, 39)).toBe(true);
    expect(level(w, 38)).toBe(true);
    expect(ensureElRailRamps(w.tiles)).toEqual([]);
  });
});
