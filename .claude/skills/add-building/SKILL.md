---
name: add-building
description: Add a new building type or a new look for an existing one in Isometropolis, from sim definition through the 3D builder, LOD, tests and an in-game check. Use when asked to add, redesign or vary a building, landmark or structure.
---

# Add a building

The full walkthrough is `docs/guides/adding-a-building.md`. Read it first; this is the checklist.

1. **Sim:** add the `StructureType` and its `STRUCTURE_DEFS` entry.
2. **Registry:** route the type to a builder in `src/render3d/buildings/registry.ts`.
3. **Builder:** write `build<Name>(lot)` in the matching family file. Use the lot's deterministic random, never `Math.random`.
4. **Kit:** compose from `kit.ts` helpers, not raw boxes.
5. **LOD:** wrap fine detail in `detail()`; add `farOnly()` substitutes where the far view needs a stand-in.
6. **Tests:** update the builder coverage counts; run the touched tests with `--maxWorkers=1`.
7. **Look at it:** use the `playtest` skill - place it (or find one in `loadShowcase()`), view it in 3D at day and night, from at least two rotations.

Several sessions edit building files at once: keep the change to your family file plus the registry line.

Land it with the `land-change` skill.
