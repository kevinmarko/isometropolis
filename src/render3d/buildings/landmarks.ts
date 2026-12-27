/**
 * Multi-tile & special hero landmarks (7 types):
 * grand_central, cargo_seaport, stadium, opera_house, botanical_dome, airdock, spaceport.
 */
import { HIGHWAY_DECK_H } from '../coords3d.ts';
import type { GeoBatch, V3 } from '../geoKit.ts';
import { perfOn } from '../perf/perfFlags.ts';
import { footprintDamageBucket } from './damageTint.ts';
import {
  ELEV_UNIT,
  FLOOR_H,
  MARGIN,
  P,
  Lot,
  RGB,
  band,
  bench,
  car,
  clockFace,
  detail,
  container,
  domeOnDrum,
  flagPole,
  fountain,
  groundPlaza,
  lampPost,
  lawn,
  mix,
  orientedFrame,
  pad,
  parapet,
  pick,
  plinth,
  rgb,
  shade,
  weatherCol,
  windowedBlock,
  keepColours,
} from './kit.ts';
import { gardenBed, statue, urn } from './civicKit.ts';
import {
  BEACON,
} from './kit.ts';
import {
  BRICK,
  CONCRETE,
  LIME_HI,
  LIME_LO,
  SANDSTONE,
  TEAL,
  TEAL_DARK,
  archFace,
  gantryCrane,
  sawtooth,
} from './heroKit.ts';
import { emitElevatedSkybridgeStubs, emitLotRailCurve, emitLotRailSegment, lorry } from './industrial.ts';
import {
  type BuildingRot,
  hasAdjacentElevatedRoad,
  resolveStationElevationMode,
} from '../../sim/stationAlignment.ts';
import { RAIL_SURFACE_HEAD_Y, collectLotRailSockets, toLocalSocket } from '../roads/railGeom.ts';
import { buildCathedral, buildLighthouse, buildObservationTower } from './civicExpansion.ts';
import { buildModernStadium } from './venues.ts';

export type LandmarkStructureType =
  | 'grand_central'
  | 'cargo_seaport'
  | 'stadium'
  | 'opera_house'
  | 'botanical_dome'
  | 'airdock'
  | 'spaceport'
  | 'lighthouse'
  | 'cathedral'
  | 'observation_tower';

/*
 * Floodlighting bands (materials3d.ts decodes the emissive tag per vertex; see the art-review skill):
 *   below 0.12   facade wash: steady, outside the window schedule and the neon buzz, never blooms (threshold 0.84)
 *   0.12 - 0.88  window schedules (office / residential): never used here
 *   0.90 - 2.0   neon signs and beacons: buzzes at 7 Hz with dropouts, so never used for floodlights
 *   2.5 and up   steady architectural accents (lamps, lanterns, clock dials)
 */
/** Lit walls, plinths and porticos. */
export const FLOOD_WASH_E = 0.06;
/** Towers, domes, spires and statues: a little brighter, so the washed building fades upwards into the night. */
export const FLOOD_CROWN_E = 0.1;
/** Floodlight lens (steady accent band, like the yard floodlights in indHeavy.ts). */
export const FLOOD_LAMP_E = 2.75;
/** Upward spill strip above each lens. */
export const FLOOD_SPILL_E = 2.55;

/**
 * Ground floodlights washing a landmark's front facade. Only emitted when the lot is lit (so the dark-lot
 * "nothing emissive" invariant holds). The lens and spill strip sit in the steady accent band (`FLOOD_LAMP_E` /
 * `FLOOD_SPILL_E`): tag 1.0 is the neon band, which the shader makes buzz and drop out. With `__perfAB.floodWash`
 * off they keep the old 1.0 tag.
 */
export function floodlights(lot: Lot, f: Lot['f'], hu: number, hv: number, y = 0.02, count = 4): void {
  if (!(lot.lit > 0) || lot.abandoned || lot.damaged || lot.scorched) return;
  const flood = rgb('#fff1c9');
  const steady = perfOn('floodWash');
  const lampE = steady ? FLOOD_LAMP_E : 1;
  const spillE = steady ? FLOOD_SPILL_E : 1;
  detail(f, () => {
    for (let i = 0; i < count; i++) {
      const u = count === 1 ? 0 : -hu * 0.72 + (i / (count - 1)) * hu * 1.44;
      const v = hv - 0.035;
      f.box(f.b.m, u, y, v, 0.012, 0.016, 0.012, P.steelDark);
      f.box(f.b.e, u, y + 0.016, v - 0.004, 0.034, 0.013, 0.014, flood, { e: lampE });
      // upward spill: a short, slim glowing wash on the lit stone above the lamp
      f.box(f.b.e, u, y + 0.03, v - 0.016, 0.02, 0.05, 0.004, rgb('#ffe9b0'), { e: spillE });
    }
  });
}

/** Moves the vertices `src` gained since `from` (a vertex count) into `dst` as one steady glow `e`. */
function moveTailToEmissive(src: GeoBatch, from: number, dst: GeoBatch, e: number): void {
  const n = src.vertexCount;
  if (n <= from) return;
  const p = src.pos, nr = src.nor, c = src.col;
  for (let i = from; i < n; i++) {
    const k = i * 3;
    dst.pushVertex(p[k], p[k + 1], p[k + 2], nr[k], nr[k + 1], nr[k + 2], c[k], c[k + 1], c[k + 2], e);
  }
  src.removeVertices(from, n);
  dst.useEmis = true;
}

/** Tags the vertices `src` gained since `from` (a vertex count) with one steady glow `e`, in place (nothing moves). */
function tagTailInPlace(src: GeoBatch, from: number, e: number): void {
  const n = src.vertexCount;
  if (n <= from) return;
  const em = src.emis; // a live view onto the batch's own buffer: written at once, never kept (see the GeoBatch class comment)
  for (let i = from; i < n; i++) em[i] = e;
  src.useEmis = true; // the mesh builder uploads `aEmis` only for a batch that says so
}

/**
 * Facade wash: everything `draw` adds to the batch it is handed lights up as a faint steady glow `e`
 * (`FLOOD_WASH_E` for walls, `FLOOD_CROWN_E` for towers and domes) on a powered, undamaged lot, and stays plain solid
 * on a dark, abandoned, damaged, burning or battle-scorched one (or with `__perfAB.floodWash` off), so
 * those lots come out exactly as they did before. (The battle soot tint skips glowing vertices, so a lot with any soot
 * keeps its walls solid and sooty rather than showing clean washed pieces.)
 *
 * Wrap primitive calls (`f.box`, `f.rbox`, `f.cyl`, `f.hip`, `f.dome`, `f.ellipsoid`, a tube helper) and pass `bat`
 * instead of `f.b.s`. Anything `draw` writes to another batch (glass, its own emissive lamps) is left alone, so do not
 * wrap windowed blocks, drums or arched faces: they carry their own window and lantern tags.
 *
 * Two ways to light the pieces, so the daytime look never changes:
 * - Solid pieces (`from` is the solid batch, the default) are drawn into `from` first, so the city colour grade and the
 *   lot's own LOD scope act on them exactly as before, and only then moved (same vertices, same colours, same normals)
 *   into the emissive batch (or its near / far LOD child) with the glow tag.
 * - Metal pieces (`from` is `lot.f.b.m`: bronze and gold statues, tridents) are NOT moved: the emissive batch is matte
 *   (roughness 0.55, metalness 0.05) and would flatten their metal look (0.4 / 0.6, sky reflection) by day. They stay in
 *   the metal batch and the same vertices are tagged in place, in the core and in its near / far children. The metal
 *   material reads the tag with the emissive material's night glow (`patchMetal` in `materials3d.ts`), which is zero by
 *   day, so the material, colours, normals and triangles are all untouched.
 * Either way the triangle count and the draw calls are unchanged.
 */
export function floodWash(lot: Lot, e: number, draw: (bat: GeoBatch) => void, from: GeoBatch = lot.f.b.s): void {
  if (
    !(lot.lit > 0) || lot.abandoned || lot.damaged || lot.scorched || !perfOn('floodWash') ||
    footprintDamageBucket(lot.tiles, lot.t, lot.w, lot.h) > 0
  ) {
    draw(from);
    return;
  }
  const near = from.lodNear, far = from.lodFar;
  const start = from.vertexCount, startNear = near ? near.vertexCount : 0, startFar = far ? far.vertexCount : 0;
  draw(from);
  if (from === lot.f.b.m) {
    tagTailInPlace(from, start, e);
    if (near) tagTailInPlace(near, startNear, e);
    if (far) tagTailInPlace(far, startFar, e);
    return;
  }
  const em = lot.f.b.e;
  moveTailToEmissive(from, start, em, e);
  if (near && em.lodNear) moveTailToEmissive(near, startNear, em.lodNear, e);
  if (far && em.lodFar) moveTailToEmissive(far, startFar, em.lodFar, e);
}

/** Depth (local v) the elevated concourse terrace takes from the headhouse; 0 when the lot is too shallow for one. */
function grandCentralTerraceDepth(hv: number, shedV1: number, headV1: number): number {
  const t = Math.min(0.26 + 0.05 * hv, headV1 - shedV1 - 0.415);
  return t >= 0.2 ? t : 0;
}

/**
 * Elevated concourse terrace for `grand_central` in 'elevated' / 'dual' mode: a paved slab at `HIGHWAY_DECK_H` (same
 * limestone/concrete section as the shed deck, so it joins flush at `tv0`) on a colonnaded undercroft, ringed by a
 * stone-and-steel balustrade (+v edge and both u ends), with two stair/elevator towers that drop to the street-level
 * hall, planters, benches and lamps. Lit parts are emissive only when the lot is powered and not boarded.
 * `tv0..tv1` is the terrace span in local v; everything stays inside `+-(hu - 0.004)` in u.
 */
function emitGrandCentralTerrace(lot: Lot, tv0: number, tv1: number): void {
  const { f, hu, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m, g = f.b.g, e = f.b.e;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const deckY = HIGHWAY_DECK_H;
  const slabH = 0.036;
  const deckBot = deckY - slabH;
  const ue = hu - 0.004;
  const stone = wc(P.limestone[3]);
  const steel = wc(P.steelDark);

  // Deck slab (same section/colours as the shed viaduct slab) + paved inlay, 0.004 proud of the deck
  f.rbox(s, -ue, tv0, ue, tv1, deckBot, slabH, wc(P.limestone[2]), { top: wc(P.concrete[1]) });
  f.rbox(s, -ue + 0.06, tv0 + 0.03, ue - 0.06, tv1 - 0.04, deckY, 0.004, wc(P.paving));

  // Stair / elevator towers at both ends, dropping from the deck through the undercroft to the street-level hall
  const towerU = hu - 0.2;
  const tvc = tv1 - 0.13;
  const glassCol = boarded ? rgb('#252d36') : rgb('#44607a');
  const doorCol = rgb('#2a2f36');
  for (const side of [-1, 1]) {
    const uc = side * towerU;
    f.rbox(s, uc - 0.07, tvc - 0.075, uc + 0.07, tvc + 0.075, 0.015, deckY + 0.12 - 0.015, wc(P.limestone[2]), {
      top: wc(P.flatRoof[1]),
    });
    f.rbox(m, uc - 0.075, tvc - 0.08, uc + 0.075, tvc + 0.08, deckY + 0.12, 0.012, steel);
    for (const nv of [-1, 1]) {
      const fv = tvc + nv * 0.075;
      f.face(on ? e : g, uc, fv, 0, nv, -0.036, 0.036, deckY + 0.03, deckY + 0.1, on ? rgb('#ffd890') : glassCol, on ? 0.85 : 0, 0.003);
      f.face(s, uc, fv, 0, nv, -0.032, 0.032, 0.025, 0.11, doorCol, 0, 0.003);
    }
    for (const nu of [-1, 1]) {
      f.face(on ? e : g, uc + nu * 0.07, tvc, nu, 0, -0.03, 0.03, deckY + 0.03, deckY + 0.1, on ? rgb('#ffd890') : glassCol, on ? 0.85 : 0, 0.003);
    }
  }

  // Undercroft colonnade: two rows of slim limestone piers carrying the deck (skipping the tower footprints)
  const colN = Math.max(3, Math.round((2 * ue) / 0.55) + 1);
  for (const cv of [tv0 + 0.05, tv1 - 0.05]) {
    for (let k = 0; k < colN; k++) {
      const cu = -ue + 0.08 + (k / (colN - 1)) * (2 * ue - 0.16);
      if (Math.abs(Math.abs(cu) - towerU) < 0.14) continue;
      f.rbox(s, cu - 0.02, cv - 0.02, cu + 0.02, cv + 0.02, 0.015, deckBot - 0.015, stone);
    }
  }

  // Balustrade: stone plinth + steel rail on posts, along the +v edge and both u ends (ends meet the +v run edge to edge)
  const rail = (ua: number, va: number, ub: number, vb: number): void => {
    f.rbox(s, ua, va, ub, vb, deckY, 0.012, stone);
    f.rbox(m, ua, va, ub, vb, deckY + 0.05, 0.008, steel);
    const alongU = Math.abs(ub - ua) >= Math.abs(vb - va);
    const len = alongU ? Math.abs(ub - ua) - 0.012 : Math.abs(vb - va) - 0.012;
    const n = Math.max(2, Math.round(len / 0.1));
    detail(f, () => {
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const pu = alongU ? ua + 0.006 + (ub - ua - 0.012) * t : (ua + ub) / 2;
        const pv = alongU ? (va + vb) / 2 : va + 0.006 + (vb - va - 0.012) * t;
        f.box(m, pu, deckY + 0.012, pv, 0.008, 0.038, 0.008, steel);
      }
    });
  };
  const vr0 = tv1 - 0.024, vr1 = tv1 - 0.012;
  rail(-(ue - 0.012), vr0, ue - 0.012, vr1);
  rail(ue - 0.024, tv0 + 0.012, ue - 0.012, vr0);
  rail(-(ue - 0.012), tv0 + 0.012, -(ue - 0.024), vr0);

  // Planters (stone boxes, lawn top, clipped hedge) along the balustrade between the towers, lamps in the gaps
  const s0 = -towerU + 0.17;
  const span = 2 * (towerU - 0.17);
  const np = Math.max(2, Math.floor(span / 0.3));
  const pitch = span / np;
  const pv0 = tv1 - 0.085, pv1 = tv1 - 0.04;
  detail(f, () => {
    for (let i = 0; i < np; i++) {
      const pc = s0 + (i + 0.5) * pitch;
      f.rbox(s, pc - 0.08, pv0, pc + 0.08, pv1, deckY + 0.004, 0.032, wc(P.limestone[0]), { top: wc(P.lawn) });
      f.dome(s, pc, deckY + 0.036, (pv0 + pv1) / 2, 0.034, wc(P.hedge), 6, 2, 0.8);
    }
    for (let i = 1; i < np; i++) lampPost(f, s0 + i * pitch, (pv0 + pv1) / 2, deckY + 0.004, 0.1, on);
    // benches along the shed side of the terrace
    for (const bu of [-hu * 0.62, -hu * 0.3, hu * 0.3, hu * 0.62]) bench(f, bu, tv0 + 0.075, true, deckY + 0.004);
  });
}

