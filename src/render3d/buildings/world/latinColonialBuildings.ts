/**
 * `latin_colonial` district theme (Latin Colonial & Mexico City Skyline): 35 buildings (8 D1, 11 D2, 16 D3).
 * Registered in WORLD_STYLE_BUILDERS via this file's LATIN_COLONIAL_ENTRIES array.
 *
 *  - D1 (8): Oaxaca painted casa, Cartagena balcony casa, Bogota whitewashed adobe, Havana persianas house,
 *    Mexico City tianguis market, cantina, Guanajuato hillside townhouse, hacienda courtyard villa.
 *  - D2 (11): Havana portales, Buenos Aires Belle Epoque flats, Condesa Deco flats, Valparaiso stacked block,
 *    La Boca conventillo, cobalt courtyard villa, iron mercado hall, pulqueria, Palacio de Hierro store,
 *    Galeria arcade, Beaux-Arts bank.
 *  - D3 (16): Torre Latinoamericana, Torre Reforma, Torre BBVA, Torre Mayor, Gran Torre Santiago, Torre Colpatria,
 *    Palacio Barolo, Edificio Martinelli, brise-soleil tower, Paulista twin slab, Edificio Copan, Edificio Italia,
 *    Kavanagh, pilotis slab, glass department-store tower, colonnaded bank tower.
 *
 * Real references are modelled from memory of the buildings' silhouettes (no web research was done for this file):
 * heights, floor counts and details of the real towers are approximate and noted per builder.
 */
import type { GeoBatch, RGB, V3 } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import { Frame, Lot, detail, pad, parapet, pitchedRoof } from '../kit.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  RED_BEACON,
  WARM_LIT,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  emitStrut,
  lotMetrics,
  rectRing,
  regularRing,
} from './shared.ts';
import type { LotMetrics, Pt2 } from './shared.ts';
import { bays, floors, on, panel } from './dressing.ts';
import type { Face, Floor } from './dressing.ts';
import type { WorldStyleBuilderEntry } from '../worldStyles.ts';

// ------------------------------------------------------------------ PALETTE (saturated but harmonious)

const PINK = rgb('#d94a7c');
const MAGENTA = rgb('#b02e72');
const MARIGOLD = rgb('#f0b43a');
const COBALT = rgb('#2a52b2');
const AZURE = rgb('#3f84d0');
const TURQ = rgb('#27a8a0');
const AQUA = rgb('#7fcfc4');
const MINT = rgb('#9bd7b8');
const LIME = rgb('#9ac644');
const CORAL = rgb('#e9694c');
const PEACH = rgb('#f0b090');
const TERRA = rgb('#c2603c');
const TILE_RED = rgb('#b9532f');
const ADOBE = rgb('#cc9566');
const ADOBE_DK = rgb('#9c6340');
const WHITE = rgb('#f5efe0');
const CREAM = rgb('#ecdcb8');
const STONE = rgb('#dcd2ba');
const STONE_DK = rgb('#ab9f88');
const SAND = rgb('#d9c49a');
const PAVER = rgb('#c9bea4');
const IRON = rgb('#363c46');
const WOOD = rgb('#8a5a34');
const WOOD_DK = rgb('#6a4126');
const BRICK = rgb('#b24f3c');
const GLASS = rgb('#557893');
const GLASS_TEAL = rgb('#4b8f94');
const GLASS_BLUE = rgb('#4f86b6');
const GLASS_DEEP = rgb('#3c6a8c');
const GLASS_BRONZE = rgb('#7a7468');
const GOLD = rgb('#e4bd52');
const LEAF = rgb('#3f8a45');
const LEAF_DK = rgb('#2c6a3a');
const PALM_TRUNK = rgb('#8a6a48');
const CONCRETE = rgb('#c2bcae');
const TAR = rgb('#6a665f');
const CONCRETE_DK = rgb('#8f897d');
const SILVER = rgb('#b4bcc6');
const ZINC = rgb('#9fb2c2');
const RED = rgb('#d03a2e');
const TAXI_GREEN = rgb('#3fae5a');
const COPPER = rgb('#5fa68c');
const NEON_PINK = rgb('#ff4fa0');
const NEON_CYAN = rgb('#4fe0ff');
const NEON_GOLD = rgb('#ffcf4f');
const TALAVERA: readonly RGB[] = [COBALT, WHITE, rgb('#f0c33c'), WHITE];
const FLAGS: readonly RGB[] = [PINK, MARIGOLD, TURQ, CORAL, COBALT, LIME, MAGENTA, WHITE];


// ------------------------------------------------------------------ CONTEXT + SHARED HELPERS

interface Ctx {
  lot: Lot;
  f: Frame;
  m: LotMetrics;
  hu: number;
  hv: number;
  /** Half extents of the main footprint (leaves room for eaves and a kerb). */
  bw: number;
  bd: number;
  /** Height scale: 1x1 = 1, 2x2 = 1.12, 3x3 = 1.24 (keeps D1/D2/D3 height bands at the common 2x2 size). */
  hs: number;
  on: boolean;
  boarded: boolean;
  wc: (c: RGB) => RGB;
  seed: number;
}

function ctx(lot: Lot): Ctx {
  const m = lotMetrics(lot);
  const size = Math.max(lot.w, lot.h);
  return {
    lot,
    f: lot.f,
    m,
    hu: lot.hu,
    hv: lot.hv,
    bw: lot.hu - 0.08,
    bd: lot.hv - 0.08,
    hs: size >= 3 ? 1.24 : size >= 2 ? 1.12 : 1,
    on: m.on,
    boarded: m.boarded,
    wc: m.wc,
    seed: m.seed,
  };
}

/** Paved lot pad; everything else stands on its top (y = 0.01). */
function ground(c: Ctx, col: RGB): void {
  pad(c.f, -c.hu + 0.025, -c.hv + 0.025, c.hu - 0.025, c.hv - 0.025, col, 0, 0.01);
}

/** Raised forecourt / courtyard slab (top at 0.016). */
function court(c: Ctx, u0: number, v0: number, u1: number, v1: number, col: RGB): void {
  pad(c.f, u0, v0, u1, v1, col, 0.01, 0.006);
}

function rr(cu: number, cv: number, hw: number, hd: number): Pt2[] {
  return rectRing(cu - hw, cv - hd, cu + hw, cv + hd);
}

/** Rectangle with optional chamfered corners [front-right, back-right, back-left, front-left] (clockwise from +u,+v). */
function ringCut(cu: number, cv: number, hw: number, hd: number, cuts: readonly [number, number, number, number]): Pt2[] {
  const x0 = cu - hw, x1 = cu + hw, z0 = cv - hd, z1 = cv + hd;
  const [a, b, d, e] = cuts;
  const pts: Pt2[] = [];
  if (a > 0) pts.push([x1 - a, z1], [x1, z1 - a]); else pts.push([x1, z1]);
  if (b > 0) pts.push([x1, z0 + b], [x1 - b, z0]); else pts.push([x1, z0]);
  if (d > 0) pts.push([x0 + d, z0], [x0, z0 + d]); else pts.push([x0, z0]);
  if (e > 0) pts.push([x0, z1 - e], [x0 + e, z1]); else pts.push([x0, z1]);
  return pts;
}

/**
 * Half-mullion share of a bay on Latin Colonial masonry. The default 0.30 leaves a window 40% of its bay, and a night
 * measurement put five tall designs at 0.09 to 0.15 lit wall share; 0.18 gives a window 64% of the bay.
 */
const LATIN_MULL = 0.18;

interface StackOpts {
  office?: boolean;
  masonry?: boolean;
  salt?: number;
}

/** Windowed wall stack (spandrel + mullioned panes); returns the roof lid height. Lit panes only when powered. */
function stack(c: Ctx, ring: (t: number) => Pt2[], y: number, h: number, bands: number, wall: RGB, glass: RGB, lit: RGB, top: RGB, o: StackOpts = {}): number {
  return emitCurtainRingStack(c.f, ring, y, h, bands, c.wc(wall), glass, lit, c.on, c.seed + (o.salt ?? 0), c.wc(top), o.office ?? false, o.masonry ?? true, (o.masonry ?? true) ? LATIN_MULL : undefined);
}

/** Flat roof with a parapet and a coloured roof field. `y` = lid height. */
function roofDeck(c: Ctx, cu: number, cv: number, hw: number, hd: number, y: number, trim: RGB, field: RGB, ph = 0.022): void {
  const { f } = c;
  parapet(f, cu - hw, cv - hd, cu + hw, cv + hd, y, ph, 0.016, c.wc(trim));
  if (hw > 0.05 && hd > 0.05) f.flat(f.b.s, cu - hw + 0.02, cv - hd + 0.02, cu + hw - 0.02, cv + hd - 0.02, y + 0.003, c.wc(field));
}

/** Front (+v) wall and right (+u) wall of a block centred at (cu, cv); `off` shifts tangents (t = u on front, t = -v on right). */
interface Wall {
  face: Face;
  off: number;
}

function walls(cu: number, cv: number, hw: number, hd: number): [Wall, Wall] {
  return [
    { face: { side: 0, plane: cv + hd, half: hw }, off: cu },
    { face: { side: 1, plane: cu + hw, half: hd }, off: -cv },
  ];
}

function bandRows(y: number, h: number, bands: number): Floor[] {
  return floors(y, h, bands);
}

/** Painted dado / zocalo band along a wall. */
function dado(c: Ctx, w: Wall, y0: number, y1: number, col: RGB): void {
  panel(c.f, w.face, w.off - w.face.half + 0.012, w.off + w.face.half - 0.012, y0, y1, c.wc(col), 0.0035);
}

/** Pair of open shutters beside the windows of the given floors. */
function shutterSet(c: Ctx, w: Wall, rows: readonly Floor[], col: RGB, every = 1): void {
  const bs = bays(w.face.half);
  detail(c.f, () => {
    for (const row of rows) {
      bs.forEach((b, i) => {
        if (i % every !== 0) return;
        const sw = Math.max(0.008, Math.min(0.018, b.gap * 0.36, b.w * 0.36));
        panel(c.f, w.face, w.off + b.t - b.w / 2 - sw, w.off + b.t - b.w / 2 - 0.001, row.y, row.y + row.h, col);
        panel(c.f, w.face, w.off + b.t + b.w / 2 + 0.001, w.off + b.t + b.w / 2 + sw, row.y, row.y + row.h, col);
      });
    }
  });
}

/** Louvred persianas closed over the windows: base colour with darker slats. */
function louvres(c: Ctx, w: Wall, rows: readonly Floor[], col: RGB, every = 1): void {
  const bs = bays(w.face.half);
  detail(c.f, () => {
    for (const row of rows) {
      bs.forEach((b, i) => {
        if (i % every !== 0) return;
        const t0 = w.off + b.t - b.w * 0.56;
        const t1 = w.off + b.t + b.w * 0.56;
        panel(c.f, w.face, t0, t1, row.y - 0.002, row.y + row.h + 0.004, col, 0.0034);
        for (let k = 1; k <= 3; k++) {
          const yy = row.y + (row.h * k) / 4;
          panel(c.f, w.face, t0, t1, yy, yy + 0.0045, shade(col, 0.66), 0.0052);
        }
      });
    }
  });
}

/** Wrought-iron balcony in front of every `every`-th window of the given floors. */
function ironBalconies(c: Ctx, w: Wall, rows: readonly Floor[], every: number, slab: RGB, rail: RGB = IRON, depth = 0.034, wide = 1.15): void {
  const bs = bays(w.face.half);
  detail(c.f, () => {
    for (const row of rows) {
      bs.forEach((b, i) => {
        if (i % every !== 0) return;
        const t0 = w.off + b.t - (b.w * wide) / 2;
        const t1 = w.off + b.t + (b.w * wide) / 2;
        const y = row.y - 0.012;
        c.f.quad(c.f.b.s, on(w.face, t0, y + 0.01, depth), on(w.face, t1, y + 0.01, depth), on(w.face, t1, y + 0.01, 0.0), on(w.face, t0, y + 0.01, 0.0), slab);
        panel(c.f, w.face, t0, t1, y - 0.002, y + 0.01, shade(slab, 0.8), depth);
        panel(c.f, w.face, t0, t1, y + 0.03, y + 0.037, rail, depth - 0.002);
        const n = Math.max(2, Math.round((t1 - t0) / 0.014));
        for (let k = 0; k <= n; k++) {
          const tp = t0 + 0.002 + ((t1 - t0 - 0.008) * k) / n;
          panel(c.f, w.face, tp, tp + 0.0045, y + 0.01, y + 0.03, rail, depth - 0.0035);
        }
      });
    }
  });
}

/** Wrought-iron Juliet balcony (shallow iron guard rail and bracket sill) on selected windows. */
function julietBalconies(c: Ctx, w: Wall, rows: readonly Floor[], every: number, rail: RGB = IRON): void {
  const bs = bays(w.face.half);
  detail(c.f, () => {
    for (const row of rows) {
      bs.forEach((b, i) => {
        if (i % every !== 0) return;
        const t0 = w.off + b.t - b.w * 0.56;
        const t1 = w.off + b.t + b.w * 0.56;
        const y = row.y;
        const d = 0.018;
        panel(c.f, w.face, t0, t1, y - 0.004, y + 0.004, rail, d);
        panel(c.f, w.face, t0, t1, y + 0.022, y + 0.027, rail, d);
        const n = Math.max(2, Math.round((t1 - t0) / 0.014));
        for (let k = 0; k <= n; k++) {
          const tp = t0 + 0.002 + ((t1 - t0 - 0.006) * k) / n;
          panel(c.f, w.face, tp, tp + 0.004, y + 0.004, y + 0.022, rail, d - 0.002);
        }
      });
    }
  });
}

/** Colourful stucco window trim frames (sills, lintels and side jambs) on selected windows (near only). */
function stuccoFrames(c: Ctx, w: Wall, rows: readonly Floor[], col: RGB, every = 1): void {
  const bs = bays(w.face.half);
  const tc = c.wc(col);
  detail(c.f, () => {
    for (const row of rows) {
      bs.forEach((b, i) => {
        if (i % every !== 0) return;
        const t0 = w.off + b.t - b.w * 0.54;
        const t1 = w.off + b.t + b.w * 0.54;
        const jw = Math.min(0.008, b.w * 0.14);
        panel(c.f, w.face, t0 - jw, t1 + jw, row.y + row.h, row.y + row.h + 0.008, tc, 0.0015);
        panel(c.f, w.face, t0 - jw, t1 + jw, row.y - 0.007, row.y, shade(tc, 0.92), 0.0016);
        panel(c.f, w.face, t0 - jw, t0, row.y, row.y + row.h, tc, 0.0015);
        panel(c.f, w.face, t1, t1 + jw, row.y, row.y + row.h, tc, 0.0015);
      });
    }
  });
}

/** Terracotta barrel-tile eave band along the street & side eaves (near only). */
function tileEaveBand(c: Ctx, cu: number, cv: number, hw: number, hd: number, y: number, col: RGB = TILE_RED, ov = 0.024): void {
  detail(c.f, () => {
    const tc = c.wc(col);
    const dk = shade(tc, 0.8);
    const nU = Math.max(4, Math.round((hw * 2) / 0.045));
    for (let i = 0; i < nU; i++) {
      const u = cu - hw + ((hw * 2) * (i + 0.5)) / nU;
      c.f.box(c.f.b.s, u, y - 0.016, cv + hd + ov * 0.5 + 0.002, 0.022, 0.008, ov, i % 2 === 0 ? tc : dk, { top: tc });
    }
    const nV = Math.max(3, Math.round((hd * 2) / 0.045));
    for (let i = 0; i < nV; i++) {
      const v = cv - hd + ((hd * 2) * (i + 0.5)) / nV;
      c.f.box(c.f.b.s, cu + hw + ov * 0.5 + 0.002, y - 0.016, v, ov, 0.008, 0.022, i % 2 === 0 ? tc : dk, { top: tc });
    }
  });
}

/** Round-headed opening (rectangle + half disc) painted on a wall. */
function archPanel(f: Frame, face: Face, t: number, y: number, halfW: number, rect: number, col: RGB, out = 0.004, e = 0, bat?: GeoBatch): void {
  detail(f, () => {
    const b = bat ?? f.b.s;
    f.quad(b, on(face, t - halfW, y, out), on(face, t + halfW, y, out), on(face, t + halfW, y + rect, out), on(face, t - halfW, y + rect, out), col, e);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const a0 = Math.PI * (i / n);
      const a1 = Math.PI * ((i + 1) / n);
      f.tri(
        b,
        on(face, t, y + rect, out),
        on(face, t + Math.cos(a0) * halfW, y + rect + Math.sin(a0) * halfW, out),
        on(face, t + Math.cos(a1) * halfW, y + rect + Math.sin(a1) * halfW, out),
        col,
        e
      );
    }
  });
}

