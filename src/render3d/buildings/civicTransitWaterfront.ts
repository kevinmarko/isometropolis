/** Transit stations, portals, depots, docks, ferry terminals, and marinas. */
/**
 * Civic, transit, military, faith, culture & ruins 3D generators (22 types).
 * Upgraded to AD2/AD4 warm limestone/cream/brick/terracotta/slate PBR grammar.
 */
import { HIGHWAY_DECK_H } from '../coords3d.ts';
import { RAIL_GAUGE_HALF, RAIL_RAIL_HALF_W, RAIL_RAIL_HEIGHT } from '../roads/railGeom.ts';
import {
  type BuildingRot,
  elevatedRoadWorldSides,
  hasAdjacentElevatedRoad,
  resolveStationElevationMode,
} from '../../sim/stationAlignment.ts';
import {
  emitElevatedSkybridgeStubs,
  emitLotRailSegment,
  propBollards,
  propStripes,
} from './industrial.ts';
import {
  ELEV_UNIT,
  FLOOR_H,
  MARGIN,
  P,
  Lot,
  RGB,
  WIN_DAY,
  bench,
  clockFace,
  detail,
  flagPole,
  hash01,
  lampPost,
  localSides,
  orientedFrame,
  pad,
  rgb,
  shade,
  weatherCol,
  windowRows,
  windowedBlock,
  WATER_Y,
} from './kit.ts';
import {
  TEAL,
  archFace,
  awning,
  cargoCrates,
  cornice,
  mooringBollard,
  pierPilings,
  pitchedRoof,
  plinth,
  seawallCoping,
  waterfrontGangway,
} from './heroKit.ts';
import { CIV, marinaReach, parasol, smallBoat, type SmallBoatKind, paint } from './civicKit.ts';
import { buildFerryPavilionVariant, buildMarinaClubhouseVariant, ferryStyleIndex, marinaStyleIndex } from './waterfrontParkStyles.ts';


import {
  SLATE_ROOF,
  SLATE_DEEP,
  GLASS_VAULT,
  DARK_RECESS,
  WARM_GLOW,
  WARM_LAMP,
  CREAM_SIGN,
  ROAD_YELLOW,
  ridgeChimney,
  propWheels,
  propBikeRack,
  propRailing,
  propNotice,
  propBin,
  propSignal,
  propLifebuoy,
} from './civicProps.ts';

export function buildTransitPortal(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const mode = resolveStationElevationMode(
    lot.tiles,
    lot.tx,
    lot.ty,
    lot.w,
    lot.h,
    f.rot as BuildingRot
  );

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);

  const conc = wc(P.concrete[2]);
  const lime = wc(P.limestone[2]);

  if (mode === 'elevated') {
    // Viaduct-to-Subway Elevated Portal: receives el_rail flush at +hv (HIGHWAY_DECK_H = 0.58)
    // and descends via an inclined concrete/ballast trough into a tall arched tunnel portal toward -hv.
    const abutV0 = hv - 0.12;
    const abutV1 = hv - 0.004;
    const portalV = -0.04;
    const lowDeckY = 0.21;

    // 1. Earthen/stone cut-and-cover tunnel box backing the portal toward -hv (`subwayTunnel`)
    f.rbox(s, -hu + 0.04, -hv + 0.03, hu - 0.04, portalV, 0.01, 0.47, shade(conc, 0.9), {
      top: wc(P.lawn),
    });
    plinth(f, -hu + 0.04, -hv + 0.03, hu - 0.04, portalV, 0.48, 0.018, lime, 0.005);
    f.box(s, -0.11, 0.498, -0.22, 0.14, 0.038, 0.11, conc); // ventilation louver house

    // 2. Monumental dressed concrete/limestone portal headwall (`v = -0.04 .. 0.04`)
    f.rbox(s, -hu + 0.05, portalV, hu - 0.05, 0.04, 0.01, 0.53, conc);
    plinth(f, -hu + 0.05, portalV, hu - 0.05, 0.04, 0.54, 0.02, lime, 0.008);

    // Tall arched portal surround + dark tunnel bore receiving the descending rails
    archFace(f, s, 0, 0.04, 0, 1, 0, 0.18, 0.17, 0.485, lime, 0, 0.004);
    archFace(f, s, 0, 0.04, 0, 1, 0, 0.148, 0.17, 0.46, DARK_RECESS, 0, 0.008);
    f.box(s, 0, 0.468, 0.046, 0.044, 0.036, 0.014, shade(lime, 1.06));
    f.rbox(m, -0.15, 0.04, 0.15, 0.058, 0.495, 0.022, P.steelDark);
    if (on) {
      f.face(f.b.e, 0, 0.058, 0, 1, -0.11, 0.11, 0.50, 0.512, WARM_GLOW, 0.92, 0.002);
    }

    // 3. Viaduct abutment collar at +hv (`y = 0.01 .. HIGHWAY_DECK_H = 0.58`) + flanking cheek walls
    f.rbox(s, -0.22, abutV0, 0.22, abutV1, 0.01, HIGHWAY_DECK_H - 0.01, lime, {
      top: wc(P.concrete[1]),
    });
    emitLotRailSegment(f, 0, abutV0, 0, hv, HIGHWAY_DECK_H, {
      headY: HIGHWAY_DECK_H + 0.054,
      ballastCol: wc(P.gravel),
      tieCol: wc(P.timber),
      sleepers: false,
    });

    // Stepped retaining cheek walls enclosing the inclined trough (`v = 0.04 .. abutV0`)
    for (const side of [-1, 1]) {
      const wu0 = side < 0 ? -0.265 : 0.185;
      const wu1 = side < 0 ? -0.185 : 0.265;
      f.rbox(s, wu0, 0.04, wu1, abutV1, 0.01, HIGHWAY_DECK_H + 0.035, shade(conc, 0.94), {
        top: lime,
      });
    }

    // 4. Sloped concrete ramp slab, ballast bed & twin inclined steel rails (`0.04 .. abutV0`)
    const rw = 0.182;
    f.quad(
      s,
      [-rw, lowDeckY, 0.03],
      [rw, lowDeckY, 0.03],
      [rw, HIGHWAY_DECK_H, abutV0],
      [-rw, HIGHWAY_DECK_H, abutV0],
      wc(P.gravel)
    );
    f.rbox(s, -rw, 0.04, rw, abutV0, 0.01, lowDeckY - 0.01, shade(conc, 0.86));

    const rHighY = HIGHWAY_DECK_H + 0.054;
    const rLowY = lowDeckY + 0.054;
    for (const rSide of [-1, 1]) {
      const ru0 = rSide * RAIL_GAUGE_HALF - RAIL_RAIL_HALF_W;
      const ru1 = rSide * RAIL_GAUGE_HALF + RAIL_RAIL_HALF_W;
      f.quad(
        m,
        [ru0, rLowY, 0.02],
        [ru1, rLowY, 0.02],
        [ru1, rHighY, abutV0],
        [ru0, rHighY, abutV0],
        P.steel
      );
      f.quad(
        m,
        [ru1, rLowY - RAIL_RAIL_HEIGHT, 0.02],
        [ru1, rHighY - RAIL_RAIL_HEIGHT, abutV0],
        [ru1, rHighY, abutV0],
        [ru1, rLowY, 0.02],
        P.steelDark
      );
      f.quad(
        m,
        [ru0, rHighY - RAIL_RAIL_HEIGHT, abutV0],
        [ru0, rLowY - RAIL_RAIL_HEIGHT, 0.02],
        [ru0, rLowY, 0.02],
        [ru0, rHighY, abutV0],
        P.steelDark
      );
    }

    // Asymmetric wayside traction substation cabinet on +u
    f.rbox(m, 0.285, 0.12, 0.395, 0.28, 0.01, 0.11, P.steelDark, { top: lime });
    if (!boarded) {
      lampPost(f, -0.33, hv - 0.07, 0.01, 0.09, on);
    }
    detail(f, () => {
      propSignal(f, 0.34, 0.34, 0.01);
      propStripes(f, 0.34, 0.28, 0, 1, -0.045, 0.045, 0.06, 0.085);
    });
    return;
  }

  // Ground-mode surface rail-to-subway portal
  // Grassed earthen embankment berm backing the portal headwall
  f.rbox(s, -hu + 0.03, -hv + 0.03, hu - 0.03, 0.0, 0.01, 0.2, wc(P.lawnDark), { top: wc(P.lawn) });
  f.box(s, -0.06, 0.21, -0.14, 0.14, 0.035, 0.1, conc); // ventilation louver bulkhead
  // Wayside relay cabinet on +u (distinct centroid across all 4 rotations)
  f.rbox(m, 0.25, -0.18, 0.35, -0.07, 0.02, 0.24, P.steelDark, { top: lime });

  // Dressed concrete/limestone retaining headwall + stepped wingwalls with coping
  f.rbox(s, -hu + 0.05, -0.02, hu - 0.05, 0.07, 0.01, 0.23, conc);
  plinth(f, -hu + 0.05, -0.02, hu - 0.05, 0.07, 0.24, 0.018, lime, 0.008);
  f.rbox(s, -hu + 0.05, 0.07, -0.21, hv - 0.07, 0.01, 0.14, shade(conc, 0.94));
  f.rbox(s, 0.21, 0.07, hu - 0.05, hv - 0.07, 0.01, 0.14, shade(conc, 0.94));
  plinth(f, -hu + 0.05, 0.07, -0.21, hv - 0.07, 0.15, 0.015, lime, 0.005);
  plinth(f, 0.21, 0.07, hu - 0.05, hv - 0.07, 0.15, 0.015, lime, 0.005);

  // Arched tunnel portal surround + keystone + dark arched bore + warm guide strip
  archFace(f, s, 0, 0.07, 0, 1, 0, 0.175, 0.01, 0.195, lime, 0, 0.004);
  archFace(f, s, 0, 0.07, 0, 1, 0, 0.142, 0.01, 0.175, DARK_RECESS, 0, 0.008);
  f.box(s, 0, 0.178, 0.076, 0.042, 0.034, 0.014, shade(lime, 1.06));
  // Overhead signal housing (always present; warm amber when lit, never cyan)
  f.rbox(m, -0.15, 0.07, 0.15, 0.088, 0.202, 0.022, P.steelDark);
  if (on) {
    f.face(f.b.e, 0, 0.088, 0, 1, -0.11, 0.11, 0.207, 0.219, WARM_GLOW, 0.9, 0.002);
    f.face(f.b.e, 0, 0.07, 0, 1, -0.11, 0.11, 0.068, 0.082, WARM_GLOW, 0.75, 0.0095);
  }

  // Standard-gauge rail apron (`0.06 .. +hv`, railhead at `0.062` flush to `+hv`)
  emitLotRailSegment(f, 0, 0.06, 0, hv, 0.01, {
    ballastCol: wc(P.gravel),
    tieCol: wc(P.timber),
    ballastHalfW: 0.115,
  });
  if (!boarded) {
    lampPost(f, -0.26, hv - 0.06, 0.01, 0.085, on);
    lampPost(f, 0.26, hv - 0.06, 0.01, 0.085, on);
  }
  detail(f, () => {
    // Ground-level portal only (the viaduct version returns above): signal, warning stripes and cabinet door
    propSignal(f, -0.16, hv - 0.1, 0.01);
    for (const side of [-1, 1]) propStripes(f, side * 0.25, hv - 0.07, 0, 1, -0.03, 0.03, 0.112, 0.138);
    f.face(s, 0.3, -0.07, 0, 1, -0.03, 0.03, 0.2, 0.25, ROAD_YELLOW, 0, 0.002);
  });
}