function buildGrandCentral(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m, g = f.b.g, e = f.b.e;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const mode = resolveStationElevationMode(
    lot.tiles,
    lot.tx,
    lot.ty,
    lot.w,
    lot.h,
    f.rot as BuildingRot
  );
  floodlights(lot, f, hu, hv, 0.016, 5);

  // Granite terminal plaza
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.limestone[1]), 0, 0.015);

  const u0 = -hu + MARGIN, u1 = hu - MARGIN;
  // On 2x2 (`hv = 1.0`), `shedV0 = -0.95, shedV1 = -0.05` centers the middle train shed dead-on `v = -0.50`
  const shedV0 = -hv + 0.05;
  const shedV1 = hv >= 0.9 ? -0.05 : Math.min(0.18, hv * 0.24);
  const headV1 = hv - MARGIN - 0.06;
  // Elevated / dual stations carve a raised concourse terrace out of the headhouse's rear (shed side); ground mode adds 0.
  const terraceT = mode === 'ground' ? 0 : grandCentralTerraceDepth(hv, shedV1, headV1);
  const headV0 = shedV1 + 0.015 + terraceT;
  const limestone = wc(LIME_HI);
  const trim = wc(rgb('#e8dfca'));
  const copper = wc(TEAL);
  const copperDark = wc(TEAL_DARK);
  const gold = wc(P.gold);
  const ballastCol = wc(P.gravel);
  const tieCol = wc(P.timber);

  // 1. Adaptive Train Sheds (`-v` half): exact `HIGHWAY_DECK_H = 0.58` viaduct deck in 'elevated'/'dual' mode,
  //    or ground-level through-tracks at `0.062` in 'ground' (and lower arch level in 'dual') mode.
  const shedCount = 3;
  const shedSpan = (shedV1 - shedV0) / shedCount;

  if (mode === 'elevated' || mode === 'dual') {
    const deckY = HIGHWAY_DECK_H;
    const deckBot = deckY - 0.036;
    if (mode === 'dual') {
      // 4 longitudinal masonry pier walls separating 3 open ground-level through-track tunnels
      for (let wIdx = 0; wIdx <= shedCount; wIdx++) {
        const wv = shedV0 + wIdx * shedSpan;
        f.rbox(s, u0, wv - 0.02, u1, wv + 0.02, 0.015, deckBot - 0.015, wc(P.limestone[1]));
      }
      for (let i = 0; i < shedCount; i++) {
        const svm = shedV0 + (i + 0.5) * shedSpan;
        emitLotRailSegment(f, -hu, svm, hu, svm, 0.015, {
          ballastCol,
          tieCol,
          ballastHalfW: Math.min(0.09, shedSpan * 0.28),
        });
      }
    } else {
      f.rbox(s, u0, shedV0, u1, shedV1, 0.015, deckBot - 0.015, wc(P.limestone[1]));
    }
    // Full-width upper viaduct slab at exact `HIGHWAY_DECK_H = 0.58`
    f.rbox(s, -hu + 0.004, shedV0, hu - 0.004, shedV1, deckBot, deckY - deckBot, wc(P.limestone[2]), {
      top: wc(P.concrete[1]),
    });

    for (let i = 0; i < shedCount; i++) {
      const sv0 = shedV0 + i * shedSpan + 0.012;
      const sv1 = sv0 + shedSpan - 0.024;
      const svm = (sv0 + sv1) * 0.5;
      const rise = Math.min(0.23, shedSpan * 0.68);
      if (mode === 'elevated') {
        for (const [pu, pn] of [[u1, 1], [u0, -1]] as Array<[number, number]>) {
          const ph = Math.min(shedSpan * 0.34, 0.1);
          archFace(f, s, pu, svm, pn, 0, 0, ph + 0.012, 0.02, deckBot - 0.03, wc(P.limestone[3]), 0, 0.0035);
          archFace(f, s, pu, svm, pn, 0, 0, ph, 0.02, deckBot - 0.038, wc(rgb('#2a2e35')), 0, 0.006);
        }
      }
      // Continuous standard-gauge elevated through-track across `-hu .. +hu` at 0.58 (`headY = 0.634`)
      emitLotRailSegment(f, -hu, svm, hu, svm, deckY, {
        headY: deckY + 0.054,
        ballastCol,
        tieCol,
        ballastHalfW: Math.min(0.088, shedSpan * 0.28),
      });
      // Flanking raised limestone side-platform strips inside each shed (`y = 0.58 .. 0.634`)
      const pEdge = Math.min(0.048, shedSpan * 0.16);
      f.rbox(s, u0 + 0.01, sv0, u1 - 0.01, sv0 + pEdge, deckY, 0.054, wc(P.limestone[3]));
      f.rbox(s, u0 + 0.01, sv1 - pEdge, u1 - 0.01, sv1, deckY, 0.054, wc(P.limestone[3]));

      const vaultY = deckY + 0.054;
      if (lit > 0 && !boarded) {
        archFace(f, e, u1, svm, 1, 0, 0, shedSpan * 0.36, vaultY + 0.02, vaultY + rise * 0.92, rgb('#ffcf7a'), 0.7, 0.006);
        archFace(f, e, u0, svm, -1, 0, 0, shedSpan * 0.36, vaultY + 0.02, vaultY + rise * 0.92, rgb('#ffcf7a'), 0.7, 0.006);
      }
      f.barrelU(
        g,
        u0,
        u1,
        sv0,
        sv1,
        vaultY,
        rise,
        boarded ? rgb('#232a33') : wc(rgb('#a9c3c8')),
        12,
        0,
        boarded ? wc(P.steelDark) : wc(rgb('#cfe0e2'))
      );
      if (lit > 0 && !boarded) {
        f.rbox(e, u0 + 0.05, svm - 0.016, u1 - 0.05, svm + 0.016, vaultY + rise - 0.004, 0.012, rgb('#ffcf7a'), { e: 0.8 });
      }
      const ribs = 4;
      const ironRib = wc(rgb('#4a5550'));
      for (let k = 0; k <= ribs; k++) {
        const ru = u0 + (k / ribs) * (u1 - u0);
        f.barrelU(m, ru - 0.0175, ru + 0.0175, sv0 - 0.003, sv1 + 0.003, vaultY, rise + 0.007, ironRib, 10);
      }
    }
  } else {
    // Ground-mode monumental train sheds: 3 standard-gauge through-tracks at `0.062` enclosed by arched stone colonnades & glass vaults
    const wallTopY = 0.32;
    for (let wIdx = 0; wIdx <= shedCount; wIdx++) {
      const wv = shedV0 + wIdx * shedSpan;
      f.rbox(s, u0, wv - 0.016, u1, wv + 0.016, 0.015, wallTopY - 0.015, wc(P.limestone[2]));
    }
    for (let i = 0; i < shedCount; i++) {
      const sv0 = shedV0 + i * shedSpan + 0.016;
      const sv1 = shedV0 + (i + 1) * shedSpan - 0.016;
      const svm = (sv0 + sv1) * 0.5;
      const rise = Math.min(0.24, shedSpan * 0.72);
      emitLotRailSegment(f, -hu, svm, hu, svm, 0.015, {
        ballastCol,
        tieCol,
        ballastHalfW: Math.min(0.088, shedSpan * 0.28),
      });
      const pEdge = Math.min(0.044, shedSpan * 0.15);
      f.rbox(s, u0 + 0.01, sv0, u1 - 0.01, sv0 + pEdge, 0.015, 0.05, wc(P.limestone[3]));
      f.rbox(s, u0 + 0.01, sv1 - pEdge, u1 - 0.01, sv1, 0.015, 0.05, wc(P.limestone[3]));

      f.barrelU(
        g,
        u0,
        u1,
        sv0 - 0.006,
        sv1 + 0.006,
        wallTopY,
        rise,
        boarded ? rgb('#232a33') : wc(rgb('#a9c3c8')),
        12,
        0,
        boarded ? wc(P.steelDark) : wc(rgb('#cfe0e2'))
      );
      if (lit > 0 && !boarded) {
        f.rbox(e, u0 + 0.05, svm - 0.016, u1 - 0.05, svm + 0.016, wallTopY + rise - 0.004, 0.012, rgb('#ffcf7a'), { e: 0.8 });
      }
      const ribs = 4;
      const ironRib = wc(rgb('#4a5550'));
      for (let k = 0; k <= ribs; k++) {
        const ru = u0 + (k / ribs) * (u1 - u0);
        f.barrelU(m, ru - 0.0175, ru + 0.0175, sv0 - 0.009, sv1 + 0.009, wallTopY, rise + 0.007, ironRib, 10);
      }
    }
  }

  // 1b. Elevated concourse terrace at deck height, joined flush to the shed's +v edge (elevated / dual only).
  if (terraceT > 0) emitGrandCentralTerrace(lot, shedV1, shedV1 + terraceT - 0.025);

  // 2. Grand Beaux-Arts limestone headhouse facing +v (avenue) & flanking -u (park plaza)
  const headH = 0.52;
  f.rbox(s, u0, headV0, u1, headV1, 0.015, headH, limestone, { top: copper });
  band(f, u0, headV0, u1, headV1, 0.015, 0.04, 0.01, trim);
  band(f, u0, headV0, u1, headV1, 0.015 + headH * 0.35, 0.02, 0.008, trim);
  band(f, u0, headV0, u1, headV1, 0.015 + headH - 0.034, 0.03, 0.018, trim);
  parapet(f, u0, headV0, u1, headV1, 0.015 + headH, 0.03, 0.02, trim);

  // Giant arched windows on +v front (5 bays) with stone surrounds + glowing entrance arches
  const headW = u1 - u0;
  const nb = 5;
  const glowCol = rgb('#ffd890');
  const glassDay = rgb('#44607a');
  const cvMid = (headV0 + headV1) / 2;
  for (let i = 0; i < nb; i++) {
    const tc = u0 + ((i + 0.5) / nb) * headW;
    const hw = headW / nb * 0.34;
    const on = lit > 0 && !boarded;
    archFace(f, s, tc, headV1, 0, 1, 0, hw + 0.014, 0.1, headH - 0.055, trim, 0, 0.0035);
    archFace(f, on ? e : s, tc, headV1, 0, 1, 0, hw, 0.115, headH - 0.07, on ? glowCol : glassDay, on ? 0.9 : 0, 0.006);
    // mullion + transom
    f.box(s, tc, 0.115, headV1 + 0.007, 0.008, headH - 0.185, 0.006, trim);
    f.box(s, tc, 0.115 + (headH - 0.185) * 0.55, headV1 + 0.007, hw * 2, 0.008, 0.006, trim);
    // ground-floor arcade arch
    archFace(f, on ? e : s, tc, headV1, 0, 1, 0, hw * 0.7, 0.02, 0.1, on ? rgb('#ffcf7a') : rgb('#2a2f36'), on ? 1 : 0, 0.006);
    // pilaster between bays
    if (i < nb - 1) {
      const pu = u0 + ((i + 1) / nb) * headW;
      f.box(s, pu, 0.015, headV1 + 0.012, 0.03, headH - 0.02, 0.024, trim);
    }
  }
  // Flank arched windows on both ends (+u / -u)
  for (const [uu, nu] of [[u1, 1], [u0, -1]] as Array<[number, number]>) {
    const nf = 4;
    const span = headV1 - headV0;
    for (let i = 0; i < nf; i++) {
      const tc = ((i + 0.5) / nf - 0.5) * span * (nu > 0 ? -1 : 1) * -1;
      const hw = span / nf * 0.3;
      const on = lit > 0 && !boarded;
      archFace(f, s, uu, cvMid, nu, 0, tc, hw + 0.01, 0.1, headH - 0.06, trim, 0, 0.0035);
      archFace(f, on ? e : s, uu, cvMid, nu, 0, tc, hw, 0.11, headH - 0.07, on ? glowCol : glassDay, on ? 0.85 : 0, 0.006);
    }
  }

  // Patinated verdigris-copper mansard roof + gilded cresting
  const roofY = 0.015 + headH;
  f.rbox(s, u0 + 0.03, headV0 + 0.03, u1 - 0.03, headV1 - 0.03, roofY, 0.075, copper);
  f.rbox(m, u0 + 0.05, headV0 + 0.05, u1 - 0.05, headV1 - 0.05, roofY + 0.075, 0.008, copperDark);
  // gilded cresting along the front and flanks
  f.rbox(m, u0 + 0.05, headV1 - 0.07, u1 - 0.05, headV1 - 0.058, roofY + 0.083, 0.012, gold);

  // Twin corner verdigris-copper pavilion cupolas/domes
  const cupV = (headV0 + headV1) / 2;
  for (const cu of [u0 + 0.42, u1 - 0.42]) {
    domeOnDrum(f, cu, cupV, roofY + 0.06, 0.105, 0.08, limestone, copper, true, boarded ? 0 : lit);
  }
  // Corner pavilion towers with verdigris pyramid caps (Beaux-Arts silhouette, ref4_night_station.jpg)
  for (const side of [-1, 1]) {
    // stand 0.003 proud of the headhouse flank so its parapet / band faces never share a plane with the tower wall
    const tu0 = side < 0 ? u0 - 0.003 : u1 - 0.19;
    const tu1 = side < 0 ? tu0 + 0.193 : u1 + 0.003;
    const tv0 = headV1 - 0.2, tv1 = headV1 + 0.012;
    const tTop = 0.015 + headH + 0.2;
    f.rbox(s, tu0, tv0, tu1, tv1, 0.015, headH + 0.2, limestone, { top: copperDark });
    band(f, tu0, tv0, tu1, tv1, 0.015 + headH * 0.35, 0.02, 0.008, trim);
    band(f, tu0, tv0, tu1, tv1, tTop - 0.05, 0.03, 0.012, trim);
    const tcu = (tu0 + tu1) / 2;
    const on = lit > 0 && !boarded;
    archFace(f, s, tcu, tv1, 0, 1, 0, 0.044, 0.1, 0.38, trim, 0, 0.0035);
    archFace(f, on ? e : s, tcu, tv1, 0, 1, 0, 0.034, 0.112, 0.37, on ? glowCol : glassDay, on ? 0.9 : 0, 0.006);
    archFace(f, s, tcu, tv1, 0, 1, 0, 0.034, tTop - 0.2, tTop - 0.075, trim, 0, 0.0035);
    clockFace(f, tcu, tv1 + 0.004, 0, 1, tTop - 0.135, 0.042, on);
    f.hip(s, tcu, tTop, (tv0 + tv1) / 2, tu1 - tu0 + 0.03, tv1 - tv0 + 0.03, 0.17, copper);
    f.cyl(f.b.m, tcu, tTop + 0.17, (tv0 + tv1) / 2, 0.006, 0.07, gold, 4);
  }
  // Bronze station-name board between towers
  f.rbox(m, u0 + 0.3, headV1, u1 - 0.3, headV1 + 0.01, 0.17, 0.04, wc(rgb('#2f4a3d')));
  for (let k = 0; k < 11; k++) {
    f.box(m, (k - 5) * 0.07, 0.178, headV1 + 0.012, 0.03, 0.024, 0.004, gold);
  }
  // Central sculpted rooftop clock pediment
  f.box(s, 0, roofY, headV1 - 0.06, 0.28, 0.14, 0.1, limestone);
  f.gable(s, 0, roofY + 0.14, headV1 - 0.06, 0.3, 0.12, 0.08, copperDark, false, 0.01);
  clockFace(f, 0, headV1 - 0.01, 0, 1, roofY + 0.08, 0.048, lit > 0 && !boarded);

  // Street-level brass/crimson marquee awnings, globe lamps & yellow taxis
  if (!boarded) {
    f.rbox(s, u0 + 0.06, headV1, u1 - 0.06, headV1 + 0.055, 0.15, 0.018, P.red);
    f.rbox(m, u0 + 0.06, headV1 + 0.05, u1 - 0.06, headV1 + 0.058, 0.152, 0.012, gold);
    for (const lu of [u0 + 0.1, -0.24, 0.24, u1 - 0.1]) {
      lampPost(f, lu, hv - 0.04, 0.015, 0.1, lit > 0);
    }
    // Taxis park between the floodlights, which stand on the same row at u = 0, ±0.36·hu and ±0.72·hu
    car(f, -hu * 0.54, hv - 0.035, true, P.yellow, 0.015);
    car(f, hu * 0.54, hv - 0.035, true, P.yellow, 0.015);
    flagPole(f, 0, headV1 - 0.06, roofY + 0.22, 0.12, civCol);
  }
  if (hasAdjacentElevatedRoad(lot.tiles, lot.tx, lot.ty, lot.w, lot.h)) {
    emitElevatedSkybridgeStubs(lot, { baseY: 0.015, towerAlign: 'center' });
  }
}

