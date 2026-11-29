/**
 * Neighbourhood part of the chunk signature (PR #24 review, finding 5).
 *
 * `computeChunkSignature` hashes the chunk's tiles plus a 1-tile halo, which covers what most builders read (the lot,
 * its frontage, its neighbours). Some designs read further:
 *  - the visual district (`lotDistrict`): coreFactor out to CORE_R = 7 tiles from the lot centre, portScore to 5,
 *    historic buildings to 2;
 *  - tower and apartment heights and the mid-rise gates (`jitteredCore`, `coreFactor` thresholds);
 *  - the quay's marina check: open water (water with nothing built on it) up to 3 tiles out, and no ferry, dock or
 *    seaport within 2;
 *  - the dock's marina check (`marinaReach`): any industry within 5 tiles cancels it, leisure buildings enable it;
 *  - the strip mall's car park side: the longer street run past a corner lot (`streetRun`, up to 6 tiles past it).
 * Before this, a bank or a tower on a chunk's edge kept its old design after the city core grew next door.
 *
 * Widening the halo itself would be correct but costly: 8 tiles reach the middle of a 16-tile chunk from each side,
 * so every house the AI builds would rebuild a 2x2 block of chunks. Instead this folds in the *readings* of the lots
 * that use them (district bands, the rounded height terms, threshold signs, marina checks). A chunk then rebuilds
 * only when one of its lots would actually come out differently. Readings are memoised per chunk on (chunk tiles,
 * every structure in the halo), so they are recomputed only after a building edit nearby, not on every check. The
 * memo key hashes every structure, not a list of the ones readings use today, so a reading added later cannot be
 * hidden by a stale key; `neighbourhoodSig.test.ts` checks the readings against real chunk geometry.
 *
 * Not covered: a district's arch theme is not tile state (it changes through a full redraw).
 */
import type { Tile } from '../../types.ts';
import { CHUNK, hash01, isWaterTile, tileBaseY } from '../coords3d.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../../sim/constants.ts';
import { CORE_R, coreFactor, streetRun, waterWorldSides, type Lot } from './kit.ts';
import { DISTRICT_TUNING, historicNear, portScore } from './districtStyle.ts';
import { marinaReach } from './civicKit.ts';
import { readsNeighbourhood } from './registry.ts';

/**
 * Tiles beyond the chunk that a lot inside it can read. coreFactor reads floor(centre) +/- CORE_R, and a 4-wide
 * lot's centre is 1.5 tiles past its origin, so the farthest read is CORE_R + 1 tiles past the chunk's last tile.
 */
export const NEIGHBOURHOOD_HALO = CORE_R + 1;

const MARINA_BLOCKERS = new Set(['ferry_terminal', 'dock', 'cargo_seaport']);

/** Small stable ids for structure and road-style strings. */
const STR_ID = new Map<string, number>();
const strId = (k: string): number => {
  let id = STR_ID.get(k);
  if (id === undefined) STR_ID.set(k, (id = STR_ID.size + 1));
  return id;
};

/** coreFactor thresholds some builder or pick compares against (registry, modular, districtStyle). */
const CORE_THRESHOLDS = [0.3, 0.35, 0.4, 0.45, 0.55, DISTRICT_TUNING.financialCore, DISTRICT_TUNING.medCore];
/** Thresholds on jitteredCore(lot) (modular: apartment low-rise and gap gates). */
const JC_THRESHOLDS = [0.6, 0.7];

const mix = (h: number, v: number): number => (Math.imul(h, 16777619) ^ v) | 0;
const sgn = (x: number): number => (x > 0 ? 2 : x < 0 ? 0 : 1);

/** Hash of every structure over the chunk plus NEIGHBOURHOOD_HALO (the memo key for the readings). Cheap. */
export function neighbourhoodInputHash(tiles: Tile[][], cx: number, cy: number): number {
  const H = NEIGHBOURHOOD_HALO;
  let h = 0x51ed;
  for (let y = cy * CHUNK - H; y < (cy + 1) * CHUNK + H; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = cx * CHUNK - H; x < (cx + 1) * CHUNK + H; x++) {
      const t = row[x];
      if (!t || t.structure === 'none') continue;
      h = mix(h, y * 4096 + x);
      h = mix(h, strId(t.structure));
      if (t.roadStyle) h = mix(h, strId(t.roadStyle));
      // oldtown reads historic flags around the lot (districtStyle.historicNear)
      if (t.historic) h = mix(h, 0x4157);
      // portScore counts a multi-tile structure once, at its origin
      const o = t.multiTileOrigin;
      if (o) h = mix(h, o.y * 4096 + o.x);
    }
  }
  return h;
}

