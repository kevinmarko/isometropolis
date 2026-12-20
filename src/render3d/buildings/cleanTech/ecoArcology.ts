/**
 * Eco-Arcology look (docs/plans/2026-12-19-clean-tech-megaprojects.md). Owned by agent A4, art-directed in round 2.
 *
 * A 4x4 terraced eco-tower, front (street side) at local +v:
 *  - a transit podium with a lit solar canopy, a bench and a stop sign at street level,
 *  - four stepped tiers shifted toward the back so every setback is a street-facing sky garden,
 *  - bright limestone and timber tiers (punched windows below, glazed hydroponic floors above), floor-by-floor planted
 *    balcony ledges, a hydroponic glasshouse leaning against the front of each tier,
 *  - terrace gardens laid out as striped planting rows in three greens, crisp cream copings, and lollipop trees and
 *    blossom shrubs standing above the copings so the green reads against the white,
 *  - a cobalt solar-glass spine (silver-gridded PV panels with bright edges) climbing the middle of the front into a
 *    tall white solar blade above the roof,
 *  - a glass lantern crowned by a rooftop wind spiral and a beacon.
 *
 * Colour: the arcology keeps its authored colours (`f.plain`, like the white hospitals), because the city wall grade would
 * pull its pale limestone toward the surrounding terrain hue and flatten the value contrast against the dark glass.
 *
 * Rules kept (see docs/guides/adding-a-building.md): vertex-colour batches only, near-only fine detail in `detail()`,
 * every glass pane in `f.b.g` through `dayGlassTint`, window glow only through `emitCurtainRingStack` (0.48..0.86) or
 * 0.155 on glass, steady accents at 2.5+, nothing emissive when unlit / abandoned / damaged, sky-gardens framed by
 * parapets, every lift at least 0.002 apart so nothing z-fights, all variation from `lot.r(salt)`.
 */
import type { GeoBatch, RGB, V3 } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import { Frame, bench, detail, hash01, pad } from '../kit.ts';
import type { Lot } from '../kit.ts';
import {
  COOL_LIT,
  WARM_LIT,
  curtainBands,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  emitStrut,
  lotMetrics,
  rectRing,
  regularRing,
} from '../world/shared.ts';

// ------------------------------------------------------------------ palette (bright limestone, timber, rich greens)

const LIMESTONE = rgb('#eee6d1');
const TRAVERTINE = rgb('#e2d3b4');
const TIMBER = rgb('#d6ab6e');
const PAVING = rgb('#d3ccb8');
const STEEL = rgb('#8d9aa3');
const BRONZE = rgb('#b79254');
const GLASS_AQUA = rgb('#4f9fb2');
const GLASS_GROW = rgb('#5cae86');
const GLASS_LANTERN = rgb('#79b8c2');
const PV_BLUE = rgb('#1f4b88');
const PV_CANOPY = rgb('#2b4a73');
const PV_FRAME = rgb('#dfe7ec');
const DARK_PANE = rgb('#27353d');
const BLADE_WHITE = rgb('#f4f8f2');
// greens in several values: deep and shaded, mid, sunlit, and a fresh lime for the hydroponic rows
const EMERALD = rgb('#2d7a4a');
const LEAF_DEEP = rgb('#2b673d');
const LEAF = rgb('#3f9150');
const LEAF_SUNLIT = rgb('#74b955');
const LIME = rgb('#a8d65c');
const LAWN = rgb('#5fa84d');
const BLOSSOM_PINK = rgb('#ee94b8');
const BLOSSOM_GOLD = rgb('#f4cf4c');
const TRUNK = rgb('#7a5a3a');
const GROW_LIGHT = rgb('#d98cff');
const SPINE_LIGHT = rgb('#8fe9ff');
const CANOPY_LIGHT = rgb('#9ff0e0');
const TERRACE_LED = rgb('#c4ffd6');
const STOP_SIGN = rgb('#2fb3a6');
const BEACON = rgb('#c9ffd8');

/** Steady lit accents (canopy strips, grow lights, spine edges, terrace LEDs, stop sign): well above the window band. */
const ACCENT_E = 2.75;
/** Gentle lit glass (lantern, glasshouse panes): inside the office window band. */
const GLASS_E = 0.155;

// ------------------------------------------------------------------ framing helpers

