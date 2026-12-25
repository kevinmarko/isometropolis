# Sim tick: share tile lists instead of rescanning the map (2026-12-23)

The macro tick had grown from about 67 ms to about 155 ms over a month of feature merges, with no single commit to
blame. Two changes made the same day remove repeated whole-map scans without changing any simulation result. The first
(commit `983ea54`: supply matching, bike share, bullet rail, micro-mobility, war, sea level) was already on `main`.
This note covers what was added on top of it.

## Why the tick grows a little with every feature

A tile is an object with 112 fields. 65,536 of them do not fit in any CPU cache, so a loop over the whole map is
bound by memory latency: in this benchmark, one pass costs about 1 to 3 ms even if the loop body only asks "is this
a battery park?" and the answer is always no. New features each added one or two such passes, several of them once per
civ, so the cost crept up without any one change looking expensive.

## Scans removed here (profile of the 60-tick run, per tick)

| Scan | Full-map passes per tick before | Cost before |
|---|---|---|
| Happiness car-free-street sums, once per civ | 3 (now 1) | ~3 ms |
| Battery parks (`yardTiles`) | 1 | ~2 ms |
| Reserve lodges (`scanLodges`) | 1 | ~1.5 ms |
| Waterfront pieces (`walkForPieces`) | 1 | ~1.3 ms |
| Ports for regional sea links (`scanBorderConnections`) | 1 | ~1.5 ms |

The three middle scans are cached on `structureDirtyVersion`, but that version moves nearly every tick in a live city,
so in practice they walked the map every time.

## The change

`evaluateCitySystems` already walks every tile once (`seedEmittersPass`) and keeps row-major lists of what it saw.
The consumers above now take those lists as an optional argument. Called without one they scan the map as before, so
tests and UI callers are unchanged.

- `ownedTiles`: regional sea links.
- `solverScanTiles` (a superset of every built tile): battery parks, reserve lodges, waterfront pieces.
- `tallyPlazas` (happiness): one pass shared by every civ.

Rules that make a shared list safe, for the next person who wants one:

1. **Same order.** Several sums and tie-breaks depend on visiting tiles row by row (float addition, `Map` insertion
   order, which border tile a sea lane is registered at). Every list is row-major.
2. **Membership cannot change while it is in use.** Ownership never changes inside `evaluateCitySystems`. Structure
   changes in one place only: a nuclear meltdown (`runUtilityHooks`) turns a reactor into ruins, which none of the
   consumers look for. A new consumer that looks for reactors or ruins must not use these lists after that point.
3. **Read live fields late.** The list says where to look; owner, power and build progress are still read from the
   tile when the consumer runs.

## Numbers

One 4-core cloud container, Node 22, `esbuild` bundles, builds run alternately. Absolute times on this container drift
by 10% or more between sessions, so compare only builds timed together. "Median tick" is the median of the per-tick
times within a run; each cell is the median over the runs.

| Scenario | Mean, `main` → this | Median tick, `main` → this |
|---|---|---|
| `living_pantheon` 7005, 30 ticks (the reference benchmark, 7 pairs) | 136 → 127 ms (-7%) | 110 → 104 ms (-6%) |
| `living_pantheon` 2026, 300 ticks (3 runs each) | 125 → 120 ms (-4%) | 118 → 111 ms (-6%) |
| Showcase city, 60 ticks (3 runs each) | 186 → 174 ms (-7%) | 165 → 155 ms (-6%) |

Against the code before either change, timed in the same batches: showcase 198 → 174 ms (-12%), 300 ticks
139 → 120 ms (-14%).

## How "no change in results" was checked

- A hash of every tile, unit, civ, incident and the save output, taken every 10 ticks, matches `main` (and the code
  before `983ea54`) in seven scenarios: four map presets and the showcase city, 40 to 300 ticks, with and without
  realtime frames.
- Those worlds contain few of the buildings involved, so seven more runs planted battery parks, lodges, waterfront
  pieces, plazas, bike docks, barracks, damaged buildings, bullet-rail deck and flooded shoreline on every civ's land,
  with disasters on and off. Identical there too.
- `src/__tests__/sharedTileListScans.test.ts` compares each list-based path with its own whole-map scan.

## Not done, and what is next

The tick is still well above its late-November cost. What is left is mostly real per-tile work, not repeated scans:

- `evaluateCitySystems` runs twice per tick and is still over half the time. The second run cannot simply be skipped:
  the AI step writes tiles in between and the traffic solver smooths against its previous output, so results change
  (see `sim_tick_and_frame_audit.md`). Making the second run redo only what the AI step touched is the largest
  remaining lever, and it is a design change that needs its own equivalence oracle.
- Struct-of-arrays tiles would make every pass cheaper (`struct_of_arrays.md`, parked until the user says go).
- `stepElementsTick` still walks every tile in this benchmark. The shipped game already turns on its opt-in index.
- After the evaluation, sea level, war, happiness and the structure census each still walk the map once.
