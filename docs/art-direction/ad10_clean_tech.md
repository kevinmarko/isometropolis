# AD10: Clean-tech megaprojects, skybridges, arcology and adaptive reuse

Captures: `captures/clean-tech/round1` (before) and `round2` (after), git-ignored. Both rounds use the demo patch from
`window.__isoDebug.cleanTechDemo(x, y)` (`src/sim/cleanTech/demo.ts`): a powered, road-connected strip with every new
building. Day is `setDayTime(0.45)` (10:48), night is `0.95` (22:48). Zoom 1.1 to 1.35, plus one wide shot at 0.55.

The demo must be powered and road-connected or the lots render dark at night: every city pass resets `powered`,
`roadConnected` and `missingUtility`, and `lit` is 0 for any lot cut off from power or road.

## Round 1 findings (what the first builds looked like)

- All three plants read as dull at night: the offshore turbines were nearly invisible, the heliostat mirror field and
  tanks vanished (only the receiver cap glowed), and the battery parks were flat grey slabs with 1 px status lights.
- The eco-arcology was a decent ziggurat but its walls were recoloured dark olive by the city colour grade, so it merged
  with the grass. Garden parapets and shrubs were sub-pixel at game zoom.
- The skybridge read as a white train carriage: a thick roof slab, about 7 huge panes, no mullions, no portals.
- The three reuse buildings all read as dark-roofed warehouses. Gallery and market were nearly the same shape. Most
  identity features (banners, stalls, bunting) were under 0.03 tile, which is sub-pixel at game zoom.

## What changed

| Building | Change | Near triangles before to after |
|---|---|---|
| Offshore wind | Flared grey monopile, safety-yellow transition piece, amber deck skirt, floodlights, two red beacons (e 1), yellow special-mark buoys on open water only | 1,292 to 2,072 |
| Heliostat tower | Deep blue mirror rings with sun glints, taller red/white banded tower, gold receiver with warm night falloff, salt tanks, power block, control cabin, 9 perimeter lamps, 4 beams at e 0.7 | 2,133 to 3,223 |
| Battery park | White cabinets with teal/blue/green accent bands, blue-white edge LEDs and 1 to 5 state-of-charge cells, bunded transformer, H-frame gantry, lit control cabin, 6 yard lamps | 1,213 to 1,991 |
| Eco-arcology | Authored limestone kept (`lot.f.plain`), cream coping with striped planting rows, planted ledges, cobalt PV spine, white solar blade, steady LED line along each terrace (e 2.75) | 6,050 to 7,686 |
| Skybridge | Faceted glass tube, one pane per ~0.115, mullions, Warren truss, white portal frames with warm light bars, deck raised to about five floors | 328 to 1,398 (4-tile span) |
| Loft apartments | Red-brown brick, white-framed windows, timber roof terrace with planting, glazed pale-zinc sawtooth monitors, fire escape | 1,290 to 1,824 (2x2) |
| Gallery loft | White volume on a glowing glass ground floor, banners, colour-block mural, roof lantern, sculpture park, striped courtyard | 590 to 1,074 (2x2) |
| Craft market | Rows of striped marquees in 8 stratified hues, sign gate, parasols, bunting, lamp poles, glowing sand aisles | 3,112 to 1,806 (2x2) |

The reuse builders run inside `keepColours`, so their authored colours survive the city grade. All buildings stay far
below the 12,000 triangle cap and each is a different count (a test enforces that).

## Emissive rules held

- Unpowered, abandoned, damaged or closed lots emit zero.
- Window-style glow stays in 0.23 to 0.88 (loft, gallery, market, skybridge panes, battery LEDs).
- Aviation beacons are e 1. Steady accents (receiver glow, lamp heads, arcology terrace LEDs, floodlights) are 2.5 and up.
  Nothing sits in the 2.0 to 2.5 gap.

## Round 2 verdict

Every building now reads at day, night and the wide shot (zoom 0.55). Open points:

- The gallery roof bullseye (red, blue, yellow) can read as an archery target. Cut it or drop to two colours if it
  looks kitsch in a real city.
- The skybridge reads as one bright bar at night; its pane glow could vary more.
- Battery parks are still small at gameplay zoom.
- The arcology uses `lot.f.plain`, so it ignores the per-city wall grade. Check it next to a graded neighbour.
- All captures come from the built-in browser pane on one demo patch in the showcase city, not from grown cities.
