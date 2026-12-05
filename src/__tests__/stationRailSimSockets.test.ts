/**
 * The sim agrees with the renderer (render3d/roads/splines.ts): rail joins a station, grand central, freight depot or
 * transit portal only through its rotated track-mouth ends. A perpendicular track beside a flank is not connected.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  RAIL_DECK,
  RAIL_GROUND,
  canRailStep,
  findRailRoute,
  railStopRefusesStep,
} from '../sim/railRouting.ts';
import {
  type BuildingRot,
  type WorldSide,
  stationAcceptsRailStep,
  worldSideOfFootprintNeighbor,
} from '../sim/stationAlignment.ts';
import type { StructureType, Tile } from '../types.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const OX = 60;
const OY = 60;

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) {
    for (const t of row) {
      resetTile(t);
      t.resourceNode = 'none';
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.historic = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.roadStyle = undefined;
      t.diagEdges = undefined;
      t.waterPipe = undefined;
    }
  }
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.infiniteMana = true;
  w.markAllRenderDirty();
  return w;
}

let shared: WorldState | null = null;

/** One shared flat world; each case wipes the window around the building (a fresh world per case is slow). */
function cleanWorld(): WorldState {
  shared ??= flatWorld();
  const w = shared;
  for (let y = OY - 6; y <= OY + 6; y++) {
    for (let x = OX - 6; x <= OX + 6; x++) {
      const t = w.tiles[y][x];
      resetTile(t);
      t.elevatedDeck = undefined;
      t.multiTileOrigin = undefined;
      t.multiTileSize = undefined;
      t.buildingRot = undefined;
      t.diagEdges = undefined;
    }
  }
  return w;
}

function put(w: WorldState, x: number, y: number, structure: StructureType): Tile {
  const t = w.tiles[y][x];
  t.structure = structure;
  t.ownerCivId = w.chosenCivId;
  t.buildProgress = 100;
  return t;
}

/** Place a `fw x fh` building with its origin at (OX, OY); returns its primary tile. */
function building(w: WorldState, st: StructureType, rot: BuildingRot, fw: number, fh: number): Tile {
  for (let dy = 0; dy < fh; dy++) {
    for (let dx = 0; dx < fw; dx++) {
      const t = put(w, OX + dx, OY + dy, st);
      t.buildingRot = rot;
      if (fw * fh > 1) {
        t.multiTileOrigin = { x: OX, y: OY };
        t.multiTileSize = { w: fw, h: fh };
      }
    }
  }
  return w.tiles[OY][OX];
}

/** Cardinal sides (0 = S, 1 = E, 2 = N, 3 = W) that are track mouths for the structure. */
function mouthSides(st: StructureType, rot: BuildingRot, fw: number, fh: number): WorldSide[] {
  if (st === 'transit_portal') return [rot];
  if (st === 'freight_depot') return fw > fh ? [1, 3] : [0, 2];
  return rot === 0 || rot === 2 ? [1, 3] : [0, 2];
}

interface Case {
  st: StructureType;
  fw: number;
  fh: number;
  /** Footprint for a given rotation (a freight depot turns with it). */
  size?: (rot: BuildingRot) => { fw: number; fh: number };
}

const CASES: Case[] = [
  { st: 'train_station', fw: 1, fh: 1 },
  { st: 'train_station', fw: 2, fh: 2 },
  { st: 'grand_central', fw: 1, fh: 1 },
  { st: 'grand_central', fw: 2, fh: 2 },
  { st: 'freight_depot', fw: 2, fh: 1, size: (rot) => (rot & 1 ? { fw: 1, fh: 2 } : { fw: 2, fh: 1 }) },
  { st: 'transit_portal', fw: 1, fh: 1 },
];

/** Every ring cell (outside the footprint, edge-adjacent) with the footprint cell it touches. */
function ringCells(fw: number, fh: number): Array<{ x: number; y: number; cx: number; cy: number }> {
  const out: Array<{ x: number; y: number; cx: number; cy: number }> = [];
  for (let dx = 0; dx < fw; dx++) {
    out.push({ x: OX + dx, y: OY - 1, cx: OX + dx, cy: OY });
    out.push({ x: OX + dx, y: OY + fh, cx: OX + dx, cy: OY + fh - 1 });
  }
  for (let dy = 0; dy < fh; dy++) {
    out.push({ x: OX - 1, y: OY + dy, cx: OX, cy: OY + dy });
    out.push({ x: OX + fw, y: OY + dy, cx: OX + fw - 1, cy: OY + dy });
  }
  return out;
}

const passable = (w: WorldState) => (x: number, y: number) => {
  const t = w.tiles[y][x];
  return t.structure !== 'none' || t.elevatedDeck?.kind === 'el_rail';
};

