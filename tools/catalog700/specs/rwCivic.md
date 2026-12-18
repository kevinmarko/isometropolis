# Builder 20: rwCivic
File: src/render3d/buildings/realWorld/globalCivic.ts (exists; fill the exported GLOBAL_CIVIC_DESIGNS array, keep its name and type). Salt band 3950-3999.
Pool: real-world looks (selectRealWorldDesign in realWorld/index.ts; 35% of eligible lots take one). Entry: RealWorldDesign { id: snake_case unique, structure, label, inspiredBy: 'Real Building, City', minEra, maxEra?, minArea?, maxArea?, build: (lot) => void } (type-only import from './types.ts'; keepColours wrapping is applied by index.ts, do not do it yourself). One structure per entry.
Structures: school, hospital, fire_station, police_station, train_station, library, courthouse, post_office, museum, cathedral, town_hall, university, opera_house, stadium, shrine, amphitheater, lighthouse, observation_tower, art_museum, natural_history_museum, arena, mayors_manor, metro_station, ferry_terminal (spread ~35 over these; service buildings must keep yard markings from the base design: see add-building 2b-2). Lots up to 3x3; stadium/opera/university look best on 2x2-3x3 (use minArea).
Research each real building first with WebSearch (mode standard, several queries per turn, parallel) and write verified facts (height or floors, shape, materials, signature features) in a comment above each builder, plus 'not verified:' items. Recognisability at the iso angle comes from outline and signature props, not fine dark detail. Do not copy a protected artwork or logo; model architecture only. Grep existing REAL_WORLD_DESIGNS (realWorld/*.ts) and avoid doubles of an already-modelled building.
Era: use minEra honestly (the real building's style age mapped to the 1..5 style eras; Age III = 4-5).
Starter list (swap freely, all must be real buildings):
Museums/culture:Centre Pompidou, Louvre Pyramid court, Sydney Opera House, Palais Garnier, Teatro alla Scala, Royal Albert Hall, Pergamon Museum, Rijksmuseum, Natural History Museum London, Smithsonian Castle, Neues Museum.
Civic: Hotel de Ville Paris, Rathaus Vienna, Brussels Town Hall, Palazzo Pubblico Siena, Stockholm City Hall, Copenhagen City Hall.
Worship/landmarks:Chartres,Temple of Heaven, Golden Pavilion shrine, Sensoji, Pharos-type lighthouse (Eddystone),Space Needle observation tower, Fernsehturm, Oriental Pearl.
Sports: Colosseum amphitheater, Camp Nou, Maracana, Wembley arch, Madison Square Garden.
Transit:Antwerp Centraal, Gare d'Orsay,Paris Metro Art Nouveau entrance (Guimard), Moscow Komsomolskaya metro, Stockholm Kungstradgarden, Sydney Circular Quay ferry terminal.
Education/health:University of Virginia Rotunda, Bauhaus Dessau school, Hospital de Sant Pau (Barcelona).
grep existing designs (realWorld/civicLandmarks.ts, moreDesigns.ts, civic.ts, landmarks.ts, wonders.ts); skip if present and pick another real building.
Group key for check.sh: rwCivic
