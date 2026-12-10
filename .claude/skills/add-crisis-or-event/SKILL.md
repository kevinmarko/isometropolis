---
name: add-crisis-or-event
description: Add a new random hazard, crisis, disaster or city event to Isometropolis so it is switchable off, fair, visible to the player and tested. Use whenever the user asks for a new disaster, hazard, plague, riot, outbreak, strike, blackout-style problem, festival, parade, concert, game or any "something that can go wrong (or right) in the city", a new Crises toggle, a new `CityEventKind`, or a new Gazette headline for a happening - even if they only describe the story.
---

# Add a crisis or city event

Read `docs/features/crisis-toggles.md` (toggles) and `docs/features/city-events.md` (events) first. A hazard that has no switch, no warning, no remedy or no test does not ship. Pick the path:

- **Hazard / crisis** (bad luck the player may switch off): section A.
- **City event** (scheduled happening with a crowd, phases and issues, like a game or parade): section B.
- Both end with sections C to F.

## A. A random hazard or crisis

1. **Reuse a toggle if one fits.** `CrisisKind` (`src/types.ts`): `powerGrid | waterPressure | supplyChain | raids | aiWars | disasters`. Plague, storms, floods, blight, fires and council crises all sit under `disasters`. Add a new kind only for a genuinely separate family a player would want off alone.
2. **Gate where it is produced**, not where it is displayed: `if (!isCrisisEnabled(ctx, 'disasters')) return;` (`src/sim/crisisSettings.ts`) placed before any `ctx.rng()` call, so with defaults the sim and saves stay byte-identical. Examples: `stepNaturalStormsTick` (`disasters.ts`), `scanForNewIncidents` (`incidents.ts`, `firesOn`), `evaluateReactiveCouncilCrisis` (`factions.ts`), `evaluateUtilityPeakCrises` (`gridCrises.ts`).
3. **Off must remove the penalty, the warning and the headline.** Gate the effect (gold, stock, health, land value, livability) and the `chronicle` line, and the `newsTicker.ts` headline (see the `isCrisisEnabled(ctx, 'disasters')` checks near `hazardReport`). Applies to every civ if AI rivals suffer it too. Anything already running when the player turns the switch off must stand down: extend `WorldState.setCrisisSettings` (`src/sim/engine.ts`, near line 1517), like plague timers and pending Council dilemmas.
4. **New `CrisisKind` only:** add it to the `CrisisKind` union and `CrisisSettings` (`src/types.ts`), `CRISIS_KINDS`, `CRISIS_DEFS` (label and plain-language one-line summary) and `createDefaultCrisisSettings` (`crisisSettings.ts`; `normalizeCrisisSettings` is generic, so old saves load with it on). The World modal rows and the "n of N disabled" note are generated from `CRISIS_KINDS` (`renderWorld`, `src/ui/modals.ts`), but its hand-written "Crises off - relaxed mode. No blackouts, ..." sentence needs the new crisis named. Update the doc table in `crisis-toggles.md`.
5. **Where to run it.** Macro-tick rules go in `stepWorldTick` (`engine.ts`, the chain `stepElementsTick`, `stepCivilizationsTick`, `stepIncidentsTick`, `stepEventsTick`...) or inside the system that owns it. Frame-by-frame movement (a responder driving, a fade) goes in `stepRealtime` only. Never scan all 65k tiles per tick: walk a slice of rows (`SCAN_ROWS_PER_TICK` in `incidents.ts`), read an existing per-civ report (`hazardReport`, `neighborhoodReport`) or an owned-tile list, and check cheap gates (cooldown, cap, era, grace) before any scan.
6. **Randomness and time.** Roll with a hash of tick and position (`eventHash` in `events.ts`, `stormRoll` in `disasters.ts`) or `ctx.rng` after the gate. Count in `ctx.totalTicks` (cooldowns, durations, grace like `NATURAL_STORM_GRACE_TICKS`). Anything in years or a date label uses `paceYear` / `ticksUntilPaceYear` / `formatGameDate` from `src/sim/calendar.ts`, never `ctx.year` / `ctx.month` (`calendarClockGuard.test.ts` fails the build otherwise; tests run with equal clocks so only this guard catches it).
7. **Saved or transient?** Per-tile or per-civ state that must survive a reload (a `plagueTimer`, a civ field) goes in the save: snapshot and packed `serialize` / `deserialize` in `engine.ts`, with old saves loading to a sane default. `WorldState.incidents` and `ctx.events` are transient (not saved; the renderer reads them), so anything you cannot recover next tick must not live only there. Say in the PR which you chose.

## B. A new city event kind

