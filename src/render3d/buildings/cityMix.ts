/**
 * The city mix: one draw over every catalog design a lot can take (docs/features/building-mix.md).
 *
 * Each catalog (real-world looks, shops / works / offices, homes, civic buildings, world city styles) only says which of
 * its designs fit a lot. This file puts them side by side and draws one, so every design has the same chance. Giving
 * each catalog its own share in turn let small sets crowd out large ones: a grown city showed one hand-made apartment
 * block on hundreds of lots and most of the 400 apartment designs on none.
 *
 * The draw is a lattice over the lot position (`stratifiedIndex`), so lots of one size standing side by side almost
 * never repeat each other. It is pure on the lot's position, type, era, level, district, theme and design seed, so the
 * renderer, the Living Inspector and the animated details always agree.
 */
import type { DistrictArchTheme, StructureType, Tile } from '../../types.ts';
import { resolveStationElevationMode } from '../../sim/stationAlignment.ts';
import { isCivicVariantOverridden } from './civicKit.ts';
import { fittingCivicStyles, CIVIC_BASE_SLOTS } from './civicStyleCatalog.ts';
import { eligibleCommercialIndustrial } from './commercialIndustrialVariants.ts';
import { baseDesignsOnly, seededXY } from './designSeed.ts';
import type { VisualDistrict } from './districtStyle.ts';
import type { BuildingRot } from '../../sim/stationAlignment.ts';
import type { LotBuilder } from './registry.ts';
import { fittingRealWorld } from './realWorld/index.ts';
import { eligibleResidential } from './residentialExpansion.ts';
import { stratifiedIndex } from './spatialVariety.ts';
import { isSilhouetteSlot, silhouetteSaltFor, worldStylesFor, type WorldStyleBuilderEntry } from './worldStyles.ts';

export type LookSource = 'real' | 'commercial' | 'residential' | 'civic' | 'world';

export interface CityLook {
  fn: LotBuilder;
  source: LookSource;
  /** Name shown by the Living Inspector; empty for the older park designs that have none. */
  label: string;
  /** The inspector's second line: a style, a city, or what a real-world look is modelled on. */
  detail: string;
}

export interface LookQuery {
  st: StructureType;
  tx: number;
  ty: number;
  w: number;
  h: number;
  /** Style era, 1..5. */
  era: number;
  level: number;
  district: VisualDistrict;
  theme: DistrictArchTheme;
  designSeed: number;
  tiles?: Tile[][];
  rot?: BuildingRot;
}

/**
 * How many shares of the draw the plain base design and the hand-made district designs hold together; each catalog
 * design holds one. Homes and offices get a few more because their base builders vary a lot by themselves.
 */
const PLAIN_SLOTS: Partial<Record<StructureType, number>> = {
  house: 3,
  townhouse: 4,
  villa: 5,
  apartment: 6,
  office_tower: 9,
  emporium: 4,
  farm: 5,
  warehouse: 4,
  tavern: 3,
  bank: 3,
  market: 2,
  substation: 3,
  lumber_camp: 2,
  mine: 2,
  forge: 2,
  factory: 2,
  granary: 2,
  power_plant: 2,
};

export function plainSlots(st: StructureType): number {
  return Math.max(PLAIN_SLOTS[st] ?? 1, CIVIC_BASE_SLOTS[st] ?? 0);
}

interface Pool {
  looks: CityLook[];
  /** `world[i]` is the world-style entry behind `looks[i]`, for the two rules that limit where it stands. */
  world: Array<WorldStyleBuilderEntry | undefined>;
}

const POOLS = new Map<string, Pool>();

function buildPool(q: LookQuery): Pool {
  const { st, era, district, theme } = q;
  const area = q.w * q.h;
  const looks: CityLook[] = [];
  const world: Pool['world'] = [];
  const add = (look: CityLook, entry?: WorldStyleBuilderEntry): void => {
    looks.push(look);
    world.push(entry);
  };
  // read `build` when drawn, not when the pool is made: tools and tests swap a design's builder to watch it
  for (const d of fittingRealWorld(st, area, era, district, theme)) add({ get fn() { return d.build; }, source: 'real', label: d.label, detail: d.inspiredBy });
  for (const e of eligibleCommercialIndustrial(st, era, district, theme)) add({ fn: e.fn, source: 'commercial', label: e.label ?? '', detail: e.style ?? '' });
  for (const e of eligibleResidential(st, era, district, theme)) add({ fn: e.fn, source: 'residential', label: e.label, detail: e.style });
  for (const e of fittingCivicStyles(st, era, theme)) add({ fn: e.fn, source: 'civic', label: e.label, detail: e.style });
  for (const e of worldStylesFor(st, area, era, district, theme)) add({ fn: e.fn, source: 'world', label: e.label, detail: e.city }, e);
  return { looks, world };
}

function poolFor(q: LookQuery): Pool {
  const key = `${q.st}|${q.era}|${q.w * q.h}|${q.district}|${q.theme}`;
  let pool = POOLS.get(key);
  if (!pool) {
    pool = buildPool(q);
    POOLS.set(key, pool);
  }
  return pool;
}

function saltOf(st: string): number {
  let h = 601;
  for (let i = 0; i < st.length; i++) h = (Math.imul(h, 31) + st.charCodeAt(i)) | 0;
  return h >>> 0;
}

