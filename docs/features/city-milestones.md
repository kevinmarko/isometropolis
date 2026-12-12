# City milestones

Fourteen one-time goals for the player's city, each paying a reward. List and thresholds: `MILESTONES` in
`src/sim/milestones.ts` (checked at the end of every macro tick for the chosen civ; fire and police cover every
5th tick). Earned goals are saved per civ (`Civilization.milestones`: id -> pace year). A city that already meets
goals when first checked is credited without a reward. UI: banner (`src/ui/milestoneBanner.ts`), City Hall section
(`src/ui/milestonesView.ts`). Tests: `milestones.test.ts`, `milestoneView*.test.ts`.

Open: Faith rewards are often lost because Faith caps at 500; 10,000 residents has not been shown reachable.
