# AD5: Everyday building variety

Scope: houses, townhouses, villas, mid-rise apartments, shops and mixed-use, corner buildings, offices, the port district and empty lots. Civic buildings, landmarks, wonders, terrain and roads belong to the other art director.

Reference look: a bright, warm, tidy miniature city. Cream limestone and red brick walls, darker and varied roofs, small saturated accents at street level (awnings, shopfronts, doors), with a glass core and a working port.

## 1. Audit: where variety collapses

I measured the showcase city with a throw-away audit. It builds every everyday lot on its own and gives it a signature made of its triangle count, height and main roof colour.

| Type | Lots | Distinct looks | Largest clone group |
|---|---|---|---|
| house | 10 | 4 | 5 |
| townhouse | 32 | 18 | 6 |
| apartment | 42 | 26 | 9 |
| villa | 18 | 11 | 4 |
| office_tower | 16 | 16 | 1 |
| emporium | 7 | 6 | 2 |

The variety collapses in these places:

1. **Style picks one branch per type.** `resolveStyle(theme, era)` gives one style per district. Inside that style, `buildHouse` and `buildTownhouse` each have exactly one massing. A brick-style district therefore builds the same porch house with one hipped or gabled roof, again and again. Only the colour changes.
2. **Townhouse roofs are tied to style.** Medieval townhouses always get a gable, classical ones always a mansard, and everything else always a flat roof. A brick street is one unbroken flat parapet line.
3. **Apartment façades are all the same `windowedBlock`.** Shapes vary (courtyard, L, H, U, chamfer), but the façade never does. There are no balconies, bay windows or turrets, and the mansard appears only on small brick blocks (30% of fewer than 6 floors).
4. **Shopfronts are a single colour per building.** `windowedBlock({shop})` draws one long glass band with one awning colour. A street of shops reads as one long shop.
5. **There is no mixed-use or corner building.** Commercial lots are markets, taverns, emporiums, banks or office towers. There is no 3–4-storey shop-with-flats, and nothing reacts to a corner.
6. **Offices outside the core are towers too.** Masonry office lots get at least 6 floors with a full tower recipe. There is no lower mid-rise office with ribbon windows.
7. **The port is two archetypes.** It has the corrugated shed and the loft conversion. Each comes with a single roof form.
8. **Empty lots are not 3D at all.** `buildings3d.ts` skips `structure === 'none'`. What players see as brown cracked decals is the 2D zone pad: a translucent amber, green or blue diamond with 3x3 parcel gridlines. The 3D overlay (`overlayOnly`) draws it on top of the grass at all times, not only in zoning mode.

## 2. Direction

### Roofs
- Pitched (residential): gable, hip, clipped gable, and a **cross-gable** L-plan. Old town keeps terracotta only.
- **Mansard** with dormers: slate on Parisian-style mid-rises and townhouses, and on some corner buildings.
- **Flat with roof gardens or roof decks**: timber deck, planters and parasols on townhouses and mid-rise flats. This adds green and warm accents to the roofscape.
- **Front-gable townhouses** on mixed streets, so the roofline is broken into a saw edge.

### Façade elements
- **Bay windows**: canted three-face stacks on brick and classical townhouses, houses and apartments.
- **Balconies**: wrought-iron balconies on the 2nd and top floors of Parisian blocks. Slab balconies with coloured glass panels on modern blocks.
- **Arcades**: a ground-floor colonnade with arches on old-town commercial buildings (portici) and on mid-rise offices.
- **Corner turrets**: an octagonal turret with a conical or domed cap on corner mixed-use buildings and some corner apartments.
- **Awnings**: per shop unit, from a wider palette, with optional two-tone stripes.

### Shopfront colourways
Painted timber shopfront fascias, one per unit: bottle green `#2f5d45`, oxblood `#7a2a2a`, navy `#273a5c`, mustard `#c99a2e`, teal `#2f7d7d`, cream `#e8dcc0`, black `#26282b` and plum `#5a3d5e`. Awnings come from `P.awnings` plus a striped cream variant. Shop glass stays dark (`#566a80` mix) by day. At night it is warm `#ffd890` with `e >= 0.9`, so it survives the window schedule.

### Offices
- **Mid-rise ribbon office** (5–9 floors) outside the core: horizontal glass ribbons between concrete or terracotta spandrels, a recessed colonnade ground floor and a plant-room crown.
- **Podium-plus-tower glass office**: a 3-storey limestone podium with an arcade, then a glass tower with 2–3 stepped setbacks.

### Districts (identity is preserved)
- **Old town**: terracotta pitched roofs only, ochre and stucco, narrow plots. New variants here are a jettied half-timbered house, front-gable townhouses and an arcaded shop-house.
- **Financial core**: glass. The new podium-plus-tower joins the three curtain-wall massings. Mid-rise ribbon offices stay out of the core.
- **Port**: corrugated metal and brick. A new brick-gable-end shed with a corrugated barrel roof. The loft conversion gains a glass penthouse and steel balconies.
- **Mixed**: the most variety. Parisian blocks, painted townhouse rows, mixed-use corners and cross-gable houses.

