import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  applyCampaignPlankChoice,
  evaluateElectionCampaignDilemma,
  executeConfidenceVoteWithConcession,
  stepMayorElectionAtPaceYear,
} from '../sim/mayor.ts';
import { DEATHCARE_MIN_POP, stepDeathcareTick } from '../sim/deathcare.ts';
import { stepHomelessnessTick } from '../sim/homelessness.ts';
import { isCoastalTileShielded } from '../sim/seaLevel.ts';
import {
  getStandingWith,
  toggleCarbonTariffBetween,
  toggleClimateAccordBetween,
} from '../sim/diplomacy.ts';
import { grantSpectacleAfterglow } from '../sim/spectacles.ts';
import { computeAreaDisc } from '../sim/elements.ts';
import { computeSeaLevelLift } from '../render3d/coords3d.ts';
import { CONTACT_SHADOW_SPEC } from '../render3d/dynamic/contactShadows.ts';
import { classifyDecayTile } from '../render3d/dynamic/decayFxLogic.ts';
import { fireworkLevel, searchlightCount, venueGlow, type FxEvent } from '../render3d/dynamic/eventFxLogic.ts';
import {
  MAX_MIRACLE_RINGS,
  MAX_MIRACLE_TILES,
  buildMiracleHighlightInstances,
  tileSig,
} from '../render3d/renderer3d.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { getActiveDisasterModifiers } from '../sim/telegraphedDisasters.ts';
import type { StructureType, Tile } from '../types.ts';

function stampFootprint(
  tiles: Tile[][],
  ox: number,
  oy: number,
  w: number,
  h: number,
  structure: StructureType,
  ownerCivId: number
): void {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = tiles[oy + dy][ox + dx];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = ownerCivId;
      t.structure = structure;
      t.buildProgress = 100;
      t.multiTileOrigin = { x: ox, y: oy };
      t.multiTileSize = { w, h };
    }
  }
}

