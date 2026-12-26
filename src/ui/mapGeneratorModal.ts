import { CALENDAR_DEFAULTS } from '../sim/calendar.ts';
import {
  CLIMATE_INFO,
  WORLD_CLIMATE_ORDER,
  defaultClimateForPreset,
  normalizeWorldClimate,
} from '../sim/climates.ts';
import { WorldState } from '../sim/engine.ts';
import { createWorldMap, hashSeedString } from '../sim/mapGen.ts';
import {
  MAP_PRESET_INFO,
  MAP_PRESET_ORDER,
  computeMapStats,
  previewPixels,
} from '../sim/mapPresetInfo.ts';
import {
  MAX_SHARE_SEED,
  buildShareableSeedUrl,
  decodeMapSeedCode,
  encodeMapSeedCode,
  formatScenarioCodeBadge,
  type MapSeedConfig,
} from '../sim/seedCodes.ts';
import type { MapGenOptions, MapPreset, WorldClimate } from '../types.ts';
import { closeTopLayer } from './a11yFallbacks.ts';
import {
  getNewWorldSetup,
  renderPlayModePickerHtml,
  setNewWorldSetup,
  syncPlayModePickerDom,
  toWorldOptions,
  wirePlayModePicker,
} from './newWorldSetup.ts';
import { copyTextToClipboard } from './sculptMode.ts';

export interface MapGenStudioValues {
  waterPct: number;
  mountainsPct: number;
  forestsPct: number;
  rivers: number;
  resourcesPct: number;
}

export interface MapGeneratorDependencies {
  getState: () => WorldState;
  replaceState: (
    nextState: WorldState,
    presetUsed?: MapPreset,
    mapLabel?: string,
    seedConfig?: MapSeedConfig
  ) => void;
  launchInSculptMode?: (
    nextState: WorldState,
    presetUsed: MapPreset,
    mapLabel: string,
    seedConfig: MapSeedConfig
  ) => void;
  onUiFeedback?: (announcement?: string, sound?: 'click' | 'alert') => void;
}

const STUDIO_PREVIEW_PX = 128;
const THUMB_PX = 48;

/**
 * Resolves a Map Generator seed input string into a numeric seed.
 * Non-negative integer strings in `0..MAX_SHARE_SEED` are preserved verbatim so imported share codes
 * with large seeds (`>= 100000`) are never truncated; phrases or empty text fall back to `hashSeedString`.
 */
export function resolveStudioSeed(seedText: string): number {
  const trimmed = seedText.trim();
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= MAX_SHARE_SEED) {
      return parsed;
    }
  }
  return hashSeedString(seedText);
}

export function defaultMapGenStudioValues(): MapGenStudioValues {
  return {
    waterPct: 0,
    mountainsPct: 0,
    forestsPct: 0,
    rivers: 0,
    resourcesPct: 0,
  };
}

/** Converts integer UI slider percentages into normalized `MapGenOptions` (-0.5..+0.5 / 0..4). */
export function buildMapGenOptions(vals: MapGenStudioValues, climate?: WorldClimate): MapGenOptions {
  return {
    waterLevel: Math.max(-0.5, Math.min(0.5, vals.waterPct / 100)),
    mountains: Math.max(-0.5, Math.min(0.5, vals.mountainsPct / 100)),
    forests: Math.max(-0.5, Math.min(0.5, vals.forestsPct / 100)),
    rivers: Math.max(0, Math.min(4, Math.round(vals.rivers))),
    resources: Math.max(-0.5, Math.min(0.5, vals.resourcesPct / 100)),
    ...(climate ? { climate } : {}),
  };
}

function formatPctDelta(v: number): string {
  if (v === 0) return 'Default';
  return `${v > 0 ? '+' : ''}${v}%`;
}

function escHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Interactive Map Generator Studio dialog (`#map-gen-dialog`):
 * browse all 10 geological presets, pick climate/biome palettes, configure play mode & starting age,
 * enter numeric or phrase seeds, tweak terrain shapers with live relief previews & biome statistics,
 * and launch directly into the generated map.
 */
