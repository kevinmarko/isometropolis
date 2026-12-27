import { describe, expect, it } from 'vitest';
import {
  LOT_DESIGN_COST,
  PACKED_RESOURCE_BYTE,
  PACKED_RESOURCE_SHIFT,
  PACKED_TILE_BYTES,
  WorldState,
  type DirtyTileKind,
  type ToolApplyOutcome,
  type WorldOptions,
} from '../sim/engine.ts';

/** Exact top-level JSON key order of WorldState.serialize() — must stay byte-identical across refactors. */
const EXPECTED_SERIALIZE_KEYS: readonly string[] = [
  'version',
  'schemaRevision',
  'tileEncoding',
  'mapSize',
  'packedTiles',
  'tileExtras',
  'worldName',
  'climate',
  'mapPreset',
  'year',
  'month',
  'totalTicks',
  'yearLengthTicks',
  'calendarTick',
  'worldSeed',
  'paceYear',
  'paceMonth',
  'paceMonthTick',
  'faith',
  'maxFaith',
  'infiniteMana',
  'dayTime',
  'autoCycleDay',
  'chosenCivId',
  'activeZoneDensity',
  'activeRoadStyle',
  'activeMusterRole',
  'autoZoneGridRoads',
  'roadAutoZone',
  'activeBridgeKind',
  'autoApproveTunnels',
  'civs',
  'units',
  'weather',
  'tradeRoutes',
  'districts',
  'transitLines',
  'aerialLines',
  'activeDistrictId',
  'relics',
  'invasions',
  'warfarePacingMode',
  'crisisSettings',
  'worldTension',
  'pendingScoutAlert',
  'lastScoutResolvedTick',
  'lastInvasionEndTick',
  'macroCycle',
  'victory',
  'borderConnections',
  'activeDilemma',
  'pendingDilemmas',
  'resolvedDilemmaIds',
  'petitionCooldown',
  'rivalNews',
  'spectacleRefunds',
  'serviceCapacityRules',
  'serviceCapacityPhaseInStartTick',
  'pendingPetition',
  'pendingPeaceOffer',
  'activeScenario',
  'activeRegionalBid',
  'activeDisaster',
  'lastDisasterEndTick',
  'disasterLosses',
  'reliefDeployments',
  'savedParades',
  'activeRegionalMegaproject',
  'completedRegionalMegaprojects',
  'activeCivicSpectacle',
  'completedCivicSpectacles',
  'draftPlan',
  'deityAspect',
  'festivalTimer',
  'festivalCooldown',
  'history',
  'yearLedger',
  'yearEvents',
  'timelapseFrames',
  'seaLevelCm',
  'climatePace',
  'cityHistory',
  'jointProjects',
  'cityArcs',
];

