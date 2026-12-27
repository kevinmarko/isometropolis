/**
 * AD5 round 5 (docs/features/building-variety.md): more industrial and port designs. Lives in its own file so
 * industrial.ts keeps its base builders; registry.ts picks a design per lot with a stable hash and keeps the
 * original design part of the time so cities differ.
 *
 *  factory   → brick textile mill (era 2–3): 4–6 storeys, stair tower with clock, engine house, tall chimney
 *            → concrete daylight factory (era 3–4): exposed frame, full-bay steel sash, roof monitor, water tank
 *  warehouse → distribution centre (inland, era 4+): low clad box, dock doors, backed-in trailers, glass office
 *            → bonded dock warehouse (port, era 2–3): cast-iron colonnade, loophole doors, hoist jib, hipped roof
 *            → tank farm (port, era 4+): bunded storage tanks, pipe rack, tanker loading gantry
 *  workshop  → Quonset hut workshop (era 3+): corrugated half-cylinder huts, lean-to bay, yard
 *  granary   → maltings (era 2–4): brick malting floors, pyramid kiln roofs with white cowls, hoist lucam
 *  quay      → working quay (port, era 3+): transit shed, rail spur with wagons, container stack, harbour crane
 *
 * Merged vertex-coloured geometry only; fine props go through detail(); nothing is emissive when lot.lit is 0 or
 * the lot is abandoned / damaged; lights that must stay on (yard masts, signs) use e >= 0.9.
 */
import type { GeoBatch } from '../geoKit.ts';
import {
  ELEV_UNIT,
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  SIDE_N,
  WIN_DAY,
  awning,
  car,
  cargoCrates,
  container,
  cornice,
  detail,
  fence,
  groundPlaza,
  hvac,
  lampPost,
  mix,
  mooringBollard,
  pad,
  parapet,
  pick,
  pitchedRoof,
  plinth,
  rgb,
  rowYs,
  seawallCoping,
  shade,
  timberPiling,
  tintCol,
  waterTank,
  weatherCol,
  windowRows,
} from './kit.ts';
import { archFace } from './heroKit.ts';
import { harbourCrane } from './archetypes.ts';
import {
  isOpenWaterSide,
  lorry,
  mooredBoat,
  plume,
  propBale,
  propForklift,
  propLadder,
  propPallet,
  propStock,
  propVent,
  wallDoor,
  wallDownpipe,
  wallRef,
  wallVent,
  wallWindows,
  yardDress,
} from './industrial.ts';

interface Ctx {
  f: Frame;
  s: GeoBatch;
  m: GeoBatch;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
}

function ctx(lot: Lot, k: number): Ctx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  return {
    f: lot.f,
    s: lot.f.b.s,
    m: lot.f.b.m,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    seed: lot.tx * k + lot.ty * 31,
  };
}

/** Face centre and tangent width of local side d of a rect (0 = +v, 1 = +u, 2 = -v, 3 = -u). */
function sideOf(u0: number, v0: number, u1: number, v1: number, d: number): { cu: number; cv: number; nu: number; nv: number; width: number } {
  const [nu, nv] = SIDE_N[d];
  return {
    cu: d === 1 ? u1 : d === 3 ? u0 : (u0 + u1) / 2,
    cv: d === 0 ? v1 : d === 2 ? v0 : (v0 + v1) / 2,
    nu,
    nv,
    width: d === 0 || d === 2 ? u1 - u0 : v1 - v0,
  };
}

/** Yard floodlight mast: thin pole (near-only) and a steady industrial lamp (e = 2.78). */
function yardMast(f: Frame, u: number, v: number, y: number, h: number, lit: number): void {
  if (lit <= 0) return;
  detail(f, () => f.cyl(f.b.m, u, y, v, 0.006, h, P.steel, 5));
  f.box(f.b.e, u, y + h, v, 0.03, 0.012, 0.03, rgb('#fff1c9'), { e: 2.78 });
}

/** Steady architectural clock dial (e = 2.86, zero neon flicker) with hands. */
function steadyClockFace(f: Frame, cu: number, cv: number, nu: number, nv: number, y: number, r: number, isLit: boolean): void {
  const tu = nv, tv = -nu;
  const c: [number, number, number] = [cu + nu * 0.006, y, cv + nv * 0.006];
  const seg = 10;
  const dialCol = isLit ? rgb('#efe6c8') : shade(rgb('#efe6c8'), 0.72);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p = (a: number): [number, number, number] => [c[0] + tu * Math.cos(a) * r, y + Math.sin(a) * r, c[2] + tv * Math.cos(a) * r];
    f.tri(isLit ? f.b.e : f.b.s, c, p(a0), p(a1), dialCol, isLit ? 2.86 : 0);
  }
  f.face(f.b.s, cu, cv, nu, nv, -r * 0.08, r * 0.08, y - r * 0.05, y + r * 0.78, rgb('#2a2a2a'), 0, 0.0085);
  f.face(f.b.s, cu, cv, nu, nv, -r * 0.05, r * 0.56, y - r * 0.06, y + r * 0.06, rgb('#2a2a2a'), 0, 0.0095);
}

const SIGN_COLS: RGB[] = ['#b8382f', '#2f4a7a', '#2e6b4f', '#c7892f', '#6b3f8c'].map(rgb);

/* ------------------------------------------------------------------------------------------ */
/* Brick textile mill                                                                          */
/* ------------------------------------------------------------------------------------------ */
const MILL_BRICK: RGB[] = ['#9a4434', '#a8543c', '#8c3c2e', '#b0704c', '#7f4436'].map(rgb);
const MILL_ROOF: RGB[] = [P.slate, P.slateDark, rgb('#5a5550')];

/**
 * Victorian textile mill: a long brick block of 4–6 storeys with a dense grid of small windows and floor bands,
 * a stair tower with a clock and pyramid roof on the street face, a gabled engine house and a tall round
 * chimney in the back yard (smoking unless the mill is derelict).
 */