export class MapGeneratorModal {
  private dialog = document.getElementById('map-gen-dialog') as HTMLDialogElement | null;
  private body = document.getElementById('map-gen-dialog-body');
  private preset: MapPreset = 'atoll_lagoon';
  private climate: WorldClimate = defaultClimateForPreset('atoll_lagoon');
  private climateUserPinned = false;
  private seedText = '2026';
  private values: MapGenStudioValues = defaultMapGenStudioValues();
  private thumbCache = new Map<MapPreset, Uint8ClampedArray>();
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private stripThumbTimer: ReturnType<typeof setTimeout> | null = null;
  private copyFlashTimer: ReturnType<typeof setTimeout> | null = null;
  private copyLinkFlashTimer: ReturnType<typeof setTimeout> | null = null;
  private stripThumbGen = 0;
  private initialized = false;

  constructor(private deps: MapGeneratorDependencies) {
    if (!this.dialog || !this.body) return;

    this.dialog.addEventListener('command', (event) => {
      if ((event as { command?: string }).command === 'show-modal') {
        this.prepareOpen();
        this.deps.onUiFeedback?.(undefined, 'click');
      }
    });

    this.dialog.addEventListener('close', () => {
      this.stripThumbGen++;
      if (this.stripThumbTimer !== null) {
        clearTimeout(this.stripThumbTimer);
        this.stripThumbTimer = null;
      }
      if (this.previewTimer !== null) {
        clearTimeout(this.previewTimer);
        this.previewTimer = null;
      }
      if (this.copyFlashTimer !== null) {
        clearTimeout(this.copyFlashTimer);
        this.copyFlashTimer = null;
      }
      if (this.copyLinkFlashTimer !== null) {
        clearTimeout(this.copyLinkFlashTimer);
        this.copyLinkFlashTimer = null;
      }
    });
  }

  /** Builds the canonical `MapSeedConfig` for the current Studio controls. */
  public getCurrentSeedConfig(): MapSeedConfig {
    const setup = getNewWorldSetup();
    const numericSeed = resolveStudioSeed(this.seedText);
    const hasCustomShaping =
      this.values.waterPct !== 0 ||
      this.values.mountainsPct !== 0 ||
      this.values.forestsPct !== 0 ||
      this.values.rivers !== 0 ||
      this.values.resourcesPct !== 0;
    return {
      preset: this.preset,
      seed: numericSeed,
      climate: this.climate,
      rivals: setup.rivals,
      ...(setup.peaceful ? { peaceful: true } : {}),
      ...(setup.sandbox ? { sandbox: true } : {}),
      ...(setup.startingAge !== 1 ? { startingAge: setup.startingAge } : {}),
      ...(hasCustomShaping ? { ...this.values } : {}),
    };
  }

  /** Programmatically open the Map Generator Studio (used from World / Save dialog). */
  public open(initialPreset?: MapPreset): void {
    if (!this.dialog) return;
    if (initialPreset && initialPreset in MAP_PRESET_INFO) {
      this.preset = initialPreset;
      if (!this.climateUserPinned) {
        this.climate = defaultClimateForPreset(initialPreset);
      }
    }
    this.prepareOpen();
    if (!this.dialog.open) {
      this.dialog.showModal();
    }
    this.deps.onUiFeedback?.(undefined, 'click');
  }

  /** Decodes a share code and opens the Map Generator Studio pre-populated with it. */
  public openWithSeedCode(rawCode: string): boolean {
    const decoded = decodeMapSeedCode(rawCode);
    if (!decoded.ok || !this.dialog) return false;
    if (!this.initialized) {
      this.mountLayout();
      this.initialized = true;
    }
    this.applyDecodedSeedConfig(decoded.config);
    if (!this.dialog.open) {
      this.dialog.showModal();
    }
    const info = MAP_PRESET_INFO[decoded.config.preset];
    this.deps.onUiFeedback?.(`Loaded map share code (${info.label})`, 'click');
    return true;
  }

  private prepareOpen(): void {
    if (!this.initialized) {
      this.mountLayout();
      this.initialized = true;
    }
    this.syncControlsFromState();
    this.updateLivePreview();
    this.paintPresetStripThumbs();
  }