function buildCargoSeaport(lot: Lot): void {
  const waterIdx = lot.waterWorld.findIndex(Boolean);
  const rot = lot.userRotated ? lot.f.rot : (waterIdx >= 0 ? waterIdx : lot.f.rot);
  const { f, hu, hv } = orientedFrame(lot, rot);
  const s = f.b.s, m = f.b.m;
  const { r, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Concrete deepwater quay apron + dock pilings below WATER_Y along berth edge (+v)
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.01, wc(P.concrete[2]), 0, 0.032);
  // Yellow/black safety berth stripe
  f.rbox(s, -hu + 0.03, hv - 0.07, hu - 0.03, hv - 0.025, 0.032, 0.006, P.yellow);
  // Timber dock fenders & pilings along +v water edge (bounded inside lot if player rotated berth away from water)
  const berthWater = !lot.userRotated || lot.waterWorld[rot];
  const pileBot = berthWater ? -ELEV_UNIT - 0.16 : 0;
  const pileV = berthWater ? hv + 0.02 : hv - 0.03;
  for (let i = -3; i <= 3; i++) {
    const pu = i * (hu * 0.26);
    f.cyl(s, pu, pileBot, pileV, 0.024, 0.03 - pileBot, wc(P.timber), 6);
    f.cyl(m, pu, 0.032, hv - 0.05, 0.02, 0.045, P.steelDark, 6);
  }

  // Twin blue/orange ship-to-shore gantry cranes straddling the +v berth edge (ref1_coastal_city.jpg)
  const craneBlue = rgb('#2f5f9c'), craneOrange = rgb('#e0802f');
  for (const cu of [-hu * 0.42, hu * 0.42]) {
    gantryCrane(f, cu, 0.032, hv - 0.2, 1.76, craneBlue, craneOrange, 0.72, boarded ? null : wc(pick(P.containers, r(11 + cu))), lit > 0 && !boarded);
  }

  const sockets = collectLotRailSockets(lot.tiles, lot.tx, lot.ty, lot.w, lot.h).map((sock) =>
    toLocalSocket(sock, f.cx, f.cz, f.Ux, f.Uz, f.Vx, f.Vz)
  );
  const hasNegRearSide = sockets.some((k) => k.ou < -0.5 && k.v < 0);
  const hasPosRearSide = sockets.some((k) => k.ou > 0.5 && k.v < 0);
  const hasNegQuaySide = sockets.some((k) => k.ou < -0.5 && k.v > 0);
  const hasPosQuaySide = sockets.some((k) => k.ou > 0.5 && k.v > 0);

  // Rear-left customs warehouse with sawtooth roof (kept clear of rear lane v <= -0.76, spine |u| <= 0.14, and rear side lanes |u| >= 0.76)
  const whH = FLOOR_H * 1.7;
  const whLeft = hasNegRearSide ? -0.72 : -hu + 0.08;
  const whV0 = -0.71;
  const whV1 = -0.15;
  f.rbox(s, whLeft, whV0, -0.15, whV1, 0.032, whH, wc(SANDSTONE), { top: wc(P.slate) });
  sawtooth(f, whLeft - 0.005, whV0 - 0.005, -0.145, whV1 + 0.005, 0.032 + whH, 4, 0.07, wc(rgb('#9e4f35')), rgb('#9fb7bf'));
  for (let i = 0; i < 4; i++) {
    f.face(s, whLeft, (whV0 + whV1) / 2, -1, 0, -0.1 + i * 0.05, -0.065 + i * 0.05, 0.05, 0.032 + whH * 0.6, shade(wc(SANDSTONE), 0.78), 0, 0.003);
  }
  // Blue corrugated freight shed on the right of the rear row (clear of rear lane v <= -0.76, spine |u| <= 0.14, and rear side lanes |u| >= 0.76)
  const sh0 = 0.15, sh1 = hasPosRearSide ? 0.72 : hu - 0.08;
  const shV0 = -0.71, shV1 = -0.48;
  f.rbox(s, sh0, shV0, sh1, shV1, 0.032, whH * 0.9, wc(rgb('#d9d6cc')), { top: wc(rgb('#3d6f9c')) });
  f.prismU(s, sh0 - 0.01, sh1 + 0.01, shV0 - 0.01, shV1 + 0.01, 0.032 + whH * 0.9, 0.06, wc(rgb('#3d6f9c')));
  for (let k = 1; k < 8; k++) {
    const uu = sh0 + (k / 8) * (sh1 - sh0);
    f.face(s, uu, shV0, 0, -1, -0.002, 0.002, 0.045, 0.032 + whH * 0.85, shade(rgb('#d9d6cc'), 0.8), 0, 0.002);
  }
  // Portmaster control tower
  const ptTop = windowedBlock(f, -hu + 0.1, -0.02, -hu + 0.3, 0.16, 0.032, 3, {
    wall: wc(LIME_HI),
    trim: wc(P.steel),
    roof: wc(P.flatRoof[0]),
    lit,
    boarded,
  }, lot.tx * 71 + lot.ty);
  f.box(f.b.g, -hu + 0.2, ptTop, 0.07, 0.24, 0.08, 0.24, boarded ? rgb('#232a33') : rgb('#86a2b4'), { e: lit > 0 && !boarded ? 0.65 : 0 });
  if (lot.t.blockaded) f.box(f.b.e, -hu + 0.2, ptTop + 0.09, 0.07, 0.04, 0.03, 0.04, P.red, { e: 1 });

  // Multi-tier colourful shipping container stacks (3 rows x 2 stacks, clear of spine |u|<=0.14 and quayside track v=0.36)
  for (let row = 0; row < 3; row++) {
    for (let stack = 0; stack < 2; stack++) {
      const cu = 0.22 + stack * 0.3;
      const cv = -0.34 + row * 0.14;
      const tiers = 2 + Math.floor(r(30 + row * 3 + stack) * 2); // 2-3 high so the yard reads as stacked cargo
      for (let t = 0; t < tiers; t++) {
        container(f, cu, 0.032 + t * 0.072, cv, true, wc(pick(P.containers, r(50 + row * 7 + stack * 3 + t))));
      }
    }
  }

  // Quayside standard-gauge rail transfer siding (v = +0.36) + flush spurs to all adjacent ground rail sockets
  const quayV = 0.36;
  const rearV = -0.86;
  const spineU = 0;
  const ballastCol = wc(P.gravel);
  const tieCol = wc(P.timber);
  const trackOpts = { ballastCol, tieCol, ballastHalfW: 0.1 };

  emitLotRailSegment(f, -hu + 0.05, quayV, hu - 0.05, quayV, 0.032, trackOpts);
  if (!hasNegQuaySide) {
    m.box(...f.p(-hu + 0.06, 0, quayV).map((x, idx) => (idx === 1 ? f.y0 + RAIL_SURFACE_HEAD_Y : x)) as [number, number, number], f.odd ? 0.13 : 0.022, 0.026, f.odd ? 0.022 : 0.13, wc(P.yellow), { noBottom: true });
  }
  if (!hasPosQuaySide) {
    m.box(...f.p(hu - 0.06, 0, quayV).map((x, idx) => (idx === 1 ? f.y0 + RAIL_SURFACE_HEAD_Y : x)) as [number, number, number], f.odd ? 0.13 : 0.022, 0.026, f.odd ? 0.022 : 0.13, wc(P.yellow), { noBottom: true });
  }

  let needSpineToQuay = false;
  for (const ks of sockets) {
    if (Math.abs(ks.ou) > 0.5) {
      const uEdge = ks.ou > 0 ? hu : -hu;
      const dirU = ks.ou > 0 ? -1 : 1;
      if (ks.v > 0) {
        emitLotRailCurve(f, [uEdge, ks.v], [uEdge + dirU * 0.25, ks.v], [uEdge + dirU * 0.45, quayV], 0.032, trackOpts, 4);
      } else {
        const laneU = uEdge + dirU * 0.14;
        const turnV = ks.v - 0.16;
        const joinU = laneU + dirU * 0.2;
        const spineTurnU = dirU > 0 ? -0.16 : 0.16;
        emitLotRailCurve(f, [uEdge, ks.v], [laneU, ks.v], [laneU, turnV], 0.032, trackOpts, 3);
        emitLotRailCurve(f, [laneU, turnV], [laneU, rearV], [joinU, rearV], 0.032, trackOpts, 3);
        emitLotRailSegment(f, joinU, rearV, spineTurnU, rearV, 0.032, trackOpts);
        emitLotRailCurve(f, [spineTurnU, rearV], [spineU, rearV], [spineU, rearV + 0.16], 0.032, trackOpts, 3);
        needSpineToQuay = true;
      }
    } else if (ks.ov < -0.5) {
      emitLotRailSegment(f, ks.u, -hv, ks.u, -0.9, 0.032, { ...trackOpts, sleepers: false });
      const turnEndU = ks.u * 0.5;
      const spineTurnU = ks.u >= 0 ? 0.16 : -0.16;
      emitLotRailCurve(f, [ks.u, -0.9], [ks.u, rearV], [turnEndU, rearV], 0.032, trackOpts, 3);
      if (Math.abs(turnEndU) > Math.abs(spineTurnU)) {
        emitLotRailSegment(f, turnEndU, rearV, spineTurnU, rearV, 0.032, trackOpts);
      }
      emitLotRailCurve(f, [spineTurnU, rearV], [spineU, rearV], [spineU, rearV + 0.16], 0.032, trackOpts, 3);
      needSpineToQuay = true;
    } else if (ks.ov > 0.5) {
      emitLotRailCurve(f, [ks.u, hv], [ks.u, quayV], [spineU, quayV], 0.032, trackOpts, 4);
    }
  }
  if (needSpineToQuay) {
    emitLotRailSegment(f, spineU, rearV + 0.16, spineU, 0.06, 0.032, trackOpts);
    emitLotRailCurve(f, [spineU, 0.06], [spineU, quayV], [0.3, quayV], 0.032, trackOpts, 3);
  }

  // Container flatcar parked on quayside transfer siding
  if (!boarded) {
    const carU = hasNegQuaySide ? 0.52 : -0.52;
    f.box(s, carU, RAIL_SURFACE_HEAD_Y + 0.008, quayV, 0.24, 0.014, 0.072, wc(P.wood));
    for (const dx of [-0.08, 0.08]) f.box(m, carU + dx, RAIL_SURFACE_HEAD_Y, quayV, 0.038, 0.01, 0.068, P.steelDark);
    container(f, carU, RAIL_SURFACE_HEAD_Y + 0.022, quayV, true, wc(pick(P.containers, r(71))));

    for (const lu of [-hu * 0.8, 0, hu * 0.8]) lampPost(f, lu, hv - 0.06, 0.032, 0.12, lit > 0);
    // Yard lane stripes + haulage lorries + high-mast floodlight (loading-yard life)
    for (let k = 0; k < 6; k++) f.rbox(s, -hu * 0.82 + k * hu * 0.3, hv - 0.31, -hu * 0.82 + k * hu * 0.3 + 0.1, hv - 0.3, 0.032, 0.003, P.white);
    lorry(f, -hu * 0.45, hv - 0.24, 0.032, true, wc(P.white), wc(P.red));
    lorry(f, hu * 0.08, hv - 0.24, 0.032, true, wc(rgb('#2f5f9c')), wc(P.white));
    f.cyl(f.b.m, hu - 0.07, 0.032, -0.2, 0.008, 0.42, P.steelDark, 6);
    f.box(lit > 0 ? f.b.e : f.b.m, hu - 0.07, 0.45, -0.2, 0.05, 0.018, 0.03, lit > 0 ? rgb('#fff1c2') : P.steel, lit > 0 ? { e: 0.9 } : {});
  }
}

