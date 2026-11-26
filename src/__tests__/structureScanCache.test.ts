import { describe, expect, it } from "vitest";
import { WorldState } from "../sim/engine.ts";
import { isMultiTilePrimary } from "../sim/constants.ts";
import {
  getStructureScan,
  isStructureScanFresh,
} from "../sim/structureScan.ts";
import { collectRealtimeStructureLists } from "../sim/units.ts";
import {
  collectSupplyHubsByCiv,
  collectSupplyHubsFromTiles,
  handleStructureDefeatedInCombat,
} from "../sim/warfare.ts";
import { MAP_SIZE, type Coord, type Tile } from "../types.ts";

type ByCiv = [number, Tile[]][];

/** The pre-cache full-map scans of stepUnitsRealtime and evaluateNavalBlockades, verbatim in their filters. */
function oracleLists(w: WorldState) {
  const docks = new Map<number, Tile[]>();
  const seaports = new Map<number, Tile[]>();
  const blockadeForts = new Map<number, Tile[]>();
  const forged = new Set<number>();
  const granaries = new Map<number, Tile[]>();
  const hospitals = new Map<number, Tile[]>();
  const barracks = new Map<number, Tile[]>();
  const citadels = new Map<number, Tile[]>();
  const seaForts = new Map<number, Tile[]>();
  const push = (m: Map<number, Tile[]>, k: number, t: Tile) =>
    m.set(k, [...(m.get(k) ?? []), t]);
  let hasDrawbridge = false;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      if (t.structure === "drawbridge") hasDrawbridge = true;
      if (t.ownerCivId === null || t.buildProgress < 100) continue;
      if (t.structure === "dock") push(docks, t.ownerCivId, t);
      else if (t.structure === "cargo_seaport" && isMultiTilePrimary(t))
        push(seaports, t.ownerCivId, t);
      else if (t.structure === "sea_fort") push(blockadeForts, t.ownerCivId, t);
      if (t.structure === "forge") forged.add(t.ownerCivId);
      else if (t.structure === "granary") push(granaries, t.ownerCivId, t);
      else if (t.structure === "hospital") push(hospitals, t.ownerCivId, t);
      else if (t.structure === "barracks") push(barracks, t.ownerCivId, t);
      else if (t.structure === "citadel") push(citadels, t.ownerCivId, t);
      else if (t.structure === "sea_fort") push(seaForts, t.ownerCivId, t);
    }
  }
  const e = (m: Map<number, Tile[]>): ByCiv => [...m.entries()];
  return {
    docks: e(docks),
    seaports: e(seaports),
    blockadeForts: e(blockadeForts),
    forged: [...forged].sort(),
    granaries: e(granaries),
    hospitals: e(hospitals),
    barracks: e(barracks),
    citadels: e(citadels),
    seaForts: e(seaForts),
    hasDrawbridge,
  };
}

function cachedLists(w: WorldState) {
  const scan = getStructureScan(w.tiles);
  const l = collectRealtimeStructureLists(scan.tiles, scan.gridIndex);
  const e = (m: Map<number, Tile[]>): ByCiv => [...m.entries()];
  return {
    lists: {
      docks: e(l.docksByCiv),
      seaports: e(l.seaportsByCiv),
      blockadeForts: e(l.seaFortsByCiv),
      forged: [...l.forgedCivs].sort(),
      granaries: e(l.granariesByCiv),
      hospitals: e(l.hospitalsByCiv),
      barracks: e(l.barracksByCiv),
      citadels: e(l.citadelsByCiv),
      seaForts: e(l.seaFortsByCiv),
      hasDrawbridge: l.hasDrawbridge,
    },
    hubs: collectSupplyHubsFromTiles(w, l.supplyTiles, l.supplyIndex),
  };
}

const hubEntries = (m: Map<number, Coord[]>) => [...m.entries()];

/** The mutation must have invalidated the cache, and the rebuilt lists must equal a fresh full scan. */
function expectCacheExact(w: WorldState): void {
  expect(isStructureScanFresh(w.tiles)).toBe(true);
  const { lists, hubs } = cachedLists(w);
  const oracle = oracleLists(w);
  // toBe-identity per tile: compare by coordinates plus reference equality
  expect(lists).toEqual(oracle);
  for (const key of ["docks", "granaries", "seaForts", "citadels"] as const) {
    lists[key].forEach(([, tiles], i) =>
      tiles.forEach((t, j) => expect(t).toBe(oracle[key][i][1][j])),
    );
  }
  expect(hubEntries(hubs)).toEqual(hubEntries(collectSupplyHubsByCiv(w)));
}

