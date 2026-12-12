/**
 * Tokyo architectural style expansion across all 3 densities (Low D1, Medium D2, High D3 / Age 3 Skyline):
 *  - Low Density (D1): Modern Concrete Micro-House (Kyosho Jutaku), Shimokitazawa Corner Ramen & Izakaya,
 *    Setagaya Contemporary Timber House, Yanaka Kawara Tea House
 *  - Medium Density (D2): Omotesando Luxury Glass Boutique, Tokyo Manshon Condo Block,
 *    Akihabara Neon Electronics Arcade, Nakagin-Inspired Metabolist Capsule Block
 *  - High Density (D3 — Age 3): Sompo Japan Building (Shinjuku), NTT Docomo Yoyogi Building,
 *    Toranomon Hills Mori Tower
 */
import { RGB, rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Lot,
  P,
  awning,
  clockFace,
  detail,
  lampPost,
  pad,
  pick,
  pitchedRoof,
  windowedBlock,
} from '../kit.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  IRON_DARK,
  Pt2,
  RED_BEACON,
  WARM_LIT,
  clampFloorCount,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  emitStrut,
  lotMetrics,
  rectRing,
} from './shared.ts';
import { sakuraPlaza, tokyoStreet } from './dressing.ts';

const TOKYO_CONCRETE = rgb('#d2d5d9');
const TOKYO_CEDAR = rgb('#5d3e28');
const TOKYO_KAWARA = rgb('#566a85');
const TOKYO_PLASTER = rgb('#ebe7df');
const TOKYO_BEIGE_TILE = rgb('#ddd5c6');
const NOREN_RED = rgb('#c42e2e');
const NEON_CYAN = rgb('#38bdf8');
const NEON_PINK = rgb('#ec4899');
const NEON_YELLOW = rgb('#f59e0b');
const NEON_GREEN = rgb('#22c55e');
const SOMPO_CONCRETE = rgb('#cac5bc');
const SOMPO_GLASS = rgb('#35414d');
const DOCOMO_STONE = rgb('#d7dadf');
const DOCOMO_GREEN = rgb('#3f6b5a');
const TORANOMON_GLASS = rgb('#7fa6c2');
const TORANOMON_WHITE = rgb('#eceff2');

// ================================================================== LOW DENSITY (D1)

/** Modern Tokyo Board-Formed Concrete Micro-House (Kyosho Jutaku): minimalist architectural box with cedar alcove. */
export function buildTokyoMicroHouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const concrete = wc(TOKYO_CONCRETE);
  const cedar = wc(TOKYO_CEDAR);
  const roof = wc(P.flatRoof[0]);

  pad(f, -hu + 0.036, -hv + 0.036, hu - 0.036, hv - 0.036, wc(P.concrete[0]), 0, 0.01);

  // Sleek asymmetric narrow-lot Japanese modernist concrete volume
  const mu0 = u0 + w * 0.08;
  const mu1 = u1 - w * 0.08;
  const floors = clampFloorCount(lot, 2, 3);
  const yTop = windowedBlock(
    f,
    mu0,
    v0 + 0.02,
    mu1,
    v1 - 0.02,
    0.012,
    floors,
    { wall: concrete, trim: IRON_DARK, roof, lit, boarded, parapet: true },
    seed
  );

  // Recessed warm cedar wood entryway box & vertical architectural slit glazing on street front
  const mw = mu1 - mu0;
  f.box(s, -mw * 0.22, 0.014, v1 - 0.012, mw * 0.38, FLOOR_H * 0.92, 0.022, cedar);
  f.box(f.b.g, mw * 0.24, 0.012 + FLOOR_H * 0.4, v1 - 0.010, mw * 0.16, (floors - 0.4) * FLOOR_H, 0.010, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), {
    e: on ? 0.68 : 0,
  });

  // Compact cantilevered roof terrace deck railing
  f.rbox(s, mu0 + 0.04, v0 + 0.06, mu1 - 0.04, v1 - 0.06, yTop + 0.004, 0.016, cedar);
  tokyoStreet(lot, 'sign');
}

