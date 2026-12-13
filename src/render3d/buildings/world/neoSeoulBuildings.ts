/**
 * Bespoke `neo_seoul_cyberpunk` Cyberpunk / Neo-Seoul architectural style — 20 procedural 3D buildings:
 *  - Low Density (D1, 4):
 *      buildNeoSeoulHanokNeon, buildNeoSeoulEuljiroShop, buildNeoSeoulHongdaeCafe, buildNeoSeoulItaewonVilla
 *  - Medium Density (D2, 6):
 *      buildNeoSeoulSeongsuLoft, buildNeoSeoulGangnamMediaBlock, buildNeoSeoulMyeongdongArcade,
 *      buildNeoSeoulApgujeongFlats, buildNeoSeoulYongsanTechHub, buildNeoSeoulMapoNeonTerrace
 *  - High Density / Neo-Seoul Cyberpunk Megatowers (D3, 10):
 *      buildNeoSeoulLotteSpire, buildNeoSeoulDongdaemunCurve, buildNeoSeoulNamsanHoloTower,
 *      buildNeoSeoulCheonggyeSkybridge, buildNeoSeoulCyberDiagrid, buildNeoSeoulYeouidoFinBlade,
 *      buildNeoSeoulSynthApex, buildNeoSeoulNeonArcology, buildNeoSeoulPulseMonolith,
 *      buildNeoSeoulHanRiverCrown
 *
 * Contract invariants upheld across 1x1, 2x2, and 3x3 lots:
 *  - Zero coplanar z-fighting, zero degenerate tris, strict bounds, dark-lot zero-emissive (`!on` -> zero emissive),
 *    LOD crown retention, crisp neon accent strips strictly gated on `on`.
 */
import type { RGB } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import { Frame, Lot, detail, pad } from '../kit.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  RED_BEACON,
  WARM_LIT,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  lotMetrics,
  rectRing,
  regularRing,
} from './shared.ts';
import { Face, block, bush, faces, front, lamp, panel, parasol, patch, plazaCorners, right } from './dressing.ts';

// ------------------------------------------------------------------ NEO-SEOUL CYBERPUNK PALETTE (all tones lifted well clear of black)

const SLATE_PANEL = rgb('#69758a');
const TITANIUM_LIGHT = rgb('#aab6c8');
const GRAPHITE_TRIM = rgb('#6c7a92');
const HANOK_TILE = rgb('#46607c');
const HANOK_TIMBER = rgb('#c0875a');
const CONCRETE_WARM = rgb('#b9bcc4');
const CYBER_GLASS = rgb('#3f86b4');
const TEAL_GLASS = rgb('#2f9ba6');
const NEON_CYAN = rgb('#38e8ff');
const NEON_MAGENTA = rgb('#ff4fa3');
const NEON_VIOLET = rgb('#b36bff');
const NEON_AMBER = rgb('#ffaa38');
const PAVING = rgb('#a7adba');
const ZEBRA = rgb('#eef0f2');
const ROOF_PAINT = rgb('#5aa37e');
const TANK_YELLOW = rgb('#e3b23c');
const TANK_BLUE = rgb('#3f8fd0');
const SIGN_COLS: readonly RGB[] = [NEON_MAGENTA, NEON_CYAN, NEON_AMBER, NEON_VIOLET, rgb('#7dfc8a'), rgb('#ff5a4e')];

function safePad(f: Frame, hu: number, hv: number, col: RGB): void {
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, col, 0, 0.01);
  // zebra crossing on the street apron
  const n = hu > 0.9 ? 9 : 6;
  for (let i = 0; i < n; i++) {
    const u = -hu * 0.56 + (i / n) * hu * 1.12;
    patch(f, u, hv - 0.066, u + (hu * 0.56) / n, hv - 0.03, 0.0126, ZEBRA);
  }
  plazaCorners(f, hu, hv, PAVING);
}

/** Stack of illuminated shop boards, the Seoul shopping-street signature. Solid colour by day, steady glow at night. */
function emitSignStack(f: Frame, face: Face, t: number, y0: number, n: number, seed: number, on: boolean, w = 0.07): void {
  for (let i = 0; i < n; i++) {
    const y = y0 + i * 0.058;
    const col = SIGN_COLS[(seed + i * 2) % SIGN_COLS.length];
    panel(f, face, t - w / 2, t + w / 2, y, y + 0.046, on ? col : shade(col, 0.75), 0.02, on ? 3.72 : 0, on ? f.b.e : f.b.s);
    panel(f, face, t - w * 0.32, t + w * 0.32, y + 0.017, y + 0.029, ZEBRA, 0.0225);
  }
}

