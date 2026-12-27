/**
 * AD5 round 7 (docs/features/building-variety.md): lumber camp, mine and forge designs. Lives in its own file so
 * industrial.ts keeps its base designs; registry.ts asks resourceVariant() for a pick per lot.
 *
 *  lumber_camp → charcoal burners' clearing (era 1–2): turf-covered domed clamps (one smoking, one half-stacked),
 *                cordwood stacks, a conical bark hut and a couple of conifers at the edge of the clearing
 *              → steam sawmill (era 3–4): long open-sided saw shed, brick boiler / engine house with a tall round
 *                chimney, a log pond with floating logs, sawn timber stacked on stickers to dry
 *              → modern timber yard (era 4–5): sorted log decks, a yellow knuckle-boom log loader, clad kiln-drying
 *                sheds with big doors, wrapped packs of sawn timber, a timber lorry and a floodlight mast
 *  mine        → bell pits (era 1–2): a scatter of shallow pits ringed by spoil, a horse gin with its trodden circle
 *                winding over one pit through sheer legs, a hand windlass over another, spoil tips, a thatched hut
 *              → colliery pithead (era 3–4): backlegged headframe with twin winding wheels, a tall brick winding
 *                engine house and boiler house with a round chimney, a big conical spoil heap, tubs on a track
 *              → open-cast quarry (era 4–5): stepped benches in a U round a quarry floor, a dump truck, a crusher
 *                with a hopper and an inclined conveyor onto a stockpile, a site cabin and a floodlight mast
 *  forge       → village smithy (era 1–2): open-fronted rubble-stone smithy with a glowing hearth and a stone hearth
 *                chimney through the roof, quench trough, anvil, a horseshoe sign, a cart wheel and a shoeing frame
 *              → ironworks (era 2–3): squat tapering stone blast furnace in front of a charging bank, a timber
 *                charging bridge to its throat, a casting shed over the casting arch, a water wheel and bellows
 *                house (era 2) or a blowing-engine house and chimney (era 3), ore and charcoal heaps, a slag tip
 *              → steel works (era 4–5): big clad shed with roof monitors and a glowing door, a tall stack, an
 *                outdoor overhead crane gantry over steel coils and slabs, a floodlight mast
 *
 * Nothing here reads the visual district. Merged vertex-coloured geometry only; fine props go through detail();
 * nothing is emissive when lot.lit is 0 or the lot is abandoned / damaged (and those lots do not smoke); each design
 * keeps a light with e >= 0.9 outside detail() so it reads at far zoom. Repeated things (posts, clamps, pits, kilns,
 * monitors, coils) are capped so merged 3x3 / 4x4 lots cost about what a 2x2 does.
 */
import type { GeoBatch } from '../geoKit.ts';
import type { Lot } from './kit.ts';
import { Frame, P, RGB, detail, pad, pitchedRoof, plinth, rgb, shade, tintCol, pick, weatherCol } from './kit.ts';
import type { VisualDistrict } from './districtStyle.ts';
import { lorry, plume, propBarrel, propFenceRun, wallDoor, wallRef, wallWindow, yardDress, yardPaint, yardShrub } from './industrial.ts';
import { strut } from './utilityVariants.ts';
import { buildScaled, mergedLotScale } from './lotScale.ts';

export type ResourceType = 'lumber_camp' | 'mine' | 'forge';

/** The variant design for a lumber camp, mine or forge lot, or null to keep the base design (40–45% of lots). */
export function resourceVariant(st: ResourceType, lot: Lot, _d: VisualDistrict): ((lot: Lot) => void) | null {
  const v2 = lot.r(402);
  const era = lot.era;
  switch (st) {
    case 'lumber_camp':
      if (era <= 2) return v2 < 0.55 ? buildCharcoalClearing : null;
      if (era === 3) return v2 < 0.55 ? buildSteamSawmill : null;
      if (era === 4) return v2 < 0.25 ? buildSteamSawmill : v2 < 0.6 ? buildTimberYard : null;
      return v2 < 0.6 ? buildTimberYard : null;
    case 'mine':
      if (era <= 2) return v2 < 0.55 ? buildBellPits : null;
      if (era === 3) return v2 < 0.6 ? buildColliery : null;
      if (era === 4) return v2 < 0.3 ? buildColliery : v2 < 0.6 ? buildOpenCastQuarry : null;
      return v2 < 0.6 ? buildOpenCastQuarry : null;
    case 'forge':
      if (era <= 1) return v2 < 0.55 ? buildVillageSmithy : null;
      if (era === 2) return v2 < 0.3 ? buildVillageSmithy : v2 < 0.6 ? buildIronworks : null;
      if (era === 3) return v2 < 0.55 ? buildIronworks : null;
      return v2 < 0.6 ? buildSteelWorks : null;
    default:
      return null;
  }
}

interface Ctx {
  f: Frame;
  s: GeoBatch;
  m: GeoBatch;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
}

function ctx(lot: Lot, k: number): Ctx {
  const boarded = lot.abandoned || lot.damaged;
  return {
    f: lot.f,
    s: lot.f.b.s,
    m: lot.f.b.m,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    seed: lot.tx * k + lot.ty * 29,
  };
}

const Y0 = 0.008;
const LAMP = rgb('#ffe9b8');
const EMBER = rgb('#f06418');
const FLAME = rgb('#ffb347');
const DARK = rgb('#1c1f24');
const SMOKE = rgb('#b9b6b0');
const STEAM = rgb('#eceae6');
type V3 = [number, number, number];

/** Wall / pole lamp that stays on at night (e = 1); the lamp is outside detail() so it shows at far zoom. */
function lamp(f: Frame, u: number, v: number, y: number, lit: number, col: RGB = LAMP): void {
  if (lit > 0) f.box(f.b.e, u, y, v, 0.016, 0.012, 0.016, col, { e: 1 });
}

/** Cone (spoil heap, stockpile, clamp being stacked): `seg` triangles. */
function cone(f: Frame, u: number, v: number, y: number, r: number, h: number, col: RGB, seg = 8): void {
  f.cyl(f.b.s, u, y, v, r, h, col, seg, 0);
}

/** Square truncated pyramid (blast furnace, hopper): base half-widths (bu, bv), top half-widths (tu, tv). */
function frustum(f: Frame, bat: GeoBatch, u: number, v: number, y: number, h: number, bu: number, bv: number, tu: number, tv: number, col: RGB, top: RGB = col): void {
  const y1 = y + h;
  const b = (su: number, sv: number): V3 => [u + su * bu, y, v + sv * bv];
  const t = (su: number, sv: number): V3 => [u + su * tu, y1, v + sv * tv];
  f.quad(bat, b(-1, 1), b(1, 1), t(1, 1), t(-1, 1), col);
  f.quad(bat, b(1, -1), b(-1, -1), t(-1, -1), t(1, -1), shade(col, 0.92));
  f.quad(bat, b(1, 1), b(1, -1), t(1, -1), t(1, 1), shade(col, 0.96));
  f.quad(bat, b(-1, -1), b(-1, 1), t(-1, 1), t(-1, -1), shade(col, 0.88));
  f.quad(bat, t(-1, -1), t(-1, 1), t(1, 1), t(1, -1), top);
}

/** Tall round brick chimney with a dark cap; returns the top y. */
function chimney(f: Frame, u: number, v: number, y: number, h: number, r: number, col: RGB): number {
  f.cyl(f.b.s, u, y, v, r, h, col, 8, r * 0.72);
  f.cyl(f.b.m, u, y + h, v, r * 0.82, 0.014, P.steelDark, 8);
  return y + h + 0.014;
}

/** Stack of sawn boards drying on stickers: plank layers with thin, inset sticker courses between them. */
function stickeredStack(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, layers: number, plank: RGB, sticker: RGB): number {
  let yy = y;
  for (let i = 0; i < layers; i++) {
    f.rbox(f.b.s, u0, v0, u1, v1, yy, 0.016, i % 2 ? shade(plank, 0.94) : plank);
    yy += 0.016;
    if (i < layers - 1) {
      f.rbox(f.b.s, u0 + 0.008, v0 + 0.006, u1 - 0.008, v1 - 0.006, yy, 0.006, sticker);
      yy += 0.006;
    }
  }
  return yy;
}

/* ------------------------------------------------------------------------------------------ */
/* Charcoal burners' clearing (lumber camp, era 1–2)                                           */
/* ------------------------------------------------------------------------------------------ */
const FOREST_FLOOR = rgb('#6d6a3e');
const CHARRED = rgb('#2b2724');
const TURF = rgb('#6f6a44');
const BILLETS = rgb('#8a6a46');
const BARK = rgb('#5b4632');