/** Non-overlapping 4-sided parapet frame around `[u0..u1] x [v0..v1]` at `y`. */
function parapetFrame(f: Frame, bat: GeoBatch, u0: number, v0: number, u1: number, v1: number, y: number, h: number, thick: number, col: RGB): void {
  const top = shade(col, 1.05);
  const t = Math.min(thick, (u1 - u0) * 0.22, (v1 - v0) * 0.22);
  if (t < 0.005 || h < 0.004) return;
  f.rbox(bat, u0, v1 - t, u1, v1, y, h, col, { top });
  f.rbox(bat, u0, v0, u1, v0 + t, y, h, col, { top });
  const iv0 = v0 + t + 0.003;
  const iv1 = v1 - t - 0.003;
  if (iv1 > iv0 + 0.005) {
    f.rbox(bat, u0, iv0, u0 + t, iv1, y, h, col, { top });
    f.rbox(bat, u1 - t, iv0, u1, iv1, y, h, col, { top });
  }
}

/**
 * Parapet-framed sky garden: a bright cream coping around striped planting rows (alternating greens separated by thin
 * paths), with shrub mounds, blossom and lollipop trees standing above the coping (all near-only detail). At night a
 * thin LED line on the front coping keeps the stepped form legible.
 */
function skyGarden(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  frameCol: RGB,
  rowCols: readonly RGB[],
  leafCols: readonly RGB[],
  blossoms: readonly RGB[],
  seed: number,
  on: boolean,
  keepClear: number
): void {
  const s = f.b.s;
  const du = u1 - u0;
  const dv = v1 - v0;
  if (du < 0.12 || dv < 0.06) return;
  const t = Math.min(0.026, du * 0.2, dv * 0.2);
  const copH = 0.03;
  parapetFrame(f, s, u0, v0, u1, v1, y + 0.002, copH, t, frameCol);
  const gu0 = u0 + t + 0.004;
  const gu1 = u1 - t - 0.004;
  const gv0 = v0 + t + 0.004;
  const gv1 = v1 - t - 0.004;
  const spanU = gu1 - gu0;
  const spanV = gv1 - gv0;
  if (spanU < 0.05 || spanV < 0.03) return;

  // planting rows along u: alternating values, thin paths of cream deck showing between them
  const rows = spanV > 0.27 ? 3 : spanV > 0.13 ? 2 : 1;
  const gap = rows > 1 ? 0.016 : 0;
  const rowD = (spanV - gap * (rows - 1)) / rows;
  const phase = Math.floor(hash01(seed, 5, 71) * rowCols.length);
  const bedY = y + 0.004;
  const bedH = 0.016;
  for (let k = 0; k < rows; k++) {
    const rv0 = gv0 + k * (rowD + gap);
    const col = rowCols[(k + phase) % rowCols.length];
    f.rbox(s, gu0, rv0, gu1, rv0 + rowD, bedY, bedH, shade(col, 0.78), { top: col });
  }
  const bedTop = bedY + bedH;

  if (on && dv > 0.12) {
    // front-edge LED line, resting on the coping with a margin on each side so it never shares a plane with it
    const ledW = Math.max(0.008, t - 0.012);
    f.rbox(f.b.e, u0 + t + 0.03, v1 - t + (t - ledW) / 2, u1 - t - 0.03, v1 - (t - ledW) / 2, y + 0.002 + copH + 0.001, 0.007, TERRACE_LED, { e: ACCENT_E });
  }

  detail(f, () => {
    // blossom and shrub mounds scattered along the rows
    const maxR = Math.min(0.05, spanV * 0.4);
    if (maxR >= 0.014) {
      const n = Math.min(12, Math.max(3, Math.floor((spanU * spanV) / 0.03)));
      const placed: Array<[number, number, number]> = [];
      for (let i = 0; i < n; i++) {
        const r = Math.max(0.013, maxR * (0.55 + hash01(seed + i * 17, 7, 31) * 0.45));
        const margin = r + 0.004;
        if (spanU <= margin * 2 || spanV <= margin * 2) continue;
        const pu = gu0 + margin + hash01(seed + i * 23, 19, 53) * (spanU - margin * 2);
        const pv = gv0 + margin + hash01(seed + i * 37, 29, 61) * (spanV - margin * 2);
        if (Math.abs(pu) < keepClear) continue;
        if (placed.some(([qu, qv, qr]) => Math.hypot(pu - qu, pv - qv) < r + qr + 0.004)) continue;
        placed.push([pu, pv, r]);
        const bloom = hash01(seed + i * 11, 41, 83) < 0.22;
        const col = bloom ? blossoms[i % blossoms.length] : leafCols[i % leafCols.length];
        f.dome(s, pu, bedTop + 0.002, pv, bloom ? r * 0.8 : r, col, 6, 2, 1.12);
      }
    }
    // lollipop trees: a thin trunk and a round canopy standing proud of the coping, away from the solar spine
    const nTrees = Math.min(5, Math.max(0, Math.round(spanU / 0.5)));
    for (let i = 0; i < nTrees; i++) {
      const frac = (i + 0.5 + (hash01(seed + i * 29, 13, 97) - 0.5) * 0.4) / nTrees;
      const pu = gu0 + 0.07 + frac * (spanU - 0.14);
      if (Math.abs(pu) < keepClear + 0.04) continue;
      const rT = 0.036 + hash01(seed + i * 31, 17, 103) * 0.016;
      const hT = 0.04 + hash01(seed + i * 41, 23, 107) * 0.035;
      const pv = gv0 + spanV * (0.35 + hash01(seed + i * 43, 29, 109) * 0.3);
      if (spanV < rT * 1.6) continue;
      f.cyl(s, pu, bedTop, pv, 0.007, hT, TRUNK, 5);
      f.dome(s, pu, bedTop + hT - 0.004, pv, rT, leafCols[(i + 1) % leafCols.length], 6, 2, 1.1);
    }
  });
}

