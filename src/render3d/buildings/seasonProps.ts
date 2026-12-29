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
import { detail, farOnly, Frame, hash01, isWaterTile, Lot } from './kit.ts';

const CAFE_COLS: readonly RGB[] = [rgb('#f48fb1'), rgb('#5ec4e8'), rgb('#f5deb3'), rgb('#7fd4a8'), rgb('#f7a26a')];
const BEACH_COLS: readonly RGB[] = [rgb('#ef4444'), rgb('#3b82f6'), rgb('#facc15'), rgb('#ec4899'), rgb('#14b8a6'), rgb('#f97316')];
const TOWEL_COLS: readonly RGB[] = [rgb('#f8fafc'), rgb('#fde047'), rgb('#67e8f9'), rgb('#fda4af'), rgb('#86efac')];
const PUMPKIN = rgb('#ea7317');
const APPLE_RED = rgb('#c8372d');
const STALL_WOOD = rgb('#8a5a36');
const STALL_CANOPY_A = rgb('#d97724');
const STALL_CANOPY_B = rgb('#f3d28e');
const ICE_SHEET = rgb('#76b3d1');
const RINK_RAIL = rgb('#7c4f2c');
const RINK_LAMP = rgb('#ffe08a');
const IRON = rgb('#3c444e');
const SKATER_COATS: readonly RGB[] = [rgb('#d94b5a'), rgb('#3b82c4'), rgb('#eab308'), rgb('#22a06b'), rgb('#9353d3')];
const HOLIDAY_BULBS: readonly RGB[] = [rgb('#ffe08a'), rgb('#ff5a6e'), rgb('#4ade80'), rgb('#7dd3fc')];
const HOLIDAY_UNLIT = rgb('#4a5568');
const HOLIDAY_TREE_GREEN = rgb('#1f613b');
const HOLIDAY_STAR = rgb('#fde047');

/** Catenary holiday string-light garland between two local anchors; emissive bulbs ONLY when `lit` is true. */
export function emitHolidayGarland(
  f: Frame,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  sag: number,
  lit: boolean,
  seed: number,
  bulbs = 5
): void {
  const n = Math.max(3, bulbs);
  for (let i = 0; i < n; i++) {
    const t0 = i / n;
    const t1 = (i + 1) / n;
    const u0 = ax + (bx - ax) * t0;
    const v0 = az + (bz - az) * t0;
    const y0 = ay + (by - ay) * t0 - Math.sin(t0 * Math.PI) * sag;
    const u1 = ax + (bx - ax) * t1;
    const v1 = az + (bz - az) * t1;
    const y1 = ay + (by - ay) * t1 - Math.sin(t1 * Math.PI) * sag;
    f.box(f.b.m, (u0 + u1) * 0.5, (y0 + y1) * 0.5, (v0 + v1) * 0.5, Math.max(0.004, Math.abs(u1 - u0)), 0.004, Math.max(0.004, Math.abs(v1 - v0)), IRON);
    if (i > 0) {
      const col = lit ? HOLIDAY_BULBS[(seed + i) % HOLIDAY_BULBS.length] : HOLIDAY_UNLIT;
      const bat = lit ? f.b.e : f.b.s;
      f.box(bat, u0, y0 - 0.007, v0, 0.011, 0.011, 0.011, col, lit ? { e: 2.85 } : {});
    }
  }
}

