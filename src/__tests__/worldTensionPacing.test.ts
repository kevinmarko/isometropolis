import { describe, expect, it } from 'vitest';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { WORLD_SIM_TIMEOUT_MS } from './support/timeouts.ts';
import { WorldState } from '../sim/engine.ts';
import { stepInvasionsTick } from '../sim/warfare.ts';
import {
  WARFARE_PACING_DEFS,
  evaluateWorldTension,
  stepScoutAndTensionTick,
} from '../sim/worldTension.ts';
import { ModalsController } from '../ui/modals.ts';

function stripChosenGarrison(world: WorldState): void {
  const chosenId = world.chosenCivId;
  world.units = world.units.filter(
    (u) =>
      u.civId !== chosenId ||
      (u.role !== 'soldier' &&
        u.role !== 'archer' &&
        u.role !== 'ranger' &&
        u.role !== 'cavalry' &&
        u.role !== 'paladin' &&
        u.role !== 'siege' &&
        u.role !== 'mage' &&
        u.role !== 'warship' &&
        u.role !== 'avatar' &&
        u.role !== 'sapper' &&
        u.role !== 'airship')
  );
  for (const row of world.tiles) {
    for (const t of row) {
      if (
        t.ownerCivId === chosenId &&
        (t.structure === 'watchtower' ||
          t.structure === 'citadel' ||
          t.structure === 'barracks' ||
          t.structure === 'sea_fort' ||
          t.structure === 'wall' ||
          t.structure === 'gate')
      ) {
        t.structure = 'none';
      }
    }
  }
}

