import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { isCrisisEnabled } from '../sim/crisisSettings.ts';
import {
  CIVIC_SPECTACLE_STAGE_TICKS,
  getCivicSpectacleSubEventLabel,
  investCivicSpectacle,
  launchCivicSpectacle,
  stepCivicSpectacleTick,
} from '../sim/worldsFairGames.ts';
import { evaluateScenarioProgress } from '../sim/scenarios.ts';
import { stepSeaLevelTick } from '../sim/seaLevel.ts';
import {
  adjustBilateralTrust,
  getStandingWith,
  launchTourismRivalryCampaign,
  stepDiplomacyAndCompetitionTick,
  togglePlayerTradeEmbargo,
} from '../sim/diplomacy.ts';
import { executeEnvoyMission } from '../sim/envoysAndCharters.ts';
import {
  CLEAN_GRID_SEA_DROP_CM,
  REGIONAL_MEGAPROJECT_DEFS,
  REGIONAL_MEGAPROJECT_ORDER,
  launchRegionalMegaproject,
  stepRegionalMegaprojectTick,
} from '../sim/regionalMegaprojects.ts';

function prepSpectacleWorld(era: 1 | 2 | 3 = 3, relaxed = false): WorldState {
  const w = new WorldState('archipelago_realms', 404);
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = era;
  civ.population = 120;
  civ.housingCap = 200;
  civ.gold = 1200;
  w.faith = 300;
  if (relaxed) {
    w.crisisSettings.enabled = false;
  }
  return w;
}

