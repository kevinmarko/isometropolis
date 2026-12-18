# Builder 4: latinColonial
File: src/render3d/buildings/world/latinColonialBuildings.ts (exists; fill the exported LATIN_COLONIAL_ENTRIES array, keep its name and type). Salt band 3150-3199.
Pool: new painted district theme `latin_colonial` ("Latin Colonial & Mexico City Skyline"). Entry (WorldStyleBuilderEntry, type-only import from '../worldStyles.ts'; never import runtime values from it, it imports your file):
{ name: 'latinXxx', label, city: 'Mexico City' (or 'Havana', 'Cartagena', 'Buenos Aires', 'Sao Paulo', 'Bogota', 'Santiago', 'Oaxaca' per building), density: 1|2|3, skyscraper: density === 3, theme: 'latin_colonial', fn, st }.
Exact mix (the test checks it): D1 8 = 4 house, 1 market, 1 tavern, 1 townhouse, 1 villa. D2 11 = 4 apartment, 2 townhouse/villa, 1 market, 1 tavern, 2 emporium, 1 bank. D3 16 = 10 office_tower, 4 apartment, 1 emporium, 1 bank. Heights at 2x2 (add-building 2c): D1 ~0.22-0.42 (test max 0.85), D2 ~0.45-0.74, D3 ~1.15-2.15 with varied peaks (test needs > 1.0), no flat plateau.
Siblings: world/londonVictorianBuildings.ts, world/neoSeoulBuildings.ts, world/shared.ts, the london_victorian entries in worldStyles.ts (entry shape).
Starter list (swap freely, keep the character):
D1: Oaxaca painted casa, Cartagena balcony casa, Andean adobe house, Havana colonial with persianas (houses); tianguis awnings market; cantina; Guanajuato hillside townhouse; hacienda villa with courtyard.
D2: Havana arcaded portales block, Buenos Aires Belle Epoque mansard flats, Condesa Art Deco flats, Valparaiso stacked colourful block (apartments); La Boca painted conventillo (townhouse), cobalt courtyard villa; iron mercado hall; pulqueria; Palacio de Hierro-style store, arcade (emporiums); Beaux-Arts bank.
D3: Torre Latinoamericana, Torre Reforma, Torre BBVA Mexico (lattice), Torre Mayor, Gran Torre Santiago, Torre Colpatria (LED crown), Palacio Barolo (dome lighthouse), Edificio Martinelli, brise-soleil modernist tower, Banco do Brasil-ish as offices; Edificio Copan (S curve), Edificio Italia, Kavanagh (Deco setbacks), pilotis slab as apartments; glass department-store tower (emporium); colonnaded bank tower.
Signature: saturated but harmonious wall colours, wrought-iron balconies, arcades, tiled domes, courtyards.
Group key for check.sh: latinColonial