/**
 * Charcoal burners' clearing: two or three domed clamps of stacked billets under turf on charred hearths (one
 * smoking from its vent, one still being stacked), cordwood stacks, a conical bark-and-pole hut with a lantern, and
 * conifers at the edge of the clearing.
 */
export function buildCharcoalClearing(lot: Lot): void {
  const { f, s, m, boarded, lit, wc } = ctx(lot, 67);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(FOREST_FLOOR), 0, Y0);

  const R = Math.min(0.15, 0.11 + 0.03 * (Math.min(hu, hv) - 0.5));
  const clamps: [number, number, 'turf' | 'stack'][] = [
    [-hu * 0.45, -hv * 0.4, 'turf'],
    [hu * 0.3, -hv * 0.45, r(901) < 0.5 ? 'stack' : 'turf'],
  ];
  if (hu + hv >= 1.4) clamps.push([-hu * 0.4, hv * 0.25, 'turf']);
  for (let i = 0; i < clamps.length; i++) {
    const [cu, cv, kind] = clamps[i];
    f.cyl(s, cu, Y0, cv, R * 1.22, 0.003, wc(CHARRED), 8);
    const y = Y0 + 0.003;
    if (kind === 'stack') {
      // a clamp still being built: a cone of billets, half its turf jacket stacked beside it
      cone(f, cu, cv, y, R * 0.92, R * 0.8, wc(BILLETS));
      detail(f, () => {
        for (const k of [-1, 1]) f.box(s, cu + k * R * 0.55, y, cv + R * 1.05, 0.04, 0.012, 0.03, wc(TURF));
        strut(f, m, [cu + R * 0.9, y, cv - R * 0.2], [cu + R * 0.35, y + R * 0.62, cv - R * 0.1], 0.003, wc(P.woodLight));
      });
    } else {
      f.dome(s, cu, y, cv, R, wc(shade(TURF, i ? 0.92 : 1)), 8, 3, 0.62);
      // vent at the crown: glows through the night while the clamp burns
      const ty = y + R * 0.62;
      if (i === 0 && !boarded) {
        if (lit > 0) f.box(f.b.e, cu, ty - 0.006, cv, 0.018, 0.01, 0.018, EMBER, { e: 1 });
        else f.box(s, cu, ty - 0.006, cv, 0.018, 0.01, 0.018, wc(CHARRED));
        plume(f, cu, ty + 0.01, cv, 0.024, 3, SMOKE);
      }
    }
  }

  // cordwood stacks between stakes
  const st1u = -hu * 0.2, st1v = hv * 0.6;
  f.box(s, st1u, Y0, st1v, 0.16, 0.05, 0.05, wc(P.wood), { top: wc(P.woodLight) });
  const st2u = -hu * 0.62, st2v = hv * 0.62;
  f.box(s, st2u, Y0, st2v, 0.05, 0.045, 0.15, wc(shade(P.wood, 0.92)), { top: wc(P.woodLight) });
  detail(f, () => {
    for (const k of [-1, 1]) {
      f.box(s, st1u + k * 0.085, Y0, st1v, 0.008, 0.07, 0.008, wc(P.timber));
      f.box(s, st2u, Y0, st2v + k * 0.08, 0.008, 0.065, 0.008, wc(P.timber));
    }
    f.hcylU(s, st1u - 0.07, st1u + 0.07, st1v, Y0 + 0.058, 0.008, wc(P.woodLight), 5, true);
  });

  // conical bark hut with a timber door frame and a lantern
  const hu0 = hu * 0.5, hv0 = hv * 0.45;
  f.cyl(s, hu0, Y0, hv0, 0.066, 0.15, wc(BARK), 7, 0);
  f.box(s, hu0, Y0, hv0 + 0.05, 0.036, 0.06, 0.026, wc(P.timber));
  f.face(s, hu0, hv0 + 0.063, 0, 1, -0.012, 0.012, Y0, Y0 + 0.05, DARK, 0, 0.003);
  lamp(f, hu0 + 0.026, hv0 + 0.07, Y0 + 0.064, lit);
  detail(f, () => {
    // sacks of charcoal, a rake against the hut, a barrow
    for (const k of [0, 1, 2]) f.box(s, hu0 - 0.09 + k * 0.024, Y0, hv0 + 0.07, 0.02, 0.022, 0.018, wc(shade(CHARRED, 1.4)));
    strut(f, m, [hu0 + 0.06, Y0, hv0 + 0.03], [hu0 + 0.035, Y0 + 0.11, hv0 + 0.02], 0.0025, wc(P.woodLight));
    f.box(s, hu0 + 0.1, Y0 + 0.008, hv0 - 0.06, 0.03, 0.016, 0.05, wc(P.wood));
  });
  if (!boarded) {
    f.tree(hu - 0.1, -hv + 0.1, 0.42, r(902), true, Y0);
    f.tree(-hu + 0.09, hv - 0.09, 0.36, r(903), true, Y0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Steam sawmill (lumber camp, era 3–4)                                                        */
/* ------------------------------------------------------------------------------------------ */
const SAWDUST = rgb('#b99a6a');
const MILL_BRICK: RGB[] = ['#9a4a38', '#a85a40', '#8e4434', '#b06848'].map(rgb);
const OXIDE = rgb('#8a4a36');

/**
 * Victorian steam sawmill: a long open-sided saw shed on timber posts (corrugated roof), a saw bench with a log on
 * its carriage, a brick boiler / engine house with a tall round chimney at one end, a log pond with floating logs in
 * front and sawn timber stacked on stickers to dry.
 */
export function buildSteamSawmill(lot: Lot): void {
  const { f, s, m, boarded, lit, wc } = ctx(lot, 71);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(SAWDUST), 0, Y0);
  const brick = wc(tintCol(lot, pick(MILL_BRICK, r(911)), 912, 0.8));

  // saw shed along u at the back
  const u0 = -hu + 0.06, u1 = Math.min(hu - 0.24, u0 + 1.3);
  const v0 = -hv + 0.07, v1 = v0 + 0.24;
  const vm = (v0 + v1) / 2;
  f.rbox(s, u0, v0, u1, v1, Y0, 0.012, wc(P.wood), { top: wc(P.woodLight) });
  const gy = Y0 + 0.012;
  const n = Math.max(2, Math.min(4, Math.round((u1 - u0) / 0.24)));
  const post = wc(P.timber);
  for (let i = 0; i <= n; i++) {
    const pu = u0 + 0.012 + (i * (u1 - u0 - 0.024)) / n;
    for (const pv of [v0 + 0.012, v1 - 0.012]) f.box(s, pu, gy, pv, 0.016, 0.12, 0.016, post);
  }
  pitchedRoof(f, u0, v0, u1, v1, gy + 0.12, 0.06, wc(r(913) < 0.5 ? P.slate : OXIDE), { kind: 'gable', ridgeU: true, overhang: 0.018, trim: post, gableWall: wc(P.wood) });
  // saw bench, carriage rails and a log on the carriage
  const sbU = (u0 + u1) / 2;
  f.box(m, sbU, gy, vm, 0.05, 0.03, 0.04, wc(P.steelDark));
  f.rbox(m, u0 + 0.04, vm - 0.05, u1 - 0.04, vm - 0.04, gy, 0.008, P.steel);
  f.hcylU(s, sbU - 0.2, sbU - 0.04, vm - 0.045, gy + 0.026, 0.018, wc(P.timber), 6, true);
  detail(f, () => {
    f.box(m, sbU, gy + 0.03, vm, 0.006, 0.05, 0.05, P.steel);
    f.hcylV(m, v1 - 0.02, vm, sbU, gy + 0.1, 0.004, P.steelDark, 5, false);
  });
  lamp(f, sbU + 0.12, v1 - 0.01, gy + 0.105, lit);

  // boiler / engine house and its chimney at the +u end
  const eu0 = u1 + 0.03, eu1 = hu - 0.05, ev0 = v0, ev1 = v0 + 0.18;
  const base = plinth(f, eu0, ev0, eu1, ev1, Y0, 0.014, wc(P.limestone[3]), 0.004);
  f.rbox(s, eu0, ev0, eu1, ev1, base, 0.13, brick);
  const eum = (eu0 + eu1) / 2;
  for (const k of [-1, 1]) {
    f.face(lit > 0 ? f.b.e : s, eum + k * (eu1 - eu0) * 0.22, ev1, 0, 1, -0.012, 0.012, base + 0.04, base + 0.1, lit > 0 ? rgb('#ffcf7a') : P.winDay, lit > 0 ? 0.6 : 0, 0.003);
  }
  pitchedRoof(f, eu0, ev0, eu1, ev1, base + 0.13, 0.05, wc(P.slate), { kind: 'gable', ridgeU: false, overhang: 0.012, trim: wc(P.limestone[3]), gableWall: brick });
  const cu = hu - 0.1, cv = ev1 + 0.07;
  const top = chimney(f, cu, cv, Y0, 0.46, 0.038, brick);
  if (!boarded) plume(f, cu, top, cv, 0.03, 2, SMOKE);

  // log pond in front with floating logs (or a log deck where the lot is shallow)
  const pu0 = -hu + 0.08, pu1 = Math.min(hu - 0.44, pu0 + 0.8), pv0 = v1 + 0.08, pv1 = Math.min(hv - 0.08, pv0 + 0.55);
  if (pu1 - pu0 > 0.15 && pv1 - pv0 > 0.15) {
    const bank = wc(shade(FOREST_FLOOR, 0.9));
    f.rbox(s, pu0, pv0, pu1, pv0 + 0.014, Y0, 0.01, bank);
    f.rbox(s, pu0, pv1 - 0.014, pu1, pv1, Y0, 0.01, bank);
    f.rbox(s, pu0, pv0 + 0.014, pu0 + 0.014, pv1 - 0.014, Y0, 0.01, bank);
    f.rbox(s, pu1 - 0.014, pv0 + 0.014, pu1, pv1 - 0.014, Y0, 0.01, bank);
    f.flat(f.b.g, pu0 + 0.014, pv0 + 0.014, pu1 - 0.014, pv1 - 0.014, Y0 + 0.004, boarded ? wc(rgb('#4d5a52')) : P.water);
    const lu = (pu0 + pu1) / 2, lv = (pv0 + pv1) / 2, ll = Math.min(0.12, (pu1 - pu0) * 0.3);
    const logs: [number, number][] = [[-0.25, -0.2], [0.1, 0.25]];
    for (const [ku, kv] of logs) {
      const au = lu + ku * (pu1 - pu0) * 0.6, av = lv + kv * (pv1 - pv0) * 0.7;
      f.hcylU(s, au - ll / 2, au + ll / 2, av, Y0 + 0.006, 0.013, wc(P.timber), 6, true);
    }
  } else {
    for (let i = 0; i < 2; i++) f.hcylU(s, -hu + 0.1, -hu + 0.4, v1 + 0.06 + i * 0.04, Y0 + 0.018, 0.018, wc(P.timber), 6, true);
  }

  // sawn timber stacked on stickers to dry, front-right
  const tv0 = Math.max(v1 + 0.08, hv * 0.24 - 0.08), tv1 = Math.min(hv - 0.08, tv0 + 0.16);
  const plankC = wc(P.woodLight), stickC = wc(P.timber);
  for (const [a, b] of [[hu - 0.38, hu - 0.24], [hu - 0.2, hu - 0.06]]) {
    if (a > pu1 + 0.02 && tv1 - tv0 > 0.08) {
      const ty = stickeredStack(f, a, tv0, b, tv1, Y0, 3, plankC, stickC);
      detail(f, () => f.rbox(s, a - 0.004, tv0 - 0.004, b + 0.004, tv1 + 0.004, ty, 0.006, wc(shade(P.wood, 0.85))));
    }
  }
  // sawdust heap by the shed end
  cone(f, u0 + 0.08, v1 + 0.045, Y0, 0.05, 0.04, wc(shade(SAWDUST, 1.08)));
}

/* ------------------------------------------------------------------------------------------ */
/* Modern timber yard (lumber camp, era 4–5)                                                   */
/* ------------------------------------------------------------------------------------------ */
const LOADER_YELLOW = rgb('#e2a62a');
const KILN_CLAD: RGB[] = ['#b9c2bd', '#c9cdcf', '#9fb0b8', '#c8bfa8'].map(rgb);
const WRAP = rgb('#e6e2d6');

/**
 * Modern timber yard: log decks sorted by size and species, a tracked knuckle-boom log loader with a log in its
 * grapple, clad kiln-drying sheds with big doors and roof fans, wrapped packs of sawn timber, a timber lorry and a
 * floodlight mast.
 */
export function buildTimberYard(lot: Lot): void {
  const { f, s, m, lit, wc } = ctx(lot, 73);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a5895e')), 0, Y0);
  yardDress(lot, true, Y0);
  yardPaint(f, -lot.hu + 0.06, lot.hv - 0.2, lot.hu * 0.2, lot.hv - 0.124, Y0, wc(SAWDUST));

  // sorted log decks, back-left
  const du0 = -hu + 0.06, du1 = du0 + Math.min(0.8, Math.max(0.34, hu - 0.1));
  const nDeck = hv >= 1 ? 3 : 2;
  const tones = [P.timber, P.wood, shade(P.woodLight, 0.9)];
  for (let i = 0; i < nDeck; i++) {
    const dv = -hv + 0.1 + i * 0.13;
    const col = wc(tones[(i + Math.floor(r(921) * 3)) % 3]);
    f.rbox(s, du0, dv - 0.045, du1, dv + 0.045, Y0, 0.04, col, { top: shade(col, 0.85) });
    for (const k of [-1, 1]) f.hcylU(s, du0 + 0.01, du1 - 0.01, dv + k * 0.02, Y0 + 0.058, 0.018, shade(col, 1.06), 6, true);
    detail(f, () => {
      f.face(s, du0, dv, -1, 0, -0.04, 0.04, Y0 + 0.004, Y0 + 0.036, wc(rgb('#c9a777')), 0, 0.003);
      f.box(m, du1 + 0.012, Y0, dv - 0.05, 0.008, 0.07, 0.008, P.steelDark);
    });
  }

  // kiln-drying sheds, back-right
  const ku0 = Math.max(du1 + 0.06, hu * 0.05), ku1 = hu - 0.06;
  const nK = hu >= 1 ? 3 : 2;
  const kw = (ku1 - ku0 - 0.012 * (nK - 1)) / nK;
  const kv0 = -hv + 0.06, kv1 = kv0 + 0.24;
  const clad = wc(tintCol(lot, pick(KILN_CLAD, r(922)), 923, 0.5));
  if (kw > 0.08) {
    for (let i = 0; i < nK; i++) {
      const a = ku0 + i * (kw + 0.012), b = a + kw;
      f.rbox(s, a, kv0, b, kv1, Y0, 0.15, i % 2 ? shade(clad, 0.95) : clad);
      pitchedRoof(f, a, kv0, b, kv1, Y0 + 0.15, 0.025, wc(P.steel), { kind: 'gable', ridgeU: false, overhang: 0.006, trim: wc(P.steelDark), gableWall: clad });
      f.face(s, (a + b) / 2, kv1, 0, 1, -kw * 0.38, kw * 0.38, Y0, Y0 + 0.12, wc(rgb('#4f5a63')), 0, 0.003);
      detail(f, () => {
        f.face(s, (a + b) / 2, kv1, 0, 1, -0.002, 0.002, Y0, Y0 + 0.12, wc(rgb('#3a434b')), 0, 0.006);
        f.cyl(m, (a + b) / 2, Y0 + 0.17, (kv0 + kv1) / 2 - 0.06, 0.014, 0.025, P.steel, 6);
      });
    }
    lamp(f, ku0 + kw / 2, kv1 + 0.01, Y0 + 0.135, lit);
  }

  // wrapped packs of sawn timber in front of the kilns
  const pv = kv1 + 0.08;
  for (let i = 0; i < 2; i++) {
    const pu = ku1 - 0.07 - i * 0.12;
    if (pu - 0.05 > du1 - 0.1) {
      f.box(s, pu, Y0, pv, 0.1, 0.04, 0.06, WRAP, { top: shade(WRAP, 1.04) });
      f.box(s, pu, Y0 + 0.04, pv, 0.09, 0.03, 0.054, shade(WRAP, 0.96));
      detail(f, () => {
        for (const k of [-1, 1]) f.box(m, pu + k * 0.03, Y0, pv + 0.031, 0.008, 0.03, 0.003, P.steelDark);
      });
    }
  }

  // knuckle-boom log loader on tracks
  const lu = Math.min(du1 + 0.02, hu - 0.3), lv = Math.min(-hv + 0.42, hv - 0.2);
  const yel = wc(LOADER_YELLOW);
  f.box(s, lu, Y0, lv, 0.1, 0.022, 0.07, wc(P.steelDark));
  f.box(s, lu, Y0 + 0.022, lv, 0.07, 0.03, 0.06, yel, { top: shade(yel, 1.05) });
  f.box(s, lu + 0.028, Y0 + 0.052, lv + 0.012, 0.03, 0.036, 0.03, wc(shade(yel, 0.9)));
  f.face(f.b.g, lu + 0.028, lv + 0.027, 0, 1, -0.012, 0.012, Y0 + 0.062, Y0 + 0.084, P.winDay, 0, 0.002);
  const elbow: V3 = [lu - 0.06, Y0 + 0.2, lv - 0.02];
  const grip: V3 = [lu - 0.14, Y0 + 0.11, lv - 0.03];
  strut(f, m, [lu - 0.01, Y0 + 0.06, lv - 0.01], elbow, 0.008, yel);
  strut(f, m, elbow, grip, 0.006, yel);
  f.box(m, grip[0], grip[1] - 0.03, grip[2], 0.02, 0.03, 0.02, wc(P.steelDark));
  f.hcylV(s, grip[2] - 0.05, grip[2] + 0.05, grip[0], grip[1] - 0.04, 0.012, wc(P.timber), 6, true);

  // timber lorry at the gate, floodlight mast
  lorry(f, hu * 0.15, hv - 0.12, Y0, true, wc(P.timber), wc(r(924) < 0.5 ? rgb('#2f5f9c') : P.red));
  const mu = -hu + 0.08, mv = hv - 0.08;
  f.box(m, mu, Y0, mv, 0.012, 0.3, 0.012, P.steel);
  f.box(m, mu, Y0 + 0.3, mv, 0.04, 0.008, 0.016, P.steelDark);
  lamp(f, mu, mv + 0.002, Y0 + 0.288, lit);
}

/* ------------------------------------------------------------------------------------------ */
/* Bell pits with a horse gin (mine, era 1–2)                                                  */
/* ------------------------------------------------------------------------------------------ */
const ROUGH_GRASS = rgb('#7d8f4a');
const SPOIL = rgb('#8b7a5e');
const TRODDEN = rgb('#9a8463');
const HORSE = rgb('#6b4a32');

/** Bell-pit mouth: a low ring of spoil round a dark shaft. */
function bellPit(f: Frame, u: number, v: number, col: RGB): void {
  f.cyl(f.b.s, u, Y0, v, 0.075, 0.026, col, 8, 0.042, DARK);
}

/**
 * Medieval bell pits: shallow pits ringed by their spoil, a horse gin (drum on a timber frame, sweep arm and horse
 * on a trodden circle) winding over one pit through sheer legs, a hand windlass over another, conical spoil tips and
 * a small thatched hut with a lantern.
 */
export function buildBellPits(lot: Lot): void {
  const { f, s, m, lit, wc } = ctx(lot, 79);
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(ROUGH_GRASS), 0, Y0);
  const spoil = wc(SPOIL), timb = wc(P.timber);

  // pits
  const p1: [number, number] = [-hu * 0.5, -hv * 0.45];
  const p2: [number, number] = [-hu * 0.55, hv * 0.35];
  const pits: [number, number][] = [p1, p2, [hu * 0.6, -hv * 0.7]];
  if (hu + hv >= 1.4) pits.push([hu * 0.1, -hv * 0.78]);
  for (const [pu, pv] of pits) bellPit(f, pu, pv, spoil);

  // sheer legs over pit 1, with a pulley at the apex
  const apex: V3 = [p1[0], Y0 + 0.2, p1[1]];
  for (const a of [0, 2.1, 4.2]) strut(f, s, [p1[0] + Math.cos(a) * 0.06, Y0, p1[1] + Math.sin(a) * 0.06], apex, 0.006, timb);
  f.hcylV(s, apex[2] - 0.006, apex[2] + 0.006, apex[0], apex[1] - 0.018, 0.016, wc(P.woodLight), 8, true);

  // horse gin: trodden circle, frame, drum, sweep arm, horse
  const gu = hu * 0.25, gv = -hv * 0.05, GR = 0.16;
  f.cyl(s, gu, Y0, gv, GR + 0.02, 0.003, wc(TRODDEN), 10);
  f.cyl(s, gu, Y0, gv, GR - 0.02, 0.005, wc(ROUGH_GRASS), 10);
  for (const k of [-1, 1]) f.box(s, gu + k * 0.07, Y0 + 0.005, gv, 0.016, 0.17, 0.016, timb);
  f.box(s, gu, Y0 + 0.175, gv, 0.16, 0.016, 0.02, timb);
  f.box(s, gu, Y0 + 0.005, gv, 0.014, 0.17, 0.014, wc(P.wood));
  f.cyl(s, gu, Y0 + 0.09, gv, 0.05, 0.045, wc(P.woodLight), 8);
  strut(f, s, [gu, Y0 + 0.1, gv], [gu, Y0 + 0.07, gv + GR], 0.005, timb);
  const horse = wc(HORSE);
  f.box(s, gu - 0.004, Y0 + 0.028, gv + GR, 0.07, 0.028, 0.026, horse);
  f.box(s, gu - 0.045, Y0 + 0.045, gv + GR, 0.022, 0.026, 0.016, shade(horse, 0.9));
  detail(f, () => {
    for (const k of [-1, 1]) f.box(s, gu - 0.004 + k * 0.024, Y0, gv + GR, 0.01, 0.028, 0.02, shade(horse, 0.8));
    // winding rope from drum to the sheer-legs pulley
    strut(f, m, [gu, Y0 + 0.11, gv], [apex[0], apex[1] - 0.018, apex[2]], 0.0015, wc(rgb('#b8a27a')));
  });

  // windlass over pit 2
  for (const k of [-1, 1]) f.box(s, p2[0] + k * 0.06, Y0, p2[1], 0.014, 0.09, 0.014, timb);
  f.hcylU(s, p2[0] - 0.06, p2[0] + 0.06, p2[1], Y0 + 0.08, 0.01, wc(P.woodLight), 6, true);
  detail(f, () => {
    f.box(s, p2[0] + 0.07, Y0 + 0.06, p2[1], 0.006, 0.026, 0.006, timb);
    f.cyl(s, p2[0], Y0 + 0.03, p2[1], 0.011, 0.016, wc(P.wood), 6);
    strut(f, m, [p2[0], Y0 + 0.07, p2[1]], [p2[0], Y0 + 0.046, p2[1]], 0.0012, wc(rgb('#b8a27a')));
  });

  // spoil tips
  const tipR = Math.min(0.17, 0.1 + 0.04 * (Math.min(hu, hv) - 0.5));
  cone(f, hu * 0.55, hv * 0.55, Y0, tipR, tipR * 0.75, spoil, 8);
  cone(f, -hu * 0.85, -hv * 0.05, Y0, 0.05, 0.04, wc(shade(SPOIL, 0.9)), 7);

  // thatched hut with a door and a lantern
  const hu0 = hu * 0.05, hv0 = hv * 0.6;
  const a = hu0 - 0.07, b = hu0 + 0.07, c = hv0 - 0.05, d = hv0 + 0.05;
  f.rbox(s, a, c, b, d, Y0, 0.07, wc(P.wood));
  pitchedRoof(f, a, c, b, d, Y0 + 0.07, 0.06, wc(P.thatch), { kind: 'gable', ridgeU: true, overhang: 0.016, trim: wc(shade(P.thatch, 0.85)), gableWall: wc(P.wood) });
  f.face(s, hu0, d, 0, 1, -0.014, 0.014, Y0, Y0 + 0.05, wc(P.door), 0, 0.003);
  lamp(f, hu0 + 0.03, d + 0.01, Y0 + 0.055, lit);
  detail(f, () => {
    // baskets of ore by the hut
    for (const k of [0, 1]) f.cyl(s, b + 0.025, Y0, c + 0.02 + k * 0.03, 0.012, 0.018, wc(P.woodLight), 6);
    f.cyl(s, a - 0.03, Y0, d - 0.02, 0.025, 0.012, wc(rgb('#5c5650')), 6, 0.01);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Colliery pithead (mine, era 3–4)                                                            */
/* ------------------------------------------------------------------------------------------ */
const COAL_GROUND = rgb('#5e5a55');
const SPOIL_DARK = rgb('#3f3d3c');
const HEADFRAME_RED = rgb('#8a3a2e');

/**
 * Colliery pithead: a backlegged headframe (steel, or timber in era 3 on some lots) with twin winding wheels over
 * the shaft and a banksman's shed at its foot, a tall brick winding-engine house with arched windows facing it, a
 * boiler house with a round chimney, a big conical spoil heap, and coal tubs on a track to the screens.
 */
export function buildColliery(lot: Lot): void {
  // tuned for 1x1: on a merged lot the whole design scales up instead of sitting in a corner (lotScale.ts)
  buildScaled(lot, mergedLotScale(lot), buildCollieryAt);
}

function buildCollieryAt(lot: Lot): void {
  const { f, s, m, boarded, lit, wc } = ctx(lot, 83);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(COAL_GROUND), 0, Y0);
  const brick = wc(tintCol(lot, pick(MILL_BRICK, r(931)), 932, 0.8));
  const stone = wc(P.limestone[3]);
  const steel = era >= 4 || r(933) < 0.5;
  const frame = wc(steel ? (r(934) < 0.5 ? HEADFRAME_RED : P.steelDark) : P.timber);

  // headframe over the shaft
  const ck = Math.min(1.4, 1 + 0.4 * (Math.min(hu, hv) - 0.5));
  const hx = hu * 0.35, hz = -hv * 0.1, H = 0.42 * ck;
  const bw = 0.05, tw = 0.03, top = Y0 + H;
  f.rbox(s, hx - 0.075, hz - 0.065, hx + 0.075, hz + 0.065, Y0, 0.07, wc(steel ? P.steel : P.wood), { top: wc(P.slate) });
  for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) strut(f, m, [hx + su * bw, Y0, hz + sv * bw], [hx + su * tw, top, hz + sv * tw], 0.007, frame);
  // backlegs lean towards the engine house (-u) and take the rope pull
  for (const sv of [-1, 1]) strut(f, m, [hx - tw, top - 0.02, hz + sv * tw], [hx - 0.24, Y0, hz + sv * 0.06], 0.008, frame);
  for (const t of [0.4, 0.75]) {
    const w = bw + (tw - bw) * t, y = Y0 + H * t;
    f.rbox(m, hx - w - 0.004, hz - w - 0.004, hx + w + 0.004, hz + w + 0.004, y, 0.008, frame);
  }
  f.rbox(m, hx - 0.05, hz - 0.045, hx + 0.05, hz + 0.045, top, 0.012, frame);
  const wy = top + 0.012 + 0.05;
  for (const k of [-1, 1]) f.hcylV(m, hz + k * 0.024 - 0.005, hz + k * 0.024 + 0.005, hx, wy, 0.05, wc(steel ? P.steel : P.woodLight), 10, true);
  f.hcylV(m, hz - 0.04, hz + 0.04, hx, wy, 0.008, P.steelDark, 6, true);
  for (const k of [-1, 1]) f.box(m, hx, top + 0.012, hz + k * 0.04, 0.02, 0.045, 0.01, P.steelDark);
  lamp(f, hx + 0.05, hz, top + 0.02, lit);

  // winding engine house (-u) with tall arched windows facing the headframe
  const eu0 = -hu + 0.06, eu1 = Math.min(eu0 + 0.2, hx - 0.26), ev0 = hz - 0.12, ev1 = hz + 0.12;
  const eH = 0.2;
  const eb = plinth(f, eu0, ev0, eu1, ev1, Y0, 0.016, stone, 0.004);
  f.rbox(s, eu0, ev0, eu1, ev1, eb, eH, brick);
  for (const k of [-1, 0, 1]) {
    const wv = hz + k * 0.065;
    f.face(lit > 0 ? f.b.e : s, eu1, wv, 1, 0, -0.016, 0.016, eb + 0.05, eb + 0.15, lit > 0 ? rgb('#ffd890') : P.winDay, lit > 0 ? 0.55 : 0, 0.003);
    detail(f, () => f.face(s, eu1, wv, 1, 0, -0.022, 0.022, eb + 0.15, eb + 0.165, stone, 0, 0.006));
  }
  pitchedRoof(f, eu0, ev0, eu1, ev1, eb + eH, 0.07, wc(P.slate), { kind: 'gable', ridgeU: true, overhang: 0.014, trim: stone, gableWall: brick });
  detail(f, () => {
    for (const k of [-1, 1]) strut(f, m, [hx, wy + 0.05, hz + k * 0.024], [eu1 + 0.004, eb + 0.17, hz + k * 0.03], 0.0015, P.steelDark);
  });

  // boiler house and chimney behind it
  const bv1 = ev0 - 0.03, bv0 = Math.max(-hv + 0.06, bv1 - 0.2);
  if (bv1 - bv0 > 0.08) {
    f.rbox(s, eu0, bv0, eu1, bv1, Y0, 0.11, shade(brick, 0.94));
    pitchedRoof(f, eu0, bv0, eu1, bv1, Y0 + 0.11, 0.04, wc(P.slateDark), { kind: 'gable', ridgeU: false, overhang: 0.01, trim: stone, gableWall: shade(brick, 0.94) });
  }
  const cu = eu0 + 0.06, cv = bv0 - 0.0 + 0.05;
  const ctop = chimney(f, Math.min(eu1 + 0.05, cu + 0.2), cv, Y0, 0.56 * ck, 0.042, brick);
  if (!boarded) plume(f, Math.min(eu1 + 0.05, cu + 0.2), ctop, cv, 0.034, 3, SMOKE);

  // spoil heap
  const R = Math.min(0.3, 0.16 + 0.08 * (Math.min(hu, hv) - 0.5));
  const su = hu - 0.04 - R, sv = -hv + 0.04 + R;
  if (su - R > hx - 0.02 || sv + R < hz - 0.08) cone(f, su, sv, Y0, R, R * 0.85, wc(SPOIL_DARK), 10);
  else cone(f, hu - 0.12, hv - 0.12, Y0, 0.08, 0.07, wc(SPOIL_DARK), 8);

  // tubs on a track from the shaft towards the street
  const t0 = hz + 0.075, t1 = hv - 0.06;
  if (t1 - t0 > 0.15) {
    for (const k of [-1, 1]) f.rbox(m, hx + k * 0.02 - 0.003, t0, hx + k * 0.02 + 0.003, t1, Y0, 0.006, P.steel);
    const nT = 3;
    for (let i = 0; i < nT; i++) {
      const tv = t0 + 0.05 + (i * (t1 - t0 - 0.1)) / (nT - 1);
      f.box(m, hx, Y0 + 0.006, tv, 0.04, 0.03, 0.05, wc(P.steelDark), { top: wc(rgb('#24262a')) });
    }
  }
  detail(f, () => {
    // boundary fence and gate, a weigh cabin by the track and barrels at the engine-house door
    const post = wc(steel ? P.steelDark : P.timber);
    const e = 0.034;
    propFenceRun(f, -hu + e, -hv + e, hu - e, -hv + e, Y0, post);
    propFenceRun(f, -hu + e, -hv + e, -hu + e, hv - e, Y0, post);
    propFenceRun(f, hu - e, -hv + e, hu - e, hv - e, Y0, post);
    propFenceRun(f, -hu + e, hv - 0.026, hx - 0.13, hv - 0.026, Y0, post);
    propFenceRun(f, hx + 0.09, hv - 0.026, hu - e, hv - 0.026, Y0, post);
    const cu0 = -hu + 0.09, cu1 = cu0 + 0.11, cv1 = hv - 0.08, cv0 = cv1 - 0.085;
    f.rbox(s, cu0, cv0, cu1, cv1, Y0, 0.07, shade(brick, 1.06));
    f.rbox(s, cu0 - 0.01, cv0 - 0.01, cu1 + 0.01, cv1 + 0.01, Y0 + 0.07, 0.014, wc(P.slateDark));
    const front = wallRef(cu0, cv0, cu1, cv1, 0);
    wallDoor(f, front, -0.024, Y0, 0.054, wc(P.door), stone);
    wallWindow(f, front, 0.028, Y0 + 0.028, 0.028, 0.024, stone);
    if (!boarded) {
      propBarrel(f, eu1 + 0.026, ev1 - 0.02, Y0, post, 1);
      propBarrel(f, eu1 + 0.026, ev1 - 0.058, Y0, wc(P.copperDark), 1);
    }
    // pit props stacked by the engine house
    for (let i = 0; i < 3; i++) f.hcylV(s, ev1 + 0.03, ev1 + 0.14, eu0 + 0.04 + i * 0.022, Y0 + 0.01, 0.01, wc(P.woodLight), 5, true);
    f.box(s, eu1 - 0.04, Y0, ev1 + 0.06, 0.05, 0.035, 0.04, wc(P.wood));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Open-cast quarry (mine, era 4–5)                                                            */
/* ------------------------------------------------------------------------------------------ */
const QUARRY_FLOOR = rgb('#b39468');
const ROCK: RGB[] = ['#a89a80', '#c0b498', '#978a72'].map(rgb);
const TRUCK_YELLOW = rgb('#e0a526');

/**
 * Open-cast quarry: three stepped benches in a U round a pale quarry floor (open to the street), a big dump truck
 * on the floor, a crusher on legs with its hopper and an inclined conveyor onto a stockpile cone, a site cabin and a
 * floodlight mast.
 */
export function buildOpenCastQuarry(lot: Lot): void {
  const { f, s, m, lit, wc } = ctx(lot, 89);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(QUARRY_FLOOR), 0, Y0);

  // benches: each tier a U (back + two sides), stacked and stepped inwards-down
  const step = Math.min(0.11, 0.07 + 0.03 * (Math.min(hu, hv) - 0.5));
  const vf = hv * 0.15;
  const tiers = 3;
  for (let t = 0; t < tiers; t++) {
    // t = 0 is the lowest and widest tier
    const o = 0.04 + t * 0.003;
    const inner = (tiers - t) * step;
    const y = Y0 + t * 0.05;
    const col = wc(ROCK[t % ROCK.length]);
    const U0 = -hu + o, U1 = hu - o, V0 = -hv + o;
    f.rbox(s, U0, V0, U1, V0 + inner, y, 0.05, col);
    f.rbox(s, U0, V0 + inner, U0 + inner, vf - t * 0.02, y, 0.05, col);
    f.rbox(s, U1 - inner, V0 + inner, U1, vf - t * 0.02, y, 0.05, col);
  }
  // haul ramp from the floor up the right-hand bench
  const rampU = hu - 0.04 - step * 3 - 0.035;
  detail(f, () => {
    f.box(s, -hu + 0.04 + step * 1.5, Y0 + 0.15, -hv + 0.04 + step * 1.5, 0.05, 0.03, 0.04, wc(shade(ROCK[1], 0.9)));
  });

  // dump truck on the quarry floor
  const tu = Math.max(-hu * 0.1, -hu + 0.04 + step * 3 + 0.08), tv = Math.min(0.02, hv - 0.3);
  const yel = wc(TRUCK_YELLOW);
  f.box(s, tu, Y0, tv - 0.035, 0.12, 0.03, 0.02, DARK);
  f.box(s, tu, Y0, tv + 0.035, 0.12, 0.03, 0.02, DARK);
  f.box(s, tu, Y0 + 0.03, tv, 0.13, 0.012, 0.075, yel);
  f.box(s, tu - 0.02, Y0 + 0.042, tv, 0.085, 0.034, 0.076, yel, { top: wc(rgb('#8f8270')) });
  f.box(s, tu + 0.045, Y0 + 0.042, tv - 0.018, 0.03, 0.03, 0.03, shade(yel, 0.9));
  f.face(f.b.g, tu + 0.06, tv - 0.018, 1, 0, -0.01, 0.01, Y0 + 0.054, Y0 + 0.068, P.winDay, 0, 0.002);

  // crusher with hopper, conveyor to a stockpile
  const cu = Math.min(hu * 0.1, rampU - 0.1), cv = hv * 0.56;
  const steel = wc(P.steel);
  for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.box(m, cu + su * 0.035, Y0, cv + sv * 0.03, 0.012, 0.06, 0.012, P.steelDark);
  f.box(s, cu, Y0 + 0.06, cv, 0.09, 0.05, 0.075, wc(rgb('#3f6f8c')));
  frustum(f, s, cu, cv, Y0 + 0.11, 0.04, 0.03, 0.026, 0.05, 0.044, steel, wc(rgb('#6e6458')));
  const spU = hu - 0.14, spV = hv - 0.14;
  const spR = Math.min(0.12, hv * 0.24);
  cone(f, spU, spV, Y0, spR, spR, wc(shade(ROCK[1], 1.06)), 8);
  strut(f, m, [cu + 0.04, Y0 + 0.07, cv], [spU, Y0 + spR + 0.02, spV], 0.009, steel);
  f.box(m, (cu + spU) / 2, Y0, (cv + spV) / 2, 0.01, (Y0 + 0.07 + Y0 + spR) / 2 - Y0, 0.01, P.steelDark);

  // site cabin and floodlight mast
  const cbU = -hu + 0.12, cbV = hv - 0.08;
  f.box(s, cbU, Y0, cbV, 0.13, 0.05, 0.06, wc(r(941) < 0.5 ? P.modern[1] : rgb('#5f7f6a')), { top: wc(P.steel) });
  f.face(lit > 0 ? f.b.e : s, cbU - 0.02, cbV + 0.03, 0, 1, -0.022, 0.022, Y0 + 0.022, Y0 + 0.04, lit > 0 ? rgb('#ffe0a0') : P.winDay, lit > 0 ? 0.5 : 0, 0.002);
  const mu = cbU + 0.1, mv = cbV - 0.0;
  f.box(m, mu, Y0, mv, 0.012, 0.3, 0.012, P.steel);
  f.box(m, mu, Y0 + 0.3, mv, 0.04, 0.008, 0.016, P.steelDark);
  lamp(f, mu, mv + 0.002, Y0 + 0.288, lit);
  detail(f, () => {
    f.box(s, cbU + 0.05, Y0, cbV - 0.05, 0.02, 0.02, 0.02, wc(P.red));
    f.box(m, cu, Y0 + 0.11, cv + 0.045, 0.06, 0.004, 0.004, P.steelDark);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Village smithy (forge, era 1–2)                                                             */
/* ------------------------------------------------------------------------------------------ */
const RUBBLE: RGB[] = ['#a59a86', '#b3a891', '#9a8f7c', '#bdb19a'].map(rgb);
const COBBLE = rgb('#9c8c72');

/**
 * Village smithy: an open-fronted rubble-stone smithy under thatch (era 1) or stone slates (era 2), a raised hearth
 * glowing on the back wall with a stone chimney through the roof, a quench trough and an anvil on a stump in front,
 * a horseshoe sign on a post, a cart wheel against the wall, a shoeing frame and a tree.
 */
export function buildVillageSmithy(lot: Lot): void {
  // tuned for 1x1: on a merged lot the whole design scales up instead of sitting in a corner (lotScale.ts)
  buildScaled(lot, mergedLotScale(lot), buildVillageSmithyAt);
}

function buildVillageSmithyAt(lot: Lot): void {
  const { f, s, m, boarded, lit, wc } = ctx(lot, 97);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(COBBLE), 0, Y0);
  detail(f, () => {
    for (const [su, col] of [[-1, '#4a8a3c'], [1, '#d9745e']] as const) yardShrub(f, su * (lot.hu - 0.09), lot.hv - 0.1, Y0, 0.036, wc(rgb(col)));
  });
  const stone = wc(tintCol(lot, pick(RUBBLE, r(951)), 952, 0.6));
  const timb = wc(P.timber);

  // on big lots the cluster sits nearer the middle instead of in a far corner
  const eh = Math.min(hu, 0.55), ev = Math.min(hv, 0.55);
  const u0 = -eh + 0.1, u1 = u0 + Math.min(0.5, hu * 2 - 0.35), v0 = -ev + 0.12, v1 = v0 + 0.3;
  const t = 0.03, H = 0.12;
  f.rbox(s, u0 + 0.004, v0 + t, u1 - 0.004, v1, Y0, 0.003, wc(rgb('#3a3430')));
  f.rbox(s, u0, v0, u1, v0 + t, Y0, H, stone);
  f.rbox(s, u0, v0 + t, u0 + t, v1, Y0, H, shade(stone, 0.96));
  f.rbox(s, u1 - t, v0 + t, u1, v1, Y0, H, shade(stone, 0.96));
  f.rbox(s, u0 + t, v1 - 0.02, u1 - t, v1 + 0.004, Y0 + H - 0.026, 0.023, timb);
  f.box(s, (u0 + u1) / 2, Y0 + 0.003, v1 - 0.01, 0.018, H - 0.03, 0.018, timb);
  pitchedRoof(f, u0, v0, u1, v1, Y0 + H, 0.085, wc(era <= 1 ? P.thatch : P.slate), { kind: 'gable', ridgeU: true, overhang: 0.02, trim: wc(era <= 1 ? shade(P.thatch, 0.85) : P.slateDark), gableWall: stone });

  // hearth on the back wall, hood and chimney through the roof
  const hc = u0 + (u1 - u0) * 0.32;
  f.rbox(s, hc - 0.05, v0 + t, hc + 0.05, v0 + t + 0.07, Y0 + 0.003, 0.04, shade(stone, 0.85));
  const glow = lit > 0;
  f.box(glow ? f.b.e : s, hc, Y0 + 0.043, v0 + t + 0.035, 0.05, 0.01, 0.036, glow ? EMBER : DARK, glow ? { e: 1 } : {});
  frustum(f, s, hc, v0 + t + 0.035, Y0 + 0.075, H - 0.075, 0.05, 0.035, 0.035, 0.022, shade(stone, 0.9));
  f.rbox(s, hc - 0.035, v0 - 0.01, hc + 0.035, v0 + t + 0.04, Y0, H + 0.14, shade(stone, 0.92), { top: wc(DARK) });
  if (!boarded) plume(f, hc, Y0 + H + 0.15, v0 + 0.015, 0.02, 2, SMOKE);
  lamp(f, u1 - 0.06, v1 + 0.01, Y0 + H - 0.04, lit);

  // yard: quench trough, anvil, shoeing frame, sign, cart wheel
  const yv = v1 + 0.1;
  f.rbox(s, u0 + 0.06, yv - 0.025, u0 + 0.18, yv + 0.025, Y0, 0.03, wc(P.limestone[2]));
  f.flat(f.b.g, u0 + 0.07, yv - 0.015, u0 + 0.17, yv + 0.015, Y0 + 0.026, boarded ? wc(rgb('#4d5a52')) : P.water);
  detail(f, () => {
    f.cyl(s, u0 + 0.28, Y0, yv - 0.02, 0.024, 0.03, timb, 7);
    f.box(m, u0 + 0.28, Y0 + 0.03, yv - 0.02, 0.045, 0.016, 0.02, P.steelDark);
    f.box(m, u0 + 0.305, Y0 + 0.036, yv - 0.02, 0.012, 0.008, 0.008, P.steelDark);
  });
  // shoeing frame (travis) when there is room beside the smithy
  const fu = u1 + 0.12;
  if (fu + 0.08 < hu - 0.04) {
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.box(s, fu + su * 0.06, Y0, -0.0 + v0 + 0.2 + sv * 0.07, 0.016, 0.1, 0.016, timb);
    for (const sv of [-1, 1]) f.rbox(s, fu - 0.068, v0 + 0.2 + sv * 0.07 - 0.006, fu + 0.068, v0 + 0.2 + sv * 0.07 + 0.006, Y0 + 0.07, 0.012, wc(P.wood));
  }
  // horseshoe sign on a post at the front corner
  const sgu = u0 + 0.01, sgv = v1 + 0.045;
  f.box(s, sgu, Y0, sgv, 0.014, 0.17, 0.014, timb);
  f.box(s, sgu + 0.03, Y0 + 0.16, sgv, 0.06, 0.008, 0.008, timb);
  detail(f, () => {
    f.box(s, sgu + 0.04, Y0 + 0.115, sgv, 0.04, 0.04, 0.006, wc(P.wood));
    const hb = sgu + 0.04, hy = Y0 + 0.12;
    f.box(m, hb - 0.011, hy, sgv + 0.004, 0.005, 0.026, 0.004, P.steel);
    f.box(m, hb + 0.011, hy, sgv + 0.004, 0.005, 0.026, 0.004, P.steel);
    f.box(m, hb, hy, sgv + 0.004, 0.017, 0.005, 0.004, P.steel);
    // cart wheel leaning on the side wall
    f.hcylU(s, u1 + 0.003, u1 + 0.011, v0 + 0.12, Y0 + 0.042, 0.04, wc(P.wood), 10, true);
    // coal / charcoal heap by the door
    f.cyl(s, u1 - 0.06, Y0, v1 + 0.05, 0.03, 0.02, wc(DARK), 6, 0.004);
  });
  if (!boarded) f.tree(hu - 0.13, hv - 0.13, 0.4, r(953), false, Y0);
}

/* ------------------------------------------------------------------------------------------ */
/* Ironworks with a blast furnace (forge, era 2–3)                                             */
/* ------------------------------------------------------------------------------------------ */
const SLAG = rgb('#55524f');
const ORE = rgb('#8c4a33');
const FURNACE_STONE: RGB[] = ['#a8997e', '#b5a585', '#9c8f78'].map(rgb);

/**
 * Charcoal / coke ironworks: a squat tapering stone blast furnace in front of a charging bank, a timber charging
 * bridge from the bank to the furnace throat (which glows at night and smokes by day), a casting arch opening into
 * an open casting shed, a water wheel and bellows house (era 2) or a brick blowing-engine house with a chimney
 * (era 3), ore and charcoal heaps on the bank and a slag tip.
 */
export function buildIronworks(lot: Lot): void {
  // tuned for 1x1: on a merged lot the whole design scales up instead of sitting in a corner (lotScale.ts)
  buildScaled(lot, mergedLotScale(lot), buildIronworksAt);
}

function buildIronworksAt(lot: Lot): void {
  const { f, s, m, boarded, lit, wc } = ctx(lot, 101);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7d6b59')), 0, Y0);
  const stone = wc(tintCol(lot, pick(FURNACE_STONE, r(961)), 962, 0.6));
  const timb = wc(P.timber);

  // charging bank at the back
  const bankH = 0.17, bv0 = -hv + 0.04, bv1 = bv0 + 0.18;
  f.rbox(s, -hu + 0.04, bv0, hu - 0.04, bv1, Y0, bankH, shade(stone, 0.85), { top: wc(rgb('#7a7048')) });
  const bTop = Y0 + bankH;
  cone(f, hu * 0.5, bv0 + 0.09, bTop, 0.07, 0.045, wc(ORE), 7);
  cone(f, -hu * 0.7, bv0 + 0.09, bTop, 0.07, 0.05, wc(DARK), 7);

  // blast furnace
  const fu = -hu * 0.2, fv = bv1 + 0.16, fH = 0.22;
  frustum(f, s, fu, fv, Y0, fH, 0.09, 0.09, 0.055, 0.055, stone, wc(shade(stone, 0.8)));
  const fTop = Y0 + fH;
  f.cyl(s, fu, fTop, fv, 0.04, 0.035, wc(shade(stone, 0.9)), 8, 0.036);
  if (!boarded) {
    if (lit > 0) f.box(f.b.e, fu, fTop + 0.035, fv, 0.04, 0.008, 0.04, FLAME, { e: 1 });
    plume(f, fu, fTop + 0.05, fv, 0.032, 2, SMOKE);
  }
  // charging bridge from the bank top to the throat
  // deck top 0.002 above the bank top: where it rests on the bank the two tops would otherwise share a plane
  f.rbox(s, fu - 0.025, bv1 - 0.02, fu + 0.025, fv - 0.05, bTop - 0.012, 0.014, wc(P.wood));
  f.box(s, fu, Y0, (bv1 + fv - 0.05) / 2, 0.014, bankH - 0.012, 0.014, timb);
  detail(f, () => {
    for (const k of [-1, 1]) f.rbox(s, fu + k * 0.024 - 0.002, bv1 - 0.02, fu + k * 0.024 + 0.002, fv - 0.05, bTop, 0.03, timb);
    f.box(s, fu + 0.012, bTop, bv1 + 0.02, 0.022, 0.02, 0.03, wc(P.wood));
  });
  // casting arch at the furnace front, glowing through the night
  const av = fv + 0.09;
  f.rbox(s, fu - 0.05, av - 0.03, fu + 0.05, av, Y0, 0.11, stone);
  f.face(lit > 0 ? f.b.e : s, fu, av, 0, 1, -0.022, 0.022, Y0, Y0 + 0.07, lit > 0 ? EMBER : DARK, lit > 0 ? 1 : 0, 0.003);
  // open casting shed over the sand floor
  const cs0 = av + 0.005, cs1 = Math.min(hv - 0.06, av + 0.24);
  const cu0 = fu - 0.13, cu1 = fu + 0.13;
  if (cs1 - cs0 > 0.1) {
    f.rbox(s, cu0 + 0.01, cs0, cu1 - 0.01, cs1 - 0.01, Y0, 0.003, wc(rgb('#4a4038')));
    for (const [pu, pv] of [[cu0 + 0.012, cs0 + 0.03], [cu1 - 0.012, cs0 + 0.03], [cu0 + 0.012, cs1 - 0.012], [cu1 - 0.012, cs1 - 0.012]]) f.box(s, pu, Y0 + 0.003, pv, 0.016, 0.1, 0.016, timb);
    pitchedRoof(f, cu0, cs0 + 0.02, cu1, cs1, Y0 + 0.103, 0.05, wc(era <= 2 ? P.terracottaDark : P.slate), { kind: 'gable', ridgeU: false, overhang: 0.014, trim: timb, gableWall: wc(P.wood) });
    detail(f, () => {
      for (const k of [-1, 0, 1]) f.box(s, fu + k * 0.04, Y0 + 0.003, (cs0 + cs1) / 2 + 0.01, 0.012, 0.004, (cs1 - cs0) * 0.6, wc(rgb('#2f2a26')));
    });
  }

  // blowing: water wheel + bellows house (era 2) or a blowing-engine house + chimney (era 3)
  const wu = fu + 0.15;
  if (era <= 2) {
    const lv0 = bv1 + 0.005, lv1 = Math.min(hv - 0.06, fv + 0.22);
    f.rbox(s, wu - 0.03, lv0, wu - 0.022, lv1, Y0, 0.014, stone);
    f.rbox(s, wu + 0.022, lv0, wu + 0.03, lv1, Y0, 0.014, stone);
    f.flat(f.b.g, wu - 0.022, lv0, wu + 0.022, lv1, Y0 + 0.006, boarded ? wc(rgb('#4d5a52')) : P.water);
    f.hcylU(s, wu - 0.014, wu + 0.014, fv, Y0 + 0.088, 0.08, wc(P.wood), 10, true);
    f.hcylU(m, wu - 0.04, wu + 0.035, fv, Y0 + 0.088, 0.008, P.steelDark, 6, true);
    const bu0 = wu + 0.04, bu1 = Math.min(hu - 0.05, bu0 + 0.16);
    if (bu1 - bu0 > 0.08) {
      f.rbox(s, bu0, fv - 0.07, bu1, fv + 0.07, Y0, 0.09, wc(P.wood));
      pitchedRoof(f, bu0, fv - 0.07, bu1, fv + 0.07, Y0 + 0.09, 0.05, wc(P.terracottaDark), { kind: 'gable', ridgeU: true, overhang: 0.012, trim: timb, gableWall: wc(P.wood) });
    }
  } else {
    const brick = wc(tintCol(lot, pick(MILL_BRICK, r(963)), 964, 0.8));
    const eu0 = wu - 0.04, eu1 = Math.min(hu - 0.05, eu0 + 0.2);
    if (eu1 - eu0 > 0.1) {
      f.rbox(s, eu0, fv - 0.08, eu1, fv + 0.08, Y0, 0.15, brick);
      f.face(lit > 0 ? f.b.e : s, (eu0 + eu1) / 2, fv + 0.08, 0, 1, -0.02, 0.02, Y0 + 0.05, Y0 + 0.12, lit > 0 ? rgb('#ffd890') : P.winDay, lit > 0 ? 0.55 : 0, 0.003);
      pitchedRoof(f, eu0, fv - 0.08, eu1, fv + 0.08, Y0 + 0.15, 0.05, wc(P.slate), { kind: 'gable', ridgeU: false, overhang: 0.012, trim: stone, gableWall: brick });
      const ccu = Math.min(hu - 0.08, eu1 - 0.03), ccv = fv + 0.12;
      const ct = chimney(f, ccu, ccv, Y0, 0.4, 0.032, brick);
      if (!boarded) plume(f, ccu, ct, ccv, 0.026, 2, SMOKE);
    }
  }
  // slag tip at the front corner
  cone(f, hu - 0.12, hv - 0.1, Y0, 0.08, 0.05, wc(SLAG), 8);
}

/* ------------------------------------------------------------------------------------------ */
/* Steel works (forge, era 4–5)                                                                */
/* ------------------------------------------------------------------------------------------ */
const STEEL_CLAD: RGB[] = ['#7f95a6', '#a4aeb4', '#8b9aa0', '#b6b0a2'].map(rgb);
const CRANE_YELLOW = rgb('#d9a520');
const COIL = rgb('#8d949b');

/**
 * Modern forge / steel works: a big clad shed with a low roof and one or two louvred roof monitors, a big door
 * glowing with the furnace at night, a tall stack through the roof, an outdoor overhead crane gantry over steel
 * coils and a slab stack, and a floodlight.
 */
export function buildSteelWorks(lot: Lot): void {
  const { f, s, m, boarded, lit, wc } = ctx(lot, 103);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#666c74')), 0, Y0);
  yardPaint(f, -lot.hu + 0.08, lot.hv - 0.075, lot.hu - 0.08, lot.hv - 0.062, Y0, wc(rgb('#e8bf35')));
  const clad = wc(tintCol(lot, pick(STEEL_CLAD, r(971)), 972, 0.5));

  // the shed
  const L = Math.min(1.6, hu * 2 - 0.12);
  const u0 = -L / 2, u1 = L / 2, v0 = -hv + 0.06, v1 = v0 + Math.min(0.8, Math.max(0.3, hv - 0.14));
  const H = Math.min(0.3, 0.2 + 0.08 * (Math.min(hu, hv) - 0.5));
  f.rbox(s, u0, v0, u1, v1, Y0, H, clad);
  const ridge = pitchedRoof(f, u0, v0, u1, v1, Y0 + H, 0.04, wc(era >= 5 ? rgb('#5d6b74') : P.steel), { kind: 'gable', ridgeU: true, overhang: 0.01, trim: shade(clad, 0.8), gableWall: clad });
  const vm = (v0 + v1) / 2;
  const nMon = hu >= 1 ? 2 : 1;
  const mGap = 0.06, mL = (L - 0.2 - mGap * (nMon - 1)) / nMon;
  for (let i = 0; i < nMon; i++) {
    const a = u0 + 0.1 + i * (mL + mGap), b = a + mL;
    f.rbox(s, a, vm - 0.035, b, vm + 0.035, ridge - 0.02, 0.04, shade(clad, 0.92), { top: wc(P.steelDark) });
    for (const k of [-1, 1]) f.face(s, (a + b) / 2, vm + k * 0.035, 0, k, -mL / 2 + 0.01, mL / 2 - 0.01, ridge - 0.005, ridge + 0.014, wc(rgb('#2e343a')), 0, 0.002);
  }
  // big door on the yard side with the furnace glow, a personnel door beside it
  const du = u1 - Math.min(0.2, L * 0.25);
  f.face(s, du, v1, 0, 1, -0.07, 0.07, Y0, Y0 + 0.15, wc(rgb('#3a3f45')), 0, 0.003);
  if (lit > 0) f.face(f.b.e, du, v1, 0, 1, -0.055, 0.055, Y0, Y0 + 0.11, EMBER, 1, 0.006);
  f.face(s, u0 + 0.1, v1, 0, 1, -0.015, 0.015, Y0, Y0 + 0.06, wc(rgb('#2f5f7a')), 0, 0.003);
  detail(f, () => {
    const n = Math.max(4, Math.min(12, Math.round(L / 0.08)));
    for (let i = 1; i < n; i++) {
      const cu = u0 + (i * L) / n;
      if (Math.abs(cu - du) < 0.08) continue;
      f.face(s, cu, v1, 0, 1, -0.0025, 0.0025, Y0, Y0 + H - 0.01, shade(clad, 0.85), 0, 0.004);
    }
    f.box(s, u0 + 0.2, ridge - 0.03, vm + 0.08, 0.06, 0.025, 0.05, P.hvac);
  });

  // stack through the roof at the back
  const su = u0 + 0.1, sv = v0 + 0.07;
  const sh = era >= 5 ? 0.5 : 0.6;
  f.cyl(s, su, Y0, sv, 0.036, sh, wc(era >= 5 ? P.modern[2] : P.concrete[1]), 8, 0.03);
  f.cyl(m, su, Y0 + sh * 0.8, sv, 0.034, 0.016, wc(P.red), 8);
  f.cyl(m, su, Y0 + sh, sv, 0.032, 0.014, P.steelDark, 8);
  if (!boarded) plume(f, su, Y0 + sh + 0.014, sv, 0.032, 3, STEAM);

  // overhead crane gantry in the yard
  const gv0 = v1 + 0.06, gv1 = hv - 0.06;
  if (gv1 - gv0 > 0.16) {
    const gu = Math.min(hu - 0.07, 0.7);
    const gy = Y0 + 0.2;
    const yel = wc(CRANE_YELLOW);
    for (const cu of [-gu, gu]) for (const cv of [gv0, gv1]) f.box(m, cu, Y0, cv, 0.018, 0.2, 0.018, yel);
    for (const cv of [gv0, gv1]) f.rbox(m, -gu - 0.012, cv - 0.012, gu + 0.012, cv + 0.012, gy, 0.016, yel);
    const bu = gu * (r(973) - 0.5);
    f.rbox(m, bu - 0.014, gv0 - 0.016, bu + 0.014, gv1 + 0.016, gy + 0.016, 0.02, wc(shade(CRANE_YELLOW, 0.9)));
    const hv0 = (gv0 + gv1) / 2;
    f.box(m, bu, gy + 0.036, hv0, 0.04, 0.02, 0.045, P.steelDark);
    lamp(f, bu, hv0, gy - 0.004, lit);
    detail(f, () => {
      strut(f, m, [bu, gy + 0.016, hv0], [bu, gy - 0.09, hv0], 0.002, P.steelDark);
      f.box(m, bu, gy - 0.1, hv0, 0.014, 0.012, 0.014, P.yellow);
    });
    // coils and a slab stack under the crane
    const coil = wc(COIL);
    for (let i = 0; i < 3; i++) {
      const cu = -gu * 0.7 + i * 0.075;
      f.hcylV(s, gv0 + 0.04, gv0 + 0.08, cu, Y0 + 0.026, 0.026, coil, 8, true);
    }
    f.rbox(s, gu * 0.25, gv1 - 0.1, gu * 0.25 + 0.16, gv1 - 0.04, Y0, 0.03, wc(rgb('#6e5a4c')), { top: wc(rgb('#7d6758')) });
    f.rbox(s, gu * 0.25 + 0.01, gv1 - 0.095, gu * 0.25 + 0.15, gv1 - 0.045, Y0 + 0.03, 0.022, wc(rgb('#665446')));
  } else {
    lamp(f, du, v1 + 0.01, Y0 + 0.17, lit);
  }
}