/** Helper: outward-wound 3D beam/tube along arbitrary direction p0 -> p1. */
function emitStrut(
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
  // u = normalize(up x d), v = normalize(u x d) => v x u = +d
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

function buildStadium(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e, g = f.b.g;
  const boarded = abandoned || damaged;
  const active = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // 1. Grand concourse plaza
  const baseY = groundPlaza(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, 0, {
    col: wc(P.paving),
    curb: wc(P.limestone[1]),
    h: 0.014,
  });

  const R = Math.min(hu, hv) - 0.08;
  const segs = 20;
  const pt = (r: number, y: number, a: number): V3 => [Math.cos(a) * r, y, Math.sin(a) * r];

  // 2. Sunken athletic field: elliptical clay running track + mowed striped turf pitch + goal frames
  const ruTrack = R * 0.58, rvTrack = R * 0.48;
  const trackBot = baseY;
  const trackTop = baseY + 0.004;
  const trackCol = wc(BRICK);
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const p0Top: V3 = [Math.cos(a0) * ruTrack, trackTop, Math.sin(a0) * rvTrack];
    const p1Top: V3 = [Math.cos(a1) * ruTrack, trackTop, Math.sin(a1) * rvTrack];
    const p0Bot: V3 = [p0Top[0], trackBot, p0Top[2]];
    const p1Bot: V3 = [p1Top[0], trackBot, p1Top[2]];
    f.tri(s, [0, trackTop, 0], p1Top, p0Top, trackCol);
    f.quad(s, p0Bot, p0Top, p1Top, p1Bot, shade(trackCol, 0.85));
  }
  // Inner chalk lane ring (0.002 above trackTop, zero Z-fighting)
  const laneY = trackTop + 0.002;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const pIn0: V3 = [Math.cos(a0) * ruTrack * 0.88, laneY, Math.sin(a0) * rvTrack * 0.88];
    const pIn1: V3 = [Math.cos(a1) * ruTrack * 0.88, laneY, Math.sin(a1) * rvTrack * 0.88];
    const pOut0: V3 = [Math.cos(a0) * ruTrack * 0.91, laneY, Math.sin(a0) * rvTrack * 0.91];
    const pOut1: V3 = [Math.cos(a1) * ruTrack * 0.91, laneY, Math.sin(a1) * rvTrack * 0.91];
    f.quad(s, pOut0, pIn0, pIn1, pOut1, wc(P.white));
  }

  // Striped mowed turf pitch (P.lawn / P.lawnDark)
  const pitchU = R * 0.41, pitchV = R * 0.27;
  const pitchBot = laneY;
  const pitchTop = pitchBot + 0.004;
  const strips = 8;
  const stripW = (pitchU * 2) / strips;
  for (let i = 0; i < strips; i++) {
    const su0 = -pitchU + i * stripW;
    const su1 = su0 + stripW;
    f.rbox(s, su0, -pitchV, su1, pitchV, pitchBot, 0.004, wc(i % 2 === 0 ? P.lawn : P.lawnDark));
  }
  // White pitch markings (0.002 proud, non-overlapping)
  const markCol = wc(P.white);
  f.rbox(s, -0.004, -pitchV + 0.014, 0.004, pitchV - 0.014, pitchTop, 0.002, markCol);
  f.rbox(s, -pitchU + 0.01, pitchV - 0.018, pitchU - 0.01, pitchV - 0.01, pitchTop, 0.002, markCol);
  f.rbox(s, -pitchU + 0.01, -pitchV + 0.01, pitchU - 0.01, -pitchV + 0.018, pitchTop, 0.002, markCol);
  f.rbox(s, -pitchU + 0.01, -pitchV + 0.018, -pitchU + 0.018, pitchV - 0.018, pitchTop, 0.002, markCol);
  f.rbox(s, pitchU - 0.018, -pitchV + 0.018, pitchU - 0.01, pitchV - 0.018, pitchTop, 0.002, markCol);
  // Center circle ring
  const ccY = pitchTop + 0.002;
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2;
    const a1 = ((i + 1) / 12) * Math.PI * 2;
    f.quad(s, pt(0.068, ccY, a0), pt(0.06, ccY, a0), pt(0.06, ccY, a1), pt(0.068, ccY, a1), markCol);
  }
  // Twin 3D goal frames
  for (const gu of [-pitchU + 0.014, pitchU - 0.014]) {
    f.box(m, gu, pitchTop, -0.052, 0.006, 0.026, 0.006, markCol);
    f.box(m, gu, pitchTop, 0.052, 0.006, 0.026, 0.006, markCol);
    f.box(m, gu, pitchTop + 0.026, 0, 0.006, 0.006, 0.11, markCol);
  }

  // 3. Continuous 20-segment travertine arena bowl (zero intersecting boxes)
  const rOut = R * 0.94, rPlinth = rOut + 0.014, rCorn = rOut + 0.016;
  const rMid = R * 0.78, rSeatMid = R * 0.69, rIn = R * 0.60;
  const yPlinth = baseY + 0.032;
  const yWallTop = baseY + 0.228;
  const yCorn = yWallTop + 0.026;
  const yTier1Bot = baseY + 0.040;
  const yTier1Top = baseY + 0.125;
  const yTier2Bot = baseY + 0.145;
  const yTier2Top = baseY + 0.225;

  const rCanOut = rOut + 0.022, rCanIn = R * 0.66;
  const yCanOut = yCorn + 0.018, yCanIn = yCorn + 0.056;
  const canThick = 0.012;

  const limeHi = wc(LIME_HI);
  const limeLo = wc(LIME_LO);
  const marble = wc(P.marble[0]);
  const seatLow = wc(P.concrete[2]);
  const seatHigh = wc(shade(P.terracotta, 0.92));
  const roofTop = wc(P.white);
  const roofSoffit = wc(P.steel);
  const roofTrim = wc(P.steelDark);

  const cosHalfSeg = Math.cos(Math.PI / segs);
  const chordMidR = rOut * cosHalfSeg;

  for (let i = 0; i < segs; i++) {
    // Offset by -0.5 segment so segment midpoints i=0,5,10,15 align with +u, +v, -u, -v
    const a0 = ((i - 0.5) / segs) * Math.PI * 2;
    const a1 = ((i + 0.5) / segs) * Math.PI * 2;
    const aMid = (a0 + a1) * 0.5;
    const shadeK = 0.96 + (i % 2) * 0.04;

    // Outer plinth & cornice & travertine drum wall (outward winding)
    f.quad(s, pt(rPlinth, baseY, a0), pt(rPlinth, yPlinth, a0), pt(rPlinth, yPlinth, a1), pt(rPlinth, baseY, a1), limeLo);
    f.quad(s, pt(rPlinth, yPlinth, a0), pt(rOut, yPlinth, a0), pt(rOut, yPlinth, a1), pt(rPlinth, yPlinth, a1), shade(limeLo, 1.06));
    f.quad(s, pt(rOut, yPlinth, a0), pt(rOut, yWallTop, a0), pt(rOut, yWallTop, a1), pt(rOut, yPlinth, a1), shade(limeHi, shadeK));
    f.quad(s, pt(rOut, yWallTop, a0), pt(rCorn, yWallTop, a0), pt(rCorn, yWallTop, a1), pt(rOut, yWallTop, a1), shade(marble, 0.85));
    f.quad(s, pt(rCorn, yWallTop, a0), pt(rCorn, yCorn, a0), pt(rCorn, yCorn, a1), pt(rCorn, yWallTop, a1), marble);
    f.quad(s, pt(rCorn, yCorn, a0), pt(rMid, yCorn, a0), pt(rMid, yCorn, a1), pt(rCorn, yCorn, a1), shade(marble, 1.04));

    // Pilaster rib at segment boundary a0
    const pilC = pt(rOut + 0.004, yPlinth, a0);
    f.box(s, pilC[0], yPlinth, pilC[2], 0.022, yWallTop - yPlinth, 0.022, limeLo);

    // Outer facade bays: 4 cardinal portal arches (i=0,5,10,15) + upper gallery arcade windows
    const nu = Math.cos(aMid), nv = Math.sin(aMid);
    const cu = nu * chordMidR, cv = nv * chordMidR;
    if (i % 5 === 0) {
      archFace(f, s, cu, cv, nu, nv, 0, 0.068, yPlinth, yPlinth + 0.14, limeLo, 0, 0.004);
      archFace(f, active ? e : s, cu, cv, nu, nv, 0, 0.052, yPlinth, yPlinth + 0.125, active ? rgb('#ffcf7a') : rgb('#2a313a'), active ? 0.9 : 0, 0.008);
    } else {
      archFace(f, active ? e : s, cu, cv, nu, nv, 0, 0.036, yPlinth + 0.06, yWallTop - 0.03, active ? rgb('#ffd890') : P.winDay, active ? 0.72 : 0, 0.004);
    }

    // Stepped interior seating bowl (inward + upward normals)
    f.quad(s, pt(rIn, baseY + 0.004, a1), pt(rIn, yTier1Bot, a1), pt(rIn, yTier1Bot, a0), pt(rIn, baseY + 0.004, a0), limeLo);
    f.quad(s, pt(rSeatMid, yTier1Top, a0), pt(rIn, yTier1Bot, a0), pt(rIn, yTier1Bot, a1), pt(rSeatMid, yTier1Top, a1), shade(seatLow, shadeK));
    f.quad(s, pt(rSeatMid, yTier1Top, a1), pt(rSeatMid, yTier2Bot, a1), pt(rSeatMid, yTier2Bot, a0), pt(rSeatMid, yTier1Top, a0), limeLo);
    f.quad(s, pt(rMid, yTier2Top, a0), pt(rSeatMid, yTier2Bot, a0), pt(rSeatMid, yTier2Bot, a1), pt(rMid, yTier2Top, a1), shade(seatHigh, shadeK));
    f.quad(s, pt(rMid, yTier2Top, a1), pt(rMid, yCorn, a1), pt(rMid, yCorn, a0), pt(rMid, yTier2Top, a0), limeHi);

    // Vomitory portal accents on inner upper bowl wall
    if (i % 5 === 0) {
      const ivu = Math.cos(aMid) * (rMid * cosHalfSeg), ivv = Math.sin(aMid) * (rMid * cosHalfSeg);
      f.face(s, ivu, ivv, -nu, -nv, -0.045, 0.045, yTier2Bot + 0.01, yTier2Top + 0.015, rgb('#252b33'), 0, 0.004);
    }

    // 4. Cantilevered roof canopy + soffit + inner/outer fascia + grounded rib brackets
    f.quad(s, pt(rCanOut, yCanOut, a0), pt(rCanIn, yCanIn, a0), pt(rCanIn, yCanIn, a1), pt(rCanOut, yCanOut, a1), shade(roofTop, shadeK));
    f.quad(m, pt(rCanIn, yCanIn - canThick, a0), pt(rCanOut, yCanOut - canThick, a0), pt(rCanOut, yCanOut - canThick, a1), pt(rCanIn, yCanIn - canThick, a1), roofSoffit);
    f.quad(m, pt(rCanOut, yCanOut - canThick, a0), pt(rCanOut, yCanOut, a0), pt(rCanOut, yCanOut, a1), pt(rCanOut, yCanOut - canThick, a1), roofTrim);
    f.quad(m, pt(rCanIn, yCanIn - canThick, a1), pt(rCanIn, yCanIn, a1), pt(rCanIn, yCanIn, a0), pt(rCanIn, yCanIn - canThick, a0), roofTrim);

    // Grounded structural rib bracket connecting cornice top (yCorn) to canopy soffit
    const bPost = pt(rOut * 0.96, yCorn, a0);
    const bTopOut = pt(rOut * 0.96, yCanOut - canThick + 0.004, a0);
    const bTipIn = pt(rCanIn + 0.02, yCanIn - canThick + 0.003, a0);
    emitStrut(f, m, bPost, bTopOut, 0.012, 0.012, roofTrim, 4);
    emitStrut(f, m, bPost, bTipIn, 0.011, 0.008, roofTrim, 4);
  }

  // 4b. Covered arena variant (AD B2): the canopy ring closes into a proper roof — a tensioned membrane
  // rising to a glass skylight band at ~60% of the radius, then a steel cap and a lantern oculus.
  if (lot.r(480) < 0.6) {
    const rSkyO = R * 0.42, rSkyI = R * 0.3;
    const yMem = yCanIn + 0.07, ySky = yMem + 0.03, yCap = ySky + 0.05;
    const membrane = wc(rgb('#eeeae2'));
    const capCol = wc(rgb('#9aa3ab'));
    const sky = rgb('#9fc4d8');
    for (let i = 0; i < segs; i++) {
      const a0 = ((i - 0.5) / segs) * Math.PI * 2;
      const a1 = ((i + 0.5) / segs) * Math.PI * 2;
      const k = 0.95 + (i % 2) * 0.05;
      f.quad(s, pt(rCanIn, yCanIn, a0), pt(rSkyO, yMem, a0), pt(rSkyO, yMem, a1), pt(rCanIn, yCanIn, a1), shade(membrane, k));
      f.quad(g, pt(rSkyO, yMem, a0), pt(rSkyI, ySky, a0), pt(rSkyI, ySky, a1), pt(rSkyO, yMem, a1), sky, active ? 0.45 : 0);
      f.quad(s, pt(rSkyI, ySky, a0), pt(rSkyI * 0.35, yCap, a0), pt(rSkyI * 0.35, yCap, a1), pt(rSkyI, ySky, a1), shade(capCol, k));
      f.tri(s, pt(rSkyI * 0.35, yCap, a0), [0, yCap + 0.012, 0], pt(rSkyI * 0.35, yCap, a1), capCol);
    }
    detail(f, () => {
      // radial roof ribs over the membrane + HVAC pods on the outer roof ring
      for (let i = 0; i < segs; i += 2) {
        const a = ((i - 0.5) / segs) * Math.PI * 2;
        emitStrut(f, m, pt(rCanIn, yCanIn + 0.004, a), pt(rSkyI, ySky + 0.004, a), 0.006, 0.005, roofTrim, 4);
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const rr = (rCanIn + rCanOut) / 2;
        const yy = yCanOut + (yCanIn - yCanOut) * ((rCanOut - rr) / (rCanOut - rCanIn));
        f.box(s, Math.cos(a) * rr, yy, Math.sin(a) * rr, 0.05, 0.026, 0.04, wc(P.hvac));
      }
    });
  }

  // 5. Bracketed north scoreboard (grounded onto cornice at yCorn)
  const sbV = -rOut * 0.92;
  for (const su of [-0.15, 0.15]) {
    f.box(m, su, yCorn, sbV, 0.024, 0.11, 0.024, roofTrim);
  }
  f.box(s, 0, yCorn + 0.06, sbV, 0.44, 0.125, 0.036, roofTrim);
  f.face(s, 0, sbV, 0, 1, -0.19, 0.19, yCorn + 0.072, yCorn + 0.172, rgb('#2c3540'), 0, 0.021);
  if (active) {
    f.face(e, 0, sbV, 0, 1, -0.16, -0.02, yCorn + 0.09, yCorn + 0.155, rgb('#e8c97a'), 0.9, 0.024);
    f.face(e, 0, sbV, 0, 1, 0.02, 0.16, yCorn + 0.09, yCorn + 0.155, rgb('#e8c97a'), 0.9, 0.024);
  }

  // 6. 4 Grounded corner floodlight truss towers
  for (const [fu, fv] of [[-R * 0.78, -R * 0.78], [R * 0.78, -R * 0.78], [-R * 0.78, R * 0.78], [R * 0.78, R * 0.78]]) {
    f.box(s, fu, baseY, fv, 0.075, 0.036, 0.075, wc(CONCRETE));
    f.cyl(m, fu, baseY + 0.036, fv, 0.022, 0.52, wc(P.steel), 6, 0.014);
    f.box(m, fu, baseY + 0.556, fv, 0.105, 0.022, 0.038, roofTrim);
    f.box(s, fu, baseY + 0.54, fv, 0.095, 0.042, 0.034, roofTrim);
    const faceDir = fv < 0 ? 1 : -1;
    f.face(active ? e : s, fu, fv, 0, faceDir, -0.04, 0.04, baseY + 0.544, baseY + 0.578, active ? rgb('#fef0c0') : P.winDay, active ? 1 : 0, 0.02);
  }

  // Entrance forecourt props (+v)
  if (!boarded) {
    for (const fu of [-0.26, 0.26]) flagPole(f, fu, hv - 0.055, baseY, 0.14, civCol);
    for (const lu of [-0.42, 0.42]) lampPost(f, lu, hv - 0.055, baseY, 0.09, lit > 0);
    bench(f, -0.14, hv - 0.055, true, baseY);
    bench(f, 0.14, hv - 0.055, true, baseY);
  }
}