/** Cantilevered planter ledge: slab, raised lip, foliage trough (mounds are near-only detail). */
function planterBalcony(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, slabCol: RGB, leafCol: RGB, accentCol: RGB, seed: number): void {
  const s = f.b.s;
  const du = u1 - u0;
  const dv = v1 - v0;
  if (du < 0.045 || dv < 0.028) return;
  f.rbox(s, u0, v0, u1, v1, y, 0.014, slabCol, { top: shade(slabCol, 1.05) });
  const t = Math.min(0.01, du * 0.14, dv * 0.22);
  parapetFrame(f, s, u0, v0, u1, v1, y + 0.015, 0.018, t, shade(slabCol, 1.03));
  const iu0 = u0 + t + 0.004;
  const iu1 = u1 - t - 0.004;
  const iv0 = v0 + t + 0.004;
  const iv1 = v1 - t - 0.004;
  if (iu1 - iu0 > 0.018 && iv1 - iv0 > 0.01) {
    f.rbox(s, iu0, iv0, iu1, iv1, y + 0.016, 0.012, shade(leafCol, 0.8), { top: leafCol });
    detail(f, () => {
      const longAlongU = iu1 - iu0 >= iv1 - iv0;
      const count = Math.min(5, Math.max(1, Math.round(Math.max(iu1 - iu0, iv1 - iv0) / 0.055)));
      const rBase = Math.min(0.03, Math.min(iu1 - iu0, iv1 - iv0) * 0.46);
      if (rBase < 0.009) return;
      for (let i = 0; i < count; i++) {
        const frac = (i + 0.5) / count;
        const pu = longAlongU ? iu0 + frac * (iu1 - iu0) : (iu0 + iu1) * 0.5;
        const pv = longAlongU ? (iv0 + iv1) * 0.5 : iv0 + frac * (iv1 - iv0);
        const r = rBase * (0.85 + hash01(seed + i * 13, 11, 29) * 0.25);
        const col = i % 3 === 1 ? LEAF_SUNLIT : i % 3 === 2 ? accentCol : leafCol;
        f.dome(s, pu, y + 0.027, pv, r, col, 6, 2, 1.18);
      }
    });
  }
}

// ------------------------------------------------------------------ the arcology's own parts

interface Tier {
  hw: number;
  vb: number;
  vf: number;
  h: number;
}

/**
 * A lean-to hydroponic glasshouse against a tier's front wall at `vWall`: sill, planting bed, glass front, sloped glass
 * roof and glass ends. At night the grow lights glow magenta (steady accent).
 */
