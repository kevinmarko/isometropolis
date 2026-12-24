# Deeper city systems and better player tools: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development. Each task's exact files,
> signatures and test names are in the area specs listed under **Spec**. Read your task there before writing code.

**Goal:** fix what is broken in eleven existing features, then make their choices matter and their tools pleasant.

**Architecture:** no new systems. Everything on the request list already exists in some form, so each task changes the
module that owns the feature. New UI behaviour goes into small new modules (`toolPalette.ts`, `routeQueryPanel.ts`,
`timelapsePlayer.ts` and so on) so five people can work without colliding in `hud.ts`, `modals.ts` and `main.ts`.

**Tech stack:** TypeScript, Vite, three 0.170, vitest. No backend.

**Spec:** the five area specs in `2026-12-23-sim-depth-and-player-tools/`:

| Spec | Covers | Task IDs |
|---|---|---|
| [01-climate-and-supply](2026-12-23-sim-depth-and-player-tools/01-climate-and-supply.md) | sea level, storms, climate diplomacy, supply chains, coal and oil | CL1-CL5, S1-S7 |
| [02-politics-and-miracles](2026-12-23-sim-depth-and-player-tools/02-politics-and-miracles.md) | mayor elections, Patron miracles, spectacles | M1-M8 |
| [03-city-services-and-ruins](2026-12-23-sim-depth-and-player-tools/03-city-services-and-ruins.md) | deathcare, homelessness, ruins and museums | D1-D5, H1-H4, R1-R5 |
| [04-studios-and-aerial](2026-12-23-sim-depth-and-player-tools/04-studios-and-aerial.md) | coaster designer, blueprints, Master Plan, aerial transit | CST1-CST6, BP1-BP7, AER1-AER4 |
| [05-player-tools](2026-12-23-sim-depth-and-player-tools/05-player-tools.md) | command palette, shortcuts, route query, follow-cam, catalog, timelapse | U1-U12 |

## What the request assumed, and what the code says

| Area | State on `main` (684caa3) | What the work really is |
|---|---|---|
| Mayor elections | Built | Two pledges are free wins; elections are easy to miss |
| Deathcare | Built | Hidden burials; yearly figures 8 times too low; no upgrades |
| Homelessness | Built | Advice cannot be followed; rents steer camps only with painted districts |
| Sea level and climate | Built | Sea rises far too fast; hurricanes land on the capital, even inland |
| Miracles and spectacles | Built | Spectacles earn more than they cost |
| Supply chains | Partly built | Goods cross water with no bridge; reserved coal drains on load |
| Ruins and museums | Built | Zoning over ruins hands out a free relic |
| Aerial transit | Mostly built | Line removal is instant and cannot be undone |
| Coaster designer extras | Missing | Track frames also flip trains upside down today |
| Blueprints and Master Plan | Mostly missing | Staging changes road width and direction; the library can delete entries |
| Palette, shortcuts, route query, follow-cam, polish | Partly or missing | Timelapse resets every year; catalog shows the wrong age |

## Global constraints

- `npx tsc --noEmit` is clean (`noUnusedLocals` and `noUnusedParameters` are errors).
- New sim logic gets a test in `src/__tests__/`. A file that runs over about 8 s goes in `HEAVY_TESTS`.
- The macro tick (1.35 s at 1x) scans slices of the map, never all 65k tiles.
- Tick rules use `ctx.totalTicks`. Year rules use the pace clock (`paceYear`), never `ctx.year`.
- A new random hazard is gated by `isCrisisEnabled(ctx, ...)`.
- A road keeps the type it was built as. Rendering keeps merged batches and instancing. No music.
- New saved state is optional with a default on load, and follows the `add-save-field` skill.
- Player-visible text is plain: say what is wrong and what to build.
- Commit messages say what the player sees change.

## Review focus

1. **An old save** loads and behaves as before: no stockpile, sea level or cabin bill jumps (S1, CL2, M3, AER1, BP3).
2. **Save then load** gives the same city: same coal, same landfall, same freight links (S1, CL3, S3).
3. **A very large city** does not get a visibly slower tick (S3, S4, R3).
4. **Blocked, full or newer browser storage** deletes nothing and says so plainly (BP2, CST5, U3).
5. **Shared files** (`engine.ts`, `civAi.ts`, `hud.ts`, `main.ts`, `modals.ts`): each has exactly one owner per wave,
   and the lead type-checks the whole tree once all agents are done.

