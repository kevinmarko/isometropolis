/**
 * AD9 transit rolling stock (+Z forward, +Y up, y = 0 on the railhead / road). Flat-shaded VehicleGeoBuilder parts.
 *
 * Livery (docs/art-direction/ad9_transit.md): AD2 item 11 cream body (#e8e0cc) with the LINE COLOUR as the stripe
 * and lower band (aTint = 1 parts take the per-instance line colour), grey roofs, dark glazing that glows warm at
 * night (aEmis 0.95), white headlamps and red tail lamps. Electric stock carries a pantograph that reaches the
 * contact wire height used by the static catenary (RAIL_WIRE_H / TRAM_WIRE_H in roads/railGeom.ts).
 */
import * as THREE from 'three';
import { RGB, rgb, shade } from '../geoKit.ts';
import { P } from '../buildings/kit.ts';
import { RAIL_WIRE_H, TRAM_WIRE_H } from '../roads/railGeom.ts';
import type { VehicleGeoBuilder } from './models.ts';

const WHITE = rgb('#ffffff');
const TIRE = rgb('#1d2127');
const CHASSIS = rgb('#262b33');
const HL_COL = rgb('#fff4d6');
const TL_COL = rgb('#ff2424');
const SIGN_COL = rgb('#ffe58f');
const GLASS = P.winDay;
export const CREAM = rgb('#e8e0cc');
const CREAM_DOOR = rgb('#cfc5ad');
const ROOF = rgb('#5b6470');
const ROOF_LIGHT = rgb('#8b939e');
const BELLOWS = rgb('#2a2e35');
const PANTO = rgb('#9aa4b1');
const EMU_BODY = rgb('#eef1f4');
const SUBWAY_STEEL = rgb('#cfd6df');
const SUBWAY_FLUTE = rgb('#aeb8c4');
const SUBWAY_DOOR = rgb('#dde3ea');
const SUBWAY_MASK = rgb('#1b2028');
const SUBWAY_ROOF = rgb('#434b56');
const SAFETY_YELLOW = rgb('#e2b23a');

type B = VehicleGeoBuilder;

function bogie(b: B, z: number, halfW: number, r = 0.011, axleGap = 0.026): void {
  b.box(0, 0.004, z, halfW * 2 * 0.9, 0.012, axleGap * 2 + r * 2.2, CHASSIS);
  for (const dz of [-axleGap, axleGap]) {
    b.wheelX(-halfW, r, z + dz, r, 0.008, TIRE);
    b.wheelX(halfW, r, z + dz, r, 0.008, TIRE);
  }
}

/** Diamond pantograph standing on a roof at y0, collector reaching `topY` (both model space). */
function pantograph(b: B, z: number, y0: number, topY: number): void {
  const h = topY - y0;
  b.box(0, y0, z, 0.034, 0.006, 0.03, ROOF_LIGHT);
  // Lower and upper arms as two thin tapered prisms meeting at the knee, leaning back along -Z
  b.taperedBox(0, y0 + 0.006, z, 0.006, 0.006, 0.006, 0.006, h * 0.5, -0.026, PANTO);
  b.taperedBox(0, y0 + 0.006 + h * 0.5, z - 0.026, 0.006, 0.006, 0.006, 0.006, h * 0.5 - 0.01, 0.02, PANTO);
  // Collector head across the wire
  b.box(0, topY - 0.006, z - 0.006, 0.05, 0.004, 0.008, ROOF_LIGHT);
}

/** Row of separate window panes on both sides (one box spanning the width shows on both faces). */
function windowRow(b: B, W: number, z0: number, z1: number, n: number, y: number, h: number, frac = 0.72): void {
  const step = (z1 - z0) / n;
  for (let i = 0; i < n; i++) {
    const zc = z0 + (i + 0.5) * step;
    b.box(0, y, zc, W + 0.002, h, step * frac, GLASS, { e: 0.95 });
  }
}

function doorPair(b: B, W: number, z: number, y0: number, h: number, col: RGB, t = 0): void {
  b.box(0, y0, z, W + 0.003, h, 0.03, col, { t });
  b.box(0, y0 + h * 0.45, z, W + 0.004, h * 0.4, 0.022, GLASS, { e: 0.95 });
}

// ------------------------------------------------------------------ main line

