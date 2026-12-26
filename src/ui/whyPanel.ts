/**
 * Interactive "Why?" Causal Drill-Down Panel.
 *
 * Self-contained accessible native `<dialog>` inspector controller (`WhyPanelController`) with pure HTML
 * rendering (`renderCausalChainHtml`) and safe HTML escaping (`escapeHtml`). Styles inject once into
 * `document.head` so `index.html` and `src/style.css` require zero edits to adopt this panel.
 */
import type { Coord, OverlayMode, ToolId } from '../types.ts';
import type { WorldState } from '../sim/engine.ts';
import {
  diagnoseBuilding,
  diagnoseMetric,
  type CausalChain,
  type CausalSeverity,
  type CausalStatus,
  type CausalStep,
  type WhyMetricId,
} from '../sim/causality/whyEngine.ts';
import { wireDialogFallback } from './a11yFallbacks.ts';

export interface WhyPanelDeps {
  focusTile(coord: Coord): void;
  applyFix(tool: ToolId, focusCoord?: Coord, overlay?: OverlayMode): void;
  setOverlay?(overlay: OverlayMode): void;
  /** Optional mount container for the `<dialog>` (defaults to `document.body`). */
  container?: HTMLElement;
}

const STYLE_ELEMENT_ID = 'why-panel-styles';
const DIALOG_TITLE_ID = 'why-dialog-title';

const STATUS_LABEL: Record<CausalStatus, string> = {
  healthy: 'Healthy',
  strained: 'Strained',
  critical: 'Critical',
};

const SEVERITY_LABEL: Record<CausalSeverity, string> = {
  ok: 'OK',
  warn: 'WARN',
  critical: 'CRITICAL',
};

const OVERLAY_LABELS: Partial<Record<OverlayMode, string>> = {
  utilities: 'Utilities Overlay',
  network_gaps: 'Road Gaps Overlay',
  traffic: 'Traffic Overlay',
  threats: 'Pollution / Threats Overlay',
  services: 'Services Overlay',
  zoning: 'Zoning Overlay',
  land_value: 'Land Value Overlay',
  trade: 'Trade / Supply Overlay',
  fertility: 'Fertility Overlay',
  resources: 'Resources Overlay',
  faith: 'Faith Overlay',
  realms: 'Realms Overlay',
};

/** Escapes all HTML-sensitive characters so dynamic city/district/building names are never interpreted as markup. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return ch;
    }
  });
}

function overlayButtonLabel(overlay: OverlayMode): string {
  return OVERLAY_LABELS[overlay] ?? `${overlay.replace(/_/g, ' ')} Overlay`;
}

function renderStepHtml(step: CausalStep, index: number): string {
  const arrow = index > 0 ? `<li class="why-arrow" aria-hidden="true" role="presentation">→</li>` : '';
  const deltaHtml = step.metricDelta
    ? `<span class="why-delta">${escapeHtml(step.metricDelta)}</span>`
    : '';

  const actions: string[] = [];
  if (step.focusCoord && Number.isFinite(step.focusCoord.x) && Number.isFinite(step.focusCoord.y)) {
    const cx = Math.round(step.focusCoord.x);
    const cy = Math.round(step.focusCoord.y);
    actions.push(
      `<button type="button" class="why-btn why-btn--focus" data-why-focus="${cx},${cy}" title="Center camera on (${cx}, ${cy})">Focus (${cx}, ${cy})</button>`
    );
  }
  if (step.fixTool) {
    const fxAttr =
      step.focusCoord && Number.isFinite(step.focusCoord.x) && Number.isFinite(step.focusCoord.y)
        ? ` data-why-focus-x="${Math.round(step.focusCoord.x)}" data-why-focus-y="${Math.round(step.focusCoord.y)}"`
        : '';
    const ovAttr = step.overlay ? ` data-why-overlay="${escapeHtml(step.overlay)}"` : '';
    const label = step.fixLabel ? `Fix: ${step.fixLabel}` : 'Apply Fix';
    actions.push(
      `<button type="button" class="why-btn why-btn--fix" data-why-fix="${escapeHtml(step.fixTool)}"${fxAttr}${ovAttr}>${escapeHtml(label)}</button>`
    );
  }
  if (step.overlay && step.overlay !== 'none') {
    actions.push(
      `<button type="button" class="why-btn why-btn--overlay" data-why-overlay-toggle="${escapeHtml(step.overlay)}">${escapeHtml(overlayButtonLabel(step.overlay))}</button>`
    );
  }

  const actionsHtml = actions.length > 0 ? `<div class="why-step-actions">${actions.join('')}</div>` : '';

  return (
    `${arrow}` +
    `<li class="why-step why-step--${escapeHtml(step.severity)}" data-why-step-id="${escapeHtml(step.id)}">` +
    `<div class="why-step-head">` +
    `<span class="why-badge why-badge--${escapeHtml(step.severity)}">${SEVERITY_LABEL[step.severity]}</span>` +
    `<strong class="why-step-headline">${escapeHtml(step.headline)}</strong>` +
    `${deltaHtml}` +
    `</div>` +
    `<p class="why-step-detail">${escapeHtml(step.detail)}</p>` +
    `${actionsHtml}` +
    `</li>`
  );
}

/** Pure HTML renderer for a `CausalChain`, suitable for both DOM mounting and unit testing. */
export function renderCausalChainHtml(chain: CausalChain): string {
  const statusLabel = STATUS_LABEL[chain.status];
  const stepsHtml = chain.steps.map((s, idx) => renderStepHtml(s, idx)).join('');
  return (
    `<header class="why-header">` +
    `<div class="why-title-wrap">` +
    `<span class="why-kicker">Why? Causal Drill-Down</span>` +
    `<div class="why-title-row">` +
    `<h1 id="${DIALOG_TITLE_ID}" class="why-title">${escapeHtml(chain.subject)}</h1>` +
    `<span class="why-status why-status--${escapeHtml(chain.status)}">${escapeHtml(statusLabel)}</span>` +
    `</div>` +
    `</div>` +
    `<button type="button" class="why-close" data-why-close aria-label="Close Why panel" autofocus>×</button>` +
    `</header>` +
    `<p class="why-summary">${escapeHtml(chain.summary)}</p>` +
    `<ol class="why-chain" aria-label="Causal diagnosis steps">${stepsHtml}</ol>`
  );
}

