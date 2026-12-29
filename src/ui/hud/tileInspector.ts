import { effectiveDesignSeed } from '../../sim/designSeed.ts';
import { industryChainForStructure, isUniqueMegaFactory } from '../../sim/industryChains.ts';
import { curbStallsForRoadTile, effectiveParkingFeeGold, garageCapacityStalls } from '../../sim/parkingEconomy.ts';
import { LOT_DESIGN_COST } from '../../sim/engine.ts';
import { REZONE_CONVERSION_MIN_DEMAND, SKYSCRAPER_UPGRADE_MIN_DEMAND, ZONE_UPGRADE_MIN_DEMAND, computeEconomyBreakdown, diagnoseTileUpgrade, highestSupportedTier, isProtectedSkyscraper } from '../../sim/civAi.ts';
import { canInspectRoutesOnTile, computeRouteQueryLinks, renderRouteViewHtml } from '../../render/routeQuery.ts';
import { isManagedIntersection } from '../../sim/trafficSolver.ts';
import type { RouteQueryPanel } from '../routeQueryPanel.ts';
import { getLatestCitySystemsReport, jobsProvidedBy } from '../../sim/citySystems.ts';
import { BRIDGE_KIND_DEFS, CAMPUS_STRUCTURES, MAX_ERA, MAX_UPGRADE_LEVEL, ROAD_STYLE_DEFS, PARK_STYLE_DEFS, PARK_CAP_STYLE_DEFS, STRUCTURE_DEFS, THEME_PARK_STRUCTURES, TOOL_DEFS, ZONE_META, getEffectiveRoadStyle, getFixedMultiTileDims, getStructureDensityTier, getMultiTileSize, getStructureServiceRadius, getStructureZoneCategory, getUnitVeterancyRank, isMultiModalHub, lotAreaRatio, isMultiTile, isMultiTile2x2, isWaterPipeEra, SERVICE_RADIUS_GROWTH_PER_LEVEL, isViaductStation, ruinsLabel } from '../../sim/constants.ts';
import { tileStyleEra } from '../../render/styleEra.ts';
import { describeExplicitWorldStyleBuilding } from '../../render3d/buildings/catalogRegistry.ts';
import { describeCivicWaterfrontBuilding, describeRciExpansionBuilding, describeRealWorldBuilding } from '../../render3d/buildings/registry.ts';
import { canLotRedesign } from '../../render3d/buildings/designCatalog.ts';
import { getDistrictForTile, DISTRICT_POLICY_DEFS, DISTRICT_POLICY_ORDER, DISTRICT_SPEC_DEFS } from '../../sim/districts.ts';
import { RELIEF_CONFIG } from '../../sim/disasterRecovery.ts';
import {
  computeDesirability,
  declineScoreThreshold,
  isInDeclineGrace,
  isInUpgradeGrace,
  shouldDecline,
} from '../../sim/desirability.ts';
import { canRedevelopTile } from '../../sim/neighborhoods.ts';
import { densityHeadline, explainTierDemand, getCivTierMix } from '../../sim/densityDemand.ts';
import { WorldState } from '../../sim/engine.ts';
import { computeConstructionRate, formatConstructionInspectorSummary } from '../../sim/construction.ts';
import { isVacant, vacantBuildingNotice } from '../../sim/vacancy.ts';
import { DEITY_ASPECT_DEFS, MEGA_WONDER_DEFS, isMegaWonder } from '../../sim/pantheon.ts';
import { getNightModifiers } from '../../sim/seasons.ts';
import { aerialLinesAtStation } from '../../sim/aerialTransit.ts';
import { BATTERY_MAX_MW, BATTERY_YARD_MWH, storageCapacityMwh } from '../../sim/cleanTech/storage.ts';
import { ecoArcologyYield } from '../../sim/cleanTech/ecoArcology.ts';
import { skybridgeLinks } from '../../sim/cleanTech/skybridge.ts';
import {
  HELIO_MW,
  HELIO_NIGHT_FRAC,
  HELIO_WINTER_MULT,
  OFFSHORE_MW,
  OFFSHORE_SUMMER_MULT,
  OFFSHORE_WINTER_MULT,
  heliostatClimateMult,
  powerSourceCapacityMw,
} from '../../sim/utilities/power.ts';
import { cemeteryLotCapacity, hasDeathcareRoadAccess } from '../../sim/deathcare.ts';
import { hasShelterUtilityAccess, homelessnessRemedy, shelterLotCapacity } from '../../sim/homelessness.ts';
import { correctionsMissingUtilities, prisonLotCapacity, rehabLotCapacity } from '../../sim/corrections.ts';
import { emergencyShelterBeds } from '../../sim/evacuation.ts';
import { getTileTelecomSignal, isTelecomBoostedCommercial, isTelecomBoostedTechIndustry, isTelecomNodeStructure } from '../../sim/telecom.ts';
import { getDepartmentBudgetMult } from '../../sim/constants.ts';
import { isCoastalLowlandTile, isTileProtectedFromSeaLevel } from '../../sim/seaLevel.ts';
import { isCrisisEnabled } from '../../sim/crisisSettings.ts';
import { recommendSmartToolForTile } from '../../sim/smartTools.ts';
import { isWorkingRefinery } from '../../sim/mineSites.ts';
import { coalInspectorText } from '../coalDisplay.ts';
import { oilInspectorText, refineryInspectorText } from '../oilDisplay.ts';
import { dockInspectorText, lodgeInspectorText, shoalInspectorText } from '../fishGameDisplay.ts';
import { nearestFinishedDock, nearestShoalDistance } from '../../sim/fishing.ts';
import { HUNT_RANGE, deerNear, habitatCount, herdCap } from '../../sim/hunting.ts';
import { isStage3Commercial } from '../../sim/supplyChain.ts';
import { SERVICE_MAX_LEVEL, type TransitCorridorKind, corridorUpgradeCost, getServiceReach, getServiceStrength, getStationLoad, isCapacityService, isUpgradeableCampusBuilding, isUpgradeableSocialFacility, campusLevelScale, tileHousingCapacity, isResidentialServiceTarget, isUpgradeableTransitBuilding, isUpgradeableWasteFacility, roadUpgradeCost, serviceLevel, serviceUpgradeCost, transitBuildingUpgradeCost, type ServiceKind } from '../../sim/serviceCapacity.ts';
import { protectionStatus } from '../../sim/incidents.ts';
import { eventAtTile, isEventVenue } from '../../sim/events.ts';
import { venueEventDetailHtml } from '../eventsView.ts';
import { campusSynergyInspectorText } from '../../sim/campusSynergy.ts';
import { isRoadModifierEligible } from '../../sim/roadModifiers.ts';
import { REUSE_SOURCES } from '../../sim/cleanTech/adaptiveReuse.ts';
import { themeParkSynergyInspectorText } from '../../sim/themeParkSynergy.ts';
import { getTourismInfrastructureUpkeep, isUnexploredRuin } from '../../sim/tourism.ts';
// [feat-aviation]
import { aviationInspectorHtml } from '../aviationInspector.ts';
import { seaportInspectorHtml } from '../seaportInspector.ts';
import { renderServiceExtensionCard } from '../serviceExtensionInspector.ts';
import { reserveInspectorForTile } from '../reserveInspector.ts';
import { waterfrontInspectorHtml } from '../waterfrontInspector.ts';
import { stackInspectorCards } from '../inspectorCards.ts';
// [/feat-aviation]
// [review-fix] one-line incident / airport notes for the dock's Living Inspector and the floating Inspect card
import { inspectNotes, type InspectNote } from '../inspectNotes.ts';
import { inspectActionsFor, renderInspectActionsHtml } from '../inspectActions.ts';
import { findUpgradeButton } from '../upgradeButton.ts';
import { terrainEffectsText } from '../terrainCombatTips.ts';
import { disposalCapacityPerTick } from '../../sim/utilities/waste.ts';
import { educationInspectorText } from '../../sim/education.ts';
import { utilityInspectorInfo } from '../utilityReport.ts';
import { ArtifactTheme, EraId, MAP_SIZE, RelocateCost, Tile } from '../../types.ts';


const INFRA_STRUCTURES: ReadonlySet<Tile['structure']> = new Set([
  'none',
  'road',
  'bridge',
  'rail_track',
  'rail_bridge',
  'canal',
  'drawbridge',
  'wall',
  'gate',
  'pedestrian_street',
  'quay',
  'aqueduct',
  'ruins',
  'highway_ramp',
  'highway_interchange',
  'roundabout',
  'toll_booth',
  'transit_portal',
]);

export function formatRelocateCost(cost: RelocateCost): string {
  const parts: string[] = [];
  if (cost.wood > 0) parts.push(`${Math.round(cost.wood)}w`);
  if (cost.stone > 0) parts.push(`${Math.round(cost.stone)}s`);
  if (cost.gold > 0) parts.push(`${Math.round(cost.gold)}g`);
  return parts.length > 0 ? parts.join(' ') : 'Free';
}

export function buildRelocateAction(
  state: WorldState,
  tile: Tile
): { x: number; y: number; label: string; title?: string; disabled?: boolean } | undefined {
  const src = state.canRelocateSource(tile.x, tile.y);
  if (src.ok) {
    return {
      x: src.origin.x,
      y: src.origin.y,
      label: `Relocate · ${formatRelocateCost(src.cost)}`,
      title: 'Pick up and move this building for 25% of build cost (keeps level, upgrades & look)',
    };
  }
  const ax = tile.multiTileOrigin?.x ?? tile.x;
  const ay = tile.multiTileOrigin?.y ?? tile.y;
  const anchor = state.tiles[ay]?.[ax] ?? tile;
  const isPlayerBuilding =
    anchor.ownerCivId === state.chosenCivId &&
    anchor.structure !== 'none' &&
    !INFRA_STRUCTURES.has(anchor.structure) &&
    !isMegaWonder(anchor.structure);
  if (!isPlayerBuilding) return undefined;
  const hasTempCondition =
    anchor.onFire > 0 ||
    tile.onFire > 0 ||
    anchor.buildProgress < 100 ||
    Boolean(eventAtTile(state, ax, ay)) ||
    (anchor.cemeteryUsed ?? 0) > 0 ||
    (anchor.landfillFill ?? 0) > 0 ||
    ((anchor.structure === 'gondola_station' || anchor.structure === 'funicular_station') &&
      aerialLinesAtStation(state.aerialLines ?? [], anchor).length > 0) ||
    anchor.skybridgeTo !== undefined ||
    Boolean(
      src.reason &&
        /(fire|burning|event|festival|hosting|cemetery|burial|grave|landfill|waste|aerial|gondola|funicular|cable|skybridge|construction|being built|finish|plague|flood|blockade|disaster|incident|underway|occupied)/i.test(
          src.reason
        )
    );
  if (!hasTempCondition) return undefined;
  return {
    x: src.origin.x,
    y: src.origin.y,
    label: 'Relocate',
    title: src.reason ?? 'This building cannot be relocated right now.',
    disabled: true,
  };
}


export interface TileInspectorHost {
  inspectorEl: HTMLElement;
  lastInspectorHtml: string;
  routePanel: Pick<RouteQueryPanel, "update"> | null;
  setLastHudState: (state: WorldState) => void;
  writeInspectActions: (html: string) => void;
  syncInspectCardNote: () => void;
}

function formatArtifactThemeLabel(theme: ArtifactTheme | string): string {
  switch (theme) {
    case 'ancient_solar':
      return 'Ancient Solar';
    case 'sunken_maritime':
      return 'Sunken Maritime';
    case 'arcane_astral':
      return 'Arcane Astral';
    case 'imperial_civic':
      return 'Imperial Civic';
    default:
      return String(theme ?? 'Unknown');
  }
}

function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** One line of the tile inspector: a short label and a plain-language value (the caller escapes both). */
export interface InspectorTextRow {
  label: string;
  value: string;
}

const fmtNum = (n: number): string => Math.round(n).toLocaleString('en-US');
const signedPct = (mult: number): string => `${mult >= 1 ? '+' : '-'}${Math.abs(Math.round((mult - 1) * 100))}%`;

/**
 * Inspector lines for the clean-tech buildings: battery parks (what the grid has stored), offshore wind and heliostat
 * towers (what they make right now and why), eco-arcologies (what they give the city), skybridge ends (where the walkway
 * goes) and converted warehouses ("Converted from ..."). Returns nothing for any other tile, so the inspector can ask
 * every tile. Pure: it reads the world and changes nothing.
 */
export function cleanTechInspectorRows(state: WorldState, tile: Tile): InspectorTextRow[] {
  const rows: InspectorTextRow[] = [];
  const ax = tile.multiTileOrigin?.x ?? tile.x;
  const ay = tile.multiTileOrigin?.y ?? tile.y;
  const anchor = state.tiles[ay]?.[ax] ?? tile;
  const owner = anchor.ownerCivId !== null ? state.getCiv(anchor.ownerCivId) : undefined;
  const st = tile.structure;
  const finished = anchor.buildProgress >= 100;

  if (tile.adaptedFrom !== undefined) {
    rows.push({ label: '🔄 Reuse', value: `Converted from ${STRUCTURE_DEFS[tile.adaptedFrom]?.label ?? 'an older building'}` });
  }

  if (st === 'battery_park' && owner) {
    if (anchor.buildProgress < 80) {
      rows.push({ label: '🔋 Storage', value: 'Starts storing power when it is finished.' });
    } else {
      const cap = storageCapacityMwh(state, owner);
      const stored = Math.max(0, Math.min(cap, owner.gridStorageMwh ?? 0));
      const moved = owner.gridStorageTick === state.totalTicks ? stored - (owner.gridStorageBaseMwh ?? stored) : 0;
      const flow = moved > 0.5 ? ' · charging' : moved < -0.5 ? ' · discharging' : '';
      rows.push({ label: '🔋 Storage', value: `Stored ${fmtNum(stored)} / ${fmtNum(cap)} MWh${flow}` });
      rows.push({
        label: 'This Yard',
        value: `Holds ${fmtNum(BATTERY_YARD_MWH)} MWh and moves up to ${fmtNum(BATTERY_MAX_MW)} MW. Spare power fills it; it covers shortfalls at night and in winter.`,
      });
    }
  }

  if ((st === 'offshore_wind' || st === 'heliostat_tower') && owner) {
    if (anchor.buildProgress < 80) {
      rows.push({ label: '⚡ Output', value: 'Starts making power when it is finished.' });
    } else {
      const mw = powerSourceCapacityMw(state, owner, anchor);
      if (st === 'offshore_wind') {
        const why =
          state.season === 'Winter'
            ? `winter storms feed it (${signedPct(OFFSHORE_WINTER_MULT)})`
            : state.season === 'Summer'
              ? `calm summer air trims it (${signedPct(OFFSHORE_SUMMER_MULT)})`
              : 'steady sea wind';
        rows.push({ label: '🌬️ Output', value: `${fmtNum(mw)} MW now of ${fmtNum(OFFSHORE_MW)} MW rated · ${why}` });
      } else {
        const sun = heliostatClimateMult(state);
        const climate = sun > 1.05 ? `a sunny climate (${signedPct(sun)})` : sun < 0.95 ? `a cloudy climate (${signedPct(sun)})` : 'an average climate';
        const night = getNightModifiers(state.dayTime).nightFactor;
        const when =
          night >= 0.5
            ? `molten salt keeps ${Math.round(HELIO_NIGHT_FRAC * 100)}% running overnight`
            : state.season === 'Winter'
              ? `short winter days (${signedPct(HELIO_WINTER_MULT)})`
              : 'full daylight';
        rows.push({ label: '☀️ Output', value: `${fmtNum(mw)} MW now of ${fmtNum(HELIO_MW)} MW in full sun · ${climate}, ${when}` });
      }
    }
  }

  if (st === 'eco_arcology') {
    const y = ecoArcologyYield(state, anchor);
    if (y.housing + y.jobs + y.foodUnits + y.powerMw <= 0) {
      rows.push({
        label: '🌿 Arcology',
        value: finished
          ? 'Not running: it needs power to house, employ and feed people.'
          : 'Not running yet: it must be finished and powered.',
      });
    } else {
      rows.push({
        label: '🌿 Arcology',
        value: `Homes ${fmtNum(y.housing)} people · ${fmtNum(y.jobs)} jobs · ${fmtNum(y.foodUnits)} food · ${fmtNum(y.powerMw)} MW of power`,
      });
    }
  }

  // A bridge is held by one tower's tile, so either end can show it; only high-rises can carry one.
  if (anchor.ownerCivId === state.chosenCivId && finished && (anchor.skybridgeTo !== undefined || getStructureDensityTier(st) === 3)) {
    const ends: string[] = [];
    for (const l of skybridgeLinks(state)) {
      let ox: number;
      let oy: number;
      if (l.ax === ax && l.ay === ay) {
        ox = l.bx;
        oy = l.by;
      } else if (l.bx === ax && l.by === ay) {
        ox = l.ax;
        oy = l.ay;
      } else continue;
      const other = state.tiles[oy]?.[ox];
      const label = other && other.structure !== 'none' ? STRUCTURE_DEFS[other.structure].label : 'a tower';
      ends.push(`${label} at (${ox}, ${oy}), ${l.span} tiles across`);
    }
    if (ends.length > 0) {
      rows.push({ label: ends.length > 1 ? '🌉 Skybridges' : '🌉 Skybridge', value: `Glass walkway to ${ends.join('; ')}` });
    }
  }
  return rows;
}


