/**
 * Industrial, resource, utility & infrastructure 3D generators (17 types).
 */
import type { Tile } from '../../types.ts';
import { smokePuffs } from './kit.ts';
import { harbourCrane, marinaPontoons } from './archetypes.ts';
import { HIGHWAY_DECK_H, ROAD_LIFT, tileCornerHeights } from '../coords3d.ts';
import {
  type BuildingRot,
  type StationElevationMode,
  elRailWorldSides,
  elevatedRoadWorldSides,
  resolveStationElevationMode,
} from '../../sim/stationAlignment.ts';
import {
  RAIL_BALLAST_TOP_Y,
  RAIL_GAUGE_HALF,
  RAIL_RAIL_HALF_W,
  RAIL_RAIL_HEIGHT,
  RAIL_SURFACE_HEAD_Y,
  collectLotRailSockets,
  toLocalSocket,
} from '../roads/railGeom.ts';
import {
  detail,
  ELEV_UNIT,
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  WATER_Y,
  WIN_DAY,
  BEACON,
  bench,
  car,
  container,
  fence,
  flagPole,
  gambrelRoof,
  hvac,
  isWaterTile,
  keepColours,
  hash01,
  SIDE_N,
  lampPost,
  localSides,
  neighborLocalSides,
  orientedFrame,
  pad,
  parapet,
  pick,
  rgb,
  roofClutter,
  shade,
  waterTank,
  weatherCol,
  windowedBlock,
  windowRows,
  windowsAround,
  barrelRibU,
  barrelRibV,
} from './kit.ts';
import {
  archFace,
  awning,
  cargoCrates,
  chimneyStack,
  cornice,
  groundPlaza,
  pierPilings,
  pitchedRoof,
  plinth,
  sawtooth,
  seawallCoping,
  timberPiling,
  waterfrontGangway,
} from './heroKit.ts';

export type IndustrialStructureType =
  | 'farm'
  | 'lumber_camp'
  | 'mine'
  | 'workshop'
  | 'warehouse'
  | 'factory'
  | 'granary'
  | 'forge'
  | 'power_plant'
  | 'recycling_center'
  | 'substation'
  | 'freight_depot'
  | 'parking_garage'
  | 'aqueduct'
  | 'quay'
  | 'wall'
  | 'gate';

const MUTED_GLASS = rgb('#86a2b4');
const MUTED_SOLAR = rgb('#36414c');
const SAGE_GLASS = rgb('#7fa39c');
const SLATE_BLUE = rgb('#4d6b88');
const MUTED_SAGE = rgb('#4f8a5a');
const MUTED_OCHRE = rgb('#b8923a');
const SIGN_NAVY = rgb('#2f4a7a');
const FURROW_SOIL = rgb('#7a5f3b');
const CROP_GOLD = rgb('#c49334');
const CROP_GREEN = rgb('#6c8f35');
const DARK_RECESS = rgb('#1c222a');
const COAL_DARK = rgb('#2d3138');
const ROCK_DARK = rgb('#6b6660');
const ROCK_MID = rgb('#86796a');
const ROCK_LIGHT = rgb('#a89270'); // keeps enough hue that the city roof grade leaves the ledges as rock
const ROCK_TURF = rgb('#6f8a48');
const ROCK_SEAM = rgb('#c9a45c');
const WARM_LANTERN = rgb('#fde68a');
const FORGE_EMBER = rgb('#ea580c');
/** Fired-clay, brown, moss and slate: pre-modern industry roofs, picked per lot so a district is not one orange. */
const OLD_ROOFS = [P.terracotta, rgb('#a94f37'), rgb('#9a6a48'), rgb('#6f8268'), rgb('#5d6b7c'), P.terracottaDark];


const GATE_ROADS = new Set<string>([
  'road',
  'pedestrian_street',
  'roundabout',
  'bridge',
  'toll_booth',
  'highway_ramp',
  'drawbridge',
  'gate',
]);

const WALL_NEIGHBORS = new Set<string>([
  'wall',
  'gate',
  'citadel',
  'barracks',
  'watchtower',
  'sea_fort',
]);

export function isOpenWaterSide(lot: Lot, localSide: number): boolean {
  const { f, tiles, tx, ty, w, h } = lot;
  const dirOf = (x: number, z: number): number => (z > 0 ? 0 : x > 0 ? 1 : z < 0 ? 2 : 3);
  const worldSide =
    localSide === 0
      ? dirOf(f.Vx, f.Vz)
      : localSide === 1
        ? dirOf(f.Ux, f.Uz)
        : localSide === 2
          ? dirOf(-f.Vx, -f.Vz)
          : dirOf(-f.Ux, -f.Uz);
  const at = (x: number, y: number): Tile | undefined => tiles[y]?.[x];
  if (worldSide === 0) {
    for (let i = 0; i < w; i++) {
      const nt = at(tx + i, ty + h);
      if (nt && isWaterTile(nt) && nt.structure === 'none') return true;
    }
  } else if (worldSide === 2) {
    for (let i = 0; i < w; i++) {
      const nt = at(tx + i, ty - 1);
      if (nt && isWaterTile(nt) && nt.structure === 'none') return true;
    }
  } else if (worldSide === 1) {
    for (let j = 0; j < h; j++) {
      const nt = at(tx + w, ty + j);
      if (nt && isWaterTile(nt) && nt.structure === 'none') return true;
    }
  } else {
    for (let j = 0; j < h; j++) {
      const nt = at(tx - 1, ty + j);
      if (nt && isWaterTile(nt) && nt.structure === 'none') return true;
    }
  }
  return false;
}

const BOAT_HULLS = [rgb('#e9e4d6'), rgb('#3f6f8c'), rgb('#b8503f'), rgb('#d9c48a')];

/** Small moored boat floating at the waterline, long axis along u (alongU) or v. */
export function mooredBoat(f: Lot['f'], u: number, v: number, alongU: boolean, seed: number, boarded: boolean): void {
  const s = f.b.s, m = f.b.m;
  const wy = WATER_Y - f.y0;
  const hull = BOAT_HULLS[Math.abs(seed) % BOAT_HULLS.length];
  const L = 0.17, W = 0.062;
  f.box(s, u, wy - 0.03, v, alongU ? L : W, 0.045, alongU ? W : L, shade(hull, 0.9), { top: hull });
  // bow wedge
  f.box(s, u + (alongU ? L * 0.5 : 0), wy - 0.03, v + (alongU ? 0 : L * 0.5), alongU ? 0.035 : W * 0.6, 0.04, alongU ? W * 0.6 : 0.035, shade(hull, 0.9), { top: hull });
  // inner deck + cabin
  f.box(s, u, wy + 0.013, v, alongU ? L * 0.8 : W * 0.7, 0.004, alongU ? W * 0.7 : L * 0.8, P.woodLight);
  f.box(s, u - (alongU ? 0.02 : 0), wy + 0.017, v - (alongU ? 0 : 0.02), alongU ? 0.06 : 0.042, 0.032, alongU ? 0.042 : 0.06, P.white, { top: boarded ? shade(P.white, 0.8) : P.red });
  f.box(f.b.g, u - (alongU ? 0.02 : 0), wy + 0.026, v - (alongU ? 0 : 0.02), alongU ? 0.064 : 0.03, 0.01, alongU ? 0.03 : 0.064, P.winDay);
  if (!boarded) f.box(m, u + (alongU ? 0.05 : 0), wy + 0.017, v + (alongU ? 0 : 0.05), 0.005, 0.07, 0.005, P.steelDark);
}

/** Stone planter box with a rounded shrub. */
function planter(f: Lot['f'], u: number, v: number, y: number, col: RGB, alongU = true): void {
  f.box(f.b.s, u, y, v, alongU ? 0.06 : 0.026, 0.02, alongU ? 0.026 : 0.06, col, { top: P.lawnDark });
  detail(f, () => f.ellipsoid(f.b.s, u, y + 0.03, v, alongU ? 0.026 : 0.014, 0.016, alongU ? 0.014 : 0.026, P.hedge, 6, 3));
}

/** Tiny promenade kiosk with striped awning roof, timber counter shelf, and steady night glow. */
function kiosk(f: Lot['f'], u: number, v: number, y: number, wall: RGB, roof: RGB, lit: number, boarded: boolean): void {
  f.box(f.b.s, u, y, v, 0.09, 0.05, 0.065, wall, { top: wall });
  f.box(f.b.g, u, y + 0.014, v + 0.0335, 0.06, 0.022, 0.004, boarded ? P.winDay : rgb('#4b5a68'), !boarded && lit > 0 ? { e: 2.75 } : {});
  f.hip(f.b.s, u, y + 0.05, v, 0.108, 0.082, 0.026, roof);
  detail(f, () => {
    f.box(f.b.s, u, y + 0.01, v + 0.039, 0.068, 0.005, 0.012, P.wood);
    f.cyl(f.b.m, u, y + 0.076, v, 0.005, 0.012, P.steelDark, 5);
  });
}


/** Red/white banded tapered smokestack (aviation-marked) with dark crown. */
export function bandedStack(f: Lot['f'], u: number, v: number, y: number, h: number, r: number, a: RGB, b: RGB): number {
  const n = 5;
  const taper = 0.72;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    const r0 = r * (1 - (1 - taper) * t0), r1 = r * (1 - (1 - taper) * t1);
    f.cyl(f.b.s, u, y + h * t0, v, r0, h / n + 0.0005, i % 2 === 0 ? a : b, 10, r1);
  }
  f.cyl(f.b.m, u, y + h, v, r * taper * 1.04, 0.012, P.steelDark, 10);
  return y + h + 0.012;
}

/**
 * Soft steam / smoke plume. The puffs sit at the stack mouth in the emissive batch, tagged with a loop phase
 * (`smoke.ts`): the chunk shader lifts them up and downwind and fades them out, so the plume streams instead of
 * hanging frozen. `r` is the puff radius at the mouth; `n` puffs share one rise cycle.
 */
export function plume(f: Lot['f'], u: number, y: number, v: number, r: number, n = 4, tint: RGB = rgb('#eceae6')): void {
  smokePuffs(f, u, y, v, r, Math.max(4, n + 1), tint, 6, 3);
}

/** Compact box truck / articulated lorry parked on a yard (cab + trailer). */
export function lorry(f: Lot['f'], u: number, v: number, y: number, alongU: boolean, body: RGB, cab: RGB): void {
  const L = 0.15, W = 0.045, H = 0.045;
  const s = f.b.s;
  const du = alongU ? 1 : 0, dv = alongU ? 0 : 1;
  f.box(s, u - du * L * 0.12, y + 0.008, v - dv * L * 0.12, alongU ? L * 0.74 : W, H, alongU ? W : L * 0.74, body, { top: shade(body, 1.08) });
  f.box(s, u + du * L * 0.42, y + 0.008, v + dv * L * 0.42, alongU ? L * 0.22 : W * 0.95, H * 0.8, alongU ? W * 0.95 : L * 0.22, cab);
  f.box(f.b.m, u, y + 0.002, v, alongU ? L : W * 0.7, 0.008, alongU ? W * 0.7 : L, P.steelDark);
}

/* ------------------------------------------------------------------------------------------ */
/* Yard and facade props (also used by civic.ts and utilityPlants.ts)                          */
/* Near-view only: every caller wraps them in detail(). None of them is emissive.              */
/* ------------------------------------------------------------------------------------------ */
const HAZARD_YELLOW = rgb('#e2b23a');
const HAZARD_BLACK = rgb('#2b2e33');
const TYRE = rgb('#25272b');
const PALLET_WOOD = rgb('#a9814f');
const STRAW = rgb('#d6b45a');

/** Wall ladder on the vertical plane with outward normal (nu, nv) through (cu, cv). */
export function propLadder(f: Frame, cu: number, cv: number, nu: number, nv: number, y0: number, y1: number, col: RGB, off = 0.006): void {
  const bat = f.b.m;
  const w = 0.011, t = 0.004;
  f.face(bat, cu, cv, nu, nv, -w - t, -w, y0, y1, col, 0, off);
  f.face(bat, cu, cv, nu, nv, w, w + t, y0, y1, col, 0, off);
  for (let y = y0 + 0.016; y < y1 - 0.006; y += 0.024) f.face(bat, cu, cv, nu, nv, -w, w, y, y + t, col, 0, off);
}

/** Alternating yellow / black warning stripes on a vertical face. */
export function propStripes(f: Frame, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, off = 0.002): void {
  const n = Math.max(2, Math.round((t1 - t0) / 0.022));
  const w = (t1 - t0) / n;
  for (let i = 0; i < n; i++) f.face(f.b.s, cu, cv, nu, nv, t0 + i * w, t0 + (i + 1) * w, y0, y1, i % 2 ? HAZARD_BLACK : HAZARD_YELLOW, 0, off);
}

/** Open hoop around a round silo, tank or column (outer faces only; match the drum's segment count). */
export function propHoop(f: Frame, u: number, v: number, y: number, r: number, h: number, col: RGB, seg = 12): void {
  const at = (i: number, yy: number): [number, number, number] => {
    const a = (i / seg) * Math.PI * 2;
    return [u + Math.cos(a) * r, yy, v + Math.sin(a) * r];
  };
  for (let i = 0; i < seg; i++) f.quad(f.b.m, at(i, y), at(i, y + h), at(i + 1, y + h), at(i + 1, y), col);
}

/** One upright drum / barrel with a paler lid. */
export function propBarrel(f: Frame, u: number, v: number, y: number, col: RGB, s = 1): void {
  f.cyl(f.b.s, u, y, v, 0.015 * s, 0.036 * s, col, 6, 0.015 * s, shade(col, 1.22));
}

/** Wooden pallet carrying one or two tiers of boxed goods or sacks. */
export function propPallet(f: Frame, u: number, v: number, y: number, load: RGB, tiers = 1): void {
  const s = f.b.s;
  f.box(s, u, y, v, 0.05, 0.008, 0.044, PALLET_WOOD);
  f.box(s, u, y + 0.008, v, 0.042, 0.022, 0.036, load, { top: shade(load, 1.12) });
  if (tiers > 1) f.box(s, u + 0.004, y + 0.03, v - 0.002, 0.028, 0.02, 0.028, shade(load, 0.88), { top: load });
}

/** Two-wheeled handcart with a load (pre-motor yards). */
export function propCart(f: Frame, u: number, v: number, y: number, wood: RGB, load: RGB): void {
  const s = f.b.s;
  f.box(s, u, y + 0.016, v, 0.062, 0.012, 0.036, wood);
  for (const side of [-1, 1]) f.box(s, u - 0.006, y, v + side * 0.022, 0.026, 0.028, 0.006, shade(wood, 0.6));
  f.box(s, u - 0.004, y + 0.028, v, 0.044, 0.018, 0.026, load, { top: shade(load, 1.1) });
  f.box(s, u + 0.048, y + 0.018, v, 0.036, 0.006, 0.008, shade(wood, 0.8));
}

/** Small farm tractor: big rear wheels, bonnet, glazed cab. Long axis along u (alongU) or v. */
export function propTractor(f: Frame, u: number, v: number, y: number, alongU: boolean, body: RGB): void {
  const bx = (a: number, c: number, yy: number, la: number, h: number, lc: number, col: RGB, bat = f.b.s): void =>
    f.box(bat, alongU ? u + a : u + c, y + yy, alongU ? v + c : v + a, alongU ? la : lc, h, alongU ? lc : la, col);
  for (const side of [-1, 1]) {
    bx(-0.024, side * 0.024, 0, 0.034, 0.034, 0.012, TYRE);
    bx(0.028, side * 0.019, 0, 0.02, 0.02, 0.01, TYRE);
  }
  bx(0.016, 0, 0.012, 0.044, 0.02, 0.022, body);
  bx(-0.022, 0, 0.02, 0.028, 0.026, 0.028, WIN_DAY, f.b.g);
  bx(-0.022, 0, 0.046, 0.034, 0.006, 0.032, body);
}

/** Fork-lift truck, forks toward +u (dir 1) or -u (dir -1). */
export function propForklift(f: Frame, u: number, v: number, y: number, dir: 1 | -1, body: RGB): void {
  const m = f.b.m;
  f.box(m, u, y + 0.006, v, 0.044, 0.024, 0.03, body);
  f.box(m, u - dir * 0.008, y + 0.03, v, 0.024, 0.024, 0.026, HAZARD_BLACK);
  f.box(m, u + dir * 0.027, y, v, 0.006, 0.062, 0.026, P.steelDark);
  f.box(m, u + dir * 0.042, y + 0.004, v, 0.022, 0.005, 0.022, P.steel);
}

/** Roof or terrace vent pipe with a conical cowl. */
export function propVent(f: Frame, u: number, v: number, y: number, col: RGB): void {
  f.cyl(f.b.m, u, y, v, 0.009, 0.028, col, 5);
  f.cyl(f.b.m, u, y + 0.028, v, 0.017, 0.01, shade(col, 0.8), 5, 0.004);
}

/** Pipe valve: short stem with a red hand wheel. */
export function propValve(f: Frame, u: number, v: number, y: number): void {
  f.box(f.b.m, u, y, v, 0.008, 0.014, 0.008, P.steelDark);
  f.cyl(f.b.m, u, y + 0.014, v, 0.015, 0.006, P.red, 6);
}

/** Post-and-rail guard along an axis-aligned line (u0,v0) -> (u1,v1). */
export function propRail(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, h = 0.024): void {
  const len = Math.abs(u1 - u0) + Math.abs(v1 - v0);
  const n = Math.max(1, Math.round(len / 0.07));
  for (let i = 0; i <= n; i++) f.box(f.b.m, u0 + ((u1 - u0) * i) / n, y, v0 + ((v1 - v0) * i) / n, 0.006, h, 0.006, col);
  f.box(f.b.m, (u0 + u1) / 2, y + h, (v0 + v1) / 2, Math.abs(u1 - u0) + 0.008, 0.005, Math.abs(v1 - v0) + 0.008, col);
}

/** Short posts guarding a doorway or a pipe. */
export function propBollards(f: Frame, pts: [number, number][], y: number, col: RGB): void {
  for (const [u, v] of pts) f.box(f.b.s, u, y, v, 0.012, 0.028, 0.012, col, { top: HAZARD_YELLOW });
}

/* ------------------------------------------------------------------------------------------ */
/* Wall fittings for working buildings (side and back walls). Near-view only, never emissive.  */
/* ------------------------------------------------------------------------------------------ */
const PANE = rgb('#3f586e');
const PANE_HI = rgb('#7f9bb0');

/** One wall of a rectangle: anchor at its middle, outward normal (nu, nv) and width. */
export interface WallRef {
  cu: number;
  cv: number;
  nu: number;
  nv: number;
  w: number;
}

/** Wall `d` of the rect (0 = +v street side, 1 = +u, 2 = -v, 3 = -u). Offsets `t` run along the face from its middle. */
export function wallRef(u0: number, v0: number, u1: number, v1: number, d: number): WallRef {
  if (d === 0) return { cu: (u0 + u1) / 2, cv: v1, nu: 0, nv: 1, w: u1 - u0 };
  if (d === 1) return { cu: u1, cv: (v0 + v1) / 2, nu: 1, nv: 0, w: v1 - v0 };
  if (d === 2) return { cu: (u0 + u1) / 2, cv: v0, nu: 0, nv: -1, w: u1 - u0 };
  return { cu: u0, cv: (v0 + v1) / 2, nu: -1, nv: 0, w: v1 - v0 };
}

/** A box standing `out` proud of a wall (its back is tucked 2 mm inside, so no face lies on the wall plane). */
export function wallBox(f: Frame, bat: Frame['b']['s'], r: WallRef, t: number, y: number, along: number, h: number, out: number, col: RGB, from = -0.002): void {
  const mid = from + out / 2;
  const u = r.cu + r.nv * t + r.nu * mid, v = r.cv - r.nu * t + r.nv * mid;
  f.box(bat, u, y, v, r.nv !== 0 ? along : out, h, r.nv !== 0 ? out : along, col);
}

/** Framed works window: pale surround, dark pane, a centre glazing bar, a lit upper light and a projecting sill. */
export function wallWindow(f: Frame, r: WallRef, t: number, y: number, w: number, h: number, frame: RGB, sill = true): void {
  detail(f, () => {
    const s = f.b.s;
    f.face(s, r.cu, r.cv, r.nu, r.nv, t - w / 2 - 0.006, t + w / 2 + 0.006, y - 0.004, y + h + 0.007, frame, 0, 0.0035);
    f.face(s, r.cu, r.cv, r.nu, r.nv, t - w / 2, t + w / 2, y, y + h * 0.66, PANE, 0, 0.0068);
    f.face(s, r.cu, r.cv, r.nu, r.nv, t - w / 2, t + w / 2, y + h * 0.66 + 0.003, y + h, PANE_HI, 0, 0.0068);
    f.face(s, r.cu, r.cv, r.nu, r.nv, t - 0.0022, t + 0.0022, y, y + h, frame, 0, 0.01);
    if (sill) wallBox(f, s, r, t, y - 0.01, w + 0.018, 0.007, 0.014, frame);
  });
}

/** `n` evenly spaced works windows across a wall, inside a margin at each end. */
export function wallWindows(f: Frame, r: WallRef, n: number, y: number, w: number, h: number, frame: RGB, margin = 0.04, sill = true): void {
  const span = r.w - margin * 2;
  for (let i = 0; i < n; i++) wallWindow(f, r, -span / 2 + ((i + 0.5) * span) / n, y, w, h, frame, sill);
}

/** A personnel door with surround, doorstep and a small flat canopy. */
export function wallDoor(f: Frame, r: WallRef, t: number, y: number, h: number, door: RGB, frame: RGB, canopy?: RGB): void {
  detail(f, () => {
    const s = f.b.s;
    f.face(s, r.cu, r.cv, r.nu, r.nv, t - 0.027, t + 0.027, y, y + h + 0.008, frame, 0, 0.0035);
    f.face(s, r.cu, r.cv, r.nu, r.nv, t - 0.02, t + 0.02, y, y + h, door, 0, 0.0068);
    wallBox(f, s, r, t, y, 0.064, 0.008, 0.026, frame);
    if (canopy) wallBox(f, s, r, t, y + h + 0.014, 0.076, 0.008, 0.036, canopy);
  });
}

/** Rain downpipe with its hopper head. */
export function wallDownpipe(f: Frame, r: WallRef, t: number, y0: number, y1: number, col: RGB): void {
  detail(f, () => {
    wallBox(f, f.b.m, r, t, y0, 0.009, y1 - y0 - 0.0085, 0.011, col); // top ends inside the hopper head
    wallBox(f, f.b.m, r, t, y1 - 0.016, 0.022, 0.014, 0.018, col);
  });
}

/** Louvred wall vent. */
export function wallVent(f: Frame, r: WallRef, t: number, y: number, w: number, h: number, frame: RGB): void {
  detail(f, () => {
    const s = f.b.s;
    f.face(s, r.cu, r.cv, r.nu, r.nv, t - w / 2 - 0.004, t + w / 2 + 0.004, y - 0.004, y + h + 0.004, frame, 0, 0.0035);
    for (let k = 0; k < 3; k++) f.face(s, r.cu, r.cv, r.nu, r.nv, t - w / 2, t + w / 2, y + (h * k) / 3 + 0.002, y + (h * (k + 1)) / 3 - 0.002, DARK_RECESS, 0, 0.0068);
  });
}

/** Extract duct climbing a wall, with a cowl above the eave. */
export function wallDuct(f: Frame, r: WallRef, t: number, y0: number, y1: number, col: RGB): void {
  detail(f, () => {
    wallBox(f, f.b.m, r, t, y0, 0.026, y1 - y0 + 0.011, 0.022, col); // top ends inside the cowl
    wallBox(f, f.b.m, r, t, y1, 0.038, 0.016, 0.032, shade(col, 0.75), -0.006);
  });
}

/** Horizontal service pipe along a wall on brackets, with a red valve wheel. */
export function wallPipe(f: Frame, r: WallRef, t0: number, t1: number, y: number, col: RGB): void {
  detail(f, () => {
    const m = f.b.m;
    wallBox(f, m, r, (t0 + t1) / 2, y, t1 - t0, 0.014, 0.014, col, 0.006);
    for (const t of [t0 + 0.012, t1 - 0.012]) wallBox(f, m, r, t, y - 0.012, 0.008, 0.012, 0.012, P.steelDark);
    wallBox(f, m, r, t0 + (t1 - t0) * 0.35, y + 0.012, 0.022, 0.014, 0.006, P.red, 0.01);
  });
}

