/**
 * Interactive Custom 3D Roller Coaster Designer (`<dialog id="coaster-designer-dialog">`).
 *
 * Lets players design custom 3D roller coasters with 4 architectural archetypes
 * (Steel Looper, Wooden Cyclone, LSM Launch Spire, Vertical Dive), 6 track layouts
 * (including direct compilation of the civ's 8x8 Mini-Park Studio drawn circuit!),
 * peak height scaling, track/support/train paint swatches, night spectacle modes,
 * and track-integrated scenery envelopes — previewed in real time on an interactive
 * rotatable 3D-projected Canvas turntable with live animated twin trains and engineering
 * telemetry, then applied straight onto existing city coasters or stamped anywhere on the map.
 * The same preview can be ridden from the front seat (coasterRideCam.ts), and designs can be kept
 * on the Saved Coasters shelf (coasterLibrary.ts).
 */
import type { WorldState } from '../sim/engine.ts';
import type {
  Coord,
  CustomCoasterArchetype,
  CustomCoasterDesign,
  CustomCoasterLightingMode,
  CustomCoasterPresetId,
} from '../types.ts';
import {
  CUSTOM_COASTER_ARCHETYPES,
  CUSTOM_COASTER_PRESETS,
  DEFAULT_CUSTOM_COASTER,
  compileCustomCoasterSpec,
  computeCoasterTelemetry,
  customCoasterCacheKey,
  normalizeCustomCoasterDesign,
  type CoasterTrackSpec,
} from '../render3d/buildings/ridePaths.ts';
import { browserStorage } from './blueprintStorage.ts';
import { CoasterLibrary, type SavedCoaster } from './coasterLibrary.ts';
import {
  DEFAULT_ORBIT,
  nameAfterArchetypeSwitch,
  orbitByDrag,
  orbitByKey,
  previewBackingSize,
  PREVIEW_WIDTH,
  type OrbitView,
} from './coasterPreviewCamera.ts';
import { advanceRide, buildRideRail, drawRideView, sampleRideRail, type RideRail } from './coasterRideCam.ts';

export interface CoasterDesignerHost {
  getState: () => WorldState;
  onUpdateExisting: (coord: Coord, design: CustomCoasterDesign) => { ok: boolean; summary?: string; reason?: string };
  onStartPlaceOnMap: (design: CustomCoasterDesign) => void;
  playClick: () => void;
  playSuccess: () => void;
  playAlert: () => void;
  /** The Saved Coasters shelf; kept in this browser's storage unless the host brings its own. */
  library?: CoasterLibrary;
}

/** How often the speed and G readouts change, so the figures can be read. */
const READOUT_SEC = 0.12;
/** A second press on Delete sooner than this is a double-click, not a decision (as for clearing a draft plan). */
const DELETE_CONFIRM_MIN_GAP_MS = 350;

/** Holding Enter would press a button over and over; only the first press counts. */
const ignoreHeldEnter = (button: HTMLElement): void => {
  button.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.repeat) e.preventDefault();
  });
};

const reducedMotion = (): boolean => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

const TRACK_SWATCHES = ['#d9382e', '#1888c8', '#b85c2c', '#d9721e', '#1f9e6c', '#8838c8', '#e0428a', '#f2b82e'];
const SUPPORT_SWATCHES = ['#e6dfd3', '#efe6d5', '#dce4ec', '#46586e', '#2d3748', '#8c6038'];
const TRAIN_SWATCHES = ['#f2c037', '#d93c32', '#ff427a', '#2c88e0', '#38e89e', '#ff8c38', '#a858e8', '#f4f0e6'];

export class CoasterDesignerModal {
  private readonly host: CoasterDesignerHost;
  private readonly dialog: HTMLDialogElement | null;
  private readonly canvas: HTMLCanvasElement | null;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly nameInput: HTMLInputElement | null;
  private readonly heightInput: HTMLInputElement | null;
  private readonly heightValEl: HTMLElement | null;
  private readonly telemetryEl: HTMLElement | null;
  private readonly statusEl: HTMLElement | null;
  private readonly updateBtn: HTMLButtonElement | null;
  private readonly placeBtn: HTMLButtonElement | null;
  private readonly dayNightBtn: HTMLButtonElement | null;
  private readonly trackColorInput: HTMLInputElement | null;
  private readonly supportColorInput: HTMLInputElement | null;
  private readonly trainColorInput: HTMLInputElement | null;
  private readonly rideBtn: HTMLButtonElement | null;
  private readonly pauseBtn: HTMLButtonElement | null;
  private readonly restartBtn: HTMLButtonElement | null;
  private readonly readoutEl: HTMLElement | null;
  private readonly mphEl: HTMLElement | null;
  private readonly gEl: HTMLElement | null;
  private readonly saveBtn: HTMLButtonElement | null;
  private readonly shelfEl: HTMLElement | null;
  private readonly shelfNoteEl: HTMLElement | null;
  /** The price (or the reason it is locked), beside Place Coaster. */
  private priceEl: HTMLElement | null = null;
  private placeTitle = '';

