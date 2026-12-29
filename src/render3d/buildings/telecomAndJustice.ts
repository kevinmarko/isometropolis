/**
 * 3D builders for Wave 3 Telecom & Justice/Rehabilitation structures (polished after 3-Art-Director review):
 *   1. `cell_tower` (1×1, Age II+, hilltops allowed): Fenced gravel equipment yard with mid-rail,
 *      louvered HVAC equipment shelter with dual cyan status LEDs & gate yard lamp, tapered 4-leg
 *      galvanized steel lattice mast with X-bracing (detail/farOnly LOD split with stronger wide contrast),
 *      triple-sector triangular antenna array with collar ring + radially oriented microwave drum dish,
 *      and pulsing red aviation warning beacon (`AVIATION_BEACON_EMIS = 12.5` per materials3d.ts).
 *   2. `fiber_hub` (2×1, Age III): Contemporary brutalist-tech switching exchange with raised
 *      limestone plinth, brushed-aluminum cladding, perimeter roof parapet, stepped rear louvered
 *      cooling penthouse, 4-sided proud pilasters & wider cool-cyan steady fiber-status slit accents
 *      (`2.84`), taller glass lobby vestibule (`f.b.g` + `dayGlassTint`) with canopy brow, rooftop
 *      dry-cooler fans, fiber cable tray & roof hatch, and 2-post steel gantry supporting a radially
 *      aimed uplink dish + beacon collar.
 *   3. `prison` (2×2, Age II+, Lv 1–4): Civic correctional complex with articulated precast stone
 *      perimeter wall (lowered south sightline + exterior buttresses), strictly bounded chamfered
 *      corner watchtowers (corbel collar, steady cool glazing `2.56`, low-hipped cap crown & beacons),
 *      framed sally-port piers & gate bars with flood sconce, symmetrical twin cellblocks (night
 *      security lighting `lit = 0.85`, roof vents & hatches), central clerestory connector wing,
 *      and bright widened basketball recreation yard with yard security lamps.
 *   4. `rehab_center` (2×1, Age III, Lv 1–4): Warm brick & light timber civic wellness campus
 *      with canopied welcoming entrance & stone walkway, sloped terracotta hip roof + raised
 *      double-sided clerestory monitor with ridge cap, timber trellis transition, landscaped garden
 *      with stepping stones, benches, wind-swaying `f.tree` canopies, glowing fountain liner (`2.52`),
 *      and warm steady courtyard lanterns (`2.72`).
 *
 * Emissive & daylight rules (materials3d.ts):
 * - ALL glazing uses `f.b.g` with `dayGlassTint(GLASS_OFF, litTint, on, 0.15)` — zero baked yellow glow by day.
 * - Aviation beacons use `AVIATION_BEACON_EMIS` (12.5, pulsed per tile hash in materials3d.ts) with dark collars.
 * - Zero emissive vertices whenever `!lot.lit || lot.abandoned || lot.damaged || lot.scorched`.
 * - Zero `Math.random()`, zero coplanar overlaps, strictly inside `[-hu+0.02, hu-0.02]`.
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import { AVIATION_BEACON_EMIS } from '../materials3d.ts';
import { COOL_LIT, WARM_LIT, dayGlassTint } from './world/shared.ts';
import {
  detail,
  farOnly,
  keepColours,
  lampPost,
  orientedFrame,
  pad,
  pitchedRoof,
  weatherCol,
  windowedBlock,
  type Frame,
  type Lot,
} from './kit.ts';

const EMIS_OFFICE = 0.21; // [0.12..0.228] cool LED office/institution schedule
const EMIS_WARM = 0.52; // [0.23..0.88] warm residential/civic interior
const EMIS_GUARD_GLASS = 2.56; // [2.5+] steady watchtower cab illumination
const EMIS_LANTERN = 2.72; // [2.5+] steady courtyard lantern
const EMIS_FIBER = 2.84; // [2.5+] steady cool-cyan fiber status slit
const EMIS_TOWER_LAMP = 2.75; // [2.5+] steady security floodlamp
const EMIS_FOUNTAIN = 2.52; // [2.5+] steady soft turquoise fountain basin

// Lifted mid-dark palette (all solid surfaces >= ~22% linear luminance for clear day/night separation)
const GLASS_OFF = rgb('#48627a');
const CONCRETE_LIGHT = rgb('#c4c9ce');
const CONCRETE_MID = rgb('#a0a6ae');
const CONCRETE_DARK = rgb('#7f8791');
const GRAVEL = rgb('#9ea49e');
const STEEL_GALV = rgb('#b2bac2');
const STEEL_DARK = rgb('#78828d');
const ALUMINUM = rgb('#cfd6dc');
const FIBER_CYAN = rgb('#34e3cd');
const BRICK_WARM = rgb('#b46b4c');
const TIMBER_WARM = rgb('#b98756');
const TERRACOTTA = rgb('#a85942');
const ZINC_ROOF = rgb('#6e7c8a');
const COURT_SLATE = rgb('#6e8aa0');
const COURT_LINE = rgb('#e4eaf0');
const TURF = rgb('#588749');
const BEACON_RED = rgb('#ef4444');
const LAMP_WARM = rgb('#ffd89a');
const LAMP_COOL = rgb('#dceeff');
const ANTENNA_WHITE = rgb('#e2e7ec');
const ASPHALT = rgb('#7c848e');
const COURT_RIM = rgb('#d4c9b8');
const PAVER = rgb('#c8c3b9');
const FOUNTAIN_GLOW = rgb('#4cb8cf');

function activeOn(lot: Lot): boolean {
  return lot.lit > 0 && !lot.abandoned && !lot.damaged && !lot.scorched;
}

/** Tapered truss leg strut connecting two 3D points with a square-section steel beam. */
function strut(f: Frame, bat: Frame['b']['m'], a: [number, number, number], b: [number, number, number], r: number, col: RGB): void {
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

function buildCellTower(lot: Lot): void {
  const f = lot.f;
  const { hu, hv } = lot;
  const on = activeOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;

  // Compact fenced gravel compound (strictly inside tile)
  const padU = Math.min(hu - 0.04, 0.42);
  const padV = Math.min(hv - 0.04, 0.42);
  pad(f, -padU, -padV, padU, padV, wc(GRAVEL), 0, 0.018);
  // Concrete mast pier & equipment shelter
  f.rbox(s, -0.17, -0.17, 0.17, 0.17, 0.018, 0.036, wc(CONCRETE_MID), { top: wc(CONCRETE_LIGHT) });
  f.rbox(s, -0.28, -0.36, 0.06, -0.20, 0.018, 0.125, wc(CONCRETE_LIGHT), { top: wc(CONCRETE_MID) });
  f.rbox(s, -0.295, -0.372, 0.075, -0.188, 0.143, 0.016, wc(STEEL_DARK));
  f.rbox(m, 0.065, -0.32, 0.135, -0.24, 0.018, 0.068, wc(STEEL_GALV));
  if (on) {
    f.box(e, -0.16, 0.085, -0.194, 0.045, 0.016, 0.010, FIBER_CYAN, { e: EMIS_FIBER });
    f.box(e, -0.05, 0.085, -0.194, 0.045, 0.016, 0.010, FIBER_CYAN, { e: 2.82 });
    lampPost(f, 0.24, 0.30, 0.018, 0.10, true);
  }

  // Perimeter steel fence posts, top rails & mid-rails (detail only)
  detail(f, () => {
    const fU = padU - 0.015;
    const fV = padV - 0.015;
    const fH = 0.095;
    for (const sx of [-1, 0, 1]) {
      for (const sz of [-1, 1]) {
        f.box(m, sx * fU * 0.94, 0.018, sz * fV, 0.012, fH, 0.012, wc(STEEL_DARK));
      }
    }
    for (const sx of [-1, 1]) {
      f.box(m, sx * fU, 0.018, 0, 0.012, fH, 0.012, wc(STEEL_DARK));
    }
    for (const railY of [0.018 + fH * 0.48, 0.018 + fH - 0.01]) {
      f.rbox(m, -fU, -fV - 0.004, fU, -fV + 0.004, railY, 0.008, wc(STEEL_GALV));
      f.rbox(m, -fU, -fV, -fU + 0.008, fV, railY, 0.008, wc(STEEL_GALV));
      f.rbox(m, fU - 0.008, -fV, fU, fV, railY, 0.008, wc(STEEL_GALV));
      f.rbox(m, -fU, fV - 0.004, -0.06, fV + 0.004, railY, 0.008, wc(STEEL_GALV));
      f.rbox(m, 0.12, fV - 0.004, fU, fV + 0.004, railY, 0.008, wc(STEEL_GALV));
    }
  });

  // Tapered 4-leg galvanized steel lattice mast
  const lv = Math.max(1, Math.min(4, Math.round(lot.level || 1)));
  const mastBaseY = 0.054;
  const mastH = 0.92 + (lv - 1) * 0.14;
  const r0 = 0.125;
  const r1 = 0.042;
  const corners: ReadonlyArray<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

  detail(f, () => {
    for (const [cu, cv] of corners) {
      strut(f, m, [cu * r0, mastBaseY, cv * r0], [cu * r1, mastBaseY + mastH, cv * r1], 0.012, wc(STEEL_GALV));
    }
    const bays = 4;
    for (let bi = 0; bi < bays; bi++) {
      const t0 = bi / bays;
      const t1 = (bi + 1) / bays;
      const y0 = mastBaseY + t0 * mastH;
      const y1 = mastBaseY + t1 * mastH;
      const ra = r0 + (r1 - r0) * t0;
      const rb = r0 + (r1 - r0) * t1;
      for (let ci = 0; ci < 4; ci++) {
        const [au, av] = corners[ci];
        const [bu, bv] = corners[(ci + 1) % 4];
        strut(f, m, [au * rb, y1, av * rb], [bu * rb, y1, bv * rb], 0.006, wc(STEEL_DARK));
        strut(f, m, [au * ra, y0, av * ra], [bu * rb, y1, bv * rb], 0.005, wc(STEEL_GALV));
      }
    }
  });

  // Stronger wide-zoom silhouette (especially on sunlit grassy ridges)
  farOnly(f, () => {
    f.cyl(m, 0, mastBaseY, 0, 0.105, mastH, shade(wc(STEEL_GALV), 0.78), 6, 0.048);
  });

  // Triple-sector triangular antenna array near crown + triangular collar ring
  const arrayY = mastBaseY + mastH * 0.84;
  const armPts: [number, number, number][] = [];
  for (let i = 0; i < 3; i++) {
    const ang = (i * Math.PI * 2) / 3 + 0.35;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const ax = dx * 0.12;
    const az = dz * 0.12;
    armPts.push([ax, arrayY, az]);
    strut(f, m, [dx * 0.03, arrayY, dz * 0.03], [ax, arrayY, az], 0.008, wc(STEEL_DARK));
    f.box(s, ax, arrayY - 0.068, az, Math.abs(dz) * 0.058 + 0.024, 0.158, Math.abs(dx) * 0.058 + 0.024, wc(ANTENNA_WHITE));
  }
  for (let i = 0; i < 3; i++) {
    strut(f, m, armPts[i], armPts[(i + 1) % 3], 0.006, wc(STEEL_DARK));
  }

  // Radially oriented microwave drum dish + feed horn stub
  const dishY = mastBaseY + mastH * 0.62;
  strut(f, m, [0.03, dishY, 0], [0.095, dishY, 0], 0.009, wc(STEEL_DARK));
  f.hcylU(s, 0.09, 0.132, 0, dishY, 0.068, wc(ANTENNA_WHITE), 10, true);
  f.hcylU(m, 0.132, 0.158, 0, dishY, 0.011, wc(STEEL_DARK), 6, true);

  // Lightning finial & pulsed aviation warning beacon (materials3d.ts 12..13 band)
  const topY = mastBaseY + mastH;
  f.cyl(m, 0, topY, 0, 0.011, 0.16, wc(STEEL_DARK), 6, 0.004);
  f.cyl(m, 0, topY + 0.15, 0, 0.028, 0.018, STEEL_DARK, 8, 0.028);
  f.cyl(
    on ? e : s,
    0,
    topY + 0.168,
    0,
    0.030,
    0.046,
    on ? BEACON_RED : shade(BEACON_RED, 0.55),
    8,
    0.020,
    undefined,
    on ? AVIATION_BEACON_EMIS : 0
  );
}

function buildFiberHub(lot: Lot): void {
  const { f, hu, hv } = orientedFrame(lot, lot.w >= lot.h ? 0 : 1);
  const on = activeOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const e = f.b.e;

  // Raised limestone/concrete plinth strictly inside 2x1 lot
  const pU = hu - 0.05;
  const pV = hv - 0.05;
  pad(f, -pU, -pV, pU, pV, wc(CONCRETE_MID), 0, 0.028);

  // Main brutalist-tech switching hall (pulled back to pV - 0.13 so vestibule canopy fits cleanly inside hv - 0.02)
  const bU0 = -pU + 0.06;
  const bU1 = pU - 0.08;
  const bV0 = -pV + 0.06;
  const bV1 = pV - 0.13;
  const baseH = 0.34;
  f.rbox(s, bU0, bV0, bU1, bV1, 0.028, baseH, wc(ALUMINUM), { top: wc(CONCRETE_DARK) });

  // Perimeter cornice + raised roof parapet lip
  const roofBaseY = 0.028 + baseH;
  f.rbox(s, bU0 - 0.008, bV0 - 0.008, bU1 + 0.008, bV1 + 0.008, roofBaseY - 0.032, 0.038, wc(CONCRETE_LIGHT), {
    top: wc(CONCRETE_DARK),
  });
  const roofY = roofBaseY + 0.006;
  const parH = 0.042;
  const parT = 0.03;
  f.rbox(s, bU0, bV0, bU1, bV0 + parT, roofY, parH, wc(CONCRETE_LIGHT));
  f.rbox(s, bU0, bV1 - parT, bU1, bV1, roofY, parH, wc(CONCRETE_LIGHT));
  f.rbox(s, bU0, bV0 + parT, bU0 + parT, bV1 - parT, roofY, parH, wc(CONCRETE_LIGHT));
  f.rbox(s, bU1 - parT, bV0 + parT, bU1, bV1 - parT, roofY, parH, wc(CONCRETE_LIGHT));

  // 4-sided proud pilasters & wider cyan fiber-status slit accents (no blank rotations)
  for (const pu of [-0.52, -0.18, 0.16, 0.50]) {
    if (pu > bU0 + 0.08 && pu < bU1 - 0.08) {
      f.rbox(m, pu - 0.026, bV1, pu + 0.026, bV1 + 0.030, 0.028, baseH - 0.032, wc(STEEL_DARK));
      f.rbox(m, pu - 0.026, bV0 - 0.030, pu + 0.026, bV0, 0.028, baseH - 0.032, wc(STEEL_DARK));
      f.box(on ? e : s, pu, 0.072, bV1 + 0.034, 0.024, baseH - 0.138, 0.008, on ? FIBER_CYAN : STEEL_DARK, on ? { e: EMIS_FIBER } : undefined);
      f.box(on ? e : s, pu, 0.072, bV0 - 0.034, 0.024, baseH - 0.138, 0.008, on ? FIBER_CYAN : STEEL_DARK, on ? { e: EMIS_FIBER } : undefined);
    }
  }
  for (const pv of [-0.08, 0.10]) {
    if (pv > bV0 + 0.06 && pv < bV1 - 0.06) {
      f.rbox(m, bU0 - 0.028, pv - 0.024, bU0, pv + 0.024, 0.028, baseH - 0.032, wc(STEEL_DARK));
      f.rbox(m, bU1, pv - 0.024, bU1 + 0.028, pv + 0.024, 0.028, baseH - 0.032, wc(STEEL_DARK));
      f.box(on ? e : s, bU0 - 0.032, 0.072, pv, 0.008, baseH - 0.138, 0.024, on ? FIBER_CYAN : STEEL_DARK, on ? { e: EMIS_FIBER } : undefined);
      f.box(on ? e : s, bU1 + 0.032, 0.072, pv, 0.008, baseH - 0.138, 0.024, on ? FIBER_CYAN : STEEL_DARK, on ? { e: EMIS_FIBER } : undefined);
    }
  }

  // Taller architectural glass lobby vestibule with projecting brow (strictly inside hv - 0.02)
  const lU0 = bU1 - 0.36;
  const lU1 = bU1 - 0.03;
  const lV0 = bV1;
  const lV1 = Math.min(hv - 0.08, bV1 + 0.09);
  const lobbyGlass = dayGlassTint(GLASS_OFF, COOL_LIT, on, 0.15);
  f.rbox(s, lU0, lV0, lU1, lV1, 0.028, 0.255, wc(STEEL_DARK), { top: wc(CONCRETE_LIGHT) });
  f.face(g, (lU0 + lU1) / 2, lV1, 0, 1, -0.135, 0.135, 0.044, 0.238, lobbyGlass, on ? EMIS_OFFICE : 0, 0.004);
  f.face(g, lU1, (lV0 + lV1) / 2, 1, 0, -0.034, 0.034, 0.044, 0.238, lobbyGlass, on ? EMIS_OFFICE : 0, 0.004);
  const canopyV1 = Math.min(hv - 0.035, lV1 + 0.055);
  f.rbox(m, lU0 - 0.02, lV1, lU1 + 0.02, canopyV1, 0.242, 0.018, wc(STEEL_GALV));
  if (on) {
    f.box(e, (lU0 + lU1) / 2, 0.252, canopyV1 + 0.004, lU1 - lU0 - 0.04, 0.010, 0.006, FIBER_CYAN, { e: EMIS_FIBER });
  }

  // Stepped rear louvered cooling penthouse + dry-cooler fans + cable tray + hatch (5th facade)
  const pentV0 = bV0 + 0.05;
  const pentV1 = bV0 + 0.26;
  f.rbox(s, bU0 + 0.06, pentV0, bU0 + 0.56, pentV1, roofY, 0.14, wc(CONCRETE_MID), { top: wc(CONCRETE_DARK) });
  f.rbox(s, bU0 + 0.04, pentV0 - 0.012, bU0 + 0.58, pentV1 + 0.012, roofY + 0.14, 0.018, wc(CONCRETE_LIGHT));
  detail(f, () => {
    // Dark louvered ribs along penthouse front
    for (let li = 0; li < 4; li++) {
      f.rbox(m, bU0 + 0.09, pentV1, bU0 + 0.53, pentV1 + 0.01, roofY + 0.025 + li * 0.026, 0.012, wc(STEEL_DARK));
    }
    // 3 cooling fan rings in front of penthouse
    for (let i = 0; i < 3; i++) {
      const cu = bU0 + 0.16 + i * 0.14;
      f.cyl(m, cu, roofY, bV1 - 0.11, 0.048, 0.028, wc(STEEL_GALV), 10, 0.044);
      f.cyl(m, cu, roofY + 0.028, bV1 - 0.11, 0.032, 0.006, wc(STEEL_DARK), 8, 0.032);
    }
    // L-shaped aluminum fiber cable tray linking penthouse to uplink gantry
    f.rbox(m, bU0 + 0.56, bV0 + 0.12, bU1 - 0.34, bV0 + 0.165, roofY + 0.018, 0.016, wc(STEEL_GALV));
    f.rbox(m, -0.02, bV0 + 0.12, 0.025, bV1 - 0.12, roofY + 0.018, 0.016, wc(STEEL_GALV));
    // Roof access hatch
    f.rbox(s, 0.08, bV1 - 0.19, 0.22, bV1 - 0.08, roofY, 0.038, wc(STEEL_DARK), { top: wc(STEEL_GALV) });
    // Bollards along front forecourt
    for (const bu of [-0.62, -0.34, -0.06, 0.22]) {
      if (bu > bU0 + 0.04 && bu < lU0 - 0.04) {
        f.cyl(m, bu, 0.028, bV1 + 0.055, 0.011, 0.052, wc(STEEL_DARK), 6, 0.011);
      }
    }
  });

  // 2-post steel gantry supporting radially aimed uplink drum dish (+u roof deck) + collared beacon
  const dishU = bU1 - 0.24;
  const dishV = bV0 + 0.20;
  f.box(m, dishU - 0.06, roofY, dishV - 0.05, 0.016, 0.165, 0.016, wc(STEEL_DARK));
  f.box(m, dishU - 0.06, roofY, dishV + 0.05, 0.016, 0.165, 0.016, wc(STEEL_DARK));
  f.rbox(m, dishU - 0.072, dishV - 0.065, dishU - 0.048, dishV + 0.065, roofY + 0.16, 0.016, wc(STEEL_GALV));
  f.hcylU(s, dishU - 0.048, dishU + 0.022, dishV, roofY + 0.17, 0.095, wc(ANTENNA_WHITE), 12, true);
  f.hcylU(m, dishU + 0.022, dishU + 0.068, dishV, roofY + 0.17, 0.012, wc(STEEL_DARK), 6, true);
  f.cyl(m, dishU - 0.06, roofY + 0.176, dishV, 0.024, 0.016, STEEL_DARK, 8, 0.024);
  if (on) {
    lampPost(f, lU0 - 0.12, pV - 0.04, 0.028, 0.11, true);
    f.cyl(e, dishU - 0.06, roofY + 0.192, dishV, 0.026, 0.034, BEACON_RED, 8, 0.018, undefined, AVIATION_BEACON_EMIS);
  }
}

function buildPrison(lot: Lot): void {
  const { f, hu, hv } = lot;
  const on = activeOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const e = f.b.e;
  const lv = Math.max(1, Math.min(4, Math.round(lot.level || 1)));

  // Paved prison yard base pad (strictly inside 2x2 lot)
  const pU = hu - 0.04;
  const pV = hv - 0.04;
  pad(f, -pU, -pV, pU, pV, wc(ASPHALT), 0, 0.02);

  // Articulated precast stone perimeter wall (inset so watchtower overhangs stay <= hu - 0.02)
  const wU = hu - 0.14;
  const wV = hv - 0.14;
  const wallH = 0.20 + (lv - 1) * 0.02;
  const wallT = 0.055;
  const wallCol = wc(CONCRETE_MID);
  const capCol = wc(CONCRETE_LIGHT);

  f.rbox(s, -wU, -wV, wU, -wV + wallT, 0.02, wallH, wallCol, { top: capCol });
  f.rbox(s, -wU, -wV + wallT, -wU + wallT, wV - wallT, 0.02, wallH, wallCol, { top: capCol });
  f.rbox(s, wU - wallT, -wV + wallT, wU, wV - wallT, 0.02, wallH, wallCol, { top: capCol });
  f.rbox(s, -wU, wV - wallT, -0.22, wV, 0.02, wallH, wallCol, { top: capCol });
  f.rbox(s, 0.22, wV - wallT, wU, wV, 0.02, wallH, wallCol, { top: capCol });

  detail(f, () => {
    // Exterior structural buttresses along each wall span
    for (const b of [-0.42, 0.42]) {
      f.rbox(s, b - 0.022, -wV - 0.022, b + 0.022, -wV, 0.02, wallH - 0.015, wc(CONCRETE_LIGHT));
      f.rbox(s, -wU - 0.022, b - 0.022, -wU, b + 0.022, 0.02, wallH - 0.015, wc(CONCRETE_LIGHT));
      f.rbox(s, wU, b - 0.022, wU + 0.022, b + 0.022, 0.02, wallH - 0.015, wc(CONCRETE_LIGHT));
    }
  });

  // Framed sally-port entry pavilion on south wall (+v) with light piers, lintel & steel bars
  f.rbox(s, -0.22, wV - 0.11, 0.22, wV + 0.03, 0.02, wallH + 0.11, wc(CONCRETE_DARK), { top: capCol });
  f.rbox(s, -0.23, wV + 0.01, -0.15, wV + 0.06, 0.02, wallH + 0.11, wc(CONCRETE_LIGHT));
  f.rbox(s, 0.15, wV + 0.01, 0.23, wV + 0.06, 0.02, wallH + 0.11, wc(CONCRETE_LIGHT));
  f.rbox(s, -0.24, wV - 0.02, 0.24, wV + 0.065, wallH + 0.13, 0.026, wc(CONCRETE_LIGHT));
  f.rbox(m, -0.145, wV + 0.022, 0.145, wV + 0.034, 0.02, wallH - 0.015, rgb('#535b64'));
  detail(f, () => {
    for (let bi = -3; bi <= 3; bi++) {
      f.box(m, bi * 0.038, 0.02, wV + 0.038, 0.008, wallH - 0.015, 0.008, wc(STEEL_GALV));
    }
  });
  if (on) {
    f.box(e, 0, wallH + 0.09, wV + 0.062, 0.09, 0.022, 0.022, LAMP_COOL, { e: EMIS_TOWER_LAMP });
  }

  // 4 strictly bounded corner watchtowers with corbel collar, steady glazing & low-hipped cap crown
  const tw = 0.116;
  const towerH = wallH + 0.26;
  const twGlass = dayGlassTint(GLASS_OFF, COOL_LIT, on, 0.15);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const tu = sx * (wU - 0.03);
    const tv = sz * (wV - 0.03);
    f.rbox(s, tu - tw, tv - tw, tu + tw, tv + tw, 0.02, towerH, wc(CONCRETE_LIGHT), { top: wc(CONCRETE_DARK) });
    // Stepped corbel collar below watchtower glazing
    f.rbox(s, tu - tw - 0.016, tv - tw - 0.016, tu + tw + 0.016, tv + tw + 0.016, towerH - 0.12, 0.022, wc(CONCRETE_MID));
    // Overhanging cap + low stepped crown (<= 0.972, strictly inside lot!)
    f.rbox(s, tu - tw - 0.026, tv - tw - 0.026, tu + tw + 0.026, tv + tw + 0.026, 0.02 + towerH, 0.032, wc(CONCRETE_DARK));
    f.rbox(s, tu - tw * 0.72, tv - tw * 0.72, tu + tw * 0.72, tv + tw * 0.72, 0.052 + towerH, 0.022, wc(CONCRETE_MID));
    // Steady watchtower cab glazing (never cycles dark overnight)
    f.face(g, tu, tv + sz * tw, 0, sz, -0.075, 0.075, towerH - 0.095, towerH - 0.008, twGlass, on ? EMIS_GUARD_GLASS : 0, 0.004);
    f.face(g, tu + sx * tw, tv, sx, 0, -0.075, 0.075, towerH - 0.095, towerH - 0.008, twGlass, on ? EMIS_GUARD_GLASS : 0, 0.004);
    if (on) {
      f.box(e, tu - sx * 0.025, 0.054 + towerH + 0.022, tv - sz * 0.025, 0.042, 0.028, 0.042, LAMP_COOL, { e: EMIS_TOWER_LAMP });
    }
  }

  // Symmetrical twin cellblocks forming H-shape (lit = 0.85 so night security lighting stays clear!)
  const floors = 2 + Math.floor(lv / 2);
  const blockFloorH = 0.12 + (lv - 1) * 0.015;
  const wingW = 0.28;
  const wingL = 0.44;
  let blockTopY = 0.02 + floors * blockFloorH;
  for (const side of [-1, 1]) {
    const cu = side * 0.39;
    blockTopY = windowedBlock(
      f,
      cu - wingW / 2,
      -0.18 - wingL / 2,
      cu + wingW / 2,
      -0.18 + wingL / 2,
      0.02,
      floors,
      {
        wall: wc(CONCRETE_LIGHT),
        trim: wc(CONCRETE_MID),
        roof: wc(CONCRETE_DARK),
        win: GLASS_OFF,
        floorH: blockFloorH,
        bayW: 0.095,
        wFrac: 0.36,
        lit: on ? 0.85 : 0,
        office: true,
        clutter: false,
        boarded: !on && (lot.abandoned || lot.damaged || lot.scorched),
        entrance: false,
      },
      lot.tx * 7 + lot.ty * 3 + side
    );
    // Rooftop mechanical curb + vent hatch (5th facade)
    f.rbox(s, cu - 0.07, -0.27, cu + 0.07, -0.11, blockTopY, 0.045, wc(CONCRETE_MID), { top: wc(STEEL_DARK) });
    detail(f, () => {
      f.rbox(m, cu - 0.045, -0.09, cu + 0.045, -0.03, blockTopY, 0.024, wc(STEEL_GALV));
      f.cyl(m, cu, blockTopY + 0.045, -0.19, 0.026, 0.02, wc(STEEL_GALV), 8, 0.026);
    });
  }
  // Central connector wing + raised clerestory monitor
  const connH = Math.max(0.18, blockTopY - 0.06);
  f.rbox(s, -0.25, -0.34, 0.25, -0.06, 0.02, connH, wc(CONCRETE_MID), { top: wc(CONCRETE_DARK) });
  f.rbox(s, -0.18, -0.25, 0.18, -0.15, 0.02 + connH, 0.055, wc(CONCRETE_LIGHT), { top: wc(CONCRETE_DARK) });
  if (on) {
    f.face(g, 0, -0.15, 0, 1, -0.14, 0.14, 0.02 + connH + 0.012, 0.02 + connH + 0.045, twGlass, EMIS_OFFICE, 0.004);
  }

  // Widened, brighter interior basketball recreation yard pulled toward +v (clear sightline!)
  const cY = 0.028;
  f.rbox(s, -0.38, 0.18, 0.38, 0.64, 0.02, 0.008, wc(COURT_SLATE));
  detail(f, () => {
    const lineY = cY + 0.003;
    f.flat(s, -0.33, 0.22, 0.33, 0.232, lineY, COURT_LINE);
    f.flat(s, -0.33, 0.588, 0.33, 0.60, lineY, COURT_LINE);
    f.flat(s, -0.33, 0.22, -0.318, 0.60, lineY, COURT_LINE);
    f.flat(s, 0.318, 0.22, 0.33, 0.60, lineY, COURT_LINE);
    f.flat(s, -0.006, 0.22, 0.006, 0.60, lineY, COURT_LINE);
    // Center court square / circle stand-in + key lanes
    f.flat(s, -0.055, 0.355, 0.055, 0.367, lineY, COURT_LINE);
    f.flat(s, -0.055, 0.453, 0.055, 0.465, lineY, COURT_LINE);
    f.flat(s, -0.055, 0.355, -0.043, 0.465, lineY, COURT_LINE);
    f.flat(s, 0.043, 0.355, 0.055, 0.465, lineY, COURT_LINE);
    // Hoop backboards
    f.box(m, -0.325, 0.028, 0.41, 0.012, 0.09, 0.052, COURT_RIM);
    f.box(m, 0.325, 0.028, 0.41, 0.012, 0.09, 0.052, COURT_RIM);
  });

  if (on) {
    lampPost(f, -0.46, 0.38, 0.02, 0.11, true);
    lampPost(f, 0.46, 0.38, 0.02, 0.11, true);
  }
}