/** Loading bay: framed roller door with slats and two rubber buffers. */
export function dockDoor(f: Frame, r: WallRef, t: number, y: number, w: number, h: number, frame: RGB, door: RGB): void {
  detail(f, () => {
    const s = f.b.s;
    f.face(s, r.cu, r.cv, r.nu, r.nv, t - w / 2 - 0.009, t + w / 2 + 0.009, y, y + h + 0.01, frame, 0, 0.0035);
    f.face(s, r.cu, r.cv, r.nu, r.nv, t - w / 2, t + w / 2, y, y + h, door, 0, 0.0068);
    for (let k = 1; k < 4; k++) f.face(s, r.cu, r.cv, r.nu, r.nv, t - w / 2, t + w / 2, y + (h * k) / 4, y + (h * k) / 4 + 0.004, shade(door, 0.68), 0, 0.01);
    for (const side of [-1, 1]) wallBox(f, s, r, t + side * (w / 2 + 0.01), y, 0.014, 0.028, 0.02, COAL_DARK, 0.002);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Yard fittings. Near-view only, never emissive.                                              */
/* ------------------------------------------------------------------------------------------ */
/** Round straw bale lying along u or v. */
export function propBale(f: Frame, u: number, v: number, y: number, alongU: boolean, col: RGB = STRAW): void {
  if (alongU) f.hcylU(f.b.s, u - 0.021, u + 0.021, v, y + 0.021, 0.022, col, 7, true);
  else f.hcylV(f.b.s, v - 0.021, v + 0.021, u, y + 0.021, 0.022, col, 7, true);
}

/** Plank drinking trough with water. */
export function propTrough(f: Frame, u: number, v: number, y: number, alongU: boolean, wood: RGB): void {
  const lu = alongU ? 0.075 : 0.03, lv = alongU ? 0.03 : 0.075;
  f.box(f.b.s, u, y, v, lu, 0.019, lv, wood);
  f.flat(f.b.s, u - lu / 2 + 0.006, v - lv / 2 + 0.006, u + lu / 2 - 0.006, v + lv / 2 - 0.006, y + 0.0215, P.water);
}

/** Cheap tapering fence or gate post (two triangles a face, four faces). */
export function propPost(f: Frame, u: number, v: number, y: number, h: number, col: RGB): void {
  f.cyl(f.b.s, u, y, v, 0.0072, h, col, 3, 0.0048);
}

/** Post-and-rail field fence along an axis-aligned line. */
export function propFenceRun(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, h = 0.034): void {
  const len = Math.abs(u1 - u0) + Math.abs(v1 - v0);
  if (len < 0.04) return;
  const n = Math.max(1, Math.min(7, Math.round(len / 0.17))); // capped, so a merged lot does not pay for its longer edges
  for (let i = 0; i <= n; i++) propPost(f, u0 + ((u1 - u0) * i) / n, v0 + ((v1 - v0) * i) / n, y, h, col);
  const alongU = Math.abs(u1 - u0) >= Math.abs(v1 - v0);
  f.box(f.b.s, (u0 + u1) / 2, y + h * 0.66, (v0 + v1) / 2, alongU ? len : 0.005, 0.005, alongU ? 0.005 : len, col);
}

/** Gate kiosk (hut, roof, window) with a striped barrier arm reaching along -u or +u. */
export function propGatehouse(f: Frame, u: number, v: number, y: number, dir: 1 | -1, wall: RGB, roof: RGB): void {
  f.box(f.b.s, u, y, v, 0.056, 0.062, 0.048, wall);
  f.box(f.b.s, u, y + 0.062, v, 0.072, 0.009, 0.062, roof);
  f.face(f.b.s, u, v + 0.024, 0, 1, -0.018, 0.018, y + 0.028, y + 0.052, PANE, 0, 0.003);
  const pu = u + dir * 0.042;
  f.box(f.b.m, pu, y, v, 0.012, 0.036, 0.012, P.steelDark);
  for (let i = 0; i < 4; i++) f.box(f.b.m, pu + dir * (0.018 + i * 0.026), y + 0.03, v, 0.026, 0.007, 0.007, i % 2 ? HAZARD_BLACK : HAZARD_YELLOW);
}

/** Open builder's skip heaped with offcuts. */
export function propSkip(f: Frame, u: number, v: number, y: number, body: RGB, load: RGB): void {
  f.box(f.b.m, u, y + 0.006, v, 0.072, 0.028, 0.044, body);
  f.box(f.b.s, u - 0.01, y + 0.034, v, 0.036, 0.014, 0.03, load);
  f.box(f.b.s, u + 0.018, y + 0.034, v + 0.002, 0.02, 0.009, 0.024, shade(load, 0.8));
}

/** A conical heap of loose material. */
export function propHeap(f: Frame, u: number, v: number, y: number, r: number, h: number, col: RGB): void {
  f.cyl(f.b.s, u, y, v, r, h, col, 7, r * 0.12, shade(col, 1.12));
}

/** Rack of gas bottles against a back rail. */
export function propGasRack(f: Frame, u: number, v: number, y: number, a: RGB, b: RGB): void {
  for (let k = 0; k < 3; k++) f.cyl(f.b.m, u + k * 0.021, y, v, 0.0085, 0.046, k === 1 ? a : b, 5, 0.005);
  f.box(f.b.m, u + 0.021, y + 0.03, v - 0.012, 0.062, 0.006, 0.006, P.steelDark);
}

/** A tidy stack of sawn timber or steel stock along u. */
export function propStock(f: Frame, u: number, v: number, y: number, len: number, col: RGB): void {
  f.box(f.b.s, u, y, v, len, 0.012, 0.044, col);
  f.box(f.b.s, u - len * 0.04, y + 0.012, v, len * 0.86, 0.012, 0.036, shade(col, 0.86));
  f.box(f.b.s, u + len * 0.05, y + 0.024, v - 0.002, len * 0.7, 0.01, 0.026, shade(col, 1.12));
}

/* ------------------------------------------------------------------------------------------ */
/* Yard dressing (used across the industry / utility files). Near-view only, never emissive.   */
/* Layering above a 0.008 pad: paint at +0.0045, planted beds are low kerbed boxes.            */
/* ------------------------------------------------------------------------------------------ */
const YARD_KERB = rgb('#d9d2c2');
const YARD_GRASS = rgb('#5f9a42');
const YARD_DRY = rgb('#8d7f52');
const SHRUBS = [rgb('#3f8a38'), rgb('#57a344'), rgb('#2f7438'), rgb('#76a83c')];
const BLOOMS = [rgb('#e0705a'), rgb('#e8b93c'), rgb('#b45fb0'), rgb('#e58aa8')];
const CRATES = [rgb('#c0563c'), rgb('#3c7ca8'), rgb('#d39a34'), rgb('#4f8c5c'), rgb('#b98a55')];
const PAINT_YELLOW = rgb('#e6b93e');
const PAINT_WHITE = rgb('#e4e1d6');

/** A small rounded bush (15 triangles). */
export function yardShrub(f: Frame, u: number, v: number, y: number, r: number, col: RGB): void {
  const s = f.b.s;
  const at = (i: number, k: number, yy: number): [number, number, number] => {
    const a = (i / 5) * Math.PI * 2 + 0.6;
    return [u + Math.cos(a) * r * k, yy, v + Math.sin(a) * r * k];
  };
  const mid = y + r * 0.8;
  const top: [number, number, number] = [u, y + r * 1.75, v];
  for (let i = 0; i < 5; i++) {
    f.quad(s, at(i, 0.6, y), at(i, 1, mid), at(i + 1, 1, mid), at(i + 1, 0.6, y), shade(col, 0.82));
    f.tri(s, at(i, 1, mid), top, at(i + 1, 1, mid), col);
  }
}

/** Painted rectangle on a yard or roof: `y` is the surface it lies on. */
export function yardPaint(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB): void {
  detail(f, () => f.flat(f.b.s, u0, v0, u1, v1, y + 0.0045, col));
}

/**
 * `n` strips up a sloping roof face whose eave line runs along u: thin ones read as corrugated-sheet seams, wide
 * ones as skylights (2 triangles each). The face runs from (vEave, yEave) to (vRidge, yRidge); t0..t1 is the part
 * of the slope covered, `wFrac` the share of each bay the strip fills.
 */
export function roofStrips(f: Frame, u0: number, u1: number, vEave: number, yEave: number, vRidge: number, yRidge: number, n: number, col: RGB, wFrac = 0.12, t0 = 0.04, t1 = 0.94): void {
  detail(f, () => {
    const bay = (u1 - u0) / n, w = bay * wFrac;
    const at = (u: number, t: number): [number, number, number] => [u, yEave + (yRidge - yEave) * t + 0.0045, vEave + (vRidge - vEave) * t];
    const front = vEave > vRidge;
    for (let i = 0; i < n; i++) {
      const a = u0 + bay * (i + 0.5) - w / 2, b = a + w;
      if (front) f.quad(f.b.s, at(a, t0), at(b, t0), at(b, t1), at(a, t1), col);
      else f.quad(f.b.s, at(b, t0), at(a, t0), at(a, t1), at(b, t1), col);
    }
  });
}

/** `n` horizontal bands across the same kind of roof face: tile or slate courses (2 triangles each). */
export function roofCourses(f: Frame, u0: number, u1: number, vEave: number, yEave: number, vRidge: number, yRidge: number, n: number, col: RGB): void {
  detail(f, () => {
    const at = (u: number, t: number): [number, number, number] => [u, yEave + (yRidge - yEave) * t + 0.0045, vEave + (vRidge - vEave) * t];
    const front = vEave > vRidge;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.62) / (n + 0.4), t2 = t + 0.34 / n;
      if (front) f.quad(f.b.s, at(u0, t), at(u1, t), at(u1, t2), at(u0, t2), col);
      else f.quad(f.b.s, at(u1, t), at(u0, t), at(u0, t2), at(u1, t2), col);
    }
  });
}

/** Kerbed planting bed with `shrubs` bushes spread along its long side. */
export function yardBed(lot: Lot, u0: number, v0: number, u1: number, v1: number, y: number, shrubs: number, salt: number): void {
  const f = lot.f;
  const dead = lot.abandoned || lot.damaged || lot.scorched;
  detail(f, () => {
    f.rbox(f.b.s, u0, v0, u1, v1, y, 0.012, weatherCol(lot, YARD_KERB), { top: weatherCol(lot, dead ? YARD_DRY : YARD_GRASS) });
    const alongU = u1 - u0 >= v1 - v0;
    const r = Math.min(0.033, (alongU ? v1 - v0 : u1 - u0) * 0.52);
    for (let i = 0; i < shrubs; i++) {
      const t = (i + 0.5) / shrubs;
      const h = lot.r(salt + i * 7);
      const col = dead ? YARD_DRY : h > 0.84 ? BLOOMS[Math.floor(lot.r(salt + i * 7 + 3) * BLOOMS.length) % BLOOMS.length] : SHRUBS[Math.floor(h * 4.7) % SHRUBS.length];
      yardShrub(f, alongU ? u0 + (u1 - u0) * t : (u0 + u1) / 2, alongU ? (v0 + v1) / 2 : v0 + (v1 - v0) * t, y + 0.012, r * (0.82 + lot.r(salt + i * 7 + 1) * 0.3), weatherCol(lot, col));
    }
  });
}

/** A short stack of coloured crates / drums-in-shrink-wrap (30 triangles). */
export function yardCrates(lot: Lot, u: number, v: number, y: number, salt: number): void {
  const f = lot.f;
  detail(f, () => {
    const c = (k: number): RGB => weatherCol(lot, CRATES[Math.floor(lot.r(salt + k) * CRATES.length) % CRATES.length]);
    const a = c(1), b = c(2), d = c(3);
    f.box(f.b.s, u - 0.022, y, v, 0.036, 0.03, 0.034, a, { top: shade(a, 1.12) });
    f.box(f.b.s, u + 0.02, y, v + 0.004, 0.034, 0.028, 0.032, b, { top: shade(b, 1.12) });
    f.box(f.b.s, u - 0.014, y + 0.03, v + 0.002, 0.026, 0.024, 0.026, d, { top: shade(d, 1.12) });
  });
}

/**
 * The street-front strip of an industrial lot: planted corners, sometimes a crate stack, and a painted lane line,
 * varied per lot so neighbouring yards do not match. `lite` (~24 triangles) is for very small models.
 */
export function yardDress(lot: Lot, lite = false, y = 0.008): void {
  const { f, hu, hv } = lot;
  const pickV = lot.r(901);
  const v0 = hv - 0.094, v1 = hv - 0.032;
  const paint = weatherCol(lot, pickV > 0.5 ? PAINT_YELLOW : PAINT_WHITE);
  const left = (): void => yardBed(lot, -hu + 0.034, v0, -hu * 0.6, v1, y, lite ? 1 : 2, 903);
  const right = (): void => yardBed(lot, hu * 0.6, v0, hu - 0.034, v1, y, lite ? 1 : 2, 929);
  if (lite) {
    if (pickV > 0.5) right();
    else left();
    yardPaint(f, -hu * 0.5, v0 - 0.022, hu * 0.5, v0 - 0.01, y, paint);
    return;
  }
  if (pickV < 0.34) {
    left();
    right();
    yardPaint(f, -hu * 0.58, v0 - 0.021, hu * 0.58, v0 - 0.009, y, paint);
  } else if (pickV < 0.67) {
    left();
    yardCrates(lot, hu * 0.76, hv - 0.066, y, 911);
    for (let i = 0; i < 4; i++) yardPaint(f, -hu * 0.34 + i * hu * 0.22, v0 - 0.008, -hu * 0.34 + i * hu * 0.22 + 0.014, v1, y, paint);
  } else {
    right();
    yardBed(lot, -hu + 0.036, v0, -hu * 0.22, v1, y, 3, 941);
    yardPaint(f, -hu * 0.1, v0 - 0.021, hu * 0.56, v0 - 0.009, y, paint);
  }
}

function buildFarm(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 47 + lot.ty * 13;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a48a54')), 0, 0.007);

  const variant = lot.t.variant > 0 ? lot.t.variant % 3 : Math.floor(r(1) * 3);
  // Crop fields on right half (leaving space at front-right corner for tree)
  const fU0 = 0.04, fU1 = hu - 0.06;
  const fV0 = -hv + 0.07, fV1 = hv - 0.14;
  const rows = Math.max(4, Math.round((fU1 - fU0) / 0.095));
  const stepU = (fU1 - fU0) / rows;
  const soilCol = wc(FURROW_SOIL);
  const cropCol = wc(variant === 1 ? CROP_GREEN : CROP_GOLD);
  for (let i = 0; i < rows; i++) {
    const cu = fU0 + (i + 0.5) * stepU;
    f.box(s, cu, 0.007, (fV0 + fV1) / 2, stepU * 0.62, 0.005, fV1 - fV0, soilCol);
    f.box(s, cu, 0.012, (fV0 + fV1) / 2, stepU * 0.42, 0.012, Math.max(0.04, fV1 - fV0 - 0.02), i % 2 ? shade(cropCol, 0.86) : cropCol);
  }
  // Low timber split-rail posts along field border
  for (const [pu, pv] of [
    [fU0 - 0.01, fV0 - 0.01],
    [fU1 + 0.01, fV0 - 0.01],
    [fU0 - 0.01, fV1 + 0.01],
    [fU1 + 0.01, fV1 + 0.01],
  ]) {
    f.box(s, pu, 0.007, pv, 0.014, 0.026, 0.014, wc(P.timber));
  }
  f.rbox(s, fU0 - 0.01, fV0 - 0.014, fU1 + 0.01, fV0 - 0.006, 0.022, 0.006, wc(P.woodLight));

  if (era >= 4 && variant === 2) {
    // Hydroponic greenhouse with muted sage-slate glass and steel arch ribs
    const ghU0 = -hu + 0.07, ghU1 = -0.02, ghV0 = -hv + 0.09, ghV1 = hv - 0.11;
    plinth(f, ghU0, ghV0, ghU1, ghV1, 0.007, 0.038, wc(P.concrete[1]), 0);
    f.barrelU(
      f.b.g,
      ghU0,
      ghU1,
      ghV0,
      ghV1,
      0.045,
      0.09,
      boarded ? rgb('#232a33') : wc(SAGE_GLASS),
      10,
      lit > 0 && !boarded ? 0.56 : 0,
      wc(P.steel)
    );
    const nRibs = Math.max(3, Math.round((ghU1 - ghU0) / 0.12) + 1);
    for (let i = 0; i < nRibs; i++) {
      const ru = ghU0 + 0.01 + (i / Math.max(1, nRibs - 1)) * Math.max(0.02, ghU1 - ghU0 - 0.02);
      barrelRibU(f, m, ru - 0.005, ru + 0.005, ghV0, ghV1, 0.045, 0.09, wc(P.steelDark), 10);
    }
    cargoCrates(f, (ghU0 + ghU1) / 2, hv - 0.065, 0.007, seed, { count: 2, scale: 0.6 });
  } else if (era <= 2) {
    // Ancient / Medieval stone-and-thatch homestead
    const u0 = -hu + 0.07, u1 = -0.02, v0 = -hv + 0.22, v1 = hv - 0.09;
    const topY = windowedBlock(
      f,
      u0,
      v0,
      u1,
      v1,
      0.007,
      1,
      {
        wall: wc(P.stucco[1]),
        trim: wc(P.timber),
        roof: wc(P.thatch),
        bayW: 0.16,
        lit,
        boarded,
        cornice: false,
        parapet: false,
      },
      seed
    );
    pitchedRoof(f, u0, v0, u1, v1, topY, 0.085, wc(P.thatch), {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.02,
      trim: wc(P.timber),
      gableWall: wc(P.stucco[1]),
      chimney: { u: u0 + 0.06, v: v0 + 0.06, col: wc(P.limestone[3]) },
    });
    // Stone threshing bin + hay rolls
    f.cyl(s, -hu + 0.14, 0.007, -hv + 0.12, 0.055, 0.12, wc(P.limestone[1]), 8);
    f.cyl(s, -hu + 0.14, 0.127, -hv + 0.12, 0.062, 0.06, wc(P.thatch), 8, 0.006);
    f.hcylU(s, -0.14, -0.04, -hv + 0.11, 0.025, 0.018, wc(P.thatch), 6, true);
  } else if (era === 3 && variant === 1) {
    // Windmill + stone farmhouse
    const wu = -hu + 0.21, wv = -hv + 0.20;
    f.cyl(s, wu, 0.007, wv, 0.112, 0.025, wc(P.limestone[3]), 8);
    f.cyl(s, wu, 0.032, wv, 0.098, 0.21, wc(P.limestone[1]), 8, 0.068);
    f.cyl(s, wu, 0.242, wv, 0.074, 0.075, wc(P.terracottaDark), 8, 0.006);
    // Horizontal hub shaft anchored to tower (4-arm wooden lattice & canvas sails animated by KineticInfra3D)
    f.hcylV(m, wv + 0.04, wv + 0.114, wu, 0.215, 0.012, wc(P.timber), 6, true);

    const fu0 = -hu + 0.07, fu1 = -0.02, fv0 = 0.04, fv1 = hv - 0.08;
    const fTop = windowedBlock(
      f,
      fu0,
      fv0,
      fu1,
      fv1,
      0.007,
      1,
      {
        wall: wc(P.stucco[1]),
        trim: wc(P.timber),
        roof: wc(P.terracotta),
        bayW: 0.16,
        lit,
        boarded,
        cornice: false,
        parapet: false,
      },
      seed + 3
    );
    pitchedRoof(f, fu0, fv0, fu1, fv1, fTop, 0.08, wc(P.terracotta), {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.018,
      trim: wc(P.timber),
      gableWall: wc(P.stucco[1]),
      chimney: true,
    });
  } else {
    // Classic timber-trimmed red barn + banded feed silo
    const bx0 = -hu + 0.07, bx1 = -0.02, bv0 = -hv + 0.17, bv1 = hv - 0.08;
    const bh = FLOOR_H * 1.35;
    const bBase = plinth(f, bx0, bv0, bx1, bv1, 0.007, 0.022, wc(P.limestone[2]), 0.004);
    f.rbox(s, bx0, bv0, bx1, bv1, bBase, bh, wc(P.red), { top: wc(P.slateDark) });
    pitchedRoof(f, bx0, bv0, bx1, bv1, bBase + bh, 0.105, wc(P.slateDark), {
      kind: 'clipped_gable',
      ridgeU: false,
      overhang: 0.02,
      trim: wc(P.white),
      gableWall: wc(P.red),
      dormers: 1,
      lit: boarded ? 0 : lit,
      seed,
    });
    // Framed white-trimmed barn door (separated offsets for zero Z-fighting)
    const dm = (bx0 + bx1) / 2;
    f.face(s, dm, bv1, 0, 1, -0.068, 0.068, bBase, bBase + bh * 0.72, wc(P.white), 0, 0.003);
    f.face(s, dm, bv1, 0, 1, -0.056, 0.056, bBase, bBase + bh * 0.65, wc(P.door), 0, 0.006);
    detail(f, () => {
      // Z-braced double doors, a hay loft hatch under a hoist beam, and stall windows down the field side
      const top = bBase + bh * 0.65;
      for (const [a, b] of [[-0.056, -0.004], [0.004, 0.056]]) {
        const q = (t: number, y: number): [number, number, number] => [dm + t, y, bv1 + 0.0095];
        f.quad(s, q(a, bBase + 0.004), q(a + 0.01, bBase + 0.004), q(b, top - 0.006), q(b - 0.01, top - 0.006), wc(P.white));
      }
      f.face(s, dm, bv1, 0, 1, -0.003, 0.003, bBase, top, wc(P.white), 0, 0.0125);
      f.face(s, dm, bv1, 0, 1, -0.03, 0.03, bBase + bh * 0.8, bBase + bh + 0.028, wc(P.white), 0, 0.003);
      f.face(s, dm, bv1, 0, 1, -0.022, 0.022, bBase + bh * 0.84, bBase + bh + 0.022, wc(P.door), 0, 0.0068);
      f.box(s, dm, bBase + bh + 0.034, bv1 + 0.02, 0.012, 0.012, 0.044, wc(P.timber));
      const side = wallRef(bx0, bv0, bx1, bv1, 1);
      wallWindows(f, side, 3, bBase + bh * 0.36, 0.034, 0.038, wc(P.white), 0.05);
      wallDownpipe(f, side, side.w / 2 - 0.012, bBase, bBase + bh, wc(P.steelDark));
    });
    // Feed silo with steel hoops + chute bridge
    const su = -hu + 0.14, sv = bv0 - 0.05;
    f.cyl(s, su, 0.007, sv, 0.068, 0.23, wc(P.concrete[2]), 10);
    f.cyl(m, su, 0.09, sv, 0.071, 0.006, P.steelDark, 10);
    f.cyl(m, su, 0.17, sv, 0.071, 0.006, P.steelDark, 10);
    f.dome(m, su, 0.237, sv, 0.068, wc(P.steel), 10, 3, 0.95);
    f.rbox(m, su - 0.015, sv, su + 0.015, bv0 + 0.02, 0.17, 0.024, wc(P.steel));
    detail(f, () => propLadder(f, su - 0.068, sv, -1, 0, 0.012, 0.232, wc(P.steelDark)));
  }

  if (!boarded) {
    detail(f, () => {
      const yardV = hv - 0.07;
      if (!(era >= 4 && variant === 2)) {
        // scarecrow standing in a furrow between two crop rows
        const cu = fU0 + stepU * (1 + Math.floor(r(630) * (rows - 1)));
        const cv = fV0 + (fV1 - fV0) * (0.3 + r(631) * 0.4);
        f.box(s, cu, 0.007, cv, 0.01, 0.07, 0.01, wc(P.timber));
        f.box(s, cu, 0.054, cv, 0.056, 0.013, 0.015, wc(r(632) < 0.5 ? P.red : SLATE_BLUE));
        f.box(s, cu, 0.077, cv, 0.02, 0.018, 0.02, wc(STRAW));
      }
      if (era <= 2) {
        // round hay bales and a plank water trough
        for (const bu of [0.11, 0.165]) f.hcylV(s, yardV - 0.018, yardV + 0.018, bu, 0.029, 0.022, wc(STRAW), 7, true);
        f.box(s, 0.25, 0.007, yardV, 0.062, 0.018, 0.026, wc(P.wood), { top: wc(P.water) });
      } else {
        propTractor(f, 0.13, yardV, 0.007, true, wc(era === 3 ? P.red : r(633) < 0.5 ? CROP_GREEN : MUTED_OCHRE));
        if (hu > 0.6) {
          for (const bu of [0.27, 0.33]) f.box(s, bu, 0.007, yardV, 0.05, 0.03, 0.036, wc(STRAW), { top: wc(CROP_GOLD) });
          f.box(s, 0.3, 0.037, yardV, 0.05, 0.028, 0.034, wc(STRAW));
        }
      }
    });
  }

  detail(f, () => {
    // post-and-rail stock fence round the holding, open at the farm gate
    const rail = wc(era <= 2 ? P.wood : P.woodLight);
    const e = 0.035;
    propFenceRun(f, -hu + e, -hv + e, hu - e, -hv + e, 0.007, rail);
    propFenceRun(f, hu - e, -hv + e + 0.14, hu - e, hv - e - 0.16, 0.007, rail);
    propFenceRun(f, -hu + e, -hv + e + 0.14, -hu + e, hv - e, 0.007, rail);
    propFenceRun(f, 0.19, hv - 0.026, hu - 0.17, hv - 0.026, 0.007, rail);
    for (const pu of [-0.2, -0.05]) f.box(s, pu, 0.007, hv - 0.026, 0.016, 0.046, 0.016, wc(P.timber));
    if (!boarded && era >= 3) {
      // round bales by the gate and a water trough for the yard
      propBale(f, -hu + 0.1, hv - 0.05, 0.007, true, wc(STRAW));
      propBale(f, -hu + 0.155, hv - 0.048, 0.007, true, wc(CROP_GOLD));
      if (!(era >= 4 && variant === 2)) propTrough(f, -0.11, -hv + 0.1, 0.007, true, wc(P.wood));
    }
  });

  if (!boarded && variant !== 2) {
    f.tree(hu - 0.095, hv - 0.09, 0.44, r(9), false, 0.007);
  }
}

function buildLumberCamp(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c6239')), 0, 0.008);

  // Open sawmill carriage shed with perimeter header beams
  const su0 = -hu + 0.07, su1 = 0.06, sv0 = -hv + 0.08, sv1 = 0.08;
  const um = (su0 + su1) / 2, vm = (sv0 + sv1) / 2;
  const postCol = wc(era >= 4 ? P.steelDark : P.timber);
  const deckCol = wc(era >= 4 ? P.concrete[2] : P.wood);
  f.rbox(s, su0, sv0, su1, sv1, 0.008, 0.04, deckCol);
  for (const [pu, pv] of [
    [su0 + 0.018, sv0 + 0.018],
    [su1 - 0.018, sv0 + 0.018],
    [su0 + 0.018, sv1 - 0.018],
    [su1 - 0.018, sv1 - 0.018],
  ]) {
    f.box(s, pu, 0.048, pv, 0.022, 0.11, 0.022, postCol);
  }
  // Continuous eave header beams carrying roof
  f.rbox(s, su0 + 0.006, sv1 - 0.027, su1 - 0.006, sv1 - 0.009, 0.144, 0.014, postCol);
  f.rbox(s, su0 + 0.006, sv0 + 0.009, su1 - 0.006, sv0 + 0.027, 0.144, 0.014, postCol);
  f.rbox(s, su0 + 0.009, sv0 + 0.027, su0 + 0.027, sv1 - 0.027, 0.144, 0.014, postCol);
  f.rbox(s, su1 - 0.027, sv0 + 0.027, su1 - 0.009, sv1 - 0.027, 0.144, 0.014, postCol);

  pitchedRoof(f, su0, sv0, su1, sv1, 0.158, 0.09, wc(era >= 4 ? P.slate : P.terracottaDark), {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.022,
    trim: wc(P.timber),
    gableWall: wc(P.wood),
  });

  // Grounded circular saw housing + vertical disc blade + log carriage
  f.box(m, um, 0.048, vm, 0.056, 0.028, 0.034, wc(P.steelDark));
  f.box(m, um, 0.056, vm, 0.008, 0.068, 0.068, wc(P.steel));
  f.rbox(m, su0 + 0.03, vm - 0.04, su1 - 0.03, vm - 0.03, 0.048, 0.007, P.steel);
  f.hcylU(s, su0 + 0.04, su1 - 0.04, vm - 0.02, 0.072, 0.019, wc(P.timber), 7, true);

  // Lantern anchored directly under front header beam (steady incandescent e = 2.82)
  if (lit > 0 && !boarded) {
    f.box(m, um, 0.132, sv1 - 0.018, 0.012, 0.012, 0.012, P.steelDark);
    f.box(f.b.e, um, 0.118, sv1 - 0.018, 0.024, 0.015, 0.024, WARM_LANTERN, { e: 2.82 });
  }

  // Era 4-5 sawdust cyclone & duct pipe
  const chipU = -hu + 0.14, chipV = hv - 0.15;
  if (era >= 4) {
    for (const [lu, lv] of [
      [-0.028, -0.028],
      [0.028, -0.028],
      [-0.028, 0.028],
      [0.028, 0.028],
    ]) {
      f.box(m, chipU + lu, 0.008, chipV + lv, 0.009, 0.075, 0.009, P.steelDark);
    }
    f.cyl(m, chipU, 0.083, chipV, 0.012, 0.035, P.steel, 8, 0.044);
    f.cyl(m, chipU, 0.118, chipV, 0.044, 0.045, P.steel, 8);
    f.hcylV(m, sv1 - 0.02, chipV, chipU, 0.15, 0.014, P.steel, 6, true);
  }

  // Stacked log pyramid on cradle skids
  const logU0 = 0.12, logU1 = hu - 0.07;
  f.rbox(s, logU0 + 0.02, -hv + 0.11, logU0 + 0.04, -hv + 0.29, 0.008, 0.009, wc(P.wood));
  f.rbox(s, logU1 - 0.04, -hv + 0.11, logU1 - 0.02, -hv + 0.29, 0.008, 0.009, wc(P.wood));
  for (let row = 0; row < 3; row++) {
    f.hcylU(s, logU0, logU1, -hv + 0.14 + row * 0.054, 0.041, 0.024, wc(P.timber), 7, true);
  }
  f.hcylU(s, logU0, logU1, -hv + 0.167, 0.080, 0.024, wc(P.timber), 7, true);
  f.hcylU(s, logU0, logU1, -hv + 0.221, 0.080, 0.024, wc(P.timber), 7, true);

  // Stickered milled-lumber pile
  const lumU0 = 0.04, lumU1 = 0.24, lumV0 = 0.14, lumV1 = hv - 0.12;
  if (lumU1 < hu - 0.22 && lumV1 > lumV0 + 0.04) {
    f.rbox(s, lumU0, lumV0, lumU1, lumV1, 0.008, 0.022, wc(P.woodLight));
    f.rbox(s, lumU0 + 0.02, lumV0 + 0.01, lumU1 - 0.02, lumV1 - 0.01, 0.030, 0.007, wc(P.timber));
    f.rbox(s, lumU0, lumV0, lumU1, lumV1, 0.037, 0.020, wc(P.woodLight));
  }

  // Sawdust cone separated cleanly from conifer tree
  f.cyl(s, chipU, 0.008, chipV, 0.082, 0.068, wc(rgb('#d4a359')), 8, 0.006);
  detail(f, () => {
    // fresh stumps with an axe, resin barrels and a saw-buck with a log on it
    const eu = hu - 0.12;
    for (const [pu, pv] of [[eu, -0.04], [eu - 0.06, 0.1]]) f.cyl(s, pu, 0.008, pv, 0.025, 0.022, wc(P.timber), 6, 0.021, wc(P.woodLight));
    if (boarded) return;
    f.box(s, eu, 0.03, -0.04, 0.008, 0.036, 0.008, wc(P.woodLight));
    f.box(m, eu + 0.01, 0.056, -0.04, 0.024, 0.012, 0.009, P.steel);
    propBarrel(f, 0.1, -0.02, 0.008, wc(P.copperDark));
    propBarrel(f, 0.11, 0.02, 0.008, wc(P.timber));
    const sbV = hv - 0.07;
    for (const bu of [-0.04, 0.04]) f.box(s, bu, 0.008, sbV, 0.012, 0.028, 0.04, wc(P.wood));
    f.hcylU(s, -0.07, 0.07, sbV, 0.052, 0.016, wc(P.timber), 6, true);
  });
  detail(f, () => {
    // shingle courses on the saw shed, a yard fence, a log wagon and stacked planks by the gate
    roofCourses(f, su0, su1, sv1 + 0.022, 0.172, vm, 0.262, 4, wc(shade(era >= 4 ? P.slate : P.terracottaDark, 1.22)));
    const post = wc(P.timber);
    propFenceRun(f, -hu + 0.035, -hv + 0.035, -hu + 0.035, hv - 0.035, 0.008, post);
    propFenceRun(f, -hu + 0.035, -hv + 0.035, hu - 0.035, -hv + 0.035, 0.008, post);
    propFenceRun(f, hu - 0.035, -hv + 0.1, hu - 0.035, 0.16, 0.008, post);
    if (!boarded) {
      propStock(f, -0.18, hv - 0.07, 0.008, 0.2, wc(P.woodLight));
      propStock(f, -0.2, 0.2, 0.008, 0.16, wc(shade(P.woodLight, 0.92)));
    }
  });
  if (!boarded) {
    f.tree(hu - 0.10, hv - 0.10, 0.45, r(3), true, 0.008);
  }
}

function buildMine(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 59 + lot.ty * 19;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.gravel), 0, 0.008);

  // Stratified quarry rock bluff at rear (-v): brown-grey strata with scrubby turf on the top bench
  f.rbox(s, -hu + 0.05, -hv + 0.04, hu - 0.05, 0.02, 0.008, 0.14, wc(ROCK_DARK), { top: wc(ROCK_LIGHT) });
  f.rbox(s, -hu + 0.09, -hv + 0.07, hu - 0.09, -0.02, 0.148, 0.11, wc(ROCK_MID), { top: wc(ROCK_LIGHT) });
  f.rbox(s, -hu + 0.14, -hv + 0.10, hu - 0.16, -0.07, 0.258, 0.085, wc(ROCK_DARK), { top: wc(ROCK_TURF) });
  f.rbox(s, -hu + 0.08, -0.06, -hu + 0.20, 0.04, 0.008, 0.18, wc(shade(ROCK_MID, 0.9)), { top: wc(ROCK_LIGHT) });
  detail(f, () => {
    // broken rock along each bench edge, a pale ore seam in the face and scrub on top
    const lumps: [number, number, number, number][] = [
      [-0.3, -0.01, 0.148, 0.042], [-0.18, -0.005, 0.148, 0.028], [0.17, -0.008, 0.148, 0.036], [0.31, -0.02, 0.148, 0.046],
      [-0.22, -0.09, 0.258, 0.032], [0.2, -0.085, 0.258, 0.04],
      [-0.05, -0.33, 0.343, 0.036],
      [0.36, 0.06, 0.008, 0.04], [-0.22, 0.07, 0.008, 0.03],
    ];
    lumps.forEach(([bu, bv, by, br], i) => {
      const col = wc(i % 3 === 0 ? ROCK_LIGHT : i % 3 === 1 ? ROCK_MID : ROCK_DARK);
      f.cyl(s, bu * (hu / 0.5), by, bv * (hv / 0.5), br, br * (0.8 + lot.r(940 + i) * 0.5), col, 5, br * 0.15, shade(col, 1.12));
    });
    for (const [t0, t1, y] of [[-0.34, -0.12, 0.07], [0.1, 0.36, 0.085], [-0.28, 0.02, 0.19]] as const) {
      f.face(s, 0, y > 0.148 ? -0.02 : 0.02, 0, 1, t0, t1, y, y + 0.012, wc(era <= 2 ? P.copperDark : ROCK_SEAM), 0, 0.004);
    }
    for (const [gu, gv] of [[-0.24, -0.3], [0.14, -0.34], [0.27, -0.3]]) yardShrub(f, gu * (hu / 0.5), gv * (hv / 0.5), 0.343, 0.024, wc(SHRUBS[2]));
  });

  // Recessed timber-braced adit portal
  const timb = wc(P.timber);
  f.box(s, -0.078, 0.008, 0.024, 0.028, 0.125, 0.038, timb);
  f.box(s, 0.078, 0.008, 0.024, 0.028, 0.125, 0.038, timb);
  f.box(s, 0, 0.133, 0.024, 0.20, 0.026, 0.042, timb);
  f.face(s, 0, 0.02, 0, 1, -0.062, 0.062, 0.008, 0.133, DARK_RECESS, 0, 0.003);
  if (lit > 0 && !boarded) {
    f.box(m, 0, 0.122, 0.040, 0.012, 0.011, 0.012, P.steelDark);
    f.box(f.b.e, 0, 0.108, 0.040, 0.022, 0.014, 0.020, WARM_LANTERN, { e: 2.82 });
  }

  // Headframe & winding shed
  const hx = hu * 0.34, hz = hv * 0.34;
  f.rbox(s, hx - 0.095, hz - 0.065, hx + 0.095, hz + 0.065, 0.008, 0.016, wc(P.concrete[2]));
  if (era <= 2) {
    // Timber A-frame hoist tower
    for (const [du, dv] of [
      [-0.065, -0.04],
      [0.065, -0.04],
      [-0.065, 0.04],
      [0.065, 0.04],
    ]) {
      f.box(s, hx + du, 0.024, hz + dv, 0.022, 0.25, 0.022, timb);
    }
    f.box(s, hx, 0.16, hz, 0.15, 0.018, 0.095, timb);
    f.box(s, hx, 0.274, hz, 0.16, 0.022, 0.10, timb);
    f.hcylV(s, hz - 0.025, hz + 0.025, hx, 0.29, 0.036, wc(P.woodLight), 8, true);
  } else {
    // Steel lattice headframe + vertical sheave wheel (cylinder along v so wheel sits in u-y vertical plane)
    for (const [du, dv] of [
      [-0.068, -0.042],
      [0.068, -0.042],
      [-0.068, 0.042],
      [0.068, 0.042],
    ]) {
      f.box(m, hx + du, 0.024, hz + dv, 0.018, 0.31, 0.018, wc(P.steelDark));
    }
    f.box(m, hx, 0.18, hz, 0.15, 0.014, 0.098, wc(P.steel));
    f.box(m, hx, 0.334, hz, 0.16, 0.02, 0.102, wc(P.steel));
    // Pillow-block supports + vertical sheave wheel
    f.box(m, hx, 0.354, hz - 0.022, 0.03, 0.02, 0.014, P.steelDark);
    f.box(m, hx, 0.354, hz + 0.022, 0.03, 0.02, 0.014, P.steelDark);
    f.hcylV(m, hz - 0.012, hz + 0.012, hx, 0.362, 0.052, wc(P.yellow), 12, true);
    f.hcylV(m, hz - 0.026, hz + 0.026, hx, 0.362, 0.014, P.steelDark, 8, true);
  }

  // Hoist / crusher shed on rear-right flank
  const whU0 = hx - 0.08, whU1 = Math.min(hu - 0.06, hx + 0.09);
  const whV0 = hv - 0.18, whV1 = hv - 0.07;
  if (whU1 - whU0 >= 0.12 && whV1 - whV0 >= 0.08) {
    f.rbox(s, whU0, whV0, whU1, whV1, 0.008, 0.09, wc(era <= 2 ? P.wood : P.concrete[2]));
    pitchedRoof(f, whU0, whV0, whU1, whV1, 0.098, 0.045, wc(era <= 2 ? P.terracottaDark : P.slateDark), {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.012,
      trim: wc(era <= 2 ? P.timber : P.steelDark),
      gableWall: wc(era <= 2 ? P.wood : P.concrete[2]),
    });
  }

  // Timber crossties, twin steel rails & ore cart
  for (let tv = 0.06; tv <= hv - 0.09; tv += 0.075) {
    f.box(s, 0, 0.008, tv, 0.085, 0.005, 0.016, timb);
  }
  f.rbox(m, -0.034, 0.04, -0.024, hv - 0.08, 0.013, 0.008, P.steel);
  f.rbox(m, 0.024, 0.04, 0.034, hv - 0.08, 0.013, 0.008, P.steel);
  f.box(m, 0, 0.013, hv - 0.075, 0.08, 0.024, 0.014, P.steelDark);
  // Ore cart
  f.box(m, 0, 0.021, 0.22, 0.068, 0.042, 0.086, wc(P.steelDark));
  f.box(s, 0, 0.063, 0.22, 0.052, 0.018, 0.066, wc(P.gold));

  // Elevated ore hopper bin on -u/+v yard + crates
  const hopU = -hu + 0.15, hopV = hv - 0.16;
  for (const [du, dv] of [
    [-0.04, -0.04],
    [0.04, -0.04],
    [-0.04, 0.04],
    [0.04, 0.04],
  ]) {
    f.box(m, hopU + du, 0.008, hopV + dv, 0.012, 0.065, 0.012, wc(P.steelDark));
  }
  f.box(s, hopU, 0.073, hopV, 0.11, 0.065, 0.11, wc(era <= 2 ? P.timber : P.slate));
  cargoCrates(f, -hu + 0.14, hv - 0.065, 0.008, seed, { count: 2, scale: 0.62 });
  detail(f, () => {
    // spoil and ore heaps beside the track
    f.cyl(s, -0.17, 0.008, 0.13, 0.052, 0.044, wc(COAL_DARK), 7, 0.005);
    f.cyl(s, -0.22, 0.008, 0.2, 0.036, 0.028, wc(P.slate), 7, 0.004);
    if (!boarded) {
      propBarrel(f, hu - 0.1, 0.19, 0.008, wc(P.timber));
      propBarrel(f, hu - 0.1, 0.23, 0.008, wc(era <= 2 ? P.wood : P.red));
    }
    // chain-link boundary at the sides of the pit head, with the site gate to the road
    const post = wc(P.timber);
    propFenceRun(f, -hu + 0.035, 0.07, -hu + 0.035, hv - 0.035, 0.008, post);
    propFenceRun(f, hu - 0.035, 0.07, hu - 0.035, hv - 0.035, 0.008, post);
    propFenceRun(f, -hu + 0.035, hv - 0.026, -0.1, hv - 0.026, 0.008, post);
    propFenceRun(f, 0.1, hv - 0.026, hu - 0.035, hv - 0.026, 0.008, post);
    if (era <= 2) {
      // spare pit props stacked by the bluff
      for (const pv of [0.075, 0.105]) f.hcylU(s, hu - 0.2, hu - 0.07, pv, 0.022, 0.014, wc(P.woodLight), 5, true);
    } else {
      propLadder(f, hx, hz + 0.051, 0, 1, 0.03, 0.334, P.steel, 0.002);
      propStripes(f, 0, 0.045, 0, 1, -0.095, 0.095, 0.139, 0.153);
      // inclined headframe backstay braces & hoist cables down to winding shed + steel ore chute
      const cabV = Math.min(hv - 0.12, hz + 0.14);
      for (const du of [-0.042, 0.042]) {
        f.quad(m, [hx + du - 0.006, 0.334, hz + 0.042], [hx + du + 0.006, 0.334, hz + 0.042], [hx + du + 0.006, 0.085, cabV], [hx + du - 0.006, 0.085, cabV], wc(P.steelDark));
      }
      f.quad(m, [hx - 0.003, 0.362, hz + 0.012], [hx + 0.003, 0.362, hz + 0.012], [hx + 0.003, 0.095, cabV], [hx - 0.003, 0.095, cabV], P.steel);
      f.box(m, hopU + 0.045, 0.048, hopV, 0.038, 0.02, 0.046, wc(P.steelDark));
    }
  });
}