/** Painted door in a pale arched frame. */
function archDoor(c: Ctx, w: Wall, t: number, y: number, halfW: number, rect: number, col: RGB, frame: RGB = WHITE): void {
  archPanel(c.f, w.face, w.off + t, y, halfW + 0.012, rect + 0.006, frame, 0.0042);
  archPanel(c.f, w.face, w.off + t, y, halfW, rect, col, 0.0062);
  // lit fanlight (residential band): glass by day, a warm doorway glow at night
  archPanel(c.f, w.face, w.off + t, y + rect * 0.42, halfW * 0.55, rect * 0.34, dayGlassTint(GLASS, WARM_LIT, c.on, 0.15), 0.0085, c.on ? 0.68 : 0, c.f.b.g);
}

/** Papel picado / laundry bunting between two points at height `y` (double-sided triangles). */
function bunting(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, n: number, cols: readonly RGB[], seed = 0, size = 0.024, sag = 0.012): void {
  detail(f, () => {
    const du = u1 - u0, dv = v1 - v0;
    const len = Math.hypot(du, dv) || 1;
    const tu = du / len, tv = dv / len;
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5) / n;
      const yy = y - sag * 4 * s * (1 - s);
      const pu = u0 + du * s, pv = v0 + dv * s;
      const a: V3 = [pu - (tu * size) / 2, yy, pv - (tv * size) / 2];
      const b: V3 = [pu + (tu * size) / 2, yy, pv + (tv * size) / 2];
      const t: V3 = [pu, yy - size * 1.05, pv];
      const col = cols[(seed + i) % cols.length];
      f.tri(f.b.s, a, b, t, col);
      f.tri(f.b.s, b, a, t, shade(col, 0.85));
    }
  });
}

/** Palm tree. */
function palm(f: Frame, u: number, v: number, h = 0.16, y = 0.01): void {
  detail(f, () => {
    f.cyl(f.b.s, u, y, v, 0.011, h, PALM_TRUNK, 5, 0.007);
    const yt = y + h;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const dx = Math.cos(a), dz = Math.sin(a);
      const L = 0.08;
      const T: V3 = [u, yt, v];
      const M1: V3 = [u + dx * L * 0.5 - dz * 0.02, yt + 0.016, v + dz * L * 0.5 + dx * 0.02];
      const M2: V3 = [u + dx * L * 0.5 + dz * 0.02, yt + 0.016, v + dz * L * 0.5 - dx * 0.02];
      const tip: V3 = [u + dx * L, yt - 0.014, v + dz * L];
      f.quad(f.b.s, T, M1, tip, M2, LEAF);
      f.quad(f.b.s, T, M2, tip, M1, LEAF_DK);
    }
  });
}

/** Columnar cactus with two arms. */
function cactus(f: Frame, u: number, v: number, h = 0.09, y = 0.01): void {
  detail(f, () => {
    const col = rgb('#4c9a52');
    f.box(f.b.s, u, y, v, 0.02, h, 0.02, col, { top: shade(col, 1.15) });
    f.box(f.b.s, u - 0.026, y + h * 0.35, v, 0.03, 0.014, 0.014, col);
    f.box(f.b.s, u - 0.036, y + h * 0.35, v, 0.014, h * 0.32, 0.014, col, { top: shade(col, 1.15) });
    f.box(f.b.s, u + 0.026, y + h * 0.5, v, 0.03, 0.014, 0.014, col);
    f.box(f.b.s, u + 0.036, y + h * 0.5, v, 0.014, h * 0.28, 0.014, col, { top: shade(col, 1.15) });
  });
}

/** Maguey / agave rosette. */
function agave(f: Frame, u: number, v: number, r = 0.04, y = 0.01): void {
  detail(f, () => {
    const col = rgb('#5d9a78');
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const dx = Math.cos(a), dz = Math.sin(a);
      const base1: V3 = [u - dz * 0.008, y + 0.01, v + dx * 0.008];
      const base2: V3 = [u + dz * 0.008, y + 0.01, v - dx * 0.008];
      const tip: V3 = [u + dx * r, y + r * 0.9, v + dz * r];
      f.tri(f.b.s, base1, base2, tip, i % 2 === 0 ? col : shade(col, 0.85));
      f.tri(f.b.s, base2, base1, tip, shade(col, 0.7));
    }
  });
}

/** Green-and-white Mexico City taxi (beetle silhouette) at the kerb. */
function taxi(f: Frame, u: number, v: number, alongU = true, col: RGB = TAXI_GREEN): void {
  detail(f, () => {
    const L = 0.075, W = 0.036;
    f.box(f.b.m, u, 0.012, v, alongU ? L : W, 0.02, alongU ? W : L, col, { top: WHITE });
    f.box(f.b.g, u, 0.032, v, alongU ? L * 0.5 : W * 0.9, 0.014, alongU ? W * 0.9 : L * 0.5, GLASS_DEEP, { top: WHITE });
  });
}

/** Pastel 1950s American car (Havana). */
function oldCar(f: Frame, u: number, v: number, col: RGB, alongU = true): void {
  detail(f, () => {
    const L = 0.1, W = 0.04;
    f.box(f.b.m, u, 0.012, v, alongU ? L : W, 0.02, alongU ? W : L, col, { top: shade(col, 1.08) });
    f.box(f.b.g, u + (alongU ? -0.004 : 0), 0.032, v + (alongU ? 0 : -0.004), alongU ? L * 0.46 : W * 0.88, 0.016, alongU ? W * 0.88 : L * 0.46, GLASS_DEEP, { top: WHITE });
    f.box(f.b.m, u + (alongU ? -L * 0.46 : 0), 0.028, v + (alongU ? 0 : -L * 0.46), alongU ? 0.012 : W + 0.01, 0.014, alongU ? W + 0.01 : 0.012, shade(col, 0.88));
  });
}

/** Street lamp whose lantern glows only when the lot is powered. */
function lampAt(c: Ctx, u: number, v: number, h = 0.12): void {
  const { f } = c;
  detail(f, () => {
    f.box(f.b.s, u, 0.01, v, 0.009, h, 0.009, IRON);
    f.box(c.on ? f.b.e : f.b.s, u, 0.01 + h, v, 0.022, 0.022, 0.022, c.on ? rgb('#ffdc8c') : WHITE, { e: c.on ? 2.7 : 0 });
  });
}

/** Planting box with a clipped shrub. */
function planterBox(f: Frame, u: number, v: number, col: RGB, r = 0.034): void {
  detail(f, () => {
    f.box(f.b.s, u, 0.01, v, r * 2.3, 0.024, r * 2.3, col, { top: WHITE });
    f.box(f.b.s, u, 0.034, v, r * 1.6, r * 1.3, r * 1.6, LEAF, { top: shade(LEAF, 1.2) });
  });
}

/** Colourful Talavera tile dado: a chequerboard strip along a wall. */
function talaveraStrip(f: Frame, face: Face, t0: number, t1: number, y: number, tileH: number, off = 0): void {
  detail(f, () => {
    const n = Math.max(2, Math.round((t1 - t0) / tileH));
    const step = (t1 - t0) / n;
    for (let i = 0; i < n; i++) {
      panel(f, face, t0 + i * step, t0 + (i + 1) * step - 0.001, y, y + tileH - 0.001, TALAVERA[(i + off) % TALAVERA.length], 0.0035);
    }
  });
}

/**
 * Tiled (Talavera / Puebla) dome: concentric bands alternate colour, ending in a lantern and finial.
 * Returns the top height.
 */
function tiledDome(c: Ctx, u: number, v: number, y: number, r: number, h: number, colA: RGB, colB: RGB, seg = 10, rings = 5): number {
  const { f } = c;
  const prof = (i: number): number => Math.cos((i / rings) * Math.PI * 0.46) * r;
  for (let i = 0; i < rings; i++) {
    const y0 = y + h * Math.sin((i / rings) * Math.PI * 0.46);
    const y1 = y + h * Math.sin(((i + 1) / rings) * Math.PI * 0.46);
    const rb = prof(i);
    const rt = prof(i + 1);
    emitLoft(f, f.b.s, regularRing(seg, rb, rb, 0, u, v), regularRing(seg, rt, rt, 0, u, v), y0, y1, c.wc(i % 2 === 0 ? colA : colB), c.wc(colA), 0, i === rings - 1);
  }
  const top = y + h * Math.sin(Math.PI * 0.46);
  f.cyl(f.b.s, u, top + 0.001, v, r * 0.16, r * 0.22, WHITE, 6, r * 0.14);
  f.cyl(f.b.m, u, top + r * 0.22, v, 0.004, r * 0.3, GOLD, 4, 0.002);
  return top + r * 0.52;
}

/** Plain pitched hip roof of clay tile over a rectangle. Returns the ridge height. */
function tileRoof(c: Ctx, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB = TILE_RED, kind: 'hip' | 'gable' = 'hip', ov = 0.022, ridgeU?: boolean): number {
  return pitchedRoof(c.f, u0, v0, u1, v1, y, h, c.wc(col), { kind, overhang: ov, trim: c.wc(shade(col, 0.8)), ridgeU });
}

/** Free-standing near-only box helper. */
function blk(f: Frame, u: number, y: number, v: number, su: number, sy: number, sv: number, col: RGB, top?: RGB): void {
  detail(f, () => f.box(f.b.s, u, y, v, su, sy, sv, col, top ? { top } : {}));
}

/** Round water tank on the roof (tinaco). */
function tinaco(f: Frame, u: number, y: number, v: number, r = 0.03): void {
  detail(f, () => {
    f.box(f.b.s, u, y, v, r * 1.8, 0.012, r * 1.8, CONCRETE_DK);
    f.cyl(f.b.s, u, y + 0.012, v, r, r * 1.6, rgb('#6d7f90'), 8, r * 0.88, rgb('#8ea0b0'));
  });
}

/** Street furniture at the foot of a tower: paving, lamps, palms and a taxi; scaled to the lot. */
function towerStreet(c: Ctx, taxiCol: RGB = TAXI_GREEN): void {
  if (c.boarded) return;
  const { f, hu, hv } = c;
  lampAt(c, hu - 0.07, hv - 0.05, 0.13);
  lampAt(c, -hu + 0.07, hv - 0.05, 0.13);
  if (hu < 0.9) return;
  court(c, -hu + 0.05, hv - 0.2, hu - 0.05, hv - 0.04, PAVER);
  palm(f, -hu * 0.55, hv - 0.1, 0.17, 0.016);
  palm(f, hu * 0.55, hv - 0.1, 0.19, 0.016);
  planterBox(f, -hu + 0.12, hv - 0.11, WHITE, 0.034);
  planterBox(f, hu - 0.12, hv - 0.11, WHITE, 0.034);
  taxi(f, hu * 0.12, hv - 0.06, true, taxiCol);
}

/** Antenna mast with alternating bands (aviation red/white by default). Returns the tip height. */
function bandedMast(c: Ctx, u: number, v: number, y: number, h: number, a: RGB = RED, b: RGB = WHITE, segs = 5, r = 0.012): number {
  const { f } = c;
  const hs = h / segs;
  for (let i = 0; i < segs; i++) {
    const rr0 = r * (1 - (i / segs) * 0.55);
    const rr1 = r * (1 - ((i + 1) / segs) * 0.55);
    f.cyl(f.b.m, u, y + i * hs, v, rr0, hs, i % 2 === 0 ? a : b, 6, rr1);
  }
  emitSpireBeacon(f, u, v, y + h, r * 0.5, 0.05, c.on, RED_BEACON);
  return y + h + 0.05;
}

/** Heliport / roof plant pad on a tower roof: bright disc-free square with an H mark, near-only. */
function roofH(c: Ctx, cu: number, cv: number, size: number, y: number): void {
  detail(c.f, () => {
    c.f.flat(c.f.b.s, cu - size, cv - size, cu + size, cv + size, y + 0.004, rgb('#d8ddd8'));
    c.f.flat(c.f.b.s, cu - size * 0.5, cv - size * 0.62, cu - size * 0.3, cv + size * 0.62, y + 0.0055, RED);
    c.f.flat(c.f.b.s, cu + size * 0.3, cv - size * 0.62, cu + size * 0.5, cv + size * 0.62, y + 0.0055, RED);
    c.f.flat(c.f.b.s, cu - size * 0.3, cv - size * 0.1, cu + size * 0.3, cv + size * 0.1, y + 0.0055, RED);
  });
}

/** Lit glass shopfront band across a wall (powered: warm glow; dark: plain pane). */
function shopGlass(c: Ctx, face: Face, t0: number, t1: number, y0: number, y1: number, off = 0.004, tint: RGB = AMBER_LIT): void {
  const col = dayGlassTint(GLASS_DEEP, tint, c.on, 0.16);
  panel(c.f, face, t0, t1, y0, y1, col, off, c.on ? 0.62 : 0, c.f.b.g);
}

/** Neon sign board on a wall (steady neon band 0.9-2.0, only when powered). */
function neonBoard(c: Ctx, face: Face, t0: number, t1: number, y0: number, y1: number, board: RGB, neon: RGB, e = 1.3): void {
  const { f } = c;
  panel(f, face, t0, t1, y0, y1, board, 0.0045);
  if (!c.on) return;
  const n = Math.max(2, Math.round((t1 - t0) / 0.034));
  const step = (t1 - t0) / n;
  for (let i = 0; i < n; i++) {
    if ((i + c.seed) % 3 === 2) continue;
    const ya = y0 + (y1 - y0) * 0.22;
    const yb = y1 - (y1 - y0) * 0.22;
    panel(f, face, t0 + i * step + step * 0.2, t0 + (i + 1) * step - step * 0.2, ya, yb, neon, 0.0066, e, f.b.e);
  }
}

/** Small near-only foliage ball. */
function shrub(f: Frame, u: number, y: number, v: number, r: number, col: RGB = LEAF): void {
  detail(f, () => f.ellipsoid(f.b.s, u, y + r * 0.7, v, r, r * 0.75, r, col, 6, 3));
}

/** Pole with a lantern. */
function pole(f: Frame, u: number, v: number, h: number, col: RGB = WOOD_DK): void {
  detail(f, () => f.box(f.b.s, u, 0.01, v, 0.008, h, 0.008, col));
}

/** Striped market tarp: two sloped halves with stripes running down the slope. */
function tarp(f: Frame, u0: number, u1: number, v0: number, v1: number, y: number, rise: number, colA: RGB, colB: RGB): void {
  const n = Math.max(2, Math.round((u1 - u0) / 0.045));
  const step = (u1 - u0) / n;
  const vm = (v0 + v1) / 2;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * step;
    const b = a + step;
    const col = i % 2 === 0 ? colA : colB;
    f.quad(f.b.s, [a, y, v1], [b, y, v1], [b, y + rise, vm], [a, y + rise, vm], col);
    f.quad(f.b.s, [b, y, v0], [a, y, v0], [a, y + rise, vm], [b, y + rise, vm], shade(col, 0.86));
    f.quad(f.b.s, [a, y - 0.011, v1], [b, y - 0.011, v1], [b, y, v1], [a, y, v1], shade(col, 0.8));
  }
  f.tri(f.b.s, [u0, y, v0], [u0, y, v1], [u0, y + rise, vm], shade(colA, 0.8));
  f.tri(f.b.s, [u1, y, v1], [u1, y, v0], [u1, y + rise, vm], shade(colA, 0.8));
}

// ------------------------------------------------------------------ D1: LOW DENSITY (8)

