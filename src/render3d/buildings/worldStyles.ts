/**
 * Real-world architectural building styles (NYC Brownstone & Pre-War, Parisian Haussmann & Beaux-Arts,
 * Tokyo Contemporary & Machiya, Nordic Timber & Mass-Timber).
 *
 * Pure deterministic builders using reserved salts 461–469. All emissive faces are strictly gated on
 * `lit > 0 && !boarded`, and all facade projections keep clean offsets so zero coplanar faces z-fight.
 */
import { baseDesignsOnly, latticeXY, seededR, seededXY } from './designSeed.ts';
import type { DistrictArchTheme, StructureType } from '../../types.ts';
import type { VisualDistrict } from './districtStyle.ts';
import { Lot, hash01 } from './kit.ts';
import type { LotBuilder } from './registry.ts';
import { stratifiedIndex } from './spatialVariety.ts';
import { dressEntry } from './world/signature.ts';
import { buildNordicBarcodeRow, buildNordicKarlatornet, buildNordicMjostarnet, buildNordicTurningTorso, buildNycChrysler, buildNycEmpireState, buildNycFlatiron, buildNycOneWtc, buildParisGrandMagasin, buildParisGrandeArche, buildParisTourFirst, buildParisTourMontparnasse, buildTokyoAzabudaiTower, buildTokyoCocoonTower, buildTokyoMetroGov, buildTokyoMoriTower } from './worldSkyscrapers.ts';
import { buildNyc30Rock, buildNyc432Park, buildNycBodega, buildNycCarriageHouse, buildNycCitigroupCenter, buildNycDiner, buildNycDumboLoft, buildNycMidtownHotel, buildNycQueensRowhouse, buildNycSohoCastIron, buildNycUwsLimestone } from './world/nycBuildings.ts';
import { buildParisArtDecoImmeuble, buildParisBoulangerie, buildParisCanalBistro, buildParisCornerRotunda, buildParisHotelParticulier, buildParisMontmartreAtelier, buildParisStonePavillon, buildParisTourHekla, buildParisTourMajunga, buildParisTourSaintGobain, buildParisTourTotal } from './world/parisBuildings.ts';
import { buildTokyoAkihabaraArcade, buildTokyoCapsuleBlock, buildTokyoDocomoTower, buildTokyoManshon, buildTokyoMicroHouse, buildTokyoOmotesandoBoutique, buildTokyoRamenShop, buildTokyoSetagayaHome, buildTokyoSompoTower, buildTokyoTeaHouse, buildTokyoToranomonTower } from './world/tokyoBuildings.ts';
import { buildNordicBrickKarre, buildNordicBryggenRow, buildNordicFikaCafe, buildNordicFunkisVilla, buildNordicLighthouseAarhus, buildNordicNorraTornen, buildNordicNyhavnHouse, buildNordicSaraKulturhus, buildNordicSteppedTerrace, buildNordicTurfTimber, buildNordicWaterfrontOffice } from './world/nordicBuildings.ts';
import { buildNyc111West57, buildNyc30HudsonYards, buildNyc550Madison, buildNycArtDecoApt, buildNycAutoGarage, buildNycBankOfAmerica, buildNycBronxRowhouse, buildNycCentralParkTower, buildNycChelseaBrick, buildNycCornerPub, buildNycDakotaMansion, buildNycHarlemRenaissance, buildNycHearstTower, buildNycMeatpackingStudio, buildNycMetLife, buildNycOneVanderbilt, buildNycSeagram, buildNycTribecaCastIron, buildNycVictorianFlatbush, buildNycWoolworth } from './world/nycBuildings2.ts';
import { buildParisArtNouveau, buildParisBeauxArtsBank, buildParisBercyBrick, buildParisBookshop, buildParisBrasserie, buildParisButteCottage, buildParisCoeurDefense, buildParisMaraisTownhouse, buildParisOperaImmeuble, buildParisPassageArcade, buildParisRiveGaucheModern, buildParisTourAreva, buildParisTourCarpeDiem, buildParisTourD2, buildParisTourDuo, buildParisTourEqho, buildParisTourGranite, buildParisTourT1, buildParisTourTrinity, buildParisTribunal } from './world/parisBuildings2.ts';
import { buildTokyoAoyamaTimber, buildTokyoBunkyoCivic, buildTokyoCenterBldg, buildTokyoDaikanyamaLoft, buildTokyoGinzaBoutique, buildTokyoIzakaya, buildTokyoKandaOffice, buildTokyoKissaten, buildTokyoKonbini, buildTokyoMarunouchi, buildTokyoMidtownTower, buildTokyoMitsui, buildTokyoNakaginBlock, buildTokyoShibuyaDept, buildTokyoShibuyaScramble, buildTokyoShinjukuPark, buildTokyoSumitomo, buildTokyoSunshine60, buildTokyoTokiwabashi, buildTokyoYanakaHouse } from './world/tokyoBuildings2.ts';
import { buildNordicAaltoBrick, buildNordicBellaSky, buildNordicCactusTowers, buildNordicCitygate, buildNordicCopenhagenSilo, buildNordicFishermanRorbu, buildNordicGothenburgLandshovding, buildNordicIcelandCorrugated, buildNordicJugendBlock, buildNordicKistaScience, buildNordicMajakka, buildNordicMalmoCourtyard, buildNordicOsloFjordApt, buildNordicOsloPlaza, buildNordicPasteursTarn, buildNordicPosthuset, buildNordicRedStuga, buildNordicSaunaPavilion, buildNordicTreet, buildNordicVictoriaTower } from './world/nordicBuildings2.ts';
import { buildNyc220CentralParkSouth, buildNyc270ParkAve, buildNyc40WallStreet, buildNyc53W53, buildNyc70Pine, buildNycAnsoniaHotel, buildNycBeresfordApt, buildNycBrooklynWarehouse, buildNycChinatownTenement, buildNycFlatironLoft, buildNycGEBuilding570Lex, buildNycGramercyClub, buildNycHudsonSquareLoft, buildNycLeverHouse, buildNycOne57, buildNycOneWorldwidePlaza, buildNycParkSlopeLimestone, buildNycQueensBungalow, buildNycRedHookRowhouse, buildNycSpiralHudsonYards } from './world/nycBuildings3.ts';
import { buildParisAuteuilVilla, buildParisBastilleLoft, buildParisBeaubourgLoft, buildParisBellevilleRowhouse, buildParisGrandsMoulins, buildParisIleSaintLouisHouse, buildParisMontparnasseStudio, buildParisPlaceVosgesPavilion, buildParisSaintGermainCafe, buildParisTourAdria, buildParisTourAlto, buildParisTourAriane, buildParisTourAurore, buildParisTourCB21, buildParisTourEgee, buildParisTourLandscape, buildParisTourLink, buildParisTourManhattan, buildParisTourSequana, buildParisTrocaderoBlock } from './world/parisBuildings3.ts';
import { buildTokyoAsakusaShopHouse, buildTokyoEbisuBrickBlock, buildTokyoGrandTokyoNorth, buildTokyoHarajukuFlagship, buildTokyoJiyugaokaTerrace, buildTokyoKabukichoTower, buildTokyoKagurazakaTownhouse, buildTokyoKichijojiBakery, buildTokyoMidtownHibiya, buildTokyoMidtownYaesu, buildTokyoNECSupertower, buildTokyoNakameguroHouse, buildTokyoOtemachiOne, buildTokyoRoppongiGallery, buildTokyoShimbashiOffice, buildTokyoShinMarunouchi, buildTokyoShinjukuILand, buildTokyoShinjukuNomura, buildTokyoToranomonStation, buildTokyoUenoCultureBlock } from './world/tokyoBuildings3.ts';
import { buildNordicAarhusRowhouse, buildNordicBohrsTarn, buildNordicCopenhagen8House, buildNordicDomusVista, buildNordicGothiaEastTower, buildNordicHelsinkiWoodenVilla, buildNordicHotelTorniTampere, buildNordicKineum, buildNordicLillaBommen, buildNordicLoisto, buildNordicLumoOne, buildNordicMalmoBo01Block, buildNordicOsloBrickCourtyard, buildNordicOsloKLP, buildNordicStavangerWhiteHouse, buildNordicStockholmBakery, buildNordicStockholmOne, buildNordicStockholmWaterfront, buildNordicTrondheimWharf, buildNordicUppsalaTimberHall } from './world/nordicBuildings3.ts';
import { buildMedAcropolisCrownTower, buildMedCampanileResidence, buildMedCampanileTower, buildMedCatalanModernista, buildMedCatalanTownhouse, buildMedCycladicHouse, buildMedGenoeseLanterna, buildMedMarseilleLimestone, buildMedMediterraneanBelvedere, buildMedMilaneseVelasca, buildMedNeoclassicArcade, buildMedOsteriaCorner, buildMedPalazzoLoggia, buildMedPantheonRotundaTower, buildMedRomanInsula, buildMedRomanTravertineTower, buildMedSevillePatioBlock, buildMedSolsticePalazzoTower, buildMedTuscanVilla, buildMedVenetianCanalHouse } from './world/mediterraneanBuildings.ts';
import { buildDecoAmberLanternTower, buildDecoBrickTownhouse, buildDecoChevronCourt, buildDecoCopperMansardLoft, buildDecoEmeraldSpire, buildDecoGildedZiggurat, buildDecoGrandDecoExchange, buildDecoMarqueeShop, buildDecoOctagonCrown, buildDecoPylonGallery, buildDecoRadiatorSpire, buildDecoRedBrickCitadel, buildDecoStreamlineApt, buildDecoStreamlineCafe, buildDecoStreamlineSlab, buildDecoSunburstBeacon, buildDecoSunburstCottage, buildDecoSunburstHotel, buildDecoTerracottaExchange, buildDecoTwinPylonTower } from './world/artDecoBuildings.ts';
import { buildGlassAtriumCafe, buildGlassBauhausTownhouse, buildGlassBladeMonolith, buildGlassCantileverCrown, buildGlassCantileverLoft, buildGlassCrystalTerrace, buildGlassDiagridSpire, buildGlassExoskeletonTower, buildGlassGalleriaBlock, buildGlassHelixPortal, buildGlassLoftStudio, buildGlassLouverExchange, buildGlassPavilionVilla, buildGlassSkybridgeDuplex, buildGlassSlopedSolarSail, buildGlassStackedCubes, buildGlassSteppedCrystal, buildGlassTwinSkybridge, buildGlassTwistingPrism, buildGlassWaveFacadeBlock } from './world/glassMetropolisBuildings.ts';
import { buildSolarBambooCafe, buildSolarBiophilicTwin, buildSolarBotanicArcade, buildSolarCascadingOasis, buildSolarEarthshipVilla, buildSolarEmeraldSpire, buildSolarGeodesicHall, buildSolarGreenhouseMarket, buildSolarHangingArcology, buildSolarHangingGardenBlock, buildSolarHelixTimberTower, buildSolarLotusCrownTower, buildSolarPantheonDomeTower, buildSolarSolarCanopyTower, buildSolarTerraceCommons, buildSolarTimberCoop, buildSolarTimberCottage, buildSolarVerticalForest, buildSolarWaterGardenLoft, buildSolarWindSpire } from './world/solarpunkBuildings.ts';
import { filterWorldEntriesForStruct, setWorldThemeSelector } from './catalogRegistry.ts';
import { NYC_WORLD_ENTRIES, buildNycBrownstone, buildNycPreWarTower } from './worldPacks/nycPack.ts';
import { PARIS_WORLD_ENTRIES, buildParisianMansard, buildBeauxArtsPavilion } from './worldPacks/parisPack.ts';
import { TOKYO_WORLD_ENTRIES, buildTokyoMachiya, buildTokyoPencilTower } from './worldPacks/tokyoPack.ts';
import { NORDIC_WORLD_ENTRIES, buildNordicGableHouse, buildNordicMassTimber } from './worldPacks/nordicPack.ts';
import { CLASSIC_WORLD_ENTRIES } from './worldPacks/classicPack.ts';
import { MODERN_WORLD_ENTRIES } from './worldPacks/modernPack.ts';
import { HERITAGE_WORLD_ENTRIES } from './worldPacks/heritagePack.ts';

