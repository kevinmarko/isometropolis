/**
 * Static 3D construction site builder (tier- and stage-aware, aligned with `constructionLayout.ts`).
 *
 * Covers all 3 tiers (`small`, `medium`, `large` + `mega`) across all 4 architectural stages
 * (`excavation`, `framing`, `cladding`, `finishing`) with district-style-matched materials,
 * LOD discipline (`detail()`), zero coplanar overlap, and dark-lot zero-emissive safety.
 *
 * Alignment contract with `ConstructionAnim3D`:
 *  - Draws ONLY stationary crane pedestals, 4-chord open lattice masts, top slewing rings,
 *    and building tie-in collars up to `cr.mastTopY` (NO static jib/counterweight/cab).
 *  - Draws ONLY stationary twin exterior hoist guide rails up to `hoist.maxY + 0.06`
 *    (leaving the climbing cage for the animated layer).
 *  - Keeps `layout.mixer` and `layout.excavator` footprints clear of static props & piers.
 */
import type { GeoBatch } from '../geoKit.ts';
import {
  computeConstructionLayout,
  type ConstructionSiteLayout,
  type CraneAnchorLayout,
  type HoistLayout,
} from './constructionLayout.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  detail,
  hash01,
  mix,
  pad,
  pick,
  rgb,
  shade,
  weatherCol,
} from './kit.ts';

/* ------------------------------------------------------------------------------------------ */
/* Style-aware material palette                                                                */
/* ------------------------------------------------------------------------------------------ */
interface SitePalette {
  wall: RGB;
  wallAlt: RGB;
  roof: RGB;
  glass: RGB;
  steel: RGB;
  crane: RGB;
  craneAlt: RGB;
  net: RGB;
  concrete: RGB;
  concreteDark: RGB;
  earth: RGB;
  timber: RGB;
  timberDark: RGB;
  sheathing: RGB;
  yellow: RGB;
  coneOrange: RGB;
  tarpBlue: RGB;
}

