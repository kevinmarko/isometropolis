# Builder 19: rwCommerce
File: src/render3d/buildings/realWorld/globalCommerce.ts (exists; fill the exported GLOBAL_COMMERCE_DESIGNS array, keep its name and type). Salt band 3900-3949.
Pool: real-world looks (selectRealWorldDesign in realWorld/index.ts; 35% of eligible lots take one). Entry: RealWorldDesign { id: snake_case unique, structure, label, inspiredBy: 'Real Building, City', minEra, maxEra?, minArea?, maxArea?, build: (lot) => void } (type-only import from './types.ts'; keepColours wrapping is applied by index.ts, do not do it yourself). One structure per entry.
Structures: office_tower, emporium, market, tavern, bank, bistro, grocer, taproom, cocktail_bar, boutique_arcade, department_store, showroom, business_park, data_center, factory, warehouse, workshop, stock_exchange (about 12 offices, 8 shops/eateries, 6 industrial, 5 banks/exchanges/other). Offices use emitCurtainRingStack and keep to Lot sizes up to 3x3.
Research each real building first with WebSearch (mode standard, several queries per turn, parallel) and write verified facts (height or floors, shape, materials, signature features) in a comment above each builder, plus 'not verified:' items. Recognisability at the iso angle comes from outline and signature props, not fine dark detail. Do not copy a protected artwork or logo; model architecture only. Grep existing REAL_WORLD_DESIGNS (realWorld/*.ts) and avoid doubles of an already-modelled building.
Era: use minEra honestly (the real building's style age mapped to the 1..5 style eras; Age III = 4-5).
Starter list (swap freely, all must be real buildings):
Offices: Seagram Building, Lever House, Flatiron Building, Woolworth Building, Transamerica Pyramid,Lloyd's Building, Commerzbank Tower, Torre Agbar,Salesforce Tower, Hearst Tower, Bloomberg London,Edificio Telefonica,Bank of America Tower NYC.
Shops/eateries: Harrods (London), Galeries Lafayette dome (Paris), GUM (Moscow), Selfridges, KaDeWe, Le Bon Marche, Tsukiji-style market hall,Boqueria (Barcelona), Mercado de San Miguel, Katz's Delicatessen, Cafe Central (Vienna), Flore, Hofbrauhaus (Munich).
Industry: Fagus Factory, Van Nelle Factory (Rotterdam), AEG Turbine Hall,Zollverein coal mine, Guinness Storehouse,Hoover Building, Bayer, Sulzer.
Banks/exchanges: Bank of England, Banca d'Italia, Wall Street NYSE facade, Amsterdam Beurs, Federal Reserve NY.
grep existing designs; skip if present and pick another real building.
Group key for check.sh: rwCommerce