/** Shimokitazawa Corner Ramen & Izakaya Shop: timber/steel shopfront, red noren, glowing chochin lanterns & kanji sign. */
export function buildTokyoRamenShop(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const steelWall = wc(rgb('#545f6b'));
  const cedar = wc(TOKYO_CEDAR);
  const red = wc(NOREN_RED);
  const roof = wc(TOKYO_KAWARA);

  pad(f, -hu + 0.036, -hv + 0.036, hu - 0.036, hv - 0.036, wc(P.concrete[0]), 0, 0.01);
  const rv1 = v1 - 0.028;
  const y1 = windowedBlock(f, u0, v0, u1, rv1, 0.012, 1, { wall: cedar, trim: IRON_DARK, roof, lit, boarded, parapet: false, shop: true }, seed);
  const y2 = windowedBlock(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, rv1 - 0.01, y1 + 0.003, 1, { wall: steelWall, trim: cedar, roof, lit, boarded, parapet: true }, seed + 11);

  // Red Japanese noren entry curtain canopy + glowing warm lanterns under the eave
  awning(f, 0, u0 + 0.02, u1 - 0.02, rv1 + 0.004, y1 + 0.006, 0.048, red);
  if (on) {
    for (const lu of [-w * 0.28, w * 0.28]) {
      f.box(f.b.e, lu, y1 - 0.036, rv1 + 0.030, 0.024, 0.034, 0.024, RED_BEACON, { e: 1.35 });
    }
    // Projecting bright yellow-orange vertical street sign
    f.box(f.b.e, u1 + 0.020, 0.012 + FLOOR_H * 0.65, rv1 - 0.06, 0.014, FLOOR_H * 1.15, 0.044, NEON_YELLOW, { e: 1.35 });
  } else {
    f.box(met, u1 + 0.020, 0.012 + FLOOR_H * 0.65, rv1 - 0.06, 0.014, FLOOR_H * 1.15, 0.044, IRON_DARK);
  }
  // Rooftop AC unit
  f.box(s, u0 + 0.14, y2 + 0.004, v0 + 0.14, 0.12, 0.045, 0.10, wc(P.hvac));
  tokyoStreet(lot, 'lantern');
}

/** Setagaya Contemporary Suburban Japanese Home: crisp charcoal & white two-tone home with cedar screen & shed roof. */
export function buildTokyoSetagayaHome(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { v0, v1, w, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const charcoal = wc(rgb('#525d6a'));
  const plaster = wc(TOKYO_PLASTER);
  const cedar = wc(TOKYO_CEDAR);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn), 0, 0.01);
  const bw = Math.min(w - 0.06, 0.70);
  const bd = Math.min(v1 - v0 - 0.08, 0.58);
  const su0 = -bw * 0.5;
  const su1 = bw * 0.5;
  const sv1 = Math.min(hv - 0.14, bd * 0.5);
  const sv0 = sv1 - bd;
  // Stone garden entry path
  f.rbox(s, -0.04, sv1 + 0.002, 0.04, hv - 0.03, 0.010, 0.005, wc(P.paving));
  const y1 = windowedBlock(f, su0, sv0, su1, sv1 - 0.02, 0.012, 1, { wall: charcoal, trim: plaster, roof: charcoal, lit, boarded, parapet: false }, seed);
  const y2 = windowedBlock(f, su0, sv0, su1, sv1, y1 + 0.003, 1, { wall: plaster, trim: charcoal, roof: charcoal, lit, boarded, parapet: false }, seed + 7);

  // Overhanging Japanese mono-pitch shed roof (sloping cleanly from sv0 high to sv1 low)
  const rx0 = su0 - 0.016;
  const rx1 = su1 + 0.016;
  const rz0 = sv0 - 0.016;
  const rz1 = sv1 + 0.020;
  const yLo = y2 + 0.004;
  const yHi = yLo + 0.105;
  f.quad(s, [rx0, yLo, rz1], [rx1, yLo, rz1], [rx1, yHi, rz0], [rx0, yHi, rz0], charcoal);
  f.quad(s, [rx1, y2, rz0], [rx0, y2, rz0], [rx0, yHi, rz0], [rx1, yHi, rz0], plaster);
  f.tri(s, [rx1, y2, rz1], [rx1, y2, rz0], [rx1, yHi, rz0], plaster);
  f.tri(s, [rx0, y2, rz0], [rx0, y2, rz1], [rx0, yHi, rz0], plaster);

  // Vertical cedar privacy louver screen on upper balcony
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const lu = su0 + 0.06 + ((bw * 0.36) * i) / 3;
      f.box(s, lu, y1 + 0.01, sv1 + 0.006, 0.010, FLOOR_H * 0.85, 0.010, cedar);
    }
    if (!boarded) {
      lampPost(f, su1 + 0.04, hv - 0.052, 0.01, 0.08, on);
      if (su0 > -hu + 0.14) f.tree(-hu + 0.10, hv - 0.10, 0.44, lot.r(462));
    }
  });
  tokyoStreet(lot, 'sign');
}