/** Miniature festive evergreen holiday tree with colorful ornament pips & golden star topper. */
function emitFestiveEvergreen(f: Frame, u: number, v: number, y0: number, lit: boolean, seed: number): void {
  f.cyl(f.b.s, u, y0, v, 0.014, 0.04, STALL_WOOD, 5);
  f.cyl(f.b.s, u, y0 + 0.035, v, 0.068, 0.085, HOLIDAY_TREE_GREEN, 6, 0.012);
  f.cyl(f.b.s, u, y0 + 0.095, v, 0.048, 0.075, shade(HOLIDAY_TREE_GREEN, 1.08), 6, 0.008);
  f.cyl(f.b.s, u, y0 + 0.145, v, 0.030, 0.060, shade(HOLIDAY_TREE_GREEN, 1.14), 6, 0.002);
  const starBat = lit ? f.b.e : f.b.s;
  f.box(starBat, u, y0 + 0.212, v, 0.018, 0.018, 0.018, HOLIDAY_STAR, lit ? { e: 2.9 } : {});
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + seed * 0.7;
    const tier = i < 3 ? 0 : 1;
    const r = tier === 0 ? 0.052 : 0.035;
    const oy = y0 + (tier === 0 ? 0.065 : 0.118);
    const col = lit ? HOLIDAY_BULBS[(seed + i) % HOLIDAY_BULBS.length] : HOLIDAY_UNLIT;
    const bat = lit ? f.b.e : f.b.s;
    f.box(bat, u + Math.cos(a) * r, oy, v + Math.sin(a) * r, 0.010, 0.010, 0.010, col, lit ? { e: 2.85 } : {});
  }
}

/** Winter holiday string-light garland along commercial street frontages (near-only detail, zero emissive when unlit). */
export function emitWinterHolidayLights(lot: Lot): void {
  if (lot.season !== 'Winter') return;
  if ((lot.t.zone !== 'commercial' && lot.t.zone !== 'mixed') || lot.abandoned || lot.damaged || lot.scorched) return;
  if (hash01(lot.tx, lot.ty, 7641) > 0.6) return;
  const f = lot.f;
  const hu = lot.hu;
  const hv = lot.hv;
  if (hu < 0.28 || hv < 0.28) return;
  const lit = lot.lit > 0;
  detail(f, () => {
    const span = Math.min(hu - 0.08, 0.36);
    const y = 0.22;
    const v = hv - 0.03;
    emitHolidayGarland(f, -span, y, v, span, y, v, 0.025, lit, lot.tx * 7 + lot.ty * 13, 6);
  });
}
/** Spring café umbrellas on finished, open commercial buildings (near-only detail, strictly inside lot bounds). */
export function emitSpringCafeUmbrellas(lot: Lot): void {
  if (lot.season !== 'Spring') return;
  if ((lot.t.zone !== 'commercial' && lot.t.zone !== 'mixed') || lot.abandoned || lot.damaged || lot.scorched) return;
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
      const v = hv - 0.048; // r = 0.044 -> max v = hv - 0.004 <= hv
      const col = CAFE_COLS[Math.floor(hash01(lot.tx + i * 3, lot.ty, 7602) * CAFE_COLS.length)];
      f.cyl(f.b.m, u, 0.002, v, 0.005, 0.095, IRON, 4);
      f.cyl(f.b.s, u, 0.036, v, 0.022, 0.008, rgb('#e5dfd3'), 6);
      f.cyl(f.b.s, u, 0.088, v, 0.044, 0.020, col, 6, 0.006);
    }
  });
}

/** True when this park lot swaps its central fountain/gazebo/pond for a Winter ice-skating rink. */
export function hasWinterIceRink(lot: Pick<Lot, 'season' | 'tx' | 'ty' | 'hu' | 'hv' | 't'>): boolean {
  if (lot.season !== 'Winter') return false;
  const ps = lot.t.parkStyle ?? 'classic';
  if (ps !== 'classic' && ps !== 'town_square' && ps !== 'garden') return false;
  if (ps === 'garden' && (lot.hu < 0.5 || lot.hv < 0.5)) return false;
  if (hash01(lot.tx, lot.ty, 7621) > 0.5) return false;
  const ck = Math.min(1.55, Math.max(1, Math.min(lot.hu, lot.hv) / 0.5));
  return Math.min(lot.hu - 0.20, 0.19 * ck) >= 0.14 && Math.min(lot.hv - 0.20, 0.19 * ck) >= 0.14;
}

const AUTUMN_LEAF_PATCHES: readonly RGB[] = [rgb('#9c3820'), rgb('#bd5626'), rgb('#cc842a'), rgb('#7e2e1d')];