export const WHY_PANEL_CSS = `
dialog.why-dialog {
  padding: 0;
  border: 1px solid var(--hud-gold-line, rgba(229, 180, 84, 0.55));
  border-radius: 12px;
  background: var(--bg-panel, #131b2d);
  color: var(--text-main, #f4f4f5);
  width: min(560px, calc(100vw - 28px));
  max-height: min(82dvh, 680px);
  box-shadow: 0 20px 56px rgba(0, 0, 0, 0.65);
  overflow: hidden;
}
dialog.why-dialog[open] {
  display: flex;
  flex-direction: column;
}
dialog.why-dialog:modal {
  overscroll-behavior: contain;
}
dialog.why-dialog::backdrop {
  background: rgba(8, 12, 22, 0.62);
  backdrop-filter: blur(2px);
  overflow: hidden;
  overscroll-behavior: contain;
}
.why-panel-body {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 16px 18px 18px;
  overflow-y: auto;
  gap: 12px;
}
.why-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid var(--border-subtle, #2b3858);
  padding-bottom: 10px;
}
.why-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.why-kicker {
  font-size: 11px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--hud-gold-ink, #f6dc9b);
  font-weight: 600;
}
.why-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.why-title {
  margin: 0;
  font-size: 16px;
  line-height: 1.25;
  color: var(--text-main, #f4f4f5);
}
.why-close {
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle, #2b3858);
  background: var(--bg-elevated, #1c2740);
  color: var(--text-main, #f4f4f5);
  font-size: 18px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.why-close:hover {
  border-color: var(--hud-gold-line, rgba(229, 180, 84, 0.55));
}
.why-status,
.why-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.why-status--healthy,
.why-badge--ok {
  background: rgba(34, 197, 94, 0.18);
  color: #86efac;
  border: 1px solid rgba(34, 197, 94, 0.45);
}
.why-status--strained,
.why-badge--warn {
  background: rgba(234, 179, 8, 0.2);
  color: #fde047;
  border: 1px solid rgba(234, 179, 8, 0.5);
}
.why-status--critical,
.why-badge--critical {
  background: rgba(239, 68, 68, 0.22);
  color: #fca5a5;
  border: 1px solid rgba(239, 68, 68, 0.55);
}
.why-summary {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--text-muted, #a8b3c8);
}
.why-chain {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.why-arrow {
  text-align: center;
  font-size: 14px;
  line-height: 1;
  color: var(--hud-gold-ink, #f6dc9b);
  user-select: none;
}
.why-step {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border-subtle, #2b3858);
  background: var(--hud-card, rgba(31, 44, 72, 0.5));
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.why-step--critical {
  border-color: rgba(239, 68, 68, 0.6);
  background: rgba(239, 68, 68, 0.06);
}
.why-step--warn {
  border-color: rgba(234, 179, 8, 0.5);
  background: rgba(234, 179, 8, 0.05);
}
.why-step--ok {
  border-color: rgba(34, 197, 94, 0.35);
}
.why-step-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}
.why-step-headline {
  font-size: 13px;
  color: var(--text-main, #f4f4f5);
  flex: 1;
  min-width: 140px;
}
.why-delta {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  padding: 1px 7px;
  border-radius: 6px;
  border: 1px solid var(--border-subtle, #2b3858);
  background: var(--bg-elevated, #1c2740);
  color: var(--text-main, #f4f4f5);
}
.why-step-detail {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-muted, #a8b3c8);
}
.why-step-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}
.why-btn {
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--border-strong, #44547c);
  background: var(--bg-elevated, #1c2740);
  color: var(--text-main, #f4f4f5);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.why-btn:hover {
  border-color: var(--hud-gold-line, rgba(229, 180, 84, 0.55));
}
.why-btn--fix {
  background: var(--hud-gold-fill, rgba(200, 155, 60, 0.2));
  border-color: var(--hud-gold-line, rgba(229, 180, 84, 0.55));
  color: var(--hud-gold-ink, #f6dc9b);
}
.why-btn--fix:hover {
  filter: brightness(1.12);
}
.why-btn--overlay {
  color: var(--hud-gold-ink, #f6dc9b);
}
`;