function glasshouse(f: Frame, u0: number, u1: number, vWall: number, y: number, depth: number, h: number, glassBase: RGB, on: boolean, boarded: boolean, wc: (c: RGB) => RGB): void {
  if (u1 - u0 < 0.12) return;
  const s = f.b.s;
  const v0 = vWall + 0.004;
  const v1 = vWall + depth;
  const sill = wc(LIMESTONE);
  const glass = dayGlassTint(boarded ? DARK_PANE : glassBase, COOL_LIT, on, 0.12);
  const ge = on ? GLASS_E : 0;
  const yGlass0 = y + 0.016;
  const yTop = y + h;
  const yEave = y + h - 0.05;

  f.rbox(s, u0, v0, u1, v1, y, 0.016, sill, { top: shade(sill, 1.05) });
  f.rbox(s, u0 + 0.02, v0 + 0.03, u1 - 0.02, v1 - 0.02, yGlass0 + 0.002, 0.014, wc(EMERALD), { top: wc(LIME) });
  if (on) f.rbox(f.b.e, u0 + 0.03, v0 + 0.05, u1 - 0.03, v0 + 0.062, yEave - 0.014, 0.008, GROW_LIGHT, { e: ACCENT_E });

  const g = f.b.g;
  f.quad(g, [u0, yGlass0, v1], [u1, yGlass0, v1], [u1, yEave, v1], [u0, yEave, v1], glass, ge);
  f.quad(g, [u0, yEave, v1], [u1, yEave, v1], [u1, yTop, v0], [u0, yTop, v0], glass, ge);
  f.quad(g, [u1, yGlass0, v1], [u1, yGlass0, v0], [u1, yTop, v0], [u1, yEave, v1], glass, ge);
  f.quad(g, [u0, yGlass0, v0], [u0, yGlass0, v1], [u0, yEave, v1], [u0, yTop, v0], glass, ge);

  detail(f, () => {
    const post = wc(LIMESTONE);
    const bays = Math.max(2, Math.round((u1 - u0) / 0.09));
    for (let i = 0; i <= bays; i++) {
      const u = u0 + ((u1 - u0) * i) / bays;
      f.rbox(s, u - 0.004, v1 - 0.004, u + 0.004, v1 + 0.004, yGlass0, yEave - yGlass0, post);
    }
    f.rbox(s, u0, v1 - 0.005, u1, v1 + 0.005, yEave - 0.006, 0.013, post, { top: shade(post, 1.06) });
  });
}

/**
 * One storey of the solar-glass spine: a cobalt PV panel standing proud of the tier's front wall, with bright silver
 * edge rails (lit at night), top and foot bars and a silver cell grid (near-only).
 */
function spinePanel(f: Frame, vWall: number, y0: number, y1: number, half: number, on: boolean, boarded: boolean, wc: (c: RGB) => RGB): void {
  const hgt = y1 - y0;
  if (hgt < 0.08) return;
  const pv = dayGlassTint(boarded ? DARK_PANE : wc(PV_BLUE), COOL_LIT, on, 0.1);
  const vFace = vWall + 0.07;
  f.box(f.b.g, 0, y0, vWall + 0.037, half * 2, hgt, 0.066, pv, { noBottom: true });
  const edgeBat = on ? f.b.e : f.b.m;
  const edgeCol = on ? SPINE_LIGHT : wc(PV_FRAME);
  const edgeOpts = on ? { e: ACCENT_E } : {};
  f.rbox(edgeBat, half - 0.02, vFace - 0.01, half + 0.006, vFace + 0.007, y0 + 0.008, hgt - 0.016, edgeCol, edgeOpts);
  f.rbox(edgeBat, -half - 0.006, vFace - 0.01, -half + 0.02, vFace + 0.007, y0 + 0.008, hgt - 0.016, edgeCol, edgeOpts);
  // silver head and foot rails tie the two edges together so the panel reads as one framed unit
  f.rbox(f.b.m, -half + 0.017, vFace - 0.006, half - 0.017, vFace + 0.006, y0 + hgt - 0.024, 0.016, wc(PV_FRAME));
  f.rbox(f.b.m, -half + 0.017, vFace - 0.006, half - 0.017, vFace + 0.006, y0 + 0.008, 0.016, wc(PV_FRAME));
  detail(f, () => {
    const lines = Math.max(2, Math.round(hgt / 0.07));
    for (let i = 1; i < lines; i++) {
      const y = y0 + (hgt * i) / lines;
      f.rbox(f.b.m, -half + 0.017, vFace - 0.002, half - 0.017, vFace + 0.005, y, 0.006, wc(PV_FRAME));
    }
    for (let i = 1; i < 4; i++) {
      const u = -half + (half * 2 * i) / 4;
      f.rbox(f.b.m, u - 0.003, vFace - 0.002, u + 0.003, vFace + 0.004, y0 + 0.028, hgt - 0.056, wc(PV_FRAME));
    }
  });
}