/** Oaxaca: a flat-roofed painted casa behind a marigold garden wall, cactus and agave in the yard (Oaxaca de Juarez vernacular). */
export function buildLatinOaxacaCasa(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, SAND);
  const hw = c.bw * 0.86, hd = c.bd * 0.56, cv = -c.bd * 0.32;
  const y0 = 0.012, h = 0.25 * c.hs;
  const top = stack(c, () => rr(0, cv, hw, hd), y0, h, 2, PINK, GLASS, WARM_LIT, WHITE, { salt: 1 });
  tileRoof(c, -hw, cv - hd, hw, cv + hd, top + 0.002, 0.1 * c.hs, TILE_RED, 'gable', 0.03, false);
  tileEaveBand(c, 0, cv, hw, hd, top + 0.002, TILE_RED, 0.026);
  const [fw, rw] = walls(0, cv, hw, hd);
  const rows = bandRows(y0, h, 2);
  stuccoFrames(c, fw, rows, WHITE, 1);
  julietBalconies(c, fw, rows.slice(1), 2);
  panel(f, fw.face, -hw + 0.012, hw - 0.012, top - 0.026, top - 0.01, COBALT, 0.0035);
  panel(f, rw.face, -hd + 0.012 - cv, hd - 0.012 - cv, top - 0.026, top - 0.01, COBALT, 0.0035);
  court(c, -c.bw * 0.7, cv + hd + 0.01, c.bw * 0.7, c.hv - 0.1, PAVER);
  dado(c, fw, y0, y0 + 0.04, MARIGOLD);
  dado(c, rw, y0, y0 + 0.04, MARIGOLD);
  shutterSet(c, fw, rows, COBALT);
  shutterSet(c, rw, rows, COBALT, 2);
  archDoor(c, fw, 0, y0, 0.03, 0.06, COBALT);
  if (c.boarded) return;
  const wv = c.hv - 0.075;
  for (const s of [-1, 1]) blk(f, (s * (c.bw + 0.09)) / 2, 0.01, wv, c.bw - 0.09, 0.07, 0.026, MARIGOLD, WHITE);
  for (const s of [-1, 1]) blk(f, s * 0.09, 0.01, wv, 0.03, 0.105, 0.03, WHITE, MARIGOLD);
  blk(f, 0, 0.012, wv, 0.15, 0.07, 0.008, COBALT);
  bunting(f, -0.09, wv + 0.02, 0.09, wv + 0.02, 0.1, 5, FLAGS, c.seed);
  cactus(f, -c.bw * 0.5, wv - 0.07, 0.1);
  cactus(f, c.bw * 0.62, wv - 0.09, 0.07);
  agave(f, c.bw * 0.25, wv - 0.08, 0.045);
  planterBox(f, -c.bw * 0.2, wv - 0.04, TERRA, 0.026);
  lampAt(c, c.bw * 0.82, wv - 0.02, 0.12);
}

/** Cartagena de Indias: yellow two-storey casa with a deep timber balcony, clay-tile hip roof and bougainvillea. */
export function buildLatinCartagenaBalconyCasa(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, PAVER);
  const hw = c.bw * 0.82, hd = c.bd * 0.6, cv = -c.bd * 0.14;
  const y0 = 0.012, h = 0.3 * c.hs;
  const top = stack(c, () => rr(0, cv, hw, hd), y0, h, 2, MARIGOLD, GLASS, WARM_LIT, CREAM, { salt: 2 });
  tileRoof(c, -hw, cv - hd, hw, cv + hd, top + 0.002, 0.075 * c.hs, TILE_RED, 'hip', 0.03);
  tileEaveBand(c, 0, cv, hw, hd, top + 0.002, TILE_RED, 0.026);
  const [fw, rw] = walls(0, cv, hw, hd);
  const rows = bandRows(y0, h, 2);
  stuccoFrames(c, fw, rows, WHITE, 1);
  const fv = cv + hd;
  const bdp = 0.07;
  const by = rows[1].y - 0.014;
  f.box(f.b.s, 0, by, fv + bdp / 2, hw * 1.9, 0.014, bdp, c.wc(WOOD), { top: c.wc(shade(WOOD, 1.14)) });
  detail(f, () => {
    const ry = by + 0.014;
    const wood = c.wc(WOOD_DK);
    f.box(f.b.s, 0, ry + 0.046, fv + bdp - 0.005, hw * 1.9, 0.007, 0.008, wood);
    for (const s of [-1, 1]) f.box(f.b.s, s * (hw * 0.95 - 0.004), ry + 0.046, fv + bdp / 2, 0.008, 0.007, bdp, wood);
    const n = Math.max(6, Math.round((hw * 1.8) / 0.05));
    for (let i = 0; i <= n; i++) f.box(f.b.s, -hw * 0.93 + (hw * 1.86 * i) / n, ry, fv + bdp - 0.005, 0.007, 0.046, 0.007, wood);
    for (const s of [-1, 1]) for (let k = 1; k <= 2; k++) f.box(f.b.s, s * (hw * 0.95 - 0.004), ry, fv + (bdp * k) / 3, 0.007, 0.046, 0.007, wood);
  });
  for (const u of [-hw * 0.6, -hw * 0.1, hw * 0.45]) shrub(f, u, by + 0.014, fv + bdp - 0.02, 0.026, MAGENTA);
  shutterSet(c, fw, rows, TURQ);
  shutterSet(c, rw, rows, TURQ, 2);
  dado(c, fw, y0, y0 + 0.035, TURQ);
  archDoor(c, fw, 0, y0, 0.05, 0.05, WOOD_DK, CREAM);
  if (c.boarded) return;
  palm(f, c.bw * 0.78, c.hv - 0.08, 0.2);
  lampAt(c, -c.bw * 0.8, c.hv - 0.06, 0.12);
  planterBox(f, c.bw * 0.2, c.hv - 0.05, TERRA, 0.028);
}

/** Bogota La Candelaria: whitewashed adobe house, green timber trim, clay gable roof, shed porch and a rear adobe outbuilding. */
export function buildLatinAndeanAdobeHouse(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const GREEN = rgb('#2f8a5a');
  ground(c, SAND);
  const hw = c.bw * 0.7, hd = c.bd * 0.42, cv = c.bd * 0.02;
  const y0 = 0.012, h = 0.21 * c.hs;
  const top = stack(c, () => rr(0, cv, hw, hd), y0, h, 2, WHITE, GLASS, WARM_LIT, STONE, { salt: 3 });
  tileRoof(c, -hw, cv - hd, hw, cv + hd, top + 0.002, 0.1 * c.hs, TILE_RED, 'gable', 0.04, true);
  tileEaveBand(c, 0, cv, hw, hd, top + 0.002, TILE_RED, 0.03);
  const [fw, rw] = walls(0, cv, hw, hd);
  const rows = bandRows(y0, h, 2);
  stuccoFrames(c, fw, rows, GREEN, 1);
  julietBalconies(c, fw, rows.slice(1), 2);
  shutterSet(c, fw, rows, GREEN);
  shutterSet(c, rw, rows, GREEN, 2);
  archDoor(c, fw, 0, y0, 0.03, 0.055, GREEN, STONE);
  // shed porch on timber posts
  const fv = cv + hd;
  detail(f, () => {
    for (const s of [-1, 1]) for (const k of [0.45, 1]) f.box(f.b.s, s * hw * 0.8 * k, 0.012, fv + 0.085, 0.012, 0.1, 0.012, c.wc(GREEN));
  });
  f.box(f.b.s, 0, 0.114, fv + 0.045, hw * 1.7, 0.012, 0.09, c.wc(TILE_RED), { top: c.wc(shade(TILE_RED, 1.1)) });
  // rear adobe outbuilding with a shed roof
  const sw = c.bw * 0.34, sd = c.bd * 0.17;
  const su = -c.bw + sw + 0.01, sv = -c.bd + sd + 0.01;
  const stop = stack(c, () => rr(su, sv, sw, sd), y0, 0.14 * c.hs, 2, ADOBE, GLASS, WARM_LIT, ADOBE_DK, { salt: 4 });
  roofDeck(c, su, sv, sw, sd, stop, ADOBE_DK, TILE_RED, 0.016);
  tinaco(f, su, stop + 0.003, sv, 0.022);
  detail(f, () => {
    chimneyBox(f, hw * 0.55, top + 0.04, cv - hd * 0.3);
  });
  if (c.boarded) return;
  for (const s of [-1, 1]) blk(f, (s * (c.bw + 0.1)) / 2, 0.01, c.hv - 0.07, c.bw - 0.1, 0.06, 0.024, WHITE, TILE_RED);
  blk(f, 0, 0.012, c.hv - 0.07, 0.17, 0.065, 0.01, GREEN);
  shrub(f, c.bw * 0.7, 0.01, -c.bd * 0.45 + 0.28, 0.07, LEAF_DK);
  planterBox(f, -c.bw * 0.5, c.hv - 0.1, TERRA, 0.026);
  lampAt(c, c.bw * 0.78, c.hv - 0.05, 0.11);
}

function chimneyBox(f: Frame, u: number, y: number, v: number): void {
  f.box(f.b.s, u, y, v, 0.04, 0.07, 0.034, BRICK, { top: STONE });
  f.box(f.b.s, u, y + 0.07, v, 0.014, 0.02, 0.014, TERRA);
}

/** Havana: mint colonial house with closed green persianas, a columned portal under a balustraded terrace, and a pink 1950s car. */
export function buildLatinHavanaPersianasHouse(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const GREEN = rgb('#2f9a62');
  ground(c, PAVER);
  const hw = c.bw * 0.84, hd = c.bd * 0.5, cv = -c.bd * 0.22;
  const y0 = 0.012, h = 0.26 * c.hs;
  const top = stack(c, () => rr(0, cv, hw, hd), y0, h, 2, MINT, GLASS, WARM_LIT, WHITE, { salt: 5 });
  tileRoof(c, -hw, cv - hd, hw, cv + hd, top + 0.002, 0.08 * c.hs, TILE_RED, 'hip', 0.026);
  tileEaveBand(c, 0, cv, hw, hd, top + 0.002, TILE_RED, 0.022);
  const [fw, rw] = walls(0, cv, hw, hd);
  const rows = bandRows(y0, h, 2);
  stuccoFrames(c, fw, rows, WHITE, 1);
  julietBalconies(c, fw, rows.slice(1), 1);
  louvres(c, fw, rows, GREEN, 2);
  louvres(c, rw, rows, GREEN, 2);
  const fv = cv + hd;
  // portal: columns carrying a flat terrace with a balustrade
  court(c, -hw * 0.92, fv, hw * 0.92, fv + 0.12, STONE);
  const ty = 0.15;
  for (let i = 0; i < 5; i++) f.cyl(f.b.s, -hw * 0.84 + (hw * 1.68 * i) / 4, 0.016, fv + 0.1, 0.014, ty - 0.016, c.wc(WHITE), 8, 0.012, c.wc(WHITE));
  f.box(f.b.s, 0, ty, fv + 0.06, hw * 1.9, 0.014, 0.12, c.wc(WHITE), { top: c.wc(CREAM) });
  detail(f, () => {
    const n = Math.max(6, Math.round((hw * 1.8) / 0.04));
    for (let i = 0; i <= n; i++) f.box(f.b.s, -hw * 0.92 + (hw * 1.84 * i) / n, ty + 0.014, fv + 0.112, 0.008, 0.026, 0.008, c.wc(WHITE));
    f.box(f.b.s, 0, ty + 0.04, fv + 0.112, hw * 1.9, 0.007, 0.012, c.wc(WHITE));
  });
  archDoor(c, fw, 0, y0, 0.03, 0.06, WOOD_DK, WHITE);
  if (c.boarded) return;
  oldCar(f, c.bw * 0.4, c.hv - 0.05, rgb('#ee7a98'), true);
  palm(f, -c.bw * 0.82, c.hv - 0.14, 0.2);
  lampAt(c, c.bw * 0.86, c.hv - 0.1, 0.12);
}

/** Mexico City tianguis: striped tarps over stalls and tables, a mural-fronted back hall and a neon sign. */
export function buildLatinTianguisMarket(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, SAND);
  const big = Math.max(lot.w, lot.h) >= 2;
  const hw = c.bw * 0.92, hd = c.bd * 0.17, cv = -c.bd * 0.8;
  const y0 = 0.012, h = 0.2 * c.hs;
  const top = stack(c, () => rr(0, cv, hw, hd), y0, h, 2, CORAL, GLASS, WARM_LIT, WHITE, { salt: 6 });
  tileRoof(c, -hw, cv - hd, hw, cv + hd, top + 0.002, 0.05 * c.hs, ZINC, 'gable', 0.02, true);
  const hf = { side: 0, plane: cv + hd, half: hw } as const;
  const mural: Array<[number, number, number, number, RGB]> = [
    [-0.86, -0.5, 0.012, 0.075, COBALT],
    [-0.46, -0.1, 0.03, 0.1, MARIGOLD],
    [-0.06, 0.34, 0.012, 0.062, TURQ],
    [0.38, 0.84, 0.026, 0.09, PINK],
  ];
  for (const [a, b, ya, yb, col] of mural) panel(f, hf, hw * a, hw * b, y0 + ya, y0 + yb, col, 0.0045);
  neonBoard(c, hf, -hw * 0.3, hw * 0.3, y0 + 0.11, y0 + 0.15, COBALT, NEON_GOLD, 1.3);
  if (c.boarded) return;
  const rowsN = big ? 3 : 2;
  const colsN = Math.max(2, Math.floor((c.bw * 2) / 0.24));
  const sw = (c.bw * 2 - 0.02 * (colsN - 1)) / colsN;
  const vMin = cv + hd + 0.09;
  const vMax = c.hv - 0.07;
  const sd = (vMax - vMin - 0.07 * (rowsN - 1)) / rowsN;
  for (let r = 0; r < rowsN; r++) {
    const vc = vMin + sd / 2 + r * (sd + 0.07);
    for (let k = 0; k < colsN; k++) {
      const uc = -c.bw + sw / 2 + k * (sw + 0.02);
      const colA = FLAGS[(r * 3 + k * 2 + c.seed) % FLAGS.length];
      const colB = (r + k) % 2 === 0 ? WHITE : FLAGS[(r * 3 + k * 2 + c.seed + 3) % FLAGS.length];
      tarp(f, uc - sw / 2, uc + sw / 2, vc - sd / 2, vc + sd / 2, 0.115, 0.04, c.wc(colA), c.wc(colB));
      detail(f, () => {
        for (const su of [-1, 1]) for (const sv of [-1, 1]) f.box(f.b.s, uc + su * (sw / 2 - 0.008), 0.01, vc + sv * (sd / 2 - 0.008), 0.006, 0.105, 0.006, c.wc(WOOD_DK));
        f.box(f.b.s, uc, 0.01, vc, sw * 0.8, 0.036, sd * 0.4, c.wc(WOOD), { top: c.wc(CREAM) });
        for (let i = 0; i < 3; i++) f.box(f.b.s, uc - sw * 0.25 + i * sw * 0.25, 0.046, vc, 0.024, 0.014, 0.024, FLAGS[(k + i + r * 2) % FLAGS.length]);
      });
    }
  }
  for (let r = 0; r < rowsN - 1; r++) lampAt(c, c.bw * 0.9, vMin + sd + r * (sd + 0.07) + 0.035, 0.14);
  lampAt(c, -c.bw * 0.9, vMax, 0.14);
}

/** Mexico City cantina: teal walls over a Talavera dado, saloon doors, neon blade sign and papel picado on the terrace. */
export function buildLatinCantina(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, PAVER);
  const hw = c.bw * 0.86, hd = c.bd * 0.5, cv = -c.bd * 0.26;
  const y0 = 0.012, h = 0.22 * c.hs;
  const top = stack(c, () => rr(0, cv, hw, hd), y0, h, 2, TURQ, GLASS, AMBER_LIT, CREAM, { salt: 7 });
  tileRoof(c, -hw, cv - hd, hw, cv + hd, top + 0.002, 0.07 * c.hs, TILE_RED, 'gable', 0.03, true);
  tileEaveBand(c, 0, cv, hw, hd, top + 0.002, TILE_RED, 0.024);
  const [fw, rw] = walls(0, cv, hw, hd);
  const rows = bandRows(y0, h, 2);
  stuccoFrames(c, fw, rows.slice(1), CREAM, 1);
  julietBalconies(c, fw, rows.slice(1), 1);
  talaveraStrip(f, fw.face, -hw + 0.012, hw - 0.012, y0, 0.026);
  talaveraStrip(f, rw.face, -hd + 0.012 - cv, hd - 0.012 - cv, y0, 0.026, 1);
  shutterSet(c, fw, rows.slice(1), CORAL);
  const fv = cv + hd;
  // saloon doors
  panel(f, fw.face, -0.034, -0.001, y0 + 0.012, y0 + 0.07, WOOD_DK, 0.0062);
  panel(f, fw.face, 0.001, 0.034, y0 + 0.012, y0 + 0.07, WOOD, 0.0062);
  neonBoard(c, fw.face, -hw * 0.45, hw * 0.45, y0 + 0.08, y0 + 0.118, COBALT, NEON_PINK, 1.3);
  if (c.boarded) return;
  // terrace with tables and string flags
  court(c, -hw * 0.92, fv, hw * 0.92, fv + 0.13, STONE);
  const pu = hw * 0.94;
  pole(f, -pu, fv + 0.12, 0.14);
  pole(f, pu, fv + 0.12, 0.14);
  bunting(f, -pu, fv + 0.12, pu, fv + 0.12, 0.138, Math.max(8, Math.round(hw * 14)), FLAGS, c.seed);
  detail(f, () => {
    for (const u of [-hw * 0.5, 0, hw * 0.5]) {
      f.cyl(f.b.s, u, 0.016, fv + 0.07, 0.022, 0.026, WOOD, 8, 0.024, CREAM);
      for (const d of [-1, 1]) f.cyl(f.b.s, u + d * 0.04, 0.016, fv + 0.07, 0.01, 0.018, RED, 6);
    }
  });
  detail(f, () => {
    f.box(f.b.m, hw * 0.88 - 0.01, y0 + 0.11, fv + 0.006, 0.022, 0.006, 0.012, IRON);
    f.box(c.on ? f.b.e : f.b.s, hw * 0.88, y0 + 0.07, fv + 0.012, 0.014, 0.09, 0.012, c.on ? NEON_PINK : shade(NEON_PINK, 0.65), { e: c.on ? 1.3 : 0 });
  });
  agave(f, -hw * 0.9, c.hv - 0.05, 0.04);
  lampAt(c, hw * 0.9, c.hv - 0.05, 0.12);
}

