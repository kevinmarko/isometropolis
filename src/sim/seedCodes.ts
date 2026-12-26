/**
 * Compact, human-readable, URL/clipboard-safe Map Seed Share Codes with a 2-character FNV-1a checksum.
 *
 * Canonical format (6 hyphen-separated segments, uppercase alphanumeric):
 *   ISO1-<PRESET>-<BASE36_SEED>-<CLIMATE>-<FLAGS>-<CHK>
 *
 * Examples:
 *   ISO1-ARCH-1K9P-TEMP-R1-7A        (default terrain sliders & play mode)
 *   ISO1-ATOL-1KA-TROP-R0TCAA2C-4M   (custom water/mountain/forest/river/resource sliders)
 *   ISO1-ARCH-1K9P-TEMP-R1M32-XX     (peaceful + sandbox + Age II start)
 */
import type { EraId, MapPreset, WorldClimate } from '../types.ts';

export const SHARE_CODE_VERSION = 'ISO1' as const;
export const MAX_SHARE_SEED = 0x7fffffff; // 2^31 - 1 (2,147,483,647)

export interface MapSeedSliders {
  /** Sea level delta in percent (-50..+50, step 5). */
  waterPct: number;
  /** Mountain intensity delta in percent (-50..+50, step 5). */
  mountainsPct: number;
  /** Forest lushness delta in percent (-50..+50, step 5). */
  forestsPct: number;
  /** Extra carved rivers (0..4). */
  rivers: number;
  /** Resource richness delta in percent (-50..+50, step 5). */
  resourcesPct: number;
}

export interface MapSeedConfig extends Partial<MapSeedSliders> {
  preset: MapPreset;
  seed: number;
  climate: WorldClimate;
  rivals: boolean;
  peaceful?: boolean;
  sandbox?: boolean;
  startingAge?: EraId;
}

export type DecodeMapSeedResult =
  | { ok: true; config: MapSeedConfig }
  | { ok: false; error: string };

export const PRESET_SHARE_CODES: Readonly<Record<MapPreset, string>> = {
  living_pantheon: 'PANT',
  archipelago_realms: 'ARCH',
  twin_continents: 'TWIN',
  volcanic_caldera: 'VOLC',
  alpine_fjord: 'ALPN',
  river_delta: 'DELT',
  twin_peninsula: 'PENS',
  atoll_lagoon: 'ATOL',
  canyon_gorge: 'CANY',
  coastal_highlands: 'COAS',
};

export const CLIMATE_SHARE_CODES: Readonly<Record<WorldClimate, string>> = {
  temperate: 'TEMP',
  mediterranean: 'MEDI',
  tropical: 'TROP',
  nordic: 'NORD',
  arid: 'ARID',
};

const CODE_TO_PRESET: Readonly<Record<string, MapPreset>> = Object.fromEntries(
  Object.entries(PRESET_SHARE_CODES).map(([preset, code]) => [code, preset as MapPreset])
);

const CODE_TO_CLIMATE: Readonly<Record<string, WorldClimate>> = Object.fromEntries(
  Object.entries(CLIMATE_SHARE_CODES).map(([climate, code]) => [code, climate as WorldClimate])
);

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function normalizePctSlider(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return clamp(Math.round(raw / 5) * 5, -50, 50);
}

function normalizeRivers(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return clamp(Math.round(raw), 0, 4);
}

function normalizeSeed(raw: number): number {
  if (!Number.isFinite(raw)) return 2026;
  const floored = Math.trunc(raw);
  if (floored < 0) return Math.min(MAX_SHARE_SEED, Math.abs(floored));
  return Math.min(MAX_SHARE_SEED, floored);
}

function encodePctChar(pct: number): string {
  const idx = clamp(Math.round(pct / 5) + 10, 0, 20);
  return idx.toString(36).toUpperCase();
}

function decodePctChar(ch: string): number | null {
  if (!/^[0-9A-K]$/.test(ch)) return null;
  const idx = parseInt(ch, 36);
  if (idx < 0 || idx > 20) return null;
  return (idx - 10) * 5;
}

/** 32-bit FNV-1a hash used to derive the 2-character base36 checksum. */
function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function computeSeedCodeChecksum(payload: string): string {
  const bucket = fnv1a32(payload) % (36 * 36);
  return bucket.toString(36).toUpperCase().padStart(2, '0');
}

/**
 * Encodes a map configuration into a deterministic share code:
 * `ISO1-<PRESET>-<BASE36_SEED>-<CLIMATE>-<FLAGS>-<CHK>`.
 */