/** The tall white solar blade standing on the roof where the spine ends: a fin with a cobalt PV face and bright rails. */
function solarBlade(f: Frame, vWall: number, y: number, on: boolean, boarded: boolean, wc: (c: RGB) => RGB): void {
  const s = f.b.s;
  const half = 0.26;
  const H = 0.3;
  const v0 = vWall - 0.078;
  const v1 = vWall - 0.032;
  const fin = wc(BLADE_WHITE);
  f.rbox(s, -half, v0, half, v1, y, H, fin, { top: shade(fin, 1.04) });
  // slim cap, a touch wider than the fin
  f.rbox(s, -half - 0.02, v0 - 0.008, half + 0.02, v1 + 0.008, y + H, 0.018, wc(PV_FRAME), { top: fin });
  // PV face on the front, set 0.002 inside the fin so the two never share a plane
  const pv = dayGlassTint(boarded ? DARK_PANE : wc(PV_BLUE), COOL_LIT, on, 0.1);
  f.rbox(f.b.g, -half + 0.045, v1 - 0.002, half - 0.045, v1 + 0.014, y + 0.035, H - 0.07, pv);
  const edgeBat = on ? f.b.e : f.b.m;
  const edgeCol = on ? SPINE_LIGHT : wc(PV_FRAME);
  const edgeOpts = on ? { e: ACCENT_E } : {};
  f.rbox(edgeBat, half - 0.044, v1 + 0.004, half - 0.026, v1 + 0.02, y + 0.03, H - 0.06, edgeCol, edgeOpts);
  f.rbox(edgeBat, -half + 0.026, v1 + 0.004, -half + 0.044, v1 + 0.02, y + 0.03, H - 0.06, edgeCol, edgeOpts);
  detail(f, () => {
    for (let i = 1; i < 5; i++) {
      const yy = y + 0.035 + ((H - 0.07) * i) / 5;
      f.rbox(f.b.m, -half + 0.045, v1 + 0.008, half - 0.045, v1 + 0.017, yy, 0.006, wc(PV_FRAME));
    }
  });
}

/** Rooftop vertical-axis wind spiral: a mast and two tapering helical strands (thick enough to read from a distance). */
function windSpiral(f: Frame, cu: number, cv: number, y0: number, H: number, R0: number, phase: number, hand: number, wc: (c: RGB) => RGB): void {
  const blade = wc(BLADE_WHITE);
  f.cyl(f.b.m, cu, y0, cv, 0.014, H + 0.03, wc(BRONZE), 6, 0.01);
  const N = 22;
  const turns = 1.6;
  for (let k = 0; k < 2; k++) {
    let prev: V3 | null = null;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const r = R0 * (1 - 0.6 * t);
      const a = phase + k * Math.PI + hand * t * Math.PI * 2 * turns;
      const p: V3 = [cu + Math.cos(a) * r, y0 + 0.02 + t * (H - 0.03), cv + Math.sin(a) * r];
      if (prev) emitStrut(f, f.b.m, prev, p, 0.0095, blade);
      prev = p;
    }
  }
  detail(f, () => {
    for (let i = 2; i < N; i += 5) {
      const t = i / N;
      const r = R0 * (1 - 0.6 * t);
      const y = y0 + 0.02 + t * (H - 0.03);
      for (let k = 0; k < 2; k++) {
        const a = phase + k * Math.PI + hand * t * Math.PI * 2 * turns;
        emitStrut(f, f.b.m, [cu, y, cv], [cu + Math.cos(a) * r, y, cv + Math.sin(a) * r], 0.004, wc(STEEL));
      }
    }
  });
}

/**
 * Floor-by-floor planted balcony ledges around a tier: a cream slab and a green trough at the foot of the upper floors.
 * They run along the side and back walls and the outer ends of the front wall (the glasshouse and the spine own the
 * middle of the front). Near-only detail: they give the tier its terrace rhythm up close.
 */
