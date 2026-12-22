// @ts-ignore raw HTML check
import indexHtml from '../../index.html?raw';
import { describe, expect, it } from 'vitest';
import { generateCitizenFeed } from '../sim/citizenFeed.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluatePlacementSynergy } from '../sim/placementSynergy.ts';
import { renderCitizenFeedHtml } from '../ui/citizenFeedView.ts';

describe('Placement Synergy Preview & Clickable Citizen Feed', () => {
  it('scores positive and negative local placement synergies and skips non-placement tools', () => {
    const w = new WorldState();
    expect(evaluatePlacementSynergy(w, 'inspect', 30, 30)).toBeNull();
    expect(evaluatePlacementSynergy(w, 'smite_clear', 30, 30)).toBeNull();

    // Spot with adjacent road + nearby park -> great positive residential score
    w.tiles[30][30].terrain = 'grass';
    w.tiles[30][30].elevation = 1;
    w.tiles[30][31].structure = 'road';
    w.tiles[31][30].structure = 'park';
    const goodSpot = evaluatePlacementSynergy(w, 'zone_res', 30, 30);
    expect(goodSpot).not.toBeNull();
    expect(goodSpot!.total).toBeGreaterThanOrEqual(10);
    expect(goodSpot!.grade).toBe('great');
    expect(goodSpot!.factors.length).toBeGreaterThan(0);

    // Spot near factory + encampment -> negative score
    w.tiles[45][45].terrain = 'grass';
    w.tiles[45][45].elevation = 1;
    w.tiles[45][46].structure = 'factory';
    w.tiles[46][45].hasEncampment = true;
    const poorSpot = evaluatePlacementSynergy(w, 'zone_res', 45, 45);
    expect(poorSpot).not.toBeNull();
    expect(poorSpot!.total).toBeLessThan(0);
    expect(poorSpot!.grade).toBe('poor');

    // Seawall beside coastal lowland earns positive Coastal Shield bonus
    w.tiles[55][55].terrain = 'water';
    w.tiles[55][55].elevation = 0;
    w.tiles[55][56].terrain = 'grass';
    w.tiles[55][56].elevation = 1;
    w.tiles[55][57].terrain = 'grass';
    w.tiles[55][57].elevation = 1;
    const wallSyn = evaluatePlacementSynergy(w, 'civ_seawall', 57, 55);
    expect(wallSyn).not.toBeNull();
    expect(wallSyn!.total).toBeGreaterThan(0);
  });

  it('generates deterministic clickable citizen posts referencing real city tiles without advancing ctx.rng()', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();

    // Inject a jammed road and an informal encampment owned by chosen civ
    const jamTile = w.tiles[28][28];
    jamTile.ownerCivId = civ.id;
    jamTile.structure = 'road';
    jamTile.trafficLoad = 92;

    const campTile = w.tiles[32][33];
    campTile.ownerCivId = civ.id;
    campTile.structure = 'park';
    campTile.hasEncampment = true;

    let rngCalled = 0;
    const origRng = w.rng.bind(w);
    w.rng = () => {
      rngCalled++;
      return origRng();
    };
    const posts = generateCitizenFeed(w);
    expect(rngCalled).toBe(0);
    expect(posts.length).toBeGreaterThanOrEqual(2);
    expect(posts.some((p) => p.tag === '#Transit' && p.tile?.x === 28 && p.tile?.y === 28)).toBe(true);
    expect(posts.some((p) => p.tag === '#Housing' && p.tile?.x === 33 && p.tile?.y === 32)).toBe(true);

    const html = renderCitizenFeedHtml(posts, civ.mayorReport);
    expect(html).toContain('data-focus-x="28"');
    expect(html).toContain('data-focus-y="28"');
    expect(html).toContain('#Transit');

    // Verify HTML hooks for Wave 2 UI
    expect(indexHtml).toContain('id="btn-citizen-pulse"');
    expect(indexHtml).toContain('id="citizen-pulse-popover"');
    expect(indexHtml).toContain('id="city-mayor-climate-section"');
    expect(indexHtml).toContain('data-tool="civ_mayors_statue"');
  });
});