  private mountLayout(): void {
    if (!this.body) return;
    const presetButtons = MAP_PRESET_ORDER.map((id) => {
      const info = MAP_PRESET_INFO[id];
      return `<button type="button" class="secondary-btn map-gen-preset-item" data-studio-preset="${id}" aria-pressed="${id === this.preset ? 'true' : 'false'}">
        <canvas class="map-gen-thumb" width="${THUMB_PX}" height="${THUMB_PX}" data-studio-thumb="${id}" aria-hidden="true"></canvas>
        <span class="map-gen-preset-meta">
          <strong>${info.icon} ${escHtml(info.label)}</strong>
          <span class="insp-k">${escHtml(info.blurb)}</span>
        </span>
      </button>`;
    }).join('');

    const climateChips = WORLD_CLIMATE_ORDER.map((cid) => {
      const c = CLIMATE_INFO[cid];
      return `<button type="button" class="climate-chip" data-studio-climate="${cid}" aria-pressed="${cid === this.climate ? 'true' : 'false'}" title="${escHtml(c.blurb)}">
        <span class="climate-chip-head">
          <span class="climate-chip-title">${c.icon} ${escHtml(c.label)}</span>
          <span class="climate-swatches" aria-hidden="true">
            <i style="background:${c.swatches[0]}"></i>
            <i style="background:${c.swatches[1]}"></i>
            <i style="background:${c.swatches[2]}"></i>
          </span>
        </span>
      </button>`;
    }).join('');

    this.body.innerHTML = `<div class="map-gen-studio">
      <div class="map-gen-presets-col" aria-label="Map presets">
        <div class="map-gen-col-head">
          <h3>World Archetypes (${MAP_PRESET_ORDER.length})</h3>
          <button type="button" id="map-gen-surprise" class="mini-btn" title="Pick a random preset, biome, seed, and terrain twist">🎲 Surprise</button>
        </div>
        <div class="map-gen-preset-list" id="map-gen-preset-list">
          ${presetButtons}
        </div>
      </div>

      <div class="map-gen-controls-col">
        <div class="map-gen-preview-card">
          <div class="map-gen-canvas-wrap">
            <canvas id="map-gen-preview-canvas" width="${STUDIO_PREVIEW_PX}" height="${STUDIO_PREVIEW_PX}" aria-label="Generated map relief preview"></canvas>
            <div class="map-gen-legend" aria-hidden="true">
              <span><i class="swatch swatch-cap"></i>Capitals</span>
              <span><i class="swatch swatch-water" id="map-gen-swatch-water"></i>Water</span>
              <span><i class="swatch swatch-fertile" id="map-gen-swatch-fertile"></i>Fertile</span>
              <span><i class="swatch swatch-forest" id="map-gen-swatch-forest"></i>Forest</span>
              <span><i class="swatch swatch-peak"></i>Peaks</span>
            </div>
          </div>
          <div class="map-gen-summary">
            <div class="map-gen-selected-title" id="map-gen-selected-title"></div>
            <p class="insp-k map-gen-selected-blurb" id="map-gen-selected-blurb"></p>
            <div class="map-gen-stats-grid" id="map-gen-stats-grid" aria-live="polite"></div>
          </div>
        </div>

        ${renderPlayModePickerHtml('studio', getNewWorldSetup(), { compact: true })}

        <div class="map-gen-climate-panel">
          <div class="map-gen-col-head">
            <h3>Climate / Biome Palette</h3>
            <span class="insp-k" id="map-gen-climate-blurb">${escHtml(CLIMATE_INFO[this.climate].blurb)}</span>
          </div>
          <div class="climate-picker-grid" role="group" aria-label="Map Climate / Biome Palette">
            ${climateChips}
          </div>
        </div>

        <div class="map-gen-seed-row">
          <div class="map-gen-seed-field">
            <label for="map-gen-seed-input">World Seed</label>
            <div class="map-gen-seed-controls">
              <input id="map-gen-seed-input" type="text" class="text-input" maxlength="40" placeholder="Number or city name..." value="${escHtml(this.seedText)}" />
              <button type="button" id="map-gen-roll-seed" class="mini-btn" title="Generate a new random seed">🎲 Roll</button>
            </div>
          </div>
          <div class="map-gen-share-field">
            <label for="map-gen-share-code">Share Code</label>
            <div class="map-gen-share-controls">
              <input id="map-gen-share-code" type="text" class="text-input map-gen-share-code-out" readonly aria-label="Current map share code" value="" />
              <button type="button" id="map-gen-copy-share" class="mini-btn" title="Copy compact map share code to clipboard">📋 Copy Code</button>
              <button type="button" id="map-gen-copy-link" class="mini-btn" title="Copy direct shareable URL for this map &amp; scenario">🔗 Copy Link</button>
            </div>
          </div>
          <div class="map-gen-paste-field">
            <label for="map-gen-paste-share">Paste / Apply Share Code</label>
            <div class="map-gen-share-controls">
              <input id="map-gen-paste-share" type="text" class="text-input" maxlength="48" placeholder="ISO1-ARCH-1K9P-TEMP-R1-7A" spellcheck="false" autocomplete="off" />
              <button type="button" id="map-gen-apply-share" class="mini-btn" title="Decode share code and populate preset, seed, climate &amp; rivals">Apply</button>
            </div>
            <div id="map-gen-share-feedback" class="map-gen-share-feedback" role="status" aria-live="polite"></div>
          </div>
        </div>

        <div class="map-gen-sliders-panel">
          <div class="map-gen-col-head">
            <h3>Terrain &amp; Climate Shapers</h3>
            <button type="button" id="map-gen-reset-sliders" class="mini-btn">↺ Reset Defaults</button>
          </div>
          <div class="map-gen-sliders-grid">
            <div class="map-gen-slider-row">
              <label for="map-gen-slider-water">🌊 Sea Level</label>
              <input id="map-gen-slider-water" type="range" min="-50" max="50" step="5" value="0" />
              <output id="map-gen-out-water" for="map-gen-slider-water">Default</output>
            </div>
            <div class="map-gen-slider-row">
              <label for="map-gen-slider-mountains">⛰️ Mountains</label>
              <input id="map-gen-slider-mountains" type="range" min="-50" max="50" step="5" value="0" />
              <output id="map-gen-out-mountains" for="map-gen-slider-mountains">Default</output>
            </div>
            <div class="map-gen-slider-row">
              <label for="map-gen-slider-forests">🌲 Forests &amp; Lushness</label>
              <input id="map-gen-slider-forests" type="range" min="-50" max="50" step="5" value="0" />
              <output id="map-gen-out-forests" for="map-gen-slider-forests">Default</output>
            </div>
            <div class="map-gen-slider-row">
              <label for="map-gen-slider-rivers">🏞️ Extra Rivers</label>
              <input id="map-gen-slider-rivers" type="range" min="0" max="4" step="1" value="0" />
              <output id="map-gen-out-rivers" for="map-gen-slider-rivers">Preset</output>
            </div>
            <div class="map-gen-slider-row">
              <label for="map-gen-slider-resources">💎 Resource Richness</label>
              <input id="map-gen-slider-resources" type="range" min="-50" max="50" step="5" value="0" />
              <output id="map-gen-out-resources" for="map-gen-slider-resources">Default</output>
            </div>
          </div>
        </div>
      </div>
    </div>`;

    this.bindEvents();
  }