export function buildTransitDepot(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 121 + lot.ty;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.15;
  const wall = wc(P.bricks[2]);
  const stone = wc(P.limestone[2]);
  const h = FLOOR_H * 1.9;

  plinth(f, u0, v0, u1, v1, 0.008, 0.026, stone, 0.005);
  f.rbox(s, u0, v0, u1, v1, 0.008, h, wall);
  cornice(f, u0, v0, u1, v1, 0.008 + h - 0.028, stone, 0.014, 0.024);

  // Side & rear windows above plinth
  const ys = [0.065, 0.175];
  for (const d of [1, 2, 3]) {
    const w = d === 2 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, ys, seed + d * 7, {
      bays: Math.max(2, Math.round(w / 0.16)),
      winH: FLOOR_H * 0.56,
      lit: boarded ? 0 : lit,
      sill: stone,
    });
  }

  // Twin backlit sky-crystal barrel skylight vaults (soft translucent `2.11` interior glow + non-emissive dark steel end lunettes!)
  const midU = (u0 + u1) / 2;
  const on = lit > 0 && !boarded;
  const vaultCol = boarded ? rgb('#363e46') : rgb('#a8c8d4');
  for (const [vu0, vu1] of [[u0, midU - 0.01], [midU + 0.01, u1]]) {
    f.barrelV(on ? f.b.e : s, vu0, vu1, v0 + 0.012, v1 - 0.012, 0.008 + h, 0.09, vaultCol, 10, on ? 2.11 : 0);
    // Non-emissive solid iron end lunettes at v0 & v1 + intermediate structural ribs
    f.barrelV(m, vu0 - 0.002, vu1 + 0.002, v0, v0 + 0.012, 0.008 + h + 0.002, 0.092, P.steelDark, 10, 0, wc(P.steelDark));
    f.barrelV(m, vu0 - 0.002, vu1 + 0.002, v1 - 0.012, v1, 0.008 + h + 0.002, 0.092, P.steelDark, 10, 0, wc(P.steelDark));
    for (const frac of [0.33, 0.67]) {
      const rv = v0 + frac * (v1 - v0);
      f.barrelV(m, vu0 - 0.002, vu1 + 0.002, rv - 0.007, rv + 0.007, 0.008 + h + 0.002, 0.092, P.steelDark, 10);
    }
    // Arched limestone bay portals + recessed roll-up doors + steel canopy awning + warm bay soffit lights
    const cu = (vu0 + vu1) / 2;
    const hw = Math.min(0.11, (vu1 - vu0) * 0.34);
    archFace(f, s, cu, v1, 0, 1, 0, hw + 0.015, 0.008, 0.155, stone, 0, 0.004);
    archFace(f, s, cu, v1, 0, 1, 0, hw, 0.008, 0.14, P.steelDark, 0, 0.007);
    awning(f, 0, vu0 + 0.02, vu1 - 0.02, v1, 0.165, 0.055, wc(SLATE_DEEP), 0.02);
    if (on) f.box(f.b.e, cu, 0.155, v1 + 0.024, hw * 1.2, 0.007, 0.012, WARM_LAMP, { e: 2.62 });
  }

  // Forecourt passenger island + glazed shelter (non-emissive top + warm under-canopy light) + departure totem + transit coach
  const islV0 = hv - 0.11, islV1 = hv - 0.03;
  pad(f, u0, islV0, 0.02, islV1, wc(P.paving), 0.008, 0.008);
  f.box(m, u0 + 0.06, 0.016, (islV0 + islV1) / 2, 0.008, 0.065, 0.008, P.steelDark);
  f.box(m, u0 + 0.18, 0.016, (islV0 + islV1) / 2, 0.008, 0.065, 0.008, P.steelDark);
  f.rbox(s, u0 + 0.04, islV0 + 0.01, u0 + 0.2, islV1 - 0.01, 0.081, 0.008, wc(P.steelDark), { top: wc(rgb('#9ab4c0')) });
  if (on) f.rbox(f.b.e, u0 + 0.055, islV0 + 0.02, u0 + 0.185, islV1 - 0.02, 0.076, 0.004, rgb('#ffe6a8'), { e: 2.48 });
  if (!boarded) {
    bench(f, u0 + 0.12, (islV0 + islV1) / 2, true, 0.016);
    lampPost(f, -0.02, (islV0 + islV1) / 2, 0.016, 0.085, lit > 0);
    // Steady illuminated bus departure schedule totem (`2.68`) & painted bay lane markings
    detail(f, () => {
      f.box(m, u0 + 0.21, 0.016, (islV0 + islV1) / 2, 0.014, 0.072, 0.024, P.steelDark);
      if (on) f.box(f.b.e, u0 + 0.218, 0.046, (islV0 + islV1) / 2, 0.005, 0.032, 0.018, WARM_LAMP, { e: 2.68 });
      f.flat(s, 0.08, v1 + 0.02, 0.1, hv - 0.03, 0.01, rgb('#e2b23a'));
    });
    // Detailed parked transit coach (roof HVAC pod, illuminated amber destination sign, windshield & wheels)
    f.box(m, u1 - 0.11, 0.014, hv - 0.075, 0.14, 0.036, 0.044, civCol, { top: P.white });
    f.box(f.b.g, u1 - 0.11, 0.034, hv - 0.075, 0.118, 0.012, 0.046, WIN_DAY);
    detail(f, () => {
      f.box(s, u1 - 0.11, 0.05, hv - 0.075, 0.055, 0.008, 0.03, wc(P.hvac));
      if (on) f.box(f.b.e, u1 - 0.181, 0.04, hv - 0.075, 0.004, 0.008, 0.028, rgb('#ffd87a'), { e: 2.66 });
    });
  }
  emitElevatedSkybridgeStubs(lot, { includeElRail: true, baseY: 0.008, towerAlign: 'pos' });
  detail(f, () => {
    // Route sign between the bay doors, diesel pump with guard posts, and wheels on the waiting coach
    f.face(s, midU, v1, 0, 1, -0.022, 0.022, 0.07, 0.125, civCol, 0, 0.012);
    f.face(s, midU, v1, 0, 1, -0.015, 0.015, 0.09, 0.104, P.white, 0, 0.015);
    if (boarded) return;
    propWheels(f, u1 - 0.11, hv - 0.075, 0.008, 0.042, 0.021);
    f.box(s, 0.17, 0.008, hv - 0.058, 0.024, 0.052, 0.018, P.red, { top: P.white });
    f.face(s, 0.17, hv - 0.049, 0, 1, -0.007, 0.007, 0.036, 0.052, WIN_DAY, 0, 0.0015);
    propBollards(f, [[0.14, hv - 0.05], [0.2, hv - 0.05]], 0.008, wc(P.steelDark));
    propBin(f, u0 + 0.025, hv - 0.07, 0.016);
  });
}

