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

## Cost (measured 2026-12-27, showcase city)

Triangle counts below are from `perfBudget.test.ts` after merging `main` (`d9645c59`) and trimming close-view helper
overhead (`fenceOpen`, `car`, `hvac`, `pitchedRoof`, `farmhouse`, `jewelBoxBank`, `walled_stone_bank`). Timing figures
are from the earlier cloud-container run before those trims.

| | Before (`5961e68`) | After (merged + trimmed) |
|---|---|---|
| Near triangles, walls / roofs / props (`solid`) | 312.5k | 363.7k (limit raised 340k to 400k) |
| Near triangles, metal | 58.6k | 66.0k (limit 70k) |
| Near triangles, whole scene | 3,844k | 3,902.8k (limit 5,400k) |
| Far triangles, whole scene | 1,108k | 1,107.9k |
| Whole-map chunk build (`abCompare`, 6 passes, pre-trim cloud) | 4,348 ms | 4,517 ms (+3.9%) |
| Building step inside it (pre-trim cloud) | 155 ms | 286 ms |
| Densest chunk (#119), best of 5 (pre-trim cloud) | 97 ms | 149 ms |

The last row is the one a player can feel. Background rebuilds are split into slices over several frames, but the
rebuild right after the player's own edit is done in one go, so an edit in the densest downtown paused about 50 ms
longer in the cloud container. A profile of the three slowest chunks put about 37% of the building step in the
world-style dressing (`signature.ts`).

**Real-GPU check (Apple M5 Max, Metal, `high` `msaa/4`, 1440×900 @2x):**

- `npm run perf:bench -- --port 4174`: static `on` frame medians `closeup` **2.20 ms** (p95 3.10), `downtown` **2.10 ms** (p95 3.30), `coast` **3.20 ms** (p95 4.20), `night` **2.60 ms** (p95 3.80), `wide` **3.90 ms** (p95 4.80), `wide04` **5.10 ms** (p95 5.71). 0 console warnings, 0 page errors, 0 MSAA fallback.
- `node tools/artReview.mjs --dpr 2 --metrics --freeze --base origin/main --shots closeup,wide,night`: 0 draw-call increase across all three views (`127` / `189` / `158`). `wide` `0.0%` triangle delta (`404,482`), `closeup` `+6.8%` triangles (`616,223 → 658,400`, sharpness `+4.2%`), `night` `+6.3%` triangles (`676,157 → 718,692`, sharpness `+1.2%`).

## Known limits

- The changes are subtle at normal play zoom; most are on backs, sides and yards.
- Not rendered at all: the waterfront changes, the gondola and funicular.
- A swing or washing line at a lot's far edge can read as if it were on the roof (it is on the ground).
- Open fences are still solid in the far view, so they may pop at the switch distance.
- Some designs grew more than the 25-40% aim.
