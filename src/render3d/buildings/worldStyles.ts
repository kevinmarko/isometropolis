/**
 * Real-world architectural building styles (NYC Brownstone & Pre-War, Parisian Haussmann & Beaux-Arts,
 * Tokyo Contemporary & Machiya, Nordic Timber & Mass-Timber).
 *
 * Pure deterministic builders using reserved salts 461–469. All emissive faces are strictly gated on
 * `lit > 0 && !boarded`, and all facade projections keep clean offsets so zero coplanar faces z-fight.
 */
import { latticeXY, seededR, seededXY } from './designSeed.ts';
import type { DistrictArchTheme, StructureType } from '../../types.ts';
import type { VisualDistrict } from './districtStyle.ts';
import { RGB, rgb, shade } from '../geoKit.ts';
import {
  FLOOR_H,
  Lot,
  MARGIN,
  P,
  awning,
  chimneyStack,
  cornice,
  detail,
  hash01,
  lampPost,
  mansard,
  pad,
  pick,
  pitchedRoof,
  plinth,
  waterTank,
  weatherCol,
  windowedBlock,
} from './kit.ts';
import { door, gableTri, nordicYard, planter, tokyoStreet, yellowCab } from './world/dressing.ts';
import type { LotBuilder } from './registry.ts';
import { stratifiedIndex } from './spatialVariety.ts';
import {
  buildNordicBarcodeRow,
  buildNordicKarlatornet,
  buildNordicMjostarnet,
  buildNordicTurningTorso,
  buildNycChrysler,
  buildNycEmpireState,
  buildNycFlatiron,
  buildNycOneWtc,
  buildParisGrandMagasin,
  buildParisGrandeArche,
  buildParisTourFirst,
  buildParisTourMontparnasse,
  buildTokyoAzabudaiTower,
  buildTokyoCocoonTower,
  buildTokyoMetroGov,
  buildTokyoMoriTower,
} from './worldSkyscrapers.ts';
import {
  buildNyc30Rock,
  buildNyc432Park,
  buildNycBodega,
  buildNycCarriageHouse,
  buildNycCitigroupCenter,
  buildNycDiner,
  buildNycDumboLoft,
  buildNycMidtownHotel,
  buildNycQueensRowhouse,
  buildNycSohoCastIron,
  buildNycUwsLimestone,
} from './world/nycBuildings.ts';
import {
  buildParisArtDecoImmeuble,
  buildParisBoulangerie,
  buildParisCanalBistro,
  buildParisCornerRotunda,
  buildParisHotelParticulier,
  buildParisMontmartreAtelier,
  buildParisStonePavillon,
  buildParisTourHekla,
  buildParisTourMajunga,
  buildParisTourSaintGobain,
  buildParisTourTotal,
} from './world/parisBuildings.ts';
import {
  buildTokyoAkihabaraArcade,
  buildTokyoCapsuleBlock,
  buildTokyoDocomoTower,
  buildTokyoManshon,
  buildTokyoMicroHouse,
  buildTokyoOmotesandoBoutique,
  buildTokyoRamenShop,
  buildTokyoSetagayaHome,
  buildTokyoSompoTower,
  buildTokyoTeaHouse,
  buildTokyoToranomonTower,
} from './world/tokyoBuildings.ts';
import {
  buildNordicBrickKarre,
  buildNordicBryggenRow,
  buildNordicFikaCafe,
  buildNordicFunkisVilla,
  buildNordicLighthouseAarhus,
  buildNordicNorraTornen,
  buildNordicNyhavnHouse,
  buildNordicSaraKulturhus,
  buildNordicSteppedTerrace,
  buildNordicTurfTimber,
  buildNordicWaterfrontOffice,
} from './world/nordicBuildings.ts';
import {
  buildNyc111West57,
  buildNyc30HudsonYards,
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
} from './world/nycBuildings2.ts';
import {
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
} from './world/parisBuildings2.ts';
import {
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
} from './world/tokyoBuildings2.ts';
import {
  buildNordicAaltoBrick,
  buildNordicBellaSky,
  buildNordicCactusTowers,
  buildNordicCitygate,
  buildNordicCopenhagenSilo,
  buildNordicFishermanRorbu,
  buildNordicGothenburgLandshovding,
  buildNordicIcelandCorrugated,
  buildNordicJugendBlock,
  buildNordicKistaScience,
  buildNordicMajakka,
  buildNordicMalmoCourtyard,
  buildNordicOsloFjordApt,
  buildNordicOsloPlaza,
  buildNordicPasteursTarn,
  buildNordicPosthuset,
  buildNordicRedStuga,
  buildNordicSaunaPavilion,
  buildNordicTreet,
  buildNordicVictoriaTower,
} from './world/nordicBuildings2.ts';
import {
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
} from './world/nycBuildings3.ts';
import {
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
} from './world/parisBuildings3.ts';
import {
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
} from './world/tokyoBuildings3.ts';
import {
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
} from './world/nordicBuildings3.ts';
import {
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
} from './world/mediterraneanBuildings.ts';
import {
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
} from './world/artDecoBuildings.ts';
import {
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
} from './world/glassMetropolisBuildings.ts';
import {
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
} from './world/solarpunkBuildings.ts';
import {
  buildLondonBelgraviaCrescent,
  buildLondonBloomsburySquareBlock,
  buildLondonCanaryClockTower,
  buildLondonCheesegraterWedge,
  buildLondonChelseaTownhouse,
  buildLondonClockSpireTower,
  buildLondonGeorgianTerrace,
  buildLondonGherkinDiagrid,
  buildLondonKensingtonMansion,
  buildLondonLeadenhallHall,
  buildLondonMayfairMews,
  buildLondonNeoGothicExchange,
  buildLondonPortlandStoneTower,
  buildLondonRedBrickArcade,
  buildLondonShardGlassSpire,
  buildLondonSohoCornerHouse,
  buildLondonStPaulDomeTower,
  buildLondonVictorianIronTower,
  buildLondonVictorianPub,
  buildLondonWalkieTalkieCurve,
} from './world/londonVictorianBuildings.ts';
import {
  buildVenetianAdriaticTower,
  buildVenetianBuranoRow,
  buildVenetianCampanileBelfry,
  buildVenetianCanalCourtyard,
  buildVenetianDoganaDomeTower,
  buildVenetianDogeResidence,
  buildVenetianFondacoCottage,
  buildVenetianGothicPalazzo,
  buildVenetianGrandCanalCrown,
  buildVenetianLagoonSpire,
  buildVenetianLidoColonnadeTower,
  buildVenetianLoggiaExchange,
  buildVenetianMarbleLighthouseTower,
  buildVenetianMuranoGlassTower,
  buildVenetianOchreCanalHouse,
  buildVenetianPorticoBlock,
  buildVenetianRialtoOsteria,
  buildVenetianSanMarcoArcade,
  buildVenetianTerracottaBellTower,
  buildVenetianVenetoArchedTower,
} from './world/venetianWaterfrontBuildings.ts';
import {
  buildNeoSeoulApgujeongFlats,
  buildNeoSeoulCheonggyeSkybridge,
  buildNeoSeoulCyberDiagrid,
  buildNeoSeoulDongdaemunCurve,
  buildNeoSeoulEuljiroShop,
  buildNeoSeoulGangnamMediaBlock,
  buildNeoSeoulHanRiverCrown,
  buildNeoSeoulHanokNeon,
  buildNeoSeoulHongdaeCafe,
  buildNeoSeoulItaewonVilla,
  buildNeoSeoulLotteSpire,
  buildNeoSeoulMapoNeonTerrace,
  buildNeoSeoulMyeongdongArcade,
  buildNeoSeoulNamsanHoloTower,
  buildNeoSeoulNeonArcology,
  buildNeoSeoulPulseMonolith,
  buildNeoSeoulSeongsuLoft,
  buildNeoSeoulSynthApex,
  buildNeoSeoulYeouidoFinBlade,
  buildNeoSeoulYongsanTechHub,
} from './world/neoSeoulBuildings.ts';
import { HONG_KONG_ENTRIES } from './world/hongKongBuildings.ts';
import { CHICAGO_ENTRIES } from './world/chicagoBuildings.ts';
import { GULF_ENTRIES } from './world/gulfBuildings.ts';
import { LATIN_COLONIAL_ENTRIES } from './world/latinColonialBuildings.ts';
import { DUTCH_ENTRIES } from './world/dutchBuildings.ts';
import { OTTOMAN_ENTRIES } from './world/ottomanBuildings.ts';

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

const NYC_BROWNSTONE: RGB[] = [rgb('#7c5642'), rgb('#8c624b'), rgb('#6e4c3a'), rgb('#946e54')];
const NYC_BRICK: RGB[] = [rgb('#994a39'), rgb('#884134'), rgb('#a45a42'), rgb('#7d3e33')];
const PARIS_LIMESTONE: RGB[] = [rgb('#e5dccb'), rgb('#dfd4be'), rgb('#d7cbb4')];
const PARIS_ZINC: RGB[] = [rgb('#6b7f94'), rgb('#647589'), rgb('#74879b')];
const TOKYO_CEDAR = rgb('#5c3d28');
const TOKYO_PLASTER: RGB[] = [rgb('#e8e4dc'), rgb('#dde1e6'), rgb('#d4d9df')];
const TOKYO_KAWARA = rgb('#586c88');
const TOKYO_SIGN_COLS: RGB[] = [rgb('#ef4444'), rgb('#38bdf8'), rgb('#f59e0b'), rgb('#ec4899'), rgb('#22c55e')];
const NORDIC_WALLS: RGB[] = [rgb('#9b342b'), rgb('#c79238'), rgb('#4a667c'), rgb('#b84534'), rgb('#5e7360')];
const NORDIC_SPRUCE = rgb('#cfa778');
const NORDIC_TRIM = rgb('#edeae2');
const IRON_DARK = rgb('#232830');
const WARM_LANTERN = rgb('#ffdf8a');

function clampFloorCount(lot: Lot, baseMin: number, baseMax: number): number {
  const extra = Math.max(0, lot.level - 1);
  return Math.min(baseMax, Math.max(baseMin, baseMin + extra));
}

// ------------------------------------------------------------------ 1. NYC Brownstone & Pre-War

/** Classic Brooklyn / Manhattan Brownstone stoop rowhouse with bay window, iron railings & bracketed cornice. */
export function buildNycBrownstone(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 73 + lot.ty * 31 + 11;

  const stone = wc(pick(NYC_BROWNSTONE, lot.r(461)));
  const trim = wc(shade(stone, 1.18));
  const roofCol = wc(P.flatRoof[1]);
  const s = f.b.s;
  const m = f.b.m;

  // Front paved sidewalk apron + recessed parlor stoop space
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);

  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - Math.min(0.14, hv * 0.28);
  const floors = clampFloorCount(lot, 3, 4);

  // Rusticated stone English basement base + main brownstone body
  const yBase = 0.01;
  const topY = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    yBase,
    floors,
    {
      wall: stone,
      trim,
      roof: roofCol,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: true,
    },
    seed
  );

  // Projecting 2nd-to-top-floor brownstone bay window on the left/right of the stoop
  const w = u1 - u0;
  if (w >= 0.48) {
    const baySide = lot.r(462) < 0.5 ? -1 : 1;
    const bayW = Math.min(0.32, w * 0.42);
    const bayU = baySide * (w * 0.22);
    const bayDepth = Math.min(0.065, hv - v1 - 0.03);
    if (bayDepth >= 0.03) {
      const bayH = Math.max(FLOOR_H * 1.4, topY - yBase - FLOOR_H * 0.85);
      f.rbox(s, bayU - bayW * 0.5, v1 + 0.002, bayU + bayW * 0.5, v1 + bayDepth, yBase + FLOOR_H * 0.55, bayH, shade(stone, 1.05), {
        top: trim,
      });
      // Bay front glazing
      const winCol = on ? WARM_LANTERN : P.winDay;
      const winBatch = on ? f.b.e : f.b.g;
      const eVal = on ? 0.85 : 0;
      const bayFloors = Math.max(1, floors - 1);
      for (let fl = 0; fl < bayFloors; fl++) {
        const wy = yBase + FLOOR_H * (0.72 + fl);
        if (wy + 0.045 >= yBase + FLOOR_H * 0.55 + bayH - 0.01) break;
        f.face(winBatch, bayU, v1 + bayDepth + 0.003, 0, 1, -bayW * 0.34, bayW * 0.34, wy, wy + 0.044, winCol, eVal);
      }
    }

    // Iconic NYC front sandstone stoop staircase + iron railings on the opposite side of the bay
    const stoopU = -baySide * (w * 0.24);
    const stoopW = Math.min(0.22, w * 0.30);
    const stoopOut = Math.min(0.10, hv - v1 - 0.025);
    if (stoopOut >= 0.04) {
      const steps = 4;
      const stoopH = FLOOR_H * 0.55;
      for (let st = 0; st < steps; st++) {
        const frac = (st + 1) / steps;
        const sv0 = v1 + 0.002 + (st / steps) * stoopOut;
        const sv1 = v1 + 0.002 + ((st + 1) / steps) * stoopOut;
        const sh = stoopH * (1 - (st / steps) * 0.72);
        f.rbox(s, stoopU - stoopW * 0.5, sv0, stoopU + stoopW * 0.5, sv1, yBase, sh, shade(trim, 0.94 + frac * 0.04));
      }
      detail(f, () => {
        for (const rs of [-1, 1]) {
          const ru = stoopU + rs * (stoopW * 0.5 + 0.006);
          f.box(m, ru, yBase + stoopH * 0.45, v1 + stoopOut * 0.52, 0.010, stoopH * 0.85, stoopOut, IRON_DARK);
        }
      });
    }
  }

  // Heavy bracketed Italianate brownstone roof cornice & rooftop stair bulkhead
  cornice(f, u0, v0, u1, v1, topY + 0.004, shade(stone, 0.82), 0.024, 0.022);
  f.rbox(s, u0 + 0.06, v0 + 0.06, u0 + Math.min(0.24, w * 0.38), v0 + Math.min(0.24, (v1 - v0) * 0.38), topY + 0.006, 0.065, shade(stone, 0.9), {
    top: roofCol,
  });

  detail(f, () => {
    if (!boarded) {
      lampPost(f, u1 - 0.03, hv - 0.04, yBase, 0.085, on);
    }
  });
  planter(f, -hu + 0.06, 0.01, hv - 0.045, wc(rgb('#cbbfa8')));
  planter(f, hu - 0.06, 0.01, hv - 0.045, wc(rgb('#cbbfa8')));
}

