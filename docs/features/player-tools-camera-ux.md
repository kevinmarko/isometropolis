# Player Tools, Camera & UX (Wave 2)

Four player-facing camera, diagnostic, and QA improvements built on branch `feat/player-tools-camera-ux`:

## 1. Live City Coaster Ride Camera
- **Code:** `src/render3d/coasterCityRide.ts`, perspective support in `src/render3d/renderer3d.ts` and `src/render3d/postfx/antialias.ts`, HUD & cockpit in `index.html`, `src/style.css`, `src/app/cameraAndInspect.ts`, `src/ui/hud.ts`, `src/ui/uxTooling.ts`, `src/main.ts`.
- Transforms the smoothed lot-local rail from `src/ui/coasterRideCam.ts` into live world coordinates using `resolveRideLotFrame`, `lotLocalToWorld`, and `lotDirToWorld`.
- Supports **Front Seat** (with diegetic nose/lap-bar SVG overlay) and **Chase Cam** views, speed (`0.5× / 1× / 1.5×`), pause (`Space`), restart (`R`), seat toggle (`V`), postcard shot directly from the ride seat, and `Esc` exit.
- Swaps `scenePass.camera` to `Renderer3D.rideCamera` (`PerspectiveCamera`) for ride frames, forces near LOD, skips ortho-only GTAO/edge accent and district labels, and restores the isometric camera seamlessly on exit.
- Entry points: **🎢 Ride Front Seat** button in the Inspect tab, **🎢 Ride** on the 3D floating building card, Command Palette (`Ride Roller Coaster (Front Seat)`), and `__isoDebug.ux.rideCoaster(x, y)`.

## 2. Cinematic Orbit / Flyover & Tunable Tilt-Shift
- **Code:** `src/render3d/cinematicCamera.ts`, upgraded `src/ui/photoPostcard.ts`, `#photo-mode-bar` controls in `index.html`, `src/style.css`, `src/main.ts`.
- `buildFlyoverWaypoints` deterministically selects 3–6 distinct stops across Downtown Skyline, Signature Landmark, Waterfront & Marina, Transit Corridor, and Citywide Panorama.
- `CinematicFlyover` interpolates position (rotation-aware via `worldToViewGrid`/`viewGridToWorld`), log-zoom, and gentle yaw sweep, with prev/next stop skipping and reduced-motion support.
- Added orbit speed/direction selector (`0.5×`, `1×`, `2×`, `-1×`) and Tilt-Shift presets (`Miniature`, `Subtle`, `Macro`) plus Focus & Blur sliders synced across both the live CSS overlay (`--ts-blur`, `--ts-top`, `--ts-bot`) and PNG postcard export (`compositeTiltShift`).

## 3. Unified 3D Heatmap Lens Switcher
- **Code:** `src/sim/heatmapMetrics.ts`, `src/render3d/overlays3d.ts`, `src/ui/heatmapLensBar.ts`, 2D suppression for `resources` in `src/render/sprites.ts`.
- Surfaces 5 one-click 3D draped overlays: **Land Value**, **Pollution**, **Rent Pressure** (developed/zoned tiles only so empty wilderness stays clean), **Coverage Gaps** (utilities + service reach), and **Resource Deposits** (discrete per-tile colours including shallow-water fish shoals).
- Positioned dynamically 8 px below `#active-tool-banner` via `ResizeObserver` so even multi-line tool hints never overlap the bar.

## 4. Pinnable Mini-Watch Cards
- **Code:** `src/sim/watchCards.ts`, `src/ui/watchCardsHud.ts`.
- Pin up to 6 intersections, mines/deposits, service/transit/utility stations, or buildings from the Inspect tab, 3D building card, or Command Palette.
- Live 1 Hz tray with severity dot, key metrics, inline SVG sparkline, warning hint, one-click camera fly-to, unpin, collapse/clear, and per-world `localStorage` persistence.

## Tests
- `src/__tests__/coasterCityRide.test.ts`
- `src/__tests__/cinematicCamera.test.ts`
- `src/__tests__/heatmapAndWatchCards.test.ts`
- Visual QA via headless Chrome Metal CDP on `:5190` verified 0 console errors and 0 page errors across Passes A–F.
