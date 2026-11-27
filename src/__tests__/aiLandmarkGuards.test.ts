/**
 * PR #13 review follow-ups (docs/reviews/pr13-review.md), wishlist only (the 300-tick whole-world check is in
 * aiGrowth.test.ts, which runs in the heavy project):
 * - F1: the five AI landmarks stay out of the player's auto-build wishlist.
 * - F2: "one of each" landmarks count copies under construction and this tick's placements.
 */
import { describe, expect, it } from 'vitest';
import { chooseAiBuild, createEmptyCounts } from '../sim/civAi.ts';
import type { CitySystemsReport } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import type { Civilization, StructureType, Tile } from '../types.ts';

const LANDMARKS: StructureType[] = ['lighthouse', 'cathedral', 'museum', 'service_plaza', 'observation_tower'];
const ONE_OF_EACH: StructureType[] = [...LANDMARKS, 'dock', 'mage_tower', 'airdock'];
const QUIET_SYS = { waterStageActive: false, wateredPct: 100, avgPollution: 0, poweredPct: 100 } as CitySystemsReport;

/** A world whose chosen AI civ owns a flat, empty arena; nothing but the wishlist is exercised. */
function arena(): { w: WorldState; civ: Civilization; player: Civilization } {
  const w = new WorldState();
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.civs.find((c) => c.id !== w.chosenCivId)!;
  const player = w.civs.find((c) => c.id === w.chosenCivId)!;
  for (const c of [civ, player]) {
    c.era = 3;
    c.population = 2500;
    c.housingCap = 25000;
    c.wonderBuilt = true;
    c.wood = c.stone = c.gold = 50000;
  }
  return { w, civ, player };
}

/** Walk the wishlist as if every pick were placed this tick; returns how often each kind was picked. */
function walk(
  w: WorldState,
  civ: Civilization,
  computer: boolean,
  tweak?: (stat: ReturnType<typeof createEmptyCounts>) => void
): Record<string, number> {
  const stat = createEmptyCounts();
  stat.farms = 10;
  stat.aqueducts = 2;
  stat.powerPlants = 1;
  stat.halls = 5;
  stat.parks = 99;
  stat.docks = 1;
  tweak?.(stat);
  const pending: Partial<Record<StructureType, number>> = {};
  // Every site probe succeeds, so only the guards decide
  const siteFor = (): Tile | null => w.tiles[50][50];
  for (let i = 0; i < 800; i++) {
    const d = chooseAiBuild(w, civ, stat, QUIET_SYS, 120, { computer, pending, tick: 1, siteFor });
    if (!d) break;
    pending[d] = (pending[d] ?? 0) + 1;
  }
  return pending as Record<string, number>;
}

describe('AI landmark wishes (wishlist only)', () => {
  it("the player's auto-build never wishes for the AI landmarks", () => {
    const { w, player } = arena();
    const picks = walk(w, player, false);
    for (const k of LANDMARKS) expect(picks[k] ?? 0, k).toBe(0);
    expect(picks.barracks).toBe(1);
  });

  it('a computer civ wishes for each landmark once per plan, and not while one is still being built', () => {
    const { w, civ } = arena();
    const picks = walk(w, civ, true);
    for (const k of LANDMARKS) expect(picks[k], k).toBe(1);
    const building = walk(w, civ, true, (stat) => {
      for (const k of ONE_OF_EACH) stat.unfinished[k] = 1;
    });
    for (const k of ONE_OF_EACH) expect(building[k] ?? 0, k).toBe(0);
  });
});
