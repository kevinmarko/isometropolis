/**
 * Wonders & Mega-Wonders 3D generators (5 types):
 * wonder, solar_colossus (3x3), poseidon_harbor (3x3), titan_foundry (3x3), world_tree_sanctum (4x4).
 */
import type { V3 } from '../geoKit.ts';
import {
  BEACON,
  ELEV_UNIT,
  P,
  Lot,
  RGB,
  bench,
  brazier,
  cargoCrates,
  chamferedPodium,
  cornice,
  decoCrown,
  detail,
  domeOnDrum,
  flagPole,
  groundPlaza,
  lampPost,
  lawn,
  orientedFrame,
  pad,
  parapet,
  pierPilings,
  plinth,
  portico,
  rgb,
  seawallCoping,
  shade,
  waterfrontGangway,
  weatherCol,
  keepColours,
} from './kit.ts';
import {
  BRICK,
  CONCRETE,
  LIME_HI,
  LIME_LO,
  SANDSTONE,
  TEAL,
  archFace,
  sawtooth,
} from './heroKit.ts';
import { AVIATION_BEACON_EMIS } from '../materials3d.ts';
import { gardenBed, guardian, statue, urn, wallBanner } from './civicKit.ts';
import { FLOOD_CROWN_E, FLOOD_WASH_E, floodWash, floodlights } from './landmarks.ts';

export type WonderStructureType =
  | 'wonder'
  | 'solar_colossus'
  | 'poseidon_harbor'
  | 'titan_foundry'
  | 'world_tree_sanctum';

const BRONZE = rgb('#8f6834');
const BRONZE_HI = rgb('#b68b4a');
const GLASS_MUTED = rgb('#86a2b4');
const GLASS_CONSERVATORY = rgb('#9cb4aa');
const EMBER_WARM = rgb('#d97724');
const EMBER_CORE = rgb('#e8a248');
const LANTERN_WARM = rgb('#ffcf7a');

/** Outward-wound 3D tapered tube/branch from p0 to p1. */
function emitTube(
  f: Lot['f'],
  bat: Lot['f']['b']['s'],
  p0: V3,
  p1: V3,
  r0: number,
  r1: number,
  col: RGB,
  seg = 6
): void {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-5) return;
  const d: V3 = [dx / len, dy / len, dz / len];
  const up: V3 = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const ux = up[1] * d[2] - up[2] * d[1];
  const uy = up[2] * d[0] - up[0] * d[2];
  const uz = up[0] * d[1] - up[1] * d[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  const u: V3 = [ux / ul, uy / ul, uz / ul];
  const v: V3 = [
    u[1] * d[2] - u[2] * d[1],
    u[2] * d[0] - u[0] * d[2],
    u[0] * d[1] - u[1] * d[0],
  ];
  const pt = (p: V3, r: number, a: number): V3 => {
    const ca = Math.cos(a), sa = Math.sin(a);
    return [p[0] + (u[0] * ca + v[0] * sa) * r, p[1] + (u[1] * ca + v[1] * sa) * r, p[2] + (u[2] * ca + v[2] * sa) * r];
  };
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    f.quad(bat, pt(p0, r0, a0), pt(p1, r1, a0), pt(p1, r1, a1), pt(p0, r0, a1), col);
  }
}

/** Portico with non-coplanar pediment (>= 0.004 tympanum separation from gable roof) + sculpted tympanum medallion. */
function emitPortico(
  f: Lot['f'],
  u0: number,
  u1: number,
  v: number,
  depth: number,
  y: number,
  colH: number,
  n: number,
  col: RGB,
  roofCol: RGB,
  goldCol?: RGB
): void {
  const top = portico(f, u0, u1, v, depth, y, colH, n, col, false);
  const ph = (u1 - u0) * 0.2;
  const midU = (u0 + u1) / 2;
  f.gable(f.b.s, midU, top, v - depth / 2, u1 - u0 + 0.02, depth + 0.014, ph, roofCol, false, 0.004);
  f.tri(f.b.s, [u0 - 0.006, top, v + 0.015], [u1 + 0.006, top, v + 0.015], [midU, top + ph, v + 0.015], shade(col, 0.97));
  if (goldCol && ph >= 0.045) {
    detail(f, () => {
      f.box(f.b.m, midU, top + ph * 0.34, v + 0.022, Math.min(0.055, ph * 0.42), Math.min(0.036, ph * 0.3), 0.008, goldCol);
    });
  }
}