## How the five agents work

- **Models.** Four build agents run Sonnet at extra-high effort. Opus is used for the two hardest tasks only: **CST1**
  (3D frame transport through loops) in wave 1 and **S3** (freight connectivity across five movement layers) in wave 2.
  A Sonnet agent that gets stuck consults Opus as an advisor.
- **One checkout, separate files.** The agents share one checkout, so each owns a disjoint set of files named in its
  brief (the `CLAUDE.md` rule). Shared fields go into `src/types.ts` before the split. Where a task spills into another
  agent's file, the brief says who writes that part. The table's "Agent" letter groups work by feature; the briefs
  regroup it by file.
- Agents write the failing test first, run only their own test files, and never commit, start dev servers or run the
  full suite.

### Gate for every wave

1. `npx tsc --noEmit`, then the wave's test files.
2. Playtest anything visible in the real game (`playtest` skill, port 5190).
3. `npm run check` (about an hour in the cloud container). Re-run known slow timeouts alone before calling it red.
4. `/engineering:code-review` at xhigh effort. Fix the real findings and re-run what they touched.
5. One PR per wave. Merge pinned to the tested commit; if `main` moved, merge it in and re-run first.

## Wave 1: fix what is broken

No game-design choices in this wave. Every item is a confirmed fault.

| ID | What the player gets | Main files | Agent | Size |
|---|---|---|---|---|
| S1 | Reserved coal is burned once per tick, not on every click or load | `businessEcosystem.ts`, `citySystems.ts`, `coalDisplay.ts` | A | S |
| S2 | Warehouses with no road give no bonus | `supplyChain.ts`, `supplyChainView.ts` | A | S |
| CL4 | A Carbon Tariff pays what the panel says | `diplomacy.ts`, `civAi.ts`, `modals.ts` | A | S |
| D1 | No hidden burials in large cemeteries | `deathcare.ts`, `units.ts`, `civAi.ts` | B | S |
| D3 | City Hall shows the true yearly figures | `deathcare.ts`, `hud.ts`, `modals.ts` | B | S |
| D5 | The Fix button offers road, power or water | `civAi.ts`, `engine.ts` | B | S |
| H1 | Tents do not stay on land you lose | `civAi.ts`, `warfare.ts` | B | S |
| H3 | Homelessness advice you can follow | `homelessness.ts`, `hud.ts` | B | S |
| M1 | Miracle hover price matches the charge; rain keeps beaches | `pantheon.ts`, `elements.ts`, `engine.ts`, `waterfront.ts` | C | S |
| M7 | Patron text is true and Tier III is announced | `constants.ts`, `pantheon.ts`, `engine.ts`, `civAi.ts` | C | S |
| U2 | Palette arrow keys; no clicks through Photo Mode; no dead keys | new `toolPalette.ts`, `hud.ts`, `index.html` | C | M |
| U7a | Follow-cam Next stays in your city (civ filter part of U7) | `followCam.ts` | C | S |
| U9a | The Architecture Catalog shows the right age (label part of U9) | `architectureCatalog.ts` | C | S |
| BP1 | Master Plan bar is one row; Clear asks twice; odd saves load | `style.css`, `main.ts`, `draftPlan.ts` | D | S |
| BP2 | The blueprint library never deletes what it cannot read | `blueprintPanel.ts`, `main.ts` | D | S |
| CST3 | The coaster designer obeys ages and shows the price | `engine.ts`, `coasterDesignerModal.ts` | D | S |
| AER1 | Removing a line asks, can be undone, never re-charges cabins (new save field) | `engine.ts`, `types.ts`, `modals.ts` | D | M |
| AER2 | A storm anywhere on the cable holds the cars | `aerialTransit.ts` | D | S |
| U1 | Timelapse keeps the year you are watching | new `timelapsePlayer.ts`, `hud.ts` | D | S |
| CST1 | Coaster trains no longer flip or twist | `ridePaths.ts` | E (Opus) | M |

## Wave 2: make the choices matter

Starts after PR #212 (Pride venues) is in `main`, because it edits many of the same files. Uses the choices below.

