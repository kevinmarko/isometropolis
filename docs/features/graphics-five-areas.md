# Graphics pass: hills, water, forests, roads and night light (2026-12-23)

Why: the player asked to "improve the graphic with 5 agents". Plan and ownership:
`docs/superpowers/plans/2026-12-23-graphics-five-areas.md`. Buildings were out of scope (other work was adding
building looks), and so was `src/sim/`.

Everything is look only. Each area has its own switch, so one area can be turned off without losing the others:

```js
window.__perfAB = { gfxCliffs: false, gfxWater: false, gfxForest: false, gfxRoads: false, gfxLight: false };
__isoDebug.r3d().invalidateAll(); // rebuilds the map so the geometry switches take effect
```

## What the player sees, and why it looked wrong before

| Switch | Before | Now | Cause |
|---|---|---|---|
| `gfxCliffs` | Terrace edges read as a chain of pale and dark diamonds; hillsides one flat green | Continuous rock bands with layered faces and a turf lip; heath and grazing patches; boulder fields | A riser is 0.09 levels wide but the mesh sampled every 0.2 tiles, so a slanting cliff alternated facets facing into and away from the sun |
| `gfxWater` | Flat blue sea; buoys like lollipops | Swell and two ripple trains, crest highlights, sky on dusk water, a moonlit sea, floating buoys | No surface detail below the shore band |
| `gfxForest` | Same-size trees in diagonal rows, abrupt edges | Mixed sizes and crown shapes, thickets and glades, shrubs at the edge | Trees were jittered inside the middle 76% of each tile, leaving a lane along every tile edge |
| `gfxRoads` | Dirt roads read as a bright orange twin rail; highway a plain grey band | A soft country track with grass crown and verges, a few weathered fences; highway shoulders, joints, shaded piers | Two crisp dark ruts and fences on both sides of every tile |
| `gfxLight` | Countryside almost black at night, cliffs as pale blue stripes; no depth zoomed out | A moonlit fill shaped by slope and height, navy floor, lighter, cooler-filled dusk shadows, day haze at wide zoom | Flat ambient light and a grade that crushed the darks |

Player-visible removals: dirt roads lose their grass tufts and most of their fences.

## Rules to keep

- **The drawn ground is the placement ground** (bar isolated points, see the limits). With `gfxCliffs` on, a terraced tile's mesh is cut along the riser
  lines of the smooth field (`TerraceContour` in `terrainField.ts`, the `emitContour*` / `emitCliff*` code in
  `terrain3d.ts`). `terrainSurfaceHeightAt`, `tileHeightSampler` and `perf/surfaceMemo.ts` evaluate that field
  directly (`TileSurface.exactAt`). Interpolating the sample grid instead puts overlays and previews up to about a
  quarter of a level above or below the hillside.
- A surface that is kept and queried later must be built with `keep = true`, because the smooth-field window is a
  shared scratch buffer.
- Cliff lip and rim colours come from the ground under them (`cliffEdgeColours`), so rock and snow peaks do not
  grow green stripes. The showcase city has no mountains, so check a peak by raising one in `__isoDebug.getState()`.
- The sea stays darker than the land at night. Two switches brighten it (`gfxWater` and `gfxLight`), so judge them
  together.
- `verdureAt` (`roads/countryTrack.ts`) copies the terrain's grass recipe (the alpine rock and snow ramp is shared,
  `applyAlpineRock`). A new ground tint in `terrain3d.ts` has to be added there too, or dirt road verges show as a band.
- Far-zoom haze follows the zoom level, not the height of the window.

## Rendering cost

No new meshes. Draw calls moved by three at most. Scene triangles went down in ten of the eleven standard views (hills
953k to 871k, rotated 874k to 824k, coast 704k to 681k) and up in one (bridges 709k to 717k).

## Tests

`src/__tests__/gfxCliffs.test.ts`, `gfxWater.test.ts`, `gfxForest.test.ts`, `gfxRoads.test.ts`, `gfxLight.test.ts`.
The water shader cache key is now `iso-water-v10`.

## Known limits

- Looked at only with SwiftShader (software rendering) captures of still frames. Frame time on a real GPU is not
  measured, and water and wind motion were not watched.
- Winter, autumn, spring and the other climates were not captured.
- The far-zoom cliff mesh straightens each riser, so a thin overlay can dip into a cliff edge when zoomed far out.
- The near mesh also straightens risers a little (0.4 tile). About 1% of points on cliff tiles differ from the height
  query by more than 0.02 and 0.02% by more than 0.08; the worst found is one full level on a sand strand. Drawing
  every sample line fixes most of it but nearly doubles the ground triangles.
- Data tints (land value and the like) sample each tile 3x3, so sharper cliffs let the ground show through them a
  little more often than before (8.9% of points on the showcase land-value tint, was 8.0%).
- Buoys do not ride the water. A storm swell stays below the float; a high sea level covers it.
- Dirt road verges take their colour from their own tile's terrain, so they can step at a sand or forest boundary.
- `gfxLight`'s moon test checks a copy of the shading maths, not the shader itself.
- The new water detail also runs on the low quality setting.
- Switching `gfxCliffs` at run time does not re-trace the hill streams until the terrain changes.
