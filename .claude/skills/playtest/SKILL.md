---
name: playtest
description: Run Isometropolis in the built-in browser and check a change in the real game using the window.__isoDebug API - load the showcase city, fly the camera, switch 3D, freeze time, inspect buildings, take clean screenshots. Use whenever a gameplay, UI or rendering change needs to be seen working in game, not just in tests.
---

# Playtest in the game

Mac only: this uses the desktop app's preview browser and `.claude/launch.json`, which is git-ignored and exists only in ~/Isometropolis. In a Claude cloud session use the `art-review` skill instead (headless captures of production builds); `__isoDebug` below works there too through Playwright.

## Start the game

- Port **5189 is the player's** (the "Play Isometropolis" launcher). Agents use **5190**.
- Start it with the browser tool: `preview_start` name `isometropolis-agent` (from `.claude/launch.json`, runs `npx vite --port 5190 --strictPort`). It serves the checkout it was started from, so from a worktree it serves that worktree: confirm with `preview_list` (`cwd`) before trusting what you see. If the preview pane closed, reopen with `preview_start` url `http://127.0.0.1:5190/`.
- Vite full-reloads the page on every source edit. Any harness you set up in the page is gone after an edit - re-run it.

## Rules for driving the game

- **No keyboard input in the game pane.** Single letters are tool hotkeys (`C` casts Rain Cloud). Drive everything through `__isoDebug` or clicks.
- Read state with `javascript_tool`; use screenshots only to judge looks.

## `window.__isoDebug` recipes

```js
const D = window.__isoDebug;
D.loadShowcase();                 // known, developed test city
D.getState();                     // full sim state: grid, era, money, ...
D.focusTile(x, y, zoom);          // fly the camera to a tile
D.setQuality3D('high');           // 'low' | 'medium' | 'high'
D.stats3D();                      // draw calls, triangles
D.r3d();                          // the Renderer3D instance (scene, overlays); the city is always 3D
D.setDayTime(0.5);                // 0..1, noon = 0.5
D.freezeTime(30);                 // pause sim for N seconds (null = resume)
D.shotMode(true);                 // hide HUD for clean screenshots
D.setUnderground(true);           // pipes / subway view
D.ux.inspectBuilding(x, y);       // open the building inspector
D.ux.pickAt(sx, sy);              // screen px -> tile
D.ux.setOverlays({ traffic: true });
D.ux.rotate(1);                   // rotate camera a quarter turn
D.ux.surfaceHeight(x, z);         // terrain height at a point
```

Simulation modules can be imported straight into the page to compute expectations:

```js
const m = await import('/src/sim/smartFixTarget.ts');
```

`MAX_ERA` lives in `src/sim/constants.ts`, not `src/constants.ts`.

## Putting a building into the test city

`loadShowcase()` has no nightlife venues and few free lots, so place what you need through the engine, then force the lot to render the way a finished, working building does:

```js
const D = window.__isoDebug, s = D.getState(), civ = s.chosenCivId;
const co = (x0, y0, w, h) => { const a = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a.push({ x: x0 + x, y: y0 + y }); return a; };
// 1. find a free site: empty tiles are structure === 'none' and zone === 'none' (not falsy); owner must be your civ
// 2. the engine only builds at elevation 1 or 2 on flat ground, so set tile.elevation = 2 (and terrain 'grass') under the footprint
s.setCasinoTheme('guitar');                       // pick the design first, if the building has one
const r = s.applyToolToTiles('civ_neon_casino', co(x, y, 3, 3));   // r.reason says why it refused
// 3. a fresh lot is buildProgress 25 and draws as a pad; an unconnected lot (missingUtility 'road') draws UNLIT
for (const t of footprintTiles) { t.buildProgress = 100; t.roadConnected = true; t.missingUtility = undefined; t.powered = true; t.watered = true; }
// 4. the sim recomputes these flags, so re-apply them before every screenshot, then force a chunk rebuild
D.setQuality3D('medium'); await sleep(600); D.setQuality3D('high');
D.setDayTime(0.97); D.freezeTime(600); D.shotMode(true); D.focusTile(x + 1, y + 1, 3.3);
```

`D.ux.rotate(1)` shows the other sides; screenshot with `computer` `zoom` on the map region to crop out the HUD. HMR full-reloads on every source edit but the game restores from autosave (edits you made to tiles survive, harness settings do not).

## Looking at one particular design

A look that only some lots roll (real-world designs, variants) is hard to find in a city. Import the registry into the page and swap the structure's builder for the design you want, then force a chunk rebuild (`setQuality3D` medium, then high):

```js
const reg = await import('/src/render3d/buildings/registry.ts');
const rw = await import('/src/render3d/buildings/realWorld/index.ts');
const design = rw.REAL_WORLD_DESIGNS.filter((d) => d.structure === 'fire_station')[0];
reg.BUILDING_BUILDERS.fire_station = design.build;
```

Emptying `REAL_WORLD_DESIGNS` does not switch the routing off: its by-type map is built when the module loads.

## Preview tab and port gotchas

- Use `http://127.0.0.1:5190/`, not `localhost`. Other sessions share the browser pane: if `tabs_context` shows your tab gone or on another port, open your own with `tabs_create` (`foreground: true`) and `navigate` it, and pass its `tabId` to every call.
- A page navigation or reload inside `javascript_tool` cuts the script off: reload with the tool, then run the harness in a fresh call.
- Never run a second dev server alongside it; if `cwd` is another checkout, stop and say so.

## Report

Say what was checked, where (tile coords, renderer, time of day), and what you saw. Send the key screenshot with SendUserFile when the look is the point of the change.
