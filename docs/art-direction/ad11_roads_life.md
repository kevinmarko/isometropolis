# AD11 — Roads, bridges and street life

Scope: `src/render3d/roads/`, `dynamic/` traffic / people / transit, and the lamps, glow and aerial lines. Captured on the showcase city (frozen, day 0.38 and night 0.92), compared with `captures/art-review/baseline/` and with a custom-shot baseline taken at unchanged code. Colours are sRGB hex; distances are tile units.

## What was looked at, and the verdict

The road layer was already in good shape after earlier rounds (lane markings, crosswalks, arrows, the red suspension bridge and its LED catenary, the grey arch bridge, the cloverleaf, arched tunnel portals, highway sign gantries, lamp pools and vehicle lights at night, 1.5x sedans, varied palettes). The brief's hypothesis that the **highway deck is near-black did not hold**: it renders about (84, 78, 69), a warm mid-grey with pale parapets and clear markings, and surface streets are a deliberately dark navy-grey (about 50, 56, 66) that is the contrast anchor for every marking. The dark band the lead noticed downtown is the **el-rail viaduct bed** (dark ties on dark gravel with dense sleeper hatching). The weakest remaining things were the harbour buoys, the way the tunnel portals clashed with the highway, and the steel-truss bridge having no night identity.

## Changes

1. **Harbour buoys: irregular, fewer, off the bridges** (`roads/infraLighting.ts`, `__tests__/infraLighting.test.ts`).
   - Before: every port laid a red and a green buoy *abreast* at 3-tile steps along its channel, so five overlapping ports made a lattice of paired lamps (one green buoy sat right under the truss bridge). Coast bay had 11 marks, the inlet about 19.
   - After: one red and one green per channel, **staggered along the lane** (gap 1.2 to 2.0 tiles, first mark 2.4 out), lateral half-width 1.0 ± 0.4 per buoy, a fairway mark at the channel's far end stepped back up to 2 tiles if needed. Ports are ranked (row, then column); a later port drops any buoy within 2.2 tiles of a kept one from an earlier port within 12 tiles (`BUOY_RIVAL_RADIUS`, kept at the renderer's re-dirty reach `BUOY_LANE_REACH + 4`). Water tiles must have all 8 neighbours free of structures, so buoys stay clear of decks and piers.
   - Result: coast bay 11 → 6 marks, inlet about 19 → 6, no abreast pairs, nothing under a bridge. Blink patterns, phases and the GPU tags are untouched.
   - Evidence: `captures/after1/head_coast.png`, `head_bridges.png`, `captures/after2/head_nightbr.png`.
2. **Steel-truss bridge gets an LED identity** (`roads/bridges.ts`, new `__tests__/bridgeTrussLed.test.ts`). Every other long bridge had GPU LED lines; the truss was a dark silhouette at night. Now both deck edges carry an LED line (dropped 0.062 under the deck edge so it does not share a plane with the rib undersides near the arch feet) and each arch rib has an LED line along its top where it rises more than 0.08 above the deck. Shows are calm: a slow cool pulse (mode 1) or the warm marquee (mode 2), chosen by span, never the rainbow chase that suits the tied-arch/suspension spans. Unpowered spans emit nothing. New helper `emitRibLedLine`.
3. **Tunnel portals match the highway** (`roads/tunnelsRail.ts`). Headwall stone `#b6bcc4 / #8f96a0 / #dbe1e8` (cool blue-grey, read as a foreign slab on the green hillside) → `#bdb6a8 / #928b7f / #dcd6c9`, and the portal approach barrier `#cbd5e1 / #e2e8f0` → `#cfc8bb / #e4ded2`, the same warm cream family as the highway parapets and the arch ring. Evidence: `captures/after2/head_hwy.png` vs `captures/base_custom/head_hwy.png`.
4. **Rail bed lightened and de-hatched** (`roads/elevated.ts`, `railTrack.ts`, `tunnelsRail.ts`, rail-bridge ballast in `bridges.ts`). Ballast `#6b6660 / #6b6964 / #524e48` → about `#7f7971 / #7c7a73 / #6a665f`, ballast top about +24 in value, ties `#5a381e / #5c3a21` → `#6b4a2e`. The viaduct bed no longer reads as a dark stripe with dense hatching. Evidence: `captures/after1/head_downtown.png`, `captures/after2/head_rail.png`.

