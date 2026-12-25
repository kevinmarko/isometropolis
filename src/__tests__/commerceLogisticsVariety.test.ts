/**
 * AD5 round 7 (docs/features/building-variety.md): the bank and stock-exchange designs in commerceVariants.ts and the
 * recycling, freight and parking designs in logisticsVariants.ts build finite, non-degenerate geometry with no
 * coplanar z-fighting, stay inside their lot at every rotation and merged size, go fully dark when unlit, derelict or
 * damaged, keep a light that reads at night when powered, stay within a triangle budget, and are actually picked by
 * the registry. Uses its own copy of the industrialVariety harness so the files merge independently.
 *
 * Batches are built with LOD enabled, as the renderer does, and every check runs on the near view (core + lodNear)
 * and the far view (core + lodFar) separately: the far view has no detail() geometry yet must still keep a bright
 * light. Each loop collects problems into a list and asserts once.
 */
import { describe, expect, it } from 'vitest';
import type { StructureType, Tile } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, Style, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { BUILDING_BUILDERS, DISTRICT_FREE_TYPES, districtVariant, pickVariant, type M2BuildingStructureType } from '../render3d/buildings/registry.ts';
import { buildBrickBourse, buildDriveUpBank, buildJewelBoxBank, buildPalazzoBank, buildTradingPavilion } from '../render3d/buildings/commerceVariants.ts';
import { buildCrossDock, buildDecoGarage, buildDropOffCentre, buildGoodsShed, buildParkAndRide, buildScrapYard } from '../render3d/buildings/logisticsVariants.ts';
import type { VisualDistrict } from '../render3d/buildings/districtStyle.ts';
import { buildStripMall, stripMallFront } from '../render3d/buildings/archetypes.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';

type P2 = [number, number];
const N = 14;

function mkTiles(): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < N; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < N; x++) row.push({ x, y, structure: 'none', zone: 'none', level: 1, multiTileOrigin: null } as unknown as Tile);
    rows.push(row);
  }
  return rows;
}

interface Built {
  b: { s: GeoBatch; e: GeoBatch; g: GeoBatch; m: GeoBatch };
}

type View = 'near' | 'far' | 'all';
const KEYS = ['s', 'e', 'g', 'm'] as const;

/** The batches drawn in one LOD view: near = core + lodNear, far = core + lodFar, all = every batch. */
function views(r: Built, view: View): GeoBatch[] {
  const out: GeoBatch[] = [];
  for (const k of KEYS) {
    const bat = r.b[k];
    out.push(bat);
    if (view !== 'far' && bat.lodNear) out.push(bat.lodNear);
    if (view !== 'near' && bat.lodFar) out.push(bat.lodFar);
  }
  return out;
}
const VIEWS: View[] = ['near', 'far'];