/** Lofted non-overlapping acoustic shell sail with ceramic exterior, stone lip ribs, and bounded curved glass curtain. */
function emitAcousticShell(
  f: Lot['f'],
  uSpan: number,
  vBack: number,
  vFront: number,
  baseY: number,
  rise: number,
  ceramic: RGB,
  ribCol: RGB,
  glassBat: Lot['f']['b']['g'],
  glassCol: RGB,
  glassE: number,
  mullionCol: RGB
): void {
  const s = f.b.s;
  const segs = 10;
  const slices = 5;
  const hwBack = uSpan * 0.36;
  const hwFront = uSpan * 0.50;
  const hBack = rise * 0.36;
  const hFront = rise;

  const pt = (t: number, i: number, scale = 1): V3 => {
    const frac = i / segs;
    const th = frac * Math.PI;
    const hw = (hwBack + (hwFront - hwBack) * t) * scale;
    const h = (hBack + (hFront - hBack) * (0.25 * t + 0.75 * Math.sqrt(t))) * scale;
    const u = -Math.cos(th) * hw;
    const y = baseY + Math.pow(Math.sin(th), 0.78) * h;
    const v = vBack + t * (vFront - vBack) + t * 0.045 * Math.sin(th);
    return [u, y, v];
  };

  // Lofted outer shell surface (outward normals)
  for (let si = 0; si < slices; si++) {
    const t0 = si / slices;
    const t1 = (si + 1) / slices;
    const col = shade(ceramic, 0.96 + (si % 2) * 0.03);
    for (let i = 0; i < segs; i++) {
      f.quad(s, pt(t0, i), pt(t1, i), pt(t1, i + 1), pt(t0, i + 1), col);
    }
  }
  // Back wall enclosure at t=0 (outward normal -v)
  const backCenter: V3 = [0, baseY, vBack];
  for (let i = 0; i < segs; i++) {
    f.tri(s, backCenter, pt(0, i), pt(0, i + 1), shade(ceramic, 0.88));
  }
  // Sculpted stone lip arch rim along front edge (t=1)
  for (let i = 0; i < segs; i++) {
    const pA = pt(1, i, 1.015), pB = pt(1, i + 1, 1.015);
    emitStrut(f, s, pA, pB, 0.011, 0.011, ribCol, 4);
  }
  // Bounded curved glass curtain fan strictly inside the front shell arch (vFront - 0.012)
  const glassCenter: V3 = [0, baseY, vFront - 0.012];
  const gPt = (i: number): V3 => {
    const p = pt(1, i, 0.94);
    return [p[0], Math.max(baseY, p[1]), p[2] - 0.012];
  };
  for (let i = 0; i < segs; i++) {
    f.tri(glassBat, glassCenter, gPt(i + 1), gPt(i), glassCol, glassE);
  }
  // Curved fan mullions inside glass mouth
  for (const mi of [2, 4, 5, 6, 8]) {
    emitStrut(f, s, glassCenter, gPt(mi), 0.005, 0.005, mullionCol, 4);
  }
}

function buildOperaHouse(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, g = f.b.g, e = f.b.e;
  const boarded = abandoned || damaged;
  const active = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  floodlights(lot, f, hu, hv, 0.02, 4);

  // 1. Stone harbor promenade apron + recessed reflecting pool basins + central promenade bridge
  const deckY = groundPlaza(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, 0, {
    col: wc(P.limestone[1]),
    curb: wc(LIME_LO),
    h: 0.015,
  });
  const poolV0 = hv - 0.34, poolV1 = hv - 0.05;
  const poolH = 0.005;
  const copingCol = wc(P.marble[1]);
  // Left & right recessed reflecting pools with stone coping and fountains
  for (const [pu0, pu1] of [[-hu + 0.07, -0.252], [0.252, hu - 0.07]] as Array<[number, number]>) {
    parapet(f, pu0, poolV0, pu1, poolV1, deckY, 0.013, 0.025, copingCol);
    f.flat(g, pu0 + 0.025, poolV0 + 0.025, pu1 - 0.025, poolV1 - 0.025, deckY + poolH, P.water);
    if (!boarded) {
      fountain(f, (pu0 + pu1) / 2, (poolV0 + poolV1) / 2, 0.09, deckY + poolH, lit > 0);
    }
  }
  // Central promenade bridge across the front pool
  f.rbox(s, -0.25, poolV0, 0.25, poolV1, deckY, 0.012, copingCol);
  for (const ru of [-0.24, 0.24]) {
    f.rbox(s, ru - 0.01, poolV0, ru + 0.01, poolV1, deckY + 0.012, 0.014, wc(LIME_HI));
  }

  // 2. Two-tier travertine podium & flanked ceremonial staircase (no clipping)
  const limeHi = wc(LIME_HI);
  const limeLo = wc(LIME_LO);
  const pod1Y = deckY;
  const pod1Top = pod1Y + 0.045;
  plinth(f, -hu + 0.09, -hv + 0.09, hu - 0.09, hv - 0.25, pod1Y, 0.018, limeLo, 0.008);
  f.rbox(s, -hu + 0.09, -hv + 0.09, hu - 0.09, hv - 0.25, pod1Y, 0.045, limeHi);

  const pod2Top = pod1Top + 0.052;
  f.rbox(s, -hu + 0.14, -hv + 0.13, hu - 0.14, hv - 0.31, pod1Top, 0.052, wc(P.marble[1]));
  // Podium flank colonnade pilasters
  for (let i = 0; i < 6; i++) {
    const pv = -hv + 0.20 + (i / 5) * (hv - 0.31 - (-hv + 0.20) - 0.08);
    f.box(s, -hu + 0.132, pod1Top, pv, 0.02, 0.05, 0.026, limeLo);
    f.box(s, hu - 0.132, pod1Top, pv, 0.02, 0.05, 0.026, limeLo);
  }

  // Ceremonial staircase (6 discrete risers + crimson runner + stone cheek walls)
  const stairV1 = hv - 0.20;
  const stairV0 = hv - 0.31;
  const steps = 6;
  const stepDv = (stairV1 - stairV0) / steps;
  const stepDh = (pod2Top - pod1Y) / steps;
  for (let i = 0; i < steps; i++) {
    const sv1 = stairV1 - i * stepDv;
    const sv0 = sv1 - stepDv;
    const sh = (i + 1) * stepDh;
    f.rbox(s, -0.21, sv0, 0.21, sv1, pod1Y, sh, copingCol);
    f.rbox(s, -0.13, sv0 + 0.002, 0.13, sv1 - 0.001, pod1Y + sh, 0.003, wc(P.red));
  }
  for (const cu of [-0.228, 0.228]) {
    f.rbox(s, cu - 0.018, stairV0, cu + 0.018, stairV1, pod1Y, pod2Top - pod1Y + 0.008, limeHi);
  }

  // 3. Three sculpted, non-overlapping tapered acoustic shell vaults + bounded curved glass curtains
  const ceramic = wc(P.marble[0]);
  const shellGlass = active ? rgb('#ffd890') : P.winDay;
  const glassBat = active ? e : g;
  const glassE = active ? 0.85 : 0;

  // Collar connector walls between the 3 shell bays
  f.rbox(s, -0.34, -0.07, 0.34, -0.02, pod2Top, 0.15, limeLo);
  f.rbox(s, -0.38, 0.29, 0.38, 0.34, pod2Top, 0.14, limeLo);

  emitAcousticShell(f, 0.56, -0.34, -0.06, pod2Top, 0.44, ceramic, limeLo, glassBat, shellGlass, glassE, limeHi);
  emitAcousticShell(f, 0.84, -0.03, 0.30, pod2Top, 0.58, ceramic, limeLo, glassBat, shellGlass, glassE, limeHi);
  emitAcousticShell(f, 0.62, 0.33, 0.58, pod2Top, 0.40, ceramic, limeLo, glassBat, shellGlass, glassE, limeHi);

  // 4. Rear limestone fly-tower & copper crown (-v)
  const flyH = 0.31;
  f.rbox(s, -0.38, -hv + 0.16, 0.38, -0.35, pod2Top, flyH, limeHi, { top: wc(TEAL) });
  for (const pu of [-0.36, -0.18, 0, 0.18, 0.36]) {
    f.box(s, pu, pod2Top, -hv + 0.155, 0.024, flyH, 0.02, limeLo);
  }
  f.rbox(s, -0.395, -hv + 0.145, 0.395, -0.335, pod2Top + flyH, 0.028, wc(TEAL), { top: wc(TEAL_DARK) });

  // Sculpture terraces beside the shells: flower parterres, performers' statues, urns and benches
  detail(f, () => {
    for (const side of [-1, 1]) {
      for (const pv of [-0.48, 0.36]) gardenBed(f, side * (hu - 0.34), pv, pod2Top, 0.22, 0.3, wc(rgb('#c9566a')), limeLo, 4);
      statue(f, side * (hu - 0.34), -0.07, pod2Top, 1.7, wc(TEAL), limeHi);
      urn(f, side * (hu - 0.2), 0.62, pod2Top, limeHi, 1.6);
      bench(f, side * (hu - 0.4), 0.62, true, pod2Top);
    }
  });

  // Terrace lamps, benches & flagpoles
  if (!boarded) {
    for (const lu of [-hu + 0.14, hu - 0.14]) {
      lampPost(f, lu, hv - 0.08, deckY, 0.095, lit > 0);
      lampPost(f, lu, 0.15, pod1Top, 0.09, lit > 0);
      flagPole(f, lu, -0.35, pod1Top, 0.14, civCol);
    }
    bench(f, -0.58, hv - 0.03, true, deckY);
    bench(f, 0.58, hv - 0.03, true, deckY);
  }
}

