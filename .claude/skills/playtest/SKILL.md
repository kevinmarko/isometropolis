---
name: playtest
description: Run Isometropolis in the built-in browser and check a change in the real game using the window.__isoDebug API - load the showcase city, fly the camera, switch 3D, freeze time, inspect buildings, take clean screenshots. Use whenever a gameplay, UI or rendering change needs to be seen working in game, not just in tests.
---

# Playtest in the game

Mac only: this uses the desktop app's preview browser and `.claude/launch.json`, which is git-ignored and exists only in ~/Isometropolis. In a Claude cloud session use the `art-review` skill instead (headless captures of production builds); `__isoDebug` below works there too through Playwright.

## Start the game

- Port **5189 is the player's** (the "Play Isometropolis" launcher). Agents use **5190**.
- Start it with the browser tool: `preview_start` name `isometropolis-agent` (from `.claude/launch.json`, runs `npx vite --port 5190 --strictPort` in ~/Isometropolis). If the preview pane closed, reopen with `preview_start` url `http://127.0.0.1:5190/`.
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
D.setRenderer3D(true);            // 3D renderer on (false = 2D)
D.setQuality3D('high');           // 'low' | 'medium' | 'high'
D.stats3D();                      // draw calls, triangles
D.r3d();                          // the Renderer3D instance (scene, overlays)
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

## Report

Say what was checked, where (tile coords, renderer, time of day), and what you saw. Send the key screenshot with SendUserFile when the look is the point of the change.