export function buildTextileMill(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 71);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 2 ? P.paving : P.asphalt), 0, 0.008);
  const y0 = 0.008;
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.17, v1 = hv - 0.15;
  const brick = wc(tintCol(lot, pick(MILL_BRICK, r(501)), 502, 0.9));
  const stone = wc(P.limestone[3]);
  const roofCol = wc(pick(MILL_ROOF, r(504)));
  const floors = Math.min(6, 4 + (lot.level >= 3 ? 1 : 0) + (r(503) < 0.4 ? 1 : 0));
  const fh = FLOOR_H * 1.02;
  const H = floors * fh;

  const base = plinth(f, u0, v0, u1, v1, y0, 0.028, shade(stone, 0.9), 0.005);
  f.rbox(s, u0, v0, u1, v1, base, H, brick, { top: shade(brick, 0.7) });
  // floor bands, proud of the window plane (panes 0.004, lintels 0.0055)
  for (let k = 1; k < floors; k++) {
    f.rbox(s, u0 - 0.007, v0 - 0.007, u1 + 0.007, v1 + 0.007, base + k * fh - 0.003, 0.006, shade(brick, 0.82));
  }
  const ys = rowYs(base, floors, fh, 0.024);
  for (const d of [0, 1, 2, 3]) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, ys, seed + d, { bays: Math.max(3, Math.round(width / 0.085)), wFrac: 0.5, winH: fh * 0.56, lit, lintel: stone });
  }
  const topY = cornice(f, u0, v0, u1, v1, base + H, shade(brick, 0.85), 0.014, 0.022);
  const roofH = Math.min(0.045, (v1 - v0) * 0.09);
  pitchedRoof(f, u0, v0, u1, v1, topY, roofH, roofCol, { kind: 'hip', overhang: 0.018, trim: shade(brick, 0.7) });
  // glazed ridge clerestory lantern along mill roof
  if (u1 - u0 > 0.36) {
    detail(f, () => {
      const rlU0 = u0 + 0.14, rlU1 = u1 - 0.14, rvm = (v0 + v1) / 2;
      f.rbox(f.b.g, rlU0, rvm - 0.018, rlU1, rvm + 0.018, topY + roofH - 0.006, 0.022, WIN_DAY, lit > 0 ? { e: 2.52 } : {});
      f.rbox(s, rlU0 - 0.006, rvm - 0.024, rlU1 + 0.006, rvm + 0.024, topY + roofH + 0.016, 0.007, roofCol);
    });
  }

  // stair tower on the street face: tall stair windows, steady clock, cornice and pyramid roof
  const tw = 0.065, tv0 = v1 - 0.02, tv1 = v1 + 0.085;
  const towerTop = base + H + fh * 1.15;
  f.rbox(s, -tw, tv0, tw, tv1, y0, towerTop - y0, shade(brick, 0.95));
  windowRows(f, -tw, tv0, tw, tv1, 0, rowYs(base + fh * 0.5, floors, fh, 0.02), seed + 7, { bays: 1, wFrac: 0.42, winH: fh * 0.62, lit: lit * 0.6, lintel: stone, noFloors: true });
  f.face(s, 0, tv1, 0, 1, -0.036, 0.036, y0, y0 + 0.1, stone, 0, 0.004);
  f.face(s, 0, tv1, 0, 1, -0.026, 0.026, y0, y0 + 0.088, wc(P.door), 0, 0.007);
  steadyClockFace(f, 0, tv1, 0, 1, towerTop - 0.05, 0.028, lit > 0);
  const tTop = cornice(f, -tw, tv0, tw, tv1, towerTop, stone, 0.01, 0.016);
  pitchedRoof(f, -tw, tv0, tw, tv1, tTop, 0.07, roofCol, { kind: 'hip', overhang: 0.012, trim: stone });
  detail(f, () => f.box(m, 0, tTop + 0.08, (tv0 + tv1) / 2, 0.006, 0.04, 0.006, P.steelDark));

  // back yard: tall round chimney on a stone base, smoking while the mill runs
  const cu = u1 - 0.1, cv = -hv + 0.085;
  const chimH = Math.max(0.5, H + 0.2);
  f.box(s, cu, y0, cv, 0.09, 0.06, 0.09, shade(stone, 0.95), { top: shade(stone, 1.05) });
  f.cyl(s, cu, y0 + 0.06, cv, 0.036, chimH, brick, 8, 0.022);
  detail(f, () => f.cyl(s, cu, y0 + 0.06 + chimH, cv, 0.028, 0.014, shade(brick, 0.7), 8));
  if (!boarded) plume(f, cu, y0 + 0.074 + chimH, cv, 0.035, 3, rgb('#c9c5bd'));
  // gabled engine house at the other back corner + flue duct to chimney & arched loading bay
  const eu0 = u0 + 0.02, eu1 = Math.min(u0 + 0.19, cu - 0.08), ev0 = -hv + 0.04, ev1 = v0 - 0.016;
  if (eu1 - eu0 > 0.08) {
    const eh = fh * 1.5;
    f.rbox(s, eu0, ev0, eu1, ev1, y0, eh, brick);
    windowRows(f, eu0, ev0, eu1, ev1, 2, [y0 + 0.04], seed + 11, { bays: 2, wFrac: 0.5, winH: fh * 0.9, lit, lintel: stone, noFloors: true });
    pitchedRoof(f, eu0, ev0, eu1, ev1, y0 + eh, 0.05, roofCol, { kind: 'gable', ridgeU: true, overhang: 0.01, gableWall: brick });
    detail(f, () => f.rbox(s, eu1, cv - 0.022, cu - 0.045, cv + 0.022, y0 + 0.018, 0.044, shade(brick, 0.9)));
  }
  detail(f, () => {
    // stone arched loading bay on front flank & low iron yard fence posts
    if (u1 - tw > 0.14) {
      archFace(f, s, (tw + u1) * 0.5, v1, 0, 1, 0, 0.036, base, base + fh * 0.9, wc(P.timber), 0, 0.0055, 6);
    }
    fence(f, -hu + 0.03, hv - 0.12, hu - 0.03, hv - 0.03, 0.028, wc(P.steelDark), 0.24, y0);
    // cast-iron rainwater pipes down the flanks and back, and cotton bales waiting by the engine house
    for (const d of [1, 2, 3]) {
      const wall = wallRef(u0, v0, u1, v1, d);
      for (const t of [-wall.w / 2 + 0.012, wall.w / 2 - 0.012]) wallDownpipe(f, wall, t, base, base + H, wc(P.steelDark));
    }
    if (!boarded) {
      for (let k = 0; k < 4; k++) f.box(s, -0.06 + k * 0.052, y0, -hv + 0.075 + (k % 2) * 0.006, 0.046, 0.04, 0.052, wc(k % 2 ? rgb('#e6ddc4') : rgb('#cfc3a4')));
      f.box(s, -0.035, y0 + 0.04, -hv + 0.078, 0.046, 0.036, 0.05, wc(rgb('#ded4b8')));
    }
  });

  // front yard: bales and a lorry (or barrels before the motor age), gate lamp
  if (!boarded) {
    if (era >= 3) lorry(f, u1 - 0.16, hv - 0.07, y0, true, wc(pick([P.white, rgb('#2f4a7a'), rgb('#6b2f2a')], r(505))), wc(P.red));
    else cargoCrates(f, u1 - 0.14, hv - 0.075, y0, seed, { count: 3, scale: 0.75, barrels: true });
    cargoCrates(f, u0 + 0.12, hv - 0.07, y0, seed + 3, { count: 2, scale: 0.7 });
    lampPost(f, -0.1, hv - 0.05, y0, 0.085, lit > 0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Concrete daylight factory                                                                   */
/* ------------------------------------------------------------------------------------------ */
const DAYLIGHT_CONCRETE: RGB[] = ['#d8d2c4', '#cfc8b6', '#e0dccf', '#c9c3b5'].map(rgb);
const SASH_GLASS: RGB[] = ['#7f9aa3', '#8aa39a', '#6f8a99'].map(rgb);

/**
 * 1910s–30s reinforced-concrete "daylight" factory: an exposed frame of piers and spandrels with every bay
 * filled by steel-sash glazing, a glazed roof monitor, a rooftop water tank and a painted name board on the
 * parapet. Loading doors under a steel canopy share the street face with the office windows.
 */
export function buildDaylightFactory(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 37);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, 0.008);
  fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.03, wc(P.steelDark), 0.24, 0.008);
  const y0 = 0.008;
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.07, v1 = hv - 0.17;
  const conc = wc(tintCol(lot, pick(DAYLIGHT_CONCRETE, r(511)), 512, 0.6));
  const frameCol = shade(conc, 1.04);
  const glass = pick(SASH_GLASS, r(513));
  const signCol = pick(SIGN_COLS, r(514));
  const floors = Math.min(4, 2 + (lot.level >= 2 ? 1 : 0) + (lot.w * lot.h >= 4 ? 1 : 0));
  const fh = FLOOR_H * 1.25;
  const H = floors * fh;
  const roofY = y0 + H;
  f.rbox(s, u0, v0, u1, v1, y0, H, shade(conc, 0.8), { top: wc(P.flatRoof[1]) });

  const bayW = 0.13;
  const ys = rowYs(y0, floors, fh, 0.018);
  const winO = { wFrac: 0.84, winH: fh * 0.74, lit, col: glass };
  const baysOf = (d: number): number => Math.max(2, Math.round(sideOf(u0, v0, u1, v1, d).width / bayW));
  for (const d of [1, 2, 3]) windowRows(f, u0, v0, u1, v1, d, ys, seed + d, { ...winO, bays: baysOf(d) });
  // street face: upper floors glazed; ground floor half office glazing, half loading doors
  const fb = baysOf(0);
  const bw = (u1 - u0) / fb;
  const nG = Math.ceil(fb / 2);
  const uSplit = u0 + nG * bw;
  windowRows(f, u0, v0, u1, v1, 0, ys.slice(1), seed, { ...winO, bays: fb });
  windowRows(f, u0, v0, uSplit, v1, 0, [ys[0]], seed + 9, { ...winO, bays: nG });
  for (let i = nG; i < fb; i++) {
    const cu = u0 + (i + 0.5) * bw;
    f.face(s, cu, v1, 0, 1, -bw * 0.38, bw * 0.38, y0, y0 + 0.11, wc(P.steel), 0, 0.004);
    detail(f, () => {
      for (const yy of [0.03, 0.058, 0.086]) f.face(s, cu, v1, 0, 1, -bw * 0.38, bw * 0.38, y0 + yy, y0 + yy + 0.004, shade(P.steel, 0.8), 0, 0.006);
    });
  }
  // exposed concrete frame: piers at every bay line and spandrels at every floor, proud of the glass
  for (const d of [0, 1, 2, 3]) {
    const { cu, cv, nu, nv, width } = sideOf(u0, v0, u1, v1, d);
    const n = baysOf(d);
    for (let i = 0; i <= n; i++) {
      const t = -width / 2 + (i * width) / n;
      f.face(s, cu, cv, nu, nv, Math.max(-width / 2, t - 0.008), Math.min(width / 2, t + 0.008), y0, roofY, frameCol, 0, 0.008);
    }
    for (let k = 1; k <= floors; k++) {
      const y = y0 + k * fh;
      f.face(s, cu, cv, nu, nv, -width / 2, width / 2, y - 0.014, Math.min(roofY, y + 0.016), frameCol, 0, 0.008);
    }
    // steel glazing bars across each storey (near-only)
    detail(f, () => {
      for (const yr of ys) {
        if (d === 0 && yr === ys[0]) continue;
        f.face(s, cu, cv, nu, nv, -width / 2, width / 2, yr + fh * 0.36, yr + fh * 0.36 + 0.004, wc(P.steelDark), 0, 0.006);
      }
    });
  }
  parapet(f, u0, v0, u1, v1, roofY, 0.022, 0.014, frameCol);
  // glazed roof monitor along the middle of the roof
  const vm = (v0 + v1) / 2;
  const mu0 = u0 + 0.07, mu1 = u1 - 0.07, mv0 = vm - 0.07, mv1 = vm + 0.07;
  if (mu1 - mu0 > 0.15 && v1 - v0 > 0.3) {
    f.rbox(s, mu0, mv0, mu1, mv1, roofY, 0.055, shade(conc, 0.9), { top: wc(P.slate) });
    // shallow pitched lid, so the monitor reads as a glazed lantern rather than a dark slab
    f.prismU(s, mu0 - 0.008, mu1 + 0.008, mv0 - 0.008, mv1 + 0.008, roofY + 0.056, 0.032, wc(P.slate), shade(conc, 0.9));
    for (const d of [0, 2]) {
      windowRows(f, mu0, mv0, mu1, mv1, d, [roofY + 0.012], seed + 20 + d, { bays: Math.max(3, Math.round((mu1 - mu0) / 0.06)), wFrac: 0.86, winH: 0.032, lit: lit * 0.6, col: glass, noFloors: true });
    }
  }
  // on deep roofs, a row of skylights each side of the monitor so the roof does not read as one blank slab
  if (mv0 - v0 > 0.22 && v1 - mv1 > 0.14) {
    const n = Math.max(2, Math.floor((mu1 - mu0) / 0.16));
    const step = (mu1 - mu0) / n;
    detail(f, () => {
      for (const sv of [(v0 + 0.14 + mv0) / 2, (mv1 + v1) / 2]) {
        for (let i = 0; i < n; i++) {
          const su = mu0 + (i + 0.5) * step;
          f.rbox(s, su - step * 0.34, sv - 0.04, su + step * 0.34, sv + 0.04, roofY, 0.014, frameCol, { top: frameCol });
          f.rbox(f.b.g, su - step * 0.27, sv - 0.028, su + step * 0.27, sv + 0.028, roofY + 0.014, 0.01, glass, { top: glass });
        }
      }
    });
  }
  detail(f, () => {
    // iron fire escape zig-zagging down the +u flank, and fire doors with vents on the other walls
    const iron = wc(P.steelDark);
    const fv = (v0 + v1) / 2;
    for (let k = 1; k <= floors; k++) {
      const y = y0 + k * fh - 0.012;
      if (k < floors) {
        f.box(s, u1 + 0.026, y, fv + (k % 2 ? 0.07 : -0.07), 0.034, 0.007, 0.07, iron);
        f.box(m, u1 + 0.042, y + 0.007, fv + (k % 2 ? 0.07 : -0.07), 0.003, 0.028, 0.07, iron);
      }
      const hi = k < floors ? y : y - fh * 0.1;
      const lo = k === 1 ? y0 : y0 + (k - 1) * fh - 0.012;
      if (k < floors) {
        const va = fv + (k % 2 ? 0.045 : -0.045), vb = fv + (k % 2 ? -0.045 : 0.045);
        const q = (u: number, yy: number, v: number): [number, number, number] => [u, yy, v];
        const vEnd = k === 1 ? vb : fv + (k % 2 ? -0.05 : 0.05);
        f.quad(s, q(u1 + 0.012, lo, vEnd), q(u1 + 0.038, lo, vEnd), q(u1 + 0.038, hi + 0.007, va), q(u1 + 0.012, hi + 0.007, va), iron);
      }
    }
    for (const d of [2, 3]) {
      const wall = wallRef(u0, v0, u1, v1, d);
      wallDoor(f, wall, wall.w * 0.3, y0, 0.082, wc(signCol), frameCol, wc(P.steelDark));
      wallVent(f, wall, -wall.w * 0.3, y0 + 0.04, 0.05, 0.036, frameCol);
    }
  });
  if (!boarded) waterTank(f, u0 + 0.08, v0 + 0.08, roofY, 1.0);
  // lift motor room at the other back corner, with extract cowls down both flanks of the monitor
  f.rbox(s, u1 - 0.17, v0 + 0.03, u1 - 0.05, v0 + 0.13, roofY, 0.075, shade(conc, 0.88), { top: wc(P.slateDark) });
  detail(f, () => {
    f.face(s, u1 - 0.11, v0 + 0.13, 0, 1, -0.018, 0.018, roofY, roofY + 0.055, wc(P.door), 0, 0.003);
    for (const cu of [u0 + 0.042, u1 - 0.042]) {
      for (const k of [-0.06, 0.06]) propVent(f, cu, vm + k, roofY, wc(P.steel));
    }
  });
  // painted name board standing on the street parapet; lettering glows at night (e >= 0.9)
  const sw = Math.min(0.24, (u1 - u0) * 0.32);
  f.rbox(s, -sw, v1 + 0.012, sw, v1 + 0.02, roofY - 0.008, 0.04, wc(signCol), { top: shade(signCol, 0.8) });
  // lettering blocks (not detail-only: the board must still glow from far away)
  {
    const n = Math.max(4, Math.round((2 * sw - 0.04) / 0.03));
    const step = (2 * sw - 0.04) / n;
    for (let i = 0; i < n; i++) {
      const t0 = -sw + 0.02 + i * step;
      const letters = lit > 0 ? f.b.e : s;
      f.face(letters, 0, v1 + 0.02, 0, 1, t0 + 0.003, t0 + step - 0.006, roofY + 0.004, roofY + 0.022, rgb('#f2eadb'), lit > 0 ? 2.86 : 0, 0.003);
    }
  }
  awning(f, 0, uSplit + 0.01, u1 - 0.01, v1, y0 + 0.128, 0.05, wc(P.steelDark));

  if (!boarded) {
    lorry(f, (uSplit + u1) / 2, hv - 0.075, y0, true, wc(P.white), wc(signCol));
    for (let i = 0; i < 3; i++) {
      const cu = u0 + 0.06 + i * 0.075;
      if (cu > uSplit - 0.06) break;
      car(f, cu, hv - 0.08, false, wc(pick(P.cars, r(515 + i))), y0);
    }
    lampPost(f, u0 + 0.01, hv - 0.04, y0, 0.085, lit > 0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Distribution centre                                                                         */
/* ------------------------------------------------------------------------------------------ */
const CLAD_LIGHT: RGB[] = ['#e4e6e6', '#d9dcdc', '#e8e4da', '#cfd6d9'].map(rgb);
const CLAD_DARK: RGB[] = ['#4a5058', '#3f4a56', '#5a5f63'].map(rgb);

/**
 * Logistics-shed roof: a raised ridge walkway, then either rows of solar panels or long barrel rooflights falling
 * away from it on both sides, with air handlers along the back. Kit stops at `vMax`, short of the office pod.
 */
function distributionRoof(lot: Lot, u0: number, v0: number, u1: number, roofY: number, vMax: number, clad: RGB): void {
  const { f, r } = lot;
  const s = f.b.s;
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const solar = r(524) < 0.5;
  const a = u0 + 0.05, b = u1 - 0.05;
  const back = v0 + 0.13, ridge = (back + vMax) / 2;
  f.rbox(s, a, ridge - 0.012, b, ridge + 0.012, roofY, 0.02, shade(clad, 0.94));
  const spans: Array<[number, number]> = [[back, ridge - 0.035], [ridge + 0.035, vMax]];
  if (solar) {
    const panel = boarded ? rgb('#2a3038') : rgb('#3a5a86');
    const um = (a + b) / 2;
    for (const [pa, pb] of spans) {
      const rows = Math.max(1, Math.floor((pb - pa) / 0.1));
      const step = (pb - pa) / rows;
      for (let i = 0; i < rows; i++) {
        const hi = pa + i * step, lo = hi + step * 0.55;
        // two banks per row with a walking aisle between them
        for (const [ua, ub] of [[a, um - 0.018], [um + 0.018, b]]) {
          f.quad(f.b.g, [ua, roofY + 0.005, lo], [ub, roofY + 0.005, lo], [ub, roofY + 0.022, hi], [ua, roofY + 0.022, hi], panel);
          f.quad(s, [ub, roofY, hi], [ua, roofY, hi], [ua, roofY + 0.022, hi], [ub, roofY + 0.022, hi], wc(P.steelDark));
        }
      }
    }
  } else {
    const glass = boarded ? rgb('#3a4048') : rgb('#aac4cf');
    const n = Math.max(3, Math.round((b - a) / 0.2));
    for (let j = 0; j < n; j++) {
      const cu = a + ((j + 0.5) * (b - a)) / n;
      for (const [pa, pb] of spans) {
        if (pb - pa > 0.05) f.prismU(f.b.g, cu - 0.028, cu + 0.028, pa, pb, roofY, 0.022, glass, wc(P.steelDark));
      }
    }
  }
  // air handlers along the back parapet
  const units = Math.max(2, Math.round((u1 - u0) / 0.42));
  for (let k = 0; k < units; k++) hvac(f, u0 + 0.11 + (k * (u1 - u0 - 0.22)) / (units - 1), v0 + 0.065, roofY, 0.07, 0.05, 0.03);
  detail(f, () => {
    // extract cowls between the air handlers and the roof access ladder
    for (let k = 0; k < units - 1; k++) propVent(f, u0 + 0.11 + ((k + 0.5) * (u1 - u0 - 0.22)) / (units - 1), v0 + 0.065, roofY, wc(P.steel));
    propLadder(f, u0, v0 + 0.09, -1, 0, 0.012, roofY + 0.022, wc(P.steelDark), 0.008);
  });
}

/**
 * Modern logistics shed: a wide, low box in two-tone profiled cladding with a brand stripe under the eaves,
 * a row of dock doors with rubber seals (some with trailers backed in), a glazed two-storey office pod with a
 * lit logo, roof lights and yard floodlights.
 */
export function buildDistributionCentre(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 43);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, 0.008);
  fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.03, wc(P.steelDark), 0.3, 0.008);
  const y0 = 0.008;
  const u0 = -hu + 0.05, u1 = hu - 0.05, v0 = -hv + 0.05, v1 = hv - 0.23;
  const H = FLOOR_H * 1.55;
  const roofY = y0 + H;
  const clad = wc(pick(CLAD_LIGHT, r(521)));
  const dark = wc(pick(CLAD_DARK, r(522)));
  const brand = pick(SIGN_COLS, r(523));
  f.rbox(s, u0, v0, u1, v1, y0, H, clad, { top: wc(P.flatRoof[2]) });
  for (const d of [0, 1, 2, 3]) {
    const { cu, cv, nu, nv, width } = sideOf(u0, v0, u1, v1, d);
    f.face(s, cu, cv, nu, nv, -width / 2, width / 2, y0, y0 + 0.05, dark, 0, 0.004);
    f.face(s, cu, cv, nu, nv, -width / 2, width / 2, roofY - 0.03, roofY - 0.018, wc(brand), 0, 0.004);
    // vertical cladding seams (near-only)
    detail(f, () => {
      const n = Math.max(3, Math.round(width / 0.09));
      for (let i = 1; i < n; i++) {
        const t = -width / 2 + (i * width) / n;
        f.face(s, cu, cv, nu, nv, t - 0.0015, t + 0.0015, y0 + 0.05, roofY - 0.03, shade(clad, 0.88), 0, 0.002);
      }
    });
  }
  parapet(f, u0, v0, u1, v1, roofY, 0.016, 0.012, shade(clad, 0.9));

  // glazed office pod at the +u front corner (projects into the yard)
  const oU0 = u1 - 0.17, oU1 = u1 + 0.012, oV0 = v1 - 0.08, oV1 = v1 + 0.06;
  const oH = FLOOR_H * 1.75;
  f.rbox(s, oU0, oV0, oU1, oV1, y0, oH, wc(P.modern[1]), { top: wc(P.flatRoof[0]) });
  for (const d of [0, 1, 3]) {
    const width = d === 0 ? oU1 - oU0 : oV1 - oV0;
    windowRows(f, oU0, oV0, oU1, oV1, d, [y0 + 0.022, y0 + 0.022 + FLOOR_H * 0.85], seed + 40 + d, { bays: Math.max(2, Math.round(width / 0.05)), wFrac: 0.92, winH: FLOOR_H * 0.55, lit, glass: true, office: true });
  }
  f.rbox(s, oU0 + 0.02, oV1, oU0 + 0.1, oV1 + 0.035, y0 + 0.075, 0.008, wc(P.steelDark));
  parapet(f, oU0, oV0, oU1, oV1, y0 + oH, 0.014, 0.01, shade(clad, 0.85));
  detail(f, () => hvac(f, (oU0 + oU1) * 0.5, (oV0 + oV1) * 0.5, y0 + oH, 0.05, 0.04, 0.022));

  // dock doors with seals, weather hoods, bollards & painted lane stripes; trailers backed into some of them
  const dz0 = u0 + 0.03, dz1 = oU0 - 0.02;
  const docks = Math.max(2, Math.floor((dz1 - dz0) / 0.135));
  const dw = (dz1 - dz0) / docks;
  for (let i = 0; i < docks; i++) {
    const cu = dz0 + (i + 0.5) * dw;
    f.face(s, cu, v1, 0, 1, -0.038, 0.038, y0, y0 + 0.1, rgb('#22262b'), 0, 0.006);
    f.face(s, cu, v1, 0, 1, -0.03, 0.03, y0 + 0.004, y0 + 0.092, wc(shade(P.steel, 1.12)), 0, 0.008);
    detail(f, () => {
      f.box(m, cu, y0, v1 + 0.01, 0.072, 0.012, 0.008, rgb('#1d1f22'));
      f.box(m, cu, y0 + 0.104, v1 + 0.012, 0.084, 0.008, 0.022, wc(P.steelDark));
      f.box(m, cu - 0.044, y0, v1 + 0.016, 0.008, 0.028, 0.008, wc(P.yellow));
      f.flat(s, cu - dw * 0.46, v1 + 0.02, cu - dw * 0.46 + 0.005, Math.min(hv - 0.05, v1 + 0.18), y0 + 0.002, P.white);
    });
    if (!boarded && r(530 + i) < 0.55) {
      const tl = 0.17, tc = wc(r(540 + i) < 0.7 ? P.white : brand);
      f.box(s, cu, y0 + 0.012, v1 + 0.02 + tl / 2, 0.052, 0.058, tl, tc, { top: shade(tc, 1.06) });
      detail(f, () => {
        f.box(m, cu, y0, v1 + 0.02 + tl * 0.5, 0.04, 0.012, tl * 0.6, P.steelDark);
      });
    }
  }
  // brand logo between the dock doors and the stripe (steady backlit e = 2.86)
  const lu = (dz0 + dz1) / 2;
  if (lit > 0) f.face(f.b.e, lu, v1, 0, 1, -0.05, 0.05, y0 + 0.112, y0 + 0.136, mix(brand, P.white, 0.35), 2.86, 0.006);
  else f.face(s, lu, v1, 0, 1, -0.05, 0.05, y0 + 0.112, y0 + 0.136, wc(brand), 0, 0.006);

  distributionRoof(lot, u0, v0, u1, roofY, oV0 - 0.03, clad);
  if (!boarded) {
    lorry(f, -hu + 0.15, hv - 0.06, y0, true, wc(P.white), wc(brand));
    detail(f, () => {
      // security gatehouse cabin at yard entry
      f.rbox(s, hu - 0.14, hv - 0.1, hu - 0.05, hv - 0.04, y0, 0.056, wc(P.modern[1]), { top: wc(P.steelDark) });
      // palletised goods waiting beside the office and a forklift working the yard
      for (let k = 0; k < 3; k++) propPallet(f, oU0 + 0.02 + k * 0.058, hv - 0.14, y0, wc(k === 1 ? P.hvac : P.woodLight), k === 0 ? 2 : 1);
      propForklift(f, lu, hv - 0.085, y0, 1, wc(P.yellow));
      for (const d of [1, 2, 3]) {
        const wall = wallRef(u0, v0, u1, v1, d);
        wallDoor(f, wall, wall.w * 0.32, y0, 0.082, dark, wc(P.concrete[0]), wc(brand));
        for (const t of [-wall.w / 2 + 0.016, wall.w / 2 - 0.016]) wallDownpipe(f, wall, t, y0, roofY, wc(P.steelDark));
      }
    });
  }
  yardMast(f, -hu + 0.05, hv - 0.05, y0, 0.2, lit);
}

