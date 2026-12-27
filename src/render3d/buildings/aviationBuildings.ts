/**
 * 3D models for the modular airport pieces (sim/aviation.ts, docs/features/aviation.md):
 *  - `airfield` (4×2): asphalt runway (the lot stands on the natural terrain, no painted turf) with markings, two connector taxiways, parallel taxiway, concrete apron
 *    with stand markings, windsock, runway edge / threshold / taxiway lights.
 *  - `control_tower` (1×1): concrete base, tapered shaft, glazed cab, roof cap, antenna and red obstruction beacon.
 *  - `air_terminal` (2×1): low terminal hall with a glass airside facade, deep canopy roof, landside kerb and sign.
 *  - `hangar` (1×1): barrel-vault maintenance hangar with big doors and a small apron.
 *  - `jet_bridge` (1×1): gate pod, glazed boarding tube on legs and a rotunda at the aircraft end.
 *
 * The runway always runs along the lot's long axis (`AIRFIELD_LAYOUT`, shared with dynamic/aviation.ts so the planes
 * taxi on the painted lines). Lights use steady architectural bands (2.55..3.9) and emit only on a powered, intact
 * lot; window glass uses the office band (0.12..0.228). Fine props sit in `detail()`; nothing shares a face plane.
 *
 * Night: airports work round the clock. An office-band window below about 0.2 is off on most lots after 23:00, and
 * faces with the same colour on one tile switch together. So the tower cab is steady (CAB_EMIS), and the terminal and
 * jet bridge use the bright end of the office band (CONCOURSE_EMIS) with several glass shades that switch separately.
 */
import { mix, rgb, shade, type RGB } from '../geoKit.ts';
import { AVIATION_BEACON_EMIS } from '../materials3d.ts';
import { Frame, P, detail, farOnly, keepColours, orientedFrame, pad, weatherCol, type Lot } from './kit.ts';

export type AviationStructureType = 'airfield' | 'control_tower' | 'air_terminal' | 'hangar' | 'jet_bridge';

/** Local airfield layout in a canonical frame with the long axis along `u` (hu = 2, hv = 1). Shared with the planes. */
export const AIRFIELD_LAYOUT = {
  /** Runway centreline (local v) and half width. */
  runwayV: -0.4,
  runwayHalfW: 0.2,
  /** Runway half length along u (lot half length minus a margin). */
  runwayHalfU: 1.86,
  /** Top of the runway surface above the lot base. */
  runwayY: 0.012,
  /** Parallel taxiway centreline (local v). */
  taxiV: 0.12,
  /** Apron stand line (local v) and stand positions (local u) where planes park. */
  // [review-fix] The stand line sits close to the terminal row so a parked nose-in plane ends at the airside edge of the
  // apron, and the last stand lines up with the jet bridge tile (column x+2 -> local u = +0.5; see sim/aviationDemo.ts).
  apronV: 0.78,
  standU: [-0.9, -0.15, 0.5] as readonly number[],
  /** Connector taxiways (local u centres) between runway and taxiway. */
  connectorU: [-1.5, 1.5] as readonly number[],
} as const;