export function buildTrainLoco(b: B): void {
  const L = 0.38;
  const W = 0.108;
  b.box(0, 0.006, 0, W * 0.84, 0.014, L * 0.94, CHASSIS);
  // Sculpted front snowplow / cowcatcher skirt & twin silver buffers + central coupler
  b.taperedBox(0, 0.005, L * 0.465, W * 0.86, 0.036, W * 0.56, 0.014, 0.015, 0.01, CHASSIS);
  b.box(-W * 0.32, 0.016, L * 0.498, 0.014, 0.01, 0.012, ROOF_LIGHT);
  b.box(W * 0.32, 0.016, L * 0.498, 0.014, 0.01, 0.012, ROOF_LIGHT);
  b.box(0, 0.015, L * 0.496, 0.016, 0.009, 0.012, CHASSIS);
  bogie(b, -L * 0.3, W * 0.4);
  bogie(b, L * 0.3, W * 0.4);
  // Underbody traction transformer box between bogies
  b.box(0, 0.007, 0, W * 0.74, 0.013, L * 0.34, rgb('#343a44'));
  // Cream carbody with a line-colour lower band and a line-colour nose
  b.box(0, 0.02, -0.02, W, 0.072, L * 0.82, CREAM);
  b.box(0, 0.02, -0.02, W + 0.002, 0.022, L * 0.82, WHITE, { t: 1 });
  b.taperedBox(0, 0.02, L * 0.42, W, L * 0.14, W * 0.84, L * 0.07, 0.07, -0.02, WHITE, { t: 1 });
  // Thin cream pinstripe & chrome cab door grab rails
  b.box(0, 0.042, -0.02, W + 0.003, 0.004, L * 0.82, rgb('#f6f1e4'));
  b.box(0, 0.024, L * 0.19, W + 0.004, 0.06, 0.005, ROOF_LIGHT);
  // Cab windscreen (raked), dark glare brow and crew windows
  b.taperedBox(0, 0.058, L * 0.405, W * 0.86, L * 0.08, W * 0.76, L * 0.045, 0.024, -0.012, GLASS, { e: 0.95 });
  b.box(0, 0.06, L * 0.27, W + 0.002, 0.022, L * 0.1, GLASS, { e: 0.95 });
  // Engine-room louvres along the sides
  for (let i = 0; i < 4; i++) b.box(0, 0.052, -L * 0.3 + i * 0.05, W + 0.002, 0.024, 0.032, rgb('#4a4f57'));
  // Roof, cooling fan shrouds, horn pods, insulators and pantograph
  b.box(0, 0.092, -0.02, W * 0.86, 0.01, L * 0.8, ROOF);
  b.box(0, 0.102, -0.1, W * 0.56, 0.012, 0.085, ROOF_LIGHT);
  b.cylinderY(0, 0.114, -0.12, 0.018, 0.018, 0.005, CHASSIS, 8);
  b.cylinderY(0, 0.114, -0.075, 0.018, 0.018, 0.005, CHASSIS, 8);
  // Twin brass air horns on the cab roof brow
  b.box(-0.016, 0.102, L * 0.26, 0.007, 0.007, 0.022, SAFETY_YELLOW);
  b.box(0.016, 0.102, L * 0.26, 0.007, 0.007, 0.022, SAFETY_YELLOW);
  pantograph(b, 0.03, 0.102, RAIL_WIRE_H);
  // Headlamps, high-beam crown lamp, rear red marker lamps and lit number board
  b.box(-W * 0.3, 0.032, L * 0.49, 0.016, 0.011, 0.008, HL_COL, { e: 2.6 });
  b.box(W * 0.3, 0.032, L * 0.49, 0.016, 0.011, 0.008, HL_COL, { e: 2.6 });
  b.box(0, 0.088, L * 0.455, 0.03, 0.009, 0.006, SIGN_COL, { e: 1.9 });
  b.box(-W * 0.32, 0.034, -L * 0.435, 0.012, 0.009, 0.006, TL_COL, { e: 1.8 });
  b.box(W * 0.32, 0.034, -L * 0.435, 0.012, 0.009, 0.006, TL_COL, { e: 1.8 });
}

