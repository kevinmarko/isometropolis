import type { Tile } from '../types.ts';

/** The fields listed below, read off the first copy made. */
let listedKeys: Set<string> | undefined;

/** Ordered list of all canonical `Tile` keys (hot whole-map fields first). */
export const CANONICAL_TILE_KEYS: readonly (keyof Tile)[] = [
  'structure',
  'ownerCivId',
  'elevation',
  'terrain',
  'plagueTimer',
  'powered',
  'missingUtility',
  'hasBusStop',
  'hasTourBusStop',
  'tramRouteMask',
  'historic',
  'skybridgeTo',
  'adaptedFrom',
  'pollution',
  'landValue',
  'fertility',
  'transitCoverage',
  'educationAccess',
  'zone',
  'roadConnected',
  'trafficLoad',
  'eventSurgeLoad',
  'watered',
  'fireCoverage',
  'safetyCoverage',
  'sanitationCoverage',
  'recycleCoverage',
  'designSeed',
  'designSeedSt',
  'previewSeed',
  'ordLook',
  'manualStopKind',
  'transferHub',
  'roadWithin4',
  'moisture',
  'stockout',
  'elevatedDeck',
  'tunnelTube',
  'hasRailCrossing',
  'hasSubwayStation',
  'viaductHalt',
  'waterPipe',
  'onFire',
  'blessedTimer',
  'floodTimer',
  'resourceNode',
  'resourceAmount',
  'x',
  'y',
  'buildProgress',
  'multiTileOrigin',
  'districtId',
  'wasteLoad',
  'landfillFill',
  'waterContam',
  'falloutUntil',
  'vacantSince',
  'sewered',
  'crimeRisk',
  'multiTileSize',
  'buildingRot',
  'roadStyle',
  'parkStyle',
  'plazaStyle',
  'canalStyle',
  'casinoTheme',
  'customCoaster',
  'level',
  'structureEra',
  'zoneDensity',
  'hp',
  'maxHp',
  'lavaAge',
  'variant',
  'subwayTunnel',
  'hasOverpass',
  'isTunnel',
  'retailStock',
  'breached',
  'blockaded',
  'drawbridgeOpen',
  'roadDir',
  'diagEdges',
  'curveGeom',
  'railCurveGeom',
  'bridgeKind',
  'bridgeGroupId',
  'tollFee',
  'tollRevenue',
  'roadCondition',
  'noiseLevel',
  'parkingOccupancyPct',
  'bottleneckDelaySec',
  'dirFlow',
  'hasWaterfall',
  'builtYear',
  'blightLevel',
  'ruinArtifactSeed',
  'excavated',
  'ruinKind',
  'underCanal',
  'breachedGate',
  'subwayCurveGeom',
  'subwayDiagEdges',
  'subwayLevel',
  'subwayStationRot',
  'sunkenHighway',
  'parkCapStyle',
  'hasBikeLane',
  'hasBusLane',
  'noStreetParking',
  'parkingFee',
  'hasStreetTrees',
  'hasWideSidewalks',
  'hasSoundBarriers',
  'heavyTrafficBan',
  'intersectionControl',
  'cemeteryUsed',
  'cemeteryTransferring',
  'cemeteryConsecrated',
  'hasEncampment',
  'reservoirDepth',
  'reservoirWaterY',
  'reservoirDamKey',
];

/**
 * Returns a plain `Object.prototype` copy of `t` with every canonical `Tile` field in fixed order
 * plus any unknown extra own keys. Safe for both plain `Tile` objects and `SoaTile` instances
 * (where `{ ...t }` would drop enumerable prototype getters).
 */
export function copyTilePlain(t: Tile): Tile {
  return withCanonicalTileShape(t);
}

/**
 * Returns all enumerable tile field names (canonical fields plus any unknown legacy own keys).
 * Works identically on plain `Tile` objects and `SoaTile` instances.
 */
