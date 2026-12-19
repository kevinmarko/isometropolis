/**
 * 3D builders for Modular Nature Reserves (`sim/natureReserve.ts`):
 *  - `reserve_lodge` (2×1): timber-and-stone visitor lodge: mossy gabled hall, wraparound veranda, stone chimney,
 *    lantern posts that glow at night
 *  - `nature_boardwalk` (1×1): raised plank trail that grows an arm toward every linked neighbour (trail, lodge,
 *    enclosure, aquarium, dome, tower) and rails the open sides
 *  - `wildlife_enclosure` (2×2): rock-and-glass habitat (savanna or wetland) behind a timber gate, with animal
 *    silhouettes as near detail and plain blobs when zoomed out
 *  - `coastal_aquarium` (3×2): curved glass wave-roof hall with a lit blue interior, an ocean tank, and an outdoor
 *    tide-pool deck that turns to the water when the lot has a shore
 *  - `reserveDomeVariant(lot)`: the botanical dome's snap-in look beside a reserve piece (boardwalk stub on the
 *    shared edge), hooked into the registry by the lead
 *
 * Rules kept here: vertex-colour merged batches only, deterministic (`lot.r`), fine props in `detail()` with
 * `farOnly()` substitutes where a silhouette matters, glow only on a lit, intact lot. Triangle counts are held near
 * the sibling modular-complex pieces of the same footprint (see `natureReserveBuildings3d.test.ts`).
 */
import { mix, rgb, shade, type GeoBatch, type RGB } from '../geoKit.ts';
import type { StructureType } from '../../types.ts';
import { LANDMARK_BUILDERS } from './landmarks.ts';
import {
  P,
  detail,
  farOnly,
  localSides,
  neighborLocalSides,
  orientedFrame,
  pad,
  weatherCol,
  type Frame,
  type Lot,
} from './kit.ts';

export type NatureReserveStructureType =
  | 'reserve_lodge'
  | 'nature_boardwalk'
  | 'wildlife_enclosure'
  | 'coastal_aquarium';

/** Every structure a trail links to (the reserve pieces plus the two stand-alone attractions that snap in). */
const TRAIL_LINKS = new Set<StructureType>([
  'nature_boardwalk',
  'reserve_lodge',
  'wildlife_enclosure',
  'coastal_aquarium',
  'botanical_dome',
  'observation_tower',
]);

/** Reserve pieces a botanical dome snaps to. */
const RESERVE_PIECES = new Set<StructureType>(['nature_boardwalk', 'reserve_lodge', 'wildlife_enclosure', 'coastal_aquarium']);

const TIMBER = rgb('#8a6a46');
const TIMBER_DARK = rgb('#5e4430');
const TIMBER_LIGHT = rgb('#a98457');
const LOG_WALL = rgb('#a07a52');
const STONE = rgb('#8f8b82');
const STONE_DARK = rgb('#6f6c66');
const MOSS_ROOFS: readonly RGB[] = [rgb('#5f8f4a'), rgb('#6a9a52'), rgb('#547f45')];
const FOREST_FLOOR = rgb('#6e8a52');
const SAVANNA = rgb('#c9b26a');
const SAVANNA_GRASS = rgb('#b9a35a');
const WETLAND_GRASS = rgb('#6f9d58');
const POND = rgb('#5aa9c4');
const WARM_LIGHT = rgb('#ffe6a0');
const WINDOW_DAY = rgb('#3d5566');
const ENCLOSURE_GLASS = rgb('#8fc4d6');
const AQUA_WALL = rgb('#d9e6e2');
const AQUA_ROOF = rgb('#8ccfe2');
const AQUA_GLOW = rgb('#6fd0ee');
const AQUA_TANK = rgb('#5fb4d4');
const PAVING = rgb('#cfc6b4');

const GIRAFFE = rgb('#d3a24a');
const GIRAFFE_SPOT = rgb('#8a5a2a');
const ZEBRA = rgb('#e9e6df');
const ZEBRA_DARK = rgb('#2c2e33');
const ANTELOPE = rgb('#b97a45');
const HIPPO = rgb('#8a7f86');
const FLAMINGO = rgb('#f08aa0');
const FLAMINGO_LEG = rgb('#d86d86');