function buildWonder(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, scorched, r } = lot;
  const s = f.b.s, m = f.b.m, g = f.b.g, e = f.b.e;
  const boarded = abandoned || damaged || scorched;
  const active = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const minH = Math.min(hu, hv);
  const baseY = groundPlaza(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, 0, {
    col: wc(P.limestone[2]),
    curb: wc(LIME_LO),
    h: 0.016,
    planters: hu >= 0.9 && hv >= 0.9,
    lamps: !boarded && hu >= 0.9 && hv >= 0.9,
    lit: active,
  });
  if (!boarded) floodlights(lot, f, hu, hv, baseY, 4);

  const gold = wc(P.gold);
  const limeHi = wc(LIME_HI);
  const limeLo = wc(LIME_LO);

  if (era <= 2) {
    // Terraced Sandstone Ziggurat & Grounded Sun Sanctuary
    const sand = wc(SANDSTONE);
    const frieze = wc(P.terracottaDark);
    const m0 = Math.max(0.05, minH * 0.12);
    const maxInset = minH * 0.56;
    const stepInset = (maxInset - m0) / 3;
    let y = baseY;
    for (let k = 0; k < 4; k++) {
      const ins = m0 + k * stepInset;
      const tierH = 0.095;
      plinth(f, -hu + ins, -hv + ins, hu - ins, hv - ins, y, 0.016, limeHi, 0.005);
      floodWash(lot, FLOOD_WASH_E, (bat) => f.rbox(bat, -hu + ins, -hv + ins, hu - ins, hv - ins, y + 0.016, tierH - 0.016, k === 2 ? frieze : sand));
      // Rhythmic sandstone pilasters + upper terrace corner braziers & cypress planters
      const tu0 = -hu + ins, tu1 = hu - ins, tv0 = -hv + ins, tv1 = hv - ins;
      const tSpanU = tu1 - tu0, tSpanV = tv1 - tv0;
      const tierY = y;
      detail(f, () => {
        const pilN = Math.max(2, Math.min(5, Math.floor(tSpanU / 0.24)));
        const pilCol = shade(k === 2 ? frieze : sand, 1.07);
        for (let p = 1; p < pilN; p++) {
          const pu = tu0 + (p / pilN) * tSpanU;
          if (Math.abs(pu) > Math.min(0.18, minH * 0.28) * 0.5 + 0.04) {
            f.box(s, pu, tierY + 0.018, tv1 + 0.006, 0.02, tierH - 0.022, 0.012, pilCol);
          }
          f.box(s, pu, tierY + 0.018, tv0 - 0.006, 0.02, tierH - 0.022, 0.012, pilCol);
        }
        const pilV = Math.max(2, Math.min(5, Math.floor(tSpanV / 0.24)));
        for (let p = 1; p < pilV; p++) {
          const pv = tv0 + (p / pilV) * tSpanV;
          f.box(s, tu1 + 0.006, tierY + 0.018, pv, 0.012, tierH - 0.022, 0.02, pilCol);
          f.box(s, tu0 - 0.006, tierY + 0.018, pv, 0.012, tierH - 0.022, 0.02, pilCol);
        }
        if (k === 1 && minH >= 0.9 && !boarded) {
          for (const [cu, cv] of [
            [tu0 + 0.055, tv1 - 0.055],
            [tu1 - 0.055, tv1 - 0.055],
            [tu0 + 0.055, tv0 + 0.055],
            [tu1 - 0.055, tv0 + 0.055],
          ]) {
            f.box(s, cu, tierY + tierH, cv, 0.052, 0.022, 0.052, limeHi);
            f.cyl(s, cu, tierY + tierH + 0.022, cv, 0.022, 0.075, wc(P.hedge), 6, 0.006);
          }
        }
      });
      if (k === 2 && minH >= 0.85) {
        for (const [cu, cv] of [
          [tu0 + 0.04, tv1 - 0.04],
          [tu1 - 0.04, tv1 - 0.04],
        ]) {
          brazier(f, cu, cv, tierY + tierH, 0.65, active);
        }
      }
      y += tierH;
    }

    // Discrete stepped ceremonial staircase along +v with stone balustrades & braziers
    const stairV1 = hv - m0 + 0.02;
    const stairV0 = hv - maxInset + 0.002;
    const sw = Math.min(0.18, minH * 0.28);
    const steps = 7;
    const dv = (stairV1 - stairV0) / steps;
    const dh = (y - baseY - 0.008) / steps;
    for (let i = 0; i < steps; i++) {
      const sv1 = stairV1 - i * dv;
      const sv0 = sv1 - dv;
      f.rbox(s, -sw / 2, sv0, sw / 2, sv1, baseY, (i + 1) * dh, limeHi);
    }
    for (const sideSign of [-1, 1]) {
      const bu = sideSign * (sw / 2 + 0.016);
      for (let i = 0; i < steps; i++) {
        const sv1 = stairV1 - i * dv;
        const sv0 = sv1 - dv;
        f.rbox(s, bu - 0.014, sv0, bu + 0.014, sv1, baseY, (i + 1) * dh + 0.022, limeLo);
      }
      brazier(f, sideSign * (sw / 2 + 0.065), hv - m0 - 0.01, baseY, 0.9, active);
    }

    // Grounded summit sanctuary, gilded portal & obelisk-pyramidion (steady warm 2.86, never sleeps at 1 AM!)
    const shrineR = Math.min(0.22, minH * 0.26);
    f.rbox(s, -shrineR, -shrineR, shrineR, shrineR, y, 0.03, limeHi);
    floodWash(lot, FLOOD_CROWN_E, (bat) => f.rbox(bat, -shrineR * 0.72, -shrineR * 0.72, shrineR * 0.72, shrineR * 0.72, y + 0.03, 0.09, wc(BRONZE)));
    detail(f, () => {
      f.box(m, 0, y + 0.03, shrineR * 0.72 + 0.005, shrineR * 0.42, 0.068, 0.008, gold);
      f.face(active ? e : s, 0, shrineR * 0.72, 0, 1, -shrineR * 0.14, shrineR * 0.14, y + 0.032, y + 0.088, active ? LANTERN_WARM : rgb('#2a221c'), active ? 2.78 : 0, 0.01);
    });
    floodWash(lot, FLOOD_CROWN_E, (bat) => f.rbox(bat, -shrineR * 0.48, -shrineR * 0.48, shrineR * 0.48, shrineR * 0.48, y + 0.12, 0.022, gold));
    f.cyl(
      active ? e : s,
      0,
      y + 0.142,
      0,
      shrineR * 0.36,
      0.14,
      active ? LANTERN_WARM : gold,
      4,
      0.003,
      undefined,
      active ? 2.86 : 0
    );

    // Festival banners down the first terrace, stone sphinxes on its corners and offering urns above
    detail(f, () => {
      for (const side of [-1, 1]) {
        wallBanner(f, side * (sw / 2 + 0.11), hv - m0, 0, 1, 0, baseY + 0.088, 0.066, wc(P.red), 0.02);
        guardian(f, side * (hu - m0 - 0.04), hv - m0 - 0.036, baseY + 0.095, limeHi, 0.9);
        urn(f, side * (hu - m0 - stepInset - 0.035), hv - m0 - stepInset - 0.035, baseY + 0.19, limeHi);
        urn(f, side * (hu - m0 - stepInset - 0.035), -hv + m0 + stepInset + 0.035, baseY + 0.19, limeHi);
      }
    });

    if (minH >= 0.9 && !boarded) {
      for (const [tu, tv, sd] of [
        [-hu + 0.14, hv - 0.14, 1],
        [hu - 0.14, hv - 0.14, 2],
      ]) {
        f.tree(tu, tv, 0.7, r(sd), false, baseY);
      }
    }
  } else if (era <= 4) {
    // Beaux-Arts Pantheon / Cathedral (portico clears twin detailed corner bell-towers)
    const marble = wc(P.marble[0]);
    const copper = wc(TEAL);
    const u0 = -hu + Math.max(0.08, hu * 0.12);
    const u1 = -u0;
    const v0 = -hv + Math.max(0.08, hv * 0.12);
    const v1 = hv - Math.max(0.14, hv * 0.18);
    const cellaH = 0.25;

    plinth(f, u0, v0, u1, v1, baseY, 0.028, limeLo, 0.006);
    const wallY = baseY + 0.028;
    floodWash(lot, FLOOD_WASH_E, (bat) => f.rbox(bat, u0, v0, u1, v1, wallY, cellaH, marble, { top: wc(P.flatRoof[0]) }));
    const roofY = cornice(f, u0, v0, u1, v1, wallY + cellaH, limeHi, 0.018, 0.024);
    parapet(f, u0, v0, u1, v1, roofY, 0.022, 0.018, limeHi);

    // Arched windows on +u, -u flanks & rear -v elevation (steady architectural warm 2.74)
    const vSpan = v1 - v0;
    const bays = Math.max(2, Math.round(vSpan / 0.24));
    for (const [uu, nu] of [[u1, 1], [u0, -1]] as Array<[number, number]>) {
      for (let i = 0; i < bays; i++) {
        const tc = ((i + 0.5) / bays - 0.5) * vSpan * 0.82;
        const hw = Math.min(0.052, (vSpan / bays) * 0.28);
        archFace(f, s, uu, (v0 + v1) / 2, nu, 0, tc, hw + 0.01, wallY + 0.02, wallY + cellaH - 0.03, limeHi, 0, 0.003);
        archFace(f, active ? e : s, uu, (v0 + v1) / 2, nu, 0, tc, hw, wallY + 0.028, wallY + cellaH - 0.04, active ? rgb('#4f5c68') : P.winDay, active ? 2.74 : 0, 0.006);
      }
    }
    const uSpan = u1 - u0;
    const rearBays = Math.max(2, Math.round(uSpan / 0.26));
    detail(f, () => {
      for (let i = 0; i < rearBays; i++) {
        const tc = ((i + 0.5) / rearBays - 0.5) * uSpan * 0.78;
        const hw = Math.min(0.05, (uSpan / rearBays) * 0.26);
        archFace(f, s, (u0 + u1) / 2, v0, 0, -1, tc, hw + 0.01, wallY + 0.024, wallY + cellaH - 0.035, limeHi, 0, 0.003);
        archFace(f, active ? e : s, (u0 + u1) / 2, v0, 0, -1, tc, hw, wallY + 0.032, wallY + cellaH - 0.045, active ? rgb('#4f5c68') : P.winDay, active ? 2.72 : 0, 0.006);
      }
    });

    // Inset portico clearing corner bell-towers cleanly + recessed bronze cathedral doors & glowing rose window
    const pHalf = Math.min(hu * 0.36, (u1 - u0) * 0.26);
    floodWash(lot, FLOOD_WASH_E, () => emitPortico(f, -pHalf, pHalf, v1 + 0.06, 0.08, baseY, 0.21, hu >= 0.9 ? 6 : 4, marble, copper, gold));
    detail(f, () => {
      const doorHalf = Math.min(0.065, pHalf * 0.42);
      archFace(f, s, 0, v1, 0, 1, 0, doorHalf + 0.012, wallY, wallY + 0.14, limeHi, 0, 0.004);
      archFace(f, m, 0, v1, 0, 1, 0, doorHalf, wallY, wallY + 0.13, wc(BRONZE), 0, 0.008);
      // Stained-glass cathedral rose window above portal (visible between columns / flanking attic)
      const roseR = Math.min(0.045, pHalf * 0.26);
      f.cyl(s, 0, wallY + cellaH - 0.055, v1 + 0.005, roseR + 0.008, 0.006, limeHi, 10);
      if (active) {
        f.face(e, 0, v1, 0, 1, -roseR * 0.8, roseR * 0.8, wallY + cellaH - 0.055 - roseR * 0.7, wallY + cellaH - 0.055 + roseR * 0.7, LANTERN_WARM, 2.78, 0.01);
      }
    });

    // Saints on the forecourt, gold-edged banners flanking the portico and flower borders under the windows
    detail(f, () => {
      for (const side of [-1, 1]) {
        statue(f, side * (hu - 0.085), hv - 0.065, baseY, 1.15, copper, limeHi);
        wallBanner(f, side * (pHalf + 0.06), v1, 0, 1, 0, wallY + 0.205, 0.14, wc(rgb('#6a2f6a')), 0.022);
        urn(f, side * (pHalf + 0.035), v1 + 0.08, baseY, limeHi, 1.1);
        gardenBed(f, side * (u1 + 0.032), (v0 + v1) / 2, baseY, 0.034, (v1 - v0) * 0.7, wc(rgb('#d9c9e8')), limeLo);
      }
    });

    // Central scaled domeOnDrum
    const domeR = Math.min(0.42, minH * 0.34);
    const drumH = Math.min(0.16, 0.08 + minH * 0.05);
    domeOnDrum(f, 0, -0.04, roofY, domeR, drumH, marble, copper, true, boarded ? 0 : lit);

    // Twin detailed corner bell-towers (steady warm belfry glow 2.76)
    const tw = Math.min(0.11, (u1 - u0) * 0.11);
    const tuOff = u1 - u0 > 0.5 ? Math.max(tw * 0.8, (u1 - u0) * 0.13) : tw * 0.75;
    for (const su of [u0 + tuOff, u1 - tuOff]) {
      const tv = v1 - tw * 0.8;
      floodWash(lot, FLOOD_CROWN_E, (bat) => f.box(bat, su, roofY, tv, tw, 0.18, tw, marble));
      f.box(s, su, roofY + 0.18, tv, tw + 0.014, 0.018, tw + 0.014, limeHi);
      archFace(f, active ? e : s, su, tv + tw / 2, 0, 1, 0, tw * 0.26, roofY + 0.04, roofY + 0.15, active ? rgb('#4f5c68') : P.winDay, active ? 2.76 : 0, 0.004);
      f.cyl(s, su, roofY + 0.198, tv, tw * 0.44, 0.036, marble, 8);
      floodWash(lot, FLOOD_CROWN_E, (bat) => f.dome(bat, su, roofY + 0.234, tv, tw * 0.46, copper, 8, 3, 1.15));
      f.cyl(m, su, roofY + 0.234 + tw * 0.52, tv, 0.005, 0.036, gold, 5, 0);
    }
  } else {
    // Era 5: Warm Limestone & Muted-Glass Eco-Arcology Spire
    const glassCol = boarded ? rgb('#232a33') : GLASS_MUTED;
    const p1U0 = -hu + Math.max(0.08, hu * 0.1);
    const p1U1 = -p1U0;
    const p1V0 = -hv + Math.max(0.08, hv * 0.1);
    const p1V1 = -p1V0;
    const pod1Top = chamferedPodium(f, p1U0, p1V0, p1U1, p1V1, baseY, 0.13, minH * 0.22, limeHi, limeLo, wc(P.flatRoof[0]), {
      lit: active ? lit : 0,
      boarded,
      floors: 1,
      seed: lot.tx * 17 + lot.ty,
    });
    const ins2 = Math.max(0.05, minH * 0.12);
    const p2U0 = p1U0 + ins2, p2U1 = p1U1 - ins2;
    const p2V0 = p1V0 + ins2, p2V1 = p1V1 - ins2;
    const pod2Chamfer = Math.max(0.02, Math.min(minH * 0.18, (p2U1 - p2U0) * 0.26, (p2V1 - p2V0) * 0.26));
    const pod2Top = chamferedPodium(f, p2U0, p2V0, p2U1, p2V1, pod1Top, 0.11, pod2Chamfer, wc(P.modern[0]), limeHi, wc(P.flatRoof[1]), {
      lit: active ? lit : 0,
      boarded,
      floors: 1,
      seed: lot.tx * 29 + lot.ty,
    });
    let shaftY = pod2Top;
    if (minH >= 0.85) {
      const lawnCol = wc(P.lawn);
      const lu0 = p2U0 + 0.06, lu1 = p2U1 - 0.06;
      const lv0 = p2V0 + 0.06, lv1 = p2V1 - 0.06;
      const lc = Math.max(0.02, Math.min(pod2Chamfer, (lu1 - lu0) * 0.28, (lv1 - lv0) * 0.28));
      const ly0 = pod2Top, ly1 = pod2Top + 0.008;
      const turfRing: [number, number][] = [
        [lu0 + lc, lv1],
        [lu1 - lc, lv1],
        [lu1, lv1 - lc],
        [lu1, lv0 + lc],
        [lu1 - lc, lv0],
        [lu0 + lc, lv0],
        [lu0, lv0 + lc],
        [lu0, lv1 - lc],
      ];
      const turfSide = shade(lawnCol, 0.85);
      const turfDiag = shade(lawnCol, 0.80);
      for (let k = 0; k < 8; k++) {
        const [ua, va] = turfRing[k];
        const [ub, vb] = turfRing[(k + 1) % 8];
        f.quad(s, [ua, ly0, va], [ub, ly0, vb], [ub, ly1, vb], [ua, ly1, va], k % 2 === 0 ? turfSide : turfDiag);
        f.tri(s, [0, ly1, 0], [ua, ly1, va], [ub, ly1, vb], lawnCol);
      }
      shaftY = ly1;
      if (!boarded) {
        const treeOff = pod2Chamfer * 0.5 + 0.14;
        for (const [tu, tv, sd] of [
          [p2U0 + treeOff, p2V1 - treeOff, 1],
          [p2U1 - treeOff, p2V1 - treeOff, 2],
        ]) {
          f.tree(tu, tv, 0.48, r(sd), false, shaftY);
        }
      }
    }

    // Garden borders round the podium and banners beside the entrance
    detail(f, () => {
      for (const side of [-1, 1]) {
        wallBanner(f, side * minH * 0.34, p1V1, 0, 1, 0, baseY + 0.118, 0.085, wc(rgb('#2f7f8f')), 0.02);
        gardenBed(f, side * (p1U1 + 0.032), 0, baseY, 0.034, (p1V1 - p1V0) * 0.5, wc(P.hedge), limeLo);
        urn(f, side * (hu - 0.065), hv - 0.065, baseY, limeHi, 1.3);
        urn(f, side * (hu - 0.065), -hv + 0.065, baseY, limeHi, 1.3);
      }
    });

    const baseR = minH * 0.40;
    const topR = minH * 0.15;
    const spireH = 0.46 + minH * 0.16;
    // Pure-hue luminous eco-arcology glass spire (3.26 steady teal-glass wash, never TV-flickers!)
    f.cyl(g, 0, shaftY, 0, baseR, spireH, glassCol, 8, topR, undefined, active ? 3.26 : 0);

    // 8 limestone structural ribs, 3 ring spandrels & cantilevered sky-garden balcony pods
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      floodWash(lot, FLOOD_WASH_E, (bat) => emitTube(f, bat, [ca * (baseR + 0.004), shaftY, sa * (baseR + 0.004)], [ca * (topR + 0.004), shaftY + spireH, sa * (topR + 0.004)], 0.008, 0.005, limeHi, 4));
    }
    for (const frac of [0.3, 0.62, 0.92]) {
      const rr = baseR + (topR - baseR) * frac + 0.008;
      floodWash(lot, FLOOD_WASH_E, (bat) => f.cyl(bat, 0, shaftY + spireH * frac, 0, rr, 0.018, limeHi, 8));
      if (active && frac < 0.9) {
        f.cyl(e, 0, shaftY + spireH * frac + 0.018, 0, rr - 0.004, 0.008, LANTERN_WARM, 8, rr - 0.004, undefined, 2.72);
      }
    }
    detail(f, () => {
      if (!boarded && minH >= 0.65) {
        for (const [frac, rotOff] of [[0.3, 0], [0.62, Math.PI / 4]] as Array<[number, number]>) {
          const rr = baseR + (topR - baseR) * frac + 0.028;
          const by = shaftY + spireH * frac;
          for (let k = 0; k < 4; k++) {
            const a = rotOff + (k / 4) * Math.PI * 2;
            const pu = Math.cos(a) * rr, pv = Math.sin(a) * rr;
            f.cyl(s, pu, by, pv, 0.036, 0.016, limeHi, 6);
            f.cyl(s, pu, by + 0.016, pv, 0.026, 0.022, wc(P.hedge), 6, 0.016);
          }
        }
      }
    });

    const crownR = topR * 0.92;
    const crownTop = decoCrown(f, -crownR, -crownR, crownR, crownR, shaftY + spireH, wc(P.modern[0]), limeHi, active ? lit : 0, lot.tx * 13 + lot.ty, false);
    floodWash(lot, FLOOD_CROWN_E, (bat) => f.cyl(bat, 0, crownTop, 0, 0.012, 0.18, gold, 6, 0.003), m);
    if (active) f.box(e, 0, crownTop + 0.18, 0, 0.02, 0.02, 0.02, BEACON, { e: AVIATION_BEACON_EMIS });
  }
}