describe('Wave 3.5 Polish: Gameplay & 3D Parity Regressions', () => {
  it('preserves active Mayor campaign promise before targetPaceYear and enforces sustained compliance', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = 120;
    civ.mayorTermStatus = 'mandate';
    w.paceYear = 5;

    const d = evaluateElectionCampaignDilemma(w, civ);
    expect(d).not.toBeNull();
    applyCampaignPlankChoice(w, civ, 'fiscal_discipline');
    expect(civ.mayorPromise).toBeDefined();
    expect(civ.mayorPromise?.targetPaceYear).toBe(8);

    // Must not overwrite before targetPaceYear closes
    w.paceYear = 6;
    expect(evaluateElectionCampaignDilemma(w, civ)).toBeNull();
    w.paceYear = 7;
    expect(evaluateElectionCampaignDilemma(w, civ)).toBeNull();

    // Poor sustained compliance (< 60% tracked ticks) breaks promise & spawns opposition challenger
    civ.mayorPromise!.ticksTracked = 10;
    civ.mayorPromise!.ticksCompliant = 3;
    civ.mayorApproval = 64;
    w.paceYear = 8;
    const outcome = stepMayorElectionAtPaceYear(w, 8);
    expect(outcome.held).toBe(true);
    expect((civ.promisesBroken ?? 0)).toBeGreaterThanOrEqual(1);
    expect(civ.mayorChallenger).toBeDefined();
  });

  it('enforces Confidence Vote cooldown, no-buff-stacking on failure, and concession caps', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = 120;
    civ.gold = 500;
    civ.taxRate = 12;
    civ.mayorTermStatus = 'probation';
    civ.mayorApproval = 20;
    civ.factions!.merchants.approval = 20;

    // Low faction approval -> Confidence Vote fails without applying tax concession
    const failRes = executeConfidenceVoteWithConcession(w, civ, 'merchants');
    expect(failRes.ok).toBe(true);
    expect(failRes.won).toBe(false);
    expect(civ.confidenceVoteCooldown).toBeGreaterThan(0);
    expect(civ.concessionTaxCap ?? null).toBeNull();

    // Cooldown blocks immediate re-call
    const cooldownRes = executeConfidenceVoteWithConcession(w, civ, 'merchants');
    expect(cooldownRes.ok).toBe(false);

    // High faction approval -> succeeds and applies split-tax cap
    civ.confidenceVoteCooldown = 0;
    civ.mayorApproval = 60;
    civ.factions!.merchants.approval = 85;
    const passRes = executeConfidenceVoteWithConcession(w, civ, 'merchants');
    expect(passRes.won).toBe(true);
    expect(civ.concessionTaxCap).toBeTruthy();
    w.setTaxRate(civ.id, 20);
    expect(civ.taxRate).toBeLessThanOrEqual(civ.concessionTaxCap!.maxRate);
  });

  it('charges mid-term 60g Mandate revision fee after election win selection', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = 140;
    civ.mayorApproval = 80;
    civ.mayorTermStatus = 'mandate';
    civ.gold = 200;
    w.paceYear = 4;
    const el = stepMayorElectionAtPaceYear(w, 4);
    expect(el.won).toBe(true);
    expect(civ.mayorMandatePerkLockedUntilYear).toBe(0);

    // First post-election selection is free, then locks until next cycle (Year 8)
    expect(w.selectMayorMandatePerk('civic_efficiency', civ.id)).toBe(true);
    expect(civ.gold).toBe(200);
    expect(civ.mayorMandatePerkLockedUntilYear ?? 0).toBe(8);

    // Changing mid-term charges 60g
    expect(w.selectMayorMandatePerk('cultural_renaissance', civ.id)).toBe(true);
    expect(civ.gold).toBe(140);
  });

  it('separates unpowered/unwatered crematoria from roadless facilities in Deathcare', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = DEATHCARE_MIN_POP + 100;
    const rd = w.tiles[20][20];
    rd.ownerCivId = civ.id;
    rd.structure = 'road';
    rd.buildProgress = 100;

    const crem = w.tiles[20][21];
    crem.ownerCivId = civ.id;
    crem.structure = 'crematorium';
    crem.buildProgress = 100;
    crem.powered = false;
    crem.watered = true;
    crem.roadConnected = true;

    const rep = stepDeathcareTick(w, civ, [rd, crem], true);
    expect(rep.disconnectedFacilities).toBe(0);
    expect(rep.unservicedUtilities).toBe(1);
    expect(rep.unservicedFacilityCoords?.length).toBe(1);
    expect(rep.crematoriumCapacityPerYear).toBe(0);
  });

  it('depletes per-shelter spatial capacity rather than pooling beds globally across districts', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = 220;

    const rdA = w.tiles[20][20];
    rdA.ownerCivId = civ.id;
    rdA.structure = 'road';
    rdA.buildProgress = 100;
    const hA = w.tiles[20][21];
    hA.ownerCivId = civ.id;
    hA.structure = 'house';
    hA.level = 3;
    hA.buildProgress = 100;

    const rdB = w.tiles[80][80];
    rdB.ownerCivId = civ.id;
    rdB.structure = 'road';
    rdB.buildProgress = 100;
    const sh = w.tiles[80][81];
    sh.ownerCivId = civ.id;
    sh.structure = 'homeless_shelter';
    sh.buildProgress = 100;
    sh.powered = true;
    sh.watered = true;

    const rep = stepHomelessnessTick(w, civ, [rdA, hA, rdB, sh], true);
    expect(rep.shelterCapacity).toBeGreaterThan(0);
    expect(rep.localCoveragePct).toBeDefined();

    // Unwatered shelter triggers unserviced coords
    sh.watered = false;
    const unservicedRep = stepHomelessnessTick(w, civ, [rdA, hA, rdB, sh], true);
    expect(unservicedRep.unservicedShelterCoords?.length ?? 0).toBe(1);
  });

  it('unifies coastal shielding, enforces Climate Accord cooldown, and toggles Carbon Tariffs', () => {
    const w = new WorldState();
    const c1 = w.getCiv(1)!;
    const c2 = w.getCiv(2)!;
    c2.isAlive = true;

    // Coastal shielding recognizes waterfront barrier structures
    const harbor = w.tiles[25][25];
    harbor.structure = 'poseidon_harbor';
    harbor.buildProgress = 100;
    const coastTile = w.tiles[25][26];
    coastTile.terrain = 'grass';
    expect(isCoastalTileShielded(w.tiles, 25, 25).protected).toBe(true);
    expect(isCoastalTileShielded(w.tiles, 26, 25).protected).toBe(true);

    // Directional trust gate + Climate Accord cancel cooldown (both partners need 42+ Trust)
    (c1.diplomacyStandings ??= {})[c2.id] = { ...getStandingWith(c1, c2.id), trust: 75 };
    (c2.diplomacyStandings ??= {})[c1.id] = { ...getStandingWith(c2, c1.id), trust: 25 };
    expect(toggleClimateAccordBetween(w, c1.id, c2.id).ok).toBe(false);
    c2.diplomacyStandings[c1.id]!.trust = 65;
    const accord = toggleClimateAccordBetween(w, c1.id, c2.id);
    expect(accord.ok).toBe(true);
    expect(accord.active).toBe(true);
    const cancel = toggleClimateAccordBetween(w, c1.id, c2.id);
    expect(cancel.ok).toBe(true);
    expect(cancel.active).toBe(false);
    // 12t cooldown prevents immediate re-sign right after cancel
    expect(toggleClimateAccordBetween(w, c1.id, c2.id).ok).toBe(false);
    c1.diplomacyStandings![c2.id]!.climateAccordCooldown = 0;
    c2.diplomacyStandings![c1.id]!.climateAccordCooldown = 0;
    const resign = toggleClimateAccordBetween(w, c1.id, c2.id);
    expect(resign.ok).toBe(true);
    expect(resign.active).toBe(true);

    // Carbon tariff toggles cleanly when trade route exists
    w.tradeRoutes.push({
      id: 'tr-1',
      fromCivId: c1.id,
      toCivId: c2.id,
      fromCity: { x: 20, y: 20 },
      toCity: { x: 30, y: 30 },
      mode: 'land',
      goldPerTick: 100,
      active: true,
    });
    const tariff = toggleCarbonTariffBetween(w, c1.id, c2.id);
    expect(tariff.ok).toBe(true);
    expect(tariff.active).toBe(true);
  });

  it('stores unmultiplied spectacle approval bonus so pre-election multiplier applies once', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = 120;
    w.paceYear = 3;
    grantSpectacleAfterglow(w, civ, 'parade', false);
    const ag = civ.spectacleAfterglows![civ.spectacleAfterglows!.length - 1];
    expect(ag.mayorApprovalBonus).toBeLessThanOrEqual(7);
  });

  it('renders Sea Level lift, Blockbuster VFX, Archaeological Park exclusion, Hearse shadow, and Empowered miracle double-ring', () => {
    expect(computeSeaLevelLift(0)).toBe(0);
    expect(computeSeaLevelLift(75)).toBeCloseTo(0.0375, 4);
    expect(computeSeaLevelLift(150)).toBeCloseTo(0.075, 4);

    expect(CONTACT_SHADOW_SPEC.hearse).toEqual(CONTACT_SHADOW_SPEC.sedan);

    const ruinNormal = {
      structure: 'ruins' as const,
      buildProgress: 100,
      onFire: 0,
      blightLevel: 0,
      hp: 100,
      maxHp: 100,
      vacantSince: undefined,
      missingUtility: undefined,
      plagueTimer: 0,
      terrain: 'grass' as const,
      breached: false,
      ruinKind: undefined,
    };
    const ruinPark = { ...ruinNormal, ruinKind: 'archaeological_park' as const };
    expect(classifyDecayTile(ruinNormal)).not.toBeNull();
    expect(classifyDecayTile(ruinPark)).toBeNull();

    const baseEv: FxEvent = {
      id: 9,
      kind: 'exhibition',
      x: 20,
      y: 20,
      w: 2,
      h: 2,
      phase: 'live',
      phaseProgress: 0.5,
      fill: 0.8,
      attendance: 40,
    };
    const blockEv: FxEvent = { ...baseEv, isBlockbuster: true, exhibitionTheme: 'Ancient' };
    expect(venueGlow(blockEv)).toBeGreaterThan(venueGlow(baseEv));
    expect(searchlightCount(blockEv)).toBeGreaterThan(searchlightCount(baseEv));
    expect(fireworkLevel(baseEv, 0.5)).toBe(0);
    expect(fireworkLevel(blockEv, 0.5)).toBeGreaterThan(0.5);

    const w = new WorldState();
    const mesh = new TerrainMeshCache();
    w.miracleHighlights = [
      {
        id: 1,
        kind: 'bless_fertility',
        x: 30,
        y: 30,
        radius: 3,
        color: '#4ade80',
        timer: 4,
        maxDuration: 4,
        empowered: false,
      },
      {
        id: 2,
        kind: 'bless_fertility',
        x: 40,
        y: 40,
        radius: 3,
        color: '#fde047',
        timer: 4,
        maxDuration: 4,
        empowered: true,
      },
    ];
    const tm = new Float32Array(MAX_MIRACLE_TILES * 16);
    const tc = new Float32Array(MAX_MIRACLE_TILES * 3);
    const ta = new Float32Array(MAX_MIRACLE_TILES);
    const rm = new Float32Array(MAX_MIRACLE_RINGS * 16);
    const rc = new Float32Array(MAX_MIRACLE_RINGS * 3);
    const ra = new Float32Array(MAX_MIRACLE_RINGS);
    const res = buildMiracleHighlightInstances(w, mesh, tm, tc, ta, rm, rc, ra);
    // 1 ring for normal highlight + 2 concentric rings for empowered highlight = 3 rings
    expect(res.ringCount).toBe(3);
    expect(computeAreaDisc({ x: 20, y: 20 }, 1).length).toBeGreaterThan(1);
  });

  it('clamps inclusionary/rent-stabilized tax multiplier >= 0.5 with multi-tile homes and runs crematorium/shelter post-power', () => {
    const w = new WorldState('living_pantheon', 3501);
    const civ = w.getChosenCiv();
    const cap = civ.capital!;
    civ.population = 120;
    const d = w.createDistrict(civ.id);
    d.policies.inclusionaryZoning = true;
    d.policies.rentStabilization = true;

    // 2x2 apartment footprint + power plant + road + crematorium + homeless_shelter
    stampFootprint(w.tiles, cap.x + 2, cap.y, 2, 2, 'apartment', civ.id);
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        w.tiles[cap.y + dy][cap.x + 2 + dx].districtId = d.id;
      }
    }
    const rd = w.tiles[cap.y + 2][cap.x + 2];
    rd.ownerCivId = civ.id;
    rd.structure = 'road';
    rd.buildProgress = 100;
    const pp = w.tiles[cap.y + 2][cap.x + 1];
    pp.ownerCivId = civ.id;
    pp.structure = 'power_plant';
    pp.buildProgress = 100;
    const crem = w.tiles[cap.y + 2][cap.x + 3];
    crem.ownerCivId = civ.id;
    crem.structure = 'crematorium';
    crem.buildProgress = 100;

    const sys = evaluateCitySystems(w);
    const rep = sys.get(civ.id)!;
    expect(rep.taxGoldPerTick).toBeGreaterThanOrEqual(0);
    expect(civ.deathcareReport?.unservicedUtilities ?? 0).toBe(0);
    expect((civ.deathcareReport?.crematoriumCapacityPerYear ?? 0)).toBeGreaterThan(0);
  });

  it('keeps Hurricane surgeMultiplier separate from floodDamageMult and protects 4-tile consecrated cemeteries', () => {
    const w = new WorldState('living_pantheon', 3502);
    const civ = w.getChosenCiv();
    w.seaLevelCm = 120;
    w.activeDisaster = {
      id: 'hur-1',
      kind: 'hurricane',
      stage: 'impact',
      targetCivId: civ.id,
      center: { x: 20, y: 20 },
      ticksRemainingInStage: 2,
      warningTicksTotal: 3,
      impactTicksTotal: 3,
      recoveryTicksTotal: 2,
      chosenResponse: 'none',
      responseCostGold: 0,
      startedTick: 1,
    };
    const mods = getActiveDisasterModifiers(w, civ.id);
    expect(mods.surgeMultiplier).toBeGreaterThan(1);
    expect(mods.floodDamageMult).toBe(1.0);

    // 2x2 consecrated cemetery protects all 4 tiles from smite_clear
    const ox = civ.capital!.x + 4;
    const oy = civ.capital!.y + 4;
    stampFootprint(w.tiles, ox, oy, 2, 2, 'cemetery', civ.id);
    const primary = w.tiles[oy][ox];
    primary.cemeteryConsecrated = true;
    const secondary = w.tiles[oy + 1][ox + 1];
    w.applyToolToTiles('smite_clear', [{ x: secondary.x, y: secondary.y }]);
    expect(secondary.structure).toBe('cemetery');
  });

  it('preserves pendingDilemmas, aerialLines maxId, clears transient tourismTileMetrics across serialize/snapshot, and hashes missingUtility water in tileSig', () => {
    const w = new WorldState('living_pantheon', 3503);
    const civ = w.getChosenCiv();
    civ.tourismTileMetrics = new Map([
      [10, { visitors: 5, goldPerTick: 2, tourBusServed: false, spendBoostPct: 0, role: 'sightseeing' }],
    ]);
    w.pendingDilemmas = [
      {
        id: 'pending-1',
        title: 'Test Dilemma',
        prompt: 'Choose one',
        factionId: 'ecologists',
        choices: [],
      } as unknown as import('../types.ts').CivicDilemma,
    ];
    w.aerialLines = [
      {
        id: 'aerial-42',
        ownerCivId: civ.id,
        kind: 'gondola',
        name: 'Summit Lift',
        color: '#ea580c',
        from: { x: 10, y: 10 },
        to: { x: 16, y: 10 },
        pylons: [{ x: 13, y: 10 }],
        cabins: 4,
        fareTier: 'standard',
      },
    ];

    const snap = w.toSnapshot();
    expect(snap.pendingDilemmas?.length).toBe(1);
    expect(snap.civs.find((c) => c.id === civ.id)?.tourismTileMetrics).toBeUndefined();

    const restored = new WorldState('living_pantheon', 3503);
    restored.restoreFromSnapshot(snap);
    expect(restored.pendingDilemmas.length).toBe(1);
    expect(restored.nextId()).toBeGreaterThan(42);

    const rawSerialized = w.serialize();
    const parsedSerialized = JSON.parse(rawSerialized) as { civs: Array<{ id: number; tourismTileMetrics?: unknown }> };
    expect(parsedSerialized.civs.find((c) => c.id === civ.id)?.tourismTileMetrics).toBeUndefined();

    const deser = WorldState.deserialize(rawSerialized);
    expect(deser.pendingDilemmas.length).toBe(1);
    expect(deser.nextId()).toBeGreaterThan(42);

    // tileSig invalidates on missingUtility = 'water'
    const t = w.tiles[15][15];
    t.missingUtility = undefined;
    const s0 = tileSig(t);
    t.missingUtility = 'water';
    const sWater = tileSig(t);
    expect(sWater).not.toBe(s0);
  });
});