/** Shopfront band: a row of coloured fascia boards across the street wall. */
function emitShopBoards(f: Frame, face: Face, y: number, seed: number, on: boolean): void {
  const n = 4;
  const step = (face.half * 1.8) / n;
  for (let i = 0; i < n; i++) {
    const a = -face.half * 0.9 + i * step;
    const col = SIGN_COLS[(seed + i) % SIGN_COLS.length];
    panel(f, face, a + 0.006, a + step - 0.006, y, y + 0.032, on ? col : shade(col, 0.8), 0.012, on ? 3.72 : 0, on ? f.b.e : f.b.s);
  }
}

/** Painted roof clutter typical of Korean low-rises: a yellow or blue water tank and two air conditioners. */
function emitRoofKit(f: Frame, hw: number, hd: number, y: number, seed: number): void {
  const tank = seed % 2 === 0 ? TANK_YELLOW : TANK_BLUE;
  detail(f, () => {
    f.box(f.b.s, -hw * 0.45, y + 0.001, -hd * 0.4, 0.07, 0.018, 0.07, GRAPHITE_TRIM);
    f.cyl(f.b.s, -hw * 0.45, y + 0.019, -hd * 0.4, 0.042, 0.05, tank, 8);
  });
  block(f, hw * 0.35, y + 0.001, -hd * 0.45, 0.07, 0.032, 0.05, ZEBRA, TITANIUM_LIGHT);
  block(f, hw * 0.52, y + 0.001, hd * 0.2, 0.05, 0.032, 0.07, ZEBRA, TITANIUM_LIGHT);
}

/** Crisp horizontal neon ribbon band proud of the facade by 6mm; turns dark metallic trim when `!on`. */
function emitNeonBand(f: Frame, hw: number, hd: number, y: number, col: RGB, on: boolean, h = 0.022): void {
  const b = on ? f.b.e : f.b.m;
  const c = on ? col : TITANIUM_LIGHT;
  const e = on ? 3.72 : 0;
  // Four thin perimeter bars offset cleanly outside the wall
  f.box(b, 0, y, hd + 0.008, hw * 1.92, h, 0.008, c, { e });
  f.box(b, 0, y, -(hd + 0.008), hw * 1.92, h, 0.008, c, { e });
  f.box(b, hw + 0.008, y, 0, 0.008, h, hd * 1.92, c, { e });
  f.box(b, -(hw + 0.008), y, 0, 0.008, h, hd * 1.92, c, { e });
}

/** Vertical neon blade sign on +V corner (detail LOD, strictly zero emissive when `!on`). */
function emitBladeSign(f: Frame, u: number, v: number, y0: number, h: number, col: RGB, on: boolean): void {
  detail(f, () => {
    const b = on ? f.b.e : f.b.m;
    const c = on ? col : GRAPHITE_TRIM;
    f.box(b, u, y0, v, 0.024, h, 0.024, c, { e: on ? 3.76 : 0 });
  });
}

/** Curved hanok-inspired overhanging eaves roof. */
function emitHanokRoof(f: Frame, hw: number, hd: number, y: number, h: number, on: boolean, accent: RGB): number {
  const bot = rectRing(-hw * 1.02, -hd * 1.02, hw * 1.02, hd * 1.02);
  const top = rectRing(-hw * 0.62, -hd * 0.22, hw * 0.62, hd * 0.22);
  emitLoft(f, f.b.s, bot, top, y, y + h, HANOK_TILE, shade(HANOK_TILE, 1.12), 0, true);
  if (on) {
    f.box(f.b.e, 0, y + h + 0.003, 0, hw * 1.16, 0.014, 0.016, accent, { e: 3.7 });
  } else {
    f.box(f.b.m, 0, y + h + 0.003, 0, hw * 1.16, 0.014, 0.016, TITANIUM_LIGHT);
  }
  return y + h + 0.017;
}

// ------------------------------------------------------------------ D1: LOW DENSITY (4)

