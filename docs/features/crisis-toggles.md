# Crisis toggles ("relaxed mode")

The player asked for a way to switch off the crisis systems. Every crisis now has its own switch, and one master
switch overrides them all. The switches live in **World → 🌿 Crises** (`renderWorld` in `src/ui/modals.ts`), under
the warfare pacing buttons.

## Model

- `WorldState.crisisSettings: CrisisSettings` (type in `src/types.ts`; helpers in `src/sim/crisisSettings.ts`).
- Fields: `enabled` (master) plus `powerGrid`, `waterPressure`, `supplyChain`, `raids`, `aiWars` and `disasters`.
- Defaults: everything on, which is the old behaviour. `normalizeCrisisSettings()` treats a missing or malformed
  value as on, so only an explicit `false` turns a flag off.
- `isCrisisEnabled(ctx, kind)` returns true when the master switch is on and that flag is on. A ctx with no settings
  counts as on, so pure helpers called with partial contexts (tests, the City Hall fallback) keep working.
- Change the settings with `WorldState.setCrisisSettings(patch)`. It applies the change at once (see "Switching
  off") and re-evaluates city systems, so the penalties lift this tick.

## What each switch gates

The gates sit where each crisis is produced, so a crisis that is off loses its penalties as well as its warnings.
Grid, water and supply gates apply to **every civ**, so AI rivals are not secretly penalised while the player isn't.

| Switch | Gated in | When off |
|---|---|---|
| `powerGrid` | `evaluateUtilityPeakCrises` (`gridCrises.ts`) | `gridStatus` stays `nominal`. No brownouts or blackouts, `industrialOutputMult` = 1, `residentialHealthDelta` = 0, and the civAi livability drag is 0. Emergency Peaking never spins up, so there is no fuel bill. `powerLoadPct` is still reported. |
| `waterPressure` | same function, water section | Always `pressurized` with 0 low-pressure buildings, so there is no livability drag. |
| `supplyChain` | `SupplyChainScratch.evaluate` (`supplyChain.ts`), `newsTicker.ts` | No commercial stockouts, so no −28 retail stock or −8 land value. District stockouts are off too. `spatialSupplyMult` = 1 + the logistics-hub bonus (1.00–1.18), never below 1. Stockout headlines are suppressed, even from a stale report. |
| `raids` | `stepInvasionsTick` (`warfare.ts`), `stepScoutAndTensionTick` (`worldTension.ts`) | Works like Peaceful City-Builder pacing, but for auto-raids only. No scout alerts or auto-spawned invasions, and a pending alert stands down. Trials started from the Miracles panel (`triggerInvasion`) still work, and so does the World Tension meter. |
| `aiWars` | `considerDeclaration` (`aiRivalry.ts`); vassal war-joining in `subjugateVassal` / `stepVassalTributeTick` (`warfare.ts`) | AI civs never pick the player as a war target, and an AI vassal does not join its suzerain's war against the player. AI-vs-AI wars and wars the player declares are unchanged. |
| `disasters` | `stepCivilizationsTick` (`civAi.ts`), `evaluateReactiveCouncilCrisis` (`factions.ts`), `telegraphedDisasters.ts`, `evacuation.ts` | No random plague from waste build-up, no overcrowding blight and no plague spread. Lingering plague clears. No reactive Council Crises, no telegraphed tornado/tsunami/hurricane/earthquake/blizzard/heatwave events, and any active Evacuation Order stands down. Milestone dilemmas (World's Fair and so on) still appear. |

I checked other candidates and left them alone because they are not random:

- **Fires and lava** come only from miracles (meteor, volcano, lightning), their spread, and combat.
- **Weather** cells are spawned only by miracles.
- **Coverage shortfalls**, meaning buildings with no power, water or road, are base city-building and not a crisis.
  The "Lack Power" / "Dry" advisor notes stay.

## Switching off

`setCrisisSettings` acts at once on anything that turns off:

- **raids:** a pending Scout Warning stands down. An invasion that is already active is left to finish, because the
  sim cannot tell an auto-raid apart from a Miracles-panel trial.
- **aiWars:** every war an AI declared on the player ends as a normal treaty (`endAiWarsOnPlayer` →
  `makeAiPeace`, with the usual truce and a chronicle line). I chose this as the simplest sensible option: offering
  peace would leave the player in a war they have just said they don't want. Wars the player declared stay
  (the AI's war record has `aggressor: false`). A war that an AI vassal joined against the player is also recorded
  as `aggressor: false`, so it stays too, but no new one can start.
- **disasters:** plague timers clear and any pending Council Crisis dilemma is dropped.

Every change adds a chronicle line, regenerates the Gazette and re-renders.

## Persistence

- `toSnapshot` / `restoreFromSnapshot` and the packed `serialize` / `deserialize` format both carry `crisisSettings`.
  Packed loads go through `restoreFromSnapshot`, so both formats share one normaliser.
- Old saves have no field and load with everything on.
- Undo and redo keep the current settings, the same way they already keep `autoBuild`, because the settings are a
  player preference and not world history.
- A new world or scenario starts with the defaults.

## UI

The World modal has a "🌿 Crises" section:

- a master **On/Off** button;
- six rows, each with a label, a one-line summary and an **On/Off** button (`primary-btn` / `secondary-btn`, the
  same style as the pacing buttons);
- a status note: "All crises on (default).", "Some crises off — n of 6 disabled." or "Crises off — relaxed mode.".

When the master switch is off the six rows are dimmed but still clickable, so the player can set up a mix before
turning the master switch back on. All text goes through `esc()`, and the listeners are attached with
`querySelectorAll(...).forEach`, the same way as the rest of the file. There is no HUD indicator yet (it was
optional).

## Determinism

With the defaults, every gate is a boolean that is true and short-circuits before any RNG call, so the sim runs
exactly as before. I checked this: a 60-tick showcase run hashes the same (sha256 of the packed save without the new
field, `f164e8c2…`) on f1caf19 and on this branch. The test suite compares defaults against settings omitted, so it
does not depend on a stored hash.

## Tests

`src/__tests__/crisisToggles.test.ts` (21 tests, ~40 s, listed in `HEAVY_TESTS`):

- **Probes, one per crisis:** a pure overloaded-grid and dry-city utility report, a 16×16 map with a market cut off
  from its farm and factory, a high-tension raid world, an AI army at full tension against the player, and 120
  waste-choked houses plus a commuter revolt.
  - With everything on, all six crises fire.
  - With the master switch off, none fires.
  - With exactly one toggle off, only that crisis disappears (one test per toggle).
- **Detail checks:** grid off (×1 industry, 0 health, no peaking fuel, load % kept), supply off (stock and land value
  untouched, multiplier ≥ 1, no headline), raids off (alert stands down, tension meter works), AI wars off (AI-vs-AI
  still declares, and an AI war on the player ends when the toggle goes off while the player's own war stays), and
  disasters off (plague and a pending crisis are cleared).
- **Save/load:** snapshot and packed round-trips, an old save loads with everything on, and undo keeps the settings.
- **Showcase, master off, 120 ticks:** run with mythic-trials pacing and the substations, aqueducts, granaries and
  domes stripped. Every civ stays nominal and pressurized, with no stockouts, scout alerts, invasions, AI war on the
  player, plague or Council Crisis. A control at the end shows that the same city does brown out or lose pressure
  once crises are back on.
- **Defaults:** a 60-tick showcase run with default settings is byte-identical to one with the settings omitted.
- **Gameplay with crises off:** a meteor miracle and a Miracles-panel trial still work, and a war the player declares
  persists.
- **UI:** the World modal renders the section, and the master and per-crisis buttons flip the settings.