  private design: CustomCoasterDesign = { ...DEFAULT_CUSTOM_COASTER };
  private targetCoord: Coord | null = null;
  private previewNight = false;
  private view: OrbitView = { ...DEFAULT_ORBIT };
  private autoOrbit = true;
  /** The pointer turning the preview, or null: a second finger is ignored until it lifts. */
  private dragPointer: number | null = null;
  private lastDragX = 0;
  private lastDragY = 0;
  private readonly library: CoasterLibrary;
  /** The saved coaster whose Delete button has been pressed once, or whose name is being typed. */
  private armedDelete: string | null = null;
  private armedAtMs = 0;
  private renaming: string | null = null;
  private riding = false;
  private ridePaused = false;
  private rideS = 0;
  private rail: RideRail | null = null;
  private railKey = '';
  private readoutAge = 0;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private simTimeSec = 0;

  constructor(host: CoasterDesignerHost) {
    this.host = host;
    this.dialog = document.getElementById('coaster-designer-dialog') as HTMLDialogElement | null;
    this.canvas = document.getElementById('cd-preview-canvas') as HTMLCanvasElement | null;
    this.ctx = this.canvas?.getContext('2d') ?? null;
    this.nameInput = document.getElementById('cd-name-input') as HTMLInputElement | null;
    this.heightInput = document.getElementById('cd-height-slider') as HTMLInputElement | null;
    this.heightValEl = document.getElementById('cd-height-val');
    this.telemetryEl = document.getElementById('cd-telemetry');
    this.statusEl = document.getElementById('cd-status');
    this.updateBtn = document.getElementById('cd-update-btn') as HTMLButtonElement | null;
    this.placeBtn = document.getElementById('cd-place-btn') as HTMLButtonElement | null;
    this.dayNightBtn = document.getElementById('cd-daynight-btn') as HTMLButtonElement | null;
    this.trackColorInput = document.getElementById('cd-track-color') as HTMLInputElement | null;
    this.supportColorInput = document.getElementById('cd-support-color') as HTMLInputElement | null;
    this.trainColorInput = document.getElementById('cd-train-color') as HTMLInputElement | null;
    this.rideBtn = document.getElementById('cd-ride-btn') as HTMLButtonElement | null;
    this.pauseBtn = document.getElementById('cd-ride-pause') as HTMLButtonElement | null;
    this.restartBtn = document.getElementById('cd-ride-restart') as HTMLButtonElement | null;
    this.readoutEl = document.getElementById('cd-ride-readout');
    this.mphEl = document.getElementById('cd-ride-mph');
    this.gEl = document.getElementById('cd-ride-g');
    this.saveBtn = document.getElementById('cd-save-btn') as HTMLButtonElement | null;
    this.shelfEl = document.getElementById('cd-shelf');
    this.shelfNoteEl = document.getElementById('cd-shelf-note');

    if (this.placeBtn?.parentElement) {
      this.priceEl = document.createElement('span');
      this.priceEl.id = 'cd-price';
      this.priceEl.className = 'insp-k';
      this.placeBtn.parentElement.insertBefore(this.priceEl, this.placeBtn);
      this.placeTitle = this.placeBtn.title;
    }

    this.library = host.library ?? new CoasterLibrary(browserStorage());
    this.bindEvents();
  }

  /** Keeps the price line and the Place button in step with the city, which keeps earning while the dialog is open. */
  private syncPrice(): void {
    if (!this.priceEl || !this.placeBtn) return;
    const q = this.host.getState().customCoasterQuote();
    let text: string;
    if (q.lockedReason) {
      text = `🔒 ${q.lockedReason}`;
    } else if (q.woodCost + q.stoneCost + q.goldCost === 0) {
      text = 'Free to place';
    } else {
      text = `Costs ${q.woodCost}🪵 ${q.stoneCost}🪨 ${q.goldCost}🪙${q.affordable ? '' : ' · not enough in your stores yet'}`;
    }
    if (this.priceEl.textContent === text) return;
    this.priceEl.textContent = text;
    this.placeBtn.disabled = q.lockedReason !== null;
    this.placeBtn.title = q.lockedReason ?? this.placeTitle;
  }