export function buildNeoSeoulHanokNeon(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, GRAPHITE_TRIM);
  const hw = m.w * 0.44, hd = m.d * 0.40;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.94, -hd * 0.94, hw * 0.94, hd * 0.94),
    0.012, 0.28 * m.heightScale, 2, m.wc(HANOK_TIMBER), CYBER_GLASS, WARM_LIT, m.on, m.seed, HANOK_TILE, false
  );
  emitHanokRoof(f, hw * 0.96, hd * 0.96, yTop + 0.002, 0.12, m.on, NEON_CYAN);
  // timber posts, white plaster plinth and paper lanterns under the eaves
  for (const face of faces(hw * 0.94, hd * 0.94)) {
    panel(f, face, -face.half, face.half, 0.012, 0.034, ZEBRA, 0.004);
    for (let i = 0; i < 4; i++) {
      const t = -face.half + 0.006 + (i * (face.half * 2 - 0.024)) / 3;
      panel(f, face, t, t + 0.012, 0.034, yTop - 0.004, HANOK_TILE, 0.0055);
    }
  }
  if (!m.boarded) {
    emitSignStack(f, front(hw * 0.94, hd * 0.94), hw * 0.72, 0.05, 2, m.seed, m.on, 0.05);
    for (const t of [-0.5, 0.15]) {
      panel(f, front(hw * 0.94, hd * 0.94), t * hw - 0.016, t * hw + 0.016, yTop - 0.05, yTop - 0.012, m.on ? rgb('#ff6a4a') : rgb('#d4503c'), 0.022, m.on ? 2.7 : 0, m.on ? f.b.e : f.b.s);
    }
  }
}

export function buildNeoSeoulEuljiroShop(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, SLATE_PANEL);
  const hw = m.w * 0.45, hd = m.d * 0.41;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.34 * m.heightScale, 3, m.wc(CONCRETE_WARM), TEAL_GLASS, AMBER_LIT, m.on, m.seed + 5, SLATE_PANEL, true
  );
  emitNeonBand(f, hw, hd, 0.13, NEON_MAGENTA, m.on);
  emitBladeSign(f, hw * 0.78, hd + 0.018, 0.16, 0.14, NEON_CYAN, m.on);
  f.box(f.b.m, 0, yTop + 0.002, 0, hw * 1.1, 0.05, hd * 0.9, ROOF_PAINT, { noBottom: true });
  if (!m.boarded) {
    emitShopBoards(f, front(hw, hd), 0.085, m.seed, m.on);
    emitSignStack(f, front(hw, hd), -hw * 0.68, 0.17, 3, m.seed + 1, m.on);
    emitSignStack(f, right(hw, hd), hd * 0.3, 0.17, 2, m.seed + 3, m.on);
  }
  emitRoofKit(f, hw * 0.55, hd * 0.45, yTop + 0.052, m.seed);
}

export function buildNeoSeoulHongdaeCafe(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, SLATE_PANEL);
  const hw = m.w * 0.45, hd = m.d * 0.42;
  f.box(f.b.g, 0, 0.012, 0, hw * 1.9, 0.13, hd * 1.9, dayGlassTint(CYBER_GLASS, NEON_CYAN, m.on, 0.16), { e: m.on ? 0.48 : 0 });
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.96, -hd * 0.96, hw * 0.96, hd * 0.96),
    0.144, 0.28 * m.heightScale, 2, m.wc(rgb('#e58f6a')), CYBER_GLASS, COOL_LIT, m.on, m.seed + 11, ROOF_PAINT, true
  );
  emitNeonBand(f, hw * 0.96, hd * 0.96, yTop - 0.02, NEON_AMBER, m.on);
  // rooftop cafe: two parasols and the AC unit
  if (!m.boarded) {
    parasol(f, -hw * 0.45, yTop + 0.011, hd * 0.2, NEON_MAGENTA, 0.07);
    parasol(f, hw * 0.3, yTop + 0.011, hd * 0.45, NEON_AMBER, 0.07);
  }
  block(f, hw * 0.3, yTop + 0.001, -hd * 0.35, 0.08, 0.032, 0.06, ZEBRA, TITANIUM_LIGHT);
  if (!m.boarded) {
    emitShopBoards(f, front(hw * 0.96, hd * 0.96), 0.146, m.seed + 2, m.on);
    emitSignStack(f, front(hw * 0.96, hd * 0.96), hw * 0.7, 0.19, 2, m.seed + 4, m.on, 0.06);
  }
}