/* ------------------------------------------------------------------------------------------ */
/* Quonset hut workshop                                                                        */
/* ------------------------------------------------------------------------------------------ */
const HUT_COLS: RGB[] = ['#9aa3a6', '#6f7f5a', '#a4553a', '#c9c1a8', '#5f7f8f'].map(rgb);

/**
 * Post-war Quonset (Nissen) hut workshop: corrugated half-cylinder huts on a concrete kerb with timber or
 * painted end walls, sliding doors and small windows; a single hut gets a lean-to work bay with a car on
 * blocks. Yard: oil drums, a pickup, and a sign board whose lamp stays on at night.
 */
export function buildQuonsetWorkshop(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 53);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(r(531) < 0.5 ? rgb('#998a70') : rgb('#6b7078')), 0, 0.008);
  yardDress(lot, true);
  const y0 = 0.008;
  const hw = Math.min(0.2, hu * 0.38);
  const v0 = -hv + 0.1, v1 = hv - 0.17;
  const huts = 2 * hu - 0.2 >= 2 * (2 * hw + 0.08) ? 2 : 1;
  const metal = wc(tintCol(lot, pick(HUT_COLS, r(532)), 533, 0.8));
  const endCol = wc(r(534) < 0.5 ? P.modern[1] : shade(P.wood, 1.1));
  const kneeH = 0.018;
  const rise = hw * 0.95;
  const centres = huts === 2 ? [-hu * 0.45, hu * 0.45] : [-hu * 0.18];
  for (let h = 0; h < centres.length; h++) {
    const uc = centres[h];
    f.rbox(s, uc - hw, v0, uc + hw, v1, y0, kneeH, wc(P.concrete[2]));
    const yb = y0 + kneeH;
    f.barrelV(s, uc - hw, uc + hw, v0, v1, yb, rise, metal, 10, 0, endCol);
    // corrugation ribs: thin barrel hoops just outside the shell (near-only); scale rise proportionally so normals match
    const ribOut = 0.004;
    const ribRise = rise * ((hw + ribOut) / hw);
    detail(f, () => {
      const n = Math.max(3, Math.round((v1 - v0) / 0.14));
      for (let i = 1; i < n; i++) {
        const vk = v0 + (i * (v1 - v0)) / n;
        f.barrelV(s, uc - hw - ribOut, uc + hw + ribOut, vk - 0.004, vk + 0.004, yb, ribRise, shade(metal, 0.84), 10);
      }
      f.cyl(m, uc + hw * 0.4, yb + rise * 0.8, v0 + 0.08, 0.008, 0.07, P.steelDark, 5);
    });
    // street end wall: sliding door + two small windows inside the arch
    f.face(s, uc, v1, 0, 1, -hw * 0.5, hw * 0.5, y0, y0 + rise * 0.62, wc(P.door), 0, 0.004);
    detail(f, () => f.face(s, uc, v1, 0, 1, -hw * 0.5, hw * 0.5, y0 + rise * 0.62, y0 + rise * 0.62 + 0.006, P.steelDark, 0, 0.006));
    for (const sgn of [-1, 1]) {
      const on = lit > 0 && ((seed + h * 3 + (sgn > 0 ? 1 : 0)) & 3) !== 0;
      const t0 = sgn * hw * 0.62, t1 = sgn * hw * 0.82;
      f.face(on ? f.b.g : s, uc, v1, 0, 1, Math.min(t0, t1), Math.max(t0, t1), yb + 0.03, yb + 0.07, WIN_DAY, on ? 2.65 : 0, 0.004);
    }
  }
  if (huts === 1) {
    // lean-to work bay on the +u side: steel posts and a flat roof, car on blocks underneath
    const uc = centres[0];
    const lu0 = uc + hw + 0.004, lu1 = Math.min(hu - 0.05, lu0 + 0.16), lv0 = v0 + 0.06, lv1 = v1 - 0.04;
    if (lu1 - lu0 > 0.08) {
      f.rbox(s, lu0, lv0, lu1, lv1, y0 + 0.1, 0.008, wc(shade(metal, 0.8)));
      detail(f, () => {
        for (const pv of [lv0 + 0.01, lv1 - 0.01]) f.box(m, lu1 - 0.01, y0, pv, 0.008, 0.1, 0.008, P.steelDark);
      });
      if (!boarded) {
        car(f, (lu0 + lu1) / 2, (lv0 + lv1) / 2, false, wc(pick(P.cars, r(535))), y0 + 0.006);
        detail(f, () => {
          for (let k = 0; k < 3; k++) f.cyl(m, lu1 - 0.03, y0 + k * 0.012, lv1 - 0.03, 0.016, 0.011, rgb('#222326'), 8);
        });
      }
    }
  }
  if (!boarded) {
    cargoCrates(f, -hu + 0.1, hv - 0.08, y0, seed, { count: 3, scale: 0.6, barrels: true });
    car(f, hu - 0.14, hv - 0.07, true, wc(pick(P.cars, r(536))), y0);
  }
  // sign board on two posts by the gate; its lamp stays on at night
  const su = huts === 2 ? 0 : hu - 0.12, sv = hv - 0.035;
  detail(f, () => {
    for (const du of [-0.03, 0.03]) f.box(m, su + du, y0, sv, 0.006, 0.07, 0.006, P.steelDark);
  });
  f.box(s, su, y0 + 0.07, sv, 0.09, 0.03, 0.008, wc(pick(SIGN_COLS, r(537))), { top: shade(P.white, 0.9) });
  if (lit > 0) f.box(f.b.e, su, y0 + 0.104, sv + 0.006, 0.02, 0.006, 0.01, rgb('#fff1c9'), { e: 2.82 });
}

