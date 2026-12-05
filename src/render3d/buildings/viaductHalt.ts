/**
 * Viaduct Station ("halt"): a compact open-air platform stop built ON an Elevated Rail viaduct tile.
 *
 * A halt is NOT a building lot: it is the tile flag `viaductHalt` on a straight `el_rail` deck tile, whatever lies
 * beneath (bare ground, a street, a ground rail, water). `emitElRailViaductTile` (roads/elevated.ts) draws the
 * normal viaduct (deck, double track, piers/arches) and then calls `emitViaductHaltTopside`, which adds, in a local
 * frame (u along the track, v across it = the deck's lateral offset, centre of the tile at 0):
 *  - a slim side platform on EACH side of the track (-v and +v) with a tactile strip, edge railing, a flat open-sided
 *    canopy on steel posts, benches, lamps (the deck builder leaves both parapets off to make room),
 *  - a glazed footbridge over the track at the tower's end joining the two platforms, with a stair head on the +v side,
 *  - a brick stair-head / lift tower with roundel sign at one end, standing in the sidewalk zone beside the street
 *    (never on the carriageway),
 *  - where the street runs along the track (or nothing is beneath): an open straight stair flight from the tower down
 *    to street level, plus a ticket kiosk when the ground beneath is bare,
 *  - where a street / rail crosses under: only a lift shaft in the pocket beyond the crossing lane.
 * Everything stays inside the tile; all variation is derived from the tile coordinates (no Math.random).
 */
import type { Tile } from '../../types.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { groundHeightAt } from '../coords3d.ts';
import type { GeoBatch } from '../geoKit.ts';
import { P, Frame, bench, detail, farOnly, lampPost, plinth, rgb, shade, type Batches, type RGB } from './kit.ts';

const DARK_RECESS = rgb('#1c2026');
const WARM_GLOW = rgb('#ffcf7a');
const CREAM_SIGN = rgb('#e8dcc0');
const TACTILE = rgb('#e2b23a');
const WIN_DAY = rgb('#9fb7bf');

export interface ViaductHaltOpts {
  /** Unit direction of the track axis in world X/Z (from the run path; straight tiles only). */
  dirX: number;
  dirZ: number;
  /** Absolute world y of the deck top. */
  deckY: number;
  /** What passes beneath at ground level (see `elRailUnderFamily` in elevated.ts). */
  under: 'road' | 'rail' | 'water' | null;
  /** The ground feature runs the same way as the viaduct (vs. dead-ending or crossing). */
  along: boolean;
  /** The ground feature also has an arm perpendicular to the viaduct (a crossing / junction). */
  cross: boolean;
  /** Half-width of the street carriageway / rail lane beneath, in tile units (0 when nothing is beneath). */
  laneHalf: number;
}

/** True when the halt should glow: its tile (or a 4-neighbour) is powered. */
export function haltIsLit(tiles: Tile[][], tx: number, ty: number, t: Tile): boolean {
  if (t.powered) return true;
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => Boolean(tiles[ty + dy]?.[tx + dx]?.powered));
}

/** Filled octagon-ish disc in a vertical plane (normal (nu, nv)), used for the roundel sign. */
function discFace(f: Frame, bat: GeoBatch, cu: number, cv: number, nu: number, nv: number, tc: number, yc: number, r: number, col: RGB, off: number, e = 0): void {
  const tu = nv, tv = -nu;
  const bu = cu + nu * off, bv = cv + nv * off;
  const seg = 10;
  const pt = (a: number): [number, number, number] => [bu + tu * (tc + Math.cos(a) * r), yc + Math.sin(a) * r, bv + tv * (tc + Math.cos(a) * r)];
  const c: [number, number, number] = [bu + tu * tc, yc, bv + tv * tc];
  for (let i = 0; i < seg; i++) f.tri(bat, c, pt((i / seg) * Math.PI * 2), pt(((i + 1) / seg) * Math.PI * 2), col, e);
}