function buildWorkshop(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 71 + lot.ty;

  const deckY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.paving),
    curb: wc(P.limestone[1]),
  });

  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.07, v1 = hv - 0.15;
  const wall = wc(era <= 2 ? P.stucco[1] : era === 3 ? pick(P.bricks, r(1)) : P.concrete[2]);
  const trim = wc(era <= 2 ? P.timber : P.limestone[2]);
  const roof = wc(era <= 3 ? pick(OLD_ROOFS, r(904)) : P.slate);

  const rk = r(7);
  const topY = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    deckY,
    era === 1 ? 1 : 2,
    {
      wall,
      trim,
      roof: era >= 4 ? wc(P.flatRoof[0]) : roof,
      bayW: 0.16,
      lit,
      boarded,
      cornice: era >= 4,
      parapet: era >= 4 && (rk < 0.28 || rk >= 0.80),
      clutter: false,
      blind: [0],
    },
    seed
  );

  // Front (+v) artisan double bay door with projecting frame (blind:[0] prevents window overlap)
  const doorCol = wc(era <= 2 ? P.timber : P.steelDark);
  f.box(s, -0.088, deckY, v1 + 0.004, 0.016, 0.105, 0.008, trim);
  f.box(s, 0.088, deckY, v1 + 0.004, 0.016, 0.105, 0.008, trim);
  f.box(s, 0, deckY + 0.105, v1 + 0.005, 0.192, 0.018, 0.01, trim);
  f.face(s, 0, v1, 0, 1, -0.078, 0.078, deckY, deckY + 0.104, doorCol, 0, 0.005);
  if (!boarded) {
    awning(f, 0, -0.105, 0.105, v1, deckY + 0.125, 0.042, wc(era <= 2 ? P.terracottaDark : P.steelDark));
  }
  // Flanking front windows clear of central bay (smoked dark glass by day, steady 2.65 glow at night)
  const span = u1 - u0;
  if (span >= 0.42) {
    const winE = lit > 0 && !boarded ? 2.65 : 0;
    const wBat = winE > 0 ? f.b.g : s;
    for (const wu of [u0 + 0.08, u1 - 0.08]) {
      f.face(wBat, wu, v1, 0, 1, -0.032, 0.032, deckY + 0.034, deckY + 0.095, WIN_DAY, winE, 0.004);
      if (era >= 2) {
        f.face(wBat, wu, v1, 0, 1, -0.032, 0.032, deckY + FLOOR_H + 0.025, deckY + FLOOR_H + 0.09, WIN_DAY, winE, 0.004);
      }
    }
  }

  const vm = (v0 + v1) / 2;
  if (era <= 3) {
    if (rk < 0.38) {
      pitchedRoof(f, u0, v0, u1, v1, topY, 0.105, roof, {
        kind: 'gable',
        ridgeU: true,
        overhang: 0.022,
        gableWall: wall,
        trim,
        dormers: era >= 2 ? 1 : 0,
        lit: boarded ? 0 : lit,
        seed,
        chimney: { u: u0 + 0.08, v: v0 + 0.07, col: wc(P.bricks[0]) },
      });
      roofCourses(f, u0, u1, v1 + 0.022, topY + 0.014, vm, topY + 0.119, 4, shade(roof, 0.86));
    } else if (rk < 0.70) {
      pitchedRoof(f, u0, v0, u1, v1, topY, 0.105, roof, {
        kind: era >= 2 && r(8) < 0.5 ? 'clipped_gable' : 'hip',
        ridgeU: false,
        overhang: 0.022,
        gableWall: wall,
        trim,
        dormers: era >= 2 ? 1 : 0,
        lit: boarded ? 0 : lit,
        seed,
        chimney: { u: u0 + 0.08, v: v0 + 0.07, col: wc(P.bricks[0]) },
      });
    } else if (era <= 2) {
      gambrelRoof(f, u0, v0, u1, v1, topY, 0.11, roof, wall, 0.018);
      roofCourses(f, u0, u1, v1 + 0.012, topY - 0.008, v1 - (v1 - v0) * 0.1, topY + 0.068, 3, shade(roof, 0.86));
      // Front shed dormer + eave trim collar
      const du0 = u0 + 0.08, du1 = u1 - 0.08, dvm = vm + (v1 - vm) * 0.45;
      if (du1 - du0 > 0.12) {
        f.rbox(s, du0, dvm - 0.04, du1, v1 - 0.006, topY, 0.06, wall, { top: roof });
        windowRows(f, du0, dvm - 0.04, du1, v1 - 0.006, 0, [topY + 0.016], seed + 51, {
          bays: Math.max(1, Math.round((du1 - du0) / 0.12)),
          wFrac: 0.52,
          winH: 0.028,
          lit: boarded ? 0 : lit * 0.6,
          noFloors: true,
        });
      }
      chimneyStack(f, u0 + 0.08, v0 + 0.07, topY + 0.04, 0.09, wc(P.bricks[0]), 0.03, !boarded);
    } else {
      // Era 3 clerestory monitor roof
      pitchedRoof(f, u0, v0, u1, v1, topY, 0.075, roof, {
        kind: 'gable',
        ridgeU: true,
        overhang: 0.022,
        gableWall: wall,
        trim,
        ridgeCap: false,
      });
      const mu0 = u0 + 0.08, mu1 = u1 - 0.08, mv0 = vm - 0.06, mv1 = vm + 0.06;
      if (mu1 - mu0 > 0.12 && mv1 - mv0 > 0.08) {
        f.rbox(s, mu0, mv0, mu1, mv1, topY + 0.045, 0.042, wall);
        for (const sd of [0, 2]) {
          windowRows(f, mu0, mv0, mu1, mv1, sd, [topY + 0.052], seed + 41, {
            bays: Math.max(2, Math.round((mu1 - mu0) / 0.12)),
            wFrac: 0.68,
            winH: 0.024,
            lit: boarded ? 0 : lit * 0.7,
            sill: null,
            noFloors: true,
          });
        }
        pitchedRoof(f, mu0, mv0, mu1, mv1, topY + 0.087, 0.032, roof, {
          kind: 'gable',
          ridgeU: true,
          overhang: 0.012,
          gableWall: wall,
          trim,
        });
      }
    }
  } else {
    if (rk < 0.28) {
      sawtooth(f, u0 + 0.025, v0 + 0.025, u1 - 0.16, v1 - 0.025, topY + 0.003, 2, 0.055, wc(P.steelDark), MUTED_GLASS, 0);
      chimneyStack(f, u1 - 0.08, vm, topY + 0.003, 0.09, wc(P.steelDark), 0.03, !boarded);
      if (!boarded) {
        hvac(f, u1 - 0.08, v0 + 0.075, topY + 0.003, 0.06, 0.05, 0.028);
        waterTank(f, u1 - 0.08, v1 - 0.08, topY + 0.003, 0.55);
      }
    } else if (rk < 0.56) {
      // Barrel-vault workshop roof with ridge ventilator & clear rooftop mechanical pad
      const bCol = wc(pick([P.steelDark, P.slate, SLATE_BLUE], r(8)));
      const bu0 = u0 + 0.012, bu1 = u1 - 0.16, bv0 = v0 + 0.012, bv1 = v1 - 0.012;
      const rise = Math.min(0.085, (bv1 - bv0) * 0.16);
      f.barrelU(s, bu0, bu1, bv0, bv1, topY + 0.003, rise, bCol, 10, 0, shade(wall, 0.9));
      // Ridge ventilator louver monitor + steel frame collar along barrel crown
      const ventW = Math.max(0.12, (bu1 - bu0) * 0.55);
      const um = (bu0 + bu1) / 2;
      f.rbox(s, um - ventW / 2, vm - 0.028, um + ventW / 2, vm + 0.028, topY + 0.003 + rise - 0.004, 0.024, wc(P.steelDark), { top: wc(P.steel) });
      f.rbox(s, um - ventW / 2 - 0.01, vm - 0.036, um + ventW / 2 + 0.01, vm + 0.036, topY + 0.003 + rise + 0.02, 0.008, wc(P.steel));
      detail(f, () => {
        for (const frac of [0.18, 0.42, 0.66, 0.88]) {
          const ru = bu0 + frac * (bu1 - bu0);
          barrelRibU(f, f.b.m, ru - 0.006, ru + 0.006, bv0, bv1, topY + 0.003, rise, P.steelDark, 10);
        }
      });
      if (!boarded) {
        hvac(f, u1 - 0.08, v0 + 0.075, topY + 0.003, 0.06, 0.05, 0.028);
        chimneyStack(f, u1 - 0.08, vm, topY + 0.003, 0.08, wc(P.steelDark), 0.028, !boarded);
        waterTank(f, u1 - 0.08, v1 - 0.08, topY + 0.003, 0.52);
      }
    } else if (rk < 0.80) {
      // Clerestory monitor shed with twin HVAC units and roof vents
      const mu0 = u0 + 0.06, mu1 = u1 - 0.06, mv0 = vm - 0.075, mv1 = vm + 0.075;
      if (mu1 - mu0 > 0.14 && mv1 - mv0 > 0.1) {
        f.rbox(s, mu0, mv0, mu1, mv1, topY + 0.003, 0.055, wall);
        for (const sd of [0, 2]) {
          windowRows(f, mu0, mv0, mu1, mv1, sd, [topY + 0.013], seed + 43, {
            bays: Math.max(2, Math.round((mu1 - mu0) / 0.1)),
            wFrac: 0.68,
            winH: 0.032,
            lit: boarded ? 0 : lit * 0.7,
            sill: trim,
            mullion: wc(P.steelDark),
            noFloors: true,
          });
        }
        f.rbox(s, mu0 - 0.012, mv0 - 0.012, mu1 + 0.012, mv1 + 0.012, topY + 0.058, 0.012, wc(P.steelDark));
      }
      if (!boarded) {
        hvac(f, u0 + 0.08, v0 + 0.07, topY + 0.003, 0.06, 0.05, 0.028);
        hvac(f, u1 - 0.08, v0 + 0.07, topY + 0.003, 0.055, 0.045, 0.024);
        waterTank(f, u1 - 0.08, v1 - 0.07, topY + 0.003, 0.5);
        chimneyStack(f, u0 + 0.08, v1 - 0.07, topY + 0.003, 0.08, wc(P.steelDark), 0.028, !boarded);
      }
    } else {
      // Stepped industrial parapet + glazed skylight + mechanicals
      f.rbox(s, u0 + 0.04, v1 - 0.026, u1 - 0.04, v1 + 0.002, topY + 0.016, 0.034, wall, { top: trim });
      f.prismU(boarded ? s : f.b.g, u0 + 0.09, u1 - 0.09, vm - 0.06, vm + 0.06, topY + 0.003, 0.048, boarded ? rgb('#232a33') : MUTED_GLASS, wc(P.steelDark));
      if (!boarded) {
        hvac(f, u1 - 0.08, v0 + 0.07, topY + 0.003, 0.065, 0.05, 0.03);
        hvac(f, u0 + 0.08, v0 + 0.07, topY + 0.003, 0.055, 0.045, 0.026);
        waterTank(f, u0 + 0.09, v1 - 0.08, topY + 0.003, 0.52);
        chimneyStack(f, u1 - 0.08, v1 - 0.08, topY + 0.003, 0.08, wc(P.steelDark), 0.028, !boarded);
      }
    }
  }

  detail(f, () => {
    // downpipe at the front corner
    f.box(f.b.m, u1 - 0.012, deckY, v1 + 0.009, 0.01, topY - deckY - 0.014, 0.01, wc(P.steelDark));
    if (era <= 3) {
      // hanging trade sign on an iron bracket beside the doors
      f.box(f.b.m, -0.146, deckY + 0.12, v1 + 0.019, 0.006, 0.006, 0.036, P.steelDark);
      f.box(s, -0.146, deckY + 0.086, v1 + 0.025, 0.009, 0.03, 0.026, wc(pick([MUTED_SAGE, SIGN_NAVY, MUTED_OCHRE, P.red], r(634))));
      if (!boarded && era >= 2) propCart(f, 0.02, hv - 0.06, deckY, wc(P.wood), wc(P.woodLight));
    } else {
      // roller-door slats, extract duct up the side wall and a rack of gas bottles
      for (const py of [0.03, 0.056, 0.082]) f.face(s, 0, v1, 0, 1, -0.074, 0.074, deckY + py, deckY + py + 0.004, wc(P.steel), 0, 0.0075);
      f.box(f.b.m, u1 + 0.014, deckY, v0 + 0.05, 0.018, topY - deckY + 0.03, 0.024, wc(P.steel));
      f.box(f.b.m, u1 + 0.014, topY + 0.03, v0 + 0.05, 0.028, 0.014, 0.034, wc(P.steelDark));
      if (!boarded) for (let k = 0; k < 3; k++) f.cyl(f.b.m, -0.17 + k * 0.025, deckY, v1 + 0.026, 0.01, 0.044, wc(k === 1 ? P.red : SLATE_BLUE), 6, 0.006);
    }
    if (!boarded) {
      propBarrel(f, 0.128, v1 + 0.03, deckY, wc(era <= 3 ? P.timber : SLATE_BLUE));
      propBarrel(f, 0.158, v1 + 0.05, deckY, wc(era <= 3 ? P.wood : P.red));
    }
  });

  detail(f, () => {
    // working side door and pipework on the +u wall, stock and a skip in the back and side margins
    const side = wallRef(u0, v0, u1, v1, 1), back = wallRef(u0, v0, u1, v1, 2);
    const metal = wc(P.steelDark);
    wallDoor(f, side, side.w * 0.22, deckY, 0.082, wc(era <= 2 ? P.timber : SLATE_BLUE), trim, wc(era <= 3 ? P.terracottaDark : P.steelDark));
    wallDownpipe(f, side, -side.w / 2 + 0.014, deckY, topY - 0.02, metal);
    wallDoor(f, back, -back.w * 0.2, deckY, 0.082, wc(P.door), trim);
    wallDownpipe(f, back, back.w / 2 - 0.014, deckY, topY - 0.02, metal);
    if (era >= 3) wallPipe(f, side, -side.w * 0.36, side.w * 0.04, deckY + 0.088, wc(P.copperDark));
    if (boarded) return;
    if (era <= 2) {
      // woodpile under the eaves and a grindstone by the side door
      for (let k = 0; k < 3; k++) f.hcylV(s, -0.26 + (k % 2) * 0.012, -0.1, u1 + 0.022 + (k % 2) * 0.01, deckY + 0.013 + (k % 2) * 0.02, 0.013, wc(P.wood), 5, true);
      f.cyl(s, u1 + 0.028, deckY, 0.19, 0.021, 0.026, wc(P.limestone[3]), 7);
      propStock(f, -0.12, -hv + 0.044, deckY, 0.2, wc(P.woodLight));
    } else {
      propSkip(f, -0.2, -hv + 0.044, deckY, wc(pick([MUTED_OCHRE, SLATE_BLUE, MUTED_SAGE], r(637))), wc(P.wood));
      propStock(f, 0.14, -hv + 0.044, deckY, 0.18, wc(P.steel));
      propGasRack(f, -0.09, -hv + 0.046, deckY, wc(P.red), wc(SLATE_BLUE));
      propPallet(f, 0.28, -hv + 0.044, deckY, wc(P.woodLight), r(638) < 0.5 ? 1 : 2);
    }
  });

  // Yard props
  cargoCrates(f, -hu + 0.15, hv - 0.075, deckY, seed, { count: 3, scale: 0.72 });
  yardBed(lot, -0.23, hv - 0.08, -0.07, hv - 0.035, deckY, 2, 961);
  bench(f, hu - 0.17, hv - 0.075, true, deckY);
  if (era >= 3 && !boarded) {
    lampPost(f, hu - 0.08, hv - 0.07, deckY, 0.085, lit > 0);
  }
}

function buildWarehouse(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 31 + lot.ty;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 2 ? P.paving : P.asphalt), 0, 0.008);

  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.07, v1 = hv - 0.16;

  if (era <= 2) {
    // Timber & stone merchant storehouse (no modern shipping container, no roof-clipping water tank)
    const wallLow = wc(P.limestone[2]);
    const wallUp = wc(P.stucco[1]);
    const timb = wc(P.timber);
    const bBase = plinth(f, u0, v0, u1, v1, 0.008, 0.028, wc(P.limestone[3]), 0.005);
    const lowH = FLOOR_H;
    const upH = FLOOR_H * 0.8;
    f.rbox(s, u0, v0, u1, v1, bBase, lowH, wallLow);
    f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, bBase + lowH - 0.01, 0.016, timb);
    f.rbox(s, u0, v0, u1, v1, bBase + lowH + 0.006, upH, wallUp, { top: wc(P.terracottaDark) });
    // Timber corner posts + framed wagon doors
    for (const [pu, pv] of [
      [u0 + 0.012, v1 - 0.004],
      [u1 - 0.012, v1 - 0.004],
    ]) {
      f.box(s, pu, bBase + lowH + 0.006, pv, 0.018, upH - 0.002, 0.018, timb);
    }
    f.face(s, 0, v1, 0, 1, -0.072, 0.072, bBase, bBase + lowH * 0.85, timb, 0, 0.004);
    f.face(s, 0, v1, 0, 1, -0.056, 0.056, bBase, bBase + lowH * 0.78, P.door, 0, 0.007);
    if (lit > 0 && !boarded) {
      f.box(f.b.e, 0, bBase + lowH * 0.89, v1 + 0.012, 0.022, 0.020, 0.014, WARM_LANTERN, { e: 2.82 });
    }
    const roofBase = bBase + lowH + 0.006 + upH;
    const rk = r(6);
    const tile = wc(pick(OLD_ROOFS, r(905)));
    if (rk < 0.45) {
      roofCourses(f, u0, u1, v1 + 0.022, roofBase + 0.014, (v0 + v1) / 2, roofBase + 0.119, 4, shade(tile, 0.86));
      pitchedRoof(f, u0, v0, u1, v1, roofBase, 0.105, tile, {
        kind: 'gable',
        ridgeU: true,
        overhang: 0.022,
        trim: timb,
        gableWall: wallUp,
        dormers: 1,
        lit: boarded ? 0 : lit,
        seed,
      });
    } else if (rk < 0.75) {
      pitchedRoof(f, u0, v0, u1, v1, roofBase, 0.105, tile, {
        kind: r(7) < 0.5 ? 'hip' : 'clipped_gable',
        ridgeU: true,
        overhang: 0.022,
        trim: timb,
        gableWall: wallUp,
        dormers: 2,
        lit: boarded ? 0 : lit,
        seed,
        chimney: { u: u1 - 0.08, v: v0 + 0.07, col: wc(P.bricks[0]) },
      });
    } else {
      gambrelRoof(f, u0, v0, u1, v1, roofBase, 0.105, tile, wallUp, 0.018);
      roofCourses(f, u0, u1, v1 + 0.012, roofBase - 0.008, v1 - (v1 - v0) * 0.1, roofBase + 0.064, 3, shade(tile, 0.86));
      const du0 = u0 + 0.08, du1 = u1 - 0.08, vm = (v0 + v1) / 2;
      if (du1 - du0 > 0.12) {
        f.rbox(s, du0, vm, du1, v1 - 0.006, roofBase, 0.056, wallUp, { top: tile });
        windowRows(f, du0, vm, du1, v1 - 0.006, 0, [roofBase + 0.014], seed + 17, {
          bays: Math.max(1, Math.round((du1 - du0) / 0.14)),
          wFrac: 0.5,
          winH: 0.026,
          lit: boarded ? 0 : lit * 0.6,
          noFloors: true,
        });
      }
      chimneyStack(f, u1 - 0.08, v0 + 0.07, roofBase + 0.04, 0.085, wc(P.bricks[0]), 0.03, !boarded);
    }
    detail(f, () => {
      // side walls: cart door and barred loft windows; back wall: postern and vents; casks under the eaves
      const trim = wc(P.limestone[3]);
      const side = wallRef(u0, v0, u1, v1, 1), back = wallRef(u0, v0, u1, v1, 2), west = wallRef(u0, v0, u1, v1, 3);
      for (const wall of [side, west]) {
        dockDoor(f, wall, -wall.w * 0.18, bBase, 0.09, lowH * 0.74, timb, wc(P.door));
        wallWindows(f, wall, 3, bBase + lowH + 0.028, 0.038, 0.034, timb, 0.06);
        wallWindow(f, wall, wall.w * 0.2, bBase + 0.036, 0.04, 0.038, timb);
        wallWindow(f, wall, wall.w * 0.34, bBase + 0.036, 0.04, 0.038, timb);
      }
      wallDoor(f, back, -back.w * 0.22, bBase, lowH * 0.7, wc(P.door), trim);
      wallWindows(f, back, 4, bBase + lowH + 0.028, 0.034, 0.03, timb, 0.08, false);
      for (const t of [-0.3, 0.3]) f.face(s, t, v1, 0, 1, -0.008, 0.008, bBase, bBase + lowH - 0.012, shade(wallLow, 0.78), 0, 0.003);
      wallWindows(f, wallRef(u0, v0, u1, v1, 0), 2, bBase + lowH + 0.03, 0.04, 0.032, timb, 0.2);
      if (!boarded) {
        propBarrel(f, u1 + 0.03, 0.1, 0.008, wc(P.timber), 1.1);
        propBarrel(f, u1 + 0.03, 0.14, 0.008, wc(P.copperDark), 1.1);
        propStock(f, 0.1, -hv + 0.044, 0.008, 0.22, wc(P.woodLight));
      }
    });
    // Projecting hoist beam
    f.box(s, 0, roofBase - 0.02, v1 + 0.025, 0.02, 0.018, 0.055, timb);
    detail(f, () => {
      // sack swinging on the hoist rope, handcart waiting below
      f.box(f.b.m, 0, roofBase - 0.09, v1 + 0.043, 0.005, 0.07, 0.005, P.steelDark);
      f.box(s, 0, roofBase - 0.118, v1 + 0.043, 0.028, 0.028, 0.022, wc(P.thatch));
      if (!boarded) propCart(f, hu - 0.18, hv - 0.07, 0.008, wc(P.wood), wc(P.thatch));
    });
    cargoCrates(f, -hu + 0.16, hv - 0.075, 0.008, seed, { count: 3, scale: 0.78, barrels: true });
    yardBed(lot, -0.17, hv - 0.08, -0.04, hv - 0.035, 0.008, 2, 963);
    return;
  }

  // Era >= 3 multi-bay brick / steel logistics warehouse
  const bays = Math.max(2, Math.round((u1 - u0) / 0.42));
  const gap = 0.022;
  const bw = (u1 - u0 - gap * (bays - 1)) / bays;
  const h = FLOOR_H * 1.85;
  // Per-lot colourway: brick / painted steel / pale concrete with matching roof + signage accent
  const wv = Math.floor(r(5) * 4);
  const wallSet: RGB[] = [P.bricks[2], rgb('#9fb3c4'), P.concrete[2], rgb('#b9c7b4')];
  const roofSet: RGB[] = [P.terracottaDark, rgb('#5d7c96'), P.slate, rgb('#5f7f5c')];
  const signSet: RGB[] = [rgb('#e2b23a'), rgb('#c8452f'), rgb('#2f5f9c'), rgb('#d0822f')];
  const wall = wc(era >= 4 && wv === 0 ? P.concrete[2] : wallSet[wv]);
  const roofCol = wc(era >= 4 ? roofSet[(wv + 1) % 4] : P.terracottaDark);
  const signCol = signSet[(wv + 2) % 4];

  // Raised concrete loading dock platform + steel bumper
  f.rbox(s, u0, v1, u1, v1 + 0.052, 0.008, 0.024, wc(P.concrete[1]), { top: wc(P.concrete[0]) });
  f.rbox(m, u0, v1 + 0.052, u1, v1 + 0.058, 0.023, 0.007, P.steelDark);

  const rk = r(6);
  for (let i = 0; i < bays; i++) {
    const bu0 = u0 + i * (bw + gap);
    const bu1 = bu0 + bw;
    const mid = (bu0 + bu1) / 2;
    f.rbox(s, bu0, v0, bu1, v1, 0.008, h, wall, { top: era >= 4 ? wc(P.flatRoof[0]) : roofCol });
    windowsAround(f, bu0, v0, bu1, v1, [0.008 + h * 0.72], seed + i * 7, {
      bays: 2,
      wFrac: 0.62,
      winH: 0.028,
      lit: boarded ? 0 : lit,
    });
    // Company sign band above the dock door + painted base stripe (inset from bay ends to avoid coplanar overlap)
    f.rbox(s, mid - bw * 0.36, v1 - 0.002, mid + bw * 0.36, v1 + 0.008, 0.008 + h * 0.82, 0.028, wc(signCol));
    f.rbox(s, bu0 + 0.002, v1 + 0.001, bu1 - 0.002, v1 + 0.003, 0.008, 0.014, wc(signCol));
    // Framed roll-up dock bay door
    const dh = Math.min(0.11, h * 0.56);
    f.face(s, mid, v1, 0, 1, -bw * 0.30, bw * 0.30, 0.032, 0.032 + dh, wc(P.steel), 0, 0.004);
    f.face(s, mid, v1, 0, 1, -bw * 0.25, bw * 0.25, 0.032, 0.032 + dh - 0.01, DARK_RECESS, 0, 0.007);

    detail(f, () => {
      // roller-door slats, rubber dock buffers and a pallet waiting on the dock
      // (long sheds dress every other bay so the cost does not grow with the footprint)
      if (i < bays - 1 && i % 2 === 0) f.box(m, bu1 + gap / 2, 0.032, v1 - 0.008, 0.01, h - 0.03, 0.01, wc(P.steelDark));
      if (bays > 2 && i % 2 === 1) return;
      for (const py of [0.062, 0.092]) f.face(s, mid, v1, 0, 1, -bw * 0.24, bw * 0.24, py, py + 0.004, wc(P.steelDark), 0, 0.0095);
      for (const du of [-bw * 0.27, bw * 0.27]) f.box(s, mid + du, 0.008, v1 + 0.063, 0.014, 0.026, 0.01, COAL_DARK);
      if (!boarded && i === 0) propPallet(f, mid + bw * 0.39, v1 + 0.028, 0.032, wc(pick([P.woodLight, P.thatch, P.hvac], r(635))), r(636) < 0.5 ? 1 : 2);
    });

    if (era === 3) {
      if (rk < 0.32) {
        pitchedRoof(f, bu0, v0, bu1, v1, 0.008 + h, 0.08, roofCol, {
          kind: 'gable',
          ridgeU: false,
          overhang: 0.01,
          trim: wc(P.steelDark),
          gableWall: wall,
        });
        detail(f, () => {
          // glazed rooflights on the sunny (+u) slope
          const ue = bu1 + 0.01, ye = 0.008 + h + 0.0185, yr = 0.008 + h + 0.0985;
          const at = (t: number, v: number): [number, number, number] => [ue + (mid - ue) * t, ye + (yr - ye) * t, v];
          for (const vf of [0.16, 0.44, 0.72]) {
            const a = v0 + vf * (v1 - v0), b = a + (v1 - v0) * 0.12;
            f.quad(s, at(0.2, b), at(0.2, a), at(0.78, a), at(0.78, b), wc(rgb('#a9c4cc')));
          }
        });
      } else if (rk < 0.62) {
        const rise = Math.min(0.075, bw * 0.22);
        f.barrelV(s, bu0 + 0.006, bu1 - 0.006, v0 + 0.006, v1 - 0.006, 0.008 + h + 0.002, rise, roofCol, 8, 0, wall);
        detail(f, () => {
          const rm = (v0 + v1) / 2;
          barrelRibV(f, f.b.m, bu0 + 0.006, bu1 - 0.006, rm - 0.006, rm + 0.006, 0.008 + h + 0.002, rise, wc(P.steelDark), 8);
        });
      } else if (rk < 0.85) {
        pitchedRoof(f, bu0, v0, bu1, v1, 0.008 + h, 0.045, roofCol, {
          kind: 'gable',
          ridgeU: false,
          overhang: 0.01,
          trim: wc(P.steelDark),
          gableWall: wall,
          ridgeCap: false,
        });
        const mh = Math.min(0.05, bw * 0.18);
        const mu0 = mid - mh, mu1 = mid + mh;
        if (mu1 - mu0 > 0.05 && v1 - v0 > 0.14) {
          f.rbox(s, mu0, v0 + 0.04, mu1, v1 - 0.04, 0.008 + h + 0.025, 0.038, wall);
          for (const sd of [1, 3]) {
            windowRows(f, mu0, v0 + 0.04, mu1, v1 - 0.04, sd, [0.008 + h + 0.032], seed + i * 11, {
              bays: 2,
              wFrac: 0.65,
              winH: 0.022,
              lit: boarded ? 0 : lit * 0.6,
              sill: null,
              noFloors: true,
            });
          }
          pitchedRoof(f, mu0, v0 + 0.04, mu1, v1 - 0.04, 0.008 + h + 0.063, 0.025, roofCol, {
            kind: 'gable',
            ridgeU: false,
            overhang: 0.008,
            trim: wc(P.steelDark),
          });
        }
      } else {
        f.rbox(s, bu0 + 0.01, v1 - 0.024, bu1 - 0.01, v1 + 0.002, 0.008 + h, 0.028, wall, { top: wc(P.limestone[2]) });
        pitchedRoof(f, bu0, v0, bu1, v1 - 0.024, 0.008 + h, 0.075, roofCol, {
          kind: 'hip',
          overhang: 0.01,
          trim: wc(P.steelDark),
        });
      }
    } else {
      if (rk < 0.28) {
        parapet(f, bu0, v0, bu1, v1, 0.008 + h, 0.024, 0.016, wc(P.concrete[1]));
        if (i === bays - 1 && !boarded) {
          waterTank(f, mid, (v0 + v1) / 2, 0.008 + h, 0.72);
        } else {
          sawtooth(f, bu0 + 0.02, v0 + 0.02, bu1 - 0.02, v1 - 0.02, 0.008 + h + 0.002, 2, 0.048, roofCol, MUTED_GLASS, 0);
        }
      } else if (rk < 0.56) {
        // Bowstring barrel-truss bays
        parapet(f, bu0, v0, bu1, v1, 0.008 + h, 0.02, 0.014, wc(P.concrete[1]));
        const rise = Math.min(0.065, bw * 0.2);
        f.barrelV(s, bu0 + 0.018, bu1 - 0.018, v0 + 0.018, v1 - 0.018, 0.008 + h + 0.002, rise, roofCol, 8, 0, wall);
        detail(f, () => {
          for (const vf of [0.25, 0.75]) {
            const rv = v0 + 0.018 + vf * (v1 - v0 - 0.036);
            barrelRibV(f, f.b.m, bu0 + 0.018, bu1 - 0.018, rv - 0.005, rv + 0.005, 0.008 + h + 0.002, rise, P.steelDark, 8);
          }
        });
      } else if (rk < 0.82) {
        // Stepped fascia parapet + glazed skylight monitor
        parapet(f, bu0, v0, bu1, v1, 0.008 + h, 0.024, 0.016, wc(P.concrete[1]));
        f.rbox(s, bu0 + 0.016, v1 - 0.026, bu1 - 0.016, v1 - 0.002, 0.008 + h + 0.024, 0.02, wc(signCol));
        if (i === bays - 1 && !boarded) {
          waterTank(f, mid, (v0 + v1) / 2, 0.008 + h, 0.72);
        } else {
          f.prismU(boarded ? s : f.b.g, bu0 + 0.03, bu1 - 0.03, v0 + 0.04, v1 - 0.04, 0.008 + h + 0.002, 0.042, boarded ? rgb('#232a33') : MUTED_GLASS, wc(P.steelDark));
        }
      } else {
        // Butterfly / V-roof bays
        parapet(f, bu0, v0, bu1, v1, 0.008 + h, 0.016, 0.014, wc(P.concrete[1]));
        if (i === bays - 1 && !boarded) {
          waterTank(f, mid, (v0 + v1) / 2, 0.008 + h, 0.72);
        } else {
          const vu0 = bu0 + 0.018, vu1 = bu1 - 0.018, vv0 = v0 + 0.018, vv1 = v1 - 0.018;
          const yLow = 0.008 + h + 0.003, yHigh = yLow + 0.036;
          f.quad(s, [vu0, yHigh, vv1], [mid, yLow, vv1], [mid, yLow, vv0], [vu0, yHigh, vv0], roofCol);
          f.quad(s, [mid, yLow, vv1], [vu1, yHigh, vv1], [vu1, yHigh, vv0], [mid, yLow, vv0], shade(roofCol, 0.94));
          f.tri(s, [vu0, yLow, vv1], [mid, yLow, vv1], [vu0, yHigh, vv1], wall);
          f.tri(s, [mid, yLow, vv1], [vu1, yLow, vv1], [vu1, yHigh, vv1], wall);
          f.tri(s, [mid, yLow, vv0], [vu0, yLow, vv0], [vu0, yHigh, vv0], shade(wall, 0.9));
          f.tri(s, [vu1, yLow, vv0], [mid, yLow, vv0], [vu1, yHigh, vv0], shade(wall, 0.9));
        }
      }
    }
  }

  detail(f, () => {
    // side walls: clerestory windows, a fire door, downpipes and vents; back wall: rear loading bays
    const frame = wc(P.concrete[0]);
    const steelDark = wc(P.steelDark);
    for (const d of [1, 3] as const) {
      const side = wallRef(u0, v0, u1, v1, d);
      wallWindows(f, side, 4, 0.008 + h * 0.66, 0.048, 0.03, frame, 0.03, d === 1);
      wallDoor(f, side, -side.w * 0.3, 0.008, 0.082, wc(signCol), frame, d === 1 ? steelDark : undefined);
      wallVent(f, side, side.w * 0.12, 0.042, 0.05, 0.036, frame);
      for (const t of [-side.w / 2 + 0.014, side.w / 2 - 0.014]) wallDownpipe(f, side, t, 0.008, 0.008 + h, steelDark);
    }
    const back = wallRef(u0, v0, u1, v1, 2);
    for (const t of [-back.w * 0.24, back.w * 0.2]) dockDoor(f, back, t, 0.008, 0.1, 0.092, frame, wc(P.steel));
    wallDuct(f, back, back.w * 0.42, 0.008, 0.008 + h + 0.01, wc(P.steel));
    if (!boarded) {
      propPallet(f, u1 - 0.06, -hv + 0.044, 0.008, wc(P.woodLight), 2);
      propSkip(f, -0.02, -hv + 0.044, 0.008, wc(signCol), wc(P.hvac));
    }
  });
  // the flat bay that carries the water tank gets rooflights front and back of it
  if (era >= 4 && !boarded && (rk < 0.28 || rk >= 0.56)) {
    const bu0 = u1 - bw;
    for (const rv of [v0 + 0.08, v1 - 0.095]) {
      f.prismU(f.b.g, bu0 + 0.045, u1 - 0.045, rv - 0.022, rv + 0.022, 0.008 + h, 0.022, MUTED_GLASS, wc(P.steelDark));
    }
    detail(f, () => propVent(f, bu0 + 0.04, (v0 + v1) / 2, 0.008 + h, wc(P.steel)));
  }
  awning(f, 0, u0 + 0.02, u1 - 0.02, v1, 0.125, 0.052, wc(P.steelDark));
  cargoCrates(f, hu - 0.15, hv - 0.065, 0.008, seed, { count: 3, scale: 0.72 });
  if (era >= 4) {
    detail(f, () => {
      propLadder(f, u1, v0 + 0.07, 1, 0, 0.012, 0.008 + h + 0.032, wc(P.steelDark), 0.008);
      propBollards(f, [[-0.08, v1 + 0.03], [0.12, v1 + 0.03]], 0.008, wc(P.yellow));
      propVent(f, u0 + 0.06, v0 + 0.07, 0.008 + h, wc(P.steel));
    });
  }
  if (era >= 4 && !boarded) {
    container(f, Math.max(-hu + 0.13, -0.22), 0.008, hv - 0.065, true, wc(pick(P.containers, r(2))));
    lorry(f, 0.02, hv - 0.058, 0.008, true, wc(P.white), wc(signCol));
  }
}

