# Graphics pass: five areas, five agents

Asked for by the player on 2026-12-23: "improve the graphic with 5 agents". Read as: improve how the whole 3D game
looks, with five agents working in parallel on separate areas.

Buildings are **out of scope**: another line of work is drawing 400 new building looks and the Pride and campground
art at the same time. The sim (`src/sim/`) is out of scope too (the economy PR #208 is open against it).

## What the current look gets wrong

Judged from 11 captures of the showcase city at main `80b0aca` (day, dusk, night, wide, rotated, hills).

| Area | What a player sees |
|---|---|
| Hills and cliffs | Terrace edges read as a chain of pale and dark diamonds (worst on diagonal runs), like stitching across the grass. Big hillsides are flat, even light green with tiny pebbles. Sand headlands are hard faceted blocks. |
| Water | Open water is a smooth flat blue with no surface at all. Channel buoys read as coloured lollipops. |
| Forests | Same-sized round trees that fall into diagonal planted rows; forest edges are abrupt. |
| Roads | Country tracks read as a bright orange twin rail. The elevated highway is a very wide, plain grey band. |
| Light and night | At night the countryside is almost black and cliffs turn into pale blue stripes. At wide zoom the far side of the map has no depth. |

## Owners

All five agents share one working tree, and each edits only its files. Nobody edits `geoKit.ts`, `perfFlags.ts`,
`buildings/`, `dynamic/` or `src/sim/`; ask the lead instead.

| Agent | Flag (`__perfAB`) | Owns | Port |
|---|---|---|---|
| cliffs | `gfxCliffs` | `terrain3d.ts`, `terrainField.ts`, land colours in `climatePalettes.ts` | 5201 |
| water | `gfxWater` | `water3d.ts`, `water/`, channel buoys in `roads/infraLighting.ts`, water colours in `climatePalettes.ts` | 5202 |
| forest | `gfxForest` | `vegetation3d.ts` | 5203 |
| roads | `gfxRoads` | `roads/` except `infraLighting.ts`, `roads3d.ts` | 5204 |
| light | `gfxLight` | lighting, sky and grade code in `renderer3d.ts`, `materials3d.ts` (not the window emissive bands), `fx/nightSky3d.ts`, `streetGlow.ts` | 5205 |

(All paths are under `src/render3d/`.)

## Rules

- Every visible change is behind the area's flag. With the flag off the output is exactly what it was.
- Keep merged vertex-colour chunk batches and instancing. No per-object meshes, no new draw calls without saying why.
- Deterministic: no `Math.random()` in builders.
- Stay inside `perfBudget.test.ts`. Report triangle counts before and after.
- Water and road history matters: white speckle sparkle on water was removed on purpose; roads keep their built type.
- Each area adds one test file, `src/__tests__/gfx<Area>.test.ts` (under 8 s), and keeps its area's old tests green.
- No commits, no `git stash`/`checkout`/`reset`, no dev servers, no full test suite. The lead does those.

## Looking at your change

`/home/claude/scratch/shot.sh <your port> <outDir> "<name:x,y,zoom,day,rot;...>" <maxChunks or 0> <your files...>`
builds the last commit plus only the files you name, and captures it, so another agent's half-finished edit cannot
break your pictures. About 3 minutes when `maxChunks` is 60, about 8 for the whole map (`0`); at most two run at once,
so calls may queue. "Before" images of today's game are in `/home/claude/scratch/before/*.png`.

Because the tree is shared, a type error or test failure in a file you do not own is someone else's work in progress:
leave it alone and re-run later.

## Lead: after the agents

1. Bring the five diffs together, type-check, run the area tests.
2. Capture the same 11 views and compare side by side; fix or drop what does not read as better.
3. A fresh reviewer reads the whole diff.
4. Full suite, feature doc, HANDOFF status line, draft PR. Merge only when the player says so.