const ASPHALT = P.asphalt;
const ASPHALT_TAXI = rgb('#585c63');
const APRON = P.concrete[2];
const PAINT_WHITE = rgb('#eceae2');
const PAINT_YELLOW = P.yellow;
const HOUSING = rgb('#4a5058');
const OPTIC_EDGE = rgb('#ffd88a');
const OPTIC_GREEN = rgb('#42e080');
const OPTIC_BLUE = rgb('#38bdf8');
const OPTIC_RED = rgb('#ff4a3a');
const SIGN_GLOW = rgb('#bfe6ff');
const WINDSOCK = rgb('#f07a2a');
const CONCRETE = P.concrete[0];
const CONCRETE_LIGHT = P.concrete[2];
const TOWER_WHITE = rgb('#ebe8e0');
const GLASS = rgb('#5f86a6');
const GLASS_LIT = rgb('#ffe2a8');
const ROOF_GREY = rgb('#9aa1a8');
const STEEL = P.steel;
const HANGAR_WALL = rgb('#c9ccd0');
const HANGAR_ROOF = rgb('#8f9aa6');
const HANGAR_DOOR = rgb('#6f7a86');
/** Steady band (no window schedule): the control tower cab is staffed all night. */
const CAB_EMIS = 2.55;
/** Bright end of the office band: about two lit windows in three stay on after midnight (as the classic airports). */
const CONCOURSE_EMIS = 0.215;
/** Slight shade steps between glass panes, so the night schedule does not switch a whole facade at once. */
const PANE_SHADES = [1, 0.95, 1.04, 0.91, 1.07, 0.93, 1.02, 0.89] as const;

interface Ctx {
  f: Frame;
  hu: number;
  hv: number;
  active: boolean;
  wc: (c: RGB) => RGB;
}

function ctxOf(lot: Lot, longU: boolean): Ctx {
  let f = lot.f;
  let hu = lot.hu;
  let hv = lot.hv;
  if (longU && hu < hv) {
    const o = orientedFrame(lot, (lot.f.rot + 1) % 4);
    f = o.f;
    hu = o.hu;
    hv = o.hv;
  }
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  return { f, hu, hv, active: lot.lit > 0 && !boarded, wc: (c: RGB): RGB => weatherCol(lot, c) };
}

export type AirfieldLightKind = 'edge' | 'green' | 'blue';

export interface AirfieldLightSpot {
  /** Position in the airfield frame (lot tiles, u along the runway, v towards the apron). */
  u: number;
  v: number;
  kind: AirfieldLightKind;
}

/**
 * Where the runway edge, threshold and connector lights sit (same numbers as `buildAirfield`), for the night light dots
 * in dynamic/aviation.ts: baked lenses are a few pixels at gameplay zoom, the dots keep a minimum screen size.
 */
export function airfieldLightSpots(uSc = 1, vSc = 1): AirfieldLightSpot[] {
  const L = AIRFIELD_LAYOUT;
  const rwyV = L.runwayV * vSc;
  const rwyHW = L.runwayHalfW * vSc;
  const rwyHU = L.runwayHalfU * uSc;
  const rv0 = rwyV - rwyHW;
  const rv1 = rwyV + rwyHW;
  const tv0 = L.taxiV * vSc - 0.07;
  const out: AirfieldLightSpot[] = [];
  for (let i = -6; i <= 6; i++) {
    const u = i * 0.3 * uSc;
    if (Math.abs(u) > rwyHU - 0.05) continue;
    out.push({ u, v: rv0 - 0.03, kind: 'edge' });
    let nearConnector = false;
    for (const cu of L.connectorU) if (Math.abs(u - cu * uSc) < 0.14) nearConnector = true;
    if (!nearConnector) out.push({ u, v: rv1 + 0.03, kind: 'edge' });
  }
  for (const sgn of [-1, 1]) {
    for (let k = 0; k < 3; k++) out.push({ u: sgn * (rwyHU + 0.03), v: rwyV - rwyHW * 0.6 + k * rwyHW * 0.6, kind: 'green' });
  }
  for (const cu of L.connectorU) {
    const u = cu * uSc;
    out.push({ u: u - 0.11, v: (rv1 + tv0) * 0.5, kind: 'blue' }, { u: u + 0.11, v: (rv1 + tv0) * 0.5, kind: 'blue' });
  }
  return out;
}

/** Low airfield light: dark housing on the turf plus a lens that glows only when the lot is active. */
function fieldLight(c: Ctx, u: number, v: number, y: number, col: RGB, e: number): void {
  const { f, active, wc } = c;
  detail(f, () => f.box(f.b.m, u, y, v, 0.028, 0.008, 0.028, wc(HOUSING)));
  if (active) f.box(f.b.e, u, y + 0.008, v, 0.02, 0.016, 0.02, col, { e });
  else f.box(f.b.s, u, y + 0.008, v, 0.02, 0.016, 0.02, wc(mix(HOUSING, col, 0.25)));
}

