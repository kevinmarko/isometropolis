/**
 * AD5 round 6 (docs/features/building-variety.md): the farm designs in ruralVariants.ts and the utility designs in
 * utilityVariants.ts build finite, non-degenerate geometry with no coplanar z-fighting, stay inside their lot, go
 * fully dark when unlit, derelict or damaged, keep a light that reads at night when powered, stay within a triangle
 * budget (farms are common), and are actually picked by the registry. Uses its own copy of the industrialVariety
 * harness so the files merge independently.
 *
 * Batches are built with LOD enabled, as the renderer does, and every check runs on the near view (core + lodNear)
 * and the far view (core + lodFar) separately: the far view has no detail() geometry yet must still keep a bright
 * light. Each loop collects problems into a list and asserts once, so a failure names the design, rotation and
 * coordinate without paying for one expect() call per vertex.
 */
import { describe, expect, it } from 'vitest';
import type { StructureType, Tile } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, Style, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { BUILDING_BUILDERS, DISTRICT_FREE_TYPES, districtVariant } from '../render3d/buildings/registry.ts';
import { buildDairyFarm, buildGrainFarm, buildLonghouseFarm, buildOrchard, buildVineyard } from '../render3d/buildings/ruralVariants.ts';
import { buildCoalStation, buildGasworks } from '../render3d/buildings/powerVariants.ts';
import { buildBrickSubstation, buildGisHall, buildPumpingStation, buildTransmissionYard, isLoneAqueduct } from '../render3d/buildings/utilityVariants.ts';
import type { VisualDistrict } from '../render3d/buildings/districtStyle.ts';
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

const SIZES: [number, number][] = [[1, 1], [2, 1], [2, 2]];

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


const FARMS: [string, Builder, number[]][] = [
  ['longhouseFarm', buildLonghouseFarm, [1, 2]],
  ['dairyFarm', buildDairyFarm, [3, 4, 5]],
  ['grainFarm', buildGrainFarm, [4, 5]],
  ['orchard', buildOrchard, [2, 3, 4, 5]],
  ['vineyard', buildVineyard, [2, 3, 5]],
];
const UTILITIES: [string, Builder, number[]][] = [
  ['brickSubstation', buildBrickSubstation, [3, 4]],
  ['transmissionYard', buildTransmissionYard, [4, 5]],
  ['gisHall', buildGisHall, [5]],
];
const LAND = [...FARMS, ...UTILITIES];

/** A lone aqueduct lot (the pumping station is 1x1 only and stands on raised, unflattened ground). */
function pumpLot(seed: number, era: number, extra: Record<string, unknown> = {}): Built {
  const tiles = mkTiles();
  for (const row of tiles) for (const t of row) Object.assign(t, { elevation: 1, terrain: 'grass' });
  tiles[5][5].structure = 'aqueduct';
  return build(buildPumpingStation, { st: 'aqueduct', seed, tx: 5, ty: 5, era, tiles, ...extra });
}