function buildFactory(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 73 + lot.ty;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, 0.008);
  fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.032, wc(P.steelDark), 0.22, 0.008);

  const u0 = -hu + 0.08, u1 = hu - 0.08, v0 = -hv + 0.08, v1 = hv - 0.10;
  const fk = r(4);

  if (era >= 5) {
    // High-tech clean-energy gigafactory (zero banned neon blue/cyan)
    const podiumTop = windowedBlock(
      f,
      u0,
      v0,
      u1,
      v1,
      0.008,
      2,
      {
        wall: wc(P.modern[0]),
        trim: wc(P.steel),
        roof: wc(P.flatRoof[1]),
        floorH: FLOOR_H * 0.9,
        bayW: 0.18,
        piers: true,
        office: true,
        entrance: false,
        lit,
        boarded,
        clutter: false,
      },
      seed
    );
    const cu0 = u0 + 0.07, cu1 = u1 - 0.07, cv0 = v0 + 0.145, cv1 = v1 - 0.07;
    if (cu1 - cu0 >= 0.24 && cv1 - cv0 >= 0.2) {
      const upH = FLOOR_H * 0.95;
      f.rbox(s, cu0, cv0, cu1, cv1, podiumTop, upH, wc(P.modern[1]), { top: wc(P.flatRoof[0]) });
      windowsAround(f, cu0, cv0, cu1, cv1, [podiumTop + 0.022], seed + 17, {
        col: MUTED_GLASS,
        glass: true,
        winH: FLOOR_H * 0.55,
        lit: boarded ? 0 : lit * 0.8,
        sill: wc(P.steel),
      });
      parapet(f, cu0, cv0, cu1, cv1, podiumTop + upH, 0.024, 0.016, wc(P.steel));
      const upTop = podiumTop + upH + 0.002;
      if (fk < 0.30) {
        sawtooth(f, cu0 + 0.02, cv0 + 0.02, cu1 - 0.02, cv1 - 0.02, upTop, 2, 0.048, wc(MUTED_SOLAR), MUTED_GLASS, 0);
      } else if (fk < 0.60) {
        // Vaulted glass atrium
        const gCol = boarded ? rgb('#232a33') : MUTED_GLASS;
        const rise = Math.min(0.065, (cv1 - cv0) * 0.18);
        f.barrelU(f.b.g, cu0 + 0.02, cu1 - 0.02, cv0 + 0.02, cv1 - 0.02, upTop, rise, gCol, 8, 0, wc(P.steelDark));
        detail(f, () => {
          for (const frac of [0.25, 0.5, 0.75]) {
            const ru = cu0 + 0.02 + frac * (cu1 - cu0 - 0.04);
            barrelRibU(f, f.b.m, ru - 0.006, ru + 0.006, cv0 + 0.02, cv1 - 0.02, upTop, rise, P.steel, 8);
          }
        });
      } else if (fk < 0.85) {
        // Butterfly solar canopy
        const vm = (cv0 + cv1) / 2;
        const yLow = upTop + 0.014, yHigh = yLow + 0.032;
        f.rbox(m, cu0 + 0.03, vm - 0.012, cu1 - 0.03, vm + 0.012, upTop, 0.018, P.steelDark);
        const sCol = boarded ? rgb('#232a33') : MUTED_SOLAR;
        f.quad(f.b.g, [cu0 + 0.02, yLow, vm], [cu1 - 0.02, yLow, vm], [cu1 - 0.02, yHigh, cv0 + 0.02], [cu0 + 0.02, yHigh, cv0 + 0.02], sCol);
        f.quad(f.b.g, [cu0 + 0.02, yHigh, cv1 - 0.02], [cu1 - 0.02, yHigh, cv1 - 0.02], [cu1 - 0.02, yLow, vm], [cu0 + 0.02, yLow, vm], shade(sCol, 0.94));
      } else {
        // Clerestory cleanroom monitor
        const vm = (cv0 + cv1) / 2, mu0 = cu0 + 0.04, mu1 = cu1 - 0.04, mv0 = vm - 0.055, mv1 = vm + 0.055;
        if (mu1 - mu0 > 0.12 && mv1 - mv0 > 0.08) {
          f.rbox(s, mu0, mv0, mu1, mv1, upTop, 0.045, wc(P.modern[1]), { top: wc(P.steel) });
          for (const sd of [0, 2]) {
            windowRows(f, mu0, mv0, mu1, mv1, sd, [upTop + 0.008], seed + 23, {
              bays: 2,
              wFrac: 0.65,
              winH: 0.026,
              lit: boarded ? 0 : lit * 0.7,
              sill: null,
              noFloors: true,
            });
          }
          f.rbox(s, mu0 - 0.008, mv0 - 0.008, mu1 + 0.008, mv1 + 0.008, upTop + 0.045, 0.009, wc(P.steelDark));
        }
        if (!boarded) hvac(f, cu1 - 0.06, cv0 + 0.05, upTop, 0.045, 0.038, 0.024);
      }
    } else {
      roofClutter(f, u0, v0, u1, v1, podiumTop, seed);
    }
    // Brushed-steel scrubber silos + overhead manifold cleanly on -v podium terrace
    const siloV = v0 + 0.068;
    for (const sx of [u1 - 0.10, u1 - 0.22]) {
      f.cyl(m, sx, podiumTop, siloV, 0.040, 0.16, wc(P.steel), 10);
    }
    f.hcylU(m, u1 - 0.22, u1 - 0.10, siloV, podiumTop + 0.135, 0.012, wc(P.steelDark), 6, true);
    f.hcylV(m, siloV, cv0 + 0.02, u1 - 0.22, podiumTop + 0.089, 0.010, wc(P.steelDark), 6, true);
    awning(f, 0, -0.14, 0.14, v1, 0.11, 0.04, wc(P.steelDark));
    cargoCrates(f, -hu + 0.15, hv - 0.065, 0.008, seed, { count: 2, scale: 0.7 });
    detail(f, () => {
      // scrubber hoops and access ladder, terrace extract vents, dark loading portal & entrance bollards
      for (const sx of [u1 - 0.10, u1 - 0.22]) propHoop(f, sx, siloV, podiumTop + 0.07, 0.043, 0.01, wc(P.steelDark), 10);
      propLadder(f, u1 - 0.10, siloV + 0.04, 0, 1, podiumTop, podiumTop + 0.16, wc(P.steelDark), 0.004);
      for (let k = 0; k < 2; k++) propVent(f, u0 + 0.045, v0 + 0.22 + k * 0.14, podiumTop, wc(P.steel));
      f.rbox(s, -0.105, v1 + 0.005, 0.105, v1 + 0.02, 0.010, 0.090, wc(P.steelDark));
      f.face(s, 0, v1 + 0.02, 0, 1, -0.088, 0.088, 0.014, 0.092, rgb('#1c222a'), 0, 0.003);
      propBollards(f, [[-0.17, v1 + 0.05], [0.17, v1 + 0.05]], 0.008, wc(P.concrete[0]));
      if (!boarded) {
        propPallet(f, 0.27, hv - 0.06, 0.008, wc(P.hvac), 2);
        propForklift(f, 0.35, hv - 0.062, 0.008, -1, wc(P.yellow));
      }
    });
  } else if (era === 4 && r(1) > 0.45) {
    // Chemical refinery: control building, grounded Horton spheres on 4 steel legs, distillation columns & pipe rack
    const cU1 = Math.min(-0.04, -hu * 0.06);
    const cTop = windowedBlock(
      f,
      u0,
      v0,
      cU1,
      0.04,
      0.008,
      2,
      {
        wall: wc(P.concrete[1]),
        trim: wc(P.steel),
        roof: wc(P.flatRoof[0]),
        bayW: 0.16,
        lit,
        boarded,
        clutter: false,
      },
      seed
    );
    hvac(f, (u0 + cU1) / 2, (v0 + 0.04) / 2, cTop, 0.08, 0.07, 0.03);

    // 2 Grounded Horton spheres
    const sr = Math.min(0.092, hu * 0.17, hv * 0.16);
    const yc = 0.042 + sr;
    const su = hu * 0.46;
    for (const sv of [-hv * 0.34, hv * 0.34]) {
      f.box(s, su, 0.008, sv, sr * 1.55, 0.012, sr * 1.55, wc(P.concrete[2]));
      for (const [lu, lv] of [
        [-sr * 0.6, -sr * 0.6],
        [sr * 0.6, -sr * 0.6],
        [-sr * 0.6, sr * 0.6],
        [sr * 0.6, sr * 0.6],
      ]) {
        f.box(m, su + lu, 0.020, sv + lv, 0.015, yc - 0.006, 0.015, wc(P.steelDark));
      }
      f.ellipsoid(m, su, yc, sv, sr, sr * 0.92, sr, wc(P.white), 12, 6);
      f.cyl(m, su, yc - 0.005, sv, sr * 1.03, 0.010, wc(P.steel), 12);
    }

    // Distillation columns + overhead pipe bridge
    const colV = hv * 0.36;
    for (const [cu, ch, cc] of [
      [-hu * 0.38, 0.42, P.steel],
      [-hu * 0.12, 0.35, P.steelDark],
    ] as [number, number, RGB][]) {
      f.box(s, cu, 0.008, colV, 0.11, 0.022, 0.11, wc(P.concrete[2]));
      f.cyl(m, cu, 0.030, colV, 0.044, ch, wc(cc), 10);
      for (const ry of [0.14, 0.24, 0.34]) {
        if (ry < ch + 0.02) f.cyl(m, cu, ry, colV, 0.052, 0.008, P.steelDark, 10);
      }
    }
    f.box(m, -hu * 0.25, 0.008, 0.10, 0.014, 0.15, 0.014, P.steelDark);
    f.box(m, 0.05, 0.008, 0.10, 0.014, 0.15, 0.014, P.steelDark);
    f.hcylU(m, -hu * 0.38, su, 0.10, 0.155, 0.013, P.steel, 6, true);
    f.hcylV(m, 0.02, colV, -hu * 0.38, 0.155, 0.013, P.steel, 6, true);

    // Flare stack
    f.box(s, u1 - 0.06, 0.008, v0 + 0.06, 0.06, 0.02, 0.06, wc(P.concrete[2]));
    f.cyl(m, u1 - 0.06, 0.028, v0 + 0.06, 0.018, 0.50, P.steelDark, 8, 0.012);
    if (lit > 0 && !boarded) {
      f.box(f.b.e, u1 - 0.06, 0.535, v0 + 0.06, 0.024, 0.030, 0.024, rgb('#f97316'), { e: 2.88 });
    }
    detail(f, () => {
      // column ladders and top platforms, bridge valves, sphere catwalk & cross-braces, striped sphere plinths
      for (const [cu, ch] of [[-hu * 0.38, 0.42], [-hu * 0.12, 0.35]]) {
        propLadder(f, cu, colV + 0.044, 0, 1, 0.032, 0.03 + ch, wc(P.yellow), 0.01);
        f.cyl(m, cu, 0.03 + ch, colV, 0.054, 0.008, P.steelDark, 8);
        propVent(f, cu, colV, 0.038 + ch, wc(P.steel));
      }
      f.rbox(m, su - 0.016, -hv * 0.34, su + 0.016, hv * 0.34, yc + sr * 0.96, 0.008, P.steelDark);
      f.rbox(m, -hu * 0.25, 0.095, 0.05, 0.105, 0.085, 0.008, P.steelDark);
      propValve(f, -0.01, 0.10, 0.168);
      propValve(f, hu * 0.22, 0.10, 0.168);
      for (const sv of [-hv * 0.34, hv * 0.34]) propStripes(f, su, sv + sr * 0.775, 0, 1, -sr * 0.7, sr * 0.7, 0.009, 0.019, 0.0016);
      // control room side door and downpipe, two pressure tanks on saddles in a bund, and the site gatehouse
      const side = wallRef(u0, v0, cU1, 0.04, 1);
      wallDoor(f, side, side.w * 0.22, 0.008, 0.082, wc(SLATE_BLUE), wc(P.concrete[0]), wc(P.steelDark));
      wallDownpipe(f, side, -side.w / 2 + 0.016, 0.008, cTop - 0.02, wc(P.steelDark));
      for (const [tv, col] of [[hv * 0.62, P.white], [hv * 0.73, MUTED_OCHRE]] as [number, RGB][]) {
        for (const bu of [0.03, 0.13]) f.box(s, bu, 0.008, tv, 0.018, 0.02, 0.04, wc(P.concrete[0]));
        f.hcylU(m, -0.01, 0.17, tv, 0.052, 0.024, wc(col), 8, true);
        propValve(f, 0.08, tv, 0.074);
      }
      f.rbox(s, -0.04, hv * 0.55, 0.2, hv * 0.55 + 0.008, 0.008, 0.018, wc(P.concrete[0]));
      propGatehouse(f, hu - 0.19, hv - 0.075, 0.008, 1, wc(P.concrete[0]), wc(P.steelDark));
      if (!boarded) {
        propBarrel(f, -0.3, hv - 0.09, 0.008, wc(SLATE_BLUE));
        propBarrel(f, -0.265, hv - 0.085, 0.008, wc(P.red));
        propBarrel(f, -0.283, hv - 0.055, 0.008, wc(MUTED_OCHRE));
      }
    });
  } else {
    // Classic brick sawtooth foundry + rear smokestack terrace
    const wall = wc(pick(P.bricks, r(2)));
    const mv0 = -hv + 0.18, mv1 = hv - 0.12;
    const bBase = plinth(f, u0, mv0, u1, mv1, 0.008, 0.026, wc(P.concrete[3]), 0.004);
    const h = FLOOR_H * 2.0;
    f.rbox(s, u0, mv0, u1, mv1, bBase, h, wall, { top: wc(P.slateDark) });
    const topY = cornice(f, u0, mv0, u1, mv1, bBase + h, wc(P.limestone[2]), 0.014, 0.020);
    windowsAround(f, u0, mv0, u1, mv1, [bBase + 0.026, bBase + 0.026 + FLOOR_H], seed, {
      wFrac: 0.58,
      lit: boarded ? 0 : lit,
      sill: wc(P.limestone[2]),
    });
    const nTeeth = Math.max(2, Math.round((mv1 - mv0) / 0.2));
    const toothRoofs: RGB[] = [P.slate, P.terracottaDark, rgb('#5d7c96'), rgb('#6b6f5a')];
    const fRoof = wc(toothRoofs[Math.floor(r(9) * 4)]);
    if (fk < 0.35) {
      sawtooth(f, u0 + 0.008, mv0 + 0.008, u1 - 0.008, mv1 - 0.008, topY, nTeeth, 0.082, fRoof, rgb('#9fb7bf'), 0);
    } else if (fk < 0.65) {
      // Clerestory monitor foundry
      pitchedRoof(f, u0, mv0, u1, mv1, topY, 0.065, fRoof, {
        kind: 'gable',
        ridgeU: true,
        overhang: 0.014,
        gableWall: wall,
        trim: wc(P.limestone[2]),
        ridgeCap: false,
      });
      const mMid = (mv0 + mv1) / 2, mHalf = Math.min(0.065, (mv1 - mv0) * 0.22);
      f.rbox(s, u0 + 0.05, mMid - mHalf, u1 - 0.05, mMid + mHalf, topY + 0.036, 0.046, wall);
      for (const sd of [0, 2]) {
        windowRows(f, u0 + 0.05, mMid - mHalf, u1 - 0.05, mMid + mHalf, sd, [topY + 0.044], seed + 31, {
          bays: Math.max(2, Math.round((u1 - u0 - 0.1) / 0.12)),
          wFrac: 0.7,
          winH: 0.028,
          lit: boarded ? 0 : lit * 0.7,
          sill: null,
          noFloors: true,
        });
      }
      pitchedRoof(f, u0 + 0.05, mMid - mHalf, u1 - 0.05, mMid + mHalf, topY + 0.082, 0.032, fRoof, {
        kind: 'gable',
        ridgeU: true,
        overhang: 0.01,
        trim: wc(P.limestone[2]),
      });
    } else if (fk < 0.85) {
      // Barrel-vaulted foundry shed
      const rise = Math.min(0.085, (mv1 - mv0) * 0.22);
      f.barrelU(s, u0 + 0.008, u1 - 0.008, mv0 + 0.008, mv1 - 0.008, topY + 0.002, rise, fRoof, 8, 0, wall);
      detail(f, () => {
        for (const frac of [0.25, 0.5, 0.75]) {
          const ru = u0 + 0.008 + frac * (u1 - u0 - 0.016);
          barrelRibU(f, f.b.m, ru - 0.006, ru + 0.006, mv0 + 0.008, mv1 - 0.008, topY + 0.002, rise, P.steelDark, 8);
        }
      });
    } else {
      // Stepped brick parapet + hipped roof
      f.rbox(s, u0 + 0.012, mv1 - 0.024, u1 - 0.012, mv1 - 0.002, topY, 0.032, wall, { top: wc(P.limestone[2]) });
      pitchedRoof(f, u0 + 0.006, mv0 + 0.006, u1 - 0.006, mv1 - 0.026, topY, 0.08, fRoof, {
        kind: 'hip',
        overhang: 0.012,
        trim: wc(P.limestone[2]),
      });
    }

    // Rear smokestacks clear of mv0 wall + horizontal brick flue ducts & aviation warning light
    for (const sx of [u0 + 0.10, u0 + 0.26]) {
      f.box(s, sx, 0.008, -hv + 0.095, 0.096, 0.072, 0.096, wc(P.bricks[0]));
      f.rbox(s, sx - 0.026, -hv + 0.143, sx + 0.026, mv0, 0.024, 0.054, wc(P.bricks[0]));
      f.cyl(s, sx, 0.080, -hv + 0.095, 0.040, 0.44, wc(P.bricks[0]), 10, 0.028);
      f.cyl(m, sx, 0.28, -hv + 0.095, 0.038, 0.010, P.steelDark, 10);
      f.cyl(s, sx, 0.46, -hv + 0.095, 0.032, 0.032, wc(P.red), 10, 0.034);
      f.cyl(s, sx, 0.492, -hv + 0.095, 0.034, 0.016, wc(P.white), 10, 0.034);
      if (!boarded) plume(f, sx, 0.508, -hv + 0.095, 0.04, 3, rgb('#bdbbb6'));
    }
    if (lit > 0 && !boarded) {
      f.box(f.b.e, u0 + 0.10, 0.512, -hv + 0.095, 0.016, 0.014, 0.016, BEACON, { e: 3.85 });
    }
    detail(f, () => {
      // stack ladder, freight roll-up door behind front awning, coal heap, steam main
      propLadder(f, u0 + 0.10, -hv + 0.133, 0, 1, 0.08, 0.46, wc(P.steel), 0.003);
      f.face(s, 0, mv1, 0, 1, -0.11, 0.11, bBase, bBase + 0.098, wc(P.steelDark), 0, 0.006);
      f.cyl(s, u0 + 0.46, 0.008, -hv + 0.1, 0.058, 0.046, wc(COAL_DARK), 8, 0.006);
      const py = bBase + FLOOR_H + 0.008;
      f.hcylV(m, mv0 + 0.04, mv1 - 0.04, u0 - 0.018, py, 0.011, wc(P.steel), 6, true);
      for (const pv of [mv0 + 0.05, mv1 - 0.05]) f.box(m, u0 - 0.018, 0.008, pv, 0.014, py - 0.012, 0.014, wc(P.steelDark));
      if (!boarded) {
        propBarrel(f, -hu + 0.1, hv - 0.07, 0.008, wc(P.copperDark));
        propBarrel(f, -hu + 0.137, hv - 0.075, 0.008, wc(SLATE_BLUE));
        propPallet(f, -hu + 0.24, hv - 0.065, 0.008, wc(P.hvac), 2);
      }
    });
    detail(f, () => {
      // loading bays on the +u wall, downpipes and a second steam main; roof vents over the foundry floor
      const frame = wc(P.limestone[2]), iron = wc(P.steelDark);
      const side = wallRef(u0, mv0, u1, mv1, 1), back = wallRef(u0, mv0, u1, mv1, 2);
      for (const t of [-side.w * 0.22, side.w * 0.1]) dockDoor(f, side, t, bBase, 0.096, 0.088, frame, wc(P.steel));
      wallDoor(f, side, side.w * 0.34, bBase, 0.08, wc(P.door), frame, iron);
      for (const t of [-side.w / 2 + 0.014, side.w / 2 - 0.014]) wallDownpipe(f, side, t, bBase, bBase + h, iron);
      wallPipe(f, side, -side.w * 0.42, side.w * 0.42, bBase + 0.118, wc(P.copperDark));
      wallVent(f, back, back.w * 0.2, bBase + FLOOR_H * 0.55, 0.06, 0.036, frame);
      wallDuct(f, back, back.w * 0.38, bBase, bBase + h + 0.02, iron);
      if (!boarded) {
        propPallet(f, u1 + 0.022, -0.01, 0.008, wc(P.woodLight), 2);
        propForklift(f, u1 + 0.022, 0.09, 0.008, -1, wc(P.yellow));
      }
    });
    if (!boarded) lorry(f, hu - 0.18, hv - 0.06, 0.008, true, wc(P.white), wc(P.red));
    awning(f, 0, -0.14, 0.14, mv1, bBase + 0.11, 0.04, wc(P.steelDark));
    cargoCrates(f, hu - 0.14, hv - 0.068, 0.008, seed, { count: 3, scale: 0.7 });
  }
}

