import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { BUILDING_BUILDERS, STRUCTURE_COVERAGE } from '../render3d/buildings/registry.ts';
import {
  SOVEREIGN_MONUMENT_GOLD_COST,
  SOVEREIGN_MONUMENT_RADIUS,
  SOVEREIGN_MONUMENT_STONE_COST,
  SOVEREIGN_MONUMENT_WOOD_COST,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  getFixedMultiTileDims,
  getStructureServiceRadius,
} from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { getToolMinEra, searchTools } from '../sim/smartTools.ts';
import {
  DISTRICT_COMMISSION_DEFS,
  DISTRICT_COMMISSION_ORDER,
  FOREIGN_AID_TIERS,
  FOREIGN_AID_TIER_ORDER,
  SOVEREIGN_MONUMENT_AURA,
  commissionDistrictUpgrade,
  computeTreasurySinkBonuses,
  countCompletedSovereignMonuments,
  createDefaultTreasurySinks,
  deserializeTreasurySinks,
  listDistrictCommissions,
  listForeignAidOptions,
  sendForeignAid,
  serializeTreasurySinks,
} from '../sim/sinks/index.ts';
import { buildTreasurySinksViewModel, escHtml, renderTreasurySinksHtml } from '../ui/treasurySinksPanel.ts';
import type { CityDistrict, StructureType } from '../types.ts';
import {
  OX,
  OY,
  build,
  countDegenerate,
  findCoplanarOverlaps,
  maxEmis,
  resetPatch,
} from './helpers/render3dProbe.ts';

function makeFlatWorld(): WorldState {
  const w = new WorldState('living_pantheon', 19);
  w.infiniteMana = false;
  for (const c of w.civs) c.autoBuild = false;
  const player = w.getChosenCiv();
  player.era = 3;
  player.gold = 100_000;
  player.wood = 2_000;
  player.stone = 2_000;
  w.districts = [];
  return w;
}

function stamp3x3Monument(
  w: WorldState,
  ox: number,
  oy: number,
  opts: { era?: 1 | 2 | 3; powered?: boolean; abandoned?: boolean; damaged?: boolean; buildProgress?: number } = {}
): void {
  const { era = 3, powered = true, abandoned = false, damaged = false, buildProgress = 100 } = opts;
  for (let dy = 0; dy < 3; dy++) {
    for (let dx = 0; dx < 3; dx++) {
      const t = w.tiles[oy + dy][ox + dx];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'sovereign_monument' as StructureType;
      t.structureEra = era;
      t.multiTileOrigin = { x: ox, y: oy };
      t.multiTileSize = { w: 3, h: 3 };
      t.ownerCivId = w.chosenCivId;
      t.buildProgress = buildProgress;
      t.powered = powered;
      t.missingUtility = powered ? 'none' : 'power';
      t.vacantSince = abandoned ? 1 : undefined;
      t.maxHp = 1400;
      t.hp = damaged ? 300 : 1400;
    }
  }
}

function addPlayerDistrict(w: WorldState, id: number, name: string, tiles: Array<[number, number]>): CityDistrict {
  const dist: CityDistrict = {
    id,
    civId: w.chosenCivId,
    name,
    color: '#38bdf8',
    specialization: 'general',
    policies: {
      highRiseBan: false,
      ecoDistrict: false,
      freeTransitPass: false,
      taxRelief: false,
    },
  };
  w.districts.push(dist);
  for (const [x, y] of tiles) {
    const t = w.tiles[y][x];
    t.ownerCivId = w.chosenCivId;
    t.districtId = id;
    t.terrain = 'grass';
    t.elevation = 1;
  }
  return dist;
}

// ---------------------------------------------------------------------------
// 1. Sovereign Monument Metadata & 3D Geometry Integrity
// ---------------------------------------------------------------------------