| ID | What the player gets | Agent | Size |
|---|---|---|---|
| CL1 | Big polluters emit more; the panel names the causes | A | M |
| CL2 | The sea rises over decades, not minutes (new save field) | A | M |
| CL3 | Hurricanes land on your coast, with time to choose | A | M |
| M2 | Election pledges that must be earned | B | M |
| M3 | Elections you notice and can answer (new save field) | B | M |
| M5 | Mandate perks do what they say | B | S |
| M6 | Challengers you can see off | B | S |
| M4 | Spectacles stop printing money (new save field) | C | M |
| D2 | Rival towns replace full cemeteries | C | S |
| D4 | Upgradeable cemetery, crematorium and shelter; 1,200 base plots | C | M |
| H2 | Camps follow local rents without districts | C | S |
| R1 | Zoning and growth leave unexplored ruins alone | D | M |
| R3 | A list of ruins with a jump button | D | S |
| R5 | See both relics before a swap | D | M |
| R4 | Blockbuster exhibitions lift tourism and mood | D | M |
| S3 | Goods only travel where freight can go | E (Opus) | L |
| S4 | Nearest buyers served first (after S3) | D | M |
| S5 | "Who is waiting for goods?" with jump and fix (after S3; ships with it) | D | M |

## Wave 3: creative studios

| ID | What the player gets | Agent | Size |
|---|---|---|---|
| CST2, CST4, CST5, CST6 | Real hill speeds, tiltable preview, saved coasters, front-seat ride cam | A | M each, CST4 S |
| BP3, BP4, BP7 | A staged blueprint stays exact, uses the rotating ghost, and a plan can be saved | B | M, S, S-M |
| BP5, BP6 | Thumbnails, search, export one, and a drawer of staged pieces (after BP3) | C | M each |
| AER3, AER4, S6, S7 | Steady cabin speed, "Manage line", reserve oil feeds the refinery, export contracts need a port | D | S, S, S, M |
| CL5 | Rivals offer, refuse, break and answer climate deals | E | L |

## Wave 4: player tools

| ID | What the player gets | Agent | Size |
|---|---|---|---|
| U3, U4, U5 | Cost and key badges, Recent Tools, search everything, a `?` shortcuts sheet | A | M each |
| U6 | Clickable Route Query rows and category chips | B | M |
| U7, U8 | Follow-cam Prev, filters, zoom and photo; Ride Line from City Hall | C | M each |
| U9, U10, U11 | Catalog hints and Arm Tool, landfill Jump, water pipe button, card actions | D | M, S, S |
| U12, M8, R2, H4 | Live lot preview, Solar Inspiration cooldown, ruins lost to bulldozers, crisis by share | E | M, S, S, S |

## Choices that change how the game feels

The build uses the recommendation in each row (the project coordinator's call on 2026-12-23; Kevin can change any
of them). Keep each one a named constant or a single branch so it is easy to change.

| Choice | Recommendation | Task |
|---|---|---|
| Sea pace | King tides near year 20 (about 40 minutes), damage near year 35; old saves above 30 cm restart at 30 | CL2 |
| Hurricane warning | About 16 seconds, no forced pause | CL3 |
| Must goods have a real connection? | Yes, even though some cities lose bonuses | S3, S5 |
| Can spectacles make money? | No; the fee grows with the city | M4 |
| Must pledges demand improvement? | Yes | M2 |
| How loud are elections? | A toast and a button, never a dialog that opens itself | M3 |
| Miracle cooldown | Solar Inspiration only, about 11 seconds | M8 |
| Building over unexplored ruins | The relic is lost, with a warning | R1, R2 |
| Cemetery life | 1,200 base plots, upgrades, and empty it before bulldozing | D4 |
| Homelessness crisis | By share of population (4% or more) | H4 |
| Do hearses really carry the dead? | No, they stay scenery | none |
| Where is the ride cam? | In the designer preview, not the city | CST6 |
| G readout | A smoothed thrill value, not raw track physics | CST6 |
| Removing an aerial line | Ask; keep stations by default; no refund | AER1 |
| A staged blueprint | One exact piece | BP3 |
| The `?` key | Opens shortcuts; `/` keeps Route Query | U5 |
| Clicking a route row | Flies to the other end, keeps the first building selected | U6 |
| Lot design preview | Live on the real lot, free until you accept | U12 |
| Follow-cam Next | Your city by default, with an "All cities" switch | U7 |

The area specs say task D4 upgrades capacity; the 1,200 base plots and the "empty it first" rule above are added to
D4 by this plan. Test: `a level-1 cemetery holds 1,200`, `a used cemetery cannot be bulldozed until transferred or
consecrated`.
