# Isometropolis

A SimCity-style isometric city builder with a 3D renderer. TypeScript, Vite, three@0.170 (WebGL2), vitest. No backend.
`docs/HANDOFF.md` is the long-form handoff (renderer internals, test notes, status log). Read it before touching
rendering or performance. This file is the short version plus the rules that bite.

## Commands

```bash
npm run dev                     # vite on :5189 (the PLAYER's game; see "Dev servers")
npx tsc --noEmit                # type-check (noUnusedLocals/Parameters are errors)
npx vitest run <file>           # one test file (60 s per test; TEST_TIMEOUT_MS raises it)
npm run test:fast               # skips HEAVY_TESTS (vitest.config.ts)
npm test                        # full suite, 30-40 min on a 4-core cloud container (2026-12-23)
npm run build                   # tsc + vite build
npm run check                   # build (tsc + vite) then the full suite: the pre-merge check
```

Before merging: `npm run check` (`tsc --noEmit && vite build`, then the full suite). Testing is local; GitHub Actions
runs only by hand and is not a merge gate.

## Layout

- `src/sim/` - the simulation, no DOM. `engine.ts` (`WorldState`, the tick loop, save/load), `citySystems.ts` (per-tick
  city evaluation: coverage, utilities, economy), `civAi.ts` (AI civs and fleet spawning), `units.ts` (every unit's
  per-frame behaviour), `supplyChain.ts` (freight / stockouts), `trafficSolver.ts`, `incidents.ts` (fires and crimes),
  `constants.ts` (structure and tool definitions, balance numbers).
- `src/types.ts` - shared types (`Tile`, `UnitAgent`, `WorldContext`, `CityIncident`, ...).
- `src/render3d/` - the three.js renderer: chunked merged-geometry buildings/terrain (`buildings/`, `roads/`,
  `terrain3d.ts`), moving things in `dynamic/` (traffic, people, transit, vehicles), `fx/` and `postfx/`.
- `src/render/` - legacy 2D helpers still used for the minimap, overlays, picking math.
- `src/ui/` - HUD (`hud.ts`), dialogs (`modals.ts`), UX tooling, tour.
- `src/__tests__/` - vitest suites. `tools/` - capture, perf and e2e scripts. `docs/` - features, plans, perf notes.
- `.claude/skills/` - project skills; use them (see below).

## How the sim runs

- Two clocks. `WorldState.stepWorldTick()` is the macro tick (1.35 s at 1x): economy, growth, coverage, incidents.
  `stepRealtime(dt)` runs every frame: unit movement, weather, incident dispatch. Put per-frame work in the latter only
  if it must animate; keep the former cheap by scanning slices of the map, not all 65k tiles.
- Tick-based rules count `ctx.totalTicks`; anything measured in years uses the pace clock (`paceYear`), not `ctx.year`
  (`calendarClockGuard.test.ts` enforces this).
- Crisis systems (power, water, supply, raids, AI wars, disasters) have player toggles; gate new random hazards with
  `isCrisisEnabled(ctx, ...)` (`docs/features/crisis-toggles.md`).
- Service coverage (fire, police, ...) is `tile.fireCoverage` / `safetyCoverage` plus a strength 0..100 from
  `getServiceStrength` (`serviceCapacity.ts`). Use the strength, not just the flag.
- Fire engines and police cars are `UnitRole`s dispatched by `sim/incidents.ts`; `CityIncident` records live in
  `WorldState.incidents` (transient, not saved) and the renderer reads them.

## Conventions

- Tests assert behaviour, so new sim logic gets a test in `src/__tests__/`. A file that runs over ~8 s goes in
  `HEAVY_TESTS` in `vitest.config.ts`. Keep a single synchronous test well under 60 s (see HANDOFF "Verify").
- Rendering: keep the vertex-colour, merged-batch / instancing approach. Do not add per-object meshes per building,
  flame or person. Respect the LOD ranges (`detail()` / `farOnly()` in `kit.ts`) and the perf budget test.
- Do not reintroduce music (removed on purpose).
- A road changes type only when the player draws another type over it (brush or corridor drag replaces it in place).
  Nothing may do that by itself: a quick fix only picks the tool, and computer-run civs only widen, by raising `level`.
  A highway drawn across a street bridges over it; drawn along it, it replaces it (`roadTypeStays.test.ts`).
- A new building type has a checklist: use the `add-building` skill (and `docs/guides/adding-a-building.md`).
- Add player-visible text in plain language: say what is wrong and what to build, not the internal variable.
- Commit messages say what the player sees change, not which functions moved.

## Dev servers and browsers

- Port **5189 belongs to the player** (their "Play Isometropolis" launcher). Agents use port **5190**
  (`isometropolis-agent` in `.claude/launch.json`).
- Subagents never start dev servers and never run the full test suite. The main session does both.
- `window.__isoDebug` (localhost only) is the test handle: `getState()`, `focusTile(x, y, zoom)`, `loadShowcase()`,
  `startIncident('fire' | 'crime', x, y, severity)`, `startCityEvent(kind, x, y)`, `freezeTime`, `shotMode`. Use the `playtest` skill to look at a
  change in the real game.

## Skills in `.claude/skills/`

| Skill | Use when |
|---|---|
| `playtest` | A gameplay, UI or rendering change must be seen working in the built-in browser. |
| `add-building` | Adding or redesigning a placeable building. |
| `add-unit-role` | Adding a vehicle, ship or other moving unit (a new `UnitRole`). |
| `add-save-field` | New state that must survive save/load, a migration, or a schema bump. |
| `add-crisis-or-event` | A new random hazard, crisis toggle, or city event kind. |
| `write-handover` | End of a wave: handover doc, Status log line, feature doc. |
| `add-3d-overlay` | Adding a data overlay drawn in 3D (coverage rings, heatmaps). |
| `art-review` | Visual review of captures. |
| `perf-profile` | Frame time or sim cost regressions. |
| `land-change` | A change is done: branch, tests, commit, PR, merge, resync. |
| `sync-check` | Is the local checkout / Gemini's checkout in sync with GitHub main? |

## Working with agents and worktrees

- Work usually happens in a git worktree under `.claude/worktrees/`. Run commands from it, never `cd` to the main
  checkout. Never use bare `git stash`; the stash stack is shared across worktrees.
- Several agents may run at once. Each owns a disjoint set of files named in its brief and must not run
  `git checkout` / `reset` / `stash` or commit; the lead commits. Put shared type changes in `src/types.ts` first,
  before splitting work, so agents build against one contract.
- Good splits: sim vs. render vs. UI panel (e.g. incidents sim / flame and vehicle visuals / City Hall panel).
- Do not touch `~/.gemini/antigravity/scratch/isometropolis` (Gemini's checkout) or `~/Isometropolis-perfbench`, and
  do not push to `callingallships/*` branches (see `land-change`).
