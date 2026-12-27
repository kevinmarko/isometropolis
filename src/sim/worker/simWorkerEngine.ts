/**
 * Pure worker-side macro tick engine (no `window`, `document`, or Web Worker global deps).
 *
 * Maintains a `WorldState` mirror, executes `stepWorldTick()` synchronously off the main thread,
 * diffs only cold tile fields against a shadow snapshot, exports the 40 hot typed-array columns
 * via `TileStore.exportBuffers()` as transferables, and returns a compact `SimWorldPatch`.
 */
import { MAP_SIZE, type Tile, type UnitAgent } from '../../types.ts';
import { WorldState } from '../engine.ts';
import { COLD_TILE_KEYS, TileStore } from '../tileStore.ts';
import type {
  ColdTileDelta,
  SimWorkerInMessage,
  SimWorkerOutMessage,
  SimWorkerTickMessage,
  SimWorldPatch,
  UnitHpPatch,
} from './simProtocol.ts';

export interface SimWorkerDispatchOutcome {
  message: SimWorkerOutMessage;
  transfer: ArrayBuffer[];
}

const COLD_KEY_LIST = COLD_TILE_KEYS as readonly string[];
const COLD_KEY_COUNT = COLD_KEY_LIST.length;

function coldValuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function cloneColdVal(v: unknown): unknown {
  if (v === null || typeof v !== 'object') return v;
  return JSON.parse(JSON.stringify(v));
}

function snapshotWorldPatch(w: WorldState): SimWorldPatch {
  const priv = w as unknown as { entityIdCounter: number; chronicleIdCounter: number };
  return {
    totalTicks: w.totalTicks,
    year: w.year,
    month: w.month,
    season: w.season,
    calendarTick: w.calendarTick,
    paceYear: w.paceYear,
    paceMonth: w.paceMonth,
    paceMonthTick: w.paceMonthTick,
    faith: w.faith,
    maxFaith: w.maxFaith,
    dayTime: w.dayTime,
    autoCycleDay: w.autoCycleDay,
    ordLookStamped: w.ordLookStamped,
    railTopologyVersion: w.railTopologyVersion,
    transitLinesVersion: w.transitLinesVersion,
    aerialLinesVersion: w.aerialLinesVersion,
    structureDirtyVersion: w.structureDirtyVersion,
    roadOrWaterDirtyVersion: w.roadOrWaterDirtyVersion,
    entityIdCounter: priv.entityIdCounter,
    chronicleIdCounter: priv.chronicleIdCounter,
    civs: w.civs,
    districts: w.districts,
    transitLines: w.transitLines,
    aerialLines: w.aerialLines,
    borderConnections: w.borderConnections,
    incidents: w.incidents,
    events: w.events,
    disasterLosses: w.disasterLosses,
    reliefDeployments: w.reliefDeployments,
    miracleHighlights: w.miracleHighlights,
    chronicle: w.chronicle,
    tradeRoutes: w.tradeRoutes,
    relics: w.relics,
    invasions: w.invasions,
    worldTension: w.worldTension,
    pendingScoutAlert: w.pendingScoutAlert,
    lastScoutResolvedTick: w.lastScoutResolvedTick,
    lastInvasionEndTick: w.lastInvasionEndTick,
    macroCycle: w.macroCycle,
    victory: w.victory,
    pendingDilemmas: w.pendingDilemmas,
    activeDilemma: w.activeDilemma,
    resolvedDilemmaIds: w.resolvedDilemmaIds,
    rivalNews: w.rivalNews,
    milestoneNotices: w.milestoneNotices,
    serviceCapacityPhaseInStartTick: w.serviceCapacityPhaseInStartTick,
    pendingPetition: w.pendingPetition,
    pendingPeaceOffer: w.pendingPeaceOffer,
    pendingWarNews: w.pendingWarNews,
    activeScenario: w.activeScenario,
    activeRegionalBid: w.activeRegionalBid,
    activeDisaster: w.activeDisaster,
    lastDisasterEndTick: w.lastDisasterEndTick,
    activeRegionalMegaproject: w.activeRegionalMegaproject,
    completedRegionalMegaprojects: w.completedRegionalMegaprojects,
    activeCivicSpectacle: w.activeCivicSpectacle,
    completedCivicSpectacles: w.completedCivicSpectacles,
    newsFeed: w.newsFeed,
    cityHistory: w.cityHistory,
    cityArcs: w.cityArcs,
    jointProjects: w.jointProjects,
    deityAspect: w.deityAspect,
    deityPerkTier: w.deityPerkTier,
    festivalTimer: w.festivalTimer,
    festivalCooldown: w.festivalCooldown,
    history: w.history,
    yearLedger: w.yearLedger,
    yearEvents: w.yearEvents,
    timelapseFrames: w.timelapseFrames,
    seaLevelCm: w.seaLevelCm,
    seaLevelReport: w.seaLevelReport,
    citizenFeed: w.citizenFeed,
    weather: w.weather,
    playerClearedUntil: Array.from(w.playerClearedUntil.entries()),
    odFlowIndex: Array.from(w.odFlowIndex.entries()),
    commuteStatsByCiv: Array.from(w.commuteStatsByCiv.entries()),
    roadVolumeVeh: w.roadVolumeVeh ? w.roadVolumeVeh.slice() : undefined,
    roadVolumeVehDeck: w.roadVolumeVehDeck ? w.roadVolumeVehDeck.slice() : undefined,
    roadVcRatio: w.roadVcRatio ? w.roadVcRatio.slice() : undefined,
    roadVolumeByPurpose: w.roadVolumeByPurpose
      ? w.roadVolumeByPurpose.map((a) => a.slice())
      : undefined,
  };
}

