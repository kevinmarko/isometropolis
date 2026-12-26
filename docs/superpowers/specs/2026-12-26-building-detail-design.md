# Building detail wave: design (2026-12-26)

## Request

"With a team of 10 agents, and remember to use the skills. Let's put more detail and design into the buildings that
we already have."

## Intent

Existing buildings should reward zooming in: they should read as built things, not coloured boxes. No new structure
types, no new designs, no gameplay or save changes.

The lead made the calls below without waiting for approval, because the request was a direct order to start. Anything
here can be changed or reverted before merge.

## What was found (2026-12-26)

- The catalog holds 2,714 designs. Redrawing them one by one is not possible, so the shared drawing helpers carry most
  of the change (`pitchedRoof` 752 calls, `windowedBlock` 787, `parapet` 427, `lampPost` 798).
- Contact sheets (`tools/designSheet.mjs`) show: windows as flat squares with no frame or sill; blank side and back
  walls; plain single-colour flat roofs; pitched roofs with no ridge or eave line; sparse catalog houses (350-400
  triangles) in empty yards.
- Whole-showcase triangles before the wave: solid 312.5k (cap 340k), emissive 35.0k, glass 44.8k (cap 55k),
  metal 58.6k (cap 70k); total near 3,844k (cap 5,400k), far 1,108k.

## Approaches considered

1. **Shared helpers only.** Cheapest and most even, but every building gets the same trim and the hero families
   (civic, landmarks, industry) gain nothing of their own.
2. **Per-design hand passes only.** Most character, but reaches a few hundred of 2,714 designs.
3. **Both (chosen).** Two agents upgrade the shared helpers, eight take one family each.

## Rules

- All new geometry is near-only (`detail()`), so the far view and its cost do not change.
- Per design, near triangles grow by about 25-40% (sparse designs under 600 triangles may roughly double).
- Scene caps for `solid` and `metal` near may be raised to fit, with a note in `perfBudget.test.ts`. The total cap
  stays at 5,400k.
- Vertex colours and merged batches only; deterministic from the lot; dark when unpowered; no shared face planes.

## Teams

| # | Owns |
|---|---|
| 1 | `kit.ts`: windows, walls, doors, awnings |
| 2 | `kit.ts`: roofs, chimneys, rooftop plant, street props |
| 3 | `world/**`, `worldStyles.ts`, `worldSkyscrapers.ts` |
| 4 | base homes and commerce (`modular`, `archetypes`, home / shop / sc3k / commerce variants) |
| 5 | civic, landmarks, wonders |
| 6 | industry, extraction, utilities, transport yards, farms |
| 7 | nightlife, businesses, parks, venues, waterfront |
| 8 | `realWorld/**` and the residential / commercial / industrial expansion packs |
| 9 | `catalog/**` homes and commerce |
| 10 | `catalog/**` civic, industry and venues |

Each agent works in its own git worktree; the lead merges, runs `npm run check`, and captures before / after.