  public open(targetCoord?: Coord | null, initialDesign?: Partial<CustomCoasterDesign> | null): void {
    if (!this.dialog) return;
    const state = this.host.getState();
    const civ = state.getChosenCiv();
    const mini = civ?.themeParkMiniGame;
    this.targetCoord = targetCoord ? { x: targetCoord.x, y: targetCoord.y } : null;

    let seedDesign: Partial<CustomCoasterDesign> | null | undefined = initialDesign;
    if (!seedDesign && this.targetCoord) {
      const hit = state.tiles[this.targetCoord.y]?.[this.targetCoord.x];
      const ox = hit?.multiTileOrigin?.x ?? this.targetCoord.x;
      const oy = hit?.multiTileOrigin?.y ?? this.targetCoord.y;
      const primary = state.tiles[oy]?.[ox];
      seedDesign = primary?.customCoaster ?? mini?.customCoaster;
    } else if (!seedDesign) {
      seedDesign = mini?.customCoaster;
    }

    this.design = normalizeCustomCoasterDesign(seedDesign);
    if (mini?.gridCode && !this.design.gridCode) {
      this.design.gridCode = mini.gridCode;
    }
    this.autoOrbit = !reducedMotion();
    this.setRiding(false);
    this.library.load();
    this.armedDelete = null;
    this.renaming = null;
    this.renderShelf();

    if (this.updateBtn) {
      this.updateBtn.hidden = !this.targetCoord;
    }
    this.syncControls();
    this.setStatus(
      this.targetCoord
        ? `Editing 3D Roller Coaster at (${this.targetCoord.x}, ${this.targetCoord.y}). Drag the preview to turn and tilt it.`
        : 'Customize your 3D Roller Coaster archetype, layout & lighting, then click Place Coaster on Map!'
    );

    if (!this.dialog.open) this.dialog.showModal();
    this.startLoop();
  }

  public close(): void {
    if (this.dialog?.open) this.dialog.close();
    this.stopLoop();
  }

