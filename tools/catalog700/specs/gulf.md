# Builder 3: gulf
File: src/render3d/buildings/world/gulfBuildings.ts (exists; fill the exported GULF_ENTRIES array, keep its name and type). Salt band 3100-3149.
Pool: new painted district theme `gulf_arabesque` ("Gulf Arabesque & Dubai Skyline"). Entry (WorldStyleBuilderEntry, type-only import from '../worldStyles.ts'; never import runtime values from it, it imports your file):
{ name: 'gulfXxx', label, city: 'Dubai' (or 'Doha', 'Abu Dhabi', 'Riyadh', 'Muscat', 'Manama' per building), density: 1|2|3, skyscraper: density === 3, theme: 'gulf_arabesque', fn, st }.
Exact mix (the test checks it): D1 8 = 4 house, 1 market, 1 tavern, 1 townhouse, 1 villa. D2 11 = 4 apartment, 2 townhouse/villa, 1 market, 1 tavern, 2 emporium, 1 bank. D3 16 = 10 office_tower, 4 apartment, 1 emporium, 1 bank. Heights at 2x2 (add-building 2c): D1 ~0.22-0.42 (test max 0.85), D2 ~0.45-0.74, D3 ~1.15-2.15 with varied peaks (test needs > 1.0), no flat plateau.
Siblings: world/londonVictorianBuildings.ts, world/neoSeoulBuildings.ts, world/shared.ts, the london_victorian entries in worldStyles.ts (entry shape).
Starter list (swap freely, keep the character):
D1: Al Bastakiya wind-tower courtyard house, Muharraq coral-stone house, Omani fortified house, Najdi mud-brick house (houses); spice souk stalls with palm-frond shade; coffee majlis (tavern); mashrabiya courtyard townhouse; palm-garden villa with dome.
D2: four mashrabiya/arched apartment blocks of different forms (Deira 1970s balconies, Jumeirah arches ...); Jumeirah townhouse row, Arabic villa compound; Souq Waqif mud market; waterside dhow cafe (tavern); Gold Souk arcade, wind-tower mall (emporiums); domed heritage bank.
D3: Burj Khalifa-type stepped Y spire (tallest, far LOD must keep the tip), Emirates Towers, Al Bahar Towers, Aldar HQ disc, Etihad Towers, Doha Tower (lattice cylinder), Kingdom Centre (arch), Al Faisaliah (globe), Capital Gate (leaning), Index Tower as offices; Cayan (twisting), Princess, Rose, Almas as apartments; Museum-of-the-Future-style torus (emporium); sail-shaped bank tower.
Signature: sand/stone palette lifted above 22% luminance, geometric screens as near-LOD detail, turquoise/gold accents, palms, LED crowns.
Group key for check.sh: gulf
