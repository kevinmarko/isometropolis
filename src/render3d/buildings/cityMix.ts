/**
 * The city mix: one draw over every catalog design a lot can take (docs/features/building-mix.md).
 *
 * Each catalog (real-world looks, shops / works / offices, homes, civic buildings, world city styles) only says which of
 * its designs fit a lot. This file puts them side by side and draws one, so every design has the same chance. Giving
 * each catalog its own share in turn let small sets crowd out large ones: a grown city showed one hand-made apartment
 * block on hundreds of lots and most of the 400 apartment designs on none.
 *
 * The draw is a lattice over the lot position (`stratifiedIndex`), so lots of one size standing side by side never
 * repeat each other. It is pure on the lot's position, type, era, level, district, theme and design seed, so the
 * renderer, the Living Inspector and the animated details always agree.
 */
import type { DistrictArchTheme, StructureType, Tile } from '../../types.ts';
import { resolveStationElevationMode } from '../../sim/stationAlignment.ts';
import { fittingCivicStyles, CIVIC_BASE_SLOTS } from './civicStyleCatalog.ts';
import { eligibleCommercialIndustrial } from './commercialIndustrialVariants.ts';
import { seededXY } from './designSeed.ts';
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
  /** `world[i]` is the world-style entry behind `looks[i]`, for the two rules that can swap it (height and tower spacing). */
  world: Array<WorldStyleBuilderEntry | undefined>;
}

const POOLS = new Map<string, Pool>();

const worldLook = (e: WorldStyleBuilderEntry): CityLook => ({ fn: e.fn, source: 'world', label: e.label, detail: e.city });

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
  for (const e of worldStylesFor(st, area, era, district, theme)) add(worldLook(e), e);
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

/**
 * A world-style design drawn for a lot of the wrong height is swapped for one of the right height, so a mid-rise block
 * grows into one of the tall towers when it reaches level 3. A round or stepped tower also keeps to its sparse lots
 * (see `silhouetteSlotCell`), so three of them never stand shoulder to shoulder.
 */
function settleWorld(pool: Pool, entry: WorldStyleBuilderEntry, q: LookQuery, dx: number, dy: number): WorldStyleBuilderEntry {
  const area = q.w * q.h;
  const tall = q.level >= 3 || area >= 4;
  const entries = pool.world.filter((e): e is WorldStyleBuilderEntry => e !== undefined);
  const rightHeight = entries.filter((e) => (e.density >= 3) === tall);
  const fits = rightHeight.length ? rightHeight : entries;
  let chosen = fits.includes(entry) ? entry : fits[stratifiedIndex(dx, dy, fits.length, saltOf(q.st) + 17)];
  if (chosen.silhouette !== undefined && (area > 1 || !isSilhouetteSlot(dx, dy, silhouetteSaltFor(chosen.theme)))) {
    const plain = fits.filter((e) => e.silhouette === undefined);
    if (plain.length) chosen = plain[stratifiedIndex(dx, dy, plain.length, saltOf(q.st) + 29)];
  }
  return chosen;
}

/** The catalog design this lot is drawn with, or null when it keeps the base or a hand-made district design. */
export function catalogLook(q: LookQuery): CityLook | null {
  const pool = poolFor(q);
  if (!pool.looks.length) return null;
  const [dx, dy] = seededXY(q.tx, q.ty, q.designSeed, q.w, q.h);
  const slot = stratifiedIndex(dx, dy, pool.looks.length + plainSlots(q.st), saltOf(q.st));
  if (slot >= pool.looks.length) return null;
  const look = pool.looks[slot];
  // A raised or dual-mode station must keep the base design that meets its viaduct (read the real tile, not the lattice).
  if (look.source === 'civic' && q.st === 'train_station' && q.tiles && resolveStationElevationMode(q.tiles, q.tx, q.ty, q.w, q.h, q.rot ?? 0) !== 'ground') {
    return null;
  }
  const entry = pool.world[slot];
  return entry ? worldLook(settleWorld(pool, entry, q, dx, dy)) : look;
}

/** Every design the draw can put on a lot like this one (for tests and tools). */
export function catalogPool(q: LookQuery): readonly CityLook[] {
  return poolFor(q).looks;
}