5. **Car lamps are no longer white orbs at wide zoom** (`dynamic/materials.ts`, `dynamic/traffic.ts`, `dynamic/aviation.ts`, new `__tests__/lightDotTiers.test.ts`). The Light director saw white disc blobs over bridge ends and roads in the wide night view. Cause: the night head, brake and tail dots of every car are 0.034 to 0.042 wide, just over the 0.035 beacon threshold, so each car got the full beacon pixel floor (3.4 px core, 15 px halo, HDR 3.0 headlights) and with bloom a single car on a quiet road, or a queue at a bridge end, drew a 20 px orb. Now dots up to `LIGHT_LAMP_MAX_SIZE` (0.0388) use a lamp floor (2.4 px core, 7.5 px halo, half the beacon halo weight); anything from 0.04 up (emergency strobes 0.04, runway lights, aircraft strobes, construction and landmark beacons) keeps the beacon floor. Headlights 0.042 → 0.038 and runway lights 0.037 → 0.04 so the two groups fall on the right side of the line (`nightStreets` still requires night lamps over 0.03). At zoom 1.25 to 1.5 the floors were already below the world size, so mid zoom is almost unchanged. Evidence: `captures/after4/head_widen.png` (before) vs `captures/after5/head_widen.png` (after); mid-zoom check `captures/after5/head_night.png` vs `captures/art-review/baseline/head_night.png`.

## Numbers (tris / draw calls, before → after)

| shot | before | after |
|---|---|---|
| coast | 687,012 / 149 | 687,086 / 149 |
| downtown | 705,718 / 138 | 705,596 / 138 |
| bridges | 723,306 / 153 | 723,164 / 153 |
| nightbr (custom) | 772,560 / 176 | 772,418 / 176 |
| rail (custom) | 740,792 / 146 | 740,650 / 146 |
| hwy (custom) | 707,266 / 139 | 707,404 / 139 |
| wide night (custom, zoom 0.55) | 394,666 / 199 (after4, lamps not yet changed) | 394,666 / 199 |

Triangle counts stay within 0.02% of baseline: fewer buoy bodies pay for the truss LED ribbons. The lamp change is a shader and size change only (no geometry, no extra draw calls).

## Left alone on purpose

Surface asphalt (`#495059`, deliberately dark as the marking contrast anchor; lifting it touches bridges, sunken roads and overpass constants), highway deck and parapets, lane markings, crosswalks, signage gantries, lamps, headlight pools and vehicle lights at night, vehicle scales and palettes (cars are already 1.5x, people 1.18x with the `animatedMinY` guard), red suspension bridge LED catenary, tied-arch and cable-stayed bridges.

## Risks

- Buoy thinning depends on neighbouring ports within 12 tiles. The renderer already re-dirties port chunks within `BUOY_LANE_REACH + 4`, so a port change refreshes the same set; do not raise `BUOY_RIVAL_RADIUS` above 12 without raising that reach in `renderer3d.ts`.
- A lone single-colour buoy can remain on a lane after thinning (the other colour was a duplicate of a neighbouring port's mark).
- `infraLighting.test.ts` had an assertion that red/green pairs sit at the same distance out; it is replaced by "staggered, not abreast" on purpose. All other buoy assertions (red right, green left, fairway on the centre line, equal counts) are kept.
- The rail-bridge ballast change (`bridges.ts`) was not framed in any capture.
- The two dot tiers are told apart by world size alone (the emitter has no flag channel and `dynamic3d.ts` is outside this domain). `lightDotTiers.test.ts` pins strobes and runway lights above 0.0388 and car lamps below it. A new dot emitted between 0.031 and 0.0388 gets the small lamp floor, and one at 0.04 or more the full beacon floor; construction-site lamps (0.032 + 0.018 x night) cross the line as dusk deepens, a small halo-size change, not a pop.
- At wide zoom a lone car now reads as a small warm or red speck, and headlight glare at zoom 1.5 is a little tighter than before; the ground headlight pools are unchanged.
- `docs/features/infra-lighting.md` lines 23-24 still describe the old buoy pairs ("first at 3 tiles out, then every 3"); not updated here (not in this domain's files).