export function renderTileInspector(
  ctx: TileInspectorHost,
  tile: Tile | null,
  state: WorldState,
  routeQueryActive = false
): void {
    ctx.setLastHudState(state); // [review-fix]
    if (!tile) {
      if (ctx.lastInspectorHtml !== '') {
        ctx.lastInspectorHtml = '';
        ctx.inspectorEl.textContent =
          'Hover or click any tile to inspect elevation, territory owner, fertility, structures, and nearby agents.';
        ctx.writeInspectActions('');
      }
      ctx.routePanel?.update(null, []);
      return;
    }

    const owner = tile.ownerCivId !== null ? state.getCiv(tile.ownerCivId)?.name ?? 'Unknown' : 'Wilds';
    const roadStyleDef =
      tile.structure === 'road' || tile.structure === 'bridge'
        ? ROAD_STYLE_DEFS[getEffectiveRoadStyle(tile)]
        : null;
    const roadTierLabel =
      tile.structure === 'road'
        ? `Lv.${Math.max(1, Math.round(tile.level || 1))}`
        : '';
    const tierText =
      tile.level > 1 || tile.structure === 'house' || tile.structure === 'farm' || tile.structure === 'market'
        ? ` · Lv.${tile.level}`
        : '';
    const sidewalkStnSuffix =
      tile.hasSubwayStation && tile.structure !== 'metro_station' ? ' · 🚇 Subway Entrance' : '';
    const infraFeatureSuffix = [
      tile.isTunnel ? '⛰️ Tunnel' : '',
      tile.hasOverpass ? '🛣️ Overpass' : '',
      tile.hasRailCrossing ? '🚂 Rail Crossing' : '',
      tile.hasBusStop ? '🚏 Bus Shelter' : '',
      tile.hasTourBusStop || tile.manualStopKind === 'tour_bus' ? '🚍 Tour Bus Stop' : '',
      tile.transferHub ? '🔁 Transfer Hub' : '',
    ]
      .filter(Boolean)
      .map((s) => ` · ${s}`)
      .join('');
    const mtSz = getMultiTileSize(tile);
    const footprintBadge = mtSz.w * mtSz.h > 1 ? ` [${mtSz.w}×${mtSz.h}]` : '';
    const effPipeEra = Math.max(
      tile.structureEra,
      tile.ownerCivId !== null ? state.getCiv(tile.ownerCivId)?.era ?? tile.structureEra : tile.structureEra
    ) as EraId;
    const pipeModern = isWaterPipeEra(effPipeEra);
    const waterPipeSuffix =
      tile.waterPipe && tile.structure !== 'aqueduct'
        ? pipeModern
          ? ' · 🚰 Water Main Pipe'
          : ' · 🏛️ Aqueduct Overpass'
        : '';
    const structureBaseLabel =
      tile.structure === 'aqueduct'
        ? tileStyleEra(effPipeEra, tile.x, tile.y) >= 5
          ? 'Astral Hydro-Main'
          : pipeModern
            ? 'Water Main & Pump Tower'
            : 'Aqueduct'
        : tile.structure === 'ruins'
          ? ruinsLabel(tile)
          : STRUCTURE_DEFS[tile.structure].label;
    const stName =
      tile.structure === 'none'
        ? tile.waterPipe
          ? pipeModern
            ? 'Underground Water Pipe (Vacant Lot)'
            : 'Stone Aqueduct Channel'
          : 'Natural Terrain'
        : tile.structure === 'road' && roadStyleDef
          ? `${roadStyleDef.icon} ${roadStyleDef.label} (${roadTierLabel} · Age ${tile.structureEra})${sidewalkStnSuffix}${infraFeatureSuffix}${waterPipeSuffix}`
          : tile.structure === 'bridge' && roadStyleDef
            ? `${roadStyleDef.icon} ${roadStyleDef.bridgeLabel} (Age ${tile.structureEra})${sidewalkStnSuffix}${infraFeatureSuffix}${waterPipeSuffix}`
            : tile.structure === 'park' && tile.parkStyle
              ? `${PARK_STYLE_DEFS[tile.parkStyle].icon} ${PARK_STYLE_DEFS[tile.parkStyle].label}${footprintBadge} (Age ${tile.structureEra})${waterPipeSuffix}`
              : `${structureBaseLabel}${footprintBadge} (Age ${tile.structureEra}${tierText})${sidewalkStnSuffix}${infraFeatureSuffix}${waterPipeSuffix}`;
    const densityRoman = tile.zoneDensity === 1 ? 'I' : tile.zoneDensity === 2 ? 'II' : 'III';
    const zoneText =
      tile.zone === 'none'
        ? 'Unzoned'
        : tile.zone === 'mixed'
          ? `● ${ZONE_META.mixed.label} · Density ${densityRoman}`
          : `${ZONE_META[tile.zone].label} · Density ${densityRoman}`;
    const perCellHousing = tileHousingCapacity(tile);
    const { w: tileW, h: tileH } = getMultiTileSize(tile);
    const tileArea = tileW * tileH;
    const isMergedMultiHousing =
      tileArea > 1 &&
      isMultiTile(tile) &&
      tile.structure !== 'campus_dorm' &&
      !isMultiTile2x2(tile.structure) &&
      !isMegaWonder(tile.structure) &&
      getFixedMultiTileDims(tile.structure) === null;
    const tileHousing = perCellHousing > 0 ? (isMergedMultiHousing ? perCellHousing * tileArea : perCellHousing) : 0;
    const jobRatio = lotAreaRatio(tile.structure, tileW, tileH);
    const fMult = jobRatio <= 1 ? 1 : jobRatio * (jobRatio >= 16 ? 1.25 : jobRatio >= 9 ? 1.18 : 1.1);
    const baseTileJobs =
      tile.structure === 'none'
        ? 0
        : tile.structure === 'eco_arcology'
          ? ecoArcologyYield(state, tile).jobs
          : Math.round(jobsProvidedBy(tile.structure, tile.level) * fMult);
    const tileJobs = isVacant(tile)
      ? 0
      : baseTileJobs === 0
        ? 0
        : tile.missingUtility === 'road'
          ? Math.max(1, Math.round(baseTileJobs * 0.5))
          : baseTileJobs;
    const housingInfo = tileHousing > 0 ? ` · +${tileHousing} Housing` : '';
    const isMixedStructure =
      tile.structure === 'shophouse' ||
      tile.structure === 'mixed_block' ||
      tile.structure === 'mixed_tower';
    const isMixedLot = isMixedStructure || tile.zone === 'mixed';
    const housingJobsParts: string[] = [];
    if (isMixedStructure) {
      if (tileHousing > 0) housingJobsParts.push(`🏠 ${tileHousing} Apartments`);
      if (tileJobs > 0) housingJobsParts.push(`💼 ${tileJobs} Ground-Floor Shops`);
    } else {
      if (tileHousing > 0) housingJobsParts.push(`🏠 ${tileHousing} Housing`);
      if (tileJobs > 0) housingJobsParts.push(`💼 ${tileJobs} Jobs`);
    }
    const housingJobsSummary =
      housingJobsParts.length > 0
        ? housingJobsParts.join(' · ')
        : tile.zone === 'mixed' && tile.structure === 'none'
          ? 'Ground-floor shops & apartments above build near roads'
          : tile.zone !== 'none' && tile.structure === 'none'
            ? 'Zones build free Houses/Jobs near roads'
            : '—';
    const nearbyUnits = state.units.filter(
      (u) => u.hp > 0 && Math.hypot(u.x - (tile.x + 0.5), u.y - (tile.y + 0.5)) <= 1.5
    );
    const unitSummary =
      nearbyUnits.length > 0
        ? nearbyUnits
            .slice(0, 3)
            .map((u) => {
              const ownerName = u.isRaider ? 'Raiders' : u.civId ? state.getCiv(u.civId)?.name ?? '' : 'Wild';
              const rank = getUnitVeterancyRank(u.xp ?? 0);
              const stars = rank >= 2 ? ' ★★' : rank === 1 ? ' ★' : '';
              const supplyTag = u.inSupply === false && !u.isRaider ? ' [Low Supply]' : '';
              const roleLabel = u.role.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
              return `${roleLabel}${stars}${ownerName ? ` (${ownerName})` : ''}${supplyTag}`;
            })
            .join(', ')
        : 'None';

    const baseHazard =
      tile.terrain === 'lava'
        ? 'MOLTEN LAVA!'
        : tile.onFire > 0
          ? 'BURNING!'
          : tile.blockaded
            ? 'NAVAL BLOCKADE! (Sea Trade Halted)'
            : tile.breached
              ? 'BREACHED RAMPART! (Seal w/ Sappers or Wall)'
              : tile.plagueTimer > 0
                ? `PLAGUED (${tile.plagueTimer}t)!`
                : tile.blessedTimer > 0
                  ? `Blessed (${tile.blessedTimer}t)`
                  : 'Calm';
    // [review-fix] the Status row says what is going on when a power cut, flood, medical call, fire or crime is live
    // here, instead of "Calm". Notes also feed the alert at the top of this card and the floating Inspect card.
    const tileNotes: InspectNote[] = inspectNotes(state, tile);
    const incidentNote = tileNotes.find((n) => n.kind === 'incident');
    const hazard =
      incidentNote && (baseHazard === 'Calm' || baseHazard.startsWith('Blessed')) ? (incidentNote.label ?? incidentNote.text) : baseHazard;

    const diag = diagnoseTileUpgrade(state, tile);
    const utilityNotice =
      tile.structure !== 'none' &&
      tile.structure !== 'road' &&
      tile.structure !== 'bridge' &&
      tile.structure !== 'gate' &&
      tile.structure !== 'canal' &&
      tile.structure !== 'drawbridge' &&
      tile.structure !== 'ruins' &&
      tile.structure !== 'wall' &&
      tile.structure !== 'rail_track' &&
      tile.structure !== 'rail_bridge' &&
      tile.structure !== 'pedestrian_street' &&
      tile.structure !== 'quay' &&
      tile.buildProgress >= 100
        ? tile.missingUtility === 'road'
          ? tileHousing > 0
            ? '🚫 Disconnected from Road (-45% cap)'
            : tileJobs > 0
              ? '🚫 Disconnected from Road (-50% jobs)'
              : '🚫 Disconnected from Road'
          : tile.missingUtility === 'water'
            ? '💧 Needs Aqueduct / Water Main'
            : tile.missingUtility === 'power'
              ? '⚡ Needs Power Works Conduit'
              : tile.missingUtility === 'job'
                ? '💼 Needs Workers / Open Jobs'
                : '✅ Road · Water · Power OK'
        : '';
    const vacantText = vacantBuildingNotice(tile);
    const vacantHtml = vacantText
      ? `<div class="insp-upgrade"><div class="insp-k">🔒 ${esc(vacantText)}</div></div>`
      : '';
    const diagHtml = diag
      ? `<div class="insp-upgrade">
          <div class="insp-upgrade-flags">
            <span>${diag.hasRoad ? '✅' : '⚪'} Road</span>
            <span>${diag.hasWater ? '✅' : '⚪'} Water</span>
            <span>${diag.hasSupply ? '✅' : '⚪'} Supply</span>
            <span>${diag.hasCivicAura ? '✅' : '⚪'} Aura</span>
            <span>${diag.hasPower ? '⚡' : '⚪'} Power</span>
          </div>
          <div class="insp-k">${esc(diag.nextHint)}${tile.zone === 'industrial' || getStructureZoneCategory(tile.structure) === 'industrial' ? '' : ` (Land Val ${diag.landValue} · Smog ${diag.pollution})`}</div>
          ${tile.missingUtility === 'job' && utilityNotice ? `<div class="insp-k">${esc(utilityNotice)}</div>` : ''}
        </div>`
      : utilityNotice
        ? `<div class="insp-upgrade"><div class="insp-k">${esc(utilityNotice)}</div></div>`
        : '';

    // Market desirability: why this lot grew (or did not grow) into what it is. Zoning is the ceiling, this decides.
    const des = tile.zone !== 'none' && tile.elevation > 0 ? computeDesirability(state, tile, tile.zone) : null;
    const romanOf = (n: number): string => (n === 3 ? 'III' : n === 2 ? 'II' : 'I');
    const curDensityTier = tile.structure !== 'none' ? getStructureDensityTier(tile.structure) : 0;
    const marketRowText = des
      ? `${des.score}/100 · supports ${romanOf(des.tier)}${des.tier < tile.zoneDensity ? ` (zoned ${romanOf(tile.zoneDensity)})` : ''}`
      : '';
    const fmtFactor = (f: { label: string; points: number }): string =>
      `<span class="${f.points > 0 ? 'insp-pos' : 'insp-neg'}">${f.points > 0 ? '+' : ''}${Math.round(f.points)} ${esc(f.label)}</span>`;
    const marketHtml = des
      ? (() => {
          const pulls = des.factors.filter((f) => f.points >= 1).slice(0, 4);
          const drags = des.factors.filter((f) => f.points <= -1).slice(0, 3);
          const tierNow = curDensityTier as 1 | 2 | 3;
          const preserved = tile.structure !== 'none' && !canRedevelopTile(state, tile);
          const skyscraperProtected = tile.structure !== 'none' && isProtectedSkyscraper(tile);
          const poorSpot = curDensityTier >= 2 && !preserved && shouldDecline(des.score, tierNow);
          const inGrace = isInDeclineGrace(tile, state.paceYear, tierNow);
          const inUpgradeHold = tile.structure !== 'none' && isInUpgradeGrace(tile, state.paceYear);
          const declining = poorSpot && !inGrace && shouldDecline(des.score, tierNow, des.inputs.demand);
          const heldByDemand = poorSpot && !inGrace && !declining;
          const tileCat = tile.structure !== 'none' ? getStructureZoneCategory(tile.structure) : 'none';
          const isRezoneHere =
            tileCat !== 'none' &&
            tileCat !== tile.zone &&
            !(tile.zone === 'industrial' && (tileCat === 'commercial' && (tile.structure === 'office_tower' || tile.structure === 'data_center' || tile.structure === 'business_park')));
          const nextUpDemand = isRezoneHere
            ? REZONE_CONVERSION_MIN_DEMAND
            : tierNow >= 2 || tile.structure === 'workshop'
              ? SKYSCRAPER_UPGRADE_MIN_DEMAND
              : ZONE_UPGRADE_MIN_DEMAND;
          const waitingForDemand =
            tile.structure !== 'none' &&
            (isRezoneHere || (curDensityTier > 0 && curDensityTier < tile.zoneDensity && des.tier > curDensityTier)) &&
            des.inputs.demand < nextUpDemand;
          const note = preserved
            ? '🏛️ Historic protection active — shielded from automatic redevelopment.'
            : declining
              ? '📉 Desirability has collapsed here; this building will slowly step down unless conditions recover.'
              : heldByDemand
                ? '⚠️ A poor spot for a building this size; only city-wide demand keeps it standing.'
                : skyscraperProtected
                  ? `🏙️ Skyscraper built-in protection — stays standing unless desirability collapses (< ${declineScoreThreshold(3)}) or disaster strikes.`
                  : inUpgradeHold
                    ? '🛡️ Newly built protection — shielded from automatic redevelopment during its grace period.'
                    : waitingForDemand
                      ? `🛡️ Stable neighborhood — standing buildings won't redevelop until zone demand reaches ${nextUpDemand}+ (now ${Math.round(des.inputs.demand)}).`
                      : des.tier < tile.zoneDensity
                        ? `Zoned ${romanOf(tile.zoneDensity)}, but the market only supports ${romanOf(des.tier)} here: fix the drags to grow taller.`
                        : 'The market supports the zoned density here.';
          // Push and pull between tiers: which size of building this lot actually wants (sim/densityDemand.ts).
          const allowedTier = highestSupportedTier(state, state.getCiv(tile.ownerCivId) ?? state.getChosenCiv(), tile.x, tile.y, tile.zoneDensity);
          const allowed = (des.tier < allowedTier ? des.tier : allowedTier) as 1 | 2 | 3;
          const tiers = explainTierDemand(state, tile, des, allowed, getCivTierMix(state, tile.ownerCivId));
          const tierName = (n: number): string =>
            tile.zone === 'industrial'
              ? n === 3
                ? 'Heavy plants'
                : n === 2
                  ? 'Mid-size plants'
                  : 'Small workshops'
              : tile.zone === 'mixed'
                ? n === 3
                  ? 'Mixed high-rise'
                  : n === 2
                    ? 'Mixed mid-rise'
                    : 'Shophouse'
                : n === 3
                  ? 'High-rise'
                  : n === 2
                    ? 'Mid-rise'
                    : 'Low-rise';
          const tierRows = tiers
            .filter((td) => td.tier <= allowed)
            .map((td) => {
              const topPulls = td.pulls.slice(0, 2).map((p) => `<span class="insp-pos">+${Math.round(p.points)} ${esc(p.label)}</span>`);
              const topPushes = td.pushes.slice(0, 2).map((p) => `<span class="insp-neg">${Math.round(p.points)} ${esc(p.label)}</span>`);
              return `<div class="insp-tier-row"><strong>${tierName(td.tier)}</strong> <span class="insp-k">net ${td.net >= 0 ? '+' : ''}${Math.round(td.net)}</span>
              <div class="insp-upgrade-flags">${[...topPulls, ...topPushes].join('')}</div></div>`;
            })
            .join('');
          const tierHtml =
            allowed >= 2
              ? `<div class="insp-k insp-tier-head">${esc(densityHeadline(tiers, allowed, tile.zoneDensity, des.zone))}</div>${tierRows}`
              : '';
          return `<div class="insp-upgrade insp-market">
          <div class="insp-k">🏙️ Market demand for this lot: <strong>${des.score}</strong>/100</div>
          ${pulls.length ? `<div class="insp-upgrade-flags">${pulls.map(fmtFactor).join('')}</div>` : ''}
          ${drags.length ? `<div class="insp-upgrade-flags">${drags.map(fmtFactor).join('')}</div>` : ''}
          <div class="insp-k">${esc(note)}</div>
          ${tierHtml}
        </div>`;
        })()
      : '';

    const ownerCiv = tile.ownerCivId !== null ? state.getCiv(tile.ownerCivId) : undefined;
    const seaportSummary =
      (tile.structure === 'cargo_seaport' || tile.structure === 'cargo_quay') && ownerCiv
        ? computeEconomyBreakdown(state, ownerCiv, getLatestCitySystemsReport(state, ownerCiv.id)).systems.seaportExport
        : null;
    const megaWonderDef = isMegaWonder(tile.structure) ? MEGA_WONDER_DEFS[tile.structure] : null;

    const isOneWayOrHwy =
      ((tile.structure === 'road' || tile.structure === 'bridge') && roadStyleDef?.id === 'one_way') ||
      tile.elevatedDeck?.kind === 'highway';
    const isTollBooth = tile.structure === 'toll_booth';
    // Service capacity row: "Serving 7,200 of 1,200 residents (17%) · Lv 1". The paid Upgrade is in the action bar.
    const svcAnchorX = tile.multiTileOrigin?.x ?? tile.x;
    const svcAnchorY = tile.multiTileOrigin?.y ?? tile.y;
    const primaryTile = state.tiles[svcAnchorY]?.[svcAnchorX] ?? tile;
    const primaryMt = getMultiTileSize(primaryTile);
    const stationLoad = isCapacityService(primaryTile.structure) ? getStationLoad(state, svcAnchorX, svcAnchorY) : undefined;
    const svcLevel = serviceLevel(primaryTile);
    const isWasteUpgradeable = isUpgradeableWasteFacility(primaryTile.structure);
    const isCampusUpgradeable = isUpgradeableCampusBuilding(primaryTile.structure);
    // A memorial park takes no more burials, so it has nothing to upgrade.
    const isSocialUpgradeable =
      isUpgradeableSocialFacility(primaryTile.structure) && !primaryTile.cemeteryConsecrated;
    const socialUpgradeGain = (): string => {
      const next = { level: (svcLevel + 1) as Tile['level'] };
      if (primaryTile.structure === 'cemetery') return `room for ${cemeteryLotCapacity(next).toLocaleString()} burials`;
      if (primaryTile.structure === 'crematorium') return `cremates ${next.level}x as many as at level 1`;
      if (primaryTile.structure === 'prison') {
        return `${prisonLotCapacity(next, getDepartmentBudgetMult(state.getChosenCiv(), 'firePolice', 'police'))} inmates`;
      }
      if (primaryTile.structure === 'rehab_center') {
        return `${rehabLotCapacity(next, getDepartmentBudgetMult(state.getChosenCiv(), 'educationHealth', 'health'))} rehab beds`;
      }
      if (primaryTile.structure === 'emergency_shelter') {
        return `${emergencyShelterBeds({ structure: 'emergency_shelter', level: next.level }).toLocaleString()} shelter beds`;
      }
      return `${shelterLotCapacity(next, getDepartmentBudgetMult(state.getChosenCiv(), 'educationHealth', 'health'))} beds`;
    };
    const canUpgradeService =
      (stationLoad !== undefined || isWasteUpgradeable || isCampusUpgradeable || isSocialUpgradeable) &&
      primaryTile.ownerCivId === state.chosenCivId &&
      primaryTile.buildProgress >= 100 &&
      svcLevel < SERVICE_MAX_LEVEL;
    const upgradeCost = canUpgradeService ? serviceUpgradeCost(primaryTile.structure, svcLevel, primaryMt.w, primaryMt.h) : 0;
    const serviceLoadRow = stationLoad
      ? `<span class="insp-k">Service Load</span><span class="insp-v">Serving ${Math.round(stationLoad.load).toLocaleString()} of ${Math.round(stationLoad.capacity).toLocaleString()} residents (${Math.round(stationLoad.ratio * 100)}%) · Lv ${svcLevel}</span>`
      : isCampusUpgradeable
        ? `<span class="insp-k">Campus Level</span><span class="insp-v">Lv ${svcLevel} · Land Value x${campusLevelScale(svcLevel).toFixed(1)}${primaryTile.structure === 'campus_dorm' ? ` · ${Math.round(tileHousingCapacity(primaryTile))} beds` : ''}</span>`
        : isWasteUpgradeable
        ? `<span class="insp-k">Facility Level</span><span class="insp-v">Lv ${svcLevel} · ${Math.round(disposalCapacityPerTick(primaryTile)).toLocaleString()} t/tick</span>`
        : '';
    const upgradeServiceBtn = canUpgradeService
      ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="upgrade-service" title="${isSocialUpgradeable ? `Upgrade to level ${svcLevel + 1}: ${socialUpgradeGain()}` : isCampusUpgradeable ?`Upgrade to level ${svcLevel + 1}: ${primaryTile.structure === 'campus_dorm' ? 'more student housing, ' : ''}richer grounds and +20% Land Value` : isWasteUpgradeable ? `Upgrade to level ${svcLevel + 1}: processes ${(1 + 0.25 * svcLevel).toFixed(2)}x the base tons per tick` : `Upgrade to level ${svcLevel + 1}: serves ${svcLevel + 1}x the base residents and reaches ${1 + SERVICE_RADIUS_GROWTH_PER_LEVEL * svcLevel}x as far`}">⬆ Upgrade to Lv ${svcLevel + 1} · ${upgradeCost}🪙</button>`
      : '';

    const isSidewalkMetro =
      tile.hasSubwayStation && (tile.structure === 'road' || tile.structure === 'pedestrian_street');
    const isUpgradeableTransit = isSidewalkMetro || isUpgradeableTransitBuilding(primaryTile.structure);
    const transitLv = isSidewalkMetro
      ? Math.max(1, Math.min(SERVICE_MAX_LEVEL, Math.round(tile.subwayLevel || 1)))
      : serviceLevel(primaryTile);
    const canUpgradeTransit =
      isUpgradeableTransit &&
      primaryTile.ownerCivId === state.chosenCivId &&
      (isSidewalkMetro || primaryTile.buildProgress >= 100) &&
      transitLv < SERVICE_MAX_LEVEL;
    const transitUpgCost = canUpgradeTransit
      ? transitBuildingUpgradeCost(
          isSidewalkMetro ? 'metro_station' : primaryTile.structure,
          transitLv,
          isSidewalkMetro ? 1 : primaryMt.w,
          isSidewalkMetro ? 1 : primaryMt.h
        )
      : 0;
    const upgradeTransitBtn = canUpgradeTransit
      ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="upgrade-transit-station" title="Upgrade transit hub capacity &amp; walk catchment to Lv ${transitLv + 1}">⬆ Hub Lv ${transitLv + 1} · ${transitUpgCost}🪙</button>`
      : '';

    // One upgrade button per corridor kind stacked on this tile (el-rail over road over subway, etc.).
    const corridorOwnerOk = tile.ownerCivId === null || tile.ownerCivId === state.chosenCivId;
    const corridorEntries: Array<{ kind: 'road' | TransitCorridorKind; lv: number }> = [];
    if (tile.elevatedDeck?.kind === 'el_rail' || tile.elevatedDeck?.kind === 'hsr') {
      corridorEntries.push({
        kind: 'el_rail',
        lv: Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(tile.elevatedDeck.level || 1))),
      });
    }
    if (tile.structure === 'rail_track' || tile.structure === 'rail_bridge') {
      corridorEntries.push({
        kind: 'rail_track',
        lv: Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(tile.level || 1))),
      });
    }
    if (tile.structure === 'road' || tile.structure === 'bridge') {
      corridorEntries.push({
        kind: 'road',
        lv: Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(tile.level || 1))),
      });
    }
    if (tile.subwayTunnel && !isUpgradeableTransit) {
      corridorEntries.push({
        kind: 'subway',
        lv: Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(tile.subwayLevel || 1))),
      });
    }
    const corridorLabelOf = (k: 'road' | TransitCorridorKind): string =>
      k === 'el_rail' ? 'El-Rail' : k === 'rail_track' ? 'Track' : k === 'subway' ? 'Subway' : 'Lane';
    const upgradeCorridorBtn = corridorOwnerOk
      ? corridorEntries
          .filter((c) => c.lv < MAX_UPGRADE_LEVEL)
          .map((c) => {
            const label = corridorLabelOf(c.kind);
            const costHtml =
              c.kind === 'road'
                ? (() => {
                    const rc = roadUpgradeCost(c.lv);
                    return `${rc.gold}🪙 ${rc.stone}🪨`;
                  })()
                : `${corridorUpgradeCost(c.kind, c.lv)}🪙`;
            const single = `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="upgrade-corridor" data-corridor-kind="${c.kind}" title="Upgrade ${label} throughput &amp; speed to Lv ${c.lv + 1}">⬆ ${label} Lv ${c.lv + 1} · ${costHtml}</button>`;
            const segment =
              c.kind === 'road'
                ? ''
                : `<button type="button" class="mini-btn" data-inspector-action="upgrade-corridor-segment" data-corridor-kind="${c.kind}" title="Upgrade every connected ${label} tile one level (charged per tile)">⬆ Whole ${label} line</button>`;
            return single + segment;
          })
          .join('')
      : '';
    // Set while building the Curation card below; shown in the action bar.
    let curateActionBtn = '';
    const roadCond = tile.roadCondition ?? 100;
    const noiseDb = tile.noiseLevel ?? 0;

    const roadHtml =
      tile.structure === 'road' ||
      tile.structure === 'bridge' ||
      tile.structure === 'gate' ||
      tile.structure === 'rail_track' ||
      tile.structure === 'rail_bridge' ||
      tile.structure === 'train_station' ||
      tile.structure === 'grand_central' ||
      tile.structure === 'grand_central_hall' ||
      tile.structure === 'gondola_station' ||
      tile.structure === 'funicular_station' ||
      tile.structure === 'bike_share_dock' ||
      tile.structure === 'ferry_terminal' ||
      tile.structure === 'cargo_seaport' ||
      tile.structure === 'canal' ||
      tile.structure === 'drawbridge' ||
      tile.structure === 'roundabout' ||
      tile.structure === 'toll_booth' ||
      tile.structure === 'highway_ramp' ||
      tile.structure === 'highway_interchange' ||
      tile.structure === 'parking_garage' ||
      tile.structure === 'freight_depot' ||
      tile.structure === 'transit_portal' ||
      tile.structure === 'substation' ||
      Boolean(tile.elevatedDeck) ||
      Boolean(tile.tunnelTube) ||
      megaWonderDef !== null
        ? `<div class="insp-upgrade">
            <div class="insp-upgrade-flags">
              <span>${tile.roadConnected ? '✅' : '⚠️'} ${tile.roadConnected ? 'Capitol Link' : 'Isolated'}</span>
              <span>🚦 ${tile.trafficLoad ?? 0}% Traffic</span>
              ${(tile.eventSurgeLoad ?? 0) > 0 ? `<span>🏟️ +${tile.eventSurgeLoad}% Event Surge</span>` : ''}
              <span>🛣️ ${roadCond}% Cond${roadCond < 60 ? ' (Potholes!)' : ''}</span>
              ${noiseDb > 0 ? `<span>🔊 ${noiseDb} dB</span>` : ''}
              ${tile.bottleneckDelaySec ? `<span>⚠️ +${tile.bottleneckDelaySec}s delay</span>` : ''}
              ${tile.structure === 'parking_garage' ? (() => { const gTile = state.tiles[tile.multiTileOrigin?.y ?? tile.y]?.[tile.multiTileOrigin?.x ?? tile.x] ?? tile; const gDist = getDistrictForTile(state, tile); return `<span>🅿️ ${tile.parkingOccupancyPct ?? 0}% Fill · ${garageCapacityStalls(gTile)} stalls · ${effectiveParkingFeeGold(gDist, gTile)}🪙</span>`; })() : ''}
              ${(tile.structure === 'road' || tile.structure === 'bridge') && tile.roadStyle !== 'highway' && tile.roadStyle !== 'highway_elevated' ? `<span>${tile.noStreetParking ? '🚫 No Curb Park (+18% cap)' : `🅿️ ${curbStallsForRoadTile(tile)} curb stalls`}</span>` : ''}
              ${isTollBooth ? `<span>🪙 Toll ${tile.tollFee ?? 2} (+${tile.tollRevenue ?? 0}/t)</span>` : ''}
              <span>${tile.watered ? '💧 Water Main' : '⚪ Dry'}</span>
              <span>${tile.powered ? '⚡ Conduit' : '⚪ Unpowered'}</span>
              ${tile.hasBikeLane ? '<span class="insp-road-mod">🚲 Bike Lane</span>' : ''}
              ${tile.hasBusLane ? '<span class="insp-road-mod">🚌 Bus Lane</span>' : ''}
              ${tile.hasStreetTrees ? '<span class="insp-road-mod">🌳 Street Trees</span>' : ''}
              ${tile.hasWideSidewalks ? '<span class="insp-road-mod">🚶 Wide Sidewalks</span>' : ''}
              ${tile.hasSoundBarriers ? '<span class="insp-road-mod">🔇 Sound Barriers</span>' : ''}
              ${tile.heavyTrafficBan ? '<span class="insp-road-mod">🚫 No Trucks</span>' : ''}
              ${tile.intersectionControl && tile.intersectionControl !== 'auto' ? `<span>🚦 ${tile.intersectionControl === 'transit_priority' ? 'Transit Priority' : tile.intersectionControl === 'ns_priority' ? 'N-S Green' : tile.intersectionControl === 'ew_priority' ? 'E-W Green' : 'All-Way Stop'}</span>` : ''}
              ${tile.sunkenHighway ? `<span>${tile.parkCapStyle ? `🌿 Big Dig (${PARK_CAP_STYLE_DEFS[tile.parkCapStyle]?.label ?? 'Park Cap'})` : '🛣️ Sunken Trench'}</span>` : ''}
              ${tile.structure === 'drawbridge' ? `<span>${tile.drawbridgeOpen ? '⛵ Raised Open' : '🚗 Road Deck'}</span>` : ''}
            </div>
            <div class="insp-k">${
              tile.elevatedDeck?.kind === 'hsr'
                ? '🚅 Shinkansen / TGV Bullet Rail Viaduct — high-speed express rail above city congestion'
                : tile.elevatedDeck?.kind === 'highway'
                  ? `🛣️ Elevated Twin-Deck Highway (2-wide) · ${tile.tunnelTube ? 'Portal' : 'Signal-Free Express'}`
                  : tile.elevatedDeck?.kind === 'el_rail'
                    ? '🚝 Elevated Heavy Rail Viaduct — rapid transit above street congestion'
                    : tile.tunnelTube
                      ? `🕳️ ${tile.tunnelTube.boreKind === 'underwater' ? 'Underwater Floodgate' : 'Mountain Bore'} ${tile.tunnelTube.kind === 'rail' ? 'Rail' : 'Road'} Tunnel (${tile.tunnelTube.axis})`
                      : tile.sunkenHighway
                        ? tile.parkCapStyle
                          ? '🌿 Big Dig Park Cap — buries expressway noise (-90%) & reconnects parks and walkways overhead'
                          : '🛣️ Sunken Highway Trench — depressed below street grade (-35% highway noise; cap with Park Cap Lid)'
                        : tile.structure === 'grand_central_hall'
                          ? `🏛️ Grand Central Multi-Modal Hall — unifies HSR, Rail, El-Rail, Subway, Tram & Bus (${state.getCiv(tile.ownerCivId)?.hsrBorderLinks ?? 0} HSR border links)`
                          : tile.structure === 'gondola_station' || tile.structure === 'funicular_station'
                            ? (() => {
                                const linked = aerialLinesAtStation(state.aerialLines ?? [], tile);
                                if (linked.length === 0) {
                                  const lineTool =
                                    tile.structure === 'funicular_station' ? 'Mountain Funicular' : 'Gondola Line';
                                  return `🚡 Aerial Terminal — ⚠️ Not connected: no riders until you draw a ${lineTool} from here to a second terminal`;
                                }
                                const held = linked.some((al) => al.windHold);
                                // A line runs only when both terminals are powered and at least 80% built
                                const stopped = (al: (typeof linked)[number]): string => {
                                  const why = [al.from, al.to].flatMap((end) => {
                                    const t = state.tiles[end.y]?.[end.x];
                                    const here = end.x === tile.x && end.y === tile.y;
                                    const name = here ? 'this terminal' : `the terminal at (${end.x}, ${end.y})`;
                                    if (!t) return [];
                                    if (t.buildProgress < 80) return [`${name} is still being built`];
                                    if (t.powered === false) return [`${name} has no power (connect it by road to a power plant)`];
                                    return [];
                                  });
                                  return why.length ? ` · ⚠️ Not running: ${why.join(' and ')}` : '';
                                };
                                const summary = linked
                                  .map(
                                    (al) =>
                                      `${esc(al.name || 'Aerial Line')} (${al.cabins} cabins · Cap Lv.${al.capacityLevel ?? 1} · Fare: ${esc(al.fareTier ?? 'standard')}${al.windHold ? ' · ⚠️ Wind Hold' : ''}${stopped(al)})`
                                  )
                                  .join(' | ');
                                return `🚡 Aerial Terminal — ${summary}${held ? ' · ⚠️ High Winds Paused Service' : ''}`;
                              })()
                            : tile.structure === 'bike_share_dock'
                              ? `🚲 Bike-Share Dock — serves cyclists & e-scooters within r=6 (${state.getCiv(tile.ownerCivId)?.emissionsSavedPct ?? 0}% emissions saved citywide)`
                              : tile.structure === 'roundabout'
                      ? '🔄 Traffic Roundabout — yields smoothly without signal stalls (-75% delay)'
                      : tile.structure === 'toll_booth'
                        ? `🚧 Toll Plaza Gantry (${tile.tollFee ?? 2}🪙 fee) — collects road toll & encourages mass transit`
                        : tile.structure === 'highway_ramp'
                          ? '↗️ Highway On-Ramp — links street grid seamlessly to 2-tile Elevated Highways'
                          : tile.structure === 'highway_interchange'
                            ? '🔁 Grade-Separated Highway Interchange — signal-free expressway weave'
                            : tile.structure === 'parking_garage'
                              ? '🅿️ Park-and-Ride Garage — suburban car transfers within r=4 of transit stops'
                              : tile.structure === 'freight_depot'
                                ? '📦 Freight Rail Depot (2×1) — shifts up to 65% of heavy industrial truck loads onto trains'
                                : tile.structure === 'transit_portal'
                                  ? '🚇 Subway-Rail Portal — merges underground Metro tunnels with surface & El-Rail'
                                  : tile.structure === 'substation'
                                    ? '🔌 Municipal Grid Substation — silent 6-tile power transformer relay (zero smog)'
                                    : tile.structure === 'road' && roadStyleDef
                                      ? `${roadStyleDef.label} · Lv ${tile.level} · ${roadStyleDef.speedMult}× speed · ${roadStyleDef.capacityCap}× cap${tile.manualStopKind ? ` · ${tile.manualStopKind === 'tram' ? '🚋 Tram Stop' : tile.manualStopKind === 'tour_bus' ? '🚍 Tour Bus Stop' : '🚌 Manual Bus Stop'}` : tile.hasTourBusStop ? ' · 🚍 Tour Bus Stop' : tile.hasSubwayStation ? ' · 🚇 Sidewalk Subway Station active' : ''} — switch Road Type to repaint in place${tile.level < MAX_UPGRADE_LEVEL ? ' or paint the same type to widen up to Lv 4' : ''}`
                                      : tile.structure === 'bridge' && roadStyleDef
                                        ? `${BRIDGE_KIND_DEFS[tile.bridgeKind ?? 'stone_arch']?.label ?? roadStyleDef.bridgeLabel} · ${roadStyleDef.speedMult}× speed`
                                        : tile.structure === 'rail_track'
                                          ? '🚆 Surface Railroad Corridor — place Train Stations or Freight Depots along connected tracks'
                                          : tile.structure === 'rail_bridge'
                                            ? '🚆 Steel Truss Rail Bridge — carries Trains across waterways'
                                            : tile.structure === 'train_station' || tile.structure === 'grand_central'
                                              ? '🚉 Rail Terminal — dispatches passenger & express trains along connected rails'
                                              : tile.structure === 'ferry_terminal'
                                                ? '⛴️ Passenger Ferry Terminal — links island & waterfront shores into bus, rail & subway transit'
                                                : tile.structure === 'cargo_seaport'
                                                  ? `${tile.blockaded ? '🏴‍☠️ Naval Blockade Halted Exports' : '🚢 Deepwater Cargo Seaport Active'}${seaportSummary ? ` · ${seaportSummary.exportedGoods} goods exported (+${seaportSummary.goldPerTick.toFixed(1)}🪙/t · ${seaportSummary.activeCargoShips} Cargo Ships)` : ''}`
                                                  : tile.structure === 'canal'
                                                    ? '🛶 Navigable Masonry Canal — carries Ferries, Cargo Ships & Warships between seas'
                                                    : tile.structure === 'drawbridge'
                                                      ? `🌉 Bascule Drawbridge (${tile.drawbridgeOpen ? 'Open for Vessel Passage' : 'Closed for Road Traffic'}) — links roads and canals`
                                                      : megaWonderDef
                                                        ? `${megaWonderDef.icon} ${megaWonderDef.name} (${megaWonderDef.width}×${megaWonderDef.height}) · Affinity: ${DEITY_ASPECT_DEFS[megaWonderDef.favoredAspect].name} — ${megaWonderDef.summary}`
                                                        : 'Fortified City Gate conducting streets through ramparts'
            }</div>
          </div>`
        : '';

    const district = getDistrictForTile(state, tile);
    const activeDistrictPolicies = district
      ? DISTRICT_POLICY_ORDER.filter((pk) => Boolean(district.policies?.[pk])).map((pk) => DISTRICT_POLICY_DEFS[pk].shortLabel)
      : [];
    const districtLabel = district
      ? `${district.name} (${DISTRICT_SPEC_DEFS[district.specialization].badge})${activeDistrictPolicies.length > 0 ? ` · ${activeDistrictPolicies.join(', ')}` : ''}`
      : 'None';
    const anchorX = tile.multiTileOrigin?.x ?? tile.x;
    const anchorY = tile.multiTileOrigin?.y ?? tile.y;
    const distCohort =
      district && ownerCiv?.demographics?.districtCohorts
        ? ownerCiv.demographics.districtCohorts.find((dc) => dc.districtId === district.id)
        : undefined;
    const isResTarget = isResidentialServiceTarget(tile);
    const cohortInspectorRow =
      distCohort && isResTarget
        ? `<span class="insp-k">🧬 Cohort / Care</span><span class="insp-v">Avg ${distCohort.avgCohortAgeYears}y · ${distCohort.seniorSharePct}% Seniors (Care ×${distCohort.seniorCareDemandFactor.toFixed(2)} · School ×${distCohort.schoolDemandFactor.toFixed(2)}) · 🏥${distCohort.hospitalAccessPct}% 🌳${distCohort.parkAccessPct}% 🚌${distCohort.transitAccessPct}%</span>`
        : '';
    const ruinsInspectorRow =
      tile.structure === 'ruins'
        ? tile.ruinKind === 'collapsed'
          ? `<span class="insp-k">🏚️ Collapsed Building</span><span class="insp-v">Rubble left by a fire or disaster. Bulldoze it to clear the lot so the zone can rebuild.</span>`
          : tile.ruinKind === 'archaeological_park'
            ? `<span class="insp-k">🏛️ Archaeological Park</span><span class="insp-v">Protected historic sanctuary (+16 Land Value, -6 Smog, +8 Tourism Appeal)</span>`
            : `<span class="insp-k">🏺 Archaeology</span><span class="insp-v">${
              tile.excavated
                ? '⛏️ Excavated Ruins — preserve as an Archaeological Park or redevelop'
                : '🏺 Unexcavated Ancient Ruins — fund a supervised dig (+15 Lore &amp; Relic), or preserve as a Park and the relic stays buried for good. Bulldozing or building over them loses the relic. Your town will not build here until you choose.'
            }</span>`
        : '';
    const nonRoadSurgeRow =
      (tile.eventSurgeLoad ?? 0) > 0 && !roadHtml
        ? `<span class="insp-k">🏟️ Event Surge</span><span class="insp-v">+${tile.eventSurgeLoad}% post-event egress load</span>`
        : '';
    const reliefOnTile = (state.reliefDeployments ?? []).find(
      (r) => r.x === tile.x && r.y === tile.y && r.ticksRemaining > 0
    );
    const reliefInspectorRow = reliefOnTile
      ? reliefOnTile.kind === 'temp_shelter'
        ? `<span class="insp-k">⛺ Temporary Shelter</span><span class="insp-v">${reliefOnTile.ticksRemaining}t left · ${RELIEF_CONFIG.temp_shelter.beds} emergency beds (-${reliefOnTile.upkeepPerTick}🪙/t)</span>`
        : `<span class="insp-k">🏥 Field Hospital</span><span class="insp-v">${reliefOnTile.ticksRemaining}t left · ${RELIEF_CONFIG.field_hospital.healthCapacity} triage cap &amp; plague care (-${reliefOnTile.upkeepPerTick}🪙/t)</span>`
      : '';
    const staffingStructureKey =
      tile.structure === 'business_park'
        ? 'office_tower'
        : tile.structure === 'semiconductor_fab'
          ? 'electronics_plant'
          : tile.structure;
    const staffingEntry = ownerCiv?.workforce?.staffingBottlenecks.find(
      (b) => b.structure === staffingStructureKey
    );
    const staffingCardHtml =
      staffingEntry && staffingEntry.buildingCount > 0
        ? `<div class="insp-upgrade">
            <div class="insp-k"><strong>⚙️ Skilled Staffing (${Math.round(staffingEntry.staffingRatio * 100)}%)</strong> — Scholars ${staffingEntry.assignedScholars}/${staffingEntry.requiredScholars} · Artisans ${staffingEntry.assignedArtisans}/${staffingEntry.requiredArtisans}</div>
            <div class="insp-k">${
              staffingEntry.bottlenecked
                ? '⚠️ Staffing Bottleneck — build School/Workshop &amp; Academy/University to restore full output'
                : '✅ Fully Staffed (100% high-era output)'
            }</div>
          </div>`
        : '';
    const isCuratableLandmark =
      tile.structure === 'museum' ||
      tile.structure === 'art_museum' ||
      tile.structure === 'natural_history_museum' ||
      tile.structure === 'cathedral';
    const curationSlot =
      isCuratableLandmark && ownerCiv?.archaeology?.slots
        ? ownerCiv.archaeology.slots.find((s) => s.x === anchorX && s.y === anchorY)
        : undefined;
    const curationCardHtml =
      isCuratableLandmark
        ? curationSlot
          ? (() => {
              const artMap = new Map(
                (ownerCiv?.archaeology?.artifacts ?? []).map((a) => [a.id, a])
              );
              const slottedNames = curationSlot.slottedArtifactIds
                .map((id) => {
                  const a = artMap.get(id);
                  return a ? `${a.name} (${formatArtifactThemeLabel(a.theme)})` : id;
                })
                .join(' · ');
              const bonusLine =
                curationSlot.setBonusActive && curationSlot.activeThemeSet
                  ? `✨ ${formatArtifactThemeLabel(curationSlot.activeThemeSet)} Set Bonus Active (+${curationSlot.tourismBonus} Tour · +${curationSlot.loreBonus} Lore · +${curationSlot.faithBonus} Faith · +${curationSlot.lvBonus} LV)`
                  : curationSlot.slottedArtifactIds.length > 0
                    ? `Active Exhibit (+${curationSlot.tourismBonus} Tour · +${curationSlot.loreBonus} Lore · +${curationSlot.faithBonus} Faith · +${curationSlot.lvBonus} LV) — slot 2+ matching-theme relics for Set Bonus`
                    : 'No artifacts slotted yet — open City Hall → Artifact Curation to exhibit relics';
              const unslottedVault =
                tile.ownerCivId === state.chosenCivId
                  ? (ownerCiv?.archaeology?.artifacts ?? []).filter((a) => !a.slottedAt).length
                  : 0;
              const canCurateHere =
                unslottedVault > 0 && curationSlot.slottedArtifactIds.length < curationSlot.capacity;
              curateActionBtn = canCurateHere
                ? `<span data-tile-x="${anchorX}" data-tile-y="${anchorY}"><button type="button" class="mini-btn insp-primary-btn" data-inspector-action="curate-here" title="Slot best matching Relic from your Vault into this landmark">✨ Exhibit Relic (${unslottedVault} in Vault)</button></span>`
                : '';
              return `<div class="insp-upgrade">
                <div class="insp-k"><strong>🏺 Curation (${curationSlot.slottedArtifactIds.length}/${curationSlot.capacity})</strong>${slottedNames ? `: ${esc(slottedNames)}` : ''}</div>
                <div class="insp-k">${esc(bonusLine)}</div>
              </div>`;
            })()
          : `<div class="insp-upgrade"><div class="insp-k"><strong>🏺 Curation (0/3)</strong> — Complete construction to exhibit uncovered artifacts in City Hall.</div></div>`
        : '';

    const tileTourismMetric =
      ownerCiv?.tourismTileMetrics?.get(anchorY * MAP_SIZE + anchorX) ??
      ownerCiv?.tourismTileMetrics?.get(tile.y * MAP_SIZE + tile.x);
    const ownerTour = ownerCiv?.tourism;
    const ownerTourEcon = ownerTour?.economy;
    let tourismCardHtml = '';
    if (
      tile.structure === 'regional_airport' ||
      tile.structure === 'international_airport' ||
      tile.structure === 'airdock'
    ) {
      const builtOk = primaryTile.buildProgress >= 100;
      const runwayStatus = !builtOk
        ? `🚧 Under Construction (${Math.round(primaryTile.buildProgress)}%)`
        : primaryTile.missingUtility === 'road'
          ? '⚠️ Needs Road Link'
          : primaryTile.missingUtility === 'power'
            ? '⚠️ Unpowered Terminal'
            : tile.structure === 'airdock'
              ? '✅ Skyport Active'
              : '✅ Runway & ATC Active';
      const airshipUnits = state.units.filter(
        (u) => u.hp > 0 && u.civId === tile.ownerCivId && u.role === 'airship'
      ).length;
      const airportOperating =
        builtOk && primaryTile.missingUtility !== 'road' && primaryTile.missingUtility !== 'power';
      const activeFlights =
        tile.structure === 'airdock'
          ? airshipUnits
          : airportOperating
            ? Math.max(airshipUnits, tile.structure === 'international_airport' ? 3 : 2)
            : 0;
      const airVisitors =
        tileTourismMetric?.visitors ??
        (tile.structure === 'airdock'
          ? ownerTour?.arrivalsByGateway.airdock ?? 0
          : ownerTour?.arrivalsByGateway.airport ?? 0);
      const reachPct = Math.round((ownerTourEcon?.transitReachMult ?? 1) * 100);
      const airportGold = tileTourismMetric?.goldPerTick ?? 0;
      const airportUpkeep = getTourismInfrastructureUpkeep(tile.structure);
      tourismCardHtml = `<div class="insp-upgrade">
        <div class="insp-k"><strong>${tile.structure === 'airdock' ? '🎈 Skyport Hub' : tile.structure === 'international_airport' ? '✈️ International Airport' : '🛩️ Regional Airport'}</strong> — ${esc(runwayStatus)}</div>
        <div class="insp-k">Flights: <strong>${activeFlights}</strong> active · Arriving Air Visitors: <strong>${airVisitors}</strong> · Gateway Reach: <strong>${reachPct}%</strong></div>
        <div class="insp-k">Noise: <strong>${tile.noiseLevel ?? 0} dB</strong> · Tourism Gold: <strong>+${airportGold.toFixed(1)}🪙/t</strong> · Upkeep: <strong>−${airportUpkeep.toFixed(1)}🪙/t</strong>${tileTourismMetric?.tourBusServed ? ' · 🚍 Tour Bus Served' : ''}</div>
      </div>`;
    } else if (tile.structure === 'cruise_terminal') {
      const builtOk = primaryTile.buildProgress >= 100;
      const berthStatus = tile.blockaded
        ? '🏴‍☠️ Blockaded — Cruise Ships Halted!'
        : !builtOk
          ? `🚧 Under Construction (${Math.round(primaryTile.buildProgress)}%)`
          : primaryTile.missingUtility === 'road'
            ? '⚠️ Needs Road Link'
            : '✅ Deepwater Berth Active';
      const activeCruises =
        ownerTourEcon?.activeCruiseShips ??
        state.units.filter((u) => u.hp > 0 && u.civId === tile.ownerCivId && u.role === 'cruise_ship').length;
      const cruiseVisitors = tileTourismMetric?.visitors ?? ownerTour?.arrivalsByGateway.cruise ?? 0;
      const cruiseGold = tileTourismMetric?.goldPerTick ?? 0;
      const cruiseUpkeep = getTourismInfrastructureUpkeep('cruise_terminal');
      tourismCardHtml = `<div class="insp-upgrade">
        <div class="insp-k"><strong>🛳️ Cruise Ship Terminal</strong> — ${esc(berthStatus)}</div>
        ${tile.blockaded ? '<div class="insp-k" style="color:#fca5a5;">⚠️ Naval blockade is stopping ocean cruise arrivals until hostile warships are cleared.</div>' : ''}
        <div class="insp-k">Active Cruise Ships: <strong>${activeCruises}</strong> · Arriving Cruise Visitors: <strong>${cruiseVisitors}</strong></div>
        <div class="insp-k">Tourism Gold: <strong>+${cruiseGold.toFixed(1)}🪙/t</strong> · Upkeep: <strong>−${cruiseUpkeep.toFixed(1)}🪙/t</strong>${tileTourismMetric?.tourBusServed ? ' · 🚍 Tour Bus Served' : ''}</div>
      </div>`;
    } else if (tile.structure === 'tour_bus_depot') {
      const tourLines = state.transitLines.filter(
        (l) => l.civId === tile.ownerCivId && l.mode === 'tour_bus'
      );
      const totalRiders = tourLines.reduce((sum, l) => sum + (l.riders ?? 0), 0);
      const totalStops = tourLines.reduce((sum, l) => sum + 2 + (l.stops?.length ?? 0), 0);
      const passRev =
        ownerTourEcon?.tourBusFareGold ??
        tourLines.reduce((sum, l) => sum + (l.fareRevenue ?? 0), 0);
      const hubUpkeep = getTourismInfrastructureUpkeep('tour_bus_depot');
      tourismCardHtml = `<div class="insp-upgrade">
        <div class="insp-k"><strong>🚍 Tour Bus Sightseeing Hub</strong> — ${tourLines.length > 0 ? `<strong>${tourLines.length}</strong> Active Loop${tourLines.length === 1 ? '' : 's'}` : 'No Tour Bus loops yet (click New Tour Loop above)'}</div>
        <div class="insp-k">Riders: <strong>${totalRiders}/t</strong> · Stops Served: <strong>${totalStops}</strong> · Reach Bonus: <strong>×${(ownerTourEcon?.transitReachMult ?? 1).toFixed(2)}</strong></div>
        <div class="insp-k">Pass Revenue: <strong>+${passRev.toFixed(1)}🪙/t</strong> · Upkeep: <strong>−${hubUpkeep.toFixed(1)}🪙/t</strong></div>
      </div>`;
    } else if (tile.structure === 'grand_hotel') {
      const roomCap = 45 * primaryTile.level;
      const occPct = Math.round(ownerTourEcon?.hotelOccupancyPct ?? 0);
      const cityOvernight = ownerTourEcon?.overnightVisitors ?? 0;
      const localGuests = tileTourismMetric?.visitors ?? Math.round(roomCap * (occPct / 100));
      const roomRev = tileTourismMetric?.goldPerTick ?? ownerTourEcon?.lodgingGold ?? 0;
      const hotelUpkeep = getTourismInfrastructureUpkeep('grand_hotel');
      tourismCardHtml = `<div class="insp-upgrade">
        <div class="insp-k"><strong>🏨 Grand Hotel Hospitality</strong> — Capacity: <strong>${roomCap}</strong> rooms (Lv.${primaryTile.level})</div>
        <div class="insp-k">City Occupancy: <strong>${occPct}%</strong> · Overnight Guests: <strong>${localGuests}</strong> here (${cityOvernight} city-wide)</div>
        <div class="insp-k">Room Revenue: <strong>+${roomRev.toFixed(1)}🪙/t</strong> · Upkeep: <strong>−${hotelUpkeep.toFixed(1)}🪙/t</strong>${tileTourismMetric?.tourBusServed ? ' · 🚍 Tour Bus Served' : ''}</div>
      </div>`;
    } else if (tile.hasTourBusStop || tile.manualStopKind === 'tour_bus') {
      tourismCardHtml = `<div class="insp-upgrade">
        <div class="insp-k"><strong>🚍 Tour Bus Stop</strong> — Curbside hop-on/hop-off sightseeing stop boosting nearby landmarks, theme parks, nightlife &amp; retail.</div>
      </div>`;
    }
    // [feat-aviation] modular airport pieces: tier, what is missing, effects
    const aviationCard = aviationInspectorHtml(state.tiles, tile);
    if (aviationCard) tourismCardHtml = aviationCard;
    const seaportCard = seaportInspectorHtml(state.tiles, tile);
    if (seaportCard) tourismCardHtml = seaportCard;
    const serviceExtensionCard = renderServiceExtensionCard(state, tile);
    // [feat-living-waterfronts] nature reserve and waterfront cards sit below any tourism card instead of replacing it
    tourismCardHtml = stackInspectorCards(
      tourismCardHtml,
      reserveInspectorForTile(state.tiles, tile),
      waterfrontInspectorHtml(state.tiles, tile),
      serviceExtensionCard
    );
    const transitHubBadgeHtml = isMultiModalHub(primaryTile.structure)
      ? (() => {
          const isFerryHub = primaryTile.structure === 'ferry_transit_hub';
          const hubTitle = isFerryHub
            ? '⛴️ Ferry Transit Hub'
            : primaryTile.structure === 'grand_central_hall'
              ? '🏛️ Grand Central Hall'
              : '🔁 Urban Transit Hub';
          const modesText = isFerryHub
            ? 'Ferry · Water Taxi · Bus · Tour Bus · Metro'
            : primaryTile.structure === 'grand_central_hall'
              ? 'HSR · Rail · El-Rail · Metro · Tram · Bus · Tour Bus'
              : 'Metro · Rail · El-Rail · HSR · Tram · Bus · Tour Bus';
          const plotMode = isFerryHub ? 'ferry' : 'metro';
          const plotBtn =
            primaryTile.ownerCivId === state.chosenCivId
              ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="plot-hub-line" data-hub-plot-mode="${plotMode}" title="Open Line Builder to plot a route through this hub">🗺️ Plot Line</button>`
              : '';
          return `<div class="transit-hub-badge" data-hub-structure="${primaryTile.structure}">
            <div class="transit-hub-badge-head"><strong>${hubTitle}</strong>${plotBtn}</div>
            <div class="transit-hub-badge-modes">${modesText}</div>
            <div class="transit-hub-badge-note">Zero-penalty indoor transfers</div>
          </div>`;
        })()
      : '';
    // [/feat-aviation]
    const surgeVenue =
      isEventVenue(tile.structure) && ownerCiv?.tourism?.activeEventSurges
        ? ownerCiv.tourism.activeEventSurges.find((v) => v.x === anchorX && v.y === anchorY)
        : undefined;
    const surgeCardHtml = surgeVenue
      ? `<div class="insp-upgrade">
          <div class="insp-k"><strong>${
            surgeVenue.phase === 'event'
              ? '🎉 Event Live'
              : surgeVenue.phase === 'post_event_surge'
                ? '🏟️ Post-Event Egress Surge'
                : '⏸️ Venue Idle'
          }</strong> (${surgeVenue.ticksRemaining}t left)</div>
          <div class="insp-k">Road Surge Load: +${surgeVenue.roadSurgeLoad}% · Transit Ridership Boost: +${surgeVenue.transitRidershipBoost} riders</div>
          ${venueEventDetailHtml(eventAtTile(state, anchorX, anchorY), surgeVenue)}
        </div>`
      : '';
    const serviceBadges: string[] = [];
    if (tile.historic) serviceBadges.push('★Historic');
    else if (tile.structure !== 'none' && !canRedevelopTile(state, tile)) serviceBadges.push('🛡️Preserved District');
    else if (tile.structure !== 'none' && isProtectedSkyscraper(tile)) serviceBadges.push('🛡️Tower Protected');
    if (tile.waterPipe || tile.structure === 'aqueduct') {
      serviceBadges.push(pipeModern ? '🚰Water Pipe' : '🏛️Aqueduct');
    }
    if (tile.hasSubwayStation && tile.structure !== 'metro_station') serviceBadges.push('🚇Subway Stn');
    if (tile.hasTourBusStop || tile.manualStopKind === 'tour_bus') serviceBadges.push('🚍Tour Bus Stop');
    if (isViaductStation(tile)) serviceBadges.push('🚉Viaduct Stn');
    if (tile.subwayTunnel) serviceBadges.push('🕳️Subway');
    // Service capacity: an overloaded station shows its strength here ("🚓Safe 17%"); a full one stays plain.
    const pctTag = (kind: 'police' | 'fire'): string => {
      const q = getServiceStrength(state, kind, tile.x, tile.y);
      return q < 100 ? ` ${q}%` : '';
    };
    if (tile.fireCoverage) serviceBadges.push(`🚒Fire${pctTag('fire')}`);
    if (tile.safetyCoverage) serviceBadges.push(`🚓Safe${pctTag('police')}`);
    // Far access: past every station's radius, residents still reach one further away at reduced strength.
    if (tile.ownerCivId !== null) {
      const farIcon: Record<ServiceKind, string> = { police: '🚓', fire: '🚒', education: '🎓', health: '🏥' };
      for (const kind of ['police', 'fire', 'education', 'health'] as const) {
        if ((kind === 'education' || kind === 'health') && !isResTarget) continue;
        if (getServiceReach(state, kind, tile.x, tile.y) !== 'far') continue;
        serviceBadges.push(`${farIcon[kind]}Far ${getServiceStrength(state, kind, tile.x, tile.y)}%`);
      }
    }
    // Shops and factories that no station protects can burn or be robbed (sim/incidents.ts).
    const protection = tile.ownerCivId === state.chosenCivId && tile.buildProgress >= 100 ? protectionStatus(tile) : null;
    if (protection && !protection.fireOk) serviceBadges.push('⚠️No fire cover');
    if (protection && protection.needsPolice && !protection.policeOk) serviceBadges.push('⚠️No police');
    const liveIncident = (state.incidents ?? []).find(
      (i) => i.phase !== 'resolved' && tile.x >= i.x && tile.x < i.x + i.w && tile.y >= i.y && tile.y < i.y + i.h
    );
    if (liveIncident) {
      // [feat-budget-emergency]
      const hazardBadge =
        liveIncident.kind === 'blackout'
          ? `⚡Power cut${liveIncident.phase === 'on_scene' ? ' (repair crew working)' : ' - waiting for a repair crew'}`
          : liveIncident.kind === 'flood'
            ? `🌊Flooded${liveIncident.phase === 'on_scene' ? ' (being pumped out)' : ' - waiting for pumps'}`
            : liveIncident.kind === 'medical'
              ? `🚑Medical call${liveIncident.phase === 'on_scene' ? ' (ambulance here)' : ' - waiting for an ambulance'}`
              : null;
      if (hazardBadge) serviceBadges.push(hazardBadge);
      else
      // [/feat-budget-emergency]
      serviceBadges.push(
        liveIncident.kind === 'fire'
          ? `🔥Fire${liveIncident.phase === 'on_scene' ? ' (being fought)' : ' - no engine yet'}`
          : `🚨Crime${liveIncident.phase === 'on_scene' ? ' (police on scene)' : ''}`
      );
    }
    if (tile.sanitationCoverage) serviceBadges.push('♻️Clean');
    if ((tile.transitCoverage ?? 0) >= 20) serviceBadges.push(`🚌${tile.transitCoverage}%`);
    if (isResTarget && (tile.educationAccess ?? 0) >= 20) serviceBadges.push(`🎓${tile.educationAccess}%`);
    const serviceSummary = serviceBadges.length > 0 ? serviceBadges.join(' ') : 'Basic';
    const isShop = isStage3Commercial(tile.structure);
    const showSupplyStatus = tile.buildProgress >= 80 && isShop;
    const supplyInspectorRow = showSupplyStatus
      ? `<span class="insp-k">📦 Supply:</span><span class="insp-v"> ${
          tile.stockout || tile.blockaded
            ? '⚠️ Stockout (Freight Jam/Cut)'
            : `✅ Stocked (${tile.retailStock ?? 75}%)`
        }</span>`
      : '';
    const mt = getMultiTileSize(tile);
    const monumentNote =
      mt.w * mt.h > 1
        ? ` · ${mt.w}×${mt.h} ${mt.w !== mt.h ? 'Long Block' : mt.w >= 3 ? 'Mega-Complex' : 'Complex'}`
        : '';

    const canQueryRoutes = canInspectRoutesOnTile(tile);
    const canToggleHistoric =
      tile.structure !== 'none' &&
      tile.structure !== 'ruins' &&
      tile.structure !== 'road' &&
      tile.structure !== 'bridge' &&
      tile.structure !== 'rail_track' &&
      tile.structure !== 'rail_bridge' &&
      tile.structure !== 'pedestrian_street' &&
      tile.structure !== 'quay' &&
      tile.structure !== 'wall' &&
      tile.structure !== 'gate' &&
      tile.structure !== 'sea_fort' &&
      tile.structure !== 'aqueduct' &&
      tile.structure !== 'canal' &&
      tile.structure !== 'drawbridge';
    const canQuickMuster =
      tile.ownerCivId === state.chosenCivId &&
      tile.buildProgress >= 100 &&
      (tile.structure === 'barracks' ||
        tile.structure === 'citadel' ||
        tile.structure === 'sea_fort' ||
        tile.structure === 'forge' ||
        tile.structure === 'mage_tower' ||
        tile.structure === 'dock' ||
        tile.structure === 'airdock');
    const routeLinks = canQueryRoutes && routeQueryActive ? computeRouteQueryLinks(state, tile) : [];
    const hasNearbyUnit = state.units.some(
      (u) => u.hp > 0 && Math.hypot(u.x - (tile.x + 0.5), u.y - (tile.y + 0.5)) <= 2.2
    );
    const rideCoasterBtn =
      tile.structure === 'roller_coaster'
        ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="ride-coaster" ${tile.buildProgress < 100 ? 'disabled ' : ''}title="${
            tile.buildProgress < 100
              ? 'Finish building this coaster to ride it'
              : 'Ride this coaster from the front seat through your live 3D city'
          }">🎢 Ride Front Seat</button>`
        : '';
    const watchPinBtn = `<button type="button" class="mini-btn" data-inspector-action="watch-pin" data-watch-x="${tile.multiTileOrigin ? tile.multiTileOrigin.x : tile.x}" data-watch-y="${tile.multiTileOrigin ? tile.multiTileOrigin.y : tile.y}" title="Pin this intersection, mine, station or building to your Watch Cards tray">📌 Watch</button>`;
    const customizeCoasterBtn =
      tile.structure === 'roller_coaster' && tile.ownerCivId === state.chosenCivId
        ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="open-coaster-designer" title="Customize this 3D Roller Coaster's archetype, layout, colors, scenery &amp; night lighting">🛠️ Customize Track</button>`
        : '';
    const themeParkBtn =
      THEME_PARK_STRUCTURES.has(tile.structure) && tile.ownerCivId === state.chosenCivId
        ? `${rideCoasterBtn}${customizeCoasterBtn}<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="open-theme-park-minigame" title="Open Mini-Park Builder Minigame &amp; customize 3D coaster/Ferris wheel theme">🎢 Mini-Park Studio</button>`
        : `${rideCoasterBtn}`;
    const tourBusLineBtn =
      (tile.structure === 'tour_bus_depot' || tile.hasTourBusStop || tile.manualStopKind === 'tour_bus') &&
      tile.ownerCivId === state.chosenCivId
        ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="new-tour-bus-line" title="Open Interactive Line Builder to draw a Sightseeing Tour Bus loop">🚍 New Tour Loop</button>`
        : '';
    // City Hall lists only your own lines, so only they get a button. With several, each button names its line.
    const stationLines =
      tile.structure === 'gondola_station' || tile.structure === 'funicular_station'
        ? aerialLinesAtStation(state.aerialLines ?? [], tile).filter((al) => al.ownerCivId === state.chosenCivId)
        : [];
    const manageAerialBtns = stationLines
      .map(
        (al) =>
          `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="manage-aerial-line" data-line-id="${esc(al.id)}" title="Open City Hall at this line: cabins, fare, colour and removal">🚡 Manage ${stationLines.length > 1 ? esc(al.name || 'line') : 'line'}</button>`
      )
      .join('');
    const primaryDeathcareTile =
      tile.multiTileOrigin
        ? (state.tiles[tile.multiTileOrigin.y]?.[tile.multiTileOrigin.x] ?? tile)
        : tile;
    const cemeteryActionBtns =
      primaryDeathcareTile.structure === 'cemetery' &&
      primaryDeathcareTile.ownerCivId === state.chosenCivId &&
      primaryDeathcareTile.buildProgress >= 100 &&
      !primaryDeathcareTile.cemeteryConsecrated
        ? `${
            (primaryDeathcareTile.cemeteryUsed ?? 0) > 0
              ? (() => {
                  const isTransfer = Boolean(primaryDeathcareTile.cemeteryTransferring);
                  const hasOpCrem = (ownerCiv?.deathcareReport?.crematoriumCapacityPerYear ?? 0) > 0;
                  const dis = !isTransfer && !hasOpCrem;
                  const tip = dis
                    ? 'Build and power/water a Crematorium with road access first to transfer remains'
                    : 'Transfer burials to an operational Crematorium to reclaim plots';
                  return `<button type="button" class="mini-btn" data-inspector-action="cemetery-transfer" aria-pressed="${isTransfer}" ${dis ? 'disabled' : ''} title="${tip}">${
                    isTransfer ? '⏸️ Pause Transfer' : '⚱️ Transfer to Crematorium'
                  }</button>`;
                })()
              : ''
          }${(() => {
            const usedPlots = Math.round(primaryDeathcareTile.cemeteryUsed ?? 0);
            const capPlots = cemeteryLotCapacity(primaryDeathcareTile);
            const reqPlots = Math.ceil(capPlots * 0.85);
            const ready = usedPlots >= reqPlots;
            return `<button type="button" class="mini-btn" data-inspector-action="cemetery-consecrate" ${ready ? '' : 'disabled'} title="${
              ready
                ? 'Consecrate full cemetery permanently as a Historic Memorial Park (+18 Land Value, -6 Smog)'
                : `Available at 85% fill (${usedPlots}/${reqPlots} plots occupied)`
            }">🏛️ Consecrate Memorial Park${ready ? '' : ` (${usedPlots}/${reqPlots})`}</button>`;
          })()}`
        : '';
    const canActOnAncientRuins =
      tile.structure === 'ruins' &&
      tile.ruinKind !== 'collapsed' &&
      tile.ruinKind !== 'archaeological_park' &&
      (tile.ownerCivId === state.chosenCivId ||
        (tile.ownerCivId === null &&
          (() => {
            const r = 6;
            for (let dy = -r; dy <= r; dy++) {
              const row = state.tiles[tile.y + dy];
              if (!row) continue;
              for (let dx = -r; dx <= r; dx++) {
                if (Math.abs(dx) + Math.abs(dy) <= r && row[tile.x + dx]?.ownerCivId === state.chosenCivId) {
                  return true;
                }
              }
            }
            return false;
          })()));
    const ruinsActionBtns = canActOnAncientRuins
      ? `${
          !tile.excavated
            ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="ruins-dig" title="Fund an archaeological expedition (45🪙 -> Relic + 15 Lore)">⛏️ Fund Dig (45🪙)</button>`
            : ''
        }<button type="button" class="mini-btn" data-inspector-action="ruins-preserve" title="Consecrate ruins into a protected Archaeological Park (30🪙 -> +16 LV, +8 Tourism)${tile.excavated ? '' : '. The relic underneath stays buried for good'}">🏛️ Preserve Park (30🪙)</button>`
      : '';
    const actionsHtml = `<div class="insp-actions" data-tile-x="${tile.x}" data-tile-y="${tile.y}">
            ${watchPinBtn}
            ${themeParkBtn}
            ${tourBusLineBtn}
            ${manageAerialBtns}
            ${cemeteryActionBtns}
            ${ruinsActionBtns}
            ${upgradeServiceBtn}
            ${upgradeTransitBtn}
            ${upgradeCorridorBtn}
            ${curateActionBtn}
            ${
              hasNearbyUnit
                ? `<button type="button" class="mini-btn" data-inspector-action="follow-unit" title="Ride nearby vehicle or unit with Follow-Cam (Shift+F)">🎥 Follow</button>`
                : ''
            }
            ${
              canQuickMuster
                ? `<button type="button" class="mini-btn" data-inspector-action="quick-muster" title="Muster active War Room regiment at this garrison">⚔️ Muster</button>`
                : ''
            }
            ${(() => {
              const modBtns: string[] = [];
              if (isRoadModifierEligible(tile, 'bus_lane') && !tile.elevatedDeck) {
                modBtns.push(
                  `<button type="button" class="mini-btn" data-inspector-action="toggle-bus-lane" aria-pressed="${Boolean(tile.hasBusLane)}" title="Dedicate curbside lane to buses &amp; trams without changing road type">🚌 Bus Lane</button>`,
                  `<button type="button" class="mini-btn" data-inspector-action="toggle-bus-lane-block" title="Apply dedicated bus lane across connected street block">🚌 Bus Block</button>`,
                  `<button type="button" class="mini-btn" data-inspector-action="toggle-no-parking" aria-pressed="${Boolean(tile.noStreetParking)}" title="Ban street parking along this curb to reclaim +18% road capacity">🅿️ No Park</button>`,
                  `<button type="button" class="mini-btn" data-inspector-action="toggle-no-parking-block" title="Toggle no street parking across connected street block">🅿️ Park Block</button>`
                );
              }
              if (isRoadModifierEligible(tile, 'trees')) {
                modBtns.push(`<button type="button" class="mini-btn" data-inspector-action="toggle-road-mod" data-road-mod="trees" aria-pressed="${Boolean(tile.hasStreetTrees)}" title="Toggle street trees along this road tile">🌳 Trees</button>`);
              }
              if (isRoadModifierEligible(tile, 'wide_sidewalks')) {
                modBtns.push(`<button type="button" class="mini-btn" data-inspector-action="toggle-road-mod" data-road-mod="wide_sidewalks" aria-pressed="${Boolean(tile.hasWideSidewalks)}" title="Toggle wide sidewalks along this road tile">🚶 Wide Walk</button>`);
              }
              if (isRoadModifierEligible(tile, 'sound_barriers')) {
                modBtns.push(`<button type="button" class="mini-btn" data-inspector-action="toggle-road-mod" data-road-mod="sound_barriers" aria-pressed="${Boolean(tile.hasSoundBarriers)}" title="Toggle sound barriers along this road tile">🔇 Sound Wall</button>`);
              }
              if (isRoadModifierEligible(tile, 'bike_lane')) {
                modBtns.push(`<button type="button" class="mini-btn" data-inspector-action="toggle-road-mod" data-road-mod="bike_lane" aria-pressed="${Boolean(tile.hasBikeLane)}" title="Toggle protected bike lane along this road tile">🚲 Bike Lane</button>`);
              }
              if (isRoadModifierEligible(tile, 'truck_ban')) {
                modBtns.push(`<button type="button" class="mini-btn" data-inspector-action="toggle-road-mod" data-road-mod="truck_ban" aria-pressed="${Boolean(tile.heavyTrafficBan)}" title="Toggle heavy truck ban on this road tile">🚫 No Trucks</button>`);
              }
              return modBtns.length > 0
                ? `<div class="insp-road-mods"><span class="insp-k insp-road-mods-lbl">🛣️ Road Mods:</span>${modBtns.join('')}</div>`
                : '';
            })()}
            ${
              tile.structure === 'parking_garage'
                ? `<div class="insp-signal-group" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;width:100%;">
                    <span class="insp-k" style="align-self:center;">🅿️ Garage Fee:</span>
                    ${([
                      ['auto', 'Auto'],
                      ['0', 'Free'],
                      ['1', '1🪙'],
                      ['2', '2🪙'],
                      ['4', '4🪙'],
                    ] as const)
                      .map(([val, lbl]) => {
                        const cur = tile.parkingFee === undefined ? 'auto' : String(tile.parkingFee);
                        return `<button type="button" class="mini-btn" data-inspector-action="set-parking-fee" data-parking-fee="${val}" aria-pressed="${cur === val}">${lbl}</button>`;
                      })
                      .join('')}
                   </div>`
                : ''
            }
            ${
              isManagedIntersection(state.tiles, tile.x, tile.y)
                ? `<div class="insp-signal-group" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;width:100%;">
                    <span class="insp-k" style="align-self:center;">🚦 Signal:</span>
                    ${([
                      ['auto', 'Auto'],
                      ['transit_priority', 'Transit'],
                      ['ns_priority', 'N-S'],
                      ['ew_priority', 'E-W'],
                      ['all_way_stop', 'Stop'],
                    ] as const)
                      .map(
                        ([m, lbl]) =>
                          `<button type="button" class="mini-btn" data-inspector-action="set-intersection-control" data-signal-mode="${m}" aria-pressed="${(tile.intersectionControl ?? 'auto') === m}">${lbl}</button>`
                      )
                      .join('')}
                   </div>`
                : ''
            }
            ${
              isOneWayOrHwy
                ? `<button type="button" class="mini-btn" data-inspector-action="reverse-oneway" title="Reverse traffic direction along this lane">🔁 Reverse</button>`
                : ''
            }
            ${
              isTollBooth
                ? ([1, 2, 4] as const)
                    .map(
                      (f) =>
                        `<button type="button" class="mini-btn" data-inspector-action="set-toll" data-toll-fee="${f}" aria-pressed="${(tile.tollFee ?? 2) === f}">${f}🪙</button>`
                    )
                    .join('')
                : ''
            }
            ${
              canQueryRoutes
                ? `<button type="button" class="mini-btn" data-inspector-action="route-query" aria-pressed="${routeQueryActive}" title="Toggle commuter, retail, freight &amp; transit route arcs (/)">🧭 Route Query</button>`
                : ''
            }
            ${
              canToggleHistoric
                ? `<button type="button" class="mini-btn" data-inspector-action="toggle-historic" aria-pressed="${Boolean(tile.historic)}" title="Preserve historic facade &amp; prevent RCI redevelopment (+6 Land Value)">🏛️ Historic</button>`
                : ''
            }
          </div>`;
    // The route rows sit in their own panel: anything written here is replaced every tick, taking focus with it.
    ctx.routePanel?.update(
      canQueryRoutes && routeQueryActive
        ? { x: tile.multiTileOrigin?.x ?? tile.x, y: tile.multiTileOrigin?.y ?? tile.y }
        : null,
      routeLinks
    );
    const routeQueryHtml = canQueryRoutes && routeQueryActive ? renderRouteViewHtml(state, tile) : '';

    const chosen = state.getChosenCiv();
    const effectiveEra: EraId = state.infiniteMana ? MAX_ERA : chosen.era;
    const smartRec = recommendSmartToolForTile(tile, effectiveEra);
    // An unexplored ruin has no tool to arm: its choices are the Fund Dig and Preserve Park buttons on this card.
    const smartPillHtml = isUnexploredRuin(tile) && smartRec.tool === 'inspect'
      ? ''
      : `<button
          type="button"
          class="mini-btn smart-fix-pill"
          data-tile-x="${tile.x}" data-tile-y="${tile.y}"
          data-smart-tool="${smartRec.tool}"${smartRec.roadStyle ? ` data-smart-road-style="${smartRec.roadStyle}"` : ''}
          title="Select ${esc(TOOL_DEFS[smartRec.tool].label)} and show where it is needed"
        >${esc(smartRec.label)}</button>`;
    const smartFixHtml = `<div class="insp-smart-fix">
        <div class="insp-smart-copy">
          <span class="insp-smart-tag">✨ Smart Fix / Next Action</span>
          <span class="insp-smart-reason">${esc(smartRec.reason)}</span>
        </div>
        ${smartPillHtml}
      </div>`;

    // Summary first (what this building is doing), the rest folded under Details. Rows that would only read "—"
    // are left out: an empty tile has no housing, build or HP, a tile without a deposit has no Resources row.
    const isBuilt = tile.structure !== 'none';
    const row = (k: string, v: string): string => `<span class="insp-k">${k}</span><span class="insp-v">${v}</span>`;
    const utilityRow = utilityInspectorInfo(tile, (x, y) => state.tiles[y]?.[x]);
    const campusInfo =
      CAMPUS_STRUCTURES.has(tile.structure) && ownerCiv?.campusSynergy
        ? ownerCiv.campusSynergy
        : null;
    const campusInspectorRow = campusInfo
      ? row(
          '🎓 Campus',
          esc(campusSynergyInspectorText(campusInfo))
        )
      : '';
    const themeParkInfo =
      THEME_PARK_STRUCTURES.has(tile.structure) && ownerCiv?.themeParkSynergy
        ? ownerCiv.themeParkSynergy
        : null;
    const themeParkInspectorRow = themeParkInfo
      ? row('🎢 Theme Park', esc(themeParkSynergyInspectorText(themeParkInfo)))
      : '';
    const ecoNote = isBuilt
      ? ownerCiv?.businessEcosystem?.buildingNotes[`${anchorX},${anchorY}`]
      : undefined;
    const ecoInspectorRow = ecoNote ? row('🏪 Supply Link', esc(ecoNote)) : '';
    const chainKey = isBuilt ? industryChainForStructure(tile.structure) : null;
    const chainStatus = chainKey && ownerCiv?.industryChains ? ownerCiv.industryChains.chains[chainKey] : null;
    const industryChainRow = chainStatus
      ? row(
          isUniqueMegaFactory(tile.structure) ? '🏆 Mega-Factory Chain' : '🏭 Industry Chain',
          esc(
            `${chainStatus.label} · Cluster Tier ${chainStatus.clusterTier}/3` +
              (isUniqueMegaFactory(tile.structure)
                ? ` · Inputs ${chainStatus.linkedMegaInputs}/${chainStatus.requiredMegaInputs} · Export +${chainStatus.exportMarginGoldPerTick.toFixed(1)}🪙/t`
                : ` · Local +${chainStatus.localSalesGoldPerTick.toFixed(1)}🪙/t`)
          )
        )
      : '';
    const tourismImpactRow =
      tileTourismMetric &&
      (tileTourismMetric.role === 'sightseeing' ||
        tileTourismMetric.role === 'theme_park' ||
        tileTourismMetric.role === 'nightlife' ||
        tileTourismMetric.role === 'retail' ||
        (tileTourismMetric.role === 'lodging' && tile.structure !== 'grand_hotel'))
        ? row(
            '🧳 Tourism Impact',
            `${tileTourismMetric.visitors} visitors${tileTourismMetric.tourBusServed ? ' · 🚍 Tour Bus Served' : ''} · +${tileTourismMetric.goldPerTick.toFixed(1)}🪙/t${tileTourismMetric.spendBoostPct > 0 ? ` (+${Math.round(tileTourismMetric.spendBoostPct)}% boost)` : ''}`
          )
        : '';
    const designSeedNow = effectiveDesignSeed(state.tiles[anchorY]?.[anchorX] ?? tile);
    const worldArchInfo =
      district?.archTheme && isBuilt
        ? describeExplicitWorldStyleBuilding(tile.structure, anchorX, anchorY, mt.w, mt.h, tile.level, district.archTheme, designSeedNow)
        : null;
    const styleEra = tileStyleEra(tile.structureEra || ownerCiv?.era || 1, anchorX, anchorY);
    const realWorldInfo =
      !worldArchInfo && isBuilt
        ? describeRealWorldBuilding(tile.structure, state.tiles, anchorX, anchorY, mt.w, mt.h, styleEra, district?.archTheme ?? 'auto_era', designSeedNow)
        : null;
    const rciArchInfo =
      !worldArchInfo && !realWorldInfo && isBuilt
        ? describeRciExpansionBuilding(tile.structure, state.tiles, anchorX, anchorY, mt.w, mt.h, styleEra, tile.level, district?.archTheme ?? 'auto_era', designSeedNow)
        : null;
    const civicArchInfo =
      !worldArchInfo && !realWorldInfo && !rciArchInfo && isBuilt
        ? describeCivicWaterfrontBuilding(tile.structure, state.tiles, anchorX, anchorY, mt.w, mt.h, styleEra, district?.archTheme ?? 'auto_era', designSeedNow)
        : null;
    const worldArchRow = worldArchInfo
      ? row(
          worldArchInfo.skyscraper ? '🏙️ Skyscraper' : '🏛️ Architecture',
          esc(`${worldArchInfo.label} (${worldArchInfo.city})`)
        )
      : realWorldInfo
        ? row('🏛️ Architecture', esc(`${realWorldInfo.label}, after ${realWorldInfo.inspiredBy}`))
        : rciArchInfo
          ? row('🏛️ Architecture', esc(`${rciArchInfo.label} (${rciArchInfo.style})`))
          : civicArchInfo
            ? row('🏛️ Architecture', esc(`${civicArchInfo.label} (${civicArchInfo.style})`))
            : '';
    // Reroll / Pick: keep available whenever the lot has >=2 selectable designs (or is currently pinned) so rerolling never strands a lot.
    const canRedesign =
      isBuilt &&
      tile.ownerCivId === state.chosenCivId &&
      tile.buildProgress >= 100 &&
      canLotRedesign(tile.structure, state.tiles, anchorX, anchorY, mt.w, mt.h, styleEra, tile.level, district?.archTheme ?? 'auto_era', designSeedNow);
    const designActionsRow = canRedesign
      ? `<div class="design-actions" role="group" aria-label="Change this building's architecture">
          <button type="button" class="mini-btn" data-lot-design="reroll" data-lot-x="${anchorX}" data-lot-y="${anchorY}" title="Roll a different design for this lot">🎲 Reroll</button>
          <button type="button" class="mini-btn" data-lot-design="pick" data-lot-x="${anchorX}" data-lot-y="${anchorY}" title="Choose from the designs that fit this lot">📋 Pick…</button>
          ${designSeedNow > 0 ? `<button type="button" class="mini-btn" data-lot-design="reset" data-lot-x="${anchorX}" data-lot-y="${anchorY}" title="Back to the original design">↺ Original</button>` : ''}
          <span class="insp-k">${LOT_DESIGN_COST}🪙 each</span>
        </div>`
      : '';
    const constructionInspectorRow =
      isBuilt && tile.buildProgress < 100
        ? row('🏗️ Construction', esc(formatConstructionInspectorSummary(tile, computeConstructionRate(state, ownerCiv, tile))))
        : '';
    const cleanTechRows = cleanTechInspectorRows(state, tile)
      .map((r) => row(esc(r.label), esc(r.value)))
      .join('');
    const coalSeamText = coalInspectorText(tile);
    const oilFieldText = oilInspectorText(tile);
    // [feat-resource-deposits-fish-game] A fish shoal, and the fishing and hunting lines of the player's own docks and lodges. The
    // dock's reach and the lodge's herd are looked up here, when the card is built for that one tile, never for the map.
    const shoalText = shoalInspectorText(tile);
    const mineFinished = tile.ownerCivId === state.chosenCivId && tile.buildProgress >= 100;
    const dockWater =
      tile.structure === 'dock' && mineFinished
        ? nearestFinishedDock(state, state.getChosenCiv(), tile.x + 0.5, tile.y + 0.5, 0.01)
        : null;
    const fishingText =
      tile.structure === 'dock' && mineFinished
        ? dockInspectorText(dockWater ? nearestShoalDistance(state, dockWater.x, dockWater.y) : null)
        : '';
    const huntingText =
      tile.structure === 'hunting_lodge' && tile.ownerCivId === state.chosenCivId
        ? lodgeInspectorText(
            deerNear(state, tile.x, tile.y, HUNT_RANGE).length,
            herdCap(habitatCount(state, tile.x, tile.y))
          )
        : '';
    const lotHearses = state.units.filter(
      (u) =>
        u.hp > 0 &&
        u.civId === tile.ownerCivId &&
        u.role === 'hearse' &&
        u.homeX === primaryDeathcareTile.x &&
        u.homeY === primaryDeathcareTile.y
    );
    const activeLotHearseDesc =
      lotHearses.length > 0
        ? `${lotHearses.length} local hearse${lotHearses.length === 1 ? '' : 's'} (${lotHearses[0].hearseTask ?? 'standby'})`
        : `${ownerCiv?.deathcareReport?.activeHearses ?? 0} city hearses`;
    const deathcareInspectorRow =
      primaryDeathcareTile.structure === 'cemetery'
        ? (() => {
            const roadOk = hasDeathcareRoadAccess(state.tiles, primaryDeathcareTile);
            const pausedTransfer =
              Boolean(primaryDeathcareTile.cemeteryTransferring) &&
              (ownerCiv?.deathcareReport?.crematoriumCapacityPerYear ?? 0) <= 0;
            return row(
              primaryDeathcareTile.cemeteryConsecrated ? '🏛️ Memorial Park' : '🪦 Burials',
              primaryDeathcareTile.cemeteryConsecrated
                ? `Historic Memorial Park (${Math.round(primaryDeathcareTile.cemeteryUsed ?? 0)} resting · +18 LV aura)`
                : !roadOk
                  ? 'Needs Road Access to dispatch hearses'
                  : `${Math.round(primaryDeathcareTile.cemeteryUsed ?? 0)} / ${cemeteryLotCapacity(primaryDeathcareTile)} plots${
                      pausedTransfer
                        ? ' · ⏸️ Transfer Paused (needs operational Crematorium)'
                        : primaryDeathcareTile.cemeteryTransferring
                          ? ' · Transferring to Crematorium'
                          : ''
                    } (${activeLotHearseDesc})`
            );
          })()
        : primaryDeathcareTile.structure === 'crematorium'
          ? (() => {
              const roadOk = hasDeathcareRoadAccess(state.tiles, primaryDeathcareTile);
              // No report yet means no figure to show, never a made-up one.
              const perYear = ownerCiv?.deathcareReport?.crematoriumCapacityPerYear;
              return row(
                '⚱️ Cremation',
                !roadOk
                  ? 'Needs Road Access'
                  : primaryDeathcareTile.powered && primaryDeathcareTile.watered
                    ? `${perYear === undefined ? 'Active' : `${perYear} / yr active`} (${activeLotHearseDesc})`
                    : 'Needs Power & Water'
              );
            })()
          : '';
    const shelterInspectorRow =
      tile.structure === 'homeless_shelter'
        ? (() => {
            const shelterUtilityOk = ownerCiv
              ? hasShelterUtilityAccess(state.tiles, ownerCiv, tile)
              : Boolean(tile.roadConnected && tile.watered);
            const roadOk = hasDeathcareRoadAccess(state.tiles, tile);
            const { w, h } = getMultiTileSize(tile);
            const radius = getStructureServiceRadius('homeless_shelter', ownerCiv, tile.level ?? 1, w, h) ?? 11;
            const healthMult = getDepartmentBudgetMult(ownerCiv, 'educationHealth', 'health');
            return row(
              '🏚️ Shelter Beds',
              shelterUtilityOk
                ? `${shelterLotCapacity(tile, healthMult)} beds · ${radius}-tile reach (${ownerCiv?.homelessnessReport?.homelessCount ?? 0} unhoused city-wide)`
                : `Inactive — needs ${[
                    !roadOk ? 'Road' : '',
                    !tile.watered ? 'Water' : '',
                    (ownerCiv?.era ?? 1) >= 2 && !tile.powered ? 'Power' : '',
                  ]
                    .filter(Boolean)
                    .join(' & ')}`
            );
          })()
        : tile.hasEncampment
          ? row(
              '⛺ Encampment',
              // Advice is only for the player's own city: another city's policies are not theirs to set
              ownerCiv && ownerCiv.id === state.chosenCivId
                ? `Informal homeless camp. ${
                    ownerCiv.homelessnessReport
                      ? homelessnessRemedy(state, ownerCiv, ownerCiv.homelessnessReport)
                      : 'Zone more homes nearby.'
                  }`
                : 'Informal homeless camp.'
            )
          : '';
    const mayorStatueRow =
      tile.structure === 'mayors_statue'
        ? row(
            "🗽 Mayor's Statue",
            `+16 Land Value r=5 · +5 Mayor Approval · Zero upkeep (${ownerCiv?.mayorReport?.approval ?? 65}% approval)`
          )
        : '';
    const packSpecialRow = (() => {
      switch (tile.structure) {
        case 'ski_resort':
          return row(
            '🎿 Alpine Resort',
            `Elev ${tile.elevation} (${tile.elevation >= 2 ? '+35% mountain' : 'valley'} · 2.0× Winter bonus · pairs with Gondola)`
          );
        case 'thermal_spa':
          return row('♨️ Thermal Springs', `Elev ${tile.elevation} (+3 Health · +40% Winter tourism)`);
        case 'hilltop_observatory':
          return row(
            '🔭 Observatory',
            `Elev ${tile.elevation} (+${tile.elevation >= 3 ? 12 : tile.elevation >= 2 ? 7 : 3} Lore/t · stargazing tourism)`
          );
        case 'broadcast_tower':
          return row('📡 Civic Broadcast', '+4 Mayor Approval · +6% election reach · early disaster alerts');
        case 'embassy':
          return row('🏛️ Diplomatic Mission', '+12% rival trade · +6 Trust · faster Envoy & Relic Swaps');
        case 'convention_center':
          return row("🎪 Expo Center", "Draws business travelers · Business Park & Hotel synergy · World's Fair boost");
        case 'emergency_ops_center':
          return row('🚨 Disaster Command', '-35% earthquake, hurricane, blizzard & heatwave damage · 150 backup shelter beds');
        case 'early_warning_radar': {
          const hill = tile.elevation >= 2;
          return row('📡 Doppler Radar', `${tile.powered !== false ? '+3t' : 'Unpowered — needs power'} early warning lead time${hill ? ' (hilltop clear line-of-sight)' : ''} · detects tornadoes & storms`);
        }
        case 'tsunami_buoy':
          return row('🛟 Tsunami Buoy', 'Self-powered solar marine sensor · +4t tsunami & surge early warning');
        case 'emergency_shelter': {
          const beds = emergencyShelterBeds(tile);
          const cov = ownerCiv?.evacuationReport?.shelterCoveragePct ?? 0;
          return row('🛡️ Emergency Shelter', `${beds.toLocaleString()} beds (Lv ${tile.level || 1}) · ${cov}% citywide shelter coverage · backup battery stays open during disasters`);
        }
        case 'tidal_surge_barrier':
          return row('🚧 Surge Barrier', '95% storm-surge & King Tide shield (r=10 coastal lowlands)');
        case 'cell_tower': {
          const hill = tile.elevation >= 2;
          const rng = 11 + (hill ? 4 : 0) + ((tile.level || 1) - 1) * 2;
          return row('📶 Cellular Mast', `${rng}-tile wireless range${hill ? ' (hilltop +4 bonus!)' : ' (place on hills for +4 range)'} · ${getTileTelecomSignal(state, tile.x, tile.y)}% signal`);
        }
        case 'fiber_hub': {
          const rng = 15 + ((tile.level || 1) - 1) * 2;
          return row('🖧 Fiber Backbone', `${rng}-tile 100% broadband radius · boosts office (+18%) & high-tech (+22%) output`);
        }
        case 'prison': {
          const missing = ownerCiv ? correctionsMissingUtilities(state.tiles, ownerCiv, tile) : [];
          const pCap = prisonLotCapacity(tile, getDepartmentBudgetMult(ownerCiv, 'firePolice', 'police'));
          return row(
            '🔒 Correctional Custody',
            missing.length === 0
              ? `${pCap} inmate beds · -10 LV r=4 (${ownerCiv?.correctionsReport?.inmateCount ?? 0} held city-wide)`
              : `Inactive — needs ${missing.join(' & ')}`
          );
        }
        case 'rehab_center': {
          const missing = ownerCiv ? correctionsMissingUtilities(state.tiles, ownerCiv, tile) : [];
          const rCap = rehabLotCapacity(tile, getDepartmentBudgetMult(ownerCiv, 'educationHealth', 'health'));
          return row(
            '🤝 Rehabilitation',
            missing.length === 0
              ? `${rCap} rehab beds · +4 LV r=3 (${ownerCiv?.correctionsReport?.rehabilitatedTotal ?? 0} rehabilitated)`
              : `Inactive — needs ${missing.join(' & ')}`
          );
        }
        case 'desalination_plant':
          return row('💧 Desalination', '11,000 residents capacity · immune to water contamination');
        case 'fusion_reactor':
          return row('⚛️ Fusion Core', '4,800 MW clean zero-carbon endgame power · zero meltdown risk');
        case 'fishery_cannery':
          return row('🐟 Fishery & Cannery', 'Harvests nearby fish shoals into food, Gold & preserved seafood');
        case 'vertical_farm':
          return row('🌱 Hydroponic Tower', 'High-density urban food yield with zero smog');
        case 'public_bathhouse':
          return row('🛁 Wellness Bathhouse', `Age ${tile.structureEra} bathhouse (+Health, +Happiness & Land Value)`);
        default:
          return '';
      }
    })();
    const eduSummaryText = educationInspectorText(tile, ownerCiv, (x, y) => state.tiles[y]?.[x]);
    const eduInspectorRow = eduSummaryText ? row('🎓 Education', esc(eduSummaryText)) : '';
    const telecomSignalVal =
      isTelecomBoostedCommercial(tile.structure) ||
      isTelecomBoostedTechIndustry(tile.structure) ||
      isTelecomNodeStructure(tile.structure)
        ? getTileTelecomSignal(state, tile.x, tile.y)
        : -1;
    const telecomInspectorRow =
      telecomSignalVal >= 0
        ? row(
            '📡 Signal',
            telecomSignalVal >= 40
              ? `${telecomSignalVal}% (${telecomSignalVal >= 80 ? 'Fiber strength' : 'Wireless'})`
              : `${telecomSignalVal}% (Low — add a Cell Tower or Fiber Hub)`
          )
        : '';
    const isWasteFacility =
      tile.structure === 'landfill' ||
      tile.structure === 'recycling_center' ||
      tile.structure === 'compost_yard' ||
      tile.structure === 'incinerator' ||
      tile.structure === 'plasma_gasifier';
    let wasteFleetRow = '';
    if (isWasteFacility && ownerCiv) {
      let compactors = 0;
      let dumpTrucks = 0;
      for (const u of state.units) {
        if (u.hp <= 0 || u.civId !== ownerCiv.id) continue;
        if (u.role === 'sanitation_truck') compactors++;
        else if (u.role === 'dump_truck') dumpTrucks++;
      }
      wasteFleetRow = row('🚛 Sanitation Fleet', `${compactors} Compactor${compactors === 1 ? '' : 's'} · ${dumpTrucks} Dump Truck${dumpTrucks === 1 ? '' : 's'}`);
    }
    const seaRow = isCoastalLowlandTile(state.tiles, tile)
      ? row(
          '🌊 Coastal Tide',
          isTileProtectedFromSeaLevel(state.tiles, tile)
            ? `Shielded (Seawall / Flood Dam / Canal / Quay) · Sea +${(state.seaLevelCm ?? 0).toFixed(1)} cm`
            : `Exposed lowland · Sea +${(state.seaLevelCm ?? 0).toFixed(1)} cm (${
                !isCrisisEnabled(state, 'disasters')
                  ? 'relaxed mode: flooding off'
                  : (state.seaLevelCm ?? 0) >= 60
                    ? 'King Tide flooding active!'
                    : 'build Seawall before 60 cm'
              })`
        )
      : '';
    const distNeighReport =
      district && ownerCiv?.neighborhoodReport?.districtReports
        ? ownerCiv.neighborhoodReport.districtReports.find((r) => r.districtId === district.id)
        : undefined;
    const districtTraitText =
      distNeighReport && ((distNeighReport.emergentTraits?.length ?? 0) > 0 || (distNeighReport.housingPressurePct ?? 0) > 0)
        ? `${(distNeighReport.emergentTraits ?? []).map((tr) => `${tr.icon}${tr.label}`).join(' · ')}${(distNeighReport.emergentTraits?.length ?? 0) > 0 ? ' · ' : ''}Housing Pressure ${distNeighReport.housingPressurePct ?? 0}% (Commute ×${(distNeighReport.commuterDemandMult ?? 1).toFixed(2)})`
        : '';
    const reuseDiscoverRow =
      isBuilt &&
      tile.ownerCivId === state.chosenCivId &&
      tile.buildProgress >= 100 &&
      (ownerCiv?.era ?? 1) >= 2 &&
      REUSE_SOURCES.has(tile.structure)
        ? row('🔄 Adaptive Reuse', 'Eligible — use Adapt Old Building to convert into Lofts, Gallery, or Craft Market.')
        : '';
    const summaryRows = [
      tile.ownerCivId !== state.chosenCivId ? row('Realm', esc(owner)) : '',
      districtTraitText ? row('Ward Identity', esc(districtTraitText)) : '',
      // First in the list for a bare seam and for a Coal Mine alike, so the player always finds it in the same place.
      coalSeamText ? row('Resources', esc(coalSeamText)) : '',
      oilFieldText ? row('Resources', esc(oilFieldText)) : '',
      shoalText ? row('Resources', esc(shoalText)) : '',
      coalSeamText ||
      oilFieldText ||
      shoalText ||
      tile.structure === 'coal_mine' ||
      tile.structure === 'oil_derrick' ||
      tile.structure === 'refinery' ||
      tile.structure === 'hunting_lodge'
        ? row(
            'Deposits Ledger',
            `<button type="button" class="mini-btn" data-inspector-action="open-deposits-ledger" title="Open the Resources & Deposits Ledger in City Hall">View all deposits →</button>`
          )
        : '',
      fishingText ? row('Fishing', esc(fishingText)) : '',
      huntingText ? row('Hunting', esc(huntingText)) : '',
      tile.structure === 'refinery' ? row('Refinery', esc(refineryInspectorText(isWorkingRefinery(tile)))) : '',
      deathcareInspectorRow,
      shelterInspectorRow,
      mayorStatueRow,
      packSpecialRow,
      seaRow,
      worldArchRow,
      designActionsRow,
      campusInspectorRow,
      eduInspectorRow,
      telecomInspectorRow,
      themeParkInspectorRow,
      tourismImpactRow,
      ecoInspectorRow,
      industryChainRow,
      cleanTechRows,
      reuseDiscoverRow,
      cohortInspectorRow,
      ruinsInspectorRow,
      nonRoadSurgeRow,
      isBuilt ? row('Housing / Jobs', esc(housingJobsSummary)) : '',
      isMixedLot
        ? row(
            'Mixed-Use',
            isMixedStructure
              ? 'Living above ground-floor shops & cafés cuts commute traffic.'
              : 'Builds ground-floor shops & cafés with apartments above — living above shops cuts commute traffic.'
          )
        : '',
      des ? row('Market', esc(marketRowText)) : '',
      serviceLoadRow,
      supplyInspectorRow,
      utilityRow ? row(esc(utilityRow.label), esc(utilityRow.value)) : '',
      wasteFleetRow,
      constructionInspectorRow,
      isBuilt
        ? row('Build / HP', `${Math.round(tile.buildProgress)}% · ${Math.ceil(tile.hp)}/${tile.maxHp}${esc(housingInfo)}`)
        : '',
      row('Status', esc(hazard)),
      isBuilt ? row('Services', esc(serviceSummary)) : '',
    ].join('');
    const formatTokenLabel = (raw: string): string =>
      raw.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
    const detailRows = [
      row('Terrain / Elev', `${esc(formatTokenLabel(tile.terrain))} · Lv ${tile.elevation}`),
      reliefInspectorRow,
      tile.ownerCivId === state.chosenCivId ? row('Realm', esc(owner)) : '',
      row(
        'District',
        esc(districtLabel) +
          (district
            ? ` <button type="button" class="mini-btn" data-inspector-action="district-manage" data-district-id="${district.id}" title="Make this the active district, arm the District+ brush and show its settings">Manage</button>`
            : '')
      ),
      row('Zone Layer', esc(zoneText)),
      tile.buildingRot !== undefined ? row('Orientation', `${tile.buildingRot * 90}°`) : '',
      row('Fertility / Moist', `${tile.fertility}% / ${tile.moisture}%`),
      row('Land Val / Smog', tile.elevation > 0 ? `${tile.landValue ?? 40} · ${tile.pollution ?? 0} smog` : 'Coast'),
      isBuilt
        ? row(
            'Waste / Crime / Stock',
            `${tile.wasteLoad ?? 0}🗑️ · ${tile.crimeRisk ?? 0}⚖️${isShop ? ` · ${tile.retailStock ?? 0}%📦` : ''}`
          )
        : '',
      // A coal seam or oil field, or the mine or derrick on one, is named in the main list above ("Coal seam (N)" / "Seam exhausted" / "Oil field (N)" / "Field exhausted").
      // (A fish shoal is named in the main list too, and a stray fish node on land is inert, so neither shows a raw "fish (60)" here.)
      tile.resourceNode !== 'none' && tile.resourceNode !== 'fish' && !coalSeamText && !oilFieldText
        ? row('Resources', `${tile.resourceNode} (${tile.resourceAmount})`)
        : '',
      row('Living Nearby', esc(unitSummary)),
      terrainEffectsText(state, nearbyUnits, tile) ? row('Terrain Effects', esc(terrainEffectsText(state, nearbyUnits, tile))) : '',
    ].join('');

    // The inspector re-renders on every refresh: keep the Details fold open if the player opened it.
    const detailsOpen = Boolean(ctx.inspectorEl.querySelector?.('details.insp-details')?.hasAttribute('open'));
    const inspectorHtml = `
      <div class="insp-head-row">
        <div><strong>${esc(stName)}</strong>${monumentNote} <span class="insp-coord">(${tile.x}, ${tile.y})</span></div>
      </div>
      ${tileNotes.map((n) => `<div class="insp-alert insp-alert--${n.kind}" role="status">${esc(n.text)}</div>`).join('')}
      ${actionsHtml}
      ${smartFixHtml}
      <div class="insp-grid">${summaryRows}</div>
      ${routeQueryHtml}
      ${staffingCardHtml}
      ${tourismCardHtml}
      ${transitHubBadgeHtml}
      ${curationCardHtml}
      ${surgeCardHtml}
      ${vacantHtml}
      ${diagHtml}
      ${marketHtml}
      ${roadHtml}
      <details class="hud-disclosure insp-details"${detailsOpen ? ' open' : ''}>
        <summary>Details</summary>
        <div class="insp-grid">${detailRows}</div>
      </details>
    `;
    if (inspectorHtml !== ctx.lastInspectorHtml) {
      ctx.lastInspectorHtml = inspectorHtml;
      ctx.inspectorEl.innerHTML = inspectorHtml;
      // The first upgrade button the inspector just drew becomes the strip's Upgrade.
      const upgrade = findUpgradeButton(inspectorHtml);
      if (ctx.inspectorEl.dataset) {
        ctx.inspectorEl.dataset.mirroredUpgrade = upgrade ? upgrade.action : '';
      }
      ctx.writeInspectActions(
        renderInspectActionsHtml(
          inspectActionsFor({
            tile: { x: tile.x, y: tile.y },
            smartTool: smartRec.tool,
            smartLabel: smartRec.label,
            smartRoadStyle: smartRec.roadStyle,
            hasStructure: tile.structure !== 'none',
            upgradeAction: upgrade?.action,
            upgradeLabel: upgrade?.label,
            relocate: buildRelocateAction(state, tile),
          })
        )
      );
    }
    ctx.setLastHudState(state);
    ctx.syncInspectCardNote();
}
