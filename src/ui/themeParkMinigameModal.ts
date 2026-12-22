/**
 * Interactive "Mini-Park Studio" Modal Controller (`#theme-park-minigame-dialog`).
 *
 * Drives a 60 FPS miniature 2.5D isometric Canvas theme park builder & live Peep simulator:
 *  - Click or drag-paint Midway Paths, Rides, Stalls, Scenery, and custom 360° Coaster loops;
 *  - Right-click quick erase + 50-step Undo/Redo history (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Y`);
 *  - Live hover tile inspector, star challenge milestones & hover adjacency previews;
 *  - Keyboard arrow navigation + Enter/Space editing on `#tp-mg-canvas`;
 *  - Palette & Dispatch Mode customization that feeds live into 3D city attractions and city synergy.
 */
import type { WorldState } from '../sim/engine.ts';
import type { ThemeParkDispatchMode, ThemeParkMiniGameData, ThemeParkPaletteId } from '../types.ts';
import { THEME_PARK_PALETTES } from '../render3d/buildings/ridePaths.ts';
import {
  INITIAL_MINI_BUDGET,
  MINI_PARK_PIECES,
  MINI_PARK_SIZE,
  MINI_PARK_TOOL_ORDER,
  applyMiniParkEdit,
  compileMiniParkBlueprint,
  createMiniParkRuntime,
  createPresetGrid,
  describeMiniParkCell,
  evaluateMiniPark,
  exportMiniParkData,
  getAttractionActivity,
  isCoasterPiece,
  stepMiniParkRuntime,
  warmupMiniParkRuntime,
  type MiniParkCellKind,
  type MiniParkRuntime,
} from '../sim/themeParkMinigame.ts';

export interface MiniParkStudioDeps {
  getState: () => WorldState;
  onApplied: (data: ThemeParkMiniGameData) => void;
  onStartMapPlace: (data: ThemeParkMiniGameData, grid: MiniParkCellKind[][]) => void;
  onAutoBuild: (data: ThemeParkMiniGameData) => { ok: boolean; reason?: string; summary?: string };
  playClick?: () => void;
  playSuccess?: () => void;
  playAlert?: () => void;
}

const TILE_W = 54;
const TILE_H = 27;
const ISO_OX = 270;
const ISO_OY = 72;

const DISPATCH_LABELS: Record<ThemeParkDispatchMode, string> = {
  relaxed: '😌 Scenic',
  balanced: '⚖️ Balanced',
  turbo: '🚀 Turbo',
};

const PALETTE_ATMOSPHERE: Record<ThemeParkPaletteId, { skyTop: string; skyBot: string; lantern: string; lampGlow: string }> = {
  classic_crimson: {
    skyTop: '#111c30',
    skyBot: '#1b2b3e',
    lantern: '#fde047',
    lampGlow: 'rgba(253, 224, 71, 0.25)',
  },
  electric_neon: {
    skyTop: '#160d2b',
    skyBot: '#1c183c',
    lantern: '#38bdf8',
    lampGlow: 'rgba(244, 114, 182, 0.30)',
  },
  royal_sapphire: {
    skyTop: '#0d1936',
    skyBot: '#16294b',
    lantern: '#93c5fd',
    lampGlow: 'rgba(147, 197, 253, 0.26)',
  },
  emerald_tropic: {
    skyTop: '#0c2124',
    skyBot: '#143336',
    lantern: '#6ee7b7',
    lampGlow: 'rgba(110, 231, 183, 0.26)',
  },
};

function isoProject(gx: number, gy: number): [number, number] {
  return [
    ISO_OX + (gx - gy) * (TILE_W * 0.5),
    ISO_OY + (gx + gy) * (TILE_H * 0.5),
  ];
}

export function isoScreenToTile(sx: number, sy: number): { gx: number; gy: number } | null {
  const dx = (sx - ISO_OX) / (TILE_W * 0.5);
  const dy = (sy - ISO_OY) / (TILE_H * 0.5);
  const gx = Math.floor((dx + dy) * 0.5);
  const gy = Math.floor((dy - dx) * 0.5);
  if (gx < 0 || gy < 0 || gx >= MINI_PARK_SIZE || gy >= MINI_PARK_SIZE) return null;
  return { gx, gy };
}