export function getTileKeys(t: Tile): string[] {
  const known = (listedKeys ??= new Set(CANONICAL_TILE_KEYS as readonly string[]));
  const out = (CANONICAL_TILE_KEYS as readonly string[]).slice();
  const own = Object.keys(t);
  for (let i = 0; i < own.length; i++) {
    const k = own[i];
    if (!known.has(k) && !(k in Object.prototype)) out.push(k);
  }
  return out;
}

/**
 * Returns a copy of `t` that declares every `Tile` field up front, in one fixed order.
 *
 * Why: the sim adds optional fields (`wasteLoad`, `roadStyle`, `districtId`, ...) to tiles lazily and in
 * different orders, so a late-game map ends up with 20+ hidden classes. That makes the property loads in
 * the whole-map loops (`evaluateCitySystems`, the civ tick, site searches) megamorphic and several times
 * slower. With all fields declared at creation every tile shares one shape.
 *
 * The fields read by the whole-map passes come first, so a pass touches a few adjacent cache lines of
 * each tile instead of the whole ~560-byte object. A whole-map pass is bound by memory latency (the
 * tiles do not fit in any cache), so each further line a pass touches per tile costs about as much as the
 * work it does. The first fields are the ones read for every tile, including empty unowned land: the
 * ownership / terrain tests every pass starts with; the derived fields the city-systems passes reset and
 * compare (`renderUtilityCode` in citySystems.ts); then the natural-tile fields stepElementsTick reads.
 * `x` / `y` and `buildProgress` (often a boxed double, see citySystems.ts) are only read for built tiles.
 * Changing this order changes nothing but speed (key order shows only in `Object.keys` and JSON text,
 * which nothing compares; the compact save does not use it).
 *
 * Behaviour is unchanged: a field the sim has not set yet is `undefined`, exactly as when it was missing
 * (`??` defaults, truthiness checks and JSON output are all the same). Used for new maps (`createWorldMap`)
 * and for tiles restored from a save (`WorldState.restoreFromSnapshot`).
 */
