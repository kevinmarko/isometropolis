/**
 * District archetypes (docs/features/buildings-districts.md):
 *  - glass curtain-wall office (financial core)
 *  - brick warehouse converted to lofts (port fringe / converted warehouses)
 *  - corrugated-metal port shed (port district warehouses)
 *  - harbour gantry crane (port quays) and marina pontoons with berthed boats (leisure quays)
 *
 * Everything is merged vertex-coloured geometry through the shared `Frame`. Sub-pixel detail (ribs, fins,
 * fire escapes, masts, cleats) goes through `detail()` so the far LOD stays cheap. Nothing is emissive
 * unless `lot.lit > 0` (dark-lot invariant); lamps / signs that must stay on use e >= 0.9.
 */
import {
  FLOOR_H,
  Frame,
  Lot,
  MARGIN,
  P,
  RGB,
  SIDE_N,
  WATER_Y,
  awning,
  beacon,
  container,
  detail,
  hash01,
  jitteredCore,
  lampPost,
  mix,
  pad,
  parapet,
  pick,
  rgb,
  roofClutter,
  rowYs,
  shade,
  tintCol,
  waterTank,
  weatherCol,
  windowRows,
} from './kit.ts';

/* ------------------------------------------------------------------------------------------ */
/* Glass curtain-wall office                                                                   */
/* ------------------------------------------------------------------------------------------ */
const CW_SPANDREL = rgb('#33404b');
const CW_GLASS: RGB[] = [rgb('#7fa7b6'), rgb('#6f98ad'), rgb('#8fb4bf'), rgb('#7a9fb8')];
const CW_TOP = rgb('#c6dbe2');
const CW_BOT = rgb('#5f7d8c');
const CW_FIN = rgb('#d9dfe3');
const CW_STEEL = rgb('#4b545c');
const DARK_GLASS = rgb('#2e3a44');

/** One curtain-wall volume: spandrel core, near-full-height glass panes, metal fins. Returns top y. */
function curtainVolume(
  lot: Lot,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  floors: number,
  tint: RGB,
  seed: number,
  sides: number[],
  boarded: boolean,
  fins: boolean
): number {
  const f = lot.f;
  const lit = boarded ? 0 : lot.lit;
  const h = floors * FLOOR_H + 0.02;
  f.rbox(f.b.s, u0, v0, u1, v1, y, h, boarded ? rgb('#232a33') : CW_SPANDREL, { top: P.flatRoof[2] });
  const ys = rowYs(y, floors, FLOOR_H, 0.012);
  const rowCol = (r: number, rows: number): RGB => {
    if (boarded) return rgb('#232a33');
    const t = rows > 1 ? r / (rows - 1) : 0.5;
    if (t > 0.72) return mix(tint, CW_TOP, ((t - 0.72) / 0.28) * 0.85);
    if (t < 0.15) return mix(CW_BOT, tint, t / 0.15);
    return tint;
  };
  for (const d of sides) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    const bays = Math.max(2, Math.round(width / 0.085));
    windowRows(f, u0, v0, u1, v1, d, ys, seed + d * 13, { bays, wFrac: 0.93, winH: FLOOR_H * 0.82, lit, glass: true, rowCol, office: true });
    if (fins && !boarded) {
      // projecting vertical aluminium fins every second bay (near-only; sub-pixel when zoomed out)
      detail(f, () => {
        const [nu, nv] = SIDE_N[d];
        const cu = d === 1 ? u1 : d === 3 ? u0 : (u0 + u1) / 2;
        const cv = d === 0 ? v1 : d === 2 ? v0 : (v0 + v1) / 2;
        const bw = width / bays;
        for (let i = 0; i <= bays; i += 2) {
          const c = -width / 2 + i * bw;
          const fu = cu + nu * 0.011 + nv * c, fv = cv + nv * 0.011 - nu * c;
          f.box(f.b.m, fu, y + 0.02, fv, nu !== 0 ? 0.016 : 0.005, h - 0.026, nu !== 0 ? 0.005 : 0.016, CW_FIN);
        }
      });
    }
  }
  // slim aluminium crown band
  f.rbox(f.b.m, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y + h - 0.012, 0.014, CW_FIN);
  return y + h;
}

/**
 * Financial-core glass office: recessed glazed lobby on steel pilotis, then one of three massings:
 * sloped-crown slab, twin interlocking volumes (light + dark glass), or a notched L-plan slab.
 */
