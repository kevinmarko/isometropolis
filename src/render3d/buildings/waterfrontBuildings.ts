/**
 * 3D builders for the living waterfront (`sim/waterfront.ts`):
 *  - `shore_boardwalk` (1×1): seaside wooden boardwalk
 *  - `arcade_pier` (2×1): pier with arcade and rides
 *  - `marina_berth` (2×1): leisure sailboat berth
 *  - `yacht_club` (2×1): marina clubhouse
 *
 * Phase 0 stubs: one weathered slab per type so the types are placeable and render. The waterfront-3D agent replaces
 * the bodies (keep the exported names and the `WATERFRONT_BUILDERS` table).
 */
import { rgb, type RGB } from '../geoKit.ts';
import { P, pad, weatherCol, type Lot } from './kit.ts';

export type WaterfrontStructureType = 'shore_boardwalk' | 'arcade_pier' | 'marina_berth' | 'yacht_club';

const BOARD = rgb('#a9825a');
const PIER_DECK = rgb('#9a7650');
const ARCADE_WALL = rgb('#e1675a');
const CLUB_WALL = rgb('#e8ecf0');

/** One flat slab with a low block on it: the placeholder every piece uses until its real design lands. */
function slab(lot: Lot, ground: RGB, block: RGB, height: number): void {
  const { f, hu, hv } = lot;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu, -hv, hu, hv, wc(ground), 0, 0.008);
  f.box(f.b.s, 0, 0.008, 0, Math.max(0.1, hu * 1.4), height, Math.max(0.1, hv * 1.4), wc(block));
}

export function buildShoreBoardwalk(lot: Lot): void {
  slab(lot, BOARD, BOARD, 0.02);
}

export function buildArcadePier(lot: Lot): void {
  slab(lot, PIER_DECK, ARCADE_WALL, 0.14);
}

export function buildMarinaBerth(lot: Lot): void {
  slab(lot, PIER_DECK, P.concrete[1], 0.03);
}

export function buildYachtClub(lot: Lot): void {
  slab(lot, P.concrete[0], CLUB_WALL, 0.16);
}

export const WATERFRONT_BUILDERS: Record<WaterfrontStructureType, (lot: Lot) => void> = {
  shore_boardwalk: buildShoreBoardwalk,
  arcade_pier: buildArcadePier,
  marina_berth: buildMarinaBerth,
  yacht_club: buildYachtClub,
};