### Empty lots
An empty zoned tile becomes a tidy lot: either mown grass or a gravel pad (`#a59a86`) with tyre patches and a few weed tufts. It gets a low post-and-rail or mesh fence on the sides that do not touch another empty lot. Street-facing lots get a "plot for sale" board in the zone colour (green, blue or amber, muted). Industrial lots get a pallet stack. Nothing on the lot is emissive. In 3D, the 2D zone diamond is drawn only in zoning mode or with a zone tool active.

## 3. Rules
- Small props and fine façade detail (railings, mullions, balcony rails, signs, weeds, pallets, fence posts) go in `detail()`. Massing, roofs, bay and turret bodies, awnings and fascias stay in the core batches.
- Lit shopfronts and signs use `e >= 0.9`. Nothing is emissive when `lot.lit === 0`.
- Stacked flats are at least 0.002 apart, and boxes do not share coplanar faces of different colours (T5-01).
- Everything is deterministic per lot (`lot.r(salt)` and `hash01`).

## 4. Round 2 additions
- **Homes**: a bungalow with a full porch and a carport; a Mediterranean house with a loggia and a belvedere; a semi-detached pair in two colours; and two modern types, a cantilevered box stack and a mono-pitch "shed roof" house.
- **Shops**: a high-street shop row, where each unit is its own building, and a corner café or pub with a tiled front and a pavement terrace.
- **Offices**: a Streamline Moderne office with a rounded corner and speed stripes, and a contemporary office with terracotta fins.
- **Street coherence**: townhouse palette families are now chosen per street block rather than per lot.

## 5. Round 3: civic buildings and landmarks
- The AD6 pass (`civic.ts`) varies the town hall, hospital, school, university, academy, fire station, police station and shrine. This round adds a second design for the types it does not cover, in a separate file so the two passes don't collide:
  - stadium: football ground with four stands and floodlights;
  - opera house: Beaux-Arts palace with a copper dome;
  - botanical dome: geodesic biomes;
  - mayor's manor: Tudor revival;
  - metro station: glass pavilion with a lit "M" totem;
  - transit depot: sawtooth bus garage;
  - amphitheatre: bandshell over grass terraces.
- Each new design contrasts with the original, for example modern against historic, or rectangular against oval. Realm colour appears on the stadium seating and the buses, so landmarks still read as belonging to their realm.

## 6. Round 4: more homes, shops and offices
- **Homes**: a Queen Anne Victorian (polychrome paint, turret, spindle porch), a Dutch-colonial gambrel house with a shed dormer, a modern A-frame cabin, and crow-stepped Dutch gables on brick townhouse rows.
- **Villas** get their first variants: a long, low Prairie-school villa and a white Modernist villa on pilotis with a pool.
- **Shops**: a chrome railcar diner, a suburban strip mall with a pylon sign, and a Victorian iron-and-glass market hall. This is the first `market` variant.
- **Offices**: an Art Deco setback office with a floodlit crown, a Brutalist inverted-ziggurat office, and a Chicago-school brick office with oriels and a ghost sign. Outside the core, low and medium density offices now draw from six designs.
- **District identity** holds: the old town keeps its villas and terracotta; the strip mall only appears on the suburban edge; the market hall never appears in the financial core; Brutalism waits for era 4.

## 7. Round 5: industry and the port
- **Audit.** Factories before era 4 had one look (a brick sawtooth foundry), workshops had one look, and port quays were leisure promenades even in a busy harbour. Nothing in the port stored liquids, and nothing read as an old dock warehouse.
- **Direction.** Each new design is a recognisable piece of industrial history, so an industrial district reads as layered over time:
  - the multi-storey textile mill with its stair tower and chimney (1830–1900);
  - the bonded dock warehouse on cast-iron columns (1840s);
  - the maltings with its pyramid kilns and white cowls (1850–1920);
  - the reinforced-concrete daylight factory (1910–30);
  - the Quonset hut (1940s);
  - the working quay with transit shed, rail spur and crane (1900–60);
  - the tank farm and the distribution centre (modern).
- **Silhouettes.** The textile mill's chimney, the maltings' cowls, the tank farm's cylinders and the Quonset's barrel each give a skyline shape that the existing industrial set lacks.
- **Rules kept.** Fine props are in `detail()`. Derelict lots are dark and do not smoke. Powered lots keep a light that is not detail-only, with `e >= 0.9`. Each type keeps its original design on part of its lots.

## 8. Round 6: the farm edge, utilities and power
- **Audit.** Every farm was one barn-and-field design in every era, so the countryside around a town looked the same in 1300 and 2000. Substations were one fenced yard. A lone aqueduct tile, the start of a water network that does not yet connect to anything, was a stub of arches going nowhere. Every power plant was one design whatever fuel the city burned.
- **Direction.** The edge of town should tell you which century you are in, and what the land grows:
  - the medieval longhouse with strip fields, wattle yard and haystacks (eras 1–2);
  - the orchard and the vineyard with its mas and dovecote (era 2+), which change with the season;
  - the dairy farm with a gambrel barn and silos (era 3+);
  - the grain farm with steel bins and a bucket-elevator leg (era 4+).