describe('Sovereign Monument: metadata & 3D GeoBatch integrity', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState('living_pantheon', 7);
    for (const c of world.civs) c.autoBuild = false;
    mesh = new TerrainMeshCache();
  });

  it('defines sovereign_monument metadata, 3x3 fixed footprint, Age III gate, and registry builder', () => {
    const def = STRUCTURE_DEFS.sovereign_monument;
    expect(def.type).toBe('sovereign_monument');
    expect(def.minEra).toBe(3);
    expect(def.goldCost).toBe(SOVEREIGN_MONUMENT_GOLD_COST);
    expect(def.woodCost).toBe(SOVEREIGN_MONUMENT_WOOD_COST);
    expect(def.stoneCost).toBe(SOVEREIGN_MONUMENT_STONE_COST);
    expect(def.territoryRadius).toBe(SOVEREIGN_MONUMENT_RADIUS);
    expect(def.summary).not.toMatch(/undefined|NaN/);

    const tool = TOOL_DEFS.civ_sovereign_monument;
    expect(tool.id).toBe('civ_sovereign_monument');
    expect(tool.category).toBe('decree');
    expect(tool.goldCost).toBe(SOVEREIGN_MONUMENT_GOLD_COST);
    expect(getToolMinEra('civ_sovereign_monument')).toBe(3);
    expect(searchTools('sovereign monument').map((h) => h.tool)).toContain('civ_sovereign_monument');
    expect(getFixedMultiTileDims('sovereign_monument')).toEqual({ w: 3, h: 3 });
    expect(getStructureServiceRadius('sovereign_monument')).toBeGreaterThanOrEqual(12);
    expect(STRUCTURE_COVERAGE.sovereign_monument).toBe('building');
    expect(typeof BUILDING_BUILDERS.sovereign_monument).toBe('function');
  });

  it('emits finite, non-zero, overlap-free, zero-degenerate 3x3 geometry lit at night and dark when unlit/abandoned/damaged', () => {
    resetPatch(world);
    stamp3x3Monument(world, OX, OY, { era: 3, powered: true });
    const litBatches = build(world, mesh);

    const allBatches = [litBatches.solid, litBatches.emissive, litBatches.glass, litBatches.metal];
    const totalVerts = allBatches.reduce((sum, b) => sum + b.vertexCount, 0);
    expect(totalVerts).toBeGreaterThan(200);

    // Every coordinate must be finite and within the 3x3 lot footprint around center (OX + 1.5, OY + 1.5)
    const cx = OX + 1.5;
    const cz = OY + 1.5;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const b of allBatches) {
      expect(countDegenerate(b)).toBe(0);
      for (let i = 0; i < b.pos.length; i += 3) {
        const px = b.pos[i];
        const py = b.pos[i + 1];
        const pz = b.pos[i + 2];
        expect(Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz)).toBe(true);
        expect(Math.abs(px - cx)).toBeLessThanOrEqual(1.52);
        expect(Math.abs(pz - cz)).toBeLessThanOrEqual(1.52);
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      // Never emit vertices in the neon flicker band (0.90..2.0) on a classical monument
      for (let i = 0; i < b.emis.length; i++) {
        const ev = b.emis[i];
        expect(ev >= 0.9 && ev <= 2.0).toBe(false);
      }
    }
    expect(maxY - minY).toBeGreaterThan(1.4); // soaring spire silhouette

    // Zero coplanar overlapping faces (T5-01 z-fight guard)
    const overlaps = findCoplanarOverlaps(allBatches);
    expect(overlaps).toEqual([]);

    // Lit at night when powered
    expect(maxEmis(litBatches)).toBeGreaterThan(0);

    // Deterministic output on repeated build
    const litBatches2 = build(world, mesh);
    expect(litBatches2.solid.vertexCount).toBe(litBatches.solid.vertexCount);
    expect(litBatches2.metal.vertexCount).toBe(litBatches.metal.vertexCount);
    expect(litBatches2.emissive.vertexCount).toBe(litBatches.emissive.vertexCount);

    // Dark when unpowered
    resetPatch(world);
    stamp3x3Monument(world, OX, OY, { era: 3, powered: false });
    const unlit = build(world, mesh);
    expect(maxEmis(unlit)).toBe(0);
    expect(findCoplanarOverlaps([unlit.solid, unlit.emissive, unlit.glass, unlit.metal])).toEqual([]);

    // Dark when abandoned
    resetPatch(world);
    stamp3x3Monument(world, OX, OY, { era: 3, powered: true, abandoned: true });
    const abandoned = build(world, mesh);
    expect(maxEmis(abandoned)).toBe(0);

    // Dark when damaged
    resetPatch(world);
    stamp3x3Monument(world, OX, OY, { era: 3, powered: true, damaged: true });
    const damaged = build(world, mesh);
    expect(maxEmis(damaged)).toBe(0);

    // Monument floodlights & lanterns stay off when scorched / burning (only buildings3d fireAccents e=1 may appear)
    resetPatch(world);
    stamp3x3Monument(world, OX, OY, { era: 3, powered: true });
    world.tiles[OY][OX].onFire = 3;
    const scorched = build(world, mesh);
    expect(maxEmis(scorched)).toBeLessThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// 2. Foreign Aid & Reconstruction Grants
// ---------------------------------------------------------------------------

describe('Foreign Aid & Reconstruction Grants', () => {
  it('validates self-target, dead civ, insufficient gold, and cooldown enforcement', () => {
    const w = makeFlatWorld();
    const player = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== player.id && c.isAlive)!;
    const deadCiv = w.civs.find((c) => c.id !== player.id && c.id !== rival.id);

    // Self-target rejected
    const selfRes = sendForeignAid(w, player.id, 'relief');
    expect(selfRes.ok).toBe(false);
    expect(selfRes.reason).toMatch(/own realm/i);

    // Dead civ rejected & excluded from options
    if (deadCiv) {
      deadCiv.isAlive = false;
      expect(sendForeignAid(w, deadCiv.id, 'relief').ok).toBe(false);
      const opts = listForeignAidOptions(w);
      expect(opts.some((o) => o.targetCivId === deadCiv.id)).toBe(false);
    }

    // Insufficient gold rejected
    player.gold = FOREIGN_AID_TIERS.relief.goldCost - 1;
    const poorRes = sendForeignAid(w, rival.id, 'relief');
    expect(poorRes.ok).toBe(false);
    expect(poorRes.reason).toMatch(/insufficient/i);
    const poorOpts = listForeignAidOptions(w).find((o) => o.targetCivId === rival.id)!;
    expect(poorOpts.tiers.every((t) => !t.canSend && !t.affordable)).toBe(true);

    // War guard blocks foreign aid in both listForeignAidOptions and sendForeignAid
    player.gold = 100_000;
    player.relations[rival.id] = 'war';
    rival.relations[player.id] = 'war';
    const warOpts = listForeignAidOptions(w).find((o) => o.targetCivId === rival.id)!;
    expect(warOpts.tiers.every((t) => !t.canSend && t.disabledReason === 'Cannot send aid while at war')).toBe(true);
    const warRes = sendForeignAid(w, rival.id, 'relief');
    expect(warRes.ok).toBe(false);
    expect(warRes.reason).toMatch(/while at war/i);
  });

  it('promotes neutral civ with high trust to trade (not straight to alliance) on relief grant, and skips ruins when rebuilding', () => {
    const w = makeFlatWorld();
    const player = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== player.id && c.isAlive)!;
    player.relations[rival.id] = 'neutral';
    rival.relations[player.id] = 'neutral';
    player.diplomacyStandings = {
      [rival.id]: {
        otherCivId: rival.id,
        trust: 60,
        tier: 'cordial',
        trend: 0,
        borderSmogSpillover: 0,
        embargoActive: false,
        sisterCityCompact: false,
        driverSummary: 'Baseline',
      },
    };
    rival.diplomacyStandings = {
      [player.id]: {
        otherCivId: player.id,
        trust: 60,
        tier: 'cordial',
        trend: 0,
        borderSmogSpillover: 0,
        embargoActive: false,
        sisterCityCompact: false,
        driverSummary: 'Baseline',
      },
    };

    // Place a rival ruins tile — rebuilding loop must skip ruins
    const ruinsTile = w.tiles[36][36];
    ruinsTile.ownerCivId = rival.id;
    ruinsTile.structure = 'ruins';
    ruinsTile.maxHp = 100;
    ruinsTile.hp = 10;
    ruinsTile.buildProgress = 20;

    const res = sendForeignAid(w, rival.id, 'relief');
    expect(res.ok, res.reason).toBe(true);
    expect(res.trustAfter).toBe(72);
    expect(res.relationBefore).toBe('neutral');
    expect(res.relationAfter).toBe('trade'); // must NOT jump straight to alliance
    expect(player.relations[rival.id]).toBe('trade');
    expect(ruinsTile.hp).toBe(10);
    expect(ruinsTile.buildProgress).toBe(20);
  });

  it('transfers resources, repairs rival tiles, boosts relations/trust, adds chronicle entry, and enforces deterministic cooldown', () => {
    const w = makeFlatWorld();
    w.totalTicks = 200;
    const player = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== player.id && c.isAlive)!;
    player.relations[rival.id] = 'neutral';
    rival.relations[player.id] = 'neutral';
    player.diplomacyStandings = {
      [rival.id]: {
        otherCivId: rival.id,
        trust: 40,
        tier: 'wary',
        trend: 0,
        borderSmogSpillover: 0,
        embargoActive: false,
        sisterCityCompact: false,
        driverSummary: 'Baseline',
      },
    };
    rival.diplomacyStandings = {
      [player.id]: {
        otherCivId: player.id,
        trust: 40,
        tier: 'wary',
        trend: 0,
        borderSmogSpillover: 0,
        embargoActive: false,
        sisterCityCompact: false,
        driverSummary: 'Baseline',
      },
    };

    // Place a damaged, burning, partially built rival house
    const rt = w.tiles[35][35];
    rt.ownerCivId = rival.id;
    rt.structure = 'house';
    rt.maxHp = 100;
    rt.hp = 40;
    rt.onFire = 3;
    rt.buildProgress = 50;

    const startGold = player.gold;
    const rivalStartGold = rival.gold;
    const rivalStartFood = rival.food;
    const chronBefore = w.chronicle.length;

    const res = sendForeignAid(w, rival.id, 'reconstruction');
    expect(res.ok, res.reason).toBe(true);
    expect(player.gold).toBe(startGold - FOREIGN_AID_TIERS.reconstruction.goldCost);
    expect(rival.gold).toBe(rivalStartGold + FOREIGN_AID_TIERS.reconstruction.recipientGold);
    expect(rival.food).toBe(rivalStartFood + FOREIGN_AID_TIERS.reconstruction.recipientFood);
    expect(rt.onFire).toBe(0);
    expect(rt.hp).toBeGreaterThan(40);
    expect(rt.buildProgress).toBeGreaterThan(50);
    expect(res.rebuiltTiles).toBeGreaterThanOrEqual(1);

    // Trust 40 + 22 = 62 -> neutral promoted to trade!
    expect(res.trustAfter).toBe(62);
    expect(res.relationBefore).toBe('neutral');
    expect(res.relationAfter).toBe('trade');
    expect(player.relations[rival.id]).toBe('trade');
    expect(rival.relations[player.id]).toBe('trade');

    // Chronicle entry added
    expect(w.chronicle.length).toBeGreaterThan(chronBefore);
    expect(w.chronicle[0]?.text ?? w.chronicle[w.chronicle.length - 1]?.text).toMatch(/Reconstruction Grant/);

    // Prestige & trade bonus recorded
    const bonuses = computeTreasurySinkBonuses(w, player.id);
    expect(bonuses.aidPrestigeBonus).toBe(FOREIGN_AID_TIERS.reconstruction.prestigeGain);
    expect(bonuses.aidTradeBonusPct).toBe(FOREIGN_AID_TIERS.reconstruction.tradeBonusPct);

    // Cooldown enforced immediately and at +71 ticks
    const cdRes = sendForeignAid(w, rival.id, 'relief');
    expect(cdRes.ok).toBe(false);
    expect(cdRes.reason).toMatch(/cooldown/i);

    w.totalTicks = 200 + FOREIGN_AID_TIERS.reconstruction.cooldownTicks - 1;
    expect(sendForeignAid(w, rival.id, 'relief').ok).toBe(false);

    // Cooldown expires deterministically at +72 ticks; Marshall Plan pushes trust >= 65 -> alliance
    w.totalTicks = 200 + FOREIGN_AID_TIERS.reconstruction.cooldownTicks;
    const mpRes = sendForeignAid(w, rival.id, 'marshall_plan');
    expect(mpRes.ok, mpRes.reason).toBe(true);
    expect(mpRes.relationAfter).toBe('alliance');
    expect(player.relations[rival.id]).toBe('alliance');
    expect(FOREIGN_AID_TIER_ORDER).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// 3. Bespoke District Commissions & Serialization
// ---------------------------------------------------------------------------

describe('Bespoke District Commissions & Backward-Compatible Serialization', () => {
  it('validates unknown district, insufficient gold, duplicate permanent, and active timed commissions', () => {
    const w = makeFlatWorld();
    const player = w.getChosenCiv();

    // Unknown district
    expect(listDistrictCommissions(w, 999)).toEqual([]);
    const missingRes = commissionDistrictUpgrade(w, 999, 'grand_boulevard_beautification');
    expect(missingRes.ok).toBe(false);
    expect(missingRes.reason).toMatch(/not found/i);

    // Add player district with tiles
    const dist = addPlayerDistrict(w, 7, 'Imperial Quarter', [
      [30, 30],
      [31, 30],
      [30, 31],
    ]);
    w.tiles[30][30].landValue = 40;
    w.tiles[30][30].pollution = 50;
    w.tiles[30][30].maxHp = 200;
    w.tiles[30][30].hp = 90;
    w.tiles[30][30].blightLevel = 45;
    // Multi-tile vacant building footprint (2x1) to verify setVacancy clears every cell
    w.tiles[30][30].multiTileOrigin = { x: 30, y: 30 };
    w.tiles[30][30].multiTileSize = { w: 2, h: 1 };
    w.tiles[30][30].vacantSince = 100;
    w.tiles[30][31].multiTileOrigin = { x: 30, y: 30 };
    w.tiles[30][31].multiTileSize = { w: 2, h: 1 };
    w.tiles[30][31].vacantSince = 100;

    // Insufficient gold
    player.gold = 100;
    expect(commissionDistrictUpgrade(w, dist.id, 'grand_boulevard_beautification').ok).toBe(false);

    // Fund and commission permanent upgrades
    player.gold = 100_000;
    w.totalTicks = 500;
    const knowledgeBefore = player.knowledge;

    const c1 = commissionDistrictUpgrade(w, dist.id, 'grand_boulevard_beautification');
    expect(c1.ok, c1.reason).toBe(true);
    expect(c1.affectedTiles).toBe(3);
    expect(w.tiles[30][30].landValue).toBeGreaterThan(40);
    expect(player.gold).toBe(100_000 - DISTRICT_COMMISSION_DEFS.grand_boulevard_beautification.goldCost);

    // Duplicate permanent rejected
    const c1Dup = commissionDistrictUpgrade(w, dist.id, 'grand_boulevard_beautification');
    expect(c1Dup.ok).toBe(false);
    expect(c1Dup.reason).toMatch(/already completed/i);

    // Cultural endowment boosts knowledge
    const c2 = commissionDistrictUpgrade(w, dist.id, 'civic_cultural_endowment');
    expect(c2.ok).toBe(true);
    expect(player.knowledge).toBe(knowledgeBefore + 40);

    // Smart grid scrubs local pollution
    const c3 = commissionDistrictUpgrade(w, dist.id, 'smart_grid_modernization');
    expect(c3.ok).toBe(true);
    expect(w.tiles[30][30].pollution).toBeLessThan(50);

    // Timed Heritage Facade Restoration restores HP, clears abandonedTicks, sets renewal shield
    const c4 = commissionDistrictUpgrade(w, dist.id, 'heritage_facade_restoration');
    expect(c4.ok).toBe(true);
    expect(w.tiles[30][30].hp).toBe(200);
    expect(w.tiles[30][30].blightLevel).toBe(0);
    expect(w.tiles[30][30].vacantSince).toBeUndefined();
    expect(w.tiles[30][31].vacantSince).toBeUndefined();
    expect(dist.renewalUntilTick).toBe(500 + DISTRICT_COMMISSION_DEFS.heritage_facade_restoration.durationTicks!);

    // Active timed commission rejected while active
    expect(commissionDistrictUpgrade(w, dist.id, 'heritage_facade_restoration').ok).toBe(false);

    // Aggregate bonuses include all 4 commissions + monuments
    stamp3x3Monument(w, 40, 40, { era: 3, powered: true, buildProgress: 100 });
    expect(countCompletedSovereignMonuments(w, player.id)).toBe(1);
    const bonuses = computeTreasurySinkBonuses(w, player.id);
    expect(bonuses.monumentCount).toBe(1);
    expect(bonuses.monumentPrestige).toBe(SOVEREIGN_MONUMENT_AURA.prestigePerMonument);
    expect(bonuses.monumentTourismBonusPct).toBe(SOVEREIGN_MONUMENT_AURA.tourismAppealBonusPct);
    const dBonus = bonuses.districtBonuses.get(dist.id)!;
    expect(dBonus.activeCommissionIds).toHaveLength(DISTRICT_COMMISSION_ORDER.length);
    expect(dBonus.utilityDemandReductionPct).toBe(25);
    expect(dBonus.emissionsReductionPct).toBe(30);
    expect(dBonus.blightReductionPct).toBe(60); // 10 + 50

    // After timed commission expires, it can be re-commissioned
    w.totalTicks = 500 + DISTRICT_COMMISSION_DEFS.heritage_facade_restoration.durationTicks!;
    const listedAfterExpiry = listDistrictCommissions(w, dist.id);
    const heritageOpt = listedAfterExpiry.find((o) => o.commissionId === 'heritage_facade_restoration')!;
    expect(heritageOpt.status).toBe('available');
    expect(heritageOpt.canCommission).toBe(true);
    expect(commissionDistrictUpgrade(w, dist.id, 'heritage_facade_restoration').ok).toBe(true);
  });

  it('round-trips TreasurySinkState cleanly and defaults gracefully for legacy undefined saves', () => {
    // Legacy undefined / null / corrupted inputs
    expect(deserializeTreasurySinks(undefined)).toEqual(createDefaultTreasurySinks());
    expect(deserializeTreasurySinks(null)).toEqual(createDefaultTreasurySinks());
    expect(deserializeTreasurySinks('bad-data')).toEqual(createDefaultTreasurySinks());
    expect(
      deserializeTreasurySinks({
        foreignAidCooldowns: { bad: 10, 2: -5, 3: 400 },
        foreignAidHistory: [
          { targetCivId: 3, tier: 'invalid_tier' },
          { targetCivId: -1, tier: 'relief' },
          null,
        ],
        districtCommissions: [
          { districtId: 1, commissionId: 'unknown' },
          { districtId: -2, commissionId: 'smart_grid_modernization' },
        ],
        aidPrestigeBonus: 999,
        aidTradeBonusPct: 999,
      })
    ).toEqual({
      foreignAidCooldowns: { 3: 400 },
      foreignAidHistory: [],
      totalAidGoldSent: 0,
      aidPrestigeBonus: 30,
      aidTradeBonusPct: 25,
      districtCommissions: [],
      totalCommissionGoldSpent: 0,
    });

    // Full round-trip
    const w = makeFlatWorld();
    w.totalTicks = 120;
    const player = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== player.id && c.isAlive)!;
    const dist = addPlayerDistrict(w, 12, 'Old Harbor', [[32, 32]]);

    expect(sendForeignAid(w, rival.id, 'relief').ok).toBe(true);
    expect(commissionDistrictUpgrade(w, dist.id, 'civic_cultural_endowment').ok).toBe(true);
    expect(commissionDistrictUpgrade(w, dist.id, 'heritage_facade_restoration').ok).toBe(true);

    const json = JSON.stringify(serializeTreasurySinks(player.treasurySinks));
    const restored = deserializeTreasurySinks(JSON.parse(json));
    expect(restored).toEqual(player.treasurySinks);
  });
});

// ---------------------------------------------------------------------------
// 4. UI Panel ViewModel & Safe HTML Escaping
// ---------------------------------------------------------------------------

describe('Treasury Sinks UI Panel', () => {
  it('renders accessible HTML with affordability states, cooldowns, and strict HTML escaping', () => {
    const w = makeFlatWorld();
    const player = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== player.id && c.isAlive)!;
    rival.name = 'Evil <script>alert(1)</script> "Realm"';
    addPlayerDistrict(w, 3, '<b>Neon</b> & Arts', [[33, 33]]);

    player.era = 2; // too early for Age III monument
    player.gold = 3000; // can afford Relief (2500), not Reconstruction (10000)

    const vm = buildTreasurySinksViewModel(w)!;
    expect(vm.monument.canBuild).toBe(false);
    expect(vm.monument.disabledReason).toMatch(/Age III/i);

    const html = renderTreasurySinksHtml(w);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>Neon</b>');
    expect(html).toContain(escHtml(rival.name));
    expect(html).toContain(escHtml('<b>Neon</b> & Arts'));
    expect(html).toContain('data-sink-action="arm-monument"');
    expect(html).toContain('data-sink-action="send-aid"');
    expect(html).toContain('data-sink-action="commission-district"');
    expect(html).toContain('disabled aria-disabled="true"');
  });
});
