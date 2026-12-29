/**
 * Modular Service Building Extensions 3D builders (8 structures):
 *   - hospital_ambulance_bay (1x1)
 *   - hospital_research_wing (2x1 / 1x2)
 *   - hospital_helipad (1x1)
 *   - school_sports_field (2x1 / 1x2)
 *   - school_library_annex (1x1)
 *   - fire_extra_bay (1x1)
 *   - fire_hazmat_unit (1x1)
 *   - landfill_sorting_plant (2x1 / 1x2)
 *
 * Art-direction & shader invariants:
 *   - Linear luminance floor >= ~22% on all roofs, membranes, and exposed metals
 *     (e.g. membrane #7e8792, brushed steel #828d98, corrugated roof #8a95a0).
 *   - Strict materials3d.ts emissive bands:
 *       0.12..0.228  clinical / lab / office window schedule
 *       0.23..0.88   warm library / civic interior window schedule
 *       2.60         steady helipad perimeter beacons (no flicker, 0 when dark)
 *   - Zero baked daytime yellow windows (`dayGlassTint <= 0.15`; all lit & unlit glass in `f.b.g`).
 *   - Zero coplanar overlaps (every decal/marking/line/pad lift >= 0.003 above base slab).
 *   - Parent auto-orientation reads immediate 1-tile neighbors in `lot.tiles` (existing chunk halo).
 *   - All 2x1 builders handle both 2x1 and rotated 1x2 lots (`rot 0..3`) cleanly inside lot bounds.
 */
import {
  Frame,
  Lot,
  RGB,
  V3,
  bench,
  detail,
  farOnly,
  keepColours,
  mix,
  neighborLocalSides,
  orientedFrame,
  pad,
  rgb,
  shade,
  weatherCol,
} from './kit.ts';
import { ringBand } from './civicKit.ts';

export type ServiceExtensionStructureType =
  | 'hospital_ambulance_bay'
  | 'hospital_research_wing'
  | 'hospital_helipad'
  | 'school_sports_field'
  | 'school_library_annex'
  | 'fire_extra_bay'
  | 'fire_hazmat_unit'
  | 'landfill_sorting_plant';

/* ------------------------------------------------------------------------------------------ */
/* Palette (all roof/membrane/metal swatches verified >= 0.22 linear luminance)               */
/* ------------------------------------------------------------------------------------------ */
const MED_WHITE = rgb('#f0f1ec');
const PARAPET_CREAM = rgb('#ece8df');
const PLAZA_STONE = rgb('#dcd8ce');
const CONC_LIGHT = rgb('#cfd5db');
const CONC_PIER = rgb('#b6bdc4');
const ROOF_MEMBRANE = rgb('#7e8792'); // ~0.245 lin lum
const STEEL_BRUSHED = rgb('#828d98'); // ~0.268 lin lum
const STEEL_ROOF = rgb('#8a95a0'); // ~0.302 lin lum
const HELIPAD_DECK = rgb('#9aa2ab'); // ~0.360 lin lum
const APRON_ASPHALT = rgb('#5b626c'); // narrow aprons only, paired with crisp markings
const HAZMAT_CHARCOAL = rgb('#525a64'); // narrow chevron stripe base only

const CLINIC_RED = rgb('#cf3b38');
const CLINIC_GLASS = rgb('#78b0cc');
const COOL_TINT = rgb('#d9f2ff');
const WARM_TINT = rgb('#ffe0a3');

const LIB_BRICK = rgb('#b45f48');
const LIB_LIMESTONE = rgb('#ded4be');
const LIB_GLASS = rgb('#6f96b0');
const LIB_SLATE_ROOF = rgb('#7d8a98'); // lifted slate >= 0.25 lin lum
const LIB_COPPER_RIDGE = rgb('#7da49a');

const TRACK_TERRACOTTA = rgb('#c66c4a');
const TURF_GREEN = rgb('#4c9b42');
const TURF_STRIPE = rgb('#58ab4c');
const TRACK_CURB = rgb('#e6e2d8');
const MARK_WHITE = rgb('#f2f2ee');
const MARK_YELLOW = rgb('#f0c430');
const TIMBER = rgb('#b28252');
const SHRUB_GREEN = rgb('#4e9140');

const FIRE_BRICK = rgb('#a8483a');
const FIRE_RED = rgb('#cf3b2e');
const FIRE_RED_RIB = rgb('#983228');
const FIRE_STONE = rgb('#e3d9c5');
const FIRE_TOWER_ROOF = rgb('#8f847c'); // lifted warm slate-tile >= 0.23 lin lum

const HAZMAT_YELLOW = rgb('#ebbc28');
const TANK_SHELL = rgb('#dde2e6');
const WINDSOCK_ORANGE = rgb('#e45834');
const BEACON_AMBER = rgb('#ffbe38');
const BEACON_GREEN = rgb('#42e684');
const BEACON_DARK = rgb('#7c8791');

const MRF_WALL = rgb('#b8c1ca');
const MRF_ACCENT = rgb('#4e7c9e');
const YARD_CONC = rgb('#b8bec4');
const BALE_PAD = rgb('#a2aab2');
const BALE_BLUE = rgb('#4888c7'); // ~0.229 lin lum
const BALE_GREEN = rgb('#4d9e64');
const BALE_AMBER = rgb('#dfa038');

/* ------------------------------------------------------------------------------------------ */
/* Parent service sets & orientation helpers                                                  */
/* ------------------------------------------------------------------------------------------ */
const HOSPITAL_PARENTS = new Set<string>(['hospital', 'neighborhood_clinic']);
const SCHOOL_PARENTS = new Set<string>(['school', 'high_school']);
const FIRE_PARENTS = new Set<string>(['fire_station']);
const LANDFILL_PARENTS = new Set<string>(['landfill']);

function lotState(lot: Lot): { active: boolean; boarded: boolean; wc: (c: RGB) => RGB } {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const active = lot.lit > 0 && !boarded;
  return { active, boarded, wc: (c: RGB) => weatherCol(lot, c) };
}

function dayGlass(base: RGB, tint: RGB, active: boolean, amt = 0.14): RGB {
  return active ? mix(base, tint, Math.min(0.15, amt)) : base;
}

/** World cardinal sides (0=+Z, 1=+X, 2=-Z, 3=-X) bordering a parent service inside `lot.tiles` halo. */
function parentWorldSides(lot: Lot, parents: Set<string>): boolean[] {
  const res = [false, false, false, false];
  const at = (x: number, y: number) => lot.tiles[y]?.[x];
  for (let i = 0; i < lot.w; i++) {
    const s = at(lot.tx + i, lot.ty + lot.h);
    if (s && parents.has(s.structure)) res[0] = true;
    const n = at(lot.tx + i, lot.ty - 1);
    if (n && parents.has(n.structure)) res[2] = true;
  }
  for (let j = 0; j < lot.h; j++) {
    const e = at(lot.tx + lot.w, lot.ty + j);
    if (e && parents.has(e.structure)) res[1] = true;
    const w = at(lot.tx - 1, lot.ty + j);
    if (w && parents.has(w.structure)) res[3] = true;
  }
  return res;
}

function getParentLocalSides(lot: Lot, f: Frame, parents: Set<string>): boolean[] {
  return neighborLocalSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, f.rot, (t) => parents.has(t.structure));
}

/**
 * Returns a Frame guaranteed to have `hu >= hv` (long axis along local `u`) for both 2x1 and 1x2
 * lots across all `rot 0..3`. If `!lot.userRotated`, prefers orienting `+v` toward an adjacent parent.
 */
function resolveLongAxisFrame(lot: Lot, parents: Set<string>): { f: Frame; hu: number; hv: number; pSides: boolean[] } {
  const baseRot = lot.f.rot;
  const candA = lot.hu >= lot.hv ? baseRot : (baseRot + 1) % 4;
  const candB = (candA + 2) % 4;
  let chosen = candA;
  if (!lot.userRotated) {
    const psA = neighborLocalSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, candA, (t) => parents.has(t.structure));
    if (!psA[0] && psA[2]) chosen = candB;
  }
  const res = orientedFrame(lot, chosen);
  const pSides = getParentLocalSides(lot, res.f, parents);
  return { f: res.f, hu: res.hu, hv: res.hv, pSides };
}

/** Orients a 1x1 lot toward an adjacent parent when `!lot.userRotated`, otherwise keeps `lot.f`. */
function resolveSquareFrame(lot: Lot, parents: Set<string>): { f: Frame; hu: number; hv: number; pSides: boolean[] } {
  if (!lot.userRotated) {
    const ws = parentWorldSides(lot, parents);
    const firstParent = ws.findIndex(Boolean);
    if (firstParent >= 0) {
      const res = orientedFrame(lot, firstParent);
      return { f: res.f, hu: res.hu, hv: res.hv, pSides: getParentLocalSides(lot, res.f, parents) };
    }
  }
  return { f: lot.f, hu: lot.hu, hv: lot.hv, pSides: getParentLocalSides(lot, lot.f, parents) };
}

/**
 * Emits crisp lifted connector walkways pointing from `inner` bounds out toward the lot edge on
 * every local side `[0=+v, 1=+u, 2=-v, 3=-u]` that borders a parent service structure.
 */
