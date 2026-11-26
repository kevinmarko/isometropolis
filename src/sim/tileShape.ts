import type { Tile } from '../types.ts';

/**
 * Returns a copy of `t` that declares every `Tile` field up front, in one fixed order.
 *
 * Why: the sim adds optional fields (`wasteLoad`, `roadStyle`, `districtId`, ...) to tiles lazily and in
 * different orders, so a late-game map ends up with 20+ hidden classes. That makes the property loads in
 * the whole-map loops (`evaluateCitySystems`, the civ tick, site searches) megamorphic and several times
 * slower. With all fields declared at creation every tile shares one shape.
 *
 * The fields read by the whole-map passes come first, so a pass touches a few adjacent cache lines of
 * each tile instead of the whole ~560-byte object.
 *
 * Behaviour is unchanged: a field the sim has not set yet is `undefined`, exactly as when it was missing
 * (`??` defaults, truthiness checks and JSON output are all the same). Used for new maps (`createWorldMap`)
 * and for tiles restored from a save (`WorldState.restoreFromSnapshot`).
 */
export function withCanonicalTileShape(t: Tile): Tile {
  const out: Tile = {
    x: t.x,
    y: t.y,
    structure: t.structure,
    ownerCivId: t.ownerCivId,
    elevation: t.elevation,
    terrain: t.terrain,
    zone: t.zone,
    buildProgress: t.buildProgress,
    plagueTimer: t.plagueTimer,
    onFire: t.onFire,
    moisture: t.moisture,
    roadConnected: t.roadConnected,
    powered: t.powered,
    watered: t.watered,
    missingUtility: t.missingUtility,
    stockout: t.stockout,
    trafficLoad: t.trafficLoad,
    transitCoverage: t.transitCoverage,
    tramRouteMask: t.tramRouteMask,
    educationAccess: t.educationAccess,
    fireCoverage: t.fireCoverage,
    safetyCoverage: t.safetyCoverage,
    sanitationCoverage: t.sanitationCoverage,
    hasBusStop: t.hasBusStop,
    transferHub: t.transferHub,
    roadWithin4: t.roadWithin4,
    manualStopKind: t.manualStopKind,
    hasSubwayStation: t.hasSubwayStation,
    waterPipe: t.waterPipe,
    multiTileOrigin: t.multiTileOrigin,
    elevatedDeck: t.elevatedDeck,
    tunnelTube: t.tunnelTube,
    historic: t.historic,
    pollution: t.pollution,
    landValue: t.landValue,
    fertility: t.fertility,
    districtId: t.districtId,
    wasteLoad: t.wasteLoad,
    crimeRisk: t.crimeRisk,
    multiTileSize: t.multiTileSize,
    roadStyle: t.roadStyle,
    level: t.level,
    structureEra: t.structureEra,
    blessedTimer: t.blessedTimer,
    resourceNode: t.resourceNode,
    resourceAmount: t.resourceAmount,
    zoneDensity: t.zoneDensity,
    hp: t.hp,
    maxHp: t.maxHp,
    lavaAge: t.lavaAge,
    variant: t.variant,
    subwayTunnel: t.subwayTunnel,
    hasRailCrossing: t.hasRailCrossing,
    hasOverpass: t.hasOverpass,
    isTunnel: t.isTunnel,
    retailStock: t.retailStock,
    breached: t.breached,
    blockaded: t.blockaded,
    drawbridgeOpen: t.drawbridgeOpen,
    roadDir: t.roadDir,
    diagEdges: t.diagEdges,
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
    floodTimer: t.floodTimer,
  } satisfies Record<keyof Tile, unknown>; // compile error if a new Tile field is missing from this list
  // Keep any field the list above does not know (e.g. from an old save), after the shared ones.
  const src = t as unknown as Record<string, unknown>;
  const dst = out as unknown as Record<string, unknown>;
  for (const k in src) if (!(k in dst)) dst[k] = src[k];
  return out;
}
