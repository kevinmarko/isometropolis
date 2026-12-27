/**
 * 3D builders for Modular Nature Reserves (`sim/natureReserve.ts`):
 *  - `reserve_lodge` (2×1): timber-and-stone visitor lodge: mossy gabled hall, wraparound veranda, stone chimney,
 *    lantern posts that glow at night
 *  - `nature_boardwalk` (1×1): raised plank trail that grows an arm toward every linked neighbour (trail, lodge,
 *    enclosure, aquarium, dome, tower) and rails the open sides; an arm that reaches a lodge or enclosure stops its
 *    rails one plank short of the wall, and the lodge keeps its pine and signpost out of the lane an arm arrives in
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

/**
 * Neighbours whose porch, deck or wall stands a hand's breadth inside their own tile edge (the lodge's veranda deck and
 * the enclosure's rock and glass wall are both 0.06 in, the gate board 0.07). A trail arm that reaches one of them ends its
 * rails short of it (`BW_WALL_STOP`) so the deck lands on the court or apron instead of two posts standing against the wall.
 */
const WALLED_NEIGHBOURS = new Set<StructureType>(['reserve_lodge', 'wildlife_enclosure']);

const TIMBER = rgb('#9a7650');
const TIMBER_DARK = rgb('#6a4d36');
const TIMBER_LIGHT = rgb('#bf9660');
const LOG_WALL = rgb('#b88a5a');
const STONE = rgb('#a8a396');
const STONE_DARK = rgb('#7f7b72');
/** Cedar-shake lodge roofs: warm rust and tan so the hall stands off the green meadow (moss only as a ridge accent). */
const SHAKE_ROOFS: readonly RGB[] = [rgb('#a2603e'), rgb('#94683e'), rgb('#a8714a')];
const MOSS = rgb('#6a9a52');
const COURT = rgb('#d2c299');
const SAVANNA = rgb('#d0b468');
const ENC_APRON = rgb('#d8cba6');
const ENC_WALL = rgb('#bdb195');
const ENC_WALL_TOP = rgb('#dcd1b6');
const THATCH = rgb('#d3ad62');
const SIGN_SAVANNA = rgb('#e08a2c');
const SIGN_WETLAND = rgb('#2fa3b0');
const SAVANNA_GRASS = rgb('#b9a35a');
const WETLAND_GRASS = rgb('#6f9d58');
const POND = rgb('#5aa9c4');
const WARM_LIGHT = rgb('#ffe6a0');
const WINDOW_DAY = rgb('#3d5566');
const ENCLOSURE_GLASS = rgb('#8fc4d6');
const AQUA_WALL = rgb('#d9e6e2');
const AQUA_ROOF = rgb('#8ccfe2');
const AQUA_GLOW = rgb('#2c88c4'); // deep blue: a pale cyan saturates to white once it emits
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

/** One perimeter tile of a lot: a local direction plus the tile centre's position along that edge. */
interface SnapPoint {
  /** Local outward direction: du/dv is (0,1)=+v, (1,0)=+u, (0,-1)=-v, (-1,0)=-u. */
  du: number;
  dv: number;
  /** Local coordinate of the touching tile's centre along the edge (v for u-facing edges, u for v-facing edges). */
  along: number;
}

