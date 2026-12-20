import { describe, expect, it } from 'vitest';
import { parseSmartToolClick } from '../ui/smartToolClick.ts';

/** A target whose `closest()` finds `btn`, the way a click on an icon inside a button does. */
function targetFinding(btn: { dataset: Record<string, string> } | null): EventTarget {
  return { closest: () => btn } as unknown as EventTarget;
}

describe('parseSmartToolClick', () => {
  it('gives null when the click is not on a Smart Fix button', () => {
    expect(parseSmartToolClick(null)).toBeNull();
    expect(parseSmartToolClick(targetFinding(null))).toBeNull();
    // A button that is found but names no tool is not a Smart Fix button either.
    expect(parseSmartToolClick(targetFinding({ dataset: {} }))).toBeNull();
  });

  it('reads the tool and the tile it should be armed at', () => {
    const btn = { dataset: { smartTool: 'smite_clear', tileX: '3', tileY: '4' } };
    expect(parseSmartToolClick(targetFinding(btn))).toEqual({ tool: 'smite_clear', tile: { x: 3, y: 4 } });
  });

  it('leaves out the tile when the button has no tile attributes (Demolish only arms the tool)', () => {
    const result = parseSmartToolClick(targetFinding({ dataset: { smartTool: 'smite_clear' } }));
    expect(result).toEqual({ tool: 'smite_clear' });
    expect(result).not.toHaveProperty('tile');
  });

  it('passes the road style through', () => {
    const btn = { dataset: { smartTool: 'road', smartRoadStyle: 'avenue', tileX: '10', tileY: '20' } };
    expect(parseSmartToolClick(targetFinding(btn))).toEqual({ tool: 'road', roadStyle: 'avenue', tile: { x: 10, y: 20 } });
  });

  it('leaves out the tile when the coordinates are not numbers', () => {
    const btn = { dataset: { smartTool: 'smite_clear', tileX: 'abc', tileY: '4' } };
    const result = parseSmartToolClick(targetFinding(btn));
    expect(result).toEqual({ tool: 'smite_clear' });
    expect(result).not.toHaveProperty('tile');
  });

  it('leaves out the tile when only one coordinate is there', () => {
    const result = parseSmartToolClick(targetFinding({ dataset: { smartTool: 'smite_clear', tileY: '4' } }));
    expect(result).not.toHaveProperty('tile');
  });

  it('still parses a target with no closest() but its own data-smart-tool (the stub-document fallback)', () => {
    const stub = { dataset: { smartTool: 'smite_clear', tileX: '1', tileY: '2' } } as unknown as EventTarget;
    expect(parseSmartToolClick(stub)).toEqual({ tool: 'smite_clear', tile: { x: 1, y: 2 } });
  });

  it('gives null for a target with no closest() and no data-smart-tool', () => {
    expect(parseSmartToolClick({ dataset: {} } as unknown as EventTarget)).toBeNull();
    expect(parseSmartToolClick({} as unknown as EventTarget)).toBeNull();
  });
});
