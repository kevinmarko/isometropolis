# Struct-of-arrays tile storage: ABBA pivot to sidecar `TileStore` + Web Worker tick (2026-12-26)

**Status:** implemented as a **sidecar columnar `TileStore`** (`src/sim/tileStore.ts`) powering the
**Web Worker Macro Tick** (`src/sim/worker/*` + `src/app/simLoopController.ts`). Replacing plain
monomorphic `Tile` objects with `SoaTile` prototype getters was benchmarked in an ABBA test and
rejected because getters regressed V8 2.26–2.33×.

Original analysis from 2026-11-27 follows below; see [2026-12-26 implementation & ABBA pivot](#2026-12-26-implementation--abba-pivot) at the end for exact measured numbers.

## The idea

The world is 256 × 256 = 65,536 `Tile` objects (`tiles[y][x]`). Each one is a JavaScript object with roughly
60 fields. `tileShape.ts` already gives every tile the same hidden class, so a field read is a fixed-offset
load, not a dictionary lookup.

The problem is memory layout, not lookup. A pass that reads only `powered` and `zone` still pulls each
tile's whole object into the CPU cache. That means one or two 64-byte cache lines per tile, most of them
fields the pass never looks at, and those objects are scattered around the heap.

**Struct-of-arrays (SoA)** flips this: one typed array per field (`powered: Uint8Array(65536)`,
`landValue: Float64Array(65536)`, …), indexed by `y * 256 + x`. A pass that reads 20 fields then streams
through 20 small, contiguous arrays, which is what CPU prefetchers are built for. "Array of structs" (AoS) is the
current layout.

## What was measured

All runs used seed 2026, `living_pantheon`, after 300 world ticks (a late game), on Node in the cloud VM.
Each figure is a median of 100 runs, with the cache flushed before each run so the data starts out of cache,
as it does in a real tick.

### Where tick time goes (CPU profile, inclusive time as a share of `stepWorldTick`)

| Function | Share of world-tick time |
|---|---|
| `stepCivilizationsTick` (AI, calls `evaluateCitySystems`) | ≈ 84% |
| `evaluateCitySystems` | ≈ 60% |
| ├ `seedEmittersPass` | ≈ 16% |
| └ `trafficAndFieldsPass` | ≈ 15% |
| `recalculatePopAndCap` / `stepElementsTick` / `recalculateTerritories` | ≈ 4.5% / 3.8% / 3.5% |

The two passes take about a quarter of `evaluateCitySystems`' self-plus-children time each. They are
the parts that are pure "walk every tile, read many fields", so they are what SoA targets.

`evaluateCitySystems` runs 2–3 times per tick and costs about **20–24 ms per call** in this scene.

### The two hot passes, AoS vs SoA

This is a read-only benchmark. It reads exactly the fields each pass reads, over the whole map, using the
encodings planned below (Uint8 for flags and enums, Float64 for numbers):

| Pass (fields read) | AoS today | SoA | Saved per call |
|---|---|---|---|
| `seedEmittersPass` (26 fields) | 3.43 ms | 1.22 ms | **2.20 ms** |
| `trafficAndFieldsPass` (20 fields) | 2.81 ms | 1.46 ms | **1.35 ms** |

A second run gave 2.40 and 0.83 ms (the cloud VM is noisy), so read these as ±30%. That is about **3–3.5 ms per `evaluateCitySystems` call, ≈ 15–18% of it**. At 2–3 calls per tick, that is
roughly 7–10 ms off a late-game tick. Converting the other whole-map passes (territories, elements,
population, parts of the civ tick) might reach 20–25% of `evaluateCitySystems`-plus-passes time, but that
part is an estimate, not measured.

An earlier version of the benchmark stored every field as Float64. It showed only about half the
seedEmitters gain (1.26 ms). **Narrow types are where most of the win comes from:** a Uint8 flag array is 64 KB and fits in L2;
a Float64 one is 512 KB.

### The cost: scattered reads get slower

Most code outside the hot passes reads tiles one at a time (`tiles[y][x].structure`): units, pathing, the
inspector and the renderer. If `Tile` becomes an object with getters backed by the typed arrays (the only way to keep
`tiles[y][x].field` working everywhere), those reads go through an accessor:

| Access pattern | Plain objects (today) | Accessor objects over arrays | Direct arrays |
|---|---|---|---|
| Full-map pass | 0.69 ms | 0.41 ms | 0.16 ms |
| 20k scattered reads | 0.40 ms | 0.68 ms (**≈ 1.7× slower**) | — |

So code that is not rewritten to index the arrays directly gets slower, and the realtime step and render
are mostly that kind of code. The tick wins about 15% while frame-side code can lose. Measure frame time
before shipping any version of this.

## Why it was parked

The gain is real but moderate (≈ 15% of the heaviest world-tick function). The change is architectural:

1. **Every place a tile is created or copied** has to change:
   - `createWorldMap`/mapGen and `restoreFromSnapshot` (engine.ts ~7207);
   - the `{ ...t }` spreads in editHistory.ts:91, engine.ts:6310 and the compact save ~6567 (a spread of an accessor object copies nothing useful);
   - 21 test files that build plain `Tile[][]` grids by hand, and a few tests that assign `tiles[y][x] = {...}`.
2. **Save format and snapshots** must still produce the same JSON.
3. **The bit-identity harness** hashes `Object.keys(tile)`. Accessor tiles have no own keys, so it must switch
   to an explicit field list (tileShape's list) first. Otherwise every comparison is meaningless.
4. **Encoding details** that must round-trip exactly:
   - `undefined` vs `false` vs `true` on optional flags;
   - `-0` on numbers;
   - `null` vs `undefined` on `ownerCivId` and `districtId`.
5. **The scattered-read slowdown above**, which has to be paid back by rewriting hot readers.

The other option, **moving the world tick into a Web Worker**, stops ticks from stuttering frames
whatever they cost. It would *want* this layout anyway, because typed arrays can sit in a `SharedArrayBuffer`
both threads read. If both are ever done, do SoA first.

## The plan, if picked up

**Phase 1** is a proof: convert only the two hot passes and decide from real numbers.

1. **`TileStore`, one per grid**, holding typed arrays for the ~30 fields the two passes read. Encodings:
   - `boolean | undefined` → `Uint8Array`: 0 = undefined, 1 = false, 2 = true.
   - String enums (`structure`, `zone`, `missingUtility`, `manualStopKind`, …) → `Uint16Array` code into an
     append-only name table, so unknown or new names still round-trip.
   - `number | undefined` → `Float64Array` plus a `Uint8Array` "has value" flag. Float64 keeps `-0` and
     every value bit-exact; do **not** narrow to Float32. That would change results.
   - `ownerCivId` → `Int32Array`, with -1 for `null` and a separate sentinel for `undefined`.
2. **An accessor `Tile` class** with get/set over the store for those fields. Other fields stay as ordinary
   properties. Create it in `withCanonicalTileShape`, mapGen and restore. Adopt foreign plain grids (tests)
   in place with `Object.setPrototypeOf` plus copying values into the store.
3. **Replace every `{ ...t }` copy** with an explicit `copyTilePlain(t)` that walks tileShape's field list.
4. **Change the harness to hash a projection** over tileShape's field list. Confirm it hashes main the
   same before and after the projection change, then compare branches:
   - `living_pantheon` 2026, 340 ticks;
   - `archipelago_realms` 7, 220 ticks;
   - `twin_continents` 2026, 340 ticks.
5. **Rewrite `seedEmittersPass` and `trafficAndFieldsPass`** to read the arrays by index.
6. **Measure:** world tick, `stepRealtime`, and frame time in the real app (Playwright, a busy city at 3×).
   Keep the change only if the tick gain is not eaten by realtime and render losses.
7. **Then decide on phase 2:** the remaining whole-map passes, and rewriting the hottest scattered readers
   (`findNearestTile`, unit stepping) to use indices.

Keep these passing throughout: T5-01, T5-07, the dark-lot test, `buildingLod.test.ts`, `perfBudget.test.ts`,
`jitBytecodeBudget.test.ts`.

## Appendix: the benchmark

Save it as a `.mjs` file outside `src/` and bundle it, because the sim imports `.ts`:

```sh
npx esbuild soa-bench.mjs --bundle --platform=node --format=esm --outfile=/tmp/soa-bench.out.mjs
node /tmp/soa-bench.out.mjs
```

```js
import { WorldState } from './src/sim/engine.ts';
import { MAP_SIZE as N } from './src/types.ts';
import { evaluateCitySystems } from './src/sim/citySystems.ts';
const w = new WorldState('living_pantheon', 2026);
for (let i = 0; i < 300; i++) w.stepWorldTick();
const tiles = w.tiles;
const SEED = ['structure','ownerCivId','watered','roadConnected','powered','transitCoverage','transferHub','trafficLoad','stockout','sanitationCoverage','safetyCoverage','missingUtility','hasBusStop','fireCoverage','educationAccess','districtId','buildProgress','zone','waterPipe','wasteLoad','tunnelTube','moisture','manualStopKind','hasSubwayStation','hasRailCrossing','elevatedDeck'];
const TRAF = ['transitCoverage','ownerCivId','landValue','districtId','trafficLoad','roadCondition','level','x','y','structure','pollution','noiseLevel','historic','fertility','elevation','educationAccess','roadConnected','missingUtility','hasOverpass','buildProgress'];
// AoS: read each field off the tile object, as the passes do today.
const mk = (F) => new Function('tiles','N', `let a=0;for(let y=0;y<N;y++){const r=tiles[y];for(let x=0;x<N;x++){const t=r[x];${F.map(f=>`if(t.${f}!==undefined)a++;`).join('')}}}return a;`);
// SoA: one typed array per field; numbers Float64, flags and enums Uint8.
const NUM = new Set(['transitCoverage','trafficLoad','educationAccess','districtId','buildProgress','wasteLoad','moisture','landValue','roadCondition','pollution','noiseLevel','fertility','x','y','ownerCivId','elevation']);
const arrs = (F) => F.map((f) => NUM.has(f) ? new Float64Array(N*N) : new Uint8Array(N*N));
const mkS = (F) => new Function('A','N', `${F.map((f,i)=>`const a${i}=A[${i}];`).join('')}let a=0;for(let i=0;i<N*N;i++){${F.map((f,i)=>`if(a${i}[i]!==0)a++;`).join('')}}return a;`);
// Flush the CPU cache before each timed run (a real tick starts cold).
const junk = new Float64Array(8<<20); function evict(){let s=0;for(let i=0;i<junk.length;i+=8)s+=junk[i]++;return s;}
function bench(f){for(let i=0;i<30;i++)f();const ts=[];for(let r=0;r<100;r++){evict();const t0=performance.now();f();ts.push(performance.now()-t0);}ts.sort((a,b)=>a-b);return ts[50];}
for (const [name,F] of [['seedEmitters fields',SEED],['trafficAndFields fields',TRAF]]) {
  const aos = mk(F), A = arrs(F), soa = mkS(F);
  const ta = bench(()=>aos(tiles,N)), ts = bench(()=>soa(A,N));
  console.log(`${name} (${F.length}): read-only pass AoS ${ta.toFixed(2)} ms, SoA ${ts.toFixed(2)} ms, saves ${(ta-ts).toFixed(2)} ms`);
}
const t=[];for(let r=0;r<20;r++){evict();const t0=performance.now();evaluateCitySystems(w);t.push(performance.now()-t0);}t.sort((a,b)=>a-b);
console.log('evaluateCitySystems per call (cold):', t[10].toFixed(1), 'ms');
```

The benchmark only reads; it does not prove bit-identity. It measures the memory-layout effect alone,
an upper bound for what rewriting those two passes can save.

## 2026-12-26 implementation & ABBA pivot

When we built the `SoaTile` prototype-getter approach described above and measured it in an
esbuild-bundled ABBA benchmark (`createShowcaseMetropolis()`, 25 ticks × 10 frames, Apple M5 Max),
accessor overhead hurt every un-rewritten pass:

| Layout | Run 1 | Run 2 | Run 3 | Run 4 | Macro tick med | `stepRealtime` med |
|---|---|---|---|---|---|---|
| `SoaTile` prototype getters | 175.59 ms (`0.60 ms`) | — | — | 151.18 ms (`0.45 ms`) | **163.39 ms** | **0.525 ms** |
| Plain monomorphic `Tile` (`withCanonicalTileShape`) | — | 77.67 ms (`0.25 ms`) | 67.03 ms (`0.20 ms`) | — | **72.35 ms** | **0.225 ms** |

Because `withCanonicalTileShape` already puts every `Tile` in a single monomorphic hidden class with
hot fields first, prototype getters regressed `macro tick total` **2.26×** and `stepRealtime` **2.33×**
(`tally` 17.32 vs 4.20–5.18 ms, `cityBefore` 21.94 vs 6.68–7.66 ms, `cityAfter` 20.51 vs 5.43–6.07 ms,
`civs` 13.05 vs 3.53–3.96 ms, `territory` 9.48 vs 2.86–3.23 ms).

### Adopted architecture

- **Keep `WorldState.tiles` as plain monomorphic `withCanonicalTileShape` objects** so every sim pass,
  realtime step, and renderer reader keeps fast fixed-offset loads (`copyTilePlain` / `getTileKeys` in
  `src/sim/tileShape.ts`).
- **Sidecar `TileStore` (`src/sim/tileStore.ts`)**: 40 hot fields in contiguous typed arrays — 17
  tri-state `Uint8Array`s (`0=undefined, 1=false, 2=true`), 6 interned `Uint16Array`s via append-only
  `EnumInternTable`, 2 `Int32Array`s (`ownerCivId`, `districtId` with `INT_ODD = -3` + sparse fallback
  `Map`s for non-standard values), 15 exact `Float64Array`s + `Uint32Array` `numPresent` bitmask
  (preserving `-0`, `NaN`, `undefined`), and optional `SharedArrayBuffer` backing. Provides
  `syncFromGrid`, `diffChangedIndices`, `applyChangedIndicesToGrid`, `copyFrom`, `exportBuffers`, and
  `importBuffers` (tested in `src/__tests__/tileStore.test.ts`).
- **Web Worker Macro Tick, off by default since 2026-12-30** (it undid policies, deals, income and firefighting that
  happened between ticks, because the worker's copy of the city is never told about them; see `isSimWorkerEnabled()`)
  (`src/sim/worker/{simProtocol,simWorkerEngine,simWorker,simWorkerClient}.ts`
  and `src/app/simLoopController.ts`): double-buffered `prevStore`/`curStore` diffs hot columns and
  transfers only changed `Uint32Array` indices + buffers, cold-field deltas, world-state patches, and
  unit/effect patches. Guarded by monotonic `generation` counters that drop stale results on any
  player edit/undo/load that marks a tile (`simWorkerStats()` exposed on `window.__isoDebug`), switched on with
  `globalThis.__simWorker = true` / `setSimWorkerEnabled(true)`, and falls back cleanly to main-thread phase
  slicing (`stepWorldTickSlice()`). Bundled as a sim-only `simWorker` chunk (**2,179.99 kB**, zero
  Three.js). Verified bit-identical across 4 ticks in `src/__tests__/simWorker.test.ts`.
