# Builder 18: rwHomes
File: src/render3d/buildings/realWorld/globalHomes.ts (exists; fill the exported GLOBAL_HOME_DESIGNS array, keep its name and type). Salt band 3850-3899.
Pool: real-world looks (selectRealWorldDesign in realWorld/index.ts; 35% of eligible lots take one). Entry: RealWorldDesign { id: snake_case unique, structure, label, inspiredBy: 'Real Building, City', minEra, maxEra?, minArea?, maxArea?, build: (lot) => void } (type-only import from './types.ts'; keepColours wrapping is applied by index.ts, do not do it yourself). One structure per entry.
Structures: house, townhouse, villa, apartment (spread 9/8/8/10).
Research each real building first with WebSearch (mode standard, several queries per turn, parallel) and write verified facts (height or floors, shape, materials, signature features) in a comment above each builder, plus 'not verified:' items. Recognisability at the iso angle comes from outline and signature props, not fine dark detail. Do not copy a protected artwork or logo; model architecture only. Grep existing REAL_WORLD_DESIGNS (realWorld/*.ts) and avoid doubles of an already-modelled building.
Era: use minEra honestly (the real building's style age mapped to the 1..5 style eras; Age III = 4-5).
Starter list (swap freely, all must be real buildings):
Houses: Fallingwater (Bear Run), Farnsworth House, Villa Savoye, Glass House (New Canaan), Casa Batllo-style not allowed,Gamble House (Pasadena), Eames House, Schroder House (Utrecht), Villa Mairea, Casa Luis Barragan (Mexico City), Maison de Verre, Sydney Rose Seidler house.
Townhouses: Paris Rue Mallet-Stevens, Bath Royal Crescent,Painted Ladies (SF), Rainbow Row (Charleston) if not already there, Dublin Georgian doors, Kyoto Gion machiya row, Amsterdam Jordaan, Cologne Rheinauhafen.
Villas: Villa Rotonda, Villa d'Este, Villa Tugendhat (Brno), Casa Malaparte (Capri), Villa Necchi Campiglio, Chateau de Chenonceau-style (not castle), Villa Lante, Ennis House.
Apartments:Habitat 67 (Montreal), Unite d'Habitation (Marseille), Barbican (London), Dakota, Isokon Building (London), Karl-Marx-Hof (Vienna), Kavanagh, Highpoint (London), Narkomfin (Moscow), Hundertwasserhaus (Vienna), Walden 7 (Barcelona), Torre Velasca (Milan).
grep existing designs; skip if present and pick another real building.
Group key for check.sh: rwHomes