export function buildMetroStation(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Elevated station plaza with true open stairwell cutout (deckY = 0.028); scales gently on 2x2..4x4 plazas
  const deckY = 0.028;
  const swU = hu >= 0.9 ? Math.min(0.42, hu * 0.34) : Math.min(0.2, hu * 0.36);
  const pitV0 = hv >= 0.9 ? -0.28 : -0.19;
  const pitV1 = hv >= 0.9 ? 0.24 : 0.165;
  const pavCol = wc(P.paving);
  const lime = wc(P.limestone[2]);
  const iron = wc(P.copperDark);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, shade(pavCol, 0.85), 0, 0.006);
  // Four surrounding elevated plaza decks framing the sunken stairwell
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, pitV0, pavCol, 0.006, deckY - 0.006);
  pad(f, -hu + 0.02, pitV1, hu - 0.02, hv - 0.02, pavCol, 0.006, deckY - 0.006);
  pad(f, -hu + 0.02, pitV0, -swU, pitV1, pavCol, 0.006, deckY - 0.006);
  pad(f, swU, pitV0, hu - 0.02, pitV1, pavCol, 0.006, deckY - 0.006);

  // U-shaped limestone & iron balustrade enclosing the sunken stairwell (open at +v front)
  const balBackV = pitV0 - 0.04;
  f.rbox(s, -swU - 0.03, balBackV, swU + 0.03, pitV0, deckY, 0.055, lime);
  f.rbox(s, -swU - 0.03, pitV0, -swU, pitV1, deckY, 0.055, lime);
  f.rbox(s, swU, pitV0, swU + 0.03, pitV1, deckY, 0.055, lime);
  // Handrail caps along balustrade
  f.rbox(m, -swU - 0.032, balBackV - 0.002, swU + 0.032, pitV0 + 0.002, deckY + 0.055, 0.01, iron);
  f.rbox(m, -swU - 0.032, pitV0, -swU + 0.002, pitV1 + 0.002, deckY + 0.055, 0.01, iron);
  f.rbox(m, swU - 0.002, pitV0, swU + 0.032, pitV1 + 0.002, deckY + 0.055, 0.01, iron);

  // Open recessed portal pit with warm backlit underground mezzanine glow (`2.42`) + 4 descending granite stair treads
  const on = lit > 0 && !boarded;
  const stepStartV = pitV0 + (pitV1 - pitV0) * 0.38;
  f.rbox(s, -swU, pitV0, swU, stepStartV, 0.006, 0.006, DARK_RECESS);
  f.rbox(s, -swU, pitV0, swU, pitV0 + 0.05, 0.012, deckY + 0.04, DARK_RECESS);
  if (on) {
    // Warm underground concourse light spilling up through the open crystal arch
    f.face(f.b.e, 0, pitV0 + 0.05, 0, 1, -swU * 0.72, swU * 0.72, 0.014, deckY + 0.038, rgb('#ffdca0'), 2.48, 0.003);
  }
  const stepSpan = (pitV1 - stepStartV) / 4;
  for (let i = 0; i < 4; i++) {
    const vA = stepStartV + i * stepSpan;
    const vB = Math.min(pitV1, vA + stepSpan);
    const stepTop = 0.008 + (i + 1) * ((deckY - 0.01) / 4);
    f.rbox(s, -swU, vA, swU, vB, 0.006, stepTop - 0.006, shade(lime, 0.85 + i * 0.04));
  }

  // 6 grounded Art Nouveau verdigris-iron colonnettes supporting open-front crystal barrel canopy (soft `2.11` glow!)
  const canY = deckY + 0.095;
  const canRise = hu >= 0.9 ? 0.145 : 0.112;
  const ribVs = [balBackV + 0.02, (balBackV + pitV1) * 0.5, pitV1 - 0.005];
  ribVs.forEach((pv, idx) => {
    for (const pu of [-swU - 0.015, swU + 0.015]) {
      f.cyl(m, pu, deckY, pv, 0.009, canY - deckY, iron, 6);
    }
    // Non-emissive solid iron lunette only on the back arch (idx === 0); front portal stays genuinely OPEN!
    f.barrelV(m, -swU - 0.025, swU + 0.025, pv - 0.008, pv + 0.008, canY, canRise + 0.003, iron, 10, 0, idx === 0 ? iron : undefined);
  });
  f.barrelV(
    on ? f.b.e : s,
    -swU - 0.02,
    swU + 0.02,
    balBackV + 0.029,
    pitV1 - 0.002,
    canY,
    canRise,
    boarded ? rgb('#363e46') : rgb('#9ec9c3'),
    10,
    on ? 2.11 : 0
  );
  // Ornate Art-Nouveau wrought-iron entrance arch finial cresting crowning the front portal
  f.cyl(m, 0, canY + canRise + 0.002, pitV1 - 0.005, 0.008, 0.036, wc(P.gold), 6, 0.002);

  // Grounded 'M' transit totem pylon (steady warm illuminated cream-brass sign `2.68`, zero 7Hz neon flicker!)
  const pU = hu - 0.12, pV = hv - 0.11;
  f.cyl(m, pU, deckY, pV, 0.018, 0.25, P.steelDark, 8);
  f.box(m, pU, deckY + 0.25, pV, 0.088, 0.088, 0.028, iron);
  f.box(
    on ? f.b.e : s,
    pU,
    deckY + 0.26,
    pV,
    0.068,
    0.066,
    0.032,
    on ? CREAM_SIGN : rgb('#5c646c'),
    on ? { e: 2.68 } : {}
  );

  // Art Nouveau steady warm portal globe lamps (`2.75`) + compact glass ticket kiosk & corner hedge planters
  detail(f, () => {
    const globeCol = on ? WARM_LAMP : wc(rgb('#5c646c'));
    for (const side of [-1, 1]) {
      const gu = side * (swU + 0.016);
      f.cyl(m, gu, deckY + 0.065, pitV1 + 0.006, 0.006, 0.042, iron, 5);
      f.box(on ? f.b.e : s, gu, deckY + 0.107, pitV1 + 0.006, 0.022, 0.022, 0.022, globeCol, on ? { e: 2.75 } : {});
    }
    if (!boarded) {
      // Compact Art-Nouveau fare-card ticket kiosk tucked on left plaza flank
      const ku = -hu + 0.11, kv = -0.02;
      if (ku + 0.04 < -swU - 0.04) {
        f.box(s, ku, deckY, kv, 0.055, 0.072, 0.075, iron, { top: wc(P.copper) });
        if (on) f.box(f.b.e, ku + 0.029, deckY + 0.034, kv, 0.004, 0.024, 0.036, rgb('#ffe6a8'), { e: 2.58 });
      }
      // Clipped limestone boxwood planters framing rear plaza corners
      for (const sgn of [-1, 1]) {
        f.box(s, sgn * (hu - 0.1), deckY, -hv + 0.1, 0.085, 0.018, 0.065, lime);
        f.box(s, sgn * (hu - 0.1), deckY + 0.018, -hv + 0.1, 0.065, 0.02, 0.045, wc(P.hedge));
      }
    }
  });

  const hasBridge = emitElevatedSkybridgeStubs(lot, { includeElRail: true, baseY: deckY, towerAlign: 'neg' });
  if (!boarded && !hasBridge) {
    bench(f, -hu + 0.13, hv - 0.1, true, deckY);
    lampPost(f, -hu + 0.12, hv - 0.18, deckY, 0.09, lit > 0);
    detail(f, () => {
      // Bicycle rack, network map, litter bin and bollards around the stair head
      propBikeRack(f, -hu + 0.18, -hv + 0.09, deckY);
      propNotice(f, hu - 0.18, -hv + 0.08, deckY, wc(P.copperDark), wc(P.stucco[0]));
      propBin(f, hu - 0.1, -hv + 0.08, deckY);
      propBollards(f, [[-0.12, hv - 0.045], [-0.04, hv - 0.045], [0.04, hv - 0.045], [0.12, hv - 0.045]], deckY, wc(P.steelDark));
    });
  }
  // brick paving bands across the two side decks
  for (const side of [-1, 1]) {
    const inner = side * (swU + 0.07), outer = side * (hu - 0.06);
    for (let k = 0; k < 4; k++) {
      const bv = pitV0 + 0.02 + k * ((pitV1 - pitV0) / 4);
      paint(f, Math.min(inner, outer), bv, Math.max(inner, outer), bv + 0.035, deckY + 0.0025, wc(rgb('#b47b62')));
    }
  }
}