/** Guanajuato: three pastel houses climbing a hill on stone terraces with a public stair beside them. */
export function buildLatinGuanajuatoHillside(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, STONE_DK);
  const d = (2 * c.bd) / 3 - 0.04;
  const hd = d / 2;
  const tiers: Array<{ cu: number; cv: number; hw: number; p: number; col: RGB; roof: RGB; shut: RGB }> = [
    { cu: 0.02, cv: c.bd - hd, hw: c.bw * 0.86, p: 0, col: MARIGOLD, roof: CORAL, shut: COBALT },
    { cu: -0.04, cv: 0, hw: c.bw * 0.74, p: 0.07, col: CORAL, roof: TURQ, shut: WHITE },
    { cu: 0.06, cv: -c.bd + hd, hw: c.bw * 0.66, p: 0.14, col: TURQ, roof: MARIGOLD, shut: PINK },
  ];
  const y0 = 0.012;
  tiers.forEach((t, i) => {
    const base = y0 + t.p;
    if (t.p > 0) f.rbox(f.b.s, t.cu - t.hw - 0.03, t.cv - hd - 0.02, t.cu + t.hw + 0.03, t.cv + hd + 0.03, 0.01, t.p, c.wc(STONE_DK), { top: c.wc(PAVER) });
    const h = 0.19 * c.hs;
    const top = stack(c, () => rr(t.cu, t.cv, t.hw, hd), base + 0.002, h, 2, t.col, GLASS, WARM_LIT, WHITE, { salt: 8 + i });
    roofDeck(c, t.cu, t.cv, t.hw, hd, top, t.roof, CONCRETE, 0.02);
    const [fw, rw] = walls(t.cu, t.cv, t.hw, hd);
    const rows = bandRows(base + 0.002, h, 2);
    stuccoFrames(c, fw, rows, WHITE, 1);
    julietBalconies(c, fw, rows.slice(1), 2);
    shutterSet(c, fw, rows, t.shut, 1);
    shutterSet(c, rw, rows, t.shut, 2);
    archDoor(c, fw, 0.0, base + 0.002, 0.026, 0.05, t.shut === WHITE ? COBALT : WHITE, WHITE);
    if (i === 0 || i === 2) tinaco(f, t.cu - t.hw * 0.5, top + 0.003, t.cv - hd * 0.3, 0.026);
  });
  if (c.boarded) return;
  // public stair up the right edge
  const steps = 10;
  const sv0 = c.bd - 0.03;
  const sv1 = -c.bd + 0.03;
  const sl = (sv0 - sv1) / steps;
  detail(f, () => {
    for (let k = 0; k < steps; k++) f.box(f.b.s, c.bw - 0.035, 0.01, sv0 - sl * (k + 0.5), 0.07, 0.016 + (0.15 * (k + 1)) / steps, sl * 0.98, c.wc(PAVER), { top: c.wc(STONE) });
  });
  bunting(f, -c.bw * 0.8, c.bd - 0.04, c.bw * 0.5, c.bd - 0.04, 0.17, 8, FLAGS, c.seed);
  lampAt(c, -c.bw * 0.9, c.bd - 0.04, 0.17);
  lampAt(c, c.bw * 0.7, -c.bd * 0.2, 0.22);
}

/** Hacienda: four ochre wings round a fountain court, arcaded inside, with clay roofs and a tiled-dome bell tower. */
export function buildLatinHaciendaCourtyardVilla(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const OCHRE = rgb('#e2ac5c');
  ground(c, SAND);
  const hw = c.bw * 0.96, hd = c.bd * 0.96;
  const t = Math.max(0.11, c.bw * 0.3);
  const y0 = 0.012, h = 0.19 * c.hs;
  const wings: Array<[number, number, number, number]> = [
    [0, hd - t / 2, hw, t / 2],
    [0, -hd + t / 2, hw - t, t / 2],
    [-hw + t / 2, -t / 2, t / 2, hd - t / 2],
    [hw - t / 2, -t / 2, t / 2, hd - t / 2],
  ];
  const tops: number[] = [];
  wings.forEach(([cu, cv, ww, dd], i) => {
    const top = stack(c, () => rr(cu, cv, ww, dd), y0, h, 2, i === 0 ? OCHRE : ADOBE, GLASS, WARM_LIT, STONE, { salt: 12 + i });
    tops.push(top);
    tileRoof(c, cu - ww, cv - dd, cu + ww, cv + dd, top + 0.002, [0.078, 0.05, 0.062, 0.064][i] * c.hs, TILE_RED, 'hip', 0.018);
  });
  const [fw, rw] = walls(0, hd - t / 2, hw, t / 2);
  const fRows = bandRows(y0, h, 2);
  stuccoFrames(c, fw, fRows, WHITE, 1);
  tileEaveBand(c, 0, hd - t / 2, hw, t / 2, tops[0] + 0.002, TILE_RED, 0.016);
  dado(c, fw, y0, y0 + 0.036, TERRA);
  dado(c, rw, y0, y0 + 0.036, TERRA);
  archDoor(c, fw, 0, y0, 0.04, 0.07, WOOD_DK, STONE);
  // court
  const cu0 = -hw + t, cu1 = hw - t, cv0 = -hd + t, cv1 = hd - t;
  court(c, cu0, cv0, cu1, cv1, PAVER);
  // arched courtyard colonnade along the inner walls
  detail(f, () => {
    const colH = 0.12;
    const place = (u: number, v: number): void => f.cyl(f.b.s, u, 0.016, v, 0.009, colH, c.wc(STONE), 6);
    const nU = Math.max(3, Math.round((cu1 - cu0) / 0.11));
    for (let i = 0; i <= nU; i++) {
      const u = cu0 + 0.02 + ((cu1 - cu0 - 0.04) * i) / nU;
      place(u, cv1 - 0.02);
      place(u, cv0 + 0.02);
    }
    f.box(f.b.s, (cu0 + cu1) / 2, 0.016 + colH, cv1 - 0.02, cu1 - cu0 - 0.02, 0.016, 0.022, c.wc(WHITE), { top: c.wc(CREAM) });
    f.box(f.b.s, (cu0 + cu1) / 2, 0.016 + colH, cv0 + 0.02, cu1 - cu0 - 0.02, 0.016, 0.022, c.wc(WHITE), { top: c.wc(CREAM) });
    const nV = Math.max(2, Math.round((cv1 - cv0) / 0.11));
    for (let i = 1; i < nV; i++) {
      const v = cv0 + 0.02 + ((cv1 - cv0 - 0.04) * i) / nV;
      place(cu0 + 0.02, v);
      place(cu1 - 0.02, v);
    }
    f.box(f.b.s, cu0 + 0.02, 0.016 + colH, (cv0 + cv1) / 2, 0.022, 0.016, cv1 - cv0 - 0.02, c.wc(WHITE), { top: c.wc(CREAM) });
    f.box(f.b.s, cu1 - 0.02, 0.016 + colH, (cv0 + cv1) / 2, 0.022, 0.016, cv1 - cv0 - 0.02, c.wc(WHITE), { top: c.wc(CREAM) });
  });
  // fountain
  f.cyl(f.b.s, 0, 0.016, 0, 0.075, 0.03, c.wc(STONE), 12, 0.07, c.wc(AZURE));
  detail(f, () => {
    f.cyl(f.b.s, 0, 0.046, 0, 0.012, 0.045, c.wc(STONE), 6, 0.009);
    f.cyl(f.b.s, 0, 0.091, 0, 0.03, 0.008, c.wc(STONE), 8, 0.026, c.wc(AZURE));
  });
  // bell tower with a Talavera dome at the back-right corner
  const tu = hw - 0.07, tv = -hd + 0.07;
  const tTop = stack(c, () => rr(tu, tv, 0.058, 0.058), y0, 0.34 * c.hs, 3, OCHRE, GLASS, WARM_LIT, STONE, { salt: 17 });
  const dTop = tiledDome(c, tu, tv, tTop + 0.004, 0.058, 0.07, COBALT, TALAVERA[2], 8, 4);
  void dTop;
  if (c.boarded) return;
  detail(f, () => {
    palmAt(f, -hw * 0.38, 0.016, hd * 0.2);
    palmAt(f, hw * 0.38, 0.016, -hd * 0.25);
  });
  lampAt(c, hw - 0.04, c.hv - 0.045, 0.12);
  lampAt(c, -hw + 0.04, c.hv - 0.045, 0.12);
}

function palmAt(f: Frame, u: number, y: number, v: number): void {
  palm(f, u, v, 0.14, y);
}

// ------------------------------------------------------------------ D2: MEDIUM DENSITY (11)

/** Havana: faded aqua apartment block over a street-level portal arcade, iron balconies on every floor. */
export function buildLatinHavanaPortales(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, PAVER);
  const hw = c.bw * 0.92, hd = c.bd * 0.8;
  const y0 = 0.012, gh = 0.12, h = 0.46 * c.hs;
  const gw = hw - 0.07, gd = hd - 0.07;
  f.rbox(f.b.s, -gw, -gd, gw, gd, y0, gh, c.wc(PEACH), { top: c.wc(CREAM) });
  const yu = y0 + gh;
  const top = stack(c, () => rr(0, 0, hw, hd), yu, h, 4, AQUA, GLASS, WARM_LIT, WHITE, { salt: 20 });
  roofDeck(c, 0, 0, hw, hd, top, PEACH, TAR, 0.03);
  f.box(f.b.s, hw * 0.45, top, hd * 0.1, hw * 0.28, 0.07, hd * 0.3, c.wc(PEACH), { top: c.wc(WHITE) });
  detail(f, () => {
    for (let i = 0; i < 5; i++) f.box(f.b.s, -hw * 0.9 + i * hw * 0.2, top + 0.03, hd * 0.8, 0.01, 0.05, 0.01, c.wc(WOOD_DK));
    bunting(f, -hw * 0.9, hd * 0.8, hw * 0.1, hd * 0.8, top + 0.075, 7, FLAGS, c.seed, 0.02, 0.012);
  });
  tinaco(f, -hw * 0.5, top, -hd * 0.3, 0.03);
  tinaco(f, hw * 0.3, top, -hd * 0.45, 0.026);
  const [fw, rw] = walls(0, 0, hw, hd);
  const rows = bandRows(yu, h, 4);
  stuccoFrames(c, fw, rows, WHITE, 1);
  ironBalconies(c, fw, rows, 1, WHITE, IRON, 0.036);
  ironBalconies(c, rw, rows.slice(1), 2, WHITE, IRON, 0.03);
  detail(f, () => {
    const colH = gh - 0.004;
    const n = Math.max(4, Math.round((hw * 2) / 0.17));
    for (let i = 0; i <= n; i++) f.cyl(f.b.s, -hw + 0.03 + ((hw * 2 - 0.06) * i) / n, y0, hd - 0.035, 0.015, colH, c.wc(WHITE), 8);
    const m = Math.max(3, Math.round((hd * 2) / 0.17));
    for (let i = 1; i <= m; i++) f.cyl(f.b.s, hw - 0.035, y0, -hd + 0.03 + ((hd * 2 - 0.06) * i) / m, 0.015, colH, c.wc(WHITE), 8);
  });
  const gf: Face = { side: 0, plane: gd, half: gw };
  const gr: Face = { side: 1, plane: gw, half: gd };
  const shade0 = rgb('#5a3d30');
  for (let i = 0; i < 4; i++) {
    const t = -gw * 0.75 + (gw * 1.5 * i) / 3;
    archPanel(f, gf, t, y0 + 0.004, gw * 0.19, 0.05, c.wc(shade0), 0.004);
  }
  for (let i = 0; i < 3; i++) archPanel(f, gr, -gd * 0.6 + (gd * 1.2 * i) / 2, y0 + 0.004, gd * 0.2, 0.05, c.wc(shade0), 0.004);
  shopGlass(c, gf, -gw * 0.9, gw * 0.9, y0 + 0.014, y0 + 0.04, 0.008);
  shopGlass(c, gr, -gd * 0.9, gd * 0.9, y0 + 0.014, y0 + 0.04, 0.008);
  if (c.boarded) return;
  oldCar(f, -c.bw * 0.4, c.hv - 0.045, rgb('#4fb3d9'), true);
  lampAt(c, c.bw * 0.95, c.hv - 0.05, 0.14);
}

/** Buenos Aires: cream Belle Epoque flats with a slate mansard, dormers, French balconies and a corner rotunda cupola. */
export function buildLatinBelleEpoqueFlats(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const SLATE = rgb('#6c7f98');
  ground(c, PAVER);
  const hw = c.bw * 0.86, hd = c.bd * 0.82;
  const y0 = 0.012, h = 0.46 * c.hs;
  const top = stack(c, () => rr(0, 0, hw, hd), y0, h, 4, CREAM, GLASS, WARM_LIT, STONE, { salt: 21 });
  const mh = 0.1;
  emitLoft(f, f.b.s, rr(0, 0, hw, hd), rr(0, 0, hw * 0.78, hd * 0.78), top + 0.002, top + 0.002 + mh, c.wc(SLATE), c.wc(shade(SLATE, 1.1)), 0, true);
  detail(f, () => {
    const nd = Math.max(2, Math.round(hw / 0.28));
    for (let i = 0; i < nd; i++) {
      const u = -hw * 0.6 + (hw * 1.2 * (i + 0.5)) / nd;
      f.box(f.b.s, u, top + 0.012, hd * 0.9, 0.05, 0.05, 0.034, c.wc(CREAM), { top: c.wc(SLATE) });
    }
  });
  const [fw, rw] = walls(0, 0, hw, hd);
  const rows = bandRows(y0, h, 4);
  stuccoFrames(c, fw, rows, WHITE, 1);
  ironBalconies(c, fw, [rows[1], rows[3]], 1, STONE, IRON, 0.03, 1.5);
  ironBalconies(c, rw, [rows[1]], 2, STONE, IRON, 0.03, 1.3);
  // corner rotunda
  const r = Math.min(0.16, hw * 0.3);
  const cu = hw - r * 0.5, cv = hd - r * 0.5;
  const rt = stack(c, () => regularRing(12, r, r, 0, cu, cv), y0, h * 0.98 + 0.02, 4, STONE, GLASS, WARM_LIT, CREAM, { salt: 22 });
  f.cyl(f.b.s, cu, rt, cv, r * 1.05, 0.02, c.wc(CREAM), 12);
  f.dome(f.b.s, cu, rt + 0.02, cv, r * 0.95, c.wc(SLATE), 12, 4, 1.2);
  emitSpireBeacon(f, cu, cv, rt + 0.02 + r * 1.1, 0.008, 0.06, c.on, GOLD);
  archDoor(c, fw, -hw * 0.35, y0, 0.034, 0.06, WOOD_DK, STONE);
  if (c.boarded) return;
  lampAt(c, -c.bw * 0.9, c.hv - 0.05, 0.14);
  palm(f, -c.bw * 0.45, c.hv - 0.06, 0.15);
}

