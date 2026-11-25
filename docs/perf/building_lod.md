# Building LOD

Buildings now have a near and a far level of detail. Fine detail is drawn only when the camera is close. Cheap substitutes are drawn only when it is zoomed out. Both live in the same chunk meshes, so the switch adds no draw calls.

## Design

- **Packed geometry, not extra meshes.** Each of the chunk's `solid`, `emissive`, `glass` and `metal` batches gets two child batches with `GeoBatch.enableLod()`. `lodNear` holds near-only detail and `lodFar` holds far-only substitutes. `GeoBatch.toGeometry()` packs them into one vertex buffer in the order `[lodNear | core | lodFar]`:
  - The near LOD draws `[lodNear | core]`.
  - The far LOD draws `[core | lodFar]`.
  - The two vertex ranges are stored on `geometry.userData.lodRange`. A new geometry starts on the near range.
- **Switching.** `renderer3d.ts` calls `applyGeoLod(geometry, farBldg)` for every visible chunk mesh that has no tree `lod` tag. `farBldg` is `cam.zoom < BLDG_LOD_ZOOM`. The call only changes `drawRange`, so it costs nothing per frame. Shadow and GTAO passes use the same draw range.
- **Routing (`GeoBatch.sink`).** While `sink` is set, `GeoBatch.tri()` sends every triangle to the sink batch. Every primitive (`box`, `quad`, `cylinder` and so on) goes through `tri()`, so builders need no other changes.
- **Graceful fallback.** Tests and tools build plain batches with no LOD children. In that case `detail()` runs its callback into the normal batches, `farOnly()` is skipped, and output is byte-identical to the build before LOD. That is why the dark-lot emissive test and the other geometry tests are unchanged.

## How a builder marks detail (kit.ts)

```ts
import { detail, farOnly, hasLod } from './kit.ts';

detail(f, () => {            // near-only: hidden when zoomed out
  lampPost(f, ...);
  f.box(f.b.m, ...);         // any batch: s / e / g / m
});
farOnly(f, () => {           // far-only substitute (skipped when the chunk has no LOD)
  f.flat(f.b.s, ...);
});
```

- Wrap anything that is sub-pixel at city scale in `detail()`: props, vents, lamps, bollards, pilasters, door canopies, chimneys and similar. Do not wrap massing, roofs, cornices, fascias or awnings. Those carry the silhouette and the palette.
- If removing something changes how a roof or facade colour reads from far away, add a cheap `farOnly()` stand-in. Roof clutter does this.
- Scopes nest safely. A `detail()` inside another scope keeps the current target, and a `farOnly()` inside a scope is skipped.
- Code that records vertex ranges must read them from `batch.sink ?? batch`. See `roofClutter()`.

Already marked:

| Helper | Near only | Far substitute |
|---|---|---|
| `windowRows` | per-pane quads, sills, lintels, mullions | one band per run of equally lit panes, height scaled to the pane coverage so day colour and night glow keep their average; per-pane lit state, colour and `e` are preserved |
| `roofClutter` | HVAC, garden shrubs, tanks, vents, skylight box, bulkhead | flat garden, HVAC and skylight colour patches, plain bulkhead box, 5-sided tank |
| `windowedBlock` | pilasters (`pier`), street-entrance door and canopy | none |
| `Frame.tree` (lot trees) | full tree | `emitFarBroadleaf` / `emitFarConifer`, the same as wild trees |
| props | `lampPost`, `bench`, `flagPole`, `chimneyStack`, `mooringBollard`, piling steel band, crate barrels, beacon mast (the light stays), car glass, HVAC fan, quay planter shrubs, park gazebo columns and flower tops | none |

## Switch zoom

`BLDG_LOD_ZOOM = 0.65` (renderer3d.ts). At that zoom a floor is about 2 px tall and a window bay about 2 px wide, so panes, sills and mullions are already below pixel size. The value sits under the tree switch (`TREE_LOD_ZOOM = 0.75`) so building facades stay at full detail a little longer than trees. Both wide bookmarks (0.55 and 0.4) use the far LOD. Every other bookmark (1.15 and above) uses the near LOD.