export function encodeMapSeedCode(config: MapSeedConfig): string {
  const presetCode = PRESET_SHARE_CODES[config.preset];
  if (!presetCode) {
    throw new Error(`Unknown MapPreset: ${String(config.preset)}`);
  }
  const climateCode = CLIMATE_SHARE_CODES[config.climate];
  if (!climateCode) {
    throw new Error(`Unknown WorldClimate: ${String(config.climate)}`);
  }
  const seed = normalizeSeed(config.seed);
  const seedStr = seed.toString(36).toUpperCase();

  const waterPct = normalizePctSlider(config.waterPct);
  const mountainsPct = normalizePctSlider(config.mountainsPct);
  const forestsPct = normalizePctSlider(config.forestsPct);
  const rivers = normalizeRivers(config.rivers);
  const resourcesPct = normalizePctSlider(config.resourcesPct);

  const hasCustomSliders =
    waterPct !== 0 || mountainsPct !== 0 || forestsPct !== 0 || rivers !== 0 || resourcesPct !== 0;

  const peaceful = Boolean(config.peaceful);
  const sandbox = Boolean(config.sandbox);
  const startingAge = (config.startingAge === 2 || config.startingAge === 3 ? config.startingAge : 1) as EraId;

  let flagsStr = config.rivals ? 'R1' : 'R0';
  if (hasCustomSliders) {
    flagsStr +=
      'T' +
      encodePctChar(waterPct) +
      encodePctChar(mountainsPct) +
      encodePctChar(forestsPct) +
      String(rivers) +
      encodePctChar(resourcesPct);
  }
  if (peaceful || sandbox || startingAge !== 1) {
    const modeDigit = (peaceful ? 1 : 0) | (sandbox ? 2 : 0);
    flagsStr += `M${modeDigit}${startingAge}`;
  }

  const payload = `${SHARE_CODE_VERSION}-${presetCode}-${seedStr}-${climateCode}-${flagsStr}`;
  const chk = computeSeedCodeChecksum(payload);
  return `${payload}-${chk}`;
}

/**
 * Decodes and validates a map share code.
 * Case-insensitive and tolerant of surrounding whitespace; validates version, preset, climate,
 * seed bounds, flags, and 2-character FNV-1a checksum.
 */
export function decodeMapSeedCode(rawCode: string): DecodeMapSeedResult {
  if (typeof rawCode !== 'string') {
    return { ok: false, error: 'Share code must be a string.' };
  }
  const trimmed = rawCode.trim().toUpperCase();
  if (!trimmed) {
    return { ok: false, error: 'Share code is empty.' };
  }

  const parts = trimmed.split('-');
  if (parts.length !== 6) {
    return {
      ok: false,
      error: `Invalid share code format (expected 6 hyphen-separated parts like ${SHARE_CODE_VERSION}-ARCH-1K9P-TEMP-R1-XX).`,
    };
  }

  const [version, presetCode, seedStr, climateCode, flagsStr, chk] = parts;

  if (version !== SHARE_CODE_VERSION) {
    return {
      ok: false,
      error: `Unsupported share code version "${version}" (expected "${SHARE_CODE_VERSION}").`,
    };
  }

  const preset = CODE_TO_PRESET[presetCode];
  if (!preset) {
    return {
      ok: false,
      error: `Unknown map preset code "${presetCode}".`,
    };
  }

  if (!/^[0-9A-Z]{1,7}$/.test(seedStr)) {
    return {
      ok: false,
      error: `Invalid base-36 seed "${seedStr}".`,
    };
  }
  const seed = parseInt(seedStr, 36);
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > MAX_SHARE_SEED) {
    return {
      ok: false,
      error: `Seed "${seedStr}" is out of range (0..${MAX_SHARE_SEED}).`,
    };
  }

  const climate = CODE_TO_CLIMATE[climateCode];
  if (!climate) {
    return {
      ok: false,
      error: `Unknown climate code "${climateCode}".`,
    };
  }

  if (!/^R[01](T[0-9A-K]{3}[0-4][0-9A-K])?(M[0-3][1-3])?$/.test(flagsStr)) {
    return {
      ok: false,
      error: `Invalid flags segment "${flagsStr}".`,
    };
  }

  if (!/^[0-9A-Z]{2}$/.test(chk)) {
    return {
      ok: false,
      error: `Invalid checksum "${chk}" (expected 2 alphanumeric characters).`,
    };
  }

  const payload = `${version}-${presetCode}-${seedStr}-${climateCode}-${flagsStr}`;
  const expectedChk = computeSeedCodeChecksum(payload);
  if (chk !== expectedChk) {
    return {
      ok: false,
      error: `Checksum mismatch (expected "${expectedChk}", got "${chk}"). Check for typos in the share code.`,
    };
  }

  const rivals = flagsStr[1] === '1';
  const config: MapSeedConfig = {
    preset,
    seed,
    climate,
    rivals,
  };

  if (flagsStr.length >= 8 && flagsStr[2] === 'T') {
    const waterPct = decodePctChar(flagsStr[3]);
    const mountainsPct = decodePctChar(flagsStr[4]);
    const forestsPct = decodePctChar(flagsStr[5]);
    const rivers = Number(flagsStr[6]);
    const resourcesPct = decodePctChar(flagsStr[7]);
    if (
      waterPct === null ||
      mountainsPct === null ||
      forestsPct === null ||
      !Number.isInteger(rivers) ||
      rivers < 0 ||
      rivers > 4 ||
      resourcesPct === null
    ) {
      return { ok: false, error: `Invalid terrain slider flags "${flagsStr}".` };
    }
    config.waterPct = waterPct;
    config.mountainsPct = mountainsPct;
    config.forestsPct = forestsPct;
    config.rivers = rivers;
    config.resourcesPct = resourcesPct;
  }

  const mMatch = /M([0-3])([1-3])$/.exec(flagsStr);
  if (mMatch) {
    const modeDigit = Number(mMatch[1]);
    config.peaceful = Boolean(modeDigit & 1);
    config.sandbox = Boolean(modeDigit & 2);
    config.startingAge = Number(mMatch[2]) as EraId;
  }

  return { ok: true, config };
}