function buildSolarColossus(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched, r } = lot;
  const s = f.b.s, m = f.b.m, g = f.b.g, e = f.b.e;
  const boarded = abandoned || damaged || scorched;
  const active = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const marble = wc(P.marble[0]);
  const marble2 = wc(P.marble[1]);
  const limeHi = wc(LIME_HI);
  const gold = wc(P.gold);
  const bronze = wc(BRONZE);
  const bronzeHi = wc(BRONZE_HI);

  // 1. Two-tier marble temenos
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, limeHi, 0, 0.036);
  f.rbox(s, -hu + 0.14, -hv + 0.14, hu - 0.14, hv - 0.14, 0.036, 0.036, marble2);
  const deckY = 0.072;
  if (!boarded) floodlights(lot, f, hu, hv, 0.036, 4);

  // 2. Stone-rimmed reflecting pool (subtle pure-hue turquoise night glow 3.22) + central bridge walkway + cypresses + lamps
  const poolV0 = 0.24, poolV1 = hv - 0.22;
  parapet(f, -0.52, poolV0, 0.52, poolV1, deckY, 0.022, 0.03, marble);
  f.flat(g, -0.49, poolV0 + 0.03, 0.49, poolV1 - 0.03, deckY + 0.012, P.water, active ? 3.22 : 0);
  f.rbox(s, -0.1, poolV0, 0.1, poolV1, deckY, 0.024, marble);
  if (!boarded) {
    for (const su of [-0.64, 0.64]) lampPost(f, su, 0.72, deckY, 0.1, lit > 0);
    for (const su of [-0.78, 0.78]) f.tree(su, 0.56, 0.85, r(11 + su), true, deckY);
  }

  // Temple gardens: flower parterres down both flanks, attendant statues along the pool and offering urns
  detail(f, () => {
    for (const side of [-1, 1]) {
      for (const [pv, len] of [[-0.3, 0.44], [0.86, 0.5]]) {
        gardenBed(f, side * (hu - 0.36), pv, deckY, 0.28, len, wc(rgb('#c9566a')), limeHi, 5);
      }
      for (const pv of [poolV0 + 0.1, (poolV0 + poolV1) / 2, poolV1 - 0.1]) statue(f, side * 0.585, pv, deckY, 1.5, bronze, marble);
      urn(f, side * 0.55, 0.34, deckY, marble, 2);
      bench(f, side * 0.34, hv - 0.18, true, deckY);
    }
  });

  // 4 corner braziers on dressed stone pedestals
  for (const [bu, bv] of [[-hu + 0.24, -hv + 0.24], [hu - 0.24, -hv + 0.24], [-hu + 0.24, hv - 0.24], [hu - 0.24, hv - 0.24]]) {
    f.box(s, bu, 0.036, bv, 0.12, 0.044, 0.12, marble);
    brazier(f, bu, bv, 0.08, 1.25, active);
  }

  // 3. Enclosed NW & NE sanctuary cella wings with lit bronze sanctuary doors behind the porticos
  const cellaH = 0.255;
  for (const [wu0, wu1] of [[-hu + 0.24, -0.34], [0.34, hu - 0.24]] as Array<[number, number]>) {
    floodWash(lot, FLOOD_WASH_E, (bat) => f.rbox(bat, wu0, -hv + 0.18, wu1, -hv + 0.48, deckY, cellaH, marble));
    cornice(f, wu0, -hv + 0.18, wu1, -hv + 0.48, deckY + cellaH, limeHi, 0.016, 0.02);
    f.hip(s, (wu0 + wu1) / 2, deckY + cellaH + 0.02, -hv + 0.33, wu1 - wu0 + 0.04, 0.34, 0.1, wc(P.terracotta));
    emitPortico(f, wu0, wu1, -hv + 0.60, 0.12, deckY, 0.22, 4, marble, gold, gold);
    const midU = (wu0 + wu1) / 2;
    archFace(f, s, midU, -hv + 0.48, 0, 1, 0, 0.072, deckY + 0.004, deckY + 0.165, bronze, 0, 0.004);
    archFace(f, active ? e : m, midU, -hv + 0.48, 0, 1, 0, 0.056, deckY + 0.008, deckY + 0.15, active ? LANTERN_WARM : bronzeHi, active ? 2.76 : 0, 0.008);
  }

  // 4. Monumental Bronze Helios Colossus & Non-Overlapping Armillary Sun-Disc at (0, -0.18)
  const cz = -0.18;
  const podTop = chamferedPodium(f, -0.4, cz - 0.4, 0.4, cz + 0.4, deckY, 0.24, 0.16, marble, bronze, marble2, {
    lit: 0,
    boarded,
    floors: 1,
    seed: lot.tx * 7 + lot.ty,
  });
  // Sanctuary podium portal, sculpted frieze & corner votive tripods
  archFace(f, s, 0, cz + 0.4, 0, 1, 0, 0.095, deckY + 0.008, deckY + 0.175, bronze, 0, 0.005);
  archFace(f, active ? e : m, 0, cz + 0.4, 0, 1, 0, 0.074, deckY + 0.012, deckY + 0.16, active ? LANTERN_WARM : bronzeHi, active ? 2.78 : 0, 0.009);
  detail(f, () => {
    for (const su of [-0.30, 0.30]) {
      for (const sv of [-0.30, 0.30]) {
        brazier(f, su, cz + sv, podTop, 0.65, active);
      }
    }
  });
  floodWash(lot, FLOOD_WASH_E, (bat) => f.cyl(bat, 0, podTop, cz, 0.28, 0.22, bronze, 12, 0.24), m);
  const standY = podTop + 0.22;

  // Stone foot plinths + sculpted bronze legs, tapered cuirass torso, pauldrons, draped cloak, sun-crown & raised arms
  for (const lu of [-0.13, 0.13]) {
    f.box(s, lu, standY, cz, 0.14, 0.03, 0.16, marble);
    floodWash(lot, FLOOD_CROWN_E, (bat) => f.cyl(bat, lu, standY + 0.03, cz, 0.068, 0.36, bronze, 8, 0.056), m);
  }
  const waistY = standY + 0.38;
  floodWash(lot, FLOOD_CROWN_E, (bat) => {
    f.cyl(bat, 0, waistY, cz, 0.15, 0.1, bronze, 8, 0.13);
    f.cyl(bat, 0, waistY + 0.09, cz, 0.13, 0.24, bronze, 8, 0.19);
    // Tapered gilded bronze breastplate cuirass + sculpted shoulder pauldrons & flowing chlamys cloak behind
    f.cyl(bat, 0, waistY + 0.15, cz, 0.14, 0.15, gold, 8, 0.175);
  }, m);
  detail(f, () => {
    floodWash(lot, FLOOD_CROWN_E, (bat) => {
      for (const su of [-1, 1]) {
        f.ellipsoid(bat, su * 0.18, waistY + 0.29, cz, 0.068, 0.052, 0.072, bronzeHi, 8, 4);
      }
      // Draped bronze chlamys cloak flowing behind shoulders (offset >= 0.02 clear of torso)
      f.quad(bat, [-0.17, waistY + 0.30, cz - 0.11], [0.17, waistY + 0.30, cz - 0.11], [0.22, standY + 0.12, cz - 0.21], [-0.22, standY + 0.12, cz - 0.21], shade(bronze, 0.88));
      f.quad(bat, [-0.22, standY + 0.12, cz - 0.21], [0.22, standY + 0.12, cz - 0.21], [0.17, waistY + 0.30, cz - 0.11], [-0.17, waistY + 0.30, cz - 0.11], shade(bronze, 0.78));
    }, m);
  });
  const headY = waistY + 0.33;
  floodWash(lot, FLOOD_CROWN_E, (bat) => f.cyl(bat, 0, headY, cz, 0.068, 0.11, bronzeHi, 10, 0.056), m);

  // Radial 7-ray Helios sun-crown
  for (let i = 0; i < 7; i++) {
    const ang = -0.75 * Math.PI * 0.5 + (i / 6) * 0.75 * Math.PI;
    const p0: V3 = [Math.sin(ang) * 0.05, headY + 0.08 + Math.cos(ang) * 0.04, cz];
    const p1: V3 = [Math.sin(ang) * 0.17, headY + 0.10 + Math.cos(ang) * 0.16, cz];
    floodWash(lot, FLOOD_CROWN_E, (bat) => emitTube(f, bat, p0, p1, 0.014, 0.002, gold, 4), m);
  }

  // Raised arms cradling single non-overlapping armillary sun-disc
  const discY = headY + 0.28;
  for (const sideSign of [-1, 1]) {
    floodWash(lot, FLOOD_CROWN_E, (bat) => {
      emitTube(f, bat, [sideSign * 0.17, waistY + 0.28, cz], [sideSign * 0.24, headY + 0.12, cz], 0.042, 0.034, bronze, 6);
      emitTube(f, bat, [sideSign * 0.24, headY + 0.12, cz], [sideSign * 0.19, discY - 0.02, cz], 0.034, 0.026, bronzeHi, 6);
    }, m);
  }
  // Outer bronze armillary ring (12 chord tubes, zero Z-fighting)
  const ringSegs = 12;
  const ringR = 0.20;
  floodWash(lot, FLOOD_CROWN_E, (bat) => {
    for (let i = 0; i < ringSegs; i++) {
      const a0 = (i / ringSegs) * Math.PI * 2;
      const a1 = ((i + 1) / ringSegs) * Math.PI * 2;
      emitTube(
        f,
        bat,
        [Math.cos(a0) * ringR, discY + Math.sin(a0) * ringR, cz],
        [Math.cos(a1) * ringR, discY + Math.sin(a1) * ringR, cz],
        0.016,
        0.016,
        bronzeHi,
        5
      );
    }
  }, m);
  // Single non-overlapping vertical sun-disc ellipsoid (steady warm 2.88, never sleeps at 1 AM!)
  f.ellipsoid(active ? e : m, 0, discY, cz, 0.13, 0.13, 0.034, active ? LANTERN_WARM : gold, 12, 6, active ? 2.88 : 0);
}

