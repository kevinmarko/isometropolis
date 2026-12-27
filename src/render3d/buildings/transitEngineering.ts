/**
 * 3D architectural builders for Transit & Engineering stations & micro-mobility docks:
 * - `gondola_station` (1×1): cantilevered alpine steel & warm cedar terminal with rotating bullwheel housing & cable portal
 * - `funicular_station` (1×1): pitched stone-and-timber mountain incline terminal with sloped track apron & cog winch house
 * - `bike_share_dock` (1×1): emerald solar canopy kiosk + docked bicycles & e-scooters
 */
import { rgb, type RGB } from '../geoKit.ts';
import { P, bench, detail, farOnly, lampPost, pad, weatherCol, type Lot } from './kit.ts';

export type TransitEngineeringStructureType =
  | 'gondola_station'
  | 'funicular_station'
  | 'bike_share_dock';

const ALPINE_CEDAR = rgb('#8a5229');
const ALPINE_STONE = rgb('#7f8791');
const ALPINE_SLATE = rgb('#3b424c');
const GONDOLA_RED = rgb('#d93829');
const EMERALD = rgb('#10b981');
const EMERALD_DARK = rgb('#047857');
const SOLAR_NAVY = rgb('#1e3a5f');
const CHROME_SILVER = rgb('#cbd5e1');
const CYAN_SCREEN = rgb('#38bdf8');
const WARM_LAMP = rgb('#ffe6a0');

/**
 * 1×1 Aerial Gondola / Cable Car Station:
 * Stone base concourse, warm cedar-and-steel roof canopy, exposed red bullwheel drive drum, and glazed boarding bay.
 */
export function buildGondolaStation(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const e = f.b.e;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Granite boarding deck pad (no overlap above)
  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, wc(P.limestone[1]), 0, 0.024);

  // Concrete & stone base pier house
  f.rbox(s, -0.34, -0.32, 0.34, 0.28, 0.024, 0.16, wc(ALPINE_STONE), { top: wc(ALPINE_SLATE) });

  // Glazed panoramic alpine concourse band
  const glassCol = boarded ? rgb('#3b4654') : on ? rgb('#ffcf7a') : rgb('#7bb0ce');
  f.rbox(on ? e : g, -0.30, -0.26, 0.30, 0.24, 0.184, 0.12, glassCol, on ? { e: 0.22 } : undefined);

  // Four structural steel portal mullions around the glass concourse (stand 0.008 proud of glass)
  const steelDark = wc(P.steelDark);
  for (const px of [-0.312, 0.312]) {
    for (const pz of [-0.272, 0.252]) {
      f.box(m, px, 0.024, pz, 0.026, 0.29, 0.026, steelDark);
    }
  }

  // Stepped steel & cedar cantilevered station roof over boarding hall and cable launch
  f.rbox(s, -0.38, -0.36, 0.38, 0.32, 0.314, 0.036, wc(ALPINE_CEDAR));
  f.rbox(m, -0.40, -0.38, 0.40, 0.34, 0.350, 0.024, wc(ALPINE_SLATE));

  // Exposed mechanical bullwheel drive housing mounted on upper roof terrace
  f.rbox(m, -0.20, -0.22, 0.20, 0.14, 0.374, 0.075, steelDark);
  f.cyl(m, 0, 0.449, -0.04, 0.175, 0.034, wc(GONDOLA_RED), 14);
  f.cyl(m, 0, 0.483, -0.04, 0.065, 0.024, wc(CHROME_SILVER), 10);

  // Twin steel tension sheave arms projecting outward just below cedar roof eaves (+Z / -Z mouth axis)
  for (const sz of [-0.36, 0.32]) {
    f.box(m, -0.14, 0.282, sz, 0.024, 0.028, 0.12, wc(CHROME_SILVER));
    f.box(m, 0.14, 0.282, sz, 0.024, 0.028, 0.12, wc(CHROME_SILVER));
  }

  detail(f, () => {
    // ticket door and windows in the stone base, slit windows down the flanks, roof trim and boarding rails
    const trim = wc(P.concrete[0]), pane = wc(rgb('#3f586e'));
    f.face(s, 0, 0.28, 0, 1, -0.058, 0.058, 0.024, 0.148, trim, 0, 0.003);
    f.face(s, 0, 0.28, 0, 1, -0.046, 0.046, 0.024, 0.138, wc(ALPINE_CEDAR), 0, 0.006);
    for (const u of [-0.22, -0.13, 0.13, 0.22]) f.face(s, u, 0.28, 0, 1, -0.026, 0.026, 0.07, 0.132, pane, 0, 0.004);
    for (const sx of [-1, 1]) {
      for (const v of [-0.22, -0.08, 0.06, 0.18]) f.face(s, sx * 0.34, v, sx, 0, -0.02, 0.02, 0.064, 0.14, pane, 0, 0.004);
      f.box(m, sx * 0.375, 0.314 + 0.06, -0.02, 0.008, 0.03, 0.66, wc(CHROME_SILVER));
      f.box(m, sx * 0.09, 0.024, 0.4, 0.006, 0.05, 0.11, wc(CHROME_SILVER));
    }
    bench(f, -0.16, 0.34, true, 0.026);
    bench(f, 0.16, 0.34, true, 0.026);
    lampPost(f, -0.35, 0.36, 0.024, 0.13, on);
    lampPost(f, 0.35, 0.36, 0.024, 0.13, on);
    if (on) {
      f.box(e, 0, 0.325, 0.345, 0.22, 0.024, 0.012, rgb('#38bdf8'), { e: 1.4 });
      f.box(e, 0, 0.507, -0.04, 0.022, 0.022, 0.022, rgb('#ff453a'), { e: 2.6 });
    }
  });

  farOnly(f, () => {
    f.box(s, 0, 0.39, 0, 0.36, 0.04, 0.36, wc(ALPINE_SLATE));
  });
}