export function buildTrainStation(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 127 + lot.ty;

  const mode = resolveStationElevationMode(
    lot.tiles,
    lot.tx,
    lot.ty,
    lot.w,
    lot.h,
    f.rot as BuildingRot
  );

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, 0.008);

  const brick = wc(P.bricks[0]);
  const stone = wc(P.limestone[2]);
  const ballastCol = wc(P.gravel);
  const tieCol = wc(P.timber);

  if (mode === 'elevated' || mode === 'dual') {
    // 1. In 'dual' mode, emit the lower ground-level through-track along v = 0 (-hu .. +hu)
    //    passing unobstructed through an open viaduct portal between side pier walls.
    if (mode === 'dual') {
      emitLotRailSegment(f, -hu, 0, hu, 0, 0.008, {
        ballastCol,
        tieCol,
        ballastHalfW: 0.105,
      });
    }

    const deckBot = HIGHWAY_DECK_H - 0.04;
    const pV0 = -0.14;
    const pV1 = hv - 0.04;

    if (mode === 'dual') {
      // Split viaduct masonry piers outside [-0.125 .. +0.125] so ground trains clear v = 0 cleanly
      f.rbox(s, -hu + 0.04, -0.185, hu - 0.04, -0.125, 0.008, deckBot - 0.008, stone);
      f.rbox(s, -hu + 0.04, 0.125, hu - 0.04, pV1 - 0.005, 0.008, deckBot - 0.008, stone);
      const nBays = Math.max(2, Math.round((hu * 2 - 0.12) / 0.32));
      const bayStep = (hu * 2 - 0.14) / nBays;
      for (let i = 0; i < nBays; i++) {
        const bu = -hu + 0.07 + (i + 0.5) * bayStep;
        const hw = Math.min(0.095, bayStep * 0.34);
        archFace(f, s, bu, pV1 - 0.005, 0, 1, 0, hw, 0.008, deckBot * 0.82, DARK_RECESS, 0, 0.004);
      }
    } else {
      // Full masonry viaduct arcade substructure (`v = -0.14 .. hv - 0.045`)
      f.rbox(s, -hu + 0.04, pV0 + 0.005, hu - 0.04, pV1 - 0.005, 0.008, deckBot - 0.008, stone);
      const nBays = Math.max(2, Math.round((hu * 2 - 0.12) / 0.32));
      const bayStep = (hu * 2 - 0.14) / nBays;
      for (let i = 0; i < nBays; i++) {
        const bu = -hu + 0.07 + (i + 0.5) * bayStep;
        const hw = Math.min(0.095, bayStep * 0.34);
        archFace(f, s, bu, pV1 - 0.005, 0, 1, 0, hw, 0.008, deckBot * 0.82, DARK_RECESS, 0, 0.004);
      }
    }

    // 2. Full-span stone & steel viaduct deck at exact HIGHWAY_DECK_H = 0.58 (`-hu .. +hu`)
    f.rbox(m, -hu + 0.004, pV0, hu - 0.004, pV1, deckBot, HIGHWAY_DECK_H - deckBot, P.steelDark, {
      top: wc(P.concrete[1]),
    });

    // 3. Continuous elevated standard-gauge through-track along v = 0 (`-hu .. +hu`) at 0.58
    emitLotRailSegment(f, -hu, 0, hu, 0, HIGHWAY_DECK_H, {
      headY: HIGHWAY_DECK_H + 0.054,
      ballastCol,
      tieCol,
      ballastHalfW: 0.108,
    });

    // 4. Raised passenger side platform on +v (`0.122 .. hv - 0.045`) + yellow tactile strip
    const platV0 = 0.122;
    const platV1 = pV1 - 0.005;
    f.rbox(s, -hu + 0.02, platV0, hu - 0.02, platV1, HIGHWAY_DECK_H, 0.056, stone);
    f.rbox(s, -hu + 0.03, platV0 + 0.006, hu - 0.03, platV0 + 0.02, HIGHWAY_DECK_H + 0.056, 0.003, rgb('#e2b23a'));

    // 5. Full-length glazed barrelU station vault spanning above 0.58 (`y = 0.636 .. 0.82`)
    const vaultY = HIGHWAY_DECK_H + 0.056;
    const vaultRise = 0.184;
    f.barrelU(
      f.b.g,
      -hu + 0.04,
      hu - 0.04,
      pV0 + 0.004,
      pV1 - 0.004,
      vaultY,
      vaultRise,
      boarded ? rgb('#232a33') : GLASS_VAULT,
      10,
      on ? 0.65 : 0,
      wc(P.steelDark)
    );
    const nRibs = Math.max(4, Math.round((hu * 2 - 0.1) / 0.18) + 1);
    for (let k = 0; k < nRibs; k++) {
      const ru = -hu + 0.045 + (k / Math.max(1, nRibs - 1)) * (hu * 2 - 0.09);
      f.barrelU(m, ru - 0.008, ru + 0.008, pV0 + 0.002, pV1 - 0.002, vaultY + 0.002, vaultRise + 0.003, P.steelDark, 10);
    }
    if (on) {
      f.rbox(
        f.b.e,
        -hu + 0.08,
        (platV0 + platV1) * 0.5 - 0.02,
        hu - 0.08,
        (platV0 + platV1) * 0.5 + 0.02,
        vaultY + 0.004,
        0.012,
        WARM_GLOW,
        { e: 0.9 }
      );
    }

    // 6. Street-level brick ticket hall (`-hu + 0.055 .. 0.11`) + enclosed stair/elevator clock tower (`0.115 .. hu - 0.055`) on -v
    const hallV0 = -hv + 0.055;
    const hallV1 = mode === 'dual' ? -0.19 : -0.145;
    const splitU = Math.min(0.11, hu - 0.22);
    const hallTop = windowedBlock(
      f,
      -hu + 0.055,
      hallV0,
      splitU,
      hallV1,
      0.008,
      2,
      {
        wall: brick,
        trim: stone,
        roof: wc(SLATE_ROOF),
        shop: true,
        awning: wc(P.copperDark),
        lit,
        boarded,
        parapet: false,
      },
      seed
    );
    pitchedRoof(f, -hu + 0.055, hallV0, splitU, hallV1, hallTop, 0.095, wc(SLATE_DEEP), {
      kind: 'gable',
      overhang: 0.008,
      lit: on ? lit : 0,
      seed,
      trim: stone,
      gableWall: brick,
    });

    // Enclosed vertical stair & elevator transfer tower rising from street level up to the 0.58 concourse
    const twU0 = splitU + 0.006;
    const twU1 = hu - 0.055;
    const twTop = HIGHWAY_DECK_H + 0.16;
    f.rbox(s, twU0, hallV0, twU1, pV0 - 0.003, 0.008, twTop - 0.008, brick, { top: stone });
    plinth(f, twU0, hallV0, twU1, pV0 - 0.003, twTop, 0.016, stone, 0.005);
    const twMidU = (twU0 + twU1) * 0.5;
    f.face(
      on ? f.b.e : f.b.g,
      twMidU,
      hallV0,
      0,
      -1,
      -(twU1 - twU0) * 0.28,
      (twU1 - twU0) * 0.28,
      0.08,
      HIGHWAY_DECK_H + 0.04,
      on ? WARM_GLOW : WIN_DAY,
      on ? 0.85 : 0,
      0.003
    );
    clockFace(f, twMidU, hallV0 - 0.004, 0, -1, twTop - 0.06, 0.028, on);
    f.hip(s, twMidU, twTop + 0.016, (hallV0 + pV0) * 0.5, twU1 - twU0 + 0.016, pV0 - hallV0 + 0.016, 0.075, wc(SLATE_DEEP));

    // Optional 0.58 pedestrian skybridge walkway toward an adjacent elevated road
    const roadSides = localSides(elevatedRoadWorldSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h), f.rot);
    if (roadSides[0]) {
      f.rbox(s, -0.1, pV1, 0.1, hv - 0.008, deckBot, HIGHWAY_DECK_H - deckBot, stone, { top: wc(P.concrete[1]) });
      f.rbox(f.b.g, -0.09, pV1 + 0.002, 0.09, hv - 0.01, HIGHWAY_DECK_H, 0.088, boarded ? rgb('#232a33') : GLASS_VAULT);
    } else if (roadSides[2]) {
      f.rbox(s, twU0 + 0.01, -hv + 0.008, twU1 - 0.01, hallV0, deckBot, HIGHWAY_DECK_H - deckBot, stone, {
        top: wc(P.concrete[1]),
      });
      f.rbox(f.b.g, twU0 + 0.016, -hv + 0.01, twU1 - 0.016, hallV0 - 0.002, HIGHWAY_DECK_H, 0.088, boarded ? rgb('#232a33') : GLASS_VAULT);
    }
    return;
  }

  // Ground Mode: continuous standard-gauge through-track along v = 0 (-hu .. +hu),
  // side passenger platform + canopy on +v, and 2-storey brick clock-pediment headhouse cleanly on -v!
  emitLotRailSegment(f, -hu, 0, hu, 0, 0.008, {
    ballastCol,
    tieCol,
    ballastHalfW: 0.112,
  });

  // 1. Passenger side platform + yellow safety line + glazed barrelU canopy on +v (`0.13 .. hv - 0.04`)
  const platV0 = 0.13;
  const platV1 = hv - 0.04;
  f.rbox(s, -hu + 0.03, platV0, hu - 0.03, platV1, 0.008, 0.056, stone);
  f.rbox(s, -hu + 0.04, platV0 + 0.006, hu - 0.04, platV0 + 0.02, 0.064, 0.003, rgb('#e2b23a'));
  const platMidV = (platV0 + platV1) * 0.5;
  for (const pu of [-hu + 0.14, 0, hu - 0.14]) {
    f.cyl(m, pu, 0.064, platMidV, 0.01, 0.118, P.steelDark, 6);
  }
  f.barrelU(
    f.b.g,
    -hu + 0.06,
    hu - 0.06,
    platV0 + 0.012,
    platV1 - 0.012,
    0.182,
    0.072,
    boarded ? rgb('#232a33') : GLASS_VAULT,
    8,
    on ? 0.55 : 0,
    P.steelDark
  );
  if (!boarded) {
    bench(f, 0.09, platMidV, true, 0.064);
    bench(f, -0.14, platMidV, true, 0.064);
    lampPost(f, -hu + 0.09, platMidV, 0.064, 0.082, on);
    lampPost(f, hu - 0.09, platMidV, 0.064, 0.082, on);
    // Illuminated train departure board totem & Victorian wrought-iron finial cresting
    detail(f, () => {
      f.box(m, 0.0, 0.064, platMidV, 0.014, 0.095, 0.014, P.steelDark);
      f.box(m, 0.0, 0.125, platMidV, 0.072, 0.034, 0.016, P.steelDark);
      if (on) f.box(f.b.e, 0.0, 0.13, platMidV + 0.009, 0.058, 0.022, 0.004, WARM_LAMP, { e: 0.92 });
      // Railing along the back of the platform, a signal at its end, travellers' trunks and mail sacks
      propRailing(f, -hu + 0.05, -0.07, platV1 - 0.007, 0.064, wc(P.steelDark));
      propRailing(f, 0.07, hu - 0.05, platV1 - 0.007, 0.064, wc(P.steelDark));
      propSignal(f, hu - 0.05, platV0 + 0.04, 0.064);
      f.box(s, 0.2, 0.064, platMidV, 0.036, 0.022, 0.024, wc(P.wood), { top: wc(P.woodLight) });
      f.box(s, 0.202, 0.086, platMidV, 0.026, 0.016, 0.02, wc(P.red));
      for (const du of [0, 0.022]) f.box(s, -0.24 + du, 0.064, platMidV + du * 0.4, 0.019, 0.024, 0.019, wc(P.stucco[2]));
      propBin(f, 0.14, platV1 - 0.03, 0.064);
    });
  }

  // 2. 2-storey brick headhouse cleanly on -v (`-hv + 0.05 .. -0.14`) so v = 0 through-track is 100% unobstructed
  const hV0 = -hv + 0.055;
  const hV1 = -0.14;
  const topY = windowedBlock(
    f,
    -hu + 0.06,
    hV0,
    hu - 0.06,
    hV1,
    0.008,
    2,
    {
      wall: brick,
      trim: stone,
      roof: wc(SLATE_ROOF),
      shop: true,
      awning: wc(P.copperDark),
      lit,
      boarded,
      parapet: false,
    },
    seed
  );

  pitchedRoof(f, -hu + 0.06, hV0, hu - 0.06, hV1, topY, 0.105, wc(SLATE_DEEP), {
    kind: 'gable',
    overhang: 0.01,
    dormers: 2,
    lit: on ? lit : 0,
    seed,
    trim: stone,
    gableWall: brick,
    chimney: ridgeChimney(-hu + 0.06, hV0, hu - 0.06, hV1, brick, { kind: 'gable', avoidU: [-0.22, 0.02] }),
  });

  // Asymmetric stone clock-pediment pavilion centered at u = -0.11 (distinct centroid across all 4 rotations)
  const clkU = -0.11;
  f.rbox(s, clkU - 0.055, hV0 - 0.012, clkU + 0.055, hV1 + 0.012, topY - 0.008, 0.09, stone);
  pitchedRoof(f, clkU - 0.058, hV0 - 0.014, clkU + 0.058, hV1 + 0.014, topY + 0.082, 0.036, wc(SLATE_DEEP), {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.006,
    trim: stone,
  });
  clockFace(f, clkU, hV1 + 0.014, 0, 1, topY + 0.036, 0.028, on);
  clockFace(f, clkU, hV0 - 0.014, 0, -1, topY + 0.036, 0.028, on);
  // Gilded Victorian railway finial crowning the clock-pediment pavilion
  f.cyl(m, clkU, topY + 0.118, (hV0 + hV1) * 0.5, 0.005, 0.048, P.gold, 5, 0.001);

  if (hasAdjacentElevatedRoad(lot.tiles, lot.tx, lot.ty, lot.w, lot.h)) {
    emitElevatedSkybridgeStubs(lot, { baseY: 0.008, towerAlign: 'pos' });
  }
}