export {
  buildNycBrownstone,
  buildNycPreWarTower,
  buildParisianMansard,
  buildBeauxArtsPavilion,
  buildTokyoMachiya,
  buildTokyoPencilTower,
  buildNordicGableHouse,
  buildNordicMassTimber,
};
export {
  buildNordicAaltoBrick,
  buildNordicBarcodeRow,
  buildNordicBellaSky,
  buildNordicBrickKarre,
  buildNordicBryggenRow,
  buildNordicCactusTowers,
  buildNordicCitygate,
  buildNordicCopenhagenSilo,
  buildNordicFikaCafe,
  buildNordicFishermanRorbu,
  buildNordicFunkisVilla,
  buildNordicGothenburgLandshovding,
  buildNordicIcelandCorrugated,
  buildNordicJugendBlock,
  buildNordicKarlatornet,
  buildNordicKistaScience,
  buildNordicLighthouseAarhus,
  buildNordicMajakka,
  buildNordicMalmoCourtyard,
  buildNordicMjostarnet,
  buildNordicNorraTornen,
  buildNordicNyhavnHouse,
  buildNordicOsloFjordApt,
  buildNordicOsloPlaza,
  buildNordicPasteursTarn,
  buildNordicPosthuset,
  buildNordicRedStuga,
  buildNordicSaraKulturhus,
  buildNordicSaunaPavilion,
  buildNordicSteppedTerrace,
  buildNordicTreet,
  buildNordicTurfTimber,
  buildNordicTurningTorso,
  buildNordicVictoriaTower,
  buildNordicWaterfrontOffice,
  buildNyc111West57,
  buildNyc30HudsonYards,
  buildNyc30Rock,
  buildNyc432Park,
  buildNyc550Madison,
  buildNycArtDecoApt,
  buildNycAutoGarage,
  buildNycBankOfAmerica,
  buildNycBronxRowhouse,
  buildNycCentralParkTower,
  buildNycChelseaBrick,
  buildNycCornerPub,
  buildNycDakotaMansion,
  buildNycHarlemRenaissance,
  buildNycHearstTower,
  buildNycMeatpackingStudio,
  buildNycMetLife,
  buildNycOneVanderbilt,
  buildNycSeagram,
  buildNycTribecaCastIron,
  buildNycVictorianFlatbush,
  buildNycWoolworth,
  buildParisArtNouveau,
  buildParisBeauxArtsBank,
  buildParisBercyBrick,
  buildParisBookshop,
  buildParisBrasserie,
  buildParisButteCottage,
  buildParisCoeurDefense,
  buildParisMaraisTownhouse,
  buildParisOperaImmeuble,
  buildParisPassageArcade,
  buildParisRiveGaucheModern,
  buildParisTourAreva,
  buildParisTourCarpeDiem,
  buildParisTourD2,
  buildParisTourDuo,
  buildParisTourEqho,
  buildParisTourGranite,
  buildParisTourT1,
  buildParisTourTrinity,
  buildParisTribunal,
  buildTokyoAoyamaTimber,
  buildTokyoBunkyoCivic,
  buildTokyoCenterBldg,
  buildTokyoDaikanyamaLoft,
  buildTokyoGinzaBoutique,
  buildTokyoIzakaya,
  buildTokyoKandaOffice,
  buildTokyoKissaten,
  buildTokyoKonbini,
  buildTokyoMarunouchi,
  buildTokyoMidtownTower,
  buildTokyoMitsui,
  buildTokyoNakaginBlock,
  buildTokyoShibuyaDept,
  buildTokyoShibuyaScramble,
  buildTokyoShinjukuPark,
  buildTokyoSumitomo,
  buildTokyoSunshine60,
  buildTokyoTokiwabashi,
  buildTokyoYanakaHouse,
  buildNycBodega,
  buildNycCarriageHouse,
  buildNycChrysler,
  buildNycCitigroupCenter,
  buildNycDiner,
  buildNycDumboLoft,
  buildNycEmpireState,
  buildNycFlatiron,
  buildNycMidtownHotel,
  buildNycOneWtc,
  buildNycQueensRowhouse,
  buildNycSohoCastIron,
  buildNycUwsLimestone,
  buildParisArtDecoImmeuble,
  buildParisBoulangerie,
  buildParisCanalBistro,
  buildParisCornerRotunda,
  buildParisGrandMagasin,
  buildParisGrandeArche,
  buildParisHotelParticulier,
  buildParisMontmartreAtelier,
  buildParisStonePavillon,
  buildParisTourFirst,
  buildParisTourHekla,
  buildParisTourMajunga,
  buildParisTourMontparnasse,
  buildParisTourSaintGobain,
  buildParisTourTotal,
  buildTokyoAkihabaraArcade,
  buildTokyoAzabudaiTower,
  buildTokyoCapsuleBlock,
  buildTokyoCocoonTower,
  buildTokyoDocomoTower,
  buildTokyoManshon,
  buildTokyoMetroGov,
  buildTokyoMicroHouse,
  buildTokyoMoriTower,
  buildTokyoOmotesandoBoutique,
  buildTokyoRamenShop,
  buildTokyoSetagayaHome,
  buildTokyoSompoTower,
  buildTokyoTeaHouse,
  buildTokyoToranomonTower,
  buildNyc220CentralParkSouth,
  buildNyc270ParkAve,
  buildNyc40WallStreet,
  buildNyc53W53,
  buildNyc70Pine,
  buildNycAnsoniaHotel,
  buildNycBeresfordApt,
  buildNycBrooklynWarehouse,
  buildNycChinatownTenement,
  buildNycFlatironLoft,
  buildNycGEBuilding570Lex,
  buildNycGramercyClub,
  buildNycHudsonSquareLoft,
  buildNycLeverHouse,
  buildNycOne57,
  buildNycOneWorldwidePlaza,
  buildNycParkSlopeLimestone,
  buildNycQueensBungalow,
  buildNycRedHookRowhouse,
  buildNycSpiralHudsonYards,
  buildParisAuteuilVilla,
  buildParisBastilleLoft,
  buildParisBeaubourgLoft,
  buildParisBellevilleRowhouse,
  buildParisGrandsMoulins,
  buildParisIleSaintLouisHouse,
  buildParisMontparnasseStudio,
  buildParisPlaceVosgesPavilion,
  buildParisSaintGermainCafe,
  buildParisTourAdria,
  buildParisTourAlto,
  buildParisTourAriane,
  buildParisTourAurore,
  buildParisTourCB21,
  buildParisTourEgee,
  buildParisTourLandscape,
  buildParisTourLink,
  buildParisTourManhattan,
  buildParisTourSequana,
  buildParisTrocaderoBlock,
  buildTokyoAsakusaShopHouse,
  buildTokyoEbisuBrickBlock,
  buildTokyoGrandTokyoNorth,
  buildTokyoHarajukuFlagship,
  buildTokyoJiyugaokaTerrace,
  buildTokyoKabukichoTower,
  buildTokyoKagurazakaTownhouse,
  buildTokyoKichijojiBakery,
  buildTokyoMidtownHibiya,
  buildTokyoMidtownYaesu,
  buildTokyoNECSupertower,
  buildTokyoNakameguroHouse,
  buildTokyoOtemachiOne,
  buildTokyoRoppongiGallery,
  buildTokyoShimbashiOffice,
  buildTokyoShinMarunouchi,
  buildTokyoShinjukuILand,
  buildTokyoShinjukuNomura,
  buildTokyoToranomonStation,
  buildTokyoUenoCultureBlock,
  buildNordicAarhusRowhouse,
  buildNordicBohrsTarn,
  buildNordicCopenhagen8House,
  buildNordicDomusVista,
  buildNordicGothiaEastTower,
  buildNordicHelsinkiWoodenVilla,
  buildNordicHotelTorniTampere,
  buildNordicKineum,
  buildNordicLillaBommen,
  buildNordicLoisto,
  buildNordicLumoOne,
  buildNordicMalmoBo01Block,
  buildNordicOsloBrickCourtyard,
  buildNordicOsloKLP,
  buildNordicStavangerWhiteHouse,
  buildNordicStockholmBakery,
  buildNordicStockholmOne,
  buildNordicStockholmWaterfront,
  buildNordicTrondheimWharf,
  buildNordicUppsalaTimberHall,
  buildMedAcropolisCrownTower,
  buildMedCampanileResidence,
  buildMedCampanileTower,
  buildMedCatalanModernista,
  buildMedCatalanTownhouse,
  buildMedCycladicHouse,
  buildMedGenoeseLanterna,
  buildMedMarseilleLimestone,
  buildMedMediterraneanBelvedere,
  buildMedMilaneseVelasca,
  buildMedNeoclassicArcade,
  buildMedOsteriaCorner,
  buildMedPalazzoLoggia,
  buildMedPantheonRotundaTower,
  buildMedRomanInsula,
  buildMedRomanTravertineTower,
  buildMedSevillePatioBlock,
  buildMedSolsticePalazzoTower,
  buildMedTuscanVilla,
  buildMedVenetianCanalHouse,
  buildDecoAmberLanternTower,
  buildDecoBrickTownhouse,
  buildDecoChevronCourt,
  buildDecoCopperMansardLoft,
  buildDecoEmeraldSpire,
  buildDecoGildedZiggurat,
  buildDecoGrandDecoExchange,
  buildDecoMarqueeShop,
  buildDecoOctagonCrown,
  buildDecoPylonGallery,
  buildDecoRadiatorSpire,
  buildDecoRedBrickCitadel,
  buildDecoStreamlineApt,
  buildDecoStreamlineCafe,
  buildDecoStreamlineSlab,
  buildDecoSunburstBeacon,
  buildDecoSunburstCottage,
  buildDecoSunburstHotel,
  buildDecoTerracottaExchange,
  buildDecoTwinPylonTower,
  buildGlassAtriumCafe,
  buildGlassBauhausTownhouse,
  buildGlassBladeMonolith,
  buildGlassCantileverCrown,
  buildGlassCantileverLoft,
  buildGlassCrystalTerrace,
  buildGlassDiagridSpire,
  buildGlassExoskeletonTower,
  buildGlassGalleriaBlock,
  buildGlassHelixPortal,
  buildGlassLoftStudio,
  buildGlassLouverExchange,
  buildGlassPavilionVilla,
  buildGlassSkybridgeDuplex,
  buildGlassSlopedSolarSail,
  buildGlassStackedCubes,
  buildGlassSteppedCrystal,
  buildGlassTwinSkybridge,
  buildGlassTwistingPrism,
  buildGlassWaveFacadeBlock,
  buildSolarBambooCafe,
  buildSolarBiophilicTwin,
  buildSolarBotanicArcade,
  buildSolarCascadingOasis,
  buildSolarEarthshipVilla,
  buildSolarEmeraldSpire,
  buildSolarGeodesicHall,
  buildSolarGreenhouseMarket,
  buildSolarHangingArcology,
  buildSolarHangingGardenBlock,
  buildSolarHelixTimberTower,
  buildSolarLotusCrownTower,
  buildSolarPantheonDomeTower,
  buildSolarSolarCanopyTower,
  buildSolarTerraceCommons,
  buildSolarTimberCoop,
  buildSolarTimberCottage,
  buildSolarVerticalForest,
  buildSolarWaterGardenLoft,
  buildSolarWindSpire,
};



