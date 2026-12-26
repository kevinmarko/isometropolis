# Endgame loops, rival diplomacy and the 22 building-pack buildings

Merged in PR #216. Read this before adding a building, scenario or event so nothing is built twice.

## What the player sees

- **World's Fair and Continental City Games** (`src/sim/worldsFairGames.ts`): a four-stage civic spectacle (`bid_prep` > `buildout` > `main_event` > `legacy`). Venue readiness is scored from Convention Center, Embassy, Botanical Conservatory, Stadium / Arena, Aquatics Center, Ski Resort, Broadcast Tower and transit. It ends with Bronze / Silver / Gold awards, a charter buff, mayor approval and the `worlds_fair:hosted` completion that the World's Fair Boom scenario waits for. Definitions: `CIVIC_SPECTACLE_DEFS` (`worlds_fair`, `city_games`). Saved on the world as `activeCivicSpectacle` / `completedCivicSpectacles`.
- **Three scenarios** (`src/sim/scenarios.ts`): `alpine_ski_boom`, `zero_car_transit_city`, `storm_surge_survival`.
- **Rival diplomacy** (`src/sim/diplomacy.ts`, `src/sim/regionalMegaprojects.ts`): joint megaprojects, tourism rivalry campaigns (`launchTourismRivalryCampaign`, 45 gold + 15 faith, 8 ticks) and trade embargoes (`togglePlayerTradeEmbargo`).
- **Calmer movement and minutes-long events:** vehicles, walkers, boats and trucks move more slowly. City events now last about 2.5 to 3 minutes at 1x (`ANNOUNCE_TICKS` 18, `ARRIVE_TICKS` 22, `EGRESS_TICKS` 18, live phase 52 / 68 / 76 ticks, venue cooldown 64 + up to 32). A tick is 1.35 s at 1x. Tests that wait for an event need ~135 ticks, and a long loop should set `civ.autoBuild = false` or the town builds around the test.

## The 22 buildings (all in `STRUCTURE_DEFS`, each with a `civ_<id>` tool)

| Pack | Ids |
|---|---|
| Healthcare and emergency | `neighborhood_clinic`, `medical_research_center`, `emergency_ops_center`, `fire_aviation_base`, `police_hq` |
| Alpine and winter | `ski_resort`, `thermal_spa`, `hilltop_observatory` |
| Civic media, diplomacy, expo | `broadcast_tower`, `embassy`, `convention_center` |
| Countryside food | `vineyard`, `orchard`, `fishery_cannery`, `vertical_farm` |
| Age III coast and power | `desalination_plant`, `tidal_surge_barrier`, `fusion_reactor` |
| Everyday culture | `cinema`, `aquatics_center`, `public_bathhouse`, `botanical_conservatory` (the farmers' hall is part of this one, not a separate id) |

Counters and bonuses live in `CivStructureCounts` (`clinics`, `medResearchCenters`, `observatoryLoreBonus`, `packFoodBonus`, `packHealthBonus`, `packTourismGoldBonus`) in `civAi.ts`. Tourism weights and synergies (ski resort + gondola + Winter, convention center + business / hotels, observatory by elevation) are in `tourism.ts`.

## Rival AI adoption (`src/sim/aiPackBuilds.ts`)

- Computer rivals autonomously build all 22 pack structures via `stepAiPackBuild` (called right after `stepAiLeisureBuild` in `civAi.ts`).
- Runs on a staggered per-civ cadence (`everyTicks: 12`) starting at Age II (`civ.era >= 2`, `civ.population >= 42`, mirroring `stepAiLeisureBuild` so early Age I town expansion is never starved), caps unfinished pack builds at 2, respects safe resource reserves (`reserveGold: 300`, `reserveWood: 45`, `reserveStone: 45` plus town charter savings), uses zero `ctx.rng()` draws (pure positional tie-breaking), and mirrors player placement rules (elevation 2 uplands for `ski_resort` / `hilltop_observatory`, water intake / shore edge for `fishery_cannery` / `desalination_plant` / `tidal_surge_barrier`, never overwrites zones, deposits, fish shoals, ruins, historic tiles, waterfalls or setpieces).
- During war, rivals limit pack construction to emergency and coastal-defense structures (`neighborhood_clinic`, `emergency_ops_center`, `police_hq`, `fire_aviation_base`, `tidal_surge_barrier`).
- Tests: `src/__tests__/aiPackBuilds.test.ts`.

## Rules learned while landing it

- `cleanupRedundantRoadBlobs` never removes a road tile carrying a bus stop, subway station, manual stop or transit-line route.
- `assessVenueAccess` (events) counts `hasSubwayStation` tiles as stations.
- In the news ticker `good` headlines rank above `info`, so relic exhibitions are not pushed out by a long event.
- Tests: `newBuildingPacks.test.ts`, `endgameLoopsAndDiplomacy.test.ts`; many older tests had step counts or timeouts raised for the slower movement.

## Not done

- **Visual QA (2026-12-26, Chrome Metal on `:5190`, `feat/player-tools-camera-ux`):** Stamped and visually inspected a representative cluster (`ski_resort`, `hilltop_observatory`, `broadcast_tower`, `convention_center`, `vertical_farm`, `fusion_reactor`, `botanical_conservatory`, `aquatics_center`, `desalination_plant`, `tidal_surge_barrier`) in day (`0.40`) and night (`0.94`). All pieces grounded cleanly with expected emissive night accents, zero floating geometry, and zero console errors. A full interactive playtest of multi-stage World's Fair progression and rival AI pacing remains optional follow-up.