/**
 * 1×1 Mountain Funicular Incline Station:
 * Heavy alpine masonry arches, inclined steel-rail boarding throat, timber gable chalet roof & cog winch house.
 */
export function buildFunicularStation(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const e = f.b.e;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Masonry alpine terrace foundation
  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, wc(ALPINE_STONE), 0, 0.028);

  // Stepped incline boarding bay on -Z/+Z side + central granite stair-platform
  f.rbox(s, -0.36, -0.36, -0.14, 0.36, 0.028, 0.22, wc(P.limestone[2]));
  f.rbox(s, 0.14, -0.36, 0.36, 0.36, 0.028, 0.22, wc(P.limestone[2]));

  // Central rack-and-cable pit floor + steel guide rails seated flush on pit deck
  f.rbox(s, -0.135, -0.44, 0.135, 0.44, 0.028, 0.024, wc(P.slate));
  for (const ru of [-0.072, 0.072]) {
    f.box(m, ru, 0.052, 0, 0.018, 0.018, 0.86, wc(CHROME_SILVER));
  }
  // Central toothed rack cog strip
  f.box(m, 0, 0.052, 0, 0.024, 0.014, 0.84, wc(GONDOLA_RED));

  // Timber & slate Alpine chalet canopy spanning the station hall (seated at 0.248 stair deck top)
  f.rbox(s, -0.38, -0.32, 0.38, 0.32, 0.248, 0.057, wc(ALPINE_CEDAR));
  f.rbox(s, -0.34, -0.28, 0.34, 0.28, 0.305, 0.065, wc(ALPINE_SLATE));
  // Upper winch & machinery cupola
  f.rbox(m, -0.16, -0.16, 0.16, 0.14, 0.370, 0.075, wc(P.steelDark));
  f.box(g, 0, 0.29, 0.33, 0.24, 0.07, 0.02, on ? rgb('#ffcf7a') : wc(rgb('#78a6c4')));

  detail(f, () => {
    // arched windows in the masonry flanks, stair treads on the platforms and boulders from the cutting
    const pane = wc(rgb('#3f586e')), stone = wc(P.concrete[0]);
    for (const sx of [-1, 1]) {
      for (const v of [-0.24, -0.08, 0.08, 0.24]) {
        f.face(s, sx * 0.36, v, sx, 0, -0.045, 0.045, 0.07, 0.19, stone, 0, 0.003);
        f.face(s, sx * 0.36, v, sx, 0, -0.033, 0.033, 0.082, 0.178, pane, 0, 0.006);
      }
      for (let i = 0; i < 3; i++) f.box(s, sx * 0.25, 0.028, 0.372 + i * 0.022, 0.19, 0.1 - i * 0.032, 0.022, wc(P.limestone[1]));
      f.box(s, sx * 0.29, 0.028, -0.405, 0.08, 0.06, 0.05, wc(ALPINE_STONE), { top: wc(P.concrete[0]) });
      f.box(s, sx * 0.21, 0.028, -0.4, 0.045, 0.035, 0.04, wc(ALPINE_SLATE));
    }
    lampPost(f, -0.34, 0.35, 0.028, 0.13, on);
    lampPost(f, 0.34, 0.35, 0.028, 0.13, on);
    if (on) {
      // Glowing warm alpine entrance soffits & cog winch beacon seated flush on cupola
      f.box(e, 0, 0.244, 0.32, 0.24, 0.010, 0.018, WARM_LAMP, { e: 2.6 });
      f.box(e, 0, 0.445, 0, 0.022, 0.020, 0.022, rgb('#fbbf24'), { e: 2.6 });
    }
  });
}