export const WORLD_STYLE_THEMES: ReadonlySet<DistrictArchTheme> = new Set<DistrictArchTheme>([
  'nyc_brownstone',
  'parisian_haussmann',
  'tokyo_modern',
  'nordic_timber',
  'classical_mediterranean',
  'brick_art_deco',
  'glass_metropolis',
  'living_pantheon',
  'london_victorian',
  'venetian_waterfront',
  'neo_seoul_cyberpunk',
  'hong_kong_kowloon',
  'chicago_prairie',
  'gulf_arabesque',
  'latin_colonial',
  'dutch_canal',
  'ottoman_bosphorus',
]);

export interface WorldStyleBuilderEntry {
  name: string;
  label: string;
  city: string;
  density: 1 | 2 | 3;
  skyscraper: boolean;
  theme: DistrictArchTheme;
  fn: LotBuilder;
  st: StructureType;
  /**
   * Plan-view family, for the generic themes only. Towers that share a family read as the same building from the iso
   * camera even when they are different designs (three round drums in a row, or three stepped wedding-cake towers, look
   * like one tower repeated), so `pickGenericTheme` lets a tagged family stand only on a sparse set of 1x1 lots. Leave it
   * off for ordinary prisms. A theme tags ONE kind: the slot pattern is shared, so two kinds would fight for the same
   * lots (`towerSilhouetteSpacing.test.ts` checks it).
   */
  silhouette?: 'round' | 'stepped';
}

const CATALOG: ReadonlyArray<WorldStyleBuilderEntry> = [
  ...NYC_WORLD_ENTRIES,
  ...PARIS_WORLD_ENTRIES,
  ...TOKYO_WORLD_ENTRIES,
  ...NORDIC_WORLD_ENTRIES,
  ...CLASSIC_WORLD_ENTRIES,
  ...MODERN_WORLD_ENTRIES,
  ...HERITAGE_WORLD_ENTRIES,
];

/** Every design, each wrapped with its district's finishing pass (yard, roof props, facade details). */
export const WORLD_STYLE_BUILDERS: ReadonlyArray<WorldStyleBuilderEntry> = CATALOG.map(dressEntry);

const ENTRY_BY_NAME: Readonly<Record<string, WorldStyleBuilderEntry>> = Object.fromEntries(
  WORLD_STYLE_BUILDERS.map((entry) => [entry.name, entry])
);

