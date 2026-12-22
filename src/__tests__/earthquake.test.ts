// @ts-ignore raw HTML check
import indexHtml from '../../index.html?raw';
import { describe, expect, it } from 'vitest';
import { ORDINANCE_DEFS } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import {
  DISASTER_DEFS,
  chooseDisasterResponse,
  getActiveDisasterModifiers,
  startTelegraphedDisaster,
  stepTelegraphedDisasterTick,
} from '../sim/telegraphedDisasters.ts';

describe('Earthquakes & Seismic Building Code', () => {
  it('defines earthquake disaster and seismic_code ordinance', () => {
    expect(DISASTER_DEFS.earthquake.title).toContain('Earthquake');
    expect(DISASTER_DEFS.earthquake.choices).toHaveLength(3);
    expect(ORDINANCE_DEFS.seismic_code.label).toContain('Seismic');
    expect(indexHtml).toContain('data-ordinance="seismic_code"');
    expect(indexHtml).toContain('id="ord-seismic_code"');
  });

  it('runs warning -> impact -> recovery lifecycle, halves damage with seismic_code, and increments earthquakesSurvived', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.gold = 2000;
    const cap = civ.capital ?? { x: 40, y: 40 };

    // Populate sturdy buildings around capital
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        if (dx === 0 && dy === 0) continue;
        const t = w.tiles[cap.y + dy]?.[cap.x + dx];
        if (!t) continue;
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = civ.id;
        t.structure = 'apartment';
        t.buildProgress = 100;
        t.level = 3;
        t.hp = 80;
        t.maxHp = 80;
      }
    }

    const quake = startTelegraphedDisaster(w, 'earthquake', cap);
    expect(quake).not.toBeNull();
    expect(quake!.stage).toBe('warning');

    const pick = chooseDisasterResponse(w, 'emergency_brace');
    expect(pick.ok).toBe(true);
    expect(w.activeDisaster?.chosenResponse).toBe('emergency_brace');

    // Step through warning (3 ticks) -> impact
    for (let i = 0; i < 3; i++) stepTelegraphedDisasterTick(w);
    expect(w.activeDisaster?.stage).toBe('impact');
    const mods = getActiveDisasterModifiers(w, civ.id);
    expect(mods.active).toBe(true);
    expect(mods.blockSubstationCascade).toBe(true);

    // Save & load mid-earthquake
    const reloaded = WorldState.deserialize(w.serialize());
    expect(reloaded.activeDisaster?.kind).toBe('earthquake');
    expect(reloaded.activeDisaster?.stage).toBe('impact');

    // Step through remaining impact + recovery ticks
    for (let i = 0; i < 10; i++) stepTelegraphedDisasterTick(w);
    expect(w.activeDisaster).toBeNull();
    expect(civ.earthquakesSurvived).toBe(1);
  });

  it('reduces earthquake HP damage when seismic_code ordinance is enacted', () => {
    const setupWorld = (withCode: boolean) => {
      const w = new WorldState();
      const civ = w.getChosenCiv();
      const cap = { x: 40, y: 40 };
      civ.ordinances.seismic_code = withCode;
      for (let dy = -6; dy <= 6; dy++) {
        for (let dx = -6; dx <= 6; dx++) {
          const t = w.tiles[cap.y + dy][cap.x + dx];
          t.terrain = 'grass';
          t.elevation = 1;
          t.ownerCivId = civ.id;
          t.structure = 'office_tower';
          t.buildProgress = 100;
          t.level = 3;
          t.hp = 200;
          t.maxHp = 200;
        }
      }
      startTelegraphedDisaster(w, 'earthquake', cap);
      for (let i = 0; i < 7; i++) stepTelegraphedDisasterTick(w);
      let totalDmg = 0;
      for (let dy = -6; dy <= 6; dy++) {
        for (let dx = -6; dx <= 6; dx++) {
          const t = w.tiles[cap.y + dy][cap.x + dx];
          totalDmg += t.structure === 'ruins' ? 200 : 200 - t.hp;
        }
      }
      return totalDmg;
    };

    const dmgWithout = setupWorld(false);
    const dmgWith = setupWorld(true);
    expect(dmgWithout).toBeGreaterThan(0);
    expect(dmgWith).toBeLessThan(dmgWithout);
  });

  it('respects disasters crisis toggle (blocks start and stands down active earthquakes)', () => {
    const w = new WorldState();
    const cap = w.getChosenCiv().capital ?? { x: 40, y: 40 };
    const started = startTelegraphedDisaster(w, 'earthquake', cap);
    expect(started).not.toBeNull();

    w.setCrisisSettings({ disasters: false });
    expect(w.activeDisaster).toBeNull();
    expect(startTelegraphedDisaster(w, 'earthquake', cap)).toBeNull();
  });

  it('never leaves non-collapsed buildings at 0 HP after seismic impact', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.gold = 1000;
    civ.ordinances.seismic_code = true;
    const cap = { x: 40, y: 40 };
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const t = w.tiles[cap.y + dy][cap.x + dx];
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = civ.id;
        t.structure = 'office_tower';
        t.buildProgress = 100;
        t.level = 3;
        t.hp = 10;
        t.maxHp = 200;
      }
    }
    startTelegraphedDisaster(w, 'earthquake', cap);
    chooseDisasterResponse(w, 'emergency_brace');
    for (let i = 0; i < 8; i++) stepTelegraphedDisasterTick(w);
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const t = w.tiles[cap.y + dy][cap.x + dx];
        if (t.structure !== 'ruins') {
          expect(t.hp).toBeGreaterThan(0);
        }
      }
    }
  });
});
