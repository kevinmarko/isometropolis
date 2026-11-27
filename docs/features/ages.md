# Ages

The game has three ages (`EraId = 1 | 2 | 3`, defined in `ERA_DEFS`, `src/sim/constants.ts`).

| Age | Name | Lore / Pop to reach | Was (five-age system) |
| --- | --- | --- | --- |
| I | Dawn | start | I Dawn Tribes |
| II | Kingdoms | 120 / 16 | II Classical Antiquity, III Medieval Kingdom |
| III | Metropolis | 400 / 36 | IV Modern Metropolis, V Astral Pantheon |

Everything that used to unlock in an old age unlocks in the new age that contains it, so all
structures, road styles, bridges, tools, deals and mega-wonders stay reachable. Wonder Victory
needs Age III.

## Where ages show up

- **Gates**: `minEra` on structures, road styles, bridge kinds, deals and mega-wonders, plus
  `SPECIAL_TOOL_MIN_ERA` in `smartTools.ts`.
- **Balance**: formulas that scale with age (HP, housing, yields, unit stats, tension, mercenary
  prices) go through `eraWeight(age)`, which weighs Age I/II/III as 1/3/4, the old medieval and
  modern steps the numbers were tuned for. Power plant output is a per-age table in
  `gridCrises.ts` (57 / 185 / 521 MW).
- **AI build ladders**: Age II covers two old ages, so `isLateKingdoms(civ)` (Age II with 22+
  people, or Age III) picks apartments, factories and emporia over townhouses, warehouses and
  markets.
- **Looks**: the art still covers five looks (tribal, classical, medieval, modern, astral).
  Renderers draw a `StyleEra` from `src/render/styleEra.ts`: Age II quarters (6×6 tiles) mix
  classical and medieval, Age III is modern with roughly one astral quarter in four. Units pick
  their look by id the same way.

## Saves

Snapshots from `schemaRevision` 8 store the three ages. Older saves stored five; on load
`migrateLegacyEra` maps civ, unit and tile ages I→I, II–III→II, IV–V→III.