export function buildTrainCoach(b: B): void {
  const L = 0.36;
  const W = 0.105;
  b.box(0, 0.006, 0, W * 0.82, 0.014, L * 0.94, CHASSIS);
  bogie(b, -L * 0.33, W * 0.39, 0.011, 0.022);
  bogie(b, L * 0.33, W * 0.39, 0.011, 0.022);
  // Underbody battery & air-brake equipment pods between bogies
  b.box(0, 0.007, -0.035, W * 0.72, 0.013, 0.065, rgb('#343a44'));
  b.box(0, 0.007, 0.045, W * 0.68, 0.013, 0.055, rgb('#2e343d'));
  b.box(0, 0.02, 0, W, 0.072, L, CREAM);
  // Line-colour lower band + sill stripe + roof cant-rail accent
  b.box(0, 0.02, 0, W + 0.002, 0.02, L * 0.995, WHITE, { t: 1 });
  b.box(0, 0.05, 0, W + 0.002, 0.005, L * 0.995, WHITE, { t: 1 });
  b.box(0, 0.087, 0, W + 0.002, 0.004, L * 0.995, ROOF_LIGHT);
  // Seven passenger windows each side, doors at both ends
  windowRow(b, W, -L * 0.36, L * 0.36, 7, 0.058, 0.022);
  doorPair(b, W, -L * 0.44, 0.024, 0.06, CREAM_DOOR);
  doorPair(b, W, L * 0.44, 0.024, 0.06, CREAM_DOOR);
  // Gangway ends, corrugated roof spine and twin AC pods
  b.box(0, 0.024, -L * 0.5 - 0.004, W * 0.5, 0.064, 0.008, BELLOWS);
  b.box(0, 0.024, L * 0.5 + 0.004, W * 0.5, 0.064, 0.008, BELLOWS);
  b.taperedBox(0, 0.092, 0, W * 0.96, L * 0.98, W * 0.7, L * 0.94, 0.013, 0, ROOF);
  b.box(0, 0.105, -0.07, W * 0.46, 0.008, 0.058, ROOF_LIGHT);
  b.box(0, 0.105, 0.07, W * 0.46, 0.008, 0.058, ROOF_LIGHT);
  b.box(0, 0.105, 0, W * 0.16, 0.004, L * 0.88, shade(ROOF, 0.85));
}

/** Driving trailer: coach body with a raked cab at +Z, so a push-pull train has a cab at each end. */
export function buildTrainCab(b: B): void {
  const L = 0.37;
  const W = 0.105;
  b.box(0, 0.006, 0, W * 0.82, 0.014, L * 0.94, CHASSIS);
  b.taperedBox(0, 0.005, L * 0.468, W * 0.84, 0.034, W * 0.54, 0.014, 0.014, 0.01, CHASSIS);
  b.box(-W * 0.31, 0.016, L * 0.498, 0.013, 0.009, 0.01, ROOF_LIGHT);
  b.box(W * 0.31, 0.016, L * 0.498, 0.013, 0.009, 0.01, ROOF_LIGHT);
  bogie(b, -L * 0.32, W * 0.39, 0.011, 0.022);
  bogie(b, L * 0.3, W * 0.39, 0.011, 0.022);
  b.box(0, 0.007, 0, W * 0.7, 0.013, L * 0.3, rgb('#343a44'));
  b.box(0, 0.02, -0.025, W, 0.072, L * 0.86, CREAM);
  b.box(0, 0.02, -0.025, W + 0.002, 0.02, L * 0.86, WHITE, { t: 1 });
  b.box(0, 0.05, -0.025, W + 0.002, 0.005, L * 0.86, WHITE, { t: 1 });
  b.taperedBox(0, 0.02, L * 0.43, W, L * 0.14, W * 0.84, L * 0.06, 0.07, -0.022, WHITE, { t: 1 });
  b.taperedBox(0, 0.058, L * 0.41, W * 0.86, L * 0.08, W * 0.76, L * 0.045, 0.024, -0.012, GLASS, { e: 0.95 });
  windowRow(b, W, -L * 0.4, L * 0.22, 5, 0.058, 0.022);
  doorPair(b, W, -L * 0.45, 0.024, 0.06, CREAM_DOOR);
  b.box(0, 0.024, -L * 0.5 - 0.004, W * 0.5, 0.064, 0.008, BELLOWS);
  b.taperedBox(0, 0.092, -0.02, W * 0.96, L * 0.86, W * 0.7, L * 0.82, 0.013, 0, ROOF);
  b.box(0, 0.105, -0.05, W * 0.44, 0.007, 0.06, ROOF_LIGHT);
  b.box(-W * 0.3, 0.032, L * 0.495, 0.015, 0.011, 0.008, HL_COL, { e: 2.6 });
  b.box(W * 0.3, 0.032, L * 0.495, 0.015, 0.011, 0.008, HL_COL, { e: 2.6 });
  b.box(0, 0.088, L * 0.46, 0.03, 0.009, 0.006, SIGN_COL, { e: 1.9 });
}

