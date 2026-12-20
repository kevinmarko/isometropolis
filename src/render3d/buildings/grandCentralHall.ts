/**
 * 3D builder for `grand_central_hall` (3×3 Regional Multi-Modal Hall & 4×4 Continental Megahub).
 * Unifies:
 *  - High-Speed Bullet Rail (Shinkansen / TGV) elevated deck at `HIGHWAY_DECK_H` (`0.58`) with cobalt-and-glass canopy
 *  - Standard surface Rail / El-Rail through-shed arches
 *  - Corner Subway stairhead portals
 *  - Front Tram & Bus sheltered transfer arcade with glowing Beaux-Arts facade, golden clock dial & twin cupola domes
 */
import { HIGHWAY_DECK_H } from '../coords3d.ts';
import { rgb, type RGB } from '../geoKit.ts';
import {
  P,
  band,
  bench,
  clockFace,
  detail,
  domeOnDrum,
  lampPost,
  pad,
  weatherCol,
  type Lot,
} from './kit.ts';
import { LIME_HI, TEAL, TEAL_DARK, archFace } from './heroKit.ts';
import { emitLotRailSegment } from './industrial.ts';
import { resolveStationElevationMode, type BuildingRot } from '../../sim/stationAlignment.ts';
import { floodlights } from './landmarks.ts';

export type GrandCentralHallStructureType = 'grand_central_hall';

const COBALT = rgb('#0284c7');
const COBALT_LIGHT = rgb('#38bdf8');
const CHROME = rgb('#cbd5e1');
const SLATE = rgb('#334155');
const GLASS_WARM = rgb('#ffe19c');
const GLASS_COOL = rgb('#8dc2de');
const SUBWAY_EMERALD = rgb('#10b981');

