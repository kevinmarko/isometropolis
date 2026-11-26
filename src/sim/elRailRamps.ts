/**
 * AD9 el-rail ramps: an elevated rail viaduct never meets ground track directly. Where a viaduct (a tile with an
 * `el_rail` elevatedDeck) runs onto plain ground `rail_track` along its axis, a ramp is inserted: up to two tiles
 * whose deck carries `isRamp`, `rampConnectDir` (the downhill cardinal direction, towards the ground track),
 * `rampLen` (1 or 2) and `rampStep` (0 = low tile touching the ground track, 1 = the tile touching the viaduct).
 * The renderer draws a sloped deck on retaining walls (roads/elevated.ts `emitElRailRampTile`) and every height
 * query (vehicles, track, overlays) follows the same eased profile (`elRailRampFraction`).
 *
 * Where the ramp goes, in order of preference:
 *  1. On the ground side: the joining rail_track tile and the next one beyond it (straight), so the elevated span
 *     keeps its full length over whatever it crosses.
 *  2. Otherwise on the viaduct side: the end deck tile and the one behind it, when they stand on open ground
 *     (never over a road or a building, which a sloping deck would cut into).
 *  3. Otherwise a single steep ramp tile on the ground side (or, for a level crossing, which cannot slope, on the
 *     viaduct's end tile).
 * Ramps whose viaduct has gone (bulldozed) revert to plain track. `ensureElRailRamps` runs at the start of every
 * evaluateCitySystems pass, so player placement, the AI, the showcase and old saves (evaluated on load) are all
 * fixed up the same way. It is deterministic and only touches tiles at a join.
 */
import type { CardinalDir8, Tile } from '../types.ts';
import { MAP_SIZE } from '../types.ts';

type Card = 0 | 2 | 4 | 6;
const CARDS: readonly Card[] = [0, 2, 4, 6];
const VEC: Record<Card, readonly [number, number]> = { 0: [0, -1], 2: [1, 0], 4: [0, 1], 6: [-1, 0] };
const opp = (d: Card): Card => ((d + 4) % 8) as Card;

/** A level viaduct tile (el-rail deck, not a ramp). */
export function isElRailDeck(t: Tile | undefined): boolean {
  return Boolean(t && t.elevatedDeck?.kind === 'el_rail' && !t.elevatedDeck.isRamp && !t.isTunnel && !t.tunnelTube);
}

export function isElRailRamp(t: Tile | undefined): boolean {
  return Boolean(t && t.elevatedDeck?.kind === 'el_rail' && t.elevatedDeck.isRamp);
}

/** Plain ground track a ramp can start from or be built on. */
export function isGroundTrack(t: Tile | undefined): boolean {
  return Boolean(t && t.structure === 'rail_track' && !t.elevatedDeck && !t.isTunnel && !t.tunnelTube && !t.hasRailCrossing);
}

function at(tiles: Tile[][], x: number, y: number): Tile | undefined {
  if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return undefined;
  return tiles[y]?.[x];
}

/** Axis a viaduct tile runs along: from its el-rail neighbours, else its roadDir. */
function deckAxisIsNS(tiles: Tile[][], t: Tile): boolean {
  const elN = (x: number, y: number): boolean => {
    const n = at(tiles, x, y);
    return Boolean(n && n.elevatedDeck?.kind === 'el_rail');
  };
  const ns = elN(t.x, t.y - 1) || elN(t.x, t.y + 1);
  const ew = elN(t.x + 1, t.y) || elN(t.x - 1, t.y);
  if (ns && !ew) return true;
  if (ew && !ns) return false;
  const rd = t.elevatedDeck?.roadDir;
  return !(rd === 2 || rd === 6);
}

function setRamp(t: Tile, down: Card, len: 1 | 2, step: 0 | 1): boolean {
  const d = t.elevatedDeck;
  if (d && d.kind === 'el_rail' && d.isRamp && d.rampConnectDir === down && d.rampLen === len && d.rampStep === step) return false;
  t.elevatedDeck = { kind: 'el_rail', roadDir: down as CardinalDir8, isRamp: true, rampConnectDir: down as CardinalDir8, rampLen: len, rampStep: step };
  return true;
}

