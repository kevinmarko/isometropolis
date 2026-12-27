import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { SCENARIO_DEFS } from '../sim/scenarios.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

describe('player auto-build defaults to off everywhere', () => {
  it('starts off for the player and on for rivals in a new standard world', () => {
    const w = cachedWorldFromKey('player-autobuild:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    expect(w.getChosenCiv().autoBuild).toBe(false);
    const rivals = w.civs.filter((c) => c.id !== w.chosenCivId);
    expect(rivals.length).toBeGreaterThan(0);
    for (const r of rivals) expect(r.autoBuild).toBe(true);
  });

  it('starts off for the player in a solo world (no rivals)', () => {
    const w = new WorldState('living_pantheon', 2026, false, { rivals: false });
    expect(w.civs).toHaveLength(1);
    expect(w.getChosenCiv().autoBuild).toBe(false);
  });

  it('starts off for the player and on for rivals in scenarios', () => {
    const sc = SCENARIO_DEFS.gridlock_bay;
    const w = new WorldState(sc.preset, sc.seed);
    w.startScenario('gridlock_bay');
    expect(w.getChosenCiv().autoBuild).toBe(false);
    const rivals = w.civs.filter((c) => c.id !== w.chosenCivId);
    expect(rivals.length).toBeGreaterThan(0);
    for (const r of rivals) expect(r.autoBuild).toBe(true);
  });

  it('starts off for the player and on for rivals in Showcase City', () => {
    const w = cachedWorldFromKey('player-autobuild:showcase', () => createShowcaseMetropolis());
    expect(w.getChosenCiv().autoBuild).toBe(false);
    const rivals = w.civs.filter((c) => c.id !== w.chosenCivId);
    expect(rivals.length).toBeGreaterThan(0);
    for (const r of rivals) expect(r.autoBuild).toBe(true);
  });

  it('persists default false and opt-in true across ticks and save/load', () => {
    const w = cachedWorldFromKey('player-autobuild:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    w.stepWorldTick();
    expect(w.getChosenCiv().autoBuild).toBe(false);
    const savedOff = WorldState.deserialize(w.serialize());
    expect(savedOff.getChosenCiv().autoBuild).toBe(false);
    for (const r of savedOff.civs.filter((c) => c.id !== savedOff.chosenCivId)) {
      expect(r.autoBuild).toBe(true);
    }

    savedOff.getChosenCiv().autoBuild = true;
    savedOff.stepWorldTick();
    expect(savedOff.getChosenCiv().autoBuild).toBe(true);
    const savedOn = WorldState.deserialize(savedOff.serialize());
    expect(savedOn.getChosenCiv().autoBuild).toBe(true);
  });

  it('renders #autobuild-switch unchecked initially in index.html', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      readFileSync(filePath: string, encoding: string): string;
    };
    const repoRoot = decodeURIComponent(new URL('../../', import.meta.url).pathname);
    const html = fsMod.readFileSync(`${repoRoot}index.html`, 'utf8');
    const match = html.match(/<input[^>]*id="autobuild-switch"[^>]*>/);
    expect(match).not.toBeNull();
    expect(match![0]).not.toMatch(/\bchecked\b/);
  });
});
