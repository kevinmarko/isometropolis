/**
 * 3D builders for Modular Nature Reserves (`sim/natureReserve.ts`):
 *  - `reserve_lodge` (2×1): visitor lodge
 *  - `nature_boardwalk` (1×1): raised timber trail
 *  - `wildlife_enclosure` (2×2): habitat enclosure
 *  - `coastal_aquarium` (3×2): shoreline aquarium
 *
 * Phase 0 stubs: one weathered slab per type so the types are placeable and render. The reserve-3D agent replaces
 * the bodies (keep the exported names and the `NATURE_RESERVE_BUILDERS` table).
 */
import { rgb, type RGB } from '../geoKit.ts';
import { P, pad, weatherCol, type Lot } from './kit.ts';

export type NatureReserveStructureType =
  | 'reserve_lodge'
  | 'nature_boardwalk'
  | 'wildlife_enclosure'
  | 'coastal_aquarium';

const TIMBER = rgb('#8a6a46');
const LODGE_WALL = rgb('#b99a72');
const ENCLOSURE_GRASS = rgb('#6f9d58');
const AQUARIUM_GLASS = rgb('#8fc4d6');

/** One flat slab with a low block on it: the placeholder every piece uses until its real design lands. */
function slab(lot: Lot, ground: RGB, block: RGB, height: number): void {
  const { f, hu, hv } = lot;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu, -hv, hu, hv, wc(ground), 0, 0.008);
  f.box(f.b.s, 0, 0.008, 0, Math.max(0.1, hu * 1.4), height, Math.max(0.1, hv * 1.4), wc(block));
}

export function buildReserveLodge(lot: Lot): void {
  slab(lot, P.concrete[0], LODGE_WALL, 0.16);
}

export function buildNatureBoardwalk(lot: Lot): void {
  slab(lot, TIMBER, TIMBER, 0.02);
}

export function buildWildlifeEnclosure(lot: Lot): void {
  slab(lot, ENCLOSURE_GRASS, TIMBER, 0.06);
}

export function buildCoastalAquarium(lot: Lot): void {
  slab(lot, P.concrete[0], AQUARIUM_GLASS, 0.2);
}

export const NATURE_RESERVE_BUILDERS: Record<NatureReserveStructureType, (lot: Lot) => void> = {
  reserve_lodge: buildReserveLodge,
  nature_boardwalk: buildNatureBoardwalk,
  wildlife_enclosure: buildWildlifeEnclosure,
  coastal_aquarium: buildCoastalAquarium,
};