  private bindEvents(): void {
    if (!this.body) return;

    this.body.querySelectorAll<HTMLButtonElement>('[data-studio-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.studioPreset as MapPreset | undefined;
        if (!next || !(next in MAP_PRESET_INFO)) return;
        this.preset = next;
        if (!this.climateUserPinned) {
          this.climate = defaultClimateForPreset(next);
          this.syncClimateSelection();
        }
        this.syncPresetSelection();
        this.updateLivePreview();
        this.deps.onUiFeedback?.(undefined, 'click');
      });
    });

    this.body.querySelectorAll<HTMLButtonElement>('[data-studio-climate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = normalizeWorldClimate(btn.dataset.studioClimate);
        this.climate = next;
        this.climateUserPinned = true;
        this.syncClimateSelection();
        this.updateLivePreview();
        this.deps.onUiFeedback?.(undefined, 'click');
      });
    });

    wirePlayModePicker(this.body, 'studio', () => {
      this.syncShareCodeDisplay();
      this.deps.onUiFeedback?.(undefined, 'click');
    });

    const seedInput = document.getElementById('map-gen-seed-input') as HTMLInputElement | null;
    seedInput?.addEventListener('input', () => {
      this.seedText = seedInput.value;
      this.thumbCache.clear();
      this.syncShareCodeDisplay();
      this.schedulePreview(true);
    });

    document.getElementById('map-gen-roll-seed')?.addEventListener('click', () => {
      this.seedText = String(Math.floor(1000 + Math.random() * 98000));
      if (seedInput) seedInput.value = this.seedText;
      this.thumbCache.clear();
      this.syncShareCodeDisplay();
      this.updateLivePreview();
      this.paintPresetStripThumbs();
      this.deps.onUiFeedback?.(undefined, 'click');
    });

    const copyBtn = document.getElementById('map-gen-copy-share') as HTMLButtonElement | null;
    copyBtn?.addEventListener('click', () => {
      const code = encodeMapSeedCode(this.getCurrentSeedConfig());
      void copyTextToClipboard(code).then((ok) => {
        if (copyBtn) {
          copyBtn.textContent = ok ? '✓ Copied!' : '📋 Copy Code';
          if (this.copyFlashTimer !== null) clearTimeout(this.copyFlashTimer);
          this.copyFlashTimer = setTimeout(() => {
            this.copyFlashTimer = null;
            copyBtn.textContent = '📋 Copy Code';
          }, 1800);
        }
        this.setShareFeedback(ok ? `Copied ${code} to clipboard.` : `Share code: ${code}`, 'ok');
        this.deps.onUiFeedback?.(ok ? `Copied map share code ${code}` : undefined, 'click');
      });
    });

    const copyLinkBtn = document.getElementById('map-gen-copy-link') as HTMLButtonElement | null;
    copyLinkBtn?.addEventListener('click', () => {
      const url = buildShareableSeedUrl(
        typeof window !== 'undefined' ? window.location.href : '',
        this.getCurrentSeedConfig()
      );
      void copyTextToClipboard(url).then((ok) => {
        if (copyLinkBtn) {
          copyLinkBtn.textContent = ok ? '✓ Link Copied!' : '🔗 Copy Link';
          if (this.copyLinkFlashTimer !== null) clearTimeout(this.copyLinkFlashTimer);
          this.copyLinkFlashTimer = setTimeout(() => {
            this.copyLinkFlashTimer = null;
            copyLinkBtn.textContent = '🔗 Copy Link';
          }, 1800);
        }
        this.setShareFeedback(ok ? 'Copied shareable map link to clipboard.' : `Share link: ${url}`, 'ok');
        this.deps.onUiFeedback?.(ok ? 'Copied shareable map link' : undefined, 'click');
      });
    });

    const pasteInput = document.getElementById('map-gen-paste-share') as HTMLInputElement | null;
    const applyShareCode = (): void => {
      if (!pasteInput) return;
      const decoded = decodeMapSeedCode(pasteInput.value);
      if (!decoded.ok) {
        this.setShareFeedback(`⚠️ ${decoded.error}`, 'error');
        this.deps.onUiFeedback?.(decoded.error, 'alert');
        return;
      }
      this.applyDecodedSeedConfig(decoded.config);
      const info = MAP_PRESET_INFO[decoded.config.preset];
      this.deps.onUiFeedback?.(`Applied map share code (${info.label})`, 'click');
    };
    document.getElementById('map-gen-apply-share')?.addEventListener('click', applyShareCode);
    pasteInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyShareCode();
      }
    });

    const wireSlider = (
      id: string,
      outId: string,
      assign: (n: number) => void,
      format: (n: number) => string
    ): void => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      const out = document.getElementById(outId) as HTMLOutputElement | null;
      if (!el) return;
      el.addEventListener('input', () => {
        const n = Number(el.value);
        assign(n);
        if (out) out.value = format(n);
        this.syncShareCodeDisplay();
        this.schedulePreview(false);
      });
    };

    wireSlider('map-gen-slider-water', 'map-gen-out-water', (n) => (this.values.waterPct = n), formatPctDelta);
    wireSlider('map-gen-slider-mountains', 'map-gen-out-mountains', (n) => (this.values.mountainsPct = n), formatPctDelta);
    wireSlider('map-gen-slider-forests', 'map-gen-out-forests', (n) => (this.values.forestsPct = n), formatPctDelta);
    wireSlider(
      'map-gen-slider-rivers',
      'map-gen-out-rivers',
      (n) => (this.values.rivers = n),
      (n) => (n === 0 ? 'Preset' : `+${n}`)
    );
    wireSlider('map-gen-slider-resources', 'map-gen-out-resources', (n) => (this.values.resourcesPct = n), formatPctDelta);

    document.getElementById('map-gen-reset-sliders')?.addEventListener('click', () => {
      this.values = defaultMapGenStudioValues();
      this.climateUserPinned = false;
      this.climate = defaultClimateForPreset(this.preset);
      this.syncControlsFromState();
      this.updateLivePreview();
      this.deps.onUiFeedback?.(undefined, 'click');
    });

    document.getElementById('map-gen-surprise')?.addEventListener('click', () => {
      const idx = Math.floor(Math.random() * MAP_PRESET_ORDER.length);
      this.preset = MAP_PRESET_ORDER[idx];
      this.climate = WORLD_CLIMATE_ORDER[Math.floor(Math.random() * WORLD_CLIMATE_ORDER.length)];
      this.climateUserPinned = true;
      this.seedText = String(Math.floor(1000 + Math.random() * 98000));
      const snap5 = (): number => (Math.floor(Math.random() * 9) - 4) * 5; // -20..+20
      this.values = {
        waterPct: snap5(),
        mountainsPct: snap5(),
        forestsPct: snap5(),
        rivers: Math.floor(Math.random() * 3),
        resourcesPct: (Math.floor(Math.random() * 7) - 2) * 5,
      };
      this.thumbCache.clear();
      this.syncControlsFromState();
      this.updateLivePreview();
      this.paintPresetStripThumbs();
      this.deps.onUiFeedback?.(undefined, 'click');
    });

    document.getElementById('map-gen-generate-btn')?.addEventListener('click', () => {
      this.launchGeneratedWorld(false);
    });

    document.getElementById('map-gen-sculpt-btn')?.addEventListener('click', () => {
      this.launchGeneratedWorld(true);
    });
  }

  private applyDecodedSeedConfig(cfg: MapSeedConfig): void {
    this.preset = cfg.preset;
    this.climate = cfg.climate;
    this.climateUserPinned = true;
    this.seedText = String(cfg.seed);
    setNewWorldSetup({
      rivals: cfg.rivals,
      peaceful: Boolean(cfg.peaceful),
      sandbox: Boolean(cfg.sandbox),
      startingAge: cfg.startingAge ?? 1,
    });
    this.values = {
      waterPct: cfg.waterPct ?? 0,
      mountainsPct: cfg.mountainsPct ?? 0,
      forestsPct: cfg.forestsPct ?? 0,
      rivers: cfg.rivers ?? 0,
      resourcesPct: cfg.resourcesPct ?? 0,
    };
    this.thumbCache.clear();
    this.syncControlsFromState();
    this.updateLivePreview();
    this.paintPresetStripThumbs();
    const info = MAP_PRESET_INFO[cfg.preset];
    const cInfo = CLIMATE_INFO[cfg.climate];
    this.setShareFeedback(
      `✓ Applied ${info.label} · ${cInfo.label} · Seed #${cfg.seed} · ${formatScenarioCodeBadge(cfg)}`,
      'ok'
    );
  }

  private setShareFeedback(message: string, tone: 'ok' | 'error' | ''): void {
    const el = document.getElementById('map-gen-share-feedback');
    if (!el) return;
    el.textContent = message;
    el.dataset.tone = tone;
  }

  private syncShareCodeDisplay(): void {
    const out = document.getElementById('map-gen-share-code') as HTMLInputElement | null;
    if (!out) return;
    out.value = encodeMapSeedCode(this.getCurrentSeedConfig());
  }

  private schedulePreview(repaintsThumbs: boolean): void {
    if (this.previewTimer !== null) clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => {
      this.previewTimer = null;
      this.updateLivePreview();
      if (repaintsThumbs) this.paintPresetStripThumbs();
    }, 90);
  }

  private syncPresetSelection(): void {
    if (!this.body) return;
    this.body.querySelectorAll<HTMLButtonElement>('[data-studio-preset]').forEach((btn) => {
      const isSelected = btn.dataset.studioPreset === this.preset;
      btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    });
  }

  private syncClimateSelection(): void {
    if (!this.body) return;
    this.body.querySelectorAll<HTMLButtonElement>('[data-studio-climate]').forEach((btn) => {
      const isSelected = btn.dataset.studioClimate === this.climate;
      btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    });
    const info = CLIMATE_INFO[this.climate];
    const blurb = document.getElementById('map-gen-climate-blurb');
    if (blurb) blurb.textContent = info.blurb;
    const swWater = document.getElementById('map-gen-swatch-water');
    const swFertile = document.getElementById('map-gen-swatch-fertile');
    const swForest = document.getElementById('map-gen-swatch-forest');
    if (swWater) swWater.style.background = info.swatches[2];
    if (swFertile) swFertile.style.background = info.swatches[0];
    if (swForest) swForest.style.background = info.swatches[1];
  }

  private syncControlsFromState(): void {
    this.syncPresetSelection();
    this.syncClimateSelection();
    if (this.body) {
      syncPlayModePickerDom(this.body, 'studio', getNewWorldSetup());
    }
    const setVal = (id: string, v: string): void => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      if (el) el.value = v;
    };
    const setOut = (id: string, v: string): void => {
      const el = document.getElementById(id) as HTMLOutputElement | null;
      if (el) el.value = v;
    };

    setVal('map-gen-seed-input', this.seedText);
    setVal('map-gen-slider-water', String(this.values.waterPct));
    setOut('map-gen-out-water', formatPctDelta(this.values.waterPct));
    setVal('map-gen-slider-mountains', String(this.values.mountainsPct));
    setOut('map-gen-out-mountains', formatPctDelta(this.values.mountainsPct));
    setVal('map-gen-slider-forests', String(this.values.forestsPct));
    setOut('map-gen-out-forests', formatPctDelta(this.values.forestsPct));
    setVal('map-gen-slider-rivers', String(this.values.rivers));
    setOut('map-gen-out-rivers', this.values.rivers === 0 ? 'Preset' : `+${this.values.rivers}`);
    setVal('map-gen-slider-resources', String(this.values.resourcesPct));
    setOut('map-gen-out-resources', formatPctDelta(this.values.resourcesPct));
    this.syncShareCodeDisplay();
  }

  private paintPresetStripThumbs(): void {
    if (!this.body) return;
    const gen = ++this.stripThumbGen;
    if (this.stripThumbTimer !== null) {
      clearTimeout(this.stripThumbTimer);
      this.stripThumbTimer = null;
    }
    const numericSeed = resolveStudioSeed(this.seedText);
    const canvases = [...this.body.querySelectorAll<HTMLCanvasElement>('canvas[data-studio-thumb]')];
    let i = 0;
    const step = (): void => {
      this.stripThumbTimer = null;
      if (gen !== this.stripThumbGen || !this.dialog?.open) return;
      const cv = canvases[i++];
      if (!cv || !cv.isConnected) return;
      const preset = cv.dataset.studioThumb as MapPreset;
      let px = this.thumbCache.get(preset);
      if (!px) {
        const m = createWorldMap(preset, numericSeed);
        px = previewPixels(m.tiles, m.spawns, THUMB_PX, defaultClimateForPreset(preset));
        this.thumbCache.set(preset, px);
      }
      const ctx = cv.getContext?.('2d');
      if (ctx) {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(px), THUMB_PX, THUMB_PX), 0, 0);
      }
      if (i < canvases.length) {
        this.stripThumbTimer = setTimeout(step, 0);
      }
    };
    this.stripThumbTimer = setTimeout(step, 0);
  }

  private updateLivePreview(): void {
    const info = MAP_PRESET_INFO[this.preset];
    const climateInfo = CLIMATE_INFO[this.climate];
    const titleEl = document.getElementById('map-gen-selected-title');
    const blurbEl = document.getElementById('map-gen-selected-blurb');
    const statsEl = document.getElementById('map-gen-stats-grid');
    const numericSeed = resolveStudioSeed(this.seedText);
    const genOpts = buildMapGenOptions(this.values, this.climate);

    if (titleEl) {
      titleEl.textContent = `${info.icon} ${info.label}  ·  ${climateInfo.icon} ${climateInfo.label}  ·  Seed #${numericSeed}`;
    }
    this.syncShareCodeDisplay();
    if (blurbEl) {
      blurbEl.textContent = info.blurb;
    }

    const generated = createWorldMap(this.preset, numericSeed, genOpts);
    const cv = document.getElementById('map-gen-preview-canvas') as HTMLCanvasElement | null;
    const ctx = cv?.getContext?.('2d');
    if (ctx) {
      const px = previewPixels(generated.tiles, generated.spawns, STUDIO_PREVIEW_PX, this.climate);
      ctx.putImageData(new ImageData(new Uint8ClampedArray(px), STUDIO_PREVIEW_PX, STUDIO_PREVIEW_PX), 0, 0);
    }

    if (statsEl) {
      const stats = computeMapStats(generated.tiles);
      statsEl.innerHTML = [
        `<span class="map-stat-pill">🌊 Water <strong>${stats.waterPct}%</strong></span>`,
        `<span class="map-stat-pill">🏙️ Flat Land <strong>${stats.buildablePct}%</strong></span>`,
        `<span class="map-stat-pill">🌲 Forest <strong>${stats.forestPct}%</strong></span>`,
        `<span class="map-stat-pill">⛰️ Peaks <strong>${stats.highlandPct}%</strong></span>`,
        `<span class="map-stat-pill">🌾 Fertile <strong>${stats.fertilePct}%</strong></span>`,
        `<span class="map-stat-pill">💎 Nodes <strong>${stats.resourceNodes.toLocaleString()}</strong></span>`,
        `<span class="map-stat-pill">⚫ Coal <strong>${stats.coalSeams.toLocaleString()}</strong></span>`,
        `<span class="map-stat-pill">🛢️ Oil <strong>${stats.oilFields.toLocaleString()}</strong></span>`,
        `<span class="map-stat-pill">🐟 Shoals <strong>${stats.fishShoals.toLocaleString()}</strong></span>`,
      ].join('');
    }
  }

  private launchGeneratedWorld(startInSculptMode = false): void {
    const info = MAP_PRESET_INFO[this.preset];
    const climateInfo = CLIMATE_INFO[this.climate];
    const numericSeed = resolveStudioSeed(this.seedText);
    const genOpts = buildMapGenOptions(this.values, this.climate);
    const seedConfig = this.getCurrentSeedConfig();
    const hasCustomShaping =
      this.values.waterPct !== 0 ||
      this.values.mountainsPct !== 0 ||
      this.values.forestsPct !== 0 ||
      this.values.rivers !== 0 ||
      this.values.resourcesPct !== 0;

    const next = new WorldState(
      this.preset,
      numericSeed,
      false,
      toWorldOptions(getNewWorldSetup(), {
        climate: this.climate,
        mapGen: hasCustomShaping ? genOpts : undefined,
      })
    );
    const keepYearLength = CALENDAR_DEFAULTS.playerYearLengthTicks ?? CALENDAR_DEFAULTS.yearLengthTicks;
    next.setYearLengthTicks(keepYearLength);

    const customLabel = `${info.label} · ${climateInfo.label}${hasCustomShaping ? ' (Custom' : ' ('}#${numericSeed})`;
    if (startInSculptMode && this.deps.launchInSculptMode) {
      this.deps.launchInSculptMode(next, this.preset, customLabel, seedConfig);
    } else {
      this.deps.replaceState(next, this.preset, customLabel, seedConfig);
    }
    if (this.dialog) {
      void closeTopLayer(this.dialog);
    }
  }
}