function tierLedges(f: Frame, t: Tier, yBase: number, nFloors: number, bandH: number, glassTopY: number, leafCols: readonly RGB[], slab: RGB, seed: number): void {
  const s = f.b.s;
  detail(f, () => {
    const ledge = (u0: number, v0: number, u1: number, v1: number, y: number, k: number): void => {
      if (Math.abs(u1 - u0) < 0.1 && Math.abs(v1 - v0) < 0.1) return;
      f.rbox(s, u0, v0, u1, v1, y, 0.012, slab, { top: shade(slab, 1.05) });
      const lc = leafCols[k % leafCols.length];
      // a trough on the slab, inset so its faces stay off the slab's
      const inset = 0.006;
      const du = u1 - u0;
      const dv = v1 - v0;
      f.rbox(s, u0 + Math.sign(du) * inset, v0 + Math.sign(dv) * inset, u1 - Math.sign(du) * inset, v1 - Math.sign(dv) * inset, y + 0.013, 0.024, shade(lc, 0.82), { top: lc });
    };
    const out = 0.034;
    const emb = 0.006;
    for (let b = 1; b < nFloors; b++) {
      const y = yBase + b * bandH + 0.004;
      const k = b + Math.floor(hash01(seed + b * 7, 3, 19) * 3);
      // side walls (the whole depth of the tier) and the back wall
      ledge(t.hw - emb, t.vb + 0.06, t.hw + out, t.vf - 0.06, y, k);
      ledge(-t.hw + emb, t.vb + 0.06, -t.hw - out, t.vf - 0.06, y, k + 1);
      ledge(-t.hw + 0.06, t.vb + emb, t.hw - 0.06, t.vb - out, y, k + 2);
      // the front wall's outer ends, clear of the spine, and only above the glasshouse
      if (y > glassTopY) {
        ledge(0.3, t.vf - emb, t.hw - 0.05, t.vf + out, y, k + 1);
        ledge(-0.3, t.vf - emb, -(t.hw - 0.05), t.vf + out, y, k);
      }
    }
  });
}

// ------------------------------------------------------------------ the builder

