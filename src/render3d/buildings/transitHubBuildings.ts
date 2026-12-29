/**
 * 3D architectural builders for Wave 4 multi-modal transit hubs:
 *  - `transit_hub` (2×2): modern urban multi-modal concourse hall (Metro + Rail + Bus + Tram)
 *  - `ferry_transit_hub` (3×2 / 2×3): maritime waterfront concourse (Ferry + Bus + Metro)
 *
 * Craft & shader invariants:
 *  - Both builders wrapped in `keepColours` so signature concrete/steel/white/blue transit palettes stay crisp.
 *  - Linear luminance >= 0.22 on all roofs, membranes, and exposed metals
 *    (e.g. `#7e8792`, `#828d98`, `#8a95a0`, `#9aa2ab`, `#708ca8`, `#eceef0`).
 *  - Strict `materials3d.ts` emissive bands:
 *      0.12..0.228  transit shelter / office glazing
 *      0.23..0.88   warm concourse atrium / skylight glazing (0.36..0.58)
 *      2.85         steady warm amber beacons / soffit bars (0 when unpowered/dark)
 *      3.85         pure-hue steady cyan/blue/emerald/red harbor & metro beacons (0 when dark)
 *  - `dayGlass <= 0.14` in `f.b.g` — zero baked daytime yellow windows.
 *  - Zero coplanar overlaps (every pad/marking/stripe/glazing offset >= 0.004).
 *  - Clean `detail()` props & `farOnly()` LOD stand-ins; both orientations fit strictly inside `lot.hu`/`lot.hv`.
 */
import {
  ELEV_UNIT,
  P,
  WATER_Y,
  bench,
  detail,
  farOnly,
  isWaterTile,
  keepColours,
  lampPost,
  mix,
  mooringBollard,
  orientedFrame,
  pad,
  rgb,
  shade,
  timberPiling,
  weatherCol,
  type Frame,
  type Lot,
  type RGB,
  type V3,
} from './kit.ts';

export type TransitHubStructureType = 'transit_hub' | 'ferry_transit_hub';

/* ------------------------------------------------------------------------------------------ */
/* Palette (all roofs, membranes, and exposed metals >= 0.22 linear luminance)                */
/* ------------------------------------------------------------------------------------------ */
const LIMESTONE_PLAZA = rgb('#ddd8cc');
const CONCRETE_LIGHT = rgb('#cfd5db');
const CONCRETE_QUAY = rgb('#b8bfc7');
const CONCRETE_WALL = rgb('#e5e3dc');
const TERMINAL_WHITE = rgb('#dfe4e8'); // ~0.77 lin lum (crisper rib contrast under noon sun)
const CURB_TRIM = rgb('#c4cbd2');
const ROOF_MEMBRANE = rgb('#7e8792'); // ~0.238 lin lum
const STEEL_BRUSHED = rgb('#828d98'); // ~0.261 lin lum
const STEEL_RIB = rgb('#8a95a0'); // ~0.294 lin lum
const STEEL_CAP = rgb('#9aa2ab'); // ~0.357 lin lum
const HARBOR_ROOF_TRIM = rgb('#708ca8'); // ~0.253 lin lum (lifted nautical blue-slate)
const FASCIA_NAVY = rgb('#2b5282'); // vertical fascia accent only (never roofs)
const TRANSIT_BLUE = rgb('#2b74b8');
const LANE_ASPHALT = rgb('#5b626c'); // narrow vehicle bay lane only
const STAIR_PIT = rgb('#3a424c');
const MARK_WHITE = rgb('#f2f3f0');
const MARK_AMBER = rgb('#f0c230');

const PIER_TIMBER = rgb('#bc9160'); // warm sunlit timber deck (~0.32 lin lum)
const PIER_CURB = rgb('#a67e52'); // ~0.235 lin lum
const PILING_TIMBER = rgb('#6c4e36');
const LIFE_RING_ORANGE = rgb('#e65834');

const ATRIUM_GLASS = rgb('#76acc9');
const HARBOR_GLASS = rgb('#71a9c4');
const WARM_TINT = rgb('#ffe0a3');
const COOL_TINT = rgb('#d6f0ff');
const GLASS_BOARDED = rgb('#3e4854');

const BEACON_AMBER = rgb('#ffbe38');
const BEACON_CYAN = rgb('#2ab4ff');
const BEACON_EMERALD = rgb('#22e58c');
const BEACON_RED = rgb('#ff3b30');
const BEACON_DARK = rgb('#7f8994');

/* ------------------------------------------------------------------------------------------ */
/* Shared helpers                                                                             */
/* ------------------------------------------------------------------------------------------ */
function lotActivity(lot: Lot): { active: boolean; boarded: boolean; wc: (c: RGB) => RGB } {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const active = lot.lit > 0 && !boarded;
  return { active, boarded, wc: (c: RGB) => weatherCol(lot, c) };
}

function dayGlass(base: RGB, tint: RGB, active: boolean, amt = 0.14): RGB {
  return active ? mix(base, tint, Math.min(0.14, amt)) : base;
}

/**
 * Watertight mullioned glazing strip with zero coplanar overlap:
 *  - Every glass pane sits in `f.b.g` with `dayGlass <= 0.14`.
 *  - Mullions sit in `f.b.s` on disjoint horizontal spans (never behind/overlapping glass).
 *  - `detail()` draws subdivided panes; `farOnly()` draws one clean ribbon quad.
 */