function build(
  fn: (lot: Lot) => void,
  o: { st?: StructureType; tiles?: Tile[][]; tx?: number; ty?: number; seed: number; style?: Style; era?: number; lit?: number; abandoned?: boolean; district?: VisualDistrict; level?: number; density?: number; w?: number; h?: number; water?: boolean[]; rot?: number; damaged?: boolean; season?: string }
): Built {
  const tiles = o.tiles ?? mkTiles();
  const tx = o.tx ?? 5, ty = o.ty ?? 5, w = o.w ?? 1, h = o.h ?? 1;
  const mk = (): GeoBatch => new GeoBatch().enableLod();
  const b = { s: mk(), e: mk(), g: mk(), m: mk() };
  const rot = o.rot ?? frontRot(tiles, tx, ty, w, h);
  const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
  const none = [false, false, false, false];
  const lot: Lot = {
    t: tiles[ty][tx],
    st: o.st ?? 'apartment',
    tx,
    ty,
    w,
    h,
    y0: 0,
    f,
    hu: f.odd ? h / 2 : w / 2,
    hv: f.odd ? w / 2 : h / 2,
    style: o.style ?? 'brick',
    theme: 'auto_era',
    level: o.level ?? 2,
    density: o.density ?? 2,
    era: o.era ?? 4,
    r: (salt: number) => hash01(tx + o.seed * 17, ty + o.seed * 31, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(o.water ?? none, rot),
    waterWorld: o.water ?? none,
    railSides: localSides(none, rot),
    railWorld: none,
    lit: o.lit ?? 0.7,
    abandoned: !!o.abandoned,
    damaged: !!o.damaged,
    scorched: false,
    civCol: rgb('#3b82f6'),
    season: o.season ?? 'Summer',
    district: o.district,
  };
  fn(lot);
  return { b };
}

/** Street along the front (world +Z row) and, for corners, down the +X side. */
function streetTiles(corner: boolean): Tile[][] {
  const t = mkTiles();
  for (let x = 0; x < N; x++) t[6][x].structure = 'road';
  if (corner) for (let y = 0; y < N; y++) t[y][6].structure = 'road';
  return t;
}

/* ---------------- coplanar overlap probe (same algorithm as T5-01) ---------------- */
function clip(poly: P2[], a: P2, b: P2): P2[] {
  if (poly.length === 0) return [];
  const ex = b[0] - a[0], ey = b[1] - a[1];
  const ins = (p: P2): number => ex * (p[1] - a[1]) - ey * (p[0] - a[0]);
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
    const dc = ins(cur), dp = ins(prev);
    if (dc >= 0) {
      if (dp < 0) { const t = dp / (dp - dc); out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]); }
      out.push(cur);
    } else if (dp >= 0) { const t = dp / (dp - dc); out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]); }
  }
  return out;
}
function area(poly: P2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(a) / 2;
}
function overlap(p: P2[], q: P2[]): number {
  const qa = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
  const c = qa >= 0 ? q : [q[0], q[2], q[1]];
  let poly = p;
  for (let i = 0; i < 3; i++) { poly = clip(poly, c[i], c[(i + 1) % 3]); if (poly.length < 3) return 0; }
  return area(poly);
}
function coplanarHits(bats: GeoBatch[]): number {
  interface T { n: number[]; d: number; v: number[]; c: number[]; bb: number[] }
  const buckets = new Map<string, T[]>();
  for (const bat of bats) {
    for (let i = 0; i < bat.pos.length; i += 9) {
      if (isSmokeEmis(bat.emis[i / 3])) continue; // animated smoke puffs never z-fight
      const v = Array.from(bat.pos.subarray(i, i + 9)), n = Array.from(bat.nor.subarray(i, i + 3));
      const d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
      const rec: T = { n, d, v, c: Array.from(bat.col.subarray(i, i + 3)), bb: [Math.min(v[0], v[3], v[6]), Math.max(v[0], v[3], v[6]), Math.min(v[1], v[4], v[7]), Math.max(v[1], v[4], v[7]), Math.min(v[2], v[5], v[8]), Math.max(v[2], v[5], v[8])] };
      const key = `${Math.round(n[0] * 20)}:${Math.round(n[1] * 20)}:${Math.round(n[2] * 20)}:${Math.round(d * 200)}`;
      (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(rec);
    }
  }
  let hits = 0;
  for (const list of buckets.values()) {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const rx = Math.abs(a.n[0]) < 0.8 ? 1 : 0, ry = Math.abs(a.n[0]) < 0.8 ? 0 : 1;
      let ux = ry * a.n[2], uy = -rx * a.n[2], uz = rx * a.n[1] - ry * a.n[0];
      const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
      const vx = a.n[1] * uz - a.n[2] * uy, vy = a.n[2] * ux - a.n[0] * uz, vz = a.n[0] * uy - a.n[1] * ux;
      const pr = (v: number[], k: number): P2 => [v[k] * ux + v[k + 1] * uy + v[k + 2] * uz, v[k] * vx + v[k + 1] * vy + v[k + 2] * vz];
      const pa = [pr(a.v, 0), pr(a.v, 3), pr(a.v, 6)];
      for (let j = i + 1; j < list.length; j++) {
        const q = list[j];
        if (a.bb[1] < q.bb[0] - 1e-4 || q.bb[1] < a.bb[0] - 1e-4 || a.bb[3] < q.bb[2] - 1e-4 || q.bb[3] < a.bb[2] - 1e-4 || a.bb[5] < q.bb[4] - 1e-4 || q.bb[5] < a.bb[4] - 1e-4) continue;
        if (a.n[0] * q.n[0] + a.n[1] * q.n[1] + a.n[2] * q.n[2] <= 0.999 || Math.abs(a.d - q.d) >= 1e-3) continue;
        if (Math.hypot(a.c[0] - q.c[0], a.c[1] - q.c[1], a.c[2] - q.c[2]) <= 0.05) continue;
        if (overlap(pa, [pr(q.v, 0), pr(q.v, 3), pr(q.v, 6)]) > 1e-3) hits++;
      }
    }
  }
  return hits;
}

