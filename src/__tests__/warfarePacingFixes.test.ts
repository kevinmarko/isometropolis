import { describe, expect, it } from 'vitest';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { WORLD_SIM_TIMEOUT_MS } from './support/timeouts.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { stepInvasionsTick, triggerInvasionEvent } from '../sim/warfare.ts';
import {
  TENSION_RAID_GRACE_TICKS,
  invasionCooldownTicks,
  stepScoutAndTensionTick,
} from '../sim/worldTension.ts';

describe('warfare pacing fixes (PR #22 review)', () => {
  it('showcase: first raid is not before the grace tick and raids respect the post-invasion cooldown', async () => {
    const w = createShowcaseMetropolis();
    expect(w.warfarePacingMode).toBe('dynamic_tension');
    const starts: number[] = [];
    const ends: number[] = [];
    let prev = false;
    for (let i = 0; i < 130; i++) {
      w.stepWorldTick();
      w.stepRealtime(1.35);
      const active = w.invasions.some((v) => v.active);
      if (active && !prev) starts.push(w.totalTicks);
      if (!active && prev) ends.push(w.totalTicks);
      prev = active;
      await yieldToEventLoop();
    }
    for (const s of starts) expect(s).toBeGreaterThanOrEqual(TENSION_RAID_GRACE_TICKS.dynamic_tension);
    // Scout alert precedes arrival by 2 ticks; the alert itself must be past the cooldown.
    const minCd = invasionCooldownTicks('dynamic_tension', 'flashpoint');
    for (let i = 1; i < starts.length; i++) {
      expect(starts[i] - ends[i - 1]).toBeGreaterThanOrEqual(minCd);
    }
  }, WORLD_SIM_TIMEOUT_MS);

  it('a new alert is blocked inside the post-invasion cooldown', () => {
    const w = new WorldState('living_pantheon', 909);
    w.totalTicks = 200;
    w.lastInvasionEndTick = 190;
    stepScoutAndTensionTick(w, false, { ...w.getWorldTension(), tier: 'flashpoint', score: 90 });
    expect(w.pendingScoutAlert).toBeNull();
    w.lastInvasionEndTick = 200 - invasionCooldownTicks('dynamic_tension', 'flashpoint');
    stepScoutAndTensionTick(w, false, { ...w.getWorldTension(), tier: 'flashpoint', score: 90 });
    expect(w.pendingScoutAlert).not.toBeNull();
  });

  it('mythic spoils are not paid twice across a save/load round trip', () => {
    const w = new WorldState('living_pantheon', 910);
    w.setWarfarePacingMode('mythic_trials');
    const inv = triggerInvasionEvent(w, 'warband')!;
    expect(inv.spoilsAwarded).toBe(false);
    const leader = w.units.find((u) => u.id === inv.leaderUnitId)!;
    leader.hp = 0;
    const chosen = w.getChosenCiv();
    const g0 = chosen.gold;
    stepInvasionsTick(w, false);
    expect(chosen.gold - g0).toBeGreaterThanOrEqual(60);
    expect(w.invasions[0].spoilsAwarded).toBe(true);

    const restored = WorldState.deserialize(w.serialize());
    expect(restored.invasions[0].spoilsAwarded).toBe(true);
    const rc = restored.getChosenCiv();
    const before = rc.gold;
    stepInvasionsTick(restored, false);
    expect(rc.gold).toBe(before);

    // Legacy save without the flag and an already-dead leader defaults to awarded.
    const legacy = WorldState.deserialize(w.serialize());
    delete (legacy.invasions[0] as { spoilsAwarded?: boolean }).spoilsAwarded;
    const lc = legacy.getChosenCiv();
    const lb = lc.gold;
    stepInvasionsTick(legacy, false);
    expect(lc.gold).toBe(lb);
  });

  it('a pending scout alert does not freeze when auto-spawn is off', () => {
    const w = new WorldState('living_pantheon', 911);
    w.pendingScoutAlert = {
      id: 'x',
      kind: 'warband',
      direction: 'North',
      ticksUntilArrival: 2,
      estimatedStrength: 500,
    };
    stepInvasionsTick(w, false);
    expect(w.pendingScoutAlert).toBeNull();
  });

  it('lastScoutResolvedTick and lastInvasionEndTick survive serialize/deserialize', () => {
    const w = new WorldState('living_pantheon', 912);
    w.lastScoutResolvedTick = 41;
    w.lastInvasionEndTick = 77;
    const r = WorldState.deserialize(w.serialize());
    expect(r.lastScoutResolvedTick).toBe(41);
    expect(r.lastInvasionEndTick).toBe(77);
  });

  it('switching to Peaceful with a pending alert uses a mode-specific message', () => {
    const w = new WorldState('living_pantheon', 913);
    w.pendingScoutAlert = {
      id: 'y',
      kind: 'warband',
      direction: 'East',
      ticksUntilArrival: 1,
      estimatedStrength: 500,
    };
    w.setWarfarePacingMode('peaceful_builder');
    expect(w.chronicle.some((c) => c.text.includes('Deterred by your bolstered defenses'))).toBe(false);
    expect(w.chronicle.some((c) => c.text.includes('stood down'))).toBe(true);
  });
});