function selectEntryForTheme(
  theme: DistrictArchTheme,
  st: StructureType,
  tx: number,
  ty: number,
  level: number,
  area: number,
  overrideRoll?: number
): WorldStyleBuilderEntry | null {
  const tall = level >= 3 || area >= 4;
  const salt =
    463 +
    theme.length * 31 +
    theme.charCodeAt(0) * 17 +
    st.length * 11 +
    st.charCodeAt(0) * 5 +
    st.charCodeAt(st.length - 1) * 3 +
    (tall ? 7 : 0);
  const pickFromNames = (names: readonly string[], _r?: number): WorldStyleBuilderEntry => {
    const idx =
      overrideRoll !== undefined
        ? Math.min(names.length - 1, Math.floor(Math.max(0, overrideRoll) * names.length))
        : stratifiedIndex(tx, ty, names.length, salt);
    return ENTRY_BY_NAME[names[idx]];
  };
  const r463 = 0;
  switch (theme) {
    case 'nyc_brownstone':
      if (st === 'house') {
        return pickFromNames(
          [
            'nycBrownstone', 'nycQueensRowhouse', 'nycCarriageHouse', 'nycVictorianFlatbush', 'nycBronxRowhouse',
            'nycParkSlopeLimestone', 'nycRedHookRowhouse', 'nycQueensBungalow',
          ],
          r463
        );
      }
      if (st === 'market' || st === 'tavern') {
        return pickFromNames(
          ['nycBodega', 'nycDiner', 'nycCornerPub', 'nycAutoGarage', 'nycChinatownTenement', 'nycCarriageHouse', 'nycBrownstone'],
          r463
        );
      }
      if (st === 'townhouse' || st === 'villa') {
        return pickFromNames(
          [
            'nycSohoCastIron', 'nycUwsLimestone', 'nycDakotaMansion', 'nycTribecaCastIron', 'nycHarlemRenaissance',
            'nycMidtownHotel', 'nycGramercyClub', 'nycAnsoniaHotel', 'nycBeresfordApt', 'nycBrownstone',
          ],
          r463
        );
      }
      if (st === 'bank') {
        return pickFromNames(
          [
            'nycFlatiron', 'nycMidtownHotel', 'nycMeatpackingStudio', 'nycSohoCastIron', 'nycTribecaCastIron',
            'nycHudsonSquareLoft', 'nycSeagram', 'nyc550Madison', 'nycLeverHouse', 'nyc70Pine',
          ],
          r463
        );
      }
      if (st === 'emporium') {
        return pickFromNames(
          tall
            ? [
                'nycFlatiron', 'nyc30Rock', 'nycHearstTower', 'nycOneVanderbilt', 'nyc30HudsonYards', 'nycWoolworth',
                'nyc550Madison', 'nycOneWorldwidePlaza', 'nycSpiralHudsonYards', 'nycDumboLoft', 'nycFlatironLoft', 'nycBrooklynWarehouse',
              ]
            : [
                'nycDumboLoft', 'nycChelseaBrick', 'nycSohoCastIron', 'nycTribecaCastIron', 'nycMeatpackingStudio',
                'nycMidtownHotel', 'nycFlatironLoft', 'nycBrooklynWarehouse', 'nycHudsonSquareLoft', 'nycPreWarTower',
              ],
          r463
        );
      }
      if (st === 'apartment') {
        return pickFromNames(
          tall
            ? [
                'nyc432Park', 'nycCentralParkTower', 'nyc111West57', 'nyc53W53', 'nyc220CentralParkSouth', 'nycOne57',
                'nycPreWarTower', 'nycArtDecoApt', 'nycDakotaMansion', 'nycAnsoniaHotel', 'nycBeresfordApt', 'nycChrysler', 'nyc30Rock',
              ]
            : [
                'nycPreWarTower', 'nycArtDecoApt', 'nycHarlemRenaissance', 'nycDakotaMansion', 'nycUwsLimestone',
                'nycSohoCastIron', 'nycChelseaBrick', 'nycGramercyClub', 'nycAnsoniaHotel', 'nycBeresfordApt',
              ],
          r463
        );
      }
      if (st === 'office_tower' || st === 'stock_exchange') {
        return pickFromNames(
          [
            'nycEmpireState', 'nycChrysler', 'nycOneWtc', 'nycFlatiron', 'nyc30Rock', 'nycCitigroupCenter', 'nyc432Park',
            'nycWoolworth', 'nycSeagram', 'nycMetLife', 'nycHearstTower', 'nycOneVanderbilt', 'nyc30HudsonYards',
            'nycCentralParkTower', 'nyc111West57', 'nycBankOfAmerica', 'nyc550Madison',
            'nyc70Pine', 'nyc40WallStreet', 'nycOneWorldwidePlaza', 'nycLeverHouse', 'nyc270ParkAve',
            'nyc53W53', 'nyc220CentralParkSouth', 'nycSpiralHudsonYards', 'nycOne57', 'nycGEBuilding570Lex',
          ],
          r463
        );
      }
      if (st === 'shophouse') {
        return pickFromNames(['nycBodega', 'nycChinatownTenement', 'nycCornerPub', 'nycDiner', 'nycCarriageHouse'], r463);
      }
      if (st === 'mixed_block') {
        return pickFromNames(
          ['nycTribecaCastIron', 'nycFlatironLoft', 'nycSohoCastIron', 'nycChelseaBrick', 'nycDumboLoft', 'nycHarlemRenaissance'],
          r463
        );
      }
      if (st === 'mixed_tower') {
        return pickFromNames(['nycOneWorldwidePlaza', 'nycSpiralHudsonYards', 'nyc53W53', 'nycOne57', 'nycPreWarTower', 'nycArtDecoApt'], r463);
      }
      return null;

    case 'parisian_haussmann':
      if (st === 'house') {
        return pickFromNames(
          [
            'beauxArtsPavilion', 'parisMontmartreAtelier', 'parisStonePavillon', 'parisMaraisTownhouse', 'parisButteCottage',
            'parisBellevilleRowhouse', 'parisIleSaintLouisHouse',
          ],
          r463
        );
      }
      if (st === 'market' || st === 'tavern') {
        return pickFromNames(
          [
            'parisBoulangerie', 'parisCanalBistro', 'parisBookshop', 'parisBrasserie',
            'parisSaintGermainCafe', 'parisMontparnasseStudio', 'parisMontmartreAtelier', 'beauxArtsPavilion',
          ],
          r463
        );
      }
      if (st === 'townhouse' || st === 'villa') {
        return pickFromNames(
          [
            'parisianMansard', 'parisCornerRotunda', 'parisHotelParticulier', 'parisArtDecoImmeuble', 'parisOperaImmeuble',
            'parisArtNouveau', 'parisBercyBrick', 'parisPlaceVosgesPavilion', 'parisAuteuilVilla', 'parisTrocaderoBlock',
          ],
          r463
        );
      }
      if (st === 'bank') {
        return pickFromNames(
          [
            'parisBeauxArtsBank', 'parisGrandMagasin', 'parisArtDecoImmeuble', 'parisCornerRotunda', 'parisRiveGaucheModern',
            'parisGrandsMoulins', 'parisGrandeArche', 'parisTourAreva', 'parisTourAurore',
          ],
          r463
        );
      }
      if (st === 'emporium') {
        return pickFromNames(
          tall
            ? [
                'parisGrandMagasin', 'parisPassageArcade', 'parisBeaubourgLoft', 'parisGrandeArche', 'parisCoeurDefense',
                'parisTourCarpeDiem', 'parisTourSaintGobain', 'parisTribunal', 'parisTourLandscape', 'parisTourLink',
              ]
            : [
                'parisGrandMagasin', 'parisPassageArcade', 'parisCornerRotunda', 'parisBercyBrick', 'parisBeauxArtsBank',
                'parisOperaImmeuble', 'parisRiveGaucheModern', 'parisBeaubourgLoft', 'parisGrandsMoulins', 'parisPlaceVosgesPavilion',
              ],
          r463
        );
      }
      if (st === 'apartment') {
        return pickFromNames(
          tall
            ? [
                'parisianMansard', 'parisOperaImmeuble', 'parisArtNouveau', 'parisRiveGaucheModern', 'parisBastilleLoft',
                'parisTrocaderoBlock', 'parisTourMajunga', 'parisTourTrinity', 'parisTourD2', 'parisTribunal', 'parisTourAlto',
              ]
            : [
                'parisianMansard', 'parisOperaImmeuble', 'parisArtNouveau', 'parisRiveGaucheModern', 'parisCornerRotunda',
                'parisHotelParticulier', 'parisBercyBrick', 'parisBastilleLoft', 'parisTrocaderoBlock', 'parisAuteuilVilla',
              ],
          r463
        );
      }
      if (st === 'office_tower' || st === 'stock_exchange') {
        return pickFromNames(
          [
            'parisTourFirst', 'parisGrandeArche', 'parisTourMontparnasse', 'parisTourHekla', 'parisTourMajunga', 'parisTourTotal', 'parisTourSaintGobain',
            'parisTourDuo', 'parisTourD2', 'parisTourCarpeDiem', 'parisTourTrinity', 'parisCoeurDefense', 'parisTourAreva',
            'parisTourEqho', 'parisTourGranite', 'parisTourT1', 'parisTribunal',
            'parisTourAlto', 'parisTourLandscape', 'parisTourAurore', 'parisTourCB21', 'parisTourAriane',
            'parisTourAdria', 'parisTourEgee', 'parisTourSequana', 'parisTourManhattan', 'parisTourLink',
          ],
          r463
        );
      }
      if (st === 'shophouse') {
        return pickFromNames(
          ['parisCanalBistro', 'parisBookshop', 'parisSaintGermainCafe', 'parisBoulangerie', 'parisBrasserie'],
          r463
        );
      }
      if (st === 'mixed_block') {
        return pickFromNames(
          ['parisianMansard', 'parisCornerRotunda', 'parisPassageArcade', 'parisOperaImmeuble', 'parisPlaceVosgesPavilion', 'parisGrandMagasin'],
          r463
        );
      }
      if (st === 'mixed_tower') {
        return pickFromNames(
          ['parisTourMajunga', 'parisTourTrinity', 'parisTourD2', 'parisTourCarpeDiem', 'parisTourAlto', 'parisTourSaintGobain'],
          r463
        );
      }
      return null;

    case 'tokyo_modern':
      if (st === 'house') {
        return pickFromNames(
          [
            'tokyoMachiya', 'tokyoMicroHouse', 'tokyoSetagayaHome', 'tokyoYanakaHouse', 'tokyoTeaHouse',
            'tokyoKagurazakaTownhouse', 'tokyoNakameguroHouse',
          ],
          r463
        );
      }
      if (st === 'market' || st === 'tavern') {
        return pickFromNames(
          [
            'tokyoRamenShop', 'tokyoTeaHouse', 'tokyoIzakaya', 'tokyoKonbini', 'tokyoKissaten',
            'tokyoKichijojiBakery', 'tokyoAsakusaShopHouse', 'tokyoMachiya',
          ],
          r463
        );
      }
      if (st === 'townhouse' || st === 'villa') {
        return pickFromNames(
          [
            'tokyoManshon', 'tokyoCapsuleBlock', 'tokyoDaikanyamaLoft', 'tokyoAoyamaTimber', 'tokyoNakaginBlock',
            'tokyoEbisuBrickBlock', 'tokyoJiyugaokaTerrace', 'tokyoSetagayaHome', 'tokyoMachiya',
          ],
          r463
        );
      }
      if (st === 'bank') {
        return pickFromNames(
          [
            'tokyoOmotesandoBoutique', 'tokyoGinzaBoutique', 'tokyoKandaOffice', 'tokyoHarajukuFlagship', 'tokyoShimbashiOffice',
            'tokyoPencilTower', 'tokyoMarunouchi', 'tokyoMoriTower', 'tokyoToranomonTower', 'tokyoShinMarunouchi',
          ],
          r463
        );
      }
      if (st === 'emporium') {
        return pickFromNames(
          tall
            ? [
                'tokyoShibuyaDept', 'tokyoAkihabaraArcade', 'tokyoGinzaBoutique', 'tokyoRoppongiGallery', 'tokyoUenoCultureBlock',
                'tokyoShibuyaScramble', 'tokyoMidtownTower', 'tokyoMarunouchi', 'tokyoAzabudaiTower', 'tokyoKabukichoTower',
              ]
            : [
                'tokyoShibuyaDept', 'tokyoAkihabaraArcade', 'tokyoOmotesandoBoutique', 'tokyoGinzaBoutique', 'tokyoAoyamaTimber',
                'tokyoKandaOffice', 'tokyoRoppongiGallery', 'tokyoHarajukuFlagship', 'tokyoUenoCultureBlock', 'tokyoPencilTower',
              ],
          r463
        );
      }
      if (st === 'apartment') {
        return pickFromNames(
          tall
            ? [
                'tokyoPencilTower', 'tokyoManshon', 'tokyoNakaginBlock', 'tokyoCapsuleBlock', 'tokyoEbisuBrickBlock',
                'tokyoJiyugaokaTerrace', 'tokyoAzabudaiTower', 'tokyoToranomonTower', 'tokyoShinjukuPark', 'tokyoSunshine60',
              ]
            : [
                'tokyoPencilTower', 'tokyoManshon', 'tokyoNakaginBlock', 'tokyoCapsuleBlock', 'tokyoDaikanyamaLoft',
                'tokyoAoyamaTimber', 'tokyoKandaOffice', 'tokyoEbisuBrickBlock', 'tokyoJiyugaokaTerrace', 'tokyoShimbashiOffice',
              ],
          r463
        );
      }
      if (st === 'office_tower' || st === 'stock_exchange') {
        return pickFromNames(
          [
            'tokyoMetroGov', 'tokyoCocoonTower', 'tokyoAzabudaiTower', 'tokyoMoriTower', 'tokyoSompoTower', 'tokyoDocomoTower', 'tokyoToranomonTower',
            'tokyoShinjukuPark', 'tokyoMidtownTower', 'tokyoShibuyaScramble', 'tokyoSumitomo', 'tokyoMitsui', 'tokyoCenterBldg',
            'tokyoBunkyoCivic', 'tokyoMarunouchi', 'tokyoTokiwabashi', 'tokyoSunshine60',
            'tokyoToranomonStation', 'tokyoMidtownYaesu', 'tokyoMidtownHibiya', 'tokyoOtemachiOne', 'tokyoShinMarunouchi',
            'tokyoShinjukuNomura', 'tokyoShinjukuILand', 'tokyoKabukichoTower', 'tokyoNECSupertower', 'tokyoGrandTokyoNorth',
          ],
          r463
        );
      }
      if (st === 'shophouse') {
        return pickFromNames(
          ['tokyoAsakusaShopHouse', 'tokyoKichijojiBakery', 'tokyoMachiya', 'tokyoKonbini', 'tokyoRamenShop', 'tokyoIzakaya', 'tokyoKissaten'],
          r463
        );
      }
      if (st === 'mixed_block') {
        return pickFromNames(
          ['tokyoPencilTower', 'tokyoAkihabaraArcade', 'tokyoManshon', 'tokyoShibuyaDept', 'tokyoJiyugaokaTerrace', 'tokyoAoyamaTimber'],
          r463
        );
      }
      if (st === 'mixed_tower') {
        return pickFromNames(
          ['tokyoAzabudaiTower', 'tokyoMidtownHibiya', 'tokyoMidtownYaesu', 'tokyoShibuyaScramble', 'tokyoKabukichoTower', 'tokyoToranomonStation'],
          r463
        );
      }
      return null;

    case 'nordic_timber':
      if (st === 'house') {
        return pickFromNames(
          [
            'nordicGableHouse', 'nordicNyhavnHouse', 'nordicFunkisVilla', 'nordicTurfTimber', 'nordicRedStuga',
            'nordicFishermanRorbu', 'nordicIcelandCorrugated', 'nordicAarhusRowhouse', 'nordicStavangerWhiteHouse', 'nordicHelsinkiWoodenVilla',
          ],
          r463
        );
      }
      if (st === 'market' || st === 'tavern') {
        return pickFromNames(
          [
            'nordicFikaCafe', 'nordicSaunaPavilion', 'nordicStockholmBakery', 'nordicBryggenRow',
            'nordicNyhavnHouse', 'nordicFishermanRorbu', 'nordicRedStuga',
          ],
          r463
        );
      }
      if (st === 'townhouse' || st === 'villa') {
        return pickFromNames(
          [
            'nordicBrickKarre', 'nordicSteppedTerrace', 'nordicJugendBlock', 'nordicMalmoCourtyard', 'nordicGothenburgLandshovding',
            'nordicOsloFjordApt', 'nordicCopenhagen8House', 'nordicMalmoBo01Block', 'nordicNyhavnHouse',
          ],
          r463
        );
      }
      if (st === 'bank') {
        return pickFromNames(
          [
            'nordicWaterfrontOffice', 'nordicAaltoBrick', 'nordicCopenhagenSilo', 'nordicUppsalaTimberHall', 'nordicJugendBlock',
            'nordicBarcodeRow', 'nordicPosthuset', 'nordicCitygate', 'nordicBohrsTarn',
          ],
          r463
        );
      }
      if (st === 'emporium') {
        return pickFromNames(
          tall
            ? [
                'nordicBarcodeRow', 'nordicCopenhagenSilo', 'nordicTrondheimWharf', 'nordicSaraKulturhus',
                'nordicVictoriaTower', 'nordicBellaSky', 'nordicLighthouseAarhus', 'nordicCitygate', 'nordicKineum',
              ]
            : [
                'nordicCopenhagenSilo', 'nordicBryggenRow', 'nordicTrondheimWharf', 'nordicAaltoBrick', 'nordicWaterfrontOffice',
                'nordicUppsalaTimberHall', 'nordicSteppedTerrace', 'nordicMalmoCourtyard', 'nordicGothenburgLandshovding',
              ],
          r463
        );
      }
      if (st === 'apartment') {
        return pickFromNames(
          tall
            ? [
                'nordicMassTimber', 'nordicTurningTorso', 'nordicMjostarnet', 'nordicNorraTornen', 'nordicMajakka',
                'nordicCactusTowers', 'nordicTreet', 'nordicLighthouseAarhus', 'nordicLoisto', 'nordicLumoOne', 'nordicDomusVista',
              ]
            : [
                'nordicMassTimber', 'nordicBrickKarre', 'nordicSteppedTerrace', 'nordicOsloFjordApt', 'nordicMalmoCourtyard',
                'nordicGothenburgLandshovding', 'nordicJugendBlock', 'nordicOsloBrickCourtyard', 'nordicStockholmWaterfront', 'nordicCopenhagen8House',
              ],
          r463
        );
      }
      if (st === 'office_tower' || st === 'stock_exchange') {
        return pickFromNames(
          [
            'nordicTurningTorso', 'nordicKarlatornet', 'nordicMjostarnet', 'nordicBarcodeRow', 'nordicNorraTornen', 'nordicSaraKulturhus', 'nordicLighthouseAarhus',
            'nordicVictoriaTower', 'nordicKistaScience', 'nordicOsloPlaza', 'nordicPosthuset', 'nordicMajakka', 'nordicCactusTowers',
            'nordicPasteursTarn', 'nordicBellaSky', 'nordicCitygate', 'nordicTreet',
            'nordicBohrsTarn', 'nordicKineum', 'nordicGothiaEastTower', 'nordicStockholmOne', 'nordicLillaBommen',
            'nordicLoisto', 'nordicLumoOne', 'nordicDomusVista', 'nordicHotelTorniTampere', 'nordicOsloKLP',
          ],
          r463
        );
      }
      if (st === 'shophouse') {
        return pickFromNames(['nordicFikaCafe', 'nordicStockholmBakery', 'nordicSaunaPavilion', 'nordicNyhavnHouse', 'nordicAarhusRowhouse'], r463);
      }
      if (st === 'mixed_block') {
        return pickFromNames(
          ['nordicBryggenRow', 'nordicTrondheimWharf', 'nordicGothenburgLandshovding', 'nordicOsloFjordApt', 'nordicMalmoBo01Block', 'nordicCopenhagen8House'],
          r463
        );
      }
      if (st === 'mixed_tower') {
        return pickFromNames(['nordicBarcodeRow', 'nordicMjostarnet', 'nordicNorraTornen', 'nordicSaraKulturhus', 'nordicLighthouseAarhus', 'nordicLoisto'], r463);
      }
      return null;

    case 'classical_mediterranean':
      if (st === 'house') {
        return pickFromNames(['medTuscanVilla', 'medCatalanTownhouse', 'medVenetianCanalHouse', 'medSevillePatioBlock'], r463);
      }
      if (st === 'market' || st === 'tavern') {
        return pickFromNames(['medOsteriaCorner', 'medCatalanTownhouse', 'medTuscanVilla', 'medCycladicHouse'], r463);
      }
      if (st === 'townhouse' || st === 'villa') {
        return pickFromNames(
          ['medPalazzoLoggia', 'medVenetianCanalHouse', 'medRomanInsula', 'medSevillePatioBlock', 'medCampanileResidence', 'medTuscanVilla'],
          r463
        );
      }
      if (st === 'bank') {
        return pickFromNames(
          ['medCampanileResidence', 'medNeoclassicArcade', 'medPalazzoLoggia', 'medRomanTravertineTower', 'medPantheonRotundaTower'],
          r463
        );
      }
      if (st === 'emporium') {
        return pickFromNames(
          tall
            ? ['medNeoclassicArcade', 'medRomanTravertineTower', 'medPantheonRotundaTower', 'medCatalanModernista', 'medSolsticePalazzoTower']
            : ['medNeoclassicArcade', 'medVenetianCanalHouse', 'medPalazzoLoggia', 'medSevillePatioBlock', 'medCampanileResidence'],
          r463
        );
      }
      if (st === 'apartment') {
        return pickFromNames(
          tall
            ? ['medMediterraneanBelvedere', 'medMilaneseVelasca', 'medRomanTravertineTower', 'medCatalanModernista', 'medSolsticePalazzoTower', 'medAcropolisCrownTower', 'medMarseilleLimestone']
            : ['medRomanInsula', 'medVenetianCanalHouse', 'medPalazzoLoggia', 'medSevillePatioBlock', 'medCampanileResidence', 'medNeoclassicArcade'],
          r463
        );
      }
      if (st === 'office_tower' || st === 'stock_exchange') {
        return pickFromNames(
          [
            'medCampanileTower', 'medRomanTravertineTower', 'medPantheonRotundaTower', 'medCatalanModernista', 'medMediterraneanBelvedere',
            'medAcropolisCrownTower', 'medGenoeseLanterna', 'medMarseilleLimestone', 'medMilaneseVelasca', 'medSolsticePalazzoTower',
          ],
          r463
        );
      }
      if (st === 'shophouse') {
        return pickFromNames(['medOsteriaCorner', 'medCatalanTownhouse', 'medTuscanVilla', 'medCycladicHouse'], r463);
      }
      if (st === 'mixed_block') {
        return pickFromNames(['medNeoclassicArcade', 'medVenetianCanalHouse', 'medRomanInsula', 'medSevillePatioBlock', 'medCampanileResidence'], r463);
      }
      if (st === 'mixed_tower') {
        return pickFromNames(['medMediterraneanBelvedere', 'medMilaneseVelasca', 'medSolsticePalazzoTower', 'medCatalanModernista', 'medMarseilleLimestone'], r463);
      }
      return null;

    case 'brick_art_deco':
      // A top-level tower is the plain Art Deco tower (modular.ts) or one of the theme's own, in equal shares
      if (level === 3 && (st === 'office_tower' || st === 'apartment')) {
        const names =
          st === 'apartment'
            ? ['decoRedBrickCitadel', 'decoStreamlineSlab', 'decoOctagonCrown', 'decoAmberLanternTower', 'decoEmeraldSpire', 'decoTwinPylonTower']
            : ['decoGildedZiggurat', 'decoRadiatorSpire', 'decoSunburstBeacon', 'decoStreamlineSlab', 'decoOctagonCrown', 'decoRedBrickCitadel'];
        const slot =
          overrideRoll !== undefined
            ? Math.min(names.length, Math.floor(Math.max(0, overrideRoll) * (names.length + 1)))
            : stratifiedIndex(tx, ty, names.length + 1, salt);
        return slot < names.length && !baseDesignsOnly() ? ENTRY_BY_NAME[names[slot]] : null;
      }
      if (st === 'house') {
        return pickFromNames(['decoSunburstCottage', 'decoBrickTownhouse', 'decoChevronCourt', 'decoStreamlineApt'], r463);
      }
      if (st === 'market' || st === 'tavern') {
        return pickFromNames(['decoStreamlineCafe', 'decoMarqueeShop', 'decoSunburstCottage', 'decoBrickTownhouse'], r463);
      }
      if (st === 'townhouse' || st === 'villa') {
        return pickFromNames(
          ['decoChevronCourt', 'decoStreamlineApt', 'decoSunburstHotel', 'decoCopperMansardLoft', 'decoBrickTownhouse'],
          r463
        );
      }
      if (st === 'bank') {
        return pickFromNames(
          ['decoTerracottaExchange', 'decoPylonGallery', 'decoGildedZiggurat', 'decoRadiatorSpire', 'decoGrandDecoExchange', 'decoTwinPylonTower'],
          r463
        );
      }
      if (st === 'emporium') {
        return pickFromNames(
          tall
            ? ['decoCopperMansardLoft', 'decoPylonGallery', 'decoGildedZiggurat', 'decoSunburstBeacon', 'decoEmeraldSpire', 'decoGrandDecoExchange']
            : ['decoCopperMansardLoft', 'decoPylonGallery', 'decoTerracottaExchange', 'decoSunburstHotel', 'decoChevronCourt', 'decoStreamlineApt'],
          r463
        );
      }
      if (st === 'apartment') {
        return pickFromNames(
          tall
            ? ['decoRedBrickCitadel', 'decoStreamlineSlab', 'decoOctagonCrown', 'decoAmberLanternTower', 'decoEmeraldSpire', 'decoTwinPylonTower']
            : ['decoChevronCourt', 'decoStreamlineApt', 'decoSunburstHotel', 'decoCopperMansardLoft', 'decoPylonGallery', 'decoTerracottaExchange'],
          r463
        );
      }
      if (st === 'office_tower' || st === 'stock_exchange') {
        return pickFromNames(
          [
            'decoGildedZiggurat', 'decoRadiatorSpire', 'decoSunburstBeacon', 'decoTwinPylonTower', 'decoEmeraldSpire',
            'decoStreamlineSlab', 'decoOctagonCrown', 'decoRedBrickCitadel', 'decoAmberLanternTower', 'decoGrandDecoExchange',
          ],
          r463
        );
      }
      if (st === 'shophouse') {
        return pickFromNames(['decoMarqueeShop', 'decoStreamlineCafe', 'decoBrickTownhouse', 'decoSunburstCottage'], r463);
      }
      if (st === 'mixed_block') {
        return pickFromNames(['decoPylonGallery', 'decoCopperMansardLoft', 'decoChevronCourt', 'decoStreamlineApt', 'decoSunburstHotel'], r463);
      }
      if (st === 'mixed_tower') {
        return pickFromNames(['decoRedBrickCitadel', 'decoStreamlineSlab', 'decoOctagonCrown', 'decoAmberLanternTower', 'decoGrandDecoExchange'], r463);
      }
      return null;

    case 'glass_metropolis':
      if (st === 'house') {
        return pickFromNames(['glassPavilionVilla', 'glassBauhausTownhouse', 'glassCrystalTerrace', 'glassSkybridgeDuplex'], r463);
      }
      if (st === 'market' || st === 'tavern') {
        return pickFromNames(['glassAtriumCafe', 'glassLoftStudio', 'glassPavilionVilla', 'glassBauhausTownhouse'], r463);
      }
      if (st === 'townhouse' || st === 'villa') {
        return pickFromNames(
          ['glassSkybridgeDuplex', 'glassCrystalTerrace', 'glassCantileverLoft', 'glassWaveFacadeBlock', 'glassBauhausTownhouse'],
          r463
        );
      }
      if (st === 'bank') {
        return pickFromNames(
          ['glassLouverExchange', 'glassGalleriaBlock', 'glassDiagridSpire', 'glassBladeMonolith', 'glassExoskeletonTower'],
          r463
        );
      }
      if (st === 'emporium') {
        return pickFromNames(
          tall
            ? ['glassGalleriaBlock', 'glassWaveFacadeBlock', 'glassTwinSkybridge', 'glassCantileverCrown', 'glassHelixPortal', 'glassSteppedCrystal']
            : ['glassGalleriaBlock', 'glassWaveFacadeBlock', 'glassLouverExchange', 'glassSkybridgeDuplex', 'glassCantileverLoft', 'glassCrystalTerrace'],
          r463
        );
      }
      if (st === 'apartment') {
        return pickFromNames(
          tall
            ? ['glassStackedCubes', 'glassTwistingPrism', 'glassSteppedCrystal', 'glassCantileverCrown', 'glassSlopedSolarSail', 'glassTwinSkybridge']
            : ['glassCantileverLoft', 'glassCrystalTerrace', 'glassSkybridgeDuplex', 'glassWaveFacadeBlock', 'glassGalleriaBlock', 'glassLouverExchange'],
          r463
        );
      }
      if (st === 'office_tower' || st === 'stock_exchange') {
        return pickFromNames(
          [
            'glassDiagridSpire', 'glassTwinSkybridge', 'glassTwistingPrism', 'glassCantileverCrown', 'glassBladeMonolith',
            'glassStackedCubes', 'glassSteppedCrystal', 'glassExoskeletonTower', 'glassSlopedSolarSail', 'glassHelixPortal',
          ],
          r463
        );
      }
      if (st === 'shophouse') {
        return pickFromNames(['glassAtriumCafe', 'glassLoftStudio', 'glassBauhausTownhouse', 'glassPavilionVilla'], r463);
      }
      if (st === 'mixed_block') {
        return pickFromNames(['glassGalleriaBlock', 'glassWaveFacadeBlock', 'glassCantileverLoft', 'glassSkybridgeDuplex', 'glassCrystalTerrace'], r463);
      }
      if (st === 'mixed_tower') {
        return pickFromNames(['glassStackedCubes', 'glassTwinSkybridge', 'glassSteppedCrystal', 'glassCantileverCrown', 'glassSlopedSolarSail'], r463);
      }
      return null;

    case 'living_pantheon':
      if (st === 'house') {
        return pickFromNames(
          ['solarTimberCottage', 'solarEarthshipVilla', 'solarTimberCoop', 'solarTerraceCommons', 'solarHangingGardenBlock'],
          r463
        );
      }
      if (st === 'market' || st === 'tavern') {
        return pickFromNames(
          ['solarGreenhouseMarket', 'solarBambooCafe', 'solarTimberCottage', 'solarEarthshipVilla', 'solarBotanicArcade'],
          r463
        );
      }
      if (st === 'townhouse' || st === 'villa') {
        return pickFromNames(
          ['solarTimberCoop', 'solarTerraceCommons', 'solarHangingGardenBlock', 'solarWaterGardenLoft', 'solarTimberCottage'],
          r463
        );
      }
      if (st === 'bank') {
        return pickFromNames(
          ['solarWaterGardenLoft', 'solarGeodesicHall', 'solarPantheonDomeTower', 'solarLotusCrownTower', 'solarSolarCanopyTower'],
          r463
        );
      }
      if (st === 'emporium') {
        return pickFromNames(
          tall
            ? ['solarBotanicArcade', 'solarGeodesicHall', 'solarHangingArcology', 'solarSolarCanopyTower', 'solarBiophilicTwin', 'solarEmeraldSpire']
            : ['solarBotanicArcade', 'solarGeodesicHall', 'solarWaterGardenLoft', 'solarTerraceCommons', 'solarHangingGardenBlock', 'solarTimberCoop'],
          r463
        );
      }
      if (st === 'apartment') {
        return pickFromNames(
          tall
            ? ['solarVerticalForest', 'solarHelixTimberTower', 'solarCascadingOasis', 'solarHangingArcology', 'solarBiophilicTwin', 'solarLotusCrownTower']
            : ['solarHangingGardenBlock', 'solarTimberCoop', 'solarTerraceCommons', 'solarWaterGardenLoft', 'solarGeodesicHall', 'solarBotanicArcade'],
          r463
        );
      }
      if (st === 'office_tower' || st === 'stock_exchange') {
        return pickFromNames(
          [
            'solarVerticalForest', 'solarPantheonDomeTower', 'solarWindSpire', 'solarHangingArcology', 'solarHelixTimberTower',
            'solarLotusCrownTower', 'solarSolarCanopyTower', 'solarCascadingOasis', 'solarBiophilicTwin', 'solarEmeraldSpire',
          ],
          r463
        );
      }
      if (st === 'shophouse') {
        return pickFromNames(['solarBambooCafe', 'solarGreenhouseMarket', 'solarTimberCottage', 'solarEarthshipVilla'], r463);
      }
      if (st === 'mixed_block') {
        return pickFromNames(['solarBotanicArcade', 'solarTerraceCommons', 'solarHangingGardenBlock', 'solarTimberCoop', 'solarWaterGardenLoft'], r463);
      }
      if (st === 'mixed_tower') {
        return pickFromNames(['solarVerticalForest', 'solarHangingArcology', 'solarCascadingOasis', 'solarHelixTimberTower', 'solarBiophilicTwin'], r463);
      }
      return null;

    case 'london_victorian':
      if (st === 'house') return pickFromNames(['londonGeorgianTerrace', 'londonChelseaTownhouse', 'londonSohoCornerHouse', 'londonBelgraviaCrescent', 'londonKensingtonMansion'], r463);
      if (st === 'market' || st === 'tavern') return pickFromNames(['londonMayfairMews', 'londonVictorianPub', 'londonGeorgianTerrace', 'londonChelseaTownhouse', 'londonRedBrickArcade'], r463);
      if (st === 'townhouse' || st === 'villa') return pickFromNames(['londonSohoCornerHouse', 'londonBelgraviaCrescent', 'londonKensingtonMansion', 'londonBloomsburySquareBlock', 'londonChelseaTownhouse'], r463);
      if (st === 'bank') return pickFromNames(['londonLeadenhallHall', 'londonRedBrickArcade', 'londonNeoGothicExchange', 'londonPortlandStoneTower', 'londonCanaryClockTower'], r463);
      if (st === 'emporium') return pickFromNames(tall ? ['londonRedBrickArcade', 'londonLeadenhallHall', 'londonGherkinDiagrid', 'londonWalkieTalkieCurve', 'londonCheesegraterWedge'] : ['londonRedBrickArcade', 'londonLeadenhallHall', 'londonSohoCornerHouse', 'londonKensingtonMansion', 'londonBelgraviaCrescent', 'londonBloomsburySquareBlock'], r463);
      if (st === 'apartment') return pickFromNames(tall ? ['londonVictorianIronTower', 'londonPortlandStoneTower', 'londonWalkieTalkieCurve', 'londonStPaulDomeTower', 'londonClockSpireTower'] : ['londonKensingtonMansion', 'londonBloomsburySquareBlock', 'londonBelgraviaCrescent', 'londonSohoCornerHouse', 'londonRedBrickArcade', 'londonLeadenhallHall'], r463);
      if (st === 'office_tower' || st === 'stock_exchange') return pickFromNames(['londonClockSpireTower', 'londonNeoGothicExchange', 'londonPortlandStoneTower', 'londonGherkinDiagrid', 'londonShardGlassSpire', 'londonCheesegraterWedge', 'londonWalkieTalkieCurve', 'londonStPaulDomeTower', 'londonCanaryClockTower', 'londonVictorianIronTower'], r463);
      if (st === 'shophouse') return pickFromNames(['londonVictorianPub', 'londonMayfairMews', 'londonChelseaTownhouse', 'londonGeorgianTerrace'], r463);
      if (st === 'mixed_block') return pickFromNames(['londonRedBrickArcade', 'londonLeadenhallHall', 'londonSohoCornerHouse', 'londonKensingtonMansion', 'londonBloomsburySquareBlock'], r463);
      if (st === 'mixed_tower') return pickFromNames(['londonWalkieTalkieCurve', 'londonCheesegraterWedge', 'londonPortlandStoneTower', 'londonVictorianIronTower', 'londonCanaryClockTower'], r463);
      return null;

    case 'venetian_waterfront':
      if (st === 'house') return pickFromNames(['venetianOchreCanalHouse', 'venetianBuranoRow', 'venetianDogeResidence', 'venetianGothicPalazzo', 'venetianPorticoBlock'], r463);
      if (st === 'market' || st === 'tavern') return pickFromNames(['venetianFondacoCottage', 'venetianRialtoOsteria', 'venetianOchreCanalHouse', 'venetianBuranoRow', 'venetianSanMarcoArcade'], r463);
      if (st === 'townhouse' || st === 'villa') return pickFromNames(['venetianDogeResidence', 'venetianGothicPalazzo', 'venetianPorticoBlock', 'venetianCanalCourtyard', 'venetianOchreCanalHouse'], r463);
      if (st === 'bank') return pickFromNames(['venetianLoggiaExchange', 'venetianSanMarcoArcade', 'venetianGrandCanalCrown', 'venetianDoganaDomeTower', 'venetianVenetoArchedTower'], r463);
      if (st === 'emporium') return pickFromNames(tall ? ['venetianSanMarcoArcade', 'venetianLoggiaExchange', 'venetianAdriaticTower', 'venetianMuranoGlassTower', 'venetianGrandCanalCrown'] : ['venetianSanMarcoArcade', 'venetianLoggiaExchange', 'venetianGothicPalazzo', 'venetianDogeResidence', 'venetianPorticoBlock', 'venetianCanalCourtyard'], r463);
      if (st === 'apartment') return pickFromNames(tall ? ['venetianTerracottaBellTower', 'venetianLidoColonnadeTower', 'venetianAdriaticTower', 'venetianVenetoArchedTower', 'venetianGrandCanalCrown'] : ['venetianPorticoBlock', 'venetianCanalCourtyard', 'venetianGothicPalazzo', 'venetianDogeResidence', 'venetianLoggiaExchange', 'venetianSanMarcoArcade'], r463);
      if (st === 'office_tower' || st === 'stock_exchange') return pickFromNames(['venetianCampanileBelfry', 'venetianAdriaticTower', 'venetianLagoonSpire', 'venetianTerracottaBellTower', 'venetianMarbleLighthouseTower', 'venetianVenetoArchedTower', 'venetianDoganaDomeTower', 'venetianMuranoGlassTower', 'venetianLidoColonnadeTower', 'venetianGrandCanalCrown'], r463);
      if (st === 'shophouse') return pickFromNames(['venetianRialtoOsteria', 'venetianFondacoCottage', 'venetianOchreCanalHouse', 'venetianBuranoRow'], r463);
      if (st === 'mixed_block') return pickFromNames(['venetianPorticoBlock', 'venetianSanMarcoArcade', 'venetianCanalCourtyard', 'venetianDogeResidence', 'venetianGothicPalazzo'], r463);
      if (st === 'mixed_tower') return pickFromNames(['venetianLidoColonnadeTower', 'venetianAdriaticTower', 'venetianTerracottaBellTower', 'venetianGrandCanalCrown', 'venetianVenetoArchedTower'], r463);
      return null;

    case 'neo_seoul_cyberpunk':
      if (st === 'house') return pickFromNames(['neoSeoulHanokNeon', 'neoSeoulItaewonVilla', 'neoSeoulApgujeongFlats', 'neoSeoulMapoNeonTerrace', 'neoSeoulSeongsuLoft'], r463);
      if (st === 'market' || st === 'tavern') return pickFromNames(['neoSeoulEuljiroShop', 'neoSeoulHongdaeCafe', 'neoSeoulHanokNeon', 'neoSeoulItaewonVilla', 'neoSeoulMyeongdongArcade'], r463);
      if (st === 'townhouse' || st === 'villa') return pickFromNames(['neoSeoulApgujeongFlats', 'neoSeoulMapoNeonTerrace', 'neoSeoulSeongsuLoft', 'neoSeoulGangnamMediaBlock', 'neoSeoulItaewonVilla'], r463);
      if (st === 'bank') return pickFromNames(['neoSeoulYongsanTechHub', 'neoSeoulGangnamMediaBlock', 'neoSeoulLotteSpire', 'neoSeoulSynthApex', 'neoSeoulCyberDiagrid'], r463);
      if (st === 'emporium') return pickFromNames(tall ? ['neoSeoulGangnamMediaBlock', 'neoSeoulMyeongdongArcade', 'neoSeoulCheonggyeSkybridge', 'neoSeoulDongdaemunCurve', 'neoSeoulHanRiverCrown'] : ['neoSeoulGangnamMediaBlock', 'neoSeoulMyeongdongArcade', 'neoSeoulYongsanTechHub', 'neoSeoulSeongsuLoft', 'neoSeoulApgujeongFlats', 'neoSeoulMapoNeonTerrace'], r463);
      if (st === 'apartment') return pickFromNames(tall ? ['neoSeoulNeonArcology', 'neoSeoulPulseMonolith', 'neoSeoulCheonggyeSkybridge', 'neoSeoulSynthApex', 'neoSeoulHanRiverCrown'] : ['neoSeoulSeongsuLoft', 'neoSeoulApgujeongFlats', 'neoSeoulMapoNeonTerrace', 'neoSeoulYongsanTechHub', 'neoSeoulGangnamMediaBlock', 'neoSeoulMyeongdongArcade'], r463);
      if (st === 'office_tower' || st === 'stock_exchange') return pickFromNames(['neoSeoulLotteSpire', 'neoSeoulDongdaemunCurve', 'neoSeoulNamsanHoloTower', 'neoSeoulCheonggyeSkybridge', 'neoSeoulCyberDiagrid', 'neoSeoulYeouidoFinBlade', 'neoSeoulSynthApex', 'neoSeoulNeonArcology', 'neoSeoulPulseMonolith', 'neoSeoulHanRiverCrown'], r463);
      if (st === 'shophouse') return pickFromNames(['neoSeoulEuljiroShop', 'neoSeoulHongdaeCafe', 'neoSeoulHanokNeon', 'neoSeoulItaewonVilla'], r463);
      if (st === 'mixed_block') return pickFromNames(['neoSeoulMyeongdongArcade', 'neoSeoulGangnamMediaBlock', 'neoSeoulMapoNeonTerrace', 'neoSeoulSeongsuLoft', 'neoSeoulApgujeongFlats'], r463);
      if (st === 'mixed_tower') return pickFromNames(['neoSeoulNeonArcology', 'neoSeoulCheonggyeSkybridge', 'neoSeoulHanRiverCrown', 'neoSeoulPulseMonolith', 'neoSeoulSynthApex'], r463);
      return null;

    case 'hong_kong_kowloon':
      if (st === 'shophouse') {
        return pickFromNames(['hkTongLauShophouse', 'hkSheungWanArcadedTongLau', 'hkDaiPaiDong', 'hkChaChaanTeng'], r463);
      }
      if (st === 'mixed_block') {
        return pickFromNames(
          ['hkMongKokNeonWalkup', 'hkChungkingMansions', 'hkMonsterBuilding', 'hkWesternMarket', 'hkMongKokMall', 'hkTempleStreetMarket'],
          r463
        );
      }
      if (st === 'mixed_tower') {
        return pickFromNames(
          ['hkTimesSquare', 'hkTheArch', 'hkHarbourfrontLandmark', 'hkPublicHousingTrident', 'hkLippoCentre', 'hkTheCenter'],
          r463
        );
      }
      return pickGenericTheme(theme, st, tall, pickFromNames, tx, ty, overrideRoll !== undefined, area > 1);

    default:
      return pickGenericTheme(theme, st, tall, pickFromNames, tx, ty, overrideRoll !== undefined, area > 1);
  }
}