/** Mexico City Condesa: cream Art Deco flats with a chamfered corner, ribbon windows, round balconies and a neon fin. */
export function buildLatinCondesaDecoFlats(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, PAVER);
  const hw = c.bw * 0.86, hd = c.bd * 0.8;
  const y0 = 0.012, h = 0.42 * c.hs;
  const ring = (): Pt2[] => ringCut(0, 0, hw, hd, [0.16, 0, 0, 0]);
  const top = stack(c, ring, y0, h, 4, CREAM, GLASS_TEAL, WARM_LIT, TURQ, { salt: 23, masonry: false });
  const upper = stack(c, () => ringCut(-hw * 0.12, -hd * 0.1, hw * 0.74, hd * 0.7, [0.12, 0, 0, 0]), top + 0.002, 0.1 * c.hs, 1, WHITE, GLASS_TEAL, WARM_LIT, TURQ, { salt: 24, masonry: false });
  tinaco(f, -hw * 0.5, upper, -hd * 0.3, 0.026);
  const rows = bandRows(y0, h, 4);
  detail(f, () => {
    for (const r of rows) {
      f.box(f.b.s, 0, r.y + r.h + 0.002, hd + 0.01, hw * 1.5, 0.008, 0.022, c.wc(TURQ), { top: c.wc(WHITE) });
      f.box(f.b.s, hw + 0.01, r.y + r.h + 0.002, 0, 0.022, 0.008, hd * 1.5, c.wc(TURQ), { top: c.wc(WHITE) });
    }
    // round balconies at the chamfered corner
    for (const r of rows.slice(1)) {
      f.cyl(f.b.s, hw - 0.04, r.y - 0.012, hd - 0.04, 0.062, 0.012, c.wc(WHITE), 10, 0.062, c.wc(CREAM));
    }
  });
  // vertical Deco fin (steady 2.65 architectural accent)
  f.box(f.b.s, hw - 0.1, upper, hd - 0.1, 0.03, 0.16, 0.03, c.wc(WHITE), { top: c.wc(TURQ) });
  if (c.on) detail(f, () => f.box(f.b.e, hw - 0.1, upper + 0.02, hd - 0.082, 0.014, 0.12, 0.004, NEON_CYAN, { e: 2.65 }));
  archDoor(c, walls(0, 0, hw, hd)[0], -hw * 0.3, y0, 0.032, 0.05, TURQ, WHITE);
  if (c.boarded) return;
  lampAt(c, -c.bw * 0.9, c.hv - 0.05, 0.13);
  planterBox(f, c.bw * 0.1, c.hv - 0.045, WHITE, 0.03);
}

/** Valparaiso (Santiago region): four colourful tiers stepping up a hill, zinc roofs, laundry lines and terraces. */
export function buildLatinValparaisoStack(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, STONE_DK);
  const cols = [COBALT, CORAL, MARIGOLD, TURQ];
  const roofs = [MARIGOLD, TURQ, PINK, ZINC];
  let y = 0.012;
  for (let i = 0; i < 4; i++) {
    const hw = c.bw * (0.9 - i * 0.07);
    const hd = c.bd * (0.5 - i * 0.04);
    const cu = (i % 2 === 0 ? -1 : 1) * 0.04 * i;
    const cv = -c.bd * 0.34 * (i / 3) - c.bd * 0.1 + c.bd * 0.18 * (1 - i / 3);
    const h = 0.15 * c.hs;
    const top = stack(c, () => rr(cu, cv, hw, hd), y, h, 2, cols[i], GLASS, WARM_LIT, roofs[i], { salt: 25 + i });
    const [fw, rw] = walls(cu, cv, hw, hd);
    const rows = bandRows(y, h, 2);
    stuccoFrames(c, fw, rows, WHITE, 2);
    julietBalconies(c, fw, rows.slice(1), 2);
    shutterSet(c, fw, rows, WHITE, 2);
    shutterSet(c, rw, rows, WHITE, 3);
    if (i < 3) {
      parapet(f, cu - hw, cv - hd, cu + hw, cv + hd, top, 0.018, 0.014, c.wc(roofs[i]));
      if (i === 2) tinaco(f, cu + hw * 0.45, top + 0.003, cv - hd * 0.25, 0.024);
      detail(f, () => {
        bunting(f, cu - hw * 0.8, cv + hd * 0.6, cu + hw * 0.3, cv + hd * 0.6, top + 0.07, 6, FLAGS, c.seed + i, 0.02, 0.01);
        pole(f, cu - hw * 0.8, cv + hd * 0.6, 0.07, WOOD_DK);
      });
    } else {
      tileRoof(c, cu - hw, cv - hd, cu + hw, cv + hd, top + 0.002, 0.06, ZINC, 'gable', 0.02, true);
    }
    y = top + 0.002;
  }
  if (c.boarded) return;
  lampAt(c, c.bw * 0.9, c.hv - 0.05, 0.12);
  agave(f, -c.bw * 0.8, c.hv - 0.06, 0.04);
}

/** La Boca, Buenos Aires: a three-colour conventillo of painted sheet metal with timber balconies and a zinc gable. */
export function buildLatinLaBocaConventillo(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, PAVER);
  const hw = c.bw * 0.72, hd = c.bd * 0.74;
  const fl = [COBALT, MARIGOLD, RED];
  let y = 0.012;
  const ys: number[] = [];
  for (let i = 0; i < 3; i++) {
    ys.push(y);
    y = stack(c, () => rr(0, 0, hw, hd), y, 0.17 * c.hs, 2, fl[i], GLASS, WARM_LIT, WHITE, { salt: 30 + i }) + 0.002;
  }
  tileRoof(c, -hw, -hd, hw, hd, y, 0.11 * c.hs, TURQ, 'gable', 0.03, false);
  tileEaveBand(c, 0, 0, hw, hd, y, TURQ, 0.024);
  const [fw] = walls(0, 0, hw, hd);
  stuccoFrames(c, fw, bandRows(ys[0], 0.17 * c.hs, 2), WHITE, 1);
  const wood = c.wc(WOOD);
  for (let i = 1; i < 3; i++) {
    const by = ys[i] + 0.04;
    f.box(f.b.s, 0, by, hd + 0.04, hw * 1.9, 0.014, 0.08, wood, { top: c.wc(shade(WOOD, 1.15)) });
    detail(f, () => {
      f.box(f.b.s, 0, by + 0.014 + 0.04, hd + 0.075, hw * 1.9, 0.007, 0.008, c.wc(WOOD_DK));
      const n = Math.max(6, Math.round((hw * 1.8) / 0.05));
      for (let k = 0; k <= n; k++) f.box(f.b.s, -hw * 0.93 + (hw * 1.86 * k) / n, by + 0.014, hd + 0.075, 0.007, 0.04, 0.007, c.wc(WOOD_DK));
    });
  }
  archDoor(c, fw, 0, 0.012, 0.034, 0.07, WOOD_DK, WHITE);
  const rows = bandRows(ys[0], 0.17 * c.hs, 2);
  shutterSet(c, fw, rows, WHITE, 2);
  if (c.boarded) return;
  bunting(f, -hw, hd + 0.08, hw, hd + 0.08, 0.18, 10, [AZURE, GOLD], c.seed, 0.026, 0.014);
  lampAt(c, hw + 0.06, hd + 0.02, 0.15);
  planterBox(f, -hw - 0.05, c.hv - 0.06, TERRA, 0.028);
}

/** Coyoacan "Casa Azul" style villa: cobalt walls round a courtyard with a stepped stone pyramid and garden. */
export function buildLatinCobaltCourtyardVilla(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, SAND);
  const hw = c.bw * 0.94, hd = c.bd * 0.94;
  const t = Math.max(0.15, c.bw * 0.3);
  const y0 = 0.012, h = 0.3 * c.hs;
  const parts: Array<[number, number, number, number, number]> = [
    [0, hd - t / 2, hw, t / 2, 1],
    [-hw + t / 2, -t / 2, t / 2, hd - t / 2, 0.7],
    [hw - t / 2, -t / 2, t / 2, hd - t / 2, 0.7],
  ];
  parts.forEach(([cu, cv, ww, dd, k], i) => {
    const top = stack(c, () => rr(cu, cv, ww, dd), y0, h * k, 2, COBALT, GLASS, WARM_LIT, MARIGOLD, { salt: 40 + i });
    roofDeck(c, cu, cv, ww, dd, top, WHITE, TERRA, 0.02);
    const [fw, rw] = walls(cu, cv, ww, dd);
    const rows = bandRows(y0, h * k, 2);
    stuccoFrames(c, fw, rows, MARIGOLD, 2);
    shutterSet(c, fw, rows, MARIGOLD, 2);
    shutterSet(c, rw, rows, MARIGOLD, 2);
    dado(c, fw, y0, y0 + 0.035, TERRA);
    if (i === 1) tinaco(f, cu, top + 0.003, cv, 0.024);
  });
  archDoor(c, walls(0, hd - t / 2, hw, t / 2)[0], 0, y0, 0.04, 0.07, MARIGOLD, WHITE);
  const cz0 = -hd + 0.03, cz1 = hd - t;
  court(c, -hw + t, cz0, hw - t, cz1, PAVER);
  // arched courtyard colonnade along the front wing inner wall
  detail(f, () => {
    const colH = 0.13;
    const nC = Math.max(3, Math.round(((hw - t) * 2) / 0.12));
    for (let i = 0; i <= nC; i++) {
      const u = -hw + t + 0.02 + (((hw - t) * 2 - 0.04) * i) / nC;
      f.cyl(f.b.s, u, 0.016, cz1 - 0.02, 0.009, colH, c.wc(WHITE), 6);
    }
    f.box(f.b.s, 0, 0.016 + colH, cz1 - 0.02, (hw - t) * 2 - 0.02, 0.016, 0.022, c.wc(MARIGOLD), { top: c.wc(WHITE) });
  });
  // stepped stone pyramid
  const py = 0.016;
  for (let i = 0; i < 3; i++) {
    const s = 0.18 - i * 0.05;
    f.box(f.b.s, 0, py + i * 0.03, -hd * 0.25, s * 2, 0.03, s * 1.7, c.wc(shade(CONCRETE_DK, 1.15 + i * 0.06)), { top: c.wc(shade(CONCRETE, 1 + i * 0.05)) });
  }
  // back wall
  f.box(f.b.s, 0, 0.01, -hd + 0.03, (hw - t) * 2 - 0.03, 0.1, 0.03, c.wc(COBALT), { top: c.wc(WHITE) });
  if (c.boarded) return;
  cactus(f, -hw * 0.4, hd * 0.25, 0.1, 0.016);
  agave(f, hw * 0.4, hd * 0.2, 0.05, 0.016);
  shrub(f, -hw * 0.45, 0.016, -hd * 0.55, 0.06, LEAF_DK);
  shrub(f, hw * 0.45, 0.016, -hd * 0.6, 0.06, LEAF);
  lampAt(c, hw - 0.04, c.hv - 0.045, 0.12);
}

/** Iron mercado hall: brick walls with cream piers, glazed barrel nave on iron ribs, arched entrance and twin cupolas. */
export function buildLatinIronMercadoHall(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const IRON_GREEN = rgb('#3d8c70');
  ground(c, PAVER);
  const hw = c.bw * 0.94, hd = c.bd * 0.8;
  const y0 = 0.012, h = 0.3 * c.hs;
  const top = stack(c, () => rr(0, 0, hw, hd), y0, h, 2, BRICK, GLASS, AMBER_LIT, STONE, { salt: 50 });
  const nw = hw * 0.72, nd = hd * 0.62;
  const nh = 0.1 * c.hs;
  const ntop = stack(c, () => rr(0, 0, nw, nd), top + 0.002, nh, 2, STONE, GLASS, AMBER_LIT, IRON_GREEN, { salt: 51 });
  const gcol = dayGlassTint(GLASS_TEAL, AMBER_LIT, c.on, 0.15);
  f.barrelU(f.b.g, -nw, nw, -nd, nd, ntop + 0.002, 0.1, gcol, 10, c.on ? 0.19 : 0, shade(STONE, 0.9));
  detail(f, () => {
    const n = Math.max(4, Math.round((nw * 2) / 0.14));
    for (let i = 0; i <= n; i++) {
      const u = -nw + (nw * 2 * i) / n;
      f.box(f.b.m, u, ntop + 0.002, 0, 0.007, 0.1, nd * 2, IRON_GREEN, { top: IRON_GREEN });
    }
  });
  const [fw, rw] = walls(0, 0, hw, hd);
  const rows = bandRows(y0, h, 2);
  shutterSet(c, fw, rows, IRON_GREEN, 2);
  shutterSet(c, rw, rows, IRON_GREEN, 3);
  archPanel(f, fw.face, 0, y0, 0.07, 0.08, c.wc(STONE), 0.0045);
  archPanel(f, fw.face, 0, y0, 0.055, 0.07, c.wc(IRON_GREEN), 0.0062);
  for (const s of [-1, 1]) {
    const u = s * hw * 0.88;
    const cr = Math.min(0.06, hw * 0.1);
    f.cyl(f.b.s, u, top, -hd * 0.7, cr, 0.03, c.wc(STONE), 8);
    f.dome(f.b.s, u, top + 0.03, -hd * 0.7, cr * 0.95, c.wc(COPPER), 8, 3, 1.1);
  }
  if (c.boarded) return;
  awningRow(c, fw, y0 + 0.095);
  lampAt(c, hw * 0.9, c.hv - 0.05, 0.13);
  lampAt(c, -hw * 0.9, c.hv - 0.05, 0.13);
}

/** Striped awning run along a wall (near only). */
function awningRow(c: Ctx, w: Wall, y: number): void {
  const { f } = c;
  detail(f, () => {
    const n = Math.max(4, Math.round(w.face.half * 8));
    const t0 = w.off - w.face.half * 0.9;
    const step = (w.face.half * 1.8) / n;
    for (let i = 0; i < n; i++) {
      const a = t0 + i * step;
      const b = a + step;
      const col = FLAGS[(i + c.seed) % 2 === 0 ? 0 : 7];
      const colB = i % 2 === 0 ? c.wc(PINK) : c.wc(WHITE);
      f.quad(f.b.s, on(w.face, a, y, 0.05), on(w.face, b, y, 0.05), on(w.face, b, y + 0.026, 0.006), on(w.face, a, y + 0.026, 0.006), i % 2 === 0 ? c.wc(col) : colB);
    }
  });
}

/** Mexico City pulqueria: pink mural walls, arched doors, tiled corner dome and a rooftop terrace with pennants. */
export function buildLatinPulqueria(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, PAVER);
  const hw = c.bw * 0.84, hd = c.bd * 0.66, cv = -c.bd * 0.1;
  const y0 = 0.012, h = 0.4 * c.hs;
  const top = stack(c, () => rr(0, cv, hw, hd), y0, h, 3, PINK, GLASS, AMBER_LIT, WHITE, { salt: 60 });
  roofDeck(c, 0, cv, hw, hd, top, COBALT, CONCRETE, 0.026);
  const [fw, rw] = walls(0, cv, hw, hd);
  const rows = bandRows(y0, h, 3);
  stuccoFrames(c, fw, rows.slice(1), WHITE, 1);
  julietBalconies(c, fw, rows.slice(1), 2);
  shutterSet(c, fw, rows.slice(1), COBALT, 1);
  shutterSet(c, rw, rows.slice(1), COBALT, 2);
  tinaco(f, -hw * 0.5, top + 0.003, cv - hd * 0.3, 0.026);
  // mural: sun, maguey leaves and bands
  panel(f, fw.face, -hw * 0.9, hw * 0.9, y0 + 0.004, y0 + 0.04, MARIGOLD, 0.0045);
  panel(f, fw.face, -hw * 0.84, -hw * 0.4, y0 + 0.05, y0 + 0.11, TURQ, 0.0048);
  panel(f, fw.face, hw * 0.4, hw * 0.84, y0 + 0.05, y0 + 0.11, LIME, 0.0048);
  for (const s of [-1, 1]) archPanel(f, fw.face, s * hw * 0.12, y0 + 0.002, 0.04, 0.075, c.wc(WOOD_DK), 0.0062);
  neonBoard(c, fw.face, -hw * 0.5, hw * 0.5, y0 + h * 0.62, y0 + h * 0.62 + 0.045, COBALT, NEON_GOLD, 1.3);
  // corner tiled dome tower
  const tr = 0.075;
  const tu = hw - tr - 0.01, tv = cv + hd - tr - 0.01;
  const tt = stack(c, () => rr(tu, tv, tr, tr), top + 0.002, 0.13 * c.hs, 2, MARIGOLD, GLASS, WARM_LIT, STONE, { salt: 61 });
  tiledDome(c, tu, tv, tt + 0.002, tr * 0.95, 0.075, TURQ, MARIGOLD, 8, 4);
  if (c.boarded) return;
  bunting(f, -hw * 0.9, cv + hd + 0.01, hw * 0.4, cv + hd + 0.01, top + 0.06, 8, FLAGS, c.seed, 0.022, 0.01);
  pole(f, -hw * 0.9, cv + hd + 0.01, top + 0.06 - 0.01, WOOD_DK);
  agave(f, -hw * 0.8, c.hv - 0.06, 0.05);
  lampAt(c, hw * 0.9, c.hv - 0.05, 0.13);
}