/** Yanaka Kawara Tea House & Bakery: two-tiered plaster & dark-cedar traditional pavilion with deep tiled eaves. */
export function buildTokyoTeaHouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const cedar = wc(TOKYO_CEDAR);
  const plaster = wc(TOKYO_PLASTER);
  const kawara = wc(TOKYO_KAWARA);

  pad(f, -hu + 0.036, -hv + 0.036, hu - 0.036, hv - 0.036, wc(rgb('#788964')), 0, 0.01);
  const y1 = windowedBlock(f, u0, v0, u1, v1, 0.012, 1, { wall: cedar, trim: plaster, roof: kawara, lit, boarded, parapet: false, shop: true }, seed);
  // Deep projecting first-floor Kawara skirt eave
  f.rbox(s, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, y1 + 0.002, 0.024, kawara);
  const ins = Math.min(0.09, Math.min(w, d) * 0.14);
  const y2 = windowedBlock(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins, y1 + 0.028, 1, { wall: plaster, trim: cedar, roof: kawara, lit, boarded, parapet: false }, seed + 13);
  pitchedRoof(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins, y2, 0.13, kawara, {
    kind: 'hip',
    overhang: 0.036,
    lit: boarded ? 0 : lit,
    seed,
    trim: shade(kawara, 1.25),
  });
  if (on) {
    // Warm shoji lantern glowing near entrance
    f.box(f.b.e, 0, 0.012 + FLOOR_H * 0.55, v1 + 0.014, 0.032, 0.042, 0.020, WARM_LIT, { e: 1.25 });
  }
  tokyoStreet(lot, 'lantern');
}

// ================================================================== MEDIUM DENSITY (D2)

/** Omotesando Luxury Glass Boutique: Prada/Aoyama-inspired sculptural crystal diamond-braced flagship cube! */
export function buildTokyoOmotesandoBoutique(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(rgb('#88c0d4'));
  const frame = wc(TORANOMON_WHITE);

  pad(f, -hu + 0.036, -hv + 0.036, hu - 0.036, hv - 0.036, wc(P.concrete[2]), 0, 0.01);

  const hw = w * 0.44;
  const hd = d * 0.44;
  const totalH = Math.max(0.54, 0.66 * Math.min(1.45, heightScale));

  // Luminous crystal glass cube with crisp white floor slabs
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    0.012,
    totalH,
    5,
    frame,
    boarded ? rgb('#27323b') : glass,
    WARM_LIT,
    on,
    seed,
    frame
  );

  // Iconic Prada Aoyama / Omotesando exterior diagonal diamond steel lattice across street front & sides!
  const levels = 3;
  const lvH = (yTop - 0.02) / levels;
  for (let lv = 0; lv < levels; lv++) {
    const y0 = 0.016 + lv * lvH;
    const y1 = y0 + lvH;
    const fv = hd + 0.012;
    emitStrut(f, met, [-hw, y0, fv], [0, y1, fv], 0.008, frame);
    emitStrut(f, met, [0, y0, fv], [hw, y1, fv], 0.008, frame);
    emitStrut(f, met, [0, y0, fv], [-hw, y1, fv], 0.008, frame);
    emitStrut(f, met, [hw, y0, fv], [0, y1, fv], 0.008, frame);
  }
  // Dramatic sculptural pitched glass-prism flagship roof
  const peakY = yTop + Math.max(0.14, Math.min(w, d) * 0.22);
  emitLoft(
    f,
    f.b.g,
    rectRing(-hw, -hd, hw, hd),
    rectRing(-hw * 0.45, -hd * 0.12, hw * 0.45, hd * 0.12),
    yTop + 0.002,
    peakY,
    boarded ? rgb('#27323b') : dayGlassTint(glass, WARM_LIT, on, 0.16),
    frame,
    on ? 0.21 : 0,
    true
  );
  tokyoStreet(lot, 'sign');
}

