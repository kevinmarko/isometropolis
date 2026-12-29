/**
 * Unified 3D Heatmap Lens Switcher HUD (`#heatmap-lens-bar`).
 *
 * Compact floating switcher inside `.viewport-wrap` surfacing Land Value, Pollution, Rent Pressure,
 * Coverage Gaps, and Resource Deposits as one-click 3D terrain/water lenses with a live legend & hint.
 */
import { HEATMAP_LENS_DEFS, type HeatmapLensId } from '../sim/heatmapMetrics.ts';

export const HEATMAP_LENS_CSS = `
.heatmap-lens-bar{position:absolute;top:46px;left:12px;z-index:22;display:flex;flex-direction:column;gap:4px;max-width:min(760px,calc(100% - 80px));pointer-events:auto}
.heatmap-lens-pills{display:flex;align-items:center;gap:4px;flex-wrap:nowrap;overflow-x:auto;padding:3px 5px;border-radius:9px;background:rgba(11,18,34,.86);border:1px solid rgba(148,163,184,.28);backdrop-filter:blur(8px);box-shadow:0 6px 20px rgba(0,0,0,.35)}
.heatmap-lens-bar .hl-title{font-size:10px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#cbd5e1;padding:0 4px;white-space:nowrap}
.heatmap-lens-bar button.hl-btn{appearance:none;border:1px solid rgba(148,163,184,.24);background:rgba(30,41,59,.72);color:#e2e8f0;border-radius:7px;padding:2px 6px;font-size:10.5px;line-height:1.2;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s}
.heatmap-lens-bar button.hl-btn:hover{background:rgba(51,65,85,.9);border-color:rgba(229,180,84,.55)}
.heatmap-lens-bar button.hl-btn[aria-pressed=true]{background:rgba(229,180,84,.22);border-color:#e5b454;color:#fef3c7;font-weight:600}
.heatmap-lens-legend{padding:5px 8px;border-radius:8px;background:rgba(11,18,34,.9);border:1px solid rgba(229,180,84,.35);backdrop-filter:blur(8px);color:#e2e8f0;font-size:11px;line-height:1.35;display:flex;flex-direction:column;gap:4px}
.heatmap-lens-grad-row{display:flex;align-items:center;gap:6px;font-size:10px;color:#cbd5e1}
.heatmap-lens-grad{flex:1;height:7px;border-radius:999px;border:1px solid rgba(255,255,255,.18)}
.heatmap-lens-swatches{display:flex;flex-wrap:wrap;gap:6px;font-size:10px;color:#cbd5e1}
.heatmap-lens-swatch{display:inline-flex;align-items:center;gap:3px}
.heatmap-lens-swatch i{width:9px;height:9px;border-radius:2px;display:inline-block;border:1px solid rgba(255,255,255,.25)}
body.photo-mode .heatmap-lens-bar,body.coaster-ride-active .heatmap-lens-bar,body.underground-active .heatmap-lens-bar,body:has(#line-builder-bar:not([hidden])) .heatmap-lens-bar{display:none!important}
.heatmap-lens-bar.collapsed .hl-items,.heatmap-lens-bar.collapsed .heatmap-lens-legend{display:none}
`;

export interface HeatmapLensBarDeps {
  onSelect(lens: HeatmapLensId): void;
}

export class HeatmapLensBar {
  public readonly el: HTMLElement;
  private readonly legendEl: HTMLElement;
  private activeLens: HeatmapLensId = 'none';
  private collapsed = false;
  private readonly buttons = new Map<HeatmapLensId, HTMLButtonElement>();

  constructor(private readonly deps: HeatmapLensBarDeps, doc: Document = document) {
    if (!doc.getElementById('heatmap-lens-style')) {
      const style = doc.createElement('style');
      style.id = 'heatmap-lens-style';
      style.textContent = HEATMAP_LENS_CSS;
      doc.head.appendChild(style);
    }

    const host = (doc.querySelector('.viewport-wrap') as HTMLElement | null) ?? doc.body;
    const bar = doc.createElement('div');
    bar.id = 'heatmap-lens-bar';
    bar.className = 'heatmap-lens-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', '3D heatmap lens switcher');

    const pills = doc.createElement('div');
    pills.className = 'heatmap-lens-pills';