/** Palacio de Hierro: cream Beaux-Arts / Art Nouveau department store with a stained-glass atrium dome and a gold-lit sign. */
export function buildLatinPalacioDeHierro(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, PAVER);
  const hw = c.bw * 0.96, hd = c.bd * 0.84;
  const y0 = 0.012, h = 0.5 * c.hs;
  const top = stack(c, () => ringCut(0, 0, hw, hd, [0.1, 0, 0, 0]), y0, h, 5, STONE, GLASS, WARM_LIT, CREAM, { salt: 70 });
  const [fw, rw] = walls(0, 0, hw, hd);
  const rows = bandRows(y0, h, 5);
  ironBalconies(c, fw, [rows[1]], 2, STONE, IRON, 0.026, 1.1);
  dado(c, fw, y0, y0 + 0.04, BRICK);
  // atrium dome of coloured glass
  const r = Math.min(hw, hd) * 0.5;
  f.cyl(f.b.s, 0, top, 0, r * 1.05, 0.03, c.wc(STONE), 14);
  const dome = dayGlassTint(AZURE, WARM_LIT, c.on, 0.15);
  f.dome(f.b.g, 0, top + 0.03, 0, r, dome, 14, 5, 0.85, c.on ? 0.2 : 0);
  detail(f, () => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.box(f.b.m, Math.cos(a) * r * 0.5, top + 0.03 + r * 0.3, Math.sin(a) * r * 0.5, 0.006, 0.006, 0.006, GOLD);
    }
  });
  emitSpireBeacon(f, 0, 0, top + 0.03 + r * 0.85, 0.009, 0.05, c.on, GOLD);
  // gold sign band and awnings
  neonBoard(c, fw.face, -hw * 0.6, hw * 0.6, y0 + h - 0.075, y0 + h - 0.03, BRICK, NEON_GOLD, 1.3);
  awningRow(c, fw, y0 + 0.1);
  archDoor(c, fw, 0, y0, 0.05, 0.05, WOOD_DK, WHITE);
  // corner cupola
  const cr = 0.07;
  f.cyl(f.b.s, hw - 0.08, top, hd - 0.08, cr, 0.05, c.wc(CREAM), 8);
  f.dome(f.b.s, hw - 0.08, top + 0.05, hd - 0.08, cr, c.wc(COPPER), 8, 3, 1.2);
  void rw;
  if (c.boarded) return;
  lampAt(c, hw * 0.9, c.hv - 0.05, 0.14);
  taxi(f, -hw * 0.4, c.hv - 0.05, true);
}

/** Buenos Aires pasaje: two arched pavilions flank a glass-vaulted shopping gallery running front to back. */
export function buildLatinGaleriaArcade(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, PAVER);
  const hw = c.bw * 0.94, hd = c.bd * 0.92;
  const gw = hw * 0.26;
  const y0 = 0.012, h = 0.44 * c.hs;
  const sides: Array<[number, RGB]> = [[-1, CREAM], [1, PEACH]];
  for (const [s, col] of sides) {
    const cu = s * (gw + (hw - gw) / 2);
    const ww = (hw - gw) / 2;
    const top = stack(c, () => rr(cu, 0, ww - 0.004, hd), y0, h, 4, col, GLASS, WARM_LIT, STONE, { salt: 80 + (s > 0 ? 1 : 0) });
    tileRoof(c, cu - ww, -hd, cu + ww, hd, top + 0.002, 0.06, rgb('#6c7f98'), 'hip', 0.016);
    const [fw] = walls(cu, 0, ww - 0.004, hd);
    const rows = bandRows(y0, h, 4);
    ironBalconies(c, fw, [rows[1]], 2, WHITE, IRON, 0.024, 1.05);
  }
  const gcol = dayGlassTint(GLASS_TEAL, WARM_LIT, c.on, 0.15);
  const gy = y0 + 0.24 * c.hs;
  f.rbox(f.b.s, -gw, -hd, gw, hd, y0, gy - y0, c.wc(shade(STONE, 0.92)), { top: c.wc(STONE) });
  f.barrelV(f.b.g, -gw + 0.01, gw - 0.01, -hd + 0.01, hd - 0.01, gy + 0.002, 0.1, gcol, 10, c.on ? 0.19 : 0, shade(STONE, 0.9));
  detail(f, () => {
    const n = Math.max(4, Math.round((hd * 2) / 0.14));
    for (let i = 1; i < n; i++) f.box(f.b.m, 0, gy + 0.002, -hd + (hd * 2 * i) / n, gw * 2 - 0.02, 0.1, 0.006, IRON, { top: IRON });
  });
  // entrance frame and gabled pediment
  const front = { side: 0, plane: hd, half: hw } as const;
  archPanel(f, front, 0, y0, gw * 0.55, 0.09, c.wc(IRON), 0.0045);
  archPanel(f, front, 0, y0, gw * 0.42, 0.08, dayGlassTint(GLASS_DEEP, WARM_LIT, c.on, 0.16), 0.0062, c.on ? 0.5 : 0, f.b.g);
  neonBoard(c, front, -gw * 0.9, gw * 0.9, gy + 0.005, gy + 0.045, COBALT, NEON_GOLD, 1.3);
  if (c.boarded) return;
  awningRow(c, { face: front, off: 0 }, y0 + 0.1);
  lampAt(c, -hw * 0.95, c.hv - 0.05, 0.14);
  lampAt(c, hw * 0.95, c.hv - 0.05, 0.14);
}

/** Beaux-Arts bank: pedimented colonnade on a stepped stylobate with a copper dome and a flag. */
export function buildLatinBeauxArtsBank(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  ground(c, PAVER);
  const hw = c.bw * 0.9, hd = c.bd * 0.74, cv = -c.bd * 0.1;
  const y0 = 0.012, h = 0.42 * c.hs;
  court(c, -hw - 0.02, cv + hd - 0.01, hw + 0.02, c.hv - 0.04, STONE);
  const top = stack(c, () => rr(0, cv, hw, hd), y0 + 0.02, h, 3, STONE, GLASS, WARM_LIT, CREAM, { salt: 90 });
  f.rbox(f.b.s, -hw - 0.012, cv - hd - 0.012, hw + 0.012, cv + hd + 0.012, y0, 0.02, c.wc(shade(STONE, 0.9)), { top: c.wc(CREAM) });
  // colonnade across the front
  const fv = cv + hd;
  const cn = 6;
  const colH = h * 0.78;
  for (let i = 0; i < cn; i++) f.cyl(f.b.s, -hw * 0.78 + (hw * 1.56 * i) / (cn - 1), y0 + 0.02, fv + 0.06, 0.018, colH, c.wc(WHITE), 8, 0.016, c.wc(WHITE));
  f.box(f.b.s, 0, y0 + 0.02 + colH, fv + 0.045, hw * 1.76, 0.03, 0.1, c.wc(WHITE), { top: c.wc(CREAM) });
  f.prismU(f.b.s, -hw * 0.88, hw * 0.88, fv - 0.005, fv + 0.095, y0 + 0.05 + colH, 0.07, c.wc(STONE), c.wc(CREAM));
  // drum and copper dome
  const r = Math.min(hw, hd) * 0.42;
  f.cyl(f.b.s, 0, top, cv - hd * 0.2, r * 1.1, 0.025, c.wc(CREAM), 14);
  f.cyl(f.b.s, 0, top + 0.025, cv - hd * 0.2, r, 0.06, c.wc(STONE), 14);
  f.dome(f.b.s, 0, top + 0.085, cv - hd * 0.2, r, c.wc(COPPER), 14, 5, 1.1);
  emitSpireBeacon(f, 0, cv - hd * 0.2, top + 0.085 + r * 1.05, 0.009, 0.05, c.on, GOLD);
  const [fw] = walls(0, cv, hw, hd);
  archDoor(c, fw, 0, y0 + 0.02, 0.05, 0.08, WOOD_DK, WHITE);
  if (c.boarded) return;
  lampAt(c, -hw - 0.0, c.hv - 0.05, 0.13);
  lampAt(c, hw, c.hv - 0.05, 0.13);
}

// ------------------------------------------------------------------ D3: SKYLINE (16)

/** Half width of a tower shaft: capped so 2x2 and 3x3 lots keep a plaza round the tower. */
function tws(c: Ctx): number {
  return Math.min(c.bw, c.bd, 0.6);
}

const OFFICE = { office: true, masonry: false } as const;

/** Torre Latinoamericana (Mexico City, 1956, ~182 m): tapering stepped steel-and-glass tower with a tall banded mast. */
export function buildLatinTorreLatinoamericana(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const pw = Math.min(c.bw, s * 1.5), pd = Math.min(c.bd, s * 1.3);
  const y1 = stack(c, () => rr(0, 0, pw, pd), 0.012, 0.22 * hs, 2, SILVER, GLASS_BLUE, COOL_LIT, CONCRETE, OFFICE);
  const y2 = stack(c, () => rr(0, 0, s * 0.82, s * 0.7), y1 + 0.002, 0.7 * hs, 7, SILVER, GLASS_BLUE, COOL_LIT, CONCRETE, { ...OFFICE, salt: 1 });
  const y3 = stack(c, () => rr(0, 0, s * 0.6, s * 0.52), y2 + 0.002, 0.42 * hs, 5, SILVER, GLASS_BLUE, COOL_LIT, CONCRETE, { ...OFFICE, salt: 2 });
  const y4 = stack(c, () => rr(0, 0, s * 0.38, s * 0.34), y3 + 0.002, 0.2 * hs, 3, SILVER, GLASS_BLUE, COOL_LIT, WHITE, { ...OFFICE, salt: 3 });
  f.box(f.b.s, 0, y4, 0, s * 0.3, 0.04, s * 0.26, c.wc(WHITE), { top: c.wc(SILVER) });
  bandedMast(c, 0, 0, y4 + 0.04, 0.3 * hs);
  towerStreet(c);
}

/** Torre Reforma (Mexico City, 2016, ~246 m): glass spine between two raw concrete shear walls, open sky-garden notch and top frame. */
export function buildLatinTorreReforma(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const gh = 1.62 * hs;
  const gw = s * 0.44, gd = s * 0.66;
  const y1 = stack(c, () => rr(0, 0, gw, gd), 0.012, gh * 0.62, 7, SILVER, GLASS_TEAL, COOL_LIT, CONCRETE, { ...OFFICE, salt: 4 });
  const y2 = stack(c, () => rr(0, 0, gw * 0.92, gd * 0.96), y1 + 0.03, gh * 0.38, 5, SILVER, GLASS_TEAL, COOL_LIT, CONCRETE, { ...OFFICE, salt: 5 });
  const wallH = gh * 0.97;
  for (const sg of [-1, 1]) {
    const wu = sg * (gw + 0.04 + s * 0.14);
    f.box(f.b.s, wu, 0.012, 0, s * 0.28, wallH, gd * 1.5, c.wc(CONCRETE), { top: c.wc(shade(CONCRETE, 1.1)) });
    detail(f, () => {
      for (let i = 0; i < 5; i++) f.box(f.b.s, wu, 0.05 + i * (wallH / 5.4), gd * 0.75 + 0.004, s * 0.2, 0.014, 0.004, CONCRETE_DK);
    });
    // lit service slits in the concrete wing walls (office band) so the wings do not read as dead slabs at night
    const slit = dayGlassTint(GLASS_TEAL, COOL_LIT, c.on, 0.14);
    for (let i = 0; i < 5; i++) {
      const sy = 0.05 + i * (wallH / 5.4) + wallH / 10.8 - 0.012;
      panel(f, { side: 0, plane: gd * 0.75, half: s * 0.14 }, wu - s * 0.09, wu + s * 0.09, sy, sy + 0.024, slit, 0.006, c.on ? 0.2 : 0, f.b.g);
      if (sg > 0) panel(f, { side: 1, plane: wu + s * 0.14, half: gd * 0.75 }, -gd * 0.6, gd * 0.6, sy, sy + 0.024, slit, 0.006, c.on ? 0.2 : 0, f.b.g);
    }
  }
  // sky-garden notch: planted terrace
  f.box(f.b.s, 0, y1 + 0.002, 0, gw * 2.2, 0.01, gd * 2.2, c.wc(LEAF), { top: c.wc(shade(LEAF, 1.15)) });
  // crown frame
  f.box(f.b.s, 0, y2, 0, gw * 2.1, 0.03, gd * 2.1, c.wc(CONCRETE), { top: c.wc(WHITE) });
  emitSpireBeacon(f, 0, 0, y2 + 0.03, 0.012, 0.06, c.on, RED_BEACON);
  towerStreet(c);
}

/** Torre BBVA Mexico (2016, ~235 m): glass shaft wrapped in a diagonal steel lattice, lit lattice crown. Details from memory. */
export function buildLatinTorreBBVA(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const sw = s * 0.7, sd = s * 0.62;
  const th = 1.45 * hs;
  const top = stack(c, () => rr(0, 0, sw, sd), 0.012, th, 10, COOL_LIT_GREY(), GLASS_DEEP, COOL_LIT, SILVER, { ...OFFICE, salt: 6 });
  const cells = 5;
  const ch = th / cells;
  detail(f, () => {
    const colr = c.wc(rgb('#f2f6fb'));
    for (let k = 0; k < cells; k++) {
      const ya = 0.02 + k * ch, yb = ya + ch;
      for (let i = 0; i < 3; i++) {
        const ua = -sw + (sw * 2 * i) / 3, ub = ua + (sw * 2) / 3;
        emitStrut(f, f.b.m, [ua, ya, sd + 0.008], [ub, yb, sd + 0.008], 0.0075, colr);
        emitStrut(f, f.b.m, [ub, ya, sd + 0.008], [ua, yb, sd + 0.008], 0.0075, colr);
      }
      for (let i = 0; i < 2; i++) {
        const va = sd - (sd * 2 * i) / 2, vb = va - sd;
        emitStrut(f, f.b.m, [sw + 0.008, ya, va], [sw + 0.008, yb, vb], 0.0075, colr);
        emitStrut(f, f.b.m, [sw + 0.008, ya, vb], [sw + 0.008, yb, va], 0.0075, colr);
      }
    }
  });
  const crown = stack(c, () => rr(0, 0, sw * 0.8, sd * 0.8), top + 0.002, 0.14 * hs, 2, SILVER, GLASS_DEEP, COOL_LIT, SILVER, { ...OFFICE, salt: 7 });
  if (c.on) f.box(f.b.g, 0, crown, 0, sw * 0.9, 0.03, sd * 0.9, dayGlassTint(GLASS_DEEP, COOL_LIT, true, 0.16), { e: 0.19 });
  else f.box(f.b.s, 0, crown, 0, sw * 0.9, 0.03, sd * 0.9, SILVER);
  bandedMast(c, 0, 0, crown + 0.03, 0.18 * hs, SILVER, WHITE, 3, 0.01);
  towerStreet(c);
}

function COOL_LIT_GREY(): RGB {
  return rgb('#7f8d9c');
}

/** Torre Mayor (Mexico City, 2003, ~225 m): deep blue-green chamfered glass shaft, mechanical band and notched crown. */
export function buildLatinTorreMayor(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const ch = s * 0.16;
  const pw = Math.min(c.bw, s * 1.35), pd = Math.min(c.bd, s * 1.2);
  const y0 = stack(c, () => rr(0, 0, pw, pd), 0.012, 0.18 * hs, 2, SILVER, GLASS_TEAL, COOL_LIT, CONCRETE, { ...OFFICE, salt: 8 });
  const y1 = stack(c, () => ringCut(0, 0, s * 0.74, s * 0.66, [ch, ch, ch, ch]), y0 + 0.002, 0.9 * hs, 9, rgb('#c3ccd2'), rgb('#5aa9b4'), COOL_LIT, SILVER, { ...OFFICE, salt: 9 });
  const band = stack(c, () => ringCut(0, 0, s * 0.76, s * 0.68, [ch, ch, ch, ch]), y1 + 0.002, 0.1 * hs, 2, SILVER, GLASS_DEEP, COOL_LIT, SILVER, { ...OFFICE, salt: 10 });
  const y2 = stack(c, () => ringCut(0, 0, s * 0.5, s * 0.44, [ch * 0.7, ch * 0.7, ch * 0.7, ch * 0.7]), band + 0.002, 0.34 * hs, 4, rgb('#c3ccd2'), rgb('#5aa9b4'), COOL_LIT, CONCRETE, { ...OFFICE, salt: 11 });
  // notched crown: two asymmetric fins
  f.box(f.b.s, -s * 0.2, y2, -s * 0.05, s * 0.18, 0.14 * hs, s * 0.3, c.wc(SILVER), { top: c.wc(WHITE) });
  f.box(f.b.s, s * 0.22, y2, s * 0.05, s * 0.14, 0.07 * hs, s * 0.26, c.wc(SILVER), { top: c.wc(WHITE) });
  bandedMast(c, -s * 0.2, -s * 0.05, y2 + 0.14 * hs, 0.2 * hs, SILVER, RED, 3, 0.01);
  towerStreet(c);
}