For A/B testing in the browser, set `window.__bldgLod = false` to force full detail at every zoom.

## Numbers

### Building geometry, whole 288x288 showcase map (offline count of every chunk)

| | Triangles |
|---|---|
| Before / near LOD | 210,653 (identical) |
| Far LOD | 108,683 (−48%) |
| Core / near-only / far-only | 85,941 / 124,712 / 22,742 |

Build cost: building chunk generation over the whole map rose from about 70 ms to about 77 ms (+8%). Memory rises by the far-only vertices, about +11% of building vertices.

### Live `stats3D`

Captured with A/B in the same session (`window.__bldgLod` off vs on), 1440x900. Images are in `captures/perf_lod/ab_lod{0,1}_*.png`. A `stats3D` sample includes the shadow pass only on frames where shadows refresh, so only compare pairs with matching call counts.

| Shot | Zoom | LOD off: tris / calls | LOD on: tris / calls | Δ |
|---|---|---|---|---|
| wide (no shadow frame) | 0.55 | 780,594 / 142 | 681,752 / 142 | −98.8k (−12.7%) |
| wide (shadow frame) | 0.55 | 1,279,283 / 230 | 1,089,605 / 230 | −189.7k (−14.8%) |
| wide04 | 0.40 | 1,032,742 / 192 | 934,292 / 192 | −98.5k (−9.5%) |
| downtown | 1.65 | 454,560 / 61 | 454,560 / 61 | 0 (near LOD) |
| closeup | 2.6 | 402,547 / 59 | 402,547 / 59 | 0 (near LOD) |
| night | 1.5 | 482,953 / 88 | 482,889 / 88 | ≈0 (near LOD) |

Draw calls are unchanged at every zoom.

The earlier `before_*` captures were taken before the concurrent GTAO and post-FX work landed. They show higher absolute counts (wide 2.06M / 366 calls, closeup 804k / 112 calls). That drop came from the post-FX change, not from LOD, so use the A/B table above for LOD.

### Visual check

- Wide, day: city mean RGB 122.8/133.6/109.3 with LOD off and 122.1/132.7/108.5 with LOD on. Silhouettes, roof colours (green roofs included) and the palette hold. See `cmp_wide.png`.
- Night wide: mean RGB within 0.4, and lit-pixel count 6321 vs 6555. Lit floors and towers read the same. See `cmp_nightwide.png`.
- Near shots: the geometry is provably identical (the near range equals the old batch, and a unit test checks this). Pixel differences between captures (about 0.8% of pixels) are moving traffic, pedestrians and shadow/AO jitter. See `diff_closeup.png`.

## Known gaps

- **Buildings are only part of the far-zoom budget.** Over the whole map, terrain `ground` is about 1.18M triangles, near trees about 3.7M and far trees about 1.55M, against about 0.21M for buildings. At wide zoom the biggest remaining wins are terrain and trees. A coarser terrain mesh for far zoom and fewer or merged far trees would help most.
- **Window bands.** At 0.55 the far windows read as crisp horizontal bands, slightly more striped than the shimmering per-pane grid. Average colour is matched. If it bothers the art director, soften the band colour toward the wall.
- **Detail left in core.** Parapets (about 6.5k), plinths, cornices, bespoke builder detail in `modular.ts`, `civic.ts`, `landmarks.ts` and `wonders.ts` (townhouse stoops, park furniture, metro kiosks and so on), domes and porticoes are still in the core batches. More can move behind `detail()` builder by builder.
- **Abrupt switch.** There is no cross-fade between LODs. The switch is a hard pop at zoom 0.65, the same as the tree LOD.
- **No far-only path in the dark-lot test.** The existing dark-lot test builds without LOD batches. Far-only window bands can only be emissive when a pane is lit, which requires `lit > 0`, so dark lots stay non-emissive by construction.
- Test: `src/__tests__/buildingLod.test.ts`.
