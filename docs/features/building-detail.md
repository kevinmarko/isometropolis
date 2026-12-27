# Building detail pass (more to see up close)

Why: the player asked to "put more detail and design into the buildings that we already have". No new building types,
designs, gameplay or saved fields. Design: `docs/superpowers/specs/2026-12-26-building-detail-design.md`.

## What the player sees

Everything here shows only in the close view. The far view is drawn exactly as before.

- **Shared parts, on every design that uses them** (`buildings/kit.ts`): window sills and sloped lintels, some glazing
  bars and shutters, framed doors with steps, back doors, drainpipes, scalloped awnings, balcony brackets, roof ridge
  and eave lines, open post-and-rail fences, more shape in cars, benches and lamp posts.
- **Homes and shops** (`modular`, `archetypes`, `commerceVariants`, `shopVariants`, `sc3kVariants`): street-side
  gables, rear yards, rear loading bays.
- **Civic buildings, landmarks and wonders:** drill yards, police shields, red crosses, statues, banners, planting.
- **Industry, utilities and farms:** side and back doors and windows, fences, working yards.
- **Catalog, real-world and expansion designs:** window and door trim, walls dressed on the back and sides, small
  objects in yards (`catalog/resTrim.ts`, `catalog/civicTrim.ts`, `realWorld/wallDressing.ts`).
- **Nightlife, businesses, parks and venues:** back doors, windows, yard goods, seating (`tradeDressing.ts`).
- **World-style districts:** yard life, roof fittings, dormers and wall details in each district's manner
  (`world/signature.ts` `dressEntry`, which looks at what a builder drew and fills the empty roof, wall and yard).

## Rules to keep

- A wall surface added by a shared helper must not sit on a plane designs already use. Many designs run stripes 0.007
  off the wall, so the drainpipe in `kit.ts` stands at 0.0085 (it flickered at 0.0069).
- New trim goes in `detail()` / `nearOnly`, so the far view and its cost stay put.
- Trim chosen by looking at what a builder drew must treat a floodlit wall (glow under 0.12) as a plain wall, or the
  building changes when the lights come on.

## Cost (measured 2026-12-27, cloud container, showcase city)

Triangle and time figures were taken before four later fixes (a removed water-tank finial among them); the
difference is a few triangles per tank.

| | Before (`5961e68`) | After |
|---|---|---|
| Near triangles, walls / roofs / props (`solid`) | 312.5k | 365.7k (limit raised 340k to 400k) |
| Near triangles, metal | 58.6k | 66.1k (limit 70k) |
| Near triangles, whole scene | 3,844k | 3,905k (limit 5,400k) |
| Far triangles, whole scene | 1,108k | 1,108k |
| Whole-map chunk build (`abCompare`, 6 passes) | 4,348 ms | 4,517 ms (+3.9%) |
| Building step inside it | 155 ms | 286 ms |
| Densest chunk (#119), best of 5 | 97 ms | 149 ms |

The last row is the one a player can feel. Background rebuilds are split into slices over several frames, but the
rebuild right after the player's own edit is done in one go, so an edit in the densest downtown pauses about 50 ms
longer in this container. A profile of the three slowest chunks put about 37% of the building step in the world-style
dressing (`signature.ts`). Frame time was not measured (needs a real GPU: `npm run perf:bench`).

## Known limits

- The changes are subtle at normal play zoom; most are on backs, sides and yards.
- Not rendered at all: the waterfront changes, the gondola and funicular. Night was not checked for every family.
- A swing or washing line at a lot's far edge can read as if it were on the roof (it is on the ground).
- Open fences are still solid in the far view, so they may pop at the switch distance.
- Some designs grew more than the 25-40% aim (farms in eras 3 and 4: 539 to 932 triangles).
- `walled_stone_bank` 4x4 is at 11,994 of its 12,000 triangle limit.
