/**
 * AD5 round 3 (docs/features/building-variety.md): alternative designs for civic buildings and landmarks
 * that the AD6 civic pass (civic.ts / civicKit.ts) does not vary. Lives in its own file so civic.ts and
 * landmarks.ts stay untouched; registry.ts picks a design per lot with a stable hash.
 *
 *  stadium        → football ground: four separate stands with cantilever roofs + corner floodlight pylons
 *  opera_house    → Beaux-Arts opera palace: arcaded loggia, copper dome, fly tower, gilded statues
 *  botanical_dome → geodesic biome domes + green-roofed visitor centre
 *  mayors_manor   → Tudor-revival manor: brick, cross gables with half-timbering, tall stacks, topiary
 *  metro_station  → modern glass entrance pavilion + lit "M" totem
 *  transit_depot  → sawtooth bus garage with parked buses and a fuel canopy
 *  amphitheater   → open-air bandshell over terraced lawns
 *
 * Merged vertex-coloured geometry only; fine props go through detail(); nothing is emissive when lot.lit is 0;
 * lights that must stay on (floodlights, totems, stage) use e >= 0.9.
 */
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  bayStack,
  bench,
  chimneyStack,
  detail,
  domeOnDrum,
  hash01,
  lampPost,
  lawn,
  mix,
  pad,
  pick,
  pitchedRoof,
  rgb,
  roofGarden,
  shade,
  tintCol,
  weatherCol,
  windowRows,
  windowedBlock,
  windowsAround,
  arcadeFront,
} from './kit.ts';
import { archFace } from './heroKit.ts';
import { emitElevatedSkybridgeStubs } from './industrial.ts';

type W = (c: RGB) => RGB;
const ctx = (lot: Lot): { boarded: boolean; lit: number; wc: W } => {
  const boarded = lot.abandoned || lot.damaged;
  return { boarded, lit: boarded ? 0 : lot.lit, wc: (c: RGB) => weatherCol(lot, c) };
};

const FLOOD_HEAD = rgb('#fff6dc');

/** Floodlight pylon: lattice-look mast (near-only braces) with a lamp panel lit at night (e = 1). */
function floodPylon(f: Frame, u: number, v: number, h: number, lit: boolean): void {
  f.cyl(f.b.m, u, 0.008, v, 0.012, h, P.steel, 6, 0.008);
  detail(f, () => {
    for (let y = 0.08; y < h - 0.04; y += 0.09) f.box(f.b.m, u, y, v, 0.03, 0.004, 0.03, P.steelDark);
  });
  f.box(f.b.m, u, 0.008 + h, v, 0.07, 0.008, 0.02, P.steelDark);
  if (lit) f.box(f.b.e, u, 0.016 + h, v, 0.07, 0.04, 0.012, FLOOD_HEAD, { e: 1 });
  else f.box(f.b.s, u, 0.016 + h, v, 0.07, 0.04, 0.012, rgb('#9aa1a8'));
}

/* ------------------------------------------------------------------------------------------ */
/* stadium → football ground                                                                   */
/* ------------------------------------------------------------------------------------------ */
/**
 * Rectangular football ground: striped pitch with markings, four separate raked stands in the realm colour
 * (the long stands taller and roofed with white cantilever roofs), a brick outer facade with arched
 * entrances on the main stand, a scoreboard and four corner floodlight pylons.
 */
