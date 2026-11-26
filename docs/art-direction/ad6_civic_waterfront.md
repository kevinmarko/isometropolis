# AD6: Civic buildings, landmarks, waterfront and terrain features

Scope: `buildings/civic.ts`, `landmarks.ts`, `wonders.ts`, `terrain3d.ts`, `terrainField.ts`, `roads/surfaceRoads.ts`, `roads/elevated.ts`.
Inputs: `ad_round3_review.md` items C1, R2, R3, T2, V1, and the unfinished buildings-districts backlog (rip-rap, boulders, streams).

## What is wrong today

1. **Repeats are clones.** Every fire station is the same brick hall with a hose tower on the right. Every school is the same gabled block with a teal cupola. With two or three of a type on screen, the city reads as stamped. Civic buildings are the landmarks of a neighbourhood, so a repeat should feel like a sibling, not a copy.
2. **C1, station glass.** The Grand Central vaults are a saturated blue-yellow glass with ten thin ribs that read as caterpillar segments.
3. **The waterfront has one mood.** Every dock is a working timber wharf with crates and a jib crane, even beside villas and parks. There is no leisure waterfront.
4. **R3 / T2, hard edges.** Seawall toes have only sparse rocks (40% of segments). Hills have trees and grass but no stone, so they read as soft green cushions.
5. **V1, lamps.** Road lamps have a flat head slab on a pale pole. Bus shelters have no posts, so the roof floats, and their glowing strip pokes out of the roof.
6. **R2, highway.** The deck asphalt was already lightened to `#4a4c50`. It is still a cool grey slab with a short cold-white barrier, and the pier caps are plain.

## Direction

### Civic variety: "same institution, different architect"
Each civic type gets **two or three designs**, picked per lot by a stable hash of its tile (`civicVariant(lot, n, salt)`). The era rules stay in charge: a variant never puts a glass box in era 1.
Within a type, keep the **identity cue** constant so players still recognise the function, and change the massing and palette around it.

| Type | Identity cue (kept) | A (existing) | B | C |
|---|---|---|---|---|
| Town hall | Plaza, flag, clock, floodlights | Teal dome + portico + clock-tower wing | **Belfry hall**: brick civic hall with a tall square belfry and a pyramid spire, arcaded ground floor | - |
| Fire station | Red bay doors, hose tower, engine | Brick, tower right | **Tower left, cream brick, three bays, flat roof** | **Modern**: concrete with red fascia band, glass doors, lattice drill tower |
| Police | Blue lamp, canopy, patrol car | Limestone two-tier | **Brick precinct** with corner turret and blue roof | - |
| Hospital | Red cross, ambulance canopy, helipad (modern) | White podium + slab | **Twin-slab wings** joined by a glass bridge, green roof garden | - |
| School | Bell / cupola, flagpole, schoolyard | Gabled block + cupola | **L-shaped**: two wings around a yard, with a hip roof and a clock gable | - |
| University | Quad, dome or tower | U-quad + dome + clocktower | **Gothic quad**: tall entrance tower with pinnacles, no dome | - |
| Library (academy) | Dome / portico, reading lamps | Observatory dome | **Reading-room rotunda** with a stepped drum and lantern (classical); **glass-fronted stacks** (modern) | - |
| Temple (shrine) | Stylobate, braziers, sanctuary glow | Domed portico temple | **Pagoda temple**: three stacked hip roofs, red columns | - |

Palette guardrails: walls stay in the existing warm limestone, cream, brick and terracotta set. Accents are teal copper, slate, the civ colour on flags, and fire-red only on fire stations. Nothing new is lit unless the lot is lit (`lit > 0 && !boarded`), and lamps that must read at night use `e >= 0.9`.

### C1: station glass
Vault glass `#a9c3c8`. Five iron ribs per vault in `#4a5550`, each about 0.035 tile wide, so they read as structure, not texture. A lighter glazed lunette (`#cfe0e2`) closes each vault end. The night crown glow is unchanged.

### Floodlights
Town hall, Grand Central, the Opera House and all five wonders already call `floodlights()`. This round only checks that they sit clear of fountains, lamps and steps. No new floodlights, because over-lighting flattens the night composition.

### Marina: the leisure waterfront
A `dock` lot becomes a **marina** when it touches water and its land neighbourhood (radius 3) has homes or parks and no industry. The container-port dock stays a working wharf. No showcase tagging is needed: the downtown promenade dock and the far-shore village dock become marinas.
Design: a white clapboard boat club with a blue roof on the quay. A gangway leads down to a floating spine pontoon (`#b89b74` deck, grey floats), with three finger pontoons a side. Small craft are moored in the slips: white sailboats with masts, a navy cabin cruiser and a red runabout. The boat colours are the saturated accents ref1 wants (see V3). Pontoon lamps are near-only detail and glow only when the lot is lit.

### Rip-rap and boulders
- **Seawall toe (R3):** a continuous rubble toe on every seawall segment, in two rows of angular rocks in `#9b958c` / `#7e786f`, about 0.2 tile deep, half drowned. The toe is merged geometry. Individual rocks are near-only, with a cheap far-only rubble strip so the wall base still reads dark when zoomed out.
- **Hills (T2):** outcrops of 2–4 faceted boulders (`#a39a8a`, `#8f8678`, `#b8ae9c`) on hill and mountain tiles outside the tree groves, plus a single boulder now and then on cliff crests. Outcrops cluster where the slope is steepest, so they read as exposed bedrock, not as dropped props.

### Streams and waterfalls
A waterfall is **surface decoration only**: a ribbon on a cliff face that drops into the sea or a lake, a short channel on top and a foam apron. The heightfield (`naturalTileSurface`, `terrainSurfaceHeightAt`) is not changed, so `surfaceViewTileCorners` picking stays exact by construction. Placement is limited to the tallest natural cliff-to-water edges, at most two on the map.

### V1: lamps and shelters
- Pole: cast-iron slate `#4b535d`, darker than the pale galvanised pole but not black.
- Head: about 0.6x the old footprint, dark `#2f343a`, with a small warm lens underneath that is always emissive.
- Vintage lamps get a lantern body under a small pointed cap, so they read as lanterns, not mushrooms.
- Shelters: `#5a6470` posts, a glass roof `#9fc4d8` on a thin frame, the route colour as a fascia stripe, and the glowing advert panel moved to the end wall.

### R2: highway deck
Warm the deck toward ref3 without going light. Asphalt `#55524e`. Parapet `#cfc8bb` (cap `#e4ded2`). The parapet stays 0.075 tall: tunnel approaches share the profile at 0.075, so a taller parapet would step at every portal. Fascia `#c4bdb0`. Pier caps `#bdb6aa`. Paint is unchanged.

## Budget
- Variants reuse the kit helpers, so triangle counts stay within about ±15% of the A design.
- Rocks and small marina props are `detail()` / near-only, so the far LOD gains only the toe strip and outcrop masses.
- No new draw calls or materials.