/** Classic Manhattan Pre-War Brick Apartment / SoHo Loft / Setback Tower with fire escapes & wooden water tower. */
export function buildNycPreWarTower(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty * 53 + 17;

  const brick = wc(pick(NYC_BRICK, lot.r(463)));
  const limestone = wc(P.limestone[1]);
  const roofCol = wc(P.flatRoof[0]);
  const s = f.b.s;
  const m = f.b.m;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const d = v1 - v0;
  const y0 = 0.01;

  // Rusticated 1-2 floor limestone base + warm red-brick shaft
  const baseFloors = lot.level >= 3 ? 2 : 1;
  const shaftFloors = clampFloorCount(lot, 4, 8);
  const yBaseTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    baseFloors,
    {
      wall: limestone,
      trim: shade(limestone, 1.08),
      roof: roofCol,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      shop: true,
    },
    seed
  );
  plinth(f, u0, v0, u1, v1, yBaseTop + 0.002, 0.018, shade(limestone, 1.05), 0.008);

  const yShaftTop = windowedBlock(
    f,
    u0 + 0.012,
    v0 + 0.012,
    u1 - 0.012,
    v1 - 0.012,
    yBaseTop + 0.022,
    shaftFloors,
    {
      wall: brick,
      trim: limestone,
      roof: roofCol,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
    },
    seed + 3
  );
  cornice(f, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, yShaftTop + 0.002, limestone, 0.018, 0.018);

  // Iconic Manhattan wrought-iron fire escape balconies on the street front
  detail(f, () => {
    const feW = Math.min(0.28, w * 0.42);
    for (let fl = 0; fl < Math.min(shaftFloors, 5); fl++) {
      const fy = yBaseTop + 0.026 + fl * FLOOR_H + 0.01;
      f.box(m, 0, fy, v1 + 0.016, feW, 0.010, 0.024, IRON_DARK);
      f.box(m, 0, fy + 0.026, v1 + 0.026, feW, 0.008, 0.008, IRON_DARK);
    }
  });

  // Pre-War upper setback penthouse & iconic NYC wooden rooftop water tower!
  const setU = Math.min(0.14, w * 0.20);
  const setV = Math.min(0.14, d * 0.20);
  let crownTop = yShaftTop + 0.022;
  if (w - setU * 2 >= 0.24 && d - setV * 2 >= 0.24) {
    crownTop = windowedBlock(
      f,
      u0 + setU,
      v0 + setV,
      u1 - setU,
      v1 - setV,
      yShaftTop + 0.024,
      lot.level >= 3 ? 2 : 1,
      {
        wall: shade(brick, 1.06),
        trim: limestone,
        roof: roofCol,
        lit: boarded ? 0 : lit,
        boarded,
        parapet: false,
      },
      seed + 7
    );
    // Wooden NYC rooftop water tank standing on the setback corner
    waterTank(f, u1 - setU - 0.08, v0 + setV + 0.08, crownTop + 0.004, Math.min(1.25, Math.max(0.85, Math.min(w, d) * 0.9)));
  } else {
    waterTank(f, u1 - 0.12, v0 + 0.12, yShaftTop + 0.024, 0.85);
  }

  // Green striped Manhattan doorman lobby awning on street front
  awning(f, 0, -Math.min(0.16, w * 0.22), Math.min(0.16, w * 0.22), v1 + 0.004, y0 + FLOOR_H * 0.72, 0.045, wc(rgb('#1f5138')));

  if (on && lot.level >= 3) {
    // Subtle rooftop mechanical finial lantern (strictly gated on lit > 0)
    f.box(s, 0, crownTop + 0.004, 0, 0.05, 0.05, 0.05, limestone);
    f.box(f.b.e, 0, crownTop + 0.056, 0, 0.032, 0.024, 0.032, WARM_LANTERN, { e: 1.1 });
  }
  yellowCab(f, -hu + 0.1, 0.012, hv - 0.028);
}

// ------------------------------------------------------------------ 2. Parisian Haussmann & Beaux-Arts

/** Classic Boulevard Haussmann limestone apartment/shop block with zinc mansard roof & wrought-iron balconies. */
export function buildParisianMansard(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 83 + lot.ty * 47 + 23;

  const cream = wc(pick(PARIS_LIMESTONE, lot.r(464)));
  const trim = wc(shade(cream, 1.07));
  const zinc = wc(pick(PARIS_ZINC, lot.r(465)));
  const m = f.b.m;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const y0 = 0.01;
  const floors = clampFloorCount(lot, 3, 5);

  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    floors,
    {
      wall: cream,
      trim,
      roof: zinc,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      shop: true,
    },
    seed
  );

  // Iconic continuous Haussmann 2nd-floor & top-floor wrought-iron filants balconies
  const balFloors = floors >= 4 ? [1, floors - 1] : [floors - 1];
  for (const bf of balFloors) {
    const by = y0 + bf * FLOOR_H + 0.008;
    plinth(f, u0, v0, u1, v1, by, 0.012, trim, 0.020);
    detail(f, () => {
      f.box(m, 0, by + 0.012, v1 + 0.022, w + 0.02, 0.022, 0.007, IRON_DARK);
      f.box(m, 0, by + 0.012, v0 - 0.022, w + 0.02, 0.022, 0.007, IRON_DARK);
    });
  }

  // Steep blue-grey zinc Haussmann mansard roof with dormer windows & terracotta chimney pairs
  cornice(f, u0, v0, u1, v1, yTop + 0.002, trim, 0.022, 0.020);
  const mansTop = mansard(f, u0, v0, u1, v1, yTop + 0.024, 0.115, zinc, boarded ? 0 : lit, seed);
  detail(f, () => {
    chimneyStack(f, u0 + Math.min(0.14, w * 0.22), v0 + 0.14, mansTop + 0.004, 0.052, wc(rgb('#b86b4b')));
    if (w >= 0.6) {
      chimneyStack(f, u1 - Math.min(0.14, w * 0.22), v1 - 0.14, mansTop + 0.004, 0.052, wc(rgb('#b86b4b')));
    }
    if (!boarded) {
      awning(f, 0, -w * 0.34, w * 0.34, v1 + 0.004, y0 + FLOOR_H * 0.78, 0.048, wc(rgb('#8c2d2d')));
      lampPost(f, u0 + 0.04, hv - 0.04, y0, 0.085, on);
    }
  });
  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.035, hv - 0.035, y0, 0.085, on);
  });
  planter(f, -hu + 0.06, y0, hv - 0.045, trim);
}

/** Grand Parisian Beaux-Arts pavilion/townhouse with rusticated base, slate hip roof & copper cresting. */
export function buildBeauxArtsPavilion(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 67 + lot.ty * 41 + 29;

  const cream = wc(pick(PARIS_LIMESTONE, lot.r(466)));
  const trim = wc(shade(cream, 1.09));
  const slate = wc(rgb('#6fae98'));
  const copper = wc(rgb('#d9b148'));
  const s = f.b.s;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const y0 = 0.01;
  const floors = clampFloorCount(lot, 2, 3);

  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    floors,
    {
      wall: cream,
      trim,
      roof: slate,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
    },
    seed
  );

  // Decorative front stone pediment over the central entrance bay
  const pedW = Math.min(0.28, w * 0.42);
  f.box(s, 0, yTop - 0.01, v1 + 0.014, pedW, 0.055, 0.020, trim);
  cornice(f, u0, v0, u1, v1, yTop + 0.002, trim, 0.020, 0.018);
  const roofTop = pitchedRoof(f, u0, v0, u1, v1, yTop + 0.024, 0.13, slate, {
    kind: 'hip',
    overhang: 0.016,
    lit: boarded ? 0 : lit,
    seed,
    trim,
  });
  // Patinated verdigris copper ridge cresting
  f.box(f.b.m, 0, roofTop + 0.003, 0, Math.max(0.08, w * 0.42), 0.018, 0.014, copper);
  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, y0, 0.085, on);
  });
  const face = { side: 0 as const, plane: v1, half: w / 2 };
  gableTri(f, face, -pedW / 2 - 0.01, pedW / 2 + 0.01, yTop + 0.045, 0.055, trim, 0.026);
  door(f, face, 0, y0, 0.07, 0.09, wc(rgb('#2f5d52')), trim, true, 0.012);
  planter(f, -hu + 0.06, y0, hv - 0.045, trim);
}

// ------------------------------------------------------------------ 3. Tokyo Contemporary & Machiya

/** Traditional-modern Kyoto/Tokyo Machiya townhouse & neighborhood shop with cedar slats & Kawara tiled roof. */
export function buildTokyoMachiya(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 101 + lot.ty * 59 + 37;

  const cedar = wc(TOKYO_CEDAR);
  const plaster = wc(pick(TOKYO_PLASTER, lot.r(467)));
  const kawara = wc(TOKYO_KAWARA);
  const s = f.b.s;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[0]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const y0 = 0.01;

  // Ground floor in dark cedar wood with warm shoji-lit storefront + projecting mid-eave pent roof
  const y1 = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    1,
    {
      wall: cedar,
      trim: shade(cedar, 0.78),
      roof: kawara,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      shop: true,
    },
    seed
  );
  // Iconic Japanese mid-floor projecting Kawara pent-eave canopy (`hisashi`)
  awning(f, 0, u0 + 0.01, u1 - 0.01, v1 + 0.004, y1 + 0.008, 0.055, kawara, 0.022);

  // Upper floor(s) in crisp white Japanese plaster with cedar timber lattice strips
  const upperFloors = clampFloorCount(lot, 1, 2);
  const yTop = windowedBlock(
    f,
    u0 + 0.01,
    v0 + 0.01,
    u1 - 0.01,
    v1 - 0.01,
    y1 + 0.004,
    upperFloors,
    {
      wall: plaster,
      trim: cedar,
      roof: kawara,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
    },
    seed + 5
  );

  // Deep overhanging charcoal Kawara tiled gable roof
  pitchedRoof(f, u0, v0, u1, v1, yTop, 0.125, kawara, {
    kind: 'gable',
    overhang: 0.036,
    lit: boarded ? 0 : lit,
    seed,
    trim: shade(kawara, 1.25),
  });

  // Vertical wooden koshi lattice slats + warm paper shop lantern (strictly gated on lit > 0)
  detail(f, () => {
    const slats = Math.max(3, Math.min(7, Math.floor(w * 9)));
    for (let i = 0; i < slats; i++) {
      const su = u0 + 0.05 + ((w - 0.10) * i) / Math.max(1, slats - 1);
      f.box(s, su, y1 + 0.018, v1 + 0.006, 0.010, FLOOR_H * 0.78, 0.010, cedar);
    }
    if (on) {
      // Glowing warm chochin paper lantern hanging under the hisashi eave
      f.box(f.b.e, u1 - 0.09, y1 - 0.036, v1 + 0.034, 0.026, 0.034, 0.026, WARM_LANTERN, { e: 1.3 });
    }
  });
  tokyoStreet(lot, 'lantern');
}

