/**
 * 3D builders for Wave 4 Disaster Preparedness structures (polished after 3-Art-Director review):
 *   1. `early_warning_radar` (1×1, Age II+, hilltops allowed): Fenced gravel compound,
 *      grounded louvered Doppler telemetry shelter with pure-cyan/amber LEDs, taller 4-leg tapered
 *      steel pedestal tower with slender wide-LOD silhouette, smooth `f.ellipsoid` cool-white
 *      Doppler radome with navy equatorial band, catwalk collar beacons, lightning mast, and
 *      pulsing red aviation beacon (`AVIATION_BEACON_EMIS = 12.5` per materials3d.ts).
 *   2. `tsunami_buoy` (1×1, Age II+, open water): Maritime safety-yellow octagonal hull with
 *      slim dark-navy ballast skirt, international-orange hazard band, tethered floating acoustic
 *      pod (de-clipped outside skirt), glossy angled solar panel wings (`f.b.g`), 4-leg quadripod
 *      telemetry mast, VHF whip antenna, proud 4-sided cyan marker collar (`3.65`), and marine
 *      amber beacon (`2.85`) casting real water reflections via `shoreReflect.ts`.
 *   3. `emergency_shelter` (2×2, Age II+, Lv 1–4): Heavy precast concrete blast bunker with true
 *      sloped turf side embankments, grounded buttress ribs, recessed blast-door portal framed by
 *      safety-amber bollards, non-overlapping bold civil-defense cross emblems on plaza & roof,
 *      glossy rooftop solar backup arrays (`f.b.g`), mushroom air-intake blast vents, proud
 *      canopy flood sconces, and pure-cyan illuminated portal header (`3.65`).
 *
 * All 3 builders are wrapped in `keepColours(...)` so city `gradeCol` never tints concrete roofs
 * terracotta/slate or turns the white Doppler radome beige.
 * All `f.box` calls use bottom-anchored `y0` (matching `GeoBatch.box`).
 * Zero emissive vertices whenever `!lot.lit || lot.abandoned || lot.damaged || lot.scorched`.
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import { AVIATION_BEACON_EMIS } from '../materials3d.ts';
import { COOL_LIT, dayGlassTint } from './world/shared.ts';
import {
  detail,
  farOnly,
  keepColours,
  lampPost,
  pad,
  weatherCol,
  type Frame,
  type Lot,
} from './kit.ts';

const EMIS_OFFICE = 0.21;
const EMIS_MARINE = 2.85;
const EMIS_CYAN_PURE = 3.65; // pure cyan hue (above +2.0 orange glow mix in materials3d.ts)
const EMIS_AMBER_PURE = 3.35;
const EMIS_FLOOD = 2.75;
const EMIS_CROSS_WASH = 3.15;

const GLASS_OFF = rgb('#48627a');
const CONCRETE_LIGHT = rgb('#c8ced4');
const CONCRETE_MID = rgb('#9ea6ae');
const CONCRETE_DARK = rgb('#707882');
const GRAVEL = rgb('#9aa09a');
const STEEL_GALV = rgb('#b4bcc4');
const STEEL_DARK = rgb('#626c76');
const RADOME_WHITE = rgb('#eaf2f8'); // cool fiberglass bias counters warm sun
const RADOME_BAND = rgb('#2b4a6f');
const BUOY_YELLOW = rgb('#e7b61b');
const BUOY_ORANGE = rgb('#e26222');
const BUOY_NAVY = rgb('#324458');
const SOLAR_BLUE = rgb('#214068');
const TURF = rgb('#4e7442'); // darker/desaturated so berms separate from meadow grass
const TURF_SLOPE = rgb('#567e49');
const SAFETY_AMBER = rgb('#f0a824');
const CD_BLUE = rgb('#2563a8');
const CD_WHITE = rgb('#eef2f6');
const CYAN_STATUS = rgb('#22e6d0');
const BEACON_RED = rgb('#ef4444');
const LAMP_AMBER = rgb('#ffe19c');
const LAMP_COOL = rgb('#d9edff');
const ASPHALT = rgb('#4a4d52'); // matches road asphalt (kit.ts:127)

function gridActive(lot: Lot): boolean {
  return lot.lit > 0 && !lot.abandoned && !lot.damaged && !lot.scorched;
}

function strut(
  f: Frame,
  bat: Frame['b']['m'],
  a: [number, number, number],
  b: [number, number, number],
  r: number,
  col: RGB
): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  const nx = dx / len, ny = dy / len, nz = dz / len;
  const ref: [number, number, number] = Math.abs(ny) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let ux = ny * ref[2] - nz * ref[1];
  let uy = nz * ref[0] - nx * ref[2];
  let uz = nx * ref[1] - ny * ref[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul; uy /= ul; uz /= ul;
  const vx = ny * uz - nz * uy;
  const vy = nz * ux - nx * uz;
  const vz = nx * uy - ny * ux;
  const c = (p: [number, number, number], su: number, sv: number): [number, number, number] => [
    p[0] + ux * su * r + vx * sv * r,
    p[1] + uy * su * r + vy * sv * r,
    p[2] + uz * su * r + vz * sv * r,
  ];
  const a0 = c(a, -1, -1), a1 = c(a, 1, -1), a2 = c(a, 1, 1), a3 = c(a, -1, 1);
  const b0 = c(b, -1, -1), b1 = c(b, 1, -1), b2 = c(b, 1, 1), b3 = c(b, -1, 1);
  f.quad(bat, a0, a1, b1, b0, shade(col, 0.92));
  f.quad(bat, a1, a2, b2, b1, shade(col, 1.04));
  f.quad(bat, a2, a3, b3, b2, shade(col, 0.86));
  f.quad(bat, a3, a0, b0, b3, shade(col, 0.96));
}

/** Non-overlapping 3-piece civil-defense cross seated at bottom `y0`. */
function drawCdCross(f: Frame, bat: Frame['b']['s'], cz: number, y0: number, span: number, barW: number, h: number, col: RGB, e = 0): void {
  f.box(bat, 0, y0, cz, span, h, barW, col, { e });
  const arm = (span - barW) * 0.5;
  if (arm > 0.005) {
    const off = (barW + arm) * 0.5;
    f.box(bat, 0, y0, cz - off, barW, h, arm, col, { e });
    f.box(bat, 0, y0, cz + off, barW, h, arm, col, { e });
  }
}

