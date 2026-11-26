import type { CrisisKind, CrisisSettings } from '../types.ts';

/**
 * Player-facing crisis switches ("relaxed mode"). Each crisis is gated where it is produced, so switching one
 * off removes its penalties, not just its warnings. The master `enabled` flag overrides every per-crisis flag.
 * Grid, water and supply gates apply to every civ, so AI rivals are not penalised when the player is not.
 */
export const CRISIS_KINDS: readonly CrisisKind[] = [
  'powerGrid',
  'waterPressure',
  'supplyChain',
  'raids',
  'aiWars',
  'disasters',
];

export interface CrisisDef {
  id: CrisisKind;
  label: string;
  summary: string;
}

export const CRISIS_DEFS: Record<CrisisKind, CrisisDef> = {
  powerGrid: {
    id: 'powerGrid',
    label: '⚡ Power Grid Crises',
    summary: 'Brownouts & blackouts: industry output loss, health & livability drag, peaking fuel bills.',
  },
  waterPressure: {
    id: 'waterPressure',
    label: '💧 Water Pressure',
    summary: 'Summer drawdown & low pressure livability drag.',
  },
  supplyChain: {
    id: 'supplyChain',
    label: '📦 Supply-Chain Stockouts',
    summary: 'Commercial stockouts, retail stock & land value loss, supply multiplier below ×1.00.',
  },
  raids: {
    id: 'raids',
    label: '⚔️ Raids & Invasions',
    summary: 'Automatic scout alerts and raider invasions (Miracles-panel trials still work).',
  },
  aiWars: {
    id: 'aiWars',
    label: '🏴 AI Wars on You',
    summary: 'AI rivals declaring war on your civ (AI-vs-AI and wars you declare still happen).',
  },
  disasters: {
    id: 'disasters',
    label: '☣️ Disasters, Plague & Blight',
    summary:
      'Plague outbreaks & transit contagion, Council Crisis dilemmas, coastal storms & floods (including tornado flooding), urban blight, fire-tripped substation outages, and emergency-mode upkeep. Your miracles still cast.',
  },
};

export function createDefaultCrisisSettings(): CrisisSettings {
  return {
    enabled: true,
    powerGrid: true,
    waterPressure: true,
    supplyChain: true,
    raids: true,
    aiWars: true,
    disasters: true,
  };
}

/** Old saves (no field) and malformed values load with everything on; only an explicit `false` turns a flag off. */
export function normalizeCrisisSettings(raw: unknown): CrisisSettings {
  const out = createDefaultCrisisSettings();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  if (r.enabled === false) out.enabled = false;
  for (const k of CRISIS_KINDS) {
    if (r[k] === false) out[k] = false;
  }
  return out;
}

/** True when the crisis runs: the master switch is on and its own flag is on. No settings means on. */
export function isCrisisEnabled(
  ctx: { crisisSettings?: CrisisSettings } | null | undefined,
  kind: CrisisKind
): boolean {
  const s = ctx?.crisisSettings;
  if (!s) return true;
  return s.enabled !== false && s[kind] !== false;
}

/** True when at least one crisis is switched off (master off, or any single toggle off). */
export function anyCrisisDisabled(ctx: { crisisSettings?: CrisisSettings } | null | undefined): boolean {
  for (const k of CRISIS_KINDS) {
    if (!isCrisisEnabled(ctx, k)) return true;
  }
  return false;
}
