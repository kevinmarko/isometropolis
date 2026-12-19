/**
 * Summer beach life for the waterfront pieces (`waterfrontBuildings.ts`): umbrellas, striped towels, loungers and one
 * lifeguard stand, planted on the sand strip beside a boardwalk or yacht club.
 *
 *  - Summer only (`lot.season`): winter, spring and autumn beaches are empty.
 *  - The number of props scales with the sand around the lot (`sandTiles`) and is capped at 24 per lot.
 *  - Everything is `detail()`: merged vertex-colour geometry shown only near, never in the far LOD, never emissive.
 *  - Deterministic: a pure function of the season, the sand count, the zone and the lot's tile seed.
 */
import { rgb, type RGB } from '../geoKit.ts';
import { P, detail, hash01, type Frame, type Lot } from './kit.ts';

/** Hard cap on beach props per lot (a lifeguard stand counts as one). */
export const BEACH_PROP_CAP = 24;

export type BeachPropKind = 'umbrella' | 'towel' | 'lounger' | 'lifeguard';

export interface BeachProp {
  kind: BeachPropKind;
  u: number;
  v: number;
  col: RGB;
  alt: RGB;
  /** Quarter turn: 0 lies along v, 1 lies along u. */
  turn: 0 | 1;
}

/** Local rectangle (u0 < u1, v0 < v1) the props are scattered over. */
export interface BeachZone {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

const BRELLA_COLS: readonly RGB[] = [rgb('#ef4444'), rgb('#3b82f6'), rgb('#facc15'), rgb('#ec4899'), rgb('#14b8a6'), rgb('#f97316')];
const TOWEL_COLS: readonly RGB[] = [rgb('#f8fafc'), rgb('#fde047'), rgb('#67e8f9'), rgb('#fda4af'), rgb('#86efac')];
const TOWEL_STRIPE = rgb('#2f6fb3');
const LOUNGER_FRAME = rgb('#e8e2d4');
const GUARD_WOOD = rgb('#f2f0ea');
const GUARD_RED = rgb('#d6362d');
const POLE = rgb('#8b8f94');
const SLOT = 0.12;

/** Props a lot gets for `sandTiles` of beach around it: 0 with no sand, then 1.5 per sand tile up to the cap. */
export function beachPropCount(sandTiles: number): number {
  if (!(sandTiles > 0)) return 0;
  return Math.min(BEACH_PROP_CAP, Math.round(sandTiles * 1.5));
}

/** Sand tiles (any structure-free or built tile with sand terrain above sea level) within `radius` of the lot footprint. */
export function countSandTiles(lot: Pick<Lot, 'tiles' | 'tx' | 'ty' | 'w' | 'h'>, radius = 1): number {
  let n = 0;
  for (let y = lot.ty - radius; y < lot.ty + lot.h + radius; y++) {
    for (let x = lot.tx - radius; x < lot.tx + lot.w + radius; x++) {
      const t = lot.tiles[y]?.[x];
      if (t && t.terrain === 'sand' && t.elevation > 0) n++;
    }
  }
  return n;
}

/**
 * The props for one lot, in slot order. Pure: `[]` outside summer or with no sand. The first prop is the lifeguard
 * stand once there are at least six, then umbrellas, towels and loungers in a repeating run.
 */
export function planBeachLife(season: string, sandTiles: number, zone: BeachZone, seed: number): BeachProp[] {
  if (season !== 'Summer') return [];
  const cols = Math.max(1, Math.floor((zone.u1 - zone.u0) / SLOT));
  const rows = Math.max(1, Math.floor((zone.v1 - zone.v0) / SLOT));
  const slots = cols * rows;
  const n = Math.min(beachPropCount(sandTiles), slots);
  if (n <= 0) return [];
  const stride = [7, 11, 13, 17, 19, 23].find((p) => slots % p !== 0) ?? 1;
  const offset = Math.floor(hash01(seed, 3, 8801) * slots);
  const runs: BeachPropKind[] = ['umbrella', 'towel', 'lounger', 'umbrella', 'towel'];
  const out: BeachProp[] = [];
  for (let i = 0; i < n; i++) {
    const slot = (offset + i * stride) % slots;
    const c = slot % cols, r = Math.floor(slot / cols);
    const jx = (hash01(seed + i, slot, 8802) - 0.5) * SLOT * 0.4;
    const jz = (hash01(seed, slot + i, 8803) - 0.5) * SLOT * 0.4;
    const kind: BeachPropKind = i === 0 && n >= 6 ? 'lifeguard' : runs[(i - (n >= 6 ? 1 : 0) + 5) % runs.length];
    out.push({
      kind,
      u: zone.u0 + (c + 0.5) * ((zone.u1 - zone.u0) / cols) + jx,
      v: zone.v0 + (r + 0.5) * ((zone.v1 - zone.v0) / rows) + jz,
      col: BRELLA_COLS[Math.floor(hash01(seed + i * 3, 7, 8804) * BRELLA_COLS.length)],
      alt: TOWEL_COLS[Math.floor(hash01(seed, i * 5 + 1, 8805) * TOWEL_COLS.length)],
      turn: hash01(seed + i, i, 8806) < 0.5 ? 0 : 1,
    });
  }
  return out;
}

function defaultZone(f: Frame, lot: Lot): BeachZone {
  const hu = f.odd ? lot.h / 2 : lot.w / 2;
  const hv = f.odd ? lot.w / 2 : lot.h / 2;
  return { u0: -hu + 0.06, u1: hu - 0.06, v0: hv - 0.28, v1: hv - 0.05 };
}

/**
 * Draws the summer beach props for `lot` into `f` (the caller's frame; its base is the sand surface). `zone` is the
 * local rectangle to fill; by default the seaward strip of the footprint. Nothing is drawn for an abandoned lot.
 */
export function emitBeachLife(f: Frame, lot: Lot, sandTiles: number, zone: BeachZone = defaultZone(f, lot), y = 0.004): void {
  if (lot.abandoned || lot.damaged || lot.scorched) return;
  const props = planBeachLife(lot.season, sandTiles, zone, lot.tx * 131 + lot.ty * 17);
  if (props.length === 0) return;
  detail(f, () => {
    const s = f.b.s, m = f.b.m;
    for (const p of props) {
      if (p.kind === 'umbrella') {
        f.cyl(m, p.u, y, p.v, 0.004, 0.09, POLE, 4);
        f.cyl(s, p.u, y + 0.072, p.v, 0.05, 0.028, p.col, 8, 0.006);
        f.flat(s, p.u - 0.03, p.v + 0.045, p.u + 0.03, p.v + 0.085, y + 0.002, p.alt);
      } else if (p.kind === 'towel') {
        const [su, sv] = p.turn === 1 ? [0.1, 0.05] : [0.05, 0.1];
        f.box(s, p.u, y, p.v, su, 0.004, sv, p.alt);
        f.box(s, p.u, y + 0.004, p.v, p.turn === 1 ? 0.014 : 0.05, 0.001, p.turn === 1 ? 0.05 : 0.014, TOWEL_STRIPE);
      } else if (p.kind === 'lounger') {
        const [su, sv] = p.turn === 1 ? [0.1, 0.045] : [0.045, 0.1];
        f.box(s, p.u, y + 0.008, p.v, su, 0.008, sv, LOUNGER_FRAME, { top: p.alt });
        for (const e of [-1, 1]) f.box(s, p.u + (p.turn === 1 ? e * 0.04 : 0), y, p.v + (p.turn === 1 ? 0 : e * 0.04), 0.008, 0.008, 0.008, LOUNGER_FRAME);
        f.box(s, p.u + (p.turn === 1 ? -0.042 : 0), y + 0.016, p.v + (p.turn === 1 ? 0 : -0.042), p.turn === 1 ? 0.012 : 0.04, 0.026, p.turn === 1 ? 0.04 : 0.012, p.alt);
      } else {
        // lifeguard stand: four legs, platform, backrest, a pitched roof, a ladder and a red pennant
        for (const du of [-0.026, 0.026]) for (const dv of [-0.026, 0.026]) f.box(s, p.u + du, y, p.v + dv, 0.008, 0.07, 0.008, GUARD_WOOD);
        f.box(s, p.u, y + 0.07, p.v, 0.072, 0.008, 0.072, GUARD_WOOD, { top: rgb('#d9c9a3') });
        f.box(s, p.u, y + 0.078, p.v - 0.032, 0.07, 0.04, 0.006, GUARD_WOOD);
        f.box(s, p.u, y + 0.122, p.v, 0.088, 0.008, 0.088, GUARD_RED);
        for (const du of [-0.026, 0.026]) f.box(s, p.u + du, y + 0.078, p.v + 0.03, 0.006, 0.044, 0.006, GUARD_WOOD);
        f.box(s, p.u, y, p.v + 0.062, 0.05, 0.006, 0.006, GUARD_WOOD, { top: GUARD_WOOD });
        for (const k of [0, 1, 2]) f.box(s, p.u, y + 0.014 + k * 0.016, p.v + 0.06 - k * 0.012, 0.05, 0.005, 0.008, GUARD_WOOD);
        f.cyl(m, p.u + 0.04, y + 0.13, p.v - 0.03, 0.003, 0.05, P.steelDark, 4);
        f.box(s, p.u + 0.052, y + 0.158, p.v - 0.03, 0.026, 0.016, 0.004, GUARD_RED);
      }
    }
  });
}