export function buildNeoSeoulItaewonVilla(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, CONCRETE_WARM);
  const hw = m.w * 0.43, hd = m.d * 0.40;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.22 * m.heightScale, 2, m.wc(CONCRETE_WARM), TEAL_GLASS, WARM_LIT, m.on, m.seed + 13, SLATE_PANEL, false
  );
  const y2 = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.80, -hd * 0.84, hw * 0.92, hd * 0.78),
    y1 + 0.002, 0.20 * m.heightScale, 2, m.wc(TITANIUM_LIGHT), CYBER_GLASS, WARM_LIT, m.on, m.seed + 17, SLATE_PANEL, false
  );
  // Centered cleanly on the upper offset volume (cx = +0.06*hw, cz = -0.03*hd, half-size 0.86*hw x 0.81*hd)
  const b = m.on ? f.b.e : f.b.m;
  const nc = m.on ? NEON_CYAN : TITANIUM_LIGHT;
  const ne = m.on ? 3.72 : 0;
  const cu = hw * 0.06, cv = -hd * 0.03, rhu = hw * 0.86, rhv = hd * 0.81;
  f.box(b, cu, y2 - 0.015, cv + rhv + 0.008, rhu * 1.92, 0.016, 0.008, nc, { e: ne });
  f.box(b, cu, y2 - 0.015, cv - rhv - 0.008, rhu * 1.92, 0.016, 0.008, nc, { e: ne });
  f.box(b, cu + rhu + 0.008, y2 - 0.015, cv, 0.008, 0.016, rhv * 1.92, nc, { e: ne });
  f.box(b, cu - rhu - 0.008, y2 - 0.015, cv, 0.008, 0.016, rhv * 1.92, nc, { e: ne });
  // planted roof terrace on the set-back and a lit porch
  patch(f, -hw * 0.94, -hd * 0.9, -hw * 0.84, hd * 0.9, y1 + 0.0035, ROOF_PAINT);
  patch(f, -hw * 0.8, hd * 0.83, hw * 0.9, hd * 0.94, y1 + 0.0035, ROOF_PAINT);
  patch(f, cu - rhu * 0.8, cv - rhv * 0.8, cu + rhu * 0.8, cv + rhv * 0.8, y2 + 0.013, ROOF_PAINT);
  if (!m.boarded) {
    bush(f, -hw * 0.6, y1 + 0.003, hd * 0.88, 0.022);
    bush(f, hw * 0.5, y1 + 0.003, hd * 0.88, 0.026);
    panel(f, front(hw, hd), -hw * 0.18, hw * 0.06, 0.012, 0.08, HANOK_TIMBER, 0.004);
    lamp(f, hw * 0.3, 0.01, hd + 0.035, m.on, 0.085);
  }
}

/** Near-LOD cyberpunk rooftop helipad with corner cyan landing pips (zero emissive when `!on`). */
function emitCyberHelipad(f: Frame, y: number, r: number, on: boolean): void {
  detail(f, () => {
    f.cyl(f.b.s, 0, y + 0.003, 0, r, 0.010, GRAPHITE_TRIM, 8);
    const bar = r * 0.58;
    f.box(f.b.s, -bar * 0.42, y + 0.014, 0, 0.012, 0.004, bar, TITANIUM_LIGHT);
    f.box(f.b.s, bar * 0.42, y + 0.014, 0, 0.012, 0.004, bar, TITANIUM_LIGHT);
    f.box(f.b.s, 0, y + 0.014, 0, bar * 0.72, 0.004, 0.012, TITANIUM_LIGHT);
    if (on) {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          f.box(f.b.e, sx * r * 0.72, y + 0.014, sz * r * 0.72, 0.012, 0.008, 0.012, NEON_CYAN, { e: 3.72 });
        }
      }
    }
  });
}

// ------------------------------------------------------------------ D2: MEDIUM DENSITY (6)

export function buildNeoSeoulSeongsuLoft(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, GRAPHITE_TRIM);
  const hw = m.w * 0.45, hd = m.d * 0.43;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.58 * m.heightScale, 5, m.wc(SLATE_PANEL), CYBER_GLASS, WARM_LIT, m.on, m.seed + 23, TITANIUM_LIGHT, false
  );
  emitNeonBand(f, hw, hd, yTop - 0.02, NEON_CYAN, m.on);
  emitBladeSign(f, -hw * 0.76, hd + 0.018, 0.20, 0.24, NEON_MAGENTA, m.on);
  emitCyberHelipad(f, yTop, Math.min(hw, hd) * 0.56, m.on);
  if (!m.boarded) {
    emitShopBoards(f, front(hw, hd), 0.075, m.seed, m.on);
    emitSignStack(f, right(hw, hd), -hd * 0.62, 0.2, 3, m.seed + 2, m.on);
  }
}

