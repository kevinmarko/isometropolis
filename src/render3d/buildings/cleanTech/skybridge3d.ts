/**
 * 3D span of a skybridge (agent A3, art-directed in round 2): a faceted glass tube on a light steel truss, with a bright
 * portal frame and a steel sleeve at each end where it meets a tower, and a few tiny people walking inside.
 *
 * The span is emitted by the OWNER (lower-index) tower's building builder, through `emitSkybridgeForLot`, so it is part
 * of that tower's chunk mesh even when the other end is in a different chunk. The frame handed to `buildSkybridgeSpan`
 * is world-aligned (rot 0) and centred on the middle of the street gap: 'EW' runs along local u (+x), 'NS' along local
 * v (+z), and local y 0 is the tower base. Everything stays inside |along| <= span / 2 + SKYBRIDGE_END_OVERLAP and
 * |across| <= SKYBRIDGE_HALF_WIDTH of the frame centre.
 *
 * Look: the tube is a rounded section (vertical glass walls, two sloped facets, a pale roof slab with a dark solar strip)
 * cut into panes every ~0.115 tiles by white mullions, sitting on a deck with a white fascia and a Warren truss. By day
 * the glass is a reflective blue-green (`dayGlassTint`); at night the panes glow warm so the span reads as a lit walkway.
 *
 * Night glow: panes are lit only through glass quads at emissive 0.80..0.86 (the upper end of the residential window band,
 * 0.23..0.88, which the shader keeps lit through the small hours); never the neon range, never a steady accent.
 * Nothing here is emissive when `lit` is 0.
 *
 * LOD: panes, mullions and the truss diagonals are near-only detail (`detail`); a far view gets one merged glass ribbon per
 * facet (`farOnly`) so the tube never shimmers at wide zoom. The deck, roof, portals, sleeves and truss chords are core.
 */
import type { GeoBatch, V3 } from '../../geoKit.ts';
import { tileBaseY } from '../../coords3d.ts';
import { Frame, detail, farOnly, hash01, rgb, shade } from '../kit.ts';
import type { Lot, RGB } from '../kit.ts';
import { WARM_LIT, dayGlassTint, emitStrut } from '../world/shared.ts';
import {
  SKYBRIDGE_MAX_SPAN,
  SKYBRIDGE_MIN_SPAN,
  resolveSkybridgeGeometry,
} from '../../../sim/cleanTech/skybridge.ts';

/**
 * How far the tube runs on into each tower, past the street gap (tiles). Tower walls sit anywhere from 0.05 to 0.33 inside
 * their lot edge, so the sleeve reaches 0.3 in and a slim pier under it carries the end where the wall is further away.
 */
export const SKYBRIDGE_END_OVERLAP = 0.3;
/** Half the outer width of the bridge (tiles); the portal frames are this wide. */
export const SKYBRIDGE_HALF_WIDTH = 0.18;

// Heights above the tower base. The deck is about five floors up (FLOOR_H 0.105), well clear of buses and trams below.
const CHORD_Y0 = 0.36;
const CHORD_Y1 = 0.39;
const DECK_Y0 = 0.49;
const DECK_Y1 = 0.53;
/** The tube's section above the walking surface: (across, up) points from the deck edge to the roof shoulder. */
const PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.15, 0],
  [0.15, 0.125],
  [0.115, 0.185],
  [0.072, 0.222],
];
const ROOF_Y0 = DECK_Y1 + PROFILE[3][1];
const ROOF_Y1 = ROOF_Y0 + 0.02;
const ROOF_HALF = 0.1;
/** Target pane width along the span (tiles). */
const PANE = 0.115;

const FASCIA = rgb('#e6eaed');
const FLOOR = rgb('#b4babf');
const MULLION = rgb('#e4eaee');
// a teal-slate pane: grey enough that the night glow (38% warm light, 62% the pane's own hue) comes out warm, not cyan
const GLASS = rgb('#6a9fae');
const STEEL = rgb('#d0d8dd');
const STEEL_DARK = rgb('#69727a');
const SLEEVE = rgb('#b9c3c9');
const PORTAL = rgb('#f1f4f6');
const ROOF = rgb('#e9edf0');
const SOLAR = rgb('#2b4668');
const PEOPLE: RGB[] = ['#2f3b4a', '#6b3f3a', '#3b5a4a', '#59506b', '#7a6a4a'].map(rgb);

