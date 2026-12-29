/**
 * What the Mayor's ordinances look like on the map.
 *
 * Each enacted ordinance leaves a mark on the city that the 3D renderer draws (render3d/buildings/ordinanceDressing.ts,
 * the green-roof cover in kit.ts, the toll gantry in roads/surfaceRoads.ts):
 *   - Green Roof Mandate: planted roofs on every finished building.
 *   - Congestion Pricing: a toll-gantry cordon where streets cross a ring around the capital.
 *   - 24-Hour Nightlife District: neon fascias and blade signs on shops that are open and powered.
 *   - Historic Preservation Zone: heritage street lamps on landmarked buildings.
 *
 * The marks live in `Tile.ordLook`, a bit mask derived here from the owner's ordinances. It is **not saved**: it is
 * rebuilt on every city-systems pass, and it is part of the render tile signature so a chunk redraws when it changes.
 * With no look-ordinance on anywhere, and none stamped before, this does no work.
 */
import type { Tile, WorldContext } from '../types.ts';

export const ORD_LOOK = {
  GREEN_ROOF: 1,
  TOLL_CORDON: 2,
  NEON: 4,
  HERITAGE: 8,
} as const;

/**
 * Chebyshev distance from the capital where the congestion cordon crosses the streets, in tiles.
 * Odd non-multiple of 4/5 so standard grid avenues don't sit on top of the ring — radial streets cross cleanly.
 */
export const CORDON_RADIUS = 9;

function isFinishedBuilding(t: Tile): boolean {
  return t.structure !== 'none' && t.structure !== 'road' && t.zone !== 'none' && t.buildProgress >= 100;
}

/** The look bits one tile should carry given its owner's ordinances. Pure: exported for tests. */
export function ordLookFor(
  t: Tile,
  x: number,
  y: number,
  ord: Partial<Record<string, boolean>> | undefined,
  capital: { x: number; y: number } | null | undefined,
  tiles?: Tile[][]
): number {
  if (!ord) return 0;
  let bits = 0;
  if (ord.green_roof_mandate && isFinishedBuilding(t)) bits |= ORD_LOOK.GREEN_ROOF;
  if (ord.nightlife_24h && (t.zone === 'commercial' || t.zone === 'mixed') && isFinishedBuilding(t)) bits |= ORD_LOOK.NEON;
  if (ord.historic_zone && t.historic && isFinishedBuilding(t)) bits |= ORD_LOOK.HERITAGE;
  if (ord.congestion_pricing && capital && t.structure === 'road' && !t.elevatedDeck) {
    const d = Math.max(Math.abs(x - capital.x), Math.abs(y - capital.y));
    if (d === CORDON_RADIUS) {
      // Only place a gantry where a straight street crosses radially into the cordon (never stacked down a parallel ring avenue).
      let crosses = !tiles;
      if (tiles) {
        const ax = Math.abs(x - capital.x);
        const ay = Math.abs(y - capital.y);
        if (ax === CORDON_RADIUS && ay < CORDON_RADIUS) {
          const inX = x > capital.x ? x - 1 : x + 1;
          crosses =
            tiles[y]?.[inX]?.structure === 'road' &&
            tiles[y - 1]?.[x]?.structure !== 'road' &&
            tiles[y + 1]?.[x]?.structure !== 'road';
        } else if (ay === CORDON_RADIUS && ax < CORDON_RADIUS) {
          const inY = y > capital.y ? y - 1 : y + 1;
          crosses =
            tiles[inY]?.[x]?.structure === 'road' &&
            tiles[y]?.[x - 1]?.structure !== 'road' &&
            tiles[y]?.[x + 1]?.structure !== 'road';
        }
      }
      if (crosses) bits |= ORD_LOOK.TOLL_CORDON;
    }
  }
  return bits;
}

/** Stamps `ordLook` on every tile. Marks a tile dirty only when its bits change. */
export function stampOrdinanceLooks(ctx: WorldContext): void {
  let anyOn = false;
  for (let i = 0; i < ctx.civs.length; i++) {
    const o = ctx.civs[i].ordinances;
    if (o && (o.green_roof_mandate || o.congestion_pricing || o.nightlife_24h || o.historic_zone)) {
      anyOn = true;
      break;
    }
  }
  if (!anyOn && !ctx.ordLookStamped) return;
  const civs = ctx.civs;
  const tiles = ctx.tiles;
  let stamped = false;
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      let bits = 0;
      if (anyOn && t.ownerCivId !== null && t.structure !== 'none') {
        for (let ci = 0; ci < civs.length; ci++) {
          const c = civs[ci];
          if (c.id === t.ownerCivId) {
            bits = ordLookFor(t, x, y, c.ordinances, c.capital, tiles);
            break;
          }
        }
      }
      if ((t.ordLook ?? 0) !== bits) {
        t.ordLook = bits === 0 ? undefined : bits;
        ctx.markTileDirty?.(x, y);
      }
      if (bits !== 0) stamped = true;
    }
  }
  ctx.ordLookStamped = stamped;
}