/** Iron-and-glass Victorian conservatory rotunda with archFace drum windows, 12 meridian ribs, and lantern cupola. */
function emitConservatoryRotunda(
  f: Lot['f'],
  u: number,
  v: number,
  y: number,
  r: number,
  drumH: number,
  hScale: number,
  stone: RGB,
  glassCol: RGB,
  ironCol: RGB,
  gold: RGB,
  active: boolean
): void {
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const segs = 14;
  const plinthH = 0.026;
  // Carved limestone stepped plinth + rusticated drum + projecting classical cornice
  f.cyl(s, u, y, v, r * 1.07, plinthH, shade(stone, 0.87), segs);
  f.cyl(s, u, y + plinthH, v, r, drumH, stone, segs);
  const cornY = y + plinthH + drumH;
  f.cyl(s, u, cornY, v, r * 1.06, 0.015, shade(stone, 1.06), segs);
  const dy = cornY + 0.015;

  // Arched conservatory drum windows (steady warm interior amber glow 2.64 — zero flicker!)
  const winY0 = y + plinthH + 0.01;
  const winY1 = cornY - 0.012;
  if (winY1 > winY0 + 0.015) {
    const chordR = r * Math.cos(Math.PI / segs);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      archFace(
        f,
        active ? e : s,
        u + ca * chordR,
        v + sa * chordR,
        ca,
        sa,
        0,
        r * 0.16,
        winY0,
        winY1,
        active ? rgb('#ffdf9e') : rgb('#3b4c56'),
        active ? 2.58 : 0,
        0.005
      );
    }
  }

  // Luminous sunlit crystal sage-teal glass dome (subtle backlit translucent lantern haze at night — no cream-egg blowout!)
  const domeR = r * 0.98;
  f.dome(active ? e : s, u, dy, v, domeR, glassCol, segs, 5, hScale, active ? 2.15 : 0);

  // Crisp ivory-white wrought-iron meridian ribs + 2 latitude ring purlins slightly proud of crystal dome
  const ribR = r * 1.006;
  const ribRings = 4;
  for (let k = 0; k < segs; k++) {
    const a = (k / segs) * Math.PI * 2;
    const da = 0.02;
    for (let j = 0; j < ribRings; j++) {
      const p0 = (j / ribRings) * Math.PI * 0.45;
      const p1 = ((j + 1) / ribRings) * Math.PI * 0.45;
      const vPt = (ang: number, p: number): V3 => [
        u + Math.cos(ang) * Math.cos(p) * ribR,
        dy + Math.sin(p) * ribR * hScale,
        v + Math.sin(ang) * Math.cos(p) * ribR,
      ];
      f.quad(m, vPt(a - da, p0), vPt(a - da, p1), vPt(a + da, p1), vPt(a + da, p0), ironCol);
    }
  }
  detail(f, () => {
    // Two horizontal Victorian iron latitude ring purlins framing the curved glass bays
    for (const latFrac of [0.22, 0.50]) {
      const p = latFrac * Math.PI * 0.45;
      const rr = Math.cos(p) * (ribR + 0.003);
      const yy = dy + Math.sin(p) * ribR * hScale;
      f.cyl(m, u, yy - 0.004, v, rr, 0.008, ironCol, segs, rr);
    }
  });

  // Ornate glazed lantern cupola, warm glowing core & gilded Victorian spire finial
  const apexY = dy + domeR * hScale - 0.012;
  f.cyl(m, u, apexY, v, r * 0.21, 0.012, ironCol, 10);
  f.cyl(active ? e : s, u, apexY + 0.012, v, r * 0.165, 0.036, active ? rgb('#ffe2a0') : glassCol, 10, r * 0.165, undefined, active ? 2.74 : 0);
  detail(f, () => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      f.box(m, u + Math.cos(a) * r * 0.185, apexY + 0.012, v + Math.sin(a) * r * 0.185, 0.007, 0.036, 0.007, ironCol);
    }
  });
  f.dome(active ? e : s, u, apexY + 0.048, v, r * 0.20, glassCol, 10, 3, 1.1, active ? 2.16 : 0);
  f.cyl(m, u, apexY + 0.048 + r * 0.21, v, 0.007, 0.056, gold, 6, 0.001);
}

function buildBotanicalDome(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged, scorched } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const boarded = abandoned || damaged;
  // Unpowered, abandoned, damaged or scorched (burning) lots emit nothing: a scorched dome keeps its garden and
  // glass but goes dark, like every other builder's `boarded` rule (art-review SKILL 3.4).
  const dark = boarded || scorched;
  const active = lit > 0 && !dark;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // 1. Lush botanical parterre lawn, limestone garden curb & non-overlapping gravel promenades
  lawn(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.lawn));
  const curbCol = wc(LIME_LO);
  const stone = wc(LIME_HI);
  parapet(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, 0.008, 0.014, 0.022, curbCol);

  const gravel = wc(P.gravel);
  const pondV0 = hv - 0.34, pondV1 = hv - 0.11;
  f.rbox(s, -0.095, -hv + 0.04, 0.095, pondV0, 0.008, 0.004, gravel);
  f.rbox(s, -hu + 0.04, -0.08, -0.097, 0.08, 0.008, 0.004, gravel);
  f.rbox(s, 0.097, -0.08, hu - 0.04, 0.08, 0.008, 0.004, gravel);
  // Front entry gravel promenade connecting street curb to the pond terrace
  f.rbox(s, -0.1, pondV1 + 0.004, 0.1, hv - 0.03, 0.008, 0.004, gravel);

  // 2. Victorian Crystal Palace conservatory complex (airy sage-teal crystal glass + crisp ivory iron filigree)
  const glassCol = dark ? rgb('#465058') : rgb('#9ec9c3');
  const ironCol = wc(rgb('#f3f1e8'));
  const gold = wc(P.gold);
  const darkIron = wc(TEAL_DARK);

  const mainR = Math.min(0.36, hu * 0.36);
  const wingU = hu * 0.67;
  const wingR = Math.min(0.20, hu * 0.20);
  emitConservatoryRotunda(f, 0, -0.1, 0.008, mainR, 0.11, 1.08, stone, glassCol, ironCol, gold, active);
  emitConservatoryRotunda(f, -wingU, -0.08, 0.008, wingR, 0.078, 1.02, stone, glassCol, ironCol, gold, active);
  emitConservatoryRotunda(f, wingU, -0.08, 0.008, wingR, 0.078, 1.02, stone, glassCol, ironCol, gold, active);

  // Connecting sunlit crystal barrel transept galleries framed with bright ivory iron arch ribs
  const gapIn = mainR - 0.02;
  const gapOut = wingU - wingR + 0.02;
  if (gapOut > gapIn + 0.02) {
    for (const sideSign of [-1, 1]) {
      const gu0 = sideSign < 0 ? -gapOut : gapIn;
      const gu1 = sideSign < 0 ? -gapIn : gapOut;
      f.rbox(s, gu0, -0.16, gu1, 0.0, 0.008, 0.058, stone);
      f.barrelU(active ? e : s, gu0, gu1, -0.155, -0.005, 0.066, 0.082, glassCol, 10, active ? 2.15 : 0, glassCol);
      for (const frac of [0.15, 0.5, 0.85]) {
        const ru = gu0 + (gu1 - gu0) * frac;
        f.barrelU(m, ru - 0.006, ru + 0.006, -0.158, -0.002, 0.066, 0.086, ironCol, 10);
      }
    }
  }

  // Grand vaulted crystal entrance vestibule portico with gilded fanlight pediment
  f.rbox(s, -0.145, 0.22, 0.145, 0.45, 0.008, 0.06, stone);
  f.barrelV(active ? e : s, -0.13, 0.13, 0.22, 0.445, 0.068, 0.10, glassCol, 10, active ? 2.16 : 0, glassCol);
  for (const rv of [0.29, 0.37, 0.442]) {
    f.barrelV(m, -0.134, 0.134, rv - 0.005, rv + 0.005, 0.068, 0.104, ironCol, 10);
  }
  f.cyl(m, 0, 0.172, 0.442, 0.006, 0.042, gold, 6, 0.001);
  archFace(f, active ? e : s, 0, 0.45, 0, 1, 0, 0.058, 0.012, 0.118, active ? rgb('#ffdf9e') : rgb('#3b4c56'), active ? 2.68 : 0, 0.005);

  // 3. Vibrant formal Victorian flower parterres & clipped boxwood garden beds
  const hedgeCol = wc(P.hedge);
  const flowerCols = [rgb('#cc546b'), rgb('#dfa842'), rgb('#9577bd'), rgb('#e3c8a4')];
  if (!boarded) {
    // Rear & front quadrant formal flower parterres (never overlapping gravel walks or domes)
    const beds: Array<[number, number, number, number, RGB]> = [
      [-hu + 0.24, -hv + 0.16, -0.44, -hv + 0.38, flowerCols[0]],
      [0.44, -hv + 0.16, hu - 0.24, -hv + 0.38, flowerCols[1]],
      [-hu + 0.32, 0.24, -0.34, hv - 0.38, flowerCols[2]],
      [0.34, 0.24, hu - 0.32, hv - 0.38, flowerCols[3]],
    ];
    for (const [bu0, bv0, bu1, bv1, fCol] of beds) {
      if (bu1 - bu0 < 0.14 || bv1 - bv0 < 0.14) continue;
      f.rbox(s, bu0, bv0, bu1, bv1, 0.008, 0.018, hedgeCol);
      f.rbox(s, bu0 + 0.025, bv0 + 0.025, bu1 - 0.025, bv1 - 0.025, 0.026, 0.012, fCol);
    }
  } else {
    for (const [hu0, hu1] of [[-hu + 0.16, -0.26], [0.26, hu - 0.16]] as Array<[number, number]>) {
      if (hu1 - hu0 > 0.05 && -0.34 > -hv + 0.18) f.rbox(s, hu0, -hv + 0.16, hu1, -0.34, 0.008, 0.018, hedgeCol);
    }
  }

  // 4. Illuminated turquoise koi & lily pond + animated fountain (aligned with KineticInfra3D at (0, hv - 0.225, 0.062, 0.016))
  parapet(f, -0.24, pondV0, 0.24, pondV1, 0.008, 0.018, 0.024, stone);
  const pondWater = active ? rgb('#36a4b8') : wc(P.water);
  f.flat(active ? e : s, -0.218, pondV0 + 0.022, 0.218, pondV1 - 0.022, 0.016, pondWater, active ? 3.14 : 0);
  if (!boarded) {
    fountain(f, 0, (pondV0 + pondV1) / 2, 0.062, 0.016, active);
    // Four specimen park trees in the garden corners
    for (const [tu, tv, sd] of [
      [-hu + 0.17, -hv + 0.17, 1],
      [hu - 0.17, -hv + 0.17, 2],
      [-hu + 0.17, hv - 0.17, 3],
      [hu - 0.17, hv - 0.17, 4],
    ]) {
      f.tree(tu, tv, 0.72, r(sd), false, 0.008);
    }
    bench(f, -0.36, hv - 0.18, false, 0.008);
    bench(f, 0.36, hv - 0.18, false, 0.008);
    lampPost(f, -0.18, hv - 0.06, 0.012, 0.095, active);
    lampPost(f, 0.18, hv - 0.06, 0.012, 0.095, active);

    detail(f, () => {
      // Floating emerald water-lily pads & pink lotus blossoms in the reflecting koi pond
      for (const [lu, lv] of [[-0.14, pondV0 + 0.07], [0.14, pondV0 + 0.08], [-0.15, pondV1 - 0.07], [0.15, pondV1 - 0.06]]) {
        f.cyl(s, lu, 0.018, lv, 0.024, 0.003, rgb('#4e9e56'), 8);
        f.cyl(s, lu + 0.004, 0.021, lv, 0.009, 0.006, rgb('#f498b4'), 6);
      }
      // Twin ivory wrought-iron rose-trellis pergolas flanking the front garden parterres
      for (const side of [-1, 1]) {
        const pu = side * (hu * 0.56);
        for (const pv of [0.34, 0.52]) {
          for (const du of [-0.075, 0.075]) {
            f.box(m, pu + du, 0.008, pv, 0.009, 0.088, 0.009, ironCol);
          }
          f.barrelV(m, pu - 0.078, pu + 0.078, pv - 0.006, pv + 0.006, 0.096, 0.044, ironCol, 8);
        }
        // Climbing greenery & rose blossoms draping the pergola arches
        f.box(s, pu, 0.132, 0.43, 0.12, 0.016, 0.18, rgb('#4d8e4b'));
        f.box(s, pu - 0.03, 0.148, 0.41, 0.03, 0.01, 0.03, rgb('#e25c7c'));
        f.box(s, pu + 0.03, 0.148, 0.46, 0.03, 0.01, 0.03, rgb('#f2b63d'));
      }
      // Limestone & wrought-iron main garden gate piers flanking the street promenade
      for (const side of [-1, 1]) {
        const gu = side * 0.115;
        const gv = hv - 0.045;
        f.box(s, gu, 0.008, gv, 0.034, 0.068, 0.034, stone, { top: shade(stone, 1.06) });
        f.box(m, gu, 0.076, gv, 0.016, 0.012, 0.016, darkIron);
        if (active) f.box(e, gu, 0.088, gv, 0.018, 0.018, 0.018, rgb('#fff0c4'), { e: 2.78 });
      }
    });
  }
}