// ------------------------------------------------------------------ el-rail EMU

function emuBody(b: B, L: number, W: number, cab: boolean): void {
  const zBody = cab ? -L * 0.06 : 0;
  const lBody = cab ? L * 0.88 : L;
  b.box(0, 0.006, 0, W * 0.82, 0.014, L * 0.94, CHASSIS);
  bogie(b, -L * 0.32, W * 0.39, 0.01, 0.02);
  bogie(b, L * 0.3, W * 0.39, 0.01, 0.02);
  // Aerodynamic underbody traction inverter fairings between bogies
  b.box(0, 0.007, zBody, W * 0.84, 0.012, lBody * 0.38, rgb('#363d47'));
  b.box(0, 0.018, zBody, W, 0.078, lBody, EMU_BODY);
  // Continuous dark glazing band (lit at night) framed by a line-colour skirt and cant rail
  b.box(0, 0.05, zBody, W + 0.002, 0.026, lBody * 0.96, GLASS, { e: 0.95 });
  b.box(0, 0.018, zBody, W + 0.002, 0.016, lBody, WHITE, { t: 1 });
  b.box(0, 0.08, zBody, W + 0.002, 0.006, lBody, WHITE, { t: 1 });
  // Three line-colour sliding doors per side
  for (const dz of [-0.3, 0, 0.3]) doorPair(b, W, zBody + dz * lBody, 0.022, 0.066, WHITE, 1);
  b.taperedBox(0, 0.096, zBody, W * 0.96, lBody * 0.98, W * 0.76, lBody * 0.94, 0.01, 0, ROOF_LIGHT);
  if (cab) {
    // Sleek aerodynamic high-speed bullet/Shinkansen nose cone with wrap-around dark glass visor & LED headlight blades
    b.taperedBox(0, 0.018, L * 0.445, W, L * 0.135, W * 0.78, L * 0.036, 0.078, -0.028, WHITE, { t: 1 });
    b.taperedBox(0, 0.012, L * 0.475, W * 0.88, 0.044, W * 0.56, 0.016, 0.012, 0.008, CHASSIS);
    b.taperedBox(0, 0.05, L * 0.435, W * 0.92, L * 0.08, W * 0.78, L * 0.032, 0.03, -0.018, GLASS, { e: 0.95 });
    b.box(-W * 0.33, 0.03, L * 0.498, 0.02, 0.008, 0.008, HL_COL, { e: 2.8 });
    b.box(W * 0.33, 0.03, L * 0.498, 0.02, 0.008, 0.008, HL_COL, { e: 2.8 });
    b.box(0, 0.084, L * 0.46, 0.038, 0.009, 0.006, SIGN_COL, { e: 1.9 });
    // Aerodynamic rooftop pantograph fairing shroud & insulator busbar
    b.box(0, 0.106, -L * 0.05, W * 0.56, 0.009, 0.065, ROOF);
    pantograph(b, -L * 0.18, 0.106, RAIL_WIRE_H);
  } else {
    b.box(0, 0.022, -L * 0.5 - 0.004, W * 0.52, 0.07, 0.008, BELLOWS);
    b.box(0, 0.022, L * 0.5 + 0.004, W * 0.52, 0.07, 0.008, BELLOWS);
    b.box(0, 0.106, -0.06, W * 0.48, 0.008, 0.06, ROOF);
    b.box(0, 0.106, 0.06, W * 0.48, 0.008, 0.06, ROOF);
  }
}

export function buildEmuCab(b: B): void {
  emuBody(b, 0.36, 0.104, true);
}

export function buildEmuCar(b: B): void {
  emuBody(b, 0.34, 0.104, false);
}

// ------------------------------------------------------------------ NYC stainless-steel subway stock

