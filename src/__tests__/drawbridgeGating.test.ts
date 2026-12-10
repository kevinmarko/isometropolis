import { afterEach, describe, expect, it } from 'vitest';
import {
  clearDrawbridgeLiftPhases,
  isDrawbridgeBlocked,
  setDrawbridgeLiftPhase,
} from '../render3d/dynamic/drawbridgeState.ts';
import type { Tile } from '../types.ts';

const tile = (structure: string, open = false) => ({ structure, drawbridgeOpen: open }) as unknown as Tile;

describe('isDrawbridgeBlocked', () => {
  afterEach(() => clearDrawbridgeLiftPhases());

  it('falls back to the sim flag when no phase is published', () => {
    expect(isDrawbridgeBlocked(tile('drawbridge', true), 3, 4)).toBe(true);
    expect(isDrawbridgeBlocked(tile('drawbridge', false), 3, 4)).toBe(false);
  });

  it('stays blocked after the flag clears while the leaves are still raised', () => {
    setDrawbridgeLiftPhase(3, 4, 0.6);
    expect(isDrawbridgeBlocked(tile('drawbridge', false), 3, 4)).toBe(true);
  });

  it('unblocks once the published phase settles to 0', () => {
    setDrawbridgeLiftPhase(3, 4, 0.6);
    setDrawbridgeLiftPhase(3, 4, 0);
    expect(isDrawbridgeBlocked(tile('drawbridge', false), 3, 4)).toBe(false);
  });

  it('phase is per tile', () => {
    setDrawbridgeLiftPhase(3, 4, 1);
    expect(isDrawbridgeBlocked(tile('drawbridge', false), 5, 4)).toBe(false);
  });

  it('never blocks non-drawbridge tiles or missing tiles', () => {
    setDrawbridgeLiftPhase(3, 4, 1);
    expect(isDrawbridgeBlocked(tile('road', true), 3, 4)).toBe(false);
    expect(isDrawbridgeBlocked(undefined, 3, 4)).toBe(false);
  });
});