function buildPoseidonHarbor(lot: Lot): void {
  const waterIdx = lot.waterWorld.findIndex(Boolean);
  const rot = lot.userRotated ? lot.f.rot : (waterIdx >= 0 ? waterIdx : lot.f.rot);
  const { f, hu, hv, waterSides } = orientedFrame(lot, rot);
  const s = f.b.s, m = f.b.m, g = f.b.g, e = f.b.e;
  const { lit, abandoned, damaged, scorched, civCol } = lot;
  const boarded = abandoned || damaged || scorched;
  const active = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const marble = wc(P.marble[0]);
  const limeHi = wc(LIME_HI);
  const aqua = wc(TEAL);
  const gold = wc(P.gold);
  const pileBot = -ELEV_UNIT - 0.16;
  if (!boarded) floodlights(lot, f, Math.max(0.1, (hu - 0.21) / 0.72), hv, 0.09, 2);

  // 1. U-shaped marble & verdigris breakwater moles strictly inside [-hu+0.02..hu-0.02, -hv+0.02..hv-0.02]
  f.rbox(s, -hu + 0.402, -hv + 0.02, hu - 0.402, -hv + 0.40, 0, 0.09, marble);
  f.rbox(s, -hu + 0.02, -hv + 0.02, -hu + 0.40, hv - 0.02, 0, 0.09, marble);
  f.rbox(s, hu - 0.40, -hv + 0.02, hu - 0.02, hv - 0.02, 0, 0.09, marble);

  // Inner lagoon seabed apron + glossy water surface (calm pure-hue harbor glow 3.20 when powered)
  f.flat(s, -hu + 0.40, -hv + 0.40, hu - 0.40, hv - 0.02, 0.008, wc(P.slateDark));
  f.flat(g, -hu + 0.40, -hv + 0.40, hu - 0.40, hv - 0.02, 0.022, P.water, active ? 3.2 : 0);

  // Seawall coping with bollards & railings along inner lagoon walls and outer pier heads
  seawallCoping(f, 0, -hu + 0.42, -hv + 0.34, hu - 0.42, -hv + 0.40, 0.09, limeHi, {
    bollards: true,
    lamps: !boarded,
    lit: active,
    blockaded: lot.t.blockaded,
  });
  seawallCoping(f, 1, -hu + 0.34, -hv + 0.42, -hu + 0.40, hv - 0.06, 0.09, limeHi, { bollards: true, railings: true });
  seawallCoping(f, 3, hu - 0.40, -hv + 0.42, hu - 0.34, hv - 0.06, 0.09, limeHi, { bollards: true, railings: true });
  seawallCoping(f, 0, -hu + 0.04, hv - 0.08, -hu + 0.38, hv - 0.02, 0.09, limeHi, { bollards: true });
  seawallCoping(f, 0, hu - 0.38, hv - 0.08, hu - 0.04, hv - 0.02, 0.09, limeHi, { bollards: true });

  // Seabed pilings under harbor mouth pier heads only when +v borders water (strictly inside lot bounds)
  if (waterSides[0]) {
    pierPilings(f, -hu + 0.06, hv - 0.16, -hu + 0.36, hv - 0.03, 0.088, false, { botY: pileBot, col: wc(P.timber) });
    pierPilings(f, hu - 0.36, hv - 0.16, hu - 0.06, hv - 0.03, 0.088, false, { botY: pileBot, col: wc(P.timber) });
  }

  // Inner lagoon boat-landing floating piers + waterfrontGangway steps
  for (const sideSign of [-1, 1]) {
    const spurU0 = sideSign < 0 ? -hu + 0.402 : hu - 0.64;
    const spurU1 = sideSign < 0 ? -hu + 0.64 : hu - 0.402;
    f.rbox(s, spurU0, -0.05, spurU1, 0.22, 0, 0.09, marble);
    const pierU0 = sideSign < 0 ? -hu + 0.42 : hu - 0.62;
    const pierU1 = sideSign < 0 ? -hu + 0.62 : hu - 0.42;
    const pierMid = (pierU0 + pierU1) / 2;
    waterfrontGangway(f, pierMid, 0.22, 0.56, 0.09, 0.032, 0.1, wc(P.wood), P.steelDark);
    f.rbox(s, pierU0, 0.56, pierU1, 0.96, 0.022, 0.012, wc(P.wood));
    pierPilings(f, pierU0, 0.56, pierU1, 0.96, 0.032, true, { botY: pileBot, step: 0.2, r: 0.016, col: wc(P.timber) });
  }
  // Moored classical galley beside the west floating pier
  detail(f, () => {
    const gu = -hu + 0.78, gv = 0.76;
    f.box(s, gu, 0.024, gv, 0.11, 0.036, 0.34, wc(P.timber));
    f.cyl(s, gu, 0.024, gv + 0.19, 0.052, 0.036, wc(P.timber), 4, 0.012);
    f.cyl(s, gu, 0.024, gv - 0.19, 0.052, 0.036, wc(P.timber), 4, 0.012);
    f.cyl(s, gu, 0.06, gv, 0.01, 0.2, wc(P.wood), 5, 0.006);
    f.box(s, gu, 0.18, gv, 0.14, 0.022, 0.022, wc(P.marble[0]));
  });

  // Rear sea-colonnade pavilions, cargo crates & flagpoles (steady warm arch glow 2.76)
  for (const pu of [-0.88, 0.88]) {
    f.rbox(s, pu - 0.24, -hv + 0.08, pu + 0.24, -hv + 0.32, 0.09, 0.12, marble);
    f.hip(s, pu, 0.21, -hv + 0.2, 0.5, 0.26, 0.075, aqua);
    archFace(f, active ? e : s, pu, -hv + 0.32, 0, 1, 0, 0.07, 0.1, 0.19, active ? rgb('#4f5c68') : P.winDay, active ? 2.76 : 0, 0.004);
  }
  cargoCrates(f, -hu + 0.21, 0.05, 0.09, lot.tx * 11 + lot.ty, { count: 3, scale: 1.1 });
  if (!boarded) {
    flagPole(f, -hu + 0.21, -0.5, 0.09, 0.16, civCol);
    flagPole(f, hu - 0.21, -0.5, 0.09, 0.16, civCol);
  }

  // 2. Twin lighthouse gate pylons with unconditional structural mullions (steady lantern 2.92 or crimson 3.75)
  for (const lu of [-hu + 0.21, hu - 0.21]) {
    const lv = hv - 0.2;
    f.cyl(s, lu, 0.09, lv, 0.15, 0.06, limeHi, 8);
    floodWash(lot, FLOOD_WASH_E, (bat) => f.cyl(bat, lu, 0.15, lv, 0.13, 0.41, marble, 10, 0.1));
    floodWash(lot, FLOOD_WASH_E, (bat) => {
      f.cyl(bat, lu, 0.56, lv, 0.125, 0.022, wc(P.copperDark), 10);
      // Permanent 4-corner structural lantern cage
      for (const [du, dv] of [[-0.054, -0.054], [0.054, -0.054], [-0.054, 0.054], [0.054, 0.054]]) {
        f.box(bat, lu + du, 0.582, lv + dv, 0.016, 0.08, 0.016, P.steelDark);
      }
    }, m);
    const lanternCol = active ? (lot.t.blockaded ? P.red : LANTERN_WARM) : P.winDay;
    const lanternE = active ? (lot.t.blockaded ? 3.75 : 2.92) : 0;
    f.box(active ? e : s, lu, 0.582, lv, 0.096, 0.076, 0.096, lanternCol, active ? { e: lanternE } : {});
    floodWash(lot, FLOOD_CROWN_E, (bat) => f.dome(bat, lu, 0.662, lv, 0.11, aqua, 10, 4, 1.15));
    floodWash(lot, FLOOD_CROWN_E, (bat) => f.cyl(bat, lu, 0.662 + 0.125, lv, 0.006, 0.05, gold, 6, 0), m);
  }

  // 3. Central island marble sea-rotunda grounded at y = 0 + landing stairs + arched causeway + barbed trident
  const iz = -0.05;
  floodWash(lot, FLOOD_CROWN_E, (bat) => {
    f.cyl(bat, 0, 0, iz, 0.46, 0.11, limeHi, 16);
    f.cyl(bat, 0, 0.11, iz, 0.39, 0.04, marble, 16);
  });
  detail(f, () => {
    f.rbox(s, -0.14, iz + 0.36, 0.14, iz + 0.50, 0.022, 0.042, limeHi);
    f.rbox(s, -0.11, iz + 0.36, 0.11, iz + 0.45, 0.064, 0.042, marble);
  });
  // Arched causeway bridge from rear mole (-1.10) to island (-0.44)
  f.rbox(s, -0.14, -hv + 0.4, 0.14, iz - 0.4, 0.09, 0.025, marble);
  for (const pv of [-0.88, -0.66]) f.box(s, 0, 0, pv, 0.24, 0.09, 0.06, limeHi);
  for (const pu of [-0.13, 0.13]) f.rbox(s, pu - 0.01, -hv + 0.4, pu + 0.01, iz - 0.4, 0.115, 0.018, limeHi);

  let rTop = 0.15;
  floodWash(lot, FLOOD_CROWN_E, () => {
    rTop = domeOnDrum(f, 0, iz, 0.15, 0.28, 0.18, marble, aqua, true, boarded ? 0 : lit);
  });
  floodWash(lot, FLOOD_CROWN_E, (bat) => {
    f.cyl(bat, 0, rTop - 0.01, iz, 0.012, 0.28, gold, 8, 0.008);
    f.box(bat, 0, rTop + 0.18, iz, 0.15, 0.018, 0.018, gold);
    f.cyl(bat, -0.068, rTop + 0.195, iz, 0.01, 0.11, gold, 6, 0.002);
    f.cyl(bat, 0.068, rTop + 0.195, iz, 0.01, 0.11, gold, 6, 0.002);
  }, m);
  detail(f, () => {
    floodWash(lot, FLOOD_CROWN_E, (bat) => {
      for (const [pu, py] of [[0, rTop + 0.27], [-0.068, rTop + 0.295], [0.068, rTop + 0.295]] as Array<[number, number]>) {
        f.cyl(bat, pu, py, iz, 0.018, 0.032, gold, 4, 0.002);
      }
    }, m);
  });
}