function buildEarlyWarningRadar(lot: Lot): void {
  const f = lot.f;
  const { hu, hv } = lot;
  const on = gridActive(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;

  const pu = Math.min(hu - 0.04, 0.43);
  const pv = Math.min(hv - 0.04, 0.43);
  pad(f, -pu, -pv, pu, pv, wc(GRAVEL), 0, 0.02);

  // Grounded corner fence posts + mid/top rails (no floating trough walls)
  detail(f, () => {
    const fH = 0.085;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        f.box(m, sx * pu, 0.02, sz * pv, 0.016, fH, 0.016, wc(STEEL_DARK));
      }
      f.box(m, sx * pu, 0.02, 0, 0.012, fH, 0.012, wc(STEEL_DARK));
      f.box(m, 0, 0.02, sx * pv, 0.012, fH, 0.012, wc(STEEL_DARK));
    }
    for (const ry of [0.056, 0.095]) {
      f.rbox(m, -pu, -pv - 0.004, pu, -pv + 0.004, ry, 0.008, wc(STEEL_GALV));
      f.rbox(m, -pu, pv - 0.004, pu, pv + 0.004, ry, 0.008, wc(STEEL_GALV));
      f.rbox(m, -pu - 0.004, -pv, -pu + 0.004, pv, ry, 0.008, wc(STEEL_GALV));
      f.rbox(m, pu - 0.004, -pv, pu + 0.004, pv, ry, 0.008, wc(STEEL_GALV));
    }
  });

  // Concrete mast pier & front-facing Doppler equipment shelter
  f.rbox(s, -0.20, -0.20, 0.20, 0.20, 0.02, 0.04, wc(CONCRETE_MID), { top: wc(CONCRETE_LIGHT) });
  f.rbox(s, -0.32, 0.22, 0.08, 0.37, 0.02, 0.13, wc(CONCRETE_LIGHT), { top: wc(CONCRETE_MID) });
  f.rbox(s, -0.33, 0.21, 0.09, 0.38, 0.15, 0.016, wc(STEEL_DARK));
  f.rbox(m, 0.12, 0.25, 0.23, 0.34, 0.02, 0.075, wc(STEEL_GALV));
  if (on) {
    // Pure-cyan/amber telemetry indicators facing road frontage (+v)
    f.box(e, -0.21, 0.085, 0.376, 0.068, 0.022, 0.012, CYAN_STATUS, { e: EMIS_CYAN_PURE });
    f.box(e, -0.09, 0.085, 0.376, 0.056, 0.022, 0.012, SAFETY_AMBER, { e: EMIS_AMBER_PURE });
    lampPost(f, 0.30, 0.30, 0.02, 0.13, true);
  }

  // Taller 4-leg tapered galvanized steel pedestal tower
  const yBase = 0.06;
  const yDeck = 0.62;
  const r0 = 0.155;
  const r1 = 0.095;
  const signs: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [su, sv] of signs) {
    strut(f, m, [su * r0, yBase, sv * r0], [su * r1, yDeck, sv * r1], 0.015, wc(STEEL_GALV));
  }
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const [au, av] = signs[i];
      const [bu, bv] = signs[(i + 1) % 4];
      const ym = (yBase + yDeck) * 0.5;
      const rm = (r0 + r1) * 0.5;
      strut(f, m, [au * r0, yBase + 0.03, av * r0], [bu * rm, ym, bv * rm], 0.007, wc(STEEL_DARK));
      strut(f, m, [bu * r0, yBase + 0.03, bv * r0], [au * rm, ym, av * rm], 0.007, wc(STEEL_DARK));
      strut(f, m, [au * rm, ym, av * rm], [bu * r1, yDeck - 0.02, bv * r1], 0.007, wc(STEEL_DARK));
      strut(f, m, [bu * rm, ym, bv * rm], [au * r1, yDeck - 0.02, av * r1], 0.007, wc(STEEL_DARK));
    }
  });
  farOnly(f, () => {
    f.cyl(m, 0, yBase, 0, 0.095, yDeck - yBase, wc(STEEL_DARK), 8, 0.072, wc(STEEL_GALV));
  });

  // Slender service catwalk grating collar & mounting throat
  f.cyl(s, 0, yDeck, 0, 0.215, 0.028, wc(CONCRETE_MID), 12, 0.215, wc(CONCRETE_LIGHT));
  f.cyl(m, 0, yDeck + 0.028, 0, 0.222, 0.010, wc(SAFETY_AMBER), 12, 0.222, wc(SAFETY_AMBER));
  f.cyl(m, 0, yDeck + 0.028, 0, 0.125, 0.055, wc(STEEL_DARK), 12, 0.14, wc(STEEL_DARK));

  // Smooth cool-white spherical Doppler radome (`f.ellipsoid`) + navy equatorial collar band
  const ycDome = yDeck + 0.265;
  const rDome = 0.228;
  f.ellipsoid(s, 0, ycDome, 0, rDome, 0.215, rDome, wc(RADOME_WHITE), 12, 6);
  f.cyl(m, 0, ycDome - 0.012, 0, rDome + 0.006, 0.024, wc(RADOME_BAND), 12, rDome + 0.006, wc(RADOME_BAND));

  // Non-culled catwalk night marker beacons (visible at wide night zoom)
  if (on) {
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      f.box(e, Math.cos(ang) * 0.21, yDeck + 0.036, Math.sin(ang) * 0.21, 0.028, 0.022, 0.028, CYAN_STATUS, { e: EMIS_CYAN_PURE });
    }
  }

  // Lightning finial & aviation warning beacon
  const yFin = ycDome + 0.205;
  f.cyl(m, 0, yFin, 0, 0.012, 0.14, wc(STEEL_GALV), 6, 0.006, wc(STEEL_GALV));
  f.cyl(m, 0, yFin + 0.13, 0, 0.026, 0.018, wc(STEEL_DARK), 8, 0.026, wc(STEEL_DARK));
  if (on) {
    f.cyl(e, 0, yFin + 0.148, 0, 0.034, 0.048, BEACON_RED, 8, 0.024, BEACON_RED, AVIATION_BEACON_EMIS);
  } else {
    f.cyl(m, 0, yFin + 0.148, 0, 0.028, 0.042, wc(rgb('#783030')), 8, 0.022, wc(rgb('#783030')));
  }
}