export function applySimWorldPatch(target: WorldState, patch: SimWorldPatch): void {
  const priv = target as unknown as { entityIdCounter: number; chronicleIdCounter: number };
  target.totalTicks = patch.totalTicks;
  target.year = patch.year;
  target.month = patch.month;
  target.season = patch.season;
  target.calendarTick = patch.calendarTick;
  target.paceYear = patch.paceYear;
  target.paceMonth = patch.paceMonth;
  target.paceMonthTick = patch.paceMonthTick;
  target.faith = patch.faith;
  target.maxFaith = patch.maxFaith;
  target.dayTime = patch.dayTime;
  target.autoCycleDay = patch.autoCycleDay;
  target.ordLookStamped = patch.ordLookStamped;
  target.railTopologyVersion = patch.railTopologyVersion;
  target.transitLinesVersion = patch.transitLinesVersion;
  target.aerialLinesVersion = patch.aerialLinesVersion;
  target.structureDirtyVersion = patch.structureDirtyVersion;
  target.roadOrWaterDirtyVersion = patch.roadOrWaterDirtyVersion;
  priv.entityIdCounter = patch.entityIdCounter;
  priv.chronicleIdCounter = patch.chronicleIdCounter;
  target.civs = patch.civs;
  target.districts = patch.districts;
  target.transitLines = patch.transitLines;
  target.aerialLines = patch.aerialLines;
  target.borderConnections = patch.borderConnections;
  target.incidents = patch.incidents;
  target.events = patch.events;
  target.disasterLosses = patch.disasterLosses;
  target.reliefDeployments = patch.reliefDeployments;
  target.miracleHighlights = patch.miracleHighlights;
  target.chronicle = patch.chronicle;
  target.tradeRoutes = patch.tradeRoutes;
  target.relics = patch.relics;
  target.invasions = patch.invasions;
  target.worldTension = patch.worldTension;
  target.pendingScoutAlert = patch.pendingScoutAlert;
  target.lastScoutResolvedTick = patch.lastScoutResolvedTick;
  target.lastInvasionEndTick = patch.lastInvasionEndTick;
  target.macroCycle = patch.macroCycle;
  target.victory = patch.victory;
  target.pendingDilemmas = patch.pendingDilemmas;
  target.activeDilemma = patch.activeDilemma;
  target.resolvedDilemmaIds = patch.resolvedDilemmaIds;
  target.rivalNews = patch.rivalNews;
  target.milestoneNotices = patch.milestoneNotices;
  target.serviceCapacityPhaseInStartTick = patch.serviceCapacityPhaseInStartTick;
  target.pendingPetition = patch.pendingPetition;
  target.pendingPeaceOffer = patch.pendingPeaceOffer;
  target.pendingWarNews = patch.pendingWarNews;
  target.activeScenario = patch.activeScenario;
  target.activeRegionalBid = patch.activeRegionalBid;
  target.activeDisaster = patch.activeDisaster;
  target.lastDisasterEndTick = patch.lastDisasterEndTick;
  target.activeRegionalMegaproject = patch.activeRegionalMegaproject;
  target.completedRegionalMegaprojects = patch.completedRegionalMegaprojects;
  target.activeCivicSpectacle = patch.activeCivicSpectacle;
  target.completedCivicSpectacles = patch.completedCivicSpectacles;
  target.newsFeed = patch.newsFeed;
  target.cityHistory = patch.cityHistory;
  target.cityArcs = patch.cityArcs;
  target.jointProjects = patch.jointProjects;
  target.deityAspect = patch.deityAspect;
  target.deityPerkTier = patch.deityPerkTier;
  target.festivalTimer = patch.festivalTimer;
  target.festivalCooldown = patch.festivalCooldown;
  target.history = patch.history;
  target.yearLedger = patch.yearLedger;
  target.yearEvents = patch.yearEvents;
  target.timelapseFrames = patch.timelapseFrames;
  target.seaLevelCm = patch.seaLevelCm;
  target.seaLevelReport = patch.seaLevelReport;
  target.citizenFeed = patch.citizenFeed;
  target.weather = patch.weather;
  target.playerClearedUntil = new Map(patch.playerClearedUntil);
  target.odFlowIndex = new Map(patch.odFlowIndex);
  target.commuteStatsByCiv = new Map(patch.commuteStatsByCiv);
  target.roadVolumeVeh = patch.roadVolumeVeh;
  target.roadVolumeVehDeck = patch.roadVolumeVehDeck;
  target.roadVcRatio = patch.roadVcRatio;
  target.roadVolumeByPurpose = patch.roadVolumeByPurpose;
}

