# Handoff: city events, venues, happiness, density demand, building effects

For the next agent. Read `CLAUDE.md` and `docs/HANDOFF.md` first (rules that bite: no dev servers or full test runs from
subagents, port 5190 for agents, never `git stash`, the lead commits). Work happens in the worktree
`.claude/worktrees/dazzling-cori-e6b342` on branch `goteamgo/supply-chain-logistics-e3b90c`. **Nothing here is
committed.** The user has not asked for a commit or PR yet; use the `land-change` skill only when they do.

## What the user asked for (in their words, condensed)

1. Fires, crime, police cars, fire engines, supply-problem fix-it cards (done earlier in the session; see
   `docs/features/` and the tests below).
2. City events (football, soccer, concerts, parades) that create their own issues and bottlenecks.
3. A modern stadium (SoFi / Allegiant style), arenas, a Met-style art gallery, a natural history museum, all affecting
   happiness and "wants".
4. Density demand: painted density is a ceiling (I = tier 1; II = tiers 1-2; III = tiers 1-3). Only III used to get
   built. Work out per-tier demand and the push and pull in high-density areas.
5. Fix the "not verified in game" list (football at the stadium, parade floats, supply card, water spray and suspect,
   density mix, performance).
6. Make mood count the other existing venues; parks, biodomes and hospitals should help mood, land value and appeal.
7. **Current, unfinished:** audit how *every* building affects appeal of the area (lot desirability), land value and the
   city appeal score, so everything is wired in and every building has some kind of effect.

## What exists now (all uncommitted; 72 changed paths)

| Area | Files | Doc / tests |
|---|---|---|
| Events sim | `src/sim/events.ts`, `src/sim/venueTypes.ts`, hooks in `engine.ts`, `tourism.ts` | `docs/features/city-events.md`, `cityEvents.test.ts` |
| Events visuals | `src/render3d/dynamic/eventFx.ts`, `eventFxLogic.ts`, hooks in `dynamic3d.ts`; UI `src/ui/eventsView.ts`, banner in `hud.ts`, section in `modals.ts` | `eventFx.test.ts` |
| New venues | `src/render3d/buildings/venues.ts` (stadium era>=4, arena, art museum, natural history museum), registry/landmarks/terrain3d/sprites/minimap/`index.html` toolbar (+3 buttons) | `venues.test.ts` |
| Happiness / wants | `src/sim/happiness.ts`, `src/ui/happinessView.ts` | `docs/features/happiness-wants.md`, `happiness.test.ts` |
| Density demand | `src/sim/densityDemand.ts`, `desirability.ts`, `civAi.ts` (`pickNewLotTier`, `tileTierRoll`) | `docs/features/market-desirability.md`, `densityDemand.test.ts`, `lotDesirability.test.ts` |
| Incidents | `src/sim/incidents.ts`, `src/render3d/dynamic/incidentFx.ts`, `incidentFxLogic.ts`, police `police_car_code3` archetype | `incidents.test.ts`, `incidentFx.test.ts` |
| Supply cards | `src/sim/supplyChain.ts`, `advisors.ts`, `src/ui/supplyChainView.ts` | `supplyProblems.test.ts` |

Debug handle: `window.__isoDebug.startCityEvent(kind, x, y)` and `startIncident('fire'|'crime', x, y, severity)` (localhost
only). An event needs a venue that is finished, powered and **road-connected**, or it never runs.

## How the three "neighbourhood" numbers work (read before changing anything)

- **Land value** (`tile.landValue`): per-tile, built in `src/sim/citySystems.ts`. `emitStructureStamps` (~line 2652) has a
  big `switch (st)`; each case calls `stampField(cx, cy, radius, lvBonusGrid | pollGrid | eduGrid | transitGrid, value)`.
  Land value = base + stamped bonus (capped 54) + ordinances, minus pollution * 0.55 and service debt. A building with no
  case there has **no** effect on land value.
- **Appeal of the area** = residential / commercial / industrial **lot desirability**, `src/sim/desirability.ts`
  (`scoreDesirability`, factors listed per lot). It reads land value, pollution, noise, crime, services, transit, jobs,
  mood, and (new) `amenity`, a saturating count of parks, biodomes, world tree and hospitals within 6 tiles.
- **City appeal score** (the HUD "Appeal NN/100"): `computeCityAttractiveness` in `civAi.ts` (~line 3450):
  `jobs*0.26 + sustenance*0.22 + utilities*0.20 + livability*0.20 + tax*0.12`. Livability uses health, average land
  value, education, transit, pollution, crime, plus (new) an amenity delta of +-6 from park and hospital access.
- **Mood** (`src/sim/happiness.ts`): nine needs. Infrastructure needs come from the city report (hospital access %, park
  access %, crime, traffic...). Culture and Entertainment use the venue table `VENUE_KINDS` (capacity, reach); the grid
  pass in `desirability.ts` (`VENUE_STRUCTURES`) decides which structures are reported as venues.

## Done this session (verified)

- Events, venues, happiness, density demand, incidents, supply cards: built and verified in the real game (football
  night game, concert fireworks, parade floats and pennants, fire engine and visible water arc, crime tape and beacon and
  suspect, police response, supply-problem card with "Show on map").
- Fixed: a burning building crossing 45% health changed its look without `markTileDirty` (`incidents.ts`), which broke
  `calendarDefault.showcase.test.ts`.
- Hardened `showcasePacing.showcase.test.ts` (200 ticks; war check still first 120) because a raid appearing depends on
  the RNG stream.
- Mood now counts: neon casino, jazz club, izakaya alley, rooftop bar, karaoke tower, night market, pool hall, card room
  (fun) and cathedral, university (culture). Parks, biodomes and hospitals already counted through access percentages.