/* ------------------------------------------------------------------------------------------ */
/* Airfield (4×2)                                                                              */
/* ------------------------------------------------------------------------------------------ */

function buildAirfield(lot: Lot): void {
  const c = ctxOf(lot, true);
  const { f, hu, hv, wc } = c;
  const s = f.b.s;
  const L = AIRFIELD_LAYOUT;
  const uSc = Math.min(1, hu / 2);
  const vSc = Math.min(1, hv / 1);
  const turfTop = 0.008;
  const rwyTop = L.runwayY;
  const markY = rwyTop + 0.002;
  const rwyV = L.runwayV * vSc;
  const rwyHW = L.runwayHalfW * vSc;
  const rwyHU = L.runwayHalfU * uSc;
  const rv0 = rwyV - rwyHW;
  const rv1 = rwyV + rwyHW;

  // [review-fix] No turf pad or mown stripe: the terrain under the lot is already grass, and the painted rectangle was a
  // lighter, differently tinted patch with a hard edge (and it ignored the season). The runway and apron sit straight on it.

  // Runway
  f.rbox(s, -rwyHU, rv0, rwyHU, rv1, turfTop, rwyTop - turfTop, wc(ASPHALT));
  const wht = wc(PAINT_WHITE);
  const yel = wc(PAINT_YELLOW);
  for (let i = -5; i <= 5; i++) {
    const u = i * 0.3 * uSc;
    if (Math.abs(u) > rwyHU - 0.3) continue;
    f.flat(s, u - 0.09 * uSc, rwyV - 0.01, u + 0.09 * uSc, rwyV + 0.01, markY, wht);
  }
  for (const sgn of [-1, 1]) {
    const u0 = sgn < 0 ? -rwyHU + 0.03 : rwyHU - 0.15;
    const u1 = sgn < 0 ? -rwyHU + 0.15 : rwyHU - 0.03;
    for (let k = 0; k < 4; k++) {
      const kv = rwyV - rwyHW * 0.7 + k * (rwyHW * 0.466);
      f.flat(s, u0, kv - 0.016, u1, kv + 0.016, markY, wht);
    }
  }
  f.flat(s, -rwyHU + 0.2, rv0 + 0.012, rwyHU - 0.2, rv0 + 0.022, markY, wht);

  // Connector taxiways and the parallel taxiway
  const taxiTop = 0.011;
  const tv = L.taxiV * vSc;
  const tv0 = tv - 0.07;
  const tv1 = tv + 0.07;
  const taxiCol = wc(ASPHALT_TAXI);
  for (const cu of L.connectorU) {
    const u = cu * uSc;
    f.rbox(s, u - 0.08, rv1 + 0.004, u + 0.08, tv0 - 0.004, turfTop, taxiTop - turfTop, taxiCol);
    f.flat(s, u - 0.008, rv1 + 0.014, u + 0.008, tv0 - 0.012, taxiTop + 0.002, yel);
  }
  f.rbox(s, -rwyHU + 0.2, tv0, rwyHU - 0.2, tv1, turfTop, taxiTop - turfTop, taxiCol);
  f.flat(s, -rwyHU + 0.26, tv - 0.008, rwyHU - 0.26, tv + 0.008, taxiTop + 0.002, yel);

  // Apron with stand lead-in lines
  const av0 = tv1 + 0.004;
  const av1 = hv - 0.06;
  const au0 = -1.3 * uSc;
  const au1 = 1.1 * uSc;
  f.rbox(s, au0, av0, au1, av1, turfTop, rwyTop - turfTop, wc(APRON));
  const apV = L.apronV * vSc;
  for (const su of L.standU) {
    const u = su * uSc;
    f.flat(s, u - 0.008, av0 + 0.02, u + 0.008, apV + 0.1, markY, yel);
    f.flat(s, u - 0.06, apV + 0.12, u + 0.06, apV + 0.136, markY, yel);
  }

  // Windsock (striped mast + sock; animated cloth takes over when near)
  const wsU = 1.55 * uSc;
  const wsV = 0.55 * vSc;
  detail(f, () => {
    f.cyl(f.b.m, wsU, turfTop, wsV, 0.007, 0.1, wc(PAINT_WHITE), 6, 0.006);
    f.cyl(f.b.m, wsU, turfTop + 0.1, wsV, 0.006, 0.05, wc(rgb('#c42636')), 6, 0.005);
  });
  farOnly(f, () => {
    f.box(s, wsU + 0.035, turfTop + 0.13, wsV, 0.07, 0.022, 0.022, wc(WINDSOCK));
  });

  // Runway edge lights, green thresholds, blue taxiway lights
  for (let i = -6; i <= 6; i++) {
    const u = i * 0.3 * uSc;
    if (Math.abs(u) > rwyHU - 0.05) continue;
    fieldLight(c, u, rv0 - 0.03, turfTop, OPTIC_EDGE, 2.72);
    let nearConnector = false;
    for (const cu of L.connectorU) if (Math.abs(u - cu * uSc) < 0.14) nearConnector = true;
    if (!nearConnector) fieldLight(c, u, rv1 + 0.03, turfTop, OPTIC_EDGE, 2.72);
  }
  for (const sgn of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      fieldLight(c, sgn * (rwyHU + 0.03), rwyV - rwyHW * 0.6 + k * rwyHW * 0.6, turfTop, OPTIC_GREEN, 3.28);
    }
  }
  for (const cu of L.connectorU) {
    const u = cu * uSc;
    fieldLight(c, u - 0.11, (rv1 + tv0) * 0.5, turfTop, OPTIC_BLUE, 3.32);
    fieldLight(c, u + 0.11, (rv1 + tv0) * 0.5, turfTop, OPTIC_BLUE, 3.32);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Control tower (1×1)                                                                         */
/* ------------------------------------------------------------------------------------------ */

function buildControlTower(lot: Lot): void {
  const c = ctxOf(lot, false);
  const { f, hu, hv, active, wc } = c;
  const s = f.b.s;
  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, wc(CONCRETE_LIGHT));
  // Equipment building at the base
  f.rbox(s, -0.3, -0.06, 0.3, 0.3, 0.008, 0.1, wc(CONCRETE), { top: wc(ROOF_GREY) });
  f.rbox(f.b.g, -0.24, 0.302, 0.24, 0.306, 0.04, 0.04, wc(GLASS), { e: active ? 0.17 : 0 });
  // Shaft, cab, roof
  const shaftY0 = 0.008;
  const cabY = 0.56;
  f.cyl(s, 0, shaftY0, -0.18, 0.085, cabY - shaftY0, wc(TOWER_WHITE), 8, 0.065);
  f.cyl(s, 0, cabY, -0.18, 0.12, 0.02, wc(HOUSING), 8, 0.14);
  const glassCol = active ? mix(wc(GLASS), GLASS_LIT, 0.12) : wc(GLASS);
  f.cyl(f.b.g, 0, cabY + 0.02, -0.18, 0.14, 0.075, glassCol, 8, 0.15, undefined, active ? CAB_EMIS : 0);
  f.cyl(s, 0, cabY + 0.095, -0.18, 0.16, 0.018, wc(HOUSING), 8, 0.12);
  // Roof mast and grounded radar pedestal sit outside detail() so beacons never float at far LOD
  f.cyl(f.b.m, 0.04, cabY + 0.113, -0.18, 0.006, 0.09, wc(STEEL), 5, 0.004);
  f.cyl(f.b.m, -0.05, cabY + 0.113, -0.16, 0.026, 0.022, wc(P.steelDark), 8, 0.022);
  if (active) f.box(f.b.e, 0.04, cabY + 0.203, -0.18, 0.018, 0.018, 0.018, OPTIC_RED, { e: AVIATION_BEACON_EMIS });
  else f.box(f.b.s, 0.04, cabY + 0.203, -0.18, 0.018, 0.018, 0.018, wc(rgb('#7a4640')));
}