function buildRehabCenter(lot: Lot): void {
  const { f, hu, hv } = orientedFrame(lot, lot.w >= lot.h ? 0 : 1);
  const on = activeOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const e = f.b.e;
  const lv = Math.max(1, Math.min(4, Math.round(lot.level || 1)));

  // Soft warm-stone base pad inside 2x1 lot
  const pU = hu - 0.04;
  const pV = hv - 0.04;
  pad(f, -pU, -pV, pU, pV, wc(CONCRETE_LIGHT), 0, 0.02);

  // Main warm brick & timber wellness pavilion (-u half + rear span)
  const rFloors = 2 + Math.floor(lv / 3);
  const rFloorH = 0.115 + (lv - 1) * 0.012;
  const roofY = windowedBlock(
    f,
    -0.58,
    -0.30,
    0.14,
    0.22,
    0.02,
    rFloors,
    {
      wall: wc(BRICK_WARM),
      trim: wc(TIMBER_WARM),
      roof: wc(ZINC_ROOF),
      win: GLASS_OFF,
      floorH: rFloorH,
      bayW: 0.11,
      lit: on ? 0.65 : 0,
      clutter: false,
      boarded: !on && (lot.abandoned || lot.damaged || lot.scorched),
      entrance: true,
    },
    lot.tx * 11 + lot.ty * 5
  );
  // Sloped terracotta hip roof + ridge cap
  pitchedRoof(f, -0.59, -0.31, 0.15, 0.23, roofY, 0.125, wc(TERRACOTTA), { kind: 'hip', ridgeU: true, trim: wc(TIMBER_WARM) });
  // Raised double-sided clerestory monitor clearing hip ridge cleanly
  const skyGlass = dayGlassTint(GLASS_OFF, WARM_LIT, on, 0.15);
  f.rbox(s, -0.44, -0.11, 0.00, 0.03, roofY + 0.075, 0.09, wc(TIMBER_WARM), { top: wc(ZINC_ROOF) });
  f.rbox(s, -0.465, -0.135, 0.025, 0.055, roofY + 0.165, 0.018, wc(ZINC_ROOF));
  f.face(g, -0.22, 0.03, 0, 1, -0.18, 0.18, roofY + 0.09, roofY + 0.15, skyGlass, on ? EMIS_WARM : 0, 0.004);
  f.face(g, -0.22, -0.11, 0, -1, -0.18, 0.18, roofY + 0.09, roofY + 0.15, skyGlass, on ? EMIS_WARM : 0, 0.004);

  // Welcoming timber-canopied front entrance + stone walkway + trellis beam into garden
  f.rbox(s, -0.34, 0.22, -0.10, 0.34, 0.155, 0.022, wc(TIMBER_WARM));
  f.box(s, -0.32, 0.02, 0.325, 0.022, 0.138, 0.022, wc(TIMBER_WARM));
  f.box(s, -0.12, 0.02, 0.325, 0.022, 0.138, 0.022, wc(TIMBER_WARM));
  f.flat(s, -0.30, 0.34, -0.14, pV, 0.0218, wc(PAVER));
  f.rbox(s, 0.14, -0.02, 0.23, 0.04, 0.195, 0.022, wc(TIMBER_WARM));

  // Landscaped courtyard garden on +u side with bright stone curbing
  const gU0 = 0.20;
  const gU1 = pU - 0.05;
  const gV0 = -pV + 0.06;
  const gV1 = pV - 0.06;
  f.rbox(s, gU0, gV0, gU1, gV1, 0.02, 0.018, wc(COURT_RIM), { top: wc(TURF) });
  // Stepping-stone pavers leading across the lawn to the fountain
  detail(f, () => {
    for (const [pu, pv] of [[gU0 + 0.08, 0.0], [gU0 + 0.14, 0.0], [(gU0 + gU1) / 2, 0.16], [(gU0 + gU1) / 2, 0.24]] as const) {
      f.flat(s, pu - 0.028, pv - 0.028, pu + 0.028, pv + 0.028, 0.0398, wc(PAVER));
    }
    // Timber benches flanking the garden path
    f.rbox(s, gU0 + 0.07, 0.08, gU0 + 0.13, 0.22, 0.038, 0.024, wc(TIMBER_WARM));
    f.rbox(s, gU1 - 0.13, -0.22, gU1 - 0.07, -0.08, 0.038, 0.024, wc(TIMBER_WARM));
  });

  // Reflective fountain / courtyard basin (+ steady turquoise night liner)
  f.rbox(s, gU0 + 0.16, -0.09, gU1 - 0.16, 0.09, 0.038, 0.022, wc(CONCRETE_LIGHT), {
    top: on ? rgb('#52a8bd') : rgb('#4b7a8a'),
  });
  if (on) {
    f.flat(e, gU0 + 0.18, -0.07, gU1 - 0.18, 0.07, 0.0612, FOUNTAIN_GLOW, EMIS_FOUNTAIN);
  }

  // Wind-swaying seasonal courtyard trees via f.tree (auto LOD & soft organic silhouette)
  f.tree(gU0 + 0.14, gV0 + 0.14, 0.68, 0.32, false, 0.038);
  f.tree(gU1 - 0.14, gV1 - 0.14, 0.62, 0.71, false, 0.038);

  // Warm steady courtyard lanterns
  if (on) {
    for (const [lu, lvPos] of [[gU0 + 0.05, gV1 - 0.04], [gU1 - 0.06, gV0 + 0.06], [-0.46, 0.30]] as const) {
      f.cyl(m, lu, 0.02, lvPos, 0.009, 0.088, wc(STEEL_DARK), 6, 0.008);
      f.box(e, lu, 0.108, lvPos, 0.024, 0.026, 0.024, LAMP_WARM, { e: EMIS_LANTERN });
    }
  }
}

export type TelecomAndJusticeStructureType =
  | 'cell_tower'
  | 'fiber_hub'
  | 'prison'
  | 'rehab_center';

export const TELECOM_AND_JUSTICE_BUILDERS: Record<TelecomAndJusticeStructureType, (lot: Lot) => void> = {
  cell_tower: keepColours(buildCellTower),
  fiber_hub: keepColours(buildFiberHub),
  prison: keepColours(buildPrison),
  rehab_center: keepColours(buildRehabCenter),
};
