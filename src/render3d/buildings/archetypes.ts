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
  farOnly,
  stripedAwning,
  hash01,
  jitteredCore,
  lampPost,
  mix,
  neighborLocalSides,
  streetSides,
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
  windowsAround,
  AWNINGS_X,
  PASTEL_ROW,
  arcadeFront,
  balconyRow,
  bayStack,
  chimneyStack,
  cornerSide,
  cornerTurret,
  mansard,
  pitchedRoof,
  roofDeck,
  roofGarden,
  windowedBlock,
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
const LOFT_FRAMES: RGB[] = [LOFT_IRON, rgb('#2f5d45'), rgb('#6e2b2b'), LOFT_IRON];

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
  // AD5 colourways: steel window frames painted black, bottle green or oxblood
  const frame = pick(LOFT_FRAMES, r(425));
  const penthouse = !boarded && r(424) < 0.4;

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
      mullion: frame,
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
    if (dv1 - dv0 > 0.06 && penthouse) {
      // glass-and-steel penthouse extension set back from the parapet, timber terrace in front
      const pv1 = dv1 - 0.045;
      const ph = FLOOR_H * 0.95;
      f.rbox(s, u0 + 0.05, dv0, u1 - 0.05, pv1, roofY, ph, LOFT_IRON, { top: P.flatRoof[1] });
      for (const d of [0, 1, 3]) {
        const width = d === 0 ? u1 - u0 - 0.1 : pv1 - dv0;
        windowRows(f, u0 + 0.05, dv0, u1 - 0.05, pv1, d, [roofY + 0.012], seed + 40 + d, { bays: Math.max(2, Math.round(width / 0.07)), wFrac: 0.9, winH: ph - 0.024, lit, glass: true, noFloors: true });
      }
      f.rbox(s, u0 + 0.03, pv1 + 0.003, u1 - 0.03, dv1, roofY, 0.006, wc(P.woodLight));
      detail(f, () => f.rbox(f.b.m, u0 + 0.03, dv1 - 0.003, u1 - 0.03, dv1, roofY + 0.006, 0.026, LOFT_IRON));
    } else if (dv1 - dv0 > 0.06) {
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
    if (penthouse) {
      // steel balconies cut into the street face on alternate bays (near-only)
      const nb = Math.max(2, Math.round((u1 - u0) / 0.13));
      const bw = (u1 - u0) / nb;
      for (let k = 2; k < floors; k++) {
        for (let i = (k % 2); i < nb; i += 2) {
          balconyRow(f, u0 + i * bw + 0.012, u0 + (i + 1) * bw - 0.012, v1, y0 + k * fh, 0.03, LOFT_IRON, frame, true);
        }
      }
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
  const ry = y0 + H;
  if (r(436) < 0.45) {
    // AD5 variant: brick gable-end walls + corrugated barrel roof with a ridge ventilator
    const brick = wc(tintCol(lot, SHED_BRICK, 437, 0.9));
    // end walls rise 4 mm into the vault so their tops never share the metal box's roof plane
    for (const eu of [u0, u1]) f.rbox(s, eu - 0.005, v0 - 0.005, eu + 0.005, v1 + 0.005, y0 + plinthH, H - plinthH + 0.004, brick, { top: shade(brick, 1.08) });
    f.barrelU(s, u0 - 0.005, u1 + 0.005, v0 - 0.012, v1 + 0.012, ry, 0.11, roofCol, 8, 0, brick);
    detail(f, () => {
      f.rbox(m, u0 + 0.06, -0.025 + (v0 + v1) / 2, u1 - 0.06, 0.025 + (v0 + v1) / 2, ry + 0.11 - 0.006, 0.03, shade(roofCol, 0.85), { top: shade(roofCol, 1.1) });
    });
  } else {
  // low-pitch double roof (ridge along u) with translucent roof-light strips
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

/* ------------------------------------------------------------------------------------------ */
/* Empty zoned lot (replaces the 2D "cracked ground" zone pad in 3D; AD5 / review bug 7)       */
/* ------------------------------------------------------------------------------------------ */
const LOT_GRAVEL = rgb('#a59a86');
const LOT_TRACK = rgb('#8f8572');
const LOT_MOWN: [RGB, RGB] = [rgb('#6f9a44'), rgb('#7ea84e')];
const LOT_WEEDS: RGB[] = [rgb('#6b8f3a'), rgb('#7d9a45'), rgb('#5f8a3a')];
const ZONE_SIGN: Record<string, RGB> = { residential: rgb('#4f8a55'), commercial: rgb('#3f6f9a'), industrial: rgb('#c0862e') };
const SIGN_BOARD = rgb('#f2efe6');
const PICKET = rgb('#ece6d6');
const MESH = rgb('#8d949a');

/**
 * Tidy empty zoned lot: mown-grass or gravel pad (gravel with tyre tracks + weed tufts), a low fence on
 * the sides that do not continue into another empty lot of the same zone, a "plot for sale" board in the
 * zone colour facing the street (one per run of lots) and, on industrial lots, a pallet stack.
 * Adjacent empty lots merge into one parcel. Nothing is emissive (dark-lot rule); props are near-only.
 */
export function buildEmptyLot(lot: Lot): void {
  const { f, r } = lot;
  const s = f.b.s;
  const zone = lot.t.zone;
  const same = neighborLocalSides(lot.tiles, lot.tx, lot.ty, 1, 1, f.rot, (t) => t.structure === 'none' && t.zone === zone);
  const street = streetSides(lot);
  const roll = r(1801);
  const gravel = zone === 'industrial' ? roll < 0.8 : zone === 'commercial' ? roll < 0.55 : roll < 0.25;
  // pad extents: run to the tile edge where the parcel continues, inset elsewhere
  const e = 0.5, ins = 0.03;
  const u0 = same[3] ? -e : -e + ins, u1 = same[1] ? e : e - ins;
  const v0 = same[2] ? -e : -e + ins, v1 = same[0] ? e : e - ins;
  if (gravel) {
    f.rbox(s, u0, v0, u1, v1, 0, 0.006, shade(LOT_GRAVEL, 0.85), { top: shade(LOT_GRAVEL, 0.96 + r(1802) * 0.08) });
    // tyre tracks: two darker strips running in from the street
    const tu = (r(1803) - 0.5) * 0.3;
    for (const du of [-0.05, 0.05]) f.flat(s, tu + du - 0.016, v0 + 0.08, tu + du + 0.016, v1 - 0.01, 0.008, LOT_TRACK);
    detail(f, () => {
      for (let i = 0; i < 5; i++) {
        const wu = u0 + 0.05 + r(1810 + i) * (u1 - u0 - 0.1), wv = v0 + 0.05 + r(1820 + i) * (v1 - v0 - 0.1);
        if (Math.abs(wu - tu) < 0.08) continue;
        f.dome(s, wu, 0.006, wv, 0.014 + r(1830 + i) * 0.012, pick(LOT_WEEDS, r(1840 + i)), 5, 2, 0.8);
      }
    });
  } else {
    f.rbox(s, u0, v0, u1, v1, 0, 0.006, shade(LOT_MOWN[0], 0.85), { top: LOT_MOWN[0] });
    // mown stripes (lighter bands) across u
    const n = 4;
    const w = (v1 - v0) / (n * 2);
    for (let i = 0; i < n; i++) {
      const a = v0 + (i * 2 + 1) * w;
      f.flat(s, u0 + 0.004, a, u1 - 0.004, a + w, 0.008, LOT_MOWN[1]);
    }
    detail(f, () => {
      // a couple of wildflower clumps along the edge
      for (let i = 0; i < 2; i++) {
        const wu = u0 + 0.06 + r(1850 + i) * (u1 - u0 - 0.12);
        f.dome(s, wu, 0.006, v0 + 0.04, 0.018, pick([rgb('#e8c23a'), rgb('#e8e2d6'), rgb('#d65a7a')], r(1855 + i)), 5, 2, 0.7);
      }
    });
  }
  // fence on the parcel boundary (near-only: sub-pixel when zoomed out)
  const picket = zone === 'residential';
  const fh = picket ? 0.03 : 0.045;
  const fc = picket ? PICKET : MESH;
  detail(f, () => {
    const rail = (a0: number, b0: number, a1: number, b1: number): void => {
      if (picket) {
        f.rbox(s, a0, b0, a1, b1, 0.006, 0.006, fc);
        f.rbox(s, a0, b0, a1, b1, 0.024, 0.006, fc);
      } else {
        f.rbox(f.b.m, a0, b0, a1, b1, 0.006, fh, mix(MESH, LOT_GRAVEL, 0.35));
      }
    };
    const post = (pu: number, pv: number): void => f.box(f.b.m, pu, 0.006, pv, 0.01, fh + 0.006, 0.01, picket ? shade(PICKET, 0.92) : P.steelDark);
    const th = 0.005;
    const gap = 0.16;
    // front (+v): gate gap in the middle when it faces a street
    if (!same[0]) {
      if (street[0]) {
        rail(u0, v1 - th, -gap / 2, v1);
        rail(gap / 2, v1 - th, u1, v1);
        post(-gap / 2, v1 - th / 2);
        post(gap / 2, v1 - th / 2);
      } else rail(u0, v1 - th, u1, v1);
    }
    if (!same[2]) rail(u0, v0, u1, v0 + th);
    if (!same[3]) rail(u0, v0 + th, u0 + th, v1 - th);
    if (!same[1]) rail(u1 - th, v0 + th, u1, v1 - th);
    for (const [cu, cv, need] of [[u0, v0, !same[2] || !same[3]], [u1, v0, !same[2] || !same[1]], [u0, v1, !same[0] || !same[3]], [u1, v1, !same[0] || !same[1]]] as [number, number, boolean][]) {
      if (need) post(cu + (cu < 0 ? 0.0035 : -0.0035), cv + (cv < 0 ? 0.0035 : -0.0035)); // 1.5 mm proud of the rails (no coplanar faces)
    }
    // "plot for sale" board facing the street: one per run of lots (leftmost along the street)
    if (street[0] && !same[3] && r(1860) < 0.85) {
      const su = u0 + 0.12, sv = v1 - 0.05;
      const sc = ZONE_SIGN[zone] ?? ZONE_SIGN.residential;
      for (const pu of [su - 0.04, su + 0.04]) f.box(s, pu, 0.006, sv, 0.007, 0.07, 0.007, rgb('#6b5a48'));
      f.rbox(s, su - 0.052, sv + 0.0035, su + 0.052, sv + 0.0095, 0.05, 0.052, sc, { top: shade(sc, 1.1) });
      f.face(s, su, sv + 0.0095, 0, 1, -0.044, 0.044, 0.078, 0.094, SIGN_BOARD, 0, 0.0015);
      f.face(s, su, sv + 0.0095, 0, 1, -0.03, 0.012, 0.06, 0.068, SIGN_BOARD, 0, 0.0015);
    }
    if (zone === 'industrial' && r(1870) < 0.6) {
      // pallet stack + a drum
      const pu = u1 - 0.12, pv = v0 + 0.12;
      for (let k = 0; k < 3; k++) f.box(s, pu, 0.006 + k * 0.014, pv, 0.08, 0.012, 0.08, shade(P.woodLight, 0.95 - k * 0.04), { top: P.woodLight });
      f.cyl(f.b.m, pu - 0.08, 0.006, pv + 0.02, 0.018, 0.045, rgb('#2f5f9c'), 6);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* AD5: Parisian mansard block (mid-rise apartments)                                           */
/* ------------------------------------------------------------------------------------------ */
const ZINC: RGB[] = [rgb('#6f7b86'), rgb('#5f6b78'), rgb('#7d868c')];

/**
 * Haussmann-style limestone mid-rise: shopfront units on the ground floor, continuous wrought-iron
 * balconies on the 2nd and top floors, a zinc / slate mansard with dormers, paired chimney stacks and,
 * on a street corner, a domed corner turret.
 */
export function buildParisianBlock(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const floors = Math.max(4, Math.min(7, 2 + lot.level + lot.density + (lot.w * lot.h >= 2 ? 1 : 0)));
  const wall = wc(tintCol(lot, pick([...P.limestone, P.stucco[3], P.stucco[0]], r(1901)), 1902, 0.7));
  const trim = wc(shade(wall, 1.05));
  const zinc = wc(pick(ZINC, r(1903)));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.02;
  const corner = boarded ? -1 : cornerSide(lot);
  const seed = lot.tx * 113 + lot.ty * 5;
  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, floors, {
    wall, trim, roof: wc(P.flatRoof[1]), bayW: 0.1, wFrac: 0.5, winH: FLOOR_H * 0.66, lit, boarded,
    shop: true, shopUnits: true, awning: wc(pick(AWNINGS_X, r(1904))), awningSides: corner >= 0 ? [corner] : [],
    cornice: true, parapet: false, clutter: false,
  }, seed);
  const gH = FLOOR_H * 1.5;
  const fy = (k: number): number => 0.008 + gH + (k - 1) * FLOOR_H; // bottom of floor k (k >= 1)
  if (!boarded) {
    balconyRow(f, u0 + 0.008, u1 - 0.008, v1, fy(1), 0.024, trim, P.steelDark, true);
    if (floors >= 4) balconyRow(f, u0 + 0.008, u1 - 0.008, v1, fy(floors - 1), 0.024, trim, P.steelDark, true);
  }
  mansard(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, topY, 0.09, zinc, lit, seed);
  // paired party-wall chimney stacks on the mansard top
  for (const cu of [u0 + 0.06, u1 - 0.06]) chimneyStack(f, cu, (v0 + v1) / 2, topY + 0.09, 0.05, wc(P.bricks[3]), 0.05);
  if (corner >= 0) {
    const tu = corner === 1 ? u1 - 0.02 : u0 + 0.02;
    const ty0 = 0.008 + gH;
    cornerTurret(f, tu, v1 - 0.02, ty0, topY + 0.03 - ty0, 0.075, wall, trim, zinc, lit, seed, false);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* AD5: mixed-use corner building (shops below, flats above)                                   */
/* ------------------------------------------------------------------------------------------ */
/**
 * 3–5 storey shop-house. Street level: independent shopfront units (or an arcade in the old town).
 * Above: brick / painted render flats with a bay window. Roof: mansard, hip or flat with a roof deck
 * (old town: terracotta hip). A street corner gets a turret with a conical cap.
 */
export function buildMixedUse(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const oldTown = lot.district === 'oldtown';
  const floors = Math.max(3, Math.min(5, 2 + lot.level + (lot.density >= 2 ? 1 : 0)));
  const mat = r(1911);
  const wall = wc(tintCol(lot, oldTown ? pick(P.oldTown, mat) : mat < 0.45 ? pick(P.bricks, r(1912)) : mat < 0.75 ? pick(PASTEL_ROW, r(1912)) : pick(P.stucco, r(1912)), 1913));
  const trim = wc(oldTown ? P.limestone[2] : mat < 0.45 ? pick(P.limestone, r(1914)) : P.white);
  const corner = boarded ? -1 : cornerSide(lot);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - (oldTown ? 0.08 : 0.03);
  const seed = lot.tx * 127 + lot.ty * 3;
  const rk = r(1915);
  const roofKind = oldTown ? 'hip' : rk < 0.35 ? 'mansard' : rk < 0.65 ? 'hip' : 'deck';
  const roofTile = wc(oldTown ? pick(P.oldTownRoof, r(1916)) : pick(P.roofTiles, r(1916)));
  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, floors, {
    wall, trim, roof: wc(P.flatRoof[0]), bayW: 0.12, lit, boarded,
    shop: true, shopUnits: !oldTown, awning: oldTown ? null : wc(pick(AWNINGS_X, r(1917))), awningSides: !oldTown && corner >= 0 ? [corner] : [],
    cornice: !oldTown, parapet: roofKind === 'deck', clutter: false,
  }, seed);
  const gH = FLOOR_H * 1.5;
  if (oldTown) {
    // portici: arcade carried on piers in front of the shops, walkway slab above
    arcadeFront(f, u0, u1, v1, 0.008, gH - 0.03, 0.07, Math.max(3, Math.round((u1 - u0) / 0.2)), shade(wall, 0.97), wc(P.limestone[1]));
  }
  // bay window over the shops, away from the corner turret
  const tw = 0.08;
  if (!boarded && floors >= 3 && u1 - u0 > 0.5) {
    const bc = corner === 1 ? u0 + (u1 - u0) * 0.33 : corner === 3 ? u1 - (u1 - u0) * 0.33 : 0;
    bayStack(f, bc, v1, 0.008 + gH + 0.01, floors - 1, (topY - 0.03 - (0.008 + gH + 0.01)) / (floors - 1), 0.15, 0.03, shade(wall, 0.97), trim, oldTown ? roofTile : wc(P.slate), lit, seed);
  }
  if (roofKind === 'mansard') {
    mansard(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, topY, 0.075, wc(P.slate), lit, seed);
  } else if (roofKind === 'hip') {
    pitchedRoof(f, u0, v0, u1, v1, topY, oldTown ? 0.1 : 0.12, roofTile, {
      kind: 'hip', overhang: oldTown ? 0.03 : 0.02, trim, dormers: oldTown ? 0 : 2, lit, seed, chimney: { u: u0 + 0.08, v: v0 + 0.08, col: wc(P.bricks[0]) },
    });
  } else if (!boarded) {
    roofDeck(f, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, topY, seed);
  }
  if (corner >= 0 && !oldTown) {
    const cu = corner === 1 ? u1 - 0.01 : u0 + 0.01;
    const y0t = 0.008 + gH;
    cornerTurret(f, cu, v1 - 0.01, y0t, topY + (roofKind === 'hip' ? 0.05 : 0.02) - y0t, tw, wall, trim, wc(r(1918) < 0.5 ? P.copper : P.slate), lit, seed, true);
  }
  if (!boarded) lampPost(f, corner === 1 ? -hu + 0.08 : hu - 0.08, hv - 0.03, 0.008, 0.085, lit > 0);
  void s;
}

/* ------------------------------------------------------------------------------------------ */
/* AD5: mid-rise ribbon-window office (outside the financial core)                             */
/* ------------------------------------------------------------------------------------------ */
const SPANDRELS: RGB[] = [rgb('#e6ddca'), rgb('#b7653f'), rgb('#a59a8a'), rgb('#ece8df'), rgb('#c9a27a')];
const RIBBON_GLASS = rgb('#55788c');

/**
 * 5–9 storey office: pilotis ground floor with a recessed glazed lobby, horizontal ribbon windows between
 * concrete / terracotta spandrel bands with brise-soleil fins, a set-back plant room and a part green roof.
 */
export function buildMidRiseOffice(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const area = lot.w * lot.h;
  const floors = Math.max(5, Math.min(9, 3 + lot.level + lot.density + (area >= 2 ? 1 : 0)));
  const spand = wc(tintCol(lot, pick(SPANDRELS, r(1921)), 1922, 0.8));
  const glass = boarded ? rgb('#232a33') : tintCol(lot, RIBBON_GLASS, 1923, 0.8);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.03;
  const seed = lot.tx * 131 + lot.ty * 7;
  // ground: recessed glazed lobby under the oversailing block, carried on pilotis
  const gH = FLOOR_H * 1.35;
  const ins = 0.04;
  f.rbox(s, u0 + ins, v0 + ins, u1 - ins, v1 - ins, 0.008, gH, wc(P.steelDark));
  for (const d of [0, 1, 3]) {
    const width = d === 0 ? u1 - u0 - 2 * ins : v1 - v0 - 2 * ins;
    windowRows(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins, d, [0.02], seed + d, { bays: Math.max(2, Math.round(width / 0.1)), wFrac: 0.9, winH: gH - 0.03, lit, warm: true, noFloors: true, col: glass });
  }
  const nP = Math.max(2, Math.round((u1 - u0) / 0.2));
  for (let i = 0; i <= nP; i++) {
    const pu = u0 + 0.012 + (i / nP) * (u1 - u0 - 0.024);
    f.box(s, pu, 0.008, v1 - 0.012, 0.022, gH, 0.022, spand);
  }
  // upper block: spandrel body + ribbon windows per floor
  const y1 = 0.008 + gH;
  const H = (floors - 1) * FLOOR_H + 0.02;
  f.rbox(s, u0, v0, u1, v1, y1, H, spand, { top: shade(P.flatRoof[0], 0.95) });
  const ys = rowYs(y1, floors - 1, FLOOR_H, 0.03);
  for (const d of [0, 1, 2, 3]) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, ys, seed + 11 + d, { bays: Math.max(3, Math.round(width / 0.055)), wFrac: 0.95, winH: FLOOR_H * 0.5, lit, office: true, col: glass });
  }
  // brise-soleil fins above each ribbon on the street faces (near-only)
  if (!boarded) {
    detail(f, () => {
      for (const y of ys) {
        const fy = y + FLOOR_H * 0.5 + 0.006;
        f.rbox(s, u0 - 0.002, v1, u1 + 0.002, v1 + 0.016, fy, 0.005, shade(spand, 1.06));
        f.rbox(s, u1, v0 + 0.002, u1 + 0.016, v1 - 0.002, fy, 0.005, shade(spand, 1.06));
      }
    });
  }
  const topY = y1 + H;
  parapet(f, u0, v0, u1, v1, topY, 0.018, 0.012, shade(spand, 1.04));
  // set-back plant room with louvres + green roof on the rest
  const pu0 = u0 + (u1 - u0) * 0.3, pu1 = u1 - 0.06, pv0 = v0 + 0.06, pv1 = v0 + (v1 - v0) * 0.55;
  f.rbox(s, pu0, pv0, pu1, pv1, topY, 0.065, wc(P.concrete[1]), { top: P.flatRoof[2] });
  detail(f, () => f.face(f.b.m, (pu0 + pu1) / 2, pv1, 0, 1, -(pu1 - pu0) / 2 + 0.01, (pu1 - pu0) / 2 - 0.01, topY + 0.012, topY + 0.05, P.steelDark, 0, 0.002));
  if (!boarded && r(1924) < 0.6) roofGarden(f, u0 + 0.03, pv1 + 0.02, u1 - 0.03, v1 - 0.03, topY, seed);
  if (!boarded) lampPost(f, hu - 0.08, hv - 0.03, 0.008, 0.085, lit > 0);
}

/* ------------------------------------------------------------------------------------------ */
/* AD5: glass podium + stepped tower (financial core)                                          */
/* ------------------------------------------------------------------------------------------ */
/**
 * Limestone 3-storey podium with an arcade, then a curtain-wall tower in up to three stepped setbacks
 * (wedding-cake) with planted terraces on each step. Used as a 4th financial-core glass office massing.
 */
export function buildPodiumTower(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged, level, density } = lot;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const area = lot.w * lot.h;
  const core = jitteredCore(lot, 412);
  const floors = Math.max(9, Math.min(22, Math.round(8 + 12 * core), 7 + level * 3 + density * 2 + (area >= 4 ? 4 : 0)));
  const u0 = -hu + MARGIN + 0.02, u1 = hu - MARGIN - 0.02, v0 = -hv + MARGIN + 0.02, v1 = hv - MARGIN - 0.05;
  const seed = lot.tx * 61 + lot.ty * 13;
  const stone = wc(tintCol(lot, pick(P.limestone, r(1931)), 1932, 0.6));
  const pTop = windowedBlock(f, u0, v0, u1, v1, 0.008, 3, {
    wall: stone, trim: shade(stone, 1.05), roof: wc(P.flatRoof[1]), bayW: 0.12, lit, boarded, piers: true, office: true,
    shop: true, awning: null, cornice: true, parapet: true, clutter: false,
  }, seed);
  arcadeFront(f, u0, u1, v1, 0.008, FLOOR_H * 1.5 - 0.03, 0.05, Math.max(3, Math.round((u1 - u0) / 0.16)), shade(stone, 1.02), wc(P.limestone[1]));
  const tint = tintCol(lot, pick(CW_GLASS, r(1933)), 1934, 0.9);
  const tFl = floors - 3;
  const tiers = tFl >= 12 ? [0.55, 0.28, 0.17] : [0.65, 0.35];
  const insets = [0.08, 0.15, 0.21];
  let y = pTop;
  let prev: [number, number, number, number] = [u0, v0, u1, v1];
  let rem = tFl;
  for (let t = 0; t < tiers.length; t++) {
    const last = t === tiers.length - 1;
    const fl = last ? Math.max(2, rem) : Math.max(2, Math.round(tFl * tiers[t]));
    rem -= fl;
    const k = Math.min(insets[t], (u1 - u0) * 0.3, (v1 - v0) * 0.3);
    const a0 = u0 + k, a1 = u1 - k, b0 = v0 + k * 0.8, b1 = v1 - k * 1.2;
    if (a1 - a0 < 0.12 || b1 - b0 < 0.12) break;
    // planted setback terrace on the step below (edge strip between previous and this tier)
    if (t > 0 && !boarded) roofGarden(f, prev[0] + 0.02, b1 + 0.01, prev[2] - 0.02, prev[3] - 0.02, y, seed + t);
    const top = curtainVolume(lot, a0, b0, a1, b1, y, fl, t === 0 ? tint : mix(tint, CW_TOP, 0.12 * t), seed + t * 17, [0, 1, 2, 3], boarded, t === 0);
    parapet(f, a0, b0, a1, b1, top, 0.018, 0.008, CW_FIN);
    prev = [a0, b0, a1, b1];
    y = top;
  }
  if (!boarded) roofClutter(f, prev[0], prev[1], prev[2], prev[3], y, seed + 5, { wall: P.concrete[1] });
  if (lit > 0 && floors >= 12) beacon(f, (prev[0] + prev[2]) / 2, (prev[1] + prev[3]) / 2, y, 0.12);
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 2: shop row (high-street parade)                                                  */
/* ------------------------------------------------------------------------------------------ */
const SHOPROW_WALLS: RGB[] = [...P.bricks.slice(0, 4), ...PASTEL_ROW.slice(0, 5), P.stucco[0], P.limestone[0], P.limestone[2]];

/**
 * Row of narrow independent shop buildings on one lot: each unit has its own wall colour, height (2–3
 * floors), shopfront and roof (flat parapet, street gable or mansard), so the parade reads as a real
 * high street. Unit party walls are blind; a corner end unit returns its shopfront round the corner.
 */
export function buildShopRow(lot: Lot): void {
  const { f, hu, hv, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.03;
  const corner = boarded ? -1 : cornerSide(lot);
  const bays = Math.max(2, Math.round((u1 - u0) / 0.3));
  const bw = (u1 - u0) / bays;
  for (let i = 0; i < bays; i++) {
    const hb = (salt: number): number => hash01(lot.tx * 11 + i, lot.ty * 3, salt);
    const bu0 = u0 + i * bw + (i === 0 ? 0 : 0.006);
    const bu1 = u0 + (i + 1) * bw - (i === bays - 1 ? 0 : 0.006);
    const wall = wc(tintCol(lot, pick(SHOPROW_WALLS, hb(1941)), 1942 + i));
    const trim = wc(hb(1943) < 0.5 ? P.white : pick(P.limestone, hb(1944)));
    const fl = 2 + (hb(1945) < 0.4 ? 1 : 0);
    const rk = hb(1946);
    const roofKind = rk < 0.45 ? 'flat' : rk < 0.72 ? 'gable' : 'mansard';
    const blind: number[] = [];
    if (i > 0) blind.push(3);
    if (i < bays - 1) blind.push(1);
    const sideShop = (corner === 1 && i === bays - 1) || (corner === 3 && i === 0);
    const topY = windowedBlock(f, bu0, v0, bu1, v1, 0.008, fl, {
      wall, trim, roof: wc(pick(P.flatRoof, hb(1947))), bayW: 0.1, lit, boarded, blind,
      shop: true, shopUnits: true, awning: sideShop ? wc(pick(AWNINGS_X, hb(1948))) : null, awningSides: sideShop ? [corner] : [],
      cornice: true, parapet: roofKind !== 'gable', clutter: roofKind === 'flat',
    }, lot.tx * 137 + lot.ty * 5 + i * 7);
    if (roofKind === 'gable') {
      pitchedRoof(f, bu0, v0, bu1, v1, topY, 0.1, wc(pick(P.roofTiles, hb(1949))), {
        kind: 'gable', ridgeU: false, overhang: 0.006, gableWall: wall, trim, lit, seed: lot.tx + i,
      });
    } else if (roofKind === 'mansard') {
      mansard(f, bu0 + 0.005, v0 + 0.005, bu1 - 0.005, v1 - 0.005, topY + 0.016, 0.065, wc(P.slate), lit, lot.tx + i);
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 2: corner cafe / pub                                                              */
/* ------------------------------------------------------------------------------------------ */
const CAFE_TILES: RGB[] = ['#2f5d45', '#7a2a2a', '#273a5c', '#26282b', '#3f6f5a'].map(rgb);

/**
 * Corner cafe / pub: glazed-tile ground floor with a sign band and lit lettering, brick or stucco flats
 * above (hip or flat roof), a striped awning and a pavement terrace with tables, parasols and planters.
 */
export function buildCornerCafe(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const corner = boarded ? -1 : cornerSide(lot);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.12;
  const seed = lot.tx * 139 + lot.ty * 9;
  const tile = wc(pick(CAFE_TILES, r(1951)));
  const upper = wc(r(1952) < 0.55 ? pick(P.bricks, r(1953)) : pick(P.stucco, r(1953)));
  const trim = wc(P.white);
  const y1 = windowedBlock(f, u0, v0, u1, v1, 0.008, 1, {
    wall: tile, trim: shade(tile, 1.3), roof: wc(P.flatRoof[1]), bayW: 0.12, lit, boarded,
    shop: true, awning: null, cornice: false, parapet: false, clutter: false, entrance: false,
  }, seed);
  // sign band round the ground floor + lit lettering on the street face(s)
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, y1 - 0.036, 0.026, shade(tile, 0.8), { top: shade(tile, 0.9) });
  if (lit > 0) {
    f.face(f.b.e, 0, v1, 0, 1, -(u1 - u0) * 0.3, (u1 - u0) * 0.3, y1 - 0.029, y1 - 0.017, rgb('#ffe7b0'), 0.95, 0.012);
    if (corner >= 0) {
      const eu = corner === 1 ? u1 : u0;
      f.face(f.b.e, eu, (v0 + v1) / 2, corner === 1 ? 1 : -1, 0, -(v1 - v0) * 0.3, (v1 - v0) * 0.3, y1 - 0.029, y1 - 0.017, rgb('#ffe7b0'), 0.95, 0.012);
    }
  }
  const fl = 1 + (lot.level >= 2 ? 1 : 0);
  const hip = r(1954) < 0.5;
  const top = windowedBlock(f, u0, v0, u1, v1, y1, fl, { wall: upper, trim, roof: wc(P.flatRoof[0]), bayW: 0.13, lit, boarded, entrance: false, cornice: !hip, parapet: !hip, clutter: !hip }, seed + 3);
  if (hip) pitchedRoof(f, u0, v0, u1, v1, top, 0.09, wc(pick(P.roofTiles, r(1955))), { kind: 'hip', overhang: 0.02, trim, dormers: 1, lit, seed, chimney: { u: u0 + 0.07, v: v0 + 0.07, col: wc(P.bricks[0]) } });
  if (boarded) return;
  const ay = 0.008 + 0.04 + FLOOR_H * 0.75 + 0.012;
  const ac = wc(pick(AWNINGS_X, r(1956)));
  stripedAwning(f, 0, u0 + 0.02, u1 - 0.02, v1, ay, 0.06, ac, rgb('#efe8d8'), 0.022);
  if (corner >= 0) stripedAwning(f, corner, v0 + 0.03, v1 - 0.02, corner === 1 ? u1 : u0, ay, 0.05, ac, rgb('#efe8d8'), 0.022);
  // pavement terrace: planter boxes on the kerb line, tables with parasols (near-only)
  const tv = (v1 + hv - 0.02) / 2 + 0.01;
  f.rbox(s, u0 + 0.01, hv - 0.045, u0 + 0.11, hv - 0.025, 0.008, 0.022, wc(P.wood), { top: P.hedge });
  f.rbox(s, u1 - 0.11, hv - 0.045, u1 - 0.01, hv - 0.025, 0.008, 0.022, wc(P.wood), { top: P.hedge });
  detail(f, () => {
    const n = Math.max(2, Math.round((u1 - u0) / 0.2));
    for (let i = 0; i < n; i++) {
      const tu = u0 + 0.06 + (i / Math.max(1, n - 1)) * (u1 - u0 - 0.12);
      f.box(s, tu, 0.008, tv, 0.03, 0.022, 0.03, rgb('#e8e2d6'));
      f.cyl(f.b.m, tu, 0.03, tv, 0.003, 0.03, P.steelDark, 4);
      f.cyl(s, tu, 0.055, tv, 0.04, 0.016, pick([ac, rgb('#efe8d8')], hash01(seed + i, 1, 1957)), 6, 0.002);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 2: Streamline Moderne office (rounded corner)                                     */
/* ------------------------------------------------------------------------------------------ */
const MODERNE_WALLS: RGB[] = ['#f1ece0', '#e8e0cf', '#d8e6dc', '#f0dcc8', '#e6e2d8'].map(rgb);
const MODERNE_ACCENTS: RGB[] = ['#2f6f8f', '#b8382f', '#2f5d45', '#c99a2e'].map(rgb);

/**
 * 4–7 storey Streamline Moderne office: a rounded street corner, continuous ribbon windows wrapping it,
 * three "speed stripe" bands under the roof, a vertical name fin with a neon edge (e = 0.95, stays lit)
 * and a set-back plant room.
 */
export function buildStreamlineOffice(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const floors = Math.max(4, Math.min(7, 2 + lot.level + lot.density + (lot.w * lot.h >= 2 ? 1 : 0)));
  const wall = wc(tintCol(lot, pick(MODERNE_WALLS, r(1961)), 1962, 0.6));
  const accent = wc(pick(MODERNE_ACCENTS, r(1963)));
  const glass = boarded ? rgb('#232a33') : rgb('#4f6878');
  const roofCol = wc(P.flatRoof[2]);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.02;
  const seed = lot.tx * 149 + lot.ty * 3;
  const sg = cornerSide(lot) === 3 ? -1 : 1;
  const R = Math.min(0.15, (u1 - u0) * 0.2, (v1 - v0) * 0.3);
  const y0 = 0.008;
  const gH = FLOOR_H * 1.3;
  const H = gH + (floors - 1) * FLOOR_H + 0.02;
  const uc = sg > 0 ? u1 - R : u0 + R, vc = v1 - R;
  // massing: back slab + front slab short of the corner + quarter-round corner drum (16-sided)
  f.rbox(s, u0, v0, u1, vc, y0, H, wall, { top: roofCol });
  const bu0 = sg > 0 ? u0 : uc, bu1 = sg > 0 ? uc : u1;
  f.rbox(s, bu0, vc, bu1, v1, y0, H, wall, { top: roofCol });
  f.cyl(s, uc, y0, vc, R, H, wall, 16, R, roofCol);
  // ribbon windows on the flat faces (ground floor = warm lobby / shop glazing)
  const ys = rowYs(y0 + gH, floors - 1, FLOOR_H, 0.028);
  const flat: [number, number, number, number, number][] = [
    [bu0, vc, bu1, v1, 0],
    [u0, v0, u1, vc, 2],
    [u0, v0, u1, vc, sg > 0 ? 3 : 1],
    [sg > 0 ? u0 : u1 - 0.001, vc, sg > 0 ? u0 + 0.001 : u1, v1, sg > 0 ? 3 : 1],
    [u0, v0, u1, vc, sg > 0 ? 1 : 3],
  ];
  for (const [a0, b0, a1, b1, d] of flat) {
    const width = d === 0 || d === 2 ? a1 - a0 : b1 - b0;
    if (width < 0.06) continue;
    windowRows(f, a0, b0, a1, b1, d, ys, seed + d, { bays: Math.max(2, Math.round(width / 0.05)), wFrac: 0.95, winH: FLOOR_H * 0.45, lit, office: true, col: glass });
    windowRows(f, a0, b0, a1, b1, d, [y0 + 0.02], seed + 9 + d, { bays: Math.max(1, Math.round(width / 0.1)), wFrac: 0.88, winH: gH - 0.04, lit, warm: true, noFloors: true, col: glass });
  }
  // ribbons wrapping the drum: the four 22.5-degree facets of the street quarter
  const aStart = sg > 0 ? 0 : 4;
  for (let k = 0; k < floors; k++) {
    const ya = k === 0 ? y0 + 0.02 : ys[k - 1], yb = ya + (k === 0 ? gH - 0.04 : FLOOR_H * 0.45);
    for (let i = aStart; i < aStart + 4; i++) {
      const a0 = (i / 16) * Math.PI * 2, a1 = ((i + 1) / 16) * Math.PI * 2, am = (a0 + a1) / 2;
      const o: [number, number] = [Math.cos(am) * 0.003, Math.sin(am) * 0.003];
      const P1: [number, number] = [uc + Math.cos(a1) * R + o[0], vc + Math.sin(a1) * R + o[1]];
      const P0: [number, number] = [uc + Math.cos(a0) * R + o[0], vc + Math.sin(a0) * R + o[1]];
      const isLit = lit > 0 && hash01(seed + k * 5 + i, 7, 1964) < (k === 0 ? 0.9 : lit * 0.7);
      const e = isLit ? (k === 0 ? 1 : 0.6) : 0;
      f.quad(isLit ? f.b.e : s, [P1[0], ya, P1[1]], [P0[0], ya, P0[1]], [P0[0], yb, P0[1]], [P1[0], yb, P1[1]], isLit ? mix(glass, rgb('#ffd890'), 0.1) : glass, e);
    }
  }
  // speed stripes under the roof (flat faces + rings round the drum)
  for (let k = 0; k < 3; k++) {
    const sy = y0 + H - 0.05 + k * 0.014;
    f.cyl(s, uc, sy, vc, R + 0.002, 0.005, accent, 16, R + 0.002, accent);
    f.face(s, (bu0 + bu1) / 2, v1, 0, 1, -(bu1 - bu0) / 2, (bu1 - bu0) / 2, sy, sy + 0.005, accent, 0, 0.002);
    f.face(s, sg > 0 ? u1 : u0, (v0 + vc) / 2, sg, 0, sg > 0 ? -(vc - v0) / 2 : -(vc - v0) / 2, (vc - v0) / 2, sy, sy + 0.005, accent, 0, 0.002);
  }
  // name fin at the far end of the front with a neon edge; set-back plant room
  const fu = sg > 0 ? u0 + 0.07 : u1 - 0.07;
  f.rbox(s, fu - 0.012, v1, fu + 0.012, v1 + 0.035, y0 + gH, H - gH + 0.1, accent, { top: shade(accent, 1.1) });
  if (lit > 0) f.face(f.b.e, fu, v1 + 0.035, 0, 1, -0.004, 0.004, y0 + gH + 0.02, y0 + H + 0.09, rgb('#ffb0a0'), 0.95, 0.002);
  const pu0 = sg > 0 ? u0 + 0.06 : u0 + (u1 - u0) * 0.45, pu1 = sg > 0 ? u0 + (u1 - u0) * 0.55 : u1 - 0.06;
  f.rbox(s, pu0, v0 + 0.06, pu1, v0 + 0.06 + (vc - v0) * 0.5, y0 + H, 0.06, wall, { top: roofCol });
  detail(f, () => {
    f.rbox(s, pu0 + 0.01, v0 + 0.06 + (vc - v0) * 0.5, pu1 - 0.01, v0 + 0.065 + (vc - v0) * 0.5, y0 + H + 0.015, 0.006, accent);
    if (!boarded) lampPost(f, sg > 0 ? -hu + 0.06 : hu - 0.06, hv - 0.03, 0.008, 0.085, lit > 0);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 2: contemporary terracotta-fin office                                             */
/* ------------------------------------------------------------------------------------------ */
const FIN_COLS: RGB[] = ['#b7653f', '#c47a4f', '#a85a3a', '#d09a6a', '#9aa58f', '#d8d0c0'].map(rgb);

/**
 * 5–9 storey contemporary office: a glass box screened by vertical terracotta (or sage / cream ceramic)
 * fins, a double-height stone lobby, a recessed glass top floor and a planted roof terrace in front of it.
 * Fins are near-only boxes with a cheap far-only front-quad substitute so the striped read survives.
 */
export function buildFinOffice(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const floors = Math.max(5, Math.min(9, 3 + lot.level + lot.density + (lot.w * lot.h >= 2 ? 1 : 0)));
  const fin = wc(tintCol(lot, pick(FIN_COLS, r(1971)), 1972, 0.7));
  const glass = boarded ? rgb('#232a33') : tintCol(lot, rgb('#6f8fa2'), 1973, 0.8);
  const stone = wc(pick(P.limestone, r(1974)));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.03;
  const seed = lot.tx * 151 + lot.ty * 7;
  const y0 = 0.008;
  const gH = FLOOR_H * 1.6;
  const H = gH + (floors - 2) * FLOOR_H + 0.02;
  // stone lobby band + glass body
  f.rbox(s, u0, v0, u1, v1, y0, gH, stone);
  windowsAround(f, u0, v0, u1, v1, [y0 + 0.016], seed, { bays: 4, wFrac: 0.85, winH: gH - 0.03, lit, warm: true, noFloors: true, col: glass });
  const y1 = y0 + gH;
  f.rbox(s, u0, v0, u1, v1, y1, H - gH, rgb('#2e3a44'), { top: wc(P.flatRoof[1]) });
  const ys = rowYs(y1, floors - 2, FLOOR_H, 0.012);
  for (const d of [0, 1, 2, 3]) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, ys, seed + 3 + d, { bays: Math.max(3, Math.round(width / 0.06)), wFrac: 0.9, winH: FLOOR_H * 0.8, lit, glass: true, office: true, col: glass });
  }
  const top = y0 + H;
  // vertical fins on every face
  if (!boarded) {
    for (const d of [0, 1, 2, 3]) {
      const [nu, nv] = SIDE_N[d];
      const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
      const cu = d === 1 ? u1 : d === 3 ? u0 : (u0 + u1) / 2;
      const cv = d === 0 ? v1 : d === 2 ? v0 : (v0 + v1) / 2;
      const n = Math.max(4, Math.round(width / 0.06));
      for (let i = 1; i < n; i++) {
        const c = -width / 2 + (i / n) * width;
        const tu = nv, tv = -nu;
        const pu = cu + nu * 0.0095 + tu * c, pv = cv + nv * 0.0095 + tv * c;
        detail(f, () => f.box(s, pu, y1, pv, nu !== 0 ? 0.018 : 0.008, H - gH - 0.004, nu !== 0 ? 0.008 : 0.018, fin, { top: shade(fin, 1.08) }));
        farOnly(f, () => f.face(s, cu, cv, nu, nv, c - 0.004, c + 0.004, y1, top - 0.004, fin, 0, 0.0185));
      }
    }
  }
  parapet(f, u0, v0, u1, v1, top, 0.016, 0.01, fin);
  // recessed glass top floor at the back, roof terrace garden in front of it
  const t0 = u0 + 0.06, t1 = u1 - 0.06, s0 = v0 + 0.06, s1 = v1 - Math.max(0.14, (v1 - v0) * 0.3);
  f.rbox(s, t0, s0, t1, s1, top, FLOOR_H, rgb('#2e3a44'), { top: wc(P.flatRoof[2]) });
  windowsAround(f, t0, s0, t1, s1, [top + 0.01], seed + 11, { bays: Math.max(3, Math.round((t1 - t0) / 0.07)), wFrac: 0.92, winH: FLOOR_H * 0.82, lit, glass: true, office: true, col: glass });
  if (!boarded) {
    roofGarden(f, u0 + 0.03, s1 + 0.02, u1 - 0.03, v1 - 0.03, top, seed);
    roofClutter(f, t0, s0, t1, s1, top + FLOOR_H, seed + 5, { wall: P.concrete[1] });
  }
}