/** Gran Torre Santiago (Costanera Center, 2014, ~300 m): sleek blue glass prism on a wide mall podium, tapering lantern crown. */
export function buildLatinGranTorreSantiago(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const pw = c.bw * 0.96, pd = c.bd * 0.9;
  const py = stack(c, () => rr(0, 0, pw, pd), 0.012, 0.16 * hs, 2, SILVER, GLASS_BLUE, COOL_LIT, CONCRETE, { ...OFFICE, salt: 12 });
  const ch = s * 0.1;
  const y1 = stack(c, () => ringCut(0, 0, s * 0.74, s * 0.66, [ch, ch, ch, ch]), py + 0.002, 1.55 * hs, 14, rgb('#6f9cc6'), rgb('#5b97cf'), COOL_LIT, SILVER, { office: false, masonry: false, salt: 13 });
  const y2 = stack(c, () => ringCut(0, 0, s * 0.5, s * 0.46, [ch, ch, ch, ch]), y1 + 0.002, 0.2 * hs, 2, rgb('#6f9cc6'), rgb('#5b97cf'), COOL_LIT, SILVER, { office: false, masonry: false, salt: 14 });
  const y3 = stack(c, () => rr(0, 0, s * 0.28, s * 0.26), y2 + 0.002, 0.1 * hs, 2, SILVER, GLASS_BLUE, COOL_LIT, WHITE, { ...OFFICE, salt: 15 });
  bandedMast(c, 0, 0, y3, 0.22 * hs, SILVER, RED, 4, 0.008);
  neonBoard(c, { side: 0, plane: pd, half: pw }, -pw * 0.35, pw * 0.35, 0.012 + 0.09 * hs, 0.012 + 0.14 * hs, COBALT, NEON_CYAN, 1.3);
  void f;
  towerStreet(c);
}

/** Torre Colpatria (Bogota, 1979, ~196 m): slim bronze-glass tower with a tall colour-changing LED crown. */
export function buildLatinTorreColpatria(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const pw = Math.min(c.bw, s * 1.25), pd = Math.min(c.bd, s * 1.1);
  const y0 = stack(c, () => rr(0, 0, pw, pd), 0.012, 0.16 * hs, 2, rgb('#c9a07c'), rgb('#9fa6a8'), AMBER_LIT, CONCRETE, { ...OFFICE, salt: 16 });
  const y1 = stack(c, () => rr(0, 0, s * 0.68, s * 0.58), y0 + 0.002, 1.2 * hs, 11, rgb('#c9a07c'), rgb('#9fa6a8'), AMBER_LIT, CONCRETE, { ...OFFICE, salt: 17 });
  const y2 = stack(c, () => rr(0, 0, s * 0.6, s * 0.52), y1 + 0.002, 0.2 * hs, 3, rgb('#d8b08c'), rgb('#9fa6a8'), AMBER_LIT, WHITE, { ...OFFICE, salt: 18 });
  const leds = [NEON_CYAN, NEON_PINK, NEON_GOLD, rgb('#8cff7a')];
  const cw = s * 0.6, cd = s * 0.52;
  for (let i = 0; i < 4; i++) {
    const u = -cw * 0.75 + i * cw * 0.5;
    const col = leds[(i + c.seed) % 4];
    f.box(c.on ? f.b.e : f.b.s, u, y1 + 0.006, cd + 0.01, cw * 0.3, 0.19 * hs, 0.012, c.on ? col : c.wc(WHITE), { e: c.on ? 2.6 : 0 });
  }
  f.box(f.b.s, 0, y2, 0, s * 0.5, 0.03, s * 0.44, c.wc(WHITE), { top: c.wc(SILVER) });
  bandedMast(c, 0, 0, y2 + 0.03, 0.26 * hs, WHITE, RED, 4, 0.01);
  towerStreet(c);
}

/** Palacio Barolo (Buenos Aires, 1923, ~100 m): eclectic stone tower with stepped upper floors, a drum, a dome and a lighthouse beacon. */
export function buildLatinPalacioBarolo(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const y1 = stack(c, () => rr(0, 0, s * 0.95, s * 0.88), 0.012, 0.6 * hs, 5, CREAM, GLASS, WARM_LIT, STONE, { salt: 19 });
  const [fw] = walls(0, 0, s * 0.95, s * 0.88);
  const rows = bandRows(0.012, 0.6 * hs, 5);
  ironBalconies(c, fw, [rows[1], rows[3]], 2, STONE, IRON, 0.024, 1.1);
  const y2 = stack(c, () => rr(0, 0, s * 0.7, s * 0.64), y1 + 0.002, 0.42 * hs, 4, STONE, GLASS, WARM_LIT, CREAM, { salt: 20 });
  const y3 = stack(c, () => rr(0, 0, s * 0.44, s * 0.4), y2 + 0.002, 0.26 * hs, 3, CREAM, GLASS, WARM_LIT, STONE, { salt: 21 });
  const y4 = stack(c, () => regularRing(8, s * 0.3, s * 0.3, Math.PI / 8), y3 + 0.002, 0.14 * hs, 2, STONE, GLASS, WARM_LIT, CREAM, { salt: 22 });
  f.dome(f.b.s, 0, y4 + 0.002, 0, s * 0.3, c.wc(COPPER), 8, 4, 1.0);
  const yl = y4 + 0.002 + s * 0.3;
  f.cyl(f.b.s, 0, yl - 0.01, 0, s * 0.1, 0.1 * hs, c.wc(WHITE), 8, s * 0.09);
  f.cyl(f.b.g, 0, yl + 0.09 * hs - 0.01, 0, s * 0.085, 0.05, dayGlassTint(GLASS_TEAL, WARM_LIT, c.on, 0.15), 8, s * 0.085, c.wc(COPPER), c.on ? 0.19 : 0);
  emitSpireBeacon(f, 0, 0, yl + 0.14 * hs, 0.014, 0.07, c.on, GOLD);
  towerStreet(c);
}

/** Edificio Martinelli (Sao Paulo, 1929, ~105 m): rusticated Beaux-Arts tower topped by the owner's tiled-roof rooftop mansion. */
export function buildLatinEdificioMartinelli(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const w = s * 0.86, d = s * 0.8;
  const y1 = stack(c, () => rr(0, 0, w, d), 0.012, 0.18 * hs, 2, rgb('#b9a98a'), GLASS, WARM_LIT, STONE, { salt: 23 });
  const y2 = stack(c, () => rr(0, 0, w * 0.94, d * 0.94), y1 + 0.002, 0.95 * hs, 9, rgb('#e6d3a8'), GLASS, WARM_LIT, STONE, { salt: 24 });
  const rows = bandRows(y1 + 0.002, 0.95 * hs, 9);
  const [fw] = walls(0, 0, w * 0.94, d * 0.94);
  ironBalconies(c, fw, [rows[2], rows[5]], 2, STONE, IRON, 0.022, 1.0);
  f.rbox(f.b.s, -w * 0.98, -d * 0.98, w * 0.98, d * 0.98, y2, 0.03, c.wc(STONE), { top: c.wc(CREAM) });
  // rooftop mansion
  const mw = w * 0.5, md = d * 0.46;
  const my = stack(c, () => rr(-w * 0.2, -d * 0.1, mw, md), y2 + 0.032, 0.1 * hs, 2, rgb('#f0e2c0'), GLASS, WARM_LIT, STONE, { salt: 25 });
  tileRoof(c, -w * 0.2 - mw, -d * 0.1 - md, -w * 0.2 + mw, -d * 0.1 + md, my + 0.002, 0.07, TILE_RED, 'hip', 0.016);
  tileEaveBand(c, -w * 0.2, -d * 0.1, mw, md, my + 0.002, TILE_RED, 0.014);
  tinaco(f, w * 0.48, y2 + 0.032, -d * 0.4, 0.026);
  detail(f, () => {
    for (let i = 0; i < 8; i++) f.box(f.b.s, -w * 0.9 + i * w * 0.25, y2 + 0.032, d * 0.9, 0.012, 0.03, 0.012, c.wc(WHITE));
  });
  emitSpireBeacon(f, w * 0.6, d * 0.6, y2 + 0.03, 0.01, 0.07, c.on, RED_BEACON);
  towerStreet(c);
}

/** Brise-soleil modernist tower (Rio / Sao Paulo school): concrete grid with deep vertical sunshade fins over a pilotis lobby. */
export function buildLatinBriseSoleilTower(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const w = Math.min(c.bw, s * 1.05), d = s * 0.5;
  const gy = 0.012 + 0.12;
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.cyl(f.b.s, -w * 0.8 + (w * 1.6 * i) / 3, 0.012, d * 0.6, 0.016, 0.12, c.wc(CONCRETE), 8);
  });
  f.rbox(f.b.s, -w * 0.5, -d * 0.6, w * 0.5, d * 0.2, 0.012, 0.12, c.wc(shade(CONCRETE, 0.9)), { top: c.wc(CONCRETE) });
  const top = stack(c, () => rr(0, 0, w, d), gy, 1.02 * hs, 9, rgb('#f0d8b4'), rgb('#6aa6ae'), AMBER_LIT, CONCRETE, { office: false, masonry: true, salt: 26 });
  detail(f, () => {
    const n = Math.max(6, Math.round((w * 2) / 0.07));
    for (let i = 0; i <= n; i++) f.box(f.b.s, -w + 0.01 + ((w * 2 - 0.02) * i) / n, gy, d + 0.02, 0.012, 1.0 * hs, 0.04, c.wc(rgb('#e8c08e')), { top: c.wc(CONCRETE) });
  });
  // end wall tile mural
  const rf = { side: 1, plane: w, half: d } as const;
  panel(f, rf, -d * 0.9, d * 0.9, gy + 0.05, gy + 0.9 * hs, c.wc(AZURE), 0.0045);
  panel(f, rf, -d * 0.5, d * 0.5, gy + 0.2 * hs, gy + 0.7 * hs, c.wc(WHITE), 0.0065);
  // stairwell glass strip up the end wall (residential band) so the tile mural reads as a lit end by night
  panel(f, rf, -d * 0.1, d * 0.1, gy + 0.12 * hs, gy + 0.8 * hs, dayGlassTint(GLASS, AMBER_LIT, c.on, 0.15), 0.0095, c.on ? 0.6 : 0, f.b.g);
  // roof pergola
  f.box(f.b.s, 0, top, 0, w * 1.4, 0.012, d * 1.2, c.wc(CONCRETE), { top: c.wc(WHITE) });
  emitSpireBeacon(f, w * 0.7, 0, top + 0.012, 0.01, 0.06, c.on, RED_BEACON);
  towerStreet(c);
}

/** Paulista twin-slab bank offices: a tall and a shorter blue-glass slab joined by a glass bridge, with a heliport on the tall slab. */
export function buildLatinPaulistaTwinSlab(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const sw = s * 0.28, sd = s * 0.6;
  const ua = -s * 0.5, ub = s * 0.5;
  const ta = stack(c, () => rr(ua, 0, sw, sd), 0.012, 1.3 * hs, 11, CONCRETE, GLASS_BLUE, COOL_LIT, CONCRETE, { ...OFFICE, salt: 27 });
  const tb = stack(c, () => rr(ub, 0, sw, sd), 0.012, 0.88 * hs, 8, CONCRETE, GLASS_BLUE, COOL_LIT, CONCRETE, { ...OFFICE, salt: 28 });
  const by = 0.012 + 0.5 * hs;
  const bridge = dayGlassTint(GLASS_TEAL, COOL_LIT, c.on, 0.15);
  f.box(f.b.g, 0, by, 0, ub - ua - sw * 2 + 0.02, 0.07, 0.16, bridge, { e: c.on ? 0.19 : 0 });
  f.box(f.b.s, 0, by + 0.07, 0, ub - ua - sw * 2 + 0.02, 0.01, 0.17, c.wc(CONCRETE), { top: c.wc(WHITE) });
  for (const u of [ua, ub]) {
    f.box(f.b.s, u, 0.012, sd + 0.008, sw * 1.3, 0.1, 0.012, c.wc(rgb('#e8c33a')), { top: c.wc(WHITE) });
  }
  roofH(c, ua, 0, sw * 0.7, ta);
  f.box(f.b.s, ub, tb, 0, sw * 1.2, 0.04, sd * 1.2, c.wc(CONCRETE_DK), { top: c.wc(CONCRETE) });
  emitSpireBeacon(f, ua + sw * 0.7, sd * 0.7, ta, 0.01, 0.06, c.on, RED_BEACON);
  towerStreet(c);
}

/** Edificio Copan (Sao Paulo, 1966, ~140 m): the S-curved apartment slab with white horizontal brise-soleil bands. */
export function buildLatinEdificioCopan(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const L = Math.min(c.bw * 0.95, s * 1.4);
  const th = s * 0.34;
  const k = s * 0.26;
  const n = 8;
  const ring = (): Pt2[] => {
    const upper: Pt2[] = [];
    const lower: Pt2[] = [];
    for (let i = 0; i <= n; i++) {
      const u = -L + (2 * L * i) / n;
      const v = k * Math.sin(Math.PI * ((2 * i) / n - 1));
      upper.push([u, v + th / 2]);
      lower.push([u, v - th / 2]);
    }
    return [...upper, ...lower.reverse()];
  };
  const y1 = stack(c, ring, 0.012, 1.28 * hs, 12, WHITE, GLASS_DEEP, WARM_LIT, WHITE, { salt: 29, masonry: true });
  // low podium block at the foot
  f.box(f.b.s, 0, 0.012, 0, L * 0.5, 0.05, th * 0.7, c.wc(CONCRETE), { top: c.wc(WHITE) });
  emitSpireBeacon(f, L * 0.8, k * Math.sin(Math.PI * 0.6) , y1, 0.01, 0.06, c.on, RED_BEACON);
  void f;
  towerStreet(c);
}

/** Edificio Italia (Sao Paulo, 1965, ~165 m): slim bronze-glass slab capped by a rooftop restaurant drum. Cap shape unverified. */
export function buildLatinEdificioItalia(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const y0 = stack(c, () => rr(0, 0, s * 0.9, s * 0.8), 0.012, 0.14 * hs, 2, CONCRETE, GLASS_BRONZE, AMBER_LIT, WHITE, { salt: 30 });
  const y1 = stack(c, () => rr(0, 0, s * 0.62, s * 0.4), y0 + 0.002, 1.4 * hs, 14, rgb('#a58468'), GLASS_BRONZE, AMBER_LIT, CONCRETE, { salt: 31, masonry: false });
  const r = s * 0.5;
  f.cyl(f.b.s, 0, y1, 0, r, 0.025, c.wc(WHITE), 12, r, c.wc(CONCRETE));
  const y2 = stack(c, () => regularRing(12, r * 0.8, r * 0.8, 0), y1 + 0.027, 0.09 * hs, 2, WHITE, GLASS_TEAL, AMBER_LIT, WHITE, { salt: 32, masonry: false });
  neonBoard(c, { side: 0, plane: s * 0.4, half: s * 0.62 }, -s * 0.4, s * 0.4, y1 - 0.08, y1 - 0.04, WHITE, NEON_PINK, 1.3);
  bandedMast(c, 0, 0, y2, 0.16 * hs, WHITE, RED, 3, 0.009);
  void f;
  towerStreet(c);
}

