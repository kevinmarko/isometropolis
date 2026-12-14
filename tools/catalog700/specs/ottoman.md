# Builder 6: ottoman
File: src/render3d/buildings/world/ottomanBuildings.ts (exists; fill the exported OTTOMAN_ENTRIES array, keep its name and type). Salt band 3250-3299.
Pool: new painted district theme `ottoman_bosphorus` ("Ottoman & Bosphorus Skyline"). Entry (WorldStyleBuilderEntry, type-only import from '../worldStyles.ts'; never import runtime values from it, it imports your file):
{ name: 'ottoXxx', label, city: 'Istanbul' (or 'Bursa', 'Safranbolu', 'Mardin', 'Izmir'), density: 1|2|3, skyscraper: density === 3, theme: 'ottoman_bosphorus', fn, st }.
Exact mix (the test checks it): D1 8 = 4 house, 1 market, 1 tavern, 1 townhouse, 1 villa. D2 11 = 4 apartment, 2 townhouse/villa, 1 market, 1 tavern, 2 emporium, 1 bank. D3 16 = 10 office_tower, 4 apartment, 1 emporium, 1 bank. Heights at 2x2 (add-building 2c): D1 ~0.22-0.42 (test max 0.85), D2 ~0.45-0.74, D3 ~1.15-2.15 with varied peaks (test needs > 1.0), no flat plateau.
Siblings: world/londonVictorianBuildings.ts, world/neoSeoulBuildings.ts, world/shared.ts, the london_victorian entries in worldStyles.ts (entry shape).
Starter list (swap freely, keep the character):
No mosques or minarets (these are housing/commerce/office lots); domes are fine on bazaars, hamam-style halls and banks.
D1: Safranbolu timber konak with cantilevered upper floor, Cappadocian carved-stone house, Black Sea timber house, Mardin honey-stone house (houses); arasta spice stalls; kahvehane tea garden (tavern); Balat colourful timber row (townhouse); Bosphorus yali villa.
D2: Pera Art Nouveau flats (bay oriels), Kamondo-style neo-Baroque block, Cihangir flats with cumba bays, Izmir Levantine block (apartments); Ortakoy waterfront townhouse, Bursa konak villa; Spice Bazaar L-hall with domes; meyhane; Grand Bazaar domed hall, Pera passage arcade (emporiums); Ottoman Bank-style neoclassical bank.
D3: Levent and Maslak towers: twin tower, sky-garden tower, Skyland twins, Diamond-shaped crown tower, slab, etc. as offices; stepped residential, mixed residential, Bosphorus view tower, renewal block (apartments); canyon-mall emporium; tulip-crowned bank tower.
Signature: timber oriels (cumba), wide eaves, lead-grey domes lifted above 22% luminance, Iznik blue accents, tulip motifs, terracotta roofs.
Group key for check.sh: ottoman