function buildGranary(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 17 + lot.ty;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, 0.008);

  if (era <= 2) {
    const u0 = -hu + 0.08, u1 = hu - 0.08, v0 = -hv + 0.08, v1 = hv - 0.14;
    const bBase = plinth(f, u0, v0, u1, v1, 0.008, 0.040, wc(P.limestone[2]), 0.006);
    const h = FLOOR_H * 1.5;
    f.rbox(s, u0, v0, u1, v1, bBase, h, wc(P.limestone[1]));
    for (const bu of [u0 + 0.06, (u0 + u1) / 2, u1 - 0.06]) {
      f.box(s, bu, bBase, v1 + 0.004, 0.024, h - 0.02, 0.012, wc(P.limestone[3]));
    }
    f.face(s, 0, v1, 0, 1, -0.05, 0.05, bBase, bBase + 0.095, wc(P.timber), 0, 0.006);
    if (lit > 0 && !boarded) {
      f.box(f.b.e, 0, bBase + 0.104, v1 + 0.012, 0.022, 0.020, 0.014, WARM_LANTERN, { e: 2.82 });
    }
    pitchedRoof(f, u0, v0, u1, v1, bBase + h, 0.11, wc(P.terracotta), {
      kind: 'clipped_gable',
      ridgeU: true,
      overhang: 0.022,
      trim: wc(P.timber),
      gableWall: wc(P.limestone[1]),
    });
    // Stone grain bin + crates cleanly inside yard
    f.cyl(s, -hu + 0.14, 0.008, hv - 0.08, 0.052, 0.085, wc(P.limestone[2]), 8);
    f.cyl(s, -hu + 0.14, 0.093, hv - 0.08, 0.058, 0.048, wc(P.thatch), 8, 0.006);
    detail(f, () => {
      // loft ladder and filled grain sacks by the door
      propLadder(f, -0.18, v1, 0, 1, bBase, bBase + h - 0.02, wc(P.woodLight), 0.012);
      if (!boarded) {
        for (const bu of [0.11, 0.15]) f.box(s, bu, 0.008, hv - 0.07, 0.034, 0.034, 0.028, wc(P.thatch), { top: wc(P.woodLight) });
        f.box(s, 0.13, 0.042, hv - 0.07, 0.034, 0.022, 0.026, wc(P.thatch));
      }
    });
    cargoCrates(f, hu - 0.15, hv - 0.075, 0.008, seed, { count: 2, scale: 0.65, barrels: true });
    return;
  }

  // Era >= 3: Even-column silo battery flanking grounded vertical headhouse tower + clear gallery
  const cols = lot.w >= 2 ? 4 : 2;
  const sr = Math.min(0.082, (hu - 0.16) / (cols * 1.15));
  const cylH = 0.36;
  const svRows = [-hv * 0.36, 0.06];
  const aisleHalf = 0.07;
  const halfSpan = cols / 2;
  const suList: number[] = [];
  for (let i = 0; i < halfSpan; i++) {
    const off = aisleHalf + sr + 0.03 + (i / Math.max(1, halfSpan - 1 || 1)) * Math.max(0, hu - 0.12 - (aisleHalf + sr + 0.03) - sr);
    suList.push(-off, off);
  }
  suList.sort((a, b) => a - b);

  for (const su of suList) {
    for (const sv of svRows) {
      f.cyl(s, su, 0.008, sv, sr, cylH, wc(P.concrete[2]), 12);
      f.dome(m, su, 0.008 + cylH, sv, sr, wc(P.steel), 12, 3, 0.85);
    }
  }

  // Vertical elevator headhouse tower grounded at y = 0.008 in central aisle
  const hvHead = (svRows[0] + svRows[1]) / 2;
  f.rbox(s, -0.055, hvHead - 0.055, 0.055, hvHead + 0.055, 0.008, 0.54, wc(P.concrete[1]), { top: wc(P.flatRoof[0]) });
  f.rbox(m, -0.06, hvHead - 0.06, 0.06, hvHead + 0.06, 0.548, 0.024, wc(P.steelDark));

  // Elevated conveyor gallery strictly above silo domes (dome peak <= 0.368 + 0.070 = 0.438; gallery at 0.460..0.515)
  const gU0 = suList[0] - 0.03, gU1 = suList[suList.length - 1] + 0.03;
  f.rbox(m, gU0, hvHead - 0.045, gU1, hvHead + 0.045, 0.460, 0.055, wc(P.steelDark), { top: wc(P.steel) });
  for (const su of suList) {
    for (const sv of svRows) {
      f.box(m, su, 0.008 + cylH, sv, 0.016, 0.092, 0.016, P.steel);
    }
    f.rbox(m, su - 0.01, svRows[0], su + 0.01, svRows[1], 0.448, 0.012, P.steelDark);
  }

  // Receiving weighbridge shed
  windowedBlock(
    f,
    -hu + 0.09,
    hv - 0.18,
    hu - 0.09,
    hv - 0.06,
    0.008,
    1,
    {
      wall: wc(P.concrete[1]),
      trim: wc(P.steel),
      roof: wc(P.flatRoof[0]),
      bayW: 0.18,
      lit,
      boarded,
      blind: [2],
    },
    seed
  );
  cargoCrates(f, hu - 0.14, hv - 0.065, 0.008, seed + 5, { count: 2, scale: 0.6 });
  detail(f, () => {
    // silo hoops (two on the street row), a silo ladder, gallery windows and a pallet of sacks
    svRows.forEach((sv, row) => {
      for (const su of suList) for (const hy of row === 1 ? [0.12, 0.25] : [0.2]) propHoop(f, su, sv, 0.008 + hy, sr + 0.003, 0.009, wc(P.steelDark));
    });
    propLadder(f, suList[0], svRows[1] + sr, 0, 1, 0.012, 0.008 + cylH, wc(P.steelDark), 0.007);
    for (let k = 0; k < 6; k++) {
      const wu = gU0 + ((k + 0.5) / 6) * (gU1 - gU0);
      f.face(s, wu, hvHead + 0.045, 0, 1, -0.012, 0.012, 0.476, 0.498, DARK_RECESS, 0, 0.002);
    }
    // headhouse dust cyclone, grain loading spout & weighbridge shed canopy
    f.cyl(m, 0.03, 0.572, hvHead, 0.018, 0.042, wc(P.steel), 7, 0.008);
    f.hcylV(m, hvHead + 0.045, hv - 0.18, 0, 0.24, 0.01, wc(P.steel), 6, true);
    f.rbox(m, -0.1, hv - 0.06, 0.1, hv - 0.032, 0.088, 0.008, wc(P.steelDark));
    if (!boarded) propPallet(f, -0.1, hv - 0.036, 0.008, wc(P.thatch), 2);
    // boundary fence behind the bins and along the sides, grain spilt under the loading spout
    const post = wc(P.steelDark);
    propFenceRun(f, -hu + 0.034, -hv + 0.034, hu - 0.034, -hv + 0.034, 0.008, post);
    propFenceRun(f, -hu + 0.034, -hv + 0.034, -hu + 0.034, hv - 0.2, 0.008, post);
    propFenceRun(f, hu - 0.034, -hv + 0.034, hu - 0.034, hv - 0.2, 0.008, post);
    if (!boarded) propHeap(f, -hu + 0.1, hv - 0.215, 0.008, 0.028, 0.022, wc(CROP_GOLD));
  });
}

function buildForge(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 61 + lot.ty;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 2 ? P.paving : P.asphalt), 0, 0.008);

  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.08, v1 = hv - 0.15;
  // Era 4+ luminance rescue: weathered steel cladding (#64707c) on a pale plinth instead of dark slate monolith
  const wall = wc(era <= 2 ? P.limestone[3] : era === 3 ? P.bricks[2] : rgb('#64707c'));
  const bBase = plinth(f, u0, v0, u1, v1, 0.008, 0.030, wc(era >= 4 ? P.concrete[1] : P.slateDark), 0.004);
  const hallH = FLOOR_H * 1.75;

  f.rbox(s, u0, v0, u1, v1, bBase, hallH, wall, { top: wc(P.slateDark) });
  // Corner buttresses / structural steel pilasters
  const buttCol = era >= 4 ? wc(P.concrete[2]) : shade(wall, 0.85);
  for (const [bu, bv] of [
    [u0 + 0.015, v0 + 0.015],
    [u1 - 0.015, v0 + 0.015],
    [u0 + 0.015, v1 - 0.015],
    [u1 - 0.015, v1 - 0.015],
  ]) {
    f.box(s, bu, bBase, bv, 0.032, hallH - 0.01, 0.032, buttCol);
  }
  windowsAround(f, u0, v0, u1, v1, [bBase + 0.032], seed, {
    wFrac: 0.55,
    lit: boarded ? 0 : lit,
    sill: wc(era >= 4 ? P.concrete[2] : P.slate),
  }, [1, 2, 3]);

  const roofTop = pitchedRoof(f, u0, v0, u1, v1, bBase + hallH, 0.105, wc(P.slateDark), {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.022,
    trim: wc(P.steelDark),
    gableWall: wall,
  });
  // Louvered ridge ventilator cupola (steady warm furnace-monitor glow e = 2.75)
  const vm = (v0 + v1) / 2;
  roofCourses(f, u0, u1, v1 + 0.022, bBase + hallH + 0.014, vm, bBase + hallH + 0.119, 4, wc(shade(P.slateDark, 1.28)));
  detail(f, () => {
    // wagon doors and louvres in the side walls, iron pilasters, quench water pipe and a fuel bunker behind
    const iron = wc(P.steelDark), frame = wc(era >= 4 ? P.concrete[1] : P.limestone[2]);
    const side = wallRef(u0, v0, u1, v1, 1), back = wallRef(u0, v0, u1, v1, 2);
    dockDoor(f, side, -side.w * 0.2, bBase, 0.11, 0.1, frame, wc(P.door));
    for (const t of [-side.w * 0.02, side.w * 0.2]) wallBox(f, f.b.s, side, t, bBase, 0.024, hallH - 0.02, 0.012, buttCol);
    wallVent(f, side, side.w * 0.32, bBase + hallH * 0.68, 0.055, 0.032, frame);
    wallVent(f, side, -side.w * 0.2, bBase + hallH * 0.7, 0.055, 0.03, frame);
    wallPipe(f, side, side.w * 0.04, side.w * 0.44, bBase + hallH * 0.56, wc(P.copperDark));
    wallDownpipe(f, side, side.w / 2 - 0.04, bBase, bBase + hallH, iron);
    wallDoor(f, back, back.w * 0.22, bBase, 0.085, wc(P.door), frame);
    wallDuct(f, back, -back.w * 0.06, bBase, bBase + hallH, iron);
    if (!boarded) {
      propHeap(f, -0.08, -hv + 0.042, 0.008, 0.022, 0.03, wc(COAL_DARK));
      propHeap(f, -0.035, -hv + 0.042, 0.008, 0.019, 0.024, wc(COAL_DARK));
      propStock(f, 0.22, -hv + 0.044, 0.008, 0.16, wc(P.steelDark));
    }
  });
  if (u1 - u0 >= 0.42) {
    f.rbox(m, u0 + 0.18, vm - 0.036, u1 - 0.18, vm + 0.036, roofTop - 0.018, 0.038, P.steelDark);
    if (lit > 0 && !boarded) {
      f.face(f.b.e, 0, vm + 0.036, 0, 1, -(u1 - u0) * 0.22, (u1 - u0) * 0.22, roofTop - 0.008, roofTop + 0.01, FORGE_EMBER, 2.75, 0.002);
    }
  }

  // Banded blast furnace chimney + horizontal brick/steel flue + smoke plume
  const fx = -hu + 0.16, fz = v0 + 0.10;
  f.box(s, fx, 0.008, fz, 0.135, 0.10, 0.135, wc(era <= 2 ? P.limestone[3] : P.bricks[0]));
  f.cyl(s, fx, 0.108, fz, 0.072, 0.37, wc(era <= 2 ? P.limestone[3] : P.bricks[0]), 8, 0.046);
  for (const by of [0.18, 0.29, 0.40]) {
    f.cyl(m, fx, by, fz, 0.070 - (by - 0.108) * 0.06, 0.010, P.steelDark, 8);
  }
  f.cyl(m, fx, 0.478, fz, 0.052, 0.016, P.steelDark, 8);
  if (!boarded) plume(f, fx, 0.496, fz, 0.036, 3, rgb('#c2beb8'));

  // Arched hearth portal + iron smoke hood (steady furnace ember glow e = 2.78)
  archFace(f, s, 0, v1, 0, 1, 0, 0.102, bBase, bBase + 0.125, wc(P.limestone[3]), 0, 0.004);
  const glowing = lit > 0 && !boarded;
  archFace(f, glowing ? f.b.e : s, 0, v1, 0, 1, 0, 0.075, bBase, bBase + 0.105, glowing ? FORGE_EMBER : DARK_RECESS, glowing ? 2.78 : 0, 0.007);
  f.box(m, 0, bBase + 0.125, v1 + 0.024, 0.21, 0.020, 0.048, P.steelDark);

  // Stone-rimmed water quench trough (replaces harsh yellow slab) + anvil + crates
  f.rbox(s, -0.14, hv - 0.115, -0.02, hv - 0.055, 0.008, 0.020, wc(P.limestone[2]));
  f.rbox(f.b.g, -0.125, hv - 0.102, -0.035, hv - 0.068, 0.028, 0.005, P.water);
  f.cyl(s, hu - 0.15, 0.008, hv - 0.09, 0.038, 0.042, wc(P.timber), 8);
  f.box(m, hu - 0.15, 0.050, hv - 0.09, 0.068, 0.028, 0.032, P.steelDark);
  detail(f, () => {
    // fuel heap, bar stock, a hammer left on the anvil and the quench barrel
    f.cyl(s, 0.11, 0.008, hv - 0.075, 0.046, 0.038, wc(COAL_DARK), 7, 0.005);
    for (let k = 0; k < 3; k++) f.box(m, 0.225, 0.008, hv - 0.1 + k * 0.022, 0.09, 0.009, 0.01, wc(k === 1 ? P.steel : P.steelDark));
    f.box(s, hu - 0.14, 0.078, hv - 0.09, 0.008, 0.008, 0.04, wc(P.woodLight));
    f.box(m, hu - 0.14, 0.078, hv - 0.062, 0.022, 0.014, 0.016, P.steel);
    if (!boarded) propBarrel(f, -0.21, hv - 0.085, 0.008, wc(P.timber), 1.15);
    f.box(m, u1 - 0.05, bBase, v1 + 0.008, 0.01, hallH - 0.012, 0.01, wc(P.steelDark));
  });
  cargoCrates(f, -hu + 0.14, hv - 0.075, 0.008, seed + 3, { count: 2, scale: 0.64, barrels: true });
}

function buildPowerPlant(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 83 + lot.ty;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.008);

  const u0 = -hu + 0.07, u1 = hu - 0.07, v1 = hv - 0.07;

  detail(f, () => {
    // boundary fence round the works and hazard-striped gate posts on the road side
    const post = wc(era <= 2 ? P.timber : P.steelDark);
    const e = 0.034;
    propFenceRun(f, -hu + e, -hv + e, hu - e, -hv + e, 0.008, post);
    propFenceRun(f, -hu + e, -hv + e, -hu + e, hv - e, 0.008, post);
    propFenceRun(f, hu - e, -hv + e, hu - e, hv - e, 0.008, post);
    for (const pu of [-0.22, 0.22]) {
      f.box(s, pu, 0.008, hv - 0.032, 0.018, 0.052, 0.018, wc(P.concrete[0]));
      propStripes(f, pu, hv - 0.023, 0, 1, -0.009, 0.009, 0.012, 0.04, 0.0016);
    }
  });

  if (era >= 5) {
    // Architectural geothermal & solar-thermal clean-energy plant (zero banned neon cyan/violet)
    const hallU1 = Math.max(-0.02, -hu * 0.04);
    const hTop = windowedBlock(
      f,
      u0,
      0.02,
      hallU1,
      v1,
      0.008,
      2,
      {
        wall: wc(P.modern[1]),
        trim: wc(P.steel),
        roof: wc(P.flatRoof[1]),
        floorH: FLOOR_H * 0.95,
        bayW: 0.16,
        piers: true,
        office: true,
        entrance: false,
        lit,
        boarded,
      },
      seed
    );
    roofClutter(f, u0, 0.02, hallU1, v1, hTop, seed);

    // Central heat-exchanger drum + muted glass dome
    const dR = Math.min(0.16, hu * 0.28, hv * 0.26);
    const cu = hu * 0.44, cv = -hv * 0.24;
    f.cyl(s, cu, 0.008, cv, dR * 1.08, 0.032, wc(P.concrete[2]), 14);
    f.cyl(s, cu, 0.040, cv, dR, 0.17, wc(P.modern[0]), 14);
    for (const ry of [0.09, 0.15, 0.20]) {
      f.cyl(m, cu, ry, cv, dR * 1.03, 0.008, wc(P.steel), 14);
    }
    f.dome(f.b.g, cu, 0.210, cv, dR * 0.80, boarded ? rgb('#232a33') : wc(MUTED_GLASS), 12, 4, 0.72);

    // Twin heat-recovery stacks + aligned manifold routed into condenser drum
    const stackV = -hv * 0.36;
    for (const su of [-hu * 0.46, -hu * 0.18]) {
      f.cyl(m, su, 0.008, stackV, 0.042, 0.36, wc(P.steel), 10);
      f.cyl(m, su, 0.32, stackV, 0.048, 0.018, P.steelDark, 10);
      if (!boarded) plume(f, su, 0.34, stackV, 0.034, 3, rgb('#e4e2dc'));
    }
    f.hcylU(m, -hu * 0.46, cu + 0.012, stackV, 0.15, 0.014, P.steel, 6, true);
    f.hcylV(m, stackV - 0.012, cv, cu, 0.15, 0.014, P.steel, 6, true);
    if (cu + hu * 0.18 > 0.45) {
      f.box(m, (cu - hu * 0.18) * 0.5, 0.008, stackV, 0.020, 0.130, 0.020, P.steelDark);
    }
    if (Math.abs(stackV - cv) > dR * 1.08 + 0.012) {
      f.box(m, cu, 0.008, stackV, 0.020, 0.134, 0.020, P.steelDark);
      f.cyl(m, cu, 0.132, stackV, 0.020, 0.036, P.steelDark, 8);
    }

    // Grounded tilted solar-thermal collector wing on +u/+v
    const pU0 = hallU1 + 0.08, pU1 = u1 - 0.02, pV0 = 0.08, pV1 = v1 - 0.02;
    if (pU1 - pU0 >= 0.18 && pV1 - pV0 >= 0.18) {
      const sCol = wc(MUTED_SOLAR);
      for (const pv of [pV0 + 0.05, pV1 - 0.05]) {
        f.box(m, (pU0 + pU1) / 2, 0.008, pv, pU1 - pU0 - 0.04, 0.036, 0.016, P.steelDark);
        // angled collector glass sheet (high at -v, low at +v)
        f.quad(f.b.g, [pU0, 0.042, pv + 0.042], [pU1, 0.042, pv + 0.042], [pU1, 0.064, pv - 0.042], [pU0, 0.064, pv - 0.042], sCol);
        f.quad(m, [pU0, 0.062, pv - 0.042], [pU1, 0.062, pv - 0.042], [pU1, 0.04, pv + 0.042], [pU0, 0.04, pv + 0.042], P.steelDark);
      }
    }
    detail(f, () => {
      // stack ladders, condenser exhaust vents, manifold valves and a guard rail
      for (const su of [-hu * 0.46, -hu * 0.18]) propLadder(f, su, stackV + 0.042, 0, 1, 0.012, 0.32, wc(P.steelDark), 0.007);
      propVent(f, cu - dR * 0.4, cv + dR * 0.4, 0.21, wc(P.steel));
      propValve(f, -hu * 0.02, stackV, 0.163);
      propValve(f, cu * 0.5, stackV, 0.163);
      if (pU1 - pU0 >= 0.18) propRail(f, pU0, hv - 0.045, pU1, hv - 0.045, 0.008, wc(P.steel));
    });
  } else if (era === 4) {
    // Nuclear / combined-cycle station with non-overlapping 1x1 clearances
    const hallU1 = -0.02;
    const hTop = windowedBlock(
      f,
      u0,
      0.06,
      hallU1,
      v1,
      0.008,
      2,
      {
        wall: wc(P.concrete[0]),
        trim: wc(P.concrete[2]),
        roof: wc(P.flatRoof[0]),
        bayW: 0.16,
        lit,
        boarded,
      },
      seed
    );
    hvac(f, (u0 + hallU1) / 2, (0.06 + v1) / 2, hTop, 0.09, 0.08, 0.032);

    const dR = Math.min(0.15, hu * 0.28, hv * 0.26);
    const cu = hu * 0.46, cv = -hv * 0.20;
    f.cyl(s, cu, 0.008, cv, dR, 0.24, wc(P.concrete[2]), 14);
    f.dome(s, cu, 0.248, cv, dR, wc(P.concrete[3]), 14, 4, 0.95);
    for (const [du, dv] of [
      [dR * 0.95, 0],
      [-dR * 0.95, 0],
      [0, dR * 0.95],
      [0, -dR * 0.95],
    ]) {
      f.box(s, cu + du, 0.008, cv + dv, 0.022, 0.22, 0.022, wc(P.concrete[1]));
    }

    // Hyperbolic cooling tower on basin + 6 struts (clear of containment & hall)
    const kR = Math.min(0.135, hu * 0.26, hv * 0.24);
    const ku = -hu * 0.46, kv = -hv * 0.38;
    f.cyl(f.b.g, ku, 0.008, kv, kR * 1.04, 0.010, P.water, 12);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      f.box(s, ku + Math.cos(a) * kR * 0.92, 0.018, kv + Math.sin(a) * kR * 0.92, 0.016, 0.030, 0.016, wc(P.concrete[2]));
    }
    f.cyl(s, ku, 0.048, kv, kR, 0.14, wc(P.concrete[1]), 12, kR * 0.72);
    f.cyl(s, ku, 0.188, kv, kR * 0.72, 0.11, wc(P.concrete[2]), 12, kR * 0.66);
    f.cyl(s, ku, 0.298, kv, kR * 0.66, 0.08, wc(P.concrete[3]), 12, kR * 0.80);

    // Grounded L-shaped steam pipe bridge (turbine hall -> containment) + mini switchyard
    const pipeV = 0.11;
    f.hcylU(m, -0.05, cu + 0.012, pipeV, 0.13, 0.014, P.steel, 6, true);
    f.hcylV(m, cv, pipeV + 0.012, cu, 0.13, 0.014, P.steel, 6, true);
    f.cyl(m, cu, 0.112, pipeV, 0.020, 0.036, P.steelDark, 8);
    f.box(m, cu, 0.008, pipeV, 0.020, 0.110, 0.020, P.steelDark);
    if (cu > 0.35) {
      f.box(m, cu * 0.5, 0.008, pipeV, 0.020, 0.110, 0.020, P.steelDark);
    }
    f.box(m, hu * 0.46, 0.008, hv * 0.48, 0.11, 0.08, 0.09, wc(P.steelDark));
    f.cyl(s, hu * 0.43, 0.088, hv * 0.48, 0.012, 0.04, wc(P.terracottaDark), 6);
    f.cyl(s, hu * 0.49, 0.088, hv * 0.48, 0.012, 0.04, wc(P.terracottaDark), 6);
    // Tall red/white aviation-banded stack + steam plumes (strong silhouette at default zoom)
    const stTop = bandedStack(f, 0.02, -hv * 0.74, 0.008, 0.78, 0.042, wc(P.red), wc(P.white));
    if (!boarded) {
      plume(f, 0.02, stTop, -hv * 0.74, 0.05, 4, rgb('#d9d7d2'));
      plume(f, ku, 0.378, kv, 0.06, 4);
      if (lit > 0) f.box(f.b.e, 0.02, stTop + 0.01, -hv * 0.74, 0.016, 0.016, 0.016, BEACON, { e: 3.85 });
    }
    // Light switchyard gravel apron + yellow safety curb
    f.rbox(s, hu * 0.28, hv * 0.30, hu * 0.64, hv * 0.66, 0.008, 0.004, wc(P.gravel));
    detail(f, () => {
      // chimney ladder, containment band, transformer cooling fins, steam valves and switchyard safety rail
      propLadder(f, 0.02, -hv * 0.74 + 0.04, 0, 1, 0.012, 0.74, wc(P.steelDark), 0.004);
      propHoop(f, cu, cv, 0.18, dR + 0.003, 0.012, wc(P.concrete[0]), 14);
      for (const side of [-1, 1]) f.box(m, hu * 0.46 + side * 0.064, 0.018, hv * 0.48, 0.014, 0.062, 0.072, wc(P.steel));
      propValve(f, 0.08, pipeV, 0.144);
      propValve(f, cu * 0.62, pipeV, 0.144);
      const su0 = hu * 0.28, su1 = hu * 0.64, sv0 = hv * 0.30, sv1 = hv * 0.66;
      propRail(f, su0, sv1, su1, sv1, 0.012, wc(P.yellow));
      propRail(f, su1, sv0, su1, sv1 - 0.07, 0.012, wc(P.yellow));
    });
  } else if (era <= 2) {
    // Early steam / hydraulic dynamo works (no modern hyperbolic cooling towers)
    const hTop = windowedBlock(
      f,
      u0,
      0.02,
      u1,
      v1,
      0.008,
      2,
      {
        wall: wc(P.bricks[0]),
        trim: wc(P.limestone[1]),
        roof: wc(P.slateDark),
        bayW: 0.18,
        cornice: false,
        parapet: false,
        lit,
        boarded,
      },
      seed
    );
    pitchedRoof(f, u0, 0.02, u1, v1, hTop, 0.095, wc(P.slateDark), {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.02,
      trim: wc(P.timber),
      gableWall: wc(P.bricks[0]),
    });
    roofStrips(f, u0, u1, v1 + 0.02, hTop + 0.014, (0.02 + v1) / 2, hTop + 0.109, 6, wc(rgb('#9dbdc4')), 0.22, 0.16, 0.8);
    for (const sx of [-hu * 0.40, hu * 0.40]) {
      f.box(s, sx, 0.008, -hv + 0.14, 0.11, 0.06, 0.11, wc(P.limestone[2]));
      f.cyl(s, sx, 0.068, -hv + 0.14, 0.042, 0.42, wc(P.bricks[1]), 10, 0.028);
      f.cyl(m, sx, 0.30, -hv + 0.14, 0.039, 0.009, P.steelDark, 10);
    }
    f.cyl(s, 0, 0.008, -hv + 0.14, 0.10, 0.068, wc(COAL_DARK), 8, 0.02);
    detail(f, () => {
      // stack ladders and the coal wagon that feeds the boilers
      propLadder(f, -hu * 0.40, -hv + 0.181, 0, 1, 0.068, 0.46, wc(P.steelDark), 0.002);
      if (!boarded) {
        propCart(f, -0.04, -hv + 0.29, 0.008, wc(P.wood), wc(COAL_DARK));
        propBarrel(f, u0 + 0.05, hv - 0.042, 0.008, wc(P.timber));
        propBarrel(f, u0 + 0.09, hv - 0.04, 0.008, wc(P.copperDark));
      }
    });
  } else {
    // Era 3 classic thermal station
    const hTop = windowedBlock(
      f,
      u0,
      0.04,
      u1,
      v1,
      0.008,
      2,
      {
        wall: wc(P.bricks[0]),
        trim: wc(P.limestone[2]),
        roof: wc(P.flatRoof[0]),
        bayW: 0.16,
        piers: true,
        parapet: true,
        lit,
        boarded,
      },
      seed
    );
    sawtooth(f, u0 + 0.025, 0.065, u1 - 0.025, v1 - 0.025, hTop, 2, 0.05, wc(P.slate), P.winDay, 0);

    const kR = Math.min(0.135, hu * 0.23, hv * 0.24);
    for (const cx of [-hu * 0.48, hu * 0.48]) {
      const kz = -hv * 0.42;
      f.cyl(f.b.g, cx, 0.008, kz, kR * 1.04, 0.010, P.water, 12);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        f.box(s, cx + Math.cos(a) * kR * 0.92, 0.018, kz + Math.sin(a) * kR * 0.92, 0.015, 0.028, 0.015, wc(P.concrete[2]));
      }
      f.cyl(s, cx, 0.046, kz, kR, 0.14, wc(P.concrete[1]), 12, kR * 0.72);
      f.cyl(s, cx, 0.186, kz, kR * 0.72, 0.11, wc(P.concrete[2]), 12, kR * 0.66);
      f.cyl(s, cx, 0.296, kz, kR * 0.66, 0.08, wc(P.concrete[3]), 12, kR * 0.80);
    }
    f.cyl(s, 0, 0.008, -hv * 0.48, 0.046, 0.59, wc(P.bricks[1]), 10, 0.030);
    f.cyl(s, 0, 0.52, -hv * 0.48, 0.036, 0.042, wc(P.red), 10, 0.033);
    if (!boarded) {
      plume(f, 0, 0.60, -hv * 0.48, 0.04, 3, rgb('#cfcdc8'));
      for (const cx of [-hu * 0.48, hu * 0.48]) plume(f, cx, 0.376, -hv * 0.42, 0.05, 3);
    }
    if (lit > 0 && !boarded) {
      f.box(f.b.e, 0, 0.60, -hv * 0.48, 0.020, 0.020, 0.020, BEACON, { e: 3.85 });
    }
    detail(f, () => {
      // chimney ladder, tower rim hoops and a circulating-water main with its valves
      propLadder(f, 0, -hv * 0.48 + 0.046, 0, 1, 0.012, 0.52, wc(P.steel), 0.003);
      for (const cx of [-hu * 0.48, hu * 0.48]) propHoop(f, cx, -hv * 0.42, 0.37, kR * 0.80 + 0.003, 0.012, wc(P.steelDark));
      const pv = -0.03;
      f.hcylU(m, -hu * 0.48, hu * 0.48, pv, 0.06, 0.016, wc(P.steel), 6, true);
      for (const pu of [-hu * 0.34, 0, hu * 0.34]) f.box(m, pu, 0.008, pv, 0.016, 0.038, 0.024, wc(P.steelDark));
      propValve(f, -hu * 0.17, pv, 0.076);
      propValve(f, hu * 0.17, pv, 0.076);
    });
  }
}