function buildTitanFoundry(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const boarded = abandoned || damaged || scorched;
  const active = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // 1. Basalt & concrete yard + perimeter curb + rail siding + cargo/ingots
  const basalt = wc(rgb('#666a72'));
  const conc = wc(CONCRETE);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, basalt, 0, 0.036);
  parapet(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0.036, 0.022, 0.032, conc);
  f.rbox(s, -hu + 0.06, hv - 0.11, hu - 0.06, hv - 0.06, 0.036, 0.004, wc(shade(P.yellow, 0.82)));
  if (!boarded) floodlights(lot, f, hu, hv, 0.036, 4);

  // Industrial rail siding & timber sleepers (split clear of central casting trough)
  for (let i = -5; i <= 5; i++) {
    const su = i * 0.24;
    if (Math.abs(su) < 0.30) continue;
    f.box(s, su, 0.036, 0.76, 0.03, 0.008, 0.11, wc(P.timber));
  }
  for (const [ru0, ru1] of [[-hu + 0.12, -0.25], [0.25, hu - 0.12]] as Array<[number, number]>) {
    f.rbox(m, ru0, 0.72, ru1, 0.734, 0.044, 0.01, P.steel);
    f.rbox(m, ru0, 0.786, ru1, 0.8, 0.044, 0.01, P.steel);
  }
  cargoCrates(f, -hu + 0.34, 1.22, 0.036, lot.tx * 23 + lot.ty, { count: 4, scale: 1.2 });
  // Stacked bronze/steel ingots (staged south of overhead crane foot pads)
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < 3; k++) {
      f.box(m, hu - 0.44 + k * 0.07, 0.036 + row * 0.028, 1.22, 0.056, 0.026, 0.08, row === 0 ? P.steel : BRONZE);
    }
  }

  // 2. Brick & steel 3-bay forge cathedral with north-light sawtooth roof
  const hallU0 = -hu + 0.34, hallU1 = hu - 0.34, hallV0 = -hv + 0.24, hallV1 = 0.34;
  plinth(f, hallU0, hallV0, hallU1, hallV1, 0.036, 0.036, conc, 0.006);
  floodWash(lot, FLOOD_WASH_E, (bat) => f.rbox(bat, hallU0, hallV0, hallU1, hallV1, 0.072, 0.368, wc(BRICK), { top: wc(rgb('#5d6b80')) }));
  floodWash(lot, FLOOD_WASH_E, () => {
    cornice(f, hallU0, hallV0, hallU1, hallV1, 0.44, conc, 0.014, 0.018);
  });

  const baySpan = (hallU1 - hallU0) / 3;
  for (let i = 0; i <= 3; i++) {
    const pu = hallU0 + i * baySpan;
    f.box(m, pu, 0.072, hallV1 + 0.006, 0.028, 0.368, 0.016, P.steelDark);
  }
  for (let i = 0; i < 3; i++) {
    const cu = hallU0 + (i + 0.5) * baySpan;
    archFace(f, s, cu, hallV1, 0, 1, 0, 0.14, 0.072, 0.28, P.steelDark, 0, 0.004);
    // Steady pure-hue molten furnace arches (3.72, never sleeps at 1 AM!)
    archFace(f, active ? e : s, cu, hallV1, 0, 1, 0, 0.11, 0.072, 0.255, active ? EMBER_WARM : rgb('#222830'), active ? 3.72 : 0, 0.008);
  }
  sawtooth(f, hallU0 - 0.02, hallV0 - 0.02, hallU1 + 0.02, hallV1 + 0.02, 0.458, 3, 0.13, wc(rgb('#6a7890')), rgb('#9fb7bf'), active ? 2.58 : 0);

  // 3. Stone-and-iron molten casting trough, crucible spout & glowing molten pour cascade (3.76 steady!)
  parapet(f, -0.24, hallV1 + 0.002, 0.24, 1.02, 0.036, 0.052, 0.05, P.steelDark);
  f.rbox(s, -0.24, hallV1 + 0.002, -0.19, 1.02, 0.088, 0.012, conc);
  f.rbox(s, 0.19, hallV1 + 0.002, 0.24, 1.02, 0.088, 0.012, conc);
  f.flat(active ? e : s, -0.19, hallV1 + 0.052, 0.19, 0.97, 0.054, active ? EMBER_CORE : P.steelDark, active ? 3.76 : 0);
  f.hcylV(m, hallV1 - 0.01, hallV1 + 0.08, 0, 0.11, 0.045, P.steelDark, 8);
  if (active) {
    f.cyl(e, 0, 0.055, hallV1 + 0.076, 0.022, 0.055, EMBER_CORE, 6, 0.018, undefined, 3.74);
  }

  // 4. 4 Riveted blast-furnace smokestacks + hot-blast bustle pipes linking stacks into the forge hall
  for (const [su, sv] of [[-hu + 0.18, -hv + 0.26], [hu - 0.18, -hv + 0.26], [-hu + 0.18, 0.24], [hu - 0.18, 0.24]]) {
    floodWash(lot, FLOOD_WASH_E, (bat) => f.cyl(bat, su, 0.036, sv, 0.115, 0.12, wc(BRICK), 8));
    f.cyl(m, su, 0.156, sv, 0.092, 0.74, wc(P.steelDark), 10, 0.062);
    for (const ry of [0.34, 0.56, 0.76]) {
      f.cyl(m, su, ry, sv, 0.092 - (ry - 0.156) * 0.036, 0.016, P.steel, 10);
    }
    floodWash(lot, FLOOD_CROWN_E, (bat) => f.cyl(bat, su, 0.896, sv, 0.062, 0.04, P.steelDark, 10, 0.078), m);
    if (active) {
      f.cyl(e, su, 0.936, sv, 0.046, 0.008, EMBER_WARM, 8, 0.046, undefined, 3.68);
    }
    const wallU = su < 0 ? hallU0 : hallU1;
    detail(f, () => {
      emitTube(f, m, [su, 0.24, sv], [wallU, 0.29, sv], 0.036, 0.036, P.steel, 6);
    });
  }

  // 5. Articulated overhead bridge gantry crane aligned directly over +v molten casting trough mouth
  const gv = 0.96;
  const craneYel = wc(shade(P.yellow, 0.85));
  for (const gu of [-1.22, 1.22]) {
    f.box(s, gu, 0.036, gv, 0.12, 0.04, 0.24, conc);
    emitTube(f, m, [gu, 0.076, gv - 0.08], [gu, 0.52, gv - 0.05], 0.02, 0.016, craneYel, 4);
    emitTube(f, m, [gu, 0.076, gv + 0.08], [gu, 0.52, gv + 0.05], 0.02, 0.016, craneYel, 4);
    detail(f, () => {
      emitTube(f, m, [gu, 0.14, gv - 0.075], [gu, 0.34, gv + 0.062], 0.009, 0.009, P.steelDark, 4);
      emitTube(f, m, [gu, 0.14, gv + 0.075], [gu, 0.34, gv - 0.062], 0.009, 0.009, P.steelDark, 4);
      emitTube(f, m, [gu, 0.34, gv - 0.062], [gu, 0.50, gv + 0.052], 0.009, 0.009, P.steelDark, 4);
    });
  }
  f.rbox(m, -1.26, gv - 0.06, 1.26, gv - 0.02, 0.52, 0.048, craneYel);
  f.rbox(m, -1.26, gv + 0.02, 1.26, gv + 0.06, 0.52, 0.048, craneYel);
  // Overhead crane trolley, operator cab, hoist cables & molten pouring ladle are animated by KineticInfra3D.
}