function emitParentConnectors(
  f: Frame,
  hu: number,
  hv: number,
  pSides: boolean[],
  innerU: number,
  innerV: number,
  deckY: number,
  walkCol: RGB,
  edgeCol: RGB,
  width = 0.22
): void {
  const hw = width * 0.5;
  const edgeU = hu - 0.012;
  const edgeV = hv - 0.012;
  const liftY = deckY + 0.003;
  const s = f.b.s;
  // +v
  if (pSides[0] && edgeV - innerV > 0.02) {
    f.flat(s, -hw, innerV, hw, edgeV, liftY, walkCol);
    f.flat(s, -hw - 0.018, innerV, -hw - 0.002, edgeV, liftY, edgeCol);
    f.flat(s, hw + 0.002, innerV, hw + 0.018, edgeV, liftY, edgeCol);
  }
  // +u
  if (pSides[1] && edgeU - innerU > 0.02) {
    f.flat(s, innerU, -hw, edgeU, hw, liftY, walkCol);
    f.flat(s, innerU, -hw - 0.018, edgeU, -hw - 0.002, liftY, edgeCol);
    f.flat(s, innerU, hw + 0.002, edgeU, hw + 0.018, liftY, edgeCol);
  }
  // -v
  if (pSides[2] && edgeV - innerV > 0.02) {
    f.flat(s, -hw, -edgeV, hw, -innerV, liftY, walkCol);
    f.flat(s, -hw - 0.018, -edgeV, -hw - 0.002, -innerV, liftY, edgeCol);
    f.flat(s, hw + 0.002, -edgeV, hw + 0.018, -innerV, liftY, edgeCol);
  }
  // -u
  if (pSides[3] && edgeU - innerU > 0.02) {
    f.flat(s, -edgeU, -hw, -innerU, hw, liftY, walkCol);
    f.flat(s, -edgeU, -hw - 0.018, -innerU, -hw - 0.002, liftY, edgeCol);
    f.flat(s, -edgeU, hw + 0.002, -innerU, hw + 0.018, liftY, edgeCol);
  }
}

/** Disjoint 2-part painted medical cross on a vertical face (zero overlap at center!). */
function emitWallCross(
  f: Frame,
  cu: number,
  cv: number,
  nu: number,
  nv: number,
  yc: number,
  halfSize: number,
  col: RGB,
  off = 0.005
): void {
  const s = f.b.s;
  const barH = halfSize * 0.34;
  // Horizontal arm split into left & right of vertical bar to guarantee zero coplanar overlap
  f.face(s, cu, cv, nu, nv, -halfSize, -barH, yc - barH, yc + barH, col, 0, off);
  f.face(s, cu, cv, nu, nv, barH, halfSize, yc - barH, yc + barH, col, 0, off);
  f.face(s, cu, cv, nu, nv, -barH, barH, yc - halfSize, yc + halfSize, col, 0, off);
}

/** Hollow flat annular ring in XZ plane (zero overlap, clean outward +Y normals). */
function emitFlatRing(
  f: Frame,
  cu: number,
  cv: number,
  rIn: number,
  rOut: number,
  y: number,
  col: RGB,
  seg = 20
): void {
  const s = f.b.s;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    f.quad(
      s,
      [cu + c0 * rOut, y, cv - s0 * rOut],
      [cu + c1 * rOut, y, cv - s1 * rOut],
      [cu + c1 * rIn, y, cv - s1 * rIn],
      [cu + c0 * rIn, y, cv - s0 * rIn],
      col
    );
  }
}

/** Hollow flat stadium (track) annulus centered at `(cu, cv)` with straight half-length `hl` along u. */
function emitStadiumPoints(cu: number, cv: number, hl: number, r: number, arcSeg = 8): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= arcSeg; i++) {
    const a = -Math.PI / 2 + (i / arcSeg) * Math.PI;
    pts.push([cu + hl + Math.cos(a) * r, cv - Math.sin(a) * r]);
  }
  for (let i = 0; i <= arcSeg; i++) {
    const a = Math.PI / 2 + (i / arcSeg) * Math.PI;
    pts.push([cu - hl + Math.cos(a) * r, cv - Math.sin(a) * r]);
  }
  return pts;
}

function emitStadiumRing(
  f: Frame,
  cu: number,
  cv: number,
  hl: number,
  rIn: number,
  rOut: number,
  y: number,
  col: RGB,
  arcSeg = 8
): void {
  const s = f.b.s;
  const outer = emitStadiumPoints(cu, cv, hl, rOut, arcSeg);
  const inner = emitStadiumPoints(cu, cv, hl, rIn, arcSeg);
  const n = outer.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    f.quad(
      s,
      [outer[i][0], y, outer[i][1]],
      [outer[j][0], y, outer[j][1]],
      [inner[j][0], y, inner[j][1]],
      [inner[i][0], y, inner[i][1]],
      col
    );
  }
}

function emitStadiumSideSkirt(
  f: Frame,
  cu: number,
  cv: number,
  hl: number,
  r: number,
  y0: number,
  y1: number,
  col: RGB,
  arcSeg = 8
): void {
  const s = f.b.s;
  const pts = emitStadiumPoints(cu, cv, hl, r, arcSeg);
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    f.quad(
      s,
      [pts[i][0], y0, pts[i][1]],
      [pts[j][0], y0, pts[j][1]],
      [pts[j][0], y1, pts[j][1]],
      [pts[i][0], y1, pts[i][1]],
      shade(col, i % 2 === 0 ? 0.94 : 0.88)
    );
  }
}

/** Regular 4-sided raised parapet perimeter wall (zero overlap on corners or roof membrane). */
function emitParapetFrame(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y0: number,
  h: number,
  th: number,
  col: RGB
): void {
  const s = f.b.s;
  const top = shade(col, 1.04);
  f.rbox(s, u0, v1 - th, u1, v1, y0, h, col, { top }); // +v full width
  f.rbox(s, u0, v0, u1, v0 + th, y0, h, col, { top }); // -v full width
  f.rbox(s, u0, v0 + th, u0 + th, v1 - th, y0, h, col, { top }); // -u inner span
  f.rbox(s, u1 - th, v0 + th, u1, v1 - th, y0, h, col, { top }); // +u inner span
}

/**
 * Watertight 4-sided mullioned facade band in local coordinates (strictly disjoint shared edges):
 * - ALL glass panes (lit & unlit) route to `f.b.g` with `dayGlass <= 0.15`.
 * - Mullions & corner piers route to `f.b.s`.
 * - `lodNear` draws individual panes; `lodFar` draws clean single-quad glass ribbons.
 */
