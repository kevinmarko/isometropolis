/**
 * Message protocol for off-main-thread macro tick execution (`src/sim/worker/`).
 *
 * Uses `TileStore.exportBuffers()` transferable `ArrayBuffer`s for the 40 hot typed-array tile
 * columns and sparse `ColdTileDelta[]` for the few cold fields modified in a tick.
 */
import type {
  ActiveCivicSpectacle,
  ActiveRegionalBid,
  ActiveScenarioState,
  AdvisorPetition,
  AerialTransitLine,
  BorderEdgeConnection,
  ChronicleEntry,
  CitizenPost,
  CityDistrict,
  CityEvent,
  CityIncident,
  Civilization,
  CommuteStats,
  CompletedCivicSpectacleRecord,
  CompletedMegaprojectRecord,
  DeityAspectId,
  DisasterLossRecord,
  HistorySample,
  InvasionEvent,
  MacroCycleState,
  MilestoneNotice,
  MiracleHighlight,
  NewsHeadline,
  PeaceOffer,
  RegionalMegaproject,
  ScoutWarningAlert,
  SeaLevelReport,
  Season,
  SimulatedOdFlow,
  TelegraphedDisaster,
  TemporaryReliefDeployment,
  TimelapseFrame,
  TradeRoute,
  TransitLine,
  UnitAgent,
  VictoryRecord,
  VisualEffect,
  WarNewsEvents,
  WarRelicState,
  WeatherCell,
  WorldTensionReport,
  YearEvent,
  YearRecord,
  CivicDilemma,
} from '../../types.ts';
import type { TileStoreTransferSnapshot } from '../tileStore.ts';
import type { CityArcsStore } from '../arcs/index.ts';
import type { CityHistoryLog } from '../history.ts';
import type { JointProject } from '../diplomacy/jointProjects.ts';
import type { RivalNewsState } from '../rivalNews.ts';

export interface ColdTileDelta {
  /** Packed index `y * MAP_SIZE + x`. */
  idx: number;
  /** Changed cold field entries (`undefined` clears the field). */
  patch: Record<string, unknown>;
}

export interface UnitStateSync {
  id: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  hp: number;
  state: UnitAgent['state'];
  stateTimer: number;
  cooldown: number;
}

export interface UnitHpPatch {
  id: number;
  hp: number;
  maxHp: number;
  era: UnitAgent['era'];
  attack: number;
}

export interface SimWorldPatch {
  totalTicks: number;
  year: number;
  month: number;
  season: Season;
  calendarTick: number;
  paceYear: number;
  paceMonth: number;
  paceMonthTick: number;
  faith: number;
  maxFaith: number;
  dayTime: number;
  autoCycleDay: boolean;
  ordLookStamped: boolean;
  railTopologyVersion: number;
  transitLinesVersion: number;
  aerialLinesVersion: number;
  structureDirtyVersion: number;
  roadOrWaterDirtyVersion: number;
  entityIdCounter: number;
  chronicleIdCounter: number;
  civs: Civilization[];
  districts: CityDistrict[];
  transitLines: TransitLine[];
  aerialLines: AerialTransitLine[];
  borderConnections: BorderEdgeConnection[];
  incidents: CityIncident[];
  events: CityEvent[];
  disasterLosses: DisasterLossRecord[];
  reliefDeployments: TemporaryReliefDeployment[];
  miracleHighlights: MiracleHighlight[];
  chronicle: ChronicleEntry[];
  tradeRoutes: TradeRoute[];
  relics: WarRelicState[];
  invasions: InvasionEvent[];
  worldTension: WorldTensionReport | undefined;
  pendingScoutAlert: ScoutWarningAlert | null;
  lastScoutResolvedTick: number | undefined;
  lastInvasionEndTick: number | undefined;
  macroCycle: MacroCycleState;
  victory: VictoryRecord | null;
  pendingDilemmas: CivicDilemma[];
  activeDilemma: CivicDilemma | null;
  resolvedDilemmaIds: string[];
  rivalNews: RivalNewsState | undefined;
  milestoneNotices: MilestoneNotice[];
  serviceCapacityPhaseInStartTick: number | undefined;
  pendingPetition: AdvisorPetition | null;
  pendingPeaceOffer: PeaceOffer | null;
  pendingWarNews: WarNewsEvents | undefined;
  activeScenario: ActiveScenarioState | null;
  activeRegionalBid: ActiveRegionalBid | null;
  activeDisaster: TelegraphedDisaster | null;
  lastDisasterEndTick: number | undefined;
  activeRegionalMegaproject: RegionalMegaproject | null;
  completedRegionalMegaprojects: CompletedMegaprojectRecord[];
  activeCivicSpectacle: ActiveCivicSpectacle | null;
  completedCivicSpectacles: CompletedCivicSpectacleRecord[];
  newsFeed: NewsHeadline[];
  cityHistory: CityHistoryLog;
  cityArcs: CityArcsStore;
  jointProjects: JointProject[];
  deityAspect: DeityAspectId | null;
  deityPerkTier: number;
  festivalTimer: number;
  festivalCooldown: number;
  history: HistorySample[];
  yearLedger: YearRecord[];
  yearEvents: YearEvent[];
  timelapseFrames: TimelapseFrame[];
  seaLevelCm: number;
  seaLevelReport: SeaLevelReport | undefined;
  citizenFeed: CitizenPost[] | undefined;
  weather: WeatherCell[];
  playerClearedUntil: Array<[number, number]>;
  odFlowIndex: Array<[string, SimulatedOdFlow[]]>;
  commuteStatsByCiv: Array<[number, CommuteStats]>;
  roadVolumeVeh?: Float32Array;
  roadVolumeVehDeck?: Float32Array;
  roadVcRatio?: Float32Array;
  roadVolumeByPurpose?: Float32Array[];
}

export interface SimWorkerInitMessage {
  type: 'init';
  generation: number;
  worldJson: string;
}

export interface SimWorkerTickMessage {
  type: 'tick';
  jobId: number;
  generation: number;
  dayTime: number;
  autoCycleDay: boolean;
  unitStates?: UnitStateSync[];
}

export type SimWorkerInMessage = SimWorkerInitMessage | SimWorkerTickMessage;

export interface SimWorkerTickResultMessage {
  type: 'tickResult';
  jobId: number;
  generation: number;
  eraAdvanced: boolean;
  workerMs: number;
  soaBuffers: TileStoreTransferSnapshot;
  /** Packed tile indices (`y * MAP_SIZE + x`) where at least one of the 40 hot SoA columns changed. */
  changedSoaIndices: Uint32Array;
  coldTileDeltas: ColdTileDelta[];
  dirtyTileCoords: number[];
  dirtyTileOverflow: boolean;
  worldPatch: SimWorldPatch;
  unitsAdded: UnitAgent[];
  unitsRemovedIds: number[];
  unitHpPatches: UnitHpPatch[];
  effectsAdded: VisualEffect[];
}

export interface SimWorkerErrorMessage {
  type: 'error';
  jobId: number;
  generation: number;
  message: string;
}

export type SimWorkerOutMessage = SimWorkerTickResultMessage | SimWorkerErrorMessage;