function jittered(core: number, tx: number, ty: number, salt: number): number {
  return Math.max(0, Math.min(1, core + (hash01(tx, ty, salt) - 0.5) * 0.35));
}

/** Folds the neighbourhood readings of every lot in the chunk whose design uses them. */
function readingsHash(tiles: Tile[][], cx: number, cy: number): number {
  let h = 0x2545;
  for (let ty = cy * CHUNK; ty < (cy + 1) * CHUNK; ty++) {
    const row = tiles[ty];
    if (!row) continue;
    for (let tx = cx * CHUNK; tx < (cx + 1) * CHUNK; tx++) {
      const t = row[tx];
      if (!t || !readsNeighbourhood(t.structure) || !isMultiTilePrimary(t)) continue;
      const { w, h: lh } = getMultiTileSize(t);
      const lot = { tiles, tx, ty, w, h: lh };
      const core = coreFactor(lot);
      const ps = portScore(lot);
      h = mix(h, ty * 4096 + tx);
      for (const th of CORE_THRESHOLDS) h = mix(h, sgn(core - th));
      h = mix(h, sgn(ps - DISTRICT_TUNING.portScore));
      h = mix(h, sgn(ps - DISTRICT_TUNING.fringeScore));
      h = mix(h, historicNear(lot) ? 1 : 0);
      // height terms: round(a + b * jitteredCore) in the tower and apartment builders (a is an integer)
      const jc = jittered(core, tx, ty, 330);
      const jc412 = jittered(core, tx, ty, 412);
      h = mix(h, Math.round(12 * jc));
      h = mix(h, Math.round(16 * jc));
      h = mix(h, Math.round(12 * jc412));
      for (const th of JC_THRESHOLDS) h = mix(h, sgn(jc - th));
      if (t.structure === 'dock') {
        // the real check (civicKit.ts); era 5 stands in for the lot's era, whose < 2 case only turns marinas off
        const marinaLot = { tiles, tx, ty, w, h: lh, era: t.structureEra || 5, y0: tileBaseY(t), waterWorld: waterWorldSides(tiles, tx, ty, w, lh) };
        h = mix(h, marinaReach(marinaLot as unknown as Lot) + 2);
      }
      if (t.structure === 'emporium') {
        // strip mall: which street run past the lot is longer decides the car park side (archetypes.ts stripMallFront)
        const runs = [0, 1, 2, 3].map((d) => streetRun(tiles, tx, ty, w, lh, d));
        for (let d = 0; d < 4; d++) h = mix(h, sgn(runs[d] - runs[(d + 1) % 4]));
      }
      if (t.structure === 'quay') {
        // marinaSite (industrial.ts): open water up to 3 tiles out in the facing direction, no blocker within 2
        for (let y = ty - 3; y <= ty + 3; y++) {
          for (let x = tx - 3; x <= tx + 3; x++) {
            const n = tiles[y]?.[x];
            const blocker = Math.abs(x - tx) <= 2 && Math.abs(y - ty) <= 2 && !!n && MARINA_BLOCKERS.has(n.structure);
            h = mix(h, (n && isWaterTile(n) && n.structure === 'none' ? 1 : 0) + (blocker ? 2 : 0));
          }
        }
      }
    }
  }
  return h;
}

interface Memo {
  chunkKey: number;
  inputKey: number;
  value: number;
}
const MEMO = new WeakMap<Tile[][], Map<number, Memo>>();

/**
 * The neighbourhood part of chunk (cx, cy)'s signature. `chunkKey` is the hash of the chunk's own tiles (it decides
 * which lots exist and what they are); with the halo's relevant tiles it keys the memo.
 */
export function neighbourhoodSig(tiles: Tile[][], cx: number, cy: number, chunkKey: number): number {
  const inputKey = neighbourhoodInputHash(tiles, cx, cy);
  let perMap = MEMO.get(tiles);
  if (!perMap) MEMO.set(tiles, (perMap = new Map()));
  const idx = cy * 4096 + cx;
  const m = perMap.get(idx);
  if (m && m.chunkKey === chunkKey && m.inputKey === inputKey) return m.value;
  const value = readingsHash(tiles, cx, cy);
  perMap.set(idx, { chunkKey, inputKey, value });
  return value;
}
