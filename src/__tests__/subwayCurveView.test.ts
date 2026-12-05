import { describe, expect, it } from 'vitest';
import { subwayCurveViewAction } from '../ui/subwayCurveView.ts';

describe('subway building flips to the underground X-Ray view', () => {
  it('enters underground when the subway tool is selected on the surface (straight or curved)', () => {
    expect(subwayCurveViewAction('civ_subway', true, 'surface', false)).toBe('enter');
    expect(subwayCurveViewAction('civ_subway', false, 'surface', false)).toBe('enter');
  });

  it('does nothing for surface rail tools or when already underground', () => {
    expect(subwayCurveViewAction('civ_rail', true, 'surface', false)).toBeNull();
    expect(subwayCurveViewAction('civ_el_rail', true, 'surface', false)).toBeNull();
    expect(subwayCurveViewAction('civ_subway', true, 'underground', false)).toBeNull();
  });

  it('stays underground for companion underground tools (station, erase) and leaves for surface tools only when auto-opened', () => {
    expect(subwayCurveViewAction('civ_subway', false, 'underground', true)).toBeNull();
    expect(subwayCurveViewAction('civ_metro', false, 'underground', true)).toBeNull();
    expect(subwayCurveViewAction('smite_clear', false, 'underground', true)).toBeNull();
    expect(subwayCurveViewAction('civ_rail', true, 'underground', true)).toBe('leave');
    expect(subwayCurveViewAction('civ_road', false, 'underground', true)).toBe('leave');
    // the player opened the underground view themselves: stay put
    expect(subwayCurveViewAction('civ_rail', true, 'underground', false)).toBeNull();
    // already back on the surface
    expect(subwayCurveViewAction('civ_rail', false, 'surface', true)).toBeNull();
  });

  it('main.ts runs the switch on tool selection and curve toggle, and a manual toggle clears the flag', async () => {
    const fsMod = (await import('node:fs' as string)) as { readFileSync(p: string, enc: string): string };
    const src = fsMod.readFileSync(new URL('../main.ts', import.meta.url).pathname, 'utf-8');
    const select = src.slice(src.indexOf('function selectTool('), src.indexOf('function selectOverlay('));
    expect(select).toContain('syncSubwayCurveView()');
    const curve = src.slice(src.indexOf('function toggleCurveDragMode('), src.indexOf('function rotateActiveBuildingTool('));
    expect(curve).toContain('syncSubwayCurveView()');
    const toggle = src.slice(src.indexOf('function toggleUndergroundMode('), src.indexOf('function syncFollowCamUI('));
    expect(toggle).toContain('undergroundAutoForSubwayCurve = false');
  });
});