function subwayBody(b: B, L: number, W: number, cab: boolean): void {
  const zBody = cab ? -L * 0.03 : 0;
  const lBody = cab ? L * 0.94 : L;
  b.box(0, 0.005, 0, W * 0.84, 0.013, L * 0.94, CHASSIS);
  bogie(b, -L * 0.32, W * 0.39, 0.01, 0.02);
  bogie(b, L * 0.31, W * 0.39, 0.01, 0.02);
  // Third-rail collector shoe beams on both bogies (no overhead pantograph)
  b.box(0, 0.009, -L * 0.32, W * 0.94, 0.005, 0.036, SAFETY_YELLOW);
  b.box(0, 0.009, L * 0.31, W * 0.94, 0.005, 0.036, SAFETY_YELLOW);
  // Brushed stainless-steel carbody with fluted lower skirt
  b.box(0, 0.018, zBody, W, 0.074, lBody, SUBWAY_STEEL);
  b.box(0, 0.018, zBody, W + 0.002, 0.022, lBody * 0.995, SUBWAY_FLUTE);
  // Bold line-colour livery belt stripe & thin cant-rail stripe (aTint = 1)
  b.box(0, 0.041, zBody, W + 0.003, 0.010, lBody * 0.995, WHITE, { t: 1 });
  b.box(0, 0.085, zBody, W + 0.002, 0.005, lBody * 0.995, WHITE, { t: 1 });
  // Wide warm-lit passenger windows along both flanks
  windowRow(b, W, zBody - lBody * 0.42, zBody + lBody * 0.40, 4, 0.056, 0.023, 0.62);
  // Three pairs of bright stainless sliding subway doors per side
  for (const dz of [-0.30, 0, 0.30]) {
    doorPair(b, W, zBody + dz * lBody, 0.021, 0.064, SUBWAY_DOOR, 0);
  }
  // Curved charcoal subway roof with twin stainless HVAC pods
  b.taperedBox(0, 0.092, zBody, W * 0.96, lBody * 0.98, W * 0.76, lBody * 0.94, 0.011, 0, SUBWAY_ROOF);
  b.box(0, 0.103, zBody - lBody * 0.22, W * 0.46, 0.008, 0.052, ROOF_LIGHT);
  b.box(0, 0.103, zBody + lBody * 0.22, W * 0.46, 0.008, 0.052, ROOF_LIGHT);
  if (cab) {
    // Iconic NYC black front cab mask, storm door, glowing route bullet & LED headlights
    b.taperedBox(0, 0.018, L * 0.46, W, L * 0.08, W * 0.92, L * 0.04, 0.074, -0.008, SUBWAY_MASK);
    b.box(0, 0.056, L * 0.486, W * 0.80, 0.024, 0.010, GLASS, { e: 0.95 });
    // Front route colour stripe & glowing circular route bullet emblem (tinted to line colour)
    b.box(0, 0.040, L * 0.494, W * 0.94, 0.009, 0.008, WHITE, { t: 1 });
    b.box(0, 0.082, L * 0.494, 0.026, 0.012, 0.008, WHITE, { t: 1, e: 1.9 });
    // Glowing destination header & twin warm LED headlamps + red marker lamps
    b.box(0, 0.088, L * 0.478, W * 0.56, 0.008, 0.007, SIGN_COL, { e: 1.8 });
    b.box(-W * 0.30, 0.028, L * 0.498, 0.016, 0.010, 0.008, HL_COL, { e: 2.8 });
    b.box(W * 0.30, 0.028, L * 0.498, 0.016, 0.010, 0.008, HL_COL, { e: 2.8 });
    b.box(-W * 0.38, 0.074, L * 0.492, 0.010, 0.008, 0.007, TL_COL, { e: 1.6 });
    b.box(W * 0.38, 0.074, L * 0.492, 0.010, 0.008, 0.007, TL_COL, { e: 1.6 });
    // Rear gangway bellows connecting to the next subway car
    b.box(0, 0.022, -L * 0.5 - 0.004, W * 0.54, 0.068, 0.009, BELLOWS);
  } else {
    b.box(0, 0.022, -L * 0.5 - 0.004, W * 0.54, 0.068, 0.009, BELLOWS);
    b.box(0, 0.022, L * 0.5 + 0.004, W * 0.54, 0.068, 0.009, BELLOWS);
  }
}

