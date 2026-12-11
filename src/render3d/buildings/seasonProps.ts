/**
 * Seasonal Living World props (merged vertex-colour batches only, deterministic from tile + season, no saved state):
 *  - Spring: colorful café umbrellas & bistro tables on commercial street frontages.
 *  - Summer: lively beaches — bright parasols, striped towels & seated sunbathers on unbuilt coastal sand tiles.
 *  - Autumn: harvest markets — timber stalls with striped amber awnings, apple crates & pumpkins in parks/squares.
 *  - Winter: park ice-skating rinks — reflective ice sheet framed by a wooden rail, warm rink lamps & tiny skaters.
 *
 * Summer leaves all building & park geometry untouched (beach props live on unbuilt sand tiles), keeping existing
 * Summer building/park vertex-count tests byte-identical.
 */
import type { Season, Tile } from '../../types.ts';
import type { GeoBatch, RGB } from '../geoKit.ts';
import { rgb, shade } from '../geoKit.ts';
import { detail, Frame, hash01, isWaterTile, Lot } from './kit.ts';

const CAFE_COLS: readonly RGB[] = [rgb('#f48fb1'), rgb('#5ec4e8'), rgb('#f5deb3'), rgb('#7fd4a8'), rgb('#f7a26a')];
const BEACH_COLS: readonly RGB[] = [rgb('#ef4444'), rgb('#3b82f6'), rgb('#facc15'), rgb('#ec4899'), rgb('#14b8a6'), rgb('#f97316')];
const TOWEL_COLS: readonly RGB[] = [rgb('#f8fafc'), rgb('#fde047'), rgb('#67e8f9'), rgb('#fda4af'), rgb('#86efac')];
const PUMPKIN = rgb('#ea7317');
const APPLE_RED = rgb('#c8372d');
const STALL_WOOD = rgb('#8a5a36');
const STALL_CANOPY_A = rgb('#d97724');
const STALL_CANOPY_B = rgb('#f3d28e');
const ICE_SHEET = rgb('#b9e4f5');
const RINK_RAIL = rgb('#7c4f2c');
const RINK_LAMP = rgb('#ffe08a');
const IRON = rgb('#3c444e');
const SKATER_COATS: readonly RGB[] = [rgb('#d94b5a'), rgb('#3b82c4'), rgb('#eab308'), rgb('#22a06b'), rgb('#9353d3')];

/** Spring café umbrellas on finished, open commercial buildings (near-only detail). */
export function emitSpringCafeUmbrellas(lot: Lot): void {
  if (lot.season !== 'Spring') return;
  if (lot.t.zone !== 'commercial' || lot.abandoned || lot.damaged || lot.scorched) return;
  if (hash01(lot.tx, lot.ty, 7601) > 0.5) return;
  const f = lot.f;
  const hu = lot.hu;
  const hv = lot.hv;
  if (hu < 0.32 || hv < 0.32) return;
  detail(f, () => {
    const n = hu >= 0.75 ? 3 : 2;
    const span = Math.min(hu - 0.12, 0.34);
    for (let i = 0; i < n; i++) {
      const u = -span + (i / (n - 1)) * span * 2;
      const v = hv - 0.055;
      const col = CAFE_COLS[Math.floor(hash01(lot.tx + i * 3, lot.ty, 7602) * CAFE_COLS.length)];
      // Table + pole + umbrella canopy
      f.cyl(f.b.m, u, 0.002, v, 0.006, 0.11, IRON, 4);
      f.cyl(f.b.s, u, 0.04, v, 0.028, 0.009, rgb('#e5dfd3'), 6);
      f.cyl(f.b.s, u, 0.098, v, 0.068, 0.026, col, 6, 0.008);
    }
  });
}