/** Open ground a sloping deck may stand on (no road, building or water under it). */
function isOpenGround(t: Tile | undefined): boolean {
  return Boolean(t && t.structure === 'none' && t.terrain !== 'water' && t.terrain !== 'lava' && t.elevation > 0 && !t.isTunnel && !t.tunnelTube);
}

/**
 * Inserts / repairs / removes el-rail ramps. Returns the tiles it changed (callers mark them render-dirty).
 */
export function ensureElRailRamps(tiles: Tile[][]): Tile[] {
  const changed: Tile[] = [];
  // 1. Drop ramps that no longer lead up to a viaduct.
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        if (!isElRailRamp(t)) continue;
        const d = t.elevatedDeck!;
        const down = (d.rampConnectDir ?? 4) as Card;
        const [ux, uy] = VEC[opp(down)];
        const up = at(tiles, x + ux, y + uy);
        const len = d.rampLen ?? 1;
        const step = d.rampStep ?? 0;
        const ok =
          len === 2 && step === 0
            ? isElRailRamp(up) && up!.elevatedDeck!.rampStep === 1 && up!.elevatedDeck!.rampConnectDir === down
            : isElRailDeck(up);
        if (!ok) {
          // A ramp on ground track reverts to plain track; one on the viaduct side becomes level deck again.
          t.elevatedDeck = t.structure === 'rail_track' ? undefined : { kind: 'el_rail', roadDir: down as CardinalDir8 };
          changed.push(t);
        }
      }
    }
  }
  // 2. Insert a ramp at every direct viaduct-to-ground-track join along the viaduct's axis.
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const e = row[x];
      if (!isElRailDeck(e)) continue;
      const ns = deckAxisIsNS(tiles, e);
      for (const d of CARDS) {
        if (ns !== (d === 0 || d === 4)) continue;
        const [dx, dy] = VEC[d];
        const g1 = at(tiles, x + dx, y + dy);
        const crossing = Boolean(g1 && g1.hasRailCrossing && g1.structure === 'road' && !g1.elevatedDeck);
        if (!isGroundTrack(g1) && !crossing) continue;
        const g2 = at(tiles, x + 2 * dx, y + 2 * dy);
        const back = at(tiles, x - dx, y - dy);
        if (!crossing && isGroundTrack(g2)) {
          // Ground side, two tiles: g1 touches the viaduct (step 1), g2 touches the ground (step 0)
          if (setRamp(g1!, d, 2, 1)) changed.push(g1!);
          if (setRamp(g2!, d, 2, 0)) changed.push(g2!);
        } else if (isOpenGround(e) && isElRailDeck(back) && isOpenGround(back) && isElRailDeck(at(tiles, x - 2 * dx, y - 2 * dy))) {
          // Viaduct side, two tiles: the end deck tile is the low step, the one behind it the high step
          if (setRamp(e, d, 2, 0)) changed.push(e);
          if (setRamp(back!, d, 2, 1)) changed.push(back!);
        } else if (!crossing) {
          if (setRamp(g1!, d, 1, 0)) changed.push(g1!);
        } else if (setRamp(e, d, 1, 0)) {
          // A level crossing cannot slope: the viaduct's end tile becomes a single steep ramp down to it
          changed.push(e);
        }
      }
    }
  }
  return changed;
}

/**
 * Height fraction (0 = ground track level, 1 = viaduct deck level) at tile-local (fx, fz) of a ramp tile.
 * An eased (smoothstep) vertical curve over the ramp's length, level where it meets the track and the deck.
 */
export function elRailRampFraction(t: Tile, fx: number, fz: number): number {
  const d = t.elevatedDeck;
  if (!d || d.kind !== 'el_rail' || !d.isRamp) return 1;
  const down = (d.rampConnectDir ?? 4) as Card;
  // Distance from the tile's downhill edge, 0..1
  const fromLow = down === 0 ? fz : down === 4 ? 1 - fz : down === 2 ? 1 - fx : fx;
  const len = d.rampLen ?? 1;
  const g = ((d.rampStep ?? 0) + Math.max(0, Math.min(1, fromLow))) / len;
  return g * g * (3 - 2 * g);
}
