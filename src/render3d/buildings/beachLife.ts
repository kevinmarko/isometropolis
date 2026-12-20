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

export type BeachPropKind = 'umbrella' | 'towel' | 'lounger' | 'lifeguard' | 'volleyball' | 'sandcastle';

export interface BeachProp {
  kind: BeachPropKind;
  u: number;
  v: number;
  /** Main colour of the group this prop belongs to (umbrella canopy, towel stripe, lounger cushion). */
  col: RGB;
  /** Second colour of the group: a cream or the group's partner hue. */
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

/**
 * One seaside palette for the whole beach: four hues, no more, so umbrellas, towels and booth awnings read as a single
 * family instead of confetti. A lot uses two of them (picked from its tile) plus cream.
 */
export const SEASIDE_PALETTE: readonly RGB[] = [rgb('#ee6352'), rgb('#1fb0b4'), rgb('#f6c445'), rgb('#2f63a8')];
const CREAM = rgb('#f7f0df');
const LOUNGER_FRAME = rgb('#e8e2d4');
const GUARD_WOOD = rgb('#f2f0ea');
const GUARD_RED = rgb('#d6362d');
const GUARD_DECK = rgb('#d9c9a3');
const POLE = rgb('#8b8f94');
const NET_POST = rgb('#c9a46c');
const NET_TAPE = rgb('#f4f4ee');
const CASTLE = rgb('#d3b678');
const CASTLE_DARK = rgb('#c2a465');
const SLOT = 0.12;
/** Props in one colour group: umbrella, its towel, a lounger and a second towel. */
const GROUP = ['umbrella', 'towel', 'lounger', 'towel'] as const;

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
 * The props for one lot. Pure: `[]` outside summer or with no sand. Props fill the zone's slots in order, so
 * neighbours belong together: the lifeguard stand first (from 6 props), a sandcastle (from 9), a volleyball net (from
 * 12, it takes two slots), then colour groups of umbrella, towel, lounger, towel. Each group shares one hue of the lot's
 * two-hue seaside palette, so a beach shows a few coherent camps, not scattered confetti.
 */
export function planBeachLife(season: string, sandTiles: number, zone: BeachZone, seed: number): BeachProp[] {
  if (season !== 'Summer') return [];
  const cols = Math.max(1, Math.floor((zone.u1 - zone.u0) / SLOT));
  const rows = Math.max(1, Math.floor((zone.v1 - zone.v0) / SLOT));
  const slots = cols * rows;
  let n = Math.min(beachPropCount(sandTiles), slots);
  if (n >= 12 && n >= slots) n = slots - 1; // the net takes a second slot
  if (n <= 0) return [];
  const offset = Math.floor(hash01(seed, 3, 8801) * slots);
  const hueA = Math.floor(hash01(seed, 5, 8804) * SEASIDE_PALETTE.length);
  const hueB = (hueA + 1 + Math.floor(hash01(seed, 7, 8805) * (SEASIDE_PALETTE.length - 1))) % SEASIDE_PALETTE.length;
  const hues = [SEASIDE_PALETTE[hueA], SEASIDE_PALETTE[hueB]];
  const features: BeachPropKind[] = [];
  if (n >= 6) features.push('lifeguard');
  if (n >= 9) features.push('sandcastle');
  if (n >= 12) features.push('volleyball');
  const out: BeachProp[] = [];
  const cell = (k: number): [number, number] => {
    const slot = (offset + k) % slots;
    const c = slot % cols, r = Math.floor(slot / cols);
    return [zone.u0 + (c + 0.5) * ((zone.u1 - zone.u0) / cols), zone.v0 + (r + 0.5) * ((zone.v1 - zone.v0) / rows)];
  };
  let k = 0;
  for (let i = 0; i < n; i++) {
    const kind: BeachPropKind = i < features.length ? features[i] : GROUP[(i - features.length) % GROUP.length];
    const g = Math.floor(Math.max(0, i - features.length) / GROUP.length);
    const col = hues[g % 2];
    let [u, v] = cell(k);
    if (kind === 'volleyball') {
      // the net lies along u across two slots
      u = Math.min(u + 0.5 * ((zone.u1 - zone.u0) / cols), zone.u1 - 0.11);
      k += 2;
    } else k += 1;
    const jx = (hash01(seed + i, k, 8802) - 0.5) * SLOT * 0.3;
    const jz = (hash01(seed, k + i, 8803) - 0.5) * SLOT * 0.3;
    out.push({
      kind,
      u: u + (kind === 'volleyball' ? 0 : jx),
      v: v + (kind === 'volleyball' ? 0 : jz),
      col,
      // towels alternate cream-with-hue-stripe and hue-with-cream-stripe; everything else pairs the hue with cream
      alt: kind === 'towel' && g % 2 === 1 ? col : CREAM,
      turn: kind === 'towel' || kind === 'lounger' ? (hash01(seed + i, i, 8806) < 0.5 ? 0 : 1) : 0,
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
        // pole, a wide canopy in the group's hue with a cream cap, and the group's mat laid out on the sunny side
        f.cyl(m, p.u, y, p.v, 0.004, 0.095, POLE, 4);
        f.cyl(s, p.u, y + 0.078, p.v, 0.056, 0.028, p.col, 8, 0.006);
        f.cyl(s, p.u, y + 0.1, p.v, 0.012, 0.012, CREAM, 6, 0.008);
        f.flat(s, p.u - 0.034, p.v + 0.04, p.u + 0.034, p.v + 0.09, y + 0.002, CREAM);
        f.flat(s, p.u - 0.034, p.v + 0.058, p.u + 0.034, p.v + 0.072, y + 0.0035, p.col);
      } else if (p.kind === 'towel') {
        const [su, sv] = p.turn === 1 ? [0.1, 0.05] : [0.05, 0.1];
        f.box(s, p.u, y, p.v, su, 0.004, sv, p.alt);
        f.box(s, p.u, y + 0.004, p.v, p.turn === 1 ? 0.016 : 0.05, 0.001, p.turn === 1 ? 0.05 : 0.016, p.alt === CREAM ? p.col : CREAM);
      } else if (p.kind === 'lounger') {
        const [su, sv] = p.turn === 1 ? [0.1, 0.045] : [0.045, 0.1];
        f.box(s, p.u, y + 0.008, p.v, su, 0.008, sv, LOUNGER_FRAME, { top: p.col });
        for (const e of [-1, 1]) f.box(s, p.u + (p.turn === 1 ? e * 0.04 : 0), y, p.v + (p.turn === 1 ? 0 : e * 0.04), 0.008, 0.008, 0.008, LOUNGER_FRAME);
        f.box(s, p.u + (p.turn === 1 ? -0.042 : 0), y + 0.016, p.v + (p.turn === 1 ? 0 : -0.042), p.turn === 1 ? 0.012 : 0.04, 0.026, p.turn === 1 ? 0.04 : 0.012, p.col);
      } else if (p.kind === 'volleyball') {
        // two posts, a white tape on top and a netting band, with a ball on the sand beside it
        for (const e of [-1, 1]) f.box(s, p.u + e * 0.1, y, p.v, 0.009, 0.115, 0.009, NET_POST);
        f.box(s, p.u, y + 0.098, p.v, 0.2, 0.012, 0.004, NET_TAPE);
        f.box(s, p.u, y + 0.062, p.v, 0.19, 0.032, 0.0025, rgb('#b9c3c9'));
        f.cyl(s, p.u + 0.045, y, p.v + 0.045, 0.011, 0.02, CREAM, 6, 0.008);
      } else if (p.kind === 'sandcastle') {
        // a keep with two turrets, a flag and a ring of ditch
        f.cyl(s, p.u, y, p.v, 0.036, 0.022, CASTLE, 8, 0.03);
        f.cyl(s, p.u, y + 0.022, p.v, 0.018, 0.03, CASTLE_DARK, 6, 0.014);
        for (const e of [-1, 1]) f.cyl(s, p.u + e * 0.04, y, p.v + 0.014, 0.011, 0.034, CASTLE, 6, 0.008);
        f.cyl(m, p.u, y + 0.052, p.v, 0.002, 0.034, POLE, 4);
        f.box(s, p.u + 0.008, y + 0.074, p.v, 0.014, 0.01, 0.002, SEASIDE_PALETTE[0]);
      } else {
        // lifeguard stand, a size up from the rest so it reads at play zoom: legs, platform, backrest, red roof, ladder, pennant
        const k = 1.25;
        for (const du of [-0.026, 0.026]) for (const dv of [-0.026, 0.026]) f.box(s, p.u + du * k, y, p.v + dv * k, 0.008 * k, 0.07 * k, 0.008 * k, GUARD_WOOD);
        f.box(s, p.u, y + 0.07 * k, p.v, 0.072 * k, 0.008 * k, 0.072 * k, GUARD_WOOD, { top: GUARD_DECK });
        f.box(s, p.u, y + 0.058 * k, p.v + 0.0375 * k, 0.07 * k, 0.012 * k, 0.003, GUARD_RED);
        f.box(s, p.u, y + 0.078 * k, p.v - 0.032 * k, 0.07 * k, 0.04 * k, 0.006 * k, GUARD_WOOD);
        f.box(s, p.u, y + 0.122 * k, p.v, 0.092 * k, 0.008 * k, 0.092 * k, GUARD_RED);
        for (const du of [-0.026, 0.026]) f.box(s, p.u + du * k, y + 0.078 * k, p.v + 0.03 * k, 0.006 * k, 0.044 * k, 0.006 * k, GUARD_WOOD);
        f.box(s, p.u, y, p.v + 0.062 * k, 0.05 * k, 0.006, 0.006 * k, GUARD_WOOD, { top: GUARD_WOOD });
        for (const j of [0, 1, 2]) f.box(s, p.u, y + (0.014 + j * 0.016) * k, p.v + (0.06 - j * 0.012) * k, 0.05 * k, 0.005, 0.008, GUARD_WOOD);
        f.cyl(m, p.u + 0.04 * k, y + 0.13 * k, p.v - 0.03 * k, 0.003, 0.055, P.steelDark, 4);
        f.box(s, p.u + 0.054 * k, y + 0.172 * k, p.v - 0.03 * k, 0.028, 0.017, 0.004, GUARD_RED);
      }
    }
  });
}