function buildRecyclingCenter(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 43 + lot.ty;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.008);
  fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.034, wc(P.steelDark), 0.24, 0.008);

  const u0 = -hu + 0.07, u1 = 0.06 * (hu / 0.5), v0 = -hv + 0.08, v1 = hv - 0.15;
  const topY = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.008,
    2,
    {
      wall: wc(era <= 3 ? P.bricks[2] : P.modern[1]),
      trim: wc(P.concrete[0]),
      roof: wc(P.flatRoof[0]),
      bayW: 0.18,
      cornice: true,
      parapet: false,
      blind: [0],
      lit,
      boarded,
    },
    seed
  );
  sawtooth(f, u0 + 0.005, v0 + 0.005, u1 - 0.005, v1 - 0.005, topY, 2, 0.060, wc(P.copperDark), MUTED_GLASS, 0);

  // Front sorting bay portals + awning
  for (const bu of [u0 + (u1 - u0) * 0.28, u0 + (u1 - u0) * 0.72]) {
    f.face(s, bu, v1, 0, 1, -0.068, 0.068, 0.008, 0.105, wc(P.concrete[1]), 0, 0.004);
    f.face(s, bu, v1, 0, 1, -0.054, 0.054, 0.008, 0.092, DARK_RECESS, 0, 0.007);
    if (lit > 0 && !boarded) {
      f.face(f.b.e, bu, v1, 0, 1, -0.044, 0.044, 0.078, 0.088, WARM_LANTERN, 2.55, 0.009);
    }
  }
  awning(f, 0, u0 + 0.03, u1 - 0.03, v1, 0.118, 0.04, wc(P.steelDark));

  // 3 muted material-recovery hopper silos + overhead catwalk (zero banned primaries)
  const su = u1 + (hu - u1) * 0.54;
  const siloCols: RGB[] = [SLATE_BLUE, MUTED_SAGE, MUTED_OCHRE];
  const svStart = -hv + 0.16;
  const svStep = Math.min(0.16, (hv - 0.10 - svStart) / 2.2);
  for (let i = 0; i < 3; i++) {
    const sv = svStart + i * svStep;
    for (const [lu, lv] of [
      [-0.034, -0.034],
      [0.034, -0.034],
      [-0.034, 0.034],
      [0.034, 0.034],
    ]) {
      f.box(m, su + lu, 0.008, sv + lv, 0.010, 0.038, 0.010, P.steelDark);
    }
    f.cyl(s, su, 0.046, sv, 0.042, 0.025, wc(siloCols[i]), 10, 0.062);
    f.cyl(s, su, 0.071, sv, 0.062, 0.145, wc(siloCols[i]), 10);
    f.cyl(m, su, 0.216, sv, 0.064, 0.028, wc(P.steel), 10, 0.014);
  }
  f.rbox(m, su - 0.022, svStart, su + 0.022, svStart + 2 * svStep, 0.244, 0.008, P.steel);

  // Grounded inclined conveyor from hopper to sorting hall on 2 steel stanchion pairs
  const cv = hv - 0.19;
  const cU0 = u1 - 0.01, cU1 = Math.min(hu - 0.08, u1 + 0.16);
  const yHi = 0.135, yLo = 0.040, ch = 0.018, hw = 0.026;
  const beltCol = wc(P.steelDark);
  f.quad(m, [cU0, yHi + ch, cv - hw], [cU0, yHi + ch, cv + hw], [cU1, yLo + ch, cv + hw], [cU1, yLo + ch, cv - hw], P.steel);
  f.quad(m, [cU1, yLo, cv - hw], [cU1, yLo, cv + hw], [cU0, yHi, cv + hw], [cU0, yHi, cv - hw], shade(beltCol, 0.85));
  f.quad(m, [cU0, yHi, cv + hw], [cU1, yLo, cv + hw], [cU1, yLo + ch, cv + hw], [cU0, yHi + ch, cv + hw], beltCol);
  f.quad(m, [cU1, yLo, cv - hw], [cU0, yHi, cv - hw], [cU0, yHi + ch, cv - hw], [cU1, yLo + ch, cv - hw], beltCol);
  f.quad(m, [cU1, yLo, cv - hw], [cU1, yLo + ch, cv - hw], [cU1, yLo + ch, cv + hw], [cU1, yLo, cv + hw], beltCol);
  f.quad(m, [cU0, yHi, cv + hw], [cU0, yHi + ch, cv + hw], [cU0, yHi + ch, cv - hw], [cU0, yHi, cv - hw], beltCol);
  for (const frac of [0.28, 0.72]) {
    const lu = cU0 + (cU1 - cU0) * frac;
    const ly = yHi + (yLo - yHi) * frac;
    f.box(m, lu, 0.008, cv - hw, 0.012, ly - 0.004, 0.012, P.steelDark);
    f.box(m, lu, 0.008, cv + hw, 0.012, ly - 0.004, 0.012, P.steelDark);
  }
  f.box(m, cU1, 0.008, cv, 0.055, 0.045, 0.065, P.steel);

  detail(f, () => {
    // catwalk guard rails, hopper ladder and striped bay jambs
    const railV1 = svStart + 2 * svStep;
    propRail(f, su + 0.021, svStart, su + 0.021, railV1, 0.252, wc(P.yellow), 0.022);
    propLadder(f, su + 0.062, svStart + svStep, 1, 0, 0.012, 0.244, wc(P.steelDark), 0.006);
    for (const bu of [u0 + (u1 - u0) * 0.28, u0 + (u1 - u0) * 0.72]) propStripes(f, bu, v1, 0, 1, -0.066, 0.066, 0.093, 0.103, 0.0095);
    if (!boarded) {
      // colour-coded drop-off bins and the yard fork-lift
      [SLATE_BLUE, MUTED_SAGE, MUTED_OCHRE].forEach((col, k) => {
        const bu = -0.25 + k * 0.052;
        f.box(s, bu, 0.008, hv - 0.085, 0.038, 0.032, 0.032, wc(col));
        f.box(s, bu, 0.04, hv - 0.087, 0.042, 0.007, 0.036, wc(shade(col, 0.7)));
      });
      propForklift(f, 0.23, hv - 0.085, 0.008, -1, wc(P.yellow));
    }
  });

  // Muted scrap bales + cargo crates
  if (!boarded) {
    f.box(s, -0.02, 0.008, hv - 0.085, 0.055, 0.036, 0.045, wc(P.woodLight));
    f.box(s, 0.05, 0.008, hv - 0.085, 0.055, 0.036, 0.045, wc(P.hvac));
    f.box(s, 0.12, 0.008, hv - 0.085, 0.055, 0.036, 0.045, wc(P.copperDark));
    cargoCrates(f, -hu + 0.14, hv - 0.085, 0.008, seed, { count: 3, scale: 0.7 });
    if (lit > 0) lampPost(f, hu - 0.08, hv - 0.07, 0.008, 0.09, true);
  }
}

function buildSubstation(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 37 + lot.ty;

  // Concrete perimeter curb + crushed-stone gravel switchyard pad
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.008);
  pad(f, -hu + 0.05, -hv + 0.05, hu - 0.05, hv - 0.05, wc(rgb('#a69c8b')), 0.008, 0.005);
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.048, wc(P.steelDark), 0.18, 0.008);

  // Control relay house at rear (-v)
  const rTop = windowedBlock(
    f,
    -hu + 0.07,
    -hv + 0.07,
    hu - 0.07,
    -hv + 0.21,
    0.013,
    1,
    {
      wall: wc(era <= 3 ? P.bricks[1] : P.concrete[1]),
      trim: wc(P.limestone[2]),
      roof: wc(P.flatRoof[0]),
      bayW: 0.16,
      lit,
      boarded,
      parapet: era > 3,
      clutter: false,
      blind: [0],
    },
    seed
  );
  f.face(s, 0, -hv + 0.21, 0, 1, -0.028, 0.028, 0.013, 0.075, wc(P.steelDark), 0, 0.005);
  if (era <= 3) {
    // brick relay house under a slate roof with ridge ventilators
    pitchedRoof(f, -hu + 0.07, -hv + 0.07, hu - 0.07, -hv + 0.21, rTop, 0.075, wc(P.slate), {
      kind: 'gable',
      overhang: 0.012,
      gableWall: wc(P.bricks[1]),
      trim: wc(P.limestone[2]),
    });
    detail(f, () => {
      for (const vu of [-hu * 0.4, hu * 0.4]) propVent(f, vu, -hv + 0.14, rTop + 0.068, wc(P.steel));
    });
  } else {
    // flat control house: the incoming feeder lands on roof bushings beside the cooling plant
    f.rbox(s, -hu + 0.12, -hv + 0.11, -hu + 0.34, -hv + 0.17, rTop, 0.016, wc(P.concrete[0]));
    for (const bu of [-hu + 0.15, -hu + 0.23, -hu + 0.31]) {
      f.cyl(s, bu, rTop + 0.016, -hv + 0.14, 0.015, 0.03, wc(P.terracottaDark), 6);
      f.cyl(m, bu, rTop + 0.046, -hv + 0.14, 0.007, 0.02, P.steel, 5);
    }
    for (const du of [0.11, 0.2]) hvac(f, hu - du - 0.04, -hv + 0.14, rTop, 0.055, 0.055, 0.024);
    detail(f, () => {
      f.box(m, 0.02, rTop, -hv + 0.13, 0.006, 0.09, 0.006, P.steelDark);
      f.box(m, 0.02, rTop + 0.072, -hv + 0.13, 0.04, 0.005, 0.005, P.steelDark);
    });
  }

  // Radiator-fin transformer units with terracotta/limestone porcelain bushings
  const nTrans = Math.max(2, Math.round(hu * 2) + (hu > 0.6 ? 1 : 0));
  const tSpan = Math.max(0.28, hu * 2 - 0.36);
  const tv = 0.04;
  for (let i = 0; i < nTrans; i++) {
    const tu = -tSpan / 2 + (i / Math.max(1, nTrans - 1)) * tSpan;
    f.box(s, tu, 0.013, tv, 0.19, 0.016, 0.16, wc(P.concrete[1]));
    const tank = wc(era <= 3 ? rgb('#4f756b') : rgb('#55789a'));
    f.box(m, tu, 0.029, tv, 0.13, 0.115, 0.11, tank);
    // Radiator cooling fins + oil conservator drum
    f.box(m, tu - 0.074, 0.036, tv, 0.016, 0.095, 0.085, shade(tank, 1.3));
    f.box(m, tu + 0.074, 0.036, tv, 0.016, 0.095, 0.085, shade(tank, 1.3));
    f.box(m, tu - 0.035, 0.144, tv - 0.025, 0.010, 0.022, 0.010, P.steel);
    f.box(m, tu + 0.035, 0.144, tv - 0.025, 0.010, 0.022, 0.010, P.steel);
    f.hcylU(m, tu - 0.05, tu + 0.05, tv - 0.025, 0.172, 0.019, wc(P.hvac), 8, true);

    // 3 tiered porcelain insulator bushings + busbar feeder
    for (const iu of [-0.04, 0, 0.04]) {
      f.cyl(s, tu + iu, 0.144, tv + 0.025, 0.016, 0.022, wc(P.terracottaDark), 6);
      f.cyl(s, tu + iu, 0.166, tv + 0.025, 0.012, 0.020, wc(P.limestone[2]), 6);
      f.cyl(s, tu + iu, 0.186, tv + 0.025, 0.014, 0.018, wc(P.terracottaDark), 6);
      f.cyl(m, tu + iu, 0.204, tv + 0.025, 0.008, 0.016, P.steel, 6);
    }
    f.hcylV(m, tv + 0.025, hv - 0.13, tu, 0.220, 0.006, P.steel, 6, true);
  }

  // Steel lattice gantry H-frame + busbars
  const gv = hv - 0.13;
  const gSpan = hu - 0.12;
  f.box(m, -gSpan, 0.013, gv, 0.022, 0.24, 0.022, P.steel);
  f.box(m, gSpan, 0.013, gv, 0.022, 0.24, 0.022, P.steel);
  f.box(m, 0, 0.236, gv, gSpan * 2 + 0.03, 0.020, 0.020, P.steel);
  f.hcylU(m, -gSpan, gSpan, gv - 0.018, 0.222, 0.006, P.steel, 6, true);
  f.hcylU(m, -gSpan, gSpan, gv + 0.018, 0.222, 0.006, P.steel, 6, true);
  detail(f, () => {
    // suspension insulators, gantry ladder, high-voltage plates on the fence and cable-trench lids
    for (const iu of [-gSpan * 0.55, 0, gSpan * 0.55]) {
      f.cyl(s, iu, 0.214, gv, 0.012, 0.012, wc(P.limestone[2]), 6);
      f.cyl(s, iu, 0.226, gv, 0.008, 0.01, wc(P.terracottaDark), 6);
    }
    propLadder(f, gSpan, gv + 0.011, 0, 1, 0.014, 0.236, wc(P.steelDark), 0.003);
    for (const pu of [-0.19, 0.19]) {
      f.face(s, pu, hv - 0.03, 0, 1, -0.028, 0.028, 0.022, 0.052, HAZARD_YELLOW, 0, 0.002);
      f.face(s, pu, hv - 0.03, 0, 1, -0.007, 0.007, 0.028, 0.046, HAZARD_BLACK, 0, 0.0042);
    }
    for (const pu of [-0.1, 0.1]) f.flat(s, pu - 0.011, 0.12, pu + 0.011, gv - 0.04, 0.0148, wc(P.concrete[0]));
    propRail(f, -0.1, -hv + 0.235, 0.1, -hv + 0.235, 0.013, wc(P.yellow), 0.022);
    // relay house vents and downpipes, a spare cable drum and marshalling kiosks in the yard
    for (const d of [1, 3] as const) {
      const end = wallRef(-hu + 0.07, -hv + 0.07, hu - 0.07, -hv + 0.21, d);
      wallVent(f, end, 0.02, 0.04, 0.04, 0.028, wc(P.limestone[2]));
      wallDownpipe(f, end, -end.w / 2 + 0.014, 0.013, rTop - 0.01, wc(P.steelDark));
    }
    for (const pu of [-hu + 0.1, hu - 0.1]) {
      f.box(s, pu, 0.013, tv + 0.16, 0.032, 0.042, 0.026, wc(P.concrete[0]), { top: wc(P.steelDark) });
      f.face(s, pu, tv + 0.173, 0, 1, -0.008, 0.008, 0.028, 0.044, HAZARD_YELLOW, 0, 0.0025);
    }
    if (!boarded) {
      for (const dv of [-0.017, 0.017]) f.hcylV(s, -hv * 0.1 + dv - 0.004, -hv * 0.1 + dv + 0.004, hu - 0.11, 0.043, 0.03, wc(P.woodLight), 8, true);
      f.hcylV(m, -hv * 0.1 - 0.014, -hv * 0.1 + 0.014, hu - 0.11, 0.043, 0.017, COAL_DARK, 6, false);
    }
  });
  if (lit > 0 && !boarded) {
    f.box(f.b.e, 0, 0.256, gv, 0.018, 0.016, 0.018, BEACON, { e: 3.85 });
  }
}

const RAIL_STEEL = rgb('#dce2ea');
const RAIL_TOP = rgb('#eef2f6');

export function emitLotRailSegment(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  padY: number,
  opts: {
    sleepers?: boolean;
    ballastHalfW?: number;
    ballastCol?: RGB;
    tieCol?: RGB;
    railCol?: RGB;
    railTopCol?: RGB;
    tieSpacing?: number;
    headY?: number;
  } = {}
): void {
  const du = u1 - u0;
  const dv = v1 - v0;
  if (Math.hypot(du, dv) < 1e-4) return;
  const s = f.b.s;
  const m = f.b.m;
  const p0 = f.p(u0, 0, v0);
  const p1 = f.p(u1, 0, v1);
  const mx = (p0[0] + p1[0]) * 0.5;
  const mz = (p0[2] + p1[2]) * 0.5;
  const wdx = p1[0] - p0[0];
  const wdz = p1[2] - p0[2];
  const wLen = Math.hypot(wdx, wdz) || 1;
  const rotY = Math.atan2(wdz, wdx);
  const nwx = -wdz / wLen;
  const nwz = wdx / wLen;

  const isGroundDefault = opts.headY === undefined && padY <= RAIL_SURFACE_HEAD_Y;
  const surfaceHeadY = isGroundDefault ? RAIL_SURFACE_HEAD_Y : (opts.headY ?? padY + 0.054);
  const ballastTopY = isGroundDefault ? RAIL_BALLAST_TOP_Y : Math.max(padY + 0.004, surfaceHeadY - 0.024);

  const ballastHalfW = opts.ballastHalfW ?? 0.11;
  const ballastH = Math.max(0.004, ballastTopY - padY);
  const ballastCol = opts.ballastCol ?? P.gravel;
  s.box(mx, f.y0 + padY, mz, wLen, ballastH, ballastHalfW * 2, ballastCol, { noBottom: true, rotY });

  if (opts.sleepers !== false) {
    const tieCol = opts.tieCol ?? P.timber;
    const spacing = opts.tieSpacing ?? 0.11;
    const tieBot = Math.max(padY, ballastTopY);
    const tieH = 0.01;
    detail(f, () => {
      for (let d = 0.055; d <= wLen - 0.045; d += spacing) {
        const t = d / wLen;
        const tx = p0[0] + wdx * t;
        const tz = p0[2] + wdz * t;
        s.box(tx, f.y0 + tieBot, tz, 0.032, tieH, 0.19, tieCol, { noBottom: true, rotY });
      }
    });
  }

  const railBot = surfaceHeadY - RAIL_RAIL_HEIGHT;
  const railCol = opts.railCol ?? RAIL_STEEL;
  const railTopCol = opts.railTopCol ?? RAIL_TOP;
  for (const side of [-1, 1]) {
    const ro = side * RAIL_GAUGE_HALF;
    m.box(
      mx + nwx * ro,
      f.y0 + railBot,
      mz + nwz * ro,
      wLen,
      RAIL_RAIL_HEIGHT,
      RAIL_RAIL_HALF_W * 2,
      railCol,
      { top: railTopCol, noBottom: true, rotY }
    );
  }
}

export function emitLotRailCurve(
  f: Frame,
  p0: readonly [number, number],
  p1: readonly [number, number],
  p2: readonly [number, number],
  padY: number,
  opts: Parameters<typeof emitLotRailSegment>[6] = {},
  segs = 4
): void {
  const leadLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  let startU = p0[0];
  let startV = p0[1];
  if (leadLen > 0.12) {
    startU = p0[0] + ((p1[0] - p0[0]) / leadLen) * 0.06;
    startV = p0[1] + ((p1[1] - p0[1]) / leadLen) * 0.06;
    emitLotRailSegment(f, p0[0], p0[1], startU, startV, padY, { ...opts, sleepers: false });
  }
  let prevU = startU;
  let prevV = startV;
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const mt = 1 - t;
    const u = mt * mt * startU + 2 * mt * t * p1[0] + t * t * p2[0];
    const v = mt * mt * startV + 2 * mt * t * p1[1] + t * t * p2[1];
    emitLotRailSegment(f, prevU, prevV, u, v, padY, opts);
    prevU = u;
    prevV = v;
  }
}

export function emitLotBufferStop(
  f: Frame,
  u: number,
  v: number,
  dirU: number,
  dirV: number,
  col: RGB,
  headY = RAIL_SURFACE_HEAD_Y
): void {
  const p = f.p(u, 0, v);
  const d = f.p(u + dirU, 0, v + dirV);
  const rotY = Math.atan2(d[2] - p[2], d[0] - p[0]);
  f.b.m.box(p[0], f.y0 + headY, p[2], 0.022, 0.026, 0.13, col, { noBottom: true, rotY });
}

/**
 * Emit a grounded limestone/steel stair-and-elevator transfer tower + glazed pedestrian skybridge concourse stub
 * at `HIGHWAY_DECK_H = 0.58` toward an adjacent elevated road/overpass (or `el_rail` viaduct when `includeElRail` is set).
 */
export function emitElevatedSkybridgeStubs(
  lot: Lot,
  opts: { includeElRail?: boolean; baseY?: number; towerAlign?: 'neg' | 'center' | 'pos' } = {}
): boolean {
  const roadSides = localSides(elevatedRoadWorldSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h), lot.f.rot);
  const railSides = opts.includeElRail
    ? localSides(elRailWorldSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h), lot.f.rot)
    : [false, false, false, false];
  let activeDir = -1;
  for (let d = 0; d < 4; d++) {
    if (roadSides[d] || railSides[d]) {
      activeDir = d;
      break;
    }
  }
  if (activeDir < 0) return false;

  const sf = new Frame(lot.f.b, lot.f.cx, lot.f.cz, lot.f.y0, (lot.f.rot + activeDir) % 4);
  const sHu = activeDir % 2 === 1 ? lot.hv : lot.hu;
  const sHv = activeDir % 2 === 1 ? lot.hu : lot.hv;
  const boarded = lot.abandoned || lot.damaged;
  const on = lot.lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const baseY = opts.baseY ?? 0.008;
  const align = opts.towerAlign ?? 'neg';
  const tc =
    align === 'center'
      ? 0
      : align === 'pos'
        ? Math.max(0, sHu - 0.14)
        : Math.min(0, -sHu + 0.14);

  const stone = wc(P.limestone[2]);
  const steel = wc(P.steelDark);
  const glassCol = boarded ? rgb('#252d36') : WIN_DAY;

  const tv0 = sHv - 0.175;
  const tv1 = sHv - 0.065;
  const deckBot = HIGHWAY_DECK_H - 0.026;

  // Grounded elevator/stair core shaft (`baseY .. HIGHWAY_DECK_H + 0.135`)
  sf.rbox(sf.b.s, tc - 0.065, tv0, tc + 0.065, tv1, baseY, HIGHWAY_DECK_H + 0.135 - baseY, stone, {
    top: wc(P.flatRoof[1]),
  });
  sf.rbox(sf.b.m, tc - 0.069, tv0 - 0.003, tc + 0.069, tv1 + 0.003, HIGHWAY_DECK_H + 0.135, 0.012, steel);
  // Vertical glazed stair-core window strip facing inward (`-v`): smoked glass by day, steady 2.68 glow at night
  sf.face(
    sf.b.g,
    tc,
    tv0,
    0,
    -1,
    -0.036,
    0.036,
    baseY + 0.05,
    HIGHWAY_DECK_H + 0.09,
    glassCol,
    on ? 2.68 : 0,
    0.003
  );

  // Cantilevered 0.58 skybridge concourse stub reaching the lot boundary (`tv1 .. sHv - 0.008`)
  const bv0 = tv1 + 0.002;
  const bv1 = sHv - 0.008;
  sf.rbox(sf.b.s, tc - 0.075, bv0, tc + 0.075, bv1, deckBot, 0.026, stone, { top: wc(P.concrete[1]) });
  sf.rbox(sf.b.g, tc - 0.068, bv0 + 0.002, tc + 0.068, bv1 - 0.002, HIGHWAY_DECK_H, 0.095, glassCol);
  sf.rbox(sf.b.m, tc - 0.076, bv0, tc + 0.076, bv1, HIGHWAY_DECK_H + 0.095, 0.012, steel);
  if (on) {
    sf.box(sf.b.e, tc, HIGHWAY_DECK_H + 0.082, (bv0 + bv1) * 0.5, 0.05, 0.008, Math.max(0.02, bv1 - bv0 - 0.016), rgb('#ffe4a8'), {
      e: 2.82,
    });
  }
  return true;
}

/**
 * Elevated / dual-level Freight Viaduct Terminal at `HIGHWAY_DECK_H = 0.58`:
 * heavy brick/concrete portal bents (clear over `s = 0` for `'dual'` lower ground freight line),
 * upper `0.58` freight deck with standard-gauge lead track + parallel yard siding + buffer stops,
 * elevated straddle RMG gantry crane, and vertical freight hoist tower to the street-level truck apron.
 */
export function buildElevatedFreightViaduct(lot: Lot, mode: Exclude<StationElevationMode, 'ground'>): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 53 + lot.ty;

  const longU = hu >= hv;
  const hL = longU ? hu : hv;
  const hS = longU ? hv : hu;

  const railSidePos = longU ? lot.railSides[0] : lot.railSides[1];
  const railSideNeg = longU ? lot.railSides[2] : lot.railSides[3];

  // Flank spurs: a viaduct that comes in across the long axis (`|s| = hS`). Local (l, s) position of each one's edge.
  const flankSpurs: Array<{ l: number; sSign: 1 | -1 }> = [];
  {
    const edges: Array<{ x: number; y: number; wx: number; wz: number }> = [];
    for (let i = 0; i < lot.w; i++) {
      edges.push({ x: lot.tx + i, y: lot.ty + lot.h, wx: lot.tx + i + 0.5, wz: lot.ty + lot.h });
      edges.push({ x: lot.tx + i, y: lot.ty - 1, wx: lot.tx + i + 0.5, wz: lot.ty });
    }
    for (let j = 0; j < lot.h; j++) {
      edges.push({ x: lot.tx + lot.w, y: lot.ty + j, wx: lot.tx + lot.w, wz: lot.ty + j + 0.5 });
      edges.push({ x: lot.tx - 1, y: lot.ty + j, wx: lot.tx, wz: lot.ty + j + 0.5 });
    }
    for (const e of edges) {
      if (lot.tiles?.[e.y]?.[e.x]?.elevatedDeck?.kind !== 'el_rail') continue;
      const du = e.wx - f.cx;
      const dz = e.wz - f.cz;
      const lu = du * f.Ux + dz * f.Uz;
      const lv = du * f.Vx + dz * f.Vz;
      const l = longU ? lu : lv;
      const sv = longU ? lv : lu;
      if (Math.abs(sv) < 0.45) continue; // an end of the long axis: the lead track, not a flank
      flankSpurs.push({ l, sSign: sv > 0 ? 1 : -1 });
    }
  }
  const hasFlank = (sg: 1 | -1): boolean => flankSpurs.some((k) => k.sSign === sg);
  // The sorting platform and hoist tower take the side without a spur
  let shedSide: 1 | -1 = railSidePos && !railSideNeg ? -1 : 1;
  if (hasFlank(shedSide) && !hasFlank((shedSide * -1) as 1 | -1)) shedSide = (shedSide * -1) as 1 | -1;

  const lbox = (
    bat: typeof s,
    l0: number,
    s0: number,
    l1: number,
    s1: number,
    y: number,
    h: number,
    col: RGB,
    opts?: { top?: RGB; e?: number }
  ): void => {
    const la = Math.min(l0, l1);
    const lb = Math.max(l0, l1);
    const sa = Math.min(s0, s1);
    const sb = Math.max(s0, s1);
    if (longU) f.rbox(bat, la, sa, lb, sb, y, h, col, opts);
    else f.rbox(bat, sa, la, sb, lb, y, h, col, opts);
  };
  const pbox = (
    bat: typeof s,
    l: number,
    y: number,
    sv: number,
    sl: number,
    sy: number,
    ss: number,
    col: RGB,
    opts?: { top?: RGB }
  ): void => {
    if (longU) f.box(bat, l, y, sv, sl, sy, ss, col, opts);
    else f.box(bat, sv, y, l, ss, sy, sl, col, opts);
  };
  const uv = (l: number, sv: number): [number, number] => (longU ? [l, sv] : [sv, l]);

  // 1. Ground-level truck & freight apron
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 3 ? P.paving : P.asphalt), 0, 0.008);

  const ballastCol = wc(P.gravel);
  const tieCol = wc(P.timber);
  const sockets = collectLotRailSockets(lot.tiles, lot.tx, lot.ty, lot.w, lot.h).map((sock) => {
    const loc = toLocalSocket(sock, f.cx, f.cz, f.Ux, f.Uz, f.Vx, f.Vz);
    return {
      l: longU ? loc.u : loc.v,
      s: longU ? loc.v : loc.u,
      ol: longU ? loc.ou : loc.ov,
      os: longU ? loc.ov : loc.ou,
    };
  });
  const elWorldSides = elRailWorldSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h);
  const frameRot: BuildingRot = f.Ux > 0.5 ? 0 : f.Vx > 0.5 ? 1 : f.Ux < -0.5 ? 2 : 3;
  const elLocal = localSides(elWorldSides, frameRot);
  // localSides order: [0]=+V, [1]=+U, [2]=-V, [3]=-U
  const elNeg = longU ? elLocal[3] : elLocal[2];
  const elPos = longU ? elLocal[1] : elLocal[0];

  // 2. Dual-mode lower ground tracks passing unobstructed under the portal bents (`s = 0`)
  if (mode === 'dual') {
    const gNeg = sockets.some((k) => k.ol < -0.5);
    const gPos = sockets.some((k) => k.ol > 0.5);
    const gl0 = gNeg ? -hL : -hL + 0.04;
    const gl1 = gPos ? hL : hL - 0.04;
    emitLotRailSegment(f, ...uv(gl0, 0), ...uv(gl1, 0), 0.008, { ballastCol, tieCol });
    const [du, dv] = uv(1, 0);
    if (!gNeg) emitLotBufferStop(f, ...uv(-hL + 0.06, 0), du, dv, wc(P.yellow));
    if (!gPos) emitLotBufferStop(f, ...uv(hL - 0.06, 0), du, dv, wc(P.yellow));
    for (const ks of sockets.filter((k) => Math.abs(k.os) > 0.5)) {
      const sEdge = ks.os > 0 ? hS : -hS;
      const dirL = ks.l >= 0 ? -1 : 1;
      const joinL = Math.max(-hL + 0.16, Math.min(hL - 0.16, ks.l + dirL * 0.38));
      emitLotRailCurve(f, uv(ks.l, sEdge), uv(ks.l, 0), uv(joinL, 0), 0.008, { ballastCol, tieCol }, 4);
    }
  }

  // 3. Heavy concrete / masonry viaduct portal bents (clear of s = [-0.14 .. +0.14])
  const pierCol = wc(era <= 3 ? P.bricks[1] : P.concrete[2]);
  const capCol = wc(P.limestone[2]);
  const deckBot = HIGHWAY_DECK_H - 0.038;
  const nBents = hL >= 0.85 ? 4 : 3;
  for (let i = 0; i < nBents; i++) {
    const bl = -hL + 0.14 + (i / Math.max(1, nBents - 1)) * (2 * hL - 0.28);
    for (const ps of [-0.30, 0.30]) {
      pbox(s, bl, 0.008, ps, 0.095, deckBot - 0.008, 0.085, pierCol);
      pbox(s, bl, 0.008, ps, 0.11, 0.026, 0.10, capCol);
    }
    // Transverse portal crosshead beam spanning above ground-train clearance (`y = 0.465..deckBot`)
    lbox(s, bl - 0.055, -0.37, bl + 0.055, 0.37, 0.465, deckBot - 0.465, capCol);
  }

  // 4. Upper reinforced freight viaduct deck (`y = deckBot .. HIGHWAY_DECK_H = 0.58`)
  const dL0 = elNeg ? -hL + 0.004 : -hL + 0.025;
  const dL1 = elPos ? hL - 0.004 : hL - 0.025;
  lbox(s, dL0, -0.39, dL1, 0.39, deckBot, HIGHWAY_DECK_H - deckBot, capCol, {
    top: wc(P.concrete[1]),
  });
  // Side safety parapet along outer viaduct edge (`-0.39 * shedSide`)
  const outerS = -0.382 * shedSide;
  lbox(m, dL0 + 0.01, outerS - 0.008, dL1 - 0.01, outerS + 0.008, HIGHWAY_DECK_H, 0.032, P.steelDark);

  // 5. Elevated standard-gauge lead track (`s = 0`) & parallel yard siding (`secS = -0.21 * shedSide`) at 0.58
  const elevHeadY = HIGHWAY_DECK_H + 0.054;
  const leadL0 = elNeg ? -hL : -hL + 0.035;
  const leadL1 = elPos ? hL : hL - 0.035;
  emitLotRailSegment(f, ...uv(leadL0, 0), ...uv(leadL1, 0), HIGHWAY_DECK_H, {
    headY: elevHeadY,
    ballastCol,
    tieCol,
  });
  {
    const [du, dv] = uv(1, 0);
    if (!elNeg) emitLotBufferStop(f, ...uv(-hL + 0.055, 0), du, dv, wc(P.yellow), elevHeadY);
    if (!elPos) emitLotBufferStop(f, ...uv(hL - 0.055, 0), du, dv, wc(P.yellow), elevHeadY);
  }

  const secS = -0.21 * shedSide;
  {
    const secL0 = -hL + 0.07;
    const secL1 = hL - 0.07;
    emitLotRailSegment(f, ...uv(secL0, secS), ...uv(secL1, secS), HIGHWAY_DECK_H, {
      headY: elevHeadY,
      ballastCol,
      tieCol,
    });
    const [du, dv] = uv(1, 0);
    emitLotBufferStop(f, ...uv(secL0 + 0.02, secS), du, dv, wc(P.yellow), elevHeadY);
    emitLotBufferStop(f, ...uv(secL1 - 0.02, secS), du, dv, wc(P.yellow), elevHeadY);
    if (hL >= 0.75) {
      emitLotRailCurve(
        f,
        uv(-0.52, 0),
        uv(-0.32, 0),
        uv(-0.12, secS),
        HIGHWAY_DECK_H,
        { headY: elevHeadY, ballastCol, tieCol, sleepers: false },
        3
      );
    }
  }

  // Flank spurs onto the lead track: a deck stub from the lot edge and a curve joining the lead track, on the side
  // without the sorting platform (a spur arriving on the platform side ends at the stub, under the platform)
  for (const k of flankSpurs) {
    const sEdge = k.sSign * hS;
    lbox(s, k.l - 0.13, k.sSign * 0.385, k.l + 0.13, sEdge, deckBot, HIGHWAY_DECK_H - deckBot, capCol, {
      top: wc(P.concrete[1]),
    });
    if (k.sSign === shedSide) continue;
    const dirL = k.l >= 0 ? -1 : 1;
    const joinL = Math.max(-hL + 0.16, Math.min(hL - 0.16, k.l + dirL * 0.42));
    emitLotRailCurve(
      f,
      uv(k.l, sEdge),
      uv(k.l, 0),
      uv(joinL, 0),
      HIGHWAY_DECK_H,
      { headY: elevHeadY, ballastCol, tieCol, sleepers: false },
      4
    );
  }

  // 6. Raised upper sorting platform (`s = 0.13..0.38 * shedSide`) & freight hoist tower down to street truck bay
  const plS0 = 0.135 * shedSide;
  const plS1 = 0.385 * shedSide;
  lbox(s, -hL + 0.05, plS0, hL - 0.05, plS1, HIGHWAY_DECK_H, 0.048, wc(P.concrete[2]), {
    top: wc(P.concrete[0]),
  });
  // Yellow tactile edge along upper freight dock
  const yellowS = 0.142 * shedSide;
  lbox(s, -hL + 0.06, yellowS - 0.006, hL - 0.06, yellowS + 0.006, HIGHWAY_DECK_H + 0.048, 0.003, P.yellow);

  // Upper dispatch office cabin on `-L` half (`y = 0.628..0.745`)
  const cabL0 = -hL + 0.09;
  const cabL1 = -0.08;
  const cabSa = Math.min(0.18 * shedSide, 0.36 * shedSide);
  const cabSb = Math.max(0.18 * shedSide, 0.36 * shedSide);
  const cabU0 = longU ? cabL0 : cabSa;
  const cabV0 = longU ? cabSa : cabL0;
  const cabU1 = longU ? cabL1 : cabSb;
  const cabV1 = longU ? cabSb : cabL1;
  const shedWall = wc(era <= 3 ? P.bricks[1] : rgb('#c9d1d4'));
  const shedRoof = wc(era <= 3 ? P.terracottaDark : rgb('#4f7a96'));
  const cabTop = windowedBlock(
    f,
    cabU0,
    cabV0,
    cabU1,
    cabV1,
    HIGHWAY_DECK_H + 0.048,
    1,
    {
      wall: shedWall,
      trim: capCol,
      roof: shedRoof,
      bayW: 0.16,
      cornice: false,
      parapet: true,
      lit,
      boarded,
    },
    seed
  );
  void cabTop;

  // Vertical freight hoist / container lift shaft (`l = 0.34`, `s = 0.28..0.44 * shedSide`) linking 0.58 deck to ground truck bay
  const hoistL = Math.min(0.36, hL - 0.18);
  const hSa = 0.24 * shedSide;
  const hSb = (hS - 0.035) * shedSide;
  lbox(m, hoistL - 0.11, hSa, hoistL + 0.11, hSb, 0.008, HIGHWAY_DECK_H + 0.16, P.steelDark, {
    top: wc(P.flatRoof[1]),
  });
  lbox(m, hoistL - 0.116, hSa - 0.006 * shedSide, hoistL + 0.116, hSb + 0.006 * shedSide, HIGHWAY_DECK_H + 0.168, 0.014, wc(P.steel));
  lbox(f.b.g, hoistL - 0.085, hSa + 0.015 * shedSide, hoistL + 0.085, hSb - 0.01 * shedSide, 0.12, HIGHWAY_DECK_H - 0.14, boarded ? rgb('#2b333c') : WIN_DAY);
  // Ground truck dock pad beside hoist
  lbox(s, -hL + 0.08, 0.32 * shedSide, hoistL - 0.13, (hS - 0.04) * shedSide, 0.008, 0.024, wc(P.concrete[1]));

  // 7. Elevated straddle RMG gantry crane standing on `HIGHWAY_DECK_H = 0.58`
  const cl = 0.04;
  const craneMain = wc(era <= 3 ? P.steelDark : rgb('#2f5f9c'));
  const craneGirder = wc(era <= 3 ? P.timber : rgb('#d0822f'));
  const legA = -0.34 * shedSide;
  const legB = 0.125 * shedSide;
  const legBaseY = HIGHWAY_DECK_H;
  const legH = 0.255;
  for (const ls of [legA, legB]) {
    pbox(m, cl - 0.12, legBaseY, ls, 0.022, legH, 0.022, craneMain);
    pbox(m, cl + 0.12, legBaseY, ls, 0.022, legH, 0.022, craneMain);
    pbox(m, cl, legBaseY + legH, ls, 0.27, 0.022, 0.024, craneMain);
  }
  pbox(m, cl, legBaseY + legH, (legA + legB) * 0.5, 0.05, 0.026, Math.abs(legB - legA) + 0.03, craneGirder);
  pbox(m, cl, legBaseY + legH - 0.018, 0, 0.05, 0.018, 0.056, P.steelDark);
  detail(f, () => {
    // RMG wheel bogies, mid-height tie beams, operator cab & top machinery box
    for (const ls of [legA, legB]) {
      pbox(m, cl, legBaseY, ls, 0.28, 0.02, 0.03, P.steelDark);
      pbox(m, cl, legBaseY + legH * 0.52, ls, 0.24, 0.012, 0.014, craneMain);
    }
    pbox(m, cl + 0.048, legBaseY + legH - 0.032, legB * 0.5, 0.042, 0.036, 0.048, wc(P.white));
    pbox(m, cl, legBaseY + legH + 0.026, (legA + legB) * 0.5, 0.04, 0.018, 0.09, P.steel);
  });
  if (!boarded) {
    const cCol = wc(pick(P.containers, r(4)));
    if (longU) container(f, -0.34, 0.032, 0.39 * shedSide, true, cCol);
    else container(f, 0.39 * shedSide, 0.032, -0.34, false, cCol);
  }

  // Optional 0.58 walkway connection toward an adjacent elevated road / overpass
  const elevRoadLocal = localSides(elevatedRoadWorldSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h), f.rot);
  const posRoad = longU ? elevRoadLocal[0] : elevRoadLocal[1];
  const negRoad = longU ? elevRoadLocal[2] : elevRoadLocal[3];
  if (posRoad) {
    lbox(s, -0.16, 0.39, 0.16, hS - 0.012, HIGHWAY_DECK_H - 0.028, 0.028, capCol);
  }
  if (negRoad) {
    lbox(s, -0.16, -hS + 0.012, 0.16, -0.39, HIGHWAY_DECK_H - 0.028, 0.028, capCol);
  }

  if (lit > 0 && !boarded) {
    const [lu, lv] = uv(hL - 0.14, 0.32 * shedSide);
    f.box(f.b.e, lu, HIGHWAY_DECK_H + 0.11, lv, 0.036, 0.022, 0.036, rgb('#ffd890'), { e: 2.82 });
    lampPost(f, longU ? -0.06 : (hS - 0.06) * shedSide, longU ? (hS - 0.06) * shedSide : -0.06, 0.008, 0.09, true);
  }
}