function ensureStylesInjected(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = WHY_PANEL_CSS;
  document.head.appendChild(style);
}

/**
 * Controller for the native `<dialog>` Interactive "Why?" Causal Drill-Down panel.
 * Wire once in `src/main.ts`, then call `openForMetric(state, metric)` or `openForTile(state, tx, ty)`.
 */
export class WhyPanelController {
  private readonly deps: WhyPanelDeps;
  private dialog: HTMLDialogElement | null = null;
  private bodyEl: HTMLDivElement | null = null;
  private lastChain: CausalChain | null = null;
  private openFlag = false;

  constructor(deps: WhyPanelDeps) {
    this.deps = deps;
  }

  private ensureDialog(): HTMLDialogElement | null {
    if (this.dialog) return this.dialog;
    if (typeof document === 'undefined') return null;
    ensureStylesInjected();

    const dialog = document.createElement('dialog');
    dialog.className = 'why-dialog';
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', DIALOG_TITLE_ID);

    const body = document.createElement('div');
    body.className = 'why-panel-body';
    dialog.appendChild(body);

    dialog.addEventListener('close', () => {
      this.openFlag = false;
    });

    dialog.addEventListener('click', (event) => {
      this.handleClick(event);
    });

    const mount = this.deps.container ?? document.body;
    mount?.appendChild(dialog);

    if (typeof window !== 'undefined' && typeof HTMLDialogElement !== 'undefined' && dialog instanceof HTMLDialogElement) {
      wireDialogFallback(dialog);
    }

    this.dialog = dialog;
    this.bodyEl = body;
    return dialog;
  }

  private handleClick(event: Event): void {
    const target = event.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;

    if (target.closest('[data-why-close]')) {
      this.close();
      return;
    }

    const focusBtn = target.closest<HTMLElement>('[data-why-focus]');
    if (focusBtn) {
      const raw = focusBtn.getAttribute('data-why-focus') ?? '';
      const [xs, ys] = raw.split(',');
      const x = Number(xs);
      const y = Number(ys);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        this.close();
        this.deps.focusTile({ x, y });
      }
      return;
    }

    const fixBtn = target.closest<HTMLElement>('[data-why-fix]');
    if (fixBtn) {
      const tool = fixBtn.getAttribute('data-why-fix') as ToolId | null;
      if (tool) {
        const fx = fixBtn.getAttribute('data-why-focus-x');
        const fy = fixBtn.getAttribute('data-why-focus-y');
        const coord: Coord | undefined =
          fx !== null && fy !== null && Number.isFinite(Number(fx)) && Number.isFinite(Number(fy))
            ? { x: Number(fx), y: Number(fy) }
            : undefined;
        const overlay = (fixBtn.getAttribute('data-why-overlay') as OverlayMode | null) ?? undefined;
        this.close();
        this.deps.applyFix(tool, coord, overlay);
      }
      return;
    }

    const overlayBtn = target.closest<HTMLElement>('[data-why-overlay-toggle]');
    if (overlayBtn) {
      const overlay = overlayBtn.getAttribute('data-why-overlay-toggle') as OverlayMode | null;
      if (overlay) {
        this.deps.setOverlay?.(overlay);
      }
    }
  }

  public openForMetric(state: WorldState, metric: WhyMetricId): CausalChain {
    const chain = diagnoseMetric(state, metric);
    this.openChain(chain);
    return chain;
  }

  public openForTile(state: WorldState, tx: number, ty: number): CausalChain {
    const chain = diagnoseBuilding(state, tx, ty);
    this.openChain(chain);
    return chain;
  }

  public openChain(chain: CausalChain): void {
    this.lastChain = chain;
    const dialog = this.ensureDialog();
    if (!dialog || !this.bodyEl) {
      this.openFlag = true;
      return;
    }
    this.bodyEl.innerHTML = renderCausalChainHtml(chain);
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }
    this.openFlag = true;
  }

  public close(): void {
    this.openFlag = false;
    if (!this.dialog) return;
    if (this.dialog.open) {
      if (typeof this.dialog.close === 'function') {
        this.dialog.close();
      } else {
        this.dialog.removeAttribute('open');
      }
    }
  }

  public isOpen(): boolean {
    if (this.dialog) return Boolean(this.dialog.open || this.openFlag);
    return this.openFlag;
  }

  public getLastChain(): CausalChain | null {
    return this.lastChain;
  }

  public destroy(): void {
    this.close();
    this.dialog?.remove();
    this.dialog = null;
    this.bodyEl = null;
  }
}