export function buildNeoSeoulGangnamMediaBlock(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, SLATE_PANEL);
  const hw = m.w * 0.46, hd = m.d * 0.44;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.62 * m.heightScale, 5, m.wc(GRAPHITE_TRIM), CYBER_GLASS, COOL_LIT, m.on, m.seed + 29, TITANIUM_LIGHT, true
  );
  // Media screen billboard on +V face (dark bezel + cleanly proud true-hue steady cyan screen)
  f.box(f.b.s, 0, 0.23, hd + 0.008, hw * 1.38, 0.24, 0.008, GRAPHITE_TRIM);
  f.box(
    m.on ? f.b.e : f.b.g,
    0, 0.24, hd + 0.016, hw * 1.30, 0.21, 0.006,
    m.on ? NEON_CYAN : CYBER_GLASS,
    { e: m.on ? 3.65 : 0 }
  );
  emitNeonBand(f, hw, hd, yTop - 0.02, NEON_VIOLET, m.on);
  // programme on the big screen: magenta swoosh, violet ticker
  const screen: Face = { side: 0, plane: hd + 0.019, half: hw };
  panel(f, screen, -hw * 0.56, -hw * 0.08, 0.3, 0.42, NEON_MAGENTA, 0.0028, m.on ? 3.65 : 0, m.on ? f.b.e : f.b.s);
  panel(f, screen, hw * 0.02, hw * 0.54, 0.36, 0.385, ZEBRA, 0.0028);
  panel(f, screen, hw * 0.02, hw * 0.36, 0.31, 0.335, ZEBRA, 0.0028);
  panel(f, screen, -hw * 0.6, hw * 0.6, 0.252, 0.274, NEON_VIOLET, 0.0028, m.on ? 3.65 : 0, m.on ? f.b.e : f.b.s);
  if (!m.boarded) emitShopBoards(f, front(hw, hd), 0.1, m.seed + 1, m.on);
  emitRoofKit(f, hw, hd, yTop, m.seed);
}

export function buildNeoSeoulMyeongdongArcade(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, GRAPHITE_TRIM);
  const hw = m.w * 0.46, hd = m.d * 0.43;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.56 * m.heightScale, 4, m.wc(TITANIUM_LIGHT), TEAL_GLASS, AMBER_LIT, m.on, m.seed + 31, SLATE_PANEL, true
  );
  emitNeonBand(f, hw, hd, 0.16, NEON_MAGENTA, m.on);
  emitNeonBand(f, hw, hd, yTop - 0.02, NEON_CYAN, m.on);
  emitBladeSign(f, hw * 0.80, hd + 0.018, 0.18, 0.26, NEON_AMBER, m.on);
  if (!m.boarded) {
    emitShopBoards(f, front(hw, hd), 0.09, m.seed + 3, m.on);
    emitSignStack(f, front(hw, hd), -hw * 0.7, 0.2, 4, m.seed, m.on);
    emitSignStack(f, front(hw, hd), hw * 0.12, 0.2, 3, m.seed + 2, m.on);
    emitSignStack(f, right(hw, hd), hd * 0.55, 0.2, 3, m.seed + 4, m.on);
  }
  emitRoofKit(f, hw, hd, yTop, m.seed + 1);
}

export function buildNeoSeoulApgujeongFlats(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, CONCRETE_WARM);
  const hw = m.w * 0.45, hd = m.d * 0.43;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.36 * m.heightScale, 3, m.wc(CONCRETE_WARM), CYBER_GLASS, WARM_LIT, m.on, m.seed + 37, TITANIUM_LIGHT, false
  );
  const y2 = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.82, -hd * 0.82, hw * 0.82, hd * 0.82),
    y1 + 0.002, 0.30 * m.heightScale, 3, m.wc(TITANIUM_LIGHT), TEAL_GLASS, WARM_LIT, m.on, m.seed + 41, SLATE_PANEL, false
  );
  emitNeonBand(f, hw * 0.82, hd * 0.82, y2 - 0.018, NEON_VIOLET, m.on, 0.018);
  patch(f, -hw * 0.68, -hd * 0.68, hw * 0.68, hd * 0.68, y2 + 0.013, ROOF_PAINT);
  patch(f, -hw * 0.96, hd * 0.85, hw * 0.96, hd * 0.96, y1 + 0.011, ROOF_PAINT);
  patch(f, hw * 0.85, -hd * 0.96, hw * 0.96, hd * 0.83, y1 + 0.011, ROOF_PAINT);
  if (!m.boarded) {
    for (let i = 0; i < 4; i++) bush(f, -hw * 0.7 + i * hw * 0.46, y1 + 0.011, hd * 0.9, 0.02);
    emitSignStack(f, front(hw, hd), -hw * 0.72, 0.07, 3, m.seed + 5, m.on, 0.06);
  }
}