/** Finite, non-degenerate, enough geometry and no coplanar overlap, on each LOD view. Returns problem strings. */
function check(label: string, r: Built, expectGeometry = true): string[] {
  const out: string[] = [];
  let tris = 0;
  for (const bat of views(r, 'all')) {
    tris += bat.pos.length / 9;
    for (let i = 0; i < bat.pos.length; i++) {
      if (!Number.isFinite(bat.pos[i])) { out.push(`${label}: non-finite coordinate at index ${i}`); break; }
    }
    for (let i = 0; i < bat.pos.length; i += 9) {
      const ax = bat.pos[i + 3] - bat.pos[i], ay = bat.pos[i + 4] - bat.pos[i + 1], az = bat.pos[i + 5] - bat.pos[i + 2];
      const bx = bat.pos[i + 6] - bat.pos[i], by = bat.pos[i + 7] - bat.pos[i + 1], bz = bat.pos[i + 8] - bat.pos[i + 2];
      const a2 = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
      if (!(a2 > 1e-8)) { out.push(`${label}: degenerate triangle at vertex ${i / 3}`); break; }
    }
  }
  if (expectGeometry && tris <= 20) out.push(`${label}: geometry (${tris} tris)`);
  for (const v of VIEWS) {
    const hits = coplanarHits(views(r, v));
    if (hits !== 0) out.push(`${label}: ${hits} coplanar z-fighting pair(s) in ${v} view`);
  }
  return out;
}

function maxEmis(bats: GeoBatch[]): number {
  let m = 0;
  for (const bat of bats) for (const e of bat.emis) if (!isSmokeEmis(e)) m = Math.max(m, e);
  return m;
}

/** Assert once; the message lists up to 12 offenders (each already names design, rotation and size). */
function expectNone(problems: string[]): void {
  expect(problems.length, problems.slice(0, 12).join('\n') + (problems.length > 12 ? `\n... ${problems.length - 12} more` : '')).toBe(0);
}

type Builder = (lot: Lot) => void;


/** World-space bounds on every batch (LOD ones included): inside the lot +-0.02 and never below ground, except `reach` metres over the water side. */
function inside(label: string, r: Built, tx: number, ty: number, w: number, h: number, waterSide = -1): string[] {
  const reach = 0.95;
  const lo = [tx - 0.02, ty - 0.02];
  const hi = [tx + w + 0.02 + (waterSide === 1 ? reach : 0), ty + h + 0.02 + (waterSide === 0 ? reach : 0)];
  const out: string[] = [];
  for (const bat of views(r, 'all')) {
    for (let i = 0; i < bat.pos.length; i += 3) {
      const x = bat.pos[i], y = bat.pos[i + 1], z = bat.pos[i + 2];
      let bad = '';
      if (x < lo[0]) bad = `minX ${x}`;
      else if (x > hi[0]) bad = `maxX ${x}`;
      else if (z < lo[1]) bad = `minZ ${z}`;
      else if (z > hi[1]) bad = `maxZ ${z}`;
      else if (waterSide < 0 && y < -0.005) bad = `minY ${y}`;
      if (bad) { out.push(`${label}: outside lot, ${bad} at vertex ${i / 3}`); break; }
    }
  }
  return out;
}