/** Tokyo Manshon Mid-Rise Condo Block: beige ceramic-tiled urban apartment with continuous glass balconies & stair tower. */
export function buildTokyoManshon(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const tile = wc(TOKYO_BEIGE_TILE);
  const trim = wc(rgb('#4d5762'));
  const roof = wc(P.flatRoof[0]);

  pad(f, -hu + 0.036, -hv + 0.036, hu - 0.036, hv - 0.036, wc(P.concrete[1]), 0, 0.01);
  const floors = Math.max(5, Math.min(8, Math.round(5.4 * Math.min(1.4, heightScale))));
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1 - 0.03,
    0.012,
    floors,
    { wall: tile, trim, roof, lit, boarded, parapet: true, shop: true },
    seed
  );

  // Stacked continuous Japanese residential balcony slabs + frosted glass railings along +v
  for (let fl = 1; fl < floors; fl++) {
    const by = 0.012 + fl * FLOOR_H + 0.005;
    f.box(s, 0, by, v1 - 0.010, w * 0.92, 0.012, 0.034, shade(tile, 0.90));
    f.box(f.b.g, 0, by + 0.012, v1 + 0.005, w * 0.90, 0.030, 0.006, P.winDay);
  }
  // Rooftop elevator machine penthouse
  f.rbox(s, u0 + w * 0.14, v0 + d * 0.14, u0 + w * 0.48, v0 + d * 0.44, yTop + 0.004, 0.075, shade(tile, 0.85), { top: roof });
  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.052, 0.01, 0.085, on);
  });
  tokyoStreet(lot, 'sign');
}

/** Akihabara Neon Arcade & Electronics Building: dense stacked multi-color LED billboards (strictly gated on `on`!). */
export function buildTokyoAkihabaraArcade(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, heightScale, boarded, on, lit, wc, seed } = m;
  const met = f.b.m;

  const darkWall = wc(rgb('#3b424c'));
  const roof = wc(P.flatRoof[0]);
  const neonCols: RGB[] = [NOREN_RED, NEON_CYAN, NEON_YELLOW, NEON_PINK, NEON_GREEN];

  pad(f, -hu + 0.036, -hv + 0.036, hu - 0.036, hv - 0.036, wc(P.concrete[1]), 0, 0.01);
  const floors = Math.max(4, Math.min(8, Math.round(5.0 * Math.min(1.4, heightScale))));
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1 - 0.02,
    0.012,
    floors,
    { wall: darkWall, trim: IRON_DARK, roof, lit, boarded, parapet: true, shop: true },
    seed
  );

  // Stacked glowing Akihabara horizontal billboard bands on front (+v) face + dual vertical blade signs!
  for (let fl = 1; fl < Math.min(floors, 6); fl++) {
    const col = pick(neonCols, fl * 13 + Math.floor(lot.r(467) * 53));
    const sy = 0.012 + fl * FLOOR_H + 0.012;
    const sw = w * 0.82;
    f.box(met, 0, sy, v1 - 0.006, sw, FLOOR_H * 0.62, 0.016, IRON_DARK);
    if (on) {
      f.box(f.b.e, 0, sy + 0.008, v1 + 0.005, sw - 0.024, FLOOR_H * 0.48, 0.006, col, { e: 1.35 });
    }
  }
  // Rooftop giant Akihabara glowing crown billboard
  const topW = w * 0.78;
  f.box(met, 0, yTop + 0.004, 0, topW, 0.115, 0.026, IRON_DARK);
  if (on) {
    const crownCol = pick(neonCols, lot.r(468));
    f.box(f.b.e, 0, yTop + 0.016, 0.018, topW - 0.03, 0.085, 0.006, crownCol, { e: 1.4 });
  }
  tokyoStreet(lot, 'sign');
}