export class SimWorkerEngine {
  private mirror: WorldState | null = null;
  private generation = -1;
  private prevStore = new TileStore(MAP_SIZE, MAP_SIZE);
  private curStore = new TileStore(MAP_SIZE, MAP_SIZE);
  /** Flat shadow of cold tile field values (`MAP_SIZE * MAP_SIZE * COLD_KEY_COUNT`). */
  private coldShadow: unknown[] = [];

  public handleMessage(msg: SimWorkerInMessage): SimWorkerDispatchOutcome | null {
    if (msg.type === 'init') {
      this.handleInit(msg.generation, msg.worldJson);
      return null;
    }
    return this.handleTick(msg);
  }

  private handleInit(generation: number, worldJson: string): void {
    this.generation = generation;
    const mirror = WorldState.deserialize(worldJson);
    this.mirror = mirror;
    this.prevStore.syncFromGrid(mirror.tiles);
    this.captureColdShadow(mirror.tiles);
  }

  private captureColdShadow(tiles: Tile[][]): void {
    const h = tiles.length;
    const w = h > 0 ? tiles[0].length : 0;
    const shadow = new Array<unknown>(h * w * COLD_KEY_COUNT);
    for (let y = 0; y < h; y++) {
      const row = tiles[y];
      for (let x = 0; x < w; x++) {
        const t = row[x] as unknown as Record<string, unknown>;
        const base = (y * w + x) * COLD_KEY_COUNT;
        for (let k = 0; k < COLD_KEY_COUNT; k++) {
          shadow[base + k] = cloneColdVal(t[COLD_KEY_LIST[k]]);
        }
      }
    }
    this.coldShadow = shadow;
  }

  private diffColdTiles(tiles: Tile[][]): ColdTileDelta[] {
    const h = tiles.length;
    const w = h > 0 ? tiles[0].length : 0;
    const shadow = this.coldShadow;
    const deltas: ColdTileDelta[] = [];
    for (let y = 0; y < h; y++) {
      const row = tiles[y];
      for (let x = 0; x < w; x++) {
        const t = row[x] as unknown as Record<string, unknown>;
        const idx = y * MAP_SIZE + x;
        const base = (y * w + x) * COLD_KEY_COUNT;
        let patch: Record<string, unknown> | null = null;
        for (let k = 0; k < COLD_KEY_COUNT; k++) {
          const key = COLD_KEY_LIST[k];
          const cur = t[key];
          const prev = shadow[base + k];
          if (!coldValuesEqual(cur, prev)) {
            const cloned = cloneColdVal(cur);
            shadow[base + k] = cloned;
            (patch ??= {})[key] = cloned;
          }
        }
        if (patch) deltas.push({ idx, patch });
      }
    }
    return deltas;
  }