export function buildFootballGround(lot: Lot): void {
  const { f, hu, hv, r } = lot;
  const s = f.b.s;
  const { boarded, lit, wc } = ctx(lot);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const pu = hu * 0.5, pv = hv * 0.36;
  // pitch with mown stripes
  const turf = wc(rgb('#4f8f3a')), turf2 = wc(rgb('#5c9c44'));
  f.rbox(s, -pu - 0.04, -pv - 0.04, pu + 0.04, pv + 0.04, 0.008, 0.006, shade(turf, 0.85), { top: turf });
  const n = 10;
  for (let i = 0; i < n; i += 2) {
    const a = -pu + (i / n) * 2 * pu;
    f.flat(s, a, -pv, a + (2 * pu) / n, pv, 0.016, turf2);
  }
  const chalk = rgb('#eef0ea');
  detail(f, () => {
    const L = (u0: number, v0: number, u1: number, v1: number): void => f.flat(s, u0, v0, u1, v1, 0.018, chalk);
    const t = 0.004;
    L(-pu, pv - t, pu, pv); L(-pu, -pv, pu, -pv + t); L(-pu, -pv, -pu + t, pv); L(pu - t, -pv, pu, pv); L(-t / 2, -pv, t / 2, pv);
    for (const sg of [-1, 1]) {
      const bx = sg * (pu - 0.12);
      L(Math.min(bx, sg * pu), -0.16, Math.max(bx, sg * pu), -0.16 + t);
      L(Math.min(bx, sg * pu), 0.16 - t, Math.max(bx, sg * pu), 0.16);
      L(bx - t / 2, -0.16, bx + t / 2, 0.16);
      f.box(f.b.m, sg * (pu + 0.01), 0.014, 0, 0.012, 0.03, 0.08, chalk);
    }
  });
  // four stands, built in quarter-turned frames so each is authored as a "front" stand
  const team = wc(tintCol(lot, lot.civCol, 1701, 0.8));
  const seatA = mix(team, rgb('#ffffff'), 0.08), seatB = shade(team, 0.82);
  const brick = wc(pick(P.bricks, r(1702)));
  const roofCol = wc(rgb('#e9ecef'));
  const outer = hv - 0.1;
  for (let k = 0; k < 4; k++) {
    const F = new Frame(f.b, f.cx, f.cz, f.y0, (f.rot + k) % 4);
    const main = k % 2 === 0;
    const along = (main ? pu : pv) + (main ? 0.02 : 0);
    const inner = (main ? pv : pu) + 0.05;
    const H = main ? 0.3 : 0.2;
    const yLow = 0.04;
    const v0s = inner, v1s = outer;
    // raked seating in alternating rows
    const rows = 6;
    for (let i = 0; i < rows; i++) {
      const ta = i / rows, tb = (i + 1) / rows;
      const va = v0s + (v1s - v0s) * ta, vb = v0s + (v1s - v0s) * tb;
      const ya = yLow + (H - yLow) * ta, yb = yLow + (H - yLow) * tb;
      F.quad(F.b.s, [-along, yb, vb], [along, yb, vb], [along, ya, va], [-along, ya, va], i % 2 === 0 ? seatA : seatB);
    }
    // pitch-side wall, end walls (trapezoids) and outer facade
    F.face(F.b.s, 0, v0s, 0, -1, -along, along, 0.008, yLow, shade(brick, 0.9));
    F.quad(F.b.s, [along, 0.008, v1s], [along, 0.008, v0s], [along, yLow, v0s], [along, H, v1s], shade(brick, 0.95));
    F.quad(F.b.s, [-along, 0.008, v0s], [-along, 0.008, v1s], [-along, H, v1s], [-along, yLow, v0s], shade(brick, 0.88));
    F.rbox(F.b.s, -along, v1s, along, v1s + 0.03, 0.008, H + 0.012, brick, { top: shade(brick, 1.08) });
    if (main) {
      // arched turnstile entrances + concourse windows on the outer facade
      const nA = Math.max(3, Math.round(along / 0.12));
      for (let i = 0; i < nA; i++) {
        const tc = -along + ((i + 0.5) / nA) * 2 * along;
        archFace(F, F.b.s, 0, v1s + 0.03, 0, 1, tc, 0.028, 0.008, 0.09, wc(shade(P.door, 1.2)), 0, 0.003, 6);
      }
      windowRows(F, -along, v1s, along, v1s + 0.03, 0, [0.15], lot.tx * 7 + k, { bays: nA * 2, wFrac: 0.6, winH: 0.05, lit, office: true });
      // white cantilever roof over the upper rows, team-colour fascia, back columns (near-only)
      const rv0 = v0s + (v1s - v0s) * 0.3;
      F.rbox(F.b.s, -along - 0.01, rv0, along + 0.01, v1s + 0.03, H + 0.07, 0.012, shade(roofCol, 0.9), { top: roofCol });
      F.face(F.b.s, 0, rv0, 0, -1, -along - 0.01, along + 0.01, H + 0.07, H + 0.082, team, 0, 0.002);
      detail(F, () => {
        for (let i = 0; i <= 4; i++) F.box(F.b.m, -along + (i / 4) * 2 * along, H + 0.012, v1s + 0.015, 0.01, 0.058, 0.01, P.steel);
      });
    } else if (k === 1 && !boarded) {
      // scoreboard on the end stand
      F.rbox(F.b.s, -0.16, v1s - 0.01, 0.16, v1s + 0.02, H + 0.012, 0.09, rgb('#2a2d31'));
      F.face(lit > 0 ? F.b.e : F.b.s, 0, v1s - 0.01, 0, -1, -0.14, 0.14, H + 0.022, H + 0.092, lit > 0 ? rgb('#ffcf7a') : rgb('#3a3f45'), lit > 0 ? 0.95 : 0, 0.002);
    }
  }
  // corner floodlight pylons
  for (const [cu, cv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) floodPylon(f, cu * (hu - 0.16), cv * (hv - 0.2), 0.62, lit > 0);
  if (!boarded) {
    lampPost(f, -0.3, hv - 0.04, 0.008, 0.085, lit > 0);
    lampPost(f, 0.3, hv - 0.04, 0.008, 0.085, lit > 0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* opera_house → Beaux-Arts opera palace                                                       */
/* ------------------------------------------------------------------------------------------ */
/**
 * Palais-style opera: limestone block with piers and a deep cornice, an arcaded loggia over a flight of
 * steps, an attic with a gilded statue group, a green copper dome over the auditorium, a fly tower with a
 * copper gable behind and gilded corner statues. Plaza with lamps and clipped trees.
 */
export function buildBeauxArtsOpera(lot: Lot): void {
  const { f, hu, hv, r } = lot;
  const s = f.b.s;
  const { boarded, lit, wc } = ctx(lot);
  const stone = wc(tintCol(lot, pick([P.limestone[2], P.limestone[0], P.marble[1]], r(1711)), 1712, 0.5));
  const trim = wc(shade(stone, 1.05));
  const copper = wc(P.copper);
  const gold = wc(P.gold);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[1]));
  const u0 = -hu * 0.72, u1 = hu * 0.72, v0 = -hv * 0.74, v1 = hv * 0.42;
  const seed = lot.tx * 157 + lot.ty;
  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 3, {
    wall: stone, trim, roof: wc(P.flatRoof[1]), bayW: 0.13, wFrac: 0.5, winH: FLOOR_H * 0.7, lit, boarded,
    piers: true, cornice: true, parapet: true, clutter: false, entrance: false, office: true,
  }, seed);
  // loggia + steps
  const aTop = arcadeFront(f, u0 + 0.08, u1 - 0.08, v1, 0.008, FLOOR_H * 1.7, 0.12, 7, trim, wc(P.limestone[1]));
  void aTop;
  // three separate descending step bands (no nested boxes sharing side planes)
  for (let i = 0; i < 3; i++) {
    const sv0 = v1 + 0.12 + i * 0.05;
    const sv1 = i === 2 ? hv - 0.1 : sv0 + 0.05;
    f.rbox(s, u0 + 0.1, sv0, u1 - 0.1, sv1, 0.008, 0.024 - i * 0.007, shade(P.limestone[1], 0.96 - i * 0.03));
  }
  // attic over the centre bay with a gilded statue group (recessed behind the parapet)
  const aw = (u1 - u0) * 0.24;
  f.rbox(s, -aw, v1 - 0.2, aw, v1 - 0.03, topY, 0.09, trim, { top: shade(trim, 0.95) });
  f.box(f.b.m, 0, topY + 0.09, v1 - 0.1, 0.1, 0.05, 0.04, gold);
  f.box(f.b.m, 0, topY + 0.14, v1 - 0.1, 0.04, 0.05, 0.03, gold);
  for (const cu of [u0 + 0.06, u1 - 0.06]) f.box(f.b.m, cu, topY, v1 - 0.05, 0.035, 0.086, 0.035, gold); // stands on the roof behind the parapet
  // auditorium dome + fly tower with a copper gable
  const domeTop = domeOnDrum(f, 0, (v0 + v1) / 2 - 0.08, topY, Math.min(0.3, (u1 - u0) * 0.22), 0.07, stone, copper, false, lit);
  void domeTop;
  const fu = (u1 - u0) * 0.3, fv0 = v0 + 0.04, fv1 = v0 + (v1 - v0) * 0.28;
  f.rbox(s, -fu, fv0, fu, fv1, topY, 0.2, stone);
  windowsAround(f, -fu, fv0, fu, fv1, [topY + 0.12], seed + 9, { bays: 3, wFrac: 0.4, winH: 0.04, lit, noFloors: true }, [1, 2, 3]);
  pitchedRoof(f, -fu, fv0, fu, fv1, topY + 0.2, 0.09, copper, { kind: 'gable', ridgeU: true, overhang: 0.016, gableWall: stone, trim });
  if (!boarded) {
    for (const cu of [-hu + 0.12, hu - 0.12]) {
      lampPost(f, cu, hv - 0.06, 0.008, 0.1, lit > 0);
      f.tree(cu, v1 + 0.1, 0.42, r(1713), true);
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* botanical_dome → geodesic biomes                                                            */
/* ------------------------------------------------------------------------------------------ */
// pale ETFE cushions: solid (not the reflective glass material, which renders these domes dark navy)
const BIOME_PANEL = rgb('#e2eeec');
const BIOME_RIB = rgb('#a9b5ba');

/** Faceted (geodesic-look) dome with grey meridian ribs (near-only) on a concrete ring wall. */
function biome(f: Frame, u: number, v: number, R: number, boarded: boolean): void {
  f.cyl(f.b.s, u, 0.008, v, R * 1.01, 0.03, P.concrete[2], 10, R * 1.01, P.concrete[1]);
  const y0 = 0.038, hS = 0.85;
  f.dome(f.b.s, u, y0, v, R, boarded ? rgb('#5a6066') : BIOME_PANEL, 10, 4, hS);
  detail(f, () => {
    const rings = 4;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      for (let j = 0; j < rings; j++) {
        const p0 = (j / rings) * Math.PI * 0.5, p1 = ((j + 1) / rings) * Math.PI * 0.5;
        const P0: [number, number, number] = [u + Math.cos(a) * Math.cos(p0) * (R + 0.004), y0 + Math.sin(p0) * (R + 0.004) * hS, v + Math.sin(a) * Math.cos(p0) * (R + 0.004)];
        const P1: [number, number, number] = [u + Math.cos(a) * Math.cos(p1) * (R + 0.004), y0 + Math.sin(p1) * (R + 0.004) * hS, v + Math.sin(a) * Math.cos(p1) * (R + 0.004)];
        if (j === rings - 1) break; // ribs stop short of the crown (no degenerate apex slivers)
        const tu = -Math.sin(a) * 0.003, tv = Math.cos(a) * 0.003;
        f.quad(f.b.m, [P0[0] - tu, P0[1], P0[2] - tv], [P0[0] + tu, P0[1], P0[2] + tv], [P1[0] + tu, P1[1], P1[2] + tv], [P1[0] - tu, P1[1], P1[2] - tv], BIOME_RIB);
      }
    }
  });
}

/**
 * Eden-style biomes: three overlapping faceted glass domes of different sizes on ring walls, a long
 * green-roofed timber visitor centre in front, a pond and planting.
 */
export function buildBiomeDomes(lot: Lot): void {
  const { f, hu, hv, r } = lot;
  const s = f.b.s;
  const { boarded, lit, wc } = ctx(lot);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  // gravel paths
  f.flat(s, -0.03, 0.2, 0.03, hv - 0.04, 0.0095, wc(P.gravel));
  f.flat(s, -hu + 0.1, 0.36, hu - 0.1, 0.42, 0.0095, wc(P.gravel));
  biome(f, -hu * 0.28, -hv * 0.2, hu * 0.42, boarded);
  biome(f, hu * 0.38, -hv * 0.1, hu * 0.3, boarded);
  biome(f, hu * 0.06, -hv * 0.58, hu * 0.22, boarded);
  // visitor centre with a sedum roof
  const vu0 = -hu * 0.55, vu1 = hu * 0.55, vv0 = hv * 0.5, vv1 = hv * 0.78;
  const top = windowedBlock(f, vu0, vv0, vu1, vv1, 0.008, 1, {
    wall: wc(rgb('#9a7650')), trim: wc(P.woodLight), roof: wc(P.greenRoof[0]), bayW: 0.1, wFrac: 0.8, lit, boarded,
    cornice: false, parapet: true, clutter: false, entrance: false,
  }, lot.tx * 163 + lot.ty);
  if (!boarded) roofGarden(f, vu0 + 0.03, vv0 + 0.03, vu1 - 0.03, vv1 - 0.03, top, lot.tx + 3);
  // pond + trees + lamps
  f.rbox(f.b.g, hu * 0.45, hv * 0.28, hu * 0.78, hv * 0.44, 0.009, 0.004, P.water);
  if (!boarded) {
    f.tree(-hu + 0.12, hv - 0.12, 0.48, r(1721));
    f.tree(hu - 0.12, hv - 0.12, 0.5, r(1722));
    f.tree(-hu + 0.12, -hv + 0.14, 0.52, r(1723), true);
    lampPost(f, 0.08, hv - 0.06, 0.008, 0.085, lit > 0);
    lampPost(f, -0.08, hv - 0.06, 0.008, 0.085, lit > 0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* mayors_manor → Tudor-revival manor                                                          */
/* ------------------------------------------------------------------------------------------ */
/**
 * Tudor-revival manor: brick main range with a steep tiled roof, two projecting cross-gabled wings with
 * half-timbered gables, a gabled entrance porch, a bay window, tall chimney stacks, a gravel forecourt and
 * clipped topiary cones.
 */
export function buildTudorManor(lot: Lot): void {
  const { f, hu, hv, r } = lot;
  const s = f.b.s;
  const { boarded, lit, wc } = ctx(lot);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  const brick = wc(pick([P.bricks[0], P.bricks[2], P.bricks[5], P.bricks[6]], r(1731)));
  const plaster = wc(rgb('#efe6d2'));
  const timber = wc(P.timber);
  const roof = wc(pick([P.slate, rgb('#8a4a36'), rgb('#6e5a4a')], r(1732)));
  const trim = wc(P.limestone[2]);
  const seed = lot.tx * 167 + lot.ty;
  const u0 = -hu + 0.1, u1 = hu - 0.1, v0 = -hv + 0.1, vm = -hv * 0.1, v1 = hv * 0.32;
  const top = windowedBlock(f, u0, v0, u1, vm, 0.008, 2, { wall: brick, trim, roof, bayW: 0.12, wFrac: 0.5, lit, boarded, cornice: false, parapet: false, entrance: false, clutter: false }, seed);
  pitchedRoof(f, u0, v0, u1, vm, top, 0.15, roof, { kind: 'gable', ridgeU: true, overhang: 0.02, gableWall: brick, trim: timber, dormers: 0, lit, seed });
  const ww = (u1 - u0) * 0.26;
  for (const [a, b, blind, sd] of [[u0 + 0.003, u0 + ww, [2], 1], [u1 - ww, u1 - 0.003, [2], 2]] as [number, number, number[], number][]) {
    const wt = windowedBlock(f, a, vm + 0.002, b, v1, 0.008, 2, { wall: brick, trim, roof, bayW: 0.11, wFrac: 0.5, lit, boarded, blind, cornice: false, parapet: false, entrance: false, clutter: false }, seed + sd * 5);
    pitchedRoof(f, a, vm + 0.002, b, v1, wt, 0.15, roof, { kind: 'gable', ridgeU: false, overhang: 0.016, gableWall: plaster, trim: timber });
    // half-timbering on the plastered street gable (near-only)
    detail(f, () => {
      const cu = (a + b) / 2, w2 = (b - a) / 2;
      for (const t of [-0.6, -0.2, 0.2, 0.6]) {
        const yT = wt + 0.15 * (1 - Math.abs(t)) - 0.01;
        if (yT > wt + 0.01) f.face(s, cu, v1, 0, 1, t * w2 - 0.004, t * w2 + 0.004, wt + 0.004, yT, timber, 0, 0.002);
      }
      f.face(s, cu, v1, 0, 1, -w2 * 0.9, w2 * 0.9, wt + 0.03, wt + 0.038, timber, 0, 0.0022);
    });
  }
  // gabled entrance porch at the centre of the main range
  const pw = 0.07;
  f.rbox(s, -pw, vm, pw, vm + 0.09, 0.008, FLOOR_H * 1.0, brick);
  archFace(f, s, 0, vm + 0.09, 0, 1, 0, 0.03, 0.012, 0.008 + FLOOR_H * 0.85, wc(P.door), 0, 0.003, 6);
  pitchedRoof(f, -pw, vm, pw, vm + 0.09, 0.008 + FLOOR_H, 0.07, roof, { kind: 'gable', ridgeU: false, overhang: 0.01, gableWall: plaster, trim: timber });
  // porch lanterns either side of the door: stay lit all night (e = 1)
  for (const lu of [-0.05, 0.05]) {
    if (lit > 0) f.box(f.b.e, lu, 0.062, vm + 0.096, 0.012, 0.018, 0.012, rgb('#ffd890'), { e: 1 });
    else f.box(f.b.m, lu, 0.062, vm + 0.096, 0.012, 0.018, 0.012, P.steelDark);
  }
  if (!boarded) bayStack(f, u0 + ww + 0.06, vm, 0.036, 1, FLOOR_H * 0.9, 0.1, 0.026, shade(brick, 0.97), trim, roof, lit, seed); // between wing and porch
  // tall clustered chimney stacks (near-only via chimneyStack)
  for (const cu of [u0 + 0.05, -0.02, u1 - 0.05]) chimneyStack(f, cu, (v0 + vm) / 2, top + 0.06, 0.16, brick, 0.04);
  // forecourt, gate piers and topiary
  pad(f, -0.12, v1 + 0.02, 0.12, hv - 0.03, wc(P.gravel), 0.008, 0.004);
  if (!boarded) {
    detail(f, () => {
      for (const cu of [-0.2, 0.2, -0.32, 0.32]) f.cyl(s, cu, 0.008, v1 + 0.08, 0.025, 0.08, P.hedge, 6, 0.002);
    });
    for (const gu of [-0.14, 0.14]) f.box(s, gu, 0.008, hv - 0.03, 0.03, 0.06, 0.03, trim);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* metro_station → modern glass entrance pavilion                                              */
/* ------------------------------------------------------------------------------------------ */
/**
 * Modern metro entrance: granite plaza, a frameless glass pavilion with a thin cantilevered white roof over
 * the escalators, a lit "M" totem (e = 0.95, stays on all night), bike racks, benches and trees.
 */
export function buildMetroPavilion(lot: Lot): void {
  const { f, hu, hv, r } = lot;
  const s = f.b.s;
  const { boarded, lit, wc } = ctx(lot);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b5b0a6')));
  const pavScale = hu >= 0.9 ? Math.min(1.65, 0.78 + hu * 0.34) : 1;
  const u0 = -0.2 * pavScale, u1 = 0.2 * pavScale, v0 = -0.14 * pavScale, v1 = 0.16 * pavScale;
  const h = FLOOR_H * (hu >= 0.9 ? 1.25 : 1.1);
  f.rbox(s, u0, v0, u1, v1, 0.008, h, wc(P.steelDark), { top: P.flatRoof[1] });
  windowsAround(f, u0, v0, u1, v1, [0.012], lot.tx * 173 + lot.ty, { bays: hu >= 0.9 ? 6 : 4, wFrac: 0.92, winH: h - 0.012, lit, glass: true, warm: true, noFloors: true });
  // cantilevered roof slab
  f.rbox(s, u0 - 0.1, v0 - 0.06, u1 + 0.1, v1 + 0.12, 0.008 + h, 0.014, wc(rgb('#d9dcdf')), { top: wc(rgb('#eef0f2')) });
  // totem: dark pylon with a red panel and a white "M" plate
  const tu = hu - 0.12, tv = hv - 0.12;
  f.rbox(s, tu - 0.025, tv - 0.012, tu + 0.025, tv + 0.012, 0.008, 0.17, rgb('#2a2d31'));
  const on = lit > 0;
  f.face(on ? f.b.e : s, tu, tv + 0.012, 0, 1, -0.02, 0.02, 0.12, 0.17, on ? rgb('#e0443a') : rgb('#b8382f'), on ? 0.95 : 0, 0.002);
  f.face(on ? f.b.e : s, tu, tv + 0.012, 0, 1, -0.012, 0.012, 0.13, 0.16, on ? rgb('#fff4e0') : P.white, on ? 0.95 : 0, 0.0035);
  const hasBridge = emitElevatedSkybridgeStubs(lot, { includeElRail: true, baseY: 0.008, towerAlign: 'neg' });
  if (!boarded) {
    if (!hasBridge) {
      detail(f, () => {
        for (let i = 0; i < 5; i++) f.box(f.b.m, -hu + 0.1 + i * 0.04, 0.008, hv - 0.1, 0.004, 0.03, 0.04, P.steel);
      });
      f.tree(-hu + 0.12, -hv + 0.12, 0.46, r(1741));
    }
    bench(f, 0, hv - 0.06, true, 0.008);
    f.tree(hu - 0.12, -hv + 0.12, 0.46, r(1742));
    lampPost(f, -hu + 0.1, 0.1, 0.008, 0.085, on);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* transit_depot → bus garage                                                                  */
/* ------------------------------------------------------------------------------------------ */
/**
 * Bus garage: brick shed with a sawtooth north-light roof and three roller-door bays, buses parked on the
 * apron in the realm colour, and a fuel canopy whose fascia strip stays lit at night (e = 0.95).
 */
export function buildBusGarage(lot: Lot): void {
  const { f, hu, hv, r } = lot;
  const s = f.b.s;
  const { boarded, lit, wc } = ctx(lot);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const brick = wc(pick(P.bricks, r(1751)));
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06, v1 = hv * 0.08;
  const H = FLOOR_H * 1.6;
  const y0 = 0.008;
  f.rbox(s, u0, v0, u1, v1, y0, H, brick, { top: shade(brick, 0.7) });
  // roller doors on the apron face + clerestory windows
  const doors = 3;
  for (let i = 0; i < doors; i++) {
    const cu = u0 + ((i + 0.5) / doors) * (u1 - u0);
    f.face(s, cu, v1, 0, 1, -0.09, 0.09, y0, y0 + H * 0.68, wc(shade(P.steel, 1.15)), 0, 0.004);
    detail(f, () => {
      for (let k = 1; k < 5; k++) f.face(s, cu, v1, 0, 1, -0.09, 0.09, y0 + k * H * 0.136, y0 + k * H * 0.136 + 0.003, shade(P.steel, 0.9), 0, 0.0055);
    });
  }
  windowsAround(f, u0, v0, u1, v1, [y0 + H * 0.76], lot.tx * 179 + lot.ty, { bays: 6, wFrac: 0.7, winH: H * 0.16, lit, noFloors: true }, [1, 2, 3]);
  // sawtooth roof (teeth along v, glazing facing -v)
  const ry = y0 + H;
  const teeth = 4;
  const tw = (v1 - v0) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = v0 + i * tw, b = a + tw;
    f.quad(s, [u0, ry, b - 0.002], [u1, ry, b - 0.002], [u1, ry + 0.06, a], [u0, ry + 0.06, a], wc(rgb('#5b5f63')));
    f.quad(f.b.g, [u1, ry, a], [u0, ry, a], [u0, ry + 0.06, a], [u1, ry + 0.06, a], boarded ? rgb('#3a4048') : rgb('#9fbccb'));
    f.tri(s, [u1, ry, b - 0.002], [u1, ry, a], [u1, ry + 0.06, a], shade(brick, 0.9));
    f.tri(s, [u0, ry, a], [u0, ry, b - 0.002], [u0, ry + 0.06, a], shade(brick, 0.9));
  }
  if (boarded) {
    emitElevatedSkybridgeStubs(lot, { includeElRail: true, baseY: y0, towerAlign: 'neg' });
    return;
  }
  // buses on the apron
  const busCol = wc(tintCol(lot, lot.civCol, 1752, 0.9));
  const nb = 2 + Math.floor(r(1753) * 2);
  for (let i = 0; i < nb; i++) {
    const bu = u0 + 0.1 + i * 0.15;
    if (bu > u1 - 0.3) break;
    const bv = (v1 + hv) / 2 - 0.02;
    f.box(f.b.m, bu, y0 + 0.006, bv, 0.07, 0.06, 0.26, busCol, { top: P.white });
    f.box(f.b.g, bu, y0 + 0.036, bv, 0.074, 0.018, 0.24, P.winDay); // 2 mm proud of the body
  }
  // fuel canopy with a lit fascia
  const cu0 = u1 - 0.22, cu1 = u1 - 0.02, cv0 = v1 + 0.12, cv1 = hv - 0.04;
  f.rbox(s, cu0, cv0, cu1, cv1, y0 + 0.1, 0.018, wc(rgb('#e8e8e4')));
  for (const pu of [cu0 + 0.04, cu1 - 0.04]) f.box(f.b.m, pu, y0, (cv0 + cv1) / 2, 0.014, 0.1, 0.014, P.steel);
  if (lit > 0) f.face(f.b.e, (cu0 + cu1) / 2, cv1, 0, 1, -(cu1 - cu0) / 2 + 0.004, (cu1 - cu0) / 2 - 0.004, y0 + 0.104, y0 + 0.114, busCol, 0.95, 0.002);
  else f.face(s, (cu0 + cu1) / 2, cv1, 0, 1, -(cu1 - cu0) / 2 + 0.004, (cu1 - cu0) / 2 - 0.004, y0 + 0.104, y0 + 0.114, busCol, 0, 0.002);
  emitElevatedSkybridgeStubs(lot, { includeElRail: true, baseY: y0, towerAlign: 'neg' });
}

/* ------------------------------------------------------------------------------------------ */
/* amphitheater → bandshell over terraced lawns                                                */
/* ------------------------------------------------------------------------------------------ */
/**
 * Open-air bandshell: a quarter-sphere white shell (double-sided, warm-lit inside at night, e = 0.9) over a
 * timber stage, semicircular grass terraces with stone risers facing it, light masts and trees.
 */
export function buildBandshell(lot: Lot): void {
  const { f, hu, hv, r } = lot;
  const s = f.b.s;
  const { boarded, lit, wc } = ctx(lot);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  const uc = 0, vc = -hv * 0.18;
  // terraces: annular half rings on the +v side, stepping up away from the stage
  const tiers = 4;
  const rIn = 0.24, rOut = Math.min(hu, hv) - 0.06 - Math.max(0, vc) - 0.02;
  const seg = 12;
  const grassA = wc(rgb('#6a9c48')), grassB = wc(rgb('#5f9040')), riser = wc(P.limestone[1]);
  for (let t = 0; t < tiers; t++) {
    const ra = rIn + ((rOut - rIn) * t) / tiers, rb = rIn + ((rOut - rIn) * (t + 1)) / tiers;
    const y = 0.016 + t * 0.016, yPrev = t === 0 ? 0.008 : 0.016 + (t - 1) * 0.016;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI, a1 = ((i + 1) / seg) * Math.PI;
      const P = (rr: number, a: number, yy: number): [number, number, number] => [uc + Math.cos(a) * rr, yy, vc + Math.sin(a) * rr];
      f.quad(s, P(ra, a0, y), P(ra, a1, y), P(rb, a1, y), P(rb, a0, y), t % 2 === 0 ? grassA : grassB);
      f.quad(s, P(ra, a0, yPrev), P(ra, a1, yPrev), P(ra, a1, y), P(ra, a0, y), riser);
      if (t === tiers - 1) f.quad(s, P(rb, a1, 0.008), P(rb, a0, 0.008), P(rb, a0, y), P(rb, a1, y), riser);
    }
    // straight ends of the half ring (on the stage-side diameter line)
    f.quad(s, [uc + rb, 0.008, vc], [uc + ra, 0.008, vc], [uc + ra, y, vc], [uc + rb, y, vc], riser);
    f.quad(s, [uc - ra, 0.008, vc], [uc - rb, 0.008, vc], [uc - rb, y, vc], [uc - ra, y, vc], riser);
  }
  // stage
  // stage deck covers the whole shell footprint so the shell rim sits on it
  f.rbox(s, -0.22, vc - 0.24, 0.22, vc + 0.04, 0.008, 0.024, wc(P.woodLight), { top: wc(P.wood) });
  // quarter-sphere shell behind the stage (azimuth pi..2pi = the -v half), outer white, inner warm
  const R = 0.2, y0 = 0.032;
  const scv = vc - 0.02;
  const outerCol = wc(rgb('#f2f1ec'));
  const on = lit > 0;
  const innerCol = on ? rgb('#ffe2b0') : wc(rgb('#e6dccb'));
  const rings = 4, az = 10;
  const SP = (rr: number, a: number, p: number): [number, number, number] => [uc + Math.cos(a) * Math.cos(p) * rr, y0 + Math.sin(p) * rr, scv + Math.sin(a) * Math.cos(p) * rr];
  for (let j = 0; j < rings; j++) {
    const p0 = (j / rings) * Math.PI * 0.5, p1 = ((j + 1) / rings) * Math.PI * 0.5;
    for (let i = 0; i < az; i++) {
      const a0 = Math.PI + (i / az) * Math.PI, a1 = Math.PI + ((i + 1) / az) * Math.PI;
      const Ri = R - 0.004;
      if (j === rings - 1) {
        f.tri(s, SP(R, a0, p0), SP(R, a0, p1), SP(R, a1, p0), outerCol);
        f.tri(on ? f.b.e : s, SP(Ri, a1, p0), SP(Ri, a0, p1), SP(Ri, a0, p0), innerCol, on ? 0.9 : 0);
      } else {
        f.quad(s, SP(R, a0, p0), SP(R, a0, p1), SP(R, a1, p1), SP(R, a1, p0), outerCol);
        f.quad(on ? f.b.e : s, SP(Ri, a1, p0), SP(Ri, a1, p1), SP(Ri, a0, p1), SP(Ri, a0, p0), innerCol, on ? 0.9 : 0);
      }
    }
  }
  // light masts + trees
  for (const sg of [-1, 1]) floodPylon(f, sg * (hu - 0.07), vc - 0.15, 0.3, on);
  if (!boarded) {
    f.tree(-hu + 0.1, -hv + 0.1, 0.5, r(1761));
    f.tree(hu - 0.1, -hv + 0.1, 0.5, r(1762), true);
  }
  void hash01;
}