/** Every tile touching the lot's footprint edge whose structure passes `match`, seen in frame `f` (one entry per tile). */
function edgeTiles(lot: Lot, f: Frame, match: (st: StructureType) => boolean): SnapPoint[] {
  const { tiles, tx, ty, w, h } = lot;
  const cx = tx + w / 2, cz = ty + h / 2;
  const out: SnapPoint[] = [];
  const consider = (x: number, y: number): void => {
    const t = tiles[y]?.[x];
    if (!t || !match(t.structure)) return;
    // the neighbour tile centre in the frame's local axes (u along U, v along V)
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

/* ------------------------------------------------------------------------------------------ */
/* reserve_lodge                                                                               */
/* ------------------------------------------------------------------------------------------ */
export function buildReserveLodge(lot: Lot): void {
  const c = longAxis(lot);
  const { f, hu, hv, s, active, wc } = c;
  const roof = wc(SHAKE_ROOFS[Math.floor(lot.r(11) * SHAKE_ROOFS.length) % SHAKE_ROOFS.length]);
  const wall = wc(mix(LOG_WALL, TIMBER_LIGHT, lot.r(12) * 0.5));
  const lantern = lot.r(13) < 0.5 ? 1 : -1; // which end the chimney stands at
  // A trail arm that reaches the hall arrives in a lane 0.3 wide (|offset| <= 0.15 about the touching tile's centre): the
  // pine in each end yard and the trailhead signpost by the porch step aside for it, so the walkway lands on open court
  const trails = edgeTiles(lot, f, (st) => st === 'nature_boardwalk');
  const trailAtEnd = (sgn: number): boolean => trails.some((t) => t.du === sgn);
  const trailAtFront = (sgn: number): boolean => trails.some((t) => t.dv === 1 && Math.sign(t.along) === sgn);

  // Packed gravel court (pale, so the hall and its roof read against the meadow), a stone path to the door, then the
  // timber veranda deck that wraps the hall and leaves a yard at each end for the pines
  pad(f, -hu, -hv, hu, hv, wc(COURT), 0, 0.008);
  const deckU = hu - 0.18, deckV = hv - 0.06;
  f.flat(s, -0.1, deckV, 0.1, hv - 0.01, 0.0112, wc(STONE));
  f.rbox(s, -deckU, -deckV, deckU, deckV, 0.008, 0.036, wc(TIMBER_DARK), { top: wc(TIMBER) });

  // Stone plinth, log-wall hall and the cedar-shake gabled roof with a mossy ridge cap
  const wu = 0.62, wv = 0.24;
  const wallTop = 0.22;
  f.rbox(s, -wu - 0.02, -wv - 0.02, wu + 0.02, wv + 0.02, 0.044, 0.026, wc(STONE), { top: wc(STONE_DARK) });
  f.rbox(s, -wu, -wv, wu, wv, 0.07, wallTop - 0.07, wall, { top: wall });
  f.gable(s, 0, wallTop, 0, wu * 2, wv * 2, 0.15, roof, true, 0.05);
  f.box(s, 0, wallTop + 0.132, 0, wu * 2 + 0.06, 0.03, 0.05, wc(MOSS));

  // Wraparound veranda roof: a low sloped ring from the eaves up onto the hall walls
  const eu = deckU - 0.01, ev = deckV - 0.01;
  const yE = 0.13, yA = 0.17;
  const ring = wc(shade(roof, 0.88));
  f.quad(s, [-eu, yE, ev], [eu, yE, ev], [wu, yA, wv], [-wu, yA, wv], ring); // front
  f.quad(s, [eu, yE, -ev], [-eu, yE, -ev], [-wu, yA, -wv], [wu, yA, -wv], shade(ring, 0.9)); // back
  f.quad(s, [eu, yE, ev], [eu, yE, -ev], [wu, yA, -wv], [wu, yA, wv], shade(ring, 0.94)); // right
  f.quad(s, [-eu, yE, -ev], [-eu, yE, ev], [-wu, yA, wv], [-wu, yA, -wv], shade(ring, 0.94)); // left
  // Entry porch: a steep gablet over the door on two timber posts, the lodge's signature front
  f.gable(s, 0, 0.17, wv + 0.1, 0.36, 0.3, 0.13, roof, false, 0.02);
  for (const pu of [-0.15, 0.15]) f.box(s, pu, 0.044, deckV + 0.02, 0.026, 0.126, 0.026, wc(TIMBER_DARK), { top: wc(TIMBER_LIGHT) });
  // Stone chimney through the roof, with a cap
  f.box(s, lantern * 0.4, wallTop + 0.02, -0.08, 0.09, 0.28, 0.09, wc(STONE_DARK), { top: wc(STONE) });
  f.box(s, lantern * 0.4, wallTop + 0.3, -0.08, 0.12, 0.02, 0.12, wc(STONE), { top: wc(STONE_DARK) });
  // Reserve pennant on a pole at the front corner, in the owner's colour: the hub is findable from a distance
  const pu = -lantern * 0.8, pv = hv - 0.1;
  f.box(s, pu, 0.008, pv, 0.014, 0.5, 0.014, wc(TIMBER_LIGHT));
  f.box(s, pu + 0.05, 0.4, pv, 0.1, 0.07, 0.01, wc(mix(lot.civCol, rgb('#ffffff'), 0.12)));
  // Two pines in the end yards (moved back along the yard, out of the lane, when a trail touches that end: -0.3 clears
  // the lane by 0.076 and the log stack, pennant, veranda posts and chimney all stay clear of it)
  f.tree(-0.9, trailAtEnd(-1) ? -0.3 : 0.0, 0.62, 1, true);
  f.tree(0.9, trailAtEnd(1) ? -0.3 : 0.0, 0.62, 2, true);

  // Door and clerestory windows on the front wall (above the veranda roof). Lit windows glow warm; an open door shows light.
  if (active) f.face(c.e, 0, wv, 0, 1, -0.07, 0.07, 0.07, 0.16, WARM_LIGHT, 0.4, 0.003);
  else f.face(s, 0, wv, 0, 1, -0.07, 0.07, 0.07, 0.16, wc(TIMBER_DARK), 0, 0.003);
  for (const wu0 of [-0.46, -0.2, 0.2, 0.46]) {
    if (active) f.face(c.e, wu0, wv, 0, 1, -0.045, 0.045, 0.176, 0.212, WARM_LIGHT, 0.22, 0.003);
    else f.face(s, wu0, wv, 0, 1, -0.045, 0.045, 0.176, 0.212, wc(WINDOW_DAY), 0, 0.003);
  }
  // Back wall windows, so the hall is lit from every side
  for (const wu0 of [-0.4, 0, 0.4]) {
    if (active) f.face(c.e, wu0, -wv, 0, -1, -0.045, 0.045, 0.176, 0.212, WARM_LIGHT, 0.22, 0.003);
    else f.face(s, wu0, -wv, 0, -1, -0.045, 0.045, 0.176, 0.212, wc(WINDOW_DAY), 0, 0.003);
  }
  // Hanging lanterns on the veranda corner posts
  if (active) {
    for (const lu of [-deckU + 0.05, deckU - 0.05]) f.box(c.e, lu, 0.116, deckV - 0.05, 0.03, 0.03, 0.03, WARM_LIGHT, { e: 2.6 });
  }

  detail(f, () => {
    // Veranda posts, front and back (they reach the sloping roof ring)
    for (const pu1 of [-deckU + 0.05, deckU - 0.05]) {
      for (const pv1 of [-deckV + 0.05, deckV - 0.05]) f.box(s, pu1, 0.044, pv1, 0.02, 0.092, 0.02, wc(TIMBER_DARK));
    }
    // Stone steps to the door, planters either side with a splash of flowers
    f.box(s, 0, 0.044, deckV - 0.02, 0.22, 0.012, 0.06, wc(STONE));
    for (const pu1 of [-0.3, 0.3]) {
      f.box(s, pu1, 0.044, deckV - 0.1, 0.1, 0.03, 0.05, wc(TIMBER), { top: wc(P.hedge) });
      f.box(s, pu1, 0.074, deckV - 0.1, 0.04, 0.012, 0.03, wc(pu1 < 0 ? rgb('#f2d36b') : rgb('#e88aa0')));
    }
    // Log stack at the back corner and a trail signpost at the front
    f.box(s, -lantern * 0.62, 0.044, -deckV + 0.07, 0.15, 0.04, 0.07, wc(TIMBER_LIGHT), { top: wc(TIMBER_DARK) });
    // (the signpost's usual spot is the middle of a front tile, right where a trail arm lands: it moves to the other
    // front corner, 0.8 along, which is clear of both front lanes (0.35 to 0.65) and of the pennant pole opposite)
    const signU = trailAtFront(-lantern) ? lantern * 0.8 : -lantern * 0.55;
    f.box(s, signU, 0.008, hv - 0.03, 0.014, 0.1, 0.014, wc(TIMBER_DARK));
    f.box(s, signU, 0.074, hv - 0.03, 0.08, 0.026, 0.01, wc(TIMBER_LIGHT));
    // Framed windows in both end walls and gables, a rail along the back veranda and two benches beside the door
    const frame = wc(TIMBER_LIGHT), pane = wc(WINDOW_DAY);
    for (const end of [-1, 1]) {
      for (const [cv, y0, y1, half] of [[-0.11, 0.176, 0.212, 0.04], [0.11, 0.176, 0.212, 0.04], [0, 0.248, 0.29, 0.032]] as const) {
        f.face(s, end * wu, cv, end, 0, -half - 0.007, half + 0.007, y0 - 0.005, y1 + 0.005, frame, 0, 0.003);
        f.face(s, end * wu, cv, end, 0, -half, half, y0, y1, pane, 0, 0.0065);
      }
    }
    const railV = -deckV + 0.05;
    f.box(s, 0, 0.09, railV, (deckU - 0.05) * 2, 0.008, 0.008, wc(TIMBER_LIGHT));
    for (let i = -3; i <= 3; i++) f.box(s, i * (deckU - 0.05) * 0.25, 0.044, railV, 0.009, 0.046, 0.009, wc(TIMBER_DARK));
    for (const bu of [-0.45, 0.45]) {
      f.box(s, bu, 0.044, wv + 0.07, 0.13, 0.022, 0.04, wc(TIMBER_DARK), { top: wc(TIMBER_LIGHT) });
      f.box(s, bu, 0.066, wv + 0.052, 0.13, 0.028, 0.01, wc(TIMBER));
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* nature_boardwalk                                                                            */
/* ------------------------------------------------------------------------------------------ */
/** Shared trail deck geometry: the boardwalk tile and the dome's snap stub use the same width and height so they meet flush. */
const BW_HALF = 0.15; // hub and arm half-width
const BW_DECK_Y = 0.02;
const BW_DECK_H = 0.04;
const BW_TOP = BW_DECK_Y + BW_DECK_H;
/** One plank (0.06): how far an arm's rails and end posts stop short of a lodge or enclosure, while the deck runs on to the tile edge. */
const BW_WALL_STOP = 0.06;

export function buildNatureBoardwalk(lot: Lot): void {
  const c = ctxOf(lot);
  const { f, s, e, active, wc } = c;
  const links = neighborLocalSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, f.rot, (t) => TRAIL_LINKS.has(t.structure));
  // A lone piece is a straight stretch of trail; otherwise an arm reaches each linked neighbour
  const arm = links.some(Boolean) ? links : [false, true, false, true];
  // Arms that lead to a lodge or enclosure end their rails and posts one plank early (the deck itself still reaches the tile
  // edge, so the walkway meets the neighbour's court or apron with no gap and no post standing against its wall)
  const walled = neighborLocalSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, f.rot, (t) => WALLED_NEIGHBOURS.has(t.structure));
  const deckY = BW_DECK_Y, deckH = BW_DECK_H, topY = BW_TOP;
  const half = BW_HALF;
  const plank = wc(mix(TIMBER_LIGHT, TIMBER, 0.1 + lot.r(21) * 0.4));
  const hubTop = wc(shade(plank, 0.94));
  const gapCol = wc(shade(plank, 0.7));
  const railCol = wc(TIMBER);
  const postCol = wc(TIMBER_DARK);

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
      f.box(s, du * (half - 0.01), topY + 0.04, dv * (half - 0.01), ru, 0.014, rv, railCol);
    }
  }

  // Lantern on one hub corner: a taller post with a warm lamp that glows only on a lit lot (one lamp per tile reads as
  // a string of lights along a long trail)
  const corner = Math.floor(lot.r(22) * 4) % 4;
  const cornerPos: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const [lcu, lcv] = cornerPos[corner];
  const post = half - 0.01;
  f.box(s, lcu * post, topY, lcv * post, 0.02, 0.12, 0.02, postCol);
  if (active) f.box(e, lcu * post, topY + 0.12, lcv * post, 0.046, 0.046, 0.046, WARM_LIGHT, { e: 2.6 });
  else f.box(s, lcu * post, topY + 0.12, lcv * post, 0.046, 0.046, 0.046, wc(TIMBER_LIGHT), { top: postCol });

  detail(f, () => {
    cornerPos.forEach(([pu, pv], i) => {
      if (i === corner) return;
      f.box(s, pu * post, topY, pv * post, 0.018, 0.06, 0.018, postCol);
    });
    // Arm rails: one beam along each outer edge of every arm, plus a post at the arm's far end
    for (let k = 0; k < 4; k++) {
      if (!arm[k]) continue;
      const [du, dv] = dirs[k];
      const stop = walled[k] ? BW_WALL_STOP : 0;
      const railLen = len - stop;
      const railMid = half + railLen / 2;
      for (const side of [-1, 1]) {
        const ru = du !== 0 ? du * railMid : side * (half - 0.01);
        const rv = dv !== 0 ? dv * railMid : side * (half - 0.01);
        f.box(s, ru, topY + 0.04, rv, du !== 0 ? railLen : 0.012, 0.014, dv !== 0 ? railLen : 0.012, railCol);
        const pu = du !== 0 ? du * (0.5 - stop - 0.012) : ru;
        const pv = dv !== 0 ? dv * (0.5 - stop - 0.012) : rv;
        f.box(s, pu, topY, pv, 0.016, 0.056, 0.016, postCol);
      }
      // dark plank gaps across the arm, so the deck reads as boards rather than one brown bar
      for (const g of [0.5 - 0.1, 0.5 - 0.2]) {
        const gu = du * g, gv = dv * g;
        f.flat(s, du !== 0 ? gu - 0.006 : -half + 0.012, dv !== 0 ? gv - 0.006 : -half + 0.012, du !== 0 ? gu + 0.006 : half - 0.012, dv !== 0 ? gv + 0.006 : half - 0.012, topY + 0.0025, gapCol);
      }
    }
    // Trailside furniture, varied tile to tile so a long trail has rhythm: an interpretive sign, or a bench on the ground
    // beside the first open hub side
    const pick = lot.r(23);
    const open = arm.findIndex((a) => !a);
    if (open >= 0 && pick < 0.5) {
      const [du, dv] = dirs[open];
      const off = half + 0.05;
      if (pick < 0.25) {
        f.box(s, du * off, 0.008, dv * off, 0.014, 0.1, 0.014, postCol);
        f.box(s, du * off, 0.07, dv * off, dv !== 0 ? 0.11 : 0.016, 0.05, du !== 0 ? 0.11 : 0.016, wc(rgb('#d8e4c8')), { top: wc(rgb('#3f7f4a')) });
      } else {
        f.box(s, du * off, 0.008, dv * off, dv !== 0 ? 0.14 : 0.04, 0.03, du !== 0 ? 0.14 : 0.04, wc(TIMBER_LIGHT), { top: wc(TIMBER) });
        f.box(s, du * (off + du * 0.014), 0.038, dv * (off + dv * 0.014), dv !== 0 ? 0.14 : 0.01, 0.034, du !== 0 ? 0.14 : 0.01, postCol);
      }
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* wildlife_enclosure                                                                          */
/* ------------------------------------------------------------------------------------------ */
interface AnimalPlan {
  /** Animals as [u, v, kind]. */
  at: [number, number, 'giraffe' | 'zebra' | 'antelope' | 'hippo' | 'flamingo'][];
}

/** Animals are drawn 1.4x life size (relative to the walls) so they read at the zoom a player actually sees. */
const ANIMAL_K = 1.4;

function emitAnimal(c: Ctx, kind: AnimalPlan['at'][number][2], u: number, v: number, flip: number): void {
  const { f, s, wc } = c;
  const y = 0.014, k = ANIMAL_K;
  const part = (du: number, dy: number, su: number, sy: number, sv: number, col: RGB, top?: RGB): void =>
    f.box(s, u + du * k, y + dy * k, v, su * k, sy * k, sv * k, wc(col), top ? { top: wc(top) } : {});
  switch (kind) {
    case 'giraffe': {
      part(0, 0, 0.1, 0.07, 0.03, shade(GIRAFFE, 0.8)); // legs
      part(0, 0.07, 0.12, 0.05, 0.05, GIRAFFE, GIRAFFE_SPOT);
      part(flip * 0.05, 0.12, 0.026, 0.1, 0.026, GIRAFFE); // neck
      part(flip * 0.062, 0.22, 0.05, 0.026, 0.028, GIRAFFE_SPOT); // head
      break;
    }
    case 'zebra': {
      part(0, 0, 0.09, 0.05, 0.026, ZEBRA_DARK);
      part(0, 0.05, 0.12, 0.05, 0.05, ZEBRA, ZEBRA_DARK);
      part(flip * 0.075, 0.075, 0.04, 0.045, 0.03, ZEBRA_DARK);
      break;
    }
    case 'antelope': {
      part(0, 0, 0.08, 0.05, 0.022, shade(ANTELOPE, 0.75));
      part(0, 0.05, 0.1, 0.04, 0.04, ANTELOPE);
      part(flip * 0.06, 0.07, 0.03, 0.05, 0.026, shade(ANTELOPE, 0.85));
      break;
    }
    case 'hippo': {
      part(0, 0, 0.16, 0.05, 0.08, HIPPO);
      part(flip * 0.1, 0.01, 0.07, 0.045, 0.06, shade(HIPPO, 1.1));
      break;
    }
    case 'flamingo': {
      part(0, 0, 0.008, 0.07, 0.008, FLAMINGO_LEG);
      part(0, 0.07, 0.05, 0.034, 0.03, FLAMINGO);
      part(flip * 0.03, 0.09, 0.012, 0.05, 0.012, FLAMINGO);
      break;
    }
  }
}

export function buildWildlifeEnclosure(lot: Lot): void {
  const c = ctxOf(lot);
  const { f, hu, hv, s, e, g, active, wc } = c;
  const wetland = lot.r(31) < 0.5;
  const flip = lot.r(32) < 0.5 ? 1 : -1;
  const wallH = 0.1;
  const inU = hu - 0.06, inV = hv - 0.06;
  const wt = 0.05;

  // A pale dirt apron round the habitat lifts the enclosure off the meadow; inside it the habitat floor (savanna dust or
  // wetland meadow) with a sandy-rimmed pond cut into it
  pad(f, -hu, -hv, hu, hv, wc(ENC_APRON), 0, 0.008);
  const floor = wc(wetland ? WETLAND_GRASS : SAVANNA);
  f.rbox(s, -inU + wt, -inV + wt, inU - wt, inV - 0.04, 0.008, 0.006, wc(shade(wetland ? WETLAND_GRASS : SAVANNA, 0.9)), { top: floor });
  f.flat(s, -inU + 0.16, -inV + 0.2, 0.1, 0.34, 0.0165, wc(wetland ? shade(WETLAND_GRASS, 0.86) : SAVANNA_GRASS));
  const pondU = flip > 0 ? 0.2 : -0.8;
  f.flat(s, pondU - 0.06, -0.5, pondU + 0.66, 0.16, 0.019, wc(wetland ? rgb('#8a7a52') : rgb('#e6d6a0')));
  f.flat(s, pondU, -0.44, pondU + 0.6, 0.1, 0.0215, wc(POND));

  // Pale rock-faced wall on three sides; a glass viewing wall across the front with a gate gap
  f.rbox(s, -inU, -inV, inU, -inV + wt, 0.008, wallH, wc(ENC_WALL), { top: wc(ENC_WALL_TOP) });
  f.rbox(s, -inU, -inV + wt, -inU + wt, inV - 0.02, 0.008, wallH, wc(ENC_WALL), { top: wc(ENC_WALL_TOP) });
  f.rbox(s, inU - wt, -inV + wt, inU, inV - 0.02, 0.008, wallH, wc(ENC_WALL), { top: wc(ENC_WALL_TOP) });
  for (const sgn of [-1, 1]) {
    const u0 = sgn < 0 ? -inU + wt : 0.16;
    const u1 = sgn < 0 ? -0.16 : inU - wt;
    f.rbox(g, u0, inV - 0.04, u1, inV - 0.02, 0.008, 0.14, ENCLOSURE_GLASS);
  }

  // Safari gate: two tall timber posts, a lintel and a coloured name board above it (the enclosure's signature front)
  const gateV = inV - 0.03;
  for (const gu of [-0.19, 0.19]) f.box(s, gu, 0.008, gateV, 0.04, 0.2, 0.05, wc(TIMBER_DARK), { top: wc(TIMBER_LIGHT) });
  f.box(s, 0, 0.2, gateV, 0.44, 0.03, 0.06, wc(TIMBER_DARK), { top: wc(TIMBER) });
  const signCol = wetland ? SIGN_WETLAND : SIGN_SAVANNA;
  if (active) f.box(e, 0, 0.234, gateV, 0.32, 0.07, 0.02, signCol, { e: 2.6 });
  else f.box(s, 0, 0.234, gateV, 0.32, 0.07, 0.02, wc(signCol));
  if (active) {
    for (const gu of [-0.255, 0.255]) f.box(e, gu, 0.15, gateV, 0.026, 0.026, 0.026, WARM_LIGHT, { e: 2.6 });
  }

  // The habitat's big tree: a flat-topped acacia on the savanna, a drooping willow in the wetland
  const tu = -flip * 0.5, tv = -0.05;
  if (wetland) {
    f.box(s, tu, 0.008, tv, 0.04, 0.12, 0.04, wc(TIMBER_DARK));
    f.cyl(s, tu, 0.1, tv, 0.2, 0.16, wc(rgb('#4f8a4a')), 6, 0.1, wc(rgb('#6aa65a')));
  } else {
    f.box(s, tu, 0.008, tv, 0.04, 0.2, 0.04, wc(TIMBER_DARK));
    f.box(s, tu, 0.2, tv, 0.46, 0.04, 0.36, wc(rgb('#5f7f32')), { top: wc(rgb('#86a644')) });
  }

  detail(f, () => {
    // Lookout hut on stilts in the back corner: thatched roof over a timber deck
    const hx = flip * 0.7, hz = -0.72;
    for (const [lu, lv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.box(s, hx + lu * 0.12, 0.008, hz + lv * 0.12, 0.025, 0.17, 0.025, wc(TIMBER_DARK));
    f.box(s, hx, 0.178, hz, 0.3, 0.02, 0.3, wc(TIMBER_DARK), { top: wc(TIMBER) });
    f.hip(s, hx, 0.272, hz, 0.4, 0.4, 0.1, wc(THATCH));
    // Boulders, a drift log, and tufts of tall grass (or reeds by the pond)
    f.box(s, -flip * 0.7, 0.014, -0.5, 0.18, 0.07, 0.14, wc(STONE), { top: wc(STONE_DARK) });
    const tufts: [number, number][] = wetland ? [[flip * 0.2, 0.2], [flip * 0.3, 0.22], [flip * 0.8, 0.2]] : [[-flip * 0.8, 0.3], [flip * 0.7, -0.3]];
    for (const [tu1, tv1] of tufts) f.box(s, tu1, 0.014, tv1, 0.014, wetland ? 0.14 : 0.07, 0.014, wc(wetland ? rgb('#4d8a3c') : SAVANNA_GRASS));
    const plan: AnimalPlan['at'] = wetland
      ? [[flip * 0.45, -0.2, 'hippo'], [flip * 0.7, -0.05, 'flamingo'], [flip * 0.3, -0.35, 'flamingo']]
      : [[-flip * 0.1, -0.4, 'giraffe'], [flip * 0.3, 0.3, 'zebra'], [-flip * 0.2, 0.2, 'antelope']];
    for (const [au, av, kind] of plan) emitAnimal(c, kind, au, av, flip);
  });
  farOnly(f, () => {
    // zoomed out: plain blobs where the animals stand, in their own colours (the giraffe is tall)
    const spots: [number, number, RGB, number][] = wetland
      ? [[flip * 0.45, -0.2, HIPPO, 0.07], [flip * 0.7, -0.05, FLAMINGO, 0.1], [flip * 0.3, -0.35, FLAMINGO, 0.1]]
      : [[-flip * 0.1, -0.4, GIRAFFE, 0.2], [flip * 0.3, 0.3, ZEBRA, 0.08], [-flip * 0.2, 0.2, ANTELOPE, 0.08]];
    for (const [au, av, col, hh] of spots) f.box(s, au, 0.014, av, 0.1, hh, 0.07, wc(col));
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
  const rEm = active ? 0.3 : 0; // low window band (0.12-0.88): a large glass roof glows faintly and steadily, it must never flicker or bloom out like neon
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
  // Wave-fin tower by the entrance: three stepped, leaning slabs, the aquarium's signature skyline mark
  const fu = -hu + 0.2, fv = hallV1 + 0.05;
  const finSteps: [number, number, number, number, RGB][] = [
    [0.0, 0.078, 0.17, 0.15, rgb('#2f6f93')],
    [0.03, 0.228, 0.13, 0.14, rgb('#3f86ad')],
    [0.07, 0.368, 0.08, 0.12, rgb('#e8f4f6')],
  ];
  for (const [ou, fy, fw, fh, fc] of finSteps) f.box(s, fu + ou, fy, fv, fw, fh, 0.06, wc(fc), { top: wc(rgb('#bfe6f2')) });
  if (active) f.box(e, fu, 0.13, fv + 0.034, 0.05, 0.2, 0.008, AQUA_GLOW, { e: 2.6 });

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
/** Every reserve-piece tile that touches the lot's footprint edge (one entry per touching tile). */
function snapPoints(lot: Lot): SnapPoint[] {
  return edgeTiles(lot, lot.f, (st) => RESERVE_PIECES.has(st));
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
    const stubLen = 0.22, halfW = BW_HALF;
    const deckY = BW_DECK_Y, deckH = BW_DECK_H;
    const deck = wc(mix(TIMBER_LIGHT, TIMBER, 0.3));
    const rail = wc(TIMBER);
    const post = wc(TIMBER_DARK);
    for (const { du, dv, along } of snapPoints(l)) {
      const edge = du !== 0 ? hu : hv;
      const out = edge - stubLen / 2;
      const cu = du !== 0 ? du * out : along;
      const cv = dv !== 0 ? dv * out : along;
      f.box(s, cu, deckY, cv, du !== 0 ? stubLen : halfW * 2, deckH, dv !== 0 ? stubLen : halfW * 2, wc(TIMBER_DARK), { top: deck });
      for (const side of [-1, 1]) {
        const ru = du !== 0 ? cu : cu + side * (halfW - 0.01);
        const rv = dv !== 0 ? cv : cv + side * (halfW - 0.01);
        f.box(s, ru, deckY + deckH + 0.04, rv, du !== 0 ? stubLen : 0.012, 0.014, dv !== 0 ? stubLen : 0.012, rail);
        const pu = du !== 0 ? cu + du * (stubLen / 2 - 0.01) : ru;
        const pv = dv !== 0 ? cv + dv * (stubLen / 2 - 0.01) : rv;
        f.box(s, pu, deckY + deckH, pv, 0.016, 0.056, 0.016, post);
      }
    }
  };
}