function buildAirdock(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m, g = f.b.g, e = f.b.e;
  const boarded = abandoned || damaged;
  const active = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const minH = Math.min(hu, hv);
  const sc = Math.min(1.8, minH / 0.5);

  // 1. Asphalt & concrete landing apron
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, 0.01);
  const hangarV0 = -hv + 0.06;
  const hangarV1 = -hv + hv * 2 * 0.42;
  const apronV0 = hangarV1 + 0.055;
  const apronV1 = hv - 0.06;
  const apronU0 = -hu + 0.06;
  const apronU1 = hu - 0.06;
  if (apronV1 - apronV0 > 0.1 && apronU1 - apronU0 > 0.1) {
    f.rbox(s, apronU0, apronV0, apronU1, apronV1, 0.01, 0.003, wc(P.concrete[2]));
  }
  // Muted landing pad markings in s batch
  const padU = 0;
  const padV = (apronV0 + apronV1) / 2;
  const markR = Math.min((apronU1 - apronU0) * 0.24, (apronV1 - apronV0) * 0.32, 0.22);
  if (markR > 0.05) {
    const yel = wc(shade(P.yellow, 0.85));
    const wht = wc(P.white);
    f.rbox(s, padU - markR, padV + markR - 0.014, padU + markR, padV + markR, 0.013, 0.002, yel);
    f.rbox(s, padU - markR, padV - markR, padU + markR, padV - markR + 0.014, 0.013, 0.002, yel);
    f.rbox(s, padU - markR * 0.42, padV - 0.012, padU + markR * 0.42, padV + 0.012, 0.013, 0.002, wht);
    f.rbox(s, padU - 0.012, padV - markR * 0.42, padU + 0.012, padV - 0.013, 0.013, 0.002, wht);
    f.rbox(s, padU - 0.012, padV + 0.013, padU + 0.012, padV + markR * 0.42, 0.013, 0.002, wht);
  }

  // 2. Ribbed steel dirigible hangar, rooftop skylight monitor & Art Deco passenger terminal concourse
  const hangarU0 = -hu + 0.06, hangarU1 = hu - 0.06;
  const vaultV1 = hangarV1 - 0.04;
  f.rbox(s, hangarU0, hangarV0, hangarU1, vaultV1, 0.01, 0.022, wc(P.concrete[1]));
  f.rbox(s, hangarU0, hangarV0, hangarU1, vaultV1, 0.032, 0.03, wc(LIME_HI));
  const rise = Math.min(0.24 * sc, (vaultV1 - hangarV0) * 0.62);
  const hangarCv = (hangarV0 + vaultV1) / 2;
  f.barrelU(m, hangarU0, hangarU1, hangarV0 + 0.012, vaultV1 - 0.012, 0.062, rise, wc(P.steel), 12, 0, wc(P.steelDark));
  // Raised backlit hangar ridge skylight running cleanly along the barrel crown (soft warm 2.22 at night!)
  f.rbox(active ? e : s, hangarU0 + 0.09, hangarCv - 0.032, hangarU1 - 0.09, hangarCv + 0.032, 0.062 + rise - 0.008, 0.024, active ? rgb('#ffdca0') : wc(rgb('#8eaab8')), { e: active ? 2.22 : 0 });
  const ribs = hu >= 0.9 ? 8 : 5;
  for (let k = 0; k <= ribs; k++) {
    const ru = hangarU0 + (k / ribs) * (hangarU1 - hangarU0);
    f.barrelU(m, ru - 0.008, ru + 0.008, hangarV0 + 0.008, vaultV1 - 0.008, 0.062, rise + 0.007, wc(P.steelDark), 12);
  }
  // Articulated bi-fold sliding hangar bay doors on +u end + warm interior workshop lintel glow
  const doorHw = Math.min(0.12 * sc, (vaultV1 - hangarV0) * 0.36);
  f.face(s, hangarU1, hangarCv, 1, 0, -doorHw, doorHw, 0.032, 0.062 + rise * 0.68, rgb('#1f262e'), 0, 0.004);
  for (const sgn of [-1, 1]) {
    f.box(m, hangarU1 + 0.008, 0.032, hangarCv + sgn * (doorHw + 0.02), 0.016, 0.062 + rise * 0.68 - 0.032, 0.028, wc(P.steelDark));
    f.face(s, hangarU1 + 0.016, hangarCv + sgn * (doorHw + 0.02), 1, 0, -0.012, 0.012, 0.036, 0.14, wc(P.yellow), 0, 0.002);
  }
  if (active) {
    f.face(
      e,
      hangarU1,
      hangarCv,
      1,
      0,
      -doorHw * 0.86,
      doorHw * 0.86,
      0.062 + rise * 0.69,
      0.062 + rise * 0.77,
      rgb('#ffdc92'),
      2.58,
      0.011
    );
  }

  // Steady aviation apron perimeter edge markers (amber taxiway + emerald threshold markers)
  if (apronV1 - apronV0 > 0.1 && apronU1 - apronU0 > 0.1) {
    const markerU = Math.min(apronU1 - 0.06, Math.max(markR + 0.07, (apronU1 - apronU0) * 0.32));
    const mv0 = apronV0 + 0.04;
    const mv1 = apronV1 - 0.04;
    const mvMid = (mv0 + mv1) * 0.5;
    for (const [mu, mv, isThresh] of [
      [-markerU, mv0, true],
      [markerU, mv0, true],
      [-markerU, mvMid, false],
      [markerU, mvMid, false],
      [-markerU, mv1, true],
      [markerU, mv1, true],
    ] as Array<[number, number, boolean]>) {
      f.box(m, mu, 0.013, mv, 0.016, 0.008, 0.016, P.steelDark);
      if (active) {
        f.box(e, mu, 0.021, mv, 0.013, 0.013, 0.013, isThresh ? rgb('#52d896') : rgb('#ffd67a'), { e: isThresh ? 3.25 : 2.72 });
      }
    }
  }

  // Art Deco passenger terminal gallery along +v of hangar + illuminated departure marquee canopy
  const termU1 = Math.max(hangarU0 + 0.14, hangarU1 - 0.06);
  windowedBlock(f, hangarU0 + 0.02, vaultV1 + 0.003, termU1, hangarV1 + 0.04, 0.01, 1, {
    wall: wc(LIME_HI),
    trim: wc(LIME_LO),
    roof: wc(P.flatRoof[0]),
    shop: true,
    awning: wc(P.terracottaDark),
    lit,
    boarded,
    floorH: 0.07,
    blind: [2],
  }, lot.tx * 37 + lot.ty);
  const marqU = (hangarU0 + 0.02 + termU1) * 0.5;
  f.rbox(s, marqU - 0.14, hangarV1 + 0.04, marqU + 0.14, hangarV1 + 0.095, 0.068, 0.014, wc(P.steelDark), { top: wc(LIME_HI) });
  if (active) {
    f.rbox(e, marqU - 0.13, hangarV1 + 0.092, marqU + 0.13, hangarV1 + 0.10, 0.071, 0.009, rgb('#ffdfa0'), { e: 2.62 });
    // Steady warm Art Deco departure-hall clerestory glazing ribbon on terminal +v facade (stays warmly lit all night!)
    const termHalfW = (termU1 - (hangarU0 + 0.02)) * 0.44;
    f.face(e, marqU, hangarV1 + 0.04, 0, 1, -termHalfW, termHalfW, 0.1, 0.126, rgb('#ffdca0'), 2.42, 0.005);
  }

  // 3. Grounded tapered ATC spire with pure-hue cool radar-cyan glass cab (exact coordinates pinned for LandmarksAnim!)
  const atcU = hu - Math.min(0.16, hu * 0.28);
  const atcV = hv - Math.min(0.16, hv * 0.28);
  const tSc = Math.min(1.4, sc);
  f.box(s, atcU, 0.01, atcV, 0.11 * tSc, 0.035, 0.11 * tSc, wc(LIME_HI));
  const shaftH = 0.28 * tSc;
  f.cyl(s, atcU, 0.045, atcV, 0.046 * tSc, shaftH, wc(P.modern[0]), 10, 0.036 * tSc);
  const collarY = 0.045 + shaftH;
  f.cyl(s, atcU, collarY, atcV, 0.038 * tSc, 0.024, wc(P.concrete[2]), 10, 0.062 * tSc);
  const cabY = collarY + 0.024;
  f.cyl(active ? e : g, atcU, cabY, atcV, 0.06 * tSc, 0.052, boarded ? rgb('#232a33') : rgb('#6eb2cc'), 8, 0.068 * tSc, undefined, active ? 3.28 : 0);
  const roofY = cabY + 0.052;
  f.cyl(s, atcU, roofY, atcV, 0.076 * tSc, 0.016, wc(P.concrete[2]), 8, 0.066 * tSc);
  // Offset ATC roof antenna mast & steady ruby red beacon (`3.85`)
  const atcMastU = atcU - 0.042 * tSc;
  const atcMastV = atcV - 0.042 * tSc;
  f.cyl(m, atcMastU, roofY + 0.016, atcMastV, 0.005, 0.055, P.steel, 6, 0.002);
  if (active) f.box(e, atcMastU, roofY + 0.071, atcMastV, 0.02, 0.02, 0.02, BEACON, { e: 3.85 });

  // 4. Grounded steel lattice mooring mast with cross-bracing rings, docking gallery & steady ruby beacon (`3.85`)
  const mastU = -hu + Math.min(0.16, hu * 0.28);
  const mastV = hv - Math.min(0.16, hv * 0.28);
  f.box(s, mastU, 0.013, mastV, 0.075, 0.024, 0.075, wc(CONCRETE));
  const mastH = 0.25 * tSc;
  const mastTop = 0.037 + mastH;
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    emitStrut(f, m, [mastU + du * 0.024, 0.037, mastV + dv * 0.024], [mastU + du * 0.012, mastTop, mastV + dv * 0.012], 0.004, 0.003, P.steel, 4);
  }
  f.cyl(m, mastU, mastTop, mastV, 0.032, 0.014, P.steelDark, 8);
  if (active) f.box(e, mastU, mastTop + 0.014, mastV, 0.02, 0.02, 0.02, BEACON, { e: 3.85 });

  // 5. Near-LOD apron life: parked twin-engine commuter prop aircraft, baggage tow tug & mooring mast brace collars
  detail(f, () => {
    for (const frac of [0.34, 0.68]) {
      const rw = (0.024 - 0.012 * frac) * 2 + 0.006;
      f.box(m, mastU, 0.037 + mastH * frac, mastV, rw, 0.007, rw, P.steelDark);
    }
    if (!boarded && apronV1 - apronV0 > 0.28 && apronU1 - apronU0 > 0.7) {
      // Parked miniature twin-engine commuter aircraft centered cleanly on the landing pad (clear of windsock/ATC/mast)
      const pu = 0.02, pv = padV + 0.01;
      const airCol = wc(rgb('#eef1f4'));
      const accent = lot.civCol;
      // Landing gear struts
      for (const [gu, gv] of [[-0.08, 0], [0.02, -0.05], [0.02, 0.05]]) {
        f.box(m, pu + gu, 0.015, pv + gv, 0.012, 0.028, 0.012, P.steelDark);
      }
      // Streamlined fuselage with ellipsoidal nose/tail cones, flush cockpit wrap & nose taxi light
      f.hcylU(s, pu - 0.13, pu + 0.12, pv, 0.056, 0.027, airCol, 10, false);
      f.ellipsoid(s, pu - 0.13, 0.055, pv, 0.062, 0.026, 0.026, airCol, 10, 6);
      f.ellipsoid(s, pu + 0.12, 0.058, pv, 0.078, 0.025, 0.024, airCol, 10, 6);
      f.box(s, pu - 0.135, 0.061, pv, 0.042, 0.016, 0.042, rgb('#243648'));
      if (active) f.box(e, pu - 0.188, 0.048, pv, 0.009, 0.009, 0.009, rgb('#fff0c4'), { e: 2.75 });
      // Swept main wing + twin propeller engine nacelles, prop discs & crisp red/green wingtip nav lights
      f.box(m, pu - 0.01, 0.048, pv, 0.072, 0.011, 0.34, shade(airCol, 0.94));
      for (const sgn of [-1, 1]) {
        f.hcylU(m, pu - 0.055, pu + 0.015, pv + sgn * 0.078, 0.046, 0.014, P.steelDark, 6);
        f.box(m, pu - 0.061, 0.025, pv + sgn * 0.078, 0.004, 0.042, 0.042, rgb('#2b3038'));
        if (active) f.box(e, pu - 0.01, 0.052, pv + sgn * 0.17, 0.011, 0.011, 0.011, sgn < 0 ? rgb('#ff4238') : rgb('#42e080'), { e: 3.4 });
      }
      f.box(s, pu + 0.145, 0.076, pv, 0.052, 0.078, 0.011, accent);
      f.box(m, pu + 0.14, 0.074, pv, 0.036, 0.009, 0.125, shade(airCol, 0.92));
      // Miniature yellow airport luggage/tow tug parked near the terminal marquee
      const tu = Math.min(apronU1 - 0.24, marqU + 0.16);
      const tv = apronV0 + 0.055;
      f.box(s, tu, 0.015, tv, 0.052, 0.026, 0.034, wc(P.yellow), { top: wc(P.steelDark) });
      f.box(s, tu - 0.062, 0.015, tv, 0.046, 0.022, 0.032, wc(P.steel));
    }
  });
}