interface Ctx {
  f: Frame;
  hu: number;
  hv: number;
  s: GeoBatch;
  m: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  /** True when the lot is powered and intact: the only time anything may glow. */
  active: boolean;
  wc: (c: RGB) => RGB;
}

function ctxOf(lot: Lot, f: Frame = lot.f, hu: number = lot.hu, hv: number = lot.hv): Ctx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  return {
    f,
    hu,
    hv,
    s: f.b.s,
    m: f.b.m,
    e: f.b.e,
    g: f.b.g,
    active: lot.lit > 0 && !boarded,
    wc: (c: RGB): RGB => weatherCol(lot, c),
  };
}

/** The lot's frame with its long side along local u (so a 2×1 or 3×2 piece is always laid out the same way). */
function longAxis(lot: Lot): Ctx {
  if (lot.hu >= lot.hv) return ctxOf(lot);
  const o = orientedFrame(lot, (lot.f.rot + 1) % 4);
  return ctxOf(lot, o.f, o.hu, o.hv);
}

/** Like `longAxis`, but turns the front (+v) to a long side that faces water when there is one. */
function longAxisToWater(lot: Lot): Ctx {
  const c = longAxis(lot);
  const wl = localSides(lot.waterWorld, c.f.rot);
  if (wl[2] && !wl[0]) {
    const o = orientedFrame(lot, (c.f.rot + 2) % 4);
    return ctxOf(lot, o.f, o.hu, o.hv);
  }
  return c;
}