/** Autumn harvest market stalls & pumpkins, fallen leaf drift patches, or Winter ice-skating rink inside parks/squares. */
export function emitSeasonalParkFeature(lot: Lot): void {
  const season = lot.season;
  if (season !== 'Autumn' && season !== 'Winter') return;
  const ps = lot.t.parkStyle ?? 'classic';
  const f = lot.f;
  const hu = lot.hu;
  const hv = lot.hv;
  const lit = lot.lit > 0 && !lot.abandoned && !lot.damaged && !lot.scorched;

  if (season === 'Autumn') {
    // Fallen autumn leaf drift clusters hugging edges/corners (near-only detail; skip sand/sports surfaces)
    if (!lot.abandoned && !lot.damaged && !lot.scorched && ps !== 'beach_boardwalk' && ps !== 'sports') {
      detail(f, () => {
        const clusters = Math.min(5, 2 + Math.floor(Math.min(hu, hv) * 2));
        let layer = 0;
        for (let i = 0; i < clusters; i++) {
          const edge = (i + lot.tx + lot.ty) % 4;
          const tPos = (hash01(lot.tx + i * 7, lot.ty + i * 3, 7618) - 0.5) * 1.1;
          const inset = 0.075 + hash01(lot.tx, lot.ty + i * 11, 7619) * 0.095;
          const cu = edge === 0 || edge === 2 ? tPos * Math.max(0.08, hu - 0.14) : edge === 1 ? hu - inset : -hu + inset;
          const cv = edge === 0 ? hv - inset : edge === 2 ? -hv + inset : tPos * Math.max(0.08, hv - 0.14);
          const lobes = 2 + ((i + lot.tx) & 1);
          for (let j = 0; j < lobes; j++) {
            const ox = (hash01(lot.tx + i * 13, lot.ty + j * 17, 7620) - 0.5) * 0.044;
            const oz = (hash01(lot.tx + j * 19, lot.ty + i * 23, 7621) - 0.5) * 0.036;
            const hw = 0.015 + ((i + j) % 3) * 0.0045;
            const hd = hw * (0.65 + (j % 2) * 0.25);
            const lu = Math.max(-hu + hw + 0.02, Math.min(hu - hw - 0.02, cu + ox));
            const lv = Math.max(-hv + hd + 0.02, Math.min(hv - hd - 0.02, cv + oz));
            const col = AUTUMN_LEAF_PATCHES[(lot.tx + lot.ty + i * 2 + j) % AUTUMN_LEAF_PATCHES.length];
            f.flat(f.b.s, lu - hw, lv - hd, lu + hw, lv + hd, 0.0135 + layer * 0.0012, col);
            layer++;
          }
        }
      });
    }
    if (ps !== 'classic' && ps !== 'town_square') return;
    // Harvest market: ~55% of classic/town_square parks get pitched stalls + pumpkins in clear quadrant 0
    if (hash01(lot.tx, lot.ty, 7611) > 0.55) return;
    const stallW = Math.min(0.20, hu * 0.44);
    const stallD = Math.min(0.12, hv * 0.28);
    const su = -hu * 0.44;
    const sv = -hv * 0.44;
    f.box(f.b.s, su, 0.012, sv, stallW, 0.048, stallD, STALL_WOOD, { top: shade(STALL_WOOD, 1.12), noBottom: true });
    for (const sx of [-1, 1]) {
      f.box(f.b.s, su + sx * (stallW * 0.44), 0.06, sv - stallD * 0.38, 0.013, 0.062, 0.013, STALL_WOOD, { noBottom: true });
      f.box(f.b.s, su + sx * (stallW * 0.44), 0.06, sv + stallD * 0.38, 0.013, 0.062, 0.013, STALL_WOOD, { noBottom: true });
    }
    const canopyC = hash01(lot.tx, lot.ty, 7612) < 0.5 ? STALL_CANOPY_A : STALL_CANOPY_B;
    f.gable(f.b.s, su, 0.122, sv, stallW + 0.032, 0.042, stallD + 0.032, canopyC, false);
    detail(f, () => {
      if (lit) f.box(f.b.e, su, 0.110, sv + stallD * 0.36, 0.016, 0.016, 0.016, RINK_LAMP, { e: 2.75 });
      for (let i = 0; i < 3; i++) {
        const pu = su - stallW * 0.34 + i * 0.040;
        const pv = sv + stallD * 0.72;
        f.dome(f.b.s, pu, 0.012, pv, 0.020, PUMPKIN, 6, 3, 0.85);
      }
      f.box(f.b.s, su + stallW * 0.34, 0.012, sv + stallD * 0.72, 0.042, 0.024, 0.042, STALL_WOOD, { top: APPLE_RED, noBottom: true });
    });
    return;
  }

  // Winter: ~50% of classic / town_square parks host an ice-skating rink; other Winter plazas get holiday string lights
  if (!hasWinterIceRink(lot)) {
    if (
      (ps === 'classic' || ps === 'town_square' || ps === 'garden' || ps === 'market_square' || ps === 'playground') &&
      hash01(lot.tx, lot.ty, 7651) < 0.72
    ) {
      detail(f, () => {
        const pu = Math.min(hu - 0.10, 0.34);
        const pv = Math.min(hv - 0.10, 0.34);
        const seed = lot.tx * 17 + lot.ty * 31;
        for (const [sx, sz] of [[-pu, -pv], [pu, -pv], [pu, pv], [-pu, pv]]) {
          f.cyl(f.b.m, sx, 0.012, sz, 0.007, 0.125, IRON, 4);
        }
        emitHolidayGarland(f, -pu, 0.135, -pv, pu, 0.135, pv, 0.032, lit, seed, 6);
        emitHolidayGarland(f, pu, 0.135, -pv, -pu, 0.135, pv, 0.032, lit, seed + 3, 6);
        if (hu >= 0.4 && hv >= 0.4) {
          emitFestiveEvergreen(f, -hu * 0.56, -hv * 0.56, 0.012, lit, seed);
        }
      });
    }
    return;
  }
  const ck = Math.min(1.55, Math.max(1, Math.min(hu, hv) / 0.5));
  const rx = Math.min(hu - 0.20, 0.19 * ck);
  const rz = Math.min(hv - 0.20, 0.19 * ck);
  // Gleaming ice sheet on f.b.g (e = 3.18 steady moonlight/floodlight ice sheen, never window flicker)
  f.rbox(f.b.g, -rx, -rz, rx, rz, 0.017, 0.010, ICE_SHEET, { top: rgb('#9fd1e8'), e: lit ? 3.18 : 0 });
  // 4-sided low wooden board perimeter (non-overlapping corners)
  const bt = 0.016;
  const bh = 0.032;
  f.box(f.b.s, 0, 0.017, rz + bt * 0.5 + 0.002, rx * 2, bh, bt, RINK_RAIL, { noBottom: true });
  f.box(f.b.s, 0, 0.017, -(rz + bt * 0.5 + 0.002), rx * 2, bh, bt, RINK_RAIL, { noBottom: true });
  f.box(f.b.s, rx + bt * 0.5 + 0.002, 0.017, 0, bt, bh, rz * 2 + bt * 2 + 0.004, RINK_RAIL, { noBottom: true });
  f.box(f.b.s, -(rx + bt * 0.5 + 0.002), 0.017, 0, bt, bh, rz * 2 + bt * 2 + 0.004, RINK_RAIL, { noBottom: true });
  detail(f, () => {
    // Corner rink posts + warm steady lamps (e = 2.85) + overhead catenary holiday string lights when powered
    const postU = rx + 0.014;
    const postV = rz + 0.014;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = sx * postU;
        const pz = sz * postV;
        f.cyl(f.b.m, px, 0.017, pz, 0.007, 0.135, IRON, 5);
        if (lit) {
          f.box(f.b.e, px, 0.152, pz, 0.020, 0.020, 0.020, RINK_LAMP, { e: 2.85 });
        } else {
          f.box(f.b.s, px, 0.152, pz, 0.020, 0.020, 0.020, IRON);
        }
      }
    }
    const seed = lot.tx * 19 + lot.ty * 41;
    // Perimeter & diagonal crisscross holiday string lights spanning overhead above the ice rink
    emitHolidayGarland(f, -postU, 0.148, -postV, postU, 0.148, -postV, 0.018, lit, seed, 5);
    emitHolidayGarland(f, -postU, 0.148, postV, postU, 0.148, postV, 0.018, lit, seed + 1, 5);
    emitHolidayGarland(f, -postU, 0.148, -postV, postU, 0.148, postV, 0.028, lit, seed + 2, 6);
    emitHolidayGarland(f, postU, 0.148, -postV, -postU, 0.148, postV, 0.028, lit, seed + 3, 6);
    // Miniature festive holiday tree beside the rink
    if (hu >= rx + 0.14) {
      emitFestiveEvergreen(f, -(rx + 0.095), -(rz + 0.045), 0.014, lit, seed);
    }
    // 2–3 tiny skaters on the ice (animated in KineticInfra3D when close)
  });
  farOnly(f, () => {
    const skaters = 2 + Math.floor(hash01(lot.tx, lot.ty, 7622) * 2);
    for (let i = 0; i < skaters; i++) {
      const su = (hash01(lot.tx + i * 5, lot.ty, 7623) - 0.5) * rx * 1.25;
      const sv = (hash01(lot.tx, lot.ty + i * 7, 7624) - 0.5) * rz * 1.25;
      const coat = SKATER_COATS[(lot.tx + lot.ty + i) % SKATER_COATS.length];
      f.box(f.b.s, su, 0.029, sv, 0.026, 0.050, 0.020, coat, { noBottom: true });
      f.box(f.b.s, su, 0.072, sv, 0.015, 0.015, 0.015, rgb('#f0c8a0'));
    }
  });
}