interface Design {
  name: string;
  fn: Builder;
  st: StructureType;
  eras: number[];
  /** Lot sizes to test: freight depots are always 2x1 (or 1x2 when rotated). */
  sizes: [number, number][];
  /** [near, far] triangle budget, from the base design's measured counts (see the budget test). */
  budget: [number, number];
}
const ANY: [number, number][] = [[1, 1], [2, 1], [1, 2], [2, 2]];
const FREIGHT: [number, number][] = [[2, 1], [1, 2]];
// Every round 7 design is cheaper than the base it stands in for (base, near / far, 3-seed average: bank ~890-1820 /
// ~415-930, stock exchange ~1830-3280 / ~870-1260, recycling ~810-860 / ~700, freight ~840-910 / ~710-740, parking
// ~350 / ~330). So the budgets are ~1.5x each design's own measured worst size (near / far when written: palazzo
// 746/672, jewel box 428/262, drive-up 304/152, bourse 516/504, pavilion 1416/616, scrap yard 354/190, drop-off
// 280/250, goods shed 568/358, cross-dock 186/156, Deco garage 320/272, park-and-ride 376/234): a budget taken from
// the base would let a design double before this test noticed.
const DESIGNS: Design[] = [
  { name: 'palazzoBank', fn: buildPalazzoBank, st: 'bank', eras: [2, 3], sizes: ANY, budget: [1150, 1000] },
  { name: 'jewelBoxBank', fn: buildJewelBoxBank, st: 'bank', eras: [3, 4], sizes: ANY, budget: [650, 420] },
  { name: 'driveUpBank', fn: buildDriveUpBank, st: 'bank', eras: [4, 5], sizes: ANY, budget: [480, 260] },
  { name: 'brickBourse', fn: buildBrickBourse, st: 'stock_exchange', eras: [3, 4], sizes: ANY, budget: [800, 780] },
  { name: 'tradingPavilion', fn: buildTradingPavilion, st: 'stock_exchange', eras: [5], sizes: ANY, budget: [2200, 950] },
  { name: 'scrapYard', fn: buildScrapYard, st: 'recycling_center', eras: [2, 3], sizes: ANY, budget: [560, 320] },
  { name: 'dropOffCentre', fn: buildDropOffCentre, st: 'recycling_center', eras: [4, 5], sizes: ANY, budget: [440, 400] },
  { name: 'goodsShed', fn: buildGoodsShed, st: 'freight_depot', eras: [2, 3], sizes: FREIGHT, budget: [880, 560] },
  { name: 'crossDock', fn: buildCrossDock, st: 'freight_depot', eras: [4, 5], sizes: FREIGHT, budget: [300, 250] },
  { name: 'decoGarage', fn: buildDecoGarage, st: 'parking_garage', eras: [3, 4], sizes: ANY, budget: [500, 420] },
  { name: 'parkAndRide', fn: buildParkAndRide, st: 'parking_garage', eras: [4, 5], sizes: ANY, budget: [580, 360] },
];

/**
 * Share of the lot's interior (0.15 in from each edge, so perimeter fences do not count) covered by geometry raised
 * above the ground pads (y > 0.03): each raised triangle marks the 0.125-tile cells its x/z bounding box overlaps.
 */
function raisedCover(r: Built, tx: number, ty: number, w: number, h: number): number {
  const C = 0.125, m = 0.15;
  const nx = Math.floor((w - 2 * m) / C), nz = Math.floor((h - 2 * m) / C);
  const hit = new Uint8Array(nx * nz);
  for (const bat of views(r, 'near')) {
    const p = bat.pos;
    for (let i = 0; i < p.length; i += 9) {
      if (Math.max(p[i + 1], p[i + 4], p[i + 7]) <= 0.03) continue;
      const a0 = Math.floor((Math.min(p[i], p[i + 3], p[i + 6]) - tx - m) / C), a1 = Math.floor((Math.max(p[i], p[i + 3], p[i + 6]) - tx - m) / C);
      const b0 = Math.floor((Math.min(p[i + 2], p[i + 5], p[i + 8]) - ty - m) / C), b1 = Math.floor((Math.max(p[i + 2], p[i + 5], p[i + 8]) - ty - m) / C);
      for (let b = Math.max(0, b0); b <= Math.min(nz - 1, b1); b++) for (let a = Math.max(0, a0); a <= Math.min(nx - 1, a1); a++) hit[b * nx + a] = 1;
    }
  }
  return hit.reduce((s, v) => s + v, 0) / hit.length;
}

