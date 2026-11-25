# People (civilians): looks, crowds, umbrellas

Art direction: `docs/art-direction/ad7_people.md`. Code:

- `src/render3d/dynamic/peopleLook.ts`: palettes, look IDs, tint packing, GLSL decoder.
- `src/render3d/dynamic/models.ts`: civilian v2 figure and builders.
- `src/render3d/dynamic/pedestrians.ts`: crowds.
- `src/render3d/dynamic/materials.ts`: shader decode and shadow depth material.
- One line in `dynamic3d.ts` (`customDepthMaterial`).

## What changed for the player

- **Every person looks different.** There are 8 skin tones, 8 hair colours, short, long or bald hair, warm clothing palettes, varied trousers and accent colours (bags, caps, umbrellas).
- **New figure.** Shoulders are wider than hips (not the old bowling-pin torso), the head is slightly large (miniature charm), hair has back volume so you can tell which way someone faces, and hands are skin-coloured.
- **Props and poses.**
  - Pedestrians: handbag, cap, backpack, umbrella, seated.
  - Commuters: briefcase, fedora, umbrella with the briefcase in the other hand, newspaper on the lap when seated. Casually dressed people from the same mesh walk **dogs** (legs trot in step) or push **strollers**.
  - Workers: wrench, toolbox, plank over the shoulder, clipboard.
  - Scholars: ledger or scroll.
  - Priests: staff or open book, and some are bald.
  - The avatar was rebuilt as an armoured champion with a cape, crown, golden hair and halo.
- **Crowds do things.**
  - Couples and threes (with a child) walk side by side.
  - People sit on the real park bench positions and at picnic tables, and sit on quay edges facing the water.
  - Onlookers stand at quay rails, commuters wait at stations, and pairs chat or window-shop outside shops.
  - Every park's perimeter path has a dog walker, a stroller or a jogger. Children run loops by the playground.
- **Rain.** Walkers put umbrellas up, and benches and picnic tables empty. This follows the sim's rain cells, via the same `precipitationAt()` the rain FX uses.
- **Gait.** Cadence scales with walking speed (less foot skating), children step faster, and idle people shift their weight.
- **Shadows.** Limbs now swing in the shadow too (custom depth material), and hidden props cast no shadow.

## How it works (no new archetypes, no new draw calls)

The R2 test pins 35 archetypes, so variety lives inside each civilian mesh.

1. **8 looks per mesh.** Each optional part gets a vertex code `aTint = 2 + role + 8 × hideMask`, where bit *k* of the mask means "hidden in look *k*". The vertex shader moves hidden vertices to a single point. Zero-area triangles are never rasterised, so a hidden stroller costs vertex work only. `CivilianLooks` (`hair`, `armR`, `armL`, `seated`) drives which body parts exist per look; builders add props with `onlyIn(look, …)`.
2. **Per-person data inside the instance tint.** The low 3 bits of R, G and B are skin, hair and look; the high 5 bits are the coat colour (an error of 7/255 or less). Use `packPersonTint(coat, skin, hair, look)`. The shader converts `instanceColor` (linear) back to sRGB bytes. This round trip is exact for every value, which `people_looks.test.ts` proves with three's own `setHex` path. The shader then picks colours by role: coat, skin, hair, trousers, accent, dog coat, light coat.
3. `aTint` in 0..1 keeps the classic tint path, so vehicles, soldiers and the avatar are unaffected.

### For the military art director (`militaryModels.ts`)

`VehicleGeoBuilder`, `HumanoidOpts` and `addHumanoidBase` are now exported. `addHumanoidBase(b, opts)` **without `looks`** builds the classic figure vertex for vertex: soldier 246, archer 192 and mage 216 triangles, all unchanged. Passing `looks` opts into the v2 civilian figure. The anchors you'd need are in `models.ts` (`CIV_SHOULDER_*`, `CIV_HAND_Y0`, `civHandFwd`).

## Triangle cost

Per model, authored triangles (visible triangles per look in brackets, looks 0–7):

| Model | Before | After authored | After visible per look |
|---|---|---|---|
| pedestrian | 156 | 307 | 144 · 156 · 168 · 163 · 156 · 156 · 180 · 132 |
| commuter | 180 | 487 | 180 · 180 · 204 · 199 · 180 · 216 · 204 · 168 |
| worker | 192 | 264 | 192 (all looks) |
| scholar | 204 | 240 | 216 |
| priest | 222 | 291 | 180–219 |
| avatar | 130 | 214 | 214 |
| soldier / archer / mage | 246 / 192 / 216 | unchanged | unchanged |

The heavy rare props (dog 72, stroller 60) live in the commuter mesh, because commuters are about 4× rarer on screen than pedestrians.

Scene cost: dynamic-pool triangles (instance count × mesh triangles, all vehicles and people). These were measured headless (SwiftShader) against an untouched `HEAD` worktree on the showcase city:

| Bookmark | Before | After | Δ |
|---|---|---|---|
| people (zoom 2.75) | 78k | 102k | +24k |
| closeup (2.6) | 81k | 114k | +34k |
| coast (1.2) | 82k | 115k | +33k |
| downtown (1.65) | 81k | 123k | +42k |
| wide (0.55) | 86k | 108k | +22k |

Hidden-part triangles are degenerate, so the real raster cost per person is the "visible" column, about the same as before. The `stats3D` triangle total was too noisy in headless runs to compare (stale frames), which is why pool counts are used.

Three things keep this bounded:

- **Trimmed people radius.** The renderer's `cullR` includes a 24-tile shadow-caster margin. People use `cullR − 22` (`PEOPLE_MARGIN_TRIM`) for ambient walkers and civilian units. At the people bookmark this still covers the screen: the farthest on-screen ground point is 9.6 tiles away and the radius is 11.9. Before, about 10× that area of people was drawn off-screen.
- **Per-frame budget.** 160 ambient people at close zoom, 120 at mid zoom and 80 far. The crowd is thinned by group phase, so couples stay together.
- **Zoom stride.** Every 2nd person beyond a view radius of 20, every 3rd beyond 40.

## Debug

- `window.__peopleRain = true | false` forces umbrellas and empty benches on or off. Leave it undefined to follow the sim's weather.
- Tests: `src/__tests__/people_looks.test.ts` covers the tint round trip, look masks, classic figure unchanged, crowd variety, and the rain swap.

## Known limits / ideas

- Bench sitters use the two fixed `buildParkFurniture` bench spots. If that layout changes, update `addParkLife` (same `Frame` maths).
- Quay sitters sit through any rope railing; it isn't noticeable at game zoom.
- Ideas for the future:
  - Station platform benches (civic.ts positions).
  - Café tables at shopfronts.
  - A `child` look with a lower hip pivot, instead of uniform 0.64 scaling.