/** Nakagin-Inspired Metabolist Capsule Block: twin concrete shafts studded with cantilevered white living capsules! */
export function buildTokyoCapsuleBlock(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, on, wc } = m;
  const s = f.b.s;

  const coreCol = wc(rgb('#7b828b'));
  const capWhite = wc(rgb('#ebe9e3'));
  const capTint = wc(rgb('#dad7ce'));

  pad(f, -hu + 0.036, -hv + 0.036, hu - 0.036, hv - 0.036, wc(P.concrete[1]), 0, 0.01);

  const totalH = Math.max(0.46, 0.58 * Math.min(1.4, heightScale));
  const coreW = Math.max(0.10, w * 0.28);
  const coreD = Math.max(0.10, d * 0.28);

  // Central brutalist concrete service core
  f.box(s, 0, 0.012, 0, coreW, totalH + 0.05, coreD, coreCol, { top: shade(coreCol, 0.88) });

  // Stacked cantilevered white modular Metabolist capsules alternating around the core, each with a glowing porthole!
  const tiers = Math.max(4, Math.min(7, Math.round(totalH / 0.105)));
  const capH = 0.082;
  const capLen = Math.max(0.11, Math.min(w, d) * 0.30);
  const capW = Math.max(0.09, Math.min(w, d) * 0.24);
  const stepY = totalH / tiers;

  for (let i = 0; i < tiers; i++) {
    const cy = 0.016 + i * stepY;
    const alt = i % 2 === 0;
    const col = alt ? capWhite : capTint;
    const offsets: Array<[number, number, number, number]> = alt
      ? [
          [coreW * 0.5 + capLen * 0.45, coreD * 0.32, capLen, capW],
          [-coreW * 0.5 - capLen * 0.45, -coreD * 0.32, capLen, capW],
          [-coreW * 0.25, coreD * 0.5 + capLen * 0.42, capW, capLen],
        ]
      : [
          [coreW * 0.5 + capLen * 0.45, -coreD * 0.32, capLen, capW],
          [-coreW * 0.5 - capLen * 0.45, coreD * 0.32, capLen, capW],
          [coreW * 0.25, -coreD * 0.5 - capLen * 0.42, capW, capLen],
        ];
    for (let k = 0; k < offsets.length; k++) {
      const [cu, cv, su, sv] = offsets[k];
      if (Math.abs(cu) + su * 0.5 < hu - 0.025 && Math.abs(cv) + sv * 0.5 < hv - 0.025) {
        f.box(s, cu, cy, cv, su, capH, sv, col, { top: shade(col, 1.04) });
        // Iconic circular/square capsule porthole window on the front-facing capsule face
        const isLit = on && ((i + k) % 3 !== 0);
        const capE = isLit ? 0.56 + ((i * 7 + k * 13) % 11) * 0.028 : 0;
        f.box(f.b.g, cu, cy + capH * 0.28, cv + sv * 0.5 + 0.004, su * 0.36, capH * 0.42, 0.006, dayGlassTint(P.winDay, WARM_LIT, isLit, 0.16), {
          e: capE,
        });
      }
    }
  }
  tokyoStreet(lot, 'sign');
}

// ================================================================== HIGH DENSITY (D3 — AGE 3 SKYSCRAPERS)

/**
 * Sompo Japan Building (Nishi-Shinjuku, Tokyo — Yoshikazu Uchida, 43 stories, 200 m).
 * Unmistakable flared-skirt silhouette widening dramatically outward at its base like a Japanese castle
 * stone wall (ishigaki) or Mount Fuji, rising into a sleek pale-concrete & dark-glass shaft!
 */