function buildTsunamiBuoy(lot: Lot): void {
  const f = lot.f;
  const on = gridActive(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const g = f.b.g;

  // Slim dark-navy ballast skirt resting cleanly at waterline (y >= 0.0 per grounding invariant)
  f.cyl(m, 0, 0.0, 0, 0.285, 0.052, wc(BUOY_NAVY), 8, 0.275, wc(BUOY_NAVY));
  // Maritime safety-yellow octagonal discus hull
  f.cyl(s, 0, 0.04, 0, 0.275, 0.105, wc(BUOY_YELLOW), 8, 0.255, wc(BUOY_YELLOW));
  // International-orange hazard band + crisp white upper fender rim
  f.cyl(m, 0, 0.10, 0, 0.274, 0.032, wc(BUOY_ORANGE), 8, 0.268, wc(BUOY_ORANGE));
  f.cyl(s, 0, 0.145, 0, 0.22, 0.028, wc(CD_WHITE), 8, 0.195, wc(CD_WHITE));

  // Tethered floating acoustic pod clearly OUTSIDE the ballast skirt (no clipping) + dark skirt collar
  strut(f, m, [0.22, 0.038, 0.11], [0.34, 0.032, 0.165], 0.010, wc(STEEL_DARK));
  f.cyl(m, 0.39, 0.0, 0.19, 0.056, 0.018, wc(BUOY_NAVY), 8, 0.054, wc(BUOY_NAVY));
  f.cyl(s, 0.39, 0.016, 0.19, 0.048, 0.046, wc(BUOY_ORANGE), 8, 0.042, wc(BUOY_ORANGE));

  // 4-leg quadripod steel tower
  const y0 = 0.168;
  const yTop = 0.56;
  const signs: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [su, sv] of signs) {
    strut(f, m, [su * 0.125, y0, sv * 0.125], [su * 0.052, yTop, sv * 0.052], 0.013, wc(STEEL_GALV));
  }
  f.cyl(m, 0, 0.36, 0, 0.105, 0.018, wc(STEEL_DARK), 8, 0.105, wc(STEEL_DARK));

  // Dual glossy solar array wings (`f.b.g` for sky sheen, clean offset from frame)
  for (const sgn of [-1, 1]) {
    strut(f, m, [sgn * 0.08, 0.34, 0], [sgn * 0.16, 0.39, 0], 0.008, wc(STEEL_DARK));
    f.box(m, sgn * 0.165, 0.382, 0.0, 0.132, 0.014, 0.175, wc(STEEL_DARK));
    f.box(g, sgn * 0.165, 0.402, 0.0, 0.116, 0.006, 0.155, wc(SOLAR_BLUE));
  }

  // Telemetry dome + VHF whip antenna + amber marine warning beacon & 4-sided cyan ring
  f.cyl(s, 0, yTop, 0, 0.098, 0.072, wc(CD_WHITE), 8, 0.09, wc(CD_WHITE));
  f.cyl(m, 0, yTop + 0.072, 0, 0.075, 0.022, wc(BUOY_ORANGE), 8, 0.075, wc(BUOY_ORANGE));
  f.cyl(m, 0.036, yTop + 0.088, -0.036, 0.008, 0.24, wc(STEEL_GALV), 6, 0.004, wc(STEEL_GALV));
  if (on) {
    f.cyl(e, 0, yTop + 0.096, 0, 0.048, 0.060, LAMP_AMBER, 8, 0.036, LAMP_AMBER, EMIS_MARINE);
    // Proud 360° cyan telemetry collar above orange hazard band (visible from all angles)
    f.cyl(e, 0, 0.132, 0, 0.284, 0.016, CYAN_STATUS, 8, 0.284, CYAN_STATUS, EMIS_CYAN_PURE);
  } else {
    f.cyl(m, 0, yTop + 0.096, 0, 0.042, 0.05, wc(rgb('#78603a')), 8, 0.034, wc(rgb('#78603a')));
  }
}