export function emitViaductHaltTopside(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile, o: ViaductHaltOpts): void {
  const b: Batches = { s: ctx.batches.solid, e: ctx.batches.emissive, g: ctx.batches.glass, m: ctx.batches.metal };
  // Frame: u = track direction, v = lateral offset (-dz, dx), exactly like the deck's W(a, o, y).
  const rot = o.dirX > 0.5 ? 0 : o.dirZ < -0.5 ? 1 : o.dirX < -0.5 ? 2 : 3;
  const f = new Frame(b, tx + 0.5, ty + 0.5, 0, rot);
  const s = b.s, m = b.m;
  const on = haltIsLit(ctx.tiles, tx, ty, t);
  const seed = tx * 127 + ty;
  const D = o.deckY;
  const PH = 0.04; // platform height above the deck

  const stone = P.limestone[2];
  const brick = P.bricks[0];
  const steel = P.steelDark;
  const slate = P.slateDark;
  const roofCol = seed % 3 === 0 ? slate : seed % 3 === 1 ? P.copperDark : shade(steel, 1.18);
  const platTop = D + PH;

  // Ground height beside the viaduct on the -v flank (where stairs / kiosk / tower foot land).
  const flank = f.p(0, 0, -0.44);
  const gy = groundHeightAt(ctx.mesh, ctx.tiles, flank[0], flank[2]);

  // ---------------------------------------------------------------- which ground access fits beneath
  const groundOk = o.under !== 'water';
  const stairsMode = groundOk && (o.under === null || (o.along && !o.cross && o.laneHalf <= 0.4));
  let tU0 = 0.14, tU1 = 0.36;
  let columnToGround = groundOk;
  if (!stairsMode && groundOk) {
    // street / rail crossing underneath: only a lift shaft in the pocket beyond the crossing lane
    tU0 = Math.max(o.laneHalf + 0.005, 0.37);
    tU1 = 0.492;
    if (tU1 - tU0 < 0.07) {
      columnToGround = false;
      tU0 = 0.14;
      tU1 = 0.36;
    }
  }
  const cvOut = -0.488; // outer face of the tower column (inside the tile)
  const cvIn = -0.385; // inner face of the column (clear of the deck's pier line)
  const tTop = D + 0.23;
  const tMidU = (tU0 + tU1) * 0.5;

  // ---------------------------------------------------------------- 1. platform, tactile strip, edge railing
  f.rbox(s, -0.47, -0.41, 0.47, -0.2, D, PH, stone);
  f.rbox(s, -0.46, -0.222, 0.46, -0.202, platTop, 0.003, TACTILE);
  const rail0 = -0.46;
  const rail1 = tU0 - 0.012;
  const rail2 = tU1 + 0.012;
  const rail3 = 0.46;
  const railSegs: Array<[number, number]> = [];
  if (rail1 - rail0 > 0.04) railSegs.push([rail0, rail1]);
  if (rail3 - rail2 > 0.04) railSegs.push([rail2, rail3]);
  for (const [a, c] of railSegs) {
    f.rbox(m, a, -0.406, c, -0.398, platTop + 0.036, 0.006, steel);
    detail(f, () => {
      for (let u = a + 0.01; u <= c; u += 0.14) f.box(m, u, platTop, -0.402, 0.006, 0.036, 0.006, steel);
    });
    farOnly(f, () => f.rbox(m, a, -0.406, c, -0.398, platTop, 0.036, steel));
  }

  // ---------------------------------------------------------------- 2. open canopy on steel posts
  const cU0 = -0.44;
  const cU1 = tU0 - 0.03;
  if (cU1 - cU0 > 0.2) {
    const cY = platTop + 0.14;
    f.box(s, (cU0 + cU1) / 2, cY, -0.285, cU1 - cU0, 0.014, 0.23, roofCol, { top: shade(roofCol, 1.1), noBottom: false });
    f.rbox(m, cU0 - 0.004, -0.405, cU1 + 0.004, -0.39, cY - 0.012, 0.018, steel);
    const postU = [cU0 + 0.03, (cU0 + cU1) * 0.5 + (seed % 2 ? 0.02 : -0.02), cU1 - 0.03];
    detail(f, () => {
      for (const pu of postU) f.cyl(m, pu, platTop, -0.34, 0.008, cY - platTop, steel, 6);
    });
    farOnly(f, () => {
      for (const pu of [postU[0], postU[2]]) f.rbox(m, pu - 0.008, -0.348, pu + 0.008, -0.332, platTop, cY - platTop, steel);
    });
    if (on) f.rbox(b.e, cU0 + 0.05, -0.31, cU1 - 0.05, -0.29, cY - 0.008, 0.007, WARM_GLOW, { e: 0.85 });
    bench(f, cU0 + 0.14, -0.28, true, platTop);
    bench(f, cU1 - 0.14, -0.28, true, platTop);
    lampPost(f, (cU0 + cU1) * 0.5 - 0.2, -0.28, platTop, 0.09, on);
    lampPost(f, (cU0 + cU1) * 0.5 + 0.17, -0.28, platTop, 0.09, on);
  }

  // ---------------------------------------------------------------- 2b. the opposite platform (+v), mirrored
  f.rbox(s, -0.47, 0.2, 0.47, 0.41, D, PH, stone);
  f.rbox(s, -0.46, 0.202, 0.46, 0.222, platTop, 0.003, TACTILE);
  const mirrorSegs: Array<[number, number]> = [];
  if (tU0 - 0.012 + 0.46 > 0.04) mirrorSegs.push([-0.46, tU0 - 0.012]);
  if (0.46 - (tU1 + 0.012) > 0.04) mirrorSegs.push([tU1 + 0.012, 0.46]);
  for (const [a, c] of mirrorSegs) {
    f.rbox(m, a, 0.398, c, 0.406, platTop + 0.036, 0.006, steel);
    detail(f, () => {
      for (let u = a + 0.01; u <= c; u += 0.14) f.box(m, u, platTop, 0.402, 0.006, 0.036, 0.006, steel);
    });
    farOnly(f, () => f.rbox(m, a, 0.398, c, 0.406, platTop, 0.036, steel));
  }
  if (cU1 - cU0 > 0.2) {
    const cY = platTop + 0.14;
    const roof2 = seed % 3 === 0 ? P.copperDark : seed % 3 === 1 ? shade(steel, 1.18) : slate;
    f.box(s, (cU0 + cU1) / 2, cY, 0.285, cU1 - cU0, 0.014, 0.23, roof2, { top: shade(roof2, 1.1), noBottom: false });
    f.rbox(m, cU0 - 0.004, 0.39, cU1 + 0.004, 0.405, cY - 0.012, 0.018, steel);
    const postU2 = [cU0 + 0.03, (cU0 + cU1) * 0.5 + (seed % 2 ? -0.02 : 0.02), cU1 - 0.03];
    detail(f, () => {
      for (const pu of postU2) f.cyl(m, pu, platTop, 0.34, 0.008, cY - platTop, steel, 6);
    });
    farOnly(f, () => {
      for (const pu of [postU2[0], postU2[2]]) f.rbox(m, pu - 0.008, 0.332, pu + 0.008, 0.348, platTop, cY - platTop, steel);
    });
    if (on) f.rbox(b.e, cU0 + 0.05, 0.29, cU1 - 0.05, 0.31, cY - 0.008, 0.007, WARM_GLOW, { e: 0.85 });
    bench(f, cU0 + 0.14, 0.28, false, platTop);
    bench(f, cU1 - 0.14, 0.28, false, platTop);
    lampPost(f, (cU0 + cU1) * 0.5 - 0.17, 0.28, platTop, 0.09, on);
    lampPost(f, (cU0 + cU1) * 0.5 + 0.2, 0.28, platTop, 0.09, on);
  }

  // ---------------------------------------------------------------- 3. stair-head / lift tower with roundel sign
  const vFace = columnToGround ? cvOut : -0.4; // street-facing face of the tower
  if (columnToGround) {
    f.rbox(s, tU0, cvOut, tU1, cvIn, gy - 0.02, tTop - gy + 0.02, brick, { top: stone });
  }
  // over-deck part (the whole tower when nothing reaches the ground)
  const oV0 = columnToGround ? cvIn : -0.4;
  f.rbox(s, tU0, oV0, tU1, -0.26, platTop, tTop - platTop, brick, { top: stone });
  plinth(f, tU0, vFace, tU1, -0.26, tTop, 0.014, stone, 0.005);
  f.hip(s, tMidU, tTop + 0.014, (vFace - 0.26) * 0.5, tU1 - tU0 + 0.016, -0.26 - vFace + 0.016, 0.06, slate);
  const glow = on ? WARM_GLOW : DARK_RECESS;
  const glowBat = on ? b.e : s;
  const glowE = on ? 0.85 : 0;
  // platform door on the +v face
  f.face(glowBat, tMidU, -0.26, 0, 1, -0.04, 0.04, platTop + 0.004, platTop + 0.1, glow, glowE, 0.003);
  // lift shaft glazing slit on the +u face of the street-side column (or the deck-side box)
  f.face(on ? b.e : b.g, tU1, (vFace + -0.26) * 0.5, 1, 0, -0.04, 0.04, platTop + 0.02, tTop - 0.03, on ? WARM_GLOW : WIN_DAY, on ? 0.7 : 0, 0.003);
  // roundel sign on the street (-v) face
  const rY = tTop - 0.06;
  discFace(f, s, tMidU, vFace, 0, -1, 0, rY, 0.038, P.bricks[1], 0.003);
  discFace(f, on ? b.e : s, tMidU, vFace, 0, -1, 0, rY, 0.028, on ? WARM_GLOW : CREAM_SIGN, 0.006, on ? 0.8 : 0);
  f.face(s, tMidU, vFace, 0, -1, -0.046, 0.046, rY - 0.006, rY + 0.006, steel, 0, 0.009);

  // glazed footbridge over both tracks, tower to the +v platform, with a stair head on the far platform
  const brY = D + 0.15; // underside: clear of the trains
  f.rbox(s, tU0, -0.26, tU1, 0.26, brY, 0.012, slate);
  f.rbox(b.g, tU0 + 0.004, -0.258, tU1 - 0.004, 0.258, brY + 0.0125, 0.048, WIN_DAY);
  f.rbox(s, tU0 - 0.004, -0.262, tU1 + 0.004, 0.262, brY + 0.062, 0.012, slate, { top: shade(slate, 1.12) });
  if (on) f.rbox(b.e, tU0 + 0.012, -0.24, tU1 - 0.012, 0.24, brY + 0.058, 0.004, WARM_GLOW, { e: 0.75 });
  f.rbox(s, tU0, 0.26, tU1, 0.4, platTop, tTop - platTop, brick, { top: stone });
  plinth(f, tU0, 0.26, tU1, 0.4, tTop, 0.014, stone, 0.005);
  f.hip(s, tMidU, tTop + 0.014, 0.33, tU1 - tU0 + 0.016, 0.14 + 0.016, 0.06, slate);
  f.face(glowBat, tMidU, 0.4, 0, 1, -0.04, 0.04, platTop + 0.004, platTop + 0.1, glow, glowE, 0.003);

  if (!stairsMode || !columnToGround) return;

  // ---------------------------------------------------------------- 4. open stair flight down to the street
  const sV0 = -0.485;
  const sV1 = -0.415;
  const n = Math.max(6, Math.min(18, Math.round((D - gy) / 0.041)));
  const tread = 0.0257;
  const rise = (D - gy) / n;
  const stepStone = shade(stone, 0.96);
  const stepTop = P.concrete[0];
  const stepHi = (i: number): number => tU0 - (n - 1 - i) * tread;
  for (let i = 0; i < n; i++) f.rbox(s, stepHi(i) - tread, sV0, stepHi(i), sV1, gy - 0.02, (i + 1) * rise + 0.02, stepStone, { top: stepTop });
  const topY = (i: number): number => gy + (i + 1) * rise;
  detail(f, () => {
    for (let j = 0; j + 1 < n; j += 2) {
      const u0 = stepHi(j) - tread;
      const u1 = stepHi(j + 1);
      const h = topY(j + 1) + 0.05 - topY(j);
      f.rbox(m, u0, sV0 + 0.004, u1, sV0 + 0.012, topY(j), h, steel);
      f.rbox(m, u0, sV1 - 0.012, u1, sV1 - 0.004, topY(j), h, steel);
    }
  });
  // stair door on the tower's -u face, just above the top tread
  f.face(glowBat, tU0, (sV0 + sV1) * 0.5, -1, 0, -0.03, 0.03, D + 0.004, D + 0.1, glow, glowE, 0.003);
  const footU = stepHi(0) - tread;

  // ---------------------------------------------------------------- 5. ticket kiosk (only when the ground beneath is bare)
  const kU0 = -0.485;
  const kU1 = footU - 0.045;
  if (o.under === null && kU1 - kU0 > 0.12) {
    const kV0 = -0.488;
    const kV1 = -0.39;
    const kH = 0.075;
    f.rbox(s, kU0, kV0, kU1, kV1, gy - 0.02, kH + 0.02, brick, { top: stone });
    f.rbox(s, kU0 - 0.008, kV0 - 0.006, kU1 + 0.008, kV1 + 0.006, gy + kH, 0.012, slate, { top: shade(slate, 1.12) });
    const kMidV = (kV0 + kV1) * 0.5;
    f.face(on ? b.e : b.g, kU1, kMidV, 1, 0, -0.035, 0.035, gy + 0.03, gy + 0.062, on ? WARM_GLOW : WIN_DAY, on ? 0.85 : 0, 0.003);
    const bU0 = kU0 + 0.03;
    const bU1 = kU1 - 0.03;
    const bY = gy + kH + 0.012;
    f.rbox(s, bU0, kV0 + 0.02, bU1, kV0 + 0.03, bY, 0.03, CREAM_SIGN);
    const mid = (bU0 + bU1) * 0.5;
    const half = (bU1 - bU0) * 0.4;
    if (on) f.face(b.e, mid, kV0 + 0.02, 0, -1, -half, half, bY + 0.006, bY + 0.024, WARM_GLOW, 0.8, 0.003);
    else f.face(s, mid, kV0 + 0.02, 0, -1, -half, half, bY + 0.006, bY + 0.024, steel, 0, 0.003);
    lampPost(f, kU1 + 0.02, -0.395, gy, 0.1, on);
  } else {
    lampPost(f, footU - 0.025, -0.45, gy, 0.1, on);
  }
}