/**
 * Lots where a tagged silhouette family may stand: one lot in five, on a quincunx lattice. Two such lots are never
 * orthogonal or diagonal neighbours (the nearest pair is 1 across and 2 along, about 2.2 lots apart), so a street of
 * towers cannot line up three round drums, while the rest of the lots keep the full lattice rotation of the other
 * designs. Returns the lot's cell in the slot lattice's own basis, (1, 2) and (-2, 1) lots (one step is one neighbouring
 * slot), or null when the lot is not a slot. Pure on (tx, ty, salt), like `stratifiedIndex`, so the renderer and the
 * inspector agree.
 */
export function silhouetteSlotCell(tx: number, ty: number, salt: number): [number, number] | null {
  const c = salt % 5;
  const k = (((tx + 2 * ty + c) % 5) + 5) % 5;
  if (k !== 0) return null;
  return [(tx + 2 * ty + c) / 5, (-2 * tx + ty - 2 * c) / 5];
}

export function isSilhouetteSlot(tx: number, ty: number, salt: number): boolean {
  return silhouetteSlotCell(tx, ty, salt) !== null;
}

/**
 * Steps between slot cells that should land on different round designs, most important first: the next slot over
 * (about 2.2 lots away), then one slot along a street row, along a street column, and along the two diagonals.
 */