function mullionedWall(
  f: Frame,
  cu: number,
  cv: number,
  nu: number,
  nv: number,
  t0: number,
  t1: number,
  y0: number,
  y1: number,
  bays: number,
  glassCol: RGB,
  mullionCol: RGB,
  active: boolean,
  emisLo: number,
  emisHi: number,
  off = 0.006,
  seed = 1
): void {
  const tu = nv;
  const tv = -nu;
  const bu = cu + nu * off;
  const bv = cv + nv * off;
  const pt = (t: number, y: number): V3 => [bu + tu * t, y, bv + tv * t];
  const midE = active ? (emisLo + emisHi) * 0.5 : 0;

  detail(f, () => {
    const span = (t1 - t0) / bays;
    const mHalf = Math.min(0.011, span * 0.09);
    for (let i = 0; i < bays; i++) {
      const ca = t0 + i * span;
      const cb = ca + span;
      const ga = ca + mHalf;
      const gb = cb - mHalf;
      if (gb - ga < 0.008) continue;
      const phase = ((i * 7 + seed * 13) % 11) / 10;
      const e = active ? emisLo + (emisHi - emisLo) * phase : 0;
      f.quad(f.b.s, pt(ca, y0), pt(ga, y0), pt(ga, y1), pt(ca, y1), mullionCol);
      f.quad(f.b.g, pt(ga, y0), pt(gb, y0), pt(gb, y1), pt(ga, y1), glassCol, e);
      f.quad(f.b.s, pt(gb, y0), pt(cb, y0), pt(cb, y1), pt(gb, y1), mullionCol);
    }
  });

  farOnly(f, () => {
    f.quad(f.b.g, pt(t0, y0), pt(t1, y0), pt(t1, y1), pt(t0, y1), glassCol, midE);
  });
}

/**
 * Arched end-wall glazing filling a barrel vault opening along axis `u` (normal `(±1, 0)`),
 * cleanly offset outward so zero triangles coincide with the vault rim.
 */
function barrelEndGlassU(
  f: Frame,
  uPlane: number,
  sideSign: 1 | -1,
  v0: number,
  v1: number,
  ySpring: number,
  rise: number,
  col: RGB,
  emis: number,
  seg = 8,
  off = 0.006
): void {
  const vm = (v0 + v1) * 0.5;
  const rv = (v1 - v0) * 0.5;
  const u = uPlane + sideSign * off;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI;
    const a1 = ((i + 1) / seg) * Math.PI;
    const va = vm + Math.cos(a0) * rv;
    const ya = ySpring + Math.sin(a0) * rise;
    const vb = vm + Math.cos(a1) * rv;
    const yb = ySpring + Math.sin(a1) * rise;
    if (sideSign > 0) {
      f.tri(f.b.g, [u, ySpring, vm], [u, yb, vb], [u, ya, va], col, emis);
    } else {
      f.tri(f.b.g, [u, ySpring, vm], [u, ya, va], [u, yb, vb], col, emis);
    }
  }
}

/**
 * Draws a crisp backlit Metro "M" transit totem standing cleanly on `yBase`.
 */
function emitMetroTotem(
  f: Frame,
  u: number,
  v: number,
  yBase: number,
  active: boolean,
  wc: (c: RGB) => RGB,
  accentHex: RGB = BEACON_CYAN
): void {
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const steel = wc(STEEL_BRUSHED);
  const cap = wc(STEEL_CAP);
  const darkFace = wc(BEACON_DARK);

  // Pedestal collar + wider brushed-steel pylon so "M" glyph strokes have generous breathing room
  f.box(s, u, yBase, v, 0.112, 0.024, 0.074, wc(CONCRETE_LIGHT));
  f.box(m, u, yBase + 0.024, v, 0.098, 0.308, 0.048, steel, { top: cap });
  f.box(m, u, yBase + 0.332, v, 0.108, 0.016, 0.058, cap);

  // Glowing side accent strips (steady pure-hue 3.85 cyan/blue + steady 2.85 amber bar)
  const topCol = active ? accentHex : darkFace;
  const topEmis = active ? 3.85 : 0;
  const midCol = active ? BEACON_AMBER : darkFace;
  const midEmis = active ? 2.85 : 0;

  // Front & back backlit bands offset +0.005 proud of face (generous >= 0.032 gap from "M")
  for (const sgn of [-1, 1] as const) {
    const faceV = v + sgn * (0.024 + 0.005);
    f.box(active ? e : s, u, yBase + 0.278, faceV, 0.078, 0.020, 0.006, topCol, { e: topEmis });
    f.box(active ? e : s, u, yBase + 0.074, faceV, 0.078, 0.014, 0.006, midCol, { e: midEmis });
  }

  // Stylized crisp geometric "M" badge on +v and -v faces (pure-hue emerald 3.45 stays razor-sharp below bloom threshold)
  const badgeCol = active ? BEACON_EMERALD : darkFace;
  const badgeEmis = active ? 3.45 : 0;
  const bBat = active ? e : s;
  const my0 = yBase + 0.144;
  detail(f, () => {
    for (const sgn of [-1, 1] as const) {
      const zv = v + sgn * (0.024 + 0.006);
      // Thin legs (0.007) with wide >= 0.006 gaps so strokes never bloom shut at city zoom
      f.box(bBat, u - 0.030, my0, zv, 0.007, 0.078, 0.006, badgeCol, { e: badgeEmis });
      f.box(bBat, u + 0.030, my0, zv, 0.007, 0.078, 0.006, badgeCol, { e: badgeEmis });
      f.box(bBat, u - 0.015, my0 + 0.052, zv, 0.007, 0.020, 0.006, badgeCol, { e: badgeEmis });
      f.box(bBat, u + 0.015, my0 + 0.052, zv, 0.007, 0.020, 0.006, badgeCol, { e: badgeEmis });
      f.box(bBat, u, my0 + 0.030, zv, 0.008, 0.022, 0.006, badgeCol, { e: badgeEmis });
    }
  });
  farOnly(f, () => {
    for (const sgn of [-1, 1] as const) {
      f.box(bBat, u, my0 + 0.012, v + sgn * (0.024 + 0.006), 0.064, 0.054, 0.006, badgeCol, { e: badgeEmis });
    }
  });
}

/** Checks whether the world position of a local `(u, v)` point lies over a water tile. */
function isLocalWater(lot: Lot, f: Frame, u: number, v: number): boolean {
  const p = f.p(u, 0, v);
  const tx = Math.floor(p[0]);
  const ty = Math.floor(p[2]);
  const t = lot.tiles[ty]?.[tx];
  return t ? isWaterTile(t) : false;
}

/**
 * Picks a frame for the 3×2 / 2×3 Ferry Transit Hub keeping the long axis along local `u` (`hu >= hv`)
 * across all `rot 0..3` and both lot orientations, auto-orienting `+v` (pier side) toward water via `lot.waterWorld`.
 */
