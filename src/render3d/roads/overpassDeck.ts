/**
 * Expressway overpass deck: the raised span an expressway takes over a street or rail crossing its tile. The path,
 * ramps and lift come from overpassGeometry.ts (straight, bent and diagonal highways; a landing inside the tile when
 * there is no approach tile), so the deck here, the cars on it and the chunk signature agree.
 */
import type { Tile } from '../../types.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { groundHeightAt } from '../coords3d.ts';
import { GeoBatch, V3, rgb } from '../geoKit.ts';
import { HIGHWAY_DECK_ASPHALT, buildDeckFrames, emitHighwayDeck, type DeckStyle } from './elevated.ts';
import { overpassDeckPoints, overpassSpanAt } from './overpassGeometry.ts';
import { surfaceRoadYAt } from './splines.ts';

const PIER = rgb('#aaa499');
const PIER_CAP = rgb('#bdb6aa');
const FOOTING = rgb('#8e8a82');
const DECK_DEPTH = 0.07;

const DECK: Omit<DeckStyle, 'capStart' | 'capEnd'> = {
  width: 0.94,
  depth: DECK_DEPTH,
  barrierH: 0.075,
  asphalt: HIGHWAY_DECK_ASPHALT,
  median: true,
  paint: 'hwy2',
};

function emitBent(ctx: ChunkBuildContext, x: number, z: number, nx: number, nz: number, deckBot: number): void {
  const { tiles, mesh } = ctx;
  const g: GeoBatch = ctx.batches.solid;
  const capH = 0.06;
  for (const o of [-0.3, 0.3]) {
    const px = x + nx * o;
    const pz = z + nz * o;
    const y0 = groundHeightAt(mesh, tiles, px, pz) - 0.05;
    const h = deckBot - capH + 0.01 - y0;
    if (h > 0.04) {
      g.cylinder(px, y0, pz, 0.06, h, PIER, 10, 0.06 * 0.94);
      g.cylinder(px, y0, pz, 0.06 * 1.45, 0.07, FOOTING, 8);
    }
  }
  g.box(x, deckBot - capH, z, 0.17, capH, 0.9, PIER_CAP, { rotY: Math.atan2(-nx, nz) });
}

/**
 * Draws the deck of overpass tile (tx, ty) and a bent each side of the street under it. The deck ends capped where it
 * lands inside its own tile (nothing to ramp down onto) and runs on, uncapped, where it meets an approach tile or
 * another overpass.
 */
export function emitOverpassDeck(ctx: ChunkBuildContext, tx: number, ty: number, _t: Tile): void {
  const { tiles, mesh } = ctx;
  const span = overpassSpanAt(tiles, tx, ty);
  const lifted = overpassDeckPoints(tiles, tx, ty);
  if (!span || !lifted) return;
  const pts: V3[] = lifted.map(([x, lift, z]) => [x, surfaceRoadYAt(mesh, tiles, x, z) + lift + 0.004, z]);
  const F = buildDeckFrames(pts);
  if (F.length < 2) return;
  emitHighwayDeck(ctx.batches.solid, ctx.batches.ground, F, {
    ...DECK,
    capStart: span.sideA === 'end',
    capEnd: span.sideB === 'end',
  });
  // A bent each side of the crossing: placed near the outer edges of the tile so wide avenue cross-streets stay clear
  const total = span.cum[span.cum.length - 1];
  for (const frac of [0.06, 0.94]) {
    const d = total * frac;
    let k = 1;
    while (k < span.cum.length - 1 && span.cum[k] < d) k++;
    const u = (d - span.cum[k - 1]) / Math.max(1e-6, span.cum[k] - span.cum[k - 1]);
    const wx = span.path[k - 1][0] + (span.path[k][0] - span.path[k - 1][0]) * u;
    const wz = span.path[k - 1][1] + (span.path[k][1] - span.path[k - 1][1]) * u;
    // Frame normal from the path direction here
    const dx = span.path[k][0] - span.path[k - 1][0];
    const dz = span.path[k][1] - span.path[k - 1][1];
    const l = Math.hypot(dx, dz) || 1;
    // Deck height here, found from the deck points themselves
    let best = pts[0];
    for (const p of pts) if (Math.hypot(p[0] - wx, p[2] - wz) < Math.hypot(best[0] - wx, best[2] - wz)) best = p;
    emitBent(ctx, wx, wz, -dz / l, dx / l, best[1] - DECK_DEPTH);
  }
}