function buildWorldTreeSanctum(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged, scorched } = lot;
  const s = f.b.s, m = f.b.m, g = f.b.g, e = f.b.e;
  const boarded = abandoned || damaged || scorched;
  const active = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const stone = wc(LIME_HI);
  const stoneLo = wc(LIME_LO);
  const marble = wc(P.marble[0]);

  // 1. Outer lawn, stone curb, canal ring (P.water with subtle 3.22 pure-hue night glow) & 4 cardinal stone arch footbridges
  lawn(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.lawn));
  parapet(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, 0.008, 0.016, 0.024, stoneLo);
  parapet(f, -1.84, -1.84, 1.84, 1.84, 0.008, 0.022, 0.028, stone);
  f.flat(g, -1.812, -1.812, 1.812, 1.812, 0.016, P.water, active ? 3.22 : 0);
  if (!boarded) floodlights(lot, f, hu, hv, 0.025, 4);

  // Inner sanctuary terrace & raised lawn
  f.rbox(s, -1.62, -1.62, 1.62, 1.62, 0.008, 0.064, stone);
  lawn(f, -1.56, -1.56, 1.56, 1.56, wc(P.lawn), 0.072);

  // 4 cardinal cambered stone arch footbridges with lantern piers + axial stone avenues
  for (const sgn of [-1, 1]) {
    const bv0 = sgn < 0 ? -1.88 : 1.62;
    const bv1 = sgn < 0 ? -1.62 : 1.88;
    const bvm = (bv0 + bv1) / 2;
    f.rbox(s, -0.14, bv0, 0.14, bv1, 0.032, 0.04, marble);
    f.rbox(s, -0.13, bvm - 0.055, 0.13, bvm + 0.055, 0.072, 0.012, marble);
    f.box(s, 0, 0.008, bvm, 0.22, 0.024, 0.08, stoneLo);
    for (const pu of [-0.13, 0.13]) {
      f.rbox(s, pu - 0.012, bv0, pu + 0.012, bv1, 0.072, 0.02, stone);
      if (active) f.box(e, pu, 0.094, bvm, 0.018, 0.02, 0.018, LANTERN_WARM, { e: 2.78 });
    }

    const bu0 = sgn < 0 ? -1.88 : 1.62;
    const bu1 = sgn < 0 ? -1.62 : 1.88;
    const bum = (bu0 + bu1) / 2;
    f.rbox(s, bu0, -0.14, bu1, 0.14, 0.032, 0.04, marble);
    f.rbox(s, bum - 0.055, -0.13, bum + 0.055, 0.13, 0.072, 0.012, marble);
    f.box(s, bum, 0.008, 0, 0.08, 0.024, 0.22, stoneLo);
    for (const pv of [-0.13, 0.13]) {
      f.rbox(s, bu0, pv - 0.012, bu1, pv + 0.012, 0.072, 0.02, stone);
      if (active) f.box(e, bum, 0.094, pv, 0.018, 0.02, 0.018, LANTERN_WARM, { e: 2.78 });
    }
  }
  const aveCol = wc(P.marble[1]);
  f.rbox(s, -0.11, 0.5, 0.11, 1.56, 0.08, 0.004, aveCol);
  f.rbox(s, -0.11, -1.56, 0.11, -0.5, 0.08, 0.004, aveCol);
  f.rbox(s, 0.5, -0.11, 1.56, 0.11, 0.08, 0.004, aveCol);
  f.rbox(s, -1.56, -0.11, -0.5, 0.11, 0.08, 0.004, aveCol);

  // 2. 4 Corner geodesic conservatory shrines strictly inside terrace (±1.24, zero overhang; steady 2.74/2.82 & 3.24 glass)
  const glassCol = boarded ? rgb('#232a33') : GLASS_CONSERVATORY;
  for (const [cu, cv] of [[-1.24, -1.24], [1.24, -1.24], [-1.24, 1.24], [1.24, 1.24]]) {
    floodWash(lot, FLOOD_WASH_E, (bat) => f.cyl(bat, cu, 0.08, cv, 0.21, 0.065, stone, 10));
    for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      archFace(f, active ? e : s, cu + nu * 0.198, cv + nv * 0.198, nu, nv, 0, 0.04, 0.086, 0.136, active ? rgb('#4f5c68') : P.winDay, active ? 2.74 : 0, 0.004);
    }
    const gDst = g.sink ?? g;
    const gStart = gDst.emis.length;
    f.dome(g, cu, 0.145, cv, 0.195, glassCol, 10, 4, 1.0);
    if (active) {
      for (let gi = gStart; gi < gDst.emis.length; gi++) gDst.emis[gi] = 3.24;
      gDst.useEmis = true;
    }
    // 4 steel meridian ribs in detail()
    detail(f, () => {
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        const ribR = 0.203;
        const da = 0.04;
        for (let j = 0; j < 3; j++) {
          const p0 = (j / 3) * Math.PI * 0.45;
          const p1 = ((j + 1) / 3) * Math.PI * 0.45;
          const vp = (ang: number, p: number): V3 => [cu + Math.cos(ang) * Math.cos(p) * ribR, 0.145 + Math.sin(p) * ribR, cv + Math.sin(ang) * Math.cos(p) * ribR];
          f.quad(m, vp(a - da, p0), vp(a - da, p1), vp(a + da, p1), vp(a + da, p0), P.steelDark);
        }
      }
    });
    f.cyl(m, cu, 0.34, cv, 0.006, 0.036, wc(P.gold), 5, 0);
    if (active) f.box(e, cu, 0.148, cv, 0.042, 0.06, 0.042, LANTERN_WARM, { e: 2.82 });
  }

  // 3. Explicitly grounded grove trees at y = 0.080 + benches & lamps
  if (!boarded) {
    for (const [tu, tv, sd] of [
      [-0.84, -1.28, 1], [0.84, -1.28, 2], [-0.84, 1.28, 3], [0.84, 1.28, 4],
      [-1.28, -0.84, 5], [1.28, -0.84, 6], [-1.28, 0.84, 7], [1.28, 0.84, 8],
    ]) {
      f.tree(tu, tv, 0.82, r(sd), false, 0.08);
    }
    for (const sgn of [-1, 1]) {
      lampPost(f, sgn * 0.18, 1.5, 0.08, 0.095, lit > 0);
      lampPost(f, sgn * 0.18, -1.5, 0.08, 0.095, lit > 0);
      bench(f, sgn * 0.2, 0.92, false, 0.08);
      bench(f, sgn * 0.2, -0.92, false, 0.08);
    }
  }

  // 4. Sculpted marble root-ring dais + gilded balustrade, 6 root buttresses, silver-ash trunk, proud alcoves & multi-lobe natural canopy
  floodWash(lot, FLOOD_WASH_E, (bat) => f.cyl(bat, 0, 0.08, 0, 0.52, 0.044, marble, 16));
  const daisY = 0.124;
  const goldCol = wc(P.gold);
  detail(f, () => {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + 0.13;
      if (Math.abs(Math.cos(a)) > 0.92 || Math.abs(Math.sin(a)) > 0.92) continue;
      f.cyl(m, Math.cos(a) * 0.48, daisY, Math.sin(a) * 0.48, 0.008, 0.04, goldCol, 5);
    }
  });
  const silver = wc(rgb('#cfc8bc'));
  floodWash(lot, FLOOD_CROWN_E, (bat) => f.cyl(bat, 0, daisY, 0, 0.26, 0.92, silver, 12, 0.17));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.26;
    floodWash(lot, FLOOD_CROWN_E, (bat) => emitTube(f, bat, [Math.cos(a) * 0.44, daisY, Math.sin(a) * 0.44], [Math.cos(a) * 0.17, daisY + 0.24, Math.sin(a) * 0.17], 0.07, 0.048, shade(silver, 0.9), 6));
  }
  // 4 proud stone sanctum alcoves outside r = 0.26 (steady warm 2.82)
  for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    floodWash(lot, FLOOD_WASH_E, (bat) => f.box(bat, nu * 0.265, daisY, nv * 0.265, 0.075, 0.24, 0.075, stone));
    archFace(f, active ? e : s, nu * 0.303, nv * 0.303, nu, nv, 0, 0.022, daisY + 0.04, daisY + 0.2, active ? LANTERN_WARM : P.winDay, active ? 2.82 : 0, 0.004);
  }

  // 4 primary boughs + forked secondary branches supporting outer foliage lobes
  const boughs: Array<[number, number, number]> = [
    [-0.44, 1.04, 0.2],
    [0.44, 1.04, -0.2],
    [0.2, 1.06, 0.44],
    [-0.2, 1.06, -0.44],
  ];
  for (const [bu, by, bv] of boughs) {
    floodWash(lot, FLOOD_CROWN_E, (bat) => emitTube(f, bat, [0, 0.86, 0], [bu, by, bv], 0.08, 0.045, shade(silver, 0.92), 6));
    detail(f, () => {
      emitTube(f, s, [bu * 0.55, 0.95, bv * 0.55], [bu * 0.88 - bv * 0.28, by + 0.16, bv * 0.88 + bu * 0.28], 0.036, 0.02, shade(silver, 0.9), 5);
    });
  }

  // 8-lobe natural P.lawn / P.hedge / P.lawnDark foliage canopy + hanging blossom/spirit lanterns under canopy!
  const leafA = wc(P.lawn);
  const leafB = wc(P.lawnDark);
  const leafC = wc(P.hedge);
  const leafHi = wc(shade(P.lawn, 1.08));
  f.ellipsoid(s, 0, 1.24, 0, 0.72, 0.38, 0.72, leafA, 12, 6);
  f.ellipsoid(s, -0.14, 1.44, -0.08, 0.48, 0.26, 0.48, leafHi, 10, 5);
  f.ellipsoid(s, -0.46, 1.08, 0.22, 0.42, 0.28, 0.42, leafB, 10, 5);
  f.ellipsoid(s, 0.46, 1.08, -0.22, 0.42, 0.28, 0.42, leafHi, 10, 5);
  f.ellipsoid(s, 0.22, 1.1, 0.46, 0.4, 0.26, 0.4, leafA, 10, 5);
  f.ellipsoid(s, -0.22, 1.1, -0.46, 0.4, 0.26, 0.4, leafC, 10, 5);
  f.ellipsoid(s, 0.36, 1.28, 0.28, 0.36, 0.24, 0.36, leafB, 10, 5);
  f.ellipsoid(s, -0.34, 1.26, -0.28, 0.36, 0.24, 0.36, leafC, 10, 5);
  detail(f, () => {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.35;
      const lr = 0.56 + (k % 2) * 0.14;
      const lu = Math.cos(a) * lr, lv = Math.sin(a) * lr;
      const hangY = 0.84 + (k % 2) * 0.08;
      f.cyl(s, lu, hangY, lv, 0.005, 0.16, leafC, 4);
      if (active) {
        const isSpirit = k % 2 === 1;
        f.ellipsoid(e, lu, hangY - 0.015, lv, 0.022, 0.028, 0.022, isSpirit ? rgb('#8ef8d8') : LANTERN_WARM, 6, 4, isSpirit ? 3.42 : 2.84);
      }
    }
  });
}

export const WONDER_BUILDERS: Record<WonderStructureType, (lot: Lot) => void> = {
  wonder: keepColours(buildWonder),
  solar_colossus: keepColours(buildSolarColossus),
  poseidon_harbor: keepColours(buildPoseidonHarbor),
  titan_foundry: keepColours(buildTitanFoundry),
  world_tree_sanctum: keepColours(buildWorldTreeSanctum),
};