export function buildSubwayCab(b: B): void {
  subwayBody(b, 0.35, 0.104, true);
}

export function buildSubwayCar(b: B): void {
  subwayBody(b, 0.34, 0.104, false);
}

// ------------------------------------------------------------------ freight

export function buildFreightLoco(b: B): void {
  const L = 0.34;
  const W = 0.104;
  b.box(0, 0.006, 0, W * 0.9, 0.016, L * 0.96, CHASSIS);
  // Heavy angled front snowplow pilot & fuel tank slung between bogies
  b.taperedBox(0, 0.005, L * 0.48, W * 0.9, 0.032, W * 0.58, 0.012, 0.016, 0.01, CHASSIS);
  b.box(0, 0.006, -0.01, W * 0.72, 0.015, L * 0.34, rgb('#2e333c'));
  bogie(b, -L * 0.3, W * 0.4);
  bogie(b, L * 0.3, W * 0.4);
  // Running board with a yellow safety edge & side handrail stanchions
  b.box(0, 0.022, 0, W, 0.008, L * 0.98, CHASSIS);
  b.box(0, 0.022, 0, W + 0.003, 0.004, L * 0.98, SAFETY_YELLOW);
  for (const sx of [-1, 1]) {
    b.box(sx * (W * 0.48), 0.048, -L * 0.1, 0.003, 0.003, L * 0.72, SAFETY_YELLOW);
    for (const sz of [-0.42, -0.2, 0.04, 0.24]) b.box(sx * (W * 0.48), 0.03, L * sz, 0.003, 0.019, 0.003, SAFETY_YELLOW);
  }
  // Long hood (line colour) and a full-width cab at the front
  b.box(0, 0.03, -L * 0.1, W * 0.72, 0.062, L * 0.66, WHITE, { t: 1 });
  b.box(0, 0.03, L * 0.32, W * 0.94, 0.078, L * 0.2, WHITE, { t: 1 });
  b.box(0, 0.075, L * 0.32, W * 0.95, 0.02, L * 0.17, GLASS, { e: 0.95 });
  b.box(0, 0.075, L * 0.42, W * 0.8, 0.02, 0.006, GLASS, { e: 0.95 });
  b.box(0, 0.108, L * 0.32, W * 0.96, 0.006, L * 0.21, ROOF);
  // Glowing amber warning beacon & illuminated cab number board
  b.box(0, 0.114, L * 0.32, 0.012, 0.01, 0.012, SIGN_COL, { e: 2.2 });
  b.box(0, 0.098, L * 0.422, 0.034, 0.009, 0.006, SIGN_COL, { e: 1.8 });
  // Short nose, twin exhaust stacks, dynamic-brake cooling fans and radiator grille
  b.box(0, 0.03, L * 0.455, W * 0.6, 0.045, L * 0.07, WHITE, { t: 1 });
  b.box(0, 0.092, -L * 0.02, 0.012, 0.014, 0.012, BELLOWS);
  b.box(0, 0.092, -L * 0.12, 0.012, 0.014, 0.012, BELLOWS);
  b.cylinderY(0, 0.092, -L * 0.24, 0.022, 0.022, 0.008, ROOF_LIGHT, 8);
  b.cylinderY(0, 0.092, -L * 0.36, 0.022, 0.022, 0.008, ROOF_LIGHT, 8);
  b.box(0, 0.06, -L * 0.36, W * 0.74, 0.03, 0.03, rgb('#4a4f57'));
  b.box(-W * 0.22, 0.05, L * 0.494, 0.014, 0.01, 0.007, HL_COL, { e: 2.6 });
  b.box(W * 0.22, 0.05, L * 0.494, 0.014, 0.01, 0.007, HL_COL, { e: 2.6 });
}

