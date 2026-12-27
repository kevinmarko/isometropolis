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
import {
  barrels, crateStack, gardenBed, paint, roofLantern, skylight, statue, stripes, urn,
} from './civicKit.ts';
import { emitElevatedSkybridgeStubs } from './industrial.ts';

type W = (c: RGB) => RGB;
const ctx = (lot: Lot): { boarded: boolean; lit: number; wc: W } => {
  const boarded = lot.abandoned || lot.damaged;
  // a burning (scorched) lot is dark too: no variant glows while it burns
  return { boarded, lit: boarded || lot.scorched ? 0 : lot.lit, wc: (c: RGB) => weatherCol(lot, c) };
};

const FLOOD_HEAD = rgb('#fff6dc');

/** Floodlight pylon: lattice-look mast (near-only braces) with steady warm-white lamp panel at night (`2.75`, zero flicker). */
function floodPylon(f: Frame, u: number, v: number, h: number, lit: boolean): void {
  f.cyl(f.b.m, u, 0.008, v, 0.012, h, P.steel, 6, 0.008);
  detail(f, () => {
    for (let y = 0.08; y < h - 0.04; y += 0.09) f.box(f.b.m, u, y, v, 0.03, 0.004, 0.03, P.steelDark);
  });
  f.box(f.b.m, u, 0.008 + h, v, 0.07, 0.008, 0.02, P.steelDark);
  if (lit) f.box(f.b.e, u, 0.016 + h, v, 0.07, 0.04, 0.012, FLOOD_HEAD, { e: 2.75 });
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
    piers: true, cornice: true, parapet: true, clutter: false, entrance: false,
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
  detail(f, () => {
    // performers in bronze by the steps, urns, parterres down both sides and roof lanterns and skylights
    for (const side of [-1, 1]) {
      statue(f, side * (hu * 0.5), hv - 0.085, 0.008, 1.6, wc(P.copper), trim);
      urn(f, side * (u1 - 0.04), v1 + 0.16, 0.008, trim, 1.6);
      gardenBed(f, side * (u1 + 0.14), (v0 + v1) / 2, 0.008, 0.13, (v1 - v0) * 0.55, wc(rgb('#c9566a')), trim, 4);
      roofLantern(f, side * (u1 - 0.12), v1 - 0.14, topY + 0.008, 0.045, stone, copper, 0.05);
      skylight(f, side * (u1 - 0.14), v0 + (v1 - v0) * 0.45, topY + 0.01, 0.12, 0.16, trim);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* botanical_dome → geodesic biomes                                                            */
/* ------------------------------------------------------------------------------------------ */
// pale ETFE cushions: solid/emissive (not the reflective glass material, which renders these domes dark navy)
const BIOME_PANEL = rgb('#b6d8cf');
const BIOME_RIB = rgb('#8f9ca4');

/** Faceted (geodesic-look) dome with outward-wound brushed-aluminum meridian & latitude ribs + apex oculus. */
function biome(f: Frame, u: number, v: number, R: number, boarded: boolean, lit: number, nightE = 2.14): void {
  const active = lit > 0 && !boarded;
  f.cyl(f.b.s, u, 0.008, v, R * 1.02, 0.032, P.concrete[2], 12, R * 1.02, P.concrete[1]);
  const y0 = 0.04, hS = 0.86;
  f.dome(active ? f.b.e : f.b.s, u, y0, v, R, boarded ? rgb('#545c63') : BIOME_PANEL, 12, 4, hS, active ? nightE : 0);
  // Metallic apex oculus vent ring + subtle warm interior vent glow
  const apexY = y0 + R * hS - 0.008;
  f.cyl(f.b.m, u, apexY, v, R * 0.145, 0.015, BIOME_RIB, 10);
  if (active) {
    f.cyl(f.b.e, u, apexY + 0.004, v, R * 0.11, 0.014, rgb('#ffdfa0'), 10, R * 0.11, undefined, 2.55);
  }
  detail(f, () => {
    const rings = 4;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      for (let j = 0; j < rings; j++) {
        const p0 = (j / rings) * Math.PI * 0.5, p1 = ((j + 1) / rings) * Math.PI * 0.5;
        const P0: [number, number, number] = [u + Math.cos(a) * Math.cos(p0) * (R + 0.005), y0 + Math.sin(p0) * (R + 0.005) * hS, v + Math.sin(a) * Math.cos(p0) * (R + 0.005)];
        const P1: [number, number, number] = [u + Math.cos(a) * Math.cos(p1) * (R + 0.005), y0 + Math.sin(p1) * (R + 0.005) * hS, v + Math.sin(a) * Math.cos(p1) * (R + 0.005)];
        if (j === rings - 1) break; // ribs stop short of the crown (no degenerate apex slivers)
        const tu = -Math.sin(a) * 0.0045, tv = Math.cos(a) * 0.0045;
        // Outward-facing CCW quad winding so meridian ribs are never backface-culled
        f.quad(f.b.m, [P0[0] - tu, P0[1], P0[2] - tv], [P1[0] - tu, P1[1], P1[2] - tv], [P1[0] + tu, P1[1], P1[2] + tv], [P0[0] + tu, P0[1], P0[2] + tv], BIOME_RIB);
      }
    }
    for (const frac of [0.25, 0.54]) {
      const p = frac * Math.PI * 0.5;
      const rr = Math.cos(p) * (R + 0.006);
      const yy = y0 + Math.sin(p) * (R + 0.006) * hS;
      f.cyl(f.b.m, u, yy - 0.0035, v, rr, 0.007, BIOME_RIB, 12, rr);
    }
  });
}

/**
 * Eden-style biomes: three overlapping faceted ETFE domes of different sizes on ring walls, a long
 * green-roofed timber visitor centre in front, illuminated lily pond, flower parterres and planting.
 */
export function buildBiomeDomes(lot: Lot): void {
  const { f, hu, hv, r } = lot;
  const s = f.b.s, e = f.b.e;
  const { boarded, lit, wc } = ctx(lot);
  const active = lit > 0 && !boarded;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  // Non-overlapping gravel paths (split at cross intersection so zero coplanar overlap)
  f.rbox(s, -0.05, 0.16, 0.05, 0.358, 0.008, 0.003, wc(P.gravel));
  f.rbox(s, -0.05, 0.422, 0.05, hv - 0.04, 0.008, 0.003, wc(P.gravel));
  f.rbox(s, -hu + 0.1, 0.36, hu - 0.1, 0.42, 0.008, 0.003, wc(P.gravel));
  biome(f, -hu * 0.28, -hv * 0.2, hu * 0.42, boarded, lit, 2.16);
  biome(f, hu * 0.38, -hv * 0.1, hu * 0.3, boarded, lit, 2.13);
  biome(f, hu * 0.06, -hv * 0.58, hu * 0.22, boarded, lit, 2.13);
  // Visitor centre with a lush sedum roof & warm glazed rear walkway connector toward biomes
  const vu0 = -hu * 0.55, vu1 = hu * 0.55, vv0 = hv * 0.5, vv1 = hv * 0.78;
  const top = windowedBlock(f, vu0, vv0, vu1, vv1, 0.008, 1, {
    wall: wc(rgb('#9a7650')), trim: wc(P.woodLight), roof: wc(P.greenRoof[0]), bayW: 0.1, wFrac: 0.8, lit, boarded,
    cornice: false, parapet: true, clutter: false, entrance: false,
  }, lot.tx * 163 + lot.ty);
  if (!boarded) roofGarden(f, vu0 + 0.03, vv0 + 0.03, vu1 - 0.03, vv1 - 0.03, top, lot.tx + 3);
  f.rbox(active ? e : s, -0.1, vv0 - 0.11, 0.1, vv0 - 0.008, 0.012, 0.054, active ? rgb('#ffdfa0') : wc(P.winDay), { e: active ? 2.52 : 0 });
  f.rbox(s, -0.11, vv0 - 0.115, 0.11, vv0 - 0.006, 0.066, 0.012, wc(P.woodLight));
  // Subtle illuminated turquoise reflecting pond + flower beds + trees + benches + lamps
  f.rbox(s, hu * 0.43, hv * 0.26, hu * 0.80, hv * 0.46, 0.008, 0.012, wc(P.limestone[2]));
  f.rbox(active ? e : s, hu * 0.45, hv * 0.28, hu * 0.78, hv * 0.44, 0.02, 0.004, active ? rgb('#36a4b8') : wc(P.water), { e: active ? 3.14 : 0 });
  if (!boarded) {
    // Vibrant terraced botanical flower parterres on left side opposite the pond
    f.rbox(s, -hu * 0.78, hv * 0.24, -hu * 0.40, hv * 0.34, 0.008, 0.016, wc(P.hedge));
    f.rbox(s, -hu * 0.75, hv * 0.26, -hu * 0.43, hv * 0.32, 0.024, 0.01, rgb('#e05872'));
    f.rbox(s, -hu * 0.78, hv * 0.44, -hu * 0.40, hv * 0.54, 0.008, 0.016, wc(P.hedge));
    f.rbox(s, -hu * 0.75, hv * 0.46, -hu * 0.43, hv * 0.52, 0.024, 0.01, rgb('#f0b63e'));
    f.tree(-hu + 0.12, hv - 0.12, 0.54, r(1721), false, 0.008);
    f.tree(hu - 0.12, hv - 0.12, 0.56, r(1722), false, 0.008);
    f.tree(-hu + 0.12, -hv + 0.14, 0.58, r(1723), true, 0.008);
    bench(f, -0.24, hv - 0.1, false, 0.008);
    bench(f, 0.24, hv - 0.1, false, 0.008);
    lampPost(f, 0.09, hv - 0.06, 0.008, 0.09, lit > 0);
    lampPost(f, -0.09, hv - 0.06, 0.008, 0.09, lit > 0);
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
      // flower borders under the wing windows, urns at the porch and a statue in the lawn
      for (const side of [-1, 1]) {
        gardenBed(f, side * (u1 - ww / 2), v1 + 0.026, 0.008, ww * 0.8, 0.03, wc(rgb('#c9566a')), trim);
        urn(f, side * 0.1, vm + 0.13, 0.008, trim, 1.1);
      }
      statue(f, -0.26, hv - 0.09, 0.008, 1, wc(P.copper), trim);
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
  const s = f.b.s, m = f.b.m;
  const { boarded, lit, wc } = ctx(lot);
  const on = lit > 0;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b5b0a6')));
  detail(f, () => {
    // tactile paving stripes leading to the doors and along the kerb
    for (let k = 0; k < 3; k++) paint(f, -0.11 + k * 0.08, hv - 0.2, -0.05 + k * 0.08, hv - 0.05, 0.0105, wc(rgb('#d9a648')));
    stripes(f, -hu + 0.05, -hu + 0.21, -hv + 0.05, hv - 0.05, 0.0105, 5, 0.05, wc(rgb('#a8765c')));
  });
  const pavScale = hu >= 0.9 ? Math.min(1.65, 0.78 + hu * 0.34) : 1;
  const u0 = -0.2 * pavScale, u1 = 0.2 * pavScale, v0 = -0.14 * pavScale, v1 = 0.16 * pavScale;
  const h = FLOOR_H * (hu >= 0.9 ? 1.25 : 1.1);
  // Cohesive illuminated modern architectural glass box (steady `2.20` — zero flickering checkerboard!) + dark steel mullions
  f.rbox(s, u0, v0, u1, v1, 0.008, 0.006, wc(P.steelDark));
  f.rbox(
    on ? f.b.e : f.b.g,
    u0 + 0.004,
    v0 + 0.004,
    u1 - 0.004,
    v1 - 0.004,
    0.014,
    h - 0.006,
    on ? rgb('#d8e8f0') : rgb('#7fa0b5'),
    on ? { e: 2.2 } : {}
  );
  // Recessed dark escalator doorway portal on street face (+v) + crisp steel perimeter mullions & transom
  f.face(s, 0, v1 - 0.004, 0, 1, -0.068 * pavScale, 0.068 * pavScale, 0.014, 0.014 + h * 0.72, rgb('#1e242c'), 0, 0.006);
  const bays = hu >= 0.9 ? 4 : 3;
  for (let i = 0; i <= bays; i++) {
    const mu = u0 + (i / bays) * (u1 - u0);
    f.box(m, mu, 0.014, v1 + 0.001, 0.008, h - 0.006, 0.008, P.steelDark);
    f.box(m, mu, 0.014, v0 - 0.001, 0.008, h - 0.006, 0.008, P.steelDark);
  }
  for (const mv of [(v0 + v1) * 0.5]) {
    f.box(m, u0 - 0.001, 0.014, mv, 0.008, h - 0.006, 0.008, P.steelDark);
    f.box(m, u1 + 0.001, 0.014, mv, 0.008, h - 0.006, 0.008, P.steelDark);
  }
  f.rbox(m, u0 - 0.003, v0 - 0.003, u1 + 0.003, v1 + 0.003, 0.014 + h * 0.72, 0.006, P.steelDark);
  // Cantilevered white roof slab + framed flush central 5th-facade skylight (`2.14`) + slender front steel columns
  const roofY = 0.008 + h;
  f.rbox(s, u0 - 0.1, v0 - 0.06, u1 + 0.1, v1 + 0.12, roofY, 0.014, wc(rgb('#d9dcdf')), { top: wc(rgb('#5f9aa6')) });
  for (const cu of [u0 - 0.072, u1 + 0.072]) {
    f.cyl(m, cu, 0.008, v1 + 0.088, 0.008, h, P.steelDark, 6);
  }
  f.rbox(m, u0 + 0.03, v0 + 0.025, u1 - 0.03, v1 - 0.025, roofY + 0.014, 0.01, P.steelDark);
  f.rbox(
    on ? f.b.e : f.b.g,
    u0 + 0.044,
    v0 + 0.038,
    u1 - 0.044,
    v1 - 0.038,
    roofY + 0.02,
    0.008,
    on ? rgb('#d8e8f0') : rgb('#89b2c7'),
    on ? { e: 2.14 } : {}
  );
  // Visible illuminated warm-white canopy fascia strip wrapping front & sides of the roof lip (`2.55`)
  if (on) {
    const rw = (u1 + 0.1 - (u0 - 0.1)) * 0.5 - 0.006;
    const rd = (v1 + 0.12 - (v0 - 0.06)) * 0.5 - 0.006;
    const midV = (v0 - 0.06 + v1 + 0.12) * 0.5;
    f.face(f.b.e, 0, v1 + 0.12, 0, 1, -rw, rw, roofY + 0.003, roofY + 0.011, rgb('#fff2d4'), 2.55, 0.002);
    f.face(f.b.e, u1 + 0.1, midV, 1, 0, -rd, rd, roofY + 0.003, roofY + 0.011, rgb('#fff2d4'), 2.55, 0.002);
    f.face(f.b.e, u0 - 0.1, midV, -1, 0, -rd, rd, roofY + 0.003, roofY + 0.011, rgb('#fff2d4'), 2.55, 0.002);
  }
  // Tall double-sided "M" totem pylon (`0.24` tall) with steady crimson panel (`3.35`) & crisp white M inset (`2.70`)
  const tu = hu - 0.12, tv = hv - 0.12;
  f.rbox(s, tu - 0.028, tv - 0.014, tu + 0.028, tv + 0.014, 0.008, 0.24, rgb('#2a2d31'));
  for (const dir of [1, -1] as Array<1 | -1>) {
    const fv = tv + dir * 0.014;
    f.face(on ? f.b.e : s, tu, fv, 0, dir, -0.024, 0.024, 0.175, 0.24, on ? rgb('#e0443a') : rgb('#b8382f'), on ? 3.35 : 0, 0.002);
    f.face(on ? f.b.e : s, tu, fv, 0, dir, -0.014, 0.014, 0.188, 0.228, on ? rgb('#fff4e0') : P.white, on ? 2.7 : 0, 0.0035);
  }
  const hasBridge = emitElevatedSkybridgeStubs(lot, { includeElRail: true, baseY: 0.008, towerAlign: 'neg' });
  if (!boarded) {
    if (!hasBridge) {
      detail(f, () => {
        for (let i = 0; i < 5; i++) f.box(f.b.m, -hu + 0.1 + i * 0.04, 0.008, hv - 0.1, 0.004, 0.03, 0.04, P.steel);
      });
      f.tree(-hu + 0.12, -hv + 0.12, 0.46, r(1741));
    }
    bench(f, 0, hv - 0.06, true, 0.008);
    detail(f, () => {
      // planters either side of the entrance and a bench along the back
      for (const side of [-1, 1]) gardenBed(f, side * (u1 + 0.075), v1 + 0.02, 0.008, 0.055, 0.1, wc(rgb('#e3b23c')), wc(P.limestone[2]));
      bench(f, 0, -hv + 0.09, true, 0.008);
    });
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
  // roller doors on the apron face + steady warm bay transom lights (`2.52`) & clerestory windows
  const on = lit > 0 && !boarded;
  const doors = 3;
  for (let i = 0; i < doors; i++) {
    const cu = u0 + ((i + 0.5) / doors) * (u1 - u0);
    f.face(s, cu, v1, 0, 1, -0.09, 0.09, y0, y0 + H * 0.68, wc(shade(P.steel, 1.15)), 0, 0.004);
    f.face(on ? f.b.e : f.b.g, cu, v1, 0, 1, -0.08, 0.08, y0 + H * 0.74, y0 + H * 0.86, on ? rgb('#ffe2a0') : P.winDay, on ? 2.52 : 0, 0.005);
    detail(f, () => {
      for (let k = 1; k < 5; k++) f.face(s, cu, v1, 0, 1, -0.09, 0.09, y0 + k * H * 0.136, y0 + k * H * 0.136 + 0.003, shade(P.steel, 0.9), 0, 0.0055);
    });
  }
  windowsAround(f, u0, v0, u1, v1, [y0 + H * 0.76], lot.tx * 179 + lot.ty, { bays: 6, wFrac: 0.7, winH: H * 0.16, lit, noFloors: true }, [1, 2, 3]);
  // Street-facing sawtooth roof (vertical glazed monitors face +v toward apron/camera with soft warm `2.16` workshop glow!)
  const ry = y0 + H;
  const teeth = 4;
  const tw = (v1 - v0) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = v0 + i * tw, b = a + tw;
    const vb = b - 0.002;
    f.quad(s, [u1, ry, a], [u0, ry, a], [u0, ry + 0.068, vb], [u1, ry + 0.068, vb], wc(rgb('#5b5f63')));
    f.quad(on ? f.b.e : f.b.g, [u0, ry, vb], [u1, ry, vb], [u1, ry + 0.068, vb], [u0, ry + 0.068, vb], boarded ? rgb('#3a4048') : rgb('#a8c8d6'), on ? 2.16 : 0);
    f.tri(s, [u1, ry, a], [u1, ry + 0.068, vb], [u1, ry, vb], shade(brick, 0.9));
    f.tri(s, [u0, ry, a], [u0, ry, vb], [u0, ry + 0.068, vb], shade(brick, 0.9));
  }
  if (boarded) {
    emitElevatedSkybridgeStubs(lot, { includeElRail: true, baseY: y0, towerAlign: 'neg' });
    return;
  }
  // Detailed transit buses parked on the apron (windshields, roof AC pods, destination LED headers & wheels)
  const busCol = wc(tintCol(lot, lot.civCol, 1752, 0.9));
  const nb = 2 + Math.floor(r(1753) * 2);
  for (let i = 0; i < nb; i++) {
    const bu = u0 + 0.1 + i * 0.15;
    if (bu > u1 - 0.3) break;
    const bv = (v1 + hv) / 2 - 0.02;
    f.box(s, bu, y0, bv, 0.066, 0.01, 0.22, rgb('#23262b'));
    f.box(f.b.m, bu, y0 + 0.01, bv, 0.07, 0.056, 0.26, busCol, { top: P.white });
    f.box(f.b.g, bu, y0 + 0.038, bv, 0.074, 0.018, 0.24, P.winDay); // 2 mm proud of the body
    detail(f, () => {
      // Rooftop HVAC pod & illuminated amber route destination header
      f.box(s, bu, y0 + 0.066, bv - 0.02, 0.044, 0.01, 0.08, wc(P.hvac));
      if (lit > 0) f.box(f.b.e, bu, y0 + 0.054, bv + 0.131, 0.042, 0.008, 0.004, rgb('#ffd87a'), { e: 2.65 });
    });
  }
  // Fuel & wash canopy with 3-sided steady lit fascia (`3.36`), lit pump display & apron lamp standards
  const cu0 = u1 - 0.22, cu1 = u1 - 0.02, cv0 = v1 + 0.12, cv1 = hv - 0.04;
  f.rbox(s, cu0, cv0, cu1, cv1, y0 + 0.1, 0.018, wc(rgb('#e8e8e4')));
  for (const pu of [cu0 + 0.04, cu1 - 0.04]) f.box(f.b.m, pu, y0, (cv0 + cv1) / 2, 0.014, 0.1, 0.014, P.steel);
  const fasCol = on ? mix(busCol, P.white, 0.35) : busCol;
  const fasBat = on ? f.b.e : s;
  const fasE = on ? 3.36 : 0;
  const fhw = (cu1 - cu0) / 2 - 0.004, fhd = (cv1 - cv0) / 2 - 0.004;
  const fcu = (cu0 + cu1) / 2, fcv = (cv0 + cv1) / 2;
  f.face(fasBat, fcu, cv1, 0, 1, -fhw, fhw, y0 + 0.101, y0 + 0.117, fasCol, fasE, 0.002);
  f.face(fasBat, cu1, fcv, 1, 0, -fhd, fhd, y0 + 0.101, y0 + 0.117, fasCol, fasE, 0.002);
  f.face(fasBat, cu0, fcv, -1, 0, -fhd, fhd, y0 + 0.101, y0 + 0.117, fasCol, fasE, 0.002);
  if (on) {
    f.rbox(f.b.e, cu0 + 0.018, cv0 + 0.018, cu1 - 0.018, cv1 - 0.018, y0 + 0.095, 0.004, rgb('#fff2cc'), { e: 2.56 });
  }
  lampPost(f, -hu + 0.08, hv - 0.06, y0, 0.088, on);
  lampPost(f, cu0 - 0.05, hv - 0.06, y0, 0.088, on);
  detail(f, () => {
    // workshop stores along the wall, oil drums and roof vents
    crateStack(f, u0 + 0.04, v1 + 0.035, y0);
    barrels(f, u0 + 0.125, v1 + 0.032, y0, 3, wc(rgb('#3f6f9a')));
    for (const du of [-0.18, 0.02, 0.2]) f.cyl(f.b.m, du, ry, v0 + 0.012, 0.012, 0.085, P.steel, 6);
    f.box(s, fcu, y0, fcv, 0.036, 0.048, 0.024, wc(P.red), { top: P.white });
    if (on) f.face(f.b.e, fcu, fcv + 0.012, 0, 1, -0.012, 0.012, y0 + 0.026, y0 + 0.042, rgb('#e8f6ff'), 2.55, 0.002);
  });
  emitElevatedSkybridgeStubs(lot, { includeElRail: true, baseY: y0, towerAlign: 'neg' });
}

/* ------------------------------------------------------------------------------------------ */
/* amphitheater → Hollywood-Bowl acoustic bandshell over tiered lawn & benches                 */
/* ------------------------------------------------------------------------------------------ */
/**
 * Open-air bandshell: grand scaled concentric white acoustic shell (warm-lit inside at night, steady 2.62)
 * over a timber stage with footlights, twin backstage wings, curved lawn seating terraces with wooden benches,
 * perimeter stone walkway, floodlight masts and framing trees.
 */
export function buildBandshell(lot: Lot): void {
  const { f, hu, hv, r } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const { boarded, lit, wc } = ctx(lot);
  const on = lit > 0 && !boarded;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  const uc = 0, vc = -hv * 0.22;
  // Scale acoustic bandshell cleanly to lot size (heroic Hollywood-Bowl presence on 2x2 lots!)
  const R = Math.min(0.42, Math.min(hu, hv) * 0.36);
  const stageHW = R + 0.045;
  // Curved terraced lawn seating bowl stepping up away from the stage
  const tiers = 4;
  const rIn = R + 0.08;
  const rOut = Math.min(hu - 0.08, hv - vc - 0.08);
  const seg = 14;
  const grassA = wc(rgb('#6b9d49')), grassB = wc(rgb('#5d8e3f')), riser = wc(P.limestone[1]);
  if (rOut > rIn + 0.1) {
    for (let t = 0; t < tiers; t++) {
      const ra = rIn + ((rOut - rIn) * t) / tiers, rb = rIn + ((rOut - rIn) * (t + 1)) / tiers;
      const y = 0.018 + t * 0.02, yPrev = t === 0 ? 0.008 : 0.018 + (t - 1) * 0.02;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI, a1 = ((i + 1) / seg) * Math.PI;
        const P = (rr: number, a: number, yy: number): [number, number, number] => [uc + Math.cos(a) * rr, yy, vc + Math.sin(a) * rr];
        f.quad(s, P(ra, a0, y), P(ra, a1, y), P(rb, a1, y), P(rb, a0, y), t % 2 === 0 ? grassA : grassB);
        f.quad(s, P(ra, a0, yPrev), P(ra, a1, yPrev), P(ra, a1, y), P(ra, a0, y), riser);
        if (t === tiers - 1) f.quad(s, P(rb, a1, 0.008), P(rb, a0, 0.008), P(rb, a0, y), P(rb, a1, y), riser);
      }
      f.quad(s, [uc + rb, 0.008, vc], [uc + ra, 0.008, vc], [uc + ra, y, vc], [uc + rb, y, vc], riser);
      f.quad(s, [uc - ra, 0.008, vc], [uc - rb, 0.008, vc], [uc - rb, y, vc], [uc - ra, y, vc], riser);
    }
  }
  // Curved paved orchestra plaza in front of the timber stage
  f.cyl(s, uc, 0.008, vc + 0.02, rIn - 0.015, 0.006, wc(P.limestone[2]), 14);
  // Elevated timber performance stage deck
  f.rbox(s, -stageHW, vc - R - 0.05, stageHW, vc + 0.06, 0.008, 0.03, wc(P.woodLight), { top: wc(P.wood) });
  // Quarter-sphere acoustic shell behind the stage (outer crisp white, inner ring-graded warm stage uplight 2.32..2.18!)
  const y0 = 0.038;
  const scv = vc - 0.02;
  const outerCol = wc(rgb('#f4f2ec'));
  const dayInner = wc(rgb('#e6dccb'));
  const rings = 5, az = 12;
  const SP = (rr: number, a: number, p: number): [number, number, number] => [uc + Math.cos(a) * Math.cos(p) * rr, y0 + Math.sin(p) * rr, scv + Math.sin(a) * Math.cos(p) * rr];
  for (let j = 0; j < rings; j++) {
    const p0 = (j / rings) * Math.PI * 0.5, p1 = ((j + 1) / rings) * Math.PI * 0.5;
    const ringE = on ? 2.32 - j * 0.035 : 0;
    const ringCol = on ? mix(rgb('#ffd280'), rgb('#e8b26e'), j / (rings - 1)) : dayInner;
    for (let i = 0; i < az; i++) {
      const a0 = Math.PI + (i / az) * Math.PI, a1 = Math.PI + ((i + 1) / az) * Math.PI;
      const Ri = R - 0.005;
      if (j === rings - 1) {
        f.tri(s, SP(R, a0, p0), SP(R, a0, p1), SP(R, a1, p0), outerCol);
        f.tri(on ? e : s, SP(Ri, a1, p0), SP(Ri, a0, p1), SP(Ri, a0, p0), ringCol, ringE);
      } else {
        f.quad(s, SP(R, a0, p0), SP(R, a0, p1), SP(R, a1, p1), SP(R, a1, p0), outerCol);
        f.quad(on ? e : s, SP(Ri, a1, p0), SP(Ri, a1, p1), SP(Ri, a0, p1), SP(Ri, a0, p0), ringCol, ringE);
      }
    }
  }
  // Hollywood-Bowl concentric outer proscenium rim + 2 inner acoustic arch reveal ribs delineating shell curvature
  f.barrelV(m, -R - 0.012, R + 0.012, scv - 0.012, scv + 0.012, y0, R + 0.012, wc(rgb('#eceae0')), 12);
  for (const frac of [0.32, 0.62]) {
    const rArc = Math.sqrt(Math.max(0.01, R * R - (R * frac) * (R * frac))) - 0.008;
    const av = scv - R * frac;
    f.barrelV(s, -rArc, rArc, av - 0.006, av + 0.006, y0, rArc, wc(rgb('#d6cebe')), 12);
  }
  // Warm stage footlights along the front lip of the performance deck + gentle orchestra-rim terrace guide bollards (`2.54`)
  if (on) {
    for (const fu of [-stageHW * 0.65, -stageHW * 0.22, stageHW * 0.22, stageHW * 0.65]) {
      f.box(e, fu, y0, vc + 0.048, 0.022, 0.012, 0.014, rgb('#ffe6a8'), { e: 2.68 });
    }
    if (rOut > rIn + 0.1) {
      for (let k = 0; k < 5; k++) {
        const a = 0.22 + (k / 4) * (Math.PI - 0.44);
        const bu = uc + Math.cos(a) * (rIn - 0.028), bv = vc + Math.sin(a) * (rIn - 0.028);
        f.cyl(m, bu, 0.014, bv, 0.006, 0.018, P.steelDark, 5);
        f.box(e, bu, 0.032, bv, 0.013, 0.012, 0.013, rgb('#ffdca0'), { e: 2.54 });
      }
    }
  }
  // Twin backstage sound/dressing wings tucked cleanly behind `vc` (zero interpenetration with curved seating risers!)
  if (hu >= 0.8) {
    for (const sgn of [-1, 1]) {
      const wu0 = sgn < 0 ? -stageHW - 0.16 : stageHW + 0.02;
      const wu1 = sgn < 0 ? -stageHW - 0.02 : stageHW + 0.16;
      f.rbox(s, wu0, vc - R * 0.72, wu1, vc - 0.02, 0.008, 0.095, wc(P.limestone[1]), { top: wc(P.slateDark) });
      if (on) f.face(e, (wu0 + wu1) * 0.5, vc - 0.02, 0, 1, -0.04, 0.04, 0.045, 0.075, rgb('#ffe2a0'), 2.48, 0.003);
    }
  }
  // Curved audience seating benches emitted via local polar quads (100% tangent & f.rot-invariant!) + sound booth
  detail(f, () => {
    if (!boarded && rOut > rIn + 0.1) {
      const wood = wc(P.wood), woodSide = shade(wood, 0.86);
      const BP = (rr: number, a: number, yy: number): [number, number, number] => [uc + Math.cos(a) * rr, yy, vc + Math.sin(a) * rr];
      for (let t = 0; t < tiers; t++) {
        const rMid = rIn + ((rOut - rIn) * (t + 0.52)) / tiers;
        const yT = 0.018 + t * 0.02 + 0.0005;
        const yTop = yT + 0.015;
        const ra = rMid - 0.01, rb = rMid + 0.01;
        const da = 0.036 / rMid;
        const count = 4 + t;
        for (let k = 0; k < count; k++) {
          const a = 0.22 + (k / (count - 1)) * (Math.PI - 0.44);
          const a0 = a - da, a1 = a + da;
          f.quad(s, BP(ra, a0, yTop), BP(ra, a1, yTop), BP(rb, a1, yTop), BP(rb, a0, yTop), wood);
          f.quad(s, BP(ra, a0, yT), BP(ra, a1, yT), BP(ra, a1, yTop), BP(ra, a0, yTop), woodSide);
          f.quad(s, BP(rb, a1, yT), BP(rb, a0, yT), BP(rb, a0, yTop), BP(rb, a1, yTop), woodSide);
          f.quad(s, BP(rb, a0, yT), BP(ra, a0, yT), BP(ra, a0, yTop), BP(rb, a0, yTop), woodSide);
          f.quad(s, BP(ra, a1, yT), BP(rb, a1, yT), BP(rb, a1, yTop), BP(ra, a1, yTop), woodSide);
        }
      }
      // Mixing / sound control pavilion at the back of the amphitheater bowl
      if (hv - (vc + rOut) > 0.06) {
        f.box(s, 0, 0.008, hv - 0.085, 0.12, 0.052, 0.06, wc(P.woodLight), { top: wc(P.slateDark) });
      }
    }
  });
  // Light masts + framing trees & park lanterns
  for (const sg of [-1, 1]) floodPylon(f, sg * (hu - 0.08), vc - 0.12, 0.34, on);
  if (!boarded) {
    for (const [tu, tv, sd, conifer] of [
      [-hu + 0.12, -hv + 0.12, 1761, false],
      [hu - 0.12, -hv + 0.12, 1762, true],
      [-hu + 0.13, hv - 0.12, 1763, false],
      [hu - 0.13, hv - 0.12, 1764, false],
    ] as Array<[number, number, number, boolean]>) {
      f.tree(tu, tv, 0.56, r(sd), conifer, 0.008);
    }
    lampPost(f, -0.22, hv - 0.055, 0.008, 0.088, on);
    lampPost(f, 0.22, hv - 0.055, 0.008, 0.088, on);
  }
  void hash01;
}