- **Utilities read as civic engineering, not boxes.** Three steps show how the grid grew:
  - the brick substation, a Victorian hall with a name panel, louvred doors and a railed transformer yard;
  - the open-air transmission yard under a lattice pylon;
  - the clad gas-insulated (GIS) hall that hides the switchgear indoors, preferred in the financial district where land is dear.
  - A lone aqueduct becomes a pumping station: an Italianate standpipe tower in era 3, a covered reservoir with a surge tank after.
- **Power plants follow the fuel**, so the skyline at the edge of town dates the city:
  - the town gasworks with its telescopic gasholders, which rise and sink as they fill (eras 1–3);
  - the coal station with twin chimneys, a conveyor and cooling towers (eras 3–4);
  - the gas-turbine peaker, combined-cycle on deep lots (eras 4–5);
  - the solar farm and the wind farm (era 5).
  - The base domed station keeps 40% of era 4 lots, because it is the only nuclear-looking design.
- **Rules kept.** Fine props (cows, fruit, trunks, X-bracing, churns) are in `detail()`. Unlit, derelict and damaged lots are dark. Powered lots keep a light that is not detail-only, with `e >= 0.9` (yard lamps, pylon beacon, standpipe beacon). Each type keeps its base design on part of its lots.


## 9. Round 7: zone buildings in every era
- **Audit.** A throw-away audit built 25 seeds × styles × 4 districts of every residential, commercial and industrial type in each era and counted distinct looks (vertex-count bucket and height). The everyday city had been varied for eras 3–5, but:
  - lumber camps, mines and forges had **one** look in every era (they were not dispatched through the registry at all);
  - workshops had one look in eras 1–2, and factories one in eras 1 and 5;
  - era 1–2 houses had 3, villas 2–6 in every era, banks 1–5, markets 3–4.
- **Direction.** Each type gets designs that belong to its age, so a town reads as tribal, classical, medieval, modern or astral from the zone buildings alone, not only from civic landmarks:
  - **Homes** (`homeVariants.ts`): roundhouse, turf longhouse, pit houses, beehive huts and a stilt house on the water in era 1; domus, Greek cube house and mud-brick courtyard house in era 2; pueblo, mud-brick terraces, cottage rows, the insula and Greek rows for early townhouses and flats. Villas: crannog, ring-fort, chieftain's hall, great roundhouse; villa rustica, pyrgos tower farm, Nile estate; gatehouse manor, moated house, tower house; Mediterranean and Georgian houses; floating-terrace and crystal villas.
  - **Commerce** (`commerceVariants.ts`): barter ring and trading post, stoa and macellum, market cross, canopy market and food-truck lot, floating bazaar; a log strongroom, strong tower, marble treasury, money-changer's loggia, Florentine palazzo, neoclassical hall, drive-thru and crystal vault; mead hall, round alehouse, thermopolium, mansio, coaching inn, pub, brewpub and skyport cantina; caravanserai and tabernae row for early emporiums.
  - **Extraction** (`extractionVariants.ts`): log clearing, water sawmill, timber yard, grove harvester; bell pit, stone quarry / open pit, pithead, crystal rig; bloomery, trip-hammer smithy, steelworks, star forge.
  - **Workshops and factories** (`workshopVariants.ts`): potter's and dyer's yards, a railway-arch workshop, a machine shop, a fabricator pod; tannery, bottle-kiln works, Roman fullery, an Art Deco factory, an astral foundry and a green arcology factory; a staddle-stone store and a horreum for early warehouses.
- **Districts.** The old town gets no modern design (no drive-thru, food trucks, steelworks, arcology); the financial core gets no rustic one; the port keeps its port designs.
- **Mechanics.** One picker per file, each with its own `lot.r` salt range (411–419 extraction, 421–429 workshop, 431–439 homes, 441–449 commerce) so its rolls stay independent of `districtVariant`'s. The registry tries `districtVariant` first and asks the round-7 pickers only when that leaves the base design; the base keeps about 35–45% of those lots. Each new design is capped at 1.6× the base builder's vertex count (asserted in its test).
- **Result** (distinct looks, era 1 → 5): lumber camp 1·1·1·1·1 → 2·3·3·6·6; mine → 2·3·4·3·3; forge → 2·4·4·3·3; workshop 1·1·2·2·2 → 3·3·5·5·6; factory 1·3·5·4·1 → 3·6·5·5·3; bank 1·3·4·5·5 → 4·6·8·9·11; market 3·4·4·4·3 → 5·8·7·7·6; tavern 3·5·7·9·9 → 7·9·9·12·13; house e1–2 3 → 9; villa 2·4·5·6·6 → 10·15·10·11·10.
- **Still open.** The *base* market, bank and tavern ignore the era: an era-1 town can still get the iron-and-glass market hall or a stone office bank on the lots the base keeps. A later pass should give those base builders an era branch.
