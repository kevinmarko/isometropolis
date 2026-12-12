/** City milestones: one-time goals for the player's city that pay a reward. */
import type { Civilization, MilestoneNotice, WorldContext } from '../types.ts';

export interface MilestoneDef {
  id: string;
  /** Short name shown in the banner and in City Hall. */
  title: string;
  /** Plain-language instruction: what to do to earn it. */
  goal: string;
  reward: { gold?: number; faith?: number; lore?: number };
}

export interface MilestoneProgress {
  def: MilestoneDef;
  have: number;
  need: number;
  /** Pace year it was earned; undefined while still open. */
  earnedYear?: number;
}

export const MILESTONES: readonly MilestoneDef[] = [];

export function getMilestoneProgress(_ctx: WorldContext, _civ: Civilization): MilestoneProgress[] {
  return [];
}

/** Records newly met goals on the civ and pays their rewards. Returns what to announce, or null. */
export function stepMilestonesTick(_ctx: WorldContext, _civ: Civilization): MilestoneNotice | null {
  return null;
}
