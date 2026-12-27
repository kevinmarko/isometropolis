/**
 * Lazy-loaded world architectural theme pack: world-modern
 * Auto-registers into catalogRegistry.ts when imported.
 */
import { registerWorldStyleEntries, type WorldStyleBuilderEntry } from '../catalogRegistry.ts';
import { buildGlassAtriumCafe, buildGlassBauhausTownhouse, buildGlassBladeMonolith, buildGlassCantileverCrown, buildGlassCantileverLoft, buildGlassCrystalTerrace, buildGlassDiagridSpire, buildGlassExoskeletonTower, buildGlassGalleriaBlock, buildGlassHelixPortal, buildGlassLoftStudio, buildGlassLouverExchange, buildGlassPavilionVilla, buildGlassSkybridgeDuplex, buildGlassSlopedSolarSail, buildGlassStackedCubes, buildGlassSteppedCrystal, buildGlassTwinSkybridge, buildGlassTwistingPrism, buildGlassWaveFacadeBlock } from '../world/glassMetropolisBuildings.ts';
import { buildSolarBambooCafe, buildSolarBiophilicTwin, buildSolarBotanicArcade, buildSolarCascadingOasis, buildSolarEarthshipVilla, buildSolarEmeraldSpire, buildSolarGeodesicHall, buildSolarGreenhouseMarket, buildSolarHangingArcology, buildSolarHangingGardenBlock, buildSolarHelixTimberTower, buildSolarLotusCrownTower, buildSolarPantheonDomeTower, buildSolarSolarCanopyTower, buildSolarTerraceCommons, buildSolarTimberCoop, buildSolarTimberCottage, buildSolarVerticalForest, buildSolarWaterGardenLoft, buildSolarWindSpire } from '../world/solarpunkBuildings.ts';
import { buildNeoSeoulApgujeongFlats, buildNeoSeoulCheonggyeSkybridge, buildNeoSeoulCyberDiagrid, buildNeoSeoulDongdaemunCurve, buildNeoSeoulEuljiroShop, buildNeoSeoulGangnamMediaBlock, buildNeoSeoulHanRiverCrown, buildNeoSeoulHanokNeon, buildNeoSeoulHongdaeCafe, buildNeoSeoulItaewonVilla, buildNeoSeoulLotteSpire, buildNeoSeoulMapoNeonTerrace, buildNeoSeoulMyeongdongArcade, buildNeoSeoulNamsanHoloTower, buildNeoSeoulNeonArcology, buildNeoSeoulPulseMonolith, buildNeoSeoulSeongsuLoft, buildNeoSeoulSynthApex, buildNeoSeoulYeouidoFinBlade, buildNeoSeoulYongsanTechHub } from '../world/neoSeoulBuildings.ts';
import { HONG_KONG_ENTRIES } from '../world/hongKongBuildings.ts';
import { GULF_ENTRIES } from '../world/gulfBuildings.ts';