/* ------------------------------------------------------------------------------------------ */
/* Maltings                                                                                    */
/* ------------------------------------------------------------------------------------------ */
const MALT_BRICK: RGB[] = ['#b0704c', '#a4603f', '#c48a5c', '#9a5638'].map(rgb);
const COWL_WHITE = rgb('#ece6d8');

/**
 * Brick maltings: a long, low-ceilinged malting-floor block with rows of small shuttered windows and a
 * timber hoist lucam on the street face, ending in one or two square kilns with steep pyramid roofs topped
 * by white louvred cowls (the kiln breathes a wisp of steam while it is working).
 */
export function buildMaltings(lot: Lot): void {
  const { f, s, boarded, lit, wc, seed } = ctx(lot, 59);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 2 ? P.paving : rgb('#897c6c')), 0, 0.008);
  yardDress(lot, true);
  const y0 = 0.008;
  const u0 = -hu + 0.07, u1 = hu - 0.07;
  const K = Math.min(0.3, (u1 - u0) * 0.36);
  const depth = K - 0.024;
  const v1 = Math.min(hv - 0.16, depth / 2 + 0.06), v0 = v1 - depth;
  const kilns = u1 - u0 >= 1.4 ? 2 : 1;
  const uK = u1 - kilns * K;
  const brick = wc(tintCol(lot, pick(MALT_BRICK, r(541)), 542, 0.9));
  const slate = wc(r(543) < 0.6 ? P.slate : P.terracottaDark);
  const shutter = wc(pick([rgb('#e9e4d6'), rgb('#3f5f4a'), rgb('#7a5a3c')], r(544)));
  const fh = FLOOR_H * 0.82;
  const floors = 3 + (lot.level >= 3 ? 1 : 0);
  const H = floors * fh;

  const base = plinth(f, u0, v0, uK, v1, y0, 0.024, wc(shade(P.limestone[3], 0.85)), 0.005);
  f.rbox(s, u0, v0, uK, v1, base, H, brick);
  for (const d of [0, 2, 3]) {
    const width = d === 3 ? v1 - v0 : uK - u0;
    windowRows(f, u0, v0, uK, v1, d, rowYs(base, floors, fh, 0.02), seed + d, { bays: Math.max(2, Math.round(width / 0.07)), wFrac: 0.42, winH: fh * 0.46, col: shutter, lit: lit * 0.5 });
  }
  const eaveY = base + H;
  pitchedRoof(f, u0, v0, uK, v1, eaveY, depth * 0.42, slate, { kind: 'gable', ridgeU: true, overhang: 0.014, gableWall: brick, trim: shade(brick, 0.75) });

  // timber hoist lucam breaking the eaves, loading doors stacked beneath it
  const lu = (u0 + uK) / 2;
  if (uK - u0 > 0.2) {
    const lucam = wc(shade(P.woodLight, 0.9));
    const ly0 = eaveY - fh * 0.9, lh = fh * 1.25;
    f.rbox(s, lu - 0.04, v1 - 0.01, lu + 0.04, v1 + 0.05, ly0, lh, lucam);
    pitchedRoof(f, lu - 0.04, v1 - 0.01, lu + 0.04, v1 + 0.05, ly0 + lh, 0.045, slate, { kind: 'gable', ridgeU: false, overhang: 0.008, gableWall: lucam });
    f.face(s, lu, v1 + 0.05, 0, 1, -0.025, 0.025, ly0 + 0.01, ly0 + fh * 0.8, wc(P.door), 0, 0.004);
    for (let k = 0; k < floors - 1; k++) {
      const yb = base + k * fh;
      f.face(s, lu, v1, 0, 1, -0.026, 0.026, yb + 0.008, yb + fh * 0.78, wc(P.timber), 0, 0.007);
    }
  }

  // kilns: square brick towers with steep pyramid roofs and louvred cowls
  const kH = H + fh * 0.5;
  const kv0 = (v0 + v1) / 2 - K / 2, kv1 = (v0 + v1) / 2 + K / 2;
  const kilnBrick = shade(brick, 0.93);
  for (let k = 0; k < kilns; k++) {
    const ku0 = uK + k * K - 0.006, ku1 = uK + (k + 1) * K;
    const ku = (ku0 + ku1) / 2, kv = (kv0 + kv1) / 2;
    f.rbox(s, ku0, kv0, ku1, kv1, y0, base - y0 + kH, kilnBrick);
    f.rbox(s, ku0 - 0.006, kv0 - 0.006, ku1 + 0.006, kv1 + 0.006, base + kH - 0.014, 0.012, shade(brick, 0.78));
    windowRows(f, ku0, kv0, ku1, kv1, 0, [base + fh + 0.02], seed + 30 + k, { bays: 1, wFrac: 0.3, winH: fh * 0.5, col: shutter, lit: lit * 0.4, noFloors: true });
    f.face(s, ku, kv1, 0, 1, -0.03, 0.03, y0, y0 + 0.085, wc(P.timber), 0, 0.004);
    const rH = K * 0.62;
    pitchedRoof(f, ku0, kv0, ku1, kv1, base + kH, rH, slate, { kind: 'hip', overhang: 0.012 });
    const ay = base + kH + rH + 0.014;
    const cowl = wc(COWL_WHITE);
    f.box(s, ku, ay - 0.02, kv, 0.05, 0.05, 0.05, cowl, { top: shade(cowl, 0.9) });
    pitchedRoof(f, ku - 0.033, kv - 0.033, ku + 0.033, kv + 0.033, ay + 0.03, 0.032, slate, { kind: 'hip', overhang: 0.006 });
    detail(f, () => {
      for (let d = 0; d < 4; d++) {
        const [nu, nv] = SIDE_N[d];
        for (const yy of [0.0, 0.014, 0.028]) {
          f.face(s, ku + nu * 0.025, kv + nv * 0.025, nu, nv, -0.018, 0.018, ay - 0.012 + yy, ay - 0.006 + yy, rgb('#5a5650'), 0, 0.003);
        }
      }
    });
    if (!boarded && era <= 3 && r(545 + k) < 0.5) plume(f, ku, ay + 0.075, kv, 0.022, 2, rgb('#f1efe9'));
  }

  detail(f, () => {
    // back door and drainpipes on the malting floors, straw bales from the harvest
    const back = wallRef(u0, v0, uK, v1, 2);
    wallDoor(f, back, -back.w * 0.3, base, 0.07, wc(P.door), wc(P.limestone[2]));
    for (const t of [-back.w / 2 + 0.014, back.w / 2 - 0.014]) wallDownpipe(f, back, t, base, eaveY, wc(P.steelDark));
    if (!boarded) for (let k = 0; k < 3; k++) propBale(f, u0 + 0.19 + k * 0.047, hv - 0.075, y0, false);
  });
  // yard: sacks and barrels, a lorry in the motor age
  if (!boarded) {
    cargoCrates(f, u0 + 0.1, hv - 0.08, y0, seed, { count: 3, scale: 0.7, barrels: era <= 3 });
    if (era >= 4) lorry(f, u1 - 0.16, hv - 0.07, y0, true, wc(P.white), wc(P.red));
    lampPost(f, lu + 0.09, hv - 0.05, y0, 0.085, lit > 0);
  }
  yardMast(f, -hu + 0.045, hv - 0.045, y0, 0.16, lit);
}