function resolveFerryHubFrame(lot: Lot): { f: Frame; hu: number; hv: number; waterSides: boolean[] } {
  // Choose rotations that satisfy hu >= hv (long axis along local u)
  const isWide = lot.w >= lot.h;
  const candA = isWide ? ((lot.f.rot & 1) === 0 ? lot.f.rot : 0) : (lot.f.rot & 1) === 1 ? lot.f.rot : 1;
  const candB = (candA + 2) % 4;

  let chosen = candA;
  if (!lot.userRotated) {
    const testA = orientedFrame(lot, candA);
    const testB = orientedFrame(lot, candB);
    if (!testA.waterSides[0] && testB.waterSides[0]) {
      chosen = candB;
    } else if (!testA.waterSides[0] && !testB.waterSides[0]) {
      // Check actual tile adjacency across all long edges; keep candA if neither faces water
      if (lot.waterWorld[candB] && !lot.waterWorld[candA]) chosen = candB;
    }
  }
  const out = orientedFrame(lot, chosen);
  return { f: out.f, hu: out.hu, hv: out.hv, waterSides: out.waterSides };
}

/**
 * Small raised stone planter box with an urban broadleaf tree in `detail()` and clean top soil in base LOD.
 */
function emitPlanterTree(f: Frame, u: number, v: number, yBase: number, wc: (c: RGB) => RGB): void {
  f.box(f.b.s, u, yBase, v, 0.16, 0.036, 0.16, wc(CONCRETE_LIGHT), { top: wc(rgb('#786852')) });
  detail(f, () => {
    f.tree(u, v, 0.92, 0.42, false, yBase + 0.036);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 1. transit_hub (2×2 modern urban multi-modal concourse)                                    */
/* ------------------------------------------------------------------------------------------ */
function buildTransitHubRaw(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, boarded, wc } = lotActivity(lot);
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const e = f.b.e;

  const limestone = wc(LIMESTONE_PLAZA);
  const concLight = wc(CONCRETE_LIGHT);
  const concWall = wc(CONCRETE_WALL);
  const membrane = wc(ROOF_MEMBRANE);
  const steel = wc(STEEL_BRUSHED);
  const steelRib = wc(STEEL_RIB);
  const steelCap = wc(STEEL_CAP);
  const transitBlue = wc(TRANSIT_BLUE);
  const asphalt = wc(LANE_ASPHALT);
  const markW = wc(MARK_WHITE);
  const markA = wc(MARK_AMBER);
  const glass = boarded ? wc(GLASS_BOARDED) : dayGlass(ATRIUM_GLASS, WARM_TINT, active, 0.14);
  const glassCool = boarded ? wc(GLASS_BOARDED) : dayGlass(ATRIUM_GLASS, COOL_TINT, active, 0.14);

  // Full limestone plaza apron (`y = 0 .. 0.024`)
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, limestone, 0, 0.024);
  const py = 0.024;

  // Subtle perimeter curb border accent & flush rail connector aprons reaching lot edge cleanly
  const railSides = lot.railSides ?? [false, false, false, false];
  if (railSides[2] || (!railSides[0] && !railSides[1] && !railSides[3])) {
    // Rear (-v) rail ballast connector apron flush to -hv with wooden cross-ties
    f.rbox(s, -0.78, -hv, 0.78, -0.82, py, 0.006, wc(P.gravel));
    for (let tv = -hv + 0.03; tv <= -0.84; tv += 0.055) {
      f.box(s, -0.24, py + 0.006, tv, 0.22, 0.003, 0.018, wc(PIER_CURB));
      f.box(s, 0.24, py + 0.006, tv, 0.22, 0.003, 0.018, wc(PIER_CURB));
    }
    for (const ru of [-0.30, -0.18, 0.18, 0.30]) {
      f.box(m, ru, py + 0.009, (-hv - 0.82) * 0.5, 0.016, 0.007, hv - 0.82, steelCap);
    }
  }
  if (railSides[1]) {
    f.rbox(s, 0.82, -0.68, hu, -0.44, py, 0.006, wc(P.gravel));
    for (const rv of [-0.62, -0.50]) f.box(m, (0.82 + hu) * 0.5, py + 0.006, rv, hu - 0.82, 0.008, 0.016, steelCap);
  }
  if (railSides[3]) {
    f.rbox(s, -hu, -0.68, -0.82, -0.44, py, 0.006, wc(P.gravel));
    for (const rv of [-0.62, -0.50]) f.box(m, (-hu - 0.82) * 0.5, py + 0.006, rv, hu - 0.82, 0.008, 0.016, steelCap);
  }

  // Rear rail-transfer wing (`v in [-0.82, -0.452]`, `y = 0.024 .. 0.264` — clear of hall eaves at -0.440)
  const rwTop = py + 0.24;
  f.rbox(s, -0.62, -0.82, 0.62, -0.454, py, 0.24, concWall, { top: membrane });
  f.rbox(s, -0.64, -0.835, 0.64, -0.448, rwTop, 0.020, concLight, { top: membrane });
  // Mullioned glazing strip on rear wing back face (-v)
  mullionedWall(f, 0, -0.82, 0, -1, -0.54, 0.54, py + 0.06, py + 0.20, 6, glass, steel, active, 0.78, 0.84, 0.006, 3);
  // Rooftop linear skylight monitor over rear rail wing
  f.rbox(m, -0.44, -0.69, 0.44, -0.56, rwTop + 0.020, 0.022, steel);
  f.rbox(g, -0.42, -0.67, 0.42, -0.58, rwTop + 0.042, 0.024, glass, { e: active ? 0.80 : 0 });
  // Rooftop HVAC penthouse & secondary utility module (>= 0.22 lin lum)
  f.rbox(m, 0.14, -0.80, 0.46, -0.71, rwTop + 0.020, 0.072, steelRib, { top: steelCap });
  f.rbox(m, -0.46, -0.80, -0.14, -0.71, rwTop + 0.020, 0.048, membrane, { top: steel });
  detail(f, () => {
    for (const fu of [0.22, 0.38]) f.cyl(m, fu, rwTop + 0.092, -0.755, 0.032, 0.012, steelCap, 8);
    for (const su of [-0.39, -0.21]) f.box(s, su, rwTop + 0.068, -0.755, 0.12, 0.008, 0.062, wc(HARBOR_ROOF_TRIM));
  });

  // Main Central Atrium Concourse Hall (`u in [-0.66, 0.66], v in [-0.42, 0.36]`)
  const hallPlinthTop = py + 0.076;
  f.rbox(s, -0.68, -0.43, 0.68, 0.37, py, 0.076, concLight, { top: concWall });
  // Solid recessed interior concourse core (keeps glazing strictly proud with zero coplanar overlap)
  const coreH = 0.24;
  const hallTop = hallPlinthTop + coreH;
  f.rbox(s, -0.60, -0.35, 0.60, 0.29, hallPlinthTop, coreH, concWall, { top: membrane });

  // Four corner structural stone/steel anchor piers outside the glazing ring
  for (const pu of [-0.635, 0.635]) {
    for (const pv of [-0.385, 0.325]) {
      f.box(s, pu, py, pv, 0.056, 0.336, 0.056, concLight, { top: steelCap });
    }
  }

  // Mullioned bright-lit concourse curtain walls along +v, -v, +u, -u (strictly proud of core, high-availability 0.78..0.85)
  mullionedWall(f, 0, 0.29, 0, 1, -0.56, 0.56, hallPlinthTop + 0.016, hallTop - 0.012, 7, glass, steel, active, 0.79, 0.85, 0.010, 1);
  mullionedWall(f, 0, -0.35, 0, -1, -0.56, 0.56, hallPlinthTop + 0.016, hallTop - 0.012, 7, glass, steel, active, 0.79, 0.84, 0.010, 2);
  mullionedWall(f, 0.60, -0.03, 1, 0, -0.28, 0.28, hallPlinthTop + 0.016, hallTop - 0.012, 4, glass, steel, active, 0.79, 0.85, 0.010, 4);
  mullionedWall(f, -0.60, -0.03, -1, 0, -0.28, 0.28, hallPlinthTop + 0.016, hallTop - 0.012, 4, glass, steel, active, 0.79, 0.85, 0.010, 5);

  // Transit blue entry marquee blade on +v atrium entrance
  f.rbox(m, -0.38, 0.31, 0.38, 0.43, hallPlinthTop + 0.145, 0.022, transitBlue, { top: steelCap });
  if (active) {
    f.box(e, 0, hallPlinthTop + 0.140, 0.39, 0.66, 0.006, 0.018, BEACON_AMBER, { e: 2.85 });
  }

  // Steel eaves springline beam supporting the barrel vault (`y = 0.340 .. 0.364`)
  const vaultSpringY = hallTop + 0.024;
  f.rbox(m, -0.71, -0.44, 0.71, 0.38, hallTop, 0.024, steelRib, { top: steelCap });

  // Ribbed brushed-steel & glass barrel vault canopy (axis along u, crown = 0.364 + 0.23 = 0.594)
  const vRise = 0.23;
  f.barrelU(g, -0.69, 0.69, -0.415, 0.355, vaultSpringY, vRise, glass, 12, active ? 0.81 : 0);
  // End-wall glazed lunettes (strictly proud of vault ends & hollow ribs!)
  barrelEndGlassU(f, 0.69, 1, -0.41, 0.35, vaultSpringY, vRise - 0.006, glass, active ? 0.80 : 0, 10, 0.012);
  barrelEndGlassU(f, -0.69, -1, -0.41, 0.35, vaultSpringY, vRise - 0.006, glass, active ? 0.80 : 0, 10, 0.012);

  // 7 hollow brushed-steel structural barrel ribs slightly proud of glass vault (omit endCol so lunettes glow clearly!)
  for (let i = 0; i <= 6; i++) {
    const ru = -0.685 + (i / 6) * 1.37;
    f.barrelU(m, ru - 0.018, ru + 0.018, -0.432, 0.372, vaultSpringY, vRise + 0.014, steelRib, 12, 0);
  }
  // Solid brushed-steel ridge spine + tangential longitudinal arch purlins riding outside the vault curve
  f.rbox(m, -0.70, -0.068, 0.70, 0.008, vaultSpringY + vRise + 0.014, 0.020, steelCap);
  const purlinVm = -0.03;
  const purlinRv = 0.385;
  for (const ang of [Math.PI * 0.26, Math.PI * 0.74]) {
    const pv = purlinVm + Math.cos(ang) * (purlinRv + 0.012);
    const pyOff = vaultSpringY + Math.sin(ang) * (vRise + 0.012);
    const hw = 0.022;
    const tx = -Math.sin(ang) * hw;
    const ty = Math.cos(ang) * hw;
    f.quad(m, [-0.69, pyOff - ty, pv - tx], [0.69, pyOff - ty, pv - tx], [0.69, pyOff + ty, pv + tx], [-0.69, pyOff + ty, pv + tx], steelCap);
  }

  // Central hub antenna mast & beacons (steady 2.85 amber flanking + 3.85 cyan crown, 0 when dark)
  const ridgeTop = vaultSpringY + vRise + 0.034;
  f.cyl(m, 0, ridgeTop, -0.03, 0.014, 0.14, steelCap, 6, 0.008);
  f.box(active ? e : s, 0, ridgeTop + 0.14, -0.03, 0.026, 0.026, 0.026, active ? BEACON_CYAN : wc(BEACON_DARK), {
    e: active ? 3.85 : 0,
  });
  for (const bu of [-0.62, 0.62]) {
    f.box(active ? e : s, bu, ridgeTop, -0.03, 0.022, 0.022, 0.022, active ? BEACON_AMBER : wc(BEACON_DARK), {
      e: active ? 2.85 : 0,
    });
  }

  // Curbside Bus & Tram Boarding Island hugging concourse + full-width road-connected asphalt bay (`v = 0.66..hv`)
  const laneTop = py + 0.006;
  f.rbox(s, -0.88, 0.64, 0.42, hv, py, 0.006, asphalt);
  // Painted bay markings & crosswalk lifted +0.005 above asphalt lane (strictly disjoint from amber curb stripe)
  for (const bu of [-0.72, -0.44, -0.16, 0.12, 0.34]) {
    f.box(s, bu, laneTop, 0.805, 0.022, 0.005, 0.12, markW);
  }
  for (let i = 0; i < 4; i++) {
    const cu = -0.32 + i * 0.095;
    f.box(s, cu, laneTop, 0.69, 0.056, 0.005, 0.065, markW);
  }
  f.rbox(s, -0.80, 0.905, 0.36, 0.925, laneTop, 0.005, markA);
  // Boarding island deck hugging concourse (`v = 0.46..0.64`)
  const islandTop = laneTop + 0.028;
  f.rbox(s, -0.80, 0.46, 0.36, 0.64, laneTop, 0.028, concLight, { top: limestone });
  f.rbox(s, -0.78, 0.62, 0.34, 0.635, islandTop, 0.005, markA); // tactile yellow edge
  // Brushed-steel cantilevered boarding canopy + cobalt fascia + steady warm soffit
  for (const cu of [-0.68, -0.34, 0.0, 0.28]) {
    f.box(m, cu, islandTop, 0.54, 0.022, 0.172, 0.022, steel);
  }
  f.rbox(m, -0.76, 0.44, 0.34, 0.67, islandTop + 0.172, 0.022, steelRib, { top: steelCap });
  f.rbox(m, -0.76, 0.67, 0.34, 0.684, islandTop + 0.172, 0.022, transitBlue);
  if (active) {
    f.box(e, -0.21, islandTop + 0.166, 0.57, 0.92, 0.006, 0.016, BEACON_AMBER, { e: 2.85 });
  }

  // Sunken Metro Entrance Headhouse (`u in [0.46, 0.90], v in [0.46, 0.90]`)
  const mBase = py + 0.028;
  f.rbox(s, 0.46, 0.46, 0.79, 0.85, py, 0.028, concLight);
  // Outer parapet curb walls framing dark stairwell recess
  f.rbox(s, 0.47, 0.47, 0.78, 0.505, mBase, 0.068, concWall);
  f.rbox(s, 0.47, 0.505, 0.505, 0.84, mBase, 0.068, concWall);
  f.rbox(s, 0.745, 0.505, 0.78, 0.84, mBase, 0.068, concWall);
  f.rbox(s, 0.505, 0.505, 0.745, 0.72, mBase, 0.008, wc(STAIR_PIT));
  // Visible concrete descending stair treads inside stairwell mouth
  for (let st = 0; st < 4; st++) {
    f.rbox(s, 0.515, 0.66 + st * 0.044, 0.735, 0.70 + st * 0.044, mBase + 0.008, 0.008 + st * 0.009, concLight);
  }
  // Glazed steel metro headhouse hood
  for (const cu of [0.49, 0.76]) {
    f.box(m, cu, mBase + 0.068, 0.52, 0.020, 0.116, 0.020, steel);
    f.box(m, cu, mBase + 0.068, 0.76, 0.020, 0.116, 0.020, steel);
  }
  f.rbox(m, 0.46, 0.48, 0.79, 0.80, mBase + 0.184, 0.020, steelRib, { top: steelCap });
  f.rbox(g, 0.49, 0.51, 0.76, 0.77, mBase + 0.204, 0.014, glass, { e: active ? 0.80 : 0 });

  // Crisp backlit Metro Totem with "M" badge
  emitMetroTotem(f, 0.86, 0.81, py, active, wc, BEACON_CYAN);

  // Near-LOD micro details: waiting shelters, benches (clear of crosswalks), bollards, lamps, corner planter trees
  detail(f, () => {
    for (const su of [-0.50, -0.02]) {
      f.box(g, su, islandTop, 0.48, 0.22, 0.12, 0.008, glassCool, { e: active ? 0.21 : 0 });
      bench(f, su, 0.54, true, islandTop);
    }
    bench(f, -0.44, 0.41, true, py);
    bench(f, 0.30, 0.41, true, py);
    for (let bi = 0; bi < 6; bi++) {
      f.cyl(m, -0.78 + bi * 0.22, py, 0.435, 0.010, 0.044, steelCap, 6);
    }
    lampPost(f, -0.84, 0.42, py, 0.15, active);
    lampPost(f, 0.42, 0.42, py, 0.15, active);
    lampPost(f, -0.84, -0.34, py, 0.15, active);
    lampPost(f, 0.84, -0.34, py, 0.15, active);
    emitPlanterTree(f, -0.82, 0.28, py, wc);
    emitPlanterTree(f, 0.82, 0.28, py, wc);
    emitPlanterTree(f, -0.82, -0.78, py, wc);
    emitPlanterTree(f, 0.82, -0.78, py, wc);
  });

  // Far-LOD silhouette stand-ins seated flush (zero floating planks!)
  farOnly(f, () => {
    f.rbox(m, -0.76, 0.44, 0.34, 0.67, islandTop + 0.194, 0.012, steelCap);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 2. ferry_transit_hub (3×2 / 2×3 maritime waterfront concourse)                             */
/* ------------------------------------------------------------------------------------------ */
function buildFerryTransitHubRaw(lot: Lot): void {
  const { f, hu, hv, waterSides } = resolveFerryHubFrame(lot);
  const { active, boarded, wc } = lotActivity(lot);
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const e = f.b.e;

  const quayCol = wc(CONCRETE_QUAY);
  const concLight = wc(CONCRETE_LIGHT);
  const whiteShell = wc(TERMINAL_WHITE);
  const curbTrim = wc(CURB_TRIM);
  const steel = wc(STEEL_BRUSHED);
  const steelRib = wc(STEEL_RIB);
  const steelCap = wc(STEEL_CAP);
  const harborRoofTrim = wc(HARBOR_ROOF_TRIM);
  const fasciaNavy = wc(FASCIA_NAVY);
  const pierDeck = wc(PIER_TIMBER);
  const pierCurb = wc(PIER_CURB);
  const pilingCol = wc(PILING_TIMBER);
  const asphalt = wc(LANE_ASPHALT);
  const markW = wc(MARK_WHITE);
  const markA = wc(MARK_AMBER);
  const glass = boarded ? wc(GLASS_BOARDED) : dayGlass(HARBOR_GLASS, WARM_TINT, active, 0.14);
  const glassCool = boarded ? wc(GLASS_BOARDED) : dayGlass(HARBOR_GLASS, COOL_TINT, active, 0.14);

  // Landside concrete quay apron (`u in [-1.46, 1.46], v in [-0.96, 0.34]`)
  const quayTop = 0.036;
  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, 0.34, quayCol, 0, quayTop);
  f.rbox(s, -hu + 0.04, 0.295, hu - 0.04, 0.34, quayTop, 0.012, curbTrim);

  // Warm timber pier deck extending toward water side (`+v`, `v in [0.34, 0.94]`)
  const pierTop = 0.058;
  f.rbox(s, -hu + 0.06, 0.34, hu - 0.06, hv - 0.06, 0.036, 0.022, pierDeck, { top: pierDeck });
  // Outer timber coping beam & quay apron skirt seated below deck
  f.rbox(s, -hu + 0.06, 0.34, hu - 0.06, hv - 0.06, 0, 0.036, quayCol);
  f.rbox(s, -hu + 0.06, hv - 0.105, hu - 0.06, hv - 0.06, pierTop, 0.016, pierCurb);

  // Anchor projecting timber finger jetty & seabed pilings extending into water when waterside!
  const waterside = waterSides[0];
  if (waterside) {
    // Lower floating/timber boarding jetty at water-friendly elevation past the seawall
    const jetTop = Math.max(-ELEV_UNIT + 0.08, WATER_Y - lot.y0 + 0.07);
    const jetBot = jetTop - 0.045;
    for (const side of [-1, 1] as const) {
      const gu = side * 0.82;
      // Timber finger pier projecting past hv into the bay
      f.rbox(s, gu - 0.24, hv + 0.02, gu + 0.24, hv + 0.42, jetBot, jetTop - jetBot, pierDeck, { top: pierDeck });
      f.rbox(s, gu - 0.24, hv + 0.39, gu + 0.24, hv + 0.42, jetTop, 0.016, pierCurb);
      // Sloped access ramp connecting upper quay brow to lower water-level jetty (+Y upward normal)
      f.quad(m, [gu - 0.14, jetTop, hv + 0.04], [gu + 0.14, jetTop, hv + 0.04], [gu + 0.14, pierTop, hv - 0.06], [gu - 0.14, pierTop, hv - 0.06], steelCap);
      // Freestanding seabed pilings framing the projecting jetty (clear of concrete quay skirt!)
      for (const pu of [gu - 0.22, gu + 0.22]) {
        timberPiling(f, pu, hv + 0.38, jetTop + 0.08, -ELEV_UNIT - 0.16, 0.026, pilingCol);
      }
      timberPiling(f, gu - 0.22, hv + 0.10, jetBot, -ELEV_UNIT - 0.16, 0.024, pilingCol);
      timberPiling(f, gu + 0.22, hv + 0.10, jetBot, -ELEV_UNIT - 0.16, 0.024, pilingCol);
    }
    // Outer fender pilings standing cleanly in open water in front of pier skirt
    for (const fu of [-1.22, -0.34, 0.0, 0.34, 1.22]) {
      timberPiling(f, fu, hv + 0.04, pierTop + 0.06, -ELEV_UNIT - 0.16, 0.024, pilingCol);
    }
  } else {
    for (let i = 0; i < 6; i++) {
      const pu = -1.24 + (i / 5) * 2.48;
      if (isLocalWater(lot, f, pu, hv + 0.04)) {
        timberPiling(f, pu, hv + 0.04, 0.030, -ELEV_UNIT - 0.16, 0.026, pilingCol);
      }
    }
  }

  // Subtle plank deck wear runners (lifted +0.004 above pierTop, strictly stopping before canopy brows)
  for (const rv of [0.46, 0.62, 0.72]) {
    f.box(s, 0, pierTop, rv, 2.76, 0.004, 0.014, shade(pierDeck, 0.88));
  }

  // Twin Ferry Boarding Gangways & Shelter Canopies (`u = -0.82` and `u = +0.82`)
  for (const side of [-1, 1] as const) {
    const gu = side * 0.82;
    // Boarding pontoon brow pad (strictly clear of pierCurb at hv - 0.105)
    f.rbox(s, gu - 0.24, hv - 0.23, gu + 0.24, hv - 0.109, pierTop, 0.016, concLight);
    // Gentle stepped gangway treads linking terminal apron to ferry brow
    for (let t = 0; t < 4; t++) {
      const tv0 = 0.43 + t * 0.082;
      f.rbox(m, gu - 0.14, tv0, gu + 0.14, tv0 + 0.078, pierTop, 0.010 + (t < 2 ? t * 0.004 : (3 - t) * 0.004), steelCap);
    }
    // Side handrails
    for (const ru of [gu - 0.145, gu + 0.145]) {
      f.box(m, ru, pierTop + 0.014, 0.59, 0.012, 0.068, 0.32, steel);
    }
    // Shelter canopy columns + curved-look crisp white/steel boarding canopy
    for (const cu of [gu - 0.28, gu + 0.28]) {
      f.box(m, cu, pierTop, 0.50, 0.022, 0.202, 0.022, steel);
      f.box(m, cu, pierTop, 0.80, 0.022, 0.202, 0.022, steel);
    }
    f.rbox(s, gu - 0.32, 0.44, gu + 0.32, 0.86, pierTop + 0.202, 0.022, whiteShell, { top: whiteShell });
    // Ridge spine & nautical blue fascia ribs for richer 5th-facade detail
    f.rbox(m, gu - 0.30, 0.635, gu + 0.30, 0.665, pierTop + 0.224, 0.012, steelCap);
    for (const ru of [gu - 0.22, gu, gu + 0.22]) {
      f.rbox(m, ru - 0.012, 0.45, ru + 0.012, 0.85, pierTop + 0.224, 0.008, harborRoofTrim);
    }
    f.rbox(m, gu - 0.32, 0.86, gu + 0.32, 0.876, pierTop + 0.202, 0.022, harborRoofTrim);
    if (active) {
      f.box(e, gu, pierTop + 0.196, 0.66, 0.48, 0.006, 0.018, BEACON_AMBER, { e: 2.85 });
    }
  }

  // White / Navy Vaulted Passenger Terminal Hall (`u in [-0.98, 0.98], v in [-0.34, 0.30]`)
  const thPlinthTop = quayTop + 0.068;
  f.rbox(s, -1.00, -0.35, 1.00, 0.31, quayTop, 0.068, concLight, { top: whiteShell });
  const hallH = 0.228;
  const hallTop = thPlinthTop + hallH;
  // Recessed interior hall core
  f.rbox(s, -0.92, -0.27, 0.92, 0.23, thPlinthTop, hallH, whiteShell, { top: whiteShell });
  // Vertical navy maritime band along outer fascia edges (walls only, roofs stay bright >= 0.22)
  f.rbox(s, -0.94, 0.23, 0.94, 0.244, hallTop - 0.036, 0.034, fasciaNavy);
  f.rbox(s, -0.94, -0.284, 0.94, -0.27, hallTop - 0.036, 0.034, fasciaNavy);

  // Corner white masonry piers outside glazing
  for (const pu of [-0.96, 0.96]) {
    for (const pv of [-0.305, 0.265]) {
      f.box(s, pu, quayTop, pv, 0.062, 0.306, 0.062, whiteShell, { top: steelCap });
    }
  }

  // Generous harbor glazing on both +v (waterfront) and -v (landside) plus gable flanks (high-avail 0.79..0.85)
  mullionedWall(f, 0, 0.23, 0, 1, -0.88, 0.88, thPlinthTop + 0.012, hallTop - 0.042, 9, glass, whiteShell, active, 0.79, 0.85, 0.014, 7);
  mullionedWall(f, 0, -0.27, 0, -1, -0.88, 0.88, thPlinthTop + 0.012, hallTop - 0.042, 9, glass, whiteShell, active, 0.79, 0.84, 0.014, 8);
  mullionedWall(f, 0.92, -0.02, 1, 0, -0.22, 0.22, thPlinthTop + 0.012, hallTop - 0.042, 3, glass, whiteShell, active, 0.79, 0.85, 0.012, 9);
  mullionedWall(f, -0.92, -0.02, -1, 0, -0.22, 0.22, thPlinthTop + 0.012, hallTop - 0.042, 3, glass, whiteShell, active, 0.79, 0.85, 0.012, 10);

  // Harbor-facing eaves cornice canopy lip
  f.rbox(s, -1.03, -0.36, 1.03, 0.36, hallTop, 0.024, steelRib, { top: whiteShell });
  const vaultSpringY = hallTop + 0.024;
  const vRise = 0.21;

  // Bright crisp white vaulted terminal roof (`barrelU`)
  f.barrelU(s, -1.01, 1.01, -0.33, 0.29, vaultSpringY, vRise, whiteShell, 12);
  // End-wall glazed harbor lunettes (strictly proud of vault ends & hollow ribs)
  barrelEndGlassU(f, 1.01, 1, -0.32, 0.28, vaultSpringY, vRise - 0.008, glass, active ? 0.80 : 0, 10, 0.014);
  barrelEndGlassU(f, -1.01, -1, -0.32, 0.28, vaultSpringY, vRise - 0.008, glass, active ? 0.80 : 0, 10, 0.014);

  // 7 hollow brushed-steel structural barrel arch ribs proud of white vault (no solid endCap occluding lunettes!)
  for (let i = 0; i <= 6; i++) {
    const ru = -1.00 + (i / 6) * 2.00;
    f.barrelU(m, ru - 0.016, ru + 0.016, -0.345, 0.305, vaultSpringY, vRise + 0.014, steelRib, 12, 0);
  }
  // Central glazed clerestory skylight monitor along crown
  f.rbox(m, -0.76, -0.095, 0.76, 0.055, vaultSpringY + vRise + 0.010, 0.020, harborRoofTrim);
  f.rbox(g, -0.72, -0.072, 0.72, 0.032, vaultSpringY + vRise + 0.030, 0.024, glass, { e: active ? 0.82 : 0 });

  // Lookout Cupola with 4 structural corner steel posts & Nautical Signal Mast (`u = 1.22, v = 0.26`)
  const cupBase = quayTop;
  f.rbox(s, 1.08, 0.12, 1.36, 0.40, cupBase, 0.26, whiteShell, { top: harborRoofTrim });
  f.rbox(g, 1.10, 0.14, 1.34, 0.38, cupBase + 0.26, 0.11, glass, { e: active ? 0.82 : 0 });
  for (const cu of [1.092, 1.348]) {
    for (const cv of [0.132, 0.388]) {
      f.box(m, cu, cupBase + 0.26, cv, 0.020, 0.11, 0.020, steelCap);
    }
  }
  f.rbox(m, 1.06, 0.10, 1.38, 0.42, cupBase + 0.37, 0.024, steelRib, { top: steelCap });
  // Slender nautical mast + yardarm + steady port(red)/starboard(emerald)/mast(amber) harbor lights
  const mastBase = cupBase + 0.394;
  f.cyl(m, 1.22, mastBase, 0.26, 0.018, 0.36, steelCap, 8, 0.010);
  f.box(m, 1.22, mastBase + 0.22, 0.26, 0.24, 0.012, 0.012, steelCap);
  f.box(active ? e : s, 1.10, mastBase + 0.232, 0.26, 0.026, 0.026, 0.026, active ? BEACON_RED : wc(BEACON_DARK), {
    e: active ? 3.85 : 0,
  });
  f.box(active ? e : s, 1.34, mastBase + 0.232, 0.26, 0.026, 0.026, 0.026, active ? BEACON_EMERALD : wc(BEACON_DARK), {
    e: active ? 3.85 : 0,
  });
  f.box(active ? e : s, 1.22, mastBase + 0.36, 0.26, 0.028, 0.028, 0.028, active ? BEACON_AMBER : wc(BEACON_DARK), {
    e: active ? 2.85 : 0,
  });
  // Larger pier-corner harbor navigation marker lights (emerald left, red right)
  f.cyl(m, -1.36, pierTop + 0.016, hv - 0.082, 0.018, 0.095, steel, 6);
  f.box(active ? e : s, -1.36, pierTop + 0.111, hv - 0.082, 0.036, 0.034, 0.036, active ? BEACON_EMERALD : wc(BEACON_DARK), {
    e: active ? 3.85 : 0,
  });
  f.cyl(m, 1.36, pierTop + 0.016, hv - 0.082, 0.018, 0.095, steel, 6);
  f.box(active ? e : s, 1.36, pierTop + 0.111, hv - 0.082, 0.036, 0.034, 0.036, active ? BEACON_RED : wc(BEACON_DARK), {
    e: active ? 3.85 : 0,
  });

  // Landside Covered Bus Bay Canopy flush to -hv road edge (`-v` half, `u in [-1.36, 0.48]`)
  const laneTop = quayTop + 0.006;
  f.rbox(s, -1.36, -hv, 0.48, -0.58, quayTop, 0.006, asphalt);
  // Painted bus bay lane stripes lifted +0.005 above asphalt
  for (const bu of [-1.18, -0.82, -0.46, -0.10, 0.26]) {
    f.box(s, bu, laneTop, -0.82, 0.024, 0.005, 0.14, markW);
  }
  f.rbox(s, -1.28, -0.91, 0.40, -0.89, laneTop, 0.005, markA);
  // Raised concrete bus boarding island
  const islandTop = quayTop + 0.032;
  f.rbox(s, -1.26, -0.58, 0.40, -0.39, quayTop, 0.032, concLight, { top: whiteShell });
  f.rbox(s, -1.24, -0.575, 0.38, -0.56, islandTop, 0.005, markA);
  // Canopy columns + brushed-steel shelter roof
  for (const cu of [-1.12, -0.70, -0.28, 0.26]) {
    f.box(m, cu, islandTop, -0.48, 0.022, 0.174, 0.022, steel);
  }
  f.rbox(m, -1.22, -0.64, 0.36, -0.38, islandTop + 0.174, 0.022, steelRib, { top: steelCap });
  f.rbox(m, -1.22, -0.656, 0.36, -0.64, islandTop + 0.174, 0.022, harborRoofTrim);
  if (active) {
    f.box(e, -0.43, islandTop + 0.168, -0.54, 1.32, 0.006, 0.016, BEACON_AMBER, { e: 2.85 });
  }

  // Compact Landside Metro Entrance Stair Kiosk & Wayfinding Totem (`u in [0.62, 1.36], v in [-0.90, -0.42]`)
  const mBase = quayTop + 0.024;
  f.rbox(s, 0.62, -0.88, 1.12, -0.44, quayTop, 0.024, concLight);
  f.rbox(s, 0.635, -0.485, 1.105, -0.45, mBase, 0.064, whiteShell);
  f.rbox(s, 0.635, -0.865, 0.675, -0.485, mBase, 0.064, whiteShell);
  f.rbox(s, 1.065, -0.865, 1.105, -0.485, mBase, 0.064, whiteShell);
  f.rbox(s, 0.675, -0.78, 1.065, -0.485, mBase, 0.008, wc(STAIR_PIT));
  for (let st = 0; st < 4; st++) {
    f.rbox(s, 0.685, -0.84 + st * 0.056, 1.055, -0.79 + st * 0.056, mBase + 0.008, 0.008 + st * 0.009, concLight);
  }
  for (const cu of [0.655, 1.085]) {
    f.box(m, cu, mBase + 0.064, -0.52, 0.020, 0.114, 0.020, steel);
    f.box(m, cu, mBase + 0.064, -0.82, 0.020, 0.114, 0.020, steel);
  }
  f.rbox(m, 0.62, -0.86, 1.12, -0.46, mBase + 0.178, 0.020, steelRib, { top: steelCap });
  f.rbox(g, 0.66, -0.82, 1.08, -0.50, mBase + 0.198, 0.014, glass, { e: active ? 0.80 : 0 });

  emitMetroTotem(f, 1.28, -0.74, quayTop, active, wc, BEACON_CYAN);

  // Maritime & plaza near-LOD details
  detail(f, () => {
    // Timber mooring bollards along pier edge (seated cleanly on timber coping curb)
    for (const bu of [-1.22, -0.42, -0.14, 0.14, 0.42, 1.22]) {
      mooringBollard(f, bu, hv - 0.082, pierTop + 0.016, 1.05);
    }
    // Bright orange/white life-ring posts on pier deck
    for (const lu of [-0.30, 0.30]) {
      f.box(m, lu, pierTop, 0.80, 0.016, 0.11, 0.016, whiteShell);
      f.box(s, lu, pierTop + 0.066, 0.816, 0.044, 0.044, 0.012, wc(LIFE_RING_ORANGE));
      f.box(s, lu, pierTop + 0.076, 0.824, 0.020, 0.020, 0.008, whiteShell);
    }
    // Bus shelters & benches
    for (const su of [-0.90, -0.22]) {
      f.box(g, su, islandTop, -0.43, 0.24, 0.12, 0.008, glassCool, { e: active ? 0.21 : 0 });
      bench(f, su, -0.49, true, islandTop);
    }
    bench(f, -0.18, 0.46, true, pierTop);
    bench(f, 0.18, 0.46, true, pierTop);
    lampPost(f, -1.26, 0.44, pierTop, 0.15, active);
    lampPost(f, 0.0, 0.42, pierTop, 0.15, active);
    lampPost(f, 0.52, 0.44, pierTop, 0.15, active);
    lampPost(f, -1.28, -0.34, quayTop, 0.15, active);
    lampPost(f, 0.54, -0.34, quayTop, 0.15, active);
    emitPlanterTree(f, -1.26, -0.02, quayTop, wc);
    emitPlanterTree(f, 1.24, -0.22, quayTop, wc);
  });

  // Far-LOD silhouette stand-ins seated flush (zero floating plank gap!)
  farOnly(f, () => {
    f.rbox(m, -1.22, -0.64, 0.36, -0.38, islandTop + 0.196, 0.012, steelCap);
    for (const side of [-1, 1] as const) {
      const gu = side * 0.82;
      f.rbox(s, gu - 0.32, 0.44, gu + 0.32, 0.86, pierTop + 0.224, 0.010, whiteShell);
    }
  });
}

export const buildTransitHub = keepColours(buildTransitHubRaw);
export const buildFerryTransitHub = keepColours(buildFerryTransitHubRaw);

export const TRANSIT_HUB_BUILDERS: Record<TransitHubStructureType, (lot: Lot) => void> = {
  transit_hub: buildTransitHub,
  ferry_transit_hub: buildFerryTransitHub,
};