/* ------------------------------------------------------------------------------------------ */
/* reserve_lodge                                                                               */
/* ------------------------------------------------------------------------------------------ */
export function buildReserveLodge(lot: Lot): void {
  const c = longAxis(lot);
  const { f, hu, hv, s, active, wc } = c;
  const roof = wc(MOSS_ROOFS[Math.floor(lot.r(11) * MOSS_ROOFS.length) % MOSS_ROOFS.length]);
  const wall = wc(mix(LOG_WALL, TIMBER_LIGHT, lot.r(12) * 0.5));
  const lantern = lot.r(13) < 0.5 ? 1 : -1; // which end the chimney stands at

  // Packed-earth forest floor, then the timber veranda deck that wraps the whole hall
  pad(f, -hu, -hv, hu, hv, wc(FOREST_FLOOR), 0, 0.008);
  const deckU = hu - 0.06, deckV = hv - 0.06;
  f.rbox(s, -deckU, -deckV, deckU, deckV, 0.008, 0.036, wc(TIMBER_DARK), { top: wc(TIMBER) });

  // Stone plinth, log-wall hall and the mossy gabled roof
  const wu = 0.62, wv = 0.24;
  f.rbox(s, -wu - 0.02, -wv - 0.02, wu + 0.02, wv + 0.02, 0.044, 0.026, wc(STONE), { top: wc(STONE_DARK) });
  f.rbox(s, -wu, -wv, wu, wv, 0.07, 0.12, wall, { top: wall });
  f.gable(s, 0, 0.19, 0, wu * 2, wv * 2, 0.12, roof, true, 0.05);

  // Wraparound veranda roof: a low sloped ring from the eaves up onto the hall walls
  const eu = deckU - 0.01, ev = deckV - 0.01;
  const yE = 0.118, yA = 0.148;
  const ring = wc(shade(roof, 0.88));
  f.quad(s, [-eu, yE, ev], [eu, yE, ev], [wu, yA, wv], [-wu, yA, wv], ring); // front
  f.quad(s, [eu, yE, -ev], [-eu, yE, -ev], [-wu, yA, -wv], [wu, yA, -wv], shade(ring, 0.9)); // back
  f.quad(s, [eu, yE, ev], [eu, yE, -ev], [wu, yA, -wv], [wu, yA, wv], shade(ring, 0.94)); // right
  f.quad(s, [-eu, yE, -ev], [-eu, yE, ev], [-wu, yA, wv], [-wu, yA, -wv], shade(ring, 0.94)); // left
  // Entry gablet over the door
  f.gable(s, 0, 0.14, wv + 0.1, 0.34, 0.3, 0.085, roof, false, 0.02);
  // Stone chimney through the roof
  f.box(s, lantern * 0.4, 0.16, -0.08, 0.07, 0.2, 0.07, wc(STONE_DARK), { top: wc(STONE) });

  // Door and clerestory windows on the front wall (above the veranda roof). Lit windows glow warm.
  f.face(s, 0, wv, 0, 1, -0.06, 0.06, 0.07, 0.145, wc(TIMBER_DARK), 0, 0.003);
  for (const wu0 of [-0.46, -0.2, 0.2, 0.46]) {
    if (active) f.face(c.e, wu0, wv, 0, 1, -0.04, 0.04, 0.152, 0.186, WARM_LIGHT, 0.22, 0.003);
    else f.face(s, wu0, wv, 0, 1, -0.04, 0.04, 0.152, 0.186, wc(WINDOW_DAY), 0, 0.003);
  }
  // Hanging lanterns on the veranda corner posts
  if (active) {
    for (const lu of [-deckU + 0.05, deckU - 0.05]) f.box(c.e, lu, 0.108, deckV - 0.05, 0.026, 0.026, 0.026, WARM_LIGHT, { e: 2.6 });
  }

  detail(f, () => {
    // Veranda posts, front and back
    for (const pu of [-deckU + 0.05, 0, deckU - 0.05]) {
      for (const pv of [-deckV + 0.05, deckV - 0.05]) f.box(s, pu, 0.044, pv, 0.02, 0.075, 0.02, wc(TIMBER_DARK));
    }
    // Stone steps to the door, planters either side
    f.box(s, 0, 0.044, deckV - 0.02, 0.22, 0.012, 0.06, wc(STONE));
    for (const pu of [-0.3, 0.3]) f.box(s, pu, 0.044, deckV - 0.1, 0.1, 0.03, 0.05, wc(TIMBER), { top: wc(P.hedge) });
    // Log stack at the back corner and a trail signpost at the front
    f.box(s, -lantern * 0.62, 0.044, -deckV + 0.07, 0.15, 0.04, 0.07, wc(TIMBER_LIGHT), { top: wc(TIMBER_DARK) });
    f.box(s, -lantern * 0.55, 0.008, hv - 0.03, 0.014, 0.1, 0.014, wc(TIMBER_DARK));
    f.box(s, -lantern * 0.55, 0.074, hv - 0.03, 0.08, 0.026, 0.01, wc(TIMBER_LIGHT));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* nature_boardwalk                                                                            */
/* ------------------------------------------------------------------------------------------ */
export function buildNatureBoardwalk(lot: Lot): void {
  const c = ctxOf(lot);
  const { f, s, e, active, wc } = c;
  const links = neighborLocalSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, f.rot, (t) => TRAIL_LINKS.has(t.structure));
  // A lone piece is a straight stretch of trail; otherwise an arm reaches each linked neighbour
  const arm = links.some(Boolean) ? links : [false, true, false, true];
  const deckY = 0.03, deckH = 0.018, topY = deckY + deckH;
  const half = 0.14; // hub and arm half-width
  const plank = wc(mix(TIMBER, TIMBER_LIGHT, 0.3 + lot.r(21) * 0.4));
  const hubTop = wc(shade(plank, 0.92));
  const railCol = wc(TIMBER_DARK);

  f.box(s, 0, deckY, 0, half * 2, deckH, half * 2, wc(TIMBER_DARK), { top: hubTop });
  const len = 0.5 - half;
  const mid = half + len / 2;
  // local sides: 0=+v, 1=+u, 2=-v, 3=-u
  const dirs: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  for (let k = 0; k < 4; k++) {
    const [du, dv] = dirs[k];
    if (arm[k]) {
      const au = du !== 0 ? len : half * 2, av = dv !== 0 ? len : half * 2;
      f.box(s, du * mid, deckY, dv * mid, au, deckH, av, wc(TIMBER_DARK), { top: plank });
    } else {
      // open hub side: a rail across it
      const ru = dv !== 0 ? half * 2 - 0.02 : 0.012, rv = du !== 0 ? half * 2 - 0.02 : 0.012;
      f.box(s, du * (half - 0.006), topY + 0.04, dv * (half - 0.006), ru, 0.012, rv, railCol);
    }
  }

  // Lantern on one hub corner; it glows only on a lit lot
  const corner = Math.floor(lot.r(22) * 4) % 4;
  const cornerPos: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const [lcu, lcv] = cornerPos[corner];
  if (active) f.box(e, lcu * (half - 0.006), topY + 0.098, lcv * (half - 0.006), 0.026, 0.026, 0.026, WARM_LIGHT, { e: 2.6 });

  detail(f, () => {
    cornerPos.forEach(([pu, pv], i) => {
      const tall = i === corner;
      f.box(s, pu * (half - 0.006), topY, pv * (half - 0.006), 0.016, tall ? 0.098 : 0.05, 0.016, railCol);
    });
    // Arm rails: one beam along each outer edge of every arm
    for (let k = 0; k < 4; k++) {
      if (!arm[k]) continue;
      const [du, dv] = dirs[k];
      for (const side of [-1, 1]) {
        const ru = du !== 0 ? du * mid : side * (half - 0.006);
        const rv = dv !== 0 ? dv * mid : side * (half - 0.006);
        f.box(s, ru, topY + 0.04, rv, du !== 0 ? len : 0.012, 0.012, dv !== 0 ? len : 0.012, railCol);
      }
    }
    // Pilings showing under the deck on the open corners
    f.box(s, -lcu * (half - 0.03), 0.008, -lcv * (half - 0.03), 0.026, deckY - 0.008, 0.026, wc(TIMBER_DARK));
    f.box(s, lcu * (half - 0.03), 0.008, -lcv * (half - 0.03), 0.026, deckY - 0.008, 0.026, wc(TIMBER_DARK));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* wildlife_enclosure                                                                          */
/* ------------------------------------------------------------------------------------------ */
interface AnimalPlan {
  /** Animals as [u, v, kind]. */
  at: [number, number, 'giraffe' | 'zebra' | 'antelope' | 'hippo' | 'flamingo'][];
}

function emitAnimal(c: Ctx, kind: AnimalPlan['at'][number][2], u: number, v: number, flip: number): void {
  const { f, s, wc } = c;
  const y = 0.012;
  switch (kind) {
    case 'giraffe': {
      f.box(s, u, y, v, 0.1, 0.07, 0.03, wc(shade(GIRAFFE, 0.8))); // legs
      f.box(s, u, y + 0.07, v, 0.12, 0.05, 0.05, wc(GIRAFFE), { top: wc(GIRAFFE_SPOT) });
      f.box(s, u + flip * 0.05, y + 0.12, v, 0.026, 0.1, 0.026, wc(GIRAFFE)); // neck
      f.box(s, u + flip * 0.062, y + 0.22, v, 0.05, 0.026, 0.028, wc(GIRAFFE_SPOT)); // head
      break;
    }
    case 'zebra': {
      f.box(s, u, y, v, 0.09, 0.05, 0.026, wc(ZEBRA_DARK));
      f.box(s, u, y + 0.05, v, 0.12, 0.05, 0.05, wc(ZEBRA), { top: wc(ZEBRA_DARK) });
      f.box(s, u + flip * 0.075, y + 0.075, v, 0.04, 0.045, 0.03, wc(ZEBRA_DARK));
      break;
    }
    case 'antelope': {
      f.box(s, u, y, v, 0.08, 0.05, 0.022, wc(shade(ANTELOPE, 0.75)));
      f.box(s, u, y + 0.05, v, 0.1, 0.04, 0.04, wc(ANTELOPE));
      f.box(s, u + flip * 0.06, y + 0.07, v, 0.03, 0.05, 0.026, wc(shade(ANTELOPE, 0.85)));
      break;
    }
    case 'hippo': {
      f.box(s, u, y, v, 0.16, 0.05, 0.08, wc(HIPPO));
      f.box(s, u + flip * 0.1, y + 0.01, v, 0.07, 0.045, 0.06, wc(shade(HIPPO, 1.1)));
      break;
    }
    case 'flamingo': {
      f.box(s, u, y, v, 0.008, 0.07, 0.008, wc(FLAMINGO_LEG));
      f.box(s, u, y + 0.07, v, 0.05, 0.034, 0.03, wc(FLAMINGO));
      f.box(s, u + flip * 0.03, y + 0.09, v, 0.012, 0.05, 0.012, wc(FLAMINGO));
      break;
    }
  }
}

export function buildWildlifeEnclosure(lot: Lot): void {
  const c = ctxOf(lot);
  const { f, hu, hv, s, e, g, active, wc } = c;
  const wetland = lot.r(31) < 0.5;
  const flip = lot.r(32) < 0.5 ? 1 : -1;
  const wallH = 0.07;
  const inU = hu - 0.06, inV = hv - 0.06;

  // Habitat floor: savanna dust or wetland meadow, with a pond cut into it
  pad(f, -hu, -hv, hu, hv, wc(wetland ? WETLAND_GRASS : SAVANNA), 0, 0.008);
  f.flat(s, -inU + 0.16, -inV + 0.2, 0.1, 0.34, 0.0105, wc(wetland ? shade(WETLAND_GRASS, 0.88) : SAVANNA_GRASS));
  const pondU = flip > 0 ? 0.22 : -0.78;
  f.flat(s, pondU, -0.34, pondU + 0.56, 0.18, 0.0125, wc(POND));

  // Rock-faced stone wall on three sides; a glass viewing wall across the front with a gate gap
  const wt = 0.05;
  f.rbox(s, -inU, -inV, inU, -inV + wt, 0.008, wallH, wc(STONE), { top: wc(STONE_DARK) });
  f.rbox(s, -inU, -inV + wt, -inU + wt, inV - 0.02, 0.008, wallH, wc(STONE), { top: wc(STONE_DARK) });
  f.rbox(s, inU - wt, -inV + wt, inU, inV - 0.02, 0.008, wallH, wc(STONE), { top: wc(STONE_DARK) });
  for (const sgn of [-1, 1]) {
    const u0 = sgn < 0 ? -inU + wt : 0.16;
    const u1 = sgn < 0 ? -0.16 : inU - wt;
    f.rbox(g, u0, inV - 0.04, u1, inV - 0.02, 0.008 + wallH * 0.4, 0.1, ENCLOSURE_GLASS);
  }

  // Timber gate arch with a lantern on each post
  const gateY = 0.008;
  f.box(s, 0, gateY + 0.13, inV - 0.03, 0.4, 0.03, 0.05, wc(TIMBER_DARK), { top: wc(TIMBER) });
  if (active) {
    for (const gu of [-0.16, 0.16]) f.box(e, gu, gateY + 0.095, inV + 0.012, 0.024, 0.024, 0.024, WARM_LIGHT, { e: 2.6 });
  }
  // Shade tree in the habitat
  f.box(s, -flip * 0.45, 0.128, -0.08, 0.22, 0.03, 0.2, wc(wetland ? P.hedge : rgb('#7d9a46')));

  detail(f, () => {
    f.box(s, -flip * 0.45, 0.008, -0.08, 0.03, 0.12, 0.03, wc(TIMBER_DARK)); // tree trunk
    for (const gu of [-0.19, 0.19]) f.box(s, gu, gateY, inV - 0.03, 0.034, 0.14, 0.05, wc(TIMBER_DARK), { top: wc(TIMBER_LIGHT) });
    // Boulders and a drift log
    f.box(s, flip * 0.6, 0.012, -0.5, 0.18, 0.07, 0.14, wc(STONE), { top: wc(STONE_DARK) });
    f.box(s, flip * 0.72, 0.012, -0.28, 0.1, 0.05, 0.1, wc(shade(STONE, 1.08)));
    f.box(s, -flip * 0.3, 0.012, 0.4, 0.2, 0.03, 0.04, wc(TIMBER));
    const plan: AnimalPlan['at'] = wetland
      ? [[flip * 0.45, -0.1, 'hippo'], [flip * 0.7, 0.05, 'flamingo'], [flip * 0.3, 0.1, 'flamingo']]
      : [[-flip * 0.2, -0.45, 'giraffe'], [flip * 0.3, 0.3, 'zebra'], [-flip * 0.2, 0.2, 'antelope']];
    for (const [au, av, kind] of plan) emitAnimal(c, kind, au, av, flip);
  });
  farOnly(f, () => {
    // zoomed out: plain dark blobs where the animals stand
    const spots: [number, number][] = wetland
      ? [[flip * 0.45, -0.1], [flip * 0.7, 0.05], [flip * 0.3, 0.1]]
      : [[-flip * 0.2, -0.45], [flip * 0.3, 0.3], [-flip * 0.2, 0.2]];
    for (const [au, av] of spots) f.box(s, au, 0.012, av, 0.08, 0.06, 0.05, wc(wetland ? HIPPO : ANTELOPE));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* coastal_aquarium                                                                            */
/* ------------------------------------------------------------------------------------------ */
export function buildCoastalAquarium(lot: Lot): void {
  const c = longAxisToWater(lot);
  const { f, hu, hv, s, m, e, active, wc } = c;
  const shoreFront = localSides(lot.waterWorld, f.rot)[0];

  // Paving, the hall podium and walls (back half) and the tide-pool deck (front half)
  pad(f, -hu, -hv, hu, hv, wc(PAVING), 0, 0.008);
  const hallV0 = -hv + 0.1, hallV1 = 0.14;
  f.rbox(s, -hu + 0.1, hallV0, hu - 0.1, hallV1, 0.008, 0.07, wc(AQUA_WALL), { top: wc(shade(AQUA_WALL, 0.9)) });

  // Curved glass wave roof: three barrel vaults of different rise, glowing blue inside at night
  const roofCol = active ? AQUA_GLOW : wc(AQUA_ROOF);
  const roofBat = active ? e : s;
  const rEm = active ? 2.2 : 0;
  const bu = hu - 0.1;
  const spans: [number, number, number][] = [
    [-bu, -bu / 3, 0.1 + lot.r(41) * 0.03],
    [-bu / 3, bu / 3, 0.2],
    [bu / 3, bu, 0.13 + lot.r(42) * 0.03],
  ];
  for (const [u0, u1, rise] of spans) {
    f.barrelV(roofBat, u0 + 0.01, u1 - 0.01, hallV0 + 0.02, hallV1 - 0.02, 0.078, rise, roofCol, 6, rEm, roofCol);
  }
  // Glazed entrance wall facing the deck
  f.box(c.g, 0, 0.078, hallV1 + 0.006, hu * 1.5, 0.08, 0.012, ENCLOSURE_GLASS);
  // Ocean tank: a tall glass drum at the back corner
  const tankU = hu - 0.34, tankV = hallV0 + 0.28;
  f.cyl(active ? e : s, tankU, 0.078, tankV, 0.24, 0.2, active ? AQUA_GLOW : wc(AQUA_TANK), 10, 0.24, active ? AQUA_GLOW : wc(shade(AQUA_TANK, 1.1)), rEm);
  // Fin sign by the entrance
  f.box(s, -hu + 0.2, 0.078, hallV1 + 0.05, 0.05, 0.2, 0.12, wc(rgb('#2f6f93')), { top: wc(rgb('#4f9ac0')) });
  if (active) f.box(e, -hu + 0.2, 0.2, hallV1 + 0.113, 0.034, 0.1, 0.008, AQUA_GLOW, { e: 2.6 });

  // Outdoor tide-pool deck with three rock-rimmed pools and a rail along the water edge
  const deckV0 = hallV1 + 0.1, deckV1 = hv - 0.04;
  f.rbox(s, -hu + 0.08, deckV0, hu - 0.08, deckV1, 0.008, 0.024, wc(TIMBER_DARK), { top: wc(TIMBER) });
  const pools: [number, number, number][] = [[-0.8, 0.5, 0.22], [0.0, 0.62, 0.2], [0.85, 0.5, 0.22]];
  for (const [pu, pv, pr] of pools) {
    f.box(s, pu, 0.032, Math.min(pv, deckV1 - 0.2), pr * 1.5, 0.026, pr * 1.2, wc(STONE), { top: wc(POND) });
  }
  f.box(m, 0, 0.056 + 0.04, deckV1 - 0.01, (hu - 0.08) * 2, 0.012, 0.012, wc(P.steel));
  if (shoreFront) {
    // shore on the front: a seawall coping under the deck edge
    f.box(s, 0, 0.008, hv - 0.02, hu * 1.9, 0.05, 0.04, wc(STONE_DARK), { top: wc(STONE) });
  }
  // Lamp posts along the deck: the glow is steady, a lit lot only
  if (active) {
    for (const lu of [-hu + 0.2, hu - 0.2]) f.box(e, lu, 0.17, deckV1 - 0.04, 0.03, 0.03, 0.03, WARM_LIGHT, { e: 2.6 });
  }

  // Entrance canopy over the glazed wall
  f.box(s, 0, 0.17, hallV1 + 0.05, hu * 1.5, 0.012, 0.1, wc(rgb('#2f6f93')), { top: wc(rgb('#6bb6d6')) });

  detail(f, () => {
    // Two ribs over each vault and glazing mullions across the entrance wall
    for (const [u0, u1, rise] of spans) {
      for (const frac of [0.3, 0.7]) {
        const um = u0 + (u1 - u0) * frac;
        f.barrelV(m, um - 0.008, um + 0.008, hallV0 + 0.01, hallV1 - 0.01, 0.078, rise + 0.012, wc(rgb('#e8eef0')), 6);
      }
    }
    for (let i = -4; i <= 4; i++) f.box(m, i * hu * 0.17, 0.078, hallV1 + 0.016, 0.01, 0.08, 0.01, wc(P.steel));
    for (const cu of [-hu * 0.72, hu * 0.72]) f.box(s, cu, 0.032, hallV1 + 0.1, 0.02, 0.138, 0.02, wc(P.steelDark));
    // Plank seams across the deck
    for (let i = -6; i <= 6; i += 2) f.box(s, i * 0.2, 0.032, (deckV0 + deckV1) / 2, 0.008, 0.002, deckV1 - deckV0 - 0.04, wc(TIMBER_DARK));
    // Lamp posts, deck rail posts and benches
    for (const lu of [-hu + 0.2, hu - 0.2]) f.box(s, lu, 0.032, deckV1 - 0.04, 0.012, 0.14, 0.012, wc(P.steelDark));
    for (let i = -7; i <= 7; i++) f.box(s, i * 0.2, 0.032, deckV1 - 0.01, 0.014, 0.065, 0.014, wc(P.steel));
    for (const bu0 of [-0.45, 0.45]) f.box(s, bu0, 0.032, deckV0 + 0.06, 0.18, 0.026, 0.05, wc(TIMBER_LIGHT));
    // Pool rocks, two seals sunning on them, and a breaching dolphin sculpture beside the entrance
    for (const [pu, pv, pr] of pools) f.box(s, pu + pr * 0.4, 0.058, Math.min(pv, deckV1 - 0.2) - 0.05, 0.05, 0.03, 0.04, wc(STONE_DARK));
    for (const [pu, pv, pr] of [pools[0], pools[2]]) {
      f.box(s, pu - pr * 0.3, 0.058, Math.min(pv, deckV1 - 0.2) + 0.02, 0.07, 0.026, 0.03, wc(rgb('#7b7f86')));
      f.box(s, pu - pr * 0.3 + 0.045, 0.07, Math.min(pv, deckV1 - 0.2) + 0.02, 0.026, 0.022, 0.024, wc(rgb('#8d9199')));
    }
    const du0 = hu - 0.3;
    f.box(s, du0, 0.078, hallV1 + 0.2, 0.12, 0.03, 0.05, wc(rgb('#4d86a6')));
    f.box(s, du0 + 0.03, 0.108, hallV1 + 0.2, 0.09, 0.03, 0.04, wc(rgb('#5a95b5')));
    f.box(s, du0 + 0.07, 0.138, hallV1 + 0.2, 0.05, 0.034, 0.03, wc(rgb('#6aa6c4')));
    // Tank rim and feed pipes, banner poles with pennants, planters
    f.cyl(s, tankU, 0.278, tankV, 0.26, 0.016, wc(rgb('#e8eef0')), 10);
    f.box(m, tankU - 0.3, 0.078, tankV, 0.03, 0.16, 0.03, wc(P.steel));
    for (const bu1 of [-0.35, 0.35]) {
      f.box(m, bu1, 0.078, hallV0 - 0.04 + 0.01, 0.012, 0.2, 0.012, wc(P.steelDark));
      f.box(s, bu1 + 0.03, 0.2, hallV0 - 0.03, 0.05, 0.05, 0.01, wc(rgb('#2f8fb8')));
    }
    for (const pu of [-hu + 0.4, 0.3, hu - 0.55]) f.box(s, pu, 0.008, hallV0 - 0.04, 0.2, 0.05, 0.05, wc(STONE), { top: wc(P.hedge) });
  });
}

export const NATURE_RESERVE_BUILDERS: Record<NatureReserveStructureType, (lot: Lot) => void> = {
  reserve_lodge: buildReserveLodge,
  nature_boardwalk: buildNatureBoardwalk,
  wildlife_enclosure: buildWildlifeEnclosure,
  coastal_aquarium: buildCoastalAquarium,
};

/* ------------------------------------------------------------------------------------------ */
/* botanical_dome snap-in look                                                                 */
/* ------------------------------------------------------------------------------------------ */
/** One snap point: a reserve-piece tile touching the dome edge, as a local direction plus the tile centre's position along that edge. */
interface SnapPoint {
  /** Local outward direction: du/dv is (0,1)=+v, (1,0)=+u, (0,-1)=-v, (-1,0)=-u. */
  du: number;
  dv: number;
  /** Local coordinate of the touching tile's centre along the edge (v for u-facing edges, u for v-facing edges). */
  along: number;
}

/** Every reserve-piece tile that touches the lot's footprint edge (one entry per touching tile). */
function snapPoints(lot: Lot): SnapPoint[] {
  const { f, tiles, tx, ty, w, h } = lot;
  const cx = tx + w / 2, cz = ty + h / 2;
  const out: SnapPoint[] = [];
  const consider = (x: number, y: number): void => {
    const t = tiles[y]?.[x];
    if (!t || !RESERVE_PIECES.has(t.structure)) return;
    // the neighbour tile centre in the lot's local frame (u along U, v along V)
    const dx = x + 0.5 - cx, dz = y + 0.5 - cz;
    const lu = dx * f.Ux + dz * f.Uz, lv = dx * f.Vx + dz * f.Vz;
    if (Math.abs(lu) > Math.abs(lv)) out.push({ du: Math.sign(lu), dv: 0, along: lv });
    else out.push({ du: 0, dv: Math.sign(lv), along: lu });
  };
  for (let i = 0; i < w; i++) {
    consider(tx + i, ty + h);
    consider(tx + i, ty - 1);
  }
  for (let j = 0; j < h; j++) {
    consider(tx + w, ty + j);
    consider(tx - 1, ty + j);
  }
  return out;
}

/**
 * The botanical dome beside a reserve piece: the usual dome plus a short timber boardwalk stub for every dome-edge
 * tile a reserve piece touches, centred on that tile so it meets the neighbouring trail arm head-on. Same footprint.
 * Returns null when no reserve piece touches the dome, so the registry keeps its normal dome design. (The lead hooks
 * this into the registry's `botanical_dome` case.)
 */
export function reserveDomeVariant(lot: Lot): ((lot: Lot) => void) | null {
  if (snapPoints(lot).length === 0) return null;
  return (l: Lot): void => {
    LANDMARK_BUILDERS.botanical_dome(l);
    const { f, hu, hv, s, wc } = ctxOf(l);
    const stubLen = 0.22, halfW = 0.1;
    const deckY = 0.012, deckH = 0.016;
    const deck = wc(mix(TIMBER, TIMBER_LIGHT, 0.4));
    const rail = wc(TIMBER_DARK);
    for (const { du, dv, along } of snapPoints(l)) {
      const edge = du !== 0 ? hu : hv;
      const out = edge - stubLen / 2;
      const cu = du !== 0 ? du * out : along;
      const cv = dv !== 0 ? dv * out : along;
      f.box(s, cu, deckY, cv, du !== 0 ? stubLen : halfW * 2, deckH, dv !== 0 ? stubLen : halfW * 2, wc(TIMBER_DARK), { top: deck });
      for (const side of [-1, 1]) {
        const ru = du !== 0 ? cu : cu + side * (halfW - 0.006);
        const rv = dv !== 0 ? cv : cv + side * (halfW - 0.006);
        f.box(s, ru, deckY + deckH + 0.03, rv, du !== 0 ? stubLen : 0.012, 0.012, dv !== 0 ? stubLen : 0.012, rail);
        const pu = du !== 0 ? cu + du * (stubLen / 2 - 0.01) : ru;
        const pv = dv !== 0 ? cv + dv * (stubLen / 2 - 0.01) : rv;
        f.box(s, pu, deckY + deckH, pv, 0.014, 0.04, 0.014, rail);
      }
    }
  };
}
