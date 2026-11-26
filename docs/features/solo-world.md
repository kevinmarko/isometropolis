# Solo worlds (no rival civilizations)

For pure city building: a new world with only your civilization, no computer players.

## How to use

World / Save → **Generate New World**: untick **⚔️ Rival civilizations (computer players) on the maps below**, then pick
a map. The choice is remembered while the page is open. It applies to the four generated maps. The SimCity 3000
showcase and the scenarios are hand-made with their rivals and are unaffected.

Barbarian raids are not civilizations: they follow the **Raids** switch under World → 🌿 Crises (see
crisis-toggles.md). Turn that off too for a fully peaceful game.

## How it works

- `new WorldState(preset, seed, false, { rivals: false })` (`WorldOptions` in src/sim/engine.ts) keeps only the
  player's civ (id 1, Solaris) from `createInitialCivs` and clears its relations. `populateStarterWorlds` builds only
  that civ's starting town.
- Saves need no new field: the civs array is saved as is, so a solo world reloads solo.
- The victory tracks already handle zero rivals: Grand Alliance and Supreme Dominion need at least one rival, so they
  can't be won by default. Wonder and Sacred Enlightenment work as usual.
- The HUD hides the Azurea / Sylvan realm buttons when those civs don't exist (`syncCivSelection` in hud.ts), and
  `setChosenCiv` already refuses a civ that isn't in the world.

## Verification

- `src/__tests__/soloWorld.test.ts` (fast): one civ, every claimed tile is the player's, 30 ticks with realtime
  steps, save/load, and the default world still has 3 civs.
- By hand when added: all four presets as solo worlds ran 300 ticks with realtime steps, a save/load and 20 more
  ticks with no error. In the browser (Vite + Playwright): the checkbox is ticked by default, unticking it and picking
  Pantheon Valley gives a world with only Solaris, the other realm buttons are hidden, and there are no page errors.
