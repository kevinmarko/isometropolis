# Smoother running, city milestones, readable night streets (2026-12-12)

Requested by the player, in this order. Other-agent territory: new residential / commercial / industrial
buildings (do not edit `src/render3d/buildings/`).

## 1. Smoother running
The macro tick freezes the main thread (baseline here, `tools/perf/simTickBench.ts`: median 82 ms,
p99 177 ms; `docs/perf/sim_tick_and_frame_audit.md`). Goal: the longest single block in a live game is
much shorter. `stepWorldTick()` stays synchronous for tests and gives bit-identical results when drained at
once. Anything that reads or edits the world between slices (save, undo, load, tools) finishes the tick first.

## 2. City milestones
About 12 goals for the player's city (population, jobs, coverage, utilities, happiness, landmarks). Each pays
a one-time reward (Gold / Faith / Lore), shows a banner, and is listed in City Hall with progress. Saved per
civ. A city that already meets a goal when first checked is credited without a reward. Plain-language text.

## 3. Night streets
At night roads nearly vanish into dark blue. Streets must read clearly: warm lamp pools and visible vehicle
lights, using existing instanced / merged batches. No frame-time or triangle-budget regression
(`perfBudget.test.ts`), dark unlit lots stay non-emissive, daytime unchanged.

## Approaches
Parallel agents on disjoint files (chosen: fast, CLAUDE.md supports it) vs. one at a time (no clashes, ~3x
slower) vs. separate worktrees (isolated, but merge work). Integration and commits follow the order above.

## File ownership
| Agent | Owns |
|---|---|
| perf | `src/sim/**` except `milestones.ts`, `src/main.ts`, `tools/perf/**`, new perf test |
| milestone rules | `src/sim/milestones.ts`, `src/__tests__/milestones*.test.ts` |
| milestone UI | `src/ui/**`, `index.html`, `src/styles*` / CSS, `src/__tests__/milestoneView*.test.ts` |
| night | `src/render3d/**` except `buildings/`, new night test |

Contract (already in place): `Civilization.milestones`, `MilestoneNotice`, `WorldState.milestoneNotices`,
`stepMilestonesTick` / `getMilestoneProgress` in `src/sim/milestones.ts`.