/** Edificio Kavanagh (Buenos Aires, 1936, ~120 m): vivid stepped Art Deco ziggurat with turquoise fins, planted terraces and illuminated crown. */
export function buildLatinKavanagh(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const peach = rgb('#f0c4a0');
  const ch = s * 0.14;
  // Base + telescoping stepped Art Deco wings and central spine
  const y0 = 0.012;
  const y1 = stack(c, () => ringCut(0, 0, s * 0.96, s * 0.84, [ch, 0, 0, ch]), y0, 0.34 * hs, 4, peach, GLASS_TEAL, WARM_LIT, TURQ, { salt: 33, masonry: false });
  const y2 = stack(c, () => ringCut(0, -s * 0.06, s * 0.78, s * 0.66, [ch * 0.9, 0, 0, ch * 0.9]), y1 + 0.004, 0.38 * hs, 4, rgb('#f4cfb0'), GLASS_TEAL, WARM_LIT, TURQ, { salt: 34, masonry: false });
  const y3 = stack(c, () => ringCut(0, -s * 0.1, s * 0.56, s * 0.48, [ch * 0.75, 0, 0, ch * 0.75]), y2 + 0.004, 0.36 * hs, 4, peach, GLASS_TEAL, WARM_LIT, GOLD, { salt: 35, masonry: false });
  const y4 = stack(c, () => ringCut(0, -s * 0.12, s * 0.34, s * 0.32, [ch * 0.5, 0, 0, ch * 0.5]), y3 + 0.004, 0.32 * hs, 3, rgb('#f6dcc4'), GLASS_TEAL, WARM_LIT, TURQ, { salt: 36, masonry: false });
  // Planted terrace ledges & vivid turquoise/gold Deco setback trim
  const terraces: Array<[number, number, number, number]> = [
    [y1, 0, s * 0.84, s * 0.96],
    [y2, -s * 0.06, s * 0.66, s * 0.78],
    [y3, -s * 0.1, s * 0.48, s * 0.56],
  ];
  for (const [ty, cv, dk, wk] of terraces) {
    f.box(f.b.s, 0, ty, cv + dk * 0.92, wk * 1.5, 0.022, 0.026, c.wc(LEAF), { top: c.wc(shade(LEAF, 1.2)) });
    detail(f, () => {
      for (const sg of [-1, 1]) f.box(f.b.s, sg * wk * 0.45, ty + 0.022, cv + dk * 0.92, 0.018, 0.012, 0.018, PINK);
    });
  }
  // Vertical Art Deco turquoise & gold pilasters framing the central prow
  detail(f, () => {
    for (const sg of [-1, 1]) {
      f.box(f.b.s, sg * s * 0.24, y0, s * 0.84 + 0.006, 0.02, 0.34 * hs, 0.014, c.wc(TURQ), { top: c.wc(GOLD) });
      f.box(f.b.s, sg * s * 0.18, y1 + 0.004, -s * 0.06 + s * 0.66 + 0.006, 0.018, 0.38 * hs, 0.014, c.wc(TURQ), { top: c.wc(GOLD) });
      f.box(f.b.s, sg * s * 0.12, y2 + 0.004, -s * 0.1 + s * 0.48 + 0.006, 0.016, 0.68 * hs, 0.014, c.wc(GOLD), { top: c.wc(TURQ) });
    }
  });
  archDoor(c, walls(0, 0, s * 0.96, s * 0.84)[0], 0, y0, 0.055, 0.075, WOOD_DK, TURQ);
  // Vivid Art Deco stepped lantern crown
  const cz = -s * 0.12;
  f.rbox(f.b.s, -s * 0.28, cz - s * 0.26, s * 0.28, cz + s * 0.26, y4 + 0.002, 0.05 * hs, c.wc(TURQ), { top: c.wc(GOLD) });
  if (c.on) f.box(f.b.e, 0, y4 + 0.012, cz + s * 0.264, s * 0.24, 0.03 * hs, 0.006, NEON_GOLD, { e: 2.65 });
  f.cyl(f.b.s, 0, y4 + 0.002 + 0.05 * hs, cz, s * 0.17, 0.07 * hs, c.wc(rgb('#f6dcc4')), 12, s * 0.15, c.wc(GOLD));
  f.dome(f.b.s, 0, y4 + 0.002 + 0.12 * hs, cz, s * 0.16, c.wc(COPPER), 12, 4, 1.15);
  emitSpireBeacon(f, 0, cz, y4 + 0.002 + 0.12 * hs + s * 0.16 * 1.1, 0.012, 0.07, c.on, RED_BEACON);
  towerStreet(c);
}

/** Pilotis slab: a long Corbusier-style apartment slab lifted on slender columns, colour-panel end walls and a roof garden. */
export function buildLatinPilotisSlab(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const w = Math.min(c.bw * 0.95, s * 1.5), d = s * 0.4;
  const gy = 0.012 + 0.14;
  detail(f, () => {
    const n = Math.max(4, Math.round((w * 2) / 0.22));
    for (let i = 0; i <= n; i++) {
      const u = -w + 0.04 + ((w * 2 - 0.08) * i) / n;
      f.cyl(f.b.s, u, 0.012, d * 0.6, 0.014, 0.14, c.wc(CONCRETE), 6);
      f.cyl(f.b.s, u, 0.012, -d * 0.6, 0.014, 0.14, c.wc(CONCRETE), 6);
    }
  });
  f.rbox(f.b.s, -w * 0.25, -d * 0.4, w * 0.25, d * 0.4, 0.012, 0.14, c.wc(shade(CONCRETE, 0.92)), { top: c.wc(CONCRETE) });
  const top = stack(c, () => rr(0, 0, w, d), gy, 0.9 * hs, 8, rgb('#f0e6d0'), GLASS_TEAL, WARM_LIT, WHITE, { salt: 40, masonry: true });
  const rf = { side: 1, plane: w, half: d } as const;
  const cols = [RED, MARIGOLD, AZURE, TURQ];
  cols.forEach((col, i) => panel(f, rf, -d * 0.85 + i * d * 0.43, -d * 0.85 + (i + 1) * d * 0.43 - 0.01, gy + 0.03, gy + 0.9 * hs - 0.02, c.wc(col), 0.0045));
  detail(f, () => {
    const fv = d + 0.01;
    for (let i = 0; i < 6; i++) f.box(f.b.s, -w * 0.85 + i * w * 0.34, gy + 0.1 + (i % 3) * 0.2 * hs, fv, w * 0.14, 0.02, 0.012, c.wc(cols[i % 4]));
  });
  roofDeck(c, 0, 0, w, d, top, WHITE, LEAF, 0.024);
  tinaco(f, -w * 0.6, top + 0.004, 0, 0.026);
  emitSpireBeacon(f, w * 0.9, 0, top + 0.024, 0.009, 0.05, c.on, RED_BEACON);
  towerStreet(c);
}

/** Glass department-store tower (Polanco style): faceted blue glass above a three-storey podium with a lit media sign. */
export function buildLatinGlassDepartmentTower(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const pw = c.bw * 0.96, pd = c.bd * 0.9;
  const py = stack(c, () => rr(0, 0, pw, pd), 0.012, 0.3 * hs, 3, SILVER, GLASS_BLUE, WARM_LIT, WHITE, { office: false, masonry: false, salt: 41 });
  const y1 = stack(c, () => ringCut(0, 0, s * 0.62, s * 0.54, [s * 0.14, 0, 0, s * 0.14]), py + 0.002, 0.95 * hs, 9, GLASS_DEEP, GLASS_BLUE, COOL_LIT, SILVER, { ...OFFICE, salt: 42 });
  const y2 = stack(c, () => ringCut(0, 0, s * 0.46, s * 0.42, [s * 0.1, 0, 0, s * 0.1]), y1 + 0.002, 0.3 * hs, 3, GLASS_DEEP, GLASS_BLUE, COOL_LIT, WHITE, { ...OFFICE, salt: 43 });
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.box(f.b.s, 0, py + 0.01 + i * 0.16 * hs, s * 0.54 + 0.012, s * 1.1, 0.012, 0.03, c.wc(SILVER), { top: c.wc(WHITE) });
  });
  const front = { side: 0, plane: pd, half: pw } as const;
  detail(f, () => {
    panel(f, front, -pw * 0.72, pw * 0.72, 0.012 + 0.195 * hs, 0.012 + 0.275 * hs, c.wc(SILVER), 0.0038);
  });
  neonBoard(c, front, -pw * 0.7, pw * 0.7, 0.012 + 0.2 * hs, 0.012 + 0.27 * hs, rgb('#3e4654'), NEON_PINK, 1.5);
  awningRow(c, { face: front, off: 0 }, 0.12);
  bandedMast(c, 0, 0, y2, 0.12 * hs, SILVER, RED, 3, 0.008);
  towerStreet(c);
}

/** Colonnaded bank tower (Bogota): neoclassical tower with a giant-order colonnade at the base and a pedimented lantern crown. */
export function buildLatinColonnadeBankTower(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const s = tws(c), hs = c.hs;
  ground(c, PAVER);
  const w = s * 0.86, d = s * 0.8;
  const y1 = stack(c, () => rr(0, 0, w, d), 0.012, 0.3 * hs, 3, STONE, GLASS, WARM_LIT, CREAM, { salt: 44 });
  const cn = 7;
  for (let i = 0; i < cn; i++) f.cyl(f.b.s, -w * 0.88 + (w * 1.76 * i) / (cn - 1), 0.012, d + 0.05, 0.02, 0.28 * hs, c.wc(WHITE), 8, 0.018, c.wc(WHITE));
  f.box(f.b.s, 0, 0.012 + 0.28 * hs, d + 0.04, w * 2 + 0.03, 0.025, 0.1, c.wc(WHITE), { top: c.wc(CREAM) });
  const y2 = stack(c, () => rr(0, 0, w * 0.78, d * 0.78), y1 + 0.002, 0.8 * hs, 7, rgb('#e4d6b4'), GLASS, WARM_LIT, STONE, { salt: 45 });
  const y3 = stack(c, () => rr(0, 0, w * 0.5, d * 0.5), y2 + 0.002, 0.2 * hs, 2, STONE, GLASS, WARM_LIT, CREAM, { salt: 46 });
  detail(f, () => {
    for (let i = 0; i < 4; i++) for (const sg of [-1, 1]) f.cyl(f.b.s, -w * 0.45 + (w * 0.9 * i) / 3, y3, sg * d * 0.5, 0.012, 0.06, c.wc(WHITE), 6);
  });
  f.box(f.b.s, 0, y3 + 0.06, 0, w * 1.1, 0.014, d * 1.1, c.wc(WHITE), { top: c.wc(CREAM) });
  f.hip(f.b.s, 0, y3 + 0.074, 0, w * 1.0, d * 1.0, 0.12 * hs, c.wc(COPPER));
  emitSpireBeacon(f, 0, 0, y3 + 0.074 + 0.12 * hs, 0.01, 0.06, c.on, GOLD);
  const fw = { side: 0, plane: d, half: w } as const;
  archPanel(f, fw, 0, 0.012, 0.05, 0.08, c.wc(WOOD_DK), 0.0062);
  towerStreet(c);
}

// ------------------------------------------------------------------ REGISTRY

const e = (name: string, label: string, city: string, density: 1 | 2 | 3, st: WorldStyleBuilderEntry['st'], fn: (lot: Lot) => void): WorldStyleBuilderEntry => ({
  name,
  label,
  city,
  density,
  skyscraper: density === 3,
  theme: 'latin_colonial',
  fn,
  st,
});

export const LATIN_COLONIAL_ENTRIES: readonly WorldStyleBuilderEntry[] = [
  e('latinOaxacaCasa', 'Oaxaca Painted Pink Casa', 'Oaxaca', 1, 'house', buildLatinOaxacaCasa),
  e('latinCartagenaBalconyCasa', 'Cartagena Timber-Balcony Casa', 'Cartagena', 1, 'house', buildLatinCartagenaBalconyCasa),
  e('latinAndeanAdobeHouse', 'Candelaria Whitewashed Adobe House', 'Bogota', 1, 'house', buildLatinAndeanAdobeHouse),
  e('latinHavanaPersianasHouse', 'Havana Persianas Portal House', 'Havana', 1, 'house', buildLatinHavanaPersianasHouse),
  e('latinTianguisMarket', 'Tianguis Striped-Tarp Street Market', 'Mexico City', 1, 'market', buildLatinTianguisMarket),
  e('latinCantina', 'Talavera-Tiled Cantina', 'Mexico City', 1, 'tavern', buildLatinCantina),
  e('latinGuanajuatoHillside', 'Guanajuato Hillside Terrace Houses', 'Mexico City', 1, 'townhouse', buildLatinGuanajuatoHillside),
  e('latinHaciendaCourtyardVilla', 'Hacienda Fountain-Court Villa', 'Mexico City', 1, 'villa', buildLatinHaciendaCourtyardVilla),
  e('latinHavanaPortales', 'Havana Portales Arcade Block', 'Havana', 2, 'apartment', buildLatinHavanaPortales),
  e('latinBelleEpoqueFlats', 'Buenos Aires Belle Epoque Mansard Flats', 'Buenos Aires', 2, 'apartment', buildLatinBelleEpoqueFlats),
  e('latinCondesaDecoFlats', 'Condesa Art Deco Corner Flats', 'Mexico City', 2, 'apartment', buildLatinCondesaDecoFlats),
  e('latinValparaisoStack', 'Valparaiso Stacked Colour Block', 'Santiago', 2, 'apartment', buildLatinValparaisoStack),
  e('latinLaBocaConventillo', 'La Boca Painted Conventillo', 'Buenos Aires', 2, 'townhouse', buildLatinLaBocaConventillo),
  e('latinCobaltCourtyardVilla', 'Coyoacan Cobalt Courtyard Villa', 'Mexico City', 2, 'villa', buildLatinCobaltCourtyardVilla),
  e('latinIronMercadoHall', 'Iron-and-Glass Mercado Hall', 'Mexico City', 2, 'market', buildLatinIronMercadoHall),
  e('latinPulqueria', 'Mural-Walled Pulqueria', 'Mexico City', 2, 'tavern', buildLatinPulqueria),
  e('latinPalacioDeHierro', 'Palacio de Hierro Glass-Dome Store', 'Mexico City', 2, 'emporium', buildLatinPalacioDeHierro),
  e('latinGaleriaArcade', 'Pasaje Glass-Vault Galeria', 'Buenos Aires', 2, 'emporium', buildLatinGaleriaArcade),
  e('latinBeauxArtsBank', 'Beaux-Arts Colonnade Bank', 'Buenos Aires', 2, 'bank', buildLatinBeauxArtsBank),
  e('latinTorreLatinoamericana', 'Torre Latinoamericana Stepped Mast Tower', 'Mexico City', 3, 'office_tower', buildLatinTorreLatinoamericana),
  e('latinTorreReforma', 'Torre Reforma Concrete-Wall Tower', 'Mexico City', 3, 'office_tower', buildLatinTorreReforma),
  e('latinTorreBBVA', 'Torre BBVA Lattice Glass Tower', 'Mexico City', 3, 'office_tower', buildLatinTorreBBVA),
  e('latinTorreMayor', 'Torre Mayor Notched-Crown Tower', 'Mexico City', 3, 'office_tower', buildLatinTorreMayor),
  e('latinGranTorreSantiago', 'Gran Torre Santiago Blue Prism', 'Santiago', 3, 'office_tower', buildLatinGranTorreSantiago),
  e('latinTorreColpatria', 'Torre Colpatria LED-Crown Tower', 'Bogota', 3, 'office_tower', buildLatinTorreColpatria),
  e('latinPalacioBarolo', 'Palacio Barolo Lighthouse Tower', 'Buenos Aires', 3, 'office_tower', buildLatinPalacioBarolo),
  e('latinEdificioMartinelli', 'Martinelli Rooftop-Mansion Tower', 'Sao Paulo', 3, 'office_tower', buildLatinEdificioMartinelli),
  e('latinBriseSoleilTower', 'Brise-Soleil Pilotis Office Tower', 'Sao Paulo', 3, 'office_tower', buildLatinBriseSoleilTower),
  e('latinPaulistaTwinSlab', 'Paulista Twin-Slab Bank Offices', 'Sao Paulo', 3, 'office_tower', buildLatinPaulistaTwinSlab),
  e('latinEdificioCopan', 'Copan S-Curve Apartment Slab', 'Sao Paulo', 3, 'apartment', buildLatinEdificioCopan),
  e('latinEdificioItalia', 'Edificio Italia Terrace-Cap Tower', 'Sao Paulo', 3, 'apartment', buildLatinEdificioItalia),
  e('latinKavanagh', 'Kavanagh Stepped Terrace Tower', 'Buenos Aires', 3, 'apartment', buildLatinKavanagh),
  e('latinPilotisSlab', 'Pilotis Colour-Panel Apartment Slab', 'Sao Paulo', 3, 'apartment', buildLatinPilotisSlab),
  e('latinGlassDepartmentTower', 'Polanco Glass Department-Store Tower', 'Mexico City', 3, 'emporium', buildLatinGlassDepartmentTower),
  e('latinColonnadeBankTower', 'Colonnaded Neoclassical Bank Tower', 'Bogota', 3, 'bank', buildLatinColonnadeBankTower),
];