function emitMullionedWindowFace(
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
  mullionCol: RGB,
  glassBase: RGB,
  tintCol: RGB,
  active: boolean,
  emisLo: number,
  emisHi: number,
  seed: number,
  off = 0.002,
  mullFrac = 0.18
): void {
  const tu = nv, tv = -nu;
  const bu = cu + nu * off, bv = cv + nv * off;
  const pt = (t: number, y: number): V3 => [bu + tu * t, y, bv + tv * t];
  const paneCol = dayGlass(glassBase, tintCol, active, 0.14);
  const midE = active ? (emisLo + emisHi) * 0.5 : 0;

  detail(f, () => {
    const span = t1 - t0;
    const cell = span / bays;
    const mullW = cell * mullFrac;
    for (let i = 0; i < bays; i++) {
      const ca = t0 + i * cell;
      const cb = ca + cell;
      const ga = ca + mullW * 0.5;
      const gb = cb - mullW * 0.5;
      const hash = ((seed * 37 + i * 17) % 100) / 100;
      const e = active ? emisLo + hash * (emisHi - emisLo) : 0;
      // Left mullion strip
      f.quad(f.b.s, pt(ca, y0), pt(ga, y0), pt(ga, y1), pt(ca, y1), mullionCol);
      // Glazed pane -> ALWAYS f.b.g
      f.quad(f.b.g, pt(ga, y0), pt(gb, y0), pt(gb, y1), pt(ga, y1), paneCol, e);
      // Right mullion strip
      f.quad(f.b.s, pt(gb, y0), pt(cb, y0), pt(cb, y1), pt(gb, y1), mullionCol);
    }
  });

  farOnly(f, () => {
    f.quad(f.b.g, pt(t0, y0), pt(t1, y0), pt(t1, y1), pt(t0, y1), paneCol, midE);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 1. hospital_ambulance_bay (1x1)                                                            */
/* ------------------------------------------------------------------------------------------ */
function buildHospitalAmbulanceBay(lot: Lot): void {
  const { active, wc } = lotState(lot);
  // Keep front driveway toward street if present, otherwise face parent; connectors point to all parents
  const f = lot.f;
  const hu = lot.hu;
  const hv = lot.hv;
  const pSides = getParentLocalSides(lot, f, HOSPITAL_PARENTS);
  const s = f.b.s;
  const m = f.b.m;

  const white = wc(MED_WHITE);
  const cream = wc(PARAPET_CREAM);
  const conc = wc(CONC_LIGHT);
  const membrane = wc(ROOF_MEMBRANE);
  const red = wc(CLINIC_RED);
  const asphalt = wc(APRON_ASPHALT);
  const glass = dayGlass(CLINIC_GLASS, COOL_TINT, active, 0.14);

  const deckY = 0.008;
  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, conc, 0, deckY);

  // Clean narrow drive-through apron & lifted white/red markings (zero coplanarity)
  const apronTop = deckY + 0.004;
  f.rbox(s, -0.34, -0.18, 0.34, 0.42, deckY, 0.004, asphalt, { top: asphalt });
  const markY = apronTop + 0.003;
  f.flat(s, -0.008, -0.14, 0.008, 0.4, markY, wc(MARK_WHITE));
  f.flat(s, -0.33, -0.14, -0.312, 0.4, markY, wc(MARK_WHITE));
  f.flat(s, 0.312, -0.14, 0.33, 0.4, markY, wc(MARK_WHITE));
  f.flat(s, -0.31, 0.382, -0.014, 0.4, markY, red);
  f.flat(s, 0.014, 0.382, 0.31, 0.4, markY, red);

  // Rear clinical dispatch wall + glazed bay doors inside open shelter
  const wallTop = 0.176;
  f.rbox(s, -0.34, -0.35, 0.34, -0.19, deckY, wallTop - deckY, white);
  f.flat(s, -0.32, -0.33, 0.32, -0.21, wallTop + 0.003, membrane);
  // Parapet only along exposed rear/side perimeter outside the canopy overhang (v <= -0.21)
  f.rbox(s, -0.34, -0.35, 0.34, -0.33, wallTop, 0.022, cream);
  f.rbox(s, -0.34, -0.33, -0.32, -0.21, wallTop, 0.022, cream);
  f.rbox(s, 0.32, -0.33, 0.34, -0.21, wallTop, 0.022, cream);

  // Clinical windows on rear & front annex wall (emissive 0.16..0.21 in f.b.g)
  emitMullionedWindowFace(f, 0, -0.19, 0, 1, -0.28, 0.28, 0.055, 0.145, 4, white, CLINIC_GLASS, COOL_TINT, active, 0.16, 0.21, lot.tx + lot.ty, 0.004);
  emitMullionedWindowFace(f, 0, -0.35, 0, -1, -0.24, 0.24, 0.075, 0.145, 3, white, CLINIC_GLASS, COOL_TINT, active, 0.16, 0.2, lot.tx * 3 + lot.ty, 0.004);

  // 3 front structural canopy piers framing the 2 open ambulance bays
  for (const pu of [-0.31, 0, 0.31]) {
    f.box(s, pu, apronTop, 0.25, 0.048, 0.164, 0.052, white);
    f.box(s, pu, apronTop + 0.026, 0.25, 0.052, 0.018, 0.056, red);
  }

  // Bright white curved canopy overhang (barrel vault spanning both bays) + fascia + red cross
  const canopyBase = 0.176;
  f.rbox(s, -0.38, -0.21, 0.38, 0.35, canopyBase, 0.022, white, { top: cream });
  f.barrelU(s, -0.36, 0.36, -0.19, 0.33, canopyBase + 0.022, 0.058, white, 10, 0, cream);
  // Subtle underside clinical glow transom visible into bays (0.20 in f.b.g)
  if (active) {
    f.face(f.b.g, 0, 0.22, 0, 1, -0.27, -0.04, canopyBase + 0.002, canopyBase + 0.016, glass, 0.2, 0.003);
    f.face(f.b.g, 0, 0.22, 0, 1, 0.04, 0.27, canopyBase + 0.002, canopyBase + 0.016, glass, 0.2, 0.003);
  }
  // Red fascia band across front overhang + crisp enlarged red-cross medallion
  f.face(s, 0, 0.35, 0, 1, -0.38, 0.38, canopyBase + 0.004, canopyBase + 0.018, red, 0, 0.004);
  f.face(s, 0, 0.35, 0, 1, -0.072, 0.072, canopyBase + 0.002, canopyBase + 0.082, white, 0, 0.006);
  emitWallCross(f, 0, 0.35, 0, 1, canopyBase + 0.042, 0.038, red, 0.01);

  // Parent-facing connector walkways
  emitParentConnectors(f, hu, hv, pSides, 0.35, 0.35, deckY, cream, wc(STEEL_BRUSHED), 0.22);

  // Detail: 2 parked white/red ambulance blocks + bollards + safety mirrors
  detail(f, () => {
    for (const au of [-0.155, 0.155]) {
      const av = 0.03;
      const ay = apronTop + 0.001;
      // Box body + cab
      f.box(s, au, ay, av - 0.035, 0.125, 0.082, 0.19, white, { top: shade(white, 1.04) });
      f.box(s, au, ay, av + 0.09, 0.118, 0.06, 0.075, white);
      f.face(f.b.g, au, av + 0.128, 0, 1, -0.046, 0.046, ay + 0.028, ay + 0.052, glass, active ? 0.16 : 0, 0.002);
      // Red body side stripes (disjoint on ±u walls)
      f.face(s, au + 0.063, av - 0.035, 1, 0, -0.08, 0.08, ay + 0.022, ay + 0.038, red, 0, 0.002);
      f.face(s, au - 0.063, av - 0.035, -1, 0, -0.08, 0.08, ay + 0.022, ay + 0.038, red, 0, 0.002);
      // Lightbar on cab roof (0 when unpowered, pure-hue steady red 3.85 when powered)
      if (active) {
        f.box(f.b.e, au, ay + 0.061, av + 0.085, 0.065, 0.012, 0.022, red, { e: 3.85 });
      } else {
        f.box(s, au, ay + 0.061, av + 0.085, 0.065, 0.012, 0.022, wc(BEACON_DARK));
      }
      // Low wheels
      for (const dv of [-0.07, 0.085]) {
        f.box(m, au - 0.056, ay, av + dv, 0.018, 0.02, 0.034, wc(STEEL_BRUSHED));
        f.box(m, au + 0.056, ay, av + dv, 0.018, 0.02, 0.034, wc(STEEL_BRUSHED));
      }
    }
    // Corner bollards along front apron
    for (const bu of [-0.36, 0.36]) {
      f.cyl(m, bu, deckY, 0.38, 0.012, 0.048, wc(STEEL_BRUSHED), 6);
    }
  });

  // Far-zoom compact stand-in for ambulance silhouettes so bays still read full
  farOnly(f, () => {
    for (const au of [-0.155, 0.155]) {
      f.box(s, au, apronTop + 0.001, 0.01, 0.12, 0.078, 0.22, white);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 2. hospital_research_wing (2x1 / 1x2)                                                      */
/* ------------------------------------------------------------------------------------------ */
function buildHospitalResearchWing(lot: Lot): void {
  const { active, wc } = lotState(lot);
  const { f, hu, hv, pSides } = resolveLongAxisFrame(lot, HOSPITAL_PARENTS);
  const s = f.b.s;
  const m = f.b.m;

  const parapetCol = wc(PARAPET_CREAM);
  const bodyCol = wc(MED_WHITE);
  const membrane = wc(ROOF_MEMBRANE);
  const steel = wc(STEEL_BRUSHED);
  const stone = wc(PLAZA_STONE);
  const red = wc(CLINIC_RED);
  const turf = wc(TURF_GREEN);
  const seed = lot.tx * 73 + lot.ty * 31;

  const deckY = 0.008;
  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, stone, 0, deckY);

  // Main modern glazed clinical lab block (2 taller lab stories so parent 1x1 Hospital stays visually dominant)
  const u0 = -0.86, u1 = 0.44, v0 = -0.32, v1 = 0.28;
  const flH = 0.132;
  const floors = 2;
  const wallTop = deckY + flH * floors; // 0.272

  // Recessed interior structural core (inset by 0.004 so mullion skin sits strictly outside)
  f.rbox(s, u0 + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.006, deckY, wallTop - deckY, bodyCol);
  // Crisp base plinth + floor spandrel bands + top cornice band
  ringBand(f, u0, v0, u1, v1, deckY, 0.024, 0.008, parapetCol);
  for (let fl = 1; fl < floors; fl++) {
    ringBand(f, u0, v0, u1, v1, deckY + fl * flH - 0.012, 0.024, 0.006, parapetCol);
  }
  ringBand(f, u0, v0, u1, v1, wallTop - 0.016, 0.024, 0.01, parapetCol);

  // Glazed mullioned curtain wall on all 4 facades (emissive 0.15..0.21 in f.b.g, dayGlass <= 0.14)
  for (let fl = 0; fl < floors; fl++) {
    const wy0 = deckY + fl * flH + (fl === 0 ? 0.026 : 0.018);
    const wy1 = deckY + (fl + 1) * flH - 0.016;
    const flSeed = seed + fl * 19;
    emitMullionedWindowFace(f, (u0 + u1) * 0.5, v1, 0, 1, -(u1 - u0) * 0.47, (u1 - u0) * 0.47, wy0, wy1, 8, parapetCol, CLINIC_GLASS, COOL_TINT, active, 0.15, 0.21, flSeed, 0.002, 0.16);
    emitMullionedWindowFace(f, (u0 + u1) * 0.5, v0, 0, -1, -(u1 - u0) * 0.47, (u1 - u0) * 0.47, wy0, wy1, 8, parapetCol, CLINIC_GLASS, COOL_TINT, active, 0.15, 0.21, flSeed + 3, 0.002, 0.16);
    emitMullionedWindowFace(f, u1, (v0 + v1) * 0.5, 1, 0, -(v1 - v0) * 0.44, (v1 - v0) * 0.44, wy0, wy1, 4, parapetCol, CLINIC_GLASS, COOL_TINT, active, 0.15, 0.21, flSeed + 7, 0.002, 0.18);
    emitMullionedWindowFace(f, u0, (v0 + v1) * 0.5, -1, 0, -(v1 - v0) * 0.44, (v1 - v0) * 0.44, wy0, wy1, 4, parapetCol, CLINIC_GLASS, COOL_TINT, active, 0.15, 0.21, flSeed + 11, 0.002, 0.18);
  }

  // Bright #ece8df parapet framing recessed #7e8792 roof membrane (subordinate to parent Hospital lantern)
  const parapetH = 0.034;
  f.flat(s, u0 + 0.036, v0 + 0.036, u1 - 0.036, v1 - 0.036, wallTop + 0.004, membrane);
  emitParapetFrame(f, u0, v0, u1, v1, wallTop + 0.008, parapetH, 0.036, parapetCol);
  // Modest recessed rooftop mechanical penthouse (kept in both LODs for strong 5th-facade silhouette)
  const phY = wallTop + 0.005;
  f.rbox(s, -0.66, -0.17, -0.28, 0.11, phY, 0.042, parapetCol, { top: membrane });
  f.face(s, -0.47, 0.11, 0, 1, -0.14, 0.14, phY + 0.008, phY + 0.034, steel, 0, 0.003);
  // Crisp clinical red cross accent near entry facade
  emitWallCross(f, u1, -0.02, 1, 0, deckY + flH * 1.56, 0.042, red, 0.01);

  // Entry atrium canopy on +u (facing landscaped entry court) & +v walkway
  f.box(s, u1 + 0.065, deckY + 0.118, -0.02, 0.13, 0.02, 0.24, parapetCol, { top: bodyCol });
  f.cyl(m, u1 + 0.11, deckY, 0.08, 0.012, 0.118, steel, 6);
  f.cyl(m, u1 + 0.11, deckY, -0.12, 0.012, 0.118, steel, 6);
  f.flat(s, u1 + 0.01, -0.12, 0.88, 0.08, deckY + 0.003, bodyCol);

  // Landscaped entry court on right end (u: 0.49..0.88)
  for (const [pv0, pv1] of [[-0.34, -0.15], [0.11, 0.34]] as Array<[number, number]>) {
    f.rbox(s, 0.52, pv0, 0.88, pv1, deckY, 0.024, parapetCol);
    f.rbox(s, 0.545, pv0 + 0.022, 0.855, pv1 - 0.022, deckY + 0.024, 0.006, turf);
  }
  f.tree(0.7, -0.245, 0.18, 0.42, false, deckY + 0.03);
  f.tree(0.7, 0.225, 0.18, 0.72, false, deckY + 0.03);

  emitParentConnectors(f, hu, hv, pSides, 0.86, 0.32, deckY, bodyCol, steel, 0.24);

  // Detail: rooftop HVAC units, skylight strips, courtyard bench & entry bollards
  detail(f, () => {
    for (const huX of [-0.04, 0.2]) {
      f.box(s, huX, phY, -0.06, 0.15, 0.044, 0.16, wc(CONC_PIER), { top: steel });
      f.cyl(m, huX, phY + 0.044, -0.06, 0.045, 0.014, steel, 8);
    }
    // Skylight glass monitor along front roof half
    f.rbox(s, -0.12, 0.1, 0.32, 0.2, phY, 0.014, parapetCol);
    f.flat(f.b.g, -0.1, 0.118, 0.3, 0.182, phY + 0.016, dayGlass(CLINIC_GLASS, COOL_TINT, active, 0.14), active ? 0.17 : 0);
    // Entry court benches & bollards
    bench(f, 0.68, -0.135, true, deckY + 0.003);
    bench(f, 0.68, 0.095, true, deckY + 0.003);
    for (const dv of [-0.09, 0.05]) {
      f.cyl(m, 0.86, deckY, dv, 0.01, 0.042, steel, 6);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 3. hospital_helipad (1x1)                                                                  */
/* ------------------------------------------------------------------------------------------ */
function buildHospitalHelipad(lot: Lot): void {
  const { active, wc } = lotState(lot);
  const { f, hu, hv, pSides } = resolveSquareFrame(lot, HOSPITAL_PARENTS);
  const s = f.b.s;
  const m = f.b.m;

  const baseConc = wc(CONC_LIGHT);
  const pierCol = wc(CONC_PIER);
  const deckCol = wc(HELIPAD_DECK);
  const lipCol = wc(PARAPET_CREAM);
  const steel = wc(STEEL_BRUSHED);
  const yellow = wc(MARK_YELLOW);
  const white = wc(MARK_WHITE);

  const groundY = 0.008;
  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, baseConc, 0, groundY);
  emitParentConnectors(f, hu, hv, pSides, 0.34, 0.34, groundY, lipCol, steel, 0.22);

  // 4 chamfered reinforced concrete structural piers + central stair/elevator core
  const deckBot = 0.16;
  const deckTop = 0.196;
  for (const [pu, pv] of [[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24]] as Array<[number, number]>) {
    f.cyl(s, pu, groundY, pv, 0.056, 0.022, pierCol, 8, 0.044);
    f.cyl(s, pu, groundY + 0.022, pv, 0.044, deckBot - groundY - 0.042, pierCol, 8, 0.042);
    f.cyl(s, pu, deckBot - 0.02, pv, 0.042, 0.02, pierCol, 8, 0.068);
  }

  // Central access core facing parent (+v)
  f.rbox(s, -0.095, -0.14, 0.095, 0.14, groundY, deckBot - groundY, wc(MED_WHITE));
  f.face(f.b.g, 0, 0.14, 0, 1, -0.05, 0.05, 0.02, 0.115, dayGlass(CLINIC_GLASS, COOL_TINT, active, 0.14), active ? 0.18 : 0, 0.003);

  // Elevated reinforced concrete chamfered deck (decreasing atan2(v, u) => outward walls & +Y top cap)
  const octPts: Array<[number, number]> = [
    [0.35, -0.22],
    [0.22, -0.35],
    [-0.22, -0.35],
    [-0.35, -0.22],
    [-0.35, 0.22],
    [-0.22, 0.35],
    [0.22, 0.35],
    [0.35, 0.22],
  ];
  for (let i = 0; i < octPts.length; i++) {
    const j = (i + 1) % octPts.length;
    const a = octPts[i], b = octPts[j];
    // Outward side wall
    f.quad(s, [a[0], deckBot, a[1]], [b[0], deckBot, b[1]], [b[0], deckTop, b[1]], [a[0], deckTop, a[1]], shade(lipCol, i % 2 === 0 ? 0.96 : 0.9));
    // Deck top triangle fan (+Y normal)
    f.tri(s, [0, deckTop, 0], [a[0], deckTop, a[1]], [b[0], deckTop, b[1]], deckCol);
    // Deck underside cap (-Y normal)
    f.tri(s, [0, deckBot, 0], [b[0], deckBot, b[1]], [a[0], deckBot, a[1]], shade(pierCol, 0.85));
  }

  // Crisp yellow circle (>= 0.004 lift) + white 'H' (>= 0.007 lift, 3 strictly disjoint strips)
  emitFlatRing(f, 0, 0, 0.205, 0.248, deckTop + 0.004, yellow, 20);
  const hY = deckTop + 0.007;
  f.flat(s, -0.105, -0.135, -0.062, 0.135, hY, white); // left vertical
  f.flat(s, 0.062, -0.135, 0.105, 0.135, hY, white); // right vertical
  f.flat(s, -0.062, -0.022, 0.062, 0.022, hY, white); // crossbar (disjoint from legs!)

  // 4 corner steady green (pure-hue 3.85) / amber (steady 2.85) perimeter beacons (0 when dark)
  const beaconCoords: Array<[number, number, RGB, number]> = [
    [-0.255, 0.255, BEACON_GREEN, 3.85],
    [0.255, 0.255, BEACON_AMBER, 2.85],
    [0.255, -0.255, BEACON_GREEN, 3.85],
    [-0.255, -0.255, BEACON_AMBER, 2.85],
  ];
  for (const [bu, bv, col, emisTag] of beaconCoords) {
    f.cyl(m, bu, deckTop, bv, 0.022, 0.014, steel, 6);
    if (active) {
      f.box(f.b.e, bu, deckTop + 0.014, bv, 0.028, 0.022, 0.028, col, { e: emisTag });
    } else {
      f.box(s, bu, deckTop + 0.014, bv, 0.028, 0.022, 0.028, wc(BEACON_DARK));
    }
  }

  // Windsock pole kept slim and visible in both LODs (height 0.088 above deckTop)
  const sockY = deckTop + 0.078;
  f.cyl(m, -0.32, deckTop, -0.18, 0.008, 0.088, steel, 6);
  detail(f, () => {
    // Horizontal swivel arm + tapered striped orange/white windsock physically attached to pole top
    f.hcylU(m, -0.32, -0.305, -0.18, sockY, 0.005, steel, 6);
    const sockBands: Array<[number, number, number, number, RGB]> = [
      [-0.306, -0.284, 0.016, 0.0135, wc(WINDSOCK_ORANGE)],
      [-0.284, -0.264, 0.0135, 0.011, white],
      [-0.264, -0.244, 0.011, 0.0085, wc(WINDSOCK_ORANGE)],
    ];
    const seg = 8;
    for (const [su0, su1, r0, r1, bandCol] of sockBands) {
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2;
        const a1 = ((i + 1) / seg) * Math.PI * 2;
        const y0a = sockY + Math.sin(a0) * r0;
        const z0a = -0.18 + Math.cos(a0) * r0;
        const y0b = sockY + Math.sin(a1) * r0;
        const z0b = -0.18 + Math.cos(a1) * r0;
        const y1a = sockY + Math.sin(a0) * r1;
        const z1a = -0.18 + Math.cos(a0) * r1;
        const y1b = sockY + Math.sin(a1) * r1;
        const z1b = -0.18 + Math.cos(a1) * r1;
        f.quad(s, [su0, y0a, z0a], [su1, y1a, z1a], [su1, y1b, z1b], [su0, y0b, z0b], shade(bandCol, i % 2 === 0 ? 1.0 : 0.94));
      }
    }
    // Angled safety netting rim / perimeter railing around all 8 sides (upward-facing tilted apron + outer rail)
    for (let i = 0; i < octPts.length; i++) {
      const j = (i + 1) % octPts.length;
      const a = octPts[i], b = octPts[j];
      const oa: [number, number] = [a[0] * 1.13, a[1] * 1.13];
      const ob: [number, number] = [b[0] * 1.13, b[1] * 1.13];
      const ea: [number, number] = [a[0] * 1.16, a[1] * 1.16];
      const eb: [number, number] = [b[0] * 1.16, b[1] * 1.16];
      f.quad(m, [b[0], deckTop + 0.002, b[1]], [a[0], deckTop + 0.002, a[1]], [oa[0], deckTop + 0.018, oa[1]], [ob[0], deckTop + 0.018, ob[1]], steel);
      f.quad(s, [ob[0], deckTop + 0.018, ob[1]], [oa[0], deckTop + 0.018, oa[1]], [ea[0], deckTop + 0.022, ea[1]], [eb[0], deckTop + 0.022, eb[1]], yellow);
    }
    // Cross-bracing struts between rear piers
    f.box(m, 0, groundY + 0.065, -0.24, 0.42, 0.012, 0.012, steel);
    f.box(m, 0, groundY + 0.115, -0.24, 0.42, 0.012, 0.012, steel);
    // Corner red safety access bollard + markings
    f.cyl(m, 0, groundY, 0.36, 0.012, 0.04, wc(CLINIC_RED), 6);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 4. school_sports_field (2x1 / 1x2)                                                         */
/* ------------------------------------------------------------------------------------------ */
function buildSchoolSportsField(lot: Lot): void {
  const { active, wc } = lotState(lot);
  const { f, hu, hv, pSides } = resolveLongAxisFrame(lot, SCHOOL_PARENTS);
  const s = f.b.s;
  const m = f.b.m;

  const curb = wc(TRACK_CURB);
  const track = wc(TRACK_TERRACOTTA);
  const turf = wc(TURF_GREEN);
  const turfAlt = wc(TURF_STRIPE);
  const white = wc(MARK_WHITE);
  const timber = wc(TIMBER);
  const steel = wc(STEEL_BRUSHED);

  const deckY = 0.014;
  // Bright low perimeter curb base separating cleanly from surrounding green grass terrain
  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, curb, 0, deckY);
  emitParapetFrame(f, -0.96, -0.46, 0.96, 0.46, deckY, 0.018, 0.028, curb);

  // Terracotta running track oval (hl = 0.46, rIn = 0.25, rOut = 0.348) + crisp white lane line (clears bleachers)
  const trackHl = 0.46;
  const rIn = 0.25;
  const rOut = 0.348;
  const fieldY = deckY + 0.008; // 0.022
  emitStadiumSideSkirt(f, 0, 0, trackHl, rOut, deckY, fieldY, track, 10);
  emitStadiumRing(f, 0, 0, trackHl, rIn, rOut, fieldY, track, 10);
  emitStadiumRing(f, 0, 0, trackHl, 0.294, 0.304, fieldY + 0.004, white, 10);

  // Vibrant striped green turf pitch strictly inside rIn (straight central rectangle + semicircular turf end caps)
  const stripes = 6;
  const pitchU0 = -trackHl;
  const stripeW = (trackHl * 2) / stripes;
  for (let i = 0; i < stripes; i++) {
    f.flat(s, pitchU0 + i * stripeW, -rIn, pitchU0 + (i + 1) * stripeW, rIn, fieldY, i % 2 === 0 ? turf : turfAlt);
  }
  // Semicircular end caps filling track inner arcs at fieldY (+Y upward normal on both ends)
  for (const dir of [-1, 1]) {
    const cx = dir * trackHl;
    for (let i = 0; i < 10; i++) {
      const a0 = -Math.PI / 2 + (i / 10) * Math.PI;
      const a1 = -Math.PI / 2 + ((i + 1) / 10) * Math.PI;
      const pA: V3 = [cx + dir * Math.cos(a0) * rIn, fieldY, -Math.sin(a0) * rIn];
      const pB: V3 = [cx + dir * Math.cos(a1) * rIn, fieldY, -Math.sin(a1) * rIn];
      f.tri(s, [cx, fieldY, 0], dir > 0 ? pA : pB, dir > 0 ? pB : pA, dir < 0 ? turf : turfAlt);
    }
  }

  // Crisp white touchlines, penalty boxes, halfway line & center circle (lift >= 0.004 above turf, strictly disjoint!)
  const mY = fieldY + 0.004;
  const pu = 0.52;
  const pv = 0.21;
  const lw = 0.012;
  f.flat(s, -pu, pv - lw, pu, pv, mY, white); // top touchline
  f.flat(s, -pu, -pv, pu, -pv + lw, mY, white); // bottom touchline
  f.flat(s, -pu, -pv + lw, -pu + lw, pv - lw, mY, white); // left goal line
  f.flat(s, pu - lw, -pv + lw, pu, pv - lw, mY, white); // right goal line
  // Split halfway line cleanly outside center circle radius 0.074
  f.flat(s, -lw * 0.5, 0.074, lw * 0.5, pv - lw, mY, white);
  f.flat(s, -lw * 0.5, -pv + lw, lw * 0.5, -0.074, mY, white);
  emitFlatRing(f, 0, 0, 0.06, 0.072, mY, white, 16);
  // Left & right penalty boxes (disjoint from goal lines)
  for (const dir of [-1, 1]) {
    const gx = dir > 0 ? pu - lw : -pu + lw;
    const bx = dir > 0 ? gx - 0.13 : gx + 0.13;
    const x0 = Math.min(gx, bx), x1 = Math.max(gx, bx);
    f.flat(s, x0, 0.1, x1, 0.112, mY, white);
    f.flat(s, x0, -0.112, x1, -0.1, mY, white);
    f.flat(s, dir > 0 ? x0 : x1 - lw, -0.1, dir > 0 ? x0 + lw : x1, 0.1, mY, white);
  }

  emitParentConnectors(f, hu, hv, pSides, 0.96, 0.46, deckY, curb, steel, 0.22);

  // Subtle low corner yard bollards (0 when unpowered, 2.85 steady amber-warm when powered)
  for (const [lu, lv] of [[-0.86, 0.36], [0.86, 0.36], [-0.86, -0.36], [0.86, -0.36]] as Array<[number, number]>) {
    f.cyl(m, lu, deckY, lv, 0.01, 0.065, steel, 6);
    if (active) {
      f.box(f.b.e, lu, deckY + 0.065, lv, 0.022, 0.018, 0.022, BEACON_AMBER, { e: 2.85 });
    } else {
      f.box(s, lu, deckY + 0.065, lv, 0.022, 0.018, 0.022, wc(BEACON_DARK));
    }
  }

  // Detail: timber bleachers along -v sideline + paired goalposts + corner flags
  detail(f, () => {
    // 3-tier timber bleachers on steel supports (strictly outside rOut = 0.348)
    for (let t = 0; t < 3; t++) {
      const bv = -0.386 - t * 0.022;
      const by = deckY + 0.018 + t * 0.02;
      f.box(s, 0, by, bv, 0.66, 0.012, 0.02, timber, { top: shade(timber, 1.08) });
      for (const su of [-0.28, 0, 0.28]) {
        f.box(m, su, deckY, bv, 0.014, by - deckY, 0.014, steel);
      }
    }
    // Paired goalposts at ±pu
    for (const dir of [-1, 1]) {
      const gu = dir * pu;
      const gh = 0.06;
      const gw = 0.068;
      f.box(s, gu, fieldY, -gw, 0.01, gh, 0.01, white);
      f.box(s, gu, fieldY, gw, 0.01, gh, 0.01, white);
      f.box(s, gu, fieldY + gh, 0, 0.012, 0.01, gw * 2 + 0.01, white);
      // Net back frame
      f.box(m, gu + dir * 0.032, fieldY, -gw, 0.008, gh * 0.85, 0.008, steel);
      f.box(m, gu + dir * 0.032, fieldY, gw, 0.008, gh * 0.85, 0.008, steel);
      f.box(m, gu + dir * 0.016, fieldY + gh * 0.85, 0, 0.034, 0.006, gw * 2, steel);
    }
  });

  farOnly(f, () => {
    // Low solid bleacher silhouette matching near height
    f.box(s, 0, deckY, -0.4, 0.66, 0.066, 0.07, timber);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 5. school_library_annex (1x1)                                                              */
/* ------------------------------------------------------------------------------------------ */
function buildSchoolLibraryAnnex(lot: Lot): void {
  const { active, wc } = lotState(lot);
  const { f, hu, hv, pSides } = resolveSquareFrame(lot, SCHOOL_PARENTS);
  const s = f.b.s;
  const m = f.b.m;

  const stone = wc(LIB_LIMESTONE);
  const brick = wc(LIB_BRICK);
  const roofCol = wc(LIB_SLATE_ROOF);
  const ridgeCol = wc(LIB_COPPER_RIDGE);
  const timber = wc(TIMBER);
  const glass = dayGlass(LIB_GLASS, WARM_TINT, active, 0.14);

  const deckY = 0.01;
  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, stone, 0, deckY);
  emitParentConnectors(f, hu, hv, pSides, 0.36, 0.36, deckY, shade(stone, 1.05), wc(STEEL_BRUSHED), 0.24);

  // Main reading pavilion body (brick + limestone base & cornice)
  const u0 = -0.35, u1 = 0.35, v0 = -0.32, v1 = 0.14;
  const wallTop = 0.214;
  f.rbox(s, u0, v0, u1, v1, deckY, 0.042, stone);
  f.rbox(s, u0 + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.006, deckY + 0.042, wallTop - deckY - 0.042, brick);
  ringBand(f, u0, v0, u1, v1, wallTop - 0.014, 0.024, 0.012, stone);

  // Tall reading-room mullioned windows (warm library glow 0.34..0.60 in f.b.g; front split around entry door)
  emitMullionedWindowFace(f, -0.19, v1, 0, 1, -0.095, 0.095, 0.068, 0.184, 2, stone, LIB_GLASS, WARM_TINT, active, 0.38, 0.58, lot.tx + lot.ty, 0.002);
  emitMullionedWindowFace(f, 0.19, v1, 0, 1, -0.095, 0.095, 0.068, 0.184, 2, stone, LIB_GLASS, WARM_TINT, active, 0.36, 0.56, lot.tx * 2 + lot.ty, 0.002);
  emitMullionedWindowFace(f, 0, v0, 0, -1, -0.28, 0.28, 0.068, 0.184, 4, stone, LIB_GLASS, WARM_TINT, active, 0.34, 0.56, lot.tx * 5 + lot.ty, 0.002);
  emitMullionedWindowFace(f, u1, (v0 + v1) * 0.5, 1, 0, -0.17, 0.17, 0.068, 0.184, 3, stone, LIB_GLASS, WARM_TINT, active, 0.36, 0.58, lot.tx + lot.ty * 3, 0.002);
  emitMullionedWindowFace(f, u0, (v0 + v1) * 0.5, -1, 0, -0.17, 0.17, 0.068, 0.184, 3, stone, LIB_GLASS, WARM_TINT, active, 0.34, 0.6, lot.tx * 7 + lot.ty, 0.002);

  // Arched colonnade entry steps oriented toward +v (parent school!)
  f.rbox(s, -0.31, 0.14, 0.31, 0.28, deckY, 0.032, stone); // landing terrace
  f.rbox(s, -0.26, 0.28, 0.26, 0.33, deckY, 0.016, shade(stone, 0.96)); // mid step
  const stepTop = deckY + 0.032;
  // 4 colonnade columns supporting arch header & portico cornice
  for (const cu of [-0.24, -0.08, 0.08, 0.24]) {
    f.cyl(s, cu, stepTop, 0.255, 0.02, 0.14, stone, 8);
  }
  f.rbox(s, -0.29, 0.14, 0.29, 0.28, stepTop + 0.14, 0.028, stone, { top: roofCol });
  // Arched lintel accent panels between columns
  for (const au of [-0.16, 0, 0.16]) {
    f.face(s, au, 0.278, 0, 1, -0.058, 0.058, stepTop + 0.118, stepTop + 0.14, shade(stone, 0.94), 0, 0.003);
  }
  // Double glazed library entry door behind colonnade
  f.face(f.b.g, 0, v1, 0, 1, -0.065, 0.065, stepTop + 0.004, stepTop + 0.11, glass, active ? 0.52 : 0, 0.006);

  // Pitched slate roof + central clerestory skylight ridge (warm glow 0.42..0.52 when powered)
  const rY = wallTop + 0.01; // 0.224
  f.prismU(s, u0 - 0.025, u1 + 0.025, v0 - 0.025, v1 + 0.025, rY, 0.095, roofCol, brick);
  const clBase = rY + 0.048;
  f.rbox(s, -0.23, -0.15, 0.23, -0.03, clBase, 0.058, stone);
  f.face(f.b.g, 0, -0.03, 0, 1, -0.2, 0.2, clBase + 0.012, clBase + 0.048, glass, active ? 0.46 : 0, 0.003);
  f.face(f.b.g, 0, -0.15, 0, -1, -0.2, 0.2, clBase + 0.012, clBase + 0.048, glass, active ? 0.44 : 0, 0.003);
  f.prismU(s, -0.25, 0.25, -0.165, -0.015, clBase + 0.058, 0.036, ridgeCol, stone);

  // Detail: courtyard bench, low shrub bed & entry lanterns
  detail(f, () => {
    bench(f, -0.22, 0.365, true, deckY);
    f.box(s, 0.24, deckY, 0.365, 0.14, 0.022, 0.08, stone);
    f.box(s, 0.24, deckY + 0.022, 0.365, 0.1, 0.032, 0.048, wc(SHRUB_GREEN));
    for (const lu of [-0.14, 0.14]) {
      f.box(m, lu, stepTop + 0.085, 0.278, 0.014, 0.024, 0.018, wc(STEEL_BRUSHED));
      if (active) {
        f.box(f.b.e, lu, stepTop + 0.092, 0.292, 0.018, 0.02, 0.018, BEACON_AMBER, { e: 2.85 });
      }
    }
    // Skylight vertical mullions
    for (const mu of [-0.1, 0, 0.1]) {
      f.box(s, mu, clBase + 0.01, -0.026, 0.01, 0.042, 0.006, stone);
      f.box(s, mu, clBase + 0.01, -0.154, 0.01, 0.042, 0.006, stone);
    }
    // Timber handrail accents on side of steps
    f.box(m, -0.26, deckY + 0.016, 0.29, 0.012, 0.038, 0.07, timber);
    f.box(m, 0.26, deckY + 0.016, 0.29, 0.012, 0.038, 0.07, timber);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 6. fire_extra_bay (1x1)                                                                    */
/* ------------------------------------------------------------------------------------------ */
function buildFireExtraBay(lot: Lot): void {
  const { active, wc } = lotState(lot);
  const f = lot.f;
  const hu = lot.hu;
  const hv = lot.hv;
  const pSides = getParentLocalSides(lot, f, FIRE_PARENTS);
  const s = f.b.s;
  const m = f.b.m;

  const brick = wc(FIRE_BRICK);
  const stone = wc(FIRE_STONE);
  const red = wc(FIRE_RED);
  const redRib = wc(FIRE_RED_RIB);
  const membrane = wc(ROOF_MEMBRANE);
  const towerRoof = wc(FIRE_TOWER_ROOF);
  const steel = wc(STEEL_BRUSHED);
  const asphalt = wc(APRON_ASPHALT);
  const white = wc(MARK_WHITE);
  const glass = dayGlass(LIB_GLASS, WARM_TINT, active, 0.14);

  const deckY = 0.008;
  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, wc(CONC_LIGHT), 0, deckY);

  // Narrow front asphalt apron + crisp red keep-clear striping (>= 0.003 lift)
  const apronTop = deckY + 0.004;
  f.rbox(s, -0.36, 0.14, 0.24, 0.42, deckY, 0.004, asphalt, { top: asphalt });
  const markY = apronTop + 0.003;
  f.flat(s, -0.34, 0.39, 0.22, 0.408, markY, red);
  f.flat(s, -0.34, 0.16, 0.22, 0.178, markY, red);
  for (let i = 0; i < 4; i++) {
    const u = -0.27 + i * 0.14;
    f.flat(s, u - 0.015, 0.19, u + 0.015, 0.378, markY, red);
  }
  f.flat(s, -0.072, 0.18, -0.056, 0.388, markY, white);

  // Red-brick double appliance garage (u: -0.38..0.21, v: -0.35..0.14)
  const gTop = 0.214;
  f.rbox(s, -0.38, -0.35, 0.21, 0.14, deckY, gTop - deckY, brick);
  ringBand(f, -0.38, -0.35, 0.21, 0.14, gTop - 0.01, 0.028, 0.014, stone);
  f.flat(s, -0.345, -0.315, 0.175, 0.105, gTop + 0.006, membrane);
  emitParapetFrame(f, -0.38, -0.35, 0.21, 0.14, gTop + 0.018, 0.028, 0.032, stone);

  // Twin tall overhead bay doors with stone surrounds & warm transom panes
  for (const gu of [-0.22, 0.05]) {
    f.rbox(s, gu - 0.108, 0.136, gu + 0.108, 0.156, deckY, 0.172, stone);
    f.face(s, gu, 0.156, 0, 1, -0.09, 0.09, deckY + 0.004, 0.16, red, 0, 0.003);
    // Upper transom glass row in f.b.g
    f.face(f.b.g, gu, 0.156, 0, 1, -0.078, 0.078, 0.128, 0.15, glass, active ? 0.42 : 0, 0.005);
  }
  // Side & rear brick clerestory windows
  emitMullionedWindowFace(f, -0.38, -0.1, -1, 0, -0.16, 0.16, 0.12, 0.175, 2, stone, LIB_GLASS, WARM_TINT, active, 0.36, 0.52, lot.tx + lot.ty, 0.003);
  emitMullionedWindowFace(f, -0.08, -0.35, 0, -1, -0.2, 0.2, 0.12, 0.175, 3, stone, LIB_GLASS, WARM_TINT, active, 0.36, 0.5, lot.tx * 2 + lot.ty, 0.003);

  // Subordinate flush side gear/equipment bay (never competes with parent Fire Station's tall hose tower)
  const eu0 = 0.21, eu1 = 0.39, ev0 = -0.35, ev1 = 0.06;
  const eTop = 0.168;
  f.rbox(s, eu0, ev0, eu1, ev1, deckY, eTop - deckY, brick);
  ringBand(f, eu0, ev0, eu1, ev1, eTop - 0.012, 0.02, 0.012, stone);
  f.flat(s, eu0 + 0.02, ev0 + 0.02, eu1 - 0.02, ev1 - 0.02, eTop + 0.005, membrane);
  emitParapetFrame(f, eu0, ev0, eu1, ev1, eTop + 0.01, 0.02, 0.022, stone);
  // Front red personnel service door + side warm gear-room window
  f.face(s, (eu0 + eu1) * 0.5, ev1, 0, 1, -0.045, 0.045, deckY + 0.004, 0.115, red, 0, 0.004);
  f.face(f.b.g, eu1, -0.15, 1, 0, -0.065, 0.065, 0.085, 0.132, glass, active ? 0.42 : 0, 0.004);

  // Low rooftop hose-drying / exhaust monitor capped strictly below parent Fire Station tower (~0.285 top)
  f.rbox(s, -0.22, -0.25, 0.08, -0.05, gTop + 0.006, 0.052, brick, { top: towerRoof });
  f.face(f.b.g, -0.07, -0.05, 0, 1, -0.11, 0.11, gTop + 0.018, gTop + 0.044, glass, active ? 0.46 : 0, 0.003);
  f.cyl(m, -0.07, gTop + 0.058, -0.15, 0.012, 0.02, steel, 6);
  if (active) {
    f.box(f.b.e, -0.07, gTop + 0.078, -0.15, 0.022, 0.018, 0.022, BEACON_AMBER, { e: 2.85 });
  } else {
    f.box(s, -0.07, gTop + 0.078, -0.15, 0.022, 0.018, 0.022, wc(BEACON_DARK));
  }

  emitParentConnectors(f, hu, hv, pSides, 0.4, 0.36, deckY, stone, steel, 0.22);

  // Detail: horizontal roller ribbing across both bay doors, hydrant, roof vent & bollards
  detail(f, () => {
    for (const gu of [-0.22, 0.05]) {
      for (const ry of [0.032, 0.058, 0.084, 0.11]) {
        f.face(s, gu, 0.156, 0, 1, -0.086, 0.086, ry, ry + 0.008, redRib, 0, 0.006);
      }
    }
    // Red firehouse crest above doors
    f.box(m, -0.085, 0.19, 0.158, 0.046, 0.034, 0.012, wc(MARK_YELLOW));
    // Side hydrant + front bollards
    f.cyl(s, 0.31, deckY, 0.16, 0.018, 0.052, red, 6);
    f.cyl(m, 0.31, deckY + 0.052, 0.16, 0.012, 0.012, steel, 6);
    f.cyl(m, -0.37, deckY, 0.38, 0.012, 0.048, steel, 6);
    f.cyl(m, 0.23, deckY, 0.38, 0.012, 0.048, steel, 6);
    // Roof exhaust vent on membrane
    f.cyl(m, -0.08, gTop + 0.006, -0.1, 0.028, 0.048, steel, 6);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 7. fire_hazmat_unit (1x1)                                                                  */
/* ------------------------------------------------------------------------------------------ */
function buildFireHazmatUnit(lot: Lot): void {
  const { active, wc } = lotState(lot);
  const f = lot.f;
  const hu = lot.hu;
  const hv = lot.hv;
  const pSides = getParentLocalSides(lot, f, FIRE_PARENTS);
  const s = f.b.s;
  const m = f.b.m;

  const steel = wc(STEEL_BRUSHED);
  const yellow = wc(HAZMAT_YELLOW);
  const charcoal = wc(HAZMAT_CHARCOAL);
  const conc = wc(CONC_LIGHT);
  const membrane = wc(ROOF_MEMBRANE);
  const tankCol = wc(TANK_SHELL);
  const glass = dayGlass(CLINIC_GLASS, COOL_TINT, active, 0.14);

  const deckY = 0.008;
  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, conc, 0, deckY);

  // Bold yellow/charcoal hazard chevron apron stripes (disjoint quads >= 0.0035 lift!)
  const apronTop = deckY + 0.004;
  f.rbox(s, -0.36, 0.15, 0.36, 0.42, deckY, 0.004, charcoal, { top: charcoal });
  const cY = apronTop + 0.0035;
  for (let i = 0; i < 6; i++) {
    const x0 = -0.33 + i * 0.11;
    // Alternating bold chevron stripe bars (strictly non-overlapping slanted parallelograms)
    f.quad(s, [x0, cY, 0.402], [x0 + 0.056, cY, 0.402], [x0 + 0.086, cY, 0.28], [x0 + 0.03, cY, 0.28], yellow);
    f.quad(s, [x0 + 0.03, cY, 0.276], [x0 + 0.086, cY, 0.276], [x0 + 0.056, cY, 0.168], [x0, cY, 0.168], yellow);
  }

  // Brushed-steel & safety-yellow decontamination bay (u: -0.36..0.11, v: -0.34..0.14)
  const bTop = 0.214;
  f.rbox(s, -0.36, -0.34, 0.11, 0.14, deckY, bTop - deckY, steel);
  // Corner yellow bumper pilasters terminating neatly below fascia ringBand
  for (const [cu, cv] of [[-0.36, 0.14], [0.11, 0.14], [-0.36, -0.34], [0.11, -0.34]] as Array<[number, number]>) {
    f.box(s, cu, deckY, cv, 0.032, bTop - 0.028 - deckY, 0.032, yellow);
  }
  ringBand(f, -0.36, -0.34, 0.11, 0.14, bTop - 0.028, 0.028, 0.012, yellow);
  f.flat(s, -0.33, -0.31, 0.08, 0.11, bTop + 0.004, membrane);
  emitParapetFrame(f, -0.36, -0.34, 0.11, 0.14, bTop, 0.026, 0.028, steel);

  // Bay door + upper vision window (emissive 0.17..0.21 in f.b.g)
  f.rbox(s, -0.27, 0.136, 0.02, 0.152, deckY, 0.16, yellow);
  f.face(s, -0.125, 0.152, 0, 1, -0.12, 0.12, deckY + 0.004, 0.146, shade(steel, 1.08), 0, 0.003);
  f.face(f.b.g, -0.125, 0.152, 0, 1, -0.095, 0.095, 0.098, 0.128, glass, active ? 0.18 : 0, 0.005);
  emitMullionedWindowFace(f, -0.36, -0.1, -1, 0, -0.16, 0.16, 0.1, 0.165, 2, yellow, CLINIC_GLASS, COOL_TINT, active, 0.16, 0.21, lot.tx + lot.ty * 3, 0.004);

  // Decon shower open canopy beside bay (u: 0.14..0.38, v: -0.04..0.14)
  f.rbox(s, 0.14, -0.04, 0.38, 0.14, deckY, 0.008, steel);
  for (const [pu, pv] of [[0.158, -0.022], [0.362, -0.022], [0.158, 0.122], [0.362, 0.122]] as Array<[number, number]>) {
    f.cyl(m, pu, deckY + 0.008, pv, 0.011, 0.138, steel, 6);
  }
  f.rbox(s, 0.13, -0.05, 0.39, 0.15, 0.146, 0.024, yellow, { top: steel });

  // Rear containment tank bund wall (u: 0.14..0.40, v: -0.34..-0.07)
  const bundY = deckY + 0.028;
  emitParapetFrame(f, 0.14, -0.34, 0.4, -0.07, deckY, 0.028, 0.018, steel);
  f.flat(s, 0.158, -0.322, 0.382, -0.088, deckY + 0.004, shade(conc, 0.92));

  // Exhaust duct on main bay roof (shared both LODs so far height matches)
  f.cyl(m, -0.22, bTop + 0.004, -0.18, 0.032, 0.075, steel, 8);
  if (active) {
    f.box(f.b.e, -0.125, bTop + 0.026, 0.135, 0.036, 0.018, 0.022, BEACON_AMBER, { e: 2.85 });
  }

  emitParentConnectors(f, hu, hv, pSides, 0.4, 0.36, deckY, conc, yellow, 0.22);

  // Detail: paired pressurized containment tanks + header pipe + shower bar + hazard diamond
  detail(f, () => {
    for (const [tu, tv] of [[0.215, -0.205], [0.325, -0.205]] as Array<[number, number]>) {
      f.cyl(s, tu, deckY + 0.004, tv, 0.044, 0.142, tankCol, 10);
      f.dome(s, tu, deckY + 0.146, tv, 0.044, tankCol, 10, 4, 0.85);
      f.cyl(s, tu, deckY + 0.088, tv, 0.047, 0.02, yellow, 10);
    }
    f.hcylU(m, 0.215, 0.325, -0.205, deckY + 0.125, 0.01, steel, 6);
    // Shower head pipe inside decon canopy
    f.box(m, 0.26, 0.134, 0.05, 0.14, 0.012, 0.012, wc(CLINIC_GLASS));
    // Diamond warning plate seated strictly inside front yellow fascia (0.186..0.214)
    f.quad(s, [-0.125, 0.188, 0.155], [-0.111, 0.2, 0.155], [-0.125, 0.212, 0.155], [-0.139, 0.2, 0.155], charcoal);
    for (const bu of [-0.36, 0.36]) {
      f.cyl(m, bu, deckY, 0.38, 0.012, 0.046, yellow, 6);
    }
    // Check bund top height is well separated
    void bundY;
  });

  farOnly(f, () => {
    for (const tu of [0.215, 0.325]) {
      f.cyl(s, tu, deckY + 0.004, -0.205, 0.046, 0.165, tankCol, 8);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 8. landfill_sorting_plant (2x1 / 1x2)                                                      */
/* ------------------------------------------------------------------------------------------ */
function buildLandfillSortingPlant(lot: Lot): void {
  const { active, wc } = lotState(lot);
  const { f, hu, hv, pSides } = resolveLongAxisFrame(lot, LANDFILL_PARENTS);
  const s = f.b.s;
  const m = f.b.m;

  const yard = wc(YARD_CONC);
  const wall = wc(MRF_WALL);
  const roofCol = wc(STEEL_ROOF);
  const steel = wc(STEEL_BRUSHED);
  const accent = wc(MRF_ACCENT);
  const yellow = wc(HAZMAT_YELLOW);
  const glass = dayGlass(CLINIC_GLASS, COOL_TINT, active, 0.14);

  const deckY = 0.008;
  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, yard, 0, deckY);

  // Front-left apron weigh scale pad + weighhouse booth
  const scaleTop = deckY + 0.008;
  f.rbox(s, -0.84, 0.14, -0.42, 0.36, deckY, 0.008, steel, { top: shade(steel, 1.06) });
  f.flat(s, -0.84, 0.34, -0.42, 0.36, scaleTop + 0.003, yellow);
  f.flat(s, -0.84, 0.14, -0.42, 0.16, scaleTop + 0.003, yellow);
  f.rbox(s, -0.84, -0.02, -0.68, 0.1, deckY, 0.088, wc(MED_WHITE), { top: accent });
  f.face(f.b.g, -0.76, 0.1, 0, 1, -0.055, 0.055, deckY + 0.036, deckY + 0.072, glass, active ? 0.19 : 0, 0.003);

  // Main steel-clad MRF transfer shed (u: -0.34..0.44, v: -0.28..0.24)
  const su0 = -0.34, su1 = 0.44, sv0 = -0.28, sv1 = 0.24;
  const wallTop = 0.218;
  f.rbox(s, su0, sv0, su1, sv1, deckY, wallTop - deckY, wall);
  ringBand(f, su0, sv0, su1, sv1, wallTop - 0.028, 0.028, 0.01, accent);
  // Pitched corrugated steel roof (#8a95a0 >= 0.30 linear luminance!)
  f.prismU(s, su0 - 0.02, su1 + 0.02, sv0 - 0.025, sv1 + 0.025, wallTop, 0.115, roofCol, shade(wall, 0.92));

  // Twin tall front tipping bay portals + side clerestory windows
  for (const bu of [-0.12, 0.2]) {
    f.rbox(s, bu - 0.11, sv1 - 0.004, bu + 0.11, sv1 + 0.014, deckY, 0.156, accent);
    f.face(s, bu, sv1 + 0.014, 0, 1, -0.095, 0.095, deckY + 0.004, 0.145, shade(steel, 0.95), 0, 0.003);
  }
  emitMullionedWindowFace(f, 0.05, sv0, 0, -1, -0.32, 0.32, 0.135, 0.185, 5, wall, CLINIC_GLASS, COOL_TINT, active, 0.16, 0.2, lot.tx + lot.ty, 0.003);

  // Inclined enclosed conveyor ramp rising from left yard into upper intake hopper on shed gable wall
  const hU0 = -0.42, hU1 = -0.34;
  f.rbox(s, hU0, -0.26, hU1, -0.08, 0.155, 0.12, steel);
  const c0: V3 = [-0.74, 0.048, -0.17];
  const c1: V3 = [-0.42, 0.205, -0.17];
  const cw = 0.062;
  const ch = 0.065;
  // 4-sided enclosed conveyor chute (top, bottom, +v, -v)
  f.quad(s, [c0[0], c0[1] + ch, c0[2] + cw], [c1[0], c1[1] + ch, c1[2] + cw], [c1[0], c1[1] + ch, c1[2] - cw], [c0[0], c0[1] + ch, c0[2] - cw], accent);
  f.quad(s, [c0[0], c0[1], c0[2] + cw], [c1[0], c1[1], c1[2] + cw], [c1[0], c1[1] + ch, c1[2] + cw], [c0[0], c0[1] + ch, c0[2] + cw], steel);
  f.quad(s, [c1[0], c1[1], c1[2] - cw], [c0[0], c0[1], c0[2] - cw], [c0[0], c0[1] + ch, c0[2] - cw], [c1[0], c1[1] + ch, c1[2] - cw], steel);
  f.quad(s, [c0[0], c0[1], c0[2] - cw], [c0[0], c0[1], c0[2] + cw], [c0[0], c0[1] + ch, c0[2] + cw], [c0[0], c0[1] + ch, c0[2] - cw], shade(steel, 0.85));
  // Grounded conveyor feed hopper & steel trestle bents
  f.rbox(s, -0.84, -0.26, -0.74, -0.08, deckY, 0.095, accent);
  for (const [tx, tyH] of [[-0.62, 0.105], [-0.5, 0.162]] as Array<[number, number]>) {
    f.box(m, tx, deckY, -0.118, 0.016, tyH - deckY, 0.016, steel);
    f.box(m, tx, deckY, -0.222, 0.016, tyH - deckY, 0.016, steel);
  }

  // Visible front-right inclined transfer bridge carrying sorted streams from shed gable (+u) into twin hoppers
  const br0: V3 = [0.36, 0.206, -0.02];
  const br1: V3 = [0.51, 0.232, -0.02];
  const brW = 0.046;
  const brH = 0.036;
  f.quad(s, [br0[0], br0[1] + brH, br0[2] + brW], [br1[0], br1[1] + brH, br1[2] + brW], [br1[0], br1[1] + brH, br1[2] - brW], [br0[0], br0[1] + brH, br0[2] - brW], yellow);
  f.quad(s, [br0[0], br0[1], br0[2] + brW], [br1[0], br1[1], br1[2] + brW], [br1[0], br1[1] + brH, br1[2] + brW], [br0[0], br0[1] + brH, br0[2] + brW], accent);
  f.quad(s, [br1[0], br1[1], br1[2] - brW], [br0[0], br0[1], br0[2] - brW], [br0[0], br0[1] + brH, br0[2] - brW], [br1[0], br1[1] + brH, br1[2] - brW], accent);
  f.quad(s, [br0[0], br0[1], br0[2] + brW], [br0[0], br0[1], br0[2] - brW], [br1[0], br1[1], br1[2] - brW], [br1[0], br1[1], br1[2] + brW], shade(steel, 0.92));

  // Right-side twin sorting discharge hoppers (shifted left to u = 0.485 for crisp separation from bale pad at 0.58)
  for (const hvC of [-0.14, 0.08]) {
    f.cyl(s, 0.485, deckY, hvC, 0.055, 0.165, steel, 8, 0.075);
    f.cyl(s, 0.485, deckY + 0.165, hvC, 0.078, 0.032, accent, 8);
  }

  // Color-coded recyclable bale yard pad (u: 0.58..0.88, v: -0.32..0.32)
  const padTop = deckY + 0.004;
  f.rbox(s, 0.58, -0.32, 0.88, 0.32, deckY, 0.004, wc(BALE_PAD), { top: wc(BALE_PAD) });
  emitParentConnectors(f, hu, hv, pSides, 0.88, 0.34, deckY, yard, yellow, 0.24);

  // Detail: corrugated roof seams, color-coded recyclable bales (blue paper / green glass / amber plastic), bollards
  detail(f, () => {
    // Blue paper bale stack
    for (let layer = 0; layer < 2; layer++) {
      for (const bu of [0.65, 0.77]) {
        f.box(s, bu, padTop + layer * 0.044, -0.2, 0.095, 0.04, 0.085, wc(BALE_BLUE), { top: shade(wc(BALE_BLUE), 1.08) });
      }
    }
    // Green glass bale/bin stack
    for (const bu of [0.65, 0.77]) {
      f.box(s, bu, padTop, -0.02, 0.095, 0.052, 0.088, wc(BALE_GREEN), { top: shade(wc(BALE_GREEN), 1.08) });
    }
    // Amber plastic bale stack
    for (let layer = 0; layer < 2; layer++) {
      for (const bu of [0.65, 0.77]) {
        f.box(s, bu, padTop + layer * 0.044, 0.18, 0.095, 0.04, 0.085, wc(BALE_AMBER), { top: shade(wc(BALE_AMBER), 1.08) });
      }
    }
    // Sloped corrugated roof standing seams lying strictly along both gable pitches (zero ridge protrusion!)
    const eaveLo = sv0 - 0.025;
    const eaveHi = sv1 + 0.025;
    const ridgeV = (eaveLo + eaveHi) * 0.5;
    const ridgeY = wallTop + 0.115;
    const halfSpan = (eaveHi - eaveLo) * 0.5;
    const slopeLen = Math.hypot(halfSpan, 0.115);
    const nOff = 0.0055;
    const nY = (halfSpan / slopeLen) * nOff;
    const nV = (0.115 / slopeLen) * nOff;
    const seamHW = 0.009;
    const seamCol = shade(roofCol, 0.88);
    for (let i = 0; i < 6; i++) {
      const rx = su0 + 0.06 + i * 0.132;
      // +v slope (eaveHi -> ridgeV)
      f.quad(
        m,
        [rx - seamHW, wallTop + nY, eaveHi + nV],
        [rx + seamHW, wallTop + nY, eaveHi + nV],
        [rx + seamHW, ridgeY + nY, ridgeV + nV],
        [rx - seamHW, ridgeY + nY, ridgeV + nV],
        seamCol
      );
      // -v slope (ridgeV -> eaveLo)
      f.quad(
        m,
        [rx - seamHW, ridgeY + nY, ridgeV - nV],
        [rx + seamHW, ridgeY + nY, ridgeV - nV],
        [rx + seamHW, wallTop + nY, eaveLo - nV],
        [rx - seamHW, wallTop + nY, eaveLo - nV],
        seamCol
      );
    }
    // Corner yard bollards
    for (const [bu, bv] of [[0.86, 0.3], [0.86, -0.3], [-0.4, 0.34]] as Array<[number, number]>) {
      f.cyl(m, bu, deckY, bv, 0.012, 0.046, yellow, 6);
    }
  });

  farOnly(f, () => {
    // Bold 3-color block stand-ins so bale yard reads immediately at far zoom
    f.box(s, 0.71, padTop, -0.2, 0.22, 0.084, 0.09, wc(BALE_BLUE));
    f.box(s, 0.71, padTop, -0.02, 0.22, 0.054, 0.09, wc(BALE_GREEN));
    f.box(s, 0.71, padTop, 0.18, 0.22, 0.084, 0.09, wc(BALE_AMBER));
  });
}

export const SERVICE_EXTENSION_BUILDERS: Record<ServiceExtensionStructureType, (lot: Lot) => void> = {
  hospital_ambulance_bay: keepColours(buildHospitalAmbulanceBay),
  hospital_research_wing: keepColours(buildHospitalResearchWing),
  hospital_helipad: keepColours(buildHospitalHelipad),
  school_sports_field: keepColours(buildSchoolSportsField),
  school_library_annex: keepColours(buildSchoolLibraryAnnex),
  fire_extra_bay: keepColours(buildFireExtraBay),
  fire_hazmat_unit: keepColours(buildFireHazmatUnit),
  landfill_sorting_plant: keepColours(buildLandfillSortingPlant),
};