function buildFreightDepot(lot: Lot): void {
  const elevMode = resolveStationElevationMode(
    lot.tiles,
    lot.tx,
    lot.ty,
    lot.w,
    lot.h,
    lot.f.rot as BuildingRot
  );
  if (elevMode !== 'ground') {
    buildElevatedFreightViaduct(lot, elevMode);
    return;
  }
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 53 + lot.ty;

  // Handle f.odd so tracks, freight shed, crane & containers align along the 2-tile long axis
  const longU = hu >= hv;
  const hL = longU ? hu : hv;
  const hS = longU ? hv : hu;

  // Place shed on -S if rail approaches on +S and not -S; default +S when unconnected.
  const railSidePos = longU ? lot.railSides[0] : lot.railSides[1];
  const railSideNeg = longU ? lot.railSides[2] : lot.railSides[3];
  const shedSide = railSidePos && !railSideNeg ? -1 : 1;

  const sockets = collectLotRailSockets(lot.tiles, lot.tx, lot.ty, lot.w, lot.h).map((sock) => {
    const loc = toLocalSocket(sock, f.cx, f.cz, f.Ux, f.Uz, f.Vx, f.Vz);
    return {
      l: longU ? loc.u : loc.v,
      s: longU ? loc.v : loc.u,
      ol: longU ? loc.ou : loc.ov,
      os: longU ? loc.ov : loc.ou,
    };
  });
  const hasNegEnd = sockets.some((k) => k.ol < -0.5);
  const hasPosEnd = sockets.some((k) => k.ol > 0.5);
  const sideSockets = sockets.filter((k) => Math.abs(k.os) > 0.5);

  const lbox = (
    bat: typeof s,
    l0: number,
    s0: number,
    l1: number,
    s1: number,
    y: number,
    h: number,
    col: RGB,
    opts?: { top?: RGB; e?: number }
  ): void => {
    const la = Math.min(l0, l1);
    const lb = Math.max(l0, l1);
    const sa = Math.min(s0, s1);
    const sb = Math.max(s0, s1);
    if (longU) f.rbox(bat, la, sa, lb, sb, y, h, col, opts);
    else f.rbox(bat, sa, la, sb, lb, y, h, col, opts);
  };
  const pbox = (
    bat: typeof s,
    l: number,
    y: number,
    sv: number,
    sl: number,
    sy: number,
    ss: number,
    col: RGB
  ): void => {
    if (longU) f.box(bat, l, y, sv, sl, sy, ss, col);
    else f.box(bat, sv, y, l, ss, sy, sl, col);
  };
  const uv = (l: number, sv: number): [number, number] => (longU ? [l, sv] : [sv, l]);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 3 ? P.paving : P.asphalt), 0, 0.008);

  const ballastCol = wc(P.gravel);
  const tieCol = wc(P.timber);
  const leadL0 = hasNegEnd ? -hL : -hL + 0.03;
  const leadL1 = hasPosEnd ? hL : hL - 0.03;

  // Primary standard-gauge lead track at s = 0.0 (aligns directly with ±hu short-end sockets)
  {
    const [u0, v0] = uv(leadL0, 0);
    const [u1, v1] = uv(leadL1, 0);
    emitLotRailSegment(f, u0, v0, u1, v1, 0.008, { ballastCol, tieCol });
    if (!hasNegEnd) {
      const [du, dv] = uv(1, 0);
      emitLotBufferStop(f, ...uv(-hL + 0.05, 0), du, dv, wc(P.yellow));
    }
    if (!hasPosEnd) {
      const [du, dv] = uv(1, 0);
      emitLotBufferStop(f, ...uv(hL - 0.05, 0), du, dv, wc(P.yellow));
    }
  }

  // Secondary parallel yard siding at s = -0.22 * shedSide
  const secS = -0.22 * shedSide;
  {
    const secL0 = -hL + 0.05;
    const secL1 = hL - 0.05;
    const [u0, v0] = uv(secL0, secS);
    const [u1, v1] = uv(secL1, secS);
    emitLotRailSegment(f, u0, v0, u1, v1, 0.008, { ballastCol, tieCol });
    const [du, dv] = uv(1, 0);
    emitLotBufferStop(f, ...uv(secL0 + 0.02, secS), du, dv, wc(P.yellow));
    emitLotBufferStop(f, ...uv(secL1 - 0.02, secS), du, dv, wc(P.yellow));
    // Internal turnout crossover connecting lead (s=0) <-> secondary siding (secS)
    if (hL >= 0.75) {
      emitLotRailCurve(
        f,
        uv(-0.55, 0),
        uv(-0.35, 0),
        uv(-0.15, secS),
        0.008,
        { ballastCol, tieCol, sleepers: false },
        3
      );
    }
  }

  // Long-side rail socket spurs (smoothly join ±hS perimeter sockets into the yard tracks)
  for (const ks of sideSockets) {
    const sEdge = ks.os > 0 ? hS : -hS;
    const targetS = ks.os * shedSide < 0 ? secS : 0;
    const dirL = ks.l >= 0 ? -1 : 1;
    const joinL = Math.max(-hL + 0.16, Math.min(hL - 0.16, ks.l + dirL * 0.42));
    emitLotRailCurve(
      f,
      uv(ks.l, sEdge),
      uv(ks.l, targetS),
      uv(joinL, targetS),
      0.008,
      { ballastCol, tieCol },
      4
    );
  }

  // Freight transfer shed & raised loading platform along shedSide edge on -L half
  const shL0 = -hL + 0.08, shL1 = 0.04;
  const plS0 = 0.14 * shedSide, plS1 = (hS - 0.05) * shedSide;
  lbox(s, shL0, plS0, shL1, plS1, 0.008, 0.024, wc(P.concrete[1]), { top: wc(P.concrete[0]) });
  const shS0 = 0.18 * shedSide, shS1 = (hS - 0.06) * shedSide;
  const shSa = Math.min(shS0, shS1);
  const shSb = Math.max(shS0, shS1);
  const wbU0 = longU ? shL0 + 0.02 : shSa;
  const wbV0 = longU ? shSa : shL0 + 0.02;
  const wbU1 = longU ? shL1 - 0.02 : shSb;
  const wbV1 = longU ? shSb : shL1 - 0.02;
  const shedWall = wc(era <= 3 ? P.bricks[1] : r(6) > 0.5 ? rgb('#c9d1d4') : P.concrete[1]);
  const shedRoof = wc(era <= 3 ? P.terracottaDark : r(7) > 0.5 ? rgb('#4f7a96') : rgb('#a5503a'));
  const awningSide = longU ? (shedSide > 0 ? 2 : 0) : (shedSide > 0 ? 3 : 1);
  const shedTop = windowedBlock(
    f,
    wbU0,
    wbV0,
    wbU1,
    wbV1,
    0.032,
    1,
    {
      wall: shedWall,
      trim: wc(P.limestone[2]),
      roof: shedRoof,
      bayW: 0.18,
      cornice: false,
      parapet: false,
      blind: [awningSide],
      lit,
      boarded,
    },
    seed
  );
  pitchedRoof(f, wbU0, wbV0, wbU1, wbV1, shedTop, 0.068, shedRoof, {
    kind: 'gable',
    ridgeU: longU,
    overhang: 0.016,
    trim: wc(P.steelDark),
    gableWall: shedWall,
  });
  awning(f, awningSide, shL0 + 0.04, shL1 - 0.04, shS0, 0.115, 0.036, wc(P.steelDark));

  // Straddle RMG gantry crane spanning both tracks cleanly inside hS & clear of tracks/awning
  const cl = -0.18;
  const craneMain = wc(era <= 3 ? P.steelDark : rgb('#2f5f9c'));
  const craneGirder = wc(era <= 3 ? P.timber : rgb('#d0822f'));
  const legA = -0.36 * shedSide;
  const legB = 0.12 * shedSide;
  for (const ls of [legA, legB]) {
    pbox(m, cl - 0.14, 0.008, ls, 0.024, 0.30, 0.024, craneMain);
    pbox(m, cl + 0.14, 0.008, ls, 0.024, 0.30, 0.024, craneMain);
    pbox(m, cl, 0.308, ls, 0.31, 0.024, 0.026, craneMain);
  }
  pbox(m, cl, 0.308, (legA + legB) * 0.5, 0.055, 0.028, Math.abs(legB - legA) + 0.03, craneGirder);
  pbox(m, cl, 0.290, 0, 0.055, 0.018, 0.06, P.steelDark);
  detail(f, () => {
    // RMG wheel bogie trucks, horizontal mid-tie beams, operator cab, spreader bar & dual hoist cables
    for (const ls of [legA, legB]) {
      pbox(m, cl, 0.008, ls, 0.32, 0.022, 0.032, P.steelDark);
      pbox(m, cl, 0.165, ls, 0.28, 0.012, 0.016, craneMain);
    }
    pbox(m, cl + 0.05, 0.274, legB * 0.45, 0.042, 0.038, 0.048, wc(P.white));
    pbox(m, cl, 0.336, (legA + legB) * 0.5, 0.044, 0.016, 0.1, P.steel);
    // roll-up freight bay doors under the shed awning
    for (const dl of [shL0 + 0.18, shL1 - 0.18]) {
      pbox(s, dl, 0.034, shS0 - 0.005 * shedSide, 0.1, 0.072, 0.008, wc(P.steelDark));
    }
  });
  if (!boarded) {
    pbox(m, cl - 0.05, 0.214, 0, 0.007, 0.076, 0.007, P.steelDark);
    pbox(m, cl + 0.05, 0.214, 0, 0.007, 0.076, 0.007, P.steelDark);
    pbox(m, cl, 0.208, 0, 0.14, 0.01, 0.046, craneGirder);
    const cCol = wc(pick(P.containers, r(4)));
    if (longU) container(f, cl, 0.14, 0, true, cCol);
    else container(f, 0, 0.14, cl, false, cCol);
  }

  // Flatbed railcar on secondary siding (sitting on RAIL_SURFACE_HEAD_Y = 0.062) or stacked containers on +L yard
  if (era <= 3) {
    const rcL = Math.min(0.40, hL - 0.15);
    pbox(s, rcL, RAIL_SURFACE_HEAD_Y + 0.008, secS, 0.22, 0.018, 0.068, wc(P.wood));
    pbox(m, rcL - 0.08, RAIL_SURFACE_HEAD_Y, secS, 0.04, 0.010, 0.064, P.steelDark);
    pbox(m, rcL + 0.08, RAIL_SURFACE_HEAD_Y, secS, 0.04, 0.010, 0.064, P.steelDark);
    cargoCrates(f, longU ? rcL : secS, longU ? secS : rcL, RAIL_SURFACE_HEAD_Y + 0.026, seed + 2, { count: 3, scale: 0.65 });
  } else {
    const placeCont = (l: number, y: number, sv: number, col: RGB): void => {
      if (longU) container(f, l, y, sv, true, col);
      else container(f, sv, y, l, false, col);
    };
    const cL = Math.min(0.35, hL - 0.15);
    placeCont(cL, 0.008, -0.36 * shedSide, wc(pick(P.containers, r(1))));
    placeCont(cL, 0.078, -0.36 * shedSide, wc(pick(P.containers, r(2))));
    if (hL >= 0.75) {
      placeCont(0.65, 0.008, -0.36 * shedSide, wc(pick(P.containers, r(3))));
      placeCont(0.55, 0.008, 0.26 * shedSide, wc(pick(P.containers, r(5))));
    }
  }
  cargoCrates(f, longU ? 0.22 : 0.26 * shedSide, longU ? 0.26 * shedSide : 0.22, 0.008, seed + 9, { count: 3, scale: 0.72 });
  detail(f, () => {
    // loading doors on the shed gables, roof vents, buffer-end fencing and the yard office gate
    for (const d of longU ? ([1, 3] as const) : ([0, 2] as const)) {
      const end = wallRef(wbU0, wbV0, wbU1, wbV1, d);
      dockDoor(f, end, 0, 0.032, Math.min(0.09, end.w * 0.4), 0.07, wc(P.concrete[0]), wc(P.steel));
      wallDownpipe(f, end, -end.w / 2 + 0.014, 0.032, shedTop - 0.014, wc(P.steelDark));
    }
    for (const l of [-hL + 0.22, -hL + 0.42, shL1 - 0.18]) {
      const [pu, pv] = uv(l, ((shS0 + shS1) / 2));
      propVent(f, pu, pv, shedTop + 0.056, wc(P.steel));
    }
    {
      const [a0, b0] = uv(0.12, -(hS - 0.03) * shedSide);
      const [a1, b1] = uv(hL - 0.06, -(hS - 0.03) * shedSide);
      propFenceRun(f, a0, b0, a1, b1, 0.008, wc(P.steelDark));
      const [gu, gv] = uv(hL - 0.14, 0.34 * shedSide);
      propGatehouse(f, gu, gv, 0.008, -1, wc(P.concrete[0]), wc(P.steelDark));
    }
    // yellow platform edge, goods waiting on the platform and a yard signal
    lbox(s, shL0 + 0.01, 0.141 * shedSide, shL1 - 0.01, 0.151 * shedSide, 0.032, 0.003, HAZARD_YELLOW);
    pbox(m, hL - 0.09, 0.008, 0.125 * shedSide, 0.008, 0.11, 0.008, P.steelDark);
    pbox(m, hL - 0.09, 0.118, 0.125 * shedSide, 0.018, 0.04, 0.018, P.steelDark);
    pbox(s, hL - 0.1, 0.138, 0.125 * shedSide, 0.004, 0.01, 0.01, P.red);
    if (!boarded) {
      for (const [l, tiers] of [[-hL + 0.2, 2], [-hL + 0.27, 1]]) {
        const [pu, pv] = uv(l, 0.162 * shedSide);
        propPallet(f, pu, pv, 0.032, wc(pick([P.woodLight, P.thatch, P.hvac], r(637))), tiers);
      }
      for (const l of [-hL + 0.38, -hL + 0.415]) propBarrel(f, ...uv(l, 0.16 * shedSide), 0.032, wc(P.copperDark), 0.9);
    }
  });
  if (lit > 0 && !boarded) {
    lampPost(f, longU ? 0.12 : (hS - 0.06) * shedSide, longU ? (hS - 0.06) * shedSide : 0.12, 0.008, 0.09, true);
  }
}

function buildParkingGarage(lot: Lot): void {
  const { f, hu, hv, era, level, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const padH = 0.014;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, padH);

  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.07, v1 = hv - 0.09;
  const decks = Math.min(5, 2 + level);
  const deckH = 0.088;
  const pierCol = wc(era <= 3 ? P.bricks[2] : P.concrete[1]);
  const slabCol = wc(P.concrete[1]);
  const dark = rgb('#232830');

  for (let k = 0; k < decks; k++) {
    const dy = padH + k * deckH;
    // Recessed dark bay interior (strictly clear of slab spandrel above)
    f.rbox(s, u0 + 0.022, v0 + 0.022, u1 - 0.022, v1 - 0.022, dy, deckH - 0.024, dark);
    // Concrete floor slab + spandrel
    f.rbox(s, u0, v0, u1, v1, dy + deckH - 0.022, 0.022, slabCol, { top: wc(P.asphalt) });
    // Brushed-steel horizontal safety guardrail along front bay
    f.rbox(m, u0 + 0.02, v1 - 0.006, u1 - 0.02, v1 + 0.004, dy + 0.036, 0.007, P.steel);
    if (lit > 0 && !boarded && k < decks - 1) {
      f.face(f.b.e, 0, v1, 0, 1, -(u1 - u0) * 0.32, (u1 - u0) * 0.32, dy + 0.044, dy + 0.056, WARM_LANTERN, 2.76, 0.003);
    }
  }

  // Visible sloped ramp hint inside front-left bay
  const rU0 = u0 + 0.05, rU1 = Math.min(-0.02, u0 + 0.24);
  if (rU1 > rU0 + 0.06) {
    const ry0 = padH + 0.004, ry1 = padH + deckH - 0.018;
    const rv0 = v1 - 0.09, rv1 = v1 - 0.022;
    f.quad(s, [rU0, ry0, rv1], [rU1, ry1, rv1], [rU1, ry1, rv0], [rU0, ry0, rv0], wc(P.concrete[2]));
  }

  // Perimeter columns (proud by 0.002 to avoid coplanar overlap with spandrels)
  for (const cu of [u0 + 0.014, 0, u1 - 0.014]) {
    for (const cv of [v0 + 0.014, v1 - 0.014]) {
      f.box(s, cu, padH, cv, 0.032, decks * deckH, 0.032, shade(pierCol, 0.92));
    }
  }

  const roofY = padH + decks * deckH;
  // Stairwell & elevator core tower at (+u, -v) corner
  const stU0 = u1 - 0.14, stU1 = u1 + 0.004, stV0 = v0 - 0.004, stV1 = v0 + 0.14;
  f.rbox(s, stU0, stV0, stU1, stV1, padH, roofY - padH + 0.072, shade(slabCol, 0.94), { top: wc(P.flatRoof[0]) });
  f.face(f.b.g, stU1, (stV0 + stV1) / 2, 1, 0, -0.032, 0.032, 0.046, roofY + 0.045, boarded ? rgb('#232a33') : MUTED_GLASS, 0, 0.004);
  hvac(f, (stU0 + stU1) / 2, (stV0 + stV1) / 2, roofY + 0.072, 0.05, 0.05, 0.022);

  // Rooftop safety parapet + entry kiosk & barrier arm
  parapet(f, u0, v0, u1, v1, roofY, 0.026, 0.016, shade(slabCol, 0.92));
  f.box(s, -0.02, padH, v1 + 0.026, 0.046, 0.048, 0.036, slabCol);
  f.box(m, 0.04, padH + 0.024, v1 + 0.026, 0.09, 0.008, 0.008, wc(P.red));
  detail(f, () => {
    // striped barrier arm, clearance bar over the entrance, corner bollards and a drain pipe
    for (const bu of [0.02, 0.058]) f.face(s, bu, v1 + 0.03, 0, 1, -0.008, 0.008, padH + 0.024, padH + 0.032, P.white, 0, 0.0015);
    for (const pu of [0.1, 0.24]) if (pu < u1 - 0.03) f.box(m, pu, padH, v1 + 0.028, 0.008, 0.07, 0.008, P.steelDark);
    if (0.24 < u1 - 0.03) {
      f.box(m, 0.17, padH + 0.07, v1 + 0.028, 0.148, 0.012, 0.008, P.steelDark);
      propStripes(f, 0.17, v1 + 0.032, 0, 1, -0.07, 0.07, padH + 0.071, padH + 0.081);
    }
    propBollards(f, [[u0 + 0.01, v1 + 0.03], [u0 + 0.05, v1 + 0.03], [-0.07, v1 + 0.03]], padH, wc(P.concrete[0]));
    f.box(m, u0 - 0.01, padH, v0 + 0.07, 0.012, roofY - padH - 0.008, 0.012, wc(P.steelDark));
    // painted drive-aisle arrows on the top deck
    for (const au of [-0.24, 0.02]) {
      if (au - 0.05 < u0 + 0.02) continue;
      const av = (v0 + v1) / 2 - 0.055;
      f.flat(s, au - 0.04, av - 0.006, au + 0.01, av + 0.006, roofY + 0.0016, BAY_LINE);
      f.tri(s, [au + 0.01, roofY + 0.0016, av + 0.018], [au + 0.042, roofY + 0.0016, av], [au + 0.01, roofY + 0.0016, av - 0.018], BAY_LINE);
    }
  });

  if (!boarded) {
    car(f, -0.15, 0.09, false, P.cars[0], roofY);
    car(f, 0.12, 0.09, false, P.cars[2], roofY);
    rooftopParking(f, u0, v0, u1, v1, roofY, stU0, lot.tx * 7 + lot.ty * 3);
    // Muted architectural slate-navy parking sign (steady backlit e = 2.86)
    f.box(s, u1 - 0.08, roofY, v1 - 0.08, 0.022, 0.10, 0.085, wc(SIGN_NAVY));
    f.face(lit > 0 ? f.b.e : s, u1 - 0.068, v1 - 0.08, 1, 0, -0.025, 0.025, roofY + 0.035, roofY + 0.082, P.white, lit > 0 ? 2.86 : 0, 0.003);
  }
}

/**
 * Top deck of a parking garage (rooftops pass): a row of painted bays along the back and front parapets with
 * cars parked in about two thirds of them, the drive aisle between left clear. The back row stops short of the
 * stair core (u >= stU0), the front row short of the sign post at the +u end.
 */
const BAY_LINE = rgb('#e8e4d8');
function rooftopParking(f: Frame, u0: number, v0: number, u1: number, v1: number, roofY: number, stU0: number, seed: number): void {
  const bayW = 0.062, L = 0.082;
  const rows: Array<[number, number, number]> = [
    [v0 + 0.026 + L / 2, u0 + 0.03, stU0 - 0.02], // back row: centre v, first u, last u
    [v1 - 0.026 - L / 2, u0 + 0.03, u1 - 0.14],
  ];
  rows.forEach(([cv, ua, ub], ri) => {
    const n = Math.floor((ub - ua) / bayW);
    if (n < 2) return;
    detail(f, () => {
      for (let k = 0; k <= n; k++) {
        const lu = ua + k * bayW;
        f.flat(f.b.s, lu - 0.002, cv - L / 2, lu + 0.002, cv + L / 2, roofY + 0.0016, BAY_LINE);
      }
    });
    for (let k = 0; k < n; k++) {
      if (hash01(seed + ri * 31, k, 613) > 0.66) continue;
      car(f, ua + (k + 0.5) * bayW, cv, false, pick(P.cars, hash01(seed + ri * 31, k, 614)), roofY);
    }
  });
}