export function buildNeoSeoulYongsanTechHub(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, SLATE_PANEL);
  const r = m.rSafe * 0.90;
  const yTop = emitCurtainRingStack(
    f, (t) => regularRing(8, r * (1 - t * 0.08), r * (1 - t * 0.08), Math.PI / 8),
    0.012, 0.62 * m.heightScale, 5, m.wc(TITANIUM_LIGHT), CYBER_GLASS, COOL_LIT, m.on, m.seed + 43, SLATE_PANEL, true
  );
  // Dark mechanical roof crown ringed by a crisp steady cyan holo-collar
  f.cyl(f.b.s, 0, yTop + 0.003, 0, r * 0.58, 0.036, GRAPHITE_TRIM, 10);
  f.cyl(m.on ? f.b.e : f.b.m, 0, yTop + 0.020, 0, r * 0.62, 0.014, m.on ? NEON_CYAN : TITANIUM_LIGHT, 10, r * 0.62, undefined, m.on ? 3.74 : 0);
  if (!m.boarded) {
    for (const [u, v] of [[-1, 1], [1, 1], [1, -1]]) bush(f, u * (lot.hu - 0.085), 0.01, v * (lot.hv - 0.085), 0.034);
    lamp(f, 0, 0.01, lot.hv - 0.1, m.on, 0.1);
  }
}

export function buildNeoSeoulMapoNeonTerrace(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, SLATE_PANEL);
  const hw = m.w * 0.45, hd = m.d * 0.43;
  const yTop = emitCurtainRingStack(
    f, (t) => rectRing(-hw * (1 - t * 0.14), -hd * (1 - t * 0.14), hw * (1 - t * 0.14), hd * (1 - t * 0.14)),
    0.012, 0.60 * m.heightScale, 5, m.wc(SLATE_PANEL), TEAL_GLASS, WARM_LIT, m.on, m.seed + 47, TITANIUM_LIGHT, false
  );
  emitHanokRoof(f, hw * 0.86, hd * 0.86, yTop + 0.002, 0.11, m.on, NEON_MAGENTA);
  if (!m.boarded) {
    emitShopBoards(f, front(hw * 0.995, hd * 0.995), 0.062, m.seed + 4, m.on);
    for (const t of [-0.72, 0.72]) bush(f, t * hw, 0.01, hd + 0.03, 0.026);
  }
}

// ------------------------------------------------------------------ D3: NEO-SEOUL CYBERPUNK MEGATOWERS (10)

export function buildNeoSeoulLotteSpire(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, SLATE_PANEL);
  const r = m.rSafe * 0.92;
  // Lotte World Tower inspired sleek tapering cone with split lantern crown
  const yTop = emitCurtainRingStack(
    f, (t) => {
      const s = 1 - t * 0.62;
      return regularRing(12, r * s, r * s, 0);
    },
    0.012, 1.62 * m.heightScale, 13, m.wc(TITANIUM_LIGHT), CYBER_GLASS, COOL_LIT, m.on, m.seed + 53, SLATE_PANEL, true
  );
  const rTip = r * 0.36;
  f.cyl(f.b.s, 0, yTop + 0.002, 0, rTip * 0.94, 0.056, GRAPHITE_TRIM, 12, rTip * 0.82);
  f.cyl(m.on ? f.b.e : f.b.m, 0, yTop + 0.034, 0, rTip, 0.016, m.on ? NEON_CYAN : TITANIUM_LIGHT, 12, rTip * 0.96, undefined, m.on ? 3.74 : 0);
  emitSpireBeacon(f, 0, 0, yTop + 0.060, 0.016, 0.14, m.on, NEON_CYAN);
}

export function buildNeoSeoulDongdaemunCurve(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, SLATE_PANEL);
  const r = m.rSafe * 0.92;
  // Fluid twisting silver-and-violet megatower
  const yTop = emitCurtainRingStack(
    f, (t) => regularRing(10, r * (0.94 - t * 0.18), r * (0.76 - t * 0.12), t * 0.95),
    0.012, 1.38 * m.heightScale, 11, m.wc(TITANIUM_LIGHT), TEAL_GLASS, COOL_LIT, m.on, m.seed + 59, TITANIUM_LIGHT, true
  );
  f.dome(f.b.m, 0, yTop + 0.002, 0, r * 0.56, TITANIUM_LIGHT, 10, 4, 0.7);
  emitSpireBeacon(f, 0, 0, yTop + r * 0.42, 0.018, 0.08, m.on, NEON_VIOLET);
}

export function buildNeoSeoulNamsanHoloTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, GRAPHITE_TRIM);
  const hw = m.w * 0.44, hd = m.d * 0.44;
  // Podium
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.36 * m.heightScale, 3, m.wc(SLATE_PANEL), CYBER_GLASS, COOL_LIT, m.on, m.seed + 61, TITANIUM_LIGHT, true
  );
  // Tall slender observation shaft
  const rShaft = m.rSafe * 0.36;
  const y2 = emitCurtainRingStack(
    f, () => regularRing(8, rShaft, rShaft, 0),
    y1 + 0.002, 0.92 * m.heightScale, 7, m.wc(TITANIUM_LIGHT), CYBER_GLASS, COOL_LIT, m.on, m.seed + 67, SLATE_PANEL, true
  );
  // Wide glowing observation pod (N Seoul Tower inspired, steady true-hue magenta collar)
  const rPod = m.rSafe * 0.72;
  f.cyl(f.b.s, 0, y2 + 0.002, 0, rPod, 0.14, m.wc(SLATE_PANEL), 12);
  f.cyl(m.on ? f.b.e : f.b.g, 0, y2 + 0.052, 0, rPod + 0.008, 0.036, m.on ? NEON_MAGENTA : CYBER_GLASS, 12, rPod + 0.008, undefined, m.on ? 3.74 : 0);
  emitSpireBeacon(f, 0, 0, y2 + 0.144, 0.018, 0.28 * m.heightScale, m.on, NEON_CYAN);
}

export function buildNeoSeoulCheonggyeSkybridge(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, SLATE_PANEL);
  const hw = m.w * 0.46, hd = m.d * 0.42;
  const tw = hw * 0.42;
  // Twin cyber towers linked by a glowing skybridge
  const yL = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd * 0.88, -hw + tw * 2, hd * 0.88),
    0.012, 1.32 * m.heightScale, 10, m.wc(SLATE_PANEL), CYBER_GLASS, COOL_LIT, m.on, m.seed + 71, TITANIUM_LIGHT, true
  );
  emitCurtainRingStack(
    f, () => rectRing(hw - tw * 2, -hd * 0.88, hw, hd * 0.88),
    0.012, 1.32 * m.heightScale, 10, m.wc(SLATE_PANEL), TEAL_GLASS, COOL_LIT, m.on, m.seed + 73, TITANIUM_LIGHT, true
  );
  const gap = Math.max(0.04, (hw - tw * 2) * 2 - 0.008);
  f.box(f.b.g, 0, yL * 0.66, 0, gap, 0.14, hd * 0.9, dayGlassTint(CYBER_GLASS, NEON_CYAN, m.on, 0.18), { e: m.on ? 0.45 : 0 });
  f.box(m.on ? f.b.e : f.b.m, 0, yL * 0.66 + 0.142, 0, gap, 0.022, hd * 0.94, m.on ? NEON_CYAN : TITANIUM_LIGHT, { e: m.on ? 3.74 : 0 });
  emitSpireBeacon(f, -hw + tw, 0, yL, 0.015, 0.10, m.on, NEON_MAGENTA);
  emitSpireBeacon(f, hw - tw, 0, yL, 0.015, 0.10, m.on, NEON_CYAN);
}

export function buildNeoSeoulCyberDiagrid(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, GRAPHITE_TRIM);
  const hw = m.w * 0.44, hd = m.d * 0.44;
  const yTop = emitCurtainRingStack(
    f, (t) => rectRing(-hw * (1 - t * 0.18), -hd * (1 - t * 0.18), hw * (1 - t * 0.18), hd * (1 - t * 0.18)),
    0.012, 1.42 * m.heightScale, 11, m.wc(GRAPHITE_TRIM), CYBER_GLASS, COOL_LIT, m.on, m.seed + 79, TITANIUM_LIGHT, true
  );
  emitNeonBand(f, hw * 0.92, hd * 0.92, yTop * 0.45, NEON_CYAN, m.on);
  emitNeonBand(f, hw * 0.84, hd * 0.84, yTop - 0.025, NEON_MAGENTA, m.on);
  emitSpireBeacon(f, 0, 0, yTop, 0.016, 0.12, m.on, RED_BEACON);
}

export function buildNeoSeoulYeouidoFinBlade(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, SLATE_PANEL);
  const hw = m.w * 0.46, hd = m.d * 0.34;
  const yTop = emitCurtainRingStack(
    f, (t) => rectRing(-hw * (1 - t * 0.10), -hd * (1 - t * 0.25), hw * (1 - t * 0.10), hd * (1 - t * 0.25)),
    0.012, 1.44 * m.heightScale, 11, m.wc(TITANIUM_LIGHT), CYBER_GLASS, COOL_LIT, m.on, m.seed + 83, SLATE_PANEL, true
  );
  // Sweeping metallic crown fin with slim steady amber top rail
  f.box(f.b.m, 0, yTop + 0.002, 0, hw * 1.6, 0.10, 0.024, GRAPHITE_TRIM);
  f.box(m.on ? f.b.e : f.b.m, 0, yTop + 0.102, 0, hw * 1.56, 0.020, 0.028, m.on ? NEON_AMBER : TITANIUM_LIGHT, { e: m.on ? 3.72 : 0 });
}