function sitePalette(lot: Lot): SitePalette {
  const { style, r } = lot;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  let wall: RGB;
  let wallAlt: RGB;
  let roof: RGB;
  let glass: RGB = pick(P.curtain, r(612));

  switch (style) {
    case 'medieval':
      wall = pick(P.oldTown, r(610));
      wallAlt = P.wood;
      roof = pick(P.oldTownRoof, r(611));
      glass = rgb('#4a5f72');
      break;
    case 'classical':
      wall = pick(P.limestone, r(610));
      wallAlt = shade(wall, 1.07);
      roof = pick(P.roofTiles, r(611));
      glass = rgb('#556c82');
      break;
    case 'brick':
      wall = r(613) > 0.76 ? pick(P.brownstone, r(610)) : pick(P.bricks, r(610));
      wallAlt = pick(P.limestone, r(614));
      roof = r(611) > 0.4 ? P.slate : P.terracotta;
      glass = rgb('#4c6278');
      break;
    case 'pantheon':
      wall = pick(P.marble, r(610));
      wallAlt = mix(P.limestone[2], P.gold, 0.22);
      roof = r(611) > 0.45 ? P.copper : P.terracotta;
      glass = rgb('#6692ae');
      break;
    case 'glass':
    default:
      wall = pick(P.modern, r(610));
      wallAlt = rgb('#3a4754');
      roof = P.slate;
      glass = pick(P.curtain, r(612));
      break;
  }

  const steel =
    r(615) < 0.62
      ? rgb('#8f3f33') // iconic red-oxide structural primer
      : rgb('#4d5661'); // dark gunmetal structural steel

  const crane = r(616) < 0.78 ? rgb('#e4b432') : rgb('#d45a2a');
  const craneAlt = r(616) < 0.78 ? rgb('#d45a2a') : rgb('#e4b432');
  const net = style === 'glass' || r(617) < 0.55 ? rgb('#2e6699') : rgb('#3a7a5c');
  const concrete = pick(P.concrete, r(618));

  return {
    wall: wc(wall),
    wallAlt: wc(wallAlt),
    roof: wc(roof),
    glass: wc(glass),
    steel: wc(steel),
    crane: wc(crane),
    craneAlt: wc(craneAlt),
    net: wc(net),
    concrete: wc(concrete),
    concreteDark: wc(shade(concrete, 0.82)),
    earth: wc(rgb('#b89f78')),
    timber: wc(rgb('#cfa46b')),
    timberDark: wc(rgb('#9b7346')),
    sheathing: wc(rgb('#d8ba89')),
    yellow: wc(rgb('#e6b62e')),
    coneOrange: wc(rgb('#e6601e')),
    tarpBlue: wc(rgb('#2e6fb8')),
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Shared clean geometry primitives (strictly zero-coplanar)                                   */
/* ------------------------------------------------------------------------------------------ */

/** Non-overlapping rectangular perimeter border ring of 4 disjoint boxes (U-sides full, V-sides inset). */
function emitBorderRing(
  f: Frame,
  bat: GeoBatch,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  h: number,
  th: number,
  col: RGB,
  top?: RGB
): void {
  const opts = top ? { top } : {};
  f.rbox(bat, u0, v0, u1, v0 + th, y, h, col, opts);
  f.rbox(bat, u0, v1 - th, u1, v1, y, h, col, opts);
  const iv0 = v0 + th + 0.0025;
  const iv1 = v1 - th - 0.0025;
  if (iv1 > iv0 + 0.002) {
    f.rbox(bat, u0, iv0, u0 + th, iv1, y, h, col, opts);
    f.rbox(bat, u1 - th, iv0, u1, iv1, y, h, col, opts);
  }
}

/**
 * Corner-clean perimeter site fence or hoarding with a front (`+v`) driveway gate opening.
 * Posts, lower panels, and top rails never share planes or intersect at corners.
 */
function emitSiteFence(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  baseY: number,
  h: number,
  kind: 'stakes' | 'hoarding' | 'heavy_hoarding',
  pal: SitePalette
): void {
  const s = f.b.s;
  const m = f.b.m;
  const spanU = u1 - u0;
  const spanV = v1 - v0;
  const um = (u0 + u1) * 0.5;
  const gateW = Math.min(0.38, Math.max(0.18, spanU * 0.3));
  const gL = um - gateW * 0.5;
  const gR = um + gateW * 0.5;

  if (kind === 'stakes') {
    detail(f, () => {
      const pw = 0.01;
      const ph = pw * 0.5;
      const postH = h + 0.005;
      const railTh = 0.0045;
      const railH = 0.0055;
      const ry0 = baseY + h * 0.34;
      const ry1 = baseY + h * 0.74;
      const gap = 0.0025;

      const emitRunU = (a: number, b: number, vc: number): void => {
        if (b - a < pw * 2 + 0.015) return;
        const n = Math.max(1, Math.round((b - a) / 0.24));
        const xs: number[] = [];
        for (let i = 0; i <= n; i++) xs.push(a + (i / n) * (b - a));
        for (let i = 1; i < n; i++) {
          f.box(s, xs[i], baseY, vc, pw, postH, pw, pal.timberDark);
        }
        for (let i = 0; i < n; i++) {
          const sa = xs[i] + ph + gap;
          const sb = xs[i + 1] - ph - gap;
          if (sb <= sa + 0.004) continue;
          f.rbox(s, sa, vc - railTh * 0.5, sb, vc + railTh * 0.5, ry0, railH, pal.timber);
          f.rbox(s, sa, vc - railTh * 0.5, sb, vc + railTh * 0.5, ry1, railH, pal.timber);
        }
      };

      const emitRunV = (a: number, b: number, uc: number): void => {
        if (b - a < pw * 2 + 0.015) return;
        const n = Math.max(1, Math.round((b - a) / 0.24));
        const ys: number[] = [];
        for (let i = 0; i <= n; i++) ys.push(a + (i / n) * (b - a));
        for (let i = 1; i < n; i++) {
          f.box(s, uc, baseY, ys[i], pw, postH, pw, pal.timberDark);
        }
        for (let i = 0; i < n; i++) {
          const sa = ys[i] + ph + gap;
          const sb = ys[i + 1] - ph - gap;
          if (sb <= sa + 0.004) continue;
          f.rbox(s, uc - railTh * 0.5, sa, uc + railTh * 0.5, sb, ry0, railH, pal.timber);
          f.rbox(s, uc - railTh * 0.5, sa, uc + railTh * 0.5, sb, ry1, railH, pal.timber);
        }
      };

      // 4 corner stakes + 2 taller front gate stakes
      const cU0 = u0 + ph, cU1 = u1 - ph, cV0 = v0 + ph, cV1 = v1 - ph;
      for (const [cu, cv] of [
        [cU0, cV0],
        [cU1, cV0],
        [cU0, cV1],
        [cU1, cV1],
      ]) {
        f.box(s, cu, baseY, cv, pw, postH, pw, pal.timberDark);
      }
      f.box(s, gL, baseY, cV1, pw + 0.003, postH + 0.008, pw + 0.003, pal.timberDark);
      f.box(s, gR, baseY, cV1, pw + 0.003, postH + 0.008, pw + 0.003, pal.timberDark);

      emitRunU(cU0, cU1, cV0);
      emitRunU(cU0, gL - 0.0015, cV1);
      emitRunU(gR + 0.0015, cU1, cV1);
      emitRunV(cV0, cV1, cU0);
      emitRunV(cV0, cV1, cU1);
    });
    return;
  }

  // Medium ('hoarding') & Large ('heavy_hoarding') solid perimeter panels + proud yellow safety header
  const heavy = kind === 'heavy_hoarding';
  const pw = heavy ? 0.015 : 0.013;
  const ph = pw * 0.5;
  const panelTh = heavy ? 0.008 : 0.007;
  const capTh = panelTh + 0.005; // 0.0025 proud on each side of panel -> zero coplanar
  const stripeH = heavy ? 0.009 : 0.0075;
  const panelH = h - stripeH;
  const postH = h + 0.005;
  const gap = 0.0025;

  const postCol = heavy ? rgb('#3a424c') : rgb('#6e7680');
  const panelCol = heavy ? rgb('#525d69') : rgb('#cfd6dc');

  const cU0 = u0 + ph, cU1 = u1 - ph, cV0 = v0 + ph, cV1 = v1 - ph;
  // 4 corner stanchions + 2 gate stanchions
  for (const [cu, cv] of [
    [cU0, cV0],
    [cU1, cV0],
    [cU0, cV1],
    [cU1, cV1],
  ]) {
    f.box(m, cu, baseY, cv, pw, postH, pw, postCol);
  }
  f.box(m, gL, baseY, cV1, pw + 0.003, postH + 0.005, pw + 0.003, postCol);
  f.box(m, gR, baseY, cV1, pw + 0.003, postH + 0.005, pw + 0.003, postCol);

  const emitPanelU = (a: number, b: number, vc: number): void => {
    const sa = a + ph + gap;
    const sb = b - ph - gap;
    if (sb <= sa + 0.01) return;
    f.rbox(s, sa, vc - panelTh * 0.5, sb, vc + panelTh * 0.5, baseY, panelH, panelCol);
    f.rbox(s, sa + 0.003, vc - capTh * 0.5, sb - 0.003, vc + capTh * 0.5, baseY + panelH, stripeH, pal.yellow);
  };

  const emitPanelV = (a: number, b: number, uc: number): void => {
    const sa = a + ph + gap;
    const sb = b - ph - gap;
    if (sb <= sa + 0.01) return;
    f.rbox(s, uc - panelTh * 0.5, sa, uc + panelTh * 0.5, sb, baseY, panelH, panelCol);
    f.rbox(s, uc - capTh * 0.5, sa + 0.003, uc + capTh * 0.5, sb - 0.003, baseY + panelH, stripeH, pal.yellow);
  };

  emitPanelU(cU0, cU1, cV0);
  emitPanelU(cU0, gL - 0.0015, cV1);
  emitPanelU(gR + 0.0015, cU1, cV1);
  emitPanelV(cV0, cV1, cU0);
  emitPanelV(cV0, cV1, cU1);

  // Near-only hoarding trim: safety notice plaque, Jersey barriers & entrance cones
  detail(f, () => {
    const leftSpan = gL - cU0 - pw - 0.01;
    if (leftSpan > 0.09) {
      const su = (cU0 + gL) * 0.5;
      const sw = Math.min(0.11, leftSpan * 0.65);
      const sy0 = baseY + panelH * 0.28;
      const sy1 = baseY + panelH * 0.82;
      // Safety project board 0.003 proud of outer hoarding face
      f.face(s, su, cV1 + panelTh * 0.5, 0, 1, -sw * 0.5, sw * 0.5, sy0, sy1, P.white, 0, 0.003);
      f.face(s, su, cV1 + panelTh * 0.5, 0, 1, -sw * 0.42, sw * 0.42, sy1 - (sy1 - sy0) * 0.34, sy1 - 0.002, pal.yellow, 0, 0.006);
    }

    if (heavy) {
      // Concrete Jersey barriers flanking gate just inside the driveway apron + orange traffic cones
      const coneV = cV1 - 0.018;
      f.cyl(s, gL + 0.024, baseY, coneV, 0.0085, 0.018, pal.coneOrange, 6, 0.0025);
      f.cyl(s, gR - 0.024, baseY, coneV, 0.0085, 0.018, pal.coneOrange, 6, 0.0025);

      if (spanU >= 1.4 && spanV >= 1.4) {
        // Jersey barriers along inner front perimeter flanking the gate
        for (const [b0, b1] of [
          [cU0 + 0.08, gL - 0.06],
          [gR + 0.06, cU1 - 0.08],
        ]) {
          const nBar = Math.min(4, Math.floor((b1 - b0) / 0.16));
          for (let i = 0; i < nBar; i++) {
            const bu = b0 + ((i + 0.5) / nBar) * (b1 - b0);
            const bv = cV1 - 0.028;
            f.box(s, bu, baseY, bv, 0.11, 0.011, 0.018, pal.concrete);
            f.box(s, bu, baseY + 0.011, bv, 0.104, 0.012, 0.01, shade(pal.concrete, 1.04));
          }
        }
      }
    }
  });
}

/**
 * Stationary tower crane base pedestal, 4-chord open lattice mast, top slewing ring, and
 * horizontal building tie-in collars. Stops cleanly at `cr.mastTopY` so `ConstructionAnim3D`
 * mounts its live slewing turntable, cab, counter-jib, boom, trolley, and cable flush on top.
 */
function emitStaticCraneMast(
  f: Frame,
  cr: CraneAnchorLayout,
  mastCol: RGB,
  pal: SitePalette,
  su0: number,
  su1: number,
  sv0: number,
  sv1: number,
  tieTopY: number
): void {
  const s = f.b.s;
  const m = f.b.m;
  const cu = cr.localU;
  const cv = cr.localV;
  const compact = cr.craneKind === 'compact';
  const heavy = cr.craneKind === 'heavy';

  const pedW = compact ? 0.05 : heavy ? 0.058 : 0.054;
  const mastW = compact ? 0.026 : heavy ? 0.036 : 0.032;
  const leg = compact ? 0.006 : 0.007;
  const half = mastW * 0.5;
  const collarH = 0.01;
  const legTopY = cr.mastTopY - collarH;

  // Two-stepped poured concrete ballast pedestal grounded at y = 0.0115..cr.baseY
  const pedBaseY = 0.0115;
  const pedH = Math.max(0.006, cr.baseY - pedBaseY);
  const step1H = pedH * 0.58;
  const step2H = pedH - step1H;
  f.box(s, cu, pedBaseY, cv, pedW, step1H, pedW, pal.concreteDark, { top: pal.concrete });
  f.box(s, cu, pedBaseY + step1H, cv, pedW - 0.01, step2H, pedW - 0.01, pal.concrete);

  // Core: 4 vertical open-lattice steel corner chords
  const legH = Math.max(0.04, legTopY - cr.baseY);
  const lo = half - leg * 0.5;
  for (const [du, dv] of [
    [-lo, -lo],
    [lo, -lo],
    [lo, lo],
    [-lo, lo],
  ]) {
    f.box(m, cu + du, cr.baseY, cv + dv, leg, legH, leg, mastCol);
  }

  // Top machined dark-steel slewing ring collar right up to cr.mastTopY
  f.box(m, cu, legTopY, cv, mastW + 0.006, collarH, mastW + 0.006, P.steelDark, { top: P.steel });

  // Near-only lattice horizontal battens, access ladder & building tie-in collars
  detail(f, () => {
    const bt = 0.0026; // inset >= 0.0017 inside 0.006..0.007 leg faces -> zero coplanar
    const span = mastW - leg * 2 - 0.003;
    const step = compact ? 0.062 : 0.056;
    const battenCol = shade(mastCol, 0.86);

    if (span > 0.005) {
      for (let y = cr.baseY + step * 0.6; y < legTopY - 0.016; y += step) {
        // U-bars on -v and +v faces
        f.box(m, cu, y, cv - lo, span, bt, bt, battenCol);
        f.box(m, cu, y, cv + lo, span, bt, bt, battenCol);
        // V-bars on -u and +u faces (staggered vertically by bt + 0.003 -> zero corner coplanar)
        const yv = y + bt + 0.003;
        if (yv < legTopY - 0.012) {
          f.box(m, cu - lo, yv, cv, bt, bt, span, battenCol);
          f.box(m, cu + lo, yv, cv, bt, bt, span, battenCol);
        }
      }
    }

    // Horizontal steel tie-in collars anchoring crane mast back to rising building every ~3 floors
    if (tieTopY > cr.baseY + FLOOR_H * 1.4) {
      const tieStep = FLOOR_H * 3;
      const tieCol = P.steelDark;
      const isEast = cu > (su0 + su1) * 0.5;
      const bEdgeU = isEast ? su1 : su0;
      const armU0 = isEast ? bEdgeU + 0.003 : cu + half + 0.003;
      const armU1 = isEast ? cu - half - 0.003 : bEdgeU - 0.003;
      const clampedV = Math.max(sv0 + 0.02, Math.min(sv1 - 0.02, cv));

      for (let ty = cr.baseY + FLOOR_H * 1.6; ty < Math.min(tieTopY - 0.025, legTopY - 0.04); ty += tieStep) {
        if (armU1 > armU0 + 0.004) {
          if (Math.abs(cv - clampedV) < 0.01) {
            f.rbox(m, armU0, cv - 0.004, armU1, cv + 0.004, ty, 0.007, tieCol);
          } else {
            // Corner L-bracket separated vertically by 0.009 so arms never share a plane
            const vMin = Math.min(cv + half + 0.003, clampedV);
            const vMax = Math.max(cv + half + 0.003, clampedV);
            if (vMax > vMin + 0.004) {
              f.rbox(m, cu - 0.004, vMin, cu + 0.004, vMax, ty, 0.006, tieCol);
            }
            f.rbox(m, armU0, clampedV - 0.004, armU1, clampedV + 0.004, ty + 0.0085, 0.006, tieCol);
          }
        }
      }
    }
  });
}

/**
 * Stationary exterior rack-and-pinion hoist rail mast up to `hoist.maxY + 0.06`.
 * Leaves the climbing cage to `ConstructionAnim3D`.
 */
function emitStaticHoistRail(
  f: Frame,
  hoist: HoistLayout,
  pal: SitePalette,
  buildEastU: number
): void {
  if (!hoist.enabled) return;
  const s = f.b.s;
  const m = f.b.m;
  const hu = hoist.localU;
  const hv = hoist.localV;
  const topY = hoist.maxY + 0.06;
  const baseY = 0.0115;
  const plateH = 0.0075;
  const railBaseY = baseY + plateH;
  const railH = Math.max(0.06, topY - railBaseY);
  const railW = 0.006;
  const railOff = 0.012;

  // Ground concrete base pad
  f.box(s, hu, baseY, hv, 0.028, plateH, 0.042, pal.concreteDark, { top: pal.concrete });

  // Core: twin vertical steel guide rails + yellow top pulley cap
  f.box(m, hu, railBaseY, hv - railOff, railW, railH, railW, P.steel);
  f.box(m, hu, railBaseY, hv + railOff, railW, railH, railW, P.steel);
  f.box(m, hu, topY, hv, 0.012, 0.008, railOff * 2 + railW + 0.005, pal.yellow);

  // Near-only cross-rungs & building wall tie-backs
  detail(f, () => {
    const rungW = 0.0026; // inset 0.0017 inside 0.006 rail faces
    const rungSpan = railOff * 2 - railW - 0.003;
    for (let y = railBaseY + 0.03; y < topY - 0.015; y += 0.055) {
      f.box(m, hu, y, hv, rungW, rungW, rungSpan, P.steelDark);
    }
    const tieU0 = buildEastU + 0.003;
    const tieU1 = hu - railW * 0.5 - 0.003;
    if (tieU1 > tieU0 + 0.004) {
      for (let y = FLOOR_H; y < topY - 0.03; y += FLOOR_H * 2) {
        f.rbox(m, tieU0, hv - railOff - 0.0018, tieU1, hv - railOff + 0.0018, y, 0.005, P.steelDark);
        f.rbox(m, tieU0, hv + railOff - 0.0018, tieU1, hv + railOff + 0.0018, y, 0.005, P.steelDark);
      }
    }
  });
}

/**
 * Corner-separated tubular steel scaffolding with optional safety netting & wooden walk-planks.
 * Horizontal rails span strictly between uprights; walk-planks stop short of corners.
 */
function emitScaffolding(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  baseY: number,
  topY: number,
  sides: [boolean, boolean, boolean, boolean], // [0=+v, 1=+u, 2=-v, 3=-u]
  scOff: number,
  pal: SitePalette,
  opts: {
    netSides?: number[];
    netY0?: number;
    netY1?: number;
    netCol?: RGB;
    hoistGapV?: number | null;
  } = {}
): void {
  const s = f.b.s;
  const m = f.b.m;
  const h = topY - baseY;
  if (h < 0.03) return;

  const scCol = rgb('#7f8790');
  const railCol = rgb('#6c747d');
  const postW = 0.006;
  const postHalf = postW * 0.5;
  const railW = 0.0026; // inset 0.0017 from 0.006 upright faces
  const gap = 0.0025;
  const au0 = u0 - scOff;
  const au1 = u1 + scOff;
  const av0 = v0 - scOff;
  const av1 = v1 + scOff;
  const stepY = Math.max(0.055, FLOOR_H * 0.75);

  const emitSideU = (vc: number, isFront: boolean): void => {
    const n = Math.max(2, Math.round((au1 - au0) / 0.24));
    const xs: number[] = [];
    for (let i = 0; i <= n; i++) xs.push(au0 + (i / n) * (au1 - au0));
    // Core uprights
    for (let i = 0; i <= n; i++) {
      f.box(m, xs[i], baseY, vc, postW, h, postW, scCol);
    }
    // Near-only horizontal ledgers & top walk-planks
    detail(f, () => {
      for (let y = baseY + stepY * 0.8; y < topY - 0.008; y += stepY) {
        for (let i = 0; i < n; i++) {
          const sa = xs[i] + postHalf + gap;
          const sb = xs[i + 1] - postHalf - gap;
          if (sb > sa + 0.005) {
            f.rbox(m, sa, vc - railW * 0.5, sb, vc + railW * 0.5, y, railW, railCol);
          }
        }
      }
      // Wooden walk-plank on top working tier, cleanly between building wall and upright plane
      const plankY = Math.max(baseY + 0.03, topY - stepY * 0.55);
      const pv0 = isFront ? v1 + 0.003 : vc + postHalf + 0.0025;
      const pv1 = isFront ? vc - postHalf - 0.0025 : v0 - 0.003;
      if (pv1 > pv0 + 0.004) {
        f.rbox(s, au0 + postHalf + 0.005, pv0, au1 - postHalf - 0.005, pv1, plankY, 0.005, pal.timber);
      }
    });
  };

  const emitSideV = (uc: number, isEast: boolean): void => {
    // Keep uprights clear of U-side corner uprights by inset (scOff > postW)
    const spanStart = av0 + postW + 0.012;
    const spanEnd = av1 - postW - 0.012;
    if (spanEnd <= spanStart + 0.04) return;

    const n = Math.max(1, Math.round((spanEnd - spanStart) / 0.24));
    const ys: number[] = [];
    const hoistV = isEast ? opts.hoistGapV : null;
    for (let i = 0; i <= n; i++) {
      const py = spanStart + (i / n) * (spanEnd - spanStart);
      if (hoistV != null && Math.abs(py - hoistV) < 0.05) continue;
      ys.push(py);
    }
    for (const py of ys) {
      f.box(m, uc, baseY, py, postW, h, postW, scCol);
    }
    detail(f, () => {
      for (let y = baseY + stepY * 0.8 + 0.004; y < topY - 0.008; y += stepY) {
        for (let i = 0; i < ys.length - 1; i++) {
          if (hoistV != null && ys[i] < hoistV && ys[i + 1] > hoistV) continue;
          const sa = ys[i] + postHalf + gap;
          const sb = ys[i + 1] - postHalf - gap;
          if (sb > sa + 0.005) {
            f.rbox(m, uc - railW * 0.5, sa, uc + railW * 0.5, sb, y, railW, railCol);
          }
        }
      }
      const plankY = Math.max(baseY + 0.03, topY - stepY * 0.55) + 0.008;
      const pu0 = isEast ? u1 + 0.003 : uc + postHalf + 0.0025;
      const pu1 = isEast ? uc - postHalf - 0.0025 : u0 - 0.003;
      if (pu1 > pu0 + 0.004) {
        if (hoistV != null) {
          if (hoistV - 0.055 > spanStart + 0.01) {
            f.rbox(s, pu0, spanStart, pu1, hoistV - 0.055, plankY, 0.005, pal.timber);
          }
          if (spanEnd - 0.01 > hoistV + 0.055) {
            f.rbox(s, pu0, hoistV + 0.055, pu1, spanEnd, plankY, 0.005, pal.timber);
          }
        } else {
          f.rbox(s, pu0, spanStart, pu1, spanEnd, plankY, 0.005, pal.timber);
        }
      }
    });
  };

  if (sides[0]) emitSideU(av1, true);
  if (sides[2]) emitSideU(av0, false);
  if (sides[1]) emitSideV(au1, true);
  if (sides[3]) emitSideV(au0, false);

  // Safety netting panels cleanly offset 0.004 outside the upright outer faces
  if (opts.netSides && opts.netY0 != null && opts.netY1 != null && opts.netY1 > opts.netY0 + 0.02) {
    const netCol = opts.netCol ?? pal.net;
    const ny0 = opts.netY0;
    const ny1 = opts.netY1;
    const netTh = 0.003;
    const netGap = postHalf + 0.004;
    for (const side of opts.netSides) {
      if (side === 0 && sides[0]) {
        f.rbox(s, au0 + 0.006, av1 + netGap, au1 - 0.006, av1 + netGap + netTh, ny0, ny1 - ny0, netCol);
      } else if (side === 2 && sides[2]) {
        f.rbox(s, au0 + 0.006, av0 - netGap - netTh, au1 - 0.006, av0 - netGap, ny0, ny1 - ny0, netCol);
      } else if (side === 3 && sides[3]) {
        f.rbox(s, au0 - netGap - netTh, av0 + 0.014, au0 - netGap, av1 - 0.014, ny0, ny1 - ny0, netCol);
      } else if (side === 1 && sides[1]) {
        const hoistV = opts.hoistGapV;
        if (hoistV != null) {
          if (hoistV - 0.055 > av0 + 0.02) {
            f.rbox(s, au1 + netGap, av0 + 0.014, au1 + netGap + netTh, hoistV - 0.055, ny0, ny1 - ny0, netCol);
          }
          if (av1 - 0.02 > hoistV + 0.055) {
            f.rbox(s, au1 + netGap, hoistV + 0.055, au1 + netGap + netTh, av1 - 0.014, ny0, ny1 - ny0, netCol);
          }
        } else {
          f.rbox(s, au1 + netGap, av0 + 0.014, au1 + netGap + netTh, av1 - 0.014, ny0, ny1 - ny0, netCol);
        }
      }
    }
  }
}

/**
 * 3D slanted rectangular timber/roof slab running along U from `u0..u1`, sloped in V-Y from
 * `(va, ya)` to `(vb, yb)` with vertical thickness `th` (outward top, bottom, and edge quads).
 */
function emitSlopedSlabU(
  f: Frame,
  bat: GeoBatch,
  u0: number,
  u1: number,
  va: number,
  ya: number,
  vb: number,
  yb: number,
  th: number,
  col: RGB,
  edgeCol?: RGB
): void {
  const ec = edgeCol ?? shade(col, 0.86);
  // Orient so (va, ya) -> (vb, yb) has outward top normal +Y
  const forward = vb < va; // front slope goes v1 -> vm (vb < va); back slope goes v0 -> vm (vb > va)
  if (forward) {
    // Top face (+Y, +V)
    f.quad(bat, [u0, ya + th, va], [u1, ya + th, va], [u1, yb + th, vb], [u0, yb + th, vb], col);
    // Underside (-Y, -V)
    f.quad(bat, [u0, yb, vb], [u1, yb, vb], [u1, ya, va], [u0, ya, va], ec);
    // Lower eave fascia (+V)
    f.quad(bat, [u0, ya, va], [u1, ya, va], [u1, ya + th, va], [u0, ya + th, va], ec);
    // Upper edge (-V)
    f.quad(bat, [u1, yb, vb], [u0, yb, vb], [u0, yb + th, vb], [u1, yb + th, vb], ec);
    // +U end
    f.quad(bat, [u1, ya, va], [u1, yb, vb], [u1, yb + th, vb], [u1, ya + th, va], ec);
    // -U end
    f.quad(bat, [u0, yb, vb], [u0, ya, va], [u0, ya + th, va], [u0, yb + th, vb], ec);
  } else {
    // Back slope: va < vb (v0 -> vm), top normal (+Y, -V)
    f.quad(bat, [u1, ya + th, va], [u0, ya + th, va], [u0, yb + th, vb], [u1, yb + th, vb], col);
    // Underside (-Y, +V)
    f.quad(bat, [u1, yb, vb], [u0, yb, vb], [u0, ya, va], [u1, ya, va], ec);
    // Lower eave fascia (-V)
    f.quad(bat, [u1, ya, va], [u0, ya, va], [u0, ya + th, va], [u1, ya + th, va], ec);
    // Upper edge (+V)
    f.quad(bat, [u0, yb, vb], [u1, yb, vb], [u1, yb + th, vb], [u0, yb + th, vb], ec);
    // +U end
    f.quad(bat, [u1, yb, vb], [u1, ya, va], [u1, ya + th, va], [u1, yb + th, vb], ec);
    // -U end
    f.quad(bat, [u0, ya, va], [u0, yb, vb], [u0, yb + th, vb], [u0, ya + th, va], ec);
  }
}

/** Stacked timber lumber bundle resting on sleepers (always near-only detail). */
function emitLumberStack(f: Frame, u: number, v: number, baseY: number, len: number, pal: SitePalette): void {
  const s = f.b.s;
  // Two cross-sleepers
  f.box(s, u - len * 0.3, baseY, v, 0.012, 0.007, 0.044, pal.timberDark);
  f.box(s, u + len * 0.3, baseY, v, 0.012, 0.007, 0.044, pal.timberDark);
  // 3 cleanly separated tiers of pine planks
  for (let tier = 0; tier < 3; tier++) {
    const ty = baseY + 0.007 + tier * 0.01;
    const w = len * (1 - tier * 0.08);
    f.box(s, u, ty, v - 0.011, w, 0.007, 0.016, tier % 2 === 0 ? pal.timber : pal.sheathing);
    f.box(s, u, ty, v + 0.011, w, 0.007, 0.016, tier % 2 === 1 ? pal.timber : pal.sheathing);
  }
}

/** Compact site office container/trailer (near-only detail, zero emissives). */
function emitSiteTrailer(
  f: Frame,
  u: number,
  v: number,
  baseY: number,
  len: number,
  wid: number,
  h: number,
  doubleStack: boolean,
  pal: SitePalette
): void {
  const s = f.b.s;
  const m = f.b.m;
  const body1 = rgb('#d9dfe4');
  const body2 = rgb('#3f6e96');
  // Ground blocks
  f.box(s, u - len * 0.34, baseY, v, 0.018, 0.006, wid - 0.008, pal.concreteDark);
  f.box(s, u + len * 0.34, baseY, v, 0.018, 0.006, wid - 0.008, pal.concreteDark);
  const y1 = baseY + 0.006;
  f.box(s, u, y1, v, len, h, wid, body1, { top: shade(body1, 0.92) });
  // Door & unlit office window on +v face (0.003 proud)
  f.face(s, u, v + wid * 0.5, 0, 1, -len * 0.36, -len * 0.14, y1 + 0.005, y1 + h * 0.82, P.steelDark, 0, 0.003);
  f.face(f.b.g, u, v + wid * 0.5, 0, 1, -len * 0.02, len * 0.34, y1 + h * 0.34, y1 + h * 0.76, P.winDay, 0, 0.003);

  if (doubleStack) {
    const y2 = y1 + h;
    // Slightly inset upper container -> zero coplanar sides with lower container
    const len2 = len - 0.008;
    const wid2 = wid - 0.006;
    f.box(m, u, y2, v, len2, h * 0.92, wid2, body2, { top: shade(body2, 1.08) });
    f.face(f.b.g, u, v + wid2 * 0.5, 0, 1, -len2 * 0.32, len2 * 0.32, y2 + h * 0.3, y2 + h * 0.7, P.winDay, 0, 0.003);
    // Compact rooftop AC box on upper trailer
    f.box(m, u + len2 * 0.25, y2 + h * 0.92, v, 0.028, 0.014, 0.024, P.hvac);
  } else {
    f.box(m, u + len * 0.28, y1 + h, v, 0.024, 0.012, 0.022, P.hvac);
  }
}

/** Checks whether `(u, v)` stays safely clear of an active excavator or mixer anchor. */
function isClearOfProp(
  u: number,
  v: number,
  prop: { enabled: boolean; localU: number; localV: number },
  minDist: number
): boolean {
  if (!prop.enabled) return true;
  return Math.hypot(u - prop.localU, v - prop.localV) >= minDist;
}

/* ------------------------------------------------------------------------------------------ */
/* TIER 1: SMALL (Cottages, Houses, Small Shops, Workshops, Rural — NO tower crane)            */
/* ------------------------------------------------------------------------------------------ */
function buildSmallSite(lot: Lot, layout: ConstructionSiteLayout, pal: SitePalette): void {
  const { f, hu, hv, lit, r } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const { stage } = layout;
  const progress = lot.t.buildProgress;
  const isLit = lit > 0;
  const seed = lot.tx * 131 + lot.ty * 37;

  // Graded sandy earth site pad (y = 0.002..0.009)
  pad(f, -hu + 0.018, -hv + 0.018, hu - 0.018, hv - 0.018, pal.earth, 0.002, 0.007);

  // Subtle wooden stake perimeter fence (near-only detail, y = 0.0115)
  emitSiteFence(f, -hu + 0.026, -hv + 0.026, hu - 0.026, hv - 0.026, 0.0115, 0.028, 'stakes', pal);

  // Inner house footprint inset slightly so small sites show a tidy workyard & mixer room
  const extraInset = hu <= 0.55 && hv <= 0.55 ? 0.048 : 0.036;
  const su0 = layout.bu0 + extraInset;
  const su1 = layout.bu1 - extraInset;
  const sv0 = layout.bv0 + extraInset;
  const sv1 = layout.bv1 - extraInset;
  const um = (su0 + su1) * 0.5;
  const vm = (sv0 + sv1) * 0.5;
  const bw = su1 - su0;
  const bd = sv1 - sv0;

  // Staging point in front-left yard (guaranteed clear of mixer at +u, +v)
  const yardU = -hu + Math.min(0.18, hu * 0.34);
  const yardV = hv - 0.088;

  // Target wall & roof geometry for small buildings
  const wallH = Math.max(0.115, Math.min(FLOOR_H * 2.2, layout.targetH * 0.66));
  const roofH = Math.max(0.068, Math.min(0.135, bd * 0.24));
  const foundBaseY = 0.0115;
  const foundTopY = 0.032;

  if (stage === 'excavation') {
    // Dark dug soil footing border (y = 0.0115..0.017)
    const dugCol = weatherCol(lot, rgb('#6e5842'));
    f.rbox(s, su0 - 0.024, sv0 - 0.024, su1 + 0.024, sv1 + 0.024, foundBaseY, 0.0055, dugCol);

    if (layout.excavator.enabled) {
      // Multi-tile small excavation: perimeter concrete strip footings leaving pit center clear for excavator
      emitBorderRing(f, s, su0, sv0, su1, sv1, 0.017, 0.014, 0.042, pal.concrete);
    } else {
      // Poured pale concrete foundation slab (y = 0.017..0.032)
      f.rbox(s, su0, sv0, su1, sv1, 0.017, foundTopY - 0.017, pal.concreteDark, { top: pal.concrete });
    }

    // Near-only: gravel mound, stacked pine lumber, sawhorse
    detail(f, () => {
      if (isClearOfProp(yardU, yardV, layout.mixer, 0.14)) {
        emitLumberStack(f, yardU, yardV, foundBaseY, 0.13, pal);
      }
      const moundU = su0 - 0.055;
      const moundV = vm;
      if (moundU > -hu + 0.075 && isClearOfProp(moundU, moundV, layout.mixer, 0.14)) {
        f.cyl(s, moundU, foundBaseY, moundV, 0.042, 0.03, P.gravel, 8, 0.007);
      }
      // Small wooden sawhorse beside foundation
      const shU = um - 0.06;
      const shV = sv1 + 0.042;
      if (shV < hv - 0.06 && isClearOfProp(shU, shV, layout.mixer, 0.14)) {
        f.box(s, shU, foundBaseY + 0.022, shV, 0.055, 0.006, 0.008, pal.timber);
        f.box(s, shU - 0.02, foundBaseY, shV, 0.005, 0.022, 0.018, pal.timberDark);
        f.box(s, shU + 0.02, foundBaseY, shV, 0.005, 0.022, 0.018, pal.timberDark);
      }
    });
    return;
  }

  // Foundation slab for framing / cladding / finishing
  f.rbox(s, su0, sv0, su1, sv1, foundBaseY, foundTopY - foundBaseY, pal.concreteDark, { top: pal.concrete });

  const wu0 = su0 + 0.006;
  const wu1 = su1 - 0.006;
  const wv0 = sv0 + 0.006;
  const wv1 = sv1 - 0.006;

  // Exposed A-frame timber roof trusses helper (used in late framing & cladding)
  const emitTimberTrusses = (eaveY: number, partial: boolean): void => {
    const nTruss = Math.max(3, Math.round(bw / 0.17) + 1);
    const activeCount = partial ? Math.max(2, Math.ceil(nTruss * 0.65)) : nTruss;
    const peakY = eaveY + roofH;
    const tw = 0.011;
    const th = 0.009;
    const ov = 0.012;

    for (let i = 0; i < activeCount; i++) {
      const tu = wu0 + 0.008 + (i / (nTruss - 1)) * (wu1 - wu0 - 0.016);
      // Bottom tie-beam (resting atop wall plate)
      f.rbox(s, tu - tw * 0.5, wv0 + 0.014, tu + tw * 0.5, wv1 - 0.014, eaveY + 0.002, 0.008, pal.timberDark);
      // Slanted front (+v) and back (-v) rafters
      emitSlopedSlabU(f, s, tu - tw * 0.5, tu + tw * 0.5, wv1 + ov, eaveY + 0.004, vm + 0.005, peakY - 0.005, th, pal.timber);
      emitSlopedSlabU(f, s, tu - tw * 0.5, tu + tw * 0.5, wv0 - ov, eaveY + 0.004, vm - 0.005, peakY - 0.005, th, pal.timber);
      // Central king post (near-only detail)
      detail(f, () => {
        const kpH = peakY - (eaveY + 0.012) - 0.006;
        if (kpH > 0.015) {
          f.box(s, tu, eaveY + 0.01, vm, 0.007, kpH, 0.007, pal.timberDark);
        }
      });
    }

    // Continuous ridge beam crowning the trusses (cleanly above rafter ends)
    const ridgeEndU = wu0 + 0.008 + ((activeCount - 1) / (nTruss - 1)) * (wu1 - wu0 - 0.016) + tw * 0.5;
    f.rbox(s, wu0 + 0.002, vm - 0.006, ridgeEndU + 0.004, vm + 0.006, peakY + 0.002, 0.011, pal.timberDark);

    // Near-only horizontal roof purlins sitting proud of the rafter top plane
    detail(f, () => {
      if (activeCount >= 2) {
        const midY = eaveY + 0.004 + roofH * 0.48 + th + 0.0025;
        const midFrontV = vm + (wv1 + ov - vm) * 0.52;
        const midBackV = vm - (vm - (wv0 - ov)) * 0.52;
        f.rbox(s, wu0 + 0.002, midFrontV - 0.004, ridgeEndU + 0.002, midFrontV + 0.004, midY, 0.0055, pal.sheathing);
        f.rbox(s, wu0 + 0.002, midBackV - 0.004, ridgeEndU + 0.002, midBackV + 0.004, midY, 0.0055, pal.sheathing);
      }
    });
  };

  if (stage === 'framing') {
    const postW = 0.016;
    const plateH = 0.012;
    const eaveY = foundTopY + wallH;

    // Core: 4 corner timber posts + mid-span posts on wider lots
    for (const [pu, pv] of [
      [wu0 + postW * 0.5, wv0 + postW * 0.5],
      [wu1 - postW * 0.5, wv0 + postW * 0.5],
      [wu1 - postW * 0.5, wv1 - postW * 0.5],
      [wu0 + postW * 0.5, wv1 - postW * 0.5],
    ]) {
      f.box(s, pu, foundTopY, pv, postW, wallH, postW, pal.timberDark);
    }

    // Non-overlapping top wall plate ring resting on corner posts
    emitBorderRing(f, s, wu0, wv0, wu1, wv1, eaveY, plateH, postW, pal.timber);

    // Intermediate timber floor deck on taller 2-story small homes
    if (wallH >= FLOOR_H * 1.6) {
      f.rbox(s, wu0 + postW + 0.003, wv0 + postW + 0.003, wu1 - postW - 0.003, wv1 - postW - 0.003, foundTopY + FLOOR_H, 0.009, pal.sheathing);
    }

    // Near-only perimeter wall studs & framing lintels
    detail(f, () => {
      const studW = 0.0075;
      const nU = Math.max(3, Math.round(bw / 0.095));
      for (let i = 1; i < nU; i++) {
        const su = wu0 + (i / nU) * (wu1 - wu0);
        // Leave front center doorway gap on +v
        if (Math.abs(su - um) > 0.042) {
          f.box(s, su, foundTopY, wv1 - postW * 0.5, studW, wallH - 0.002, studW, pal.timber);
        }
        f.box(s, su, foundTopY, wv0 + postW * 0.5, studW, wallH - 0.002, studW, pal.timber);
      }
      const nV = Math.max(3, Math.round(bd / 0.095));
      for (let j = 1; j < nV; j++) {
        const sv = wv0 + (j / nV) * (wv1 - wv0);
        f.box(s, wu0 + postW * 0.5, foundTopY, sv, studW, wallH - 0.002, studW, pal.timber);
        f.box(s, wu1 - postW * 0.5, foundTopY, sv, studW, wallH - 0.002, studW, pal.timber);
      }
      // Door header beam across front doorway opening
      f.rbox(s, um - 0.04, wv1 - postW + 0.003, um + 0.04, wv1 - 0.003, foundTopY + Math.min(wallH * 0.72, 0.082), 0.008, pal.timberDark);

      // Stacked lumber in front-left yard
      if (isClearOfProp(yardU, yardV, layout.mixer, 0.14)) {
        emitLumberStack(f, yardU, yardV, foundBaseY, 0.14, pal);
      }
    });

    // Exposed pitched A-frame roof trusses begin going up past 34%
    if (progress >= 34) {
      emitTimberTrusses(eaveY + plateH, progress < 42);
    }

    // Light painter's trestle scaffolding on front (+v) and left (-u) sides
    emitScaffolding(f, wu0, wv0, wu1, wv1, foundBaseY, eaveY + 0.015, [true, false, false, true], 0.018, pal);
    return;
  }

  if (stage === 'cladding') {
    const wallFrac = 0.72 + Math.max(0, Math.min(1, (progress - 48) / 28)) * 0.28;
    const curWallH = wallH * wallFrac;
    const eaveY = foundTopY + wallH;
    const plateH = 0.011;

    // Style-matched rising exterior walls
    f.rbox(s, wu0, wv0, wu1, wv1, foundTopY, curWallH, pal.wall, { top: shade(pal.concrete, 0.94) });

    // Exposed upper timber corner posts if wall hasn't reached full eave yet
    if (wallH - curWallH > 0.012) {
      const remH = wallH - curWallH;
      const pw = 0.014;
      for (const [pu, pv] of [
        [wu0 + pw * 0.5 + 0.003, wv0 + pw * 0.5 + 0.003],
        [wu1 - pw * 0.5 - 0.003, wv0 + pw * 0.5 + 0.003],
        [wu1 - pw * 0.5 - 0.003, wv1 - pw * 0.5 - 0.003],
        [wu0 + pw * 0.5 + 0.003, wv1 - pw * 0.5 - 0.003],
      ]) {
        f.box(s, pu, foundTopY + curWallH, pv, pw, remH, pw, pal.timberDark);
      }
    }
    // Top wall plate + full exposed roof trusses above the rising walls
    emitBorderRing(f, s, wu0 + 0.003, wv0 + 0.003, wu1 - 0.003, wv1 - 0.003, eaveY, plateH, 0.014, pal.timber);
    emitTimberTrusses(eaveY + plateH, false);

    // Framed dark unglazed window openings & doorway cutout (non-emissive)
    const winY0 = foundTopY + 0.032;
    const winY1 = Math.min(foundTopY + curWallH - 0.014, winY0 + 0.044);
    if (winY1 > winY0 + 0.018) {
      const darkOpen = rgb('#252a30');
      const baysU = Math.max(2, Math.round(bw / 0.22));
      for (let i = 0; i < baysU; i++) {
        const cu = wu0 + ((i + 0.5) / baysU) * (wu1 - wu0);
        // Front doorway in middle if odd, else windows flanking
        const isDoor = baysU >= 3 && i === Math.floor(baysU / 2);
        if (isDoor) {
          f.face(s, cu, wv1, 0, 1, -0.024, 0.024, foundTopY + 0.004, winY1, darkOpen, 0, 0.0035);
        } else {
          f.face(s, cu, wv1, 0, 1, -0.025, 0.025, winY0, winY1, darkOpen, 0, 0.0035);
        }
        f.face(s, cu, wv0, 0, -1, -0.025, 0.025, winY0, winY1, darkOpen, 0, 0.0035);
      }
      // Side unglazed openings
      f.face(s, wu0, vm, -1, 0, -0.026, 0.026, winY0, winY1, darkOpen, 0, 0.0035);
      f.face(s, wu1, vm, 1, 0, -0.026, 0.026, winY0, winY1, darkOpen, 0, 0.0035);

      // Near-only wooden sills under openings
      detail(f, () => {
        f.face(s, um, wv1, 0, 1, -(bw * 0.44), bw * 0.44, winY0 - 0.006, winY0 - 0.001, pal.timber, 0, 0.005);
      });
    }

    // Side scaffolding on two sides (+u, -u)
    emitScaffolding(f, wu0, wv0, wu1, wv1, foundBaseY, eaveY + 0.02, [false, true, false, true], 0.018, pal);

    // Near-only stacked roof tile pallet in yard
    detail(f, () => {
      if (isClearOfProp(yardU, yardV, layout.mixer, 0.14)) {
        f.box(s, yardU, foundBaseY, yardV, 0.095, 0.008, 0.06, pal.timberDark);
        f.box(s, yardU, foundBaseY + 0.008, yardV, 0.086, 0.024, 0.052, pal.roof, { top: shade(pal.roof, 1.1) });
      }
    });
    return;
  }

  // Stage 4: 'finishing' (76..99%) — Complete walls, installed glass (dim work-light if lit), half-shingled roof!
  const eaveY = foundTopY + wallH;
  const peakY = eaveY + roofH;
  f.rbox(s, wu0, wv0, wu1, wv1, foundTopY, wallH, pal.wall, { top: pal.timberDark });

  // Gable end triangles closing attic beneath overhanging pitched roof
  const gableCol = shade(pal.wall, 0.94);
  f.tri(s, [wu1, eaveY, wv1], [wu1, eaveY, wv0], [wu1, peakY, vm], gableCol);
  f.tri(s, [wu0, eaveY, wv0], [wu0, eaveY, wv1], [wu0, peakY, vm], gableCol);

  // Half-shingled pitched roof (unmistakable "almost done" look!):
  // Back slope (-v) fully shingled; Front slope (+v) left half shingled, right half exposed sheathing!
  const ru0 = wu0 - 0.016;
  const ru1 = wu1 + 0.016;
  const ov = 0.018;
  const tileTh = 0.012;
  const sheathTh = 0.006;

  // Back slope fully tiled
  emitSlopedSlabU(f, s, ru0, ru1, wv0 - ov, eaveY - 0.002, vm - 0.002, peakY + 0.002, tileTh, pal.roof);
  // Front slope left half fully tiled
  emitSlopedSlabU(f, s, ru0, um - 0.003, wv1 + ov, eaveY - 0.002, vm + 0.002, peakY + 0.002, tileTh, pal.roof);
  // Front slope right half exposed pale plywood sheathing (clean 0.006 step lower than tiles)
  emitSlopedSlabU(f, s, um + 0.003, ru1, wv1 + ov, eaveY - 0.002, vm + 0.002, peakY + 0.002, sheathTh, pal.sheathing, pal.timber);

  // Ridge cap running full length along apex (above both slopes)
  f.rbox(s, ru0 - 0.002, vm - 0.008, ru1 + 0.002, vm + 0.008, peakY + tileTh + 0.002, 0.01, shade(pal.roof, 0.84));

  // Installed glazed windows (f.b.g); 1-2 windows carry gentle dim work-light (0.28..0.42) ONLY if lit > 0
  const winY0 = foundTopY + 0.034;
  const winY1 = Math.min(eaveY - 0.018, winY0 + 0.048);
  const doorH = Math.min(wallH * 0.72, 0.078);
  // Front door
  f.face(s, um, wv1, 0, 1, -0.024, 0.024, foundTopY + 0.003, foundTopY + doorH, P.door, 0, 0.0035);
  // Front entry concrete steps
  f.box(s, um, foundBaseY, wv1 + 0.022, 0.082, 0.01, 0.032, pal.concrete);
  f.box(s, um, foundBaseY + 0.01, wv1 + 0.014, 0.074, 0.01, 0.018, shade(pal.concrete, 1.05));

  if (winY1 > winY0 + 0.018) {
    const winCol = P.winDay;
    const workLightCol = mix(P.winDay, rgb('#ffd890'), 0.25);
    const frontOff = Math.min(bw * 0.3, Math.max(0.08, bw * 0.27));
    const winHW = Math.min(0.026, bw * 0.09);
    // Front left & right windows (1 lit work-lamp if powered)
    const litLeft = isLit && hash01(seed, 1, 901) < 0.75;
    const litRight = isLit && !litLeft;
    f.face(g, um - frontOff, wv1, 0, 1, -winHW, winHW, winY0, winY1, litLeft ? workLightCol : winCol, litLeft ? 0.34 : 0, 0.0035);
    f.face(g, um + frontOff, wv1, 0, 1, -winHW, winHW, winY0, winY1, litRight ? workLightCol : winCol, litRight ? 0.3 : 0, 0.0035);
    // Side & back windows
    const litSide = isLit && r(641) < 0.65;
    f.face(g, wu0, vm, -1, 0, -0.028, 0.028, winY0, winY1, litSide ? workLightCol : winCol, litSide ? 0.32 : 0, 0.0035);
    f.face(g, wu1, vm, 1, 0, -0.028, 0.028, winY0, winY1, winCol, 0, 0.0035);
    f.face(g, um, wv0, 0, -1, -0.032, 0.032, winY0, winY1, winCol, 0, 0.0035);
  }

  // Near-only finishing details: exposed roof battens on sheathing half, finishing ladder, blue tarp over material stack
  detail(f, () => {
    // 2 thin timber battens on the un-shingled front-right roof half (0.003 proud of sheathing top)
    for (const frac of [0.3, 0.68]) {
      const bv = vm + 0.002 + (wv1 + ov - (vm + 0.002)) * frac;
      const by = peakY + 0.002 - (peakY - eaveY + 0.004) * frac + sheathTh + 0.0025;
      f.rbox(s, um + 0.008, bv - 0.0035, ru1 - 0.006, bv + 0.0035, by, 0.0045, pal.timberDark);
    }

    // Compact aluminum finishing ladder leaning against front-right wall
    const ladU = um + Math.min(0.11, bw * 0.25);
    const ladV = wv1 + 0.018;
    const ladH = Math.min(wallH + 0.01, 0.14);
    f.box(m, ladU - 0.01, foundBaseY, ladV, 0.004, ladH, 0.004, P.steel);
    f.box(m, ladU + 0.01, foundBaseY, ladV, 0.004, ladH, 0.004, P.steel);
    for (let ry = foundBaseY + 0.02; ry < foundBaseY + ladH - 0.012; ry += 0.022) {
      f.box(m, ladU, ry, ladV, 0.015, 0.0028, 0.0028, P.steel);
    }

    // Blue waterproof tarp draped over remaining supplies in front-left yard
    if (isClearOfProp(yardU, yardV, layout.mixer, 0.14)) {
      f.box(s, yardU, foundBaseY, yardV, 0.095, 0.024, 0.056, pal.tarpBlue, { top: shade(pal.tarpBlue, 1.12) });
      f.box(s, yardU, foundBaseY + 0.024, yardV, 0.072, 0.008, 0.036, shade(pal.tarpBlue, 1.06));
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* TIER 2: MEDIUM (Townhouses, Mid-Rise Apartments, Factories, Civic, Schools, Hospitals)      */
/* ------------------------------------------------------------------------------------------ */
function buildMediumSite(lot: Lot, layout: ConstructionSiteLayout, pal: SitePalette): void {
  const { f, hu, hv, lit } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const { stage, floors, topFrame, coreTopY } = layout;
  const progress = lot.t.buildProgress;
  const isLit = lit > 0;
  const seed = lot.tx * 131 + lot.ty * 37;

  // Compacted gravel yard (y = 0.002..0.009)
  pad(f, -hu + 0.018, -hv + 0.018, hu - 0.018, hv - 0.018, P.gravel, 0.002, 0.007);

  // Painted hoarding fence with safety-yellow top rail & gate
  emitSiteFence(f, -hu + 0.024, -hv + 0.024, hu - 0.024, hv - 0.024, 0.0115, 0.036, 'hoarding', pal);

  // Building envelope cleanly inset by 0.030 from bu0..bu1 (gives full crane/hoist/scaffold clearance)
  const su0 = layout.bu0 + 0.03;
  const su1 = layout.bu1 - 0.03;
  const sv0 = layout.bv0 + 0.03;
  const sv1 = layout.bv1 - 0.03;
  const um = (su0 + su1) * 0.5;
  const vm = (sv0 + sv1) * 0.5;
  const bw = su1 - su0;
  const bd = sv1 - sv0;

  // Stationary compact tower crane mast (progress >= 15) + exterior hoist rail (if enabled)
  for (const cr of layout.cranes) {
    emitStaticCraneMast(f, cr, pal.crane, pal, su0, su1, sv0, sv1, stage === 'excavation' ? 0 : topFrame);
  }
  emitStaticHoistRail(f, layout.hoist, pal, su1);

  const hoistGapV = layout.hoist.enabled ? layout.hoist.localV : null;

  // Site trailer placement in front-left staging strip (strictly clear of crane, mixer, gate)
  const trailerU = -hu + Math.min(0.24, Math.max(0.145, hu * 0.38));
  const trailerV = hv - 0.088;
  const trailerFits = trailerU + 0.09 < -0.11 && isClearOfProp(trailerU, trailerV, layout.mixer, 0.16);

  if (stage === 'excavation') {
    // Deep contrasting dark-earth excavation pit framed by dark timber/steel shoring curb
    const pitSoil = rgb('#5d4734');
    const shoringWall = rgb('#4a3c30');
    emitBorderRing(f, s, su0 - 0.016, sv0 - 0.016, su1 + 0.016, sv1 + 0.016, 0.0115, 0.018, 0.026, shoringWall, pal.timberDark);
    f.rbox(s, su0 + 0.012, sv0 + 0.012, su1 - 0.012, sv1 - 0.012, 0.0115, 0.0045, pitSoil);

    // Contrasting poured pale concrete pier footings around perimeter (explicitly avoiding excavator center)
    const nu = Math.max(2, Math.round(bw / 0.28) + 1);
    const nv = Math.max(2, Math.round(bd / 0.28) + 1);
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        if (i > 0 && i < nu - 1 && j > 0 && j < nv - 1) continue;
        const pu = su0 + 0.036 + (i / (nu - 1)) * (bw - 0.072);
        const pv = sv0 + 0.036 + (j / (nv - 1)) * (bd - 0.072);
        if (!isClearOfProp(pu, pv, layout.excavator, 0.16)) continue;
        f.box(s, pu, 0.0165, pv, 0.044, 0.018, 0.044, pal.concrete);
      }
    }

    // Dug earth spoil mound in rear-right corner (clear of excavator)
    const spoilU = su1 - Math.min(0.16, bw * 0.24);
    const spoilV = sv0 + Math.min(0.16, bd * 0.24);
    if (isClearOfProp(spoilU, spoilV, layout.excavator, 0.18)) {
      f.cyl(s, spoilU, 0.0165, spoilV, Math.min(0.11, bw * 0.17), 0.042, rgb('#6e553e'), 7, 0.022);
    }

    // Near-only: non-overlapping perpendicular steel rebar mat bars + compact site office trailer
    detail(f, () => {
      const rebarCol = rgb('#5b463d');
      const rSpanU = bw - 0.08;
      const rSpanV = bd - 0.08;
      const nBars = Math.max(3, Math.min(7, Math.round(Math.min(bw, bd) / 0.14)));
      // U-bars at y = 0.019 (only where clear of excavator)
      for (let i = 0; i < nBars; i++) {
        const rv = sv0 + 0.05 + ((i + 0.5) / nBars) * rSpanV;
        if (layout.excavator.enabled && Math.abs(rv - layout.excavator.localV) < 0.11) continue;
        f.rbox(m, su0 + 0.05, rv - 0.0025, su1 - 0.05, rv + 0.0025, 0.019, 0.0028, rebarCol);
      }
      // V-bars at y = 0.0225 (cleanly 0.0035 above U-bars -> zero coplanar!)
      for (let i = 0; i < nBars; i++) {
        const ru = su0 + 0.05 + ((i + 0.5) / nBars) * rSpanU;
        if (layout.excavator.enabled && Math.abs(ru - layout.excavator.localU) < 0.11) continue;
        f.rbox(m, ru - 0.0025, sv0 + 0.05, ru + 0.0025, sv1 - 0.05, 0.0225, 0.0028, rebarCol);
      }

      if (trailerFits) {
        const tLen = hu >= 0.9 ? 0.24 : 0.15;
        const tWid = hu >= 0.9 ? 0.075 : 0.054;
        emitSiteTrailer(f, trailerU, trailerV, 0.0115, tLen, tWid, 0.054, false, pal);
      }
    });
    return;
  }

  // Foundation mat (y = 0.0115..0.032)
  const foundTopY = 0.032;
  f.rbox(s, su0 - 0.005, sv0 - 0.005, su1 + 0.005, sv1 + 0.005, 0.0115, foundTopY - 0.0115, pal.concreteDark, { top: pal.concrete });

  // Central stairwell/elevator core (rising to layout.coreTopY)
  const coreW = Math.max(0.11, Math.min(0.36, bw * 0.24));
  const coreD = Math.max(0.11, Math.min(0.36, bd * 0.24));
  f.box(s, um, foundTopY, vm, coreW, Math.max(0.05, coreTopY - foundTopY), coreD, shade(pal.concrete, 0.88), { top: pal.concrete });

  // Multi-story concrete floor slabs (leave the topmost rising storey OPEN during framing/cladding so steel/columns read clearly!)
  const slabTh = 0.013;
  const openTopDeck = stage !== 'finishing' && floors >= 2;
  const maxSolidSlab = openTopDeck ? floors - 1 : floors;
  for (let k = 1; k <= maxSolidSlab; k++) {
    const sy = Math.max(foundTopY + 0.04, k * FLOOR_H - slabTh);
    f.rbox(s, su0 - 0.006, sv0 - 0.006, su1 + 0.006, sv1 + 0.006, sy, slabTh, pal.concrete, { top: shade(pal.concrete, 1.05) });
  }
  // Open active top working floor: partial warm plywood formwork deck + open steel joist grid (vertically separated -> zero coplanar!)
  if (openTopDeck) {
    const deckY = floors * FLOOR_H - slabTh;
    const prevDeckTop = (floors - 1) * FLOOR_H;
    // Partial golden-tan formwork table covering left ~42% of top floor
    const formU1 = su0 + bw * 0.42;
    if (formU1 > su0 + 0.08 && deckY > prevDeckTop + 0.03) {
      f.rbox(s, su0 + 0.008, sv0 + 0.008, formU1, sv1 - 0.008, deckY, 0.01, rgb('#c7a05a'), { top: rgb('#d4b06c') });
    }
    // Exposed dark-steel perimeter top beam + interior open steel joists across the unpoured bay
    emitBorderRing(f, m, su0 - 0.002, sv0 - 0.002, su1 + 0.002, sv1 + 0.002, deckY - 0.01, 0.011, 0.006, P.steelDark);
    const nJoist = Math.max(2, Math.min(5, Math.round(bd / 0.28)));
    for (let j = 1; j < nJoist; j++) {
      const jv = sv0 + (j / nJoist) * bd;
      const ju0 = Math.max(su0 + 0.01, formU1 + 0.012);
      if (su1 - 0.01 > ju0 + 0.04) {
        f.rbox(m, ju0, jv - 0.004, su1 - 0.01, jv + 0.004, deckY - 0.008, 0.009, P.steelDark);
      }
    }
    // Near-only stacked formwork lumber & rebar bundles on the lower deck
    detail(f, () => {
      const stackU = su1 - Math.min(0.18, bw * 0.25);
      const stackV = sv1 - Math.min(0.16, bd * 0.24);
      if (Math.hypot(stackU - um, stackV - vm) > coreW * 0.55 + 0.05) {
        f.box(s, stackU, prevDeckTop + 0.003, stackV, 0.09, 0.018, 0.042, pal.timber);
        f.box(m, stackU, prevDeckTop + 0.023, stackV, 0.075, 0.012, 0.024, P.steelDark);
      }
    });
  }

  // Determine how many floors are clad in this stage
  let cladTopY = foundTopY;
  if (stage === 'cladding') {
    const frac = 0.54 + Math.max(0, Math.min(1, (progress - 48) / 28)) * 0.2;
    const cladFloors = floors <= 1 ? 0 : Math.max(1, Math.min(floors - 1, Math.round(floors * frac)));
    cladTopY = cladFloors > 0 ? cladFloors * FLOOR_H - slabTh : foundTopY + (topFrame - foundTopY) * 0.65;
  } else if (stage === 'finishing') {
    cladTopY = Math.max(foundTopY + 0.04, topFrame - slabTh);
  }

  // Bare concrete columns & dark-steel perimeter girders on unclad upper floors (radial separation >= 0.004)
  if (topFrame > cladTopY + 0.025) {
    const colBaseY = cladTopY > foundTopY + 0.01 ? cladTopY + slabTh : foundTopY;
    // Stop cleanly under the top concrete slab (slab has noBottom: true -> zero coplanar top cap)
    const colH = topFrame - slabTh - colBaseY;
    const colW = 0.018;
    const nu = Math.max(2, Math.round(bw / 0.22) + 1);
    const nv = Math.max(2, Math.round(bd / 0.22) + 1);
    // Column outer face sits at su0 + 0.004 (inset 0.010 from slab edge su0 - 0.006, 0.004 inside clad wall su0)
    const cMinU = su0 + 0.004 + colW * 0.5;
    const cMaxU = su1 - 0.004 - colW * 0.5;
    const cMinV = sv0 + 0.004 + colW * 0.5;
    const cMaxV = sv1 - 0.004 - colW * 0.5;

    if (colH > 0.015) {
      for (let i = 0; i < nu; i++) {
        for (let j = 0; j < nv; j++) {
          if (i > 0 && i < nu - 1 && j > 0 && j < nv - 1) continue;
          const cu = cMinU + (i / (nu - 1)) * (cMaxU - cMinU);
          const cv = cMinV + (j / (nv - 1)) * (cMaxV - cMinV);
          f.box(s, cu, colBaseY, cv, colW, colH, colW, pal.concrete);
        }
      }
    }

    // Exposed dark-steel perimeter girders beneath each unclad slab (outer face su0 - 0.002, zero corner overlap)
    const steelCol = P.steelDark;
    for (let k = 1; k <= floors; k++) {
      const slabBot = k * FLOOR_H - slabTh;
      if (slabBot <= cladTopY + 0.02) continue;
      const gy = slabBot - 0.011;
      if (gy < foundTopY + 0.01) continue;
      emitBorderRing(f, m, su0 - 0.002, sv0 - 0.002, su1 + 0.002, sv1 + 0.002, gy, 0.009, 0.005, steelCol);
    }
  }

  // Clad masonry / facade envelope & clean recessed glazing on lower clad floors
  if (cladTopY > foundTopY + 0.025) {
    // Wall outer face at su0 (0.006 inside slab edge, 0.004 outside columns)
    f.rbox(s, su0, sv0, su1, sv1, foundTopY, cladTopY - foundTopY, pal.wall, { top: pal.concreteDark });

    const cladRows = Math.max(1, Math.floor((cladTopY - foundTopY + 0.015) / FLOOR_H));
    const winH = FLOOR_H * 0.52;
    const baysU = Math.max(2, Math.round(bw / 0.14));
    const baysV = Math.max(2, Math.round(bd / 0.14));
    const bwU = bw / baysU;
    const bwV = bd / baysV;
    const hwU = bwU * 0.34;
    const hwV = bwV * 0.34;
    const workTint = mix(pal.glass, rgb('#ffe6b0'), 0.22);

    for (let fl = 0; fl < cladRows; fl++) {
      const wy0 = foundTopY + fl * FLOOR_H + 0.022;
      const wy1 = Math.min(cladTopY - 0.014, wy0 + winH);
      if (wy1 <= wy0 + 0.016) continue;

      // In cladding & finishing stages, select clad floors carry subtle office-band construction work light (0.16..0.22) when powered
      const floorLit = (stage === 'finishing' || stage === 'cladding') && isLit && hash01(seed, fl, 733) < (stage === 'finishing' ? 0.62 : 0.45);
      const winE = floorLit ? 0.17 + hash01(seed, fl, 739) * 0.05 : 0;
      const wCol = floorLit ? workTint : pal.glass;

      // +v and -v facades (windows offset 0.003 proud of wall -> 0.003 inside slab edge)
      for (let i = 0; i < baysU; i++) {
        const cu = su0 + (i + 0.5) * bwU;
        f.face(g, cu, sv1, 0, 1, -hwU, hwU, wy0, wy1, wCol, winE, 0.003);
        f.face(g, cu, sv0, 0, -1, -hwU, hwU, wy0, wy1, wCol, winE, 0.003);
      }
      // +u and -u facades
      for (let j = 0; j < baysV; j++) {
        const cv = sv0 + (j + 0.5) * bwV;
        f.face(g, su1, cv, 1, 0, -hwV, hwV, wy0, wy1, wCol, winE, 0.003);
        f.face(g, su0, cv, -1, 0, -hwV, hwV, wy0, wy1, wCol, winE, 0.003);
      }

      // Near-only stone/concrete sills below windows (offset 0.0045 proud, disjoint Y from window)
      detail(f, () => {
        f.face(s, um, sv1, 0, 1, -bw * 0.46, bw * 0.46, wy0 - 0.006, wy0 - 0.001, pal.wallAlt, 0, 0.0045);
        f.face(s, um, sv0, 0, -1, -bw * 0.46, bw * 0.46, wy0 - 0.006, wy0 - 0.001, pal.wallAlt, 0, 0.0045);
      });
    }
  }

  // Finishing stage rooftop details: partial rising parapet coping + rooftop HVAC curbs
  if (stage === 'finishing') {
    const pH = 0.022;
    const pTh = 0.016;
    // 3 completed parapet edges + partial front parapet (reads as actively finishing)
    f.rbox(s, su0 - 0.005, sv0 - 0.005, su1 + 0.005, sv0 - 0.005 + pTh, topFrame, pH, pal.wallAlt);
    f.rbox(s, su0 - 0.005, sv0 + pTh, su0 - 0.005 + pTh, sv1 + 0.005, topFrame, pH, pal.wallAlt);
    f.rbox(s, su1 + 0.005 - pTh, sv0 + pTh, su1 + 0.005, sv1 + 0.005, topFrame, pH, pal.wallAlt);
    f.rbox(s, su0 + pTh, sv1 + 0.005 - pTh, um, sv1 + 0.005, topFrame, pH, pal.wallAlt);

    detail(f, () => {
      // Partial rooftop mechanical HVAC curbs & galvanized ductwork
      const hx = su1 - Math.min(0.16, bw * 0.26);
      const hz = sv0 + Math.min(0.16, bd * 0.26);
      if (Math.hypot(hx - um, hz - vm) > coreW * 0.55 + 0.04) {
        f.box(s, hx, topFrame, hz, 0.075, 0.01, 0.055, pal.concreteDark);
        f.box(m, hx, topFrame + 0.01, hz, 0.062, 0.028, 0.044, P.hvac);
      }
    });
  }

  // Exterior tubular steel scaffolding + safety netting
  const scBaseY = stage === 'finishing' ? Math.max(0.0115, topFrame - FLOOR_H * 2.1) : 0.0115;
  const scTopY = topFrame + 0.028;
  const scSides: [boolean, boolean, boolean, boolean] =
    stage === 'finishing' ? [true, false, false, true] : [true, true, true, true];
  const netY0 = Math.max(scBaseY + 0.02, topFrame - FLOOR_H * 1.65);
  emitScaffolding(f, su0, sv0, su1, sv1, scBaseY, scTopY, scSides, 0.018, pal, {
    netSides: stage === 'finishing' ? [0] : [0, 3],
    netY0,
    netY1: scTopY - 0.004,
    netCol: rgb('#3d7a5e'),
    hoistGapV,
  });

  // Near-only yard staging props (steel pipes / concrete pallets clear of mixer & gate)
  detail(f, () => {
    const pU = -hu + Math.min(0.17, hu * 0.34);
    const pV = hv - 0.085;
    if (isClearOfProp(pU, pV, layout.mixer, 0.15)) {
      f.box(s, pU, 0.0115, pV, 0.1, 0.018, 0.044, pal.concrete);
      f.box(m, pU, 0.0295, pV, 0.088, 0.012, 0.028, P.steel);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* TIER 3: LARGE & MEGA (Skyscrapers, High-Rise Apartments, Landmarks, Stadiums, Wonders)      */
/* ------------------------------------------------------------------------------------------ */
function buildLargeSite(lot: Lot, layout: ConstructionSiteLayout, pal: SitePalette): void {
  const { f, hu, hv, lit } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const { stage, isMega, floors, topFrame, coreTopY } = layout;
  const progress = lot.t.buildProgress;
  const isLit = lit > 0;
  const seed = lot.tx * 131 + lot.ty * 37;

  // Heavy concrete staging apron (y = 0.002..0.010)
  pad(f, -hu + 0.018, -hv + 0.018, hu - 0.018, hv - 0.018, rgb('#9e9a92'), 0.002, 0.008);

  // Tall steel perimeter hoarding with yellow hazard header & Jersey barriers
  emitSiteFence(f, -hu + 0.024, -hv + 0.024, hu - 0.024, hv - 0.024, 0.0125, 0.044, 'heavy_hoarding', pal);

  const su0 = layout.bu0 + 0.03;
  const su1 = layout.bu1 - 0.03;
  const sv0 = layout.bv0 + 0.03;
  const sv1 = layout.bv1 - 0.03;
  const um = (su0 + su1) * 0.5;
  const vm = (sv0 + sv1) * 0.5;
  const bw = su1 - su0;
  const bd = sv1 - sv0;

  // Stationary climbing tower crane mast(s) — 1 on standard large, 2 staggered opposing on Mega!
  for (let ci = 0; ci < layout.cranes.length; ci++) {
    const cr = layout.cranes[ci];
    const mastCol = ci === 0 ? pal.crane : pal.craneAlt;
    emitStaticCraneMast(f, cr, mastCol, pal, su0, su1, sv0, sv1, stage === 'excavation' ? 0 : topFrame);
  }

  // Stationary exterior rack-and-pinion hoist rail mast
  emitStaticHoistRail(f, layout.hoist, pal, su1);
  const hoistGapV = layout.hoist.enabled ? layout.hoist.localV : null;

  if (stage === 'excavation') {
    // Deep contrasting dark-earth excavation pit + stepped soldier-pile shoring walls
    const shoringCol = rgb('#4a4e54');
    const pitSoil = rgb('#4e3b2b');
    emitBorderRing(f, s, su0 - 0.016, sv0 - 0.016, su1 + 0.016, sv1 + 0.016, 0.0125, 0.022, 0.026, shoringCol, pal.concrete);
    emitBorderRing(f, s, su0 + 0.014, sv0 + 0.014, su1 - 0.014, sv1 - 0.014, 0.0125, 0.012, 0.022, rgb('#5a4636'));
    // Deep dark excavated earth floor in pit center (keeps y <= 0.017 so excavator sits cleanly in pit)
    f.rbox(s, su0 + 0.04, sv0 + 0.04, su1 - 0.04, sv1 - 0.04, 0.0125, 0.0045, pitSoil);

    // Contrasting concrete pile caps around perimeter & corners (strictly avoiding excavator center)
    const nu = Math.max(2, Math.round(bw / 0.34) + 1);
    const nv = Math.max(2, Math.round(bd / 0.34) + 1);
    const rebarCol = rgb('#7a4432');
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        if (i > 0 && i < nu - 1 && j > 0 && j < nv - 1) continue;
        const pu = su0 + 0.056 + (i / (nu - 1)) * (bw - 0.112);
        const pv = sv0 + 0.056 + (j / (nv - 1)) * (bd - 0.112);
        if (!isClearOfProp(pu, pv, layout.excavator, 0.18)) continue;
        f.box(s, pu, 0.0175, pv, 0.058, 0.018, 0.058, pal.concrete);
        // Near-only protruding vertical steel rebar cages above pile caps
        detail(f, () => {
          for (const [du, dv] of [
            [-0.014, -0.014],
            [0.014, -0.014],
            [0.014, 0.014],
            [-0.014, 0.014],
          ]) {
            f.box(m, pu + du, 0.0355, pv + dv, 0.004, 0.032, 0.004, rebarCol);
          }
          f.box(m, pu, 0.052, pv, 0.035, 0.0035, 0.035, rebarCol);
        });
      }
    }
    // Dug earth spoil mound in rear-right pit corner (clear of excavator)
    const spoilU = su1 - Math.min(0.22, bw * 0.22);
    const spoilV = sv0 + Math.min(0.22, bd * 0.22);
    if (isClearOfProp(spoilU, spoilV, layout.excavator, 0.22)) {
      f.cyl(s, spoilU, 0.0175, spoilV, Math.min(0.14, bw * 0.16), 0.052, rgb('#664e38'), 7, 0.026);
    }

    // Near-only: double-stacked site office containers + steel I-beam staging rack
    detail(f, () => {
      const trU = -hu + Math.min(0.32, Math.max(0.15, hu * 0.4));
      const trV = hv - 0.092;
      if (trU + 0.09 < -0.14 && isClearOfProp(trU, trV, layout.mixer, 0.18)) {
        const tLen = hu >= 0.9 ? 0.25 : 0.15;
        const tWid = hu >= 0.9 ? 0.072 : 0.052;
        emitSiteTrailer(f, trU, trV, 0.0125, tLen, tWid, 0.052, hu >= 0.9, pal);
      }

      // Steel I-beam staging rack on clear edge
      const rackU = hu >= 0.9 ? su1 - 0.2 : su0 + 0.14;
      const rackV = hv - 0.088;
      if (
        Math.abs(rackU - trU) > 0.2 &&
        Math.abs(rackU) > 0.18 &&
        isClearOfProp(rackU, rackV, layout.mixer, 0.16)
      ) {
        f.box(s, rackU - 0.045, 0.0125, rackV, 0.01, 0.007, 0.042, pal.timberDark);
        f.box(s, rackU + 0.045, 0.0125, rackV, 0.01, 0.007, 0.042, pal.timberDark);
        for (let b = -1; b <= 1; b++) {
          f.box(m, rackU, 0.0195, rackV + b * 0.013, 0.13, 0.01, 0.008, pal.steel);
        }
      }
    });
    return;
  }

  // Heavy concrete foundation mat (y = 0.0125..0.034)
  const foundTopY = 0.034;
  f.rbox(s, su0 - 0.006, sv0 - 0.006, su1 + 0.006, sv1 + 0.006, 0.0125, foundTopY - 0.0125, pal.concreteDark, { top: pal.concrete });

  // Iconic slip-formed central reinforced-concrete elevator core rising to `layout.coreTopY`
  const coreW = Math.max(0.16, Math.min(0.72, bw * 0.32));
  const coreD = Math.max(0.16, Math.min(0.72, bd * 0.32));
  const coreH = Math.max(0.08, coreTopY - foundTopY);
  f.box(s, um, foundTopY, vm, coreW, coreH, coreD, shade(pal.concrete, 0.89), { top: pal.concrete });

  // Climbing hydraulic slip-form collar wrapping the top of the leading concrete core
  if (coreTopY > topFrame + 0.05 && stage !== 'finishing') {
    const formH = 0.042;
    const formY = coreTopY - formH - 0.004;
    emitBorderRing(
      f,
      s,
      um - coreW * 0.5 - 0.01,
      vm - coreD * 0.5 - 0.01,
      um + coreW * 0.5 + 0.01,
      vm + coreD * 0.5 + 0.01,
      formY,
      formH,
      0.007,
      pal.net,
      pal.yellow
    );
    // Near-only recessed dark elevator door bays on exposed core shaft above steel deck
    detail(f, () => {
      const bayY0 = Math.max(topFrame + 0.02, foundTopY + FLOOR_H);
      const bayY1 = formY - 0.018;
      if (bayY1 > bayY0 + 0.04) {
        const darkCore = rgb('#3a3e42');
        f.face(s, um, vm + coreD * 0.5, 0, 1, -coreW * 0.24, coreW * 0.24, bayY0, bayY1, darkCore, 0, 0.0035);
        f.face(s, um, vm - coreD * 0.5, 0, -1, -coreW * 0.24, coreW * 0.24, bayY0, bayY1, darkCore, 0, 0.0035);
      }
    });
  }

  // Upper architectural setback geometry for tall towers in finishing stage
  const hasSetback = stage === 'finishing' && floors >= 5 && bw >= 0.45 && bd >= 0.45;
  const shaftTopY = hasSetback ? Math.max(foundTopY + FLOOR_H * 3, Math.floor(floors * 0.8) * FLOOR_H) : topFrame;

  // Determine how high cladding rises
  let cladTopY = foundTopY;
  if (stage === 'cladding') {
    const frac = 0.5 + Math.max(0, Math.min(1, (progress - 46) / 32)) * 0.24;
    const cladFloors = floors <= 1 ? 0 : Math.max(1, Math.min(floors - 1, Math.round(floors * frac)));
    cladTopY = cladFloors > 0 ? cladFloors * FLOOR_H : foundTopY + (topFrame - foundTopY) * 0.62;
  } else if (stage === 'finishing') {
    cladTopY = shaftTopY;
  }

  // Helper to emit bare structural skyscraper steel skeleton (columns, girders, composite deck plates, X-braces)
  const emitSteelSuperstructure = (
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    yStart: number,
    yEnd: number,
    startFl: number,
    endFl: number
  ): void => {
    if (yEnd <= yStart + 0.02) return;
    const w = u1 - u0;
    const d = v1 - v0;
    const colW = 0.018;
    const nu = Math.max(2, Math.round(w / 0.24) + 1);
    const nv = Math.max(2, Math.round(d / 0.24) + 1);
    const cMinU = u0 + 0.004 + colW * 0.5;
    const cMaxU = u1 - 0.004 - colW * 0.5;
    const cMinV = v0 + 0.004 + colW * 0.5;
    const cMaxV = v1 - 0.004 - colW * 0.5;

    // Perimeter heavy structural steel H-columns (outer face at u0 + 0.004; splice stubs rise 0.026 above top deck)
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        if (i > 0 && i < nu - 1 && j > 0 && j < nv - 1) continue;
        const cu = cMinU + (i / (nu - 1)) * (cMaxU - cMinU);
        const cv = cMinV + (j / (nv - 1)) * (cMaxV - cMinV);
        f.box(m, cu, yStart, cv, colW, yEnd - yStart + 0.026, colW, pal.steel);
      }
    }

    // Perimeter steel spandrel girders (outer face at u0, cleanly 0.004 proud of columns) + open structural steel top bay!
    const deckCol = rgb('#9d978c');
    const openTopBay = endFl >= startFl + 1;
    for (let k = Math.max(1, startFl); k <= endFl; k++) {
      const fy = k * FLOOR_H;
      if (fy <= yStart + 0.02 || fy > yEnd + 0.005) continue;
      // Leave the topmost steel erection floor OPEN (exposed I-beam grid + partial corrugated deck) instead of a solid lid!
      if (openTopBay && k === endFl) {
        // Partial metal decking over one quadrant of the top floor
        const halfU = (u0 + u1) * 0.5;
        f.rbox(s, u0 + 0.012, v0 + 0.012, halfU - 0.02, v1 - 0.012, fy - 0.009, 0.009, rgb('#b89a64'));
        // Open structural steel I-beam grid across the open top bay (U-girders at fy - 0.013, V-girders at fy - 0.024 -> zero coplanar!)
        const nU = Math.max(2, Math.min(5, Math.round(d / 0.34)));
        const nV = Math.max(2, Math.min(5, Math.round(w / 0.34)));
        for (let j = 1; j < nU; j++) {
          const gv = v0 + (j / nU) * d;
          const gu0 = Math.max(u0 + 0.01, halfU - 0.008);
          if (u1 - 0.01 > gu0 + 0.04) {
            f.rbox(m, gu0, gv - 0.0055, u1 - 0.01, gv + 0.0055, fy - 0.013, 0.011, pal.steel);
          }
        }
        for (let i = 1; i < nV; i++) {
          const gu = u0 + (i / nV) * w;
          if (gu <= halfU) continue;
          f.rbox(m, gu - 0.0055, v0 + 0.01, gu + 0.0055, v1 - 0.01, fy - 0.024, 0.009, shade(pal.steel, 0.88));
        }
      } else {
        // Composite concrete/metal deck plate (inset inside columns at u0 + 0.006 -> zero coplanar!)
        f.rbox(s, u0 + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.006, fy - 0.011, 0.011, deckCol);
      }
      // Perimeter steel girder ring (outer face u0, height 0.013)
      emitBorderRing(f, m, u0, v0, u1, v1, fy - 0.013, 0.013, 0.005, pal.steel);
    }

    // Near-only diagonal steel wind-bracing X-struts on alternating bays (offset planes -> zero crossing overlap!)
    detail(f, () => {
      const braceCol = shade(pal.steel, 0.85);
      const baySpanU = (cMaxU - cMinU) / Math.max(1, nu - 1);
      const emitDiagQuadU = (ua: number, ub: number, ya: number, yb: number, vp: number, nvSign: number): void => {
        const bw2 = 0.005;
        if (nvSign > 0) {
          f.quad(m, [ua, ya, vp], [ua + bw2, ya, vp], [ub, yb, vp], [ub - bw2, yb, vp], braceCol);
        } else {
          f.quad(m, [ua + bw2, ya, vp], [ua, ya, vp], [ub - bw2, yb, vp], [ub, yb, vp], braceCol);
        }
      };

      const maxBraceFl = Math.min(endFl, startFl + 4);
      for (let k = Math.max(1, startFl); k <= maxBraceFl; k++) {
        const ya = Math.max(yStart + 0.005, (k - 1) * FLOOR_H + 0.004);
        const yb = Math.min(yEnd - 0.015, k * FLOOR_H - 0.015);
        if (yb - ya < 0.04) continue;
        for (let i = 0; i < nu - 1; i++) {
          if ((i + k) % 2 !== 0) continue;
          const ua = cMinU + i * baySpanU + colW * 0.5 + 0.003;
          const ub = cMinU + (i + 1) * baySpanU - colW * 0.5 - 0.003;
          if (ub - ua < 0.04) continue;
          // Front (+v) X-brace: diagonal A at sv1 - 0.007, diagonal B at sv1 - 0.010 (0.003 apart!)
          emitDiagQuadU(ua, ub, ya, yb, v1 - 0.007, 1);
          emitDiagQuadU(ub, ua, ya, yb, v1 - 0.01, 1);
          // Back (-v) X-brace
          emitDiagQuadU(ua, ub, ya, yb, v0 + 0.007, -1);
          emitDiagQuadU(ub, ua, ya, yb, v0 + 0.01, -1);
        }
      }
    });
  };

  // Helper to emit style-matched skyscraper curtain wall or Art-Deco/masonry facade cladding
  const emitCladTowerSection = (
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    yStart: number,
    yEnd: number,
    allowWorkGlow: boolean
  ): void => {
    if (yEnd <= yStart + 0.025) return;
    const w = u1 - u0;
    const d = v1 - v0;
    const cu = (u0 + u1) * 0.5;
    const cv = (v0 + v1) * 0.5;
    const nRows = Math.max(1, Math.round((yEnd - yStart) / FLOOR_H));
    const isGlassStyle = lot.style === 'glass';
    const workTint = mix(pal.glass, rgb('#ffe9ba'), 0.24);

    if (isGlassStyle) {
      // Sleek reflective curtain-wall glazing envelope (outer face u0 - 0.002)
      f.rbox(g, u0 - 0.002, v0 - 0.002, u1 + 0.002, v1 + 0.002, yStart, yEnd - yStart, pal.glass, { top: P.flatRoof[1] });

      // Crisp metallic spandrel bands at every floor (outer face u0 - 0.006 -> 0.004 proud of glass)
      const spH = 0.022;
      for (let k = 0; k < nRows; k++) {
        const sy = yStart + k * FLOOR_H;
        if (sy + spH > yEnd + 0.004) break;
        emitBorderRing(f, s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, sy, spH, 0.0038, pal.wallAlt);

        // Subtle interior work-band glow on select finishing floors (office band 0.16..0.21, strictly 0 if !isLit)
        if (allowWorkGlow && isLit && hash01(seed, k, 821) < 0.42) {
          const gy0 = sy + spH + 0.004;
          const gy1 = Math.min(yEnd - 0.006, sy + FLOOR_H - 0.004);
          if (gy1 > gy0 + 0.02) {
            const eVal = 0.16 + hash01(seed, k, 827) * 0.05;
            f.face(g, cu, v1 + 0.002, 0, 1, -w * 0.44, w * 0.44, gy0, gy1, workTint, eVal, 0.003);
            f.face(g, cu, v0 - 0.002, 0, -1, -w * 0.44, w * 0.44, gy0, gy1, workTint, eVal, 0.003);
            f.face(g, u1 + 0.002, cv, 1, 0, -d * 0.44, d * 0.44, gy0, gy1, workTint, eVal, 0.003);
            f.face(g, u0 - 0.002, cv, -1, 0, -d * 0.44, d * 0.44, gy0, gy1, workTint, eVal, 0.003);
          }
        }
      }

      // Near-only slim aluminum vertical curtain-wall mullions (stopping strictly between spandrel bands)
      detail(f, () => {
        const mulCol = rgb('#aeb8c2');
        const nU = Math.max(3, Math.min(10, Math.round(w / 0.16)));
        const nV = Math.max(3, Math.min(10, Math.round(d / 0.16)));
        for (let k = 0; k < nRows; k++) {
          const my0 = yStart + k * FLOOR_H + spH + 0.003;
          const my1 = Math.min(yEnd - 0.004, yStart + (k + 1) * FLOOR_H - 0.003);
          if (my1 <= my0 + 0.015) continue;
          for (let i = 1; i < nU; i++) {
            const mu = u0 + (i / nU) * w;
            f.face(m, mu, v1 + 0.002, 0, 1, -0.003, 0.003, my0, my1, mulCol, 0, 0.0055);
            f.face(m, mu, v0 - 0.002, 0, -1, -0.003, 0.003, my0, my1, mulCol, 0, 0.0055);
          }
          for (let j = 1; j < nV; j++) {
            const mv = v0 + (j / nV) * d;
            f.face(m, u1 + 0.002, mv, 1, 0, -0.003, 0.003, my0, my1, mulCol, 0, 0.0055);
            f.face(m, u0 - 0.002, mv, -1, 0, -0.003, 0.003, my0, my1, mulCol, 0, 0.0055);
          }
        }
      });
    } else {
      // Limestone / Art-Deco / Brick / Pantheon clad tower envelope (outer face u0 - 0.002)
      f.rbox(s, u0 - 0.002, v0 - 0.002, u1 + 0.002, v1 + 0.002, yStart, yEnd - yStart, pal.wall, { top: P.flatRoof[0] });

      const baysU = Math.max(3, Math.round(w / 0.15));
      const baysV = Math.max(3, Math.round(d / 0.15));
      const bwU = w / baysU;
      const bwV = d / baysV;
      const hwU = bwU * 0.34;
      const hwV = bwV * 0.34;
      const winH = FLOOR_H * 0.56;

      for (let k = 0; k < nRows; k++) {
        const fy = yStart + k * FLOOR_H;
        const wy0 = fy + 0.02;
        const wy1 = Math.min(yEnd - 0.012, wy0 + winH);
        if (wy1 <= wy0 + 0.016) continue;

        const floorLit = allowWorkGlow && isLit && hash01(seed, k, 829) < 0.45;
        const eVal = floorLit ? 0.16 + hash01(seed, k, 839) * 0.05 : 0;
        const wCol = floorLit ? workTint : pal.glass;

        for (let i = 0; i < baysU; i++) {
          const wu = u0 + (i + 0.5) * bwU;
          f.face(g, wu, v1 + 0.002, 0, 1, -hwU, hwU, wy0, wy1, wCol, eVal, 0.0035);
          f.face(g, wu, v0 - 0.002, 0, -1, -hwU, hwU, wy0, wy1, wCol, eVal, 0.0035);
        }
        for (let j = 0; j < baysV; j++) {
          const wv = v0 + (j + 0.5) * bwV;
          f.face(g, u1 + 0.002, wv, 1, 0, -hwV, hwV, wy0, wy1, wCol, eVal, 0.0035);
          f.face(g, u0 - 0.002, wv, -1, 0, -hwV, hwV, wy0, wy1, wCol, eVal, 0.0035);
        }

        // Crisp string-course band every 2 floors (outer face u0 - 0.006, disjoint Y from windows)
        if (k > 0 && k % 2 === 0 && fy + 0.012 < yEnd) {
          emitBorderRing(f, s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, fy + 0.002, 0.011, 0.0038, pal.wallAlt);
        }
      }
    }
  };

  // Cantilevered hydraulic climbing protection screen helper (clean gap on +u for exterior hoist!)
  const emitClimbingScreen = (u0: number, v0: number, u1: number, v1: number, y0: number, y1: number): void => {
    if (y1 <= y0 + 0.03) return;
    const scrH = y1 - y0;
    const scrIn = 0.018;
    const scrTh = 0.004;
    const scrOut = scrIn + scrTh;
    const col = pal.net;

    // Front (+v) & Back (-v) full U span
    f.rbox(s, u0 - scrOut, v1 + scrIn, u1 + scrOut, v1 + scrOut, y0, scrH, col);
    f.rbox(s, u0 - scrOut, v0 - scrOut, u1 + scrOut, v0 - scrIn, y0, scrH, col);
    // West (-u) inset 0.003 inside front/back inner faces -> zero corner overlap
    f.rbox(s, u0 - scrOut, v0 - scrIn + 0.003, u0 - scrIn, v1 + scrIn - 0.003, y0, scrH, col);
    // East (+u) gapped around exterior hoist rail if active
    const ev0 = v0 - scrIn + 0.003;
    const ev1 = v1 + scrIn - 0.003;
    if (hoistGapV != null) {
      if (hoistGapV - 0.055 > ev0 + 0.02) {
        f.rbox(s, u1 + scrIn, ev0, u1 + scrOut, hoistGapV - 0.055, y0, scrH, col);
      }
      if (ev1 > hoistGapV + 0.055 + 0.02) {
        f.rbox(s, u1 + scrIn, hoistGapV + 0.055, u1 + scrOut, ev1, y0, scrH, col);
      }
    } else {
      f.rbox(s, u1 + scrIn, ev0, u1 + scrOut, ev1, y0, scrH, col);
    }

    // Near-only safety-yellow horizontal bumper rails proud of climbing screen
    detail(f, () => {
      const ribY0 = y0 + 0.008;
      const ribY1 = y1 - 0.014;
      for (const ry of [ribY0, ribY1]) {
        f.face(s, (u0 + u1) * 0.5, v1 + scrOut, 0, 1, -(u1 - u0) * 0.5 - scrIn, (u1 - u0) * 0.5 + scrIn, ry, ry + 0.007, pal.yellow, 0, 0.003);
        f.face(s, (u0 + u1) * 0.5, v0 - scrOut, 0, -1, -(u1 - u0) * 0.5 - scrIn, (u1 - u0) * 0.5 + scrIn, ry, ry + 0.007, pal.yellow, 0, 0.003);
        f.face(s, u0 - scrOut, (v0 + v1) * 0.5, -1, 0, -(v1 - v0) * 0.5 - scrIn + 0.006, (v1 - v0) * 0.5 + scrIn - 0.006, ry, ry + 0.007, pal.yellow, 0, 0.003);
      }
    });
  };

  if (stage === 'framing') {
    emitSteelSuperstructure(su0, sv0, su1, sv1, foundTopY, topFrame, 1, floors);
    const scrY0 = Math.max(foundTopY + 0.03, topFrame - FLOOR_H * 2.0);
    emitClimbingScreen(su0, sv0, su1, sv1, scrY0, topFrame + 0.032);
    return;
  }

  if (stage === 'cladding') {
    emitCladTowerSection(su0, sv0, su1, sv1, foundTopY, cladTopY, true);
    const cladFlCount = Math.max(1, Math.round(cladTopY / FLOOR_H));
    emitSteelSuperstructure(su0, sv0, su1, sv1, cladTopY, topFrame, cladFlCount + 1, floors);
    // Active glass curtain-wall frontier floor: ~55% of bays already glazed while adjacent bays expose the steel frame
    const frontierY0 = cladTopY + 0.008;
    const frontierY1 = Math.min(topFrame - 0.014, cladTopY + FLOOR_H - 0.006);
    if (frontierY1 > frontierY0 + 0.025) {
      const baysU = Math.max(3, Math.round(bw / 0.16));
      const baysV = Math.max(3, Math.round(bd / 0.16));
      const bayW = bw / baysU;
      const bayD = bd / baysV;
      const panelCol = mix(pal.glass, rgb('#9be2ff'), 0.18);
      const mulCol = rgb('#c2cbd4');
      for (let i = 0; i < baysU; i++) {
        if (hash01(seed + i, cladFlCount, 841) < 0.58) {
          const pu = su0 + (i + 0.5) * bayW;
          f.face(g, pu, sv1, 0, 1, -bayW * 0.43, bayW * 0.43, frontierY0, frontierY1, panelCol, 0, 0.0055);
          f.face(m, pu - bayW * 0.43, sv1, 0, 1, -0.003, 0.003, frontierY0, frontierY1, mulCol, 0, 0.0075);
        }
        if (hash01(seed + i, cladFlCount, 842) < 0.58) {
          const pu = su0 + (i + 0.5) * bayW;
          f.face(g, pu, sv0, 0, -1, -bayW * 0.43, bayW * 0.43, frontierY0, frontierY1, panelCol, 0, 0.0055);
          f.face(m, pu + bayW * 0.43, sv0, 0, -1, -0.003, 0.003, frontierY0, frontierY1, mulCol, 0, 0.0075);
        }
      }
      for (let j = 0; j < baysV; j++) {
        if (hash01(seed, cladFlCount + j, 843) < 0.58) {
          const pv = sv0 + (j + 0.5) * bayD;
          f.face(g, su1, pv, 1, 0, -bayD * 0.43, bayD * 0.43, frontierY0, frontierY1, panelCol, 0, 0.0055);
          f.face(m, su1, pv - bayD * 0.43, 1, 0, -0.003, 0.003, frontierY0, frontierY1, mulCol, 0, 0.0075);
        }
        if (hash01(seed, cladFlCount + j, 844) < 0.58) {
          const pv = sv0 + (j + 0.5) * bayD;
          f.face(g, su0, pv, -1, 0, -bayD * 0.43, bayD * 0.43, frontierY0, frontierY1, panelCol, 0, 0.0055);
          f.face(m, su0, pv + bayD * 0.43, -1, 0, -0.003, 0.003, frontierY0, frontierY1, mulCol, 0, 0.0075);
        }
      }
    }
    // Climbing screen wraps the active transition / steel working band
    const scrY0 = Math.max(foundTopY + 0.04, cladTopY - FLOOR_H * 0.4);
    const scrY1 = Math.min(topFrame + 0.02, scrY0 + FLOOR_H * 2.1);
    emitClimbingScreen(su0, sv0, su1, sv1, scrY0, scrY1);
    return;
  }

  // Stage 4: 'finishing' (78..99%) — Clad shaft + setback penthouse + exposed steel crown ribs + top protection cage!
  emitCladTowerSection(su0, sv0, su1, sv1, foundTopY, shaftTopY, true);

  let crownU0 = su0;
  let crownU1 = su1;
  let crownV0 = sv0;
  let crownV1 = sv1;
  let crownBaseY = shaftTopY;

  if (hasSetback) {
    const sbU = Math.min(0.22, bw * 0.14);
    const sbV = Math.min(0.22, bd * 0.14);
    crownU0 = su0 + sbU;
    crownU1 = su1 - sbU;
    crownV0 = sv0 + sbV;
    crownV1 = sv1 - sbV;
    emitCladTowerSection(crownU0, crownV0, crownU1, crownV1, shaftTopY, topFrame, true);
    crownBaseY = topFrame;

    // Near-only mechanical chillers on setback terrace
    detail(f, () => {
      if (sbU >= 0.06) {
        f.box(m, su0 + sbU * 0.5, shaftTopY, vm, sbU * 0.65, 0.026, Math.min(0.14, bd * 0.25), P.hvac);
      }
    });
  }

  // Exposed structural steel crown / spire ribs rising atop the finished tower (signature "topping out" look!)
  const crownH = Math.max(FLOOR_H * 0.9, Math.min(FLOOR_H * 1.9, layout.targetH * 0.16));
  const ribCol = lot.style === 'glass' ? P.steel : pal.steel;
  const cw = crownU1 - crownU0;
  const cd = crownV1 - crownV0;
  const ribW = 0.014;
  // 4 corner crown ribs + mid ribs on wider crowns
  for (const [ru, rv] of [
    [crownU0 + 0.012, crownV0 + 0.012],
    [crownU1 - 0.012, crownV0 + 0.012],
    [crownU1 - 0.012, crownV1 - 0.012],
    [crownU0 + 0.012, crownV1 - 0.012],
  ]) {
    f.box(m, ru, crownBaseY, rv, ribW, crownH, ribW, ribCol);
  }
  // Upper steel crown ring connecting ribs
  emitBorderRing(f, m, crownU0 + 0.004, crownV0 + 0.004, crownU1 - 0.004, crownV1 - 0.004, crownBaseY + crownH - 0.012, 0.012, 0.007, ribCol);

  // Central topping-out spire mast on mega / tall skyscrapers
  if (isMega || floors >= 6) {
    const spireH = Math.max(0.12, crownH * 1.15);
    f.box(m, um, Math.max(crownBaseY, coreTopY), vm, 0.014, spireH, 0.014, P.steel);
    detail(f, () => {
      if (cw > 0.3 && cd > 0.3) {
        f.box(m, um, crownBaseY + crownH * 0.55, vm, cw * 0.6, 0.007, 0.007, ribCol);
        f.box(m, um, crownBaseY + crownH * 0.55 + 0.01, vm, 0.007, 0.007, cd * 0.6, ribCol);
      }
    });
  }

  // Cantilevered top-floor protection screen wrapping the finishing crown zone
  const topScrY0 = hasSetback
    ? Math.max(shaftTopY + 0.015, crownBaseY - FLOOR_H * 1.1)
    : Math.max(foundTopY + 0.05, crownBaseY - FLOOR_H * 1.4);
  emitClimbingScreen(crownU0, crownV0, crownU1, crownV1, topScrY0, crownBaseY + 0.036);
}

/* ------------------------------------------------------------------------------------------ */
/* Public entry point                                                                          */
/* ------------------------------------------------------------------------------------------ */
export function buildConstructionSite3D(lot: Lot): void {
  lot.f.plain = true; // bare concrete and earth, not the finished city's colour grade
  const layout = computeConstructionLayout(
    lot.st,
    lot.w,
    lot.h,
    lot.level,
    lot.density,
    lot.t.buildProgress,
    lot.tx,
    lot.ty,
    lot.f.rot,
    lot.y0
  );
  const pal = sitePalette(lot);

  if (layout.tier === 'small') {
    buildSmallSite(lot, layout, pal);
  } else if (layout.tier === 'medium') {
    buildMediumSite(lot, layout, pal);
  } else {
    buildLargeSite(lot, layout, pal);
  }
}