/**
 * Minimum raised cover on merged lots, by side length. Measured: with lotScale.ts the five designs cover 0.20-0.30
 * of a 2x2 interior and 0.14-0.20 of a 3x3; built unscaled (the old corner-sitting look) 0.09-0.17 and 0.03-0.08.
 */
const COVER_MIN: Record<number, number> = { 2: 0.18, 3: 0.11 };
const tris = (r: Built, v: View = 'all'): number => views(r, v).reduce((a, b) => a + b.pos.length / 9, 0);

describe('AD5 round 7: commerce and logistics variety', () => {
  it('designs: clean, inside the lot, grounded on street and corner lots', () => {
    const problems: string[] = [];
    for (const d of DESIGNS) {
      for (const [w, h] of d.sizes) {
        for (const corner of [false, true]) {
          for (let seed = 0; seed < 3; seed++) {
            const era = d.eras[seed % d.eras.length];
            const tx = 4, ty = 6 - h;
            const label = `${d.name} ${w}x${h} corner=${corner} era=${era} seed=${seed}`;
            const r = build(d.fn, { st: d.st, seed, tx, ty, w, h, era, level: 1 + seed, tiles: streetTiles(corner) });
            problems.push(...check(label, r), ...inside(label, r, tx, ty, w, h));
          }
        }
      }
    }
    expectNone(problems);
  }, 120_000);

  it('designs: clean and inside the lot at all 4 rotations', () => {
    const problems: string[] = [];
    for (const d of DESIGNS) {
      for (const [w, h] of d.sizes) {
        for (let rot = 0; rot < 4; rot++) {
          for (let seed = 0; seed < 2; seed++) {
            const era = d.eras[(seed + rot) % d.eras.length];
            const label = `${d.name} ${w}x${h} rot=${rot} era=${era} seed=${seed}`;
            const r = build(d.fn, { st: d.st, seed, tx: 4, ty: 4, w, h, era, level: 1 + seed * 2, rot });
            problems.push(...check(label, r), ...inside(label, r, 4, 4, w, h));
          }
        }
      }
    }
    expectNone(problems);
  }, 120_000);

  it('round 7 follow-up: designs tuned for 1x1 scale up to fill merged 2x2 and 3x3 lots (lotScale.ts)', () => {
    const problems: string[] = [];
    for (const d of DESIGNS.filter((x) => x.name === 'scrapYard' || x.name === 'dropOffCentre')) {
      const label = d.name;
      for (const n of [2, 3]) {
        for (let rot = 0; rot < 4; rot++) {
          const r = build(d.fn, { st: d.st, seed: 1, tx: 3, ty: 3, w: n, h: n, era: d.eras[0], level: 4, rot });
          const cover = raisedCover(r, 3, 3, n, n);
          if (cover < COVER_MIN[n]) problems.push(`${label} ${n}x${n} rot=${rot}: raised geometry covers ${(cover * 100).toFixed(0)}% of the lot interior`);
        }
      }
    }
    expectNone(problems);
  });

  it('strip mall on a corner lot puts its car park on the main street (the longer street run), not the side street', () => {
    // 1x1 corner lot at (5,5): one street along its +Z side (row 6) and one along its +X side (column 6). Both
    // count one tile, so frontRot settles the tie on +Z. Each case makes one of the two a through road and the other
    // a 3-tile stub, then checks where the building's bulk sits: the car park side is the open one.
    const tilesWith = (mainX: boolean): Tile[][] => {
      const t = mkTiles();
      for (let i = 0; i < N; i++) {
        if (mainX || (i >= 4 && i <= 6)) t[i][6].structure = 'road'; // the +X street (column 6)
        if (!mainX || (i >= 4 && i <= 6)) t[6][i].structure = 'road'; // the +Z street (row 6)
      }
      return t;
    };
    const problems: string[] = [];
    for (const mainX of [false, true]) {
      for (let seed = 0; seed < 3; seed++) {
        const tiles = tilesWith(mainX);
        const rot = frontRot(tiles, 5, 5, 1, 1);
        const side = stripMallFront({ tiles, tx: 5, ty: 5, w: 1, h: 1, f: new Frame({} as never, 5.5, 5.5, 0, rot) });
        const r = build(buildStripMall, { st: 'emporium', seed, tx: 5, ty: 5, era: 4, level: 2, tiles });
        const label = `strip mall main=${mainX ? '+X' : '+Z'} seed=${seed}`;
        problems.push(...check(label, r), ...inside(label, r, 5, 5, 1, 1));
        // area-weighted centroid of raised upward faces: the shop block's roof dominates (it sits at the back, away
        // from the car park); a vertex average would follow the many small faces of the pylon sign instead
        let sx = 0, sz = 0, sa = 0;
        for (const bat of views(r, 'near')) {
          const p = bat.pos;
          for (let i = 0; i < p.length; i += 9) {
            if (Math.min(p[i + 1], p[i + 4], p[i + 7]) < 0.05) continue;
            const ux = p[i + 3] - p[i], uz = p[i + 5] - p[i + 2], vx = p[i + 6] - p[i], vz = p[i + 8] - p[i + 2];
            const a = Math.abs(ux * vz - uz * vx) / 2; // x/z projected area, ~0 for walls
            sx += a * (p[i] + p[i + 3] + p[i + 6]) / 3; sz += a * (p[i + 2] + p[i + 5] + p[i + 8]) / 3; sa += a;
          }
        }
        const dx = sx / sa - 5.5, dz = sz / sa - 5.5;
        const awayFromMain = mainX ? dx < -0.08 && Math.abs(dz) < Math.abs(dx) : dz < -0.08 && Math.abs(dx) < Math.abs(dz);
        if (!awayFromMain) problems.push(`${label}: block centroid offset (${dx.toFixed(2)}, ${dz.toFixed(2)}), car park side ${side}`);
      }
    }
    expectNone(problems);
  });

  it('merged lots (3x2 up to 4x4) stay inside the lot and draw at most 1.1x the 2x2 count (footprints are capped)', () => {
    const problems: string[] = [];
    for (const d of DESIGNS) {
      if (d.sizes === FREIGHT) continue; // freight depots are always 2x1
      for (let seed = 0; seed < 2; seed++) {
        const era = d.eras[seed % d.eras.length];
        const base = tris(build(d.fn, { st: d.st, seed, tx: 3, ty: 3, w: 2, h: 2, era, level: 4, rot: 0 }));
        for (const [w, h] of [[3, 2], [2, 3], [3, 3], [4, 3], [4, 4]] as [number, number][]) {
          for (let rot = 0; rot < 4; rot++) {
            const label = `${d.name} ${w}x${h} rot=${rot} era=${era} seed=${seed}`;
            const r = build(d.fn, { st: d.st, seed, tx: 3, ty: 3, w, h, era, level: 4, rot });
            problems.push(...check(label, r), ...inside(label, r, 3, 3, w, h));
            const n = tris(r);
            if (n > base * 1.1) problems.push(`${label}: ${n} tris > 1.1x the 2x2 count ${base}`);
          }
        }
      }
    }
    expectNone(problems);
  }, 180_000);

  it('dark lots: nothing emissive when unlit, derelict or damaged; powered keeps an e >= 0.9 light outside detail() (far view)', () => {
    const problems: string[] = [];
    for (const d of DESIGNS) {
      for (const [w, h] of d.sizes) {
        for (let seed = 0; seed < 3; seed++) {
          const era = d.eras[seed % d.eras.length];
          const tag = `${d.name} ${w}x${h} era=${era} seed=${seed}`;
          const mk = (x: Record<string, unknown>): Built => build(d.fn, { st: d.st, seed, tx: 4, ty: 6 - h, w, h, era, tiles: streetTiles(false), ...x });
          const dark = maxEmis(views(mk({ lit: 0 }), 'all'));
          if (dark !== 0) problems.push(`${tag}: unlit emissive ${dark}`);
          const derelict = maxEmis(views(mk({ abandoned: true }), 'all'));
          if (derelict !== 0) problems.push(`${tag}: derelict emissive ${derelict}`);
          const damaged = maxEmis(views(mk({ damaged: true, lit: 0.2 }), 'all'));
          if (damaged !== 0) problems.push(`${tag}: damaged emissive ${damaged}`);
          const powered = mk({ lit: 0.75 });
          for (const v of VIEWS) {
            const e = maxEmis(views(powered, v));
            if (e < 0.9) problems.push(`${tag}: powered ${v} view brightest e=${e} < 0.9`);
          }
        }
      }
    }
    expectNone(problems);
  }, 60_000);

  it('triangle budget: each design stays within ~1.5x its own measured count (all are cheaper than their base)', () => {
    const problems: string[] = [];
    for (const d of DESIGNS) {
      for (const [w, h] of d.sizes) {
        for (const era of d.eras) {
          for (let seed = 0; seed < 3; seed++) {
            const r = build(d.fn, { st: d.st, seed, tx: 4, ty: 6 - h, w, h, era, level: 3, tiles: streetTiles(false) });
            const near = tris(r, 'near'), far = tris(r, 'far');
            const [nearMax, farMax] = d.budget;
            if (near > nearMax || far > farMax) problems.push(`${d.name} ${w}x${h} era=${era} seed=${seed}: near ${near} / far ${far} over ${nearMax} / ${farMax}`);
          }
        }
      }
    }
    expectNone(problems);
  }, 60_000);

  it('district-free round 7 types pick the same design in every district; banks do read it', () => {
    // registry.ts skips lotDistrict for DISTRICT_FREE_TYPES. If one of these starts to depend on the district, this
    // fails: take the type out of DISTRICT_FREE_TYPES first.
    const DISTRICTS: VisualDistrict[] = ['oldtown', 'financial', 'port', 'portFringe', 'mixed'];
    const round7: StructureType[] = ['stock_exchange', 'recycling_center', 'freight_depot', 'parking_garage'];
    for (const st of round7) expect(DISTRICT_FREE_TYPES.has(st as never), `${st} district-free`).toBe(true);
    expect(DISTRICT_FREE_TYPES.has('bank' as never)).toBe(false);
    const problems: string[] = [];
    let bankDiffers = 0;
    for (const st of [...round7, 'bank' as StructureType]) {
      for (const era of [1, 2, 3, 4, 5]) {
        for (let seed = 0; seed < 40; seed++) {
          let lot: Lot | undefined;
          build((l) => { lot = l; }, { st, seed, era, w: st === 'freight_depot' ? 2 : 1 + (seed % 2), h: 1 });
          const l = lot!;
          const picks = new Set(DISTRICTS.map((d) => districtVariant(st as never, l, d)));
          if (st === 'bank') bankDiffers += picks.size > 1 ? 1 : 0;
          else if (picks.size > 1) problems.push(`${st} era=${era} seed=${seed}: ${picks.size} different picks across districts`);
        }
      }
    }
    expectNone(problems);
    expect(bankDiffers, 'bank picks depend on the district').toBeGreaterThan(10);
  });

  it('registry routes round 7 lots to the new designs on some lots, and keeps the base design too', () => {
    // Each design has about the same odds as any one catalog design (cityMix.ts), so count over many lots: every
    // expected design must appear somewhere, and so must the base design.
    const cases: { st: StructureType; district: VisualDistrict; era: number; expect: [string, Builder][]; w?: number }[] = [
      { st: 'bank', district: 'mixed', era: 2, expect: [['palazzoBank', buildPalazzoBank]] },
      { st: 'bank', district: 'mixed', era: 3, expect: [['palazzoBank', buildPalazzoBank], ['jewelBoxBank', buildJewelBoxBank]] },
      { st: 'bank', district: 'financial', era: 3, expect: [['palazzoBank', buildPalazzoBank]] },
      { st: 'bank', district: 'mixed', era: 4, expect: [['jewelBoxBank', buildJewelBoxBank], ['driveUpBank', buildDriveUpBank]] },
      { st: 'bank', district: 'mixed', era: 5, expect: [['driveUpBank', buildDriveUpBank]] },
      { st: 'stock_exchange', district: 'financial', era: 3, expect: [['brickBourse', buildBrickBourse]] },
      { st: 'stock_exchange', district: 'financial', era: 5, expect: [['tradingPavilion', buildTradingPavilion]] },
      { st: 'recycling_center', district: 'mixed', era: 2, expect: [['scrapYard', buildScrapYard]] },
      { st: 'recycling_center', district: 'mixed', era: 5, expect: [['dropOffCentre', buildDropOffCentre]] },
      { st: 'freight_depot', district: 'mixed', era: 3, expect: [['goodsShed', buildGoodsShed]], w: 2 },
      { st: 'freight_depot', district: 'mixed', era: 4, expect: [['crossDock', buildCrossDock]], w: 2 },
      { st: 'parking_garage', district: 'mixed', era: 3, expect: [['decoGarage', buildDecoGarage]] },
      { st: 'parking_garage', district: 'mixed', era: 4, expect: [['decoGarage', buildDecoGarage], ['parkAndRide', buildParkAndRide]] },
      { st: 'parking_garage', district: 'mixed', era: 5, expect: [['parkAndRide', buildParkAndRide]] },
    ];
    const wide: Tile[][] = Array.from({ length: 64 }, (_, y) => Array.from({ length: 64 }, (_, x) => ({ x, y, structure: 'none', zone: 'none', level: 1, multiTileOrigin: null }) as unknown as Tile));
    for (const c of cases) {
      const count = new Map<string, number>();
      for (let i = 0; i < 1600; i++) {
        let lot: Lot | undefined;
        build((l) => { lot = l; }, { st: c.st, seed: 0, tx: 2 + (i % 40) , ty: 2 + Math.floor(i / 40), w: c.w ?? 1, h: 1, era: c.era, district: c.district, tiles: wide });
        const picked = pickVariant(c.st as M2BuildingStructureType, lot!, c.district);
        const name = picked === null ? 'base' : (c.expect.find(([, fn]) => fn === picked)?.[0] ?? 'catalog');
        count.set(name, (count.get(name) ?? 0) + 1);
      }
      for (const [name] of c.expect) expect(count.get(name) ?? 0, `${c.st}/${c.district}/era${c.era}: ${name} picked`).toBeGreaterThan(0);
      expect(count.get('base') ?? 0, `${c.st}/${c.district}/era${c.era}: base design kept too`).toBeGreaterThan(0);
    }
    const SEEDS = 80;
    // the guards: no jewel box in the financial district, no drive-up bank in the old town
    for (let seed = 0; seed < SEEDS; seed++) {
      for (const [district, era, fn, name] of [['financial', 4, buildJewelBoxBank, 'jewelBox'], ['oldtown', 5, buildDriveUpBank, 'driveUp']] as [VisualDistrict, number, Builder, string][]) {
        const o = { st: 'bank' as StructureType, seed, tx: 4, ty: 5, era, district, tiles: streetTiles(false) };
        expect(tris(build(BUILDING_BUILDERS.bank, o)), `${name} in ${district} seed=${seed}`).not.toBe(tris(build(fn, o)));
      }
    }
  }, 120_000);
});