export function buildTokyoSompoTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const stone = wc(SOMPO_CONCRETE);
  const glass = wc(SOMPO_GLASS);

  pad(f, -hu + 0.036, -hv + 0.036, hu - 0.036, hv - 0.036, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  const maxHw = w * 0.45;
  const maxHd = Math.min(d * 0.38, maxHw * 0.85);
  // Sweeping concave Mount-Fuji / kimono skirt curve: wide flared base (1.0) narrowing gracefully to slender shaft (0.58)
  const sompoRing = (t: number): Pt2[] => {
    const flare = Math.pow(Math.max(0, 1 - t * 2.2), 2.1); // sweeping curved skirt in lower 45%!
    const sx = 0.62 + 0.38 * flare;
    const sz = 0.56 + 0.44 * flare;
    return rectRing(-maxHw * sx, -maxHd * sz, maxHw * sx, maxHd * sz);
  };

  const totalH = Math.max(1.12, 1.34 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    sompoRing,
    0.012,
    totalH,
    Math.max(11, Math.round(12 * heightScale)),
    stone,
    boarded ? rgb('#232930') : glass,
    WARM_LIT,
    on,
    seed,
    stone
  );

  // Subtle top Art Museum observatory cornice (42nd-fl Seiji Togo Museum)
  const topR = sompoRing(1.0);
  emitLoft(f, s, topR, topR, yTop + 0.002, yTop + 0.042, shade(stone, 0.92), stone, 0, true);
  const hwTop = maxHw * 0.60;
  const hdTop = maxHd * 0.54;
  f.box(
    f.b.g,
    0,
    yTop + 0.046,
    0,
    hwTop * 1.4,
    0.022,
    hdTop * 1.4,
    boarded ? rgb('#232930') : dayGlassTint(glass, AMBER_LIT, on, 0.16),
    { e: on ? 0.22 : 0 }
  );
}

/**
 * NTT Docomo Yoyogi Building (Shibuya/Shinjuku, Tokyo — 240 m roof / 272 m tip).
 * Tokyo's unmistakable Art Deco telecom skyscraper featuring stepped green-and-silver setbacks,
 * a GIANT illuminated 15-meter clock face near the upper shaft, and tall red-and-white telecom spire!
 */
export function buildTokyoDocomoTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(DOCOMO_STONE);
  const accent = wc(DOCOMO_GREEN);
  const roof = wc(P.flatRoof[0]);

  pad(f, -hu + 0.036, -hv + 0.036, hu - 0.036, hv - 0.036, wc(P.concrete[1]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // 1. Broad lower pedestal block
  const y1 = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    Math.max(3, Math.round(3.2 * heightScale)),
    { wall: stone, trim: accent, roof, lit, boarded, parapet: false, shop: true, office: true },
    seed
  );

  // 2. Main stepped shaft
  const mU0 = u0 + w * 0.13;
  const mU1 = u1 - w * 0.13;
  const mV0 = v0 + d * 0.13;
  const mV1 = v1 - d * 0.13;
  const y2 = windowedBlock(
    f,
    mU0,
    mV0,
    mU1,
    mV1,
    y1 + 0.004,
    Math.max(5, Math.round(6.0 * heightScale)),
    { wall: stone, trim: accent, roof, lit, boarded, parapet: false, office: true, piers: true },
    seed + 13
  );

  // 3. Upper Clock Tower block housing the iconic giant 15-meter NTT Docomo illuminated clock faces!
  const cU0 = u0 + w * 0.22;
  const cU1 = u1 - w * 0.22;
  const cV0 = v0 + d * 0.22;
  const cV1 = v1 - d * 0.22;
  const cw = cU1 - cU0;
  const cd = cV1 - cV0;
  const clockBlockH = Math.max(0.24, 0.28 * heightScale);
  f.rbox(s, cU0, cV0, cU1, cV1, y2 + 0.004, clockBlockH, stone, { top: accent });
  const clockR = Math.max(0.048, Math.min(cw, cd) * 0.34);
  const clockY = y2 + 0.004 + clockBlockH * 0.54;
  // Giant glowing clocks on +v and +u street-visible faces (strictly gated on `on`)
  clockFace(f, 0, cV1 + 0.006, 0, 1, clockY, clockR, on);
  clockFace(f, cU1 + 0.006, 0, 1, 0, clockY, clockR, on);

  // 4. Stepped Neo-Gothic weather-forecast crown pyramid + tall telecom lattice spire!
  const yCrown0 = y2 + 0.008 + clockBlockH;
  const pyrH = Math.max(0.18, 0.20 * heightScale);
  const botRing = rectRing(cU0 + cw * 0.10, cV0 + cd * 0.10, cU1 - cw * 0.10, cV1 - cd * 0.10);
  const topRing = rectRing(-cw * 0.14, -cd * 0.14, cw * 0.14, cd * 0.14);
  emitLoft(f, f.b.g, botRing, topRing, yCrown0, yCrown0 + pyrH, dayGlassTint(accent, COOL_LIT, on, 0.16), accent, on ? 0.22 : 0, true);

  // Tall red-and-white Japanese telecom antenna spire (main batch for far LOD!)
  const spireBase = yCrown0 + pyrH + 0.003;
  const spireH = Math.max(0.26, 0.30 * heightScale);
  f.cyl(met, 0, spireBase, 0, 0.014, spireH * 0.5, RED_BEACON, 6, 0.009);
  f.cyl(met, 0, spireBase + spireH * 0.5 + 0.002, 0, 0.009, spireH * 0.5, TORANOMON_WHITE, 6, 0.003);
  emitSpireBeacon(f, 0, 0, spireBase + spireH + 0.004, 0.010, 0.022, on, RED_BEACON);
}

