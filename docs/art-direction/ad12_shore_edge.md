# ad12: the shore edge (cream-white sawtooth)

Branch `art/shore` (worktree `ad-shore`), started from main `2e3e43e`. Look only: no sim, save or water-tile change.

## What was wrong

Land and water tiles meet on a tile staircase. The depth the water shader paints with is a blurred distance to the
shore, so its zero line runs smoothly through the middle of the steps. The inner corner of every step therefore lay on
the land side of that line: water at depth about 0, where the shader is solid foam (`foamCore`). On a diagonal coast that
is one cream triangle per tile.

Proof: with the original code and one extra shader line painting water with `vDepth < 0.02` magenta, the inland tips of
the teeth at `zig` turned magenta and nothing else in the view did. (A first try with `< 0.005` showed nothing: the blurred deep-water
bonus in `waterDepthAt` leaves 0.010 to 0.019 there.) The ground is not involved. The drawn ground is at y 0 along these
edges; the y -0.14 measured earlier is the foot of the shore wall, not a dipping bank.

## What changed

| File | Change |
|---|---|
| `water/shoreLine.ts` (new) | Finds the inner corner of each shore step (`collectShoreChamfers`) and cuts it off with a straight chord between the step's outer corners, up to 3 tiles long (`CHAMFER_MAX`). `shoreTrimmer` gives the depth correction. |
| `terrain3d.ts` | Draws ground (y 0, the land's own vertex colours) over the cut-off triangle with a beach-style lip to the water. Covered step walls take the ground colour, and a narrow strip 0.006 below the joint (`SHORE_JOINT_*`) stops foam showing through sub-pixel gaps as a white hairline. Shore pebbles move to the new edge. |
| `water3d.ts` | Shallow depth is measured from the drawn line: full correction to 0.5 tiles out, none from 1.6. The shader text is unchanged, so the cache key stays `iso-water-v11`. |

A corner is only cut where the three land tiles around it are natural ground at the waterline, the water has nothing
built on it, and the far side is open water. Quays, roads, piers, canals and one-tile rivers keep their edges. On a
straight coast the correction is zero.

`terrainSurfaceHeightAt` already returns 0 on those water tiles, so the drawn ground still matches the sampler.

## Known limits

- A chord can cross a chunk border (up to `CHAMFER_MAX` = 3 tiles), so a long step no longer leaves a square inlet at
  `zig` near tile (159, 153) or a pale wedge in `wide` (checked before and after at both, plus two more bays). What decides
  a chunk's ground is therefore every tile within `CHAMFER_REACH` (5) of it: `chunkSignatures.ts` hashes that ring, including
  whether each tile is still natural ground (zone, road, deck, tunnel, lava), so building on the land beside a step rebuilds
  the neighbour whose cut it removes. Before this the ring was 3 tiles and ignored land, so zoning land 2 tiles outside a
  chunk left a stale cut (`shoreLine.test.ts` fails on the old code).
- The covered triangles are still water to the game: the player cannot build there, and a boat could cross one.
- Very jagged coasts read as straight facets, in keeping with the low-poly look, not as curves.

- The last tweak (strip width at its pointed end, to remove a 2 px remnant of the hairline at the pool near (182, 61))
  was made after the final capture: covered by tests, not seen in an image.

## Left alone

Foam, shelf, reef and wave shader; beach profile and bluffs; quays and rip-rap; wakes; flood water.

## Tests

New `src/__tests__/shoreLine.test.ts`: corner cover and winding, no rock wall under it, the joint closed from below, depth against the new line, two-
and three-tile steps, straight coast unchanged, one-tile river stays open, built shore untouched, no seam between tiles.
