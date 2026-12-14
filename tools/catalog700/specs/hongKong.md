# Builder 1: hongKong
File: src/render3d/buildings/world/hongKongBuildings.ts (exists; fill the exported HONG_KONG_ENTRIES array, keep its name and type). Salt band 3000-3049.
Pool: new painted district theme `hong_kong_kowloon` ("Hong Kong Kowloon & Victoria Harbour"). Entry (WorldStyleBuilderEntry, type-only import from '../worldStyles.ts'; never import runtime values from it, it imports your file):
{ name: 'hkXxx', label, city: 'Hong Kong', density: 1|2|3, skyscraper: density === 3, theme: 'hong_kong_kowloon', fn, st }.
Exact mix (the test checks it): D1 8 = 4 house, 1 market, 1 tavern, 1 townhouse, 1 villa. D2 11 = 4 apartment, 2 townhouse/villa, 1 market, 1 tavern, 2 emporium, 1 bank. D3 16 = 10 office_tower, 4 apartment, 1 emporium, 1 bank. Heights at 2x2 (add-building 2c): D1 ~0.22-0.42 (test max 0.85), D2 ~0.45-0.74, D3 ~1.15-2.15 with varied peaks (test needs > 1.0), no flat plateau.
Siblings: world/londonVictorianBuildings.ts, world/neoSeoulBuildings.ts, world/shared.ts, the london_victorian entries in worldStyles.ts (entry shape).
Starter list (swap freely, keep the character):
D1: Kowloon tong lau shophouse, Tai O stilt house, Hakka walled-village house, Peak colonial bungalow (houses); dai pai dong stall court (market); cha chaan teng (tavern); Sheung Wan arcaded tong lau (townhouse); Repulse Bay villa.
D2: Mong Kok neon walk-up, Quarry Bay 'Monster Building' slab, Choi Hung rainbow estate block, Chungking-style mansions (apartments); Mid-Levels Art Deco townhouse, Shek O villa; Temple Street market hall; Lan Kwai Fong terrace bar; Western Market Edwardian hall, Mong Kok mall (emporiums); domed colonial bank.
D3: Bank of China Tower (triangulated prism), HSBC Main Building (hung exoskeleton), ICC, IFC Two, Central Plaza (pyramid mast), The Center (neon bands), Lippo Centre (bolt-on bays), Jardine House (round windows), Cheung Kong Center, Hopewell Centre (cylinder) as offices; The Arch, Highcliff, Harbourfront Landmark, public-housing tower as apartments; Times Square HK (emporium); Standard Chartered tower (bank).
Signature: projecting neon signs (0.90-2.0 band only), bamboo scaffolding, rooftop water tanks, laundry poles, A/C units, LED crowns.
Group key for check.sh: hongKong