export const MODERN_WORLD_ENTRIES: readonly WorldStyleBuilderEntry[] = [
  { name: 'glassPavilionVilla', label: 'Miesian Cantilevered Glass Pavilion', city: 'Glass Metropolis', density: 1, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassPavilionVilla, st: 'house' },
  { name: 'glassAtriumCafe', label: 'Corner Skylight-Atrium Espresso Bar', city: 'Glass Metropolis', density: 1, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassAtriumCafe, st: 'tavern' },
  { name: 'glassBauhausTownhouse', label: 'Bauhaus Ribbon-Window Cube Townhouse', city: 'Glass Metropolis', density: 1, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassBauhausTownhouse, st: 'house' },
  { name: 'glassLoftStudio', label: 'Double-Height Steel & Glass Studio', city: 'Glass Metropolis', density: 1, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassLoftStudio, st: 'market' },
  { name: 'glassGalleriaBlock', label: 'Vaulted Glass-Atrium Commercial Galleria', city: 'Glass Metropolis', density: 2, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassGalleriaBlock, st: 'emporium' },
  { name: 'glassCantileverLoft', label: 'Offset Cantilevered Glass Condo Block', city: 'Glass Metropolis', density: 2, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassCantileverLoft, st: 'apartment' },
  { name: 'glassLouverExchange', label: 'Brushed-Steel Louvered Tech Office', city: 'Glass Metropolis', density: 2, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassLouverExchange, st: 'bank' },
  { name: 'glassSkybridgeDuplex', label: 'Twin Mid-Rise Glass Sky-Bridge Blocks', city: 'Glass Metropolis', density: 2, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassSkybridgeDuplex, st: 'townhouse' },
  { name: 'glassCrystalTerrace', label: 'Faceted Curtain-Wall Terraced Block', city: 'Glass Metropolis', density: 2, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassCrystalTerrace, st: 'villa' },
  { name: 'glassWaveFacadeBlock', label: 'Stepped-Ribbon Glass Media Center', city: 'Glass Metropolis', density: 2, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassWaveFacadeBlock, st: 'emporium' },
  { name: 'glassDiagridSpire', label: 'Silver-Steel Diagrid Crystalline Spire', city: 'Glass Metropolis', density: 3, skyscraper: true, theme: 'glass_metropolis', fn: buildGlassDiagridSpire, st: 'office_tower' },
  { name: 'glassTwinSkybridge', label: 'Twin Glass Megatowers with Sky-Bridge', city: 'Glass Metropolis', density: 3, skyscraper: true, theme: 'glass_metropolis', fn: buildGlassTwinSkybridge, st: 'office_tower' },
  { name: 'glassTwistingPrism', label: 'Twisting Chamfered Glass Prism Tower', city: 'Glass Metropolis', density: 3, skyscraper: true, theme: 'glass_metropolis', fn: buildGlassTwistingPrism, st: 'office_tower' },
  { name: 'glassCantileverCrown', label: 'Cantilevered Observation Skyscraper', city: 'Glass Metropolis', density: 3, skyscraper: true, theme: 'glass_metropolis', fn: buildGlassCantileverCrown, st: 'office_tower' },
  { name: 'glassBladeMonolith', label: 'Razor-Beveled Azure Glass Blade', city: 'Glass Metropolis', density: 3, skyscraper: true, theme: 'glass_metropolis', fn: buildGlassBladeMonolith, st: 'office_tower' },
  { name: 'glassStackedCubes', label: 'Shifted Floating Glass-Cube Tower', city: 'Glass Metropolis', density: 3, skyscraper: true, theme: 'glass_metropolis', fn: buildGlassStackedCubes, st: 'apartment' },
  { name: 'glassSteppedCrystal', label: 'Cascading Faceted Crystal Setback Tower', city: 'Glass Metropolis', density: 3, skyscraper: true, theme: 'glass_metropolis', fn: buildGlassSteppedCrystal, st: 'office_tower' },
  { name: 'glassExoskeletonTower', label: 'Exposed White-Steel Exoskeleton Tower', city: 'Glass Metropolis', density: 3, skyscraper: true, theme: 'glass_metropolis', fn: buildGlassExoskeletonTower, st: 'office_tower' },
  { name: 'glassSlopedSolarSail', label: 'Swept Angled-Crown Solar Sail Tower', city: 'Glass Metropolis', density: 3, skyscraper: true, theme: 'glass_metropolis', fn: buildGlassSlopedSolarSail, st: 'office_tower' },
  { name: 'glassHelixPortal', label: 'Monumental Split-Atrium Portal Tower', city: 'Glass Metropolis', density: 3, skyscraper: true, theme: 'glass_metropolis', fn: buildGlassHelixPortal, st: 'office_tower' },
  { name: 'solarTimberCottage', label: 'Biophilic Cedar & Green-Roof Cottage', city: 'Living Pantheon Solarpunk', density: 1, skyscraper: false, theme: 'living_pantheon', fn: buildSolarTimberCottage, st: 'house' },
  { name: 'solarGreenhouseMarket', label: 'Arched Glass-Conservatory Farm Market', city: 'Living Pantheon Solarpunk', density: 1, skyscraper: false, theme: 'living_pantheon', fn: buildSolarGreenhouseMarket, st: 'market' },
  { name: 'solarBambooCafe', label: 'Pergola-Canopy Solar Garden Café', city: 'Living Pantheon Solarpunk', density: 1, skyscraper: false, theme: 'living_pantheon', fn: buildSolarBambooCafe, st: 'tavern' },
  { name: 'solarEarthshipVilla', label: 'Terraced Limestone & Planter Solar Villa', city: 'Living Pantheon Solarpunk', density: 1, skyscraper: false, theme: 'living_pantheon', fn: buildSolarEarthshipVilla, st: 'house' },
  { name: 'solarHangingGardenBlock', label: 'Cascading Hanging-Garden Timber Block', city: 'Living Pantheon Solarpunk', density: 2, skyscraper: false, theme: 'living_pantheon', fn: buildSolarHangingGardenBlock, st: 'apartment' },
  { name: 'solarGeodesicHall', label: 'Glulam & Geodesic Skylight Atrium Hall', city: 'Living Pantheon Solarpunk', density: 2, skyscraper: false, theme: 'living_pantheon', fn: buildSolarGeodesicHall, st: 'emporium' },
  { name: 'solarBotanicArcade', label: 'Limestone Colonnade & Vine Galleria', city: 'Living Pantheon Solarpunk', density: 2, skyscraper: false, theme: 'living_pantheon', fn: buildSolarBotanicArcade, st: 'emporium' },
  { name: 'solarTerraceCommons', label: 'Stepped Amphitheater-Roof Eco-Block', city: 'Living Pantheon Solarpunk', density: 2, skyscraper: false, theme: 'living_pantheon', fn: buildSolarTerraceCommons, st: 'villa' },
  { name: 'solarTimberCoop', label: 'Cross-Laminated Timber Solar Co-op', city: 'Living Pantheon Solarpunk', density: 2, skyscraper: false, theme: 'living_pantheon', fn: buildSolarTimberCoop, st: 'townhouse' },
  { name: 'solarWaterGardenLoft', label: 'Rooftop Pond & Glass-Pavilion Loft', city: 'Living Pantheon Solarpunk', density: 2, skyscraper: false, theme: 'living_pantheon', fn: buildSolarWaterGardenLoft, st: 'bank' },
  { name: 'solarVerticalForest', label: 'Vertical Forest Mass-Timber Tower', city: 'Living Pantheon Solarpunk', density: 3, skyscraper: true, theme: 'living_pantheon', fn: buildSolarVerticalForest, st: 'apartment' },
  { name: 'solarPantheonDomeTower', label: 'Skylight-Oculus Pantheon Skyscraper', city: 'Living Pantheon Solarpunk', density: 3, skyscraper: true, theme: 'living_pantheon', fn: buildSolarPantheonDomeTower, st: 'office_tower' },
  { name: 'solarWindSpire', label: 'Split-Portal Wind-Turbine Eco-Spire', city: 'Living Pantheon Solarpunk', density: 3, skyscraper: true, theme: 'living_pantheon', fn: buildSolarWindSpire, st: 'office_tower' },
  { name: 'solarHangingArcology', label: 'Terraced Hanging-Garden Arcology', city: 'Living Pantheon Solarpunk', density: 3, skyscraper: true, theme: 'living_pantheon', fn: buildSolarHangingArcology, st: 'office_tower' },
  { name: 'solarHelixTimberTower', label: 'Rotating Biophilic Timber-Fin Tower', city: 'Living Pantheon Solarpunk', density: 3, skyscraper: true, theme: 'living_pantheon', fn: buildSolarHelixTimberTower, st: 'apartment' },
  { name: 'solarLotusCrownTower', label: 'Petaled Glass-Conservatory Crown Tower', city: 'Living Pantheon Solarpunk', density: 3, skyscraper: true, theme: 'living_pantheon', fn: buildSolarLotusCrownTower, st: 'office_tower' },
  { name: 'solarSolarCanopyTower', label: 'Flared Photovoltaic-Canopy Tower', city: 'Living Pantheon Solarpunk', density: 3, skyscraper: true, theme: 'living_pantheon', fn: buildSolarSolarCanopyTower, st: 'office_tower' },
  { name: 'solarCascadingOasis', label: 'Asymmetric Green-Terrace Oasis Tower', city: 'Living Pantheon Solarpunk', density: 3, skyscraper: true, theme: 'living_pantheon', fn: buildSolarCascadingOasis, st: 'apartment' },
  { name: 'solarBiophilicTwin', label: 'Twin Mass-Timber Sky-Forest Towers', city: 'Living Pantheon Solarpunk', density: 3, skyscraper: true, theme: 'living_pantheon', fn: buildSolarBiophilicTwin, st: 'office_tower' },
  { name: 'solarEmeraldSpire', label: 'Glulam-Diagrid & Botanical Dome Spire', city: 'Living Pantheon Solarpunk', density: 3, skyscraper: true, theme: 'living_pantheon', fn: buildSolarEmeraldSpire, st: 'office_tower' },
  { name: 'neoSeoulHanokNeon', label: 'Bukchon Neon-Eaved Hanok', city: 'Neo-Seoul', density: 1, skyscraper: false, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulHanokNeon, st: 'house' },
  { name: 'neoSeoulEuljiroShop', label: 'Euljiro Cyber-Alley Shopfront', city: 'Neo-Seoul', density: 1, skyscraper: false, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulEuljiroShop, st: 'market' },
  { name: 'neoSeoulHongdaeCafe', label: 'Hongdae Holo-Glass Night Café', city: 'Neo-Seoul', density: 1, skyscraper: false, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulHongdaeCafe, st: 'tavern' },
  { name: 'neoSeoulItaewonVilla', label: 'Itaewon Cantilevered Cyber Villa', city: 'Neo-Seoul', density: 1, skyscraper: false, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulItaewonVilla, st: 'house' },
  { name: 'neoSeoulSeongsuLoft', label: 'Seongsu Slate & Neon Loft', city: 'Neo-Seoul', density: 2, skyscraper: false, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulSeongsuLoft, st: 'apartment' },
  { name: 'neoSeoulGangnamMediaBlock', label: 'Gangnam Holo-Billboard Block', city: 'Neo-Seoul', density: 2, skyscraper: false, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulGangnamMediaBlock, st: 'emporium' },
  { name: 'neoSeoulMyeongdongArcade', label: 'Myeongdong Double-Neon Arcade', city: 'Neo-Seoul', density: 2, skyscraper: false, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulMyeongdongArcade, st: 'emporium' },
  { name: 'neoSeoulApgujeongFlats', label: 'Apgujeong Violet-Trim Residences', city: 'Neo-Seoul', density: 2, skyscraper: false, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulApgujeongFlats, st: 'townhouse' },
  { name: 'neoSeoulYongsanTechHub', label: 'Yongsan Octagonal Holo-Hub', city: 'Neo-Seoul', density: 2, skyscraper: false, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulYongsanTechHub, st: 'bank' },
  { name: 'neoSeoulMapoNeonTerrace', label: 'Mapo Neo-Hanok Terrace Block', city: 'Neo-Seoul', density: 2, skyscraper: false, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulMapoNeonTerrace, st: 'villa' },
  { name: 'neoSeoulLotteSpire', label: 'Jamsil Tapered Cyber Spire', city: 'Neo-Seoul', density: 3, skyscraper: true, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulLotteSpire, st: 'office_tower' },
  { name: 'neoSeoulDongdaemunCurve', label: 'Dongdaemun Twisting Titanium Tower', city: 'Neo-Seoul', density: 3, skyscraper: true, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulDongdaemunCurve, st: 'office_tower' },
  { name: 'neoSeoulNamsanHoloTower', label: 'Namsan Holographic Observation Spire', city: 'Neo-Seoul', density: 3, skyscraper: true, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulNamsanHoloTower, st: 'office_tower' },
  { name: 'neoSeoulCheonggyeSkybridge', label: 'Cheonggye Twin Cyber Skybridge', city: 'Neo-Seoul', density: 3, skyscraper: true, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulCheonggyeSkybridge, st: 'office_tower' },
  { name: 'neoSeoulCyberDiagrid', label: 'Teheran-ro Neon Diagrid Tower', city: 'Neo-Seoul', density: 3, skyscraper: true, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulCyberDiagrid, st: 'office_tower' },
  { name: 'neoSeoulYeouidoFinBlade', label: 'Yeouido Amber-Fin Blade Tower', city: 'Neo-Seoul', density: 3, skyscraper: true, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulYeouidoFinBlade, st: 'office_tower' },
  { name: 'neoSeoulSynthApex', label: 'Gangnam Stepped Synth Apex', city: 'Neo-Seoul', density: 3, skyscraper: true, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulSynthApex, st: 'office_tower' },
  { name: 'neoSeoulNeonArcology', label: 'Songdo Stepped Neon Arcology', city: 'Neo-Seoul', density: 3, skyscraper: true, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulNeonArcology, st: 'apartment' },
  { name: 'neoSeoulPulseMonolith', label: 'Seocho Tri-Band Pulse Monolith', city: 'Neo-Seoul', density: 3, skyscraper: true, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulPulseMonolith, st: 'apartment' },
  { name: 'neoSeoulHanRiverCrown', label: 'Han River Neo-Pagoda Megatower', city: 'Neo-Seoul', density: 3, skyscraper: true, theme: 'neo_seoul_cyberpunk', fn: buildNeoSeoulHanRiverCrown, st: 'office_tower' },
  ...HONG_KONG_ENTRIES,
  ...GULF_ENTRIES,
];

registerWorldStyleEntries('world-modern', MODERN_WORLD_ENTRIES);