/** Formats a compact scenario badge summarizing rivals, play modifiers, and non-default starting age. */
export function formatScenarioCodeBadge(config: MapSeedConfig): string {
  const parts: string[] = [config.rivals ? '3 Rivals' : 'Solo'];
  if (config.peaceful) parts.push('Peaceful');
  if (config.sandbox) parts.push('Sandbox');
  if (config.startingAge === 2) parts.push('Age II');
  else if (config.startingAge === 3) parts.push('Age III');
  return parts.join(' · ');
}

/** Extracts a `MapSeedConfig` from a live `WorldState` plus optional Map Generator Studio sliders. */
export function extractMapSeedConfig(
  state: {
    mapPreset: MapPreset;
    worldSeed: number;
    climate: WorldClimate;
    civs: ReadonlyArray<unknown>;
    peaceful?: boolean;
    infiniteMana?: boolean;
    startingAge?: EraId;
  },
  sliders?: Partial<MapSeedSliders>
): MapSeedConfig {
  const cfg: MapSeedConfig = {
    preset: state.mapPreset,
    seed: state.worldSeed,
    climate: state.climate,
    rivals: state.civs.length > 1,
  };
  if (state.peaceful === true) cfg.peaceful = true;
  if (state.infiniteMana === true) cfg.sandbox = true;
  if (state.startingAge === 2 || state.startingAge === 3) {
    cfg.startingAge = state.startingAge;
  }
  if (sliders) {
    const w = normalizePctSlider(sliders.waterPct);
    const m = normalizePctSlider(sliders.mountainsPct);
    const f = normalizePctSlider(sliders.forestsPct);
    const r = normalizeRivers(sliders.rivers);
    const s = normalizePctSlider(sliders.resourcesPct);
    if (w !== 0 || m !== 0 || f !== 0 || r !== 0 || s !== 0) {
      cfg.waterPct = w;
      cfg.mountainsPct = m;
      cfg.forestsPct = f;
      cfg.rivers = r;
      cfg.resourcesPct = s;
    }
  }
  return cfg;
}

function safeDecodeParam(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}

function extractSeedParam(raw: string): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/^[#?]/, '');
  if (!cleaned) return null;
  for (const part of cleaned.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = safeDecodeParam(part.slice(0, eq));
    if (key.trim().toLowerCase() === 'seed') {
      const val = safeDecodeParam(part.slice(eq + 1));
      return val.trim() || null;
    }
  }
  return null;
}

/**
 * Extracts a `seed` share code parameter from `window.location.hash` (preferred) or `search`.
 * Safely handles URL encoding and malformed `%` sequences without throwing.
 */
export function parseSeedCodeFromLocation(hash: string, search = ''): string | null {
  return extractSeedParam(hash) || extractSeedParam(search) || null;
}

/**
 * Builds a direct shareable URL for a `MapSeedConfig` using `#seed=<ENCODED_CODE>`,
 * replacing any existing hash fragment while preserving the path and query string.
 */
export function buildShareableSeedUrl(baseHref: string, config: MapSeedConfig): string {
  const code = encodeMapSeedCode(config);
  const base = (baseHref || '').split('#')[0] || '';
  return `${base}#seed=${encodeURIComponent(code)}`;
}