const SLOT_STEPS: ReadonlyArray<readonly [number, number]> = [[1, 0], [0, 1], [1, -2], [2, 1], [3, -1], [-1, -3]];
const SLOT_SHEAR_CACHE = new Map<number, number>();

/**
 * Index of the round design for a slot cell. A plain lattice over the cell can be constant along a street (three designs
 * on a stride-2 lattice repeat one design down a whole row), so the cell is sheared by the smallest factor that keeps the
 * most important steps on different designs. Index differences of a lattice do not depend on where you stand, so checking
 * the origin against each step is exact.
 */
function silhouetteIndex(a: number, b: number, count: number, salt: number): number {
  if (count <= 1) return 0;
  const key = count * 65537 + (salt & 0xffff);
  let shear = SLOT_SHEAR_CACHE.get(key);
  if (shear === undefined) {
    const home = stratifiedIndex(0, 0, count, salt);
    let best = 0;
    let bestScore: boolean[] = [];
    for (let k = 0; k < count; k++) {
      const score = SLOT_STEPS.map(([du, dv]) => stratifiedIndex(du, dv + k * du, count, salt) !== home);
      const better = (() => {
        for (let i = 0; i < score.length; i++) if (score[i] !== bestScore[i]) return score[i] === true;
        return false;
      })();
      if (k === 0 || better) {
        best = k;
        bestScore = score;
      }
    }
    shear = best;
    SLOT_SHEAR_CACHE.set(key, shear);
  }
  return stratifiedIndex(a, b + shear * a, count, salt);
}