/* ------------------------------------------------------------------------------------------ */
/* Bonded dock warehouse                                                                       */
/* ------------------------------------------------------------------------------------------ */
const BOND_BRICK: RGB[] = ['#8e3f2f', '#a65a3e', '#b89a62', '#7d4a3a', '#9c4a36'].map(rgb);
const BOND_IRON: RGB[] = ['#7a3530', '#485058', '#486a56'].map(rgb);

/**
 * Early-Victorian bonded dock warehouse (after Liverpool's Albert Dock): massive brick upper floors with small
 * windows carried over the quay apron on squat cast-iron Doric columns, arched doors in the recessed ground
 * storey, a central stack of loophole loading doors under a timber hoist jib, and a low hipped slate roof.
 * The apron has a rail line, bollards and barrels.
 */
export function buildBondedWarehouse(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 61);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, 0.008);
  const y0 = 0.008;
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.07, v1 = hv - 0.13;
  const brick = wc(tintCol(lot, pick(BOND_BRICK, r(551)), 552, 0.85));
  const iron = wc(pick(BOND_IRON, r(553)));
  const stone = wc(P.limestone[1]);
  const floors = Math.min(6, 4 + (lot.level >= 3 ? 1 : 0) + (r(554) < 0.35 ? 1 : 0));
  const gH = FLOOR_H * 1.35;
  const fh = FLOOR_H * 0.92;
  const arcD = 0.065;
  const yU = y0 + gH;
  const Hup = (floors - 1) * fh;
  const wallTop = yU + Hup;

  // recessed ground storey + solid end piers, then the upper block carried over the colonnade
  f.rbox(s, u0, v0, u1, v1 - arcD, y0, gH, shade(brick, 0.9));
  for (const [a, b] of [[u0, u0 + 0.03], [u1 - 0.03, u1]]) f.rbox(s, a, v1 - arcD, b, v1, y0, gH, brick);
  f.rbox(s, u0, v0, u1, v1, yU, Hup, brick, { top: shade(brick, 0.7) });
  f.quad(s, [u0 + 0.03, yU, v1 - arcD], [u1 - 0.03, yU, v1 - arcD], [u1 - 0.03, yU, v1], [u0 + 0.03, yU, v1], shade(brick, 0.6));
  // stone string course at the first floor
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, yU - 0.004, 0.01, stone);

  // squat cast-iron Doric columns along the front, arched doors in the recessed wall between them
  const span = u1 - u0 - 0.06;
  const n = Math.max(3, Math.round(span / 0.1));
  const step = span / n;
  for (let i = 0; i <= n; i++) {
    const cu = u0 + 0.03 + i * step;
    if (i > 0 && i < n) {
      f.cyl(m, cu, y0, v1 - 0.022, 0.014, gH - 0.016, iron, 8);
      f.box(m, cu, y0 + gH - 0.016, v1 - 0.022, 0.034, 0.012, 0.034, iron);
      detail(f, () => f.box(m, cu, y0, v1 - 0.022, 0.032, 0.01, 0.032, shade(iron, 0.85)));
    }
    if (i < n) {
      const tc = cu + step / 2;
      const on = lit > 0 && ((seed + i) % 3) === 0;
      archFace(f, on ? f.b.g : s, 0, v1 - arcD, 0, 1, tc, step * 0.34, y0, y0 + gH * 0.82, on ? rgb('#4b4036') : wc(rgb('#2b2522')), on ? 2.75 : 0, 0.004);
    }
  }

  // small windows on the upper floors, all four sides
  const ys = rowYs(yU, floors - 1, fh, 0.022);
  for (const d of [0, 1, 2, 3]) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, ys, seed + d, { bays: Math.max(3, Math.round(width / 0.095)), wFrac: 0.42, winH: fh * 0.5, lit, sill: stone });
  }
  detail(f, () => {
    // ground-storey side and back walls: cart doors, barred windows and iron rainwater pipes
    for (const d of [1, 2, 3]) {
      const wall = wallRef(u0, v0, u1, v1 - arcD, d);
      wallDoor(f, wall, d === 2 ? wall.w * 0.22 : 0, y0, gH * 0.68, wc(P.timber), stone);
      wallWindows(f, wall, d === 2 ? 3 : 2, y0 + gH * 0.42, 0.034, 0.038, stone, d === 2 ? 0.22 : 0.02);
    }
    for (const d of [1, 3]) {
      const wall = wallRef(u0, v0, u1, v1, d);
      wallDownpipe(f, wall, -wall.w / 2 + 0.012, y0, wallTop, iron);
    }
    if (!boarded) propStock(f, 0.04, -hv + 0.044, y0, 0.18, wc(P.woodLight));
  });
  // loophole loading doors with stone surrounds stacked up the centre of the front
  const doorCol = wc(pick([rgb('#3f5f4a'), rgb('#6e2a26'), P.timber], r(555)));
  for (const y of ys) {
    f.face(s, 0, v1, 0, 1, -0.036, 0.036, y - 0.006, y + fh * 0.78, stone, 0, 0.0068);
    f.face(s, 0, v1, 0, 1, -0.028, 0.028, y, y + fh * 0.74, doorCol, 0, 0.0085);
  }
  // timber hoist jib at the top of the loophole stack, chain and a hanging bale (near-only)
  const jy = wallTop - 0.035;
  f.box(s, 0, jy, v1 + 0.035, 0.03, 0.03, 0.07, wc(P.timber));
  detail(f, () => {
    f.box(m, 0, jy - 0.09, v1 + 0.06, 0.003, 0.09, 0.003, P.steelDark);
    if (!boarded) f.box(s, 0, jy - 0.12, v1 + 0.06, 0.03, 0.03, 0.03, wc(P.woodLight));
  });
  const topY = cornice(f, u0, v0, u1, v1, wallTop, stone, 0.012, 0.018);
  const bRoofH = Math.min(0.045, (v1 - v0) * 0.09);
  pitchedRoof(f, u0, v0, u1, v1, topY, bRoofH, wc(P.slate), { kind: 'hip', overhang: 0.016, trim: shade(stone, 0.85) });
  detail(f, () => {
    // roof skylight monitor & brick chimneys + rail buffer stop on quay apron
    if (u1 - u0 > 0.38) {
      f.rbox(f.b.g, -0.1, (v0 + v1) * 0.5 - 0.02, 0.1, (v0 + v1) * 0.5 + 0.02, topY + bRoofH - 0.004, 0.018, WIN_DAY, lit > 0 ? { e: 2.5 } : {});
    }
    for (const cu of [u0 + 0.12, u1 - 0.12]) f.box(s, cu, topY + 0.01, v0 + 0.08, 0.036, 0.06, 0.036, brick, { top: stone });
    f.box(m, hu - 0.055, y0, hv - 0.06, 0.018, 0.022, 0.04, P.steelDark);
  });

  // steady gas lanterns on the two end piers with scroll brackets (e = 2.82, visible from far away)
  if (lit > 0) {
    for (const pu of [u0 + 0.015, u1 - 0.015]) {
      detail(f, () => f.box(m, pu, y0 + gH * 0.62 - 0.008, v1 + 0.005, 0.008, 0.008, 0.012, iron));
      f.box(f.b.e, pu, y0 + gH * 0.62, v1 + 0.009, 0.014, 0.02, 0.012, rgb('#ffe3a3'), { e: 2.82 });
    }
  }

  // quay apron: rail line, bollards, barrels, lamp
  detail(f, () => {
    for (const dv of [-0.012, 0.012]) f.box(m, 0, y0, hv - 0.06 + dv, 2 * hu - 0.08, 0.004, 0.005, P.steel);
    for (let k = 0; k < 9; k++) f.box(s, -hu + 0.08 + k * ((2 * hu - 0.16) / 8), y0, hv - 0.06, 0.012, 0.002, 0.04, wc(P.timber));
  });
  for (const su of [-hu + 0.12, hu - 0.12]) mooringBollard(f, su, hv - 0.032, y0, 1);
  if (!boarded) {
    cargoCrates(f, u0 + 0.12, hv - 0.105, y0, seed, { count: 3, scale: 0.72, barrels: true });
    lampPost(f, u1 - 0.06, hv - 0.1, y0, 0.085, lit > 0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Tank farm                                                                                   */
/* ------------------------------------------------------------------------------------------ */
const TANK_COLS: RGB[] = ['#eceae4', '#d9dcdc', '#c9cfc6', '#e6e0cf'].map(rgb);

/**
 * Port fuel / chemical depot: white storage tanks with shallow cone roofs and company bands inside a concrete
 * bund wall, ladder cages, a pipe rack to a covered tanker loading gantry, a control hut and yard floodlights.
 */
export function buildTankFarm(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 67);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, 0.008);
  fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.032, wc(P.steelDark), 0.2, 0.008);
  const y0 = 0.008;
  const bu0 = -hu + 0.07, bu1 = hu - 0.07, bv0 = -hv + 0.07, bv1 = hv - 0.26;
  const bund = wc(P.concrete[1]);
  const bt = 0.012, bh = 0.03;
  f.rbox(s, bu0 + 0.006, bv0 + 0.006, bu1 - 0.006, bv1 - 0.006, y0, 0.004, wc(P.gravel));
  f.rbox(s, bu0, bv0, bu1, bv0 + bt, y0, bh, bund);
  f.rbox(s, bu0, bv1 - bt, bu1, bv1, y0, bh, bund);
  f.rbox(s, bu0, bv0 + bt, bu0 + bt, bv1 - bt, y0, bh, bund);
  f.rbox(s, bu1 - bt, bv0 + bt, bu1, bv1 - bt, y0, bh, bund);

  const tankCol = wc(tintCol(lot, pick(TANK_COLS, r(561)), 562, 0.5));
  const band = wc(pick(SIGN_COLS, r(563)));
  // a few big tanks rather than a tray of small ones: the radius grows with the lot (1x1: 2 tanks, 2x2: ~6)
  const R = Math.min(0.16 + 0.05 * (lot.w * lot.h - 1), 0.26, (bu1 - bu0 - 0.08) / 4, (bv1 - bv0 - 0.06) / 2);
  const cols = Math.max(1, Math.floor((bu1 - bu0 - 0.04) / (2 * R + 0.04)));
  const rows = Math.max(1, Math.floor((bv1 - bv0 - 0.04) / (2 * R + 0.06)));
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const tu = bu0 + ((j + 0.5) * (bu1 - bu0)) / cols;
      const tv = bv0 + ((i + 0.5) * (bv1 - bv0)) / rows;
      const th = R * (1.2 + r(564 + i * 4 + j) * 0.5);
      f.cyl(s, tu, y0 + 0.004, tv, R, th, tankCol, 12, R, shade(tankCol, 0.92));
      f.cyl(s, tu, y0 + 0.004 + th, tv, R, R * 0.18, shade(tankCol, 0.96), 12, R * 0.12, shade(tankCol, 0.9));
      f.cyl(s, tu, y0 + 0.004 + th * 0.6, tv, R + 0.003, 0.03, band, 12);
      // ladder cage, roof perimeter handrail ring, dual breathers & riser pipe (near-only)
      detail(f, () => {
        f.box(m, tu + R + 0.008, y0 + 0.004, tv, 0.008, th, 0.016, P.steelDark);
        f.cyl(m, tu, y0 + 0.004 + th + R * 0.18, tv, 0.008, 0.02, P.steel, 5);
        f.cyl(m, tu - R * 0.35, y0 + 0.004 + th + R * 0.1, tv, 0.006, 0.018, P.steelDark, 5);
        f.cyl(m, tu, y0 + 0.004 + th + 0.012, tv, R * 0.94, 0.006, P.steelDark, 10);
      });
    }
  }

  // pipe rack from the bund to the loading gantry + manifold valves & gantry loading arms
  const gv0 = hv - 0.2, gv1 = hv - 0.06;
  for (const pu of [-0.03, 0.0, 0.03]) f.hcylV(m, bv0 + 0.1, gv0 + 0.04, pu, y0 + 0.05, 0.007, pu === 0 ? P.steel : P.steelDark, 6, false);
  detail(f, () => {
    for (let k = 0; k < 3; k++) {
      const pv = bv0 + 0.1 + (k * (gv0 + 0.04 - bv0 - 0.1)) / 2;
      f.box(m, 0, y0, pv, 0.09, 0.044, 0.008, P.steelDark);
    }
    for (const pu of [-0.03, 0.03]) f.cyl(m, pu, y0 + 0.058, bv1 + 0.018, 0.011, 0.006, wc(P.red), 6);
    for (const lu of [-0.05, 0.05]) f.box(m, lu, y0 + 0.068, (gv0 + gv1) * 0.5, 0.008, 0.052, 0.008, P.steelDark);
  });
  // tanker loading gantry: four posts and a canopy, tanker truck underneath
  const gu = 0.16;
  for (const [pu, pv] of [[-gu, gv0], [gu, gv0], [-gu, gv1], [gu, gv1]]) f.box(m, pu, y0, pv, 0.012, 0.12, 0.012, wc(P.steel));
  f.rbox(s, -gu - 0.01, gv0 - 0.01, gu + 0.01, gv1 + 0.01, y0 + 0.12, 0.01, wc(band), { top: shade(P.white, 0.92) });
  if (!boarded) {
    const tv = (gv0 + gv1) / 2;
    f.hcylU(s, -0.1, 0.06, tv, y0 + 0.042, 0.026, wc(P.white), 10);
    f.box(s, 0.09, y0 + 0.008, tv, 0.05, 0.042, 0.045, wc(band));
    f.box(m, -0.01, y0, tv, 0.2, 0.012, 0.032, P.steelDark);
  }
  // control hut at the front corner + rooftop HVAC unit
  const hu0 = -hu + 0.06, hu1 = -hu + 0.17, hv0 = hv - 0.16, hv1 = hv - 0.07;
  f.rbox(s, hu0, hv0, hu1, hv1, y0, FLOOR_H * 0.8, wc(P.modern[1]), { top: wc(P.flatRoof[0]) });
  windowRows(f, hu0, hv0, hu1, hv1, 0, [y0 + 0.02], seed, { bays: 2, wFrac: 0.7, winH: FLOOR_H * 0.4, lit, office: true, noFloors: true });
  detail(f, () => hvac(f, (hu0 + hu1) * 0.5, (hv0 + hv1) * 0.5, y0 + FLOOR_H * 0.8, 0.045, 0.038, 0.02));
  yardMast(f, hu - 0.05, hv - 0.05, y0, 0.22, lit);
  yardMast(f, -hu + 0.05, -hv + 0.05, y0, 0.22, lit);
}