export function buildEcoArcology(lot: Lot): void {
  const { f, hu, hv } = lot;
  f.plain = true; // the landmark keeps its authored colours (see the file header)
  const m = lotMetrics(lot);
  const { boarded, on, wc, seed } = m;
  const s = f.b.s;
  const S = Math.min(hu, hv) - 0.05;

  const cream = wc(LIMESTONE);
  const trav = wc(TRAVERTINE);
  const timber = wc(TIMBER);
  const aqua = boarded ? DARK_PANE : wc(GLASS_AQUA);
  const grow = boarded ? DARK_PANE : wc(GLASS_GROW);
  const leafMain = wc(lot.r(403) < 0.5 ? LEAF : LEAF_SUNLIT);
  const leafCols = [leafMain, wc(LEAF_SUNLIT), wc(LEAF_DEEP), wc(LEAF)];
  const blossoms = [wc(BLOSSOM_PINK), wc(BLOSSOM_GOLD)];
  const rowCols = [wc(LIME), wc(EMERALD), wc(LAWN)];
  const accent = wc(lot.r(406) < 0.5 ? BLOSSOM_PINK : BLOSSOM_GOLD);

  // all lot-to-lot variation comes from the lot seed
  const hs = 0.97 + 0.06 * lot.r(401);
  const hand = lot.r(402) < 0.5 ? 1 : -1;
  const phase = lot.r(405) * Math.PI * 2;
  const podiumWall = lot.r(404) < 0.5 ? trav : cream;

  // 1. ground and street-level plaza
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, wc(PAVING), 0, 0.01);

  // 2. transit podium: a two-storey glazed base the whole tower stands on
  const pu = S * 0.97;
  const pvb = -S * 0.97;
  const pvf = S * 0.66;
  pad(f, -pu, pvf + 0.012, pu, S * 0.97, shade(wc(PAVING), 1.06), 0.004, 0.008);
  const yPod = emitCurtainRingStack(f, () => rectRing(-pu, pvb, pu, pvf), 0.012, 0.22, 2, podiumWall, aqua, WARM_LIT, on, seed + 3, cream, false);
  parapetFrame(f, s, -pu, pvb, pu, pvf, yPod + 0.002, 0.024, 0.016, cream);

  // 3. four stepped tiers, each pulled back toward the rear so every setback is a street-facing terrace.
  //    Limestone tiers have punched windows (wide piers); the timber tiers are glazed hydroponic floors.
  const tiers: Tier[] = [
    { hw: S * 0.8, vb: -S * 0.8, vf: S * 0.42, h: 0.36 * hs },
    { hw: S * 0.64, vb: -S * 0.74, vf: S * 0.2, h: 0.32 * hs },
    { hw: S * 0.49, vb: -S * 0.66, vf: 0, h: 0.3 * hs },
    { hw: S * 0.34, vb: -S * 0.58, vf: -S * 0.2, h: 0.28 * hs },
  ];
  const bases: number[] = [];
  const tops: number[] = [];
  const bandCounts: number[] = [];
  let yBase = yPod + 0.002;
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const hydro = i % 2 === 1;
    const wantBands = Math.max(3, Math.round(t.h / 0.11));
    const yTop = emitCurtainRingStack(
      f,
      () => rectRing(-t.hw, t.vb, t.hw, t.vf),
      yBase,
      t.h,
      wantBands,
      hydro ? timber : i === 0 ? cream : trav,
      hydro ? grow : aqua,
      hydro ? COOL_LIT : WARM_LIT,
      on,
      seed + 31 * (i + 1),
      cream,
      false,
      !hydro,
      hydro ? 0.2 : undefined
    );
    bases.push(yBase);
    tops.push(yTop);
    bandCounts.push(curtainBands(t.h, wantBands, !hydro).nBands);
    parapetFrame(f, s, -t.hw, t.vb, t.hw, t.vf, yTop + 0.002, 0.026, 0.018, cream);
    yBase = yTop + 0.002;
  }

  // 4. terraces: a hydroponic glasshouse on every tier's front, a sky garden in front of it, planters on the flanks
  const GH_DEPTH = 0.12;
  const GH_H = 0.18;
  const SPINE_HALF = 0.21;
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const yRoofBelow = i === 0 ? yPod : tops[i - 1];
    const below = i === 0 ? { hw: pu, vb: pvb, vf: pvf } : tiers[i - 1];
    const ghGlass = i % 2 === 0 ? aqua : grow;
    glasshouse(f, -(t.hw - 0.12), -SPINE_HALF - 0.06, t.vf, bases[i], GH_DEPTH, GH_H, ghGlass, on, boarded, wc);
    glasshouse(f, SPINE_HALF + 0.06, t.hw - 0.12, t.vf, bases[i], GH_DEPTH, GH_H, ghGlass, on, boarded, wc);
    skyGarden(f, -(below.hw - 0.06), t.vf + GH_DEPTH + 0.03, below.hw - 0.06, below.vf - 0.03, yRoofBelow, cream, rowCols, leafCols, blossoms, seed + 53 * (i + 1), on, SPINE_HALF + 0.04);
    const flank = leafCols[(i + 1) % leafCols.length];
    planterBalcony(f, t.hw + 0.045, t.vb + 0.02, below.hw - 0.05, t.vf - 0.03, yRoofBelow + 0.004, cream, flank, accent, seed + 61 * (i + 1));
    planterBalcony(f, -(below.hw - 0.05), t.vb + 0.02, -(t.hw + 0.045), t.vf - 0.03, yRoofBelow + 0.004, cream, flank, accent, seed + 67 * (i + 1));
    tierLedges(f, t, bases[i], bandCounts[i], (tops[i] - bases[i]) / bandCounts[i], bases[i] + GH_H + 0.01, leafCols, cream, seed + 73 * (i + 1));
  }
  // the podium's rear terrace
  planterBalcony(f, -(pu - 0.2), pvb + 0.05, pu - 0.2, tiers[0].vb - 0.045, yPod + 0.004, cream, leafCols[1], accent, seed + 71);

  // 5. solar-glass spine up the middle of the front, rising into a tall white blade above the top tier
  const crownTop = tops[tiers.length - 1];
  for (let i = 0; i < tiers.length; i++) {
    spinePanel(f, tiers[i].vf, bases[i] + 0.004, tops[i] - 0.01, SPINE_HALF, on, boarded, wc);
  }
  solarBlade(f, tiers[tiers.length - 1].vf, crownTop + 0.004, on, boarded, wc);

  // 6. crown: glass lantern, wind spiral and beacon over the top tier
  const topTier = tiers[tiers.length - 1];
  const vc = (topTier.vb + topTier.vf) / 2 - 0.06;
  const ring = regularRing(8, 0.27, 0.27, Math.PI / 8, 0, vc);
  const lanternY = crownTop + 0.004;
  const lanternH = 0.1;
  const lanternGlass = dayGlassTint(boarded ? DARK_PANE : wc(GLASS_LANTERN), COOL_LIT, on, 0.12);
  emitLoft(f, f.b.g, ring, ring, lanternY, lanternY + lanternH, lanternGlass, cream, on ? GLASS_E : 0, true, 0);
  detail(f, () => {
    for (const p of ring) f.rbox(f.b.m, p[0] - 0.006, p[1] - 0.006, p[0] + 0.006, p[1] + 0.006, lanternY, lanternH, wc(BRONZE));
    for (const [cu, cv] of [[-0.5, topTier.vb + 0.13], [0.5, topTier.vb + 0.13], [-0.5, topTier.vf - 0.12], [0.5, topTier.vf - 0.12]] as const) {
      if (Math.abs(cu) < topTier.hw - 0.1) f.dome(s, cu, crownTop + 0.006, cv, 0.05, leafCols[(cu > 0 ? 1 : 0) + 1], 6, 2, 1.1);
    }
  });
  const spireY = lanternY + lanternH + 0.004;
  const spiralH = 0.24;
  windSpiral(f, 0, vc, spireY, spiralH, 0.2, phase, hand, wc);
  emitSpireBeacon(f, 0, vc, spireY + spiralH + 0.03, 0.013, 0.03, on, BEACON);

  // 7. transit podium street front: a lit solar canopy, columns, bench and stop sign
  const cu0 = -0.95;
  const cu1 = 0.95;
  const cv0 = pvf + 0.004;
  const cv1 = pvf + 0.58;
  const yC = 0.19;
  f.rbox(s, cu0, cv0, cu1, cv1, yC, 0.018, cream, { top: shade(cream, 1.05) });
  // PV panels on the canopy roof: three muted navy bays with a wide cream margin, so the canopy stays a quiet foreground
  const bayW = (cu1 - cu0 - 0.36 - 0.12) / 3;
  for (let k = 0; k < 3; k++) {
    const pu0 = cu0 + 0.18 + k * (bayW + 0.06);
    f.rbox(s, pu0, cv0 + 0.12, pu0 + bayW, cv1 - 0.12, yC + 0.02, 0.01, shade(wc(PV_CANOPY), 0.85), { top: wc(PV_CANOPY) });
  }
  for (const [u, v] of [[cu0 + 0.05, cv0 + 0.06], [cu1 - 0.05, cv0 + 0.06], [cu0 + 0.05, cv1 - 0.05], [cu1 - 0.05, cv1 - 0.05]] as const) {
    f.cyl(f.b.m, u, 0.012, v, 0.018, yC - 0.012 + 0.003, wc(STEEL), 6);
  }
  if (on) {
    // lit fascia along the street edge and the building edge, and under-canopy strips
    f.rbox(f.b.e, cu0 + 0.12, cv1 - 0.022, cu1 - 0.12, cv1 - 0.004, yC - 0.012, 0.01, CANOPY_LIGHT, { e: ACCENT_E });
    f.rbox(f.b.e, cu0 + 0.12, cv0 + 0.1, cu1 - 0.12, cv0 + 0.116, yC - 0.006, 0.01, CANOPY_LIGHT, { e: ACCENT_E });
    f.rbox(f.b.e, cu0 + 0.12, cv1 - 0.14, cu1 - 0.12, cv1 - 0.124, yC - 0.006, 0.01, CANOPY_LIGHT, { e: ACCENT_E });
  } else {
    f.rbox(s, cu0 + 0.12, cv1 - 0.022, cu1 - 0.12, cv1 - 0.004, yC - 0.012, 0.01, shade(wc(STOP_SIGN), 0.8));
  }
  const signBat = on ? f.b.e : s;
  f.rbox(signBat, -0.3, cv1 - 0.04, 0.3, cv1 - 0.02, yC + 0.02, 0.06, on ? STOP_SIGN : shade(wc(STOP_SIGN), 0.7), on ? { e: ACCENT_E } : {});
  bench(f, 0, pvf + 0.3, true, 0.012);
  bench(f, 0.45, pvf + 0.3, true, 0.012);
}
