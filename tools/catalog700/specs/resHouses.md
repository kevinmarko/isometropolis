# Builder 7: resHouses
File: src/render3d/buildings/catalog/resHouses.ts (exists; fill the exported RES_HOUSES_CATALOG array, keep its name and type). Salt band 3300-3349.
Pool: residential expansion pool that auto-era zones grow (selectResidentialExpansionEntry in residentialExpansion.ts). Entry: ResidentialExpansionEntry { id: snake_case, label, style, fn, structures: ['house'], minEra, maxEra? }; type-only import from '../residentialExpansion.ts' (never runtime values, it imports your file). You may import runtime helpers from kit.ts, world/shared.ts, homeVariants.ts, heroKit.ts, residentialExpansion2.ts.
Detached houses on 1x1 and 2x2 lots with yards, gardens, fences, paths.
Sibling: residentialExpansion2.ts (mkCtx, porchLantern, frontDoor, waterBasin patterns; copy small helpers). Grep RESIDENTIAL_EXPANSION_VARIANTS, HOME_VARIANTS and realWorld/homes.ts + moreHomes.ts so you do not redo an existing style.
Era spread: 12 Age I (minEra 1), 12 Age II (minEra 2-3), 11 Age III (minEra 4-5). Age I uses no plate glass or concrete. Avoid Hong Kong, Chicago, Gulf, Latin American, Dutch and Istanbul styles (other agents' themes).
Starter list (swap freely):
Age I: Ndebele painted homestead, Kerala nalukettu, Russian izba with carved trim, Hebridean blackhouse, Zakopane timber house, Cape Dutch gabled homestead, Mongolian ger cluster with fence, Toraja tongkonan, Malay kampung stilt house, Swahili coral-stone house, Basque baserri, Apulian trulli cluster.
Age II: American Foursquare, shotgun house, dogtrot cabin, Creole cottage, Second Empire mansard house, Carpenter Gothic cottage, Dutch Colonial gambrel, Tudor Revival, Spanish Eclectic stucco, Pennsylvania stone farmhouse, Cotswold limestone cottage, Sears kit bungalow.
Age III: ranch rambler with carport, Eichler atrium house, Usonian, Brutalist concrete house, passive-house cube, container home, Earthship, tiny-house cluster, barndominium, 3D-printed dome house, modern farmhouse with solar sawtooth.
Group key for check.sh: resHouses