describe('AD5 round 6: farm and utility variety', () => {
  it('designs: clean, inside the lot, grounded on 1x1 / 2x1 / 2x2 street and corner lots', () => {
    const problems: string[] = [];
    for (const [name, fn, eras] of LAND) {
      for (const [w, h] of SIZES) {
        for (const corner of [false, true]) {
          for (let seed = 0; seed < 3; seed++) {
            const era = eras[seed % eras.length];
            const tx = 4, ty = 6 - h;
            const label = `${name} ${w}x${h} corner=${corner} era=${era} seed=${seed}`;
            const r = build(fn, { seed, tx, ty, w, h, era, level: 1 + seed, tiles: streetTiles(corner) });
            problems.push(...check(label, r), ...inside(label, r, tx, ty, w, h));
          }
        }
      }
    }
    for (const era of [3, 4, 5]) {
      for (let seed = 0; seed < 4; seed++) {
        const label = `pumpingStation era=${era} seed=${seed}`;
        const r = pumpLot(seed, era);
        problems.push(...check(label, r), ...inside(label, r, 5, 5, 1, 1));
      }
    }
    expectNone(problems);
  }, 120_000);

  it('designs: clean and inside the lot at all 4 rotations on 1x1, 1x2, 2x1 and 2x2 lots', () => {
    const problems: string[] = [];
    for (const [name, fn, eras] of LAND) {
      for (const [w, h] of [[1, 1], [1, 2], [2, 1], [2, 2]] as [number, number][]) {
        for (let rot = 0; rot < 4; rot++) {
          for (let seed = 0; seed < 2; seed++) {
            const era = eras[(seed + rot) % eras.length];
            const label = `${name} ${w}x${h} rot=${rot} era=${era} seed=${seed}`;
            const r = build(fn, { seed, tx: 4, ty: 4, w, h, era, level: 1 + seed * 2, rot });
            problems.push(...check(label, r), ...inside(label, r, 4, 4, w, h));
          }
        }
      }
    }
    for (let rot = 0; rot < 4; rot++) {
      for (const era of [3, 4, 5]) {
        const label = `pumpingStation rot=${rot} era=${era}`;
        const r = pumpLot(rot, era, { rot });
        problems.push(...check(label, r), ...inside(label, r, 5, 5, 1, 1));
      }
    }
    expectNone(problems);
  }, 120_000);

  it('seasonal farms: orchards and vineyards stay clean in autumn and winter', () => {
    const problems: string[] = [];
    for (const [name, fn] of [['orchard', buildOrchard], ['vineyard', buildVineyard]] as [string, Builder][]) {
      for (const season of ['Spring', 'Autumn', 'Winter']) {
        for (const [w, h] of [[1, 1], [2, 2]] as [number, number][]) {
          const label = `${name} ${season} ${w}x${h}`;
          const r = build(fn, { seed: 2, tx: 4, ty: 6 - h, w, h, era: 3, season, tiles: streetTiles(false) });
          problems.push(...check(label, r), ...inside(label, r, 4, 6 - h, w, h));
        }
      }
    }
    expectNone(problems);
  }, 60_000);

  it('dark lots: nothing emissive when unlit, derelict or damaged; powered keeps an e >= 0.9 light outside detail() (far view)', () => {
    const problems: string[] = [];
    const run = (tag: string, mk: (o: Record<string, unknown>) => Built): void => {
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
    };
    for (const [name, fn, eras] of LAND) {
      for (const [w, h] of [...SIZES, [1, 2]] as [number, number][]) {
        for (let seed = 0; seed < 3; seed++) {
          const era = eras[seed % eras.length];
          run(`${name} ${w}x${h} era=${era} seed=${seed}`, (x) => build(fn, { seed, tx: 4, ty: 6 - h, w, h, era, tiles: streetTiles(false), ...x }));
        }
      }
    }
    for (const era of [3, 4, 5]) run(`pumpingStation era=${era}`, (x) => pumpLot(1, era, x));
    expectNone(problems);
  }, 60_000);

  it('triangle budget: farms (common on the map) stay near the base farm; utilities stay close to their base designs', () => {
    // base farm is ~400-430 near / ~290-375 far on 1x1 and ~530 / ~390-490 on 2x2 (pr24 review #1: four of the five
    // new designs were 2-3x that). Farm budgets are ~1.5x the base farm; base substation is ~930-1280 near.
    const budget = (name: string, w: number, h: number): [number, number] => {
      if (!FARMS.some(([n]) => n === name)) return [1400, 900];
      return w * h > 1 ? [720, 560] : [620, 460];
    };
    const problems: string[] = [];
    for (const [name, fn, eras] of LAND) {
      for (const [w, h] of [[1, 1], [2, 2]] as [number, number][]) {
        for (const era of eras) {
          for (let seed = 0; seed < 3; seed++) {
            const r = build(fn, { seed, tx: 4, ty: 6 - h, w, h, era, level: 3, tiles: streetTiles(false) });
            const [nearMax, farMax] = budget(name, w, h);
            const near = views(r, 'near').reduce((a, b) => a + b.pos.length / 9, 0);
            const far = views(r, 'far').reduce((a, b) => a + b.pos.length / 9, 0);
            if (near > nearMax || far > farMax) problems.push(`${name} ${w}x${h} era=${era} seed=${seed}: near ${near} / far ${far} over ${nearMax} / ${farMax}`);
          }
        }
      }
    }
    expectNone(problems);
  }, 60_000);

  it('district-free types (farm, aqueduct, power plant) pick the same design in every district, so skipping lotDistrict is safe', () => {
    // registry.ts skips lotDistrict for DISTRICT_FREE_TYPES (PR #24 review, finding 2). If a design starts to depend on
    // the district, this fails: take the type out of DISTRICT_FREE_TYPES first.
    const DISTRICTS: VisualDistrict[] = ['oldtown', 'financial', 'port', 'portFringe', 'mixed'];
    const problems: string[] = [];
    for (const st of DISTRICT_FREE_TYPES) {
      for (const era of [1, 2, 3, 4, 5]) {
        for (let seed = 0; seed < 40; seed++) {
          let lot: Lot | undefined;
          build((l) => { lot = l; }, { st: st as StructureType, seed, era, w: 1 + (seed % 2), h: 1 });
          if (!lot) throw new Error('build() did not call the builder');
          const l = lot;
          const picks = new Set(DISTRICTS.map((d) => districtVariant(st, l, d)));
          if (picks.size > 1) problems.push(`${st} era=${era} seed=${seed}: ${picks.size} different picks across districts`);
        }
      }
    }
    expectNone(problems);
  });

  it('orchard crowns have a trunk in the far view too (no floating crowns): at least one trunk cone per tree', () => {
    // A trunk is a 4-triangle cone standing on the ground (min y = Y0) and rising into the crown above.
    const GROUND = 0.008;
    const trunkTris = (r: Built, view: View): number => {
      let n = 0;
      for (const bat of views(r, view)) {
        const p = bat.pos;
        for (let i = 0; i + 8 < p.length; i += 9) {
          const ys = [p[i + 1], p[i + 4], p[i + 7]];
          const lo = Math.min(...ys), hi = Math.max(...ys);
          if (Math.abs(lo - GROUND) > 1e-6 || hi - GROUND < 0.04 || hi - GROUND > 0.1) continue;
          const xs = [p[i], p[i + 3], p[i + 6]], zs = [p[i + 2], p[i + 5], p[i + 8]];
          if (Math.max(...xs) - Math.min(...xs) < 0.02 && Math.max(...zs) - Math.min(...zs) < 0.02) n++;
        }
      }
      return n;
    };
    for (const season of ['Summer', 'Winter']) {
      for (const [w, h, trees] of [[1, 1, 9], [2, 2, 12]] as [number, number, number][]) {
        const r = build(buildOrchard, { seed: 1, tx: 4, ty: 6 - h, w, h, era: 3, season, tiles: streetTiles(false) });
        expect(trunkTris(r, 'far')).toBeGreaterThanOrEqual(trees * 4);
        expect(trunkTris(r, 'near')).toBeGreaterThanOrEqual(trees * 4);
      }
    }
  });

  it('isLoneAqueduct: only an unconnected, dry-land aqueduct tile becomes a pumping station', () => {
    const lot = (mut: (t: Tile[][]) => void): Lot => {
      const tiles = mkTiles();
      for (const row of tiles) for (const t of row) Object.assign(t, { elevation: 1 });
      tiles[5][5].structure = 'aqueduct';
      mut(tiles);
      let captured: Lot | null = null;
      build((l) => { captured = l; }, { st: 'aqueduct', seed: 0, tx: 5, ty: 5, tiles });
      return captured!;
    };
    expect(isLoneAqueduct(lot(() => {}))).toBe(true);
    expect(isLoneAqueduct(lot((t) => { t[5][6].structure = 'aqueduct'; }))).toBe(false);
    expect(isLoneAqueduct(lot((t) => { t[4][5].structure = 'canal'; }))).toBe(false);
    expect(isLoneAqueduct(lot((t) => { (t[6][5] as Tile & { waterPipe?: boolean }).waterPipe = true; }))).toBe(false);
    expect(isLoneAqueduct(lot((t) => { Object.assign(t[5][5], { elevation: 0 }); }))).toBe(false);
  });

  it('registry routes farm / substation / aqueduct / power_plant lots to the new designs part of the time', () => {
    // Fingerprint each design by its triangle count on a fixed lot, then count which fingerprints the registry
    // produces over many seeds. Every new design must appear, and the base design must survive somewhere too.
    const cases: { st: StructureType; district: VisualDistrict; era: number; expect: [string, Builder][]; pump?: boolean }[] = [
      { st: 'farm', district: 'mixed', era: 1, expect: [['longhouseFarm', buildLonghouseFarm]] },
      { st: 'farm', district: 'mixed', era: 2, expect: [['longhouseFarm', buildLonghouseFarm], ['orchard', buildOrchard], ['vineyard', buildVineyard]] },
      { st: 'farm', district: 'mixed', era: 3, expect: [['dairyFarm', buildDairyFarm], ['orchard', buildOrchard], ['vineyard', buildVineyard]] },
      { st: 'farm', district: 'mixed', era: 5, expect: [['grainFarm', buildGrainFarm], ['dairyFarm', buildDairyFarm], ['orchard', buildOrchard], ['vineyard', buildVineyard]] },
      { st: 'substation', district: 'mixed', era: 3, expect: [['brickSubstation', buildBrickSubstation]] },
      { st: 'substation', district: 'mixed', era: 4, expect: [['brickSubstation', buildBrickSubstation], ['transmissionYard', buildTransmissionYard]] },
      { st: 'substation', district: 'mixed', era: 5, expect: [['transmissionYard', buildTransmissionYard], ['gisHall', buildGisHall]] },
      { st: 'substation', district: 'financial', era: 5, expect: [['gisHall', buildGisHall]] },
      { st: 'power_plant', district: 'mixed', era: 2, expect: [['gasworks', buildGasworks]] },
      { st: 'power_plant', district: 'mixed', era: 3, expect: [['gasworks', buildGasworks], ['coalStation', buildCoalStation]] },
      // utilities overhaul: power_plant is the Coal plant now; wind / solar / gas are real structure types (utilityPlants.ts)
      { st: 'power_plant', district: 'portFringe', era: 4, expect: [['coalStation', buildCoalStation]] },
      { st: 'power_plant', district: 'mixed', era: 5, expect: [['coalStation', buildCoalStation]] },
      { st: 'aqueduct', district: 'mixed', era: 3, expect: [['pumpingStation', buildPumpingStation]], pump: true },
      { st: 'aqueduct', district: 'mixed', era: 5, expect: [['pumpingStation', buildPumpingStation]], pump: true },
    ];
    const tris = (r: Built): number => views(r, 'all').reduce((a, b) => a + b.pos.length / 9, 0);
    const SEEDS = 80;
    for (const c of cases) {
      const want = new Map<string, number>();
      for (let seed = 0; seed < SEEDS; seed++) {
        let tiles = streetTiles(false);
        let tx = 4, ty = 5;
        if (c.pump) {
          tiles = mkTiles();
          for (const row of tiles) for (const t of row) Object.assign(t, { elevation: 1 });
          tx = 5; ty = 5;
          tiles[ty][tx].structure = 'aqueduct';
        }
        const o = { st: c.st, seed, tx, ty, era: c.era, district: c.district, tiles };
        const n = tris(build(BUILDING_BUILDERS[c.st as keyof typeof BUILDING_BUILDERS], o));
        for (const [name, fn] of c.expect) if (tris(build(fn, o)) === n) want.set(name, (want.get(name) ?? 0) + 1);
      }
      for (const [name] of c.expect) expect(want.get(name) ?? 0, `${c.st}/${c.district}/era${c.era}: ${name} picked`).toBeGreaterThan(3);
      const picked = [...want.values()].reduce((a, b) => a + b, 0);
      expect(picked, `${c.st}/${c.district}/era${c.era}: base design kept too`).toBeLessThan(SEEDS);
    }
    // a connected aqueduct run never becomes a pumping station
    for (let seed = 0; seed < 30; seed++) {
      const tiles = mkTiles();
      for (const row of tiles) for (const t of row) Object.assign(t, { elevation: 1 });
      tiles[5][5].structure = 'aqueduct';
      tiles[5][6].structure = 'aqueduct';
      const o = { st: 'aqueduct' as StructureType, seed, tx: 5, ty: 5, era: 3, tiles };
      expect(tris(build(BUILDING_BUILDERS.aqueduct, o)), `connected aqueduct seed=${seed}`).not.toBe(tris(build(buildPumpingStation, o)));
    }
  }, 120_000);
});