export function buildGrandCentralHall(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, w } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const e = f.b.e;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const is4x4 = w >= 4;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const mode = resolveStationElevationMode(
    lot.tiles,
    lot.tx,
    lot.ty,
    lot.w,
    lot.h,
    f.rot as BuildingRot
  );

  const limestone = wc(LIME_HI);
  const trim = wc(rgb('#e9e0ca'));
  const copper = wc(TEAL);
  const copperDark = wc(TEAL_DARK);
  const gold = wc(P.gold);
  const ballastCol = wc(P.gravel);
  const tieCol = wc(P.timber);

  floodlights(lot, f, hu, hv, 0.018, is4x4 ? 7 : 5);

  // Full limestone & granite multi-modal transfer apron (`y = 0 .. 0.016`)
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[1]), 0, 0.016);

  const u0 = -hu + 0.08;
  const u1 = hu - 0.08;
  const shedV0 = -hv + 0.06;
  const shedV1 = is4x4 ? 0.08 : 0.04;
  const headV0 = shedV1 + 0.05;
  const headV1 = hv - 0.22;

  // 1. Rear Trainsheds (-v half): dual-level rail & HSR viaduct core at exact `HIGHWAY_DECK_H = 0.58`
  const shedCount = is4x4 ? 4 : 3;
  const shedSpan = (shedV1 - shedV0) / shedCount;
  const deckY = HIGHWAY_DECK_H;
  const deckBot = deckY - 0.040;

  // Ground-level rail tracks running cleanly along ±U across the lower trainshed hall
  for (let wIdx = 0; wIdx <= shedCount; wIdx++) {
    const wv = shedV0 + wIdx * shedSpan;
    f.rbox(s, u0, wv - 0.022, u1, wv + 0.022, 0.016, deckBot - 0.016, wc(P.limestone[2]));
  }
  for (let i = 0; i < shedCount; i++) {
    const svm = shedV0 + (i + 0.5) * shedSpan;
    emitLotRailSegment(f, -hu, svm, hu, svm, 0.016, {
      ballastCol,
      tieCol,
      ballastHalfW: Math.min(0.095, shedSpan * 0.28),
    });
  }

  // Elevated Shinkansen / HSR & El-Rail deck spanning `HIGHWAY_DECK_H` (`0.58`) with cobalt acoustic side barriers
  f.rbox(s, -hu + 0.005, shedV0, hu - 0.005, shedV1, deckBot, deckY - deckBot, wc(P.limestone[3]), {
    top: wc(P.concrete[1]),
  });
  for (let i = 0; i < shedCount; i++) {
    const sv0 = shedV0 + i * shedSpan + 0.014;
    const sv1 = sv0 + shedSpan - 0.028;
    const svm = (sv0 + sv1) * 0.5;
    const vaultY = deckY + 0.056;
    const rise = Math.min(0.24, shedSpan * 0.65);

    emitLotRailSegment(f, -hu, svm, hu, svm, deckY, {
      headY: deckY + 0.056,
      ballastCol,
      tieCol,
      ballastHalfW: Math.min(0.09, shedSpan * 0.27),
    });

    // Upper platform islands + HSR cobalt stripe edges (`0.58 .. 0.636`)
    const pEdge = Math.min(0.052, shedSpan * 0.16);
    f.rbox(s, u0 + 0.02, sv0, u1 - 0.02, sv0 + pEdge, deckY, 0.056, wc(P.concrete[2]));
    f.rbox(s, u0 + 0.02, sv1 - pEdge, u1 - 0.02, sv1, deckY, 0.056, wc(P.concrete[2]));
    f.box(m, 0, deckY + 0.060, sv0 + pEdge * 0.5, u1 - u0 - 0.06, 0.008, 0.014, COBALT);
    f.box(m, 0, deckY + 0.060, sv1 - pEdge * 0.5, u1 - u0 - 0.06, 0.008, 0.014, COBALT);

    if (on) {
      archFace(f, e, u1, svm, 1, 0, 0, shedSpan * 0.36, vaultY + 0.02, vaultY + rise * 0.9, GLASS_WARM, 0.72, 0.006);
      archFace(f, e, u0, svm, -1, 0, 0, shedSpan * 0.36, vaultY + 0.02, vaultY + rise * 0.9, GLASS_WARM, 0.72, 0.006);
      f.rbox(e, u0 + 0.06, svm - 0.016, u1 - 0.06, svm + 0.016, vaultY + rise - 0.004, 0.012, GLASS_WARM, { e: 0.75 });
    }
    f.barrelU(
      g,
      u0,
      u1,
      sv0,
      sv1,
      vaultY,
      rise,
      boarded ? rgb('#232a33') : wc(rgb('#a8c7d8')),
      12,
      0,
      boarded ? wc(P.steelDark) : wc(CHROME)
    );
    const ribs = is4x4 ? 6 : 4;
    for (let k = 0; k <= ribs; k++) {
      const ru = u0 + (k / ribs) * (u1 - u0);
      f.barrelU(m, ru - 0.016, ru + 0.016, sv0 - 0.003, sv1 + 0.003, vaultY, rise + 0.008, wc(SLATE), 10);
    }
  }

  // 2. Monumental Front Beaux-Arts / Neo-Moderne Grand Concourse (`+v` half)
  const headH = is4x4 ? 0.68 : 0.56;
  const headW = u1 - u0;
  f.rbox(s, u0, headV0, u1, headV1, 0.016, headH, limestone, { top: copperDark });
  band(f, u0, headV0, u1, headV1, 0.016 + headH * 0.42, 0.024, 0.010, trim);
  band(f, u0, headV0, u1, headV1, 0.016 + headH - 0.045, 0.036, 0.014, trim);

  const bays = is4x4 ? 7 : 5;
  for (let i = 0; i < bays; i++) {
    const tc = u0 + ((i + 0.5) / bays) * headW;
    const hw = (headW / bays) * 0.34;
    archFace(f, s, tc, headV1, 0, 1, 0, hw + 0.014, 0.12, headH - 0.06, trim, 0, 0.0035);
    archFace(
      f,
      on ? e : g,
      tc,
      headV1,
      0,
      1,
      0,
      hw,
      0.135,
      headH - 0.075,
      on ? GLASS_WARM : boarded ? rgb('#232a33') : GLASS_COOL,
      on ? 0.21 : 0,
      0.006
    );
    archFace(
      f,
      on ? e : s,
      tc,
      headV1,
      0,
      1,
      0,
      hw * 0.68,
      0.024,
      0.11,
      on ? rgb('#ffd380') : rgb('#2a2f36'),
      on ? 0.92 : 0,
      0.006
    );
  }

  // Grand vaulted concourse dome / roof over the front headhouse
  const roofY = 0.016 + headH;
  f.rbox(s, u0 + 0.04, headV0 + 0.04, u1 - 0.04, headV1 - 0.04, roofY, 0.08, copper);
  f.rbox(m, u0 + 0.06, headV0 + 0.06, u1 - 0.06, headV1 - 0.06, roofY + 0.08, 0.012, gold);

  const domeV = (headV0 + headV1) * 0.5;
  if (is4x4) {
    // Continental Megahub centerpiece glazed dome + twin flank cupolas
    domeOnDrum(f, 0, domeV, roofY + 0.07, 0.28, 0.18, limestone, copper, true, boarded ? 0 : lit);
    domeOnDrum(f, u0 + 0.45, domeV, roofY + 0.06, 0.13, 0.10, limestone, copper, true, boarded ? 0 : lit);
    domeOnDrum(f, u1 - 0.45, domeV, roofY + 0.06, 0.13, 0.10, limestone, copper, true, boarded ? 0 : lit);
  } else {
    domeOnDrum(f, 0, domeV, roofY + 0.06, 0.21, 0.14, limestone, copper, true, boarded ? 0 : lit);
  }

  // Central facade clock pediment + twin corner pavilions
  const clockY = roofY + 0.02;
  f.rbox(s, -0.16, headV1 - 0.04, 0.16, headV1 + 0.016, roofY - 0.04, 0.18, trim);
  clockFace(f, 0, headV1 + 0.022, 0, 1, clockY, is4x4 ? 0.072 : 0.058, on);

  // 3. Front Plaza Integrated Subway Kiosks & Bus/Tram Transfer Canopy (along +hv street curb)
  const plazaV = hv - 0.11;
  // Twin corner subway stair portals (clearly marked with emerald M totem bars)
  for (const sx of [u0 + 0.12, u1 - 0.12]) {
    f.rbox(m, sx - 0.09, plazaV - 0.07, sx + 0.09, plazaV + 0.07, 0.016, 0.09, wc(P.steelDark));
    f.rbox(m, sx - 0.11, plazaV - 0.085, sx + 0.11, plazaV + 0.085, 0.108, 0.018, COBALT);
    if (on) {
      f.box(e, sx, 0.112, plazaV + 0.088, 0.14, 0.018, 0.01, SUBWAY_EMERALD, { e: 1.4 });
    }
  }

  // Front HSR/Tram/Bus sleek shelter marquee between the subway portals
  f.rbox(m, -hu * 0.42, plazaV - 0.06, hu * 0.42, plazaV + 0.06, 0.115, 0.018, wc(CHROME));
  for (const postU of [-hu * 0.36, 0, hu * 0.36]) {
    f.box(m, postU, 0.016, plazaV, 0.024, 0.10, 0.024, wc(SLATE));
  }
  if (on) {
    f.box(e, 0, 0.136, plazaV + 0.064, hu * 0.72, 0.012, 0.008, COBALT_LIGHT, { e: 1.45 });
  }

  detail(f, () => {
    for (const bu of [-hu * 0.25, 0, hu * 0.25]) {
      bench(f, bu, plazaV, true, 0.018);
    }
    lampPost(f, -hu * 0.55, plazaV + 0.06, 0.016, 0.14, on);
    lampPost(f, hu * 0.55, plazaV + 0.06, 0.016, 0.14, on);
    if (on && mode !== 'ground') {
      f.box(e, u1 - 0.04, deckY + 0.24, shedV0 + 0.06, 0.024, 0.024, 0.024, COBALT_LIGHT, { e: 2.6 });
    }
  });
}

export const GRAND_CENTRAL_HALL_BUILDERS = {
  grand_central_hall: buildGrandCentralHall,
};