/** The "design" that means: no catalog look, keep the base or a hand-made district design. */
const PLAIN = -1;

/**
 * Which pool entries may stand on this lot. A world city style comes as a mid-rise or a tower, and the lot takes the
 * one that suits its height (level 3 or a 2x2 lot is tall). A round or stepped tower keeps to sparse single lots, one
 * lattice for the whole map, so two never touch. A raised station must keep the base design that meets its viaduct.
 */
function allowedOn(pool: Pool, q: LookQuery, lx: number, ly: number): (i: number) => boolean {
  const area = q.w * q.h;
  const tall = q.level >= 3 || area >= 4;
  const hasHeight = pool.world.some((e) => e !== undefined && (e.density >= 3) === tall);
  const sparse = area === 1 && isSilhouetteSlot(lx, ly, silhouetteSaltFor('auto_era'));
  // read the real tile, not the lattice
  const raisedStation =
    q.st === 'train_station' && q.tiles !== undefined && resolveStationElevationMode(q.tiles, q.tx, q.ty, q.w, q.h, q.rot ?? 0) !== 'ground';
  return (i) => {
    if (raisedStation && pool.looks[i].source === 'civic') return false;
    const e = pool.world[i];
    if (!e) return true;
    if (hasHeight && (e.density >= 3) !== tall) return false;
    return e.silhouette === undefined || sparse;
  };
}

const NEXT_DOOR: ReadonlyArray<readonly [number, number]> = [[-1, 0], [1, 0], [0, -1], [0, 1]];

/**
 * The first draw for a lot, or a redraw when that one is not allowed here. The redraw is over everything that is allowed,
 * so the designs a lot cannot take hand their share to all the others evenly (handing it only to other world styles
 * put seven towers on half of all tall banks). It also steps past what the four neighbouring lots drew first, so a
 * redrawn lot does not copy the one beside it.
 */
function drawSlot(pool: Pool, q: LookQuery, lx: number, ly: number, allowed: (i: number) => boolean): number {
  const n = pool.looks.length;
  const plain = plainSlots(q.st);
  const salt = saltOf(q.st);
  const first = stratifiedIndex(lx, ly, n + plain, salt);
  if (first >= n) return PLAIN;
  if (allowed(first)) return first;
  const open: number[] = [];
  for (let i = 0; i < n; i++) if (allowed(i)) open.push(i);
  const count = open.length + plain;
  const second = stratifiedIndex(lx, ly, count, salt + 17);
  if (second >= open.length) return PLAIN;
  // a neighbour shows its first draw, or (if that one is not allowed either) its redraw
  const beside: number[] = [];
  for (const [dx, dy] of NEXT_DOOR) {
    const theirs = stratifiedIndex(lx + dx, ly + dy, n + plain, salt);
    beside.push(theirs);
    if (theirs < n && !allowed(theirs)) beside.push(open[stratifiedIndex(lx + dx, ly + dy, count, salt + 17)] ?? PLAIN);
  }
  for (let step = 0; step < open.length; step++) {
    const i = open[(second + step) % open.length];
    if (!beside.includes(i)) return i;
  }
  return open[second];
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

/**
 * Reroll / Pick walks every design the lot can take, plain included, so each seed in a row shows a different one. The
 * stride jumps across the list instead of going through one catalog at a time.
 */
function reroll(pool: Pool, current: number, seed: number, allowed: (i: number) => boolean): number {
  const options = [PLAIN];
  for (let i = 0; i < pool.looks.length; i++) if (allowed(i)) options.push(i);
  const n = options.length;
  let stride = Math.max(1, Math.round(n * 0.618));
  while (gcd(stride, n) !== 1) stride++;
  return options[(Math.max(0, options.indexOf(current)) + seed * stride) % n];
}

/** The catalog design this lot is drawn with, or null when it keeps the base or a hand-made district design. */
export function catalogLook(q: LookQuery): CityLook | null {
  // a harness that pins a base design (or a civic variant of one) gets exactly that
  if (baseDesignsOnly() || isCivicVariantOverridden()) return null;
  const pool = poolFor(q);
  if (!pool.looks.length) return null;
  const [lx, ly] = seededXY(q.tx, q.ty, 0, q.w, q.h);
  const allowed = allowedOn(pool, q, lx, ly);
  let slot = drawSlot(pool, q, lx, ly, allowed);
  if (q.designSeed) slot = reroll(pool, slot, q.designSeed, allowed);
  return slot === PLAIN ? null : pool.looks[slot];
}

/** True when any catalog has a design for this type at all, so its lots are worth asking about. */
export function hasCatalogType(st: StructureType): boolean {
  return [1, 2, 3, 4, 5].some((era) =>
    [1, 4].some((area) => buildPool({ st, w: area === 4 ? 2 : 1, h: area === 4 ? 2 : 1, era, district: 'mixed', theme: 'auto_era' } as LookQuery).looks.length > 0)
  );
}

/** True when the catalogs have any design for a lot like this one, whether or not this lot drew one. */
export function hasCatalogLooks(q: LookQuery): boolean {
  return poolFor(q).looks.length > 0;
}

/** Every design the draw can put on a lot like this one (for tests and tools). */
export function catalogPool(q: LookQuery): readonly CityLook[] {
  return poolFor(q).looks;
}