export function withCanonicalTileShape(t: Tile): Tile {
  const out: Tile = {
    structure: t.structure,
    ownerCivId: t.ownerCivId,
    elevation: t.elevation,
    terrain: t.terrain,
    plagueTimer: t.plagueTimer,
    powered: t.powered,
    missingUtility: t.missingUtility,
    hasBusStop: t.hasBusStop,
    hasTourBusStop: t.hasTourBusStop,
    tramRouteMask: t.tramRouteMask,
    historic: t.historic,
    skybridgeTo: t.skybridgeTo,
    adaptedFrom: t.adaptedFrom,
    pollution: t.pollution,
    landValue: t.landValue,
    fertility: t.fertility,
    transitCoverage: t.transitCoverage,
    educationAccess: t.educationAccess,
    zone: t.zone,
    roadConnected: t.roadConnected,
    trafficLoad: t.trafficLoad,
    eventSurgeLoad: t.eventSurgeLoad,
    watered: t.watered,
    fireCoverage: t.fireCoverage,
    safetyCoverage: t.safetyCoverage,
    sanitationCoverage: t.sanitationCoverage,
    recycleCoverage: t.recycleCoverage,
    designSeed: t.designSeed,
    designSeedSt: t.designSeedSt,
    previewSeed: t.previewSeed,
    ordLook: t.ordLook,
    manualStopKind: t.manualStopKind,
    transferHub: t.transferHub,
    roadWithin4: t.roadWithin4,
    moisture: t.moisture,
    stockout: t.stockout,
    elevatedDeck: t.elevatedDeck,
    tunnelTube: t.tunnelTube,
    hasRailCrossing: t.hasRailCrossing,
    hasSubwayStation: t.hasSubwayStation,
    viaductHalt: t.viaductHalt,
    waterPipe: t.waterPipe,
    onFire: t.onFire,
    blessedTimer: t.blessedTimer,
    floodTimer: t.floodTimer,
    resourceNode: t.resourceNode,
    resourceAmount: t.resourceAmount,
    x: t.x,
    y: t.y,
    buildProgress: t.buildProgress,
    multiTileOrigin: t.multiTileOrigin,
    districtId: t.districtId,
    wasteLoad: t.wasteLoad,
    landfillFill: t.landfillFill,
    waterContam: t.waterContam,
    falloutUntil: t.falloutUntil,
    vacantSince: t.vacantSince,
    sewered: t.sewered,
    crimeRisk: t.crimeRisk,
    multiTileSize: t.multiTileSize,
    buildingRot: t.buildingRot,
    roadStyle: t.roadStyle,
    parkStyle: t.parkStyle,
    plazaStyle: t.plazaStyle,
    canalStyle: t.canalStyle,
    casinoTheme: t.casinoTheme,
    customCoaster: t.customCoaster,
    level: t.level,
    structureEra: t.structureEra,
    zoneDensity: t.zoneDensity,
    hp: t.hp,
    maxHp: t.maxHp,
    lavaAge: t.lavaAge,
    variant: t.variant,
    subwayTunnel: t.subwayTunnel,
    hasOverpass: t.hasOverpass,
    isTunnel: t.isTunnel,
    retailStock: t.retailStock,
    breached: t.breached,
    blockaded: t.blockaded,
    drawbridgeOpen: t.drawbridgeOpen,
    roadDir: t.roadDir,
    diagEdges: t.diagEdges,
    curveGeom: t.curveGeom,
    railCurveGeom: t.railCurveGeom,
    bridgeKind: t.bridgeKind,
    bridgeGroupId: t.bridgeGroupId,
    tollFee: t.tollFee,
    tollRevenue: t.tollRevenue,
    roadCondition: t.roadCondition,
    noiseLevel: t.noiseLevel,
    parkingOccupancyPct: t.parkingOccupancyPct,
    bottleneckDelaySec: t.bottleneckDelaySec,
    dirFlow: t.dirFlow,
    hasWaterfall: t.hasWaterfall,
    builtYear: t.builtYear,
    blightLevel: t.blightLevel,
    ruinArtifactSeed: t.ruinArtifactSeed,
    excavated: t.excavated,
    ruinKind: t.ruinKind,
    underCanal: t.underCanal,
    breachedGate: t.breachedGate,
    subwayCurveGeom: t.subwayCurveGeom,
    subwayDiagEdges: t.subwayDiagEdges,
    subwayLevel: t.subwayLevel,
    subwayStationRot: t.subwayStationRot,
    sunkenHighway: t.sunkenHighway,
    parkCapStyle: t.parkCapStyle,
    hasBikeLane: t.hasBikeLane,
    hasBusLane: t.hasBusLane,
    noStreetParking: t.noStreetParking,
    parkingFee: t.parkingFee,
    hasStreetTrees: t.hasStreetTrees,
    hasWideSidewalks: t.hasWideSidewalks,
    hasSoundBarriers: t.hasSoundBarriers,
    heavyTrafficBan: t.heavyTrafficBan,
    intersectionControl: t.intersectionControl,
    cemeteryUsed: t.cemeteryUsed,
    cemeteryTransferring: t.cemeteryTransferring,
    cemeteryConsecrated: t.cemeteryConsecrated,
    hasEncampment: t.hasEncampment,
    reservoirDepth: t.reservoirDepth,
    reservoirWaterY: t.reservoirWaterY,
    reservoirDamKey: t.reservoirDamKey,
  } satisfies Record<keyof Tile, unknown>; // compile error if a new Tile field is missing from this list
  // Keep any field the list above does not know (e.g. from an old save), after the shared ones. The Set answers for
  // the listed fields, which is nearly every key of every tile: probing the big object itself is several times slower,
  // and this runs 65k times per map load. `k in dst` still decides for the rest (it also skips `__proto__` & co.).
  const known = (listedKeys ??= new Set(Object.keys(out)));
  const src = t as unknown as Record<string, unknown>;
  const dst = out as unknown as Record<string, unknown>;
  for (const k in src) if (!known.has(k) && !(k in dst)) dst[k] = src[k];
  return out;
}
