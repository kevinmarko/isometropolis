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