function buildAqueduct(lot: Lot): void {
  const { f, hu, hv, era, tiles, tx, ty, mesh, y0, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Sample true sloped corners (aqueduct is NON_PAD_STRUCTURES: isPad === 0)
  const corners = mesh ? tileCornerHeights(mesh, tiles, tx, ty) : [y0, y0, y0, y0];
  const minLocalY = lot.t.elevation === 0 ? WATER_Y - y0 - 0.14 : Math.min(...corners) - y0 - 0.06;

  const conn = neighborLocalSides(
    tiles,
    tx,
    ty,
    lot.w,
    lot.h,
    f.rot,
    (nt) =>
      nt.structure === 'aqueduct' ||
      nt.structure === 'canal' ||
      nt.structure === 'bridge' ||
      nt.structure === 'rail_bridge' ||
      !!nt.waterPipe
  );
  const anyNS = conn[0] || conn[2];
  const anyEW = conn[1] || conn[3];
  const connCount = conn.filter(Boolean).length;
  const chanY = 0.32;

  if (era >= 4) {
    // Pressurized municipal water main (AD4) + tower cross-ties / dead-end flange cap polish
    const pipeCol = wc(rgb('#8d99a4'));
    const flangeCol = wc(rgb('#5f7380'));
    const steel = wc(P.steel);
    if (!anyNS && !anyEW) {
      const legTop = 0.22;
      for (const [lu, lv] of [
        [-0.12, -0.12],
        [0.12, -0.12],
        [-0.12, 0.12],
        [0.12, 0.12],
      ]) {
        f.box(m, lu, minLocalY, lv, 0.026, legTop - minLocalY, 0.026, steel);
      }
      // Horizontal steel cross-ties + central riser pipe
      f.rbox(m, -0.12, -0.12, 0.12, -0.105, 0.11, 0.012, P.steelDark);
      f.rbox(m, -0.12, 0.105, 0.12, 0.12, 0.11, 0.012, P.steelDark);
      f.rbox(m, -0.12, -0.105, -0.105, 0.105, 0.11, 0.012, P.steelDark);
      f.rbox(m, 0.105, -0.105, 0.12, 0.105, 0.11, 0.012, P.steelDark);
      f.cyl(m, 0, minLocalY, 0, 0.024, legTop - minLocalY, flangeCol, 8);
      f.cyl(s, 0, legTop, 0, 0.19, 0.12, wc(P.modern[1]), 12);
      f.dome(s, 0, legTop + 0.12, 0, 0.19, wc(rgb('#c9d0d6')), 12, 4, 0.72);
      detail(f, () => {
        // tower maintenance walkway ring, roof hatch & riser access ladder
        propHoop(f, 0, 0, legTop + 0.015, 0.21, 0.01, P.steelDark, 12);
        f.cyl(m, 0, legTop + 0.25, 0, 0.018, 0.018, P.steel, 6);
        propLadder(f, 0.12, 0.134, 0, 1, Math.max(-0.02, minLocalY + 0.02), legTop, P.steelDark, 0.003);
      });
    } else {
      const pipeY = 0.06;
      const r = 0.032, yc = pipeY + r;
      const edge = 0.5 - 0.012;
      const runs: [boolean, number, number, boolean][] = [
        [conn[0], 0, hv, false],
        [conn[2], -hv, 0, false],
        [conn[1], 0, hu, true],
        [conn[3], -hu, 0, true],
      ];
      for (const [on, a0, a1, alongU] of runs) {
        if (!on) continue;
        if (alongU) {
          f.hcylU(m, a0, a1, 0, yc, r, pipeCol, 8, false);
          f.hcylU(m, a0 === 0 ? 0 : -edge, a0 === 0 ? 0.02 : -edge + 0.02, 0, yc, 0.038, flangeCol, 8, false);
          f.hcylU(m, a0 === 0 ? edge - 0.02 : -0.02, a0 === 0 ? edge : 0, 0, yc, 0.038, flangeCol, 8, false);
        } else {
          f.hcylV(m, a0, a1, 0, yc, r, pipeCol, 8, false);
          f.hcylV(m, a0 === 0 ? 0 : -edge, a0 === 0 ? 0.02 : -edge + 0.02, 0, yc, 0.038, flangeCol, 8, false);
          f.hcylV(m, a0 === 0 ? edge - 0.02 : -0.02, a0 === 0 ? edge : 0, 0, yc, 0.038, flangeCol, 8, false);
        }
      }
      // Closed circular end-cap flange on dead-end pipes
      if (connCount === 1) {
        if (anyEW) f.hcylU(m, -0.015, 0.015, 0, yc, 0.038, flangeCol, 8, true);
        else f.hcylV(m, -0.015, 0.015, 0, yc, 0.038, flangeCol, 8, true);
      }
      if (pipeY - minLocalY > 0.1) {
        f.box(s, 0, minLocalY, 0, 0.07, yc - r - minLocalY, 0.07, wc(P.concrete[1]));
      }
      // isolation valve with its hand wheel beside the junction
      if (!(anyNS && anyEW)) detail(f, () => propValve(f, anyEW ? 0.09 : 0, anyEW ? 0 : 0.09, yc + r));
      if (anyNS && anyEW) {
        f.box(m, 0, yc + r, 0, 0.05, 0.05, 0.05, wc(rgb('#6e7f8c')));
        f.cyl(m, 0, yc + r + 0.05, 0, 0.018, 0.008, wc(rgb('#3d8fa6')), 8);
      }
    }
    void lit;
    return;
  }

  // Roman limestone stone arcade with arch spandrel haunches, capitals & channel parapets
  const stone = wc(P.limestone[1]);
  const stoneDark = wc(P.limestone[3]);
  const waterCol = boarded ? rgb('#334155') : P.water;
  const emitSpan = (uA: number, uB: number, vA: number, vB: number, alongU: boolean): void => {
    if (alongU) {
      const vm = (vA + vB) / 2;
      const pu = uA === 0 ? uB - 0.07 : uA + 0.07;
      f.box(s, pu, minLocalY, vm, 0.11, chanY - minLocalY, 0.16, stone);
      f.box(s, pu, chanY - 0.032, vm, 0.13, 0.022, 0.175, stoneDark);
      // Arch spandrel haunches under channel (inset >= 0.004 from chanY)
      const midU = (uA + uB) / 2;
      f.rbox(s, uA + 0.02, vm - 0.065, uB - 0.02, vm + 0.065, chanY - 0.024, 0.020, stone);
      f.box(s, (midU + pu) / 2, chanY - 0.068, vm, 0.07, 0.044, 0.13, stone);
      // Channel trough + raised parapets + water (starts clear of central [-0.09..0.09] junction)
      const cU0 = uA === 0 ? 0.09 : uA;
      const cU1 = uB === 0 ? -0.09 : uB;
      if (cU1 - cU0 > 0.01) {
        f.rbox(s, cU0, vA, cU1, vB, chanY, 0.074, stoneDark);
        f.rbox(s, cU0, vA, cU1, vA + 0.022, chanY + 0.074, 0.020, stone);
        f.rbox(s, cU0, vB - 0.022, cU1, vB, chanY + 0.074, 0.020, stone);
        f.rbox(f.b.g, cU0, vA + 0.024, cU1, vB - 0.024, chanY + 0.074, 0.012, waterCol);
      }
    } else {
      const um = (uA + uB) / 2;
      const pv = vA === 0 ? vB - 0.07 : vA + 0.07;
      f.box(s, um, minLocalY, pv, 0.16, chanY - minLocalY, 0.11, stone);
      f.box(s, um, chanY - 0.032, pv, 0.175, 0.022, 0.13, stoneDark);
      const midV = (vA + vB) / 2;
      f.rbox(s, um - 0.065, vA + 0.02, um + 0.065, vB - 0.02, chanY - 0.024, 0.020, stone);
      f.box(s, um, chanY - 0.068, (midV + pv) / 2, 0.13, 0.044, 0.07, stone);
      const cV0 = vA === 0 ? 0.09 : vA;
      const cV1 = vB === 0 ? -0.09 : vB;
      if (cV1 - cV0 > 0.01) {
        f.rbox(s, uA, cV0, uB, cV1, chanY, 0.074, stoneDark);
        f.rbox(s, uA, cV0, uA + 0.022, cV1, chanY + 0.074, 0.020, stone);
        f.rbox(s, uB - 0.022, cV0, uB, cV1, chanY + 0.074, 0.020, stone);
        f.rbox(f.b.g, uA + 0.024, cV0, uB - 0.024, cV1, chanY + 0.074, 0.012, waterCol);
      }
    }
  };

  // Central pier always grounded + central channel water basin (non-overlapping with span arms)
  f.box(s, 0, minLocalY, 0, 0.18, chanY - minLocalY, 0.18, stone);
  f.rbox(s, -0.09, -0.09, 0.09, 0.09, chanY, 0.074, stoneDark);
  // string course round the central pier
  detail(f, () => f.box(s, 0, chanY * 0.52, 0, 0.194, 0.018, 0.194, stoneDark));
  if (anyNS || anyEW) {
    f.rbox(f.b.g, -0.056, -0.056, 0.056, 0.056, chanY + 0.074, 0.012, waterCol);
    if (!conn[0]) f.rbox(s, -0.058, 0.058, 0.058, 0.08, chanY + 0.074, 0.020, stone);
    if (!conn[2]) f.rbox(s, -0.058, -0.08, 0.058, -0.058, chanY + 0.074, 0.020, stone);
    if (!conn[1]) f.rbox(s, 0.058, -0.09, 0.08, 0.09, chanY + 0.074, 0.020, stone);
    if (!conn[3]) f.rbox(s, -0.08, -0.09, -0.058, 0.09, chanY + 0.074, 0.020, stone);
  }
  if (conn[0] || (!anyNS && !anyEW)) emitSpan(-0.08, 0.08, 0, hv, false);
  if (conn[2] || (!anyNS && !anyEW)) emitSpan(-0.08, 0.08, -hv, 0, false);
  if (conn[1]) emitSpan(0, hu, -0.08, 0.08, true);
  if (conn[3]) emitSpan(-hu, 0, -0.08, 0.08, true);
  if (!anyNS && !anyEW) {
    // Isolated aqueduct gets a Roman castellum water-tower tank + pilasters
    f.cyl(s, 0, chanY + 0.074, 0, 0.155, 0.12, stone, 10);
    f.dome(s, 0, chanY + 0.194, 0, 0.155, wc(P.terracotta), 10, 3, 0.8);
    f.hcylV(m, 0.14, 0.19, 0, chanY + 0.11, 0.012, P.steelDark, 6, true);
  }
}

/**
 * Marina sites: quays in clusters of ~3 (hash on 3x3 blocks), with open water at least 3 tiles out on local
 * side `d`, and no ferry terminal / dock within 2 tiles (keeps ferry approaches clear).
 */
function marinaSite(lot: Lot, d: number): boolean {
  const { f, tiles, tx, ty } = lot;
  if (lot.w * lot.h !== 1) return false;
  if (hash01(Math.floor(tx / 3), Math.floor(ty / 3), 515) > 0.5) return false;
  const [nu, nv] = SIDE_N[d];
  const dx = Math.round(nu * f.Ux + nv * f.Vx), dz = Math.round(nu * f.Uz + nv * f.Vz);
  for (let k = 1; k <= 3; k++) {
    for (const o of [-1, 0, 1]) {
      const t = tiles[ty + dz * k + dx * o]?.[tx + dx * k + dz * o];
      if (!t || !isWaterTile(t) || t.structure !== 'none') return false;
    }
  }
  for (let y = ty - 2; y <= ty + 2; y++) {
    for (let x = tx - 2; x <= tx + 2; x++) {
      const st = tiles[y]?.[x]?.structure;
      if (st === 'ferry_terminal' || st === 'dock' || st === 'cargo_seaport') return false;
    }
  }
  return true;
}

export function buildQuay(lot: Lot): void {
  const { f, hu, hv, waterSides, r, lit, abandoned, damaged } = lot;
  const m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty * 31;

  // Inset apron strictly inside ±(hu - 0.014) so zero Z-fighting with terrain3d seawall (±0.500) & coping (±0.512)
  // one warm brick promenade for the whole waterfront (saturated, so the per-lot ground grade leaves it alone).
  // Where the next lot along the shore is also a quay, the paving runs straight on to the lot edge: no apron ring
  // or kerb between them, so a row of quays reads as one continuous promenade, not a grid of tennis courts (AD11).
  const quayNb = neighborLocalSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, f.rot, (nt) => nt.structure === 'quay');
  // local sides [0=+v, 1=+u, 2=-v, 3=-u]; a side that faces open water is never joined
  const join = (d: number): boolean => quayNb[d] && !waterSides[d];
  const ju0 = join(3), ju1 = join(1), jv0 = join(2), jv1 = join(0);
  const apU0 = ju0 ? -hu : -hu + 0.014, apU1 = ju1 ? hu : hu - 0.014;
  const apV0 = jv0 ? -hv : -hv + 0.014, apV1 = jv1 ? hv : hv - 0.014;
  pad(f, apU0, apV0, apU1, apV1, wc(rgb('#cfa474')), 0, 0.014);
  const kerb = wc(P.limestone[1]);
  const deckCol = wc(rgb('#bc805a'));
  const kU0 = ju0 ? -hu : -hu + 0.075, kU1 = ju1 ? hu : hu - 0.075;
  const kV0 = jv0 ? -hv : -hv + 0.075, kV1 = jv1 ? hv : hv - 0.075;
  pad(f, kU0, kV0, kU1, kV1, kerb, 0.014, 0.008);
  f.rbox(
    f.b.s,
    ju0 ? -hu : kU0 + 0.018,
    jv0 ? -hv : kV0 + 0.018,
    ju1 ? hu : kU1 - 0.018,
    jv1 ? hv : kV1 - 0.018,
    0.022,
    0.003,
    shade(deckCol, 0.9),
    { top: deckCol }
  );
  const deckY = 0.025;

  const copW = 0.044;
  const waterCount = waterSides.filter(Boolean).length;
  let cratesPlaced = false;
  let kioskPlaced = false;
  let gangwayPlaced = false;
  let craneDone = false;

  for (let d = 0; d < 4; d++) {
    if (!waterSides[d]) continue;
    const sU0 = -hu + 0.014;
    const sU1 = hu - 0.014;
    const sV0 = d === 1 || d === 3 ? -hv + 0.014 + (waterSides[2] ? copW : 0) : -hv + 0.014;
    const sV1 = d === 1 || d === 3 ? hv - 0.014 - (waterSides[0] ? copW : 0) : hv - 0.014;

    seawallCoping(f, d, sU0, sV0, sU1, sV1, 0.014, wc(P.limestone[1]), {
      h: 0.024,
      w: copW,
      bollards: true,
      lamps: false,
      railings: false,
      blockaded: lot.t.blockaded,
    });

    // Promenade furniture along this water edge (t = along-edge offset, k = inset from lot edge)
    const alongU = d === 0 || d === 2;
    const at = (t: number, k: number): [number, number] =>
      d === 0 ? [t, hv - k] : d === 1 ? [hu - k, t] : d === 2 ? [t, -hv + k] : [-hu + k, t];
    // warm cobble inlay stripe along the walkway; it runs on across the lot edge into the next quay (AD11)
    const jNeg = d === 0 || d === 2 ? join(3) : join(2);
    const jPos = d === 0 || d === 2 ? join(1) : join(0);
    {
      const [su0, sv0] = at(jNeg ? -0.5 : -0.4, 0.2);
      const [su1, sv1] = at(jPos ? 0.5 : 0.4, 0.2 + 0.012);
      f.rbox(f.b.s, Math.min(su0, su1), Math.min(sv0, sv1), Math.max(su0, su1), Math.max(sv0, sv1), deckY, 0.003, wc(rgb('#e8cd96')));
    }
    if (!boarded) {
      const lampT = r(10 + d) > 0.5 ? 0.3 : -0.3;
      for (const t of [-lampT, lampT]) {
        const [lu, lv] = at(t, 0.115);
        if (lot.t.blockaded) {
          f.box(m, lu, deckY, lv, 0.010, 0.09, 0.010, P.steelDark);
          f.box(f.b.e, lu, deckY + 0.09, lv, 0.022, 0.018, 0.022, P.red, { e: 3.85 });
        } else {
          lampPost(f, lu, lv, deckY, 0.085, lit > 0);
        }
      }
      const [bu, bv] = at(0, 0.115);
      bench(f, bu, bv, alongU, deckY);
      // planters flanking the bench
      for (const t of [-0.15, 0.15]) {
        const [pu, pv] = at(t, 0.115);
        planter(f, pu, pv, deckY, wc(P.limestone[3]), alongU);
      }
      if (!cratesPlaced && r(3) > 0.55) {
        const [cu, cv] = at(-0.18, 0.2);
        cargoCrates(f, cu, cv, deckY, seed + d, { count: 2, scale: 0.65 });
        cratesPlaced = true;
      }
      if (!kioskPlaced && r(5) > 0.5 && (lot.w * lot.h) === 1) {
        const [ku, kv] = at(0.26, 0.28);
        kiosk(f, ku, kv, deckY, wc(rgb('#efe3c9')), wc(P.awnings[Math.floor(r(6) * P.awnings.length)]), lit, boarded);
        kioskPlaced = true;
        // cafe parasols beside the kiosk
        for (const dt of [-0.07, -0.15]) {
          const [qu, qv] = at(0.26 + dt, 0.22);
          const pc = P.awnings[Math.floor(r(7 + (dt < -0.1 ? 1 : 0)) * P.awnings.length)];
          f.cyl(f.b.m, qu, deckY, qv, 0.003, 0.045, P.steelDark, 4);
          f.cyl(f.b.s, qu, deckY + 0.04, qv, 0.034, 0.014, wc(pc), 8, 0.004);
          f.box(f.b.s, qu, deckY, qv, 0.02, 0.022, 0.02, wc(P.limestone[2]));
        }
      }
      if (r(30 + d) > 0.35) {
        const tt = r(31 + d) > 0.5 ? -0.3 : 0.3;
        const [tu, tv] = at(tt, 0.23);
        f.tree(tu, tv, 0.8, 0.9, false, deckY);
        const [tu2, tv2] = at(-tt * 0.3, 0.23);
        f.tree(tu2, tv2, 0.7, 0.8, false, deckY);
      }
    }

    // inland side of the promenade: two planted beds and a paving course between them and the walk
    if (waterCount === 1 && !boarded) {
      const span = (k0: number, k1: number, t0: number, t1: number): [number, number, number, number] => {
        const [au, av] = at(t0, k0);
        const [bu, bv] = at(t1, k1);
        return [Math.min(au, bu), Math.min(av, bv), Math.max(au, bu), Math.max(av, bv)];
      };
      for (const [t0, t1] of [[-0.34, -0.1], [0.1, 0.34]]) {
        const [bu0, bv0, bu1, bv1] = span(0.56, 0.63, t0, t1);
        yardBed(lot, bu0, bv0, bu1, bv1, deckY, 3, 967 + d);
      }
      const [pu0, pv0, pu1, pv1] = span(0.44, 0.465, jNeg ? -0.5 : -0.4, jPos ? 0.5 : 0.4);
      yardPaint(f, pu0, pv0, pu1, pv1, deckY, wc(rgb('#8f5b42')));
    }

    // coiled mooring rope and a lifebuoy stand at the water's edge
    if (!boarded) {
      detail(f, () => {
        const [cu, cv] = at(0.07, 0.086);
        f.cyl(f.b.s, cu, deckY, cv, 0.022, 0.012, wc(rgb('#b49a6a')), 7, 0.019, wc(rgb('#8d744a')));
        const [bu, bv] = at(-0.075, 0.086);
        f.box(f.b.s, bu, deckY, bv, 0.008, 0.042, 0.008, wc(P.timber));
        f.box(f.b.s, bu, deckY + 0.024, bv, alongU ? 0.026 : 0.012, 0.024, alongU ? 0.012 : 0.026, P.red, { top: P.white });
      });
    }

    // District identity: a gantry crane on port quays, a leisure marina elsewhere (archetypes.ts)
    let marina = false;
    if (isOpenWaterSide(lot, d) && !boarded && !lot.t.blockaded) {
      if (lot.district === 'port' && !craneDone && r(461) < 0.8) {
        harbourCrane(lot, d, deckY);
        craneDone = true;
      } else if (lot.district !== 'port' && marinaSite(lot, d)) {
        marinaPontoons(lot, d);
        marina = true;
      }
    }

    // Open-water fender pilings (±0.530 clears terrain3d ±0.512 coping) & optional boat landing stage
    if (isOpenWaterSide(lot, d) && !marina) {
      // paired weathered fender pilings with horizontal rub-rail & recessed seawall ladder
      if (r(40 + d) > 0.45) {
        const pileCol = wc(rgb('#9c8b6e'));
        for (const t of [-0.26, 0.26]) {
          const pu = d === 1 ? hu + 0.030 : d === 3 ? -hu - 0.030 : t;
          const pv = d === 0 ? hv + 0.030 : d === 2 ? -hv - 0.030 : t;
          timberPiling(f, pu, pv, 0.02, -ELEV_UNIT - 0.16, 0.012, pileCol);
        }
        detail(f, () => {
          const ru = d === 1 ? hu + 0.032 : d === 3 ? -hu - 0.032 : 0;
          const rv = d === 0 ? hv + 0.032 : d === 2 ? -hv - 0.032 : 0;
          f.box(f.b.s, ru, -0.02, rv, alongU ? 0.54 : 0.014, 0.016, alongU ? 0.014 : 0.54, shade(pileCol, 0.85));
          // iron seawall boarding ladder tucked near mid-berth
          const lu = d === 1 ? hu + 0.022 : d === 3 ? -hu - 0.022 : 0.05;
          const lv = d === 0 ? hv + 0.022 : d === 2 ? -hv - 0.022 : 0.05;
          f.box(m, lu, -0.1, lv, alongU ? 0.026 : 0.008, 0.12, alongU ? 0.008 : 0.026, P.steelDark);
        });
      }
      if (!boarded && !lot.t.blockaded && r(20 + d) > 0.45) {
        const bt = r(21 + d) > 0.5 ? 0.36 : -0.36;
        const bk = -0.115; // outside the lot edge, over open water
        const bu = d === 1 ? hu - bk : d === 3 ? -hu + bk : bt;
        const bv = d === 0 ? hv - bk : d === 2 ? -hv + bk : bt;
        mooredBoat(f, bu, bv, alongU, Math.floor(r(22 + d) * 100), boarded);
      }
      if (!gangwayPlaced && !boarded && waterCount === 1 && r(7) < 0.34 && d === 0) {
        const stageY = WATER_Y - f.y0 + 0.018;
        waterfrontGangway(f, 0, hv - 0.014, hv + 0.10, deckY, stageY, 0.09, wc(P.wood), P.steelDark);
        f.rbox(f.b.s, -0.09, hv + 0.10, 0.09, hv + 0.24, stageY - 0.016, 0.02, wc(P.wood));
        pierPilings(f, -0.09, hv + 0.10, 0.09, hv + 0.24, stageY, true, { r: 0.014, step: 0.14, crossBrace: false, botY: Math.min(-0.22, WATER_Y - f.y0 - 0.16) });
        gangwayPlaced = true;
      }
    }
  }

  // Isolated non-coastal test fixture fallback strictly inside [-hu..hu] × [-hv..hv]
  if (waterCount === 0 && !boarded) {
    lampPost(f, hu - 0.14, hv - 0.14, deckY, 0.085, lit > 0);
    bench(f, 0, hv - 0.14, true, deckY);
    cargoCrates(f, -hu + 0.16, -hv + 0.16, deckY, seed, { count: 2, scale: 0.65 });
  }
}

function buildWall(lot: Lot): void {
  const { f, hu, hv, era, tiles, tx, ty, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const conn = neighborLocalSides(tiles, tx, ty, lot.w, lot.h, f.rot, (nt) => WALL_NEIGHBORS.has(nt.structure));
  const anyConn = conn.some(Boolean);
  const wallCol = wc(era === 1 ? rgb('#8d6440') : era >= 4 ? rgb('#cdbfa6') : P.limestone[1]);
  const trimCol = wc(era === 1 ? rgb('#b58a58') : era >= 4 ? rgb('#66737f') : P.limestone[3]);
  const bandCol = wc(era === 1 ? rgb('#c29a63') : era >= 5 ? rgb('#4f8f8a') : rgb('#a5694c'));
  const wH = era === 1 ? 0.22 : era >= 4 ? 0.34 : 0.28;
  const th = 0.11;

  // Central bastion pier raised above merlon height (wH + 0.056) with plinth + cap
  f.box(s, 0, 0, 0, th * 1.54, 0.026, th * 1.54, trimCol);
  f.box(s, 0, 0.026, 0, th * 1.40, wH + 0.016, th * 1.40, trimCol);
  f.box(s, 0, wH + 0.042, 0, th * 1.48, 0.014, th * 1.48, shade(trimCol, 1.06));
  if (lit > 0 && !abandoned && !damaged && !lot.scorched) {
    f.box(f.b.e, 0, wH + 0.056, 0, 0.026, 0.024, 0.026, WARM_LANTERN, { e: 2.82 });
  }

  const emitSeg = (u0: number, v0: number, u1: number, v1: number, alongU: boolean): void => {
    // Grounded plinth stopping flush at tile edge
    f.rbox(
      s,
      u0 - (alongU ? 0 : 0.008),
      v0 - (alongU ? 0.008 : 0),
      u1 + (alongU ? 0 : 0.008),
      v1 + (alongU ? 0.008 : 0),
      0,
      0.024,
      trimCol
    );
    f.rbox(s, u0, v0, u1, v1, 0.024, wH - 0.024, wallCol, { top: trimCol });
    if (era === 1 || era >= 4) {
      // lashing rail on the palisade, brick or enamel course on the modern wall
      detail(f, () => {
        const y0 = era === 1 ? wH * 0.6 : 0.05, y1 = y0 + (era === 1 ? 0.022 : 0.034);
        const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
        const half = (alongU ? u1 - u0 : v1 - v0) / 2 - 0.006;
        for (const sg of [-1, 1]) {
          if (alongU) f.face(s, cu, sg * (th / 2), 0, sg, -half, half, y0, y1, bandCol, 0, 0.003);
          else f.face(s, sg * (th / 2), cv, sg, 0, -half, half, y0, y1, bandCol, 0, 0.003);
        }
      });
    }
    if (era >= 2 && era <= 3) {
      // arrow slits on both faces
      detail(f, () => {
        const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
        for (const sg of [-1, 1]) {
          if (alongU) f.face(s, cu, sg * (th / 2), 0, sg, -0.007, 0.007, wH * 0.45, wH * 0.74, DARK_RECESS, 0, 0.002);
          else f.face(s, sg * (th / 2), cv, sg, 0, -0.007, 0.007, wH * 0.45, wH * 0.74, DARK_RECESS, 0, 0.002);
        }
      });
      // Crenellated merlons placed clear of central pier (±0.077)
      const len = alongU ? u1 - u0 : v1 - v0;
      const start = alongU ? u0 : v0;
      for (const frac of [0.22, 0.56, 0.88]) {
        const c = start + len * frac;
        if (Math.abs(c) < 0.115) continue;
        if (alongU) f.box(s, c, wH, (v0 + v1) / 2, 0.056, 0.04, th, trimCol);
        else f.box(s, (u0 + u1) / 2, wH, c, th, 0.04, 0.056, trimCol);
      }
    } else if (era >= 4) {
      f.rbox(s, u0, v0, u1, v1, wH, 0.016, trimCol);
      if (era >= 5 && lit > 0 && !abandoned && !damaged && !lot.scorched) {
        // Subtle steady warm wall sconce (2.78)
        const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
        f.box(f.b.e, cu, wH - 0.04, cv + (alongU ? th * 0.5 + 0.004 : 0), alongU ? 0.032 : th + 0.008, 0.018, alongU ? 0.008 : 0.032, WARM_LANTERN, { e: 2.78 });
      }
    }
  };

  // Start segments inside pier core (±0.072 vs ±0.077) so zero coplanar face overlap
  if (conn[0]) emitSeg(-th / 2, 0.072, th / 2, hv, false);
  if (conn[2]) emitSeg(-th / 2, -hv, th / 2, -0.072, false);
  if (conn[1] || !anyConn) emitSeg(0.072, -th / 2, hu, th / 2, true);
  if (conn[3] || !anyConn) emitSeg(-hu, -th / 2, -0.072, th / 2, true);
}

function buildGate(lot: Lot): void {
  const { tiles, tx, ty, w, h, era, lit, abandoned, damaged, civCol } = lot;
  let rot = lot.f.rot;
  if (!lot.userRotated) {
    // Determine preferred orientation so road runs along v (0/2) and walls connect along u (1/3)
    const roadW = neighborLocalSides(tiles, tx, ty, w, h, 0, (nt) => GATE_ROADS.has(nt.structure));
    const wallW = neighborLocalSides(tiles, tx, ty, w, h, 0, (nt) => WALL_NEIGHBORS.has(nt.structure));
    if (roadW[0] || roadW[2]) rot = 0;
    else if (roadW[1] || roadW[3]) rot = 1;
    else if (wallW[0] || wallW[2]) rot = 1;
    else if (wallW[1] || wallW[3]) rot = 0;
  }

  const { f, hu, hv } = orientedFrame(lot, rot);
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Widened roadway pass-through slab + 0.04 curb/sidewalk strips
  f.rbox(s, -0.26, -hv, 0.26, hv, 0, ROAD_LIFT, wc(P.asphalt));
  f.rbox(s, -0.30, -hv, -0.26, hv, 0, 0.016, wc(P.paving));
  f.rbox(s, 0.26, -hv, 0.30, hv, 0, 0.016, wc(P.paving));

  const wallCol = wc(era === 1 ? P.timber : era >= 4 ? P.concrete[2] : P.limestone[1]);
  const trimCol = wc(era === 1 ? P.wood : era >= 4 ? P.steelDark : P.limestone[3]);
  const roofCol = wc(era <= 3 ? P.terracottaDark : P.slateDark);
  const tH = era === 1 ? 0.28 : 0.40;
  const wH = era === 1 ? 0.22 : era >= 4 ? 0.34 : 0.28;

  // Twin flanking gatehouse towers outside roadway (±0.26..±0.48)
  for (const tu of [-0.37, 0.37]) {
    f.box(s, tu, 0, 0, 0.23, 0.03, 0.27, trimCol);
    f.box(s, tu, 0.03, 0, 0.22, tH - 0.03, 0.26, wallCol);
    f.box(s, tu, tH, 0, 0.24, 0.022, 0.28, trimCol);
    pitchedRoof(f, tu - 0.115, -0.135, tu + 0.115, 0.135, tH + 0.022, 0.095, roofCol, {
      kind: 'hip',
      overhang: 0.012,
      trim: trimCol,
    });
    const slitE = lit > 0 && !boarded ? 2.76 : 0;
    f.face(slitE > 0 ? f.b.g : s, tu, 0.13, 0, 1, -0.022, 0.022, tH * 0.54, tH * 0.72, WIN_DAY, slitE, 0.004);
  }

  // Overhead gatehouse bridge + arched stone portal + raised portcullis bars (strictly below tower cornice tH)
  const bridgeBase = era === 1 ? 0.155 : 0.22;
  const bridgeH = era === 1 ? 0.078 : 0.112;
  const bridgeTrimH = era === 1 ? 0.022 : 0.035;
  const archDrop = era === 1 ? 0.036 : 0.05;
  f.rbox(s, -0.26, -0.11, 0.26, 0.11, bridgeBase, bridgeH, wallCol);
  f.rbox(s, -0.26, -0.12, 0.26, 0.12, bridgeBase + bridgeH, bridgeTrimH, trimCol);
  for (const side of [0, 2]) {
    const nv = side === 0 ? 1 : -1;
    archFace(f, s, 0, nv * 0.11, 0, nv, 0, 0.20, bridgeBase - archDrop, bridgeBase, trimCol, 0, 0.003);
  }
  // Raised portcullis grille
  for (const bu of [-0.16, -0.08, 0, 0.08, 0.16]) {
    f.box(m, bu, bridgeBase - archDrop - 0.004, 0, 0.010, archDrop + 0.004, 0.012, P.steelDark);
  }
  f.box(m, 0, bridgeBase - archDrop + 0.003, 0, 0.42, 0.010, 0.014, P.steelDark);

  // Seamless wall abutment stubs closing the 0.02 gap to adjacent walls
  const localWallConn = neighborLocalSides(tiles, tx, ty, w, h, rot, (nt) => WALL_NEIGHBORS.has(nt.structure));
  if (localWallConn[1]) {
    f.rbox(s, 0.475, -0.055, hu, 0.055, 0, 0.024, trimCol);
    f.rbox(s, 0.475, -0.055, hu, 0.055, 0.024, wH - 0.024, wallCol, { top: trimCol });
  }
  if (localWallConn[3]) {
    f.rbox(s, -hu, -0.055, -0.475, 0.055, 0, 0.024, trimCol);
    f.rbox(s, -hu, -0.055, -0.475, 0.055, 0.024, wH - 0.024, wallCol, { top: trimCol });
  }

  // banners in the owner's colour on the gate towers
  if (!boarded) {
    detail(f, () => {
      for (const tu of [-0.37, 0.37]) {
        for (const sg of [-1, 1]) {
          f.face(s, tu, sg * 0.13, 0, sg, -0.03, 0.03, tH * 0.18, tH * 0.48, civCol, 0, 0.0025);
          f.face(s, tu, sg * 0.13, 0, sg, -0.038, 0.038, tH * 0.48, tH * 0.51, wc(P.timber), 0, 0.0025);
        }
      }
    });
  }

  if (!boarded) {
    flagPole(f, 0.37, 0, tH + 0.115, 0.13, civCol);
  }
}

export const INDUSTRIAL_BUILDERS: Record<IndustrialStructureType, (lot: Lot) => void> = {
  farm: buildFarm,
  lumber_camp: buildLumberCamp,
  mine: buildMine,
  workshop: buildWorkshop,
  warehouse: buildWarehouse,
  factory: buildFactory,
  granary: buildGranary,
  forge: buildForge,
  power_plant: buildPowerPlant,
  recycling_center: buildRecyclingCenter,
  substation: keepColours(buildSubstation),
  freight_depot: buildFreightDepot,
  parking_garage: buildParkingGarage,
  aqueduct: buildAqueduct,
  quay: buildQuay,
  wall: buildWall,
  gate: buildGate,
};