function buildSpaceport(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const boarded = abandoned || damaged;
  const active = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const minH = Math.min(hu, hv);
  const sc = Math.min(1.8, minH / 0.5);

  // 1. Concrete launch complex & heavy gravel/concrete crawlerway
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.concrete[1]), 0, 0.014);
  const lu = hu * 0.48, lv = 0.02;
  f.rbox(s, -0.05 * sc, -0.03, lu, 0.07, 0.014, 0.003, wc(P.concrete[3]));

  // 2. VAB high-bay & Mission Control wing (-u, -v quadrant — exact dims pinned for LandmarksAnim tracking dish!)
  const vabU0 = -hu + 0.05;
  const vabU1 = -0.04 * sc;
  const vabV0 = -hv + 0.05;
  const vabV1 = -0.035;
  const vabH = 0.40 * Math.min(1.45, sc);
  plinth(f, vabU0, vabV0, vabU1, vabV1, 0.014, 0.024, wc(P.steelDark), 0.004);
  f.rbox(s, vabU0, vabV0, vabU1, vabV1, 0.014, vabH, wc(P.modern[0]), { top: wc(P.slate) });
  // Muted aerospace accent band + horizontal bay belt
  const accent = wc(mix(civCol, P.slate, 0.55));
  f.rbox(s, vabU0 - 0.004, vabV0 - 0.004, vabU1 + 0.004, vabV1 + 0.004, 0.014 + vabH * 0.76, 0.034, accent);
  f.rbox(s, vabU0 - 0.003, vabV0 - 0.003, vabU1 + 0.003, vabV1 + 0.003, 0.014 + vabH * 0.42, 0.016, wc(P.steelDark));
  // Structural vertical steel piers
  for (let i = 0; i < 3; i++) {
    const pu = vabU0 + 0.04 + (i / 2) * Math.max(0.04, vabU1 - vabU0 - 0.08);
    f.box(s, pu, 0.014, vabV1 + 0.005, 0.016, vabH, 0.01, wc(P.steelDark));
  }
  // Recessed rocket-assembly bay door facing +u toward launch pad
  const bayHw = Math.min(0.11, (vabV1 - vabV0) * 0.3);
  const bayCv = (vabV0 + vabV1) / 2;
  f.face(s, vabU1, bayCv, 1, 0, -bayHw, bayHw, 0.04, 0.014 + vabH * 0.7, rgb('#1a222c'), 0, 0.005);
  if (active) {
    // Warm assembly-bay doorway lintel slit + high-bay inspection window band
    f.face(e, vabU1, bayCv, 1, 0, -bayHw * 0.96, bayHw * 0.96, 0.014 + vabH * 0.708, 0.014 + vabH * 0.734, rgb('#ffdc92'), 2.58, 0.006);
    f.face(e, (vabU0 + vabU1) * 0.5, vabV1, 0, 1, -(vabU1 - vabU0) * 0.36, (vabU1 - vabU0) * 0.36, 0.014 + vabH * 0.85, 0.014 + vabH * 0.91, rgb('#ffdfa0'), 2.38, 0.006);
  }
  f.box(s, (vabU0 + vabU1) / 2, 0.014 + vabH, bayCv, Math.min(0.14, (vabU1 - vabU0) * 0.44), 0.028, Math.min(0.11, (vabV1 - vabV0) * 0.36), wc(P.hvac));
  // 2 steady ruby aviation obstruction beacons (`3.85`) framing opposite VAB roof corners
  const vabRoofY = 0.014 + vabH;
  for (const [bu, bv] of [
    [vabU0 + 0.04, vabV0 + 0.04],
    [vabU1 - 0.04, vabV1 - 0.04],
  ]) {
    f.cyl(m, bu, vabRoofY, bv, 0.005, 0.022, P.steelDark, 6);
    if (active) f.box(e, bu, vabRoofY + 0.022, bv, 0.018, 0.018, 0.018, BEACON, { e: 3.85 });
  }

  // Mission Control wing + grounded Radar Tracking Dish pedestal (exact coords for LandmarksAnim!)
  const mcU1 = Math.max(vabU0 + 0.14, vabU1 - 0.02);
  const mcV1 = Math.min(hv - 0.24, 0.11 * Math.min(1.4, sc));
  const mcTop = windowedBlock(f, vabU0 + 0.01, vabV1 + 0.004, mcU1, mcV1, 0.014, 1, {
    wall: wc(P.modern[1]),
    trim: wc(P.steel),
    roof: wc(P.flatRoof[0]),
    lit,
    boarded,
    floorH: 0.068,
    blind: [2],
  }, lot.tx * 53 + lot.ty);
  const dishU = (vabU0 + 0.01 + mcU1) / 2;
  const dishV = (vabV1 + 0.004 + mcV1) / 2;
  f.cyl(m, dishU, mcTop, dishV, 0.02, 0.036, P.steelDark, 8);
  // Warm panoramic Mission Control observation window facing the launchpad (+u)
  if (active && mcV1 - vabV1 > 0.08) {
    f.face(e, mcU1, (vabV1 + 0.004 + mcV1) * 0.5, 1, 0, -(mcV1 - vabV1) * 0.34, (mcV1 - vabV1) * 0.34, 0.045, 0.086, rgb('#ffdca0'), 2.48, 0.006);
  }

  // 3. Twin cryogenic LOX spheres grounded on 4 steel cradle legs + containment curb & frost-white manifold
  const loxR = Math.min(0.068 * Math.min(1.5, sc), (hu - 0.12) * 0.18, (hv - 0.16) * 0.28);
  const loxV = hv - 0.075 - loxR;
  const loxU1 = -hu + 0.075 + loxR;
  const loxU2 = loxU1 + loxR * 2.35;
  const loxYc = 0.014 + loxR + 0.03;
  for (const cx of [loxU1, loxU2]) {
    if (cx + loxR > -0.02) continue;
    for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      f.box(m, cx + du * loxR * 0.56, 0.014, loxV + dv * loxR * 0.56, 0.012, loxR + 0.03, 0.012, P.steelDark);
    }
    f.cyl(m, cx, 0.014 + loxR * 0.38, loxV, loxR * 0.85, 0.012, P.steel, 10);
    f.ellipsoid(s, cx, loxYc, loxV, loxR, loxR * 0.96, loxR, wc(P.white), 10, 6);
  }
  const padW = Math.min(0.36, hu * 0.72);
  const padTop = 0.072;
  // Continuous frost-white LOX cryogenic feed line with 90° L-bend & concrete elbow thrust-block entering the launch mount
  const pipeEnd = Math.max(loxU1 + 0.06, lu - padW * 0.34);
  f.hcylU(m, loxU1, pipeEnd, loxV, 0.028, 0.011, wc(P.steel), 6);
  f.box(s, (loxU1 + pipeEnd) / 2, 0.014, loxV, 0.02, 0.016, 0.024, wc(CONCRETE));
  f.box(s, pipeEnd, 0.014, loxV, 0.032, 0.028, 0.032, wc(CONCRETE));
  if (loxV > lv + padW * 0.44 + 0.02) {
    f.hcylV(m, lv + padW * 0.44, loxV, pipeEnd, 0.028, 0.011, wc(P.steel), 6);
  }

  // 4. Launch mount, angled concrete blast-deflector trenches & multi-tier red umbilical tower (+u)
  //    (Swing umbilical arm & multi-stage orbital rocket + SRB boosters animate dynamically in `dynamic/landmarksAnim.ts`)
  f.box(s, lu, 0.014, lv, padW, 0.058, padW, wc(P.concrete[3]));
  f.box(s, lu, padTop, lv, padW * 0.54, 0.008, padW * 0.54, P.steelDark);
  // 3 steady launch-mount corner deck uplight pods (outside detail() for dramatic rocket night silhouette, clear of umbilical!)
  for (const [su, sv] of [[1, -1], [1, 1], [-1, 1]]) {
    const du = lu + su * padW * 0.4, dv = lv + sv * padW * 0.4;
    f.box(m, du, padTop, dv, 0.022, 0.01, 0.022, P.steelDark);
    if (active) f.box(e, du, padTop + 0.01, dv, 0.018, 0.008, 0.018, rgb('#fff0c4'), { e: 2.72 });
  }
  // Twin concrete flame-trench exhaust blast chutes flanking the launch mount
  for (const sgn of [-1, 1]) {
    const chV = lv + sgn * (padW * 0.5 + 0.045);
    if (Math.abs(chV) + 0.04 < hv - 0.04) {
      f.box(s, lu, 0.014, chV, padW * 0.42, 0.026, 0.088, wc(P.concrete[2]), { top: rgb('#2b3036') });
      f.box(s, lu - padW * 0.22, 0.014, chV, 0.02, 0.036, 0.09, wc(P.concrete[3]));
      f.box(s, lu + padW * 0.22, 0.014, chV, 0.02, 0.036, 0.09, wc(P.concrete[3]));
    }
  }

  // Multi-tier red steel umbilical truss tower with interior elevator shaft & warm work-deck lights (tiers 1, 3, 5)
  const tu = lu - padW * 0.34, tv = lv - padW * 0.24;
  const rSc = Math.min(1.4, sc);
  const towerH = 0.62 * rSc;
  for (const [du, dv] of [[-0.024, -0.024], [0.024, -0.024], [-0.024, 0.024], [0.024, 0.024]]) {
    f.box(m, tu + du, padTop, tv + dv, 0.01, towerH, 0.01, P.red);
  }
  f.box(m, tu, padTop, tv, 0.024, towerH - 0.02, 0.024, wc(P.steelDark));
  for (let k = 1; k <= 5; k++) {
    const cy = padTop + (k / 5) * towerH - 0.007;
    f.box(m, tu, cy, tv, 0.068, 0.012, 0.068, shade(P.red, 0.88));
    if (active && (k === 1 || k === 3 || k === 5)) {
      f.box(e, tu, cy + 0.012, tv + 0.028, 0.032, 0.01, 0.012, rgb('#ffe29c'), { e: 2.62 });
    }
  }
  // Grounded lightning rod mast & steady ruby aviation beacon (`3.85`)
  const mastTop = padTop + towerH + 0.05;
  f.cyl(m, tu, padTop + towerH, tv, 0.005, 0.05, P.steel, 5, 0.002);
  if (active) f.box(e, tu, mastTop, tv, 0.022, 0.022, 0.022, BEACON, { e: 3.85 });

  // 5. Near-LOD launch complex craft: 4 hoisted lightning-protection floodlight masts, VAB wind-bracing & crawler-transporter
  detail(f, () => {
    const ltH = 0.44 * rSc;
    const ltOff = padW * 0.68;
    for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const mu = Math.max(-hu + 0.06, Math.min(hu - 0.06, lu + su * ltOff));
      const mv = Math.max(-hv + 0.06, Math.min(hv - 0.06, lv + sv * ltOff));
      if (Math.hypot(mu - lu, mv - lv) < padW * 0.56) continue;
      f.box(s, mu, 0.014, mv, 0.028, 0.016, 0.028, wc(P.concrete[2]));
      f.cyl(m, mu, 0.03, mv, 0.007, ltH, P.steel, 6, 0.003);
      const hoodY = 0.03 + ltH * 0.82;
      f.box(m, mu, hoodY, mv, 0.032, 0.008, 0.018, P.steelDark);
      if (active) {
        f.box(e, mu, hoodY + 0.008, mv, 0.026, 0.014, 0.016, rgb('#fff4d0'), { e: 2.86 });
      }
    }
    // Hazard stripes framing the launch pad + cryogenic pressure vent stack
    f.box(s, lu - padW * 0.5 - 0.02, 0.014, lv, 0.016, 0.005, padW * 0.72, wc(P.yellow));
    f.cyl(m, loxU1 - loxR * 0.7, 0.014, loxV - loxR * 0.85, 0.008, 0.14, wc(P.white), 6);
    // Miniature yellow support crawler-transporter parked along the crawlerway
    if (!boarded && hu >= 0.85) {
      const cu = (vabU1 + lu - padW * 0.5) * 0.5;
      f.box(s, cu, 0.017, lv + 0.02, 0.12, 0.014, 0.088, rgb('#25282e'));
      f.box(m, cu, 0.031, lv + 0.02, 0.105, 0.016, 0.078, wc(P.yellow), { top: wc(P.steel) });
    }
  });
}

export const LANDMARK_BUILDERS: Record<LandmarkStructureType, (lot: Lot) => void> = {
  grand_central: keepColours(buildGrandCentral),
  cargo_seaport: keepColours(buildCargoSeaport),
  // Age III (modern / astral look, era 4+) stadiums are the open-sided oval; Age II keeps the classical travertine bowl
  stadium: keepColours((lot) => (lot.era >= 4 ? buildModernStadium(lot) : buildStadium(lot))),
  opera_house: keepColours(buildOperaHouse),
  botanical_dome: keepColours(buildBotanicalDome),
  airdock: keepColours(buildAirdock),
  spaceport: keepColours(buildSpaceport),
  lighthouse: keepColours(buildLighthouse),
  cathedral: keepColours(buildCathedral),
  observation_tower: keepColours(buildObservationTower),
};
