/**
 * Dirty-tile stream cost fixes from docs/reviews/calendar-r2-review.md:
 * - #1: evaluateCitySystems compares the power / shortage / bus-stop codes inside Pass 3 (and the late-shortage tiles
 *   at the end) instead of in an extra loop over the whole map. Every change must still be marked.
 * - #7: `markTileDirty` does not push a tile that is already in `dirtyTileCoords`.
 * - #8: those utility marks (and the tram-mask marks) skip the `railTopologyVersion` bump, so they no longer reopen
 *   the el-rail ramp gate.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { touchesElRail } from '../sim/elRailRamps.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { getMultiTileSize, isMultiTile } from '../sim/constants.ts';
import { MAP_SIZE, type Tile, type WorldSnapshot } from '../types.ts';

const packed = (t: Tile): number => t.y * MAP_SIZE + t.x;
const utilityOf = (t: Tile): string => `${t.powered}|${t.missingUtility ?? 'none'}|${Boolean(t.hasBusStop)}|${t.tramRouteMask ?? 0}`;

let showcaseSnap: WorldSnapshot;
beforeAll(() => {
  showcaseSnap = createShowcaseMetropolis().toSnapshot();
});

function showcase(): WorldState {
  const w = new WorldState('living_pantheon', 2026, true);
  w.restoreFromSnapshot(JSON.parse(JSON.stringify(showcaseSnap)) as WorldSnapshot, true);
  // Settle: the first passes after a restore may still re-derive fields.
  evaluateCitySystems(w);
  evaluateCitySystems(w);
  w.trimRenderDirtyTiles();
  return w;
}

describe('markTileDirty duplicate check (r2 #7)', () => {
  it('pushes a tile once between trims, but still bumps the version every time', () => {
    const w = new WorldState('living_pantheon', 2026, true);
    w.trimRenderDirtyTiles();
    const v0 = w.renderDirtyVersion;
    w.markTileDirty(10, 20);
    w.markTileDirty(11, 20);
    w.markTileDirty(10, 20);
    w.markTileDirty(11, 20);
    w.markTileDirty(10, 20);
    expect(w.dirtyTileCoords).toEqual([20 * MAP_SIZE + 10, 20 * MAP_SIZE + 11]);
    expect(w.renderDirtyVersion).toBe(v0 + 5);

    // After a trim the tile is a new entry again.
    const base = w.dirtyTileSeqBase;
    w.trimRenderDirtyTiles();
    expect(w.dirtyTileSeqBase).toBe(base + 2);
    w.markTileDirty(10, 20);
    expect(w.dirtyTileCoords).toEqual([20 * MAP_SIZE + 10]);

    // Same after markAllRenderDirty, or when something else replaces the list: the hint is checked against the list.
    w.markAllRenderDirty();
    w.markTileDirty(10, 20);
    expect(w.dirtyTileCoords).toEqual([20 * MAP_SIZE + 10]);
    w.dirtyTileCoords = [5, 20 * MAP_SIZE + 11];
    w.markTileDirty(10, 20);
    w.markTileDirty(11, 20);
    expect(w.dirtyTileCoords).toEqual([5, 20 * MAP_SIZE + 11, 20 * MAP_SIZE + 10]);
  });

  it('fills the 512 entries with distinct tiles only; a re-mark of a listed tile does not overflow', () => {
    const w = new WorldState('living_pantheon', 2026, true);
    w.trimRenderDirtyTiles();
    for (let rep = 0; rep < 3; rep++) for (let i = 0; i < 512; i++) w.markTileDirty(i % MAP_SIZE, 1 + Math.floor(i / MAP_SIZE));
    expect(w.dirtyTileCoords.length).toBe(512);
    expect(new Set(w.dirtyTileCoords).size).toBe(512);
    expect(w.dirtyTileOverflow).toBe(false);
    w.markTileDirty(0, 100);
    expect(w.dirtyTileOverflow).toBe(true);
    expect(w.dirtyTileCoords.length).toBe(512);
  });
});

describe('evaluateCitySystems utility marks (r2 #1, #8)', () => {
  it('marks every tile whose power, shortage or bus stop changed, late-shortage tiles included, and nothing else', () => {
    const w = showcase();
    // A pass with nothing changed marks nothing.
    evaluateCitySystems(w);
    expect(w.dirtyTileCoords.length).toBe(0);

    const tiles = w.tiles.flat();
    const flipShortage = (t: Tile): void => {
      t.missingUtility = t.missingUtility === 'road' ? 'none' : 'road';
    };
    // Multi-tile footprints: their shortage is re-synced after Pass 3, so they are compared at the very end.
    let multiCells = 0;
    const primaries = tiles.filter((t) => isMultiTile(t) && t.multiTileOrigin!.x === t.x && t.multiTileOrigin!.y === t.y);
    for (const p of primaries.slice(0, 12)) {
      const { w: mw, h: mh } = getMultiTileSize(p);
      for (let dy = 0; dy < mh; dy++) for (let dx = 0; dx < mw; dx++) {
        const c = w.tiles[p.y + dy]?.[p.x + dx];
        if (c) {
          flipShortage(c);
          multiCells++;
        }
      }
    }
    // Job-check buildings: the post-Pass-4 job pass writes their shortage last.
    const jobless = tiles.filter((t) => t.missingUtility === 'job').slice(0, 20);
    for (const t of jobless) t.missingUtility = 'none';
    const fine = tiles.filter(
      (t) => t.structure !== 'none' && t.structure !== 'road' && t.ownerCivId !== null && t.missingUtility === 'none' && !isMultiTile(t)
    );
    for (const t of fine.slice(0, 20)) t.missingUtility = 'job';
    // Power on empty land and on buildings, and bus stops.
    const empties = tiles.filter((t) => t.structure === 'none').filter((_, i) => i % 997 === 0).slice(0, 40);
    for (const t of empties) t.powered = !t.powered;
    for (const t of fine.slice(20, 60)) t.powered = !t.powered;
    const roads = tiles.filter((t) => t.structure === 'road').slice(0, 30);
    for (const t of roads) t.hasBusStop = !t.hasBusStop;
    expect(multiCells).toBeGreaterThan(0);
    expect(fine.length).toBeGreaterThan(60);

    const before = new Map<number, string>();
    for (const t of tiles) before.set(packed(t), utilityOf(t));
    evaluateCitySystems(w);
    const changed = tiles.filter((t) => before.get(packed(t)) !== utilityOf(t)).map(packed);
    expect(changed.length).toBeGreaterThan(100);
    expect(w.dirtyTileOverflow).toBe(false);
    const marked = new Set(w.dirtyTileCoords);
    expect(marked.size).toBe(w.dirtyTileCoords.length);
    const unmarked = changed.filter((i) => !marked.has(i));
    expect(unmarked).toEqual([]);
    const changedSet = new Set(changed);
    expect(w.dirtyTileCoords.filter((i) => !changedSet.has(i))).toEqual([]);
  });

  it('the job pass (the last shortage writer) is compared after it runs: no missed and no spurious marks', () => {
    const w = showcase();
    const civ = w.getChosenCiv();
    const homes = w.tiles
      .flat()
      .filter((t) => t.ownerCivId === civ.id && t.buildProgress >= 100 && !isMultiTile(t) && t.missingUtility === 'none' && /house|apartment|tenement|villa|cottage|residen/.test(t.structure));
    expect(homes.length).toBeGreaterThan(10);
    // Keep the job pass to a few homes so the marks fit in the list.
    for (const t of homes.slice(30)) t.buildProgress = 99;
    evaluateCitySystems(w);
    evaluateCitySystems(w);
    w.trimRenderDirtyTiles();
    const watched = homes.slice(0, 30);

    // Far more workers than jobs: Pass 3 still writes 'none', and only the job pass turns these homes 'job'.
    const pop = civ.population;
    civ.population = pop * 40;
    evaluateCitySystems(w);
    const nowJobless = watched.filter((t) => t.missingUtility === 'job');
    expect(nowJobless.length).toBeGreaterThan(0);
    expect(w.dirtyTileOverflow).toBe(false);
    for (const t of nowJobless) expect(w.dirtyTileCoords).toContain(packed(t));

    // Nothing changed: Pass 3's interim 'none' must not mark the homes the job pass sets back to 'job'.
    w.trimRenderDirtyTiles();
    evaluateCitySystems(w);
    for (const t of nowJobless) expect(t.missingUtility).toBe('job');
    expect(w.dirtyTileCoords.filter((i) => nowJobless.some((t) => packed(t) === i))).toEqual([]);

    civ.population = pop;
    w.trimRenderDirtyTiles();
    evaluateCitySystems(w);
    for (const t of nowJobless) {
      expect(t.missingUtility).toBe('none');
      expect(w.dirtyTileCoords).toContain(packed(t));
    }
  });

  it('a power, shortage or bus-stop change next to an el-rail viaduct does not bump railTopologyVersion', () => {
    const w = showcase();
    const near = w.tiles
      .flat()
      .filter((t) => !t.elevatedDeck && t.structure !== 'none' && touchesElRail(w.tiles, t.x, t.y))
      .slice(0, 6);
    expect(near.length).toBeGreaterThan(0);
    const topo0 = w.railTopologyVersion;
    evaluateCitySystems(w);
    expect(w.railTopologyVersion).toBe(topo0);

    for (const t of near) {
      t.powered = !t.powered;
      t.missingUtility = t.missingUtility === 'road' ? 'none' : 'road';
    }
    evaluateCitySystems(w);
    for (const t of near) expect(w.dirtyTileCoords).toContain(packed(t));
    expect(w.railTopologyVersion).toBe(topo0);

    // A real edit near the viaduct still bumps it.
    w.markTileDirty(near[0].x, near[0].y);
    expect(w.railTopologyVersion).toBe(topo0 + 1);
    w.markTileDirty(near[0].x, near[0].y, false);
    expect(w.railTopologyVersion).toBe(topo0 + 1);
  });
});