/**
 * Toranomon Hills Mori Tower (Minato, Tokyo — Nihon Sekkei, 52 stories, 247 m).
 * Sleek aerodynamic curved-edge silver-glass supertall framed by twin sweeping sculpted white ribbon fins
 * and cascading green podium terraces!
 */
export function buildTokyoToranomonTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(TORANOMON_GLASS);
  const white = wc(TORANOMON_WHITE);
  const green = wc(rgb('#4d7d44'));

  pad(f, -hu + 0.036, -hv + 0.036, hu - 0.036, hv - 0.036, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // 1. Cascading green terraced podium
  const pH = 0.10;
  f.rbox(s, u0, v0, u1, v1, 0.012, pH, white, { top: green });

  // 2. Aerodynamic smoothly tapering lens/chamfered silver-glass tower
  const hw = w * 0.42;
  const hd = Math.min(d * 0.34, hw * 0.80);
  const cleanToraRing = (t: number): Pt2[] => {
    const taper = 1.0 - t * 0.15;
    const rx = hw * taper;
    const rz = hd * taper;
    const cx = rx * 0.76;
    const cz = rz * 0.56;
    return [
      [rx, cz],
      [rx, -cz],
      [cx, -rz],
      [-cx, -rz],
      [-rx, -cz],
      [-rx, cz],
      [-cx, rz],
      [cx, rz],
    ];
  };

  const totalH = Math.max(1.15, 1.38 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    cleanToraRing,
    0.012 + pH + 0.003,
    totalH,
    Math.max(11, Math.round(12 * heightScale)),
    white,
    boarded ? rgb('#27313b') : glass,
    COOL_LIT,
    on,
    seed,
    white
  );

  // Signature twin sweeping aerodynamic white ribbon fins rising up the left & right prows past the roof!
  for (const side of [-1, 1]) {
    emitStrut(
      f,
      met,
      [side * (hw + 0.014), 0.012 + pH, 0],
      [side * (hw * 0.85 + 0.014), yTop + 0.12, 0],
      0.014,
      white
    );
  }
  // Sleek glazed sky-crown collar between the twin white aerodynamic fins
  emitLoft(
    f,
    f.b.g,
    cleanToraRing(1.0),
    cleanToraRing(1.04),
    yTop + 0.003,
    yTop + 0.032,
    boarded ? rgb('#27313b') : dayGlassTint(glass, COOL_LIT, on, 0.16),
    white,
    on ? 0.22 : 0,
    true
  );
}