/** True when this park lot swaps its central fountain/gazebo/pond for a Winter ice-skating rink. */
export function hasWinterIceRink(lot: Pick<Lot, 'season' | 'tx' | 'ty' | 'hu' | 'hv' | 't'>): boolean {
  if (lot.season !== 'Winter') return false;
  const ps = lot.t.parkStyle ?? 'classic';
  if (ps === 'sports' || ps === 'playground' || ps === 'beach_boardwalk' || ps === 'market_square') return false;
  if (hash01(lot.tx, lot.ty, 7621) > 0.5) return false;
  return Math.min(lot.hu - 0.1, 0.32) >= 0.16 && Math.min(lot.hv - 0.1, 0.3) >= 0.16;
}

/** Autumn harvest market stalls & pumpkins, or Winter ice-skating rink, inside parks/squares. */
export function emitSeasonalParkFeature(lot: Lot): void {
  const season = lot.season;
  if (season !== 'Autumn' && season !== 'Winter') return;
  const ps = lot.t.parkStyle ?? 'classic';
  if (ps === 'sports' || ps === 'playground' || ps === 'beach_boardwalk') return;
  const f = lot.f;
  const hu = lot.hu;
  const hv = lot.hv;

  if (season === 'Autumn') {
    // Harvest market: ~55% of parks get stalls + pumpkin patch in a clear lawn quadrant (away from central fountain/walkways)
    if (hash01(lot.tx, lot.ty, 7611) > 0.55) return;
    const stallW = Math.min(0.22, hu * 0.52);
    const stallD = Math.min(0.13, hv * 0.32);
    const su = -hu * 0.42;
    const sv = -hv * 0.42;
    // Wooden counter + posts + striped awning
    f.box(f.b.s, su, 0.012, sv, stallW, 0.048, stallD, STALL_WOOD, { top: shade(STALL_WOOD, 1.12), noBottom: true });
    for (const sx of [-1, 1]) {
      f.box(f.b.s, su + sx * (stallW * 0.44), 0.06, sv - stallD * 0.38, 0.014, 0.065, 0.014, STALL_WOOD, { noBottom: true });
      f.box(f.b.s, su + sx * (stallW * 0.44), 0.06, sv + stallD * 0.38, 0.014, 0.065, 0.014, STALL_WOOD, { noBottom: true });
    }
    const canopyC = hash01(lot.tx, lot.ty, 7612) < 0.5 ? STALL_CANOPY_A : STALL_CANOPY_B;
    f.box(f.b.s, su, 0.125, sv, stallW + 0.03, 0.018, stallD + 0.03, canopyC, { top: STALL_CANOPY_A });
    detail(f, () => {
      // Cluster of pumpkins & apple crate next to stall
      for (let i = 0; i < 3; i++) {
        const pu = su - stallW * 0.34 + i * 0.042;
        const pv = sv + stallD * 0.72;
        f.dome(f.b.s, pu, 0.012, pv, 0.022, PUMPKIN, 6, 3, 0.85);
      }
      f.box(f.b.s, su + stallW * 0.34, 0.012, sv + stallD * 0.72, 0.045, 0.026, 0.045, STALL_WOOD, { top: APPLE_RED, noBottom: true });
    });
    return;
  }

  // Winter: ~50% of classic / town_square / garden parks host an ice-skating rink (replaces central fountain cleanly)
  if (!hasWinterIceRink(lot)) return;
  const rx = Math.min(hu - 0.10, 0.32);
  const rz = Math.min(hv - 0.10, 0.30);
  // Gleaming ice sheet on f.b.g (e = 3.18 gives subtle true-hue moonlight/floodlight ice sheen, never window flicker)
  const lit = lot.lit > 0 && !lot.abandoned && !lot.damaged;
  f.rbox(f.b.g, -rx, -rz, rx, rz, 0.016, 0.010, ICE_SHEET, { top: shade(ICE_SHEET, 1.08), e: lit ? 3.18 : 0 });
  // 4-sided low wooden board perimeter (non-overlapping corners)
  const bt = 0.018;
  const bh = 0.034;
  f.box(f.b.s, 0, 0.016, rz + bt * 0.5 + 0.002, rx * 2, bh, bt, RINK_RAIL, { noBottom: true });
  f.box(f.b.s, 0, 0.016, -(rz + bt * 0.5 + 0.002), rx * 2, bh, bt, RINK_RAIL, { noBottom: true });
  f.box(f.b.s, rx + bt * 0.5 + 0.002, 0.016, 0, bt, bh, rz * 2 + bt * 2 + 0.004, RINK_RAIL, { noBottom: true });
  f.box(f.b.s, -(rx + bt * 0.5 + 0.002), 0.016, 0, bt, bh, rz * 2 + bt * 2 + 0.004, RINK_RAIL, { noBottom: true });
  detail(f, () => {
    // Corner rink posts + warm steady lamps (e = 2.85 warm lantern band) when powered
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = sx * (rx + 0.015);
        const pz = sz * (rz + 0.015);
        f.cyl(f.b.m, px, 0.016, pz, 0.008, 0.12, IRON, 5);
        if (lit) {
          f.box(f.b.e, px, 0.136, pz, 0.022, 0.022, 0.022, RINK_LAMP, { e: 2.85 });
        } else {
          f.box(f.b.s, px, 0.136, pz, 0.022, 0.022, 0.022, IRON);
        }
      }
    }
    // 2–3 tiny skaters on the ice
    const skaters = 2 + Math.floor(hash01(lot.tx, lot.ty, 7622) * 2);
    for (let i = 0; i < skaters; i++) {
      const su = (hash01(lot.tx + i * 5, lot.ty, 7623) - 0.5) * rx * 1.3;
      const sv = (hash01(lot.tx, lot.ty + i * 7, 7624) - 0.5) * rz * 1.3;
      const coat = SKATER_COATS[(lot.tx + lot.ty + i) % SKATER_COATS.length];
      f.box(f.b.s, su, 0.028, sv, 0.022, 0.044, 0.018, coat, { noBottom: true });
      f.box(f.b.s, su, 0.074, sv, 0.016, 0.016, 0.016, rgb('#f0c8a0'));
    }
  });
}

