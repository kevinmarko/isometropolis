# Builder 2: chicago
File: src/render3d/buildings/world/chicagoBuildings.ts (exists; fill the exported CHICAGO_ENTRIES array, keep its name and type). Salt band 3050-3099.
Pool: new painted district theme `chicago_prairie` ("Chicago School & Prairie Skyline"). Entry (WorldStyleBuilderEntry, type-only import from '../worldStyles.ts'; never import runtime values from it, it imports your file):
{ name: 'chiXxx', label, city: 'Chicago', density: 1|2|3, skyscraper: density === 3, theme: 'chicago_prairie', fn, st }.
Exact mix (the test checks it): D1 8 = 4 house, 1 market, 1 tavern, 1 townhouse, 1 villa. D2 11 = 4 apartment, 2 townhouse/villa, 1 market, 1 tavern, 2 emporium, 1 bank. D3 16 = 10 office_tower, 4 apartment, 1 emporium, 1 bank. Heights at 2x2 (add-building 2c): D1 ~0.22-0.42 (test max 0.85), D2 ~0.45-0.74, D3 ~1.15-2.15 with varied peaks (test needs > 1.0), no flat plateau.
Siblings: world/londonVictorianBuildings.ts, world/neoSeoulBuildings.ts, world/shared.ts, the london_victorian entries in worldStyles.ts (entry shape).
Starter list (swap freely, keep the character):
D1: Prairie School house with deep hipped eaves, brick bungalow, greystone two-flat, balloon-frame workers' cottage (houses); Maxwell Street market stalls; Wrigleyville corner tavern; Pullman brick rowhouse (townhouse); Oak Park Queen Anne villa.
D2: courtyard apartment building, three-flat, Lincoln Park walk-up, Chicago-window loft block (apartments); Gold Coast mansion, Astor Street townhouse; Fulton Market food hall; jazz-lounge tavern; Reliance-style terracotta store, ironwork corner store (emporiums); light-court bank.
D3: Willis Tower (bundled tubes), John Hancock Center (tapered X-braced), Aon Center, Tribune Tower (Gothic crown), Wrigley Building (white terracotta clock), Board of Trade (Deco, statue crown), Carbide & Carbon (green-gold), 311 South Wacker (lit crown), Two Prudential Plaza (spire), Monadnock-style brick slab as offices; Aqua Tower (wavy balconies), Marina City (corn cobs), Lake Point Tower (Y plan), 860-880 Lake Shore Drive (Mies) as apartments; Merchandise Mart-ish emporium; colonnaded bank.
Signature: Chicago windows, terracotta, steel frames, rooftop water tanks, El-train feel.
Group key for check.sh: chicago
