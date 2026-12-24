import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  DISASTER_IMPACT_TICKS,
  DISASTER_RECOVERY_TICKS,
  DISASTER_WARNING_TICKS,
  DISASTER_WARNING_TICKS_BY_KIND,
  getActiveDisasterModifiers,
  stepTelegraphedDisasterTick,
} from '../sim/telegraphedDisasters.ts';

describe('Telegraphed multi-stage disasters with player trade-offs', () => {
  it('progresses warning (12t for a hurricane) -> impact (4t) -> recovery (2t) -> clear and honors player choice modifiers', () => {
    const w = new WorldState('living_pantheon', 4101);
    const civ = w.getChosenCiv();
    civ.gold = 200;

    // the landfall is given: this town stands by a pond, and ponds draw no hurricanes (hurricaneLandfall.test.ts)
    const d = w.startTelegraphedDisaster('hurricane', civ.capital!);
    expect(d).not.toBeNull();
    expect(w.activeDisaster?.stage).toBe('warning');
    expect(w.activeDisaster?.ticksRemainingInStage).toBe(DISASTER_WARNING_TICKS_BY_KIND.hurricane);

    // During warning: neutral modifiers until impact
    expect(getActiveDisasterModifiers(w, civ.id).active).toBe(false);

    // Player picks Fortify & Evacuate trade-off
    const goldBefore = civ.gold;
    const res = w.chooseDisasterResponse('fortify_evacuate');
    expect(res.ok).toBe(true);
    expect(civ.gold).toBe(goldBefore - 25);

    // Advance through warning ticks to impact
    for (let i = 0; i < DISASTER_WARNING_TICKS_BY_KIND.hurricane; i++) {
      w.totalTicks++;
      stepTelegraphedDisasterTick(w);
    }
    expect(w.activeDisaster?.stage).toBe('impact');
    expect(w.activeDisaster?.ticksRemainingInStage).toBe(DISASTER_IMPACT_TICKS);

    const mods = getActiveDisasterModifiers(w, civ.id);
    expect(mods.active).toBe(true);
    expect(mods.blockSubstationCascade).toBe(true);
    expect(mods.floodDamageMult).toBeLessThan(0.5);
    expect(mods.coastalIncomeMult).toBeLessThan(0.7);

    // Cannot change response after impact began
    const late = w.chooseDisasterResponse('keep_ports_open');
    expect(late.ok).toBe(false);

    // Round-trip save preserves activeDisaster mid-impact
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.activeDisaster?.kind).toBe('hurricane');
    expect(loaded.activeDisaster?.stage).toBe('impact');
    expect(loaded.activeDisaster?.chosenResponse).toBe('fortify_evacuate');

    // Advance through impact to recovery and resolution
    for (let i = 0; i < DISASTER_IMPACT_TICKS; i++) {
      w.totalTicks++;
      stepTelegraphedDisasterTick(w);
    }
    expect(w.activeDisaster?.stage).toBe('recovery');
    expect(w.activeDisaster?.ticksRemainingInStage).toBe(DISASTER_RECOVERY_TICKS);

    for (let i = 0; i < DISASTER_RECOVERY_TICKS; i++) {
      w.totalTicks++;
      stepTelegraphedDisasterTick(w);
    }
    expect(w.activeDisaster).toBeNull();
  });

  it('respects disasters crisis toggle (clears active disaster and yields neutral modifiers when off)', () => {
    const w = new WorldState('living_pantheon', 4102);
    w.startTelegraphedDisaster('heatwave');
    expect(w.activeDisaster).not.toBeNull();
    w.setCrisisSettings({ disasters: false });
    expect(w.activeDisaster).toBeNull();
    expect(getActiveDisasterModifiers(w, w.chosenCivId).active).toBe(false);
  });

  it('triggers heatwave water/health modifiers, blizzard traffic load modifiers, and visual impact effects', () => {
    const w = new WorldState('living_pantheon', 4103);
    const civ = w.getChosenCiv();
    civ.gold = 300;
    const fxBefore = w.effects.length;

    w.startTelegraphedDisaster('heatwave');
    expect(w.chooseDisasterResponse('water_rationing').ok).toBe(true);
    for (let i = 0; i < DISASTER_WARNING_TICKS; i++) {
      w.totalTicks++;
      stepTelegraphedDisasterTick(w);
    }
    expect(w.effects.length).toBeGreaterThan(fxBefore);
    const heatMods = getActiveDisasterModifiers(w, civ.id);
    expect(heatMods.waterDemandMult).toBeLessThan(1);

    w.startTelegraphedDisaster('blizzard');
    expect(w.chooseDisasterResponse('keep_commerce_moving').ok).toBe(true);
    for (let i = 0; i < DISASTER_WARNING_TICKS; i++) {
      w.totalTicks++;
      stepTelegraphedDisasterTick(w);
    }
    const blizzMods = getActiveDisasterModifiers(w, civ.id);
    expect(blizzMods.trafficLoadBonus).toBeGreaterThanOrEqual(12);
    expect(blizzMods.healthDelta).toBeLessThan(0);

    // district_heating_boost blocks substation cascades, keeps 1.0x power demand, and adds +4 health
    w.startTelegraphedDisaster('blizzard');
    expect(w.chooseDisasterResponse('district_heating_boost').ok).toBe(true);
    for (let i = 0; i < DISASTER_WARNING_TICKS; i++) {
      w.totalTicks++;
      stepTelegraphedDisasterTick(w);
    }
    const heatBoostMods = getActiveDisasterModifiers(w, civ.id);
    expect(heatBoostMods.blockSubstationCascade).toBe(true);
    expect(heatBoostMods.powerDemandMult).toBe(1);
    expect(heatBoostMods.healthDelta).toBe(4);

    // Restoring with disasters disabled clears activeDisaster and blocks response choices
    const snap = w.toSnapshot();
    snap.crisisSettings = {
      ...(snap.crisisSettings ?? {
        enabled: true,
        disasters: true,
        powerGrid: true,
        waterPressure: true,
        supplyChain: true,
        raids: true,
        aiWars: true,
      }),
      disasters: false,
    };
    w.restoreFromSnapshot(snap);
    expect(w.activeDisaster).toBeNull();
    expect(w.chooseDisasterResponse('plow_and_shelter').ok).toBe(false);
  });
});