/** Tank wagon: 8-sided barrel along Z (tinted by the wagon colour) with dome, catwalk grating, handrails & end sills. */
export function buildTankCar(b: B): void {
  const L = 0.3;
  const W = 0.1;
  b.box(0, 0.006, 0, W * 0.8, 0.016, L * 0.96, CHASSIS);
  // Steel end sill walkways & safety yellow end rails
  b.box(0, 0.022, -L * 0.46, W * 0.94, 0.005, 0.022, CHASSIS);
  b.box(0, 0.022, L * 0.46, W * 0.94, 0.005, 0.022, CHASSIS);
  bogie(b, -L * 0.34, W * 0.39, 0.01, 0.02);
  bogie(b, L * 0.34, W * 0.39, 0.01, 0.02);
  const r = W * 0.44;
  const cy = 0.024 + r;
  const z0 = -L * 0.44;
  const z1 = L * 0.44;
  const seg = 8;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2 + Math.PI / seg;
    const a1 = ((i + 1) / seg) * Math.PI * 2 + Math.PI / seg;
    const x0 = Math.cos(a0) * r;
    const y0 = cy + Math.sin(a0) * r;
    const x1 = Math.cos(a1) * r;
    const y1 = cy + Math.sin(a1) * r;
    b.quad([x0, y0, z1], [x1, y1, z1], [x1, y1, z0], [x0, y0, z0], WHITE, 0, 1);
    b.tri([0, cy, z1], [x1, y1, z1], [x0, y0, z1], shade(WHITE, 0.85), 0, 1);
    b.tri([0, cy, z0], [x0, y0, z0], [x1, y1, z0], shade(WHITE, 0.85), 0, 1);
  }
  // Top pressure-relief dome, steel catwalk spine & side access ladder
  b.cylinderY(0, cy + r * 0.85, 0, 0.018, 0.015, 0.02, rgb('#c9ced6'), 8);
  b.box(0, cy + r + 0.002, 0, 0.024, 0.004, L * 0.72, ROOF_LIGHT);
  b.box(r + 0.003, 0.028, 0, 0.004, 0.056, 0.016, ROOF_LIGHT);
  b.box(0, 0.022, 0, W * 0.96, 0.006, L * 0.5, CHASSIS);
}

/** Open hopper wagon: sloped-sided bin (tinted) with dark ribs, underbody discharge chutes, end platform and coal / ore load. */
export function buildHopperCar(b: B): void {
  const L = 0.3;
  const W = 0.1;
  b.box(0, 0.006, 0, W * 0.8, 0.016, L * 0.96, CHASSIS);
  bogie(b, -L * 0.34, W * 0.39, 0.01, 0.02);
  bogie(b, L * 0.34, W * 0.39, 0.01, 0.02);
  // Twin underbody hopper discharge chutes between bogies
  b.taperedBox(0, 0.007, -0.036, W * 0.44, 0.032, W * 0.68, 0.058, 0.014, 0, shade(CHASSIS, 1.2));
  b.taperedBox(0, 0.007, 0.036, W * 0.44, 0.032, W * 0.68, 0.058, 0.014, 0, shade(CHASSIS, 1.2));
  b.taperedBox(0, 0.02, 0, W * 0.7, L * 0.8, W, L * 0.94, 0.066, 0, WHITE, { t: 1 });
  // Reinforced vertical structural side ribs & top rim cap
  for (const dz of [-0.09, -0.03, 0.03, 0.09]) b.box(0, 0.03, dz, W + 0.004, 0.056, 0.008, shade(CHASSIS, 1.3));
  b.box(0, 0.084, 0, W + 0.003, 0.005, L * 0.95, shade(CHASSIS, 1.25));
  // Layered faceted coal / iron-ore mound
  b.taperedBox(0, 0.086, -0.045, W * 0.88, L * 0.44, W * 0.46, L * 0.24, 0.019, 0, rgb('#36322d'));
  b.taperedBox(0, 0.086, 0.045, W * 0.88, L * 0.44, W * 0.46, L * 0.24, 0.017, 0, rgb('#3f3a34'));
}

// ------------------------------------------------------------------ street running

/**
 * Articulated double-ended tram SECTION: cab at +Z, articulation bellows at -Z. Two sections are emitted back to
 * back (the rear one turned round), so the tram has a cab at each end and never turns at a terminus.
 * Model is scaled 1.15 in createArchetypeGeometries, so heights here are world / 1.15.
 */