export function buildNeoSeoulSynthApex(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, GRAPHITE_TRIM);
  const hw = m.w * 0.45, hd = m.d * 0.44;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.56 * m.heightScale, 4, m.wc(SLATE_PANEL), TEAL_GLASS, COOL_LIT, m.on, m.seed + 89, GRAPHITE_TRIM, true
  );
  const y2 = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.76, -hd * 0.76, hw * 0.76, hd * 0.76),
    y1 + 0.002, 0.54 * m.heightScale, 5, m.wc(GRAPHITE_TRIM), CYBER_GLASS, COOL_LIT, m.on, m.seed + 97, TITANIUM_LIGHT, true
  );
  const y3 = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.52, -hd * 0.52, hw * 0.52, hd * 0.52),
    y2 + 0.002, 0.34 * m.heightScale, 3, m.wc(TITANIUM_LIGHT), TEAL_GLASS, WARM_LIT, m.on, m.seed + 101, SLATE_PANEL, true
  );
  emitNeonBand(f, hw * 0.76, hd * 0.76, y2 - 0.018, NEON_VIOLET, m.on);
  emitNeonBand(f, hw * 0.52, hd * 0.52, y3 - 0.018, NEON_CYAN, m.on);
  emitSpireBeacon(f, 0, 0, y3, 0.016, 0.14, m.on, NEON_CYAN);
}

export function buildNeoSeoulNeonArcology(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, SLATE_PANEL);
  const hw = m.w * 0.46, hd = m.d * 0.45;
  // Pyramidal stepped cyberpunk arcology
  const yTop = emitCurtainRingStack(
    f, (t) => rectRing(-hw * (1 - t * 0.48), -hd * (1 - t * 0.48), hw * (1 - t * 0.48), hd * (1 - t * 0.48)),
    0.012, 1.38 * m.heightScale, 10, m.wc(SLATE_PANEL), CYBER_GLASS, AMBER_LIT, m.on, m.seed + 103, GRAPHITE_TRIM, true
  );
  emitNeonBand(f, hw * 0.52, hd * 0.52, yTop - 0.02, NEON_AMBER, m.on);
  // Dark mechanical core crowned by a crisp magenta neon collar (never a solid glowing cube)
  f.box(f.b.s, 0, yTop + 0.002, 0, hw * 0.46, 0.088, hd * 0.46, GRAPHITE_TRIM);
  emitNeonBand(f, hw * 0.24, hd * 0.24, yTop + 0.070, NEON_MAGENTA, m.on, 0.016);
}

export function buildNeoSeoulPulseMonolith(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, GRAPHITE_TRIM);
  const hw = m.w * 0.42, hd = m.d * 0.42;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 1.46 * m.heightScale, 12, m.wc(GRAPHITE_TRIM), CYBER_GLASS, COOL_LIT, m.on, m.seed + 107, SLATE_PANEL, true
  );
  emitNeonBand(f, hw, hd, yTop * 0.33, NEON_CYAN, m.on);
  emitNeonBand(f, hw, hd, yTop * 0.66, NEON_VIOLET, m.on);
  emitNeonBand(f, hw, hd, yTop - 0.022, NEON_MAGENTA, m.on);
  emitSpireBeacon(f, 0, 0, yTop, 0.016, 0.12, m.on, NEON_MAGENTA);
}

export function buildNeoSeoulHanRiverCrown(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, SLATE_PANEL);
  const r = m.rSafe * 0.90;
  const yTop = emitCurtainRingStack(
    f, (t) => regularRing(6, r * (0.98 - t * 0.24), r * (0.98 - t * 0.24), Math.PI / 6),
    0.012, 1.44 * m.heightScale, 11, m.wc(TITANIUM_LIGHT), TEAL_GLASS, COOL_LIT, m.on, m.seed + 109, SLATE_PANEL, true
  );
  // Neo-hanok glowing crown pagoda on skyscraper top
  emitHanokRoof(f, r * 0.72, r * 0.72, yTop + 0.002, 0.16, m.on, NEON_CYAN);
}