export function buildWaterfrontPier(lot: Lot, isFerry: boolean): void {
  const waterIdx = lot.waterWorld.findIndex(Boolean);
  const rot = lot.userRotated ? lot.f.rot : (waterIdx >= 0 ? waterIdx : lot.f.rot);
  const frontIsWater = lot.waterWorld[rot];
  if (!isFerry) {
    const reach = lot.userRotated ? (frontIsWater ? marinaReach(lot, rot) : -1) : marinaReach(lot);
    if (reach >= 1) {
      buildMarina(lot, rot, reach);
      return;
    }
  }
  const { f, hu, hv } = orientedFrame(lot, rot);
  const s = f.b.s, m = f.b.m;
  const { lit, abandoned, damaged, civCol } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 131 + lot.ty;

  // Full landward quay apron flush with adjacent `buildQuay` (y = 0..0.014)
  pad(f, -hu + 0.01, -hv + 0.01, hu - 0.01, hv - 0.01, wc(P.paving), 0, 0.014);

  // Dressed seawall coping inset 0.014 from +v water edge, split around central gangway gap [-0.085..0.085]
  const copingV1 = hv - 0.014;
  seawallCoping(f, 0, -hu + 0.01, -hv + 0.01, -0.085, copingV1, 0.014, wc(P.limestone[1]), {
    bollards: true,
    railings: isFerry,
    lamps: isFerry && !boarded,
    lit: lit > 0,
    blockaded: lot.t.blockaded,
  });
  seawallCoping(f, 0, 0.085, -hv + 0.01, hu - 0.01, copingV1, 0.014, wc(P.limestone[1]), {
    bollards: true,
    railings: isFerry,
    lamps: isFerry && !boarded,
    lit: lit > 0,
    blockaded: lot.t.blockaded,
  });

  // Landward customs pavilion (ferry, 3 architectural styles) or timber boathouse (dock)
  const usedFerryVariant = isFerry && buildFerryPavilionVariant(lot, f, hu, hv, ferryStyleIndex(lot.tx, lot.ty), seed);
  if (!usedFerryVariant) {
    const pavWall = wc(isFerry ? P.marble[0] : P.woodLight);
    const pavRoof = wc(isFerry ? TEAL : P.terracottaDark);
    const pavV0 = -hv + 0.06, pavV1 = 0.06;
    const topY = windowedBlock(f, -hu + 0.07, pavV0, hu - 0.07, pavV1, 0.014, 1, {
      wall: pavWall,
      trim: wc(P.limestone[2]),
      roof: pavRoof,
      shop: isFerry,
      awning: isFerry ? civCol : null,
      lit,
      boarded,
      parapet: false,
    }, seed);
    pitchedRoof(f, -hu + 0.07, pavV0, hu - 0.07, pavV1, topY, 0.095, pavRoof, {
      kind: 'gable',
      overhang: 0.014,
      dormers: isFerry ? 1 : 0,
      lit: boarded ? 0 : lit,
      seed,
      trim: wc(P.limestone[2]),
      gableWall: pavWall,
      chimney: !isFerry ? ridgeChimney(-hu + 0.07, pavV0, hu - 0.07, pavV1, wc(P.bricks[0]), { kind: 'gable' }) : false,
    });
    if (isFerry) {
      clockFace(f, 0, pavV1, 0, 1, topY - 0.015, 0.026, lit > 0 && !boarded);
    }
  }

  if (isFerry) {
    if (!boarded) {
      bench(f, -hu + 0.16, 0.22, true, 0.014);
      bench(f, hu - 0.16, 0.22, true, 0.014);
    }
  } else {
    // Dock wharfside cargo crates & articulated timber/steel jib crane
    cargoCrates(f, hu - 0.14, 0.24, 0.014, seed, { count: 3, scale: 1.05, barrels: true });
    const cu = -hu + 0.14, cv = 0.24;
    f.box(s, cu, 0.014, cv, 0.075, 0.022, 0.075, wc(P.limestone[3]));
    f.cyl(m, cu, 0.036, cv, 0.022, 0.13, P.steelDark, 6);
    f.box(m, cu, 0.13, cv + 0.06, 0.016, 0.016, 0.16, wc(P.wood), { rotY: 0 });
    f.box(m, cu, 0.08, cv + 0.13, 0.006, 0.055, 0.006, P.steel);
  }

  // Timber pier: projects over water when frontIsWater; bounded inside lot when facing land
  const pierW = isFerry ? 0.23 : 0.18;
  const pierStart = frontIsWater ? hv + 0.02 : 0.14;
  const pierEnd = frontIsWater ? hv + 0.48 : hv - 0.04;
  const pierY = frontIsWater ? -0.18 : 0.014;
  const pierDeckTop = pierY + 0.025;
  const botY = frontIsWater ? -ELEV_UNIT - 0.16 : 0;

  if (frontIsWater) {
    // Gangway descends cleanly outside seawall coping onto projecting pier
    waterfrontGangway(f, 0, hv - 0.03, hv + 0.2, 0.014, pierDeckTop, 0.13, wc(P.wood), P.steelDark);
  } else {
    waterfrontGangway(f, 0, 0.08, 0.14, 0.014, pierDeckTop, 0.12, wc(P.wood), P.steelDark);
  }

  f.rbox(s, -pierW, pierStart, pierW, pierEnd, pierY, 0.025, wc(P.woodLight));
  pierPilings(f, -pierW, pierStart + 0.02, pierW, pierEnd - 0.02, pierY, true, {
    botY,
    step: 0.18,
    col: wc(P.timber),
    crossBrace: frontIsWater,
  });
  mooringBollard(f, -pierW + 0.03, pierEnd - 0.05, pierDeckTop, 0.9);
  mooringBollard(f, pierW - 0.03, pierEnd - 0.05, pierDeckTop, 0.9);

  if (isFerry && pierEnd - pierStart >= 0.22) {
    // Covered ferry boarding shelter on outer pier
    const shV0 = pierEnd - 0.22, shV1 = pierEnd - 0.05;
    for (const pu of [-pierW + 0.035, pierW - 0.035]) {
      for (const pv of [shV0 + 0.015, shV1 - 0.015]) {
        f.box(s, pu, pierDeckTop, pv, 0.014, 0.085, 0.014, wc(P.timber));
      }
    }
    pitchedRoof(f, -pierW + 0.02, shV0, pierW - 0.02, shV1, pierDeckTop + 0.085, 0.055, wc(TEAL), {
      kind: 'hip',
      overhang: 0.014,
      trim: wc(P.white),
    });
    if (!boarded) bench(f, 0, (shV0 + shV1) / 2, true, pierDeckTop);
  } else if (!isFerry && !boarded) {
    cargoCrates(f, 0.04, pierEnd - 0.1, pierDeckTop, seed + 5, { count: 2, scale: 0.85, barrels: true });
  }

  // Harbor beacon / blockade light grounded at pierDeckTop
  const beaconCol = lot.t.blockaded ? P.red : WARM_LAMP;
  if (!boarded && (lit > 0 || lot.t.blockaded)) {
    f.box(m, -pierW + 0.035, pierDeckTop, pierEnd - 0.09, 0.012, 0.085, 0.012, P.steelDark);
    f.box(f.b.e, -pierW + 0.035, pierDeckTop + 0.085, pierEnd - 0.09, 0.022, 0.02, 0.022, beaconCol, { e: 1 });
  }
  detail(f, () => {
    // Lifebuoy and mooring-line coils on the quay; timetable and luggage for ferries, net frames and fish boxes for docks
    const y = 0.014;
    propLifebuoy(f, hu - 0.09, hv - 0.1, y);
    f.cyl(s, -hu + 0.2, y, hv - 0.1, 0.024, 0.01, wc(rgb('#b9a273')), 8, 0.022, shade(wc(rgb('#b9a273')), 0.8));
    if (boarded) return;
    if (isFerry) {
      propNotice(f, -hu + 0.12, hv - 0.15, y, wc(TEAL), wc(P.white));
      propBin(f, hu - 0.19, hv - 0.1, y);
      f.box(s, hu - 0.13, y, 0.29, 0.024, 0.02, 0.016, wc(P.red));
      f.box(s, hu - 0.1, y, 0.285, 0.018, 0.026, 0.016, wc(rgb('#2f5c8a')));
    } else {
      for (let i = 0; i < 3; i++) f.box(s, -hu + 0.1 + i * 0.038, y, 0.1, 0.032, 0.016, 0.026, wc(P.woodLight), { top: wc(rgb('#9fb4bd')) });
      for (const du of [-0.04, 0.04]) f.box(s, hu - 0.12 + du, y, 0.11, 0.008, 0.062, 0.008, wc(P.timber));
      f.box(s, hu - 0.12, y + 0.062, 0.11, 0.094, 0.006, 0.008, wc(P.timber));
      for (const n of [-1, 1]) f.face(s, hu - 0.12, 0.11, 0, n, -0.034, 0.034, y + 0.018, y + 0.062, wc(rgb('#57756b')), 0, 0.001);
    }
  });
}

