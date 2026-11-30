# Park & plaza styles (2026-11-30)

**Ask:** downtown had large empty grey areas; the player had one park type (Civic Park) and wanted different
kinds of plazas and parks to place.

**Design (user's choice): styles of one `park` structure,** not new structure types. About 30 places in the sim,
AI, traffic, tourism, workforce and save code check `structure === 'park'`; a style keeps all of them working.

| style | look | smog | land value | radius | ground |
|---|---|---|---|---|---|
| 🌳 Classic (`undefined`) | the original park: lawns, paths, fountain / bandstand / pond / obelisk, play corner | −34 | +28 | 3 | lawn |
| 🌷 Formal Garden (`garden`) | hedge parterres, flower strips, lily pool, topiary | −42 | +26 | 3 | lawn |
| ⛲ Town Square (`town_square`) | compass paving, fountain (statue on 2x2+), planter trees, benches, lamps | −16 | +36 | 3 | paved |
| 🛝 Playground (`playground`) | soft surfacing, swings, slide, climbing dome, seesaw, sandpit, shade trees, fence | −28 | +30 | 3 | lawn |
| 🏀 Sports Courts (`sports`) | a court per tile (basketball / five-a-side / clay); 2x2+: running track round a pitch | −22 | +26 | 4 | lawn |
| 🎪 Market Square (`market_square`) | rows of striped stalls, produce crates, market cross with lamp | −12 | +32 | 3 | paved |

Green styles clean more air, paved civic styles raise land value more. Beside industry a paved square's weaker
smog scrubbing can cancel its prestige (parkStyles.test.ts measures land value away from smog for that reason).

## Where things live

- **Sim:** `ParkStyle` and `Tile.parkStyle` (types.ts; also in tileShape.ts), `PARK_STYLE_DEFS` / `PARK_STYLES`
  (sim/constants.ts), effects in citySystems.ts (`case 'park'`), `WorldState.activeParkStyle` / `setParkStyle`,
  stamped in both placement paths (1x1 and multi-tile) in engine.ts. Classic is stored as `undefined`.
- **Saves:** the object snapshot copies the field; the compact save writes it as extra key `pks`.
- **UI:** "Park & Plaza Style" card (index.html `#park-style-card`, shown with the Park tool), `syncParkStyleSelection`
  in hud.ts, click wiring in main.ts; the tile inspector names the style.
- **Render:** builders in `render3d/buildings/parkStyles.ts`, dispatched in buildings3d.ts (unset = the original
  `buildParkFurniture`, byte-identical). Paved ground in terrain3d.ts `groundColor`; vegetation3d.ts plants lawn
  trees only for classic and garden (the others draw planter / shade trees themselves). The chunk signature
  (`tileSig`) includes the style.
- **Showcase:** `styleShowcaseParks()` (showcaseCity.ts) styles each connected park cluster from its surroundings:
  civic / commercial context gets a town or market square, residential a playground or garden; clusters of 3+
  tiles take garden or classic (each tile is its own lot, so a repeated square would tile fountains).

## Not changed

- Computer civs still build classic parks (their AI growth is tuned; styles there would shift their land value).
- Tower forecourts: measured, not dressed. A screen probe of the downtown bookmark (sample paving-coloured pixels,
  pick the tile under each) plus close crops showed the large pale areas are mostly **flat building roofs** and
  wide sidewalks, not forecourts (office towers own about 5% of the pale pixels). See the HANDOFF entry.