/** Modern Tokyo slim mixed-use apartment / Shinjuku pencil tower with recessed glass balconies & vertical signage. */
export function buildTokyoPencilTower(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 109 + lot.ty * 61 + 43;

  const tileWall = wc(pick(TOKYO_PLASTER, lot.r(468)));
  const steel = wc(P.steelDark);
  const roofCol = wc(P.flatRoof[0]);
  const signCol = pick(TOKYO_SIGN_COLS, lot.r(469));
  const s = f.b.s;
  const m = f.b.m;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const y0 = 0.01;
  const floors = clampFloorCount(lot, 4, 9);

  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    floors,
    {
      wall: tileWall,
      trim: steel,
      roof: roofCol,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: true,
      shop: true,
    },
    seed
  );

  // Stacked Tokyo cantilevered horizontal balcony slabs with translucent glass guardrails on street front
  for (let fl = 1; fl < floors; fl++) {
    const by = y0 + fl * FLOOR_H + 0.005;
    f.box(s, 0, by, v1 + 0.022, w * 0.88, 0.012, 0.036, shade(tileWall, 0.92));
    f.box(f.b.g, 0, by + 0.012, v1 + 0.037, w * 0.86, 0.028, 0.006, P.winDay);
  }

  // Rooftop steel mechanical penthouse & slim Tokyo rooftop antenna mast (mast in main batch so far LOD retains skyline silhouette)
  const mechW = Math.min(0.28, w * 0.44);
  f.box(s, -w * 0.14, yTop + 0.006, -0.04, mechW, 0.075, Math.min(0.26, (v1 - v0) * 0.42), shade(tileWall, 0.84), {
    top: roofCol,
  });
  f.box(m, w * 0.16, yTop + 0.006, 0.02, 0.014, 0.18, 0.014, steel);
  detail(f, () => {
    f.box(m, w * 0.16, yTop + 0.12, 0.02, 0.06, 0.008, 0.008, steel);
  });

  // Iconic Tokyo vertical projecting street-side neon/LED blade sign (strictly gated on lit > 0)
  const signH = Math.min(0.26, (floors - 1) * FLOOR_H * 0.55);
  const signY = y0 + FLOOR_H * 1.15;
  const signU = u1 + 0.026;
  if (signU <= hu - 0.008) {
    f.box(m, signU, signY, v1 - 0.08, 0.018, signH, 0.052, steel);
    if (on) {
      f.box(f.b.e, signU + 0.010, signY + 0.01, v1 - 0.08, 0.006, signH - 0.02, 0.042, signCol, { e: 1.45 });
    }
  }
  tokyoStreet(lot, 'sign');
}

// ------------------------------------------------------------------ 4. Nordic Timber & Mass-Timber

/** Iconic Scandinavian steep-gabled timber & brick townhouse (Falun red, ochre, fjord blue) with crisp white trim. */
export function buildNordicGableHouse(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 79 + lot.ty * 37 + 53;

  const wall = wc(pick(NORDIC_WALLS, lot.r(461)));
  const trim = wc(NORDIC_TRIM);
  const slate = wc(rgb('#bf5a45'));
  const s = f.b.s;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const y0 = 0.01;
  const floors = clampFloorCount(lot, 2, 3);

  // Granite foundation plinth + colorful Scandinavian clapboard walls
  plinth(f, u0, v0, u1, v1, y0, 0.032, wc(P.concrete[1]), 0.006);
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0 + 0.032,
    floors,
    {
      wall,
      trim,
      roof: slate,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
    },
    seed
  );

  // Crisp white Scandinavian timber corner pilaster boards
  detail(f, () => {
    const hBody = yTop - (y0 + 0.032);
    for (const cu of [u0 - 0.004, u1 + 0.004]) {
      for (const cv of [v0 - 0.004, v1 + 0.004]) {
        f.box(s, cu, y0 + 0.032, cv, 0.016, hBody, 0.016, trim);
      }
    }
  });

  // Steep Nordic snow-shedding slate gable roof + brick hearth chimney
  const roofTop = pitchedRoof(f, u0, v0, u1, v1, yTop, 0.175, slate, {
    kind: 'gable',
    overhang: 0.024,
    lit: boarded ? 0 : lit,
    seed,
    trim,
  });
  detail(f, () => {
    chimneyStack(f, u0 + Math.min(0.16, w * 0.25), 0, roofTop - 0.04, 0.085, wc(rgb('#7e3b31')));
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, y0, 0.08, on);
  });
  nordicYard(lot);
}

/** Contemporary Scandinavian mass-timber apartment & office block with warm spruce fins & green sedum roof garden. */
export function buildNordicMassTimber(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 91 + lot.ty * 43 + 61;

  const spruce = wc(NORDIC_SPRUCE);
  const darkTimber = wc(shade(NORDIC_SPRUCE, 0.72));
  const sedum = wc(P.lawn);
  const trim = wc(NORDIC_TRIM);
  const s = f.b.s;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = u1 - u0;
  const d = v1 - v0;
  const y0 = 0.01;
  const floors = clampFloorCount(lot, 3, 6);

  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    y0,
    floors,
    {
      wall: spruce,
      trim,
      roof: sedum,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      shop: true,
    },
    seed
  );

  // Vertical Nordic laminated-timber solar fins along the street facade
  detail(f, () => {
    const fins = Math.max(4, Math.min(9, Math.floor(w * 9)));
    const finH = (floors - 1) * FLOOR_H;
    for (let i = 0; i < fins; i++) {
      const fu = u0 + 0.04 + ((w - 0.08) * i) / Math.max(1, fins - 1);
      f.box(s, fu, y0 + FLOOR_H, v1 + 0.008, 0.012, finH, 0.016, darkTimber);
    }
  });

  // Stepped green-sedum living terrace roof + recessed Scandinavian timber penthouse
  pad(f, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, sedum, yTop + 0.004, 0.012);
  if (w >= 0.45 && d >= 0.45) {
    const pU0 = u0 + w * 0.14;
    const pU1 = u1 - w * 0.14;
    const pV0 = v0 + d * 0.14;
    const pV1 = v1 - d * 0.28;
    if (pU1 - pU0 >= 0.2 && pV1 - pV0 >= 0.2) {
      const pTop = windowedBlock(
        f,
        pU0,
        pV0,
        pU1,
        pV1,
        yTop + 0.018,
        1,
        {
          wall: trim,
          trim: darkTimber,
          roof: sedum,
          lit: boarded ? 0 : lit,
          boarded,
          parapet: false,
        },
        seed + 9
      );
      pad(f, pU0 + 0.02, pV0 + 0.02, pU1 - 0.02, pV1 - 0.02, sedum, pTop + 0.003, 0.010);
    }
  }
  nordicYard(lot);
}

// ------------------------------------------------------------------ Dispatch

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