/* ------------------------------------------------------------------------------------------ */
/* Terminal (2×1)                                                                              */
/* ------------------------------------------------------------------------------------------ */

function buildAirTerminal(lot: Lot): void {
  const c = ctxOf(lot, true);
  const { f, hu, hv, active, wc } = c;
  const s = f.b.s;
  // Landside kerb (front, +v) and airside apron strip (back, -v)
  pad(f, -hu + 0.03, 0.26, hu - 0.03, hv - 0.03, wc(P.paving));
  pad(f, -hu + 0.03, -hv + 0.03, hu - 0.03, -0.34, wc(APRON));
  // Hall
  const h = 0.15;
  f.rbox(s, -hu + 0.1, -0.3, hu - 0.1, 0.22, 0.008, h, wc(CONCRETE_LIGHT));
  // Glass facades on both long sides, set 4 mm proud of the walls, in four panes with slim piers between them
  const glassCol = active ? mix(wc(GLASS), GLASS_LIT, 0.14) : wc(GLASS);
  const e = active ? CONCOURSE_EMIS : 0;
  const paneW = (2 * (hu - 0.16)) / 4;
  for (let i = 0; i < 4; i++) {
    const p0 = -hu + 0.16 + i * paneW + (i > 0 ? 0.006 : 0);
    const p1 = -hu + 0.16 + (i + 1) * paneW - (i < 3 ? 0.006 : 0);
    f.rbox(f.b.g, p0, 0.224, p1, 0.228, 0.03, 0.1, shade(glassCol, PANE_SHADES[i]), { e });
    f.rbox(f.b.g, p0, -0.306, p1, -0.302, 0.03, 0.1, shade(glassCol, PANE_SHADES[i + 4]), { e });
  }
  // Deep canopy roof overhanging the kerb
  f.rbox(s, -hu + 0.06, -0.33, hu - 0.06, 0.3, 0.008 + h, 0.022, wc(ROOF_GREY), { top: wc(rgb('#b2b8be')) });
  detail(f, () => {
    for (const cu of [-0.55, 0, 0.55]) {
      f.cyl(f.b.m, cu * Math.min(1, hu), 0.008, 0.27, 0.01, h, wc(STEEL), 6);
    }
    f.box(f.b.m, -0.35, 0.008 + h + 0.022, -0.05, 0.12, 0.03, 0.1, wc(P.hvac));
    f.box(f.b.m, 0.3, 0.008 + h + 0.022, -0.05, 0.12, 0.03, 0.1, wc(P.hvac));
  });
  // Sign over the entrance: a steady architectural glow when powered
  if (active) f.box(f.b.e, 0, 0.008 + h + 0.022, 0.29, 0.4, 0.035, 0.012, SIGN_GLOW, { e: 2.62 });
  else f.box(s, 0, 0.008 + h + 0.022, 0.29, 0.4, 0.035, 0.012, wc(HOUSING));
}