describe('World Tension, Early Scout Warnings & Warfare Pacing Modes', () => {
  it('raises unprotectedWealthFactor & tension score from high gold/wonder/diplomacy and lowers tension with watchtowers, citadels, and combat units', () => {
    const world = new WorldState('living_pantheon', 101);
    const chosen = world.getChosenCiv();
    chosen.autoBuild = false;
    stripChosenGarrison(world);

    chosen.era = 1;
    chosen.gold = 90;
    chosen.wonderBuilt = false;
    const baseline = evaluateWorldTension(world);
    expect(baseline.pacingMode).toBe('dynamic_tension');
    expect(baseline.unprotectedWealthFactor).toBe(0);
    expect(baseline.garrisonDeterrence).toBe(0);
    expect(baseline.tier).toBe('serene');

    // Accumulate high unprotected treasury + Wonder + Era 3 prosperity
    chosen.era = 3;
    chosen.gold = 950;
    chosen.wonderBuilt = true;
    const wealthyUnguarded = evaluateWorldTension(world);
    expect(wealthyUnguarded.unprotectedWealthFactor).toBeGreaterThanOrEqual(30);
    expect(wealthyUnguarded.score).toBeGreaterThan(baseline.score + 25);
    expect(['armed_standoff', 'flashpoint']).toContain(wealthyUnguarded.tier);

    // Add diplomatic friction (war + embargo + low trust + conquest doctrine)
    const rival = world.civs.find((c) => c.id !== chosen.id && c.isAlive)!;
    world.setDiplomacy(chosen.id, rival.id, 'war');
    chosen.doctrine = 'conquest';
    if (!chosen.diplomacyStandings) chosen.diplomacyStandings = {};
    chosen.diplomacyStandings[rival.id] = {
      otherCivId: rival.id,
      trust: 18,
      tier: 'hostile',
      trend: -2,
      borderSmogSpillover: 0,
      embargoActive: true,
      sisterCityCompact: false,
      driverSummary: 'Hostile border embargo',
    };
    const flashpoint = evaluateWorldTension(world);
    expect(flashpoint.diplomaticFrictionFactor).toBeGreaterThanOrEqual(30);
    expect(flashpoint.score).toBeGreaterThanOrEqual(75);
    expect(flashpoint.tier).toBe('flashpoint');

    // Reset war/doctrine to isolate garrison deterrence suppressing wealth tension
    world.setDiplomacy(chosen.id, rival.id, 'neutral');
    chosen.doctrine = 'balanced';
    delete chosen.diplomacyStandings[rival.id];

    const preDefense = evaluateWorldTension(world);
    const cap = chosen.capital!;
    // Place 2 Watchtowers & 1 Citadel on owned land near capital + muster combat units
    const defenseCoords = [
      { x: cap.x + 2, y: cap.y + 2, st: 'watchtower' as const },
      { x: cap.x + 3, y: cap.y + 2, st: 'watchtower' as const },
      { x: cap.x + 2, y: cap.y + 3, st: 'citadel' as const },
    ];
    for (const d of defenseCoords) {
      const tile = world.tiles[d.y][d.x];
      tile.ownerCivId = chosen.id;
      tile.terrain = 'grass';
      tile.elevation = 1;
      tile.structure = d.st;
      tile.buildProgress = 100;
      tile.hp = 200;
      tile.maxHp = 200;
      tile.multiTileOrigin = null;
    }
    for (let i = 0; i < 4; i++) {
      world.spawnUnit({
        role: i % 2 === 0 ? 'paladin' : 'soldier',
        civId: chosen.id,
        x: cap.x + 0.5,
        y: cap.y + 0.5,
        tx: cap.x + 0.5,
        ty: cap.y + 0.5,
        state: 'patrol',
        homeX: cap.x,
        homeY: cap.y,
        carryType: 'none',
        carryAmount: 0,
        hp: 160,
        maxHp: 160,
        attack: 24,
        cooldown: 0,
        era: 3,
        animPhase: 0,
        stateTimer: 1,
      });
    }

    const defended = evaluateWorldTension(world);
    expect(defended.garrisonDeterrence).toBeGreaterThanOrEqual(35);
    expect(defended.unprotectedWealthFactor).toBeLessThan(preDefense.unprotectedWealthFactor);
    expect(defended.score).toBeLessThan(25);
    expect(defended.tier).toBe('serene');
    expect(defended.driverSummary).toContain('Watchtower');
  });

  it('suppresses random auto-invasions across 40+ ticks in peaceful_builder while still allowing explicit triggerInvasion', async () => {
    const world = new WorldState('living_pantheon', 202);
    const chosen = world.getChosenCiv();
    chosen.autoBuild = false;
    stripChosenGarrison(world);
    chosen.era = 4;
    chosen.gold = 2000;
    chosen.wonderBuilt = true;
    world.year = 8;

    world.setWarfarePacingMode('peaceful_builder');
    expect(world.warfarePacingMode).toBe('peaceful_builder');
    expect(WARFARE_PACING_DEFS.peaceful_builder.allowAutoSpawn).toBe(false);
    expect(world.getWorldTension().score).toBeLessThanOrEqual(20);
    expect(world.getWorldTension().tier).toBe('serene');

    for (let i = 0; i < 60; i++) {
      chosen.gold = 2000;
      world.stepWorldTick();
      expect(world.pendingScoutAlert).toBeNull();
      expect(world.getActiveInvasionEvent()).toBeNull();
      await yieldToEventLoop();
    }
    expect(world.invasions.length).toBe(0);

    // Explicit manual trial still works 100% immediately
    const manualInvasion = world.triggerInvasion('warband');
    expect(manualInvasion).not.toBeNull();
    expect(manualInvasion!.kind).toBe('warband');
    expect(world.getActiveInvasionEvent()?.id).toBe(manualInvasion!.id);
  }, WORLD_SIM_TIMEOUT_MS);

  it('emits a 2-tick pendingScoutAlert and Warmaster Korin urgent warning in dynamic_tension, then spawns that exact kind at 0', () => {
    const world = new WorldState('living_pantheon', 303);
    const chosen = world.getChosenCiv();
    chosen.autoBuild = false;
    stripChosenGarrison(world);
    chosen.era = 3;
    chosen.gold = 1400;
    chosen.wonderBuilt = true;
    // Past the new-game grace period (TENSION_RAID_GRACE_TICKS), so tension may trigger scouting.
    world.totalTicks = 60;

    expect(world.warfarePacingMode).toBe('dynamic_tension');
    expect(evaluateWorldTension(world).score).toBeGreaterThanOrEqual(50);

    // Tick 1: emits 2-tick Scout Warning instead of blind instant spawn
    world.stepWorldTick();
    stripChosenGarrison(world);
    chosen.gold = 1400;

    expect(world.getActiveInvasionEvent()).toBeNull();
    expect(world.pendingScoutAlert).not.toBeNull();
    const alert = world.pendingScoutAlert!;
    expect(alert.ticksUntilArrival).toBe(2);
    expect(alert.estimatedStrength).toBeGreaterThan(0);
    expect(
      world.chronicle.some((c) => c.text.includes('🔭 SCOUT SIGHTING:') && c.text.includes(alert.kind))
    ).toBe(true);

    // Warmaster Korin reports urgent Scout Warning + World Tension details
    const marshalAt2 = world.getOracles().find((o) => o.id === 'marshal')!;
    expect(marshalAt2.status).toBe('urgent');
    expect(marshalAt2.summary).toContain(`🔭 SCOUT WARNING (${alert.direction}): Raiders arriving in 2 tick(s)!`);
    expect(marshalAt2.details[0]).toContain('World Tension:');
    expect(marshalAt2.details[0]).toContain('Garrison Deterrence:');

    // Tick 2: ticks down to 1
    world.stepWorldTick();
    stripChosenGarrison(world);
    chosen.gold = 1400;
    expect(world.getActiveInvasionEvent()).toBeNull();
    expect(world.pendingScoutAlert?.ticksUntilArrival).toBe(1);

    const marshalAt1 = world.getOracles().find((o) => o.id === 'marshal')!;
    expect(marshalAt1.status).toBe('urgent');
    expect(marshalAt1.summary).toContain('arriving in 1 tick(s)!');

    // Tick 3: ticks down to 0 and spawns invasion of that exact kind
    world.stepWorldTick();
    expect(world.pendingScoutAlert).toBeNull();
    const activeInv = world.getActiveInvasionEvent();
    expect(activeInv).not.toBeNull();
    expect(activeInv!.kind).toBe(alert.kind);
  });

  it('causes scouting raiders to back down when garrison deterrence drops tension < 25 or when switched to peaceful_builder', () => {
    // Case A: Bolstering garrison deterrence during the 2-tick warning window
    const worldA = new WorldState('living_pantheon', 404);
    const civA = worldA.getChosenCiv();
    civA.autoBuild = false;
    stripChosenGarrison(worldA);
    civA.era = 3;
    civA.gold = 900;
    civA.wonderBuilt = true;
    // Past the new-game grace period (TENSION_RAID_GRACE_TICKS), so tension may trigger scouting.
    worldA.totalTicks = 60;

    worldA.stepWorldTick();
    expect(worldA.pendingScoutAlert?.ticksUntilArrival).toBe(2);

    // Build Citadels + Watchtowers + Avatar/Paladins to surge garrisonDeterrence to 50 and drop tension < 25
    const capA = civA.capital!;
    for (let i = 0; i < 3; i++) {
      const t = worldA.tiles[capA.y + 2][capA.x + 1 + i];
      t.ownerCivId = civA.id;
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'citadel';
      t.buildProgress = 100;
      t.multiTileOrigin = null;
    }
    for (let i = 0; i < 5; i++) {
      worldA.spawnUnit({
        role: 'paladin',
        civId: civA.id,
        x: capA.x + 0.5,
        y: capA.y + 0.5,
        tx: capA.x + 0.5,
        ty: capA.y + 0.5,
        state: 'patrol',
        homeX: capA.x,
        homeY: capA.y,
        carryType: 'none',
        carryAmount: 0,
        hp: 200,
        maxHp: 200,
        attack: 30,
        cooldown: 0,
        era: 3,
        animPhase: 0,
        stateTimer: 1,
      });
    }
    expect(evaluateWorldTension(worldA).score).toBeLessThan(25);

    worldA.stepWorldTick(); // 2 -> 1
    expect(worldA.pendingScoutAlert?.ticksUntilArrival).toBe(1);
    worldA.stepWorldTick(); // 1 -> 0 -> back down!
    expect(worldA.pendingScoutAlert).toBeNull();
    expect(worldA.getActiveInvasionEvent()).toBeNull();
    expect(
      worldA.chronicle.some((c) =>
        c.text.includes('🛡️ Deterred by your bolstered defenses, the raiders withdrew!')
      )
    ).toBe(true);

    // Case B: Switching to peaceful_builder clears pendingScoutAlert
    const worldB = new WorldState('living_pantheon', 408);
    const civB = worldB.getChosenCiv();
    civB.autoBuild = false;
    stripChosenGarrison(worldB);
    civB.era = 3;
    civB.gold = 1100;
    civB.wonderBuilt = true;
    // Past the new-game grace period (TENSION_RAID_GRACE_TICKS), so tension may trigger scouting.
    worldB.totalTicks = 60;

    worldB.stepWorldTick();
    expect(worldB.pendingScoutAlert).not.toBeNull();

    worldB.setWarfarePacingMode('peaceful_builder');
    expect(worldB.pendingScoutAlert).toBeNull();
    worldB.stepWorldTick();
    worldB.stepWorldTick();
    expect(worldB.getActiveInvasionEvent()).toBeNull();
  });

  it('adds +25 base tension in mythic_trials and awards +60 Gold & +35 Faith bonus spoils on defeating an invasion', () => {
    const worldDyn = new WorldState('living_pantheon', 606);
    const worldMyth = new WorldState('living_pantheon', 606);
    stripChosenGarrison(worldDyn);
    stripChosenGarrison(worldMyth);
    worldMyth.setWarfarePacingMode('mythic_trials');

    const dynTension = evaluateWorldTension(worldDyn);
    const mythTension = evaluateWorldTension(worldMyth);
    expect(mythTension.score - dynTension.score).toBe(25);

    const civDyn = worldDyn.getChosenCiv();
    const civMyth = worldMyth.getChosenCiv();
    worldDyn.faith = 100;
    worldMyth.faith = 100;
    civDyn.gold = 200;
    civMyth.gold = 200;

    const invDyn = worldDyn.triggerInvasion('warband')!;
    const invMyth = worldMyth.triggerInvasion('warband')!;
    expect(invDyn).not.toBeNull();
    expect(invMyth).not.toBeNull();

    for (const id of invDyn.unitIds) {
      const u = worldDyn.units.find((unit) => unit.id === id);
      if (u) u.hp = 0;
    }
    for (const id of invMyth.unitIds) {
      const u = worldMyth.units.find((unit) => unit.id === id);
      if (u) u.hp = 0;
    }

    stepInvasionsTick(worldDyn, false);
    stepInvasionsTick(worldMyth, false);

    expect(civDyn.gold).toBe(265);
    expect(worldDyn.faith).toBe(130);
    // Mythic Trials grants +60 Gold and +35 Faith on top of normal spoils
    expect(civMyth.gold - civDyn.gold).toBe(60);
    expect(worldMyth.faith - worldDyn.faith).toBe(35);

    // Also verify Era 2+ periodic raid scout trigger at tick 18 in mythic_trials
    const worldPeriodic = new WorldState('living_pantheon', 612);
    worldPeriodic.setWarfarePacingMode('mythic_trials');
    const civP = worldPeriodic.getChosenCiv();
    civP.autoBuild = false;
    stripChosenGarrison(worldPeriodic);
    civP.era = 2;
    civP.gold = 100;
    worldPeriodic.totalTicks = 18;
    expect(evaluateWorldTension(worldPeriodic).tier).toBe('border_friction');
    stepScoutAndTensionTick(worldPeriodic, false);
    expect(worldPeriodic.pendingScoutAlert).not.toBeNull();
    expect(worldPeriodic.pendingScoutAlert?.ticksUntilArrival).toBe(2);
  });

  it('round-trips warfarePacingMode, worldTension, and pendingScoutAlert across serialize/deserialize and renderWorld/renderMiracles UI', () => {
    const world = new WorldState('living_pantheon', 707);
    const chosen = world.getChosenCiv();
    chosen.autoBuild = false;
    stripChosenGarrison(world);
    chosen.era = 3;
    chosen.gold = 1050;
    chosen.wonderBuilt = true;
    // Past the new-game grace period (TENSION_RAID_GRACE_TICKS), so tension may trigger scouting.
    world.totalTicks = 60;
    world.setWarfarePacingMode('mythic_trials');
    world.stepWorldTick();

    expect(world.warfarePacingMode).toBe('mythic_trials');
    expect(world.pendingScoutAlert).not.toBeNull();
    expect(world.worldTension).toBeDefined();

    const savedAlert = { ...world.pendingScoutAlert! };
    const savedTension = { ...world.worldTension! };

    const json = world.serialize();
    const restored = WorldState.deserialize(json);

    expect(restored.warfarePacingMode).toBe('mythic_trials');
    expect(restored.pendingScoutAlert).toEqual(savedAlert);
    expect(restored.worldTension).toEqual(savedTension);

    // Verify ModalsController renderWorld & renderMiracles include pacing buttons, tension readout, and scout banner
    const elements = new Map<string, any>();
    const makeEl = (id: string) => {
      let html = '';
      const listeners = new Map<string, Array<() => void>>();
      const el: any = {
        id,
        open: false,
        value: '',
        showModal() {
          this.open = true;
        },
        close() {
          this.open = false;
        },
        addEventListener(ev: string, cb: () => void) {
          const arr = listeners.get(ev) ?? [];
          arr.push(cb);
          listeners.set(ev, arr);
        },
        get innerHTML() {
          return html;
        },
        set innerHTML(v: string) {
          html = v;
        },
        querySelectorAll(selector: string) {
          if (selector === '[data-world-pacing-mode]') {
            return (['peaceful_builder', 'dynamic_tension', 'mythic_trials'] as const).map((m) => {
              let clickFn: (() => void) | null = null;
              return {
                dataset: { worldPacingMode: m },
                addEventListener(_ev: string, fn: () => void) {
                  clickFn = fn;
                },
                click() {
                  clickFn?.();
                },
              };
            });
          }
          if (selector === '[data-miracles-pacing-mode]') {
            return (['peaceful_builder', 'dynamic_tension', 'mythic_trials'] as const).map((m) => {
              let clickFn: (() => void) | null = null;
              return {
                dataset: { miraclesPacingMode: m },
                addEventListener(_ev: string, fn: () => void) {
                  clickFn = fn;
                },
                click() {
                  clickFn?.();
                },
              };
            });
          }
          return [];
        },
      };
      elements.set(id, el);
      return el;
    };

    const prevDoc = (globalThis as any).document;
    (globalThis as any).document = {
      getElementById(id: string) {
        return elements.get(id) ?? makeEl(id);
      },
    };
    try {
      const modals = new ModalsController({
        getState: () => restored,
        replaceState: () => {},
        focusTile: () => {},
        onStateMutated: () => {},
        saveToLocalStorage: () => {},
        loadFromLocalStorage: () => false,
      });

      modals.openWorld();
      const worldHtml = elements.get('world-dialog-body')!.innerHTML as string;
      expect(worldHtml).toContain('Warfare &amp; Threat Pacing Mode');
      expect(worldHtml).toContain('Peaceful Builder');
      expect(worldHtml).toContain('Dynamic Tension');
      expect(worldHtml).toContain('Mythic Trials');
      expect(worldHtml).toContain('SCOUT WARNING');
      expect(worldHtml).toContain('Garrison Deterrence');

      modals.openMiracles();
      const miraclesHtml = elements.get('miracles-dialog-body')!.innerHTML as string;
      expect(miraclesHtml).toContain('Warfare &amp; Threat Pacing Mode');
      expect(miraclesHtml).toContain('SCOUT WARNING');
      expect(miraclesHtml).toContain('World Tension:');
    } finally {
      (globalThis as any).document = prevDoc;
    }
  });
});