  private handleTick(msg: SimWorkerTickMessage): SimWorkerDispatchOutcome {
    const mirror = this.mirror;
    if (!mirror || msg.generation !== this.generation) {
      return {
        message: {
          type: 'error',
          jobId: msg.jobId,
          generation: msg.generation,
          message: !mirror ? 'sim worker not initialized' : 'stale generation',
        },
        transfer: [],
      };
    }

    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      mirror.dayTime = msg.dayTime;
      mirror.autoCycleDay = msg.autoCycleDay;
      if (msg.unitStates && msg.unitStates.length > 0) {
        const byId = new Map<number, UnitAgent>();
        for (let i = 0; i < mirror.units.length; i++) {
          byId.set(mirror.units[i].id, mirror.units[i]);
        }
        for (let i = 0; i < msg.unitStates.length; i++) {
          const s = msg.unitStates[i];
          const u = byId.get(s.id);
          if (!u) continue;
          u.x = s.x;
          u.y = s.y;
          u.tx = s.tx;
          u.ty = s.ty;
          u.hp = s.hp;
          u.state = s.state;
          u.stateTimer = s.stateTimer;
          u.cooldown = s.cooldown;
        }
      }

      const prevUnitMeta = new Map<number, { hp: number; maxHp: number; era: UnitAgent['era']; attack: number }>();
      for (let i = 0; i < mirror.units.length; i++) {
        const u = mirror.units[i];
        prevUnitMeta.set(u.id, { hp: u.hp, maxHp: u.maxHp, era: u.era, attack: u.attack });
      }
      const prevEffectsLen = mirror.effects.length;
      const prevFullVer = mirror.renderFullDirtyVersion;
      const prevDirtyLen = mirror.dirtyTileCoords.length;
      const prevDirtyBase = mirror.dirtyTileSeqBase;

      const { eraAdvanced } = mirror.stepWorldTick();

      this.curStore.syncFromGrid(mirror.tiles);
      const changedSoaIndices = this.curStore.diffChangedIndices(this.prevStore);
      const { snapshot: soaBuffers, transfer } = this.curStore.exportBuffers();
      transfer.push(changedSoaIndices.buffer as ArrayBuffer);
      // Swap double-buffered stores for next tick's diff baseline
      const tmp = this.prevStore;
      this.prevStore = this.curStore;
      this.curStore = tmp;
      const coldTileDeltas = this.diffColdTiles(mirror.tiles);

      // Compute dirty tile coordinates emitted by this tick
      const dirtyOverflow =
        mirror.dirtyTileOverflow ||
        mirror.renderFullDirtyVersion !== prevFullVer ||
        mirror.dirtyTileSeqBase !== prevDirtyBase;
      const dirtyTileCoords = dirtyOverflow
        ? []
        : mirror.dirtyTileCoords.slice(prevDirtyLen);
      mirror.trimRenderDirtyTiles();

      // Unit diffs (preserve main-thread smooth positions of surviving units)
      const unitsAdded: UnitAgent[] = [];
      const unitHpPatches: UnitHpPatch[] = [];
      const survivingIds = new Set<number>();
      for (let i = 0; i < mirror.units.length; i++) {
        const u = mirror.units[i];
        survivingIds.add(u.id);
        const prev = prevUnitMeta.get(u.id);
        if (!prev) {
          unitsAdded.push(u);
        } else if (u.hp !== prev.hp || u.maxHp !== prev.maxHp || u.era !== prev.era || u.attack !== prev.attack) {
          unitHpPatches.push({ id: u.id, hp: u.hp, maxHp: u.maxHp, era: u.era, attack: u.attack });
        }
      }
      const unitsRemovedIds: number[] = [];
      for (const id of prevUnitMeta.keys()) {
        if (!survivingIds.has(id)) unitsRemovedIds.push(id);
      }

      const effectsAdded =
        mirror.effects.length > prevEffectsLen
          ? mirror.effects.slice(prevEffectsLen)
          : [];

      const worldPatch = snapshotWorldPatch(mirror);
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

      return {
        message: {
          type: 'tickResult',
          jobId: msg.jobId,
          generation: msg.generation,
          eraAdvanced,
          workerMs: t1 - t0,
          soaBuffers,
          changedSoaIndices,
          coldTileDeltas,
          dirtyTileCoords,
          dirtyTileOverflow: dirtyOverflow,
          worldPatch,
          unitsAdded,
          unitsRemovedIds,
          unitHpPatches,
          effectsAdded,
        },
        transfer,
      };
    } catch (err) {
      return {
        message: {
          type: 'error',
          jobId: msg.jobId,
          generation: msg.generation,
          message: err instanceof Error ? err.message : String(err),
        },
        transfer: [],
      };
    }
  }
}
