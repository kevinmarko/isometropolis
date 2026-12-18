# Builder 5: dutch
File: src/render3d/buildings/world/dutchBuildings.ts (exists; fill the exported DUTCH_ENTRIES array, keep its name and type). Salt band 3200-3249.
Pool: new painted district theme `dutch_canal` ("Dutch Canal & Rotterdam Skyline"). Entry (WorldStyleBuilderEntry, type-only import from '../worldStyles.ts'; never import runtime values from it, it imports your file):
{ name: 'dutchXxx', label, city: 'Amsterdam' (or 'Rotterdam', 'The Hague', 'Delft', 'Utrecht', 'Haarlem'), density: 1|2|3, skyscraper: density === 3, theme: 'dutch_canal', fn, st }.
Exact mix (the test checks it): D1 8 = 4 house, 1 market, 1 tavern, 1 townhouse, 1 villa. D2 11 = 4 apartment, 2 townhouse/villa, 1 market, 1 tavern, 2 emporium, 1 bank. D3 16 = 10 office_tower, 4 apartment, 1 emporium, 1 bank. Heights at 2x2 (add-building 2c): D1 ~0.22-0.42 (test max 0.85), D2 ~0.45-0.74, D3 ~1.15-2.15 with varied peaks (test needs > 1.0), no flat plateau.
Siblings: world/londonVictorianBuildings.ts, world/neoSeoulBuildings.ts, world/shared.ts, the london_victorian entries in worldStyles.ts (entry shape).
Starter list (swap freely, keep the character):
Note: residentialExpansion already has amsterdam_canal_house and amsterdam_brick_glass_row; make yours clearly different (bell, neck, step, spout, cornice gables).
D1: bell-gable canal house with hoist beam, Zaanse green timber house, Frisian farmhouse, Delft step-gable (houses); cheese weigh-house market; brown cafe; Amsterdam School brick rowhouse (townhouse); Wassenaar thatched villa.
D2: Het Schip-style expressive brick block, Kiefhoek white functionalist row, tilted cube houses cluster, Silodam stacked colours (apartments); Haarlem hofje court (townhouse), De Stijl Rietveld-style villa; Markthal arch; Delft brewery tavern; Bijenkorf-style store, Groothandelsgebouw long block (emporiums); Berlage-style brick exchange (bank).
D3: De Rotterdam (stacked shifted blocks), Maastoren, Delftse Poort (two sawn towers), Rembrandt Tower, Mahler 4, A'DAM Tower, Hoftoren, Willemswerf (white sliced), Timmerhuis (stepped pixel), Erasmus-side office as offices; Red Apple, Montevideo, New Orleans tower, Zalmhaven as apartments; glass-atrium emporium; ABN AMRO-style bank.
Signature: red/brown brick, white frames, gables, canal stoops, bicycles, bold Rotterdam modern.
Group key for check.sh: dutch