/* ------------------------------------------------------------------------------------------ */
/* Hangar (1×1)                                                                                */
/* ------------------------------------------------------------------------------------------ */

function buildHangar(lot: Lot): void {
  const c = ctxOf(lot, false);
  const { f, hu, hv, active, wc } = c;
  const s = f.b.s;
  pad(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, wc(APRON));
  const u0 = -0.38;
  const u1 = 0.38;
  const v0 = -0.36;
  const v1 = 0.3;
  const wallH = 0.09;
  f.rbox(s, u0, v0, u1, v1, 0.008, wallH, wc(HANGAR_WALL));
  f.barrelV(s, u0, u1, v0, v1, 0.008 + wallH, 0.13, wc(HANGAR_ROOF), 10, 0, wc(HANGAR_WALL));
  // Big sliding doors on the front (+v), 4 mm proud of the wall
  f.rbox(s, u0 + 0.04, v1 + 0.002, u1 - 0.04, v1 + 0.008, 0.008, wallH + 0.06, wc(HANGAR_DOOR));
  detail(f, () => {
    f.flat(s, -0.01, v1 + 0.012, 0.01, hv - 0.06, 0.010, wc(PAINT_YELLOW));
    const dv = v1 + 0.008;
    // four sliding door leaves with their seams, a window band and the overhead track
    for (const du of [-0.17, 0, 0.17]) f.face(s, du, dv, 0, 1, -0.004, 0.004, 0.012, wallH + 0.064, wc(HOUSING), 0, 0.003);
    for (const du of [-0.255, -0.085, 0.085, 0.255]) f.face(f.b.g, du, dv, 0, 1, -0.055, 0.055, wallH + 0.018, wallH + 0.042, wc(GLASS), 0, 0.003);
    f.rbox(f.b.m, u0 + 0.01, v1 + 0.008, u1 - 0.01, v1 + 0.022, wallH + 0.068, 0.012, wc(HOUSING));
    // side walls: high windows, a crew door and downpipes; roof ridge vents
    for (const sgn of [-1, 1]) {
      const wu = sgn * u1;
      for (const wv of [-0.24, -0.1, 0.04, 0.18]) f.face(f.b.g, wu, wv, sgn, 0, -0.035, 0.035, 0.052, 0.084, wc(GLASS), 0, 0.003);
      f.face(s, wu, -0.31, sgn, 0, -0.02, 0.02, 0.008, 0.07, wc(HANGAR_DOOR), 0, 0.003);
      f.box(f.b.m, wu + sgn * 0.008, 0.008, 0.27, 0.01, wallH, 0.01, wc(HOUSING));
    }
    for (const rv of [-0.2, 0.02]) f.box(f.b.m, 0, 0.008 + wallH + 0.122, rv, 0.075, 0.028, 0.09, wc(STEEL), { top: wc(HOUSING) });
    // windsock, fuel drums, tool trolley and apron hold line
    f.box(f.b.m, -0.425, 0.008, 0.36, 0.01, 0.2, 0.01, wc(PAINT_WHITE));
    f.box(s, -0.392, 0.178, 0.36, 0.055, 0.024, 0.024, wc(WINDSOCK));
    for (const bv of [-0.02, 0.028, 0.076]) f.cyl(f.b.m, 0.422, 0.008, bv, 0.02, 0.048, wc(bv > 0.05 ? OPTIC_RED : P.steelDark), 7);
    f.box(f.b.m, 0.3, 0.014, 0.4, 0.08, 0.036, 0.044, wc(PAINT_YELLOW));
    f.box(f.b.m, 0.245, 0.028, 0.4, 0.05, 0.007, 0.007, wc(HOUSING));
    for (const wu of [0.27, 0.33]) f.box(s, wu, 0.008, 0.4, 0.018, 0.016, 0.054, wc(HOUSING));
    for (let k = -3; k <= 3; k++) f.flat(s, k * 0.09 - 0.026, hv - 0.085, k * 0.09 + 0.026, hv - 0.066, 0.0105, wc(PAINT_YELLOW));
  });
  if (active) f.box(f.b.e, 0, 0.008 + wallH + 0.072, v1 + 0.012, 0.05, 0.018, 0.012, OPTIC_EDGE, { e: 2.6 });
}