/**
 * 1×1 Protected Bike-Share & Micro-Mobility Dock:
 * Emerald green concrete plaza, angled photovoltaic solar shelter, glowing route map totem,
 * and neat ranks of emerald-and-silver commuter bicycles & e-scooters.
 */
export function buildBikeShareDock(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Clean concrete + painted emerald cycle apron
  pad(f, -hu + 0.05, -hv + 0.05, hu - 0.05, hv - 0.05, wc(P.concrete[1]), 0, 0.022);
  f.rbox(s, -0.38, -0.26, 0.38, 0.26, 0.022, 0.012, wc(EMERALD_DARK));

  // Curved steel support stanchions for solar canopy
  const steelDark = wc(P.steelDark);
  for (const sx of [-0.30, 0, 0.30]) {
    f.box(m, sx, 0.034, -0.18, 0.028, 0.22, 0.028, steelDark);
  }
  // Angled sleek emerald canopy + rooftop solar panel slab (separated cleanly in Y)
  f.rbox(m, -0.38, -0.25, 0.38, 0.14, 0.256, 0.024, wc(EMERALD));
  f.rbox(s, -0.34, -0.22, 0.34, 0.11, 0.282, 0.014, wc(SOLAR_NAVY));

  // Map & rental payment kiosk totem at front-left corner
  f.rbox(m, -0.35, 0.16, -0.22, 0.30, 0.034, 0.21, steelDark);
  if (on) {
    f.box(e, -0.285, 0.145, 0.306, 0.095, 0.085, 0.008, CYAN_SCREEN, { e: 1.4 });
    f.box(e, 0, 0.250, 0.12, 0.62, 0.008, 0.014, EMERALD, { e: 2.55 });
  }

  // Row of docked bicycles & e-scooters + docking bar under detail LOD
  detail(f, () => {
    // Low brushed-steel docking rail
    f.box(m, 0.04, 0.052, -0.11, 0.56, 0.022, 0.024, wc(CHROME_SILVER));
    for (let i = 0; i < 6; i++) {
      const bx = -0.18 + i * 0.088;
      // Front + rear tires (small dark upright boxes)
      f.box(s, bx, 0.056, -0.04, 0.014, 0.044, 0.044, steelDark);
      f.box(s, bx, 0.056, 0.06, 0.014, 0.044, 0.044, steelDark);
      // Bike/scooter diagonal crossbar in signature emerald
      f.box(m, bx, 0.092, 0.01, 0.016, 0.022, 0.096, wc(EMERALD));
      // Handlebar tee
      f.box(m, bx, 0.122, -0.035, 0.048, 0.012, 0.014, wc(CHROME_SILVER));
    }
    lampPost(f, 0.34, 0.28, 0.022, 0.13, on);
  });
}

export const TRANSIT_ENGINEERING_BUILDERS = {
  gondola_station: buildGondolaStation,
  funicular_station: buildFunicularStation,
  bike_share_dock: buildBikeShareDock,
};
