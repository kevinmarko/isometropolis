# Terrain combat

The land now changes who wins a fight. Height, forests, bridges and narrow passes all move the numbers, and the game
tells you when one of them is helping or hurting a unit. All the numbers live in `src/sim/war/terrainCombatConfig.ts`.

## The rules

**High ground.** Height is the difference in elevation between the attacker and its target (0 to 4 levels).
- Shooters (archer, ranger, mage, siege, warship, airship) standing higher than their target get +1 tile of range per
  level of difference, up to +2.
- Every unit hits 15% harder per level of difference, up to 2 levels (so +15% or +30%).
- Attacking uphill costs 15% of the attack (-15%).
- Swords and spears get no extra range from height, only the attack bonus.

**Forest cover.** A defender standing in a forest takes 25% less damage from shooters. Melee attackers ignore it:
forest stops arrows, not swords.

**Bridges.** A defender standing on a bridge takes 25% more damage. Bridges are exposed.

**Narrow passes (chokepoints).** A land tile scores higher the fewer open land tiles are around it (of its 8
neighbours). A unit with a hold order on a tile scoring 0.6 or more takes 20% less damage. Only holding earns it.

**Getting through the land (speed).**
- Cavalry and paladins in a forest move at 60% speed; siege engines at 50%.
- Any land unit stepping up one level of height moves at 85% speed.
- Siege engines on a road move 15% faster.

The modifiers multiply: a held archer in a forest on a narrow pass takes 0.75 x 0.8 = 40% less damage.

## Where you see it

- **Tile inspector, "Terrain Effects" row.** Click a tile with a soldier-type unit standing within a tile and a half of
  it. The row appears under "Living Nearby", only when something applies, and describes the first such unit. Example:
  "On high ground: +30% attack, +2 range · In cover: takes 25% less damage · Slowed by forest".
  What is compared (so the numbers are honest, not made up):
  - *Defence lines* ("In cover", "Exposed on a bridge"): this tile as the defender's ground, hit by a shooter standing
    at the same height. A hold order on the unit counts for the narrow-pass bonus.
  - *Attack line* ("On high ground"): the unit standing on this tile attacking bare, flat land at normal ground level (elevation 1), so a hill one level up shows
    +15% attack and +1 range, and a two-level height +30% and +2 range. It never shows "Attacking uphill" here, because that depends on a real target.
  - *Speed line*: a step that starts and ends on this tile, so forest and road show; the uphill step penalty needs a
    real step and does not show.
  - A slow of 60% or worse reads "Slowed by forest"; a milder slow reads "Slowed on steep ground".
- **Defense overlay.** A data overlay (toggle added with the other overlays) tints your land: high ground green,
  forest teal, narrow passes amber, so you can see where to station troops before a fight.

## How the AI uses it

- Defending civs pick the best tile within 4 tiles of their muster point, scoring height (0.5), narrow pass (0.3) and,
  for shooters, forest (0.2).
- AI cavalry avoids forest when a route at most 30% longer exists.
- Invasions choose the approach whose edge has the lowest total defensive score for the defender.

## Terraforming

Narrow-pass scores are cached per 16x16 chunk. Raising or lowering the land with the terraform brush marks the touched
chunks dirty, and placing or removing a structure does the same, so the cache forgets those chunks and the next fight
sees the new shape. Dig a ditch or raise a hill and the passes and the Defense overlay change with it.

## Tests

`src/__tests__/terrainCombatTips.test.ts` covers the wording (exact strings, rounding, no variable names, no NaN) and
how the inspector row is built.