export function buildSkybridgeSpan(f: Frame, span: number, axis: 'NS' | 'EW', lit: number): void {
  if (!(span > 0)) return;
  const wasPlain = f.plain;
  f.plain = true; // the bridge keeps its own colours (no per-block city grade)
  try {
    const half = span / 2;
    const on = lit > 0;
    const EW = axis === 'EW';

    // (along, y, across) -> the frame's (u, y, v)
    const pt = (a: number, y: number, c: number): V3 => (EW ? [a, y, c] : [c, y, a]);
    // a box from (along, across) rectangles and a height range
    const box = (bat: GeoBatch, s0: number, s1: number, c0: number, c1: number, y0: number, y1: number, col: RGB, top?: RGB, e = 0): void => {
      if (EW) f.rbox(bat, s0, c0, s1, c1, y0, y1 - y0, col, { top, e });
      else f.rbox(bat, c0, s0, c1, s1, y0, y1 - y0, col, { top, e });
    };
    // a quad whose winding is fixed up so its front faces the given (across, up) direction
    const qd = (bat: GeoBatch, p0: V3, p1: V3, p2: V3, p3: V3, nc: number, ny: number, col: RGB, e: number): void => {
      const hint: V3 = EW ? [0, ny, nc] : [nc, ny, 0];
      const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
      const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
      const dot = (ay * bz - az * by) * hint[0] + (az * bx - ax * bz) * hint[1] + (ax * by - ay * bx) * hint[2];
      if (dot >= 0) f.quad(bat, p0, p1, p2, p3, col, e);
      else f.quad(bat, p3, p2, p1, p0, col, e);
    };

    // ---- core: deck, roof, truss chords, portals, sleeves, piers (these carry the silhouette at every zoom)
    box(f.b.s, -half - 0.01, half + 0.01, -0.165, 0.165, DECK_Y0, DECK_Y1, FASCIA, FLOOR);
    box(f.b.s, -half - 0.01, half + 0.01, -ROOF_HALF, ROOF_HALF, ROOF_Y0, ROOF_Y1, ROOF, shade(ROOF, 1.04));
    box(f.b.s, -half + 0.02, half - 0.02, -0.045, 0.045, ROOF_Y1 + 0.002, ROOF_Y1 + 0.007, SOLAR);

    for (const sgn of [-1, 1]) {
      const edge = sgn * half;
      // portal frame at the street edge of the tower lot: two bright posts and a header, a touch proud of the tube
      const pa0 = Math.min(edge - sgn * 0.014, edge + sgn * 0.016);
      const pa1 = Math.max(edge - sgn * 0.014, edge + sgn * 0.016);
      for (const side of [-1, 1]) {
        box(f.b.s, pa0, pa1, Math.min(side * 0.148, side * 0.178), Math.max(side * 0.148, side * 0.178), CHORD_Y0, ROOF_Y1 + 0.008, PORTAL);
      }
      box(f.b.s, pa0, pa1, -0.178, 0.178, ROOF_Y0 - 0.012, ROOF_Y1 + 0.008, PORTAL, shade(PORTAL, 1.03));
      if (on) {
        // a warm light bar on the street-facing side of each portal post: the end of the walkway glows like a doorway
        const la0 = edge - sgn * 0.014;
        const la1 = edge - sgn * 0.02;
        for (const side of [-1, 1]) {
          box(f.b.e, Math.min(la0, la1), Math.max(la0, la1), Math.min(side * 0.153, side * 0.173), Math.max(side * 0.153, side * 0.173), CHORD_Y1 + 0.06, ROOF_Y0 - 0.03, WARM_LIT, undefined, 0.84);
        }
      }

      // steel sleeve running on into the tower wall (wherever it stands inside the lot), and a slim pier under it
      const a = sgn * (half + 0.004);
      const b = sgn * (half + SKYBRIDGE_END_OVERLAP);
      box(f.b.m, Math.min(a, b), Math.max(a, b), -0.17, 0.17, CHORD_Y0 + 0.01, ROOF_Y1 - 0.004, SLEEVE);
      const p0 = sgn * (half + 0.11);
      const p1 = sgn * (half + 0.19);
      box(f.b.m, Math.min(p0, p1), Math.max(p0, p1), -0.045, 0.045, 0, CHORD_Y0 + 0.012, STEEL_DARK);
    }

    // steel truss under the deck: a bottom chord on each side (core silhouette); the Warren diagonals follow (near only)
    for (const side of [-1, 1]) {
      const c = side * 0.095;
      box(f.b.m, -half, half, c - 0.011, c + 0.011, CHORD_Y0, CHORD_Y1, STEEL_DARK);
    }

    // ---- glass tube: panes and mullions (near) and merged ribbons (far)
    const glass = dayGlassTint(GLASS, WARM_LIT, on, 0.15);
    const bays = Math.max(3, Math.round(span / PANE));
    const pitch = span / bays;
    const seedBase = Math.round(span * 17 + (EW ? 3 : 5));
    const nFacets = PROFILE.length - 1;
    // a facet's outward normal (across, up) for the +across side
    const facetNormal = (k: number): [number, number] => {
      const dc = PROFILE[k + 1][0] - PROFILE[k][0];
      const dy = PROFILE[k + 1][1] - PROFILE[k][1];
      const l = Math.hypot(dc, dy);
      return [dy / l, -dc / l];
    };
    // facet shading: the sloped shoulder catches more sky, the wall stays deeper
    const facetShade = [0.84, 1.0, 1.12];

    detail(f, () => {
      for (const sgn of [-1, 1]) {
        for (let i = 0; i < bays; i++) {
          const a0 = -half + i * pitch;
          const a1 = a0 + pitch;
          for (let k = 0; k < nFacets; k++) {
            const [c0, h0] = PROFILE[k];
            const [c1, h1] = PROFILE[k + 1];
            const [nc, ny] = facetNormal(k);
            const h = hash01(seedBase + i * 7 + k * 3 + (sgn > 0 ? 1 : 0), 53, 101);
            const isLit = on && hash01(seedBase + i * 11 + k * 5 + (sgn > 0 ? 2 : 0), 59, 103) < 0.93;
            const e = isLit ? 0.8 + 0.06 * h : 0;
            const col = shade(glass, facetShade[k] * (0.94 + 0.12 * h));
            qd(
              f.b.g,
              pt(a0, DECK_Y1 + h0, sgn * c0),
              pt(a1, DECK_Y1 + h0, sgn * c0),
              pt(a1, DECK_Y1 + h1, sgn * c1),
              pt(a0, DECK_Y1 + h1, sgn * c1),
              sgn * nc,
              ny,
              col,
              e
            );
          }
        }
        // mullions: a white ribbon on every facet at every bay line, lifted 0.003 off the glass (two triangles each)
        for (let i = 1; i < bays; i++) {
          const a = -half + i * pitch;
          for (let k = 0; k < nFacets; k++) {
            const [c0, h0] = PROFILE[k];
            const [c1, h1] = PROFILE[k + 1];
            const [nc, ny] = facetNormal(k);
            const off = 0.003;
            const w = k === 0 ? 0.007 : 0.006;
            qd(
              f.b.s,
              pt(a - w, DECK_Y1 + h0 + ny * off, sgn * (c0 + nc * off)),
              pt(a + w, DECK_Y1 + h0 + ny * off, sgn * (c0 + nc * off)),
              pt(a + w, DECK_Y1 + h1 + ny * off, sgn * (c1 + nc * off)),
              pt(a - w, DECK_Y1 + h1 + ny * off, sgn * (c1 + nc * off)),
              sgn * nc,
              ny,
              MULLION,
              0
            );
          }
        }
        // a continuous white beltline where the wall turns into the sloped facets
        box(f.b.s, -half, half, sgn * (PROFILE[1][0] - 0.003), sgn * (PROFILE[1][0] + 0.009), DECK_Y1 + PROFILE[1][1] - 0.007, DECK_Y1 + PROFILE[1][1] + 0.006, MULLION);
      }
    });

    farOnly(f, () => {
      const far = shade(glass, 0.98);
      const farE = on ? 0.8 : 0;
      for (const sgn of [-1, 1]) {
        for (let k = 0; k < nFacets; k++) {
          const [c0, h0] = PROFILE[k];
          const [c1, h1] = PROFILE[k + 1];
          const [nc, ny] = facetNormal(k);
          qd(
            f.b.g,
            pt(-half, DECK_Y1 + h0, sgn * c0),
            pt(half, DECK_Y1 + h0, sgn * c0),
            pt(half, DECK_Y1 + h1, sgn * c1),
            pt(-half, DECK_Y1 + h1, sgn * c1),
            sgn * nc,
            ny,
            shade(far, facetShade[k]),
            farE
          );
        }
      }
    });

    // ---- near-only: truss diagonals and a few tiny people crossing
    // Warren diagonals at roughly 55 degrees: a bay is about twice the truss depth
    const trussBays = Math.max(2, Math.round(span / ((DECK_Y0 - CHORD_Y1) * 2)));
    const step = span / trussBays;
    detail(f, () => {
      for (const side of [-1, 1]) {
        const c = side * 0.095;
        for (let i = 0; i < trussBays; i++) {
          const sA = -half + i * step;
          const sB = sA + step;
          const up = i % 2 === 0;
          emitStrut(f, f.b.m, pt(up ? sA : sB, CHORD_Y1 - 0.004, c), pt(up ? sB : sA, DECK_Y0 + 0.004, c), 0.0085, STEEL);
        }
      }

      const cube = (s: number, c: number, y: number, ds: number, dy: number, dc: number, col: RGB): void => {
        if (EW) f.box(f.b.s, s, y, c, ds, dy, dc, col);
        else f.box(f.b.s, c, y, s, dc, dy, ds, col);
      };
      const n = 1 + Math.floor(hash01(span, 7, 311) * 3);
      for (let i = 0; i < n; i++) {
        const s = -half + ((i + 0.5 + (hash01(span, i, 313) - 0.5) * 0.5) * span) / n;
        const c = (hash01(span, i, 317) - 0.5) * 0.14;
        const col = PEOPLE[Math.min(PEOPLE.length - 1, Math.floor(hash01(span, i, 319) * PEOPLE.length))];
        cube(s, c, DECK_Y1, 0.03, 0.075, 0.022, col);
        cube(s, c, DECK_Y1 + 0.075, 0.022, 0.022, 0.022, shade(col, 1.5));
      }
    });
  } finally {
    f.plain = wasPlain;
  }
}

/**
 * The hook the building chunk calls after an owner tower is built: draws the span that its `skybridgeTo` link describes.
 * The geometry (axis, row or column, gap) comes from the same `resolveSkybridgeGeometry` the sim uses, so the picture
 * always matches the rules. The span is lit exactly as the owner tower is (`lot.lit`: dark when it is unpowered, closed
 * or damaged).
 */
export function emitSkybridgeForLot(lot: Lot): void {
  const to = lot.t.skybridgeTo;
  if (!to) return;
  const partner = lot.tiles[to.y]?.[to.x];
  if (!partner) return;
  const g = resolveSkybridgeGeometry(lot.tiles, { x: lot.tx, y: lot.ty }, to);
  if (!g.ok || g.gapReason || g.span < SKYBRIDGE_MIN_SPAN || g.span > SKYBRIDGE_MAX_SPAN) return;
  const mid = (g.from + g.to + 1) / 2;
  const cx = g.axis === 'EW' ? mid : g.line + 0.5;
  const cz = g.axis === 'EW' ? g.line + 0.5 : mid;
  const f = new Frame(lot.f.b, cx, cz, Math.max(lot.y0, tileBaseY(partner)), 0);
  buildSkybridgeSpan(f, g.span, g.axis, lot.lit);
}
