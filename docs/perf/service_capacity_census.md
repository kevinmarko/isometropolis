# Service capacity and the blockade census: two whole-map reads removed (2026-11-29)

**Status:** built. Both changes are exact: the same world hash before and after on every scenario checked (below).

## Where the late-game tick went (profile on main at 53d8b75)

Seed 2026, `living_pantheon`. The profiler was on only for ticks 300–340 (≈ 100 ms per tick). Self time, as a
share of all time:

| Function | Share | Notes |
|---|---|---|
| `evaluateCitySystems` (own body) | ≈ 20% | Mostly `seedEmittersPass` (7.3%) and `trafficAndFieldsPass` (5%) **inlined** into it: V8 charges an inlined function's time to the caller's line that calls it, so read a profile per line before trusting "self" |
| `seedEmittersPass` | ≈ 9% | With the inlined part, ≈ 16% in all. The struct-of-arrays target (parked, docs/perf/struct_of_arrays.md) |
| **`computeServiceCapacity`** | **≈ 6%** | **New since PR #56. Fixed here** |
| `recalculateTerritories` | ≈ 4% | Whole-map tile reads (struct-of-arrays territory) |
| `trafficAndFieldsPass` | ≈ 4% | With the inlined part, ≈ 9% |
| `fillOwnerRowsThrough` | ≈ 3% | Already the one read of each tile that fills `ownerGrid` and `landBits` |
| `stepElementsTick` | ≈ 3% | Walks every tile to find the few with an active timer (`blessedTimer`, `floodTimer`, …) |
| **`evaluateNavalBlockades`** | **≈ 3%** | **One full-map loop per tick, from `rebuildTradeRoutes`. Fixed here** |
| `stampField` | ≈ 3% | Precomputed-kernel inner loop; little left |

## 1. `computeServiceCapacity` (serviceCapacity.ts)

Every police, fire, school and hospital station walked its radius **three times**: once to count overlapping
stations, once to add up residents, once to set strength. On every visit it read the owner from the tile object:

```ts
const o = tiles[(nIdx / MAP_SIZE) | 0][nIdx % MAP_SIZE].ownerCivId;
```

About half the function's time was on that line. The division and the closure were not the problem; the tile
object was. It is usually not in the CPU cache, so each read waits on main memory.

**Fix:**

- `evaluateCitySystems` already fills `ownerGrid`, an `Int16Array` of owners (-1 for unowned) that is complete
  after `seedEmittersPass`. Nothing in that call changes ownership afterwards, so it now passes that grid in.
- Each station's covered tiles are found once into one flat `Int32Array` (station *i* owns
  `covered[starts[i] .. starts[i+1]]`). The load and strength steps replay that list in the same dy/dx order as
  the radius walk, so every floating-point sum is added up in the same order. That is why the results are bit-for-bit the same.
- Direct callers (tests) pass no grid, and one is built from the tiles. `undefined` owners map to -2, which
  matches no station, as the old `=== null || === civId` test did.

| Version | Time in the function, averaged over 340 ticks |
|---|---|
| Before | 3.15 ms per tick |
| **Shared `ownerGrid` + covered list** | **1.39 ms** (2.3× faster) |
| Private owner grid + covered list | 2.88 ms |

The last row is the lesson. A private grid has to read all 65,536 tile objects to fill, which is most of the cost
we were removing. The win comes from reusing data another pass has already read, not from better arithmetic.

## 2. The blockade loop and the realtime census (structureCensus.ts, engine.ts)

`stepUnitsRealtime` reads a cached **structure census** (the short list of ports, hubs, drawbridges, …) instead of
walking the map every frame. The census is walked again whenever `totalTicks` moves, which is at the start of
every world tick. Meanwhile `rebuildTradeRoutes`, at the end of every world tick, called `evaluateNavalBlockades`
without a census, so that function ran its own full-map loop. Each world tick therefore paid for **two full-map
walks back to back**: the blockade loop, then a new census on the next frame.

**Fix:**

- `getFreshStructureCensus(ctx, cache)` walks now, whatever is cached. A fresh census holds every tile the full-map loop
  acts on: ports and sea forts are candidates, and leftover `blockaded` flags are in `staleBlockaded`. So
  `evaluateNavalBlockades` on it gives the same result. `rebuildTradeRoutes` uses it on every call.
- Only the end-of-tick call (`rebuildTradeRoutes(true)`) also caches the census, so the next realtime frame reuses it.
  Other callers (the constructor, UI actions, loads) leave the cache alone. A test or tool that rewrites tiles
  straight after building a world therefore never gets a census from before the rewrite. Two existing census tests
  caught exactly that when the first version cached on every call.
- `walk()` checks `st !== 'none'` before `CENSUS_STRUCTURES.has(st)`. Most tiles are empty, and `Set.has` hashes
  the string each time:

| `walk()` variant (cold cache, late-game map) | Time |
|---|---|
| `Set.has` on every tile (before) | 2.98 ms |
| Object lookup instead of `Set` | 2.02 ms |
| **`'none'` compare first (now)** | **1.08 ms** |
| Floor: read `structure`, `blockaded`, `drawbridgeOpen` and nothing else | 1.09 ms |

The flags sit at field positions 59–60 of 79 in the tile shape, a different cache line from `structure` (position 0). So two cache
lines per tile is the floor for this walk, whatever the code does.

**Result** (a world tick, then 12 realtime frames of 1/60 s, ticks 120–160; 3 runs each):

| | Before | After |
|---|---|---|
| `rebuildTradeRoutes` | 2.7 / 3.0 / 3.2 ms | 2.4 / 2.7 / 2.4 ms |
| 12 realtime frames | 35.1 / 37.9 / 38.3 ms | 34.3 / 37.7 / 33.0 ms |
| Census walks per tick | 1.82 (all in frames) | 1.82 (1 at the tick, 0.82 in frames) |

The frame numbers are noisy (the cloud VM swings ±10% run to run), but the direction is consistent. The walk count shows
the mechanism: the frames lose one walk per tick, and the tick's own full-map loop is gone. The remaining 0.82
frame walks are frames where units mark tiles dirty. Those happened before too, and they are now 2.8× cheaper each.

## Bit-identity

sha256 over every tile field and every civ (and the units, in the mixed run), main vs this branch:

| Run | Hash (both) |
|---|---|
| `living_pantheon` 2026, 340 ticks | `5c3dbb533a76961a` |
| `archipelago_realms` 7, 220 ticks | `ad159cb9c19d467c` |
| `twin_continents` 2026, 340 ticks | `19170c2aa22432b3` |
| `living_pantheon` 2026, 160 ticks × (tick + 12 frames) | `350b280a4411fe57` |

## Tests

- `serviceCapacity.test.ts`: the shared owner grid gives exactly the strengths, loads and health coverage of
  reading the tiles, across all four kinds, with another civ's land in range (which stays uncovered).
- `structureCensus.test.ts`: a world tick leaves a census the next frame reuses; `getFreshStructureCensus` walks
  even when a valid census is cached and replaces it only with `cache`; the blockade pass on a fresh census matches
  the full-map pass, report and `blockaded` flags included (stale flags on former ports cleared).

## What is left

- `stepElementsTick` (≈ 3%): keep lists of tiles with an active timer instead of walking every tile for them.
- Everything else large is whole-map reads of tile objects: the struct-of-arrays plan in struct_of_arrays.md.