function fnv1aHex(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

describe('engine split save & behavior equivalence', () => {
  it('re-exports public constants and types from src/sim/engine.ts', () => {
    expect(PACKED_TILE_BYTES).toBe(11);
    expect(PACKED_RESOURCE_BYTE).toBe(4);
    expect(PACKED_RESOURCE_SHIFT).toBe(4);
    expect(LOT_DESIGN_COST).toBe(5);
    const kindCheck: DirtyTileKind = 'full';
    const optsCheck: WorldOptions = { rivals: false };
    const outcomeCheck: ToolApplyOutcome = { appliedCount: 0, faithSpent: 0, sound: 'click' };
    expect(kindCheck).toBe('full');
    expect(optsCheck.rivals).toBe(false);
    expect(outcomeCheck.appliedCount).toBe(0);
  });

  it('produces deterministic byte-identical serialize() output with exact JSON key order', () => {
    const w1 = new WorldState('living_pantheon', 2026, false, { rivals: false });
    const w2 = new WorldState('living_pantheon', 2026, false, { rivals: false });
    const s1 = w1.serialize();
    const s2 = w2.serialize();
    expect(s1).toBe(s2);

    const parsed = JSON.parse(s1) as Record<string, unknown>;
    const presentExpected = EXPECTED_SERIALIZE_KEYS.filter((k) => k in parsed);
    expect(Object.keys(parsed)).toEqual(presentExpected);
    expect(parsed.version).toBe(6);
    expect(parsed.tileEncoding).toBe('packed_b64_v1');
    expect(parsed.mapSize).toBe(w1.tiles.length);
  });

  it('round-trips packed tiles, tile extras, districts, snapshots, and deserialize() losslessly', () => {
    const w = new WorldState('living_pantheon', 3030, false, { rivals: false });
    const chosen = w.getChosenCiv();
    const cap = chosen.capital!;
    const dist = w.createDistrict(chosen.id, 'Harbor Ward');

    // Stamp diverse tile properties covering packed bytes and tileExtras fields.
    const tA = w.tiles[cap.y][Math.min(w.tiles.length - 1, cap.x + 2)];
    tA.terrain = 'grass';
    tA.elevation = 1;
    tA.structure = 'hunting_lodge';
    tA.ownerCivId = chosen.id;
    tA.zone = 'industrial';
    tA.zoneDensity = 2;
    tA.level = 3;
    tA.hp = 85;
    tA.maxHp = 100;
    tA.buildProgress = 100;
    tA.districtId = dist.id;
    tA.historic = true;
    tA.designSeed = 7;
    tA.designSeedSt = 'hunting_lodge';

    const tB = w.tiles[cap.y][Math.min(w.tiles.length - 1, cap.x + 3)];
    tB.terrain = 'grass';
    tB.elevation = 1;
    tB.structure = 'road';
    tB.roadStyle = 'tree_avenue';
    tB.roadCondition = 77;
    tB.hasBikeLane = true;
    tB.manualStopKind = 'bus';
    tB.tollFee = 2;
    tB.ownerCivId = chosen.id;

    // Snapshot round-trip check
    const snap = w.toSnapshot();
    const snapTarget = new WorldState('living_pantheon', 1, true);
    snapTarget.restoreFromSnapshot(snap, true);
    expect(snapTarget.tiles[tA.y][tA.x].structure).toBe('hunting_lodge');
    expect(snapTarget.tiles[tA.y][tA.x].districtId).toBe(dist.id);
    expect(snapTarget.tiles[tA.y][tA.x].historic).toBe(true);
    expect(snapTarget.tiles[tA.y][tA.x].designSeed).toBe(7);
    expect(snapTarget.tiles[tB.y][tB.x].roadStyle).toBe('tree_avenue');
    expect(snapTarget.tiles[tB.y][tB.x].hasBikeLane).toBe(true);
    expect(snapTarget.tiles[tB.y][tB.x].tollFee).toBe(2);

    // Full serialize -> deserialize round-trip check
    const json1 = w.serialize();
    const loaded = WorldState.deserialize(json1);
    const lA = loaded.tiles[tA.y][tA.x];
    const lB = loaded.tiles[tB.y][tB.x];
    expect(lA.structure).toBe('hunting_lodge');
    expect(lA.districtId).toBe(dist.id);
    expect(lA.historic).toBe(true);
    expect(lA.designSeed).toBe(7);
    expect(lA.designSeedSt).toBe('hunting_lodge');
    expect(lB.structure).toBe('road');
    expect(lB.roadStyle).toBe('tree_avenue');
    expect(lB.roadCondition).toBe(77);
    expect(lB.hasBikeLane).toBe(true);
    expect(lB.manualStopKind).toBe('bus');
    expect(lB.tollFee).toBe(2);
    expect(loaded.districts.some((d) => d.id === dist.id && d.name === 'Harbor Ward')).toBe(true);

    // Second round-trip stabilizes cleanly
    const json2 = loaded.serialize();
    const reloaded = WorldState.deserialize(json2);
    expect(reloaded.tiles[tA.y][tA.x].structure).toBe('hunting_lodge');
    expect(reloaded.tiles[tB.y][tB.x].roadStyle).toBe('tree_avenue');
    expect(fnv1aHex(json1)).toHaveLength(8);
  });

  it('stepWorldTick() and stepWorldTickSlice() produce byte-identical serialized state', () => {
    const wFull = new WorldState('living_pantheon', 4242, false, { rivals: false });
    const wSlice = new WorldState('living_pantheon', 4242, false, { rivals: false });

    for (let t = 0; t < 2; t++) {
      wFull.stepWorldTick();
      let safety = 0;
      while (safety++ < 64) {
        const res = wSlice.stepWorldTickSlice();
        if (res.done) break;
      }
      expect(safety).toBeLessThan(64);
    }

    expect(wSlice.totalTicks).toBe(wFull.totalTicks);
    expect(wSlice.serialize()).toBe(wFull.serialize());
  });

  it('preserves key public API behaviors across civic, trade, transit, theme park, and corridor subsystems', () => {
    const w = new WorldState('living_pantheon', 5151, false, { rivals: false });
    const chosen = w.getChosenCiv();
    chosen.gold = 5000;
    chosen.wood = 5000;
    chosen.stone = 5000;
    w.faith = 500;

    // Civic actions
    expect(w.selectDeityAspect('sun_architect')).toBe(true);
    expect(w.deityAspect).toBe('sun_architect');
    const fest = w.triggerStreetFestival();
    expect(typeof fest).toBe('boolean');

    // Trade & victories
    const census = w.rebuildTradeRoutes(true);
    expect(census).toBeDefined();
    const victories = w.evaluateVictories(false, census);
    expect(Array.isArray(victories)).toBe(true);
    expect(victories.length).toBeGreaterThan(0);

    // Theme park validation
    const cap = chosen.capital!;
    const coasterCheck = w.validateCustomCoasterPlacement(chosen.id, cap.x, cap.y);
    expect(typeof coasterCheck.ok).toBe('boolean');

    // Corridor planning
    const plan = w.planCorridor({
      tool: 'civ_road',
      start: { x: cap.x, y: cap.y },
      end: { x: Math.min(w.tiles.length - 1, cap.x + 2), y: cap.y },
      mode: 'straight_lock',
    });
    expect(plan).toBeDefined();
    expect(Array.isArray(plan.coords)).toBe(true);

    // Transit route preview
    const preview = w.previewTransitLineRoute('bus', [
      { x: cap.x, y: cap.y },
      { x: Math.min(w.tiles.length - 1, cap.x + 1), y: cap.y },
    ]);
    expect(preview).toBeDefined();
    expect(Array.isArray(preview.path)).toBe(true);
  });
});