/**
 * Which entry structures and densities can stand on a lot of a requested structure, for district themes that own their
 * entry list (the 700-design catalog wave). Mirrors the hand-written lists of the older themes: low-rise types draw
 * from D1/D2, tall lots from D3, and offices and exchanges from the whole skyline set.
 */
const GENERIC_THEME_SLOTS: Partial<Record<StructureType, { short: [readonly StructureType[], readonly number[]]; tall?: [readonly StructureType[], readonly number[]] }>> = {
  house: { short: [['house', 'townhouse', 'villa'], [1]] },
  market: { short: [['market', 'tavern', 'house'], [1, 2]] },
  tavern: { short: [['tavern', 'market', 'house'], [1, 2]] },
  townhouse: { short: [['townhouse', 'villa', 'house', 'apartment'], [1, 2]] },
  villa: { short: [['villa', 'townhouse', 'house', 'apartment'], [1, 2]] },
  bank: { short: [['bank', 'emporium', 'office_tower'], [2, 3]] },
  emporium: { short: [['emporium', 'bank', 'market', 'apartment'], [2]], tall: [['emporium', 'bank', 'office_tower'], [3]] },
  apartment: { short: [['apartment', 'townhouse', 'villa', 'emporium'], [2]], tall: [['apartment', 'office_tower'], [3]] },
  office_tower: { short: [['office_tower', 'apartment', 'bank', 'emporium'], [3]] },
  stock_exchange: { short: [['office_tower', 'bank', 'apartment', 'emporium'], [3]] },
  shophouse: { short: [['market', 'tavern', 'townhouse', 'house'], [1]] },
  mixed_block: { short: [['apartment', 'emporium', 'market', 'tavern', 'townhouse'], [2]] },
  mixed_tower: { short: [['apartment', 'emporium', 'office_tower'], [3]] },
};