function buildEmergencyShelter(lot: Lot): void {
  const f = lot.f;
  const { hu, hv } = lot;
  const on = gridActive(lot);
  const lv = Math.max(1, Math.min(4, Math.round(lot.level || 1)));
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const g = f.b.g;

  const pu = Math.min(hu - 0.03, 0.94);
  const pv = Math.min(hv - 0.03, 0.94);
  pad(f, -pu, -pv, pu, pv, wc(ASPHALT), 0, 0.02);

  // Forecourt concrete muster plaza (+v side), grounded safety stripes, bold non-overlapping CD emblem
  f.rbox(s, -pu + 0.04, 0.30, pu - 0.04, pv - 0.04, 0.02, 0.022, wc(CONCRETE_LIGHT), { top: wc(CONCRETE_LIGHT) });
  for (const sx of [-0.62, 0.62]) {
    f.box(s, sx, 0.042, 0.60, 0.22, 0.006, 0.04, wc(SAFETY_AMBER));
    f.box(s, sx, 0.042, 0.72, 0.22, 0.006, 0.04, wc(SAFETY_AMBER));
  }
  f.cyl(s, 0, 0.042, 0.64, 0.21, 0.010, wc(CD_BLUE), 16, 0.21, wc(CD_BLUE));
  drawCdCross(f, s, 0.64, 0.052, 0.28, 0.088, 0.008, wc(CD_WHITE));

  // Main reinforced precast concrete blast bunker body (bottom y0 = 0.02)
  const hMain = 0.28 + (lv - 1) * 0.045;
  const bu = 0.66;
  const bv0 = -0.78;
  const bv1 = 0.24;
  f.rbox(s, -bu, bv0, bu, bv1, 0.02, hMain, wc(CONCRETE_MID), { top: wc(CONCRETE_LIGHT) });
  // Beveled parapet roof rim
  f.rbox(s, -bu - 0.02, bv0 - 0.02, bu + 0.02, bv1 + 0.02, 0.02 + hMain, 0.04, wc(CONCRETE_DARK), { top: wc(CONCRETE_MID) });

  // True sloped green turf earth embankments along East/West flanks (grounded cleanly at y = 0.02)
  const bermTopY = 0.02 + hMain * 0.72;
  const bOut = pu - 0.05;
  for (const sgn of [-1, 1]) {
    const xIn = sgn * bu;
    const xOut = sgn * bOut;
    if (sgn < 0) {
      f.quad(s, [xOut, 0.02, bv1], [xIn, bermTopY, bv1], [xIn, bermTopY, bv0], [xOut, 0.02, bv0], wc(TURF_SLOPE));
      f.tri(s, [xOut, 0.02, bv1], [xIn, 0.02, bv1], [xIn, bermTopY, bv1], wc(TURF));
      f.tri(s, [xOut, 0.02, bv0], [xIn, bermTopY, bv0], [xIn, 0.02, bv0], wc(TURF));
    } else {
      f.quad(s, [xIn, bermTopY, bv1], [xOut, 0.02, bv1], [xOut, 0.02, bv0], [xIn, bermTopY, bv0], wc(TURF_SLOPE));
      f.tri(s, [xIn, 0.02, bv1], [xOut, 0.02, bv1], [xIn, bermTopY, bv1], wc(TURF));
      f.tri(s, [xIn, bermTopY, bv0], [xOut, 0.02, bv0], [xIn, 0.02, bv0], wc(TURF));
    }
    // Grounded concrete buttress fins tucked below parapet rim (no roof spikes)
    for (const rv of [-0.56, -0.02]) {
      f.box(s, sgn * (bu + 0.015), 0.02, rv, 0.036, hMain, 0.068, wc(CONCRETE_DARK));
    }
  }

  // Heavy recessed blast-door entrance portal grounded at y0 = 0.02..0.26
  f.rbox(s, -0.35, 0.20, 0.35, 0.38, 0.02, 0.24, wc(CONCRETE_DARK), { top: wc(CONCRETE_MID) });
  // Ground-level safety-amber bollards flanking portal entrance
  for (const bx of [-0.30, 0.30]) {
    f.box(s, bx, 0.042, 0.43, 0.056, 0.115, 0.056, wc(SAFETY_AMBER));
  }
  // Grounded steel blast door seated under canopy brow (y = 0.042..0.225)
  f.box(s, 0, 0.042, 0.382, 0.26, 0.182, 0.024, wc(STEEL_DARK));
  f.box(s, 0, 0.042, 0.396, 0.022, 0.182, 0.016, wc(SAFETY_AMBER));
  // Entry canopy brow + cool-lit grounded vestibule sidelights
  f.rbox(s, -0.39, 0.34, 0.39, 0.49, 0.236, 0.032, wc(STEEL_DARK), { top: wc(STEEL_GALV) });
  const glz = dayGlassTint(GLASS_OFF, COOL_LIT, on, 0.15);
  for (const sx of [-0.21, 0.21]) {
    f.box(g, sx, 0.06, 0.386, 0.10, 0.13, 0.014, glz, { e: on ? EMIS_OFFICE : 0 });
  }

  // Bold non-overlapping rooftop civil-defense cross emblem
  const yRoof = 0.06 + hMain;
  f.cyl(s, 0, yRoof, -0.26, 0.30, 0.016, wc(CD_BLUE), 16, 0.30, wc(CD_BLUE));
  drawCdCross(f, s, -0.26, yRoof + 0.016, 0.40, 0.125, 0.010, wc(CD_WHITE), on ? 0.0 : 0);

  // Dual heavy mushroom air-intake blast vents
  for (const sx of [-0.46, 0.46]) {
    f.cyl(m, sx, yRoof, -0.58, 0.072, 0.085, wc(STEEL_DARK), 8, 0.072, wc(STEEL_DARK));
    f.cyl(s, sx, yRoof + 0.08, -0.58, 0.115, 0.036, wc(STEEL_GALV), 10, 0.085, wc(CONCRETE_LIGHT));
  }
  // Grounded rooftop glossy solar backup array banks (`f.b.g` panels separated cleanly above frame)
  for (const sx of [-0.46, 0.46]) {
    f.box(m, sx, yRoof, -0.02, 0.26, 0.026, 0.24, wc(STEEL_DARK));
    f.box(g, sx, yRoof + 0.032, -0.02, 0.23, 0.010, 0.21, wc(SOLAR_BLUE));
  }

  // Level progression: Lv 2+ emergency comms mast; Lv 3+ observation cupola; Lv 4 dual air-scrubber stacks
  if (lv >= 2) {
    f.cyl(m, -0.50, yRoof, -0.28, 0.022, 0.32, wc(STEEL_GALV), 6, 0.014, wc(STEEL_GALV));
  }
  if (lv >= 3) {
    f.rbox(s, -0.22, -0.74, 0.22, -0.50, yRoof, 0.13, wc(CONCRETE_MID), { top: wc(CONCRETE_LIGHT) });
    f.box(g, 0, yRoof + 0.055, -0.495, 0.32, 0.05, 0.012, glz, { e: on ? EMIS_OFFICE : 0 });
  }
  if (lv >= 4) {
    for (const sx of [-0.30, 0.30]) {
      f.cyl(m, sx, yRoof, -0.66, 0.045, 0.18, wc(STEEL_GALV), 8, 0.04, wc(STEEL_DARK));
    }
  }

  if (on) {
    // Proud pure-cyan illuminated portal header & canopy brow sconces (never occluded under canopy!)
    f.box(e, 0, 0.252, 0.494, 0.52, 0.036, 0.018, CYAN_STATUS, { e: EMIS_CYAN_PURE });
    f.box(e, -0.32, 0.242, 0.486, 0.072, 0.024, 0.026, LAMP_COOL, { e: EMIS_FLOOD });
    f.box(e, 0.32, 0.242, 0.486, 0.072, 0.024, 0.026, LAMP_COOL, { e: EMIS_FLOOD });
    // Subtle cyan safety rim markers around rooftop civil-defense emblem for crisp night silhouette
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      f.box(e, Math.cos(ang) * 0.295, yRoof + 0.018, -0.26 + Math.sin(ang) * 0.295, 0.04, 0.016, 0.04, CYAN_STATUS, { e: EMIS_CROSS_WASH });
    }
    if (lv >= 2) {
      f.cyl(e, -0.50, yRoof + 0.32, -0.28, 0.026, 0.036, BEACON_RED, 8, 0.02, BEACON_RED, AVIATION_BEACON_EMIS);
    }
    lampPost(f, -0.78, 0.78, 0.02, 0.16, true);
    lampPost(f, 0.78, 0.78, 0.02, 0.16, true);
  }
}

export type DisasterPrepStructureType =
  | 'early_warning_radar'
  | 'tsunami_buoy'
  | 'emergency_shelter';

export const DISASTER_PREP_BUILDERS: Record<DisasterPrepStructureType, (lot: Lot) => void> = {
  early_warning_radar: keepColours(buildEarlyWarningRadar),
  tsunami_buoy: keepColours(buildTsunamiBuoy),
  emergency_shelter: keepColours(buildEmergencyShelter),
};