describe('rail connects to stations only through track mouths (sim)', () => {
  for (const c of CASES) {
    for (const rot of [0, 1, 2, 3] as BuildingRot[]) {
      const { fw, fh } = c.size ? c.size(rot) : c;
      const label = `${c.st} ${fw}x${fh} rot ${rot}`;

      it(`${label}: ground track is connected ${c.st === 'freight_depot' ? 'on every side (lead track and spur sidings)' : 'at the mouth only'}`, () => {
        // A freight depot takes its lead track on the long axis and spur sidings on its flanks; stations and portals
        // take rail only through their track mouths.
        const mouths: WorldSide[] = c.st === 'freight_depot' ? [0, 1, 2, 3] : mouthSides(c.st, rot, fw, fh);
        for (const cell of ringCells(fw, fh)) {
          const w = cleanWorld();
          const stn = building(w, c.st, rot, fw, fh);
          const rail = put(w, cell.x, cell.y, 'rail_track');
          const inside = w.tiles[cell.cy][cell.cx];
          const side = worldSideOfFootprintNeighbor(OX, OY, fw, fh, cell.x, cell.y) as WorldSide;
          const expected = mouths.includes(side);

          expect(stationAcceptsRailStep(w.tiles, cell.x, cell.y, inside)).toBe(expected);
          expect(railStopRefusesStep(w.tiles, rail, inside)).toBe(!expected);
          expect(railStopRefusesStep(w.tiles, inside, rail)).toBe(!expected);
          expect(canRailStep(w.tiles, rail, RAIL_GROUND, inside, RAIL_GROUND)).toBe(expected);
          expect(canRailStep(w.tiles, inside, RAIL_GROUND, rail, RAIL_GROUND)).toBe(expected);

          const r = findRailRoute(w.tiles, { x: rail.x, y: rail.y }, { x: stn.x, y: stn.y }, {
            passable: passable(w),
          });
          expect(r !== null).toBe(expected);
        }
      });

      it(`${label}: el_rail deck is connected ${c.st === 'freight_depot' ? 'on every side (lead track and flank spurs)' : 'at the mouth only'}`, () => {
        // Like the ground depot, an elevated one takes a viaduct on its long axis and on its flanks.
        const mouths: WorldSide[] = c.st === 'freight_depot' ? [0, 1, 2, 3] : mouthSides(c.st, rot, fw, fh);
        for (const cell of ringCells(fw, fh)) {
          const w = cleanWorld();
          const stn = building(w, c.st, rot, fw, fh);
          const deck = w.tiles[cell.y][cell.x];
          deck.elevatedDeck = { kind: 'el_rail', roadDir: cell.x === OX - 1 || cell.x === OX + fw ? 2 : 4 };
          const inside = w.tiles[cell.cy][cell.cx];
          const side = worldSideOfFootprintNeighbor(OX, OY, fw, fh, cell.x, cell.y) as WorldSide;
          const expected = mouths.includes(side);

          expect(railStopRefusesStep(w.tiles, deck, inside, true, false)).toBe(!expected);
          if (expected) {
            expect(canRailStep(w.tiles, deck, RAIL_DECK, inside, RAIL_DECK)).toBe(true);
          } else {
            expect(canRailStep(w.tiles, deck, RAIL_DECK, inside, RAIL_DECK)).toBe(false);
            expect(canRailStep(w.tiles, deck, RAIL_DECK, inside, RAIL_GROUND)).toBe(false);
            const r = findRailRoute(w.tiles, { x: deck.x, y: deck.y }, { x: stn.x, y: stn.y }, {
              passable: passable(w),
            });
            expect(r).toBeNull();
          }
        }
      });
    }
  }

  it('a track strip running past a station flank does not enter it, and a track meeting the mouth does', () => {
    const w = cleanWorld();
    const stn = building(w, 'train_station', 0, 1, 1); // rot 0: track runs E-W
    // A line along the north flank runs perpendicular to the E-W mouths.
    for (let x = OX - 3; x <= OX + 3; x++) put(w, x, OY - 1, 'rail_track');
    put(w, OX - 3, OY - 2, 'rail_track'); // so the strip is a line, not a stub
    expect(findRailRoute(w.tiles, { x: OX - 3, y: OY - 1 }, { x: stn.x, y: stn.y }, { passable: passable(w) })).toBeNull();
    // In-line approach from the west mouth reaches it.
    for (let x = OX - 4; x < OX; x++) put(w, x, OY, 'rail_track');
    const via = findRailRoute(w.tiles, { x: OX - 4, y: OY }, { x: stn.x, y: stn.y }, { passable: passable(w) });
    expect(via?.path.length).toBe(5);
    // And the strip along the flank still cannot cut a corner into the station when the west track exists.
    const strip = findRailRoute(w.tiles, { x: OX - 3, y: OY - 1 }, { x: stn.x, y: stn.y }, { passable: passable(w) });
    expect(strip === null || strip.path.every((p) => !(p.x === OX && p.y === OY - 1))).toBe(true);
  });

  it('a train station in a line carries a route straight through both mouths', () => {
    const w = cleanWorld();
    const stn = building(w, 'train_station', 1, 1, 1); // rot 1: track runs N-S
    for (let y = OY - 3; y <= OY + 3; y++) if (y !== OY) put(w, OX, y, 'rail_track');
    const r = findRailRoute(w.tiles, { x: OX, y: OY - 3 }, { x: OX, y: OY + 3 }, { passable: passable(w) });
    expect(r?.path).toHaveLength(7);
    expect(r?.path[3]).toEqual({ x: stn.x, y: stn.y });
  });

  it('a portal reaches surface rail only through its +V mouth', () => {
    for (const rot of [0, 1, 2, 3] as BuildingRot[]) {
      const w = cleanWorld();
      building(w, 'transit_portal', rot, 1, 1);
      const dirs: Record<WorldSide, [number, number]> = { 0: [0, 1], 1: [1, 0], 2: [0, -1], 3: [-1, 0] };
      const portal = w.tiles[OY][OX];
      for (const side of [0, 1, 2, 3] as WorldSide[]) {
        const [dx, dy] = dirs[side];
        const rail = put(w, OX + dx, OY + dy, 'rail_track');
        expect(canRailStep(w.tiles, rail, RAIL_GROUND, portal, RAIL_GROUND)).toBe(side === rot);
        rail.structure = 'none';
      }
    }
  });
});