function findTile(w: WorldState, pred: (t: Tile) => boolean): Tile | undefined {
  for (const row of w.tiles) for (const t of row) if (pred(t)) return t;
  return undefined;
}

describe("structure scan cache", () => {
  it("matches a fresh full scan after mid-run builds, destruction and capture", () => {
    const w = new WorldState("living_pantheon", 2026);
    w.infiniteMana = true;
    for (let i = 0; i < 6; i++) {
      w.stepWorldTick();
      for (let k = 0; k < 4; k++) {
        w.stepRealtime(0.25);
        expectCacheExact(w);
      }
    }

    // Destroy a dock between realtime steps (no world tick in between).
    const dock = findTile(
      w,
      (t) =>
        t.structure === "dock" &&
        t.ownerCivId !== null &&
        t.buildProgress >= 100,
    );
    expect(dock).toBeDefined();
    w.stepRealtime(0.25);
    w.destroyStructureAt(dock!.x, dock!.y, false);
    expectCacheExact(w);
    w.stepRealtime(0.25);
    expectCacheExact(w);

    // Player builds a granary and a sea fort mid-run.
    const chosen = w.chosenCivId;
    const land = findTile(
      w,
      (t) =>
        t.ownerCivId === chosen &&
        t.structure === "none" &&
        t.elevation > 0 &&
        t.elevation < 3 &&
        (t.zone ?? "none") === "none",
    );
    expect(land).toBeDefined();
    w.stepRealtime(0.25);
    const g = w.applyToolToTiles("civ_granary", [{ x: land!.x, y: land!.y }]);
    expect(g.appliedCount).toBe(1);
    expect(w.tiles[land!.y][land!.x].structure).toBe("granary");
    expectCacheExact(w);
    w.stepRealtime(0.25);
    expectCacheExact(w);

    const water = findTile(w, (t) => {
      if (
        t.ownerCivId !== chosen ||
        t.structure !== "none" ||
        t.elevation !== 0
      )
        return false;
      return true;
    });
    if (water) {
      w.stepRealtime(0.25);
      const f = w.applyToolToTiles("civ_sea_fort", [
        { x: water.x, y: water.y },
      ]);
      if (f.appliedCount > 0) {
        expect(w.tiles[water.y][water.x].structure).toBe("sea_fort");
        expectCacheExact(w);
      }
      w.stepRealtime(0.25);
      expectCacheExact(w);
    }

    // Another civ captures or razes the granary in combat.
    const rival = w.civs.find((c) => c.id !== chosen && c.isAlive);
    expect(rival).toBeDefined();
    w.stepRealtime(0.25);
    handleStructureDefeatedInCombat(w, land!.x, land!.y, rival!.id, false);
    expectCacheExact(w);
    w.stepRealtime(0.25);
    expectCacheExact(w);

    // Build progress and ownership are read live: no invalidation is needed for them.
    const g2 = findTile(
      w,
      (t) =>
        t.structure === "granary" &&
        t.ownerCivId !== null &&
        t.buildProgress >= 100,
    );
    if (g2) {
      w.stepRealtime(0.25);
      g2.buildProgress = 40;
      expectCacheExact(w);
      g2.buildProgress = 100;
      g2.ownerCivId = rival!.id;
      expectCacheExact(w);
    }

    // A world tick (AI builds) then more realtime steps.
    for (let i = 0; i < 3; i++) {
      w.stepWorldTick();
      for (let k = 0; k < 4; k++) {
        w.stepRealtime(0.25);
        expectCacheExact(w);
      }
    }
  });

  it("detects a structure write that skipped bumpStructureRevision", () => {
    const w = new WorldState("living_pantheon", 7);
    w.stepRealtime(0.25);
    const t = findTile(
      w,
      (x) => x.structure === "none" && x.ownerCivId !== null && x.elevation > 0,
    );
    expect(t).toBeDefined();
    t!.structure = "granary"; // raw write, no bump: the cache is now stale
    expect(isStructureScanFresh(w.tiles)).toBe(false);
  });

  it("misses the cache when the tiles array is replaced (restore)", () => {
    const w = new WorldState("living_pantheon", 7);
    w.stepRealtime(0.25);
    const before = getStructureScan(w.tiles);
    w.restoreFromSnapshot(w.toSnapshot());
    const after = getStructureScan(w.tiles);
    expect(after).not.toBe(before);
    expect(
      after.tiles.every(
        (t, i) =>
          t ===
          w.tiles[(after.gridIndex[i] / MAP_SIZE) | 0][
            after.gridIndex[i] % MAP_SIZE
          ],
      ),
    ).toBe(true);
    w.stepRealtime(0.25);
    expectCacheExact(w);
  });
});
