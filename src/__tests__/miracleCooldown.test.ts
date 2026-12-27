import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { SOLAR_INSPIRATION_COOLDOWN_TICKS, miracleCooldownRemaining, miracleCooldownTicks } from '../sim/pantheon.ts';
// @ts-ignore vite ?raw imports (no vite/client types in this tsconfig)
import hudSrc from '../ui/hud.ts?raw';
// @ts-ignore vite ?raw imports
import modalsSrc from '../ui/modals.ts?raw';
// @ts-ignore vite ?raw imports
import pantheonModalViewSrc from '../ui/pantheonModalView.ts?raw';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

const HERE = [{ x: 30, y: 30 }];

function miracleWorld(): WorldState {
  const w = cachedWorldFromKey('default', () => new WorldState());
  w.infiniteMana = false;
  w.faith = 5000;
  w.maxFaith = 5000;
  // A flat dry patch so every cast has somewhere legal to land
  for (let y = 15; y <= 45; y++) {
    for (let x = 15; x <= 45; x++) {
      const t = w.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
    }
  }
  return w;
}

const inspire = (w: WorldState) => w.applyToolToTiles('sun_inspire', HERE);

describe('Solar Inspiration recharge', () => {
  it('only Solar Inspiration has a wait, and it is about 8 ticks', () => {
    expect(SOLAR_INSPIRATION_COOLDOWN_TICKS).toBe(8);
    expect(miracleCooldownTicks('sun_inspire')).toBe(SOLAR_INSPIRATION_COOLDOWN_TICKS);
    expect(miracleCooldownTicks('rain_cloud')).toBe(0);
    expect(miracleCooldownTicks('summon_avatar')).toBe(0);
  });

  it('a second Solar Inspiration waits, costs nothing and says how long', () => {
    const w = miracleWorld();
    expect(inspire(w).appliedCount).toBe(1);
    const faith = w.faith;
    const lore = w.getChosenCiv().knowledge;
    const second = inspire(w);
    expect(second.appliedCount).toBe(0);
    expect(second.faithSpent).toBe(0);
    expect(second.reason).toBe(`Solar Inspiration is still recharging. Ready again in ${SOLAR_INSPIRATION_COOLDOWN_TICKS} ticks.`);
    expect(w.faith).toBe(faith);
    expect(w.getChosenCiv().knowledge).toBe(lore);
  });

  it('guiding another civ does not skip the recharge', () => {
    const w = miracleWorld();
    const first = w.getChosenCiv().id;
    expect(inspire(w).appliedCount).toBe(1);
    // "Guide civ" in the Pantheon panel: the next caster has never cast, the god still has to wait
    expect(w.setChosenCiv(w.civs.find((c) => c.id !== first)!.id)).toBe(true);
    const faith = w.faith;

    const hover = w.previewToolDetails('sun_inspire', HERE);
    expect(hover.validTiles).toBe(0);
    expect(hover.label).toMatch(/recharging/);

    const again = inspire(w);
    expect(again.appliedCount).toBe(0);
    expect(again.faithSpent).toBe(0);
    expect(again.reason).toBe(`Solar Inspiration is still recharging. Ready again in ${SOLAR_INSPIRATION_COOLDOWN_TICKS} ticks.`);
    expect(w.faith).toBe(faith);

    w.totalTicks += SOLAR_INSPIRATION_COOLDOWN_TICKS;
    expect(inspire(w).appliedCount).toBe(1);
  });

  // No DOM in these tests, so the two buttons are pinned by the rule they call
  it('the HUD button and the Miracles dialog count the same wait', () => {
    for (const src of [hudSrc, `${modalsSrc}\n${pantheonModalViewSrc}`]) {
      expect(src).toMatch(/miracleRechargeRemaining\(state\.civs,/);
      expect(src).not.toContain('miracleCooldownRemaining');
    }
  });

  it('is ready again after the wait and not one tick sooner', () => {
    const w = miracleWorld();
    inspire(w);
    w.totalTicks += SOLAR_INSPIRATION_COOLDOWN_TICKS - 1;
    const early = inspire(w);
    expect(early.appliedCount).toBe(0);
    expect(early.reason).toMatch(/in 1 tick\./);
    w.totalTicks += 1;
    expect(inspire(w).appliedCount).toBe(1);
  });

  it('counts down as the world ticks', () => {
    const w = miracleWorld();
    inspire(w);
    w.stepWorldTick();
    w.stepWorldTick();
    expect(miracleCooldownRemaining(w.getChosenCiv(), 'sun_inspire', w.totalTicks)).toBe(SOLAR_INSPIRATION_COOLDOWN_TICKS - 2);
  });

  it('the hover card says it is recharging before the click', () => {
    const w = miracleWorld();
    inspire(w);
    const hover = w.previewToolDetails('sun_inspire', HERE);
    expect(hover.validTiles).toBe(0);
    expect(hover.label).toMatch(/recharging/);
  });

  it('other miracles can still be cast while it recharges', () => {
    const w = miracleWorld();
    inspire(w);
    expect(w.applyToolToTiles('rain_cloud', HERE).appliedCount).toBe(1);
    expect(w.applyToolToTiles('rain_cloud', HERE).appliedCount).toBe(1);
  });

  it('Infinite Mana has no wait', () => {
    const w = miracleWorld();
    w.infiniteMana = true;
    expect(inspire(w).appliedCount).toBe(1);
    expect(inspire(w).appliedCount).toBe(1);
    expect(w.previewToolDetails('sun_inspire', HERE).validTiles).toBeGreaterThan(0);
  });

  it('turning Infinite Mana on skips a wait already running', () => {
    const w = miracleWorld();
    inspire(w);
    w.infiniteMana = true;
    expect(inspire(w).appliedCount).toBe(1);
  });

  it('undo takes the wait back with the cast', () => {
    const w = miracleWorld();
    inspire(w);
    expect(w.undo().restored).toBe(true);
    expect(inspire(w).appliedCount).toBe(1);
  });

  it('a refused cast adds no undo step', () => {
    const w = miracleWorld();
    inspire(w);
    inspire(w);
    expect(w.undo().restored).toBe(true);
    expect(w.canUndo()).toBe(false);
  });

  it('the wait survives save and load', () => {
    const w = miracleWorld();
    inspire(w);
    w.totalTicks += 3;
    for (const back of [WorldState.deserialize(w.serialize()), WorldState.deserialize(JSON.stringify(w.toSnapshot()))]) {
      expect(miracleCooldownRemaining(back.getChosenCiv(), 'sun_inspire', back.totalTicks)).toBe(SOLAR_INSPIRATION_COOLDOWN_TICKS - 3);
      back.infiniteMana = false;
      back.faith = 5000;
      expect(back.applyToolToTiles('sun_inspire', HERE).appliedCount).toBe(0);
    }
  });

  it('an old save has no wait, and a damaged value never blocks for longer than one wait', () => {
    const w = miracleWorld();
    const snap = w.toSnapshot();
    for (const c of snap.civs) delete c.miracleReadyTick;
    const old = WorldState.deserialize(JSON.stringify(snap));
    expect(miracleCooldownRemaining(old.getChosenCiv(), 'sun_inspire', old.totalTicks)).toBe(0);
    const civ = old.getChosenCiv();
    civ.miracleReadyTick = { sun_inspire: 1e12 };
    expect(miracleCooldownRemaining(civ, 'sun_inspire', old.totalTicks)).toBe(SOLAR_INSPIRATION_COOLDOWN_TICKS);
    civ.miracleReadyTick = { sun_inspire: 'soon' as unknown as number };
    expect(miracleCooldownRemaining(civ, 'sun_inspire', old.totalTicks)).toBe(0);
  });
});