/* ------------------------------------------------------------------------------------------ */
/* Working quay                                                                                */
/* ------------------------------------------------------------------------------------------ */
const TRANSIT_COLS: RGB[] = ['#8d969c', '#5f8f96', '#a4553a', '#cfc6b0', '#4f7396'].map(rgb);
const WAGON_COLS: RGB[] = ['#7a3a2a', '#5a4a3a', '#3f5a6a', '#6b5a3a'].map(rgb);

/**
 * Working port quay: the same seawall coping as the promenade quay, but a concrete apron with a transit shed
 * on the landward side, a rail spur with goods wagons along the berth, a container stack and the harbour
 * crane on the open-water side.
 */
export function buildWorkingQuay(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 89);
  const { hu, hv, waterSides, r } = lot;
  const blockaded = !!lot.t.blockaded;

  // apron inset inside the terrain seawall (±0.500) and coping (±0.512), as in buildQuay
  pad(f, -hu + 0.014, -hv + 0.014, hu - 0.014, hv - 0.014, wc(P.concrete[3]), 0, 0.014);
  const deckY = groundPlaza(f, -hu + 0.075, -hv + 0.075, hu - 0.075, hv - 0.075, 0.014, { col: wc(P.concrete[1]), curb: wc(P.concrete[3]), h: 0.008 });
  const copW = 0.044;
  for (let d = 0; d < 4; d++) {
    if (!waterSides[d]) continue;
    const sU0 = -hu + 0.014, sU1 = hu - 0.014;
    const sV0 = d === 1 || d === 3 ? -hv + 0.014 + (waterSides[2] ? copW : 0) : -hv + 0.014;
    const sV1 = d === 1 || d === 3 ? hv - 0.014 - (waterSides[0] ? copW : 0) : hv - 0.014;
    seawallCoping(f, d, sU0, sV0, sU1, sV1, 0.014, wc(P.concrete[2]), { h: 0.024, w: copW, bollards: true, lamps: false, railings: false, blockaded });
  }

  // berth side: the first open-water side (else any water side, else the front)
  const water = [0, 1, 2, 3].filter((d) => waterSides[d]);
  const open = water.filter((d) => isOpenWaterSide(lot, d));
  const d0 = open[0] ?? water[0] ?? 0;
  const [nu, nv] = SIDE_N[d0];
  const tu = nv, tv = -nu;
  const P2 = (n: number, t: number): [number, number] => [n * nu + t * tu, n * nv + t * tv];
  const half = d0 === 0 || d0 === 2 ? hv : hu;
  const along = d0 === 0 || d0 === 2 ? hu : hv;
  const rect = (nA: number, nB: number, tA: number, tB: number): [number, number, number, number] => {
    const [a0, b0] = P2(nA, tA), [a1, b1] = P2(nB, tB);
    return [Math.min(a0, a1), Math.min(b0, b1), Math.max(a0, a1), Math.max(b0, b1)];
  };

  // transit shed on the landward half: corrugated walls, barrel roof along the quay, roller doors to the berth
  const shN0 = -half + 0.09, shN1 = -0.04, shT0 = -(along - 0.16), shT1 = along - 0.24;
  const [su0, sv0, su1, sv1] = rect(shN0, shN1, shT0, shT1);
  const SH = FLOOR_H * 1.25;
  const metal = wc(tintCol(lot, pick(TRANSIT_COLS, r(571)), 572, 0.85));
  const roofCol = wc(shade(pick(TRANSIT_COLS, r(573)), 0.78));
  f.rbox(s, su0, sv0, su1, sv1, deckY, SH, metal);
  const tAlongU = d0 === 0 || d0 === 2;
  if (tAlongU) f.barrelU(s, su0 - 0.006, su1 + 0.006, sv0 - 0.01, sv1 + 0.01, deckY + SH, 0.07, roofCol, 8, 0, shade(metal, 0.9));
  else f.barrelV(s, su0 - 0.01, su1 + 0.01, sv0 - 0.006, sv1 + 0.006, deckY + SH, 0.07, roofCol, 8, 0, shade(metal, 0.9));
  const [fu, fv] = P2(shN1, (shT0 + shT1) / 2);
  const shLen = shT1 - shT0;
  const doors = Math.max(2, Math.round(shLen / 0.2));
  for (let i = 0; i < doors; i++) {
    const t = -shLen / 2 + ((i + 0.5) * shLen) / doors;
    f.face(s, fu, fv, nu, nv, t - 0.045, t + 0.045, deckY, deckY + 0.08, wc(shade(P.steel, 1.1)), 0, 0.004);
  }
  for (const side of [d0, (d0 + 2) % 4]) {
    windowRows(f, su0, sv0, su1, sv1, side, [deckY + SH * 0.72], seed + side, { bays: Math.max(3, Math.round(shLen / 0.09)), wFrac: 0.7, winH: 0.022, lit: lit * 0.7, noFloors: true });
  }
  // transit shed ridge skylight strip, berth rain canopy & shed number (near-only)
  detail(f, () => {
    const [eu, ev] = P2((shN0 + shN1) / 2, shT0);
    f.face(s, eu, ev, -tu, -tv, -0.04, 0.04, deckY + 0.05, deckY + 0.1, rgb('#f2eadb'), 0, 0.004);
    const [rsu0, rsv0, rsu1, rsv1] = rect((shN0 + shN1) * 0.5 - 0.022, (shN0 + shN1) * 0.5 + 0.022, shT0 + 0.05, shT1 - 0.05);
    f.rbox(f.b.g, rsu0, rsv0, rsu1, rsv1, deckY + SH + 0.068, 0.012, WIN_DAY, lit > 0 ? { e: 2.52 } : {});
    const [cu0, cv0, cu1, cv1] = rect(shN1 + 0.004, shN1 + 0.048, shT0 + 0.02, shT1 - 0.02);
    f.rbox(m, cu0, cv0, cu1, cv1, deckY + 0.086, 0.007, P.steelDark);
  });

  // rail spur along the berth with buffer stops & goods wagons
  const railN = 0.07;
  for (const dn of [-0.015, 0.015]) {
    const [ru, rv] = P2(railN + dn, 0);
    f.box(m, ru, deckY, rv, tAlongU ? 2 * along - 0.12 : 0.005, 0.004, tAlongU ? 0.005 : 2 * along - 0.12, P.steel);
  }
  detail(f, () => {
    const nS = Math.max(6, Math.round((2 * along - 0.14) / 0.05));
    for (let k = 0; k < nS; k++) {
      const [ku, kv] = P2(railN, -along + 0.07 + (k * (2 * along - 0.14)) / (nS - 1));
      f.box(s, ku, deckY - 0.001, kv, tAlongU ? 0.012 : 0.05, 0.002, tAlongU ? 0.05 : 0.012, wc(P.timber));
    }
    for (const bt of [-along + 0.08, along - 0.08]) {
      const [bu, bv] = P2(railN, bt);
      f.box(m, bu, deckY, bv, tAlongU ? 0.018 : 0.044, 0.022, tAlongU ? 0.044 : 0.018, wc(P.yellow));
    }
  });
  if (!boarded) {
    const wagons = 1 + (r(574) < 0.5 ? 1 : 0);
    for (let k = 0; k < wagons; k++) {
      const [wu, wv] = P2(railN, -0.25 + k * 0.16);
      const wcCol = wc(pick(WAGON_COLS, r(575 + k)));
      f.box(s, wu, deckY + 0.012, wv, tAlongU ? 0.13 : 0.045, 0.05, tAlongU ? 0.045 : 0.13, wcCol, { top: shade(wcCol, 1.1) });
      f.box(m, wu, deckY + 0.004, wv, tAlongU ? 0.11 : 0.034, 0.008, tAlongU ? 0.034 : 0.11, P.steelDark);
    }
    // container stack at the far end of the shed
    const [cu, cv] = P2(-half * 0.45, along - 0.12);
    const c1 = wc(pick(P.containers, r(576)));
    container(f, cu, deckY, cv, !tAlongU, c1);
    if (r(577) < 0.6) container(f, cu, deckY + 0.07, cv, !tAlongU, wc(pick(P.containers, r(578))));
    cargoCrates(f, ...P2(0.2, along - 0.16), deckY, seed, { count: 2, scale: 0.65 });
  }

  // harbour crane on the open berth, lamps along the apron
  if (open.length > 0 && !boarded && !blockaded) harbourCrane(lot, d0, deckY);
  if (!boarded) {
    for (const t of [-0.32, 0.32]) {
      const [lu, lv] = P2(0.22, t);
      lampPost(f, lu, lv, deckY, 0.085, lit > 0);
    }
    const [mu, mv] = P2(-half + 0.05, -along + 0.05);
    yardMast(f, mu, mv, deckY, 0.22, lit);
  }

  // open-water extras as on the promenade quay: paired fender pilings with rub-rail and a moored tug
  for (const d of open) {
    if (r(580 + d) > 0.45) {
      const pileCol = wc(rgb('#9c8b6e'));
      for (const t of [-0.26, 0.26]) {
        const pu = d === 1 ? hu + 0.03 : d === 3 ? -hu - 0.03 : t;
        const pv = d === 0 ? hv + 0.03 : d === 2 ? -hv - 0.03 : t;
        timberPiling(f, pu, pv, 0.02, -ELEV_UNIT - 0.16, 0.012, pileCol);
      }
      detail(f, () => {
        const alongD = d === 0 || d === 2;
        const ru = d === 1 ? hu + 0.032 : d === 3 ? -hu - 0.032 : 0;
        const rv = d === 0 ? hv + 0.032 : d === 2 ? -hv - 0.032 : 0;
        f.box(s, ru, -0.02, rv, alongD ? 0.54 : 0.014, 0.016, alongD ? 0.014 : 0.54, shade(pileCol, 0.85));
      });
    }
    if (!boarded && !blockaded && d !== d0 && r(588 + d) > 0.45) {
      const bt = r(592 + d) > 0.5 ? 0.36 : -0.36;
      const bu = d === 1 ? hu + 0.115 : d === 3 ? -hu - 0.115 : bt;
      const bv = d === 0 ? hv + 0.115 : d === 2 ? -hv - 0.115 : bt;
      mooredBoat(f, bu, bv, d === 0 || d === 2, Math.floor(r(596 + d) * 100), boarded);
    }
  }
}
