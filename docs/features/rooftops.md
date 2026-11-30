# Rooftops (2026-11-30)

**Ask:** downtown read as large pale grey areas. After the park & plaza work showed these were mostly flat building
roofs (see park-styles.md), the user asked for the rooftops to be dressed.

## Measured first

`tools/perf/roofProbe.ts` builds the downtown chunks of the showcase city at near LOD, rasterises every flat
upward face (|ny| > 0.99, so pitched roofs don't count) into a 40-per-tile top-down grid, and reports **empty
expanse**: roof with no item standing within 0.1 tile. Plain "uncovered roof" was a poor measure (even a well
dressed roof is mostly membrane between items); empty expanse is what reads as a bare slab.

```bash
node node_modules/vite-node/vite-node.mjs tools/perf/roofProbe.ts    # X0/Y0/X1/Y1, TOP, D env vars
```

Downtown (tiles 96..144): **18.8 -> 11.8 tile^2 empty (16.1% -> 10.1%)**. Office towers 19% -> 6%, apartments
19% -> 11%, museum 35% -> 15%, parking garages 60% -> 34%. Whole map +0.3% vertices, chunk build time within noise
(tools/perf/chunkBuildBench.ts).

## Why roofs were bare

1. `roofClutter` placed a fixed handful of items (bulkhead, one preset, a corner tank/antenna) whatever the roof
   size: fine on one tile, ~2% coverage on a 2x2 office.
2. More than half of downtown's clutter calls take the `legacy` path (pinned brick_art_deco level-3 buildings).
3. Some builders never dressed their roof: mansard decks were cream membrane with nothing on them, the museum
   main roof had `clutter: false`, parking garage top decks had two cars.

## What changed (render3d/buildings/kit.ts unless noted)

- `emitRoofFill`: after the preset, the free roof is walked in ~0.17-tile cells and about half get one item from a
  per-use kit (`ROOF_KIT`: office, commercial, industrial, residential, civic, deck): HVAC, condenser pairs,
  skylights, vent stacks, hatches, solar rows (era 5+ / glass), planters, dishes, old water tanks (era <= 4).
  Presets record their footprints (`used`) and items keep 12 mm clear, so nothing shares a face plane. Near LOD
  gets the 3D items, far LOD one flat patch per item in the same cells. Nothing emissive.
- The legacy path keeps its output byte-for-byte and gets the fill appended (the pinned vertex counts in
  sc3kZoningAndVariety.test.ts were updated: the user confirmed the lock had no reason behind it).
- `roofClutter(..., { fillOnly, kit, reserve })`: just the fill, clear of rects the builder already uses.
  Used for the museum (civic kit: skylight rows around the pavilion, civicExpansion.ts) and Parisian / mixed-use
  mansard decks (deck kit, archetypes.ts `mansardDeckFill`).
- `mansard()` deck colour is zinc toned (from the slope colour) instead of pale membrane. No vertex change.
- Parking garage top deck: painted bays and parked cars (industrial.ts `rooftopParking`).

## Gotcha: blocks built on a roof after its clutter

Builders often dress a podium roof (windowedBlock's own clutter) and then build a tower on it. `windowedBlock`
calls `cullBuriedClutter`, which cuts a whole clutter set only when the new block swallows all of it. With items
now all over the roof that wasn't enough: items sat under or against `chamferedBlock` setback towers (caught by
the T5-25 coplanar guard on office_tower). Fixes: `chamferedBlock` also calls `cullBuriedClutter`, and each fill
item is its own clutter record (`item: true`) cut as soon as a later block covers or touches it. If you write a
new block helper that stands on a roof, call `cullBuriedClutter` from it too.

## Not changed

Narrow row-house roofs (townhouses, ~0.3 tile wide) are too small for a fill cell; the deco factory and the
remaining civic roofs are single lots each. Mansards other than Parisian / mixed-use keep a bare (now zinc) deck,
since their callers put crowns and chimneys on it that the fill would need reserving around.