describe('Endgame Loops: World Fair, City Games, 3 Scenarios & Deepened Diplomacy', () => {
  it('runs a 4-stage International Worlds Fair from bid_prep through legacy and sets worlds_fair:hosted', () => {
    const w = prepSpectacleWorld(3, false);
    const civ = w.getChosenCiv();
    const launch = launchCivicSpectacle(w, 'worlds_fair');
    expect(launch.ok).toBe(true);
    expect(w.activeCivicSpectacle?.stage).toBe('bid_prep');

    // Invest Gold and Faith in bid_prep
    expect(investCivicSpectacle(w, 'gold').ok).toBe(true);
    expect(investCivicSpectacle(w, 'faith').ok).toBe(true);
    const boosted = w.activeCivicSpectacle!.investCount;
    expect(boosted).toBe(2);

    // Compact serialize() & toSnapshot() round-trip preserves activeCivicSpectacle
    const restored = WorldState.deserialize(w.serialize());
    expect(restored.activeCivicSpectacle?.kind).toBe('worlds_fair');
    expect(restored.activeCivicSpectacle?.investCount).toBe(boosted);

    // Total stage duration = 3 + 4 + 4 + 2 = 13 ticks
    const totalTicks =
      CIVIC_SPECTACLE_STAGE_TICKS.bid_prep +
      CIVIC_SPECTACLE_STAGE_TICKS.buildout +
      CIVIC_SPECTACLE_STAGE_TICKS.main_event +
      CIVIC_SPECTACLE_STAGE_TICKS.legacy;

    for (let i = 0; i < totalTicks; i++) {
      stepCivicSpectacleTick(restored);
    }

    expect(restored.activeCivicSpectacle).toBeNull();
    expect(restored.completedCivicSpectacles).toHaveLength(1);
    expect(restored.completedCivicSpectacles[0].kind).toBe('worlds_fair');
    expect(civ.gold).toBeGreaterThan(0);

    // Old save compatibility: saves without activeCivicSpectacle deserialize safely to null / []
    const snap = w.toSnapshot();
    delete (snap as { activeCivicSpectacle?: unknown }).activeCivicSpectacle;
    delete (snap as { completedCivicSpectacles?: unknown }).completedCivicSpectacles;
    const legacyWorld = new WorldState('archipelago_realms', 1, true);
    legacyWorld.restoreFromSnapshot(snap, true);
    expect(legacyWorld.activeCivicSpectacle).toBeNull();
    expect(legacyWorld.completedCivicSpectacles).toEqual([]);
  });

  it('suppresses readiness issues on Continental City Games when relaxed mode is enabled', () => {
    const w = prepSpectacleWorld(3, true);
    expect(isCrisisEnabled(w, 'disasters')).toBe(false);
    expect(launchCivicSpectacle(w, 'city_games').ok).toBe(true);
    expect(w.activeCivicSpectacle?.issues).toEqual([]);
    for (let i = 0; i < 8; i++) {
      stepCivicSpectacleTick(w);
    }
    expect(w.activeCivicSpectacle?.issues).toEqual([]);
  });

  it('launches and evaluates all 3 new themed scenarios cleanly', () => {
    for (const id of ['alpine_ski_boom', 'zero_car_transit_city', 'storm_surge_survival'] as const) {
      const w = new WorldState();
      w.startScenario(id);
      expect(w.activeScenario?.id).toBe(id);
      expect(w.activeScenario?.objectives.length).toBeGreaterThanOrEqual(3);
      evaluateScenarioProgress(w);
      expect(w.activeScenario?.failed).toBe(false);
    }
  });

  it('registers clean_energy_grid & continental_games megaprojects and deepens rival diplomacy (embargo + tourism rivalry)', () => {
    expect(REGIONAL_MEGAPROJECT_ORDER).toContain('clean_energy_grid');
    expect(REGIONAL_MEGAPROJECT_ORDER).toContain('continental_games');
    expect(REGIONAL_MEGAPROJECT_DEFS.clean_energy_grid.mode).toBe('cooperative');
    expect(REGIONAL_MEGAPROJECT_DEFS.continental_games.mode).toBe('contested');

    const w = prepSpectacleWorld(3, false);
    const chosen = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== chosen.id && c.isAlive)!;
    expect(rival).toBeDefined();

    // Explicit Player Trade Embargo toggle + trust impact
    const embOn = togglePlayerTradeEmbargo(w, rival.id, chosen.id);
    expect(embOn.ok).toBe(true);
    expect(embOn.embargoActive).toBe(true);
    expect(getStandingWith(chosen, rival.id)?.playerEmbargoActive).toBe(true);

    // Tourism Rivalry promotional campaign
    const camp = launchTourismRivalryCampaign(w, rival.id, chosen.id);
    expect(camp.ok).toBe(true);
    expect(getStandingWith(chosen, rival.id)?.tourismCampaignTicks).toBeGreaterThan(0);

    // Lifting embargo restores non-embargoed standing
    const embOff = togglePlayerTradeEmbargo(w, rival.id, chosen.id);
    expect(embOff.ok).toBe(true);
    expect(embOff.embargoActive).toBe(false);
    expect(getStandingWith(chosen, rival.id)?.playerEmbargoActive).toBe(false);
  });

  it('clears playerEmbargoActive via counter_tariff_compact and adjustBilateralTrust and keeps it cleared on diplomacy tick', () => {
    const w = prepSpectacleWorld(3, false);
    const chosen = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== chosen.id && c.isAlive)!;
    chosen.gold = 2000;

    // 1) Envoy counter_tariff_compact clears both embargoActive & playerEmbargoActive
    expect(togglePlayerTradeEmbargo(w, rival.id, chosen.id).ok).toBe(true);
    expect(getStandingWith(chosen, rival.id)?.playerEmbargoActive).toBe(true);
    const envoy = executeEnvoyMission(w, rival.id, 'counter_tariff_compact', chosen.id);
    expect(envoy.ok).toBe(true);
    expect(getStandingWith(chosen, rival.id)?.embargoActive).toBe(false);
    expect(getStandingWith(chosen, rival.id)?.playerEmbargoActive).toBe(false);
    expect(getStandingWith(rival, chosen.id)?.playerEmbargoActive).toBe(false);
    stepDiplomacyAndCompetitionTick(w);
    expect(Boolean(getStandingWith(chosen, rival.id)?.playerEmbargoActive)).toBe(false);

    // 2) adjustBilateralTrust lifting trust >= 40 clears playerEmbargoActive & remains cleared after tick
    expect(togglePlayerTradeEmbargo(w, rival.id, chosen.id).ok).toBe(true);
    expect(getStandingWith(chosen, rival.id)?.playerEmbargoActive).toBe(true);
    adjustBilateralTrust(chosen, rival, 45, 'Diplomatic Detente');
    expect(getStandingWith(chosen, rival.id)?.trust).toBeGreaterThanOrEqual(40);
    expect(getStandingWith(chosen, rival.id)?.embargoActive).toBe(false);
    expect(getStandingWith(chosen, rival.id)?.playerEmbargoActive).toBe(false);
    stepDiplomacyAndCompetitionTick(w);
    expect(Boolean(getStandingWith(chosen, rival.id)?.playerEmbargoActive)).toBe(false);
  });

  it('awards exact clean_energy_grid and continental_games megaproject rewards without mutating hsrBorderLinks', () => {
    const w = prepSpectacleWorld(3, false);
    const chosen = w.getChosenCiv();
    chosen.hsrBorderLinks = 2;
    w.seaLevelCm = 10;

    expect(launchRegionalMegaproject(w, 'clean_energy_grid', chosen.id).ok).toBe(true);
    const mp1 = w.activeRegionalMegaproject!;
    mp1.contributionsByCiv[chosen.id] = 1;
    mp1.progressByCiv[chosen.id] = mp1.targetProgress + 20;
    const goldBeforeGrid = chosen.gold;
    const loreBeforeGrid = chosen.knowledge;
    stepRegionalMegaprojectTick(w);
    expect(w.activeRegionalMegaproject).toBeNull();
    expect(chosen.hsrBorderLinks).toBe(2);
    expect(chosen.gold - goldBeforeGrid).toBe(120);
    expect(chosen.knowledge - loreBeforeGrid).toBe(45);
    expect(w.seaLevelCm).toBe(10 - CLEAN_GRID_SEA_DROP_CM);
    expect(chosen.activeCharterBuffs?.some((b) => b.id === 'regional_megaproject' && b.healthBonus === 4)).toBe(true);

    expect(launchRegionalMegaproject(w, 'continental_games', chosen.id).ok).toBe(true);
    const mp2 = w.activeRegionalMegaproject!;
    mp2.contributionsByCiv[chosen.id] = 1;
    mp2.progressByCiv[chosen.id] = mp2.targetProgress + 20;
    chosen.festivalTimer = 0;
    const goldBeforeGames = chosen.gold;
    const loreBeforeGames = chosen.knowledge;
    stepRegionalMegaprojectTick(w);
    expect(w.activeRegionalMegaproject).toBeNull();
    expect(chosen.gold - goldBeforeGames).toBe(160);
    expect(chosen.knowledge - loreBeforeGames).toBe(45);
    expect(chosen.festivalTimer).toBeGreaterThanOrEqual(10);
    expect(chosen.activeCharterBuffs?.some((b) => b.id === 'regional_megaproject' && b.goldMult === 1.18)).toBe(true);
  });

  it('storm_surge_survival coastalShieldedPct measures chosen-civ coastline independently of rival coastlines', () => {
    const w = new WorldState('archipelago_realms', 404);
    w.startScenario('storm_surge_survival');
    const chosen = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== chosen.id && c.isAlive)!;

    for (const row of w.tiles) {
      for (const t of row) {
        t.terrain = 'grass';
        t.elevation = 2;
        t.structure = 'none';
        t.ownerCivId = null;
      }
    }
    // 2 shielded + 2 separated unshielded chosen-civ coastal lowland tiles, plus 10 unshielded rival tiles
    for (let x = 20; x <= 62; x++) {
      w.tiles[21][x].terrain = 'water';
      w.tiles[21][x].elevation = 0;
    }
    for (const x of [20, 21]) {
      const t = w.tiles[20][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = chosen.id;
      t.structure = 'seawall';
      t.buildProgress = 100;
    }
    for (const x of [40, 41]) {
      const t = w.tiles[20][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = chosen.id;
    }
    for (let x = 50; x <= 59; x++) {
      const t = w.tiles[20][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = rival.id;
    }

    stepSeaLevelTick(w);
    const scMid = evaluateScenarioProgress(w)!;
    const shieldObj = (s: typeof scMid) => s.objectives.find((o) => o.id === 'shield')!;
    expect(shieldObj(scMid).currentText).toBe('50%');
    expect(shieldObj(scMid).met).toBe(false);

    for (const x of [40, 41]) {
      w.tiles[20][x].structure = 'tidal_surge_barrier';
      w.tiles[20][x].buildProgress = 100;
    }
    stepSeaLevelTick(w);
    const scFull = evaluateScenarioProgress(w)!;
    expect(shieldObj(scFull).currentText).toBe('100%');
    expect(shieldObj(scFull).met).toBe(true);
  });

  it('200-tick Worlds Fair emits getCivicSpectacleSubEventLabel beats in chronicle during main_event', () => {
    const totalTicks =
      CIVIC_SPECTACLE_STAGE_TICKS.bid_prep +
      CIVIC_SPECTACLE_STAGE_TICKS.buildout +
      CIVIC_SPECTACLE_STAGE_TICKS.main_event +
      CIVIC_SPECTACLE_STAGE_TICKS.legacy;
    expect(totalTicks).toBe(200);

    const w = prepSpectacleWorld(3, false);
    expect(launchCivicSpectacle(w, 'worlds_fair').ok).toBe(true);
    const subLabels = new Set<string>();
    for (let i = 0; i < totalTicks; i++) {
      stepCivicSpectacleTick(w);
      const sp = w.activeCivicSpectacle;
      if (sp?.stage === 'main_event') {
        const lbl = getCivicSpectacleSubEventLabel(sp);
        if (lbl) subLabels.add(lbl);
      }
    }
    expect(subLabels.size).toBe(4);
    expect(w.chronicle.some((c) => c.text.includes('draws crowds'))).toBe(true);
  });
});
