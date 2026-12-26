# City milestones

Fourteen one-time goals for the player's city, each paying a reward. List and thresholds: `MILESTONES` in
`src/sim/milestones.ts` (checked at the end of every macro tick for the chosen civ; fire and police cover every
5th tick). Earned goals are saved per civ (`Civilization.milestones`: id -> pace year). A city that already meets
goals when first checked is credited without a reward (and its earned milestones still expand `maxFaith`).
UI: banner (`src/ui/milestoneBanner.ts`), City Hall section (`src/ui/milestonesView.ts`), HUD Faith bar (`src/ui/hud.ts`).
Tests: `milestones.test.ts`, `faithMilestones.test.ts`, `milestoneView.test.ts`, `milestoneViewBanner.test.ts`.

## Dynamic `maxFaith` scaling (500 → 1,500)

`computeMaxFaith(ctx)` / `computeMaxFaithBreakdown(ctx)` in `src/sim/milestones.ts` (re-exported from `src/sim/engine.ts`)
deterministically scales the player's Faith cap between `500` and `1,500`:

- **Base**: `500` (a brand-new Age I city with 0 milestones and 0 sacred landmarks starts at `500`).
- **Age bonus** (up to `+500`): `+250` per Age beyond Age I (Age I: `+0`, Age II: `+250`, Age III: `+500`).
- **Milestone bonus** (up to `+350`): `+25` per earned city milestone across all 14 milestones.
- **Sacred & civic landmarks** (up to `+150`): completed (`buildProgress >= 80`, primary tile only) player-owned
  `shrine` (`+15`), `campus_chapel` (`+20`), `war_memorial` (`+15`), `mayors_manor` (`+15`), `cathedral` (`+35`),
  `wonder` (`+50`), and Mega-Wonders (`solar_colossus`, `poseidon_harbor`, `titan_foundry`, `world_tree_sanctum`, `+50` each).

`WorldState.syncMaxFaith()` refreshes `maxFaith` on world creation, each macro tick, era advance (`grantEpiphany` and
natural era progression), milestone awards (before paying the reward), and save load (`serialization.ts` recomputes
missing or stale legacy `maxFaith` while preserving any saved overflow `faith > maxFaith`).

## Soft Faith overflow (`grantFaithWithOverflow`)

`WorldState.grantFaithWithOverflow(amount, reason?)` awards milestone (and future City Arc) Faith without losing excess
when the pool is already full:

1. Fills `faith` up to `maxFaith` (`addedToPool`).
2. Preserves any remaining excess above `maxFaith` in a soft-overflow reservoir up to `maxFaith + 500` (`overflowGranted`).
3. Passive Faith regeneration (`WorldState.addFaith` during macro ticks) stops adding once `faith >= maxFaith` and never
   clobbers or truncates soft-overflow Faith down to `maxFaith`. Spending Faith (`spendFaith`) draws down overflow
   naturally; passive regen resumes once `faith < maxFaith`.
4. UI display: the HUD Faith chip renders `640/500 (+140)` with an overcharged bar state (`data-overflow="true"`), the
   milestone banner appends a preserved-overflow line (`data-faith-overflow="true"`), and City Hall shows the earned
   milestone Faith cap bonus.

## Verified 10,000-resident milestone path (`great_metropolis`)

`Ten Thousand Strong` (10,000 residents; reward `+5,000 Gold, +250 Faith, +500 Lore`) is verified reachable in
`src/__tests__/faithMilestones.test.ts` through real macro ticks (`stepWorldTick()`):

- **Housing**: Age III Lv 4 `apartment` tiles hold `58` residents each (`22 + (eraWeight(3)-1)*4 + 3*8`), and each
  finished, powered 4×4 `eco_arcology` (unlocked at Age III, pop ≥ 2,500, 24-tile spacing) adds `1,200` homes, `300`
  jobs, hydroponic food, `40 MW` solar-glass power, clean air, and a transit podium. Four Eco-Arcologies (`4,800` homes)
  plus ~100 serviced Lv 4 apartments (`5,800` homes) — or ~180 Lv 4 apartments alone — comfortably exceed `10,600`
  housing capacity on less than 1% of the 256×256 map.
- **Sustenance & services**: 10,000 residents consume `(10,000 - 24) * 0.045 ≈ 449` Food/tick; ~28–32 Age III Lv 4 farms
  (`18.4` Food/tick each) plus granaries sustain a net food surplus. Pairing residential blocks with nuclear/solar power,
  water treatment, plasma gasifiers, fire/police stations, hospitals, universities, parks, offices/emporiums, and transit
  lines maintains healthy desirability so `projectedGrowth` fills naturally past 10,000 residents and triggers
  `great_metropolis`.