    const toggleBtn = doc.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'hl-btn hl-title';
    toggleBtn.textContent = '🔍 3D Lens';
    toggleBtn.title = 'Show or hide 3D heatmap lens pills';
    toggleBtn.setAttribute('aria-expanded', 'true');
    toggleBtn.addEventListener('click', () => {
      this.collapsed = !this.collapsed;
      bar.classList.toggle('collapsed', this.collapsed);
      toggleBtn.setAttribute('aria-expanded', String(!this.collapsed));
    });
    pills.appendChild(toggleBtn);

    const items = doc.createElement('div');
    items.className = 'hl-items';
    items.style.display = 'inline-flex';
    items.style.gap = '3px';
    items.style.flexWrap = 'nowrap';

    const offBtn = doc.createElement('button');
    offBtn.type = 'button';
    offBtn.className = 'hl-btn';
    offBtn.dataset.heatmapLens = 'none';
    offBtn.textContent = 'Off';
    offBtn.setAttribute('aria-pressed', 'true');
    items.appendChild(offBtn);
    this.buttons.set('none', offBtn);

    for (const def of HEATMAP_LENS_DEFS) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'hl-btn';
      b.dataset.heatmapLens = def.id;
      b.title = def.hint;
      b.textContent = `${def.icon} ${def.shortLabel}`;
      b.setAttribute('aria-pressed', 'false');
      items.appendChild(b);
      this.buttons.set(def.id, b);
    }

    pills.appendChild(items);
    bar.appendChild(pills);

    const legend = doc.createElement('div');
    legend.className = 'heatmap-lens-legend';
    legend.hidden = true;
    bar.appendChild(legend);
    this.legendEl = legend;

    bar.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-heatmap-lens]');
      if (!btn) return;
      const lens = btn.dataset.heatmapLens as HeatmapLensId;
      const next: HeatmapLensId = lens === this.activeLens && lens !== 'none' ? 'none' : lens;
      this.setLens(next);
      this.deps.onSelect(next);
    });

    host.appendChild(bar);
    this.el = bar;

    // Keep the lens bar cleanly 8 px below #active-tool-banner, and keep .hud-top-left-stack below whichever is lowest.
    const banner = doc.getElementById('active-tool-banner');
    const topLeftStack = doc.querySelector<HTMLElement>('.hud-top-left-stack');
    if (banner && typeof ResizeObserver !== 'undefined') {
      const placeBelowBanner = (): void => {
        const h = banner.offsetHeight;
        const barTop = h > 0 ? banner.offsetTop + h + 8 : 12;
        bar.style.top = `${barTop}px`;
        if (topLeftStack) {
          const barH = bar.hidden ? 0 : bar.offsetHeight;
          const stackTop = barH > 0 ? barTop + barH + 8 : barTop;
          topLeftStack.style.top = `${stackTop}px`;
        }
      };
      placeBelowBanner();
      const ro = new ResizeObserver(placeBelowBanner);
      ro.observe(banner);
      ro.observe(bar);
    }
  }

  public get lens(): HeatmapLensId {
    return this.activeLens;
  }

  public setLens(lens: HeatmapLensId): void {
    this.activeLens = lens;
    for (const [id, btn] of this.buttons) {
      btn.setAttribute('aria-pressed', String(id === lens));
    }
    if (lens === 'none') {
      this.legendEl.hidden = true;
      this.legendEl.innerHTML = '';
      return;
    }
    const def = HEATMAP_LENS_DEFS.find((d) => d.id === lens);
    if (!def) {
      this.legendEl.hidden = true;
      return;
    }
    let scaleHtml = '';
    if (def.kind === 'gradient' && def.gradientCss) {
      scaleHtml = `<div class="heatmap-lens-grad-row"><span>${def.lowLabel ?? ''}</span><div class="heatmap-lens-grad" style="background:${def.gradientCss}"></div><span>${def.highLabel ?? ''}</span></div>`;
    } else if (def.kind === 'swatches' && def.swatches) {
      scaleHtml = `<div class="heatmap-lens-swatches">${def.swatches.map((s) => `<span class="heatmap-lens-swatch"><i style="background:${s.color}"></i>${s.label}</span>`).join('')}</div>`;
    }
    this.legendEl.innerHTML = `<div><strong>${def.icon} ${def.label}</strong> — ${def.hint}</div>${scaleHtml}`;
    this.legendEl.hidden = false;
  }

  public setCollapsed(collapsed: boolean): void {
    this.collapsed = collapsed;
    this.el.classList.toggle('collapsed', collapsed);
  }
}