export const WORLD_STYLE_BUILDERS: ReadonlyArray<WorldStyleBuilderEntry> = [
  // ======================== 1. NYC Brownstone, Pre-War & Manhattan Skyline (57: 13 D1 + 17 D2 + 27 D3)
  // Low Density (D1)
  { name: 'nycBrownstone', label: 'Brooklyn Brownstone Rowhouse', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycBrownstone, st: 'house' },
  { name: 'nycQueensRowhouse', label: 'Queens Brick Rowhouse', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycQueensRowhouse, st: 'house' },
  { name: 'nycBodega', label: 'NYC Corner Bodega & Deli', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycBodega, st: 'market' },
  { name: 'nycDiner', label: 'Manhattan Streamline Diner', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycDiner, st: 'tavern' },
  { name: 'nycCarriageHouse', label: 'West Village Carriage House', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycCarriageHouse, st: 'house' },
  { name: 'nycVictorianFlatbush', label: 'Ditmas Park Victorian Porch House', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycVictorianFlatbush, st: 'house' },
  { name: 'nycBronxRowhouse', label: 'Bronx Limestone Rowhouse', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycBronxRowhouse, st: 'house' },
  { name: 'nycCornerPub', label: 'Irish Brick Corner Tavern', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycCornerPub, st: 'tavern' },
  { name: 'nycAutoGarage', label: 'Art Deco Corner Garage & Deli', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycAutoGarage, st: 'market' },
  { name: 'nycParkSlopeLimestone', label: 'Park Slope Bow-Front Limestone', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycParkSlopeLimestone, st: 'house' },
  { name: 'nycChinatownTenement', label: 'Chinatown Brick Tenement & Noodle Shop', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycChinatownTenement, st: 'tavern' },
  { name: 'nycRedHookRowhouse', label: 'Red Hook Federal Brick Rowhouse', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycRedHookRowhouse, st: 'house' },
  { name: 'nycQueensBungalow', label: 'Astoria Brick Two-Family Porch House', city: 'New York City', density: 1, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycQueensBungalow, st: 'house' },
  // Medium Density (D2)
  { name: 'nycPreWarTower', label: 'Manhattan Pre-War Brick Loft', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycPreWarTower, st: 'apartment' },
  { name: 'nycSohoCastIron', label: 'SoHo Cast-Iron Loft Building', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycSohoCastIron, st: 'townhouse' },
  { name: 'nycUwsLimestone', label: 'Upper West Side Limestone Mansion', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycUwsLimestone, st: 'villa' },
  { name: 'nycDumboLoft', label: 'DUMBO Brick Warehouse Loft', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycDumboLoft, st: 'emporium' },
  { name: 'nycMidtownHotel', label: 'Midtown Art Deco Boutique Hotel', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycMidtownHotel, st: 'bank' },
  { name: 'nycDakotaMansion', label: 'Upper West Side Château (The Dakota)', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycDakotaMansion, st: 'villa' },
  { name: 'nycChelseaBrick', label: 'Chelsea Brick Gallery Loft', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycChelseaBrick, st: 'emporium' },
  { name: 'nycArtDecoApt', label: 'Grand Concourse Art Deco Apartment', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycArtDecoApt, st: 'apartment' },
  { name: 'nycTribecaCastIron', label: 'TriBeCa Cast-Iron Arcade Loft', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycTribecaCastIron, st: 'townhouse' },
  { name: 'nycHarlemRenaissance', label: 'Harlem Renaissance Limestone Block', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycHarlemRenaissance, st: 'apartment' },
  { name: 'nycMeatpackingStudio', label: 'Meatpacking Glass-over-Brick Studio', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycMeatpackingStudio, st: 'bank' },
  { name: 'nycGramercyClub', label: 'Gramercy Park Brick Townhouse Club', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycGramercyClub, st: 'townhouse' },
  { name: 'nycFlatironLoft', label: "Ladies' Mile Beaux-Arts Storefront Loft", city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycFlatironLoft, st: 'emporium' },
  { name: 'nycAnsoniaHotel', label: 'Upper West Side Turret Block (The Ansonia)', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycAnsoniaHotel, st: 'villa' },
  { name: 'nycBeresfordApt', label: 'Central Park West Twin-Tower (The Beresford)', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycBeresfordApt, st: 'apartment' },
  { name: 'nycBrooklynWarehouse', label: 'Navy Yard Sawtooth Brick Loft', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycBrooklynWarehouse, st: 'emporium' },
  { name: 'nycHudsonSquareLoft', label: 'Hudson Square Industrial Print Loft', city: 'New York City', density: 2, skyscraper: false, theme: 'nyc_brownstone', fn: buildNycHudsonSquareLoft, st: 'bank' },
  // High Density (D3 — Age 3 Skyline)
  { name: 'nycEmpireState', label: 'Empire State Building', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycEmpireState, st: 'office_tower' },
  { name: 'nycChrysler', label: 'Chrysler Building', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycChrysler, st: 'office_tower' },
  { name: 'nycOneWtc', label: 'One World Trade Center', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycOneWtc, st: 'office_tower' },
  { name: 'nycFlatiron', label: 'Flatiron Building', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycFlatiron, st: 'bank' },
  { name: 'nyc30Rock', label: '30 Rockefeller Plaza', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc30Rock, st: 'office_tower' },
  { name: 'nycCitigroupCenter', label: 'Citigroup Center (601 Lexington)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycCitigroupCenter, st: 'office_tower' },
  { name: 'nyc432Park', label: '432 Park Avenue', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc432Park, st: 'apartment' },
  { name: 'nycWoolworth', label: 'Woolworth Building', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycWoolworth, st: 'office_tower' },
  { name: 'nycSeagram', label: 'Seagram Building', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycSeagram, st: 'office_tower' },
  { name: 'nycMetLife', label: 'MetLife Building (200 Park Ave)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycMetLife, st: 'office_tower' },
  { name: 'nycHearstTower', label: 'Hearst Tower', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycHearstTower, st: 'office_tower' },
  { name: 'nycOneVanderbilt', label: 'One Vanderbilt', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycOneVanderbilt, st: 'office_tower' },
  { name: 'nyc30HudsonYards', label: '30 Hudson Yards (The Edge)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc30HudsonYards, st: 'office_tower' },
  { name: 'nycCentralParkTower', label: 'Central Park Tower', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycCentralParkTower, st: 'apartment' },
  { name: 'nyc111West57', label: '111 West 57th St (Steinway Tower)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc111West57, st: 'apartment' },
  { name: 'nycBankOfAmerica', label: 'Bank of America Tower (One Bryant Park)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycBankOfAmerica, st: 'office_tower' },
  { name: 'nyc550Madison', label: '550 Madison Avenue (AT&T / Sony)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc550Madison, st: 'office_tower' },
  { name: 'nyc70Pine', label: '70 Pine Street (Cities Service)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc70Pine, st: 'office_tower' },
  { name: 'nyc40WallStreet', label: '40 Wall Street', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc40WallStreet, st: 'office_tower' },
  { name: 'nycOneWorldwidePlaza', label: 'One Worldwide Plaza', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycOneWorldwidePlaza, st: 'office_tower' },
  { name: 'nycLeverHouse', label: 'Lever House (390 Park Ave)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycLeverHouse, st: 'office_tower' },
  { name: 'nyc270ParkAve', label: '270 Park Avenue (JPMorgan Chase)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc270ParkAve, st: 'office_tower' },
  { name: 'nyc53W53', label: '53W53 (MoMA Tower)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc53W53, st: 'apartment' },
  { name: 'nyc220CentralParkSouth', label: '220 Central Park South', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNyc220CentralParkSouth, st: 'apartment' },
  { name: 'nycSpiralHudsonYards', label: 'The Spiral (66 Hudson Blvd)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycSpiralHudsonYards, st: 'office_tower' },
  { name: 'nycOne57', label: 'One57 (Billionaires Row)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycOne57, st: 'apartment' },
  { name: 'nycGEBuilding570Lex', label: '570 Lexington Ave (GE Building)', city: 'New York City', density: 3, skyscraper: true, theme: 'nyc_brownstone', fn: buildNycGEBuilding570Lex, st: 'office_tower' },

  // ======================== 2. Parisian Haussmann & La Défense (57: 13 D1 + 17 D2 + 27 D3)
  // Low Density (D1)
  { name: 'beauxArtsPavilion', label: 'Beaux-Arts Townhouse Pavilion', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildBeauxArtsPavilion, st: 'house' },
  { name: 'parisBoulangerie', label: 'Parisian Corner Boulangerie', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBoulangerie, st: 'market' },
  { name: 'parisMontmartreAtelier', label: 'Montmartre Artist Atelier', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisMontmartreAtelier, st: 'house' },
  { name: 'parisStonePavillon', label: 'Île-de-France Meulière Pavillon', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisStonePavillon, st: 'house' },
  { name: 'parisCanalBistro', label: 'Canal Saint-Martin Bistro Row', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisCanalBistro, st: 'tavern' },
  { name: 'parisMaraisTownhouse', label: 'Le Marais Half-Timber House', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisMaraisTownhouse, st: 'house' },
  { name: 'parisBookshop', label: 'Left Bank Librairie & Café', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBookshop, st: 'market' },
  { name: 'parisButteCottage', label: 'Butte-aux-Cailles Town Cottage', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisButteCottage, st: 'house' },
  { name: 'parisBrasserie', label: 'Belle Époque Corner Brasserie', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBrasserie, st: 'tavern' },
  { name: 'parisSaintGermainCafe', label: 'Saint-Germain-des-Prés Corner Café', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisSaintGermainCafe, st: 'tavern' },
  { name: 'parisBellevilleRowhouse', label: 'Belleville Ochre Courtyard House', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBellevilleRowhouse, st: 'house' },
  { name: 'parisIleSaintLouisHouse', label: 'Île Saint-Louis Limestone Townhouse', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisIleSaintLouisHouse, st: 'house' },
  { name: 'parisMontparnasseStudio', label: 'Montparnasse Glass-Roof Studio', city: 'Paris', density: 1, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisMontparnasseStudio, st: 'market' },
  // Medium Density (D2)
  { name: 'parisianMansard', label: 'Boulevard Haussmann Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisianMansard, st: 'apartment' },
  { name: 'parisGrandMagasin', label: 'Galeries Lafayette Haussmann', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisGrandMagasin, st: 'emporium' },
  { name: 'parisCornerRotunda', label: 'Haussmann Corner Rotunda Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisCornerRotunda, st: 'townhouse' },
  { name: 'parisHotelParticulier', label: 'Le Marais Hôtel Particulier', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisHotelParticulier, st: 'villa' },
  { name: 'parisArtDecoImmeuble', label: 'Parisian 1930s Art Deco Immeuble', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisArtDecoImmeuble, st: 'bank' },
  { name: 'parisBeauxArtsBank', label: 'Beaux-Arts Limestone Bank', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBeauxArtsBank, st: 'bank' },
  { name: 'parisPassageArcade', label: 'Parisian Covered Passage Gallery', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisPassageArcade, st: 'emporium' },
  { name: 'parisOperaImmeuble', label: 'Grands Boulevards Balcony Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisOperaImmeuble, st: 'apartment' },
  { name: 'parisArtNouveau', label: '16th Arrondissement Art Nouveau Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisArtNouveau, st: 'villa' },
  { name: 'parisBercyBrick', label: 'Bercy Polychrome Brick Loft', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBercyBrick, st: 'townhouse' },
  { name: 'parisRiveGaucheModern', label: 'Paris Rive Gauche Modern Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisRiveGaucheModern, st: 'apartment' },
  { name: 'parisPlaceVosgesPavilion', label: 'Place des Vosges Brick-Stone Arcade', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisPlaceVosgesPavilion, st: 'townhouse' },
  { name: 'parisBastilleLoft', label: 'Faubourg Saint-Antoine Courtyard Loft', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBastilleLoft, st: 'apartment' },
  { name: 'parisTrocaderoBlock', label: 'Trocadéro Curved Limestone Immeuble', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisTrocaderoBlock, st: 'apartment' },
  { name: 'parisBeaubourgLoft', label: 'Marais Exposed-Steel Gallery Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisBeaubourgLoft, st: 'emporium' },
  { name: 'parisAuteuilVilla', label: 'Auteuil Modernist Stucco Villa Block', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisAuteuilVilla, st: 'villa' },
  { name: 'parisGrandsMoulins', label: 'Paris Rive Gauche Stone Mill Loft', city: 'Paris', density: 2, skyscraper: false, theme: 'parisian_haussmann', fn: buildParisGrandsMoulins, st: 'bank' },
  // High Density (D3 — Age 3 Skyline)
  { name: 'parisTourFirst', label: 'Tour First (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourFirst, st: 'office_tower' },
  { name: 'parisGrandeArche', label: 'La Grande Arche de la Défense', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisGrandeArche, st: 'office_tower' },
  { name: 'parisTourMontparnasse', label: 'Tour Montparnasse', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourMontparnasse, st: 'office_tower' },
  { name: 'parisTourHekla', label: 'Tour Hekla (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourHekla, st: 'office_tower' },
  { name: 'parisTourMajunga', label: 'Tour Majunga (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourMajunga, st: 'office_tower' },
  { name: 'parisTourTotal', label: 'Tour Total Coupole (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourTotal, st: 'office_tower' },
  { name: 'parisTourSaintGobain', label: 'Tour Saint-Gobain (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourSaintGobain, st: 'office_tower' },
  { name: 'parisTourDuo', label: 'Tours Duo (Jean Nouvel)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourDuo, st: 'office_tower' },
  { name: 'parisTourD2', label: 'Tour D2 (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourD2, st: 'office_tower' },
  { name: 'parisTourCarpeDiem', label: 'Tour Carpe Diem (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourCarpeDiem, st: 'office_tower' },
  { name: 'parisTourTrinity', label: 'Tour Trinity (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourTrinity, st: 'office_tower' },
  { name: 'parisCoeurDefense', label: 'Cœur Défense', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisCoeurDefense, st: 'office_tower' },
  { name: 'parisTourAreva', label: 'Tour Areva (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourAreva, st: 'office_tower' },
  { name: 'parisTourEqho', label: 'Tour Eqho (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourEqho, st: 'office_tower' },
  { name: 'parisTourGranite', label: 'Tour Granite (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourGranite, st: 'office_tower' },
  { name: 'parisTourT1', label: 'Tour T1 (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourT1, st: 'office_tower' },
  { name: 'parisTribunal', label: 'Tribunal de Paris (Renzo Piano)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTribunal, st: 'office_tower' },
  { name: 'parisTourAlto', label: 'Tour Alto (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourAlto, st: 'office_tower' },
  { name: 'parisTourLandscape', label: 'Tour Landscape (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourLandscape, st: 'office_tower' },
  { name: 'parisTourAurore', label: 'Tour Aurore (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourAurore, st: 'office_tower' },
  { name: 'parisTourCB21', label: 'Tour CB21 (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourCB21, st: 'office_tower' },
  { name: 'parisTourAriane', label: 'Tour Ariane (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourAriane, st: 'office_tower' },
  { name: 'parisTourAdria', label: 'Tour Adria (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourAdria, st: 'office_tower' },
  { name: 'parisTourEgee', label: 'Tour Égée (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourEgee, st: 'office_tower' },
  { name: 'parisTourSequana', label: 'Tour Sequana (Issy)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourSequana, st: 'office_tower' },
  { name: 'parisTourManhattan', label: 'Tour Manhattan (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourManhattan, st: 'office_tower' },
  { name: 'parisTourLink', label: 'The Link (La Défense)', city: 'Paris', density: 3, skyscraper: true, theme: 'parisian_haussmann', fn: buildParisTourLink, st: 'office_tower' },

  // ======================== 3. Tokyo Machiya & Shinjuku Skyline (57: 13 D1 + 17 D2 + 27 D3)
  // Low Density (D1)
  { name: 'tokyoMachiya', label: 'Kyoto / Tokyo Machiya', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoMachiya, st: 'house' },
  { name: 'tokyoMicroHouse', label: 'Tokyo Concrete Micro-House', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoMicroHouse, st: 'house' },
  { name: 'tokyoRamenShop', label: 'Shimokitazawa Ramen & Izakaya', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoRamenShop, st: 'tavern' },
  { name: 'tokyoSetagayaHome', label: 'Setagaya Contemporary Home', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoSetagayaHome, st: 'house' },
  { name: 'tokyoTeaHouse', label: 'Yanaka Kawara Tea House', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoTeaHouse, st: 'market' },
  { name: 'tokyoIzakaya', label: 'Shinjuku Alley Izakaya', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoIzakaya, st: 'tavern' },
  { name: 'tokyoKonbini', label: 'Corner Konbini & Apartment', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoKonbini, st: 'market' },
  { name: 'tokyoYanakaHouse', label: 'Yanaka Traditional Tile House', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoYanakaHouse, st: 'house' },
  { name: 'tokyoKissaten', label: 'Showa Retro Kissaten Café', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoKissaten, st: 'tavern' },
  { name: 'tokyoKagurazakaTownhouse', label: 'Kagurazaka Black-Cedar Townhouse', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoKagurazakaTownhouse, st: 'house' },
  { name: 'tokyoKichijojiBakery', label: 'Kichijoji Timber-Trim Bakery', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoKichijojiBakery, st: 'market' },
  { name: 'tokyoAsakusaShopHouse', label: 'Asakusa Kawara-Roof Shop House', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoAsakusaShopHouse, st: 'tavern' },
  { name: 'tokyoNakameguroHouse', label: 'Nakameguro Riverfront Concrete House', city: 'Tokyo', density: 1, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoNakameguroHouse, st: 'house' },
  // Medium Density (D2)
  { name: 'tokyoPencilTower', label: 'Shinjuku Pencil Tower', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoPencilTower, st: 'apartment' },
  { name: 'tokyoOmotesandoBoutique', label: 'Omotesando Glass Boutique', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoOmotesandoBoutique, st: 'bank' },
  { name: 'tokyoManshon', label: 'Tokyo Manshon Condo Block', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoManshon, st: 'townhouse' },
  { name: 'tokyoAkihabaraArcade', label: 'Akihabara Neon Arcade', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoAkihabaraArcade, st: 'emporium' },
  { name: 'tokyoCapsuleBlock', label: 'Metabolist Capsule Block', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoCapsuleBlock, st: 'villa' },
  { name: 'tokyoGinzaBoutique', label: 'Ginza Flagship Glass Box', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoGinzaBoutique, st: 'bank' },
  { name: 'tokyoShibuyaDept', label: 'Shibuya Department Corner Block', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoShibuyaDept, st: 'emporium' },
  { name: 'tokyoNakaginBlock', label: 'Shimbashi Modular Capsule Tower', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoNakaginBlock, st: 'apartment' },
  { name: 'tokyoDaikanyamaLoft', label: 'Daikanyama Concrete Loft', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoDaikanyamaLoft, st: 'villa' },
  { name: 'tokyoAoyamaTimber', label: 'Aoyama Timber-Screen Block', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoAoyamaTimber, st: 'townhouse' },
  { name: 'tokyoKandaOffice', label: 'Kanda Narrow Mid-Rise Office', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoKandaOffice, st: 'bank' },
  { name: 'tokyoRoppongiGallery', label: 'Roppongi Louvered Glass Gallery', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoRoppongiGallery, st: 'emporium' },
  { name: 'tokyoHarajukuFlagship', label: 'Harajuku Cedar-Lattice Flagship', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoHarajukuFlagship, st: 'bank' },
  { name: 'tokyoEbisuBrickBlock', label: 'Ebisu Garden Red-Brick Residence', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoEbisuBrickBlock, st: 'apartment' },
  { name: 'tokyoUenoCultureBlock', label: 'Ueno Brutalist Cantilever Hall', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoUenoCultureBlock, st: 'emporium' },
  { name: 'tokyoShimbashiOffice', label: 'Shimbashi Neon-Sign Mid-Rise Office', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoShimbashiOffice, st: 'bank' },
  { name: 'tokyoJiyugaokaTerrace', label: 'Jiyugaoka Stepped-Balcony Block', city: 'Tokyo', density: 2, skyscraper: false, theme: 'tokyo_modern', fn: buildTokyoJiyugaokaTerrace, st: 'townhouse' },
  // High Density (D3 — Age 3 Skyline)
  { name: 'tokyoMetroGov', label: 'Tokyo Metropolitan Gov. Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMetroGov, st: 'office_tower' },
  { name: 'tokyoCocoonTower', label: 'Mode Gakuen Cocoon Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoCocoonTower, st: 'office_tower' },
  { name: 'tokyoAzabudaiTower', label: 'Azabudai Hills Mori JP Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoAzabudaiTower, st: 'office_tower' },
  { name: 'tokyoMoriTower', label: 'Roppongi Hills Mori Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMoriTower, st: 'office_tower' },
  { name: 'tokyoSompoTower', label: 'Sompo Japan Building (Shinjuku)', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoSompoTower, st: 'office_tower' },
  { name: 'tokyoDocomoTower', label: 'NTT Docomo Yoyogi Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoDocomoTower, st: 'office_tower' },
  { name: 'tokyoToranomonTower', label: 'Toranomon Hills Mori Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoToranomonTower, st: 'office_tower' },
  { name: 'tokyoShinjukuPark', label: 'Shinjuku Park Tower (Kenzo Tange)', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoShinjukuPark, st: 'office_tower' },
  { name: 'tokyoMidtownTower', label: 'Tokyo Midtown Tower (Roppongi)', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMidtownTower, st: 'office_tower' },
  { name: 'tokyoShibuyaScramble', label: 'Shibuya Scramble Square', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoShibuyaScramble, st: 'office_tower' },
  { name: 'tokyoSumitomo', label: 'Shinjuku Sumitomo Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoSumitomo, st: 'office_tower' },
  { name: 'tokyoMitsui', label: 'Shinjuku Mitsui Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMitsui, st: 'office_tower' },
  { name: 'tokyoCenterBldg', label: 'Shinjuku Center Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoCenterBldg, st: 'office_tower' },
  { name: 'tokyoBunkyoCivic', label: 'Bunkyo Civic Center', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoBunkyoCivic, st: 'office_tower' },
  { name: 'tokyoMarunouchi', label: 'Marunouchi Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMarunouchi, st: 'office_tower' },
  { name: 'tokyoTokiwabashi', label: 'Tokiwabashi Tower (Tokyo Torch)', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoTokiwabashi, st: 'office_tower' },
  { name: 'tokyoSunshine60', label: 'Sunshine 60 (Ikebukuro)', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoSunshine60, st: 'office_tower' },
  { name: 'tokyoToranomonStation', label: 'Toranomon Hills Station Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoToranomonStation, st: 'office_tower' },
  { name: 'tokyoMidtownYaesu', label: 'Tokyo Midtown Yaesu', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMidtownYaesu, st: 'office_tower' },
  { name: 'tokyoMidtownHibiya', label: 'Tokyo Midtown Hibiya', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoMidtownHibiya, st: 'office_tower' },
  { name: 'tokyoOtemachiOne', label: 'Otemachi One Twin Towers', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoOtemachiOne, st: 'office_tower' },
  { name: 'tokyoShinMarunouchi', label: 'Shin-Marunouchi Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoShinMarunouchi, st: 'office_tower' },
  { name: 'tokyoShinjukuNomura', label: 'Shinjuku Nomura Building', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoShinjukuNomura, st: 'office_tower' },
  { name: 'tokyoShinjukuILand', label: 'Shinjuku I-Land Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoShinjukuILand, st: 'office_tower' },
  { name: 'tokyoKabukichoTower', label: 'Tokyu Kabukicho Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoKabukichoTower, st: 'office_tower' },
  { name: 'tokyoNECSupertower', label: 'NEC Supertower (Minato)', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoNECSupertower, st: 'office_tower' },
  { name: 'tokyoGrandTokyoNorth', label: 'GranTokyo Crystal Tower', city: 'Tokyo', density: 3, skyscraper: true, theme: 'tokyo_modern', fn: buildTokyoGrandTokyoNorth, st: 'office_tower' },

  // ======================== 4. Nordic Timber & Scandinavian Skyline (57: 13 D1 + 17 D2 + 27 D3)
  // Low Density (D1)
  { name: 'nordicGableHouse', label: 'Nordic Steep-Gable Townhouse', city: 'Scandinavia', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicGableHouse, st: 'house' },
  { name: 'nordicNyhavnHouse', label: 'Nyhavn Canal Townhouse', city: 'Copenhagen, Denmark', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicNyhavnHouse, st: 'house' },
  { name: 'nordicFunkisVilla', label: 'Scandinavian Funkis White Villa', city: 'Stockholm, Sweden', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicFunkisVilla, st: 'house' },
  { name: 'nordicTurfTimber', label: 'Norwegian Turf-Roof Timber Villa', city: 'Norway', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicTurfTimber, st: 'house' },
  { name: 'nordicFikaCafe', label: 'Nordic Corner Fika Bakery', city: 'Scandinavia', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicFikaCafe, st: 'tavern' },
  { name: 'nordicRedStuga', label: 'Falun Red Swedish Timber Stuga', city: 'Sweden', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicRedStuga, st: 'house' },
  { name: 'nordicFishermanRorbu', label: 'Lofoten Coastal Rorbu House', city: 'Norway', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicFishermanRorbu, st: 'house' },
  { name: 'nordicIcelandCorrugated', label: 'Reykjavik Corrugated Townhouse', city: 'Reykjavik, Iceland', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicIcelandCorrugated, st: 'house' },
  { name: 'nordicSaunaPavilion', label: 'Nordic Cedar Sauna & Bakery', city: 'Finland', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicSaunaPavilion, st: 'market' },
  { name: 'nordicAarhusRowhouse', label: 'Aarhus Half-Timber Yellow Rowhouse', city: 'Aarhus, Denmark', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicAarhusRowhouse, st: 'house' },
  { name: 'nordicStavangerWhiteHouse', label: 'Old Stavanger White Clapboard Cottage', city: 'Stavanger, Norway', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicStavangerWhiteHouse, st: 'house' },
  { name: 'nordicStockholmBakery', label: 'Södermalm Ochre Timber Bakery', city: 'Stockholm, Sweden', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicStockholmBakery, st: 'tavern' },
  { name: 'nordicHelsinkiWoodenVilla', label: 'Käpylä Wooden Garden Villa', city: 'Helsinki, Finland', density: 1, skyscraper: false, theme: 'nordic_timber', fn: buildNordicHelsinkiWoodenVilla, st: 'house' },
  // Medium Density (D2)
  { name: 'nordicMassTimber', label: 'Scandinavian Mass-Timber Block', city: 'Scandinavia', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicMassTimber, st: 'apartment' },
  { name: 'nordicBrickKarre', label: 'Copenhagen Red-Brick Karré', city: 'Copenhagen, Denmark', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicBrickKarre, st: 'townhouse' },
  { name: 'nordicSteppedTerrace', label: 'Ørestad Stepped Green Terrace', city: 'Copenhagen, Denmark', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicSteppedTerrace, st: 'villa' },
  { name: 'nordicWaterfrontOffice', label: 'Nordic Spruce-and-Glass Office', city: 'Oslo, Norway', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicWaterfrontOffice, st: 'bank' },
  { name: 'nordicBryggenRow', label: 'Bergen Bryggen Timber Row', city: 'Bergen, Norway', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicBryggenRow, st: 'market' },
  { name: 'nordicJugendBlock', label: 'Helsinki Jugendstil Stone Block', city: 'Helsinki, Finland', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicJugendBlock, st: 'townhouse' },
  { name: 'nordicMalmoCourtyard', label: 'Västra Hamnen Eco-Block', city: 'Malmö, Sweden', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicMalmoCourtyard, st: 'villa' },
  { name: 'nordicAaltoBrick', label: 'Finnish Alvar Aalto Brick Block', city: 'Helsinki, Finland', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicAaltoBrick, st: 'bank' },
  { name: 'nordicOsloFjordApt', label: 'Aker Brygge Harbor Apartment', city: 'Oslo, Norway', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicOsloFjordApt, st: 'apartment' },
  { name: 'nordicGothenburgLandshovding', label: 'Gothenburg Landshövdingehus', city: 'Gothenburg, Sweden', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicGothenburgLandshovding, st: 'townhouse' },
  { name: 'nordicCopenhagenSilo', label: 'Nordhavn Converted Silo Loft', city: 'Copenhagen, Denmark', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicCopenhagenSilo, st: 'emporium' },
  { name: 'nordicOsloBrickCourtyard', label: 'Grünerløkka Red-Brick Corner Block', city: 'Oslo, Norway', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicOsloBrickCourtyard, st: 'apartment' },
  { name: 'nordicCopenhagen8House', label: 'Ørestad Sloped-Roof Terrace Block', city: 'Copenhagen, Denmark', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicCopenhagen8House, st: 'villa' },
  { name: 'nordicStockholmWaterfront', label: 'Hammarby Sjöstad Timber-Balcony Block', city: 'Stockholm, Sweden', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicStockholmWaterfront, st: 'apartment' },
  { name: 'nordicMalmoBo01Block', label: 'Malmö Bo01 Eco-Townhouse Block', city: 'Malmö, Sweden', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicMalmoBo01Block, st: 'townhouse' },
  { name: 'nordicTrondheimWharf', label: 'Trondheim Colorful Timber Wharf', city: 'Trondheim, Norway', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicTrondheimWharf, st: 'emporium' },
  { name: 'nordicUppsalaTimberHall', label: 'Uppsala Glulam & Glass Studio', city: 'Uppsala, Sweden', density: 2, skyscraper: false, theme: 'nordic_timber', fn: buildNordicUppsalaTimberHall, st: 'bank' },
  // High Density (D3 — Age 3 Skyline)
  { name: 'nordicTurningTorso', label: 'Turning Torso', city: 'Malmö, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicTurningTorso, st: 'office_tower' },
  { name: 'nordicKarlatornet', label: 'Karlatornet', city: 'Gothenburg, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicKarlatornet, st: 'office_tower' },
  { name: 'nordicMjostarnet', label: 'Mjøstårnet Timber Tower', city: 'Brumunddal, Norway', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicMjostarnet, st: 'apartment' },
  { name: 'nordicBarcodeRow', label: 'Oslo Barcode Waterfront', city: 'Oslo, Norway', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicBarcodeRow, st: 'emporium' },
  { name: 'nordicNorraTornen', label: 'Norra Tornen', city: 'Stockholm, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicNorraTornen, st: 'apartment' },
  { name: 'nordicSaraKulturhus', label: 'Sara Kulturhus Timber Tower', city: 'Skellefteå, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicSaraKulturhus, st: 'office_tower' },
  { name: 'nordicLighthouseAarhus', label: 'Lighthouse Aarhus (Fyrtårnet)', city: 'Aarhus, Denmark', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicLighthouseAarhus, st: 'office_tower' },
  { name: 'nordicVictoriaTower', label: 'Victoria Tower (Kista)', city: 'Stockholm, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicVictoriaTower, st: 'office_tower' },
  { name: 'nordicKistaScience', label: 'Kista Science Tower', city: 'Stockholm, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicKistaScience, st: 'office_tower' },
  { name: 'nordicOsloPlaza', label: 'Oslo Plaza (Radisson Blu)', city: 'Oslo, Norway', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicOsloPlaza, st: 'office_tower' },
  { name: 'nordicPosthuset', label: 'Posthuset (Oslo)', city: 'Oslo, Norway', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicPosthuset, st: 'office_tower' },
  { name: 'nordicMajakka', label: 'Majakka (Kalasatama)', city: 'Helsinki, Finland', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicMajakka, st: 'apartment' },
  { name: 'nordicCactusTowers', label: 'Cactus Towers (BIG)', city: 'Copenhagen, Denmark', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicCactusTowers, st: 'apartment' },
  { name: 'nordicPasteursTarn', label: 'Pasteurs Tårn (Carlsberg Byen)', city: 'Copenhagen, Denmark', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicPasteursTarn, st: 'office_tower' },
  { name: 'nordicBellaSky', label: 'Bella Sky Towers', city: 'Copenhagen, Denmark', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicBellaSky, st: 'office_tower' },
  { name: 'nordicCitygate', label: 'Citygate Tower', city: 'Gothenburg, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicCitygate, st: 'office_tower' },
  { name: 'nordicTreet', label: 'Treet Timber Tower', city: 'Bergen, Norway', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicTreet, st: 'apartment' },
  { name: 'nordicBohrsTarn', label: 'Bohrs Tårn (Carlsberg Byen)', city: 'Copenhagen, Denmark', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicBohrsTarn, st: 'office_tower' },
  { name: 'nordicKineum', label: 'Kineum Diamond Tower', city: 'Gothenburg, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicKineum, st: 'office_tower' },
  { name: 'nordicGothiaEastTower', label: 'Gothia Towers', city: 'Gothenburg, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicGothiaEastTower, st: 'office_tower' },
  { name: 'nordicStockholmOne', label: 'Sthlm 01 Star Tower', city: 'Stockholm, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicStockholmOne, st: 'office_tower' },
  { name: 'nordicLillaBommen', label: 'Lilla Bommen (The Lipstick)', city: 'Gothenburg, Sweden', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicLillaBommen, st: 'office_tower' },
  { name: 'nordicLoisto', label: 'Loisto Tower (Kalasatama)', city: 'Helsinki, Finland', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicLoisto, st: 'apartment' },
  { name: 'nordicLumoOne', label: 'Lumo One Tower', city: 'Helsinki, Finland', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicLumoOne, st: 'apartment' },
  { name: 'nordicDomusVista', label: 'Domus Vista', city: 'Copenhagen, Denmark', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicDomusVista, st: 'apartment' },
  { name: 'nordicHotelTorniTampere', label: 'Hotel Torni Tampere', city: 'Tampere, Finland', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicHotelTorniTampere, st: 'office_tower' },
  { name: 'nordicOsloKLP', label: 'Barcode Pixel Brick Tower', city: 'Oslo, Norway', density: 3, skyscraper: true, theme: 'nordic_timber', fn: buildNordicOsloKLP, st: 'office_tower' },

  // ======================== 5. Classical Mediterranean (20: 4 D1 + 6 D2 + 10 D3)
  // Low Density (D1)
  { name: 'medTuscanVilla', label: 'Tuscan Terracotta & Cypress Villa', city: 'Classical Mediterranean', density: 1, skyscraper: false, theme: 'classical_mediterranean', fn: buildMedTuscanVilla, st: 'house' },
  { name: 'medCycladicHouse', label: 'Cycladic Whitewashed Blue-Dome House', city: 'Classical Mediterranean', density: 1, skyscraper: false, theme: 'classical_mediterranean', fn: buildMedCycladicHouse, st: 'house' },
  { name: 'medOsteriaCorner', label: 'Ochre Stucco Pergola Osteria', city: 'Classical Mediterranean', density: 1, skyscraper: false, theme: 'classical_mediterranean', fn: buildMedOsteriaCorner, st: 'tavern' },
  { name: 'medCatalanTownhouse', label: 'Barcelona Terracotta-Balcony Townhouse', city: 'Classical Mediterranean', density: 1, skyscraper: false, theme: 'classical_mediterranean', fn: buildMedCatalanTownhouse, st: 'market' },
  // Medium Density (D2)
  { name: 'medPalazzoLoggia', label: 'Florentine Rusticated Stone Palazzo', city: 'Classical Mediterranean', density: 2, skyscraper: false, theme: 'classical_mediterranean', fn: buildMedPalazzoLoggia, st: 'villa' },
  { name: 'medVenetianCanalHouse', label: 'Venetian Arched-Loggia Canal Block', city: 'Classical Mediterranean', density: 2, skyscraper: false, theme: 'classical_mediterranean', fn: buildMedVenetianCanalHouse, st: 'townhouse' },
  { name: 'medRomanInsula', label: 'Roman Travertine Courtyard Insula', city: 'Classical Mediterranean', density: 2, skyscraper: false, theme: 'classical_mediterranean', fn: buildMedRomanInsula, st: 'apartment' },
  { name: 'medSevillePatioBlock', label: 'Andalusian Tiled-Patio Mansion Block', city: 'Classical Mediterranean', density: 2, skyscraper: false, theme: 'classical_mediterranean', fn: buildMedSevillePatioBlock, st: 'villa' },
  { name: 'medNeoclassicArcade', label: 'Limestone Colonnade Market Gallery', city: 'Classical Mediterranean', density: 2, skyscraper: false, theme: 'classical_mediterranean', fn: buildMedNeoclassicArcade, st: 'emporium' },
  { name: 'medCampanileResidence', label: 'Tuscan Corner-Bell-Tower Residence', city: 'Classical Mediterranean', density: 2, skyscraper: false, theme: 'classical_mediterranean', fn: buildMedCampanileResidence, st: 'bank' },
  // High Density (D3 — Age 3 Skyline)
  { name: 'medCampanileTower', label: 'Grand Venetian Limestone Campanile', city: 'Classical Mediterranean', density: 3, skyscraper: true, theme: 'classical_mediterranean', fn: buildMedCampanileTower, st: 'office_tower' },
  { name: 'medRomanTravertineTower', label: 'Colonnaded Roman Travertine Tower', city: 'Classical Mediterranean', density: 3, skyscraper: true, theme: 'classical_mediterranean', fn: buildMedRomanTravertineTower, st: 'office_tower' },
  { name: 'medPantheonRotundaTower', label: 'Domed Neo-Classical Rotunda Tower', city: 'Classical Mediterranean', density: 3, skyscraper: true, theme: 'classical_mediterranean', fn: buildMedPantheonRotundaTower, st: 'office_tower' },
  { name: 'medCatalanModernista', label: 'Barcelona Sculpted-Stone Modernista', city: 'Classical Mediterranean', density: 3, skyscraper: true, theme: 'classical_mediterranean', fn: buildMedCatalanModernista, st: 'office_tower' },
  { name: 'medMediterraneanBelvedere', label: 'Tiered Terracotta-Loggia Belvedere', city: 'Classical Mediterranean', density: 3, skyscraper: true, theme: 'classical_mediterranean', fn: buildMedMediterraneanBelvedere, st: 'apartment' },
  { name: 'medAcropolisCrownTower', label: 'Fluted-Limestone Peristyle Crown Tower', city: 'Classical Mediterranean', density: 3, skyscraper: true, theme: 'classical_mediterranean', fn: buildMedAcropolisCrownTower, st: 'office_tower' },
  { name: 'medGenoeseLanterna', label: 'Two-Stage Stone Lighthouse-Crown Tower', city: 'Classical Mediterranean', density: 3, skyscraper: true, theme: 'classical_mediterranean', fn: buildMedGenoeseLanterna, st: 'office_tower' },
  { name: 'medMarseilleLimestone', label: 'Sunlit Limestone & Terracotta-Fin Tower', city: 'Classical Mediterranean', density: 3, skyscraper: true, theme: 'classical_mediterranean', fn: buildMedMarseilleLimestone, st: 'office_tower' },
  { name: 'medMilaneseVelasca', label: 'Cantilevered Upper-Loggia Stone Tower', city: 'Classical Mediterranean', density: 3, skyscraper: true, theme: 'classical_mediterranean', fn: buildMedMilaneseVelasca, st: 'apartment' },
  { name: 'medSolsticePalazzoTower', label: 'Terraced Arched-Colonnade Grand Tower', city: 'Classical Mediterranean', density: 3, skyscraper: true, theme: 'classical_mediterranean', fn: buildMedSolsticePalazzoTower, st: 'office_tower' },

  // ======================== 6. Brick & Art Deco (20: 4 D1 + 6 D2 + 10 D3)
  // Low Density (D1)
  { name: 'decoSunburstCottage', label: 'Terracotta Art Deco Corner Bungalow', city: 'Brick & Art Deco', density: 1, skyscraper: false, theme: 'brick_art_deco', fn: buildDecoSunburstCottage, st: 'house' },
  { name: 'decoStreamlineCafe', label: 'Chrome & Glass-Block Streamline Café', city: 'Brick & Art Deco', density: 1, skyscraper: false, theme: 'brick_art_deco', fn: buildDecoStreamlineCafe, st: 'tavern' },
  { name: 'decoBrickTownhouse', label: 'Stepped-Parapet Brownstone Rowhouse', city: 'Brick & Art Deco', density: 1, skyscraper: false, theme: 'brick_art_deco', fn: buildDecoBrickTownhouse, st: 'house' },
  { name: 'decoMarqueeShop', label: 'Jazz-Age Copper-Marquee Corner Shop', city: 'Brick & Art Deco', density: 1, skyscraper: false, theme: 'brick_art_deco', fn: buildDecoMarqueeShop, st: 'market' },
  // Medium Density (D2)
  { name: 'decoChevronCourt', label: 'Chevron-Frieze Brick Courtyard Block', city: 'Brick & Art Deco', density: 2, skyscraper: false, theme: 'brick_art_deco', fn: buildDecoChevronCourt, st: 'apartment' },
  { name: 'decoStreamlineApt', label: 'Rounded-Corner Streamline Apartment', city: 'Brick & Art Deco', density: 2, skyscraper: false, theme: 'brick_art_deco', fn: buildDecoStreamlineApt, st: 'townhouse' },
  { name: 'decoTerracottaExchange', label: 'Gilded Terracotta Commercial Exchange', city: 'Brick & Art Deco', density: 2, skyscraper: false, theme: 'brick_art_deco', fn: buildDecoTerracottaExchange, st: 'bank' },
  { name: 'decoCopperMansardLoft', label: 'Brick & Verdigris-Copper Loft Hall', city: 'Brick & Art Deco', density: 2, skyscraper: false, theme: 'brick_art_deco', fn: buildDecoCopperMansardLoft, st: 'emporium' },
  { name: 'decoSunburstHotel', label: 'Sandstone & Brass Art Deco Hotel', city: 'Brick & Art Deco', density: 2, skyscraper: false, theme: 'brick_art_deco', fn: buildDecoSunburstHotel, st: 'villa' },
  { name: 'decoPylonGallery', label: 'Fluted-Pylon Limestone Arcade Block', city: 'Brick & Art Deco', density: 2, skyscraper: false, theme: 'brick_art_deco', fn: buildDecoPylonGallery, st: 'emporium' },
  // High Density (D3 — Age 3 Skyline)
  { name: 'decoGildedZiggurat', label: 'Gilded-Crown Sandstone Ziggurat Tower', city: 'Brick & Art Deco', density: 3, skyscraper: true, theme: 'brick_art_deco', fn: buildDecoGildedZiggurat, st: 'office_tower' },
  { name: 'decoRadiatorSpire', label: 'Obsidian-Brick & Gold Crown Tower', city: 'Brick & Art Deco', density: 3, skyscraper: true, theme: 'brick_art_deco', fn: buildDecoRadiatorSpire, st: 'office_tower' },
  { name: 'decoSunburstBeacon', label: 'Sunburst Copper-Fin Setback Skyscraper', city: 'Brick & Art Deco', density: 3, skyscraper: true, theme: 'brick_art_deco', fn: buildDecoSunburstBeacon, st: 'office_tower' },
  { name: 'decoTwinPylonTower', label: 'Twin-Pylon Limestone Art Deco Spire', city: 'Brick & Art Deco', density: 3, skyscraper: true, theme: 'brick_art_deco', fn: buildDecoTwinPylonTower, st: 'office_tower' },
  { name: 'decoEmeraldSpire', label: 'Terracotta & Verdigris Cathedral Tower', city: 'Brick & Art Deco', density: 3, skyscraper: true, theme: 'brick_art_deco', fn: buildDecoEmeraldSpire, st: 'office_tower' },
  { name: 'decoStreamlineSlab', label: 'Curved-Prow Streamline Moderne Tower', city: 'Brick & Art Deco', density: 3, skyscraper: true, theme: 'brick_art_deco', fn: buildDecoStreamlineSlab, st: 'office_tower' },
  { name: 'decoOctagonCrown', label: 'Stepped Octagonal Limestone & Brass Tower', city: 'Brick & Art Deco', density: 3, skyscraper: true, theme: 'brick_art_deco', fn: buildDecoOctagonCrown, st: 'office_tower' },
  { name: 'decoRedBrickCitadel', label: 'Crimson-Brick Buttressed Deco Tower', city: 'Brick & Art Deco', density: 3, skyscraper: true, theme: 'brick_art_deco', fn: buildDecoRedBrickCitadel, st: 'apartment' },
  { name: 'decoAmberLanternTower', label: 'Tiered Amber-Lantern Deco Spire', city: 'Brick & Art Deco', density: 3, skyscraper: true, theme: 'brick_art_deco', fn: buildDecoAmberLanternTower, st: 'office_tower' },
  { name: 'decoGrandDecoExchange', label: 'Monumental Setback Art Deco Pinnacle', city: 'Brick & Art Deco', density: 3, skyscraper: true, theme: 'brick_art_deco', fn: buildDecoGrandDecoExchange, st: 'office_tower' },

  // ======================== 7. Glass Metropolis (20: 4 D1 + 6 D2 + 10 D3)
  // Low Density (D1)
  { name: 'glassPavilionVilla', label: 'Miesian Cantilevered Glass Pavilion', city: 'Glass Metropolis', density: 1, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassPavilionVilla, st: 'house' },
  { name: 'glassAtriumCafe', label: 'Corner Skylight-Atrium Espresso Bar', city: 'Glass Metropolis', density: 1, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassAtriumCafe, st: 'tavern' },
  { name: 'glassBauhausTownhouse', label: 'Bauhaus Ribbon-Window Cube Townhouse', city: 'Glass Metropolis', density: 1, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassBauhausTownhouse, st: 'house' },
  { name: 'glassLoftStudio', label: 'Double-Height Steel & Glass Studio', city: 'Glass Metropolis', density: 1, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassLoftStudio, st: 'market' },
  // Medium Density (D2)
  { name: 'glassGalleriaBlock', label: 'Vaulted Glass-Atrium Commercial Galleria', city: 'Glass Metropolis', density: 2, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassGalleriaBlock, st: 'emporium' },
  { name: 'glassCantileverLoft', label: 'Offset Cantilevered Glass Condo Block', city: 'Glass Metropolis', density: 2, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassCantileverLoft, st: 'apartment' },
  { name: 'glassLouverExchange', label: 'Brushed-Steel Louvered Tech Office', city: 'Glass Metropolis', density: 2, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassLouverExchange, st: 'bank' },
  { name: 'glassSkybridgeDuplex', label: 'Twin Mid-Rise Glass Sky-Bridge Blocks', city: 'Glass Metropolis', density: 2, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassSkybridgeDuplex, st: 'townhouse' },
  { name: 'glassCrystalTerrace', label: 'Faceted Curtain-Wall Terraced Block', city: 'Glass Metropolis', density: 2, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassCrystalTerrace, st: 'villa' },
  { name: 'glassWaveFacadeBlock', label: 'Stepped-Ribbon Glass Media Center', city: 'Glass Metropolis', density: 2, skyscraper: false, theme: 'glass_metropolis', fn: buildGlassWaveFacadeBlock, st: 'emporium' },
  // High Density (D3 — Age 3 Skyline)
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

  // ======================== 8. Living Pantheon Solarpunk (20: 4 D1 + 6 D2 + 10 D3)
  // Low Density (D1)
  { name: 'solarTimberCottage', label: 'Biophilic Cedar & Green-Roof Cottage', city: 'Living Pantheon Solarpunk', density: 1, skyscraper: false, theme: 'living_pantheon', fn: buildSolarTimberCottage, st: 'house' },
  { name: 'solarGreenhouseMarket', label: 'Arched Glass-Conservatory Farm Market', city: 'Living Pantheon Solarpunk', density: 1, skyscraper: false, theme: 'living_pantheon', fn: buildSolarGreenhouseMarket, st: 'market' },
  { name: 'solarBambooCafe', label: 'Pergola-Canopy Solar Garden Café', city: 'Living Pantheon Solarpunk', density: 1, skyscraper: false, theme: 'living_pantheon', fn: buildSolarBambooCafe, st: 'tavern' },
  { name: 'solarEarthshipVilla', label: 'Terraced Limestone & Planter Solar Villa', city: 'Living Pantheon Solarpunk', density: 1, skyscraper: false, theme: 'living_pantheon', fn: buildSolarEarthshipVilla, st: 'house' },
  // Medium Density (D2)
  { name: 'solarHangingGardenBlock', label: 'Cascading Hanging-Garden Timber Block', city: 'Living Pantheon Solarpunk', density: 2, skyscraper: false, theme: 'living_pantheon', fn: buildSolarHangingGardenBlock, st: 'apartment' },
  { name: 'solarGeodesicHall', label: 'Glulam & Geodesic Skylight Atrium Hall', city: 'Living Pantheon Solarpunk', density: 2, skyscraper: false, theme: 'living_pantheon', fn: buildSolarGeodesicHall, st: 'emporium' },
  { name: 'solarBotanicArcade', label: 'Limestone Colonnade & Vine Galleria', city: 'Living Pantheon Solarpunk', density: 2, skyscraper: false, theme: 'living_pantheon', fn: buildSolarBotanicArcade, st: 'emporium' },
  { name: 'solarTerraceCommons', label: 'Stepped Amphitheater-Roof Eco-Block', city: 'Living Pantheon Solarpunk', density: 2, skyscraper: false, theme: 'living_pantheon', fn: buildSolarTerraceCommons, st: 'villa' },
  { name: 'solarTimberCoop', label: 'Cross-Laminated Timber Solar Co-op', city: 'Living Pantheon Solarpunk', density: 2, skyscraper: false, theme: 'living_pantheon', fn: buildSolarTimberCoop, st: 'townhouse' },
  { name: 'solarWaterGardenLoft', label: 'Rooftop Pond & Glass-Pavilion Loft', city: 'Living Pantheon Solarpunk', density: 2, skyscraper: false, theme: 'living_pantheon', fn: buildSolarWaterGardenLoft, st: 'bank' },
  // High Density (D3 — Age 3 Skyline)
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

  // ======================== 9. London Victorian & City Skyline (20: 4 D1 + 6 D2 + 10 D3)
  { name: 'londonGeorgianTerrace', label: 'Georgian Brick & Stucco Terrace', city: 'London', density: 1, skyscraper: false, theme: 'london_victorian', fn: buildLondonGeorgianTerrace, st: 'house' },
  { name: 'londonVictorianPub', label: 'Victorian Corner Gin-Palace Pub', city: 'London', density: 1, skyscraper: false, theme: 'london_victorian', fn: buildLondonVictorianPub, st: 'tavern' },
  { name: 'londonMayfairMews', label: 'Mayfair Cobble Carriage Mews', city: 'London', density: 1, skyscraper: false, theme: 'london_victorian', fn: buildLondonMayfairMews, st: 'market' },
  { name: 'londonChelseaTownhouse', label: 'Chelsea Bay-Window Townhouse', city: 'London', density: 1, skyscraper: false, theme: 'london_victorian', fn: buildLondonChelseaTownhouse, st: 'house' },
  { name: 'londonKensingtonMansion', label: 'Kensington Red-Brick Mansion Block', city: 'London', density: 2, skyscraper: false, theme: 'london_victorian', fn: buildLondonKensingtonMansion, st: 'apartment' },
  { name: 'londonRedBrickArcade', label: 'Burlington Glass-Vaulted Arcade', city: 'London', density: 2, skyscraper: false, theme: 'london_victorian', fn: buildLondonRedBrickArcade, st: 'emporium' },
  { name: 'londonLeadenhallHall', label: 'Leadenhall Cast-Iron Market Hall', city: 'London', density: 2, skyscraper: false, theme: 'london_victorian', fn: buildLondonLeadenhallHall, st: 'bank' },
  { name: 'londonBelgraviaCrescent', label: 'Belgravia Portico Stucco Crescent', city: 'London', density: 2, skyscraper: false, theme: 'london_victorian', fn: buildLondonBelgraviaCrescent, st: 'villa' },
  { name: 'londonSohoCornerHouse', label: 'Soho Mansard Corner House', city: 'London', density: 2, skyscraper: false, theme: 'london_victorian', fn: buildLondonSohoCornerHouse, st: 'townhouse' },
  { name: 'londonBloomsburySquareBlock', label: 'Bloomsbury Georgian Square Block', city: 'London', density: 2, skyscraper: false, theme: 'london_victorian', fn: buildLondonBloomsburySquareBlock, st: 'apartment' },
  { name: 'londonClockSpireTower', label: 'Westminster Neo-Gothic Clock Spire', city: 'London', density: 3, skyscraper: true, theme: 'london_victorian', fn: buildLondonClockSpireTower, st: 'office_tower' },
  { name: 'londonNeoGothicExchange', label: 'Bishopsgate Gothic Brick Exchange', city: 'London', density: 3, skyscraper: true, theme: 'london_victorian', fn: buildLondonNeoGothicExchange, st: 'office_tower' },
  { name: 'londonPortlandStoneTower', label: 'Portland Stone Cupola Tower', city: 'London', density: 3, skyscraper: true, theme: 'london_victorian', fn: buildLondonPortlandStoneTower, st: 'office_tower' },
  { name: 'londonGherkinDiagrid', label: 'St Mary Axe Bullet Diagrid Tower', city: 'London', density: 3, skyscraper: true, theme: 'london_victorian', fn: buildLondonGherkinDiagrid, st: 'office_tower' },
  { name: 'londonShardGlassSpire', label: 'Southwark Crystal Glass Shard', city: 'London', density: 3, skyscraper: true, theme: 'london_victorian', fn: buildLondonShardGlassSpire, st: 'office_tower' },
  { name: 'londonCheesegraterWedge', label: 'Leadenhall Sloped Steel Wedge', city: 'London', density: 3, skyscraper: true, theme: 'london_victorian', fn: buildLondonCheesegraterWedge, st: 'office_tower' },
  { name: 'londonWalkieTalkieCurve', label: 'Fenchurch Sky-Garden Flared Tower', city: 'London', density: 3, skyscraper: true, theme: 'london_victorian', fn: buildLondonWalkieTalkieCurve, st: 'office_tower' },
  { name: 'londonStPaulDomeTower', label: 'Ludgate Baroque Lead-Dome Tower', city: 'London', density: 3, skyscraper: true, theme: 'london_victorian', fn: buildLondonStPaulDomeTower, st: 'office_tower' },
  { name: 'londonCanaryClockTower', label: 'Docklands Pyramid-Crown Obelisk', city: 'London', density: 3, skyscraper: true, theme: 'london_victorian', fn: buildLondonCanaryClockTower, st: 'office_tower' },
  { name: 'londonVictorianIronTower', label: 'St Pancras Gothic Revival Spire', city: 'London', density: 3, skyscraper: true, theme: 'london_victorian', fn: buildLondonVictorianIronTower, st: 'apartment' },

  // ======================== 10. Venetian & Adriatic Waterfront (20: 4 D1 + 6 D2 + 10 D3)
  { name: 'venetianOchreCanalHouse', label: 'Dorsoduro Ochre Canal House', city: 'Venice', density: 1, skyscraper: false, theme: 'venetian_waterfront', fn: buildVenetianOchreCanalHouse, st: 'house' },
  { name: 'venetianFondacoCottage', label: 'Coral Stucco Fondaco Cottage', city: 'Venice', density: 1, skyscraper: false, theme: 'venetian_waterfront', fn: buildVenetianFondacoCottage, st: 'market' },
  { name: 'venetianRialtoOsteria', label: 'Rialto Waterfront Osteria', city: 'Venice', density: 1, skyscraper: false, theme: 'venetian_waterfront', fn: buildVenetianRialtoOsteria, st: 'tavern' },
  { name: 'venetianBuranoRow', label: 'Burano Painted Fisherman Row', city: 'Venice', density: 1, skyscraper: false, theme: 'venetian_waterfront', fn: buildVenetianBuranoRow, st: 'house' },
  { name: 'venetianGothicPalazzo', label: 'Grand Canal Venetian Gothic Palazzo', city: 'Venice', density: 2, skyscraper: false, theme: 'venetian_waterfront', fn: buildVenetianGothicPalazzo, st: 'villa' },
  { name: 'venetianPorticoBlock', label: 'Istrian Stone Portico Block', city: 'Venice', density: 2, skyscraper: false, theme: 'venetian_waterfront', fn: buildVenetianPorticoBlock, st: 'apartment' },
  { name: 'venetianLoggiaExchange', label: 'Byzantine Copper-Dome Loggia', city: 'Venice', density: 2, skyscraper: false, theme: 'venetian_waterfront', fn: buildVenetianLoggiaExchange, st: 'bank' },
  { name: 'venetianDogeResidence', label: 'Polychrome Marble Doge Residence', city: 'Venice', density: 2, skyscraper: false, theme: 'venetian_waterfront', fn: buildVenetianDogeResidence, st: 'townhouse' },
  { name: 'venetianSanMarcoArcade', label: 'San Marco Triple-Dome Galleria', city: 'Venice', density: 2, skyscraper: false, theme: 'venetian_waterfront', fn: buildVenetianSanMarcoArcade, st: 'emporium' },
  { name: 'venetianCanalCourtyard', label: 'Cannaregio Terracotta Courtyard', city: 'Venice', density: 2, skyscraper: false, theme: 'venetian_waterfront', fn: buildVenetianCanalCourtyard, st: 'apartment' },
  { name: 'venetianCampanileBelfry', label: 'San Marco Campanile Bell Tower', city: 'Venice', density: 3, skyscraper: true, theme: 'venetian_waterfront', fn: buildVenetianCampanileBelfry, st: 'office_tower' },
  { name: 'venetianAdriaticTower', label: 'Adriatic Ochre Terraced Tower', city: 'Venice', density: 3, skyscraper: true, theme: 'venetian_waterfront', fn: buildVenetianAdriaticTower, st: 'office_tower' },
  { name: 'venetianLagoonSpire', label: 'Lagoon Istrian-Stone Spire', city: 'Venice', density: 3, skyscraper: true, theme: 'venetian_waterfront', fn: buildVenetianLagoonSpire, st: 'office_tower' },
  { name: 'venetianTerracottaBellTower', label: 'Frari Terracotta Belfry Tower', city: 'Venice', density: 3, skyscraper: true, theme: 'venetian_waterfront', fn: buildVenetianTerracottaBellTower, st: 'apartment' },
  { name: 'venetianMarbleLighthouseTower', label: 'Punta della Dogana Lantern Tower', city: 'Venice', density: 3, skyscraper: true, theme: 'venetian_waterfront', fn: buildVenetianMarbleLighthouseTower, st: 'office_tower' },
  { name: 'venetianVenetoArchedTower', label: 'Veneto Pink-Marble Arched Tower', city: 'Venice', density: 3, skyscraper: true, theme: 'venetian_waterfront', fn: buildVenetianVenetoArchedTower, st: 'office_tower' },
  { name: 'venetianDoganaDomeTower', label: 'Salute Copper-Cupola Waterfront Tower', city: 'Venice', density: 3, skyscraper: true, theme: 'venetian_waterfront', fn: buildVenetianDoganaDomeTower, st: 'office_tower' },
  { name: 'venetianMuranoGlassTower', label: 'Murano Twisted Lagoon-Glass Tower', city: 'Venice', density: 3, skyscraper: true, theme: 'venetian_waterfront', fn: buildVenetianMuranoGlassTower, st: 'office_tower' },
  { name: 'venetianLidoColonnadeTower', label: 'Lido Stepped Colonnade Tower', city: 'Venice', density: 3, skyscraper: true, theme: 'venetian_waterfront', fn: buildVenetianLidoColonnadeTower, st: 'apartment' },
  { name: 'venetianGrandCanalCrown', label: 'Grand Canal Marble Crown Tower', city: 'Venice', density: 3, skyscraper: true, theme: 'venetian_waterfront', fn: buildVenetianGrandCanalCrown, st: 'office_tower' },

  // ======================== 11. Cyberpunk / Neo-Seoul Skyline (20: 4 D1 + 6 D2 + 10 D3)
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
  // ======================== 700-design catalog wave: six new district themes, 35 buildings each (8 D1 + 11 D2 + 16 D3).
  // Each theme file owns its entries; selectEntryForTheme picks them by structure and density (pickGenericTheme).
  ...HONG_KONG_ENTRIES,
  ...CHICAGO_ENTRIES,
  ...GULF_ENTRIES,
  ...LATIN_COLONIAL_ENTRIES,
  ...DUTCH_ENTRIES,
  ...OTTOMAN_ENTRIES,
];

const ENTRY_BY_NAME: Readonly<Record<string, WorldStyleBuilderEntry>> = Object.fromEntries(
  WORLD_STYLE_BUILDERS.map((entry) => [entry.name, entry])
);

const ORGANIC_WORLD_THEMES: readonly DistrictArchTheme[] = [
  'nyc_brownstone',
  'parisian_haussmann',
  'tokyo_modern',
  'nordic_timber',
  'classical_mediterranean',
  'brick_art_deco',
  'glass_metropolis',
  'living_pantheon',
];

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
      return null;

    case 'brick_art_deco':
      // Preserve pinned level-3 modular.ts silhouettes tested by graphicsMeshAndCache & sc3kZoningAndVariety
      if (level === 3 && (st === 'office_tower' || st === 'apartment')) return null;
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
      return null;

    case 'london_victorian':
      if (st === 'house') return pickFromNames(['londonGeorgianTerrace', 'londonChelseaTownhouse', 'londonSohoCornerHouse', 'londonBelgraviaCrescent', 'londonKensingtonMansion'], r463);
      if (st === 'market' || st === 'tavern') return pickFromNames(['londonMayfairMews', 'londonVictorianPub', 'londonGeorgianTerrace', 'londonChelseaTownhouse', 'londonRedBrickArcade'], r463);
      if (st === 'townhouse' || st === 'villa') return pickFromNames(['londonSohoCornerHouse', 'londonBelgraviaCrescent', 'londonKensingtonMansion', 'londonBloomsburySquareBlock', 'londonChelseaTownhouse'], r463);
      if (st === 'bank') return pickFromNames(['londonLeadenhallHall', 'londonRedBrickArcade', 'londonNeoGothicExchange', 'londonPortlandStoneTower', 'londonCanaryClockTower'], r463);
      if (st === 'emporium') return pickFromNames(tall ? ['londonRedBrickArcade', 'londonLeadenhallHall', 'londonGherkinDiagrid', 'londonWalkieTalkieCurve', 'londonCheesegraterWedge'] : ['londonRedBrickArcade', 'londonLeadenhallHall', 'londonSohoCornerHouse', 'londonKensingtonMansion', 'londonBelgraviaCrescent', 'londonBloomsburySquareBlock'], r463);
      if (st === 'apartment') return pickFromNames(tall ? ['londonVictorianIronTower', 'londonPortlandStoneTower', 'londonWalkieTalkieCurve', 'londonStPaulDomeTower', 'londonClockSpireTower'] : ['londonKensingtonMansion', 'londonBloomsburySquareBlock', 'londonBelgraviaCrescent', 'londonSohoCornerHouse', 'londonRedBrickArcade', 'londonLeadenhallHall'], r463);
      if (st === 'office_tower' || st === 'stock_exchange') return pickFromNames(['londonClockSpireTower', 'londonNeoGothicExchange', 'londonPortlandStoneTower', 'londonGherkinDiagrid', 'londonShardGlassSpire', 'londonCheesegraterWedge', 'londonWalkieTalkieCurve', 'londonStPaulDomeTower', 'londonCanaryClockTower', 'londonVictorianIronTower'], r463);
      return null;

    case 'venetian_waterfront':
      if (st === 'house') return pickFromNames(['venetianOchreCanalHouse', 'venetianBuranoRow', 'venetianDogeResidence', 'venetianGothicPalazzo', 'venetianPorticoBlock'], r463);
      if (st === 'market' || st === 'tavern') return pickFromNames(['venetianFondacoCottage', 'venetianRialtoOsteria', 'venetianOchreCanalHouse', 'venetianBuranoRow', 'venetianSanMarcoArcade'], r463);
      if (st === 'townhouse' || st === 'villa') return pickFromNames(['venetianDogeResidence', 'venetianGothicPalazzo', 'venetianPorticoBlock', 'venetianCanalCourtyard', 'venetianOchreCanalHouse'], r463);
      if (st === 'bank') return pickFromNames(['venetianLoggiaExchange', 'venetianSanMarcoArcade', 'venetianGrandCanalCrown', 'venetianDoganaDomeTower', 'venetianVenetoArchedTower'], r463);
      if (st === 'emporium') return pickFromNames(tall ? ['venetianSanMarcoArcade', 'venetianLoggiaExchange', 'venetianAdriaticTower', 'venetianMuranoGlassTower', 'venetianGrandCanalCrown'] : ['venetianSanMarcoArcade', 'venetianLoggiaExchange', 'venetianGothicPalazzo', 'venetianDogeResidence', 'venetianPorticoBlock', 'venetianCanalCourtyard'], r463);
      if (st === 'apartment') return pickFromNames(tall ? ['venetianTerracottaBellTower', 'venetianLidoColonnadeTower', 'venetianAdriaticTower', 'venetianVenetoArchedTower', 'venetianGrandCanalCrown'] : ['venetianPorticoBlock', 'venetianCanalCourtyard', 'venetianGothicPalazzo', 'venetianDogeResidence', 'venetianLoggiaExchange', 'venetianSanMarcoArcade'], r463);
      if (st === 'office_tower' || st === 'stock_exchange') return pickFromNames(['venetianCampanileBelfry', 'venetianAdriaticTower', 'venetianLagoonSpire', 'venetianTerracottaBellTower', 'venetianMarbleLighthouseTower', 'venetianVenetoArchedTower', 'venetianDoganaDomeTower', 'venetianMuranoGlassTower', 'venetianLidoColonnadeTower', 'venetianGrandCanalCrown'], r463);
      return null;

    case 'neo_seoul_cyberpunk':
      if (st === 'house') return pickFromNames(['neoSeoulHanokNeon', 'neoSeoulItaewonVilla', 'neoSeoulApgujeongFlats', 'neoSeoulMapoNeonTerrace', 'neoSeoulSeongsuLoft'], r463);
      if (st === 'market' || st === 'tavern') return pickFromNames(['neoSeoulEuljiroShop', 'neoSeoulHongdaeCafe', 'neoSeoulHanokNeon', 'neoSeoulItaewonVilla', 'neoSeoulMyeongdongArcade'], r463);
      if (st === 'townhouse' || st === 'villa') return pickFromNames(['neoSeoulApgujeongFlats', 'neoSeoulMapoNeonTerrace', 'neoSeoulSeongsuLoft', 'neoSeoulGangnamMediaBlock', 'neoSeoulItaewonVilla'], r463);
      if (st === 'bank') return pickFromNames(['neoSeoulYongsanTechHub', 'neoSeoulGangnamMediaBlock', 'neoSeoulLotteSpire', 'neoSeoulSynthApex', 'neoSeoulCyberDiagrid'], r463);
      if (st === 'emporium') return pickFromNames(tall ? ['neoSeoulGangnamMediaBlock', 'neoSeoulMyeongdongArcade', 'neoSeoulCheonggyeSkybridge', 'neoSeoulDongdaemunCurve', 'neoSeoulHanRiverCrown'] : ['neoSeoulGangnamMediaBlock', 'neoSeoulMyeongdongArcade', 'neoSeoulYongsanTechHub', 'neoSeoulSeongsuLoft', 'neoSeoulApgujeongFlats', 'neoSeoulMapoNeonTerrace'], r463);
      if (st === 'apartment') return pickFromNames(tall ? ['neoSeoulNeonArcology', 'neoSeoulPulseMonolith', 'neoSeoulCheonggyeSkybridge', 'neoSeoulSynthApex', 'neoSeoulHanRiverCrown'] : ['neoSeoulSeongsuLoft', 'neoSeoulApgujeongFlats', 'neoSeoulMapoNeonTerrace', 'neoSeoulYongsanTechHub', 'neoSeoulGangnamMediaBlock', 'neoSeoulMyeongdongArcade'], r463);
      if (st === 'office_tower' || st === 'stock_exchange') return pickFromNames(['neoSeoulLotteSpire', 'neoSeoulDongdaemunCurve', 'neoSeoulNamsanHoloTower', 'neoSeoulCheonggyeSkybridge', 'neoSeoulCyberDiagrid', 'neoSeoulYeouidoFinBlade', 'neoSeoulSynthApex', 'neoSeoulNeonArcology', 'neoSeoulPulseMonolith', 'neoSeoulHanRiverCrown'], r463);
      return null;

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
  const themeSalt = 463 + theme.length * 31 + theme.charCodeAt(0) * 17;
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

/**
 * Organic city variety picker (runs at the end of AD5_R8_PICKERS for `auto_era` lots left on base design,
 * mixing ~72% of eligible Era 3+ RCI & downtown skyscraper lots across all 8 architectural styles using
 * spatially anti-clustered lattice indices so neighboring lots showcase the full 300+ building catalog).
 * Leaves `stock_exchange` untouched in `auto_era` to preserve DISTRICT_FREE_TYPES visual-district invariance.
 */
export function pickOrganicWorldStyleVariant(st: StructureType, lot: Lot, d: VisualDistrict): LotBuilder | null {
  if (lot.theme !== 'auto_era') return null;
  if (st === 'stock_exchange') return null;
  if (lot.era < 3 || d === 'oldtown') return null;
  const area = lot.w * lot.h;
  const isHighRiseType = st === 'office_tower' || st === 'apartment' || st === 'emporium' || st === 'bank';
  if (area > 4 && !isHighRiseType) return null;
  const gate = lot.r(461);
  // Detached houses keep a stronger share of real-world, SC3K & modular suburban homes on lawns
  const organicShare = st === 'house' ? 0.42 : 0.72;
  if (gate >= organicShare) return null;
  const r463 = lot.r(463);
  const customRng = Math.abs(r463 - hash01(lot.tx, lot.ty, 463)) > 1e-9;
  const chosen = customRng
    ? ORGANIC_WORLD_THEMES[Math.min(ORGANIC_WORLD_THEMES.length - 1, Math.floor(lot.r(462) * ORGANIC_WORLD_THEMES.length))]
    : ORGANIC_WORLD_THEMES[stratifiedIndex(...latticeXY(lot), ORGANIC_WORLD_THEMES.length, 462 + st.length * 13)];
  const entry = selectEntryForTheme(chosen, st, ...latticeXY(lot), lot.level, area, customRng ? r463 : undefined);
  return entry ? entry.fn : null;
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
