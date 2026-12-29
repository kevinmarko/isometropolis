/**
 * ux-tooling HUD: time-of-day slider + day speed, the Transit lines toggle and Replay tour (in the World Overlays card),
 * the traffic trip chips and diagnosis card, the building info card and the tour card.
 *
 * All DOM is injected from here (and its stylesheet from UX_CSS) so index.html / style.css stay untouched and the
 * controls degrade to nothing if an anchor element is missing. main.ts wires the callbacks.
 */
import { getMultiTileSize, STRUCTURE_DEFS } from '../sim/constants.ts';
import { classifyConstructionTier, getConstructionStage } from '../sim/construction.ts';
import type { Tile } from '../types.ts';
import { TRIP_PURPOSES, TRIP_PURPOSE_DEFS } from '../sim/tripPurposes.ts';
import { ALL_TRAFFIC, type LensPurpose, type TrafficLens } from '../sim/trafficLens.ts';
import type { TrafficDiagnosis } from '../sim/trafficDiagnosis.ts';
import { DIAG_CSS, renderTrafficDiagnosis } from './trafficDiagnosisView.ts';
import type { DataOverlayFlags, UxOverlayId } from '../render3d/overlays3d.ts';
import { transitLegendColor } from '../render3d/transitOverlay3d.ts';
import type { TourStep } from './tour.ts';
import { syncTourMenus, type TourMenuLike } from './tourMenus.ts';
import { DEMOLISH_TITLE, type InspectAction, type InspectActionKind } from './inspectActions.ts';

export const DAY_SPEED_KEY = 'isometropolis_day_speed_v1';
export const DAY_SPEEDS = [0.25, 0.5, 1, 2, 4, 8] as const;

export const UX_CSS = `
.ux-time{display:inline-flex;align-items:center;gap:6px;padding:3px 8px;border:1px solid var(--border-subtle);border-radius:999px;background:rgba(26,37,59,.6);font-size:11px;color:var(--text-muted)}
.ux-time input[type=range]{width:96px;accent-color:var(--accent)}
.ux-time select{background:#15171a;color:var(--text-main);border:1px solid var(--border-subtle);border-radius:6px;font-size:11px;padding:1px 2px}
.ux-time-readout{min-width:38px;text-align:right;font-variant-numeric:tabular-nums;color:var(--text-main)}
#ux-ov-extras{margin-top:6px}
#ux-ov-extras .ux-ov-row{display:flex;flex-direction:column;gap:2px;margin-bottom:4px}
#ux-ov-extras .ux-ov-grad{height:5px;border-radius:999px;border:1px solid var(--border-subtle);opacity:.35}
#ux-ov-extras button[aria-pressed=true]+.ux-ov-grad{opacity:1}
.ux-tour-replay{margin-top:4px;width:100%}
.ux-card{position:absolute;z-index:30;min-width:190px;max-width:250px;padding:8px 10px;border-radius:10px;background:rgba(11,18,34,.95);border:1px solid var(--border-accent);box-shadow:0 8px 24px rgba(0,0,0,.45);color:var(--text-main);font-size:12px;line-height:1.4;pointer-events:auto}
.ux-card h3{margin:0 18px 4px 0;font-size:13px;color:var(--gold)}
.ux-card .ux-close{position:absolute;top:4px;right:6px;background:none;border:0;color:var(--text-muted);cursor:pointer;font-size:14px}
.ux-card dl{display:grid;grid-template-columns:auto 1fr;gap:1px 8px;margin:0}
.ux-card dt{color:var(--text-muted)}.ux-card dd{margin:0;text-align:right}
.ux-card .ux-actions{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.ux-card .ux-actions button{flex:1 1 auto;padding:3px 6px;font-size:11px}
.ux-card .ux-actions button[aria-pressed=true]{border-color:var(--accent)}
.ux-tour{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);z-index:40;width:min(420px,calc(100% - 24px));padding:12px 14px;border-radius:12px;background:rgba(11,18,34,.96);border:1px solid var(--border-accent);box-shadow:0 12px 36px rgba(0,0,0,.55);color:var(--text-main);font-size:13px;line-height:1.45}
.ux-tour h3{margin:0 0 4px;font-size:15px;color:var(--gold)}
.ux-tour p{margin:0 0 10px}
.ux-tour-bar{display:flex;align-items:center;gap:8px}
.ux-tour-step{flex:1;color:var(--text-muted);font-size:11px}
.ux-tour-anchor{outline:2px solid #ffc94a!important;outline-offset:2px;box-shadow:0 0 0 6px rgba(255,201,74,.25)!important;animation:uxPulse 1.1s ease-in-out infinite}
@keyframes uxPulse{50%{box-shadow:0 0 0 10px rgba(255,201,74,.05)}}
@media (prefers-reduced-motion:reduce){.ux-tour-anchor{animation:none}}
body.photo-mode .ux-card,body.photo-mode .ux-tour{display:none}
${DIAG_CSS}`;