export function buildGlassOffice(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged, level, density } = lot;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const area = lot.w * lot.h;
  const core = jitteredCore(lot, 412);
  const floors = Math.max(7, Math.min(20, Math.round(7 + 12 * core), 6 + level * 3 + density * 2 + (area >= 4 ? 4 : 0)));
  const u0 = -hu + MARGIN + 0.02, u1 = hu - MARGIN - 0.02, v0 = -hv + MARGIN + 0.02, v1 = hv - MARGIN - 0.02;
  const seed = lot.tx * 59 + lot.ty * 7;
  const tint = tintCol(lot, pick(CW_GLASS, r(410)), 411, 0.9);

  // 1. Lobby: dark recessed glass box under an overhanging slab carried on pilotis
  const lobbyH = FLOOR_H * 1.6;
  const ins = 0.045;
  f.rbox(s, u0 + ins, v0 + ins, u1 - ins, v1 - ins, 0.008, lobbyH, CW_STEEL);
  windowRows(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins, 0, [0.02], seed + 3, { bays: Math.max(2, Math.round((u1 - u0) / 0.11)), wFrac: 0.9, winH: lobbyH - 0.03, lit, glass: true, warm: true, noFloors: true });
  windowRows(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins, 1, [0.02], seed + 4, { bays: Math.max(2, Math.round((v1 - v0) / 0.11)), wFrac: 0.9, winH: lobbyH - 0.03, lit, glass: true, warm: true, noFloors: true });
  detail(f, () => {
    // pilotis at the corners and mid-span of the street faces
    for (const pu of [u0 + 0.012, 0, u1 - 0.012]) {
      for (const pv of [v0 + 0.012, v1 - 0.012]) f.box(f.b.m, pu, 0.008, pv, 0.016, lobbyH, 0.016, CW_FIN);
    }
    if (!boarded) {
      // entrance canopy blade + revolving door block
      f.rbox(f.b.m, -0.09, v1 - ins, 0.09, v1 + 0.03, 0.008 + FLOOR_H * 1.05, 0.008, CW_FIN);
      f.box(f.b.g, 0, 0.008, v1 - ins + 0.012, 0.05, FLOOR_H * 0.9, 0.024, DARK_GLASS);
    }
  });
  const y1 = 0.008 + lobbyH;
  const tFl = floors - 2;
  const arch = r(415);
  let topY: number;
  let crownRect: [number, number, number, number];
  if (arch < 0.4) {
    // Slab with sloped glass crown facing the street
    topY = curtainVolume(lot, u0, v0, u1, v1, y1, tFl, tint, seed, [0, 1, 2, 3], boarded, true);
    const rise = Math.min(0.16, (v1 - v0) * 0.28);
    const glassCol = boarded ? rgb('#232a33') : mix(tint, CW_TOP, 0.55);
    // wedge: high at the back (-v), low at the front (+v)
    f.quad(f.b.g, [u0, topY, v1], [u1, topY, v1], [u1, topY + rise, v0], [u0, topY + rise, v0], glassCol, lit > 0 ? 0.35 : 0);
    f.quad(s, [u1, topY, v0], [u0, topY, v0], [u0, topY + rise, v0], [u1, topY + rise, v0], CW_SPANDREL);
    f.tri(s, [u1, topY, v1], [u1, topY, v0], [u1, topY + rise, v0], CW_SPANDREL);
    f.tri(s, [u0, topY, v0], [u0, topY, v1], [u0, topY + rise, v0], CW_SPANDREL);
    detail(f, () => {
      // roof ribs on the slope
      const n = Math.max(2, Math.round((u1 - u0) / 0.12));
      for (let i = 1; i < n; i++) {
        const u = u0 + (i / n) * (u1 - u0);
        f.quad(f.b.m, [u - 0.003, topY + 0.003, v1], [u + 0.003, topY + 0.003, v1], [u + 0.003, topY + rise + 0.003, v0], [u - 0.003, topY + rise + 0.003, v0], CW_FIN);
      }
    });
    if (lit > 0 && floors >= 12) beacon(f, (u0 + u1) / 2, v0 + 0.03, topY + rise, 0.06);
    return;
  } else if (arch < 0.72) {
    // Twin interlocking volumes: tall light-glass front block, lower dark-glass back block
    const um = u0 + (u1 - u0) * (0.52 + r(416) * 0.1);
    const vm = v0 + (v1 - v0) * 0.45;
    const backFl = Math.max(3, Math.round(tFl * 0.62));
    curtainVolume(lot, um - 0.002, v0, u1, vm, y1, backFl, shade(DARK_GLASS, 1.7), seed + 31, [1, 2], boarded, false);
    // dark block's street and inner faces where they are visible above / beside the tall block
    topY = curtainVolume(lot, u0, vm, u1, v1, y1, tFl, tint, seed, [0, 1, 3, 2], boarded, true);
    curtainVolume(lot, u0, v0, um - 0.002, vm, y1, Math.max(3, backFl - 2), shade(DARK_GLASS, 1.9), seed + 47, [2, 3], boarded, false);
    crownRect = [u0, vm, u1, v1];
  } else {
    // Notched L-plan: a full-height corner recess with a sky garden on the setback
    const nu0 = u1 - (u1 - u0) * 0.38, nv0 = v1 - (v1 - v0) * 0.38;
    curtainVolume(lot, u0, v0, nu0, v1, y1, tFl, tint, seed, [0, 2, 3, 1], boarded, true);
    topY = curtainVolume(lot, nu0 + 0.002, v0, u1, nv0, y1, tFl, tint, seed + 7, [1, 2, 0], boarded, true);
    const lowFl = Math.max(2, Math.round(tFl * 0.35));
    const lowTop = curtainVolume(lot, nu0 + 0.002, nv0 + 0.002, u1, v1, y1, lowFl, shade(tint, 0.92), seed + 9, [0, 1], boarded, false);
    if (!boarded) {
      parapet(f, nu0 + 0.002, nv0 + 0.002, u1, v1, lowTop, 0.02, 0.008, CW_FIN);
      detail(f, () => {
        f.tree((nu0 + u1) / 2, (nv0 + v1) / 2, 0.36, r(417), false, lowTop);
      });
    }
    crownRect = [u0, v0, nu0, v1];
  }
  // mechanical penthouse + roof clutter on the tall block
  const [a0, b0, a1, b1] = crownRect;
  parapet(f, a0, b0, a1, b1, topY, 0.022, 0.01, CW_FIN);
  if (!boarded) roofClutter(f, a0, b0, a1, b1, topY, seed + 5, { wall: P.concrete[1] });
  if (lit > 0 && floors >= 12) beacon(f, (a0 + a1) / 2, (b0 + b1) / 2, topY, 0.12);
}