/**
 * Marina (AD6): a `dock` on a leisure waterfront (homes / parks nearby, no industry; see `marinaReach`).
 * Boat club + terrace on the quay, a fixed landing stage, then a floating spine pontoon with finger berths and
 * moored small craft. `reach` = open-water tiles in front (1 or 2) and sets the pontoon length.
 */
function buildMarina(lot: Lot, rot: number, reach: number): void {
  const { f, hu, hv } = orientedFrame(lot, rot);
  const s = f.b.s;
  const { lit, abandoned, damaged, civCol } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 131 + lot.ty + 7;

  pad(f, -hu + 0.01, -hv + 0.01, hu - 0.01, hv - 0.01, wc(P.paving), 0, 0.014);
  const copingV1 = hv - 0.014;
  for (const [a, b] of [[-hu + 0.01, -0.085], [0.085, hu - 0.01]] as Array<[number, number]>) {
    seawallCoping(f, 0, a, -hv + 0.01, b, copingV1, 0.014, wc(P.limestone[1]), {
      bollards: true,
      railings: true,
      lamps: !boarded,
      lit: lit > 0,
      blockaded: lot.t.blockaded,
    });
  }

  // Boat club (4 architectural waterfront styles via stratifiedIndex):
  if (!buildMarinaClubhouseVariant(lot, f, hu, hv, marinaStyleIndex(lot.tx, lot.ty), seed)) {
    const white = wc(CIV.clapboard);
    const clubRoof = wc(CIV.clubRoof);
    const cu0 = -hu + 0.07, cu1 = Math.min(hu * 0.25, hu - 0.3), cv0 = -hv + 0.06, cv1 = 0.04;
    const top = windowedBlock(f, cu0, cv0, cu1, cv1, 0.014, 1, {
      wall: white,
      trim: wc(P.white),
      roof: clubRoof,
      bayW: 0.12,
      lit,
      boarded,
      parapet: false,
    }, seed);
    pitchedRoof(f, cu0, cv0, cu1, cv1, top, 0.09, clubRoof, { kind: 'gable', overhang: 0.016, trim: wc(P.white), gableWall: white });
    const tu0 = cu1 + 0.03, tu1 = hu - 0.06;
    pad(f, tu0, cv0 + 0.04, tu1, cv1, wc(CIV.teak), 0.014, 0.006);
    if (!boarded) {
      parasol(f, tu0 + (tu1 - tu0) * 0.3, (cv0 + cv1) / 2 + 0.02, 0.02, wc(P.red));
      parasol(f, tu0 + (tu1 - tu0) * 0.72, (cv0 + cv1) / 2 - 0.06, 0.02, wc(CIV.canvas));
      flagPole(f, tu1 - 0.02, cv1 + 0.06, 0.014, 0.17, civCol);
    }
  }

  // Fixed landing stage on pilings (same level as the dock pier), then a second gangway down to the pontoon
  const wy = WATER_Y - lot.y0;
  const stageY = -0.18, stageTop = stageY + 0.025;
  const pontTop = wy + 0.03;
  const botY = -ELEV_UNIT - 0.16;
  waterfrontGangway(f, 0, hv - 0.03, hv + 0.18, 0.014, stageTop, 0.12, wc(P.wood), P.steelDark);
  f.rbox(s, -0.1, hv + 0.02, 0.1, hv + 0.2, stageY, 0.025, wc(P.woodLight));
  pierPilings(f, -0.1, hv + 0.04, 0.1, hv + 0.18, stageY, true, { botY, step: 0.14, col: wc(P.timber), crossBrace: true });
  const vS0 = hv + 0.36;
  waterfrontGangway(f, 0, hv + 0.17, vS0 + 0.03, stageTop, pontTop, 0.07, wc(P.wood), P.steelDark);

  // Floating spine pontoon + finger berths (grey floats, warm timber decking)
  const fingers = reach >= 2 ? 3 : 2;
  const vS1 = vS0 + 0.12 + fingers * 0.17 - 0.06;
  const floatCol = wc(CIV.float), deck = wc(CIV.pontoon);
  f.rbox(s, -0.03, vS0, 0.03, vS1, wy - 0.012, 0.042, floatCol, { top: deck });
  const fv: number[] = [];
  for (let k = 0; k < fingers; k++) fv.push(vS0 + 0.1 + k * 0.17);
  for (const vf of fv) {
    f.rbox(s, 0.03, vf - 0.011, 0.2, vf + 0.011, wy - 0.012, 0.042, floatCol, { top: deck });
    f.rbox(s, -0.2, vf - 0.011, -0.03, vf + 0.011, wy - 0.012, 0.042, floatCol, { top: deck });
  }

  // Moored craft in the berths between fingers (kinds rotate per lot; there is always one red runabout)
  const kinds: SmallBoatKind[] = ['sail', 'runabout', 'cruiser', 'sail'];
  const k0 = seed % kinds.length;
  let slot = 0;
  for (let k = 0; k < fingers - 1; k++) {
    const bv = (fv[k] + fv[k + 1]) / 2;
    for (const side of [-1, 1] as const) {
      const kind = kinds[(k0 + slot++) % kinds.length];
      const len = kind === 'cruiser' ? 0.15 : kind === 'sail' ? 0.14 : 0.11;
      const dir: 1 | -1 = hash01(lot.tx + slot, lot.ty, 77) < 0.5 ? 1 : -1;
      smallBoat(f, side * (0.042 + len / 2), bv, wy, len, kind === 'runabout' ? 0.05 : 0.06, dir, kind);
    }
  }

  if (!boarded) {
    lampPost(f, -0.022, vS0 + 0.185, pontTop, 0.075, on);
    lampPost(f, 0.022, vS1 - 0.03, pontTop, 0.075, on);
  }
  if (!boarded && (lit > 0 || lot.t.blockaded)) {
    f.box(f.b.m, -0.018, pontTop, vS1 - 0.02, 0.01, 0.07, 0.01, P.steelDark);
    f.box(f.b.e, -0.018, pontTop + 0.07, vS1 - 0.02, 0.02, 0.018, 0.02, lot.t.blockaded ? P.red : WARM_LAMP, { e: 1 });
  }
  detail(f, () => {
    // Lifebuoys by the gangway and a rack of kayaks beside the clubhouse
    for (const side of [-1, 1]) propLifebuoy(f, side * 0.14, hv - 0.095, 0.014);
    if (boarded) return;
    const ku = hu - 0.14, kv = hv - 0.2;
    for (const du of [-0.05, 0.05]) f.box(s, ku + du, 0.014, kv, 0.008, 0.036, 0.05, wc(P.timber));
    for (const [i, col] of [P.red, ROAD_YELLOW, rgb('#2f7d7d')].entries()) {
      f.box(s, ku, 0.05, kv - 0.017 + i * 0.017, 0.15, 0.01, 0.012, wc(col));
    }
    propBin(f, -hu + 0.1, hv - 0.1, 0.014);
  });
}