1. Add the kind to `CityEventKind` (`src/types.ts`) and `EVENT_KIND_INFO` (icon, label; `src/sim/events.ts`). Venue events reuse the saved schedule in `civ.tourism.activeEventSurges`; parade and exhibition style events are transient and rebuilt or lost on load (a known gap, note it).
2. Scheduling lives in `stepEventsTick` (cheap gates first, then `scanCivic`), phases in `advanceVenueEvent` / `advanceTransient` (`announced`, `arriving`, `live`, `egress`, `done`). Respect `MAX_BIG_EVENTS`, `VENUE_COOLDOWN_TICKS` and the pop gates.
3. Make it matter: crowd from `planAttendance`, problems from `computeEventIssues` (each `CityEventIssue` needs a plain `title` and a `fix` that names a building), payout from `eventPayout`. The master crisis switch caps the road surge and suppresses issues and crime incidents (`roadSurgeCap`); keep that behaviour.
4. Add the Gazette line: `generateCityHeadlines` in `src/sim/newsTicker.ts` (active events get reserved ticker slots; there is **no** pop-up banner, `eventBannerDismiss.test.ts` forbids one), chronicle lines through `ctx.addChronicle(text, severity, {x, y})`, the venue inspector text in `src/ui/eventsView.ts` (`venueEventDetailHtml`, `renderEvents` for City Hall > Events).

## C. Make it visible

- Fires and crimes: extend `CityIncident` / `IncidentKind` (`src/types.ts`), `src/sim/incidents.ts` (`startIncident`, `stepIncidentsTick`, `stepIncidentsRealtime`), dispatched responders are `UnitRole`s; visuals in `src/render3d/dynamic/incidentFx.ts` with pure logic in `incidentFxLogic.ts`.
- Events: `src/render3d/dynamic/eventFx.ts` with logic in `eventFxLogic.ts`.
- Rules from `CLAUDE.md`: vertex-colour, instanced or merged batches, no per-flame or per-person meshes, respect `detail()` / `farOnly()`, keep the layer free when nothing is near the camera.
- A tile-level hazard also needs a map cue or inspector line (`src/ui/hud.ts` building inspector, e.g. `protectionStatus`).

## D. Balance: fair means answerable

- **Frequency:** a grace period at the start (`INCIDENT_WARMUP_TICKS`, `NATURAL_STORM_GRACE_TICKS`), a per-kind cooldown, and a hard cap on simultaneous instances (`MAX_ACTIVE_FIRES`). Aim for a few per hour of play, never a stream.
- **Severity:** start small and let neglect make it worse (fires grow 1 to 3 while unattended). No instant wipe-outs, no loss of a whole save to one roll.
- **Agency:** there must be a building, tool or policy that prevents or contains it (Fire Station, Police Precinct, Hospital, seawall, Parking Garage, Metro station), scaled with `getServiceStrength` (`serviceCapacity.ts`) not just the coverage flag. Covered buildings should be clearly safer than uncovered ones.
- **Recovery:** it ends by itself or by player action, leaves nothing stuck (a ruin, a timer, a closed road), and the player is told when it is over.
- **Era and population gates:** do not hit a hamlet with a metropolis problem.

## E. Player-facing text

Plain language: say what is wrong, where, and what to build. Good: "Gridlock as 18,000 fans leave Grand Stadium. Build a Metro or Train station within 7 tiles." Bad: "trafficPain 0.62". No internal names, no jargon. Warnings go out the moment the problem appears; a result line when it ends.

## F. Tests and playtest

Tests assert behaviour in `src/__tests__/`; time them, and add a file to `HEAVY_TESTS` in `vitest.config.ts` if it exceeds about 8 s. Extend, don't duplicate:

- `crisisToggles.test.ts` (heavy): a probe showing the hazard fires with everything on, vanishes with the master off and with only its toggle off, stands down on switch-off, and the defaults hash stays equal to settings-omitted. New `CrisisKind`: add it to the per-kind loops and the save and undo round trips.
- `cityEvents.test.ts` (heavy): phases, attendance, issues only when under-served, cooldown and cap, determinism, saving mid-event. `eventBannerDismiss.test.ts` and `eventFx.test.ts` for ticker and visuals.
- `incidents.test.ts`, `incidentFx.test.ts`, `cascadingDisasters.test.ts` for incident, FX and disaster mechanics.
- Plus: determinism (same seed and ticks, same outcome), a save and load round trip for anything persistent, and `calendarClockGuard.test.ts` must stay green.

In-game check (use the `playtest` skill; agents use port 5190, never 5189; the main session starts servers). With the showcase city loaded: `D = window.__isoDebug; D.loadShowcase(); D.focusTile(x, y, zoom)`, then `D.startIncident('fire' | 'crime', x, y, severity)` on a building, or `D.startCityEvent('football_game' | 'soccer_match' | 'concert' | 'parade' | 'exhibition', x, y)` on a venue (parade: a road tile; exhibition: a museum). `D.getState().setCrisisSettings({ disasters: false })` shows it stand down. Use `D.freezeTime(sec)` and `D.shotMode()` for clean screenshots. A new kind needs a new `__isoDebug` starter next to these in `src/main.ts` (about line 4540, localhost only).

## Common mistakes

- Gating the headline but not the penalty (or the reverse), so a "relaxed" player still loses gold.
- A `ctx.rng()` call before the `isCrisisEnabled` gate, which changes every old save's sim.
- Reading `ctx.year` for "after N years", or putting a hazard on a full-map scan each tick.
- Storing only in `ctx.incidents` / `ctx.events` and expecting it to survive a reload.
- A problem with no remedy, or a warning that names a variable instead of a building.
- Reintroducing a floating event banner, per-object meshes for effects, or music.
- Forgetting the docs: update `crisis-toggles.md` or `city-events.md` in the same change.