export function buildTramSection(b: B): void {
  const L = 0.33;
  const W = 0.094;
  const k = 1.15;
  bogie(b, L * 0.26, W * 0.38, 0.009, 0.02);
  bogie(b, -L * 0.3, W * 0.38, 0.009, 0.02);
  b.box(0, 0.004, 0, W * 0.78, 0.012, L * 0.88, CHASSIS);
  // Line-colour skirt, cream upper body, low-floor doors in line colour
  b.box(0, 0.014, -0.01, W, 0.03, L * 0.92, WHITE, { t: 1 });
  b.box(0, 0.044, -0.01, W * 0.97, 0.036, L * 0.92, CREAM);
  windowRow(b, W, -L * 0.42, L * 0.3, 5, 0.048, 0.024, 0.78);
  doorPair(b, W, -L * 0.1, 0.016, 0.06, WHITE, 1);
  doorPair(b, W, L * 0.3, 0.016, 0.06, WHITE, 1);
  // Rounded cab nose with a big windscreen and destination blind
  b.taperedBox(0, 0.014, L * 0.43, W, L * 0.12, W * 0.82, L * 0.06, 0.066, -0.012, WHITE, { t: 1 });
  b.taperedBox(0, 0.046, L * 0.44, W * 0.88, L * 0.08, W * 0.76, L * 0.05, 0.028, -0.01, GLASS, { e: 0.95 });
  b.box(0, 0.077, L * 0.455, W * 0.5, 0.009, 0.006, SIGN_COL, { e: 1.9 });
  b.box(0, 0.026, L * 0.5 + 0.002, 0.02, 0.011, 0.006, HL_COL, { e: 2.5 });
  b.box(-W * 0.32, 0.026, L * 0.49, 0.012, 0.009, 0.006, HL_COL, { e: 2.2 });
  b.box(W * 0.32, 0.026, L * 0.49, 0.012, 0.009, 0.006, HL_COL, { e: 2.2 });
  // Articulation bellows at the rear joint
  b.box(0, 0.016, -L * 0.5, W * 0.8, 0.064, 0.022, BELLOWS);
  // Roof pods, sleek lower bogie skirt fairing, side mirrors and pantograph near the joint
  b.box(0, 0.009, -0.01, W * 0.96, 0.008, L * 0.88, CHASSIS);
  b.box(-W * 0.54, 0.062, L * 0.39, 0.007, 0.012, 0.006, CHASSIS);
  b.box(W * 0.54, 0.062, L * 0.39, 0.007, 0.012, 0.006, CHASSIS);
  b.taperedBox(0, 0.08, -0.01, W * 0.92, L * 0.9, W * 0.74, L * 0.82, 0.01, 0, rgb('#d6d3cb'));
  b.box(0, 0.09, L * 0.12, W * 0.52, 0.01, 0.085, ROOF);
  b.box(0, 0.09, -L * 0.08, W * 0.44, 0.008, 0.055, ROOF_LIGHT);
  pantograph(b, -L * 0.28, 0.09, TRAM_WIRE_H / k);
}

/** Rear section of an articulated bus: bellows at +Z, rear axle, tail lamps at -Z. Scaled 1.35 like the bus. */
export function buildBusTrailer(b: B): void {
  const L = 0.17;
  const W = 0.078;
  const cream = rgb('#f5f3ec');
  b.box(0, 0.009, 0, W * 0.9, 0.008, L * 0.9, CHASSIS);
  b.wheelX(-W * 0.46, 0.013, -L * 0.22, 0.013, 0.009, TIRE);
  b.wheelX(W * 0.46, 0.013, -L * 0.22, 0.013, 0.009, TIRE);
  b.box(0, 0.015, -0.006, W, 0.024, L * 0.9, WHITE, { t: 1 });
  b.box(0, 0.039, -0.006, W * 0.98, 0.038, L * 0.9, cream);
  b.box(0, 0.042, 0, W + 0.001, 0.022, L * 0.72, GLASS, { e: 0.95 });
  b.box(0, 0.077, -0.006, W * 0.92, 0.005, L * 0.86, rgb('#e2e8f0'));
  b.box(0, 0.016, L * 0.47, W * 0.86, 0.058, 0.018, BELLOWS);
  b.box(-W * 0.34, 0.022, -L * 0.45 - 0.001, W * 0.22, 0.01, 0.007, TL_COL, { e: 2.0 });
  b.box(W * 0.34, 0.022, -L * 0.45 - 0.001, W * 0.22, 0.01, 0.007, TL_COL, { e: 2.0 });
}

export function transitGeometry(make: () => B, fn: (b: B) => void): THREE.BufferGeometry {
  const b = make();
  fn(b);
  return b.toGeometry();
}
