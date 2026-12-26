import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  renderMiraclesViewHtml,
  renderOraclesViewHtml,
  renderPantheonViewHtml,
  renderWorldViewHtml,
} from '../ui/pantheonModalView.ts';

function makeWorld() {
  const state = new WorldState('living_pantheon', 42);
  const chosen = state.getChosenCiv();
  return { state, chosen };
}

describe('pantheonModalView pure HTML builders', () => {
  it('renders Pantheon sections, victory label, relics, civ cards, and escapes untrusted names', () => {
    const { state, chosen } = makeWorld();
    const rival = state.civs.find((c) => c.id !== chosen.id)!;
    const evilName = '<img src=x onerror="alert(1)"> & "Empire"';
    rival.name = evilName;

    const html = renderPantheonViewHtml({
      state,
      chosen,
      victoryLabelHtml: '🏆 Test Winner (CONQUEST, Yr 12)',
      relicSwapDraft: null,
    });

    expect(html).toContain('id="pantheon-deity-section"');
    expect(html).toContain('Pantheon Victory Conditions');
    expect(html).toContain('🏆 Test Winner (CONQUEST, Yr 12)');
    expect(html).toContain('id="pantheon-megaprojects-section"');
    expect(html).toContain('id="pantheon-competition-section"');
    expect(html).toContain('id="pantheon-regional-section"');
    expect(html).toContain('Champion War Relics Vault');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;Empire&quot;');
    expect(html).toContain('data-guide-civ="');
    expect(html).toContain('data-bless-supply="');
  });

  it('renders Oracles view with dilemma, petition, injected standings, deals, and advisor reports', () => {
    const { state, chosen } = makeWorld();
    state.activeDilemma = {
      id: 'd-test',
      kind: 'smog_walkout',
      title: 'Smog <Alert>',
      description: 'Citizens cough & demand action.',
      isCrisis: true,
      severity: 'urgent',
      choices: [],
    };
    state.pendingPetition = {
      id: 'pet-test',
      dealId: 'regional_highway_grant',
      title: 'Harbor "Charter"',
      advisorName: '<b>Vizier</b>',
      advisorRole: 'Trade',
      description: 'Open piers to merchants.',
      upsideSummary: '+12 Gold/t',
      downsideSummary: '+2 Smog',
      upfrontGold: 180,
      goldPerTick: 2.5,
    };

    const html = renderOraclesViewHtml({
      state,
      chosen,
      factionStandingsHtml: '<div data-stub="factions">Factions Grid</div>',
    });

    expect(html).toContain('Council Crisis');
    expect(html).toContain('Smog &lt;Alert&gt;');
    expect(html).toContain('Harbor &quot;Charter&quot;');
    expect(html).toContain('&lt;b&gt;Vizier&lt;/b&gt;');
    expect(html).toContain('<div data-stub="factions">Factions Grid</div>');
    expect(html).toContain('Municipal Business Deals &amp; Charters');
    expect(html).toContain('btn-open-pending-dilemma');
    expect(html).toContain('btn-decline-petition');
  });

  it('renders Miracles view with pacing controls, scout warning, quick powers, invasions, and daylight buttons', () => {
    const { state, chosen } = makeWorld();
    chosen.name = 'Sol <"City">';
    state.pendingScoutAlert = {
      id: 'scout-miracles',
      kind: 'raider_fleet',
      direction: 'East',
      estimatedStrength: 18,
      ticksUntilArrival: 3,
    };

    const html = renderMiraclesViewHtml({ state, chosen });

    expect(html).toContain('Sol &lt;&quot;City&quot;&gt;');
    expect(html).toContain('SCOUT WARNING (East)');
    expect(html).toContain('raider_fleet');
    expect(html).toContain('Warfare &amp; Threat Pacing Mode');
    expect(html).toContain('data-miracles-pacing-mode=');
    expect(html).toContain('data-quick-power="summon_avatar"');
    expect(html).toContain('data-quick-power="spawn_kraken"');
    expect(html).toContain('data-trigger-invasion="titan_siege"');
    expect(html).toContain('data-set-day="0.28"');
  });

  it('renders World view with escaped world name, injected sections, crisis switches, calendar pace, and scenarios', () => {
    const { state } = makeWorld();
    state.worldName = 'New <Eden> & "Bay"';
    state.pendingScoutAlert = {
      id: 'scout-world',
      kind: 'warband',
      direction: 'North',
      estimatedStrength: 12,
      ticksUntilArrival: 2,
    };

    const html = renderWorldViewHtml({
      state,
      savedGamesHtml: '<section id="stub-saves">Saved Slots</section>',
      playModePickerHtml: '<div id="stub-play-mode">Play Mode</div>',
      presetCardsHtml: '<button id="stub-preset">Preset</button>',
    });

    expect(html).toContain('value="New &lt;Eden&gt; &amp; &quot;Bay&quot;"');
    expect(html).toContain('<section id="stub-saves">Saved Slots</section>');
    expect(html).toContain('<div id="stub-play-mode">Play Mode</div>');
    expect(html).toContain('<button id="stub-preset">Preset</button>');
    expect(html).toContain('SCOUT WARNING (North)');
    expect(html).toContain('warband');
    expect(html).toContain('data-crisis-master="1"');
    expect(html).toContain('data-year-length=');
    expect(html).toContain('data-scenario-id=');
  });

  it('keeps pantheonModalView.ts free of DOM globals and slow-clock reads', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      readFileSync(filePath: string, encoding: string): string;
    };
    const repoRoot = decodeURIComponent(new URL('../../', import.meta.url).pathname);
    const src = fsMod.readFileSync(`${repoRoot}src/ui/pantheonModalView.ts`, 'utf8');

    expect(src).not.toContain('document.');
    expect(src).not.toContain('window.');
    expect(src).not.toMatch(/\.(?:year|month)\b(?!\w)/);
    expect(src).not.toMatch(/\[\s*['"`](?:year|month)['"`]\s*\]/);
  });
});