- Parks / biodomes / hospitals: hospital land-value stamp raised to +18 radius 4; new lot-desirability factor "Parks &
  hospital nearby" (up to +7); livability appeal +-6. Tests added in `lotDesirability.test.ts` and `happiness.test.ts`.
- Performance: new systems cost under 0.03 ms per tick each; render ~2.7 ms with a parade and incident on screen. The
  world tick is ~53 ms in the showcase, mostly pre-existing.

## Verification status when this doc was written

- `npx tsc --noEmit`: clean.
- Last complete full-suite run (before the amenity and venue-count changes): 215 files, 2606 tests, exit 0.
- A second full run (`/private/tmp/.../scratchpad/full2.log`, after the amenity changes) was in progress. **Re-run
  `npx tsc --noEmit && npm run build && npm test` yourself before trusting anything**; read the exit code, not a piped
  `grep` (an earlier piped run hid the summary).

## THE UNFINISHED TASK: wire every building into land value, appeal and mood

An empirical audit exists: `tools/audit/buildingEffects.audit.ts` (instructions in its header, ~40 s). It places each
structure alone beside a 10x10 block of houses and prints the change in land value, pollution, education, transit, lot
desirability, city appeal and mood needs. The result before any wiring is saved in
`docs/handoff/building-effects-audit-before.tsv`. Ignore the constant -4 in the education column.

**Buildings with no land value, pollution, education or transit effect (the gaps):**

| Group | Structures | Suggested effect (tune and test) |
|---|---|---|
| Bad neighbours | `nuclear_plant` | land value about -18 radius 5, pollution about +8 radius 3 |
| | `water_treatment` | land value -4 radius 3, pollution +4 radius 2 |
| | `wind_turbine`, `solar_farm`, `substation` | small land value penalty (-2 to -4, radius 2-3): noise or land use |
| | `lumber_camp`, `dock`, `cargo_seaport`, `barracks`, `transit_depot` | small penalty (-2 to -10 for the seaport, radius 2-4); the seaport already pollutes |
| Good neighbours | `train_station` +6 r3, `metro_station` +8 r3 | accessibility; check why metro and train give 0 transit coverage (it may key off `hasSubwayStation` or a bus-stop flag instead of the structure) |
| | `farm` +2 r2, `water_tower` +3 r3, `water_well` / `water_pump` +2 r2 | small |
| Left alone on purpose | `wall`, `gate`, `watchtower`, `sea_fort`, rail pieces, `apartment`, `townhouse` | apartments and townhouses would shift land value across every city (house and villa are +8 r2); only change with a balance check |

Add the cases before `default:` in `emitStructureStamps`. Remember `stampField` radii go through `scaleStampRadius`.

**Appeal score and mood:**

- Add a small mood nudge to the city appeal score (planned: `+-4` from `getLastCivTone(ctx, civId).mood`, as
  `clamp(round((mood - 50) * 0.08), -4, 4)`), so culture and entertainment venues reach the HUD appeal number. Beware
  circularity: mood is derived each tick from the city report; use the noted tone, not a fresh computation.
- Decide whether `school`, `shrine`, `library` and civic buildings should register more strongly in mood (school feeds
  jobs only; shrine is too minor; library already counts as culture).
- Optionally turn the audit into a permanent regression test: "every placeable structure either changes land value,
  pollution, education, transit, appeal or a mood need, or is on a short, commented allow-list".

After wiring, re-run the audit, compare to the "before" TSV, then check balance in the showcase (land value drives tier
choice in `densityDemand.ts` and `civAi.ts`: a wide land value shift moves the tier I/II/III mix). Update
`docs/features/market-desirability.md` and `happiness-wants.md`, and the HUD tooltips if a number changes meaning.

## Known risks and loose ends

- **Tier III balance:** a rich-land block still ends up III-heavy (the density agent re-strengthened III to pass
  `simulation.test.ts` and `showcasePacing`). Mixes appear when conditions differ. Tune `densityDemand.ts` if the user
  complains.
- **Mood without venues:** about -16 before the venue-count fixes; re-measure.
- **Dispatch range:** police and fire only dispatch from stations within 44 tiles (`DISPATCH_RANGE` in `incidents.ts`).
  Crimes at the map edge go unanswered and time out. By design, but the showcase has only two police stations.
- **RNG fragility:** several showcase tests depend on the RNG stream (`showcasePacing` raid timing, the density tests).
  Any change that consumes `ctx.rng()` differently can flip them; prefer deterministic hashes (`tileTierRoll`).
- **Render dirty flags:** any sim code that changes a field in `tileSig` (`renderer3d.ts`: structure, zoneDensity,
  buildProgress, hp below 45%, onFire, powered ...) must call `ctx.markTileDirty?.(x, y)`; `calendarDefault.showcase`
  catches misses.
- **Not seen in game:** crowds streaming along roads near the stadium, the suspect being led away (arrest animation), a
  before/after frame-time baseline.
- **Preview browser quirk:** requestAnimationFrame is throttled in the preview pane, so step the sim by hand
  (`s.stepWorldTick()`, `s.stepRealtime(dt)`) and then screenshot. Page reloads restore the autosave.
- Do not touch `~/.gemini/antigravity/scratch/isometropolis`, `~/Isometropolis-perfbench`, or push `callingallships/*`.

## Commands

```bash
npx tsc --noEmit
npx vitest run src/__tests__/happiness.test.ts src/__tests__/lotDesirability.test.ts   # fast, targeted
npx vitest run src/__tests__/densityDemand.test.ts --testTimeout=60000                  # heavy
npm run build
npm test                                                                                # ~11 min, main session only
```

Commit message rule (from `CLAUDE.md`): say what the player sees change, not which functions moved. End commits with the
`Co-Authored-By` line the session gives you.
