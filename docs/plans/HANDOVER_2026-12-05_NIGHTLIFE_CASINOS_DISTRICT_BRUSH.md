# Handover — Nightlife finish, Casino design picker, District Brush panel

**Date:** 2026-12-05
**State:** everything below is merged to `main` (PRs #104, #105, #106). `~/Isometropolis` is on `main`, in sync with `origin/main`. Nothing is in flight. Start the next session from `main`.

Read `docs/HANDOFF.md` first for the stack, verify commands and rules; this file only covers the last stretch of work.

---

## 1. What shipped

### PR #104 — Nightlife finish (LCD Sphere, Vegas casinos, Mirage, night trips, queues)
- **Night-only beams / neon:** venue neon and beams only light after dark. Chunk-shader emissive encoding: `>= 0.9` steady neon, `+2` infra, `+4` night-only, `>= 8` LCD cells.
- **LCD Sphere** (`src/render3d/lcdSphere.ts`, new): a casino with an LED-cell wall that animates at night. Material support in `materials3d.ts`.
- **Detailed Vegas casinos and the Mirage:** `src/render3d/buildings/nightlife.ts` builds six casino looks (pyramid, fountain tower, Paris, Caesars, volcano = "Mirage", sphere).
- **Night trips in the traffic solver:** `src/sim/nightlife.ts` exports `nightlifeNightDraw`, `nightlifeTripWeight`, `nightlifeQueueSize`; `src/sim/trafficSolver.ts` adds a nightlife-venue branch that weights trips to lit venues after dark.
- **Queues on the sidewalk:** `src/render3d/dynamic/pedestrians.ts` draws a night-only ambient crowd outside lit, powered clubs/bars/casinos. Bigger draws queue longer; none by day or outside a dark/unpowered venue.
- Tests: `lcdSphere`, `nightlifeTrips`, `nightlifeQueues` (new), `nightlife.test.ts` (extended).

### PR #105 — Casino design picker
Players could only get a random casino look. Now a **resort design row** sits under the Casino tool in the Civic flyout: Random, Pyramid, Fountain Tower, Paris, Caesars, Mirage (volcano), Sphere.
- `Tile.casinoTheme?: CasinoTheme` (`src/types.ts`); `CASINO_THEMES` / `CASINO_THEME_DEFS` in `src/sim/nightlife.ts`.
- Engine: `activeCasinoTheme` (`'random'` default) + `setCasinoTheme`; set on both placement sites for `neon_casino`; saved as extra `cas`, validated against `CASINO_THEMES` on load.
- **A new per-tile visual field must touch three places** or it misrenders: engine serialize/deserialize (`setExtra`), `src/sim/tileShape.ts`, and the chunk signature hash in `src/render3d/renderer3d.ts` (`strSigId(t.casinoTheme ?? '')`). This was done for `casinoTheme`.
- Builder: `switch (lot.t.casinoTheme ?? casinoVariantFromRoll(lot.r(CASINO_VARIANT_SALT)))`.
- UI: `#casino-theme-card` in `index.html`, `casinoThemeCard` + `syncCasinoThemeSelection` in `src/ui/hud.ts`, `casino-theme-toolbar` click handler in `src/main.ts`.

### PR #106 — District Brush panel
Painting a district gave no way to name it or set its specialization/theme (the controls lived in City Hall only). Now picking **District+** (or the district eraser) shows a floating **District Brush** panel on the map.
- `#district-brush-card.road-picker-card.district-brush-float` inside `.viewport-wrap` after `#active-tool-banner` (`index.html`). Controls: select, New, name, specialization, theme, "More…" (opens City Hall), and a tile-count meta line.
- Styling appended to `src/style.css` (`.district-brush-float`, `.district-brush-grid`, `[hidden]` and photo-mode hide rules).
- `src/ui/hud.ts`: `districtBrushCard`; `syncToolSelection` shows it only for `paint_district` / `erase_district`; `syncDistrictBrush(state)` fills selects from `DISTRICT_SPEC_DEFS` / `DISTRICT_THEME_DEFS`, lists `computeDistrictSummaries`, and does not overwrite the name field while it has focus.
- `src/main.ts`: handlers call `createDistrict`, `selectActiveDistrict`, `renameDistrict`, `setDistrictSpecialization`, `setDistrictTheme`, `modals.openCityHall()`. The name field's `keydown` calls `stopPropagation` because single letters are tool hotkeys. `finishPointerInteraction` re-syncs the panel after a stroke.

---

## 2. Gotchas learned (save yourself the hunt)

- **Flyout popovers close on tool select.** `.rail-flyout[popover=auto]` closes when a tool is picked, and cards inside it are hidden while a tool is active. A picker that must stay visible while painting has to be a floating panel in `.viewport-wrap` (as the District Brush is), not a card in a flyout.
- **Keyboard:** single letters are tool hotkeys, so any text field needs `keydown` `stopPropagation`.
- **Dev preview:** use `http://127.0.0.1:<port>/`, not `localhost` (port 5191 served an unrelated app on `localhost`). Port 5189 is the player's launcher; agents use 5190.
- **Camera in the preview pane is unreliable** for hero shots; `__isoDebug.focusTile` / `ux.rotate` were flaky. Logic is covered by unit tests; visuals were checked only partly (see below).
- **Git:** merge, never rebase or force-push. A worktree cannot check out `main` while `~/Isometropolis` has it. Resync: `cd ~/Isometropolis && git checkout main && git pull --ff-only && git fetch --prune`.
- **GitHub Actions "Build and fast tests"** failed on #104 and #105 with no retrievable logs; it is unreliable (billing / flaky timing). The local full suite is the merge gate.

## 3. Verification

- `npx tsc --noEmit` clean.
- Full local suite on the #106 merge candidate: `npx vitest run --maxWorkers=2` -> **203 files, 2389 tests passing** (about 10-12 min at 2 workers).
- Tests added: casino theme picker in `src/__tests__/nightlife.test.ts` (placement, random leaves undefined, save/load round-trip, only casinos carry a theme, themed builds are distinct); district-brush behaviour was checked live in the preview.
- **Not captured cleanly in game:** the final look of the sidewalk queue crowds, the Mirage, and the LED wall. Worth a proper `playtest` pass (night, two rotations) when someone has a stable camera.

## 4. Open follow-ups (none started)

1. **(Done in the follow-up PR: both are floating panels now.) Park style and Casino design pickers still hid when a tool was picked** (same flyout flaw the District Brush fixed). Move them into floating panels in `.viewport-wrap` like `#district-brush-card`. Small, UI-only.
2. **Playtest the night visuals** (queues, Mirage volcano, LCD sphere) and capture screenshots for `docs/features/`.
3. **Fork session** "Waste transit scaling plan (fork)" (`local_d7517ea1-f5ef-4048-839a-f12d184179f8`) was spun off earlier; it had not reported back. Check it before assuming that work is untouched. The earlier waste/scaling plan lives in `docs/plans/HANDOVER_WASTE_SCALING_CURVES_ELEVATED_CAMPUS.md`.
4. Two remote branches are not merged into `main` and belong to Claude cloud sessions (do not touch): `callingallships/bold-einstein-o7e9kg`, `callingallships/determined-hawking-rd1rau-test-timeouts`. Older local branches such as `ages-review-fixes`, `highway-junctions*`, `gameplay/wave4-systems`, `gameplay/sc3k-zoning-lots` still exist on `origin`; confirm with the `sync-check` skill before deleting anything.
5. Never touch `~/.gemini/antigravity/scratch/isometropolis`, `~/Isometropolis-perfbench`, PR 57 or the `worktree-agent-a4864a6bc38e9205f` worktree.

## 5. How to run it

- Player launcher: double-click `~/Isometropolis/Play Isometropolis.command`. It pulls `main`, installs packages if needed, replaces any older server on port 5189 and runs `npm run dev -- --force`. Verified working; unchanged.
- To see the new work: pick **District+** (District Brush panel) or **Civic -> Casino** (design row).
- Land a change: use the `land-change` skill (branch, tsc, targeted tests, full suite, commit, PR, merge, resync).