/* ------------------------------------------------------------------------------------------ */
/* Jet bridge (1×1)                                                                            */
/* ------------------------------------------------------------------------------------------ */

function buildJetBridge(lot: Lot): void {
  const c = ctxOf(lot, false);
  const { f, hu, hv, active, wc } = c;
  const s = f.b.s;
  pad(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, wc(APRON));
  // Gate pod at the terminal end (+v)
  f.rbox(s, -0.16, 0.18, 0.16, 0.42, 0.008, 0.16, wc(CONCRETE_LIGHT), { top: wc(ROOF_GREY) });
  // Boarding tube along v towards the aircraft end, on two legs
  const ty = 0.085;
  const th = 0.06;
  f.rbox(s, -0.05, -0.3, 0.05, 0.176, ty, th, wc(TOWER_WHITE), { top: wc(ROOF_GREY) });
  const glassCol = active ? mix(wc(GLASS), GLASS_LIT, 0.14) : wc(GLASS);
  // Two window strips per side (four shades), so the tube is rarely dark from end to end
  const e = active ? CONCOURSE_EMIS : 0;
  [[-0.28, -0.066], [-0.054, 0.16]].forEach(([v0, v1], i) => {
    f.rbox(f.b.g, 0.052, v0, 0.056, v1, ty + 0.018, 0.026, shade(glassCol, PANE_SHADES[i]), { e });
    f.rbox(f.b.g, -0.056, v0, -0.052, v1, ty + 0.018, 0.026, shade(glassCol, PANE_SHADES[i + 4]), { e });
  });
  // Rotunda + wheel leg at the aircraft end, plain leg mid-span
  f.cyl(s, 0, 0.008, -0.33, 0.07, ty + th + 0.012 - 0.008, wc(HOUSING), 8, 0.07, wc(ROOF_GREY));
  f.cyl(f.b.m, 0, 0.008, -0.05, 0.016, ty - 0.008, wc(STEEL), 6);
  detail(f, () => {
    f.box(f.b.m, 0, 0.008, -0.16, 0.08, 0.02, 0.03, wc(HOUSING));
    // stand markings, a baggage train, ground power cart and safety cones
    f.flat(s, -0.34, -0.425, 0.34, -0.41, 0.0105, wc(PAINT_YELLOW));
    f.flat(s, -0.36, -0.4, -0.345, 0.3, 0.0105, wc(PAINT_YELLOW));
    for (let k = 0; k < 3; k++) {
      const bv = -0.12 + k * 0.085;
      f.box(f.b.m, 0.27, 0.016, bv, 0.055, 0.02, 0.065, wc(k === 2 ? PAINT_YELLOW : HOUSING));
      f.box(s, 0.27, 0.036, bv, 0.04, 0.022, 0.045, wc(k === 2 ? GLASS : k ? OPTIC_BLUE : WINDSOCK));
    }
    f.box(f.b.m, -0.25, 0.01, -0.06, 0.07, 0.04, 0.09, wc(PAINT_YELLOW), { top: wc(HOUSING) });
    for (const [cu, cv] of [[-0.18, -0.36], [0.18, -0.36], [-0.14, -0.14]]) f.cyl(s, cu, 0.008, cv, 0.012, 0.028, wc(WINDSOCK), 4, 0.002);
    // gate pod windows and door
    f.face(f.b.g, 0, 0.42, 0, 1, -0.11, 0.11, 0.1, 0.13, wc(GLASS), 0, 0.003);
    f.face(s, -0.08, 0.42, 0, 1, -0.022, 0.022, 0.008, 0.078, wc(HOUSING), 0, 0.003);
  });
  if (active) f.box(f.b.e, 0, ty + th, 0.1, 0.02, 0.012, 0.02, OPTIC_EDGE, { e: 2.6 });
}

export const AVIATION_BUILDERS: Record<AviationStructureType, (lot: Lot) => void> = {
  airfield: keepColours(buildAirfield), // runways, aprons and terminals keep their authored colours
  control_tower: keepColours(buildControlTower),
  air_terminal: keepColours(buildAirTerminal),
  hangar: keepColours(buildHangar),
  jet_bridge: keepColours(buildJetBridge),
};