/** True when tile (tx, ty) is an unbuilt coastal sand tile adjacent to water (Summer beach site). */
export function isSummerBeachTile(tiles: Tile[][], tx: number, ty: number, season: Season): boolean {
  if (season !== 'Summer') return false;
  const t = tiles[ty]?.[tx];
  if (!t || t.ownerCivId === null || t.structure !== 'none' || t.zone !== 'none' || t.terrain !== 'sand' || t.elevation <= 0) return false;
  if (t.elevatedDeck || t.isTunnel || t.tunnelTube) return false;
  const nb = [tiles[ty - 1]?.[tx], tiles[ty + 1]?.[tx], tiles[ty]?.[tx - 1], tiles[ty]?.[tx + 1]];
  return nb.some((n) => n !== undefined && isWaterTile(n));
}

/** Summer lively beaches: bright beach parasols & towels on an unbuilt coastal sand tile. */
export function emitSummerBeachTile(
  solid: GeoBatch,
  metal: GeoBatch,
  tx: number,
  ty: number,
  yAt: number
): void {
  if (hash01(tx, ty, 7631) > 0.52) return;
  const n = 1 + Math.floor(hash01(tx, ty, 7632) * 2);
  for (let i = 0; i < n; i++) {
    const px = tx + 0.24 + hash01(tx + i * 3, ty, 7633) * 0.52;
    const pz = ty + 0.24 + hash01(tx, ty + i * 5, 7634) * 0.52;
    const pCol = BEACH_COLS[Math.floor(hash01(tx + i * 7, ty, 7635) * BEACH_COLS.length)];
    const tCol = TOWEL_COLS[Math.floor(hash01(tx, ty + i * 11, 7636) * TOWEL_COLS.length)];
    // Beach towel lying flat on the sand
    solid.box(px + 0.04, yAt + 0.004, pz + 0.03, 0.065, 0.006, 0.11, tCol, { noBottom: true });
    // Parasol pole & bright canopy
    metal.cylinder(px, yAt + 0.004, pz, 0.005, 0.105, IRON, 4);
    solid.cylinder(px, yAt + 0.095, pz, 0.062, 0.026, pCol, 6, 0.006);
  }
}

export type SeasonalFrameRef = Frame;