/** True when tile (tx, ty) is an unbuilt coastal sand tile adjacent to water (Summer beach site, zero allocations). */
export function isSummerBeachTile(tiles: Tile[][], tx: number, ty: number, season: Season): boolean {
  if (season !== 'Summer') return false;
  const t = tiles[ty]?.[tx];
  if (!t || t.ownerCivId === null || t.structure !== 'none' || t.zone !== 'none' || t.terrain !== 'sand' || t.elevation <= 0) return false;
  if (t.elevatedDeck || t.isTunnel || t.tunnelTube) return false;
  const n0 = tiles[ty - 1]?.[tx];
  if (n0 && isWaterTile(n0)) return true;
  const n1 = tiles[ty + 1]?.[tx];
  if (n1 && isWaterTile(n1)) return true;
  const n2 = tiles[ty]?.[tx - 1];
  if (n2 && isWaterTile(n2)) return true;
  const n3 = tiles[ty]?.[tx + 1];
  return Boolean(n3 && isWaterTile(n3));
}

/** Summer lively beaches: bright beach parasols, towels, sunbathers & occasional surfboards on unbuilt coastal sand. */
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
    // Beach towel + lounging sunbather figure
    solid.box(px + 0.04, yAt + 0.004, pz + 0.03, 0.065, 0.006, 0.11, tCol, { noBottom: true });
    solid.box(px + 0.04, yAt + 0.010, pz + 0.035, 0.024, 0.014, 0.056, rgb('#e8b896'), { noBottom: true });
    // Parasol pole & bright canopy
    metal.cylinder(px, yAt + 0.004, pz, 0.005, 0.105, IRON, 4);
    solid.cylinder(px, yAt + 0.095, pz, 0.062, 0.026, pCol, 6, 0.006);
  }
  // Occasional planted surfboard standing in the sand
  if (hash01(tx, ty, 7639) < 0.14) {
    const sx = tx + 0.78, sz = ty + 0.22;
    const sbCol = BEACH_COLS[(tx + ty) % BEACH_COLS.length];
    solid.box(sx, yAt + 0.004, sz, 0.012, 0.125, 0.036, sbCol, { top: rgb('#f8fafc'), noBottom: true });
  }
}

export type SeasonalFrameRef = Frame;