const GENERIC_THEME_CACHE = new Map<string, readonly string[]>();

function pickGenericTheme(
  theme: DistrictArchTheme,
  st: StructureType,
  tall: boolean,
  pickFromNames: (names: readonly string[]) => WorldStyleBuilderEntry,
  tx: number,
  ty: number,
  rerolled: boolean,
  multiTile: boolean
): WorldStyleBuilderEntry | null {
  const slot = GENERIC_THEME_SLOTS[st];
  if (!slot) return null;
  const key = `${theme}|${st}|${tall ? 1 : 0}`;
  let names = GENERIC_THEME_CACHE.get(key);
  if (!names) {
    const [types, densities] = tall && slot.tall ? slot.tall : slot.short;
    names = WORLD_STYLE_BUILDERS.filter((e) => e.theme === theme && types.includes(e.st) && densities.includes(e.density)).map((e) => e.name);
    GENERIC_THEME_CACHE.set(key, names);
  }
  if (!names.length) return null;
  if (rerolled) return pickFromNames(names);
  // Keep a tagged silhouette family (round or stepped towers) to its own sparse lots and rotate the rest through the other designs.
  // Only when the other designs still make a pool of 4 or more, which is what keeps the "no touching repeats" guarantee.
  const family = names.filter((n) => ENTRY_BY_NAME[n].silhouette !== undefined);
  // A family of one cannot repeat beside itself (the lattice already prevents that) and would be forced onto every slot lot.
  if (family.length < 2) return pickFromNames(names);
  const rest = names.filter((n) => ENTRY_BY_NAME[n].silhouette === undefined);
  if (rest.length < 4) return pickFromNames(names);
  // The slots depend on the theme only, never on the structure type: an office, an apartment and a bank on neighbouring
  // lots all share one pattern, so a round apartment tower cannot stand next to a round office tower.
  const themeSalt = silhouetteSaltFor(theme);
  // Only 1x1 lots take the family. The slots are exact for lots of one size, but a lot cannot see its neighbour's size, so
  // a 1x1 slot beside a 2x2 or 3x3 slot could touch it (about 3 in 10 round towers in a packed mix of sizes). Multi-tile
  // lots rotate through the other designs instead, which also keeps the guarantee for every mix of lot sizes.
  if (multiTile) return pickFromNames(rest);
  const cell = silhouetteSlotCell(tx, ty, themeSalt);
  if (!cell) return pickFromNames(rest);
  // Choose the round design by the slot's own cell, not by (tx, ty): the slots sit 5 apart along a row, so a lattice over
  // the raw lot position (also mod 5 for five designs) would give every round tower in a row the same design.
  return ENTRY_BY_NAME[family[silhouetteIndex(cell[0], cell[1], family.length, themeSalt + 29)]];
}

/**
 * Explicit District Theme override (runs first when a district has selected any of the 8 architectural styles).
 * Supports all footprints from 1×1 townhouses up to 4×4 landmark skyscrapers with 2D lattice anti-clustering.
 */
export function pickExplicitWorldStyleVariant(st: StructureType, lot: Lot): LotBuilder | null {
  if (!WORLD_STYLE_THEMES.has(lot.theme)) return null;
  const r463 = lot.r(463);
  const customRng = Math.abs(r463 - hash01(lot.tx, lot.ty, 463)) > 1e-9;
  const entry = selectEntryForTheme(lot.theme, st, ...latticeXY(lot), lot.level, lot.w * lot.h, customRng ? r463 : undefined);
  return entry ? entry.fn : null;
}

/** The salt of a theme's sparse lattice of round or stepped towers, shared by every structure type. */
export function silhouetteSaltFor(theme: DistrictArchTheme): number {
  return 463 + theme.length * 31 + theme.charCodeAt(0) * 17;
}

/**
 * The city-style designs an unpainted lot can take (`cityMix.ts` draws one): all themes, from the late styles on,
 * outside old town. Low-rise types on a big lot stay out, and so does the stock exchange, which looks the same in
 * every district.
 */
export function worldStylesFor(st: StructureType, area: number, era: number, d: VisualDistrict, theme: DistrictArchTheme): WorldStyleBuilderEntry[] {
  if (theme !== 'auto_era' || st === 'stock_exchange' || era < 3 || d === 'oldtown') return [];
  const isHighRiseType = st === 'office_tower' || st === 'apartment' || st === 'emporium' || st === 'bank' || st === 'mixed_tower';
  if (area > 4 && !isHighRiseType) return [];
  return filterWorldEntriesForStruct(WORLD_STYLE_BUILDERS, st);
}

/**
 * Deterministic architectural descriptor for the Living Inspector UI when a lot belongs to any of
 * the 8 explicit architectural district themes (matches `pickExplicitWorldStyleVariant` lattice math exactly).
 */
export function describeExplicitWorldStyleBuilding(
  st: StructureType,
  tx: number,
  ty: number,
  w: number,
  h: number,
  level: number,
  theme: DistrictArchTheme,
  seed = 0
): { label: string; city: string; skyscraper: boolean } | null {
  if (!WORLD_STYLE_THEMES.has(theme)) return null;
  // A rerolled lot uses the seeded dice exactly as pickExplicitWorldStyleVariant does (a custom `r463` bypasses the lattice).
  const [lx, ly] = seededXY(tx, ty, 0, w, h);
  const entry = selectEntryForTheme(theme, st, lx, ly, level, w * h, seed ? seededR(tx, ty, seed)(463) : undefined);
  return entry ? { label: entry.label, city: entry.city, skyscraper: entry.skyscraper } : null;
}


setWorldThemeSelector(selectEntryForTheme);
