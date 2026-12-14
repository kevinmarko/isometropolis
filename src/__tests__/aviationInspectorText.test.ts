/**
 * The Living Inspector card for each modular airport piece, through `HudView.updateInspector` (what a click runs):
 * the tier, and for a piece that is built but not working, the reason instead of "add one".
 */
import { describe, expect, it } from 'vitest';
import { stampAirportDemo } from '../sim/aviationDemo.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import type { WorldState } from '../sim/engine.ts';
import { inspectNotes } from '../ui/inspectNotes.ts';
import { HudView } from '../ui/hud.ts';
import { addPowerPlant, makeFlatAviationWorld } from './helpers/aviationWorld.ts';

/** Demo layout tiles (stampAirportDemo at 40,40), including second tiles of the two-wide pieces. */
const PIECES: Array<[number, number, string]> = [
  [40, 40, 'Airfield'],
  [43, 41, 'Airfield'],
  [40, 42, 'Airport Terminal'],
  [41, 42, 'Airport Terminal'],
  [40, 43, 'Control Tower'],
  [42, 42, 'Jet Bridge'],
  [43, 42, 'Aircraft Hangar'],
  [42, 43, 'Airport Terminal'],
];

function airport(): WorldState {
  const w = makeFlatAviationWorld(3);
  stampAirportDemo(w, 40, 40, 3);
  addPowerPlant(w, 37, 41);
  evaluateCitySystems(w);
  return w;
}

/** Text of the inspector's airport card (the block that starts with the piece name). */
function card(w: WorldState, x: number, y: number): string {
  const el = { innerHTML: '', textContent: '', querySelector: () => null };
  const hud = Object.assign(Object.create(HudView.prototype), { inspectorEl: el }) as HudView;
  hud.updateInspector(w.tiles[y][x], w, false);
  const m = /<div class="insp-upgrade">\s*<div class="insp-k"><strong>(?:🛬|🗼|🛄|🏗️|🌉)[\s\S]*?<\/div>\s*<\/div>/u.exec(el.innerHTML);
  return (m?.[0] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

describe('airport inspector card', () => {
  it('shows tier 3 on every piece of a finished international airport', () => {
    const w = airport();
    for (const [x, y, name] of PIECES) {
      const text = card(w, x, y);
      expect(text, `${x},${y}`).toContain(name);
      expect(text).toContain('International airport (tier 3 of 3)');
      expect(text).toContain('Working: Tower 1 · Terminals 2 · Hangars 1 · Jet bridges 1');
      expect(text).toContain('office and tech growth by 22%');
      expect(text).not.toMatch(/Next:|⚠|_|undefined|NaN/);
    }
  });

  it('says a built piece has no power instead of asking for another one', () => {
    const w = airport();
    w.tiles[42][42].powered = false; // jet bridge
    const text = card(w, 40, 40);
    expect(text).toContain('(tier 2 of 3)');
    expect(text).toContain('The Jet Bridge has no power: connect it to power.');
    expect(text).not.toContain('Add a Jet Bridge');
  });

  it('names what is unfinished, and still asks for what is really missing', () => {
    const w = airport();
    w.tiles[42][43].buildProgress = 40; // hangar
    w.tiles[42][42].structure = 'none'; // jet bridge demolished
    const text = card(w, 43, 42);
    expect(text).toContain('The Aircraft Hangar is still being built.');
    expect(text).toContain('Next: Add a Jet Bridge (Age III) to make it an international airport.');
    expect(text).not.toContain('a Hangar,');
    expect(inspectNotes(w, w.tiles[40][40]).some((n) => n.kind === 'airport' && n.text.includes('Aircraft Hangar is still being built'))).toBe(true);
  });

  it('gives the real reason when the airfield is on fire, on a closed airport', () => {
    const w = airport();
    w.tiles[40][40].onFire = 10;
    const text = card(w, 40, 42);
    expect(text).toContain('not open yet (tier 0 of 3)');
    expect(text).toContain('The Airfield is on fire.');
    expect(text).not.toContain('Finish building');
    expect(text).not.toContain('No airport');
  });

  it('groups identical problems with a count and uses the card names', () => {
    const w = airport();
    w.tiles[42][40].powered = false; // first terminal
    w.tiles[43][41].powered = false; // second terminal
    const text = card(w, 40, 40);
    expect(text).toContain('2 Airport Terminals have no power: connect them to power.');
    expect(text.match(/have no power/g)).toHaveLength(1);
    const note = inspectNotes(w, w.tiles[40][40]).find((n) => n.kind === 'airport')!;
    expect(note.text).toContain('2 Airport Terminals have no power');
    expect(note.text).not.toContain('Add a');
  });

  it('gives the sidebar note the real reason for a burning airfield', () => {
    const w = airport();
    w.tiles[40][40].onFire = 10;
    const note = inspectNotes(w, w.tiles[40][40]).find((n) => n.kind === 'airport')!;
    expect(note.text).toContain('the Airfield is on fire');
    expect(note.text).not.toContain('Finish building');
  });

  it('tells a lone piece to get an Airfield', () => {
    const w = makeFlatAviationWorld(3);
    const t = w.tiles[50][50];
    t.ownerCivId = w.chosenCivId;
    t.structure = 'hangar';
    expect(card(w, 50, 50)).toContain('Build an Airfield next to it');
  });
});