function drawDiamond(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  fill: string,
  stroke?: string,
  yLift = 0
): void {
  const [x0, y0] = isoProject(gx, gy);
  const [x1, y1] = isoProject(gx + 1, gy);
  const [x2, y2] = isoProject(gx + 1, gy + 1);
  const [x3, y3] = isoProject(gx, gy + 1);
  ctx.beginPath();
  ctx.moveTo(x0, y0 - yLift);
  ctx.lineTo(x1, y1 - yLift);
  ctx.lineTo(x2, y2 - yLift);
  ctx.lineTo(x3, y3 - yLift);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

interface StudioSnapshot {
  grid: MiniParkCellKind[][];
  litter: number[];
  budgetLeft: number;
}

function cloneGrid(grid: readonly (readonly MiniParkCellKind[])[]): MiniParkCellKind[][] {
  return grid.map((row) => [...row]);
}

export class ThemeParkMinigameStudio {
  private readonly dialog = document.getElementById('theme-park-minigame-dialog') as HTMLDialogElement | null;
  private readonly canvas = document.getElementById('tp-mg-canvas') as HTMLCanvasElement | null;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly toolbar = document.getElementById('tp-mg-toolbar');
  private readonly statusEl = document.getElementById('tp-mg-status');
  private readonly metricsEl = document.getElementById('tp-mg-metrics');
  private readonly evalEl = document.getElementById('tp-mg-eval');
  private readonly cellInspectEl = document.getElementById('tp-mg-cell-inspect');
  private readonly challengesEl = document.getElementById('tp-mg-challenges');
  private readonly pauseBtn = document.getElementById('tp-mg-pause-btn') as HTMLButtonElement | null;
  private readonly speedBtn = document.getElementById('tp-mg-speed-btn') as HTMLButtonElement | null;
  private readonly undoBtn = document.getElementById('tp-mg-undo-btn') as HTMLButtonElement | null;
  private readonly redoBtn = document.getElementById('tp-mg-redo-btn') as HTMLButtonElement | null;
  private readonly paletteRow = document.getElementById('tp-mg-palette-row');
  private readonly dispatchRow = document.getElementById('tp-mg-dispatch-row');

  private runtime: MiniParkRuntime | null = null;
  private activeTool: MiniParkCellKind = 'coaster_track';
  private hoverTile: { gx: number; gy: number } | null = null;
  private cursorTile: { gx: number; gy: number } = { gx: 3, gy: 4 };
  private pointerDown = false;
  private pointerErase = false;
  private strokeUndoCaptured = false;
  private strokeModified = false;
  private undoStack: StudioSnapshot[] = [];
  private redoStack: StudioSnapshot[] = [];
  private rafId = 0;
  private lastFrameMs = 0;
  private hudSyncAccum = 0;

  constructor(private readonly deps: MiniParkStudioDeps) {
    this.ctx = this.canvas?.getContext('2d') ?? null;
    this.bindEvents();
  }

  public close(): void {
    if (this.dialog?.open) this.dialog.close();
  }

  public open(): void {
    if (!this.dialog) return;
    const state = this.deps.getState();
    const civ = state.getChosenCiv();
    this.runtime = createMiniParkRuntime(civ.themeParkMiniGame);
    if (this.runtime.eval.reachableRides > 0) {
      warmupMiniParkRuntime(this.runtime, 3.0);
    }
    this.undoStack = [];
    this.redoStack = [];
    this.syncToolbar();
    this.syncPresetCustomization();
    this.syncHistoryButtons();
    this.updateStatsDom();
    this.updateCellInspector();
    this.announce('Mini-Park Studio ready — build coasters, paths & rides, then Apply to City!');
    if (!this.dialog.open) this.dialog.showModal();
    this.startLoop();
  }

  public isOpen(): boolean {
    return Boolean(this.dialog?.open);
  }

  private announce(msg: string): void {
    if (this.statusEl) this.statusEl.textContent = msg;
  }

  private makeSnapshot(): StudioSnapshot | null {
    if (!this.runtime) return null;
    return {
      grid: cloneGrid(this.runtime.grid),
      litter: [...this.runtime.litter],
      budgetLeft: this.runtime.budgetLeft,
    };
  }

  private pushUndoSnapshot(snap: StudioSnapshot): void {
    this.undoStack.push(snap);
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = [];
    this.syncHistoryButtons();
  }

  private performUndo(): void {
    if (!this.runtime || this.undoStack.length === 0) return;
    const current = this.makeSnapshot();
    const prev = this.undoStack.pop()!;
    if (current) this.redoStack.push(current);
    this.restoreSnapshot(prev, 'Undid last Mini-Park edit.');
  }

  private performRedo(): void {
    if (!this.runtime || this.redoStack.length === 0) return;
    const current = this.makeSnapshot();
    const next = this.redoStack.pop()!;
    if (current) this.undoStack.push(current);
    this.restoreSnapshot(next, 'Redid Mini-Park edit.');
  }

  private restoreSnapshot(snap: StudioSnapshot, note: string): void {
    if (!this.runtime) return;
    this.runtime.grid = cloneGrid(snap.grid);
    this.runtime.litter = [...snap.litter];
    this.runtime.budgetLeft = snap.budgetLeft;
    this.runtime.eval = evaluateMiniPark(this.runtime.grid, Math.min(6, this.runtime.ridersServed * 0.25), this.runtime.litter);
    this.syncHistoryButtons();
    this.updateStatsDom();
    this.updateCellInspector();
    this.announce(note);
    this.deps.playClick?.();
  }

  private syncHistoryButtons(): void {
    if (this.undoBtn) this.undoBtn.disabled = this.undoStack.length === 0;
    if (this.redoBtn) this.redoBtn.disabled = this.redoStack.length === 0;
  }

  private updateCellInspector(): void {
    if (!this.cellInspectEl || !this.runtime) return;
    const target = this.hoverTile ?? (document.activeElement === this.canvas ? this.cursorTile : null);
    if (!target) {
      this.cellInspectEl.textContent =
        'Hover or click any park tile to inspect connections, queues & scenery combos (Right-click clears).';
      return;
    }
    this.cellInspectEl.textContent = describeMiniParkCell(this.runtime, target.gx, target.gy);
  }

  private bindEvents(): void {
    if (!this.dialog) return;

    this.dialog.addEventListener('close', () => {
      this.stopLoop();
      this.pointerDown = false;
      this.strokeUndoCaptured = false;
    });

    this.dialog.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.performRedo();
        else this.performUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        this.performRedo();
      }
    });

    // Build Piece Palette Toolbar
    this.toolbar?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mg-tool]');
      const kind = btn?.dataset.mgTool as MiniParkCellKind | undefined;
      if (!kind || !(kind in MINI_PARK_PIECES)) return;
      this.activeTool = kind;
      this.syncToolbar();
      const def = MINI_PARK_PIECES[kind];
      this.announce(`${def.icon} ${def.label} (${def.cost ? `${def.cost}🪙` : 'Free'}): ${def.hint}`);
      this.deps.playClick?.();
    });

    // Presets, Undo/Redo & Playback buttons
    document.getElementById('tp-mg-preset-starter')?.addEventListener('click', () => {
      this.loadPreset('starter', 'Loaded Starter Midway Park');
    });
    document.getElementById('tp-mg-preset-pro')?.addEventListener('click', () => {
      this.loadPreset('pro_loop', 'Loaded 360° Pro Kingdom Showcase');
    });
    document.getElementById('tp-mg-preset-empty')?.addEventListener('click', () => {
      this.loadPreset('empty', 'Cleared park back to blank turf & Gate');
    });

    this.undoBtn?.addEventListener('click', () => this.performUndo());
    this.redoBtn?.addEventListener('click', () => this.performRedo());

    this.pauseBtn?.addEventListener('click', () => {
      if (!this.runtime) return;
      this.runtime.paused = !this.runtime.paused;
      this.pauseBtn!.setAttribute('aria-pressed', String(this.runtime.paused));
      this.pauseBtn!.textContent = this.runtime.paused ? '▶ Resume' : '⏸ Pause';
      this.announce(this.runtime.paused ? 'Mini-Park simulation paused.' : 'Mini-Park simulation resumed.');
      this.deps.playClick?.();
    });

    this.speedBtn?.addEventListener('click', () => {
      if (!this.runtime) return;
      this.runtime.speed = this.runtime.speed === 1 ? 2 : 1;
      this.speedBtn!.setAttribute('aria-pressed', String(this.runtime.speed === 2));
      this.speedBtn!.textContent = this.runtime.speed === 2 ? '⚡ 2× On' : '⚡ 2× Speed';
      this.announce(this.runtime.speed === 2 ? 'Mini-Park speed set to 2×.' : 'Mini-Park speed set to 1×.');
      this.deps.playClick?.();
    });

    // 3D City Theme Palette & Dispatch Mode
    this.paletteRow?.addEventListener('click', (e) => {
      if (!this.runtime) return;
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mg-palette]');
      const pal = btn?.dataset.mgPalette as ThemeParkPaletteId | undefined;
      if (!pal || !(pal in THEME_PARK_PALETTES)) return;
      this.runtime.palette = pal;
      this.syncPresetCustomization();
      this.updateStatsDom();
      this.announce(`3D Park Theme set to ${THEME_PARK_PALETTES[pal].label} — click Apply to update 3D city!`);
      this.deps.playClick?.();
    });

    this.dispatchRow?.addEventListener('click', (e) => {
      if (!this.runtime) return;
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mg-dispatch]');
      const mode = btn?.dataset.mgDispatch as ThemeParkDispatchMode | undefined;
      if (!mode) return;
      this.runtime.dispatchMode = mode;
      this.syncPresetCustomization();
      this.announce(`Coaster Dispatch Tuning: ${DISPATCH_LABELS[mode]} — click Apply to update 3D city!`);
      this.deps.playClick?.();
    });

    // Apply Theme & Bonus only (no new buildings)
    document.getElementById('tp-mg-apply-btn')?.addEventListener('click', () => {
      if (!this.runtime) return;
      const data = exportMiniParkData(this.runtime);
      const state = this.deps.getState();
      const civ = state.getChosenCiv();
      if (state.applyThemeParkMiniGameDesign(civ.id, data)) {
        this.deps.onApplied(data);
        this.deps.playSuccess?.();
        const palLbl = THEME_PARK_PALETTES[data.palette].label;
        const dispLbl = DISPATCH_LABELS[data.dispatchMode];
        this.announce(`Applied ★${data.stars} (${data.rating}/100 · ${palLbl} · ${dispLbl}) to ${civ.name} — 3D rides updated!`);
      }
    });

    // Interactive Map Stamp: close Studio & arm rotatable 3D blueprint cursor on the city map
    document.getElementById('tp-mg-place-btn')?.addEventListener('click', () => {
      if (!this.runtime) return;
      const data = exportMiniParkData(this.runtime);
      const gridCopy = cloneGrid(this.runtime.grid);
      const state = this.deps.getState();
      const civ = state.getChosenCiv();
      state.applyThemeParkMiniGameDesign(civ.id, data);
      this.deps.onApplied(data);
      if (this.dialog?.open) this.dialog.close();
      this.deps.onStartMapPlace(data, gridCopy);
    });

    // 1-Click Auto-Build in City: find best roadside plot & build the full 3D Theme Park immediately
    document.getElementById('tp-mg-autobuild-btn')?.addEventListener('click', () => {
      if (!this.runtime) return;
      const data = exportMiniParkData(this.runtime);
      const res = this.deps.onAutoBuild(data);
      if (res.ok) {
        if (this.dialog?.open) this.dialog.close();
      } else {
        this.announce(res.reason ?? 'Could not auto-build Theme Park — try 🏗️ Place on Map instead.');
        this.deps.playAlert?.();
      }
    });

    // Canvas Pointer & Drag-Painting
    if (this.canvas) {
      const toCanvasCoords = (ev: PointerEvent): { sx: number; sy: number } => {
        const rect = this.canvas!.getBoundingClientRect();
        const scaleX = this.canvas!.width / Math.max(1, rect.width);
        const scaleY = this.canvas!.height / Math.max(1, rect.height);
        return {
          sx: (ev.clientX - rect.left) * scaleX,
          sy: (ev.clientY - rect.top) * scaleY,
        };
      };

      this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      this.canvas.addEventListener('pointerdown', (e) => {
        if (!this.runtime) return;
        const { sx, sy } = toCanvasCoords(e);
        const cell = isoScreenToTile(sx, sy);
        this.pointerDown = true;
        this.pointerErase = e.button === 2 || e.shiftKey || e.altKey;
        this.strokeUndoCaptured = false;
        this.strokeModified = false;
        this.canvas!.setPointerCapture?.(e.pointerId);
        if (cell) {
          this.hoverTile = cell;
          this.cursorTile = { ...cell };
          this.paintCell(cell.gx, cell.gy, this.pointerErase ? 'empty' : this.activeTool, false, true);
        }
      });
      this.canvas.addEventListener('pointermove', (e) => {
        const { sx, sy } = toCanvasCoords(e);
        const cell = isoScreenToTile(sx, sy);
        this.hoverTile = cell;
        if (this.pointerDown && cell && this.runtime) {
          this.cursorTile = { ...cell };
          this.paintCell(cell.gx, cell.gy, this.pointerErase ? 'empty' : this.activeTool, true, true);
        }
        this.updateCellInspector();
      });
      const endDrag = () => {
        this.pointerDown = false;
        this.pointerErase = false;
        this.strokeUndoCaptured = false;
        this.strokeModified = false;
      };
      this.canvas.addEventListener('pointerup', endDrag);
      this.canvas.addEventListener('pointercancel', endDrag);
      this.canvas.addEventListener('pointerleave', () => {
        this.hoverTile = null;
        this.updateCellInspector();
      });

      // Full Keyboard Grid Cursor Support
      this.canvas.addEventListener('keydown', (e) => {
        if (!this.runtime) return;
        let handled = true;
        if (e.key === 'ArrowUp') this.cursorTile.gy = Math.max(0, this.cursorTile.gy - 1);
        else if (e.key === 'ArrowDown') this.cursorTile.gy = Math.min(MINI_PARK_SIZE - 1, this.cursorTile.gy + 1);
        else if (e.key === 'ArrowLeft') this.cursorTile.gx = Math.max(0, this.cursorTile.gx - 1);
        else if (e.key === 'ArrowRight') this.cursorTile.gx = Math.min(MINI_PARK_SIZE - 1, this.cursorTile.gx + 1);
        else if (e.key === 'Enter' || e.key === ' ') {
          this.paintCell(this.cursorTile.gx, this.cursorTile.gy, this.activeTool);
        } else if (e.key === 'Backspace' || e.key === 'Delete') {
          this.paintCell(this.cursorTile.gx, this.cursorTile.gy, 'empty');
        } else {
          handled = false;
        }
        if (handled) {
          e.stopPropagation();
          e.preventDefault();
          this.updateCellInspector();
        }
      });
    }
  }

  private loadPreset(preset: 'starter' | 'pro_loop' | 'empty', label: string): void {
    const snap = this.makeSnapshot();
    if (snap) this.pushUndoSnapshot(snap);
    const savedPalette = this.runtime?.palette ?? 'classic_crimson';
    const savedDispatch = this.runtime?.dispatchMode ?? 'balanced';
    const savedPaused = this.runtime?.paused ?? false;
    const savedSpeed = this.runtime?.speed ?? 1;
    const next = createMiniParkRuntime();
    next.grid = createPresetGrid(preset);
    next.palette = savedPalette;
    next.dispatchMode = savedDispatch;
    next.paused = savedPaused;
    next.speed = savedSpeed;
    next.eval = evaluateMiniPark(next.grid, 0, next.litter);
    next.budgetLeft = Math.max(0, INITIAL_MINI_BUDGET - next.eval.budgetSpent);
    if (preset !== 'empty') {
      warmupMiniParkRuntime(next, 2.8);
    }
    this.runtime = next;
    this.syncPresetCustomization();
    this.updateStatsDom();
    this.updateCellInspector();
    this.announce(label);
    this.deps.playClick?.();
  }

  private paintCell(gx: number, gy: number, tool: MiniParkCellKind, quiet = false, inStroke = false): void {
    if (!this.runtime) return;
    const snapBefore = (!inStroke || !this.strokeUndoCaptured) ? this.makeSnapshot() : null;
    const prevClosed = this.runtime.eval.coaster.closedLoop;
    const res = applyMiniParkEdit(this.runtime, gx, gy, tool);
    if (res.ok) {
      if (snapBefore && (!inStroke || !this.strokeModified)) {
        this.pushUndoSnapshot(snapBefore);
        this.strokeUndoCaptured = true;
      }
      this.strokeModified = true;
      this.updateStatsDom();
      this.updateCellInspector();
      const nowClosed = this.runtime.eval.coaster.closedLoop;
      if (!prevClosed && nowClosed) {
        this.announce(`🎉 Coaster Circuit Closed! Excitement ${this.runtime.eval.coaster.excitement}/10 — Park Rating ${this.runtime.eval.score}/100!`);
        this.deps.playSuccess?.();
      } else if (!quiet) {
        this.deps.playClick?.();
      }
    } else if (!quiet && res.reason) {
      this.announce(res.reason);
      this.deps.playAlert?.();
    }
  }

  private syncToolbar(): void {
    if (!this.toolbar) return;
    for (const kind of MINI_PARK_TOOL_ORDER) {
      const btn = this.toolbar.querySelector<HTMLButtonElement>(`button[data-mg-tool="${kind}"]`);
      if (btn) btn.setAttribute('aria-pressed', String(kind === this.activeTool));
    }
  }

  private syncPresetCustomization(): void {
    if (!this.runtime) return;
    if (this.paletteRow) {
      for (const btn of this.paletteRow.querySelectorAll<HTMLButtonElement>('button[data-mg-palette]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.mgPalette === this.runtime.palette));
      }
    }
    if (this.dispatchRow) {
      for (const btn of this.dispatchRow.querySelectorAll<HTMLButtonElement>('button[data-mg-dispatch]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.mgDispatch === this.runtime.dispatchMode));
      }
    }
    if (this.pauseBtn) {
      this.pauseBtn.setAttribute('aria-pressed', String(this.runtime.paused));
      this.pauseBtn.textContent = this.runtime.paused ? '▶ Resume' : '⏸ Pause';
    }
    if (this.speedBtn) {
      this.speedBtn.setAttribute('aria-pressed', String(this.runtime.speed === 2));
      this.speedBtn.textContent = this.runtime.speed === 2 ? '⚡ 2× On' : '⚡ 2× Speed';
    }
  }

  private updateStatsDom(): void {
    if (!this.runtime) return;
    const rt = this.runtime;
    const ev = rt.eval;
    const starGlyph = ev.stars > 0 ? '★'.repeat(ev.stars) + '☆'.repeat(5 - ev.stars) : '☆☆☆☆☆';
    if (this.metricsEl) {
      this.metricsEl.innerHTML = `
        <span class="tp-chip">💰 Budget <strong>${rt.budgetLeft}🪙</strong></span>
        <span class="tp-chip tp-chip-gold">${starGlyph} <strong>${ev.score}/100</strong> (${ev.tierName})</span>
        <span class="tp-chip">🎢 Excitement <strong>${ev.coaster.excitement.toFixed(1)}</strong> · ${ev.coaster.closedLoop ? '✅ Loop Closed' : `${ev.coaster.trackTiles} rails`}</span>
        <span class="tp-chip">🧼 Clean <strong>${ev.cleanlinessPct}%</strong> · 🎟️ Riders <strong>${rt.ridersServed}</strong> · Rev <strong>${rt.parkRevenue}🪙</strong></span>
      `;
    }
    if (this.challengesEl) {
      this.challengesEl.innerHTML =
        `<div class="tp-mg-group-lbl">Park Goals (${ev.challenges.filter((c) => c.done).length}/${ev.challenges.length})</div>` +
        ev.challenges
          .map((c) => `<div class="tp-chal-row" data-done="${c.done}"><span>${c.done ? '✅' : '⬜'}</span><span>${c.label}</span></div>`)
          .join('');
    }
    if (this.evalEl) {
      const state = this.deps.getState();
      const bp = compileMiniParkBlueprint(rt.grid, 0);
      const costText = state.infiniteMana
        ? 'Free (Inf. Mana)'
        : `${bp.woodCost}🪵 ${bp.stoneCost}🪨 ${bp.goldCost}🪙`;
      const cityGoldBonus = ev.stars > 0 ? `+${ev.stars * 3 + (ev.coaster.closedLoop ? 2 : 0)}🪙/t Tour Gold` : 'Earn 1★+ for Tour Bonus';
      const lvBonus = ev.stars >= 4 ? ' · +2 City Land Val' : '';
      const builtAttractions = state.getChosenCiv().themeParkSynergy?.attractionsCount ?? 0;
      const activationNote =
        builtAttractions === 0 ? ' · <em>Activates once a Theme Park ride is built on the map</em>' : '';
      this.evalEl.innerHTML = `
        <div class="tp-tip-row"><strong>3D Map Stamp (${bp.width}×${bp.height}):</strong> ${bp.attractionsLabel} · <strong>${costText}</strong> · <em>${ev.tip}</em></div>
        <div class="tp-bonus-row">City Reward: <strong>${cityGoldBonus}</strong> · <strong>+${ev.stars * 5}%</strong> Attendance · <strong>+${ev.stars * 4}%</strong> Retail${lvBonus} · <strong>${THEME_PARK_PALETTES[rt.palette].label}</strong>${activationNote}</div>
      `;
    }
  }

  private startLoop(): void {
    if (this.rafId) return;
    this.lastFrameMs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000));
      this.lastFrameMs = now;
      if (this.runtime) {
        stepMiniParkRuntime(this.runtime, dt);
        this.renderCanvas();
        this.hudSyncAccum += dt;
        if (this.hudSyncAccum >= 0.25) {
          this.hudSyncAccum = 0;
          this.updateStatsDom();
          if (this.hoverTile || document.activeElement === this.canvas) {
            this.updateCellInspector();
          }
        }
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private renderCanvas(): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    const rt = this.runtime;
    if (!ctx || !canvas || !rt) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    // Theme-matched twilight sky & subtle glow backdrop
    const atmo = PALETTE_ATMOSPHERE[rt.palette];
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, atmo.skyTop);
    sky.addColorStop(1, atmo.skyBot);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    const pal = THEME_PARK_PALETTES[rt.palette];
    const connCoasterSet = new Set(rt.eval.coaster.connectedIndices);
    const { queueByCell, ridingByCell } = getAttractionActivity(rt);

    // Park diorama thick earth & limestone plinth skirt
    const [, pN_y] = isoProject(0, 0);
    const [pE_x, pE_y] = isoProject(MINI_PARK_SIZE, 0);
    const [pS_x, pS_y] = isoProject(MINI_PARK_SIZE, MINI_PARK_SIZE);
    const [pW_x, pW_y] = isoProject(0, MINI_PARK_SIZE);
    void pN_y;
    ctx.fillStyle = '#3f3529';
    ctx.beginPath();
    ctx.moveTo(pW_x, pW_y);
    ctx.lineTo(pS_x, pS_y);
    ctx.lineTo(pS_x, pS_y + 13);
    ctx.lineTo(pW_x, pW_y + 13);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2d261d';
    ctx.beginPath();
    ctx.moveTo(pS_x, pS_y);
    ctx.lineTo(pE_x, pE_y);
    ctx.lineTo(pE_x, pE_y + 13);
    ctx.lineTo(pS_x, pS_y + 13);
    ctx.closePath();
    ctx.fill();

    // Painter's-order back-to-front tiles (`gx + gy`)
    for (let sum = 0; sum <= (MINI_PARK_SIZE - 1) * 2; sum++) {
      for (let gx = 0; gx < MINI_PARK_SIZE; gx++) {
        const gy = sum - gx;
        if (gy < 0 || gy >= MINI_PARK_SIZE) continue;
        const kind = rt.grid[gy][gx];
        const idx = gy * MINI_PARK_SIZE + gx;
        const even = (gx + gy) % 2 === 0;
        let ground = even ? '#4c8640' : '#447938';
        if (kind === 'path') ground = '#d2c6ae';
        else if (kind === 'gate') ground = '#b44038';
        else if (kind === 'flume') ground = '#268ca9';
        else if (kind === 'coaster_station') ground = '#c6b9a0';
        drawDiamond(ctx, gx, gy, ground, 'rgba(15, 23, 42, 0.28)');

        // Active cursor / hover highlight + placement preview outline
        const isHover = this.hoverTile?.gx === gx && this.hoverTile?.gy === gy;
        const isCursor = document.activeElement === canvas && this.cursorTile.gx === gx && this.cursorTile.gy === gy;
        if (isHover || isCursor) {
          const eraseActive = this.pointerErase || this.activeTool === 'empty';
          drawDiamond(
            ctx,
            gx,
            gy,
            eraseActive ? 'rgba(248, 113, 113, 0.25)' : 'rgba(253, 224, 71, 0.24)',
            eraseActive ? '#f87171' : '#fde047'
          );
          if (!eraseActive && kind !== this.activeTool && this.activeTool !== 'empty') {
            ctx.save();
            ctx.globalAlpha = 0.55;
            ctx.font = '14px sans-serif';
            ctx.textAlign = 'center';
            const [hx, hy] = isoProject(gx + 0.5, gy + 0.5);
            ctx.fillText(MINI_PARK_PIECES[this.activeTool].icon, hx, hy - 4);
            ctx.restore();
          }
        }

        const [cx, cy] = isoProject(gx + 0.5, gy + 0.5);
        this.drawPiece(ctx, rt, gx, gy, idx, kind, cx, cy, pal, atmo, connCoasterSet, queueByCell[idx] + ridingByCell[idx]);
      }
    }

    // Animated miniature Roller Coaster train racing along custom track circuit!
    this.drawMiniCoasterTrain(ctx, rt, pal);

    // Animated Guests (Peeps) walking paths, queuing & resting
    for (const p of rt.peeps) {
      if (p.state === 'riding') continue;
      const [px, py] = isoProject(p.x + 0.5, p.y + 0.5);
      const bob = p.state === 'walking' ? Math.abs(Math.sin(rt.simTimeSec * 8.5 + p.id)) * 1.8 : 0;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(px, py + 1, 3.3, 1.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = p.shirtHex;
      ctx.fillRect(px - 2.1, py - 6.8 - bob, 4.2, 5.8);
      ctx.fillStyle = '#fde6c4';
      ctx.beginPath();
      ctx.arc(px, py - 9.1 - bob, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Queue / rest micro indicator
      if (p.state === 'queuing') {
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(px - 1, py - 13.5, 2, 2);
      } else if (p.state === 'resting') {
        ctx.fillStyle = '#86efac';
        ctx.fillRect(px - 1, py - 13.5, 2, 2);
      }
    }

    // Floating mood / ticket coin bursts
    ctx.font = 'bold 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const b of rt.bursts) {
      const [bx, by] = isoProject(b.x + 0.5, b.y + 0.5);
      const frac = 1 - b.ttl / b.maxTtl;
      ctx.globalAlpha = Math.max(0, Math.min(1, b.ttl / (b.maxTtl * 0.45)));
      ctx.fillStyle = b.color;
      ctx.fillText(b.text, bx, by - 15 - frac * 17);
    }
    ctx.globalAlpha = 1;
  }

  private drawPiece(
    ctx: CanvasRenderingContext2D,
    rt: MiniParkRuntime,
    gx: number,
    gy: number,
    idx: number,
    kind: MiniParkCellKind,
    cx: number,
    cy: number,
    pal: (typeof THEME_PARK_PALETTES)['classic_crimson'],
    atmo: (typeof PALETTE_ATMOSPHERE)['classic_crimson'],
    connCoasterSet: Set<number>,
    visitorsHere: number
  ): void {
    const t = rt.simTimeSec;

    if (kind === 'path') {
      // Decorative flagstones + palette night fairy lamp + litter specks if any
      ctx.fillStyle = '#dfd5c0';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 8.5, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
      if ((gx + gy) % 2 === 0) {
        ctx.fillStyle = atmo.lampGlow;
        ctx.beginPath();
        ctx.arc(cx - 10, cy - 3, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = atmo.lantern;
        ctx.beginPath();
        ctx.arc(cx - 10, cy - 4, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      const litCount = rt.litter?.[idx] ?? 0;
      for (let l = 0; l < litCount; l++) {
        ctx.fillStyle = l % 2 === 0 ? '#fca5a5' : '#fde047';
        ctx.fillRect(cx - 4 + l * 4, cy + (l % 2 === 0 ? 1 : -1), 2, 2);
      }
      return;
    }

    if (kind === 'gate') {
      // Iconic twin miniature castle turrets + crimson-gold portal banner
      ctx.fillStyle = '#e7dcc8';
      ctx.fillRect(cx - 12, cy - 16, 7, 16);
      ctx.fillRect(cx + 5, cy - 16, 7, 16);
      ctx.fillStyle = '#2553a8';
      for (const tx of [cx - 8.5, cx + 8.5]) {
        ctx.beginPath();
        ctx.moveTo(tx - 5, cy - 16);
        ctx.lineTo(tx, cy - 26);
        ctx.lineTo(tx + 5, cy - 16);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#eab308';
      ctx.fillRect(cx - 8, cy - 14, 16, 4);
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(cx - 3.5, cy - 8, 7, 8);
      return;
    }

    if (isCoasterPiece(kind)) {
      const liftY = kind === 'coaster_lift' ? 14 : kind === 'coaster_loop' ? 7 : 6;
      const inCircuit = connCoasterSet.has(idx);
      const railColor = inCircuit ? pal.coasterTrainA : '#f59e0b';

      // Steel trestle legs
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cx - 4, cy);
      ctx.lineTo(cx - 2, cy - liftY);
      ctx.moveTo(cx + 4, cy);
      ctx.lineTo(cx + 2, cy - liftY);
      ctx.stroke();

      // Connective dual steel rails & sleepers to adjacent coaster cells
      const dirs: Array<[number, number]> = [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ];
      let hasNeighbor = false;
      let tangentDx = 1;
      let tangentDy = 0;
      for (const [dx, dy] of dirs) {
        const nx = gx + dx;
        const ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= MINI_PARK_SIZE || ny >= MINI_PARK_SIZE) continue;
        const nk = rt.grid[ny][nx];
        if (!isCoasterPiece(nk)) continue;
        hasNeighbor = true;
        tangentDx = dx;
        tangentDy = dy;
        const nLift = nk === 'coaster_lift' ? 14 : nk === 'coaster_loop' ? 7 : 6;
        const [ex, ey] = isoProject(gx + 0.5 + dx * 0.5, gy + 0.5 + dy * 0.5);
        const midLift = (liftY + nLift) * 0.5;
        const vx = ex - cx;
        const vy = ey - midLift - (cy - liftY);
        const vLen = Math.max(1, Math.hypot(vx, vy));
        const pxN = (-vy / vLen) * 2.1;
        const pyN = (vx / vLen) * 2.1;

        // Cross ties along spine
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.2;
        for (const frac of [0.28, 0.68]) {
          const sx = cx + vx * frac;
          const sy = cy - liftY + vy * frac;
          ctx.beginPath();
          ctx.moveTo(sx - pxN * 1.4, sy - pyN * 1.4);
          ctx.lineTo(sx + pxN * 1.4, sy + pyN * 1.4);
          ctx.stroke();
        }

        // Dual rails
        ctx.strokeStyle = railColor;
        ctx.lineWidth = 1.9;
        for (const sgn of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(cx + pxN * sgn, cy - liftY + pyN * sgn);
          ctx.lineTo(ex + pxN * sgn, ey - midLift + pyN * sgn);
          ctx.stroke();
        }
      }
      if (!hasNeighbor) {
        ctx.beginPath();
        ctx.arc(cx, cy - liftY, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = railColor;
        ctx.fill();
      }
      if (!inCircuit) {
        // Dashed orphan highlight so user notices disconnected track tile
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.arc(cx, cy - liftY, 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (kind === 'coaster_station') {
        ctx.fillStyle = '#f1e6d2';
        ctx.fillRect(cx - 11, cy - 11, 22, 10);
        ctx.fillStyle = '#cf3636';
        ctx.beginPath();
        ctx.moveTo(cx - 13, cy - 11);
        ctx.lineTo(cx, cy - 19);
        ctx.lineTo(cx + 13, cy - 11);
        ctx.closePath();
        ctx.fill();
        this.drawVisitorPips(ctx, cx, cy + 4, visitorsHere);
      } else if (kind === 'coaster_loop') {
        // Directional elliptical 360° vertical loop aligned with track heading + chasing LEDs!
        const [p0x, p0y] = isoProject(gx + 0.5 - tangentDx * 0.35, gy + 0.5 - tangentDy * 0.35);
        const [p1x, p1y] = isoProject(gx + 0.5 + tangentDx * 0.35, gy + 0.5 + tangentDy * 0.35);
        const loopTilt = Math.atan2(p1y - p0y, p1x - p0x);
        const loopCy = cy - 16.5;
        ctx.save();
        ctx.translate(cx, loopCy);
        ctx.rotate(loopTilt * 0.35);
        ctx.strokeStyle = pal.ferrisWheelAccent;
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.ellipse(0, 0, 8.8, 11.2, 0, 0, Math.PI * 2);
        ctx.stroke();
        // Chasing rim bulbs
        for (let b = 0; b < 4; b++) {
          const ba = t * 4.2 + (b / 4) * Math.PI * 2;
          ctx.fillStyle = b % 2 === 0 ? pal.ledHex : pal.coasterTrainB;
          ctx.beginPath();
          ctx.arc(Math.cos(ba) * 8.8, Math.sin(ba) * 11.2, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else if (kind === 'coaster_lift') {
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(cx, cy - liftY - 3, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }

    if (kind === 'ferris') {
      const hubX = cx;
      const hubY = cy - 21;
      const r = 14.5;
      // A-frame support legs
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy + 1);
      ctx.lineTo(hubX, hubY);
      ctx.lineTo(cx + 9, cy + 1);
      ctx.stroke();

      const spin = t * 0.9 * pal.speedMult;
      ctx.strokeStyle = pal.ferrisWheelAccent;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(hubX, hubY, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = pal.ledHex;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.arc(hubX, hubY, r * 0.65, 0, Math.PI * 2);
      ctx.stroke();

      const capCols = ['#e0463c', '#2d8ce0', '#f2be36', '#3cb878', '#a858d6', '#f27835', '#ec4899', '#14b8a6'];
      for (let i = 0; i < 8; i++) {
        const a = spin + (i / 8) * Math.PI * 2;
        const gxP = hubX + Math.cos(a) * r;
        const gyP = hubY + Math.sin(a) * r;
        ctx.strokeStyle = 'rgba(255,255,255,0.52)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hubX, hubY);
        ctx.lineTo(gxP, gyP);
        ctx.stroke();
        // Upright gondola hanging down + tiny rider dot
        ctx.fillStyle = capCols[i];
        ctx.fillRect(gxP - 2.6, gyP, 5.2, 4.8);
        ctx.fillStyle = '#fde6c4';
        ctx.fillRect(gxP - 1, gyP + 0.8, 2, 1.8);
      }
      this.drawVisitorPips(ctx, cx, cy + 4, visitorsHere);
      return;
    }

    if (kind === 'carousel') {
      const rX = 13.5;
      const rY = 6.5;
      ctx.fillStyle = '#f5ecd8';
      ctx.fillRect(cx - 9, cy - 10, 18, 9);
      const spin = t * 1.45;
      // Alternating prancing horse dots around lower tier
      for (let h = 0; h < 6; h++) {
        const ha = spin + (h / 6) * Math.PI * 2;
        const hx = cx + Math.cos(ha) * (rX * 0.72);
        const hy = cy - 6 + Math.sin(ha) * (rY * 0.72) + Math.sin(t * 5 + h) * 1.6;
        ctx.fillStyle = h % 2 === 0 ? '#ffffff' : '#fde68a';
        ctx.fillRect(hx - 1.4, hy - 3, 2.8, 3.2);
      }
      // Palette-accented rotating conical tent
      const stripeHex = pal.coasterTrainA === '#f2c037' ? '#cf3636' : pal.coasterTrainA;
      for (let i = 0; i < 8; i++) {
        const a0 = spin + (i / 8) * Math.PI * 2;
        const a1 = spin + ((i + 1) / 8) * Math.PI * 2;
        ctx.fillStyle = i % 2 === 0 ? stripeHex : '#fef3c7';
        ctx.beginPath();
        ctx.moveTo(cx, cy - 22);
        ctx.lineTo(cx + Math.cos(a0) * rX, cy - 10 + Math.sin(a0) * rY);
        ctx.lineTo(cx + Math.cos(a1) * rX, cy - 10 + Math.sin(a1) * rY);
        ctx.closePath();
        ctx.fill();
      }
      this.drawVisitorPips(ctx, cx, cy + 4, visitorsHere);
      return;
    }

    if (kind === 'flume') {
      const shimmer = 0.5 + 0.5 * Math.sin(t * 4 + gx);
      ctx.strokeStyle = `rgba(186, 230, 253, ${0.4 + shimmer * 0.45})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 10, 5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 12);
      ctx.quadraticCurveTo(cx, cy - 16, cx + 6, cy - 1);
      ctx.stroke();
      // Animated plunging log boat + splash droplets!
      const lf = (t * 0.45 + gx * 0.2) % 1;
      const omt = 1 - lf;
      const bx = omt * omt * (cx - 9) + 2 * omt * lf * cx + lf * lf * (cx + 6);
      const by = omt * omt * (cy - 12) + 2 * omt * lf * (cy - 16) + lf * lf * (cy - 1);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(bx - 3, by - 2.2, 6, 3.5);
      if (lf > 0.78) {
        const sp = (lf - 0.78) / 0.22;
        ctx.strokeStyle = `rgba(224, 242, 254, ${1 - sp})`;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.ellipse(cx + 6, cy - 1, 4 + sp * 7, 2 + sp * 3.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      this.drawVisitorPips(ctx, cx, cy + 4, visitorsHere);
      return;
    }

    if (kind === 'burger' || kind === 'ice_cream') {
      ctx.fillStyle = '#f5efe6';
      ctx.fillRect(cx - 8, cy - 11, 16, 10);
      ctx.fillStyle = kind === 'burger' ? '#ea580c' : '#ec4899';
      ctx.fillRect(cx - 9, cy - 14, 18, 4);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(cx - 5, cy - 8, 10, 4);
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(kind === 'burger' ? '🍔' : '🍦', cx, cy - 16);
      return;
    }

    if (kind === 'garden') {
      // Sculpted fountain + looping turquoise splash arcs + pine tree
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.ellipse(cx - 5, cy, 7, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.ellipse(cx - 5, cy - 0.5, 5, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
      const jet = 5 + Math.sin(t * 5 + gx) * 1.5;
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - 5, cy - 1);
      ctx.lineTo(cx - 5, cy - jet);
      ctx.stroke();

      ctx.fillStyle = '#2d7a36';
      ctx.beginPath();
      ctx.moveTo(cx + 6 - 5, cy - 4);
      ctx.lineTo(cx + 6, cy - 18);
      ctx.lineTo(cx + 6 + 5, cy - 4);
      ctx.closePath();
      ctx.fill();
      return;
    }

    if (kind === 'bench_bin') {
      ctx.fillStyle = '#b45309';
      ctx.fillRect(cx - 7, cy - 4, 9, 4);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(cx + 3.5, cy - 6, 4.5, 6);
    }
  }

  private drawVisitorPips(ctx: CanvasRenderingContext2D, cx: number, cy: number, count: number): void {
    const shown = Math.min(4, count);
    for (let i = 0; i < shown; i++) {
      ctx.fillStyle = i === 0 ? '#38bdf8' : '#fde047';
      ctx.beginPath();
      ctx.arc(cx - 6 + i * 4, cy, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawMiniCoasterTrain(
    ctx: CanvasRenderingContext2D,
    rt: MiniParkRuntime,
    pal: (typeof THEME_PARK_PALETTES)['classic_crimson']
  ): void {
    const coaster = rt.eval.coaster;
    if (!coaster.hasStation || coaster.path.length < 2) return;
    const len = coaster.path.length;
    const totalSeg = coaster.closedLoop ? len : (len - 1) * 2;
    const sampleTrainPt = (offset: number): { sx: number; sy: number; dx: number; dy: number } => {
      let prog = ((rt.coasterProgress - offset) % totalSeg + totalSeg) % totalSeg;
      if (!coaster.closedLoop && prog > len - 1) prog = (len - 1) * 2 - prog;
      const i0 = Math.floor(prog) % len;
      const i1 = coaster.closedLoop ? (i0 + 1) % len : Math.min(len - 1, i0 + 1);
      const frac = prog - Math.floor(prog);
      const a = coaster.path[i0];
      const b = coaster.path[i1];
      const gx = a.x + (b.x - a.x) * frac + 0.5;
      const gy = a.y + (b.y - a.y) * frac + 0.5;
      const [x, y] = isoProject(gx, gy);
      const [xA, yA] = isoProject(a.x + 0.5, a.y + 0.5);
      const [xB, yB] = isoProject(b.x + 0.5, b.y + 0.5);
      const hA = a.kind === 'coaster_lift' ? 14 : a.kind === 'coaster_loop' ? 7 : 6;
      const hB = b.kind === 'coaster_lift' ? 14 : b.kind === 'coaster_loop' ? 7 : 6;
      let lift = hA + (hB - hA) * frac;
      let sx = x;
      // Full 360° circular revolution when passing through a `coaster_loop` center!
      if (a.kind === 'coaster_loop' && frac < 0.72) {
        const theta = (frac / 0.72) * Math.PI * 2;
        const fwdLen = Math.max(1, Math.hypot(xB - xA, yB - yA));
        const loopR = 10.2;
        sx += ((xB - xA) / fwdLen) * Math.sin(theta) * loopR * 0.55;
        lift += (1 - Math.cos(theta)) * loopR * 0.95;
      }
      return { sx, sy: y - lift, dx: xB - xA, dy: yB - yA - (hB - hA) };
    };

    for (let c = 3; c >= 0; c--) {
      const pt = sampleTrainPt(c * 0.30);
      const ang = Math.atan2(pt.dy, pt.dx);
      ctx.save();
      ctx.translate(pt.sx, pt.sy);
      ctx.rotate(ang);
      ctx.fillStyle = c === 0 ? pal.coasterTrainB : pal.coasterTrainA;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(-4.6, -2.8, 9.2, 5.6, 2);
      ctx.fill();
      ctx.stroke();
      // Tiny passenger heads riding inside each car
      ctx.fillStyle = '#fde6c4';
      ctx.beginPath();
      ctx.arc(-1.4, -1.8, 1.3, 0, Math.PI * 2);
      ctx.arc(1.5, -1.8, 1.3, 0, Math.PI * 2);
      ctx.fill();
      if (c === 0) {
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(4.8, 0, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}