function gradientCss(fn: (v: number) => [number, number, number]): string {
  const stops: string[] = [];
  for (let i = 0; i <= 8; i++) {
    const c = fn(i / 8);
    stops.push(`rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)}) ${(i / 8) * 100}%`);
  }
  return `linear-gradient(90deg,${stops.join(',')})`;
}

/** "HH:MM" for a 0..1 day fraction. */
export function formatDayTime(t: number): string {
  const m = Math.round((((t % 1) + 1) % 1) * 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export interface UxDeps {
  getDayTime(): number;
  setDayTime(t: number): void;
  setDaySpeed(mult: number): void;
  onOverlays(flags: DataOverlayFlags): void;
  /** The traffic heatmap's purpose lens changed (all traffic, or one trip purpose). */
  onTrafficLens?(lens: TrafficLens): void;
  /** Switch World Overlays to its Traffic view (the diagnosis's "show only these trips" needs the heatmap on). */
  onShowTrafficOverlay?(): void;
  /** Current traffic diagnosis for the player's city (null before there is one). Called about once a second while shown. */
  getTrafficDiagnosis?(): TrafficDiagnosis | null;
  /** Centre the camera on a tile (the diagnosis's "jump to this hard spot"). */
  onFocusTile?(x: number, y: number): void;
  onReplayTour(): void;
  onTourNext(): void;
  onTourBack(): void;
  onTourSkip(): void;
  onCardClose(): void;
  /** The tour is about to highlight this element: bring forward whatever tab or pane hides it. */
  onRevealAnchor?(el: Element): void;
  onLotDesign?(action: 'reroll' | 'pick' | 'reset', x: number, y: number): void;
  /** A quick action on the building card, for the building whose corner is (x, y). */
  onCardAction?(action: InspectActionKind | 'route-query' | 'ride-coaster' | 'watch-pin', x: number, y: number): void;
}

export interface BuildingCardInfo {
  tile: Tile;
  x: number;
  y: number;
  architectureLabel?: string | null;
  canRedesign?: boolean;
  pinned?: boolean;
  /** The Inspector's Fix / Upgrade / Demolish for this building (`cardActionsFor`). */
  actions?: InspectAction[];
  canRouteQuery?: boolean;
  routeQueryOn?: boolean;
  canRideCoaster?: boolean;
  watchPinned?: boolean;
}

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const ZONE_DISPLAY: Record<string, string> = {
  residential: 'Residential',
  commercial: 'Commercial',
  mixed: 'Mixed-Use',
  industrial: 'Industrial',
};

export function buildingCardRows(t: Tile): Array<[string, string]> {
  const def = STRUCTURE_DEFS[t.structure];
  const rows: Array<[string, string]> = [];
  if (t.buildProgress < 100) {
    const sz = getMultiTileSize(t);
    const tier = classifyConstructionTier(t.structure, sz.w, sz.h, t.level, t.zoneDensity);
    const { label } = getConstructionStage(t.buildProgress, tier);
    rows.push(['Build', `${Math.round(t.buildProgress)}% · ${label}`]);
  }
  rows.push(['Level', `${t.level}`]);
  if (def && t.maxHp > 0) rows.push(['Condition', `${Math.round((t.hp / Math.max(1, t.maxHp)) * 100)}%`]);
  if (t.zone && t.zone !== 'none') {
    const zLabel = ZONE_DISPLAY[t.zone] ?? t.zone;
    rows.push(['Zone', `${zLabel}${t.zoneDensity ? ` · Tier ${t.zoneDensity}` : ''}`]);
  }
  if (t.structure === 'shophouse' || t.structure === 'mixed_block' || t.structure === 'mixed_tower') {
    rows.push(['Uses', 'Apartments + Ground-Floor Shops']);
  }
  if (t.powered !== undefined) rows.push(['Power', t.powered ? 'On' : 'Off']);
  if (t.watered !== undefined) rows.push(['Water', t.watered ? 'On' : 'Off']);
  if (t.landValue !== undefined) rows.push(['Land value', `${Math.round(t.landValue)}`]);
  if (t.pollution !== undefined) rows.push(['Pollution', `${Math.round(t.pollution)}`]);
  if (t.noiseLevel !== undefined) rows.push(['Noise', `${Math.round(t.noiseLevel)} dB`]);
  if (t.crimeRisk !== undefined) rows.push(['Crime risk', `${Math.round(t.crimeRisk)}`]);
  if (t.historic) rows.push(['Status', 'Historic']);
  if (t.hasTourBusStop || t.manualStopKind === 'tour_bus') rows.push(['Tour Bus Stop', 'Yes']);
  return rows;
}

export class UxHud {
  private readonly slider: HTMLInputElement | null = null;
  private readonly readout: HTMLElement | null = null;
  private readonly speedSel: HTMLSelectElement | null = null;
  private readonly card: HTMLElement;
  private readonly tour: HTMLElement;
  private dragging = false;
  private lastSynced = -1;
  public readonly flags: DataOverlayFlags = { traffic: false, landValue: false, pollution: false, transit: false };
  private anchored: Element[] = [];
  /** Top-bar menus the tour opened to show an anchor; closed again when the step changes or the tour ends. */
  private tourMenus: TourMenuLike[] = [];
  private readonly toggleBtns = new Map<UxOverlayId, HTMLButtonElement>();
  private lensEl: HTMLElement | null = null;
  private lensSlotEl: HTMLElement | null = null;
  /** True while World Overlays is on its Traffic view (the heatmap is shown, so the trip chips are too). */
  private trafficShown = false;
  private diagBody: HTMLElement | null = null;
  private diagDetails: HTMLDetailsElement | null = null;
  /** Last HTML written into the diagnosis body: skip the DOM write (which drops hover/focus) when unchanged. */
  private lastDiagHtml = '';
  private lastDiagMs = -1e9;
  public lens: TrafficLens = { ...ALL_TRAFFIC };

  constructor(private readonly deps: UxDeps, doc: Document = document) {
    const style = doc.createElement('style');
    style.id = 'ux-tooling-style';
    style.textContent = UX_CSS;
    doc.head.appendChild(style);

    // ---- time of day + day speed, next to the Day Cycle toggle
    const cycleLabel = doc.getElementById('cycle-switch')?.closest('label');
    if (cycleLabel) {
      const wrap = doc.createElement('div');
      wrap.className = 'ux-time';
      wrap.id = 'ux-time';
      wrap.innerHTML = `<span aria-hidden="true">🕑</span>
        <input id="ux-time-slider" type="range" min="0" max="1000" step="1" aria-label="Time of day" title="Time of day (drag to scrub the sun)">
        <span class="ux-time-readout" id="ux-time-readout" aria-live="off">--:--</span>
        <select id="ux-day-speed" aria-label="Day speed" title="Day cycle speed">${DAY_SPEEDS.map((s) => `<option value="${s}"${s === 1 ? ' selected' : ''}>${s}×</option>`).join('')}</select>`;
      cycleLabel.insertAdjacentElement('afterend', wrap);
      this.slider = wrap.querySelector('#ux-time-slider');
      this.readout = wrap.querySelector('#ux-time-readout');
      this.speedSel = wrap.querySelector('#ux-day-speed');
      this.slider!.addEventListener('input', () => {
        this.dragging = true;
        const t = Number(this.slider!.value) / 1000;
        this.deps.setDayTime(t);
        if (this.readout) this.readout.textContent = formatDayTime(t);
      });
      const stopDragging = () => {
        this.dragging = false;
      };
      this.slider!.addEventListener('change', stopDragging);
      this.slider!.addEventListener('pointerup', stopDragging);
      this.slider!.addEventListener('pointercancel', stopDragging);
      this.slider!.addEventListener('blur', stopDragging);
      this.speedSel!.addEventListener('change', () => {
        const m = Number(this.speedSel!.value);
        this.deps.setDaySpeed(m);
        try {
          localStorage.setItem(DAY_SPEED_KEY, String(m));
        } catch {
          /* ignore */
        }
      });
      try {
        const saved = Number(localStorage.getItem(DAY_SPEED_KEY));
        if (saved && (DAY_SPEEDS as readonly number[]).includes(saved)) {
          this.speedSel!.value = String(saved);
          this.deps.setDaySpeed(saved);
        }
      } catch {
        /* ignore */
      }
    }

    // ---- World Overlays extras. The old "3D Data Overlays" card (traffic / land value / pollution toggles) is gone: the
    // World Overlays buttons are how those are read now. Two things only that card offered stay reachable: the Transit
    // lines toggle and Replay tour. They go in the Layers tab's `#layers-extras` slot; without it (an older page), at the
    // bottom of the card that holds the overlay buttons.
    const extrasSlot = doc.getElementById('layers-extras');
    const lensSlot = doc.getElementById('traffic-lens-slot');
    const ovCard = doc.getElementById('overlay-toolbar')?.closest('.panel-card');
    const extras = doc.createElement('div');
    extras.id = 'ux-ov-extras';
    extras.innerHTML = `<div class="ux-ov-row"><div class="overlay-grid" style="grid-template-columns:1fr"><button type="button" data-ux-overlay="transit" aria-pressed="false" title="Every bus, tour bus, tram, rail, metro and ferry line in its own colour, with its stops">Transit lines</button></div><div class="ux-ov-grad" style="background:${gradientCss(transitLegendColor)}"></div></div>
      <button type="button" class="secondary-btn ux-tour-replay" id="ux-tour-replay" title="Replay the guided tour">Replay tour</button>`;
    if (extrasSlot) extrasSlot.appendChild(extras);
    else if (ovCard) ovCard.appendChild(extras);
    else doc.querySelector('.side-panel, aside')?.appendChild(extras);
    extras.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-ux-overlay]');
      if (btn) {
        const id = btn.dataset.uxOverlay as UxOverlayId;
        this.setOverlay(id, !this.flags[id]);
        return;
      }
      if ((e.target as HTMLElement).closest('#ux-tour-replay')) this.deps.onReplayTour();
    });
    extras.querySelectorAll<HTMLButtonElement>('button[data-ux-overlay]').forEach((b) => this.toggleBtns.set(b.dataset.uxOverlay as UxOverlayId, b));

    // ---- traffic card (in the Layers tab's `#traffic-lens-slot`, else under World Overlays): which trips the Traffic
    // overlay shows, plus the diagnosis of hard spots, who is stuck in them and what to build
    const diag = doc.createElement('section');
    diag.className = 'panel-card';
    diag.id = 'ux-traffic-diag';
    diag.innerHTML = `<div class="ux-lens" id="ux-traffic-lens" hidden role="group" aria-label="Traffic overlay: which trips">
        <div class="ux-lens-title">Show only these trips on the Traffic overlay</div>
        <button type="button" data-ux-lens="all" aria-pressed="true" title="All traffic together">All</button>
        ${TRIP_PURPOSES.map((p) => {
          const def = TRIP_PURPOSE_DEFS[p];
          const icon = def?.icon ?? (p === 'tourism' ? '🧳' : '🧭');
          const label = p === 'tourism' ? 'Sightseeing' : (def?.label ?? p);
          const plain = p === 'tourism' ? 'sightseeing tourists visiting landmarks and venues' : (def?.plain ?? p);
          return `<button type="button" data-ux-lens="${p}" aria-pressed="false" title="Only ${plain}">${icon} ${label}</button>`;
        }).join('')}
        <label class="ux-lens-peak" title="Show the chosen trips at their own busiest hour, whatever the time of day is now"><input type="checkbox" id="ux-lens-peak"> at their peak hour</label>
      </div>
      <details><summary class="panel-heading" style="cursor:pointer">Traffic Diagnosis</summary><div id="ux-traffic-diag-body" class="insp-k">Open to see where traffic hurts and why.</div></details>`;
    if (lensSlot) lensSlot.appendChild(diag);
    else if (ovCard) ovCard.insertAdjacentElement('afterend', diag);
    else extras.insertAdjacentElement('afterend', diag);
    this.lensEl = diag.querySelector('#ux-traffic-lens');
    this.lensSlotEl = lensSlot;
    this.diagBody = diag.querySelector('#ux-traffic-diag-body');
    this.diagDetails = diag.querySelector('details');
    this.diagDetails!.addEventListener('toggle', () => {
      this.lastDiagMs = -1e9;
      this.syncTraffic(Date.now());
    });
    diag.addEventListener('click', (e) => {
      const jump = (e.target as HTMLElement).closest<HTMLElement>('[data-diag-jump]');
      if (jump) {
        const [x, y] = jump.dataset.diagJump!.split(',').map(Number);
        this.deps.onFocusTile?.(x, y);
        return;
      }
      const lensBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-ux-lens]');
      if (lensBtn) {
        this.setLens(lensBtn.dataset.uxLens as LensPurpose);
        return;
      }
      const diagLens = (e.target as HTMLElement).closest<HTMLElement>('[data-diag-lens]');
      if (diagLens) {
        // Show just that kind of trip on the road heatmap (switching World Overlays to Traffic if it is not showing)
        if (!this.flags.traffic && !this.trafficShown) {
          if (this.deps.onShowTrafficOverlay) this.deps.onShowTrafficOverlay();
          else this.setOverlay('traffic', true);
        }
        this.setLens(diagLens.dataset.diagLens as LensPurpose);
      }
    });
    diag.addEventListener('change', (e) => {
      if ((e.target as HTMLElement).id === 'ux-lens-peak') {
        this.lens = { ...this.lens, atPeak: (e.target as HTMLInputElement).checked };
        this.deps.onTrafficLens?.({ ...this.lens });
      }
    });

    // ---- floating cards live inside the viewport
    const host = (doc.querySelector('.viewport-wrap') as HTMLElement | null) ?? doc.body;
    this.card = doc.createElement('div');
    this.card.className = 'ux-card';
    this.card.id = 'ux-building-card';
    this.card.hidden = true;
    host.appendChild(this.card);
    this.card.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('.ux-close')) {
        this.deps.onCardClose();
        return;
      }
      const action = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-ux-action]');
      if (action) {
        const ax = Number(action.dataset.x);
        const ay = Number(action.dataset.y);
        if (Number.isFinite(ax) && Number.isFinite(ay)) this.deps.onCardAction?.(action.dataset.uxAction as InspectActionKind | 'route-query' | 'ride-coaster' | 'watch-pin', ax, ay);
        return;
      }
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-ux-design]');
      if (btn && this.deps.onLotDesign) {
        const act = btn.dataset.uxDesign as 'reroll' | 'pick' | 'reset';
        const lx = Number(btn.dataset.x);
        const ly = Number(btn.dataset.y);
        if (Number.isFinite(lx) && Number.isFinite(ly)) this.deps.onLotDesign(act, lx, ly);
      }
    });

    this.tour = doc.createElement('div');
    this.tour.className = 'ux-tour';
    this.tour.id = 'ux-tour';
    this.tour.setAttribute('role', 'dialog');
    this.tour.setAttribute('aria-label', 'Guided tour');
    this.tour.hidden = true;
    host.appendChild(this.tour);
    this.tour.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-tour]');
      if (!b) return;
      if (b.dataset.tour === 'next') this.deps.onTourNext();
      else if (b.dataset.tour === 'back') this.deps.onTourBack();
      else this.deps.onTourSkip();
    });
  }

  // ------------------------------------------------------------------ time of day
  /** Keep the slider in step with the simulation clock (no-op while the user is dragging). */
  public syncTime(t: number): void {
    if (!this.slider || this.dragging) return;
    const v = Math.round((((t % 1) + 1) % 1) * 1000);
    if (v === this.lastSynced) return;
    this.lastSynced = v;
    this.slider.value = String(v);
    if (this.readout) this.readout.textContent = formatDayTime(t);
  }

  // ------------------------------------------------------------------ overlays
  public setOverlay(id: UxOverlayId, on: boolean, silent = false): void {
    this.flags[id] = on;
    this.toggleBtns.get(id)?.setAttribute('aria-pressed', String(on));
    if (!silent) this.deps.onOverlays({ ...this.flags });
  }

  public setOverlays(partial: Partial<DataOverlayFlags>): void {
    for (const k of Object.keys(partial) as UxOverlayId[]) this.setOverlay(k, !!partial[k], true);
    this.deps.onOverlays({ ...this.flags });
  }

  /** World Overlays moved onto (or off) its Traffic view: show or hide the trip chips to match. */
  public setTrafficShown(shown: boolean): void {
    this.trafficShown = shown;
    this.syncTraffic(Date.now());
  }

  /** Pick which trips the traffic heatmap shows (a trip purpose, or 'all'). */
  public setLens(purpose: LensPurpose): void {
    this.lens = { ...this.lens, purpose };
    this.lensEl?.querySelectorAll<HTMLButtonElement>('button[data-ux-lens]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.uxLens === purpose));
    });
    this.deps.onTrafficLens?.({ ...this.lens });
  }

  /**
   * Keep the traffic card and lens chips current. Cheap when the card is closed; when open the diagnosis (one pass
   * over the road tiles) re-runs at most once a second.
   */
  public syncTraffic(nowMs: number): void {
    if (this.lensEl) {
      const hide = !(this.flags.traffic || this.trafficShown);
      if (this.lensEl.hidden !== hide) this.lensEl.hidden = hide;
      // The Layers tab's slot is hidden unless the Traffic layer is picked; the tour (and Traffic Diagnosis) can turn
      // the heatmap on without that, so the slot follows the heatmap flag too.
      if (this.lensSlotEl && this.lensSlotEl.hidden !== hide) this.lensSlotEl.hidden = hide;
    }
    if (!this.diagBody || !this.diagDetails?.open || !this.deps.getTrafficDiagnosis) return;
    if (nowMs - this.lastDiagMs < 1000) return;
    this.lastDiagMs = nowMs;
    const d = this.deps.getTrafficDiagnosis();
    const html = d ? renderTrafficDiagnosis(d) : 'No traffic data yet.';
    if (html === this.lastDiagHtml) return;
    this.lastDiagHtml = html;
    this.diagBody.innerHTML = html;
  }

  // ------------------------------------------------------------------ building card
  public showBuildingCard(info: BuildingCardInfo): void {
    const def = STRUCTURE_DEFS[info.tile.structure];
    const rowsList = buildingCardRows(info.tile);
    if (info.architectureLabel) rowsList.unshift(['Architecture', info.architectureLabel]);
    const rows = rowsList
      .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`)
      .join('');
    const designBar = info.canRedesign
      ? `<div style="display:flex;gap:4px;margin-top:6px;flex-wrap:wrap">
          <button type="button" class="secondary-btn" style="flex:1;padding:3px 6px;font-size:11px" data-ux-design="reroll" data-x="${info.x}" data-y="${info.y}">🎲 Reroll</button>
          <button type="button" class="secondary-btn" style="flex:1;padding:3px 6px;font-size:11px" data-ux-design="pick" data-x="${info.x}" data-y="${info.y}">📋 Pick…</button>
          ${info.pinned ? `<button type="button" class="secondary-btn" style="padding:3px 6px;font-size:11px" data-ux-design="reset" data-x="${info.x}" data-y="${info.y}" title="Restore original look">↺</button>` : ''}
        </div>`
      : '';
    const actionButton = (action: string, label: string, extra = '', cls = 'secondary-btn'): string =>
      `<button type="button" class="${cls}" data-ux-action="${action}" data-x="${info.x}" data-y="${info.y}"${extra}>${esc(label)}</button>`;
    const actions = (info.actions ?? []).map((a) => {
      const titleText = a.title ?? (a.kind === 'demolish' ? DEMOLISH_TITLE : undefined);
      const extra = `${titleText ? ` title="${esc(titleText)}"` : ''}${a.disabled ? ' disabled' : ''}`;
      return actionButton(a.kind, a.label, extra, `secondary-btn inspect-action--${a.kind}`);
    });
    if (info.canRideCoaster) {
      actions.push(
        actionButton('ride-coaster', '🎢 Ride', ' title="Ride this coaster from the front seat in the live 3D city"')
      );
    }
    if (info.canRouteQuery) {
      actions.push(
        actionButton('route-query', '🧭 Route Query', ` aria-pressed="${Boolean(info.routeQueryOn)}" title="Show where this building's trips go (/)"`)
      );
    }
    if (info.watchPinned !== undefined) {
      actions.push(
        actionButton(
          'watch-pin',
          info.watchPinned ? '📌 Watching' : '📌 Watch',
          ` aria-pressed="${Boolean(info.watchPinned)}" title="Pin this tile to your Watch Cards tray"`
        )
      );
    }
    const actionBar = actions.length ? `<div class="ux-actions" role="group" aria-label="Quick actions">${actions.join('')}</div>` : '';
    this.card.innerHTML = `<button type="button" class="ux-close" aria-label="Close building card">✕</button>
      <h3>${esc(def?.label ?? info.tile.structure)}</h3>
      <div style="color:var(--text-muted);margin-bottom:4px">Lot (${info.x}, ${info.y})</div>
      <dl>${rows}</dl>${actionBar}${designBar}`;
    this.card.hidden = false;
  }

  public hideBuildingCard(): void {
    this.card.hidden = true;
  }

  public get cardVisible(): boolean {
    return !this.card.hidden;
  }

  /** Position the card so it sits beside the building's screen anchor, clamped inside the viewport. */
  public placeBuildingCard(sx: number, sy: number, vw: number, vh: number): void {
    if (this.card.hidden) return;
    const w = this.card.offsetWidth || 210;
    const h = this.card.offsetHeight || 150;
    const x = Math.max(8, Math.min(vw - w - 8, sx + 18));
    const y = Math.max(8, Math.min(vh - h - 8, sy - h / 2));
    this.card.style.left = `${Math.round(x)}px`;
    this.card.style.top = `${Math.round(y)}px`;
  }

  // ------------------------------------------------------------------ tour
  public showTourStep(step: TourStep, index: number, total: number): void {
    const last = index === total - 1;
    this.tour.innerHTML = `<h3>${step.title}</h3><p>${step.body}</p>
      <div class="ux-tour-bar"><span class="ux-tour-step">Step ${index + 1} of ${total}</span>
        <button type="button" class="secondary-btn" data-tour="skip">Skip tour</button>
        <button type="button" class="secondary-btn" data-tour="back"${index === 0 ? ' disabled' : ''}>Back</button>
        <button type="button" class="nav-btn accent-btn" data-tour="next">${last ? 'Finish' : 'Next'}</button></div>`;
    this.tour.hidden = false;
    for (const el of this.anchored) el.classList.remove('ux-tour-anchor');
    this.anchored = [];
    const el = step.anchor ? document.querySelector(step.anchor) : null;
    // An anchor inside a closed City / World / View menu would be invisible: open that menu for this step.
    this.tourMenus = syncTourMenus(this.tourMenus, el);
    if (el) {
      this.deps.onRevealAnchor?.(el);
      el.classList.add('ux-tour-anchor');
      this.anchored.push(el);
    }
    this.tour.querySelector<HTMLButtonElement>('[data-tour="next"]')?.focus({ preventScroll: true });
  }

  public hideTour(): void {
    this.tour.hidden = true;
    for (const el of this.anchored) el.classList.remove('ux-tour-anchor');
    this.anchored = [];
    this.tourMenus = syncTourMenus(this.tourMenus, null);
  }

  public get tourVisible(): boolean {
    return !this.tour.hidden;
  }
}