/* ------------------------------------------------------------------------------------------ */
/* Brick warehouse converted to lofts                                                          */
/* ------------------------------------------------------------------------------------------ */
const LOFT_BRICK: RGB[] = [rgb('#8f4a35'), rgb('#7d4030'), rgb('#9a5a3e'), rgb('#86503a'), rgb('#6f3c2e')];
const LOFT_TRIM = rgb('#d8cbb2');
const LOFT_IRON = rgb('#2f3438');
const GHOST_SIGN = rgb('#e6dcc4');

/**
 * Converted brick warehouse: tall-ceilinged loft floors with big steel-framed windows, a painted ghost sign,
 * a sawtooth roof with north lights, a roof deck with a water tank, a black steel fire escape and a
 * converted ground-floor cafe under a loading-dock canopy.
 */
export function buildLoftWarehouse(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const area = lot.w * lot.h;
  const floors = Math.min(7, 4 + Math.floor(r(420) * 2) + (area >= 4 ? 1 : 0) + (lot.level >= 3 ? 1 : 0));
  const fh = FLOOR_H * 1.18;
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.03;
  const seed = lot.tx * 83 + lot.ty * 11;
  const wall = wc(tintCol(lot, pick(LOFT_BRICK, r(421)), 422));
  const trim = wc(LOFT_TRIM);
  const H = floors * fh + 0.03;
  const y0 = 0.008;

  // massing + stone base course + corbelled brick cornice
  f.rbox(s, u0, v0, u1, v1, y0, H, wall, { top: shade(wall, 0.7) });
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y0, 0.035, wc(shade(P.limestone[3], 0.86)));
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, y0 + H - 0.03, 0.03, shade(wall, 0.82), { top: shade(wall, 0.75) });
  // floor string courses every two floors (warehouse floor plates)
  for (let k = 2; k < floors; k += 2) {
    f.rbox(s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, y0 + k * fh - 0.004, 0.008, shade(wall, 0.86));
  }
  // big steel-framed windows (segmental arches read as tall panes with a pale lintel)
  const ys = rowYs(y0 + fh, floors - 1, fh, 0.03);
  for (const d of [0, 1, 2, 3]) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, ys, seed + d, {
      bays: Math.max(2, Math.round(width / 0.13)),
      wFrac: 0.6,
      winH: fh * 0.66,
      lit,
      lintel: trim,
      sill: shade(trim, 0.9),
      mullion: LOFT_IRON,
    });
  }
  // ground floor: converted cafe / studio shopfronts under a steel loading-dock canopy
  windowRows(f, u0, v0, u1, v1, 0, [y0 + 0.04], seed + 9, { bays: Math.max(2, Math.round((u1 - u0) / 0.16)), wFrac: 0.78, winH: fh * 0.7, lit, warm: true, noFloors: true, col: rgb('#2b2f36'), mullion: LOFT_IRON });
  awning(f, 0, u0 + 0.03, u1 - 0.03, v1, y0 + fh * 0.98, 0.05, wc(LOFT_IRON), 0.012);
  // painted ghost sign high on the street face (two pale bands, no text)
  const sy = y0 + H - 0.03 - fh * 0.9;
  const sw = (u1 - u0) * 0.62;
  f.face(s, 0, v1, 0, 1, -sw / 2, sw / 2, sy, sy + fh * 0.55, wc(mix(wall, GHOST_SIGN, 0.55)), 0, 0.0035);
  f.face(s, 0, v1, 0, 1, -sw / 2 + 0.02, sw / 2 - 0.02, sy + fh * 0.2, sy + fh * 0.34, wc(mix(wall, rgb('#3c5a72'), 0.5)), 0, 0.0055);

  const roofY = y0 + H;
  // sawtooth north-light roof over the back two thirds, roof deck with tank at the front
  const sv0 = v0 + 0.025, sv1 = v0 + (v1 - v0) * 0.62;
  const teeth = Math.max(2, Math.round((sv1 - sv0) / 0.13));
  const tw = (sv1 - sv0) / teeth;
  const toothH = 0.06;
  const roofCol = wc(rgb('#5b5f63'));
  for (let i = 0; i < teeth; i++) {
    const a = sv0 + i * tw, b = a + tw;
    // sloped roof plane rising toward +v, vertical glazed face at +v
    f.quad(s, [u0 + 0.025, roofY, a], [u1 - 0.025, roofY, a], [u1 - 0.025, roofY + toothH, b - 0.002], [u0 + 0.025, roofY + toothH, b - 0.002], roofCol);
    f.quad(f.b.g, [u1 - 0.025, roofY, b - 0.002], [u0 + 0.025, roofY, b - 0.002], [u0 + 0.025, roofY + toothH, b - 0.002], [u1 - 0.025, roofY + toothH, b - 0.002], boarded ? rgb('#232a33') : rgb('#9fbccb'));
    f.tri(s, [u1 - 0.025, roofY, a], [u1 - 0.025, roofY, b - 0.002], [u1 - 0.025, roofY + toothH, b - 0.002], shade(wall, 0.9));
    f.tri(s, [u0 + 0.025, roofY, b - 0.002], [u0 + 0.025, roofY, a], [u0 + 0.025, roofY + toothH, b - 0.002], shade(wall, 0.9));
  }
  if (!boarded) {
    // timber roof deck + planters + water tank
    const dv0 = sv1 + 0.02, dv1 = v1 - 0.03;
    if (dv1 - dv0 > 0.06) {
      f.rbox(s, u0 + 0.03, dv0, u1 - 0.03, dv1, roofY, 0.006, wc(P.woodLight));
      detail(f, () => {
        for (let i = 0; i < 3; i++) {
          const pu = u0 + 0.06 + i * ((u1 - u0 - 0.12) / 2);
          f.box(s, pu, roofY + 0.006, dv1 - 0.015, 0.05, 0.016, 0.018, wc(P.wood), { top: P.hedge });
        }
        // deck railing
        f.rbox(f.b.m, u0 + 0.03, dv1 - 0.003, u1 - 0.03, dv1, roofY + 0.03, 0.004, LOFT_IRON);
      });
      waterTank(f, u0 + 0.08, (dv0 + dv1) / 2, roofY + 0.006, 0.9);
    }
    // black steel fire escape zig-zagging down the +u side face (near-only)
    detail(f, () => {
      const fu = u1 + 0.018;
      const fv0 = (v0 + v1) / 2 - 0.08, fv1 = (v0 + v1) / 2 + 0.08;
      for (let k = 1; k < floors; k++) {
        const py = y0 + k * fh;
        f.rbox(f.b.m, u1, fv0, u1 + 0.036, fv1, py, 0.005, LOFT_IRON);
        f.rbox(f.b.m, u1 + 0.033, fv0, u1 + 0.036, fv1, py + 0.005, 0.03, LOFT_IRON);
        // diagonal stair flight
        const up = k % 2 === 0;
        const a = up ? fv0 : fv1, b = up ? fv1 : fv0;
        f.quad(f.b.m, [fu - 0.012, py + 0.005, a], [fu + 0.012, py + 0.005, a], [fu + 0.012, py + fh, b], [fu - 0.012, py + fh, b], LOFT_IRON);
      }
    });
    // brick boiler chimney on big footprints
    if (area >= 2 || r(423) < 0.4) {
      const cu = u0 + 0.06, cv = v0 + 0.06;
      f.cyl(s, cu, roofY, cv, 0.03, 0.2, shade(wall, 0.92), 8, 0.024, shade(wall, 0.6));
      detail(f, () => f.cyl(s, cu, roofY + 0.2, cv, 0.03, 0.012, shade(wall, 0.75), 8));
    }
    lampPost(f, u1 - 0.03, hv - 0.03, 0.008, 0.085, lit > 0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Corrugated-metal port shed                                                                  */
/* ------------------------------------------------------------------------------------------ */
const SHED_COLS: RGB[] = [rgb('#5f8f96'), rgb('#a4553a'), rgb('#8d969c'), rgb('#4f7396'), rgb('#cfc6b0'), rgb('#6f8a5c')];
const SHED_BRICK = rgb('#8a4634');
const BUMPER_Y = rgb('#e0b030');

/**
 * Port district logistics shed: corrugated-metal walls (vertical ribs, near-only) over a brick plinth,
 * a low-pitch double roof with translucent roof-light strips, roller doors with yellow bumpers, and a
 * container yard in front.
 */
export function buildCorrugatedShed(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 29 + lot.ty * 13;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, 0.008);
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06, v1 = hv - 0.2;
  const metal = wc(tintCol(lot, pick(SHED_COLS, r(430)), 431, 0.9));
  const roofCol = wc(shade(pick(SHED_COLS, r(432)), 0.8));
  const y0 = 0.008;
  const plinthH = 0.04;
  const H = FLOOR_H * 2.1;
  f.rbox(s, u0, v0, u1, v1, y0, plinthH, wc(SHED_BRICK), { top: shade(SHED_BRICK, 1.1) });
  f.rbox(s, u0 + 0.003, v0 + 0.003, u1 - 0.003, v1 - 0.003, y0 + plinthH, H - plinthH, metal);
  // corrugation ribs (near-only) on the long faces
  detail(f, () => {
    const ribCol = shade(metal, 0.86);
    for (const d of [0, 2, 1, 3]) {
      const [nu, nv] = SIDE_N[d];
      const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
      const cu = d === 1 ? u1 - 0.003 : d === 3 ? u0 + 0.003 : (u0 + u1) / 2;
      const cv = d === 0 ? v1 - 0.003 : d === 2 ? v0 + 0.003 : (v0 + v1) / 2;
      const n = Math.max(4, Math.round(width / 0.03));
      for (let i = 0; i < n; i += 1) {
        const c = -width / 2 + (i + 0.5) * (width / n);
        f.face(s, cu, cv, nu, nv, c - 0.005, c + 0.005, y0 + plinthH + 0.004, y0 + H - 0.006, ribCol, 0, 0.0025);
      }
    }
  });
  // low-pitch double roof (ridge along u) with translucent roof-light strips
  const ry = y0 + H;
  const rise = 0.05;
  const vm = (v0 + v1) / 2;
  f.quad(s, [u0 - 0.012, ry, v1 + 0.012], [u1 + 0.012, ry, v1 + 0.012], [u1 + 0.012, ry + rise, vm], [u0 - 0.012, ry + rise, vm], roofCol);
  f.quad(s, [u1 + 0.012, ry, v0 - 0.012], [u0 - 0.012, ry, v0 - 0.012], [u0 - 0.012, ry + rise, vm], [u1 + 0.012, ry + rise, vm], shade(roofCol, 0.9));
  f.tri(s, [u1 + 0.003, ry, v1 + 0.003], [u1 + 0.003, ry, v0 - 0.003], [u1 + 0.003, ry + rise, vm], metal);
  f.tri(s, [u0 - 0.003, ry, v0 - 0.003], [u0 - 0.003, ry, v1 + 0.003], [u0 - 0.003, ry + rise, vm], metal);
  const strips = Math.max(2, Math.round((u1 - u0) / 0.22));
  for (let i = 0; i < strips; i++) {
    const cu = u0 + ((i + 0.5) / strips) * (u1 - u0);
    const t0 = 0.3, t1 = 0.7; // fraction from eave to ridge
    const yA = ry + rise * t0 + 0.003, yB = ry + rise * t1 + 0.003;
    const vA = v1 + 0.012 + (vm - v1 - 0.012) * t0, vB = v1 + 0.012 + (vm - v1 - 0.012) * t1;
    f.quad(f.b.g, [cu - 0.03, yA, vA], [cu + 0.03, yA, vA], [cu + 0.03, yB, vB], [cu - 0.03, yB, vB], boarded ? rgb('#3a4048') : rgb('#cfe0e6'));
  }
  // roller doors with yellow bumpers on the street face
  const doors = Math.max(1, Math.round((u1 - u0) / 0.3));
  for (let i = 0; i < doors; i++) {
    const cu = u0 + ((i + 0.5) / doors) * (u1 - u0);
    f.face(s, cu, v1, 0, 1, -0.06, 0.06, y0, y0 + 0.13, wc(shade(P.steel, 1.1)), 0, 0.004);
    detail(f, () => {
      f.box(m, cu - 0.066, y0, v1 + 0.008, 0.01, 0.05, 0.01, BUMPER_Y);
      f.box(m, cu + 0.066, y0, v1 + 0.008, 0.01, 0.05, 0.01, BUMPER_Y);
    });
  }
  // office pod + sign at one corner
  f.rbox(s, u1 - 0.12, v1, u1 - 0.01, v1 + 0.06, y0, FLOOR_H * 1.1, wc(P.modern[1]), { top: P.flatRoof[1] });
  windowRows(f, u1 - 0.12, v1, u1 - 0.01, v1 + 0.06, 0, [y0 + 0.03], seed, { bays: 2, wFrac: 0.7, winH: 0.05, lit, office: true, noFloors: true });
  // container yard in front
  if (!boarded) {
    const n = 1 + Math.floor(r(433) * 3);
    for (let i = 0; i < n; i++) {
      const cu = -hu + 0.16 + i * 0.22;
      if (cu > hu - 0.16) break;
      container(f, cu, y0, hv - 0.09, true, wc(pick(P.containers, r(434 + i))));
      if (r(440 + i) < 0.45) container(f, cu, y0 + 0.07, hv - 0.09, true, wc(pick(P.containers, r(450 + i))));
    }
    if (lit > 0) {
      // yard mast light (stays on: e >= 0.9)
      detail(f, () => f.cyl(m, -hu + 0.05, y0, hv - 0.05, 0.006, 0.2, P.steel, 5));
      f.box(f.b.e, -hu + 0.05, y0 + 0.2, hv - 0.05, 0.03, 0.012, 0.03, rgb('#fff1c9'), { e: 1 });
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Harbour gantry crane (ship-to-shore)                                                        */
/* ------------------------------------------------------------------------------------------ */
const CRANE_COLS: [RGB, RGB][] = [
  [rgb('#2f6fae'), rgb('#e0a030')],
  [rgb('#d86a2a'), rgb('#2f3a44')],
  [rgb('#3c8d5a'), rgb('#e8e2d6')],
];

/**
 * Ship-to-shore gantry crane straddling the quay, boom reaching `reach` over water on local side `d`
 * (0=+v front, 1=+u, 2=-v, 3=-u). Tall enough to read as ref1's port gantries.
 */
export function harbourCrane(lot: Lot, d: number, y: number, reach = 0.75): void {
  const f = lot.f;
  const m = f.b.m;
  const [body, accent] = CRANE_COLS[Math.floor(lot.r(460) * CRANE_COLS.length) % CRANE_COLS.length];
  const [nu, nv] = SIDE_N[d];
  // local axes: n = toward water, t = along quay
  const tu = nv, tv = -nu;
  const P2 = (n: number, t: number): [number, number] => [n * nu + t * tu, n * nv + t * tv];
  const half = d === 0 || d === 2 ? lot.hv : lot.hu;
  const legH = 0.62;
  const legN = [half - 0.36, half - 0.06];
  const legT = [-0.16, 0.16];
  for (const n of legN) {
    for (const t of legT) {
      const [u, v] = P2(n, t);
      f.box(m, u, y, v, 0.026, legH, 0.026, body);
    }
    // portal beam along t
    const [u, v] = P2(n, 0);
    f.box(m, u, y + legH * 0.55, v, nu !== 0 ? 0.022 : 0.34, 0.022, nu !== 0 ? 0.34 : 0.022, body);
  }
  // sill beams along n at rail level
  for (const t of legT) {
    const [u, v] = P2((legN[0] + legN[1]) / 2, t);
    f.box(m, u, y + 0.03, v, nu !== 0 ? 0.32 : 0.02, 0.02, nu !== 0 ? 0.02 : 0.32, accent);
  }
  // main boom: from the landside backreach out over water
  const n0 = legN[0] - 0.22, n1 = half + reach;
  const by = y + legH;
  const [bu, bv] = P2((n0 + n1) / 2, 0);
  const bl = n1 - n0;
  f.box(m, bu, by, bv, nu !== 0 ? bl : 0.05, 0.04, nu !== 0 ? 0.05 : bl, body, { top: shade(body, 1.1) });
  // machinery house + A-frame apex with tie-backs
  const [hu2, hv2] = P2(legN[0] - 0.05, 0);
  f.box(f.b.s, hu2, by + 0.04, hv2, nu !== 0 ? 0.12 : 0.09, 0.06, nu !== 0 ? 0.09 : 0.12, accent, { top: shade(accent, 1.08) });
  const apexN = (legN[0] + legN[1]) / 2;
  const [au, av] = P2(apexN, 0);
  f.box(m, au, by + 0.04, av, 0.024, 0.2, 0.024, body);
  detail(f, () => {
    // forestay / backstay ties to the boom ends
    const tie = (nEnd: number): void => {
      const [eu, ev] = P2(nEnd, 0);
      f.quad(m, [au - 0.004 * tu, by + 0.24, av - 0.004 * tv], [au + 0.004 * tu, by + 0.24, av + 0.004 * tv], [eu + 0.004 * tu, by + 0.04, ev + 0.004 * tv], [eu - 0.004 * tu, by + 0.04, ev - 0.004 * tv], body);
    };
    tie(n1 - 0.05);
    tie(n0 + 0.03);
    // trolley + spreader hanging over water
    const [ku, kv] = P2(half + reach * 0.55, 0);
    f.box(f.b.s, ku, by - 0.03, kv, 0.05, 0.03, 0.05, accent);
    f.box(m, ku, by - 0.2, kv, 0.004, 0.17, 0.004, P.steelDark);
    f.box(m, ku, by - 0.22, kv, nu !== 0 ? 0.04 : 0.16, 0.014, nu !== 0 ? 0.16 : 0.04, accent);
  });
  if (lot.lit > 0) f.box(f.b.e, au, by + 0.24, av, 0.018, 0.018, 0.018, rgb('#ff5a3c'), { e: 1 });
}

/* ------------------------------------------------------------------------------------------ */
/* Marina pontoons                                                                             */
/* ------------------------------------------------------------------------------------------ */
const PONTOON = rgb('#b9a88a');
const PONTOON_FLOAT = rgb('#4a5058');
const HULLS: RGB[] = [rgb('#f4f2ec'), rgb('#eef0f2'), rgb('#1f3550'), rgb('#f4f2ec'), rgb('#a83a32'), rgb('#e8e2d0')];
const STRIPES: RGB[] = [rgb('#1f3550'), rgb('#2f6fae'), rgb('#b8382f'), rgb('#2f7d7d')];

/** Small berthed boat pointing along local n (toward open water). Sailboats get a mast and furled sail. */
function berthedBoat(f: Frame, u: number, v: number, alongU: boolean, y: number, seed: number): void {
  const s = f.b.s;
  const hull = HULLS[seed % HULLS.length];
  const stripe = STRIPES[(seed >> 2) % STRIPES.length];
  const L = 0.13 + (seed % 3) * 0.02, W = 0.045;
  const su = alongU ? L : W, sv = alongU ? W : L;
  f.box(s, u, y - 0.012, v, su, 0.026, sv, shade(hull, 0.92), { top: hull });
  // tapered bow
  const bu = alongU ? u + L / 2 + 0.012 : u, bv = alongU ? v : v + L / 2 + 0.012;
  f.box(s, bu, y - 0.008, bv, alongU ? 0.024 : W * 0.55, 0.02, alongU ? W * 0.55 : 0.024, shade(hull, 0.92), { top: hull });
  detail(f, () => {
    f.box(s, u, y + 0.006, v, alongU ? su * 0.98 : su + 0.002, 0.004, alongU ? sv + 0.002 : sv * 0.98, stripe);
    const sail = seed % 2 === 0;
    if (sail) {
      f.box(f.b.m, u + (alongU ? 0.01 : 0), y + 0.014, v + (alongU ? 0 : 0.01), 0.004, 0.17, 0.004, P.steel);
      // furled mainsail on the boom
      f.box(s, u - (alongU ? 0.02 : 0), y + 0.04, v - (alongU ? 0 : 0.02), alongU ? 0.07 : 0.012, 0.012, alongU ? 0.012 : 0.07, rgb('#e8e6e0'));
    } else {
      // motor launch: cabin + windscreen
      f.box(s, u - (alongU ? 0.015 : 0), y + 0.014, v - (alongU ? 0 : 0.015), alongU ? 0.05 : 0.034, 0.024, alongU ? 0.034 : 0.05, P.white, { top: stripe });
      f.box(f.b.g, u + (alongU ? 0.012 : 0), y + 0.02, v + (alongU ? 0 : 0.012), alongU ? 0.004 : 0.03, 0.014, alongU ? 0.03 : 0.004, P.winDay);
    }
  });
}

/**
 * Leisure marina off local side `d` of a quay lot: an access gangway, a floating walkway parallel to the
 * quay and finger pontoons with berthed sail / motor boats, reaching `reach` tiles over the water.
 */
export function marinaPontoons(lot: Lot, d: number, reach = 0.62): void {
  const f = lot.f;
  const s = f.b.s;
  const [nu, nv] = SIDE_N[d];
  const tu = nv, tv = -nu;
  const half = d === 0 || d === 2 ? lot.hv : lot.hu;
  const along = d === 0 || d === 2 ? lot.hu : lot.hv;
  const py = WATER_Y - f.y0 + 0.018; // pontoon deck just above the water
  // rect helper in (n, t) space -> local rbox
  const rect = (n0: number, n1: number, t0: number, t1: number, y: number, h: number, col: RGB, top?: RGB): void => {
    const a = [n0 * nu + t0 * tu, n0 * nv + t0 * tv], b = [n1 * nu + t1 * tu, n1 * nv + t1 * tv];
    f.rbox(s, Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), y, h, col, top ? { top } : {});
  };
  const walkN0 = half + 0.3, walkN1 = walkN0 + 0.05;
  const tMax = along - 0.06;
  // access gangway from the quay edge down to the walkway
  rect(half + 0.02, walkN0, -0.022, 0.022, py, 0.008, shade(PONTOON, 0.9), PONTOON);
  // main floating walkway (dark float + timber deck)
  rect(walkN0, walkN1, -tMax, tMax, py - 0.012, 0.012, PONTOON_FLOAT);
  rect(walkN0, walkN1, -tMax, tMax, py, 0.006, shade(PONTOON, 0.92), PONTOON);
  const fingers = Math.max(2, Math.round((2 * tMax) / 0.3));
  const fEnd = half + reach;
  for (let i = 0; i <= fingers; i++) {
    const t = -tMax + (i / fingers) * 2 * tMax;
    const tc = Math.max(-tMax + 0.012, Math.min(tMax - 0.012, t));
    rect(walkN1, fEnd, tc - 0.012, tc + 0.012, py, 0.006, shade(PONTOON, 0.92), PONTOON);
    detail(f, () => {
      // pile at the finger tip
      const pu = fEnd * nu + tc * tu, pv = fEnd * nv + tc * tv;
      f.cyl(f.b.m, pu, py - 0.05, pv, 0.007, 0.09, P.steelDark, 5);
    });
  }
  // boats between fingers (deterministic gaps leave a few empty berths)
  for (let i = 0; i < fingers; i++) {
    const tMid = -tMax + ((i + 0.5) / fingers) * 2 * tMax;
    if (hash01(lot.tx * 3 + i, lot.ty * 5 + d, 470) < 0.22) continue;
    const nMid = (walkN1 + fEnd) / 2 + 0.01;
    const bu = nMid * nu + tMid * tu, bv = nMid * nv + tMid * tv;
    berthedBoat(f, bu, bv, nu !== 0, WATER_Y - f.y0 + 0.012, Math.floor(hash01(lot.tx + i, lot.ty + d, 471) * 1000));
  }
}