  private bindEvents(): void {
    if (!this.dialog) return;

    this.dialog.addEventListener('close', () => this.stopLoop());

    // Archetype selector
    this.dialog.querySelectorAll<HTMLButtonElement>('button[data-cd-arch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const arch = btn.dataset.cdArch as CustomCoasterArchetype;
        if (!(arch in CUSTOM_COASTER_ARCHETYPES)) return;
        const aDef = CUSTOM_COASTER_ARCHETYPES[arch];
        this.design = normalizeCustomCoasterDesign({
          ...this.design,
          archetype: arch,
          preset: this.design.preset === 'mini_park_custom' ? 'mini_park_custom' : aDef.defaultPreset,
          trackHex: aDef.defaultTrackHex,
          supportHex: aDef.defaultSupportHex,
          trainHex: aDef.defaultTrainHex,
          trainAccentHex: aDef.defaultTrainAccentHex,
          lightingMode: aDef.defaultLighting,
          hasTunnel: arch === 'dive_drop' ? true : this.design.hasTunnel,
          name: nameAfterArchetypeSwitch(this.design.name, this.design.archetype, arch),
        });
        this.syncControls();
        this.setStatus(`Switched archetype to ${aDef.label} — ${aDef.subtitle}.`);
        this.host.playClick();
      });
    });

    // Layout preset selector
    this.dialog.querySelectorAll<HTMLButtonElement>('button[data-cd-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.cdPreset as CustomCoasterPresetId;
        if (!(preset in CUSTOM_COASTER_PRESETS)) return;
        const civ = this.host.getState().getChosenCiv();
        const mini = civ?.themeParkMiniGame;
        if (preset === 'mini_park_custom' && (!mini?.gridCode || !mini.coasterClosed)) {
          this.setStatus('Draw a closed coaster loop in Mini-Park Studio first to sync its custom track (using fallback preview).');
          this.host.playAlert();
        } else {
          this.setStatus(`Loaded layout: ${CUSTOM_COASTER_PRESETS[preset].label} — ${CUSTOM_COASTER_PRESETS[preset].tagline}.`);
          this.host.playClick();
        }
        this.design = normalizeCustomCoasterDesign({
          ...this.design,
          preset,
          ...(preset === 'mini_park_custom' && mini?.gridCode ? { gridCode: mini.gridCode } : {}),
        });
        this.syncControls();
      });
    });

    // Lighting mode selector
    this.dialog.querySelectorAll<HTMLButtonElement>('button[data-cd-light]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.cdLight as CustomCoasterLightingMode;
        this.design.lightingMode = mode;
        this.previewNight = true;
        this.syncControls();
        this.setStatus(`Night Spectacle set to ${btn.textContent?.trim() ?? mode} (previewing night mode).`);
        this.host.playClick();
      });
    });

    // Scenery envelope toggles
    this.dialog.querySelectorAll<HTMLButtonElement>('button[data-cd-scenery]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.cdScenery;
        if (key === 'tunnel') this.design.hasTunnel = !this.design.hasTunnel;
        else if (key === 'splash') this.design.hasSplashPool = !this.design.hasSplashPool;
        else if (key === 'headchopper') this.design.hasHeadchopper = !this.design.hasHeadchopper;
        this.syncControls();
        this.host.playClick();
      });
    });

    // Swatches
    this.buildSwatchRow('cd-track-swatches', TRACK_SWATCHES, (hex) => {
      this.design.trackHex = hex;
      this.syncControls();
    });
    this.buildSwatchRow('cd-support-swatches', SUPPORT_SWATCHES, (hex) => {
      this.design.supportHex = hex;
      this.syncControls();
    });
    this.buildSwatchRow('cd-train-swatches', TRAIN_SWATCHES, (hex) => {
      this.design.trainHex = hex;
      this.syncControls();
    });

    this.trackColorInput?.addEventListener('input', () => {
      if (this.trackColorInput) {
        this.design.trackHex = this.trackColorInput.value;
        this.syncControls();
      }
    });
    this.supportColorInput?.addEventListener('input', () => {
      if (this.supportColorInput) {
        this.design.supportHex = this.supportColorInput.value;
        this.syncControls();
      }
    });
    this.trainColorInput?.addEventListener('input', () => {
      if (this.trainColorInput) {
        this.design.trainHex = this.trainColorInput.value;
        this.syncControls();
      }
    });

    this.nameInput?.addEventListener('input', () => {
      if (this.nameInput) this.design.name = this.nameInput.value.slice(0, 28);
    });

    this.heightInput?.addEventListener('input', () => {
      if (!this.heightInput) return;
      this.design.heightScale = Math.max(0.75, Math.min(1.35, Number(this.heightInput.value) / 100));
      this.syncControls();
    });

    this.dayNightBtn?.addEventListener('click', () => {
      this.previewNight = !this.previewNight;
      this.syncControls();
      this.host.playClick();
    });

    // The preview: drag or arrow keys to turn and tilt; on the ride, Space pauses and R restarts.
    if (this.canvas) {
      this.canvas.addEventListener('pointerdown', (e) => {
        if (this.riding || e.button !== 0 || this.dragPointer !== null) return;
        this.dragPointer = e.pointerId;
        this.autoOrbit = false;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
        this.canvas?.setPointerCapture(e.pointerId);
      });
      this.canvas.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this.dragPointer) return;
        this.view = orbitByDrag(this.view, e.clientX - this.lastDragX, e.clientY - this.lastDragY);
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
      });
      const stopDrag = (e: PointerEvent) => {
        if (e.pointerId === this.dragPointer) this.dragPointer = null;
      };
      this.canvas.addEventListener('pointerup', stopDrag);
      this.canvas.addEventListener('pointercancel', stopDrag);
      this.canvas.addEventListener('lostpointercapture', stopDrag);
      this.canvas.addEventListener('dblclick', () => {
        if (!this.riding) this.autoOrbit = !this.autoOrbit;
      });
      this.canvas.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const space = e.key === ' ';
        if (this.riding) {
          if (space) this.setRidePaused(!this.ridePaused);
          else if (e.key.toLowerCase() === 'r') this.restartRide();
          else return;
        } else {
          const next = orbitByKey(this.view, e.key);
          if (space) this.autoOrbit = !this.autoOrbit;
          else if (next) {
            this.view = next;
            this.autoOrbit = false;
          } else return;
        }
        e.preventDefault();
      });
    }

    this.rideBtn?.addEventListener('click', () => {
      this.setRiding(!this.riding);
      this.host.playClick();
    });
    this.pauseBtn?.addEventListener('click', () => {
      this.setRidePaused(!this.ridePaused);
      this.host.playClick();
    });
    this.restartBtn?.addEventListener('click', () => {
      this.restartRide();
      this.host.playClick();
    });
    // The readout takes the pointer for its tooltip; pressing it must leave the keys with the view.
    this.readoutEl?.addEventListener('mousedown', (e) => e.preventDefault());
    // Focus lands here after a delete, so a held Enter must not go on to save the current design again.
    if (this.saveBtn) ignoreHeldEnter(this.saveBtn);
    this.saveBtn?.addEventListener('click', () => {
      const res = this.library.add(normalizeCustomCoasterDesign(this.design));
      this.armedDelete = null;
      this.renderShelf();
      this.setStatus(res.message);
      if (res.ok) this.host.playSuccess();
      else this.host.playAlert();
    });

    // Update existing city coaster button
    this.updateBtn?.addEventListener('click', () => {
      if (!this.targetCoord) return;
      const clean = normalizeCustomCoasterDesign(this.design);
      const res = this.host.onUpdateExisting(this.targetCoord, clean);
      if (res.ok) {
        this.host.playSuccess();
        this.close();
      } else {
        this.setStatus(res.reason ?? 'Could not update roller coaster.');
        this.host.playAlert();
      }
    });

    // Place new custom 4x4 coaster on map button
    this.placeBtn?.addEventListener('click', () => {
      const locked = this.host.getState().customCoasterQuote().lockedReason;
      if (locked) {
        this.setStatus(locked);
        this.host.playAlert();
        return;
      }
      const clean = normalizeCustomCoasterDesign(this.design);
      this.host.playClick();
      this.close();
      this.host.onStartPlaceOnMap(clean);
    });
  }

  private buildSwatchRow(containerId: string, hexes: readonly string[], onPick: (hex: string) => void): void {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = '';
    for (const hex of hexes) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cd-swatch';
      b.style.backgroundColor = hex;
      b.dataset.swatchHex = hex.toLowerCase();
      b.title = hex;
      b.setAttribute('aria-label', `Color ${hex}`);
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => {
        onPick(hex);
        this.host.playClick();
      });
      el.append(b);
    }
  }

  private syncControls(): void {
    if (!this.dialog) return;
    this.syncPrice();
    const d = this.design;
    if (this.nameInput && document.activeElement !== this.nameInput) {
      this.nameInput.value = d.name;
    }
    if (this.heightInput) {
      this.heightInput.value = String(Math.round(d.heightScale * 100));
    }
    if (this.heightValEl) {
      this.heightValEl.textContent = `${Math.round(d.heightScale * 100)}%`;
    }
    if (this.trackColorInput) this.trackColorInput.value = d.trackHex;
    if (this.supportColorInput) this.supportColorInput.value = d.supportHex;
    if (this.trainColorInput) this.trainColorInput.value = d.trainHex;

    this.dialog.querySelectorAll<HTMLButtonElement>('button[data-cd-arch]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.cdArch === d.archetype));
    });
    this.dialog.querySelectorAll<HTMLButtonElement>('button[data-cd-preset]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.cdPreset === d.preset));
    });
    this.dialog.querySelectorAll<HTMLButtonElement>('button[data-cd-light]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.cdLight === d.lightingMode));
    });
    this.dialog.querySelectorAll<HTMLButtonElement>('button[data-cd-scenery]').forEach((b) => {
      const k = b.dataset.cdScenery;
      const active = k === 'tunnel' ? d.hasTunnel : k === 'splash' ? d.hasSplashPool : d.hasHeadchopper;
      b.setAttribute('aria-pressed', String(active));
    });
    const syncSwatches = (id: string, target: string) => {
      document.getElementById(id)?.querySelectorAll<HTMLButtonElement>('button.cd-swatch').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.swatchHex === target.toLowerCase()));
      });
    };
    syncSwatches('cd-track-swatches', d.trackHex);
    syncSwatches('cd-support-swatches', d.supportHex);
    syncSwatches('cd-train-swatches', d.trainHex);

    if (this.dayNightBtn) {
      this.dayNightBtn.setAttribute('aria-pressed', String(this.previewNight));
      this.dayNightBtn.textContent = this.previewNight ? '🌙 Night View' : '☀️ Day View';
    }

    if (this.riding) this.updateReadout();

    // Live Engineering Telemetry
    const spec = compileCustomCoasterSpec(d, 1.0);
    const tel = computeCoasterTelemetry(spec, d);
    if (this.telemetryEl) {
      this.telemetryEl.innerHTML = `
        <div class="cd-tel-badge">${tel.ratingLabel}</div>
        <div class="cd-tel-grid">
          <span><strong>Excitement</strong><em>${tel.excitement.toFixed(1)}</em></span>
          <span><strong>Intensity</strong><em>${tel.intensity.toFixed(1)}</em></span>
          <span><strong>Nausea</strong><em>${tel.nausea.toFixed(1)}</em></span>
          <span><strong>Peak</strong><em>${tel.maxHeightFt} ft</em></span>
          <span><strong>Top Speed</strong><em>${tel.topSpeedMph} mph</em></span>
          <span><strong>Inversions</strong><em>${tel.inversions}</em></span>
        </div>
      `;
    }
  }

  private setRiding(on: boolean): void {
    this.riding = on;
    this.dragPointer = null;
    // With reduced motion asked for, the ride waits for Play.
    this.ridePaused = on && reducedMotion();
    this.rideS = 0;
    if (this.rideBtn) {
      this.rideBtn.textContent = on ? '🔭 Overview' : '🎢 Ride Cam';
      this.rideBtn.setAttribute('aria-pressed', String(on));
    }
    for (const el of [this.pauseBtn, this.restartBtn, this.readoutEl]) {
      if (el) el.hidden = !on;
    }
    this.canvas?.setAttribute(
      'aria-label',
      on
        ? 'Front seat view of your coaster. Space pauses and plays, R starts the lap again.'
        : '3D preview of your coaster. Drag to turn and tilt it, or use the arrow keys. Space starts and stops the spin.'
    );
    this.setRidePaused(this.ridePaused);
    if (on) {
      this.setStatus(this.ridePaused ? 'You are in the front seat. Press Play to start the ride.' : 'You are in the front seat. Hold on!');
      this.updateReadout();
      // Left on the Ride Cam button, Space would end the ride and R would do nothing.
      this.canvas?.focus();
    }
  }

  private setRidePaused(paused: boolean): void {
    this.ridePaused = paused;
    if (this.pauseBtn) this.pauseBtn.textContent = paused ? '▶️ Play' : '⏸️ Pause';
    if (this.riding) this.updateReadout();
  }

  private restartRide(): void {
    this.rideS = 0;
    this.updateReadout();
  }

  /** The track under the rider, rebuilt when the design's shape changes and keeping their place on the lap. */
  private rideRail(): RideRail {
    const key = customCoasterCacheKey(this.design, 1);
    if (!this.rail || key !== this.railKey) {
      const along = this.rail ? this.rideS / this.rail.spec.totalLength : 0;
      this.rail = buildRideRail(compileCustomCoasterSpec(this.design, 1));
      this.railKey = key;
      this.rideS = along * this.rail.spec.totalLength;
    }
    return this.rail;
  }

  private updateReadout(): void {
    this.readoutAge = 0;
    const at = sampleRideRail(this.rideRail(), this.rideS);
    if (this.mphEl) this.mphEl.textContent = String(Math.round(at.mph));
    if (this.gEl) this.gEl.textContent = at.gForce.toFixed(1);
  }

  private stepRide(dt: number): void {
    if (this.ridePaused) return;
    this.rideS = advanceRide(this.rideRail(), this.rideS, dt);
    this.readoutAge += dt;
    if (this.readoutAge >= READOUT_SEC) this.updateReadout();
  }

  private renderShelf(focus?: { id: string; action: string } | 'save'): void {
    const el = this.shelfEl;
    if (this.shelfNoteEl) {
      const note =
        this.library.readOnlyReason ||
        this.library.loadNotice ||
        (this.library.list().length ? '' : 'Nothing saved yet. Save a design to use it in any city.');
      this.shelfNoteEl.textContent = note;
      this.shelfNoteEl.hidden = !note;
    }
    if (!el) return;
    el.replaceChildren(...[...this.library.list()].reverse().map((saved) => this.shelfRow(saved)));
    if (focus === 'save') this.saveBtn?.focus();
    else if (focus) {
      // Matched on the dataset, not by selector: a stored id can hold any character.
      [...el.querySelectorAll<HTMLElement>('[data-shelf-action]')]
        .find((b) => b.dataset.shelfId === focus.id && b.dataset.shelfAction === focus.action)
        ?.focus();
    }
  }

  private shelfRow(saved: SavedCoaster): HTMLElement {
    const row = document.createElement('li');
    row.className = 'cd-shelf-row';
    const button = (action: string, label: string, title: string, onClick: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mini-btn';
      b.textContent = label;
      b.title = title;
      b.setAttribute('aria-label', `${title}: ${saved.name}`);
      b.dataset.shelfId = saved.id;
      b.dataset.shelfAction = action;
      ignoreHeldEnter(b);
      b.addEventListener('click', onClick);
      return b;
    };

    if (this.renaming === saved.id) {
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 28;
      input.value = saved.name;
      input.setAttribute('aria-label', `New name for ${saved.name}`);
      input.dataset.shelfId = saved.id;
      input.dataset.shelfAction = 'name';
      const finish = (keep: boolean) => {
        if (keep && !this.library.rename(saved.id, input.value)) {
          this.setStatus(this.library.readOnlyReason || 'Not renamed. Type a name first; if it has one, the browser would not store it.');
          this.host.playAlert();
          return;
        }
        this.renaming = null;
        this.renderShelf({ id: saved.id, action: 'rename' });
      };
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        // Escape here gives up the new name; it must not close the whole designer.
        e.preventDefault();
        e.stopPropagation();
        finish(e.key === 'Enter');
      });
      row.append(input, button('keep', 'Keep', 'Keep the new name', () => finish(true)));
      return row;
    }

    const name = document.createElement('span');
    name.className = 'cd-shelf-name';
    name.textContent = saved.name;
    name.title = `${CUSTOM_COASTER_ARCHETYPES[saved.design.archetype].label} · ${CUSTOM_COASTER_PRESETS[saved.design.preset].label}`;
    const armed = this.armedDelete === saved.id;
    row.append(
      name,
      button('load', 'Load', 'Load into the designer', () => {
        this.design = { ...saved.design };
        this.armedDelete = null;
        this.rideS = 0;
        this.syncControls();
        this.renderShelf({ id: saved.id, action: 'load' });
        this.setStatus(`Loaded "${saved.name}" from your shelf.`);
        this.host.playClick();
      }),
      button('rename', 'Rename', 'Rename', () => {
        this.renaming = saved.id;
        this.armedDelete = null;
        this.renderShelf({ id: saved.id, action: 'name' });
        this.host.playClick();
      }),
      button('delete', armed ? 'Delete?' : '🗑️', armed ? 'Press again to delete for good' : 'Delete', () => {
        if (this.armedDelete !== saved.id) {
          this.armedDelete = saved.id;
          this.armedAtMs = performance.now();
          this.renderShelf({ id: saved.id, action: 'delete' });
          this.setStatus(`Press Delete again to remove "${saved.name}" from your shelf for good.`);
          this.host.playClick();
          return;
        }
        if (performance.now() - this.armedAtMs < DELETE_CONFIRM_MIN_GAP_MS) return;
        this.armedDelete = null;
        const gone = this.library.remove(saved.id);
        this.renderShelf('save');
        this.setStatus(gone ? `Removed "${saved.name}" from your shelf.` : this.library.readOnlyReason || 'Not removed: the browser would not store the change.');
        if (gone) this.host.playClick();
        else this.host.playAlert();
      })
    );
    return row;
  }

  private setStatus(msg: string): void {
    if (this.statusEl) this.statusEl.textContent = msg;
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000));
      this.lastFrameMs = now;
      if (this.riding || !reducedMotion()) this.simTimeSec += dt;
      if (this.riding) {
        this.stepRide(dt);
      } else if (this.autoOrbit && this.dragPointer === null) {
        this.view = { ...this.view, yaw: this.view.yaw + dt * 0.28 };
      }
      this.renderPreview();
      this.syncPrice();
      if (this.dialog?.open) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private renderPreview(): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!ctx || !canvas) return;
    // Draw at the screen's own density, so the preview is sharp on phones and high-resolution displays.
    const size = previewBackingSize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio);
    if (canvas.width !== size.width || canvas.height !== size.height) {
      canvas.width = size.width;
      canvas.height = size.height;
    }
    ctx.setTransform(size.scale, 0, 0, size.scale, 0, 0);
    const w = PREVIEW_WIDTH;
    const h = size.height / size.scale;
    const d = this.design;
    const night = this.previewNight;
    if (this.riding) {
      drawRideView(ctx, this.rideRail(), this.rideS, { design: d, night, width: w, height: h });
      return;
    }
    const spec: CoasterTrackSpec = compileCustomCoasterSpec(d, 1.0);

    // Sky backdrop gradient
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    if (night) {
      sky.addColorStop(0, '#070e20');
      sky.addColorStop(0.6, '#101d38');
      sky.addColorStop(1, '#1a2744');
    } else {
      sky.addColorStop(0, '#5a9be0');
      sky.addColorStop(0.55, '#a8d2f4');
      sky.addColorStop(1, '#dbe8e0');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Isometric perspective projection centered on the 4x4 coaster lot
    const cy = Math.cos(this.view.yaw);
    const sy = Math.sin(this.view.yaw);
    const { pitch } = this.view;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    // Looking further down spreads the lot over more of the canvas, so the view draws back a little.
    const scale = Math.min(w, h) * 0.255 * (1 - 0.3 * Math.max(0, pitch - DEFAULT_ORBIT.pitch));
    const ox = w * 0.5;
    const oy = h * 0.52 + 0.75 * cp * scale;

    const proj = (u: number, y: number, v: number): { x: number; y: number; depth: number } => {
      const rx = u * cy - v * sy;
      const rz = u * sy + v * cy;
      const py = y * cp - rz * sp;
      const depth = y * sp + rz * cp;
      return { x: ox + rx * scale, y: oy - py * scale, depth };
    };

    // Draw 4x4 ground pad & infield grass
    const drawPoly = (pts3: Array<[number, number, number]>, fill: string, stroke?: string) => {
      ctx.beginPath();
      for (let i = 0; i < pts3.length; i++) {
        const p = proj(pts3[i][0], pts3[i][1], pts3[i][2]);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    };

    drawPoly(
      [[-1.92, 0, -1.92], [1.92, 0, -1.92], [1.92, 0, 1.92], [-1.92, 0, 1.92]],
      night ? '#2c3342' : '#d6ceb8',
      night ? '#3f4a5e' : '#b8ae96'
    );
    drawPoly(
      [[-1.76, 0.01, -1.76], [1.76, 0.01, -1.76], [1.76, 0.01, 0.88], [-1.76, 0.01, 0.88]],
      night ? '#1c382a' : '#659e48'
    );

    // Splash lagoon preview
    if (d.hasSplashPool) {
      const [lcU, lcV] = spec.splashCenter;
      drawPoly(
        [
          [lcU - 0.56, 0.02, lcV - 0.38],
          [lcU + 0.56, 0.02, lcV - 0.38],
          [lcU + 0.56, 0.02, lcV + 0.38],
          [lcU - 0.56, 0.02, lcV + 0.38],
        ],
        night ? '#1a688c' : '#26a8cc',
        night ? '#60e4fa' : '#d2cab6'
      );
    }

    // Open drive-through Station Pavilion footprint
    drawPoly(
      [[-1.28, 0.02, 0.96], [-0.34, 0.02, 0.96], [-0.34, 0.02, 1.52], [-1.28, 0.02, 1.52]],
      night ? '#463f38' : '#e5dbc6'
    );
    drawPoly(
      [[-1.30, 0.44, 0.94], [-0.32, 0.44, 0.94], [-0.32, 0.44, 1.54], [-1.30, 0.44, 1.54]],
      d.trackHex,
      night ? '#ffe094' : 'rgba(0,0,0,0.25)'
    );

    // Depth-sorted supports + track segments!
    interface DrawSeg {
      depth: number;
      draw: () => void;
    }
    const items: DrawSeg[] = [];
    const pts = spec.pts;
    const isWoodie = d.archetype === 'wooden_cyclone';
    const step = isWoodie ? 2 : 3;

    // Support columns / wooden trestle legs
    for (let i = 0; i < pts.length; i += step) {
      if (spec.isStationPt[i] || (spec.isLoopPt[i] && pts[i][1] > 0.68)) continue;
      const p = pts[i];
      if (p[1] < 0.24) continue;
      const top = proj(p[0], p[1] - 0.03, p[2]);
      const botA = proj(p[0] - 0.12, 0.01, p[2] - 0.06);
      const botB = proj(p[0] + 0.12, 0.01, p[2] + 0.06);
      items.push({
        depth: (top.depth + botA.depth) * 0.5 - 0.05,
        draw: () => {
          ctx.strokeStyle = d.supportHex;
          ctx.lineWidth = isWoodie ? 1.5 : 2.1;
          ctx.globalAlpha = night ? 0.72 : 0.92;
          ctx.beginPath();
          ctx.moveTo(botA.x, botA.y);
          ctx.lineTo(top.x, top.y);
          ctx.lineTo(botB.x, botB.y);
          ctx.stroke();
          ctx.globalAlpha = 1;
        },
      });
    }

    // Track spline segments
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const pa = proj(a[0], a[1], a[2]);
      const pb = proj(b[0], b[1], b[2]);
      const isLoop = spec.isLoopPt[i];
      const isLift = spec.isLiftPt[i];
      const isLaunch = spec.isLaunchPt[i];
      items.push({
        depth: (pa.depth + pb.depth) * 0.5,
        draw: () => {
          // Glow halo at night
          if (night) {
            ctx.strokeStyle =
              d.lightingMode === 'vintage_bulbs'
                ? '#ffe292'
                : isLoop
                  ? '#36f0ff'
                  : isLaunch
                    ? '#ff42a8'
                    : isLift
                      ? '#ffbe4a'
                      : d.lightingMode === 'launch_surge'
                        ? '#32ecff'
                        : '#ff8a5c';
            ctx.lineWidth = 6.2;
            ctx.globalAlpha = 0.35;
            ctx.beginPath();
            ctx.moveTo(pa.x, pa.y);
            ctx.lineTo(pb.x, pb.y);
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
          ctx.strokeStyle = d.trackHex;
          ctx.lineWidth = 3.8;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
          // Metallic silver top rail highlight
          ctx.strokeStyle = night
            ? isLoop
              ? '#84f6ff'
              : isLift
                ? '#ffdc86'
                : '#f4f0e6'
            : '#f0f4f8';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y - 1.2);
          ctx.lineTo(pb.x, pb.y - 1.2);
          ctx.stroke();
        },
      });
    }

    // Tunnel / Headchopper indicator arches
    const tunnelPt = pts[spec.tunnelIdx];
    if (d.hasTunnel && tunnelPt) {
      const pc = proj(tunnelPt[0], tunnelPt[1] + 0.14, tunnelPt[2]);
      items.push({
        depth: pc.depth + 0.08,
        draw: () => {
          ctx.strokeStyle = night ? '#94a3b8' : '#525864';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(pc.x, pc.y + 6, 12, Math.PI, 0);
          ctx.stroke();
        },
      });
    }
    const hcPt = pts[spec.headchopperIdx];
    if (d.hasHeadchopper && hcPt) {
      const pc = proj(hcPt[0], hcPt[1] + 0.12, hcPt[2]);
      items.push({
        depth: pc.depth + 0.08,
        draw: () => {
          ctx.strokeStyle = night ? '#ffe088' : d.trackHex;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(pc.x - 10, pc.y + 12);
          ctx.lineTo(pc.x - 10, pc.y - 4);
          ctx.lineTo(pc.x + 10, pc.y - 4);
          ctx.lineTo(pc.x + 10, pc.y + 12);
          ctx.stroke();
        },
      });
    }

    // Live Animated Twin Coaster Trains racing along `spec`!
    const trainCols = [d.trainHex, d.trainAccentHex ?? '#2c88e0'];
    for (let tr = 0; tr < 2; tr++) {
      const head = spec.sampleAtTime(this.simTimeSec + tr * spec.cycleDurationSec * 0.5, 1.0);
      for (let c = 0; c < 4; c++) {
        const sam = spec.sampleAtDistance(head.s - c * 0.155);
        const p = proj(sam.pos[0] + sam.up[0] * 0.04, sam.pos[1] + sam.up[1] * 0.04, sam.pos[2] + sam.up[2] * 0.04);
        const isLead = c === 0;
        items.push({
          depth: p.depth + 0.12,
          draw: () => {
            if (night && isLead) {
              ctx.fillStyle = 'rgba(255, 240, 170, 0.35)';
              ctx.beginPath();
              ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.fillStyle = trainCols[tr];
            ctx.strokeStyle = '#1e293b';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(p.x, p.y, isLead ? 5.2 : 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          },
        });
      }
    }

    items.sort((a, b) => a.depth - b.depth);
    for (const item of items) item.draw();

    // Subtle HUD caption overlay on preview stage
    ctx.fillStyle = night ? 'rgba(241, 245, 249, 0.82)' : 'rgba(15, 23, 42, 0.72)';
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.fillText(
      `${d.name} · ${CUSTOM_COASTER_ARCHETYPES[d.archetype].label} · Drag or use arrow keys`,
      12,
      h - 10
    );
  }
}
