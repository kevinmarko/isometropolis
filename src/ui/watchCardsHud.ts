/**
 * Pinnable Mini-Watch Cards tray (`#watch-cards-tray`).
 *
 * Compact floating cards inside `.viewport-wrap` showing live metrics, severity dot, rolling SVG sparkline,
 * alert hint, one-click camera jump, and unpin button for up to 6 watched tiles.
 */
import type { WorldContext } from '../types.ts';
import {
  MAX_WATCH_CARDS,
  addWatchPin,
  classifyWatchTarget,
  evaluateWatchCard,
  parseWatchPins,
  pushSparkSample,
  removeWatchPin,
  serializeWatchPins,
  type WatchCardPin,
  type WatchSeverity,
} from '../sim/watchCards.ts';

export const WATCH_CARDS_CSS = `
.watch-cards-tray{position:absolute;top:10px;right:62px;z-index:22;width:232px;display:flex;flex-direction:column;gap:6px;pointer-events:auto;max-height:calc(100% - 140px);overflow-y:auto}
.watch-cards-head{display:flex;align-items:center;gap:6px;padding:4px 8px;border-radius:8px;background:rgba(11,18,34,.9);border:1px solid rgba(148,163,184,.3);color:#f1f5f9;font-size:11px;font-weight:600}
.watch-cards-head span{flex:1}
.watch-cards-head button{background:none;border:0;color:#cbd5e1;cursor:pointer;font-size:11px;padding:1px 4px;border-radius:4px}
.watch-cards-head button:hover{background:rgba(148,163,184,.2);color:#fff}
.watch-card{padding:6px 8px;border-radius:9px;background:rgba(11,18,34,.92);border:1px solid rgba(148,163,184,.28);color:#e2e8f0;font-size:11px;line-height:1.3;cursor:pointer;box-shadow:0 6px 16px rgba(0,0,0,.35);transition:border-color .12s,transform .1s}
.watch-card:hover{border-color:#e5b454;transform:translateY(-1px)}
.watch-card.sev-warn{border-left:3px solid #f59e0b}
.watch-card.sev-crit{border-left:3px solid #ef4444}
.watch-card.sev-ok{border-left:3px solid #22c55e}
.wc-top{display:flex;align-items:center;gap:5px;margin-bottom:3px}
.wc-title{flex:1;font-weight:600;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wc-dot{width:7px;height:7px;border-radius:50%;flex:none}
.wc-dot.ok{background:#22c55e}.wc-dot.warn{background:#f59e0b}.wc-dot.crit{background:#ef4444}
.wc-close{background:none;border:0;color:#94a3b8;cursor:pointer;font-size:12px;padding:0 3px;line-height:1}
.wc-close:hover{color:#f8fafc}
.wc-metrics{display:flex;flex-wrap:wrap;gap:4px 8px;font-size:10px;color:#cbd5e1}
.wc-m strong{color:#f8fafc;font-variant-numeric:tabular-nums}
.wc-m.warn strong{color:#fbbf24}.wc-m.crit strong{color:#f87171}.wc-m.ok strong{color:#4ade80}
.wc-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:3px}
.wc-alert{font-size:9.5px;color:#fca5a5;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wc-spark{width:64px;height:16px;flex:none;opacity:.9}
.watch-cards-tray.collapsed .watch-cards-list{display:none}
body.photo-mode .watch-cards-tray,body.coaster-ride-active .watch-cards-tray,body.shot-mode .watch-cards-tray{display:none!important}
`;

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function sparklineSvg(samples: readonly number[] | undefined, sev: WatchSeverity): string {
  if (!samples || samples.length < 2) return '';
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of samples) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = Math.max(1, hi - lo);
  const w = 64;
  const h = 16;
  const pts = samples
    .map((v, i) => {
      const px = (i / (samples.length - 1)) * w;
      const py = h - 2 - ((v - lo) / span) * (h - 4);
      return `${px.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(' ');
  const stroke = sev === 'crit' ? '#f87171' : sev === 'warn' ? '#fbbf24' : '#34d399';
  return `<svg class="wc-spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline fill="none" stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" points="${pts}"/></svg>`;
}

export interface WatchCardsHudDeps {
  getState: () => WorldContext;
  onJump: (x: number, y: number) => void;
  onChange?: (pins: readonly WatchCardPin[]) => void;
  announce?: (msg: string) => void;
}

export class WatchCardsHud {
  public readonly el: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly countEl: HTMLElement;
  private readonly toggleBtn: HTMLButtonElement;
  private pins: WatchCardPin[] = [];
  private readonly history = new Map<string, number[]>();
  private collapsed = false;
  private storageKey = '';
  private lastRefreshMs = -1e9;
  private lastHtml = '';

  constructor(private readonly deps: WatchCardsHudDeps, doc: Document = document) {
    if (!doc.getElementById('watch-cards-style')) {
      const style = doc.createElement('style');
      style.id = 'watch-cards-style';
      style.textContent = WATCH_CARDS_CSS;
      doc.head.appendChild(style);
    }

    const host = (doc.querySelector('.viewport-wrap') as HTMLElement | null) ?? doc.body;
    const tray = doc.createElement('aside');
    tray.id = 'watch-cards-tray';
    tray.className = 'watch-cards-tray';
    tray.setAttribute('aria-label', 'Pinned watch cards');
    tray.hidden = true;
    tray.innerHTML = `<div class="watch-cards-head"><span>📌 Watch (<b id="wc-count">0</b>/${MAX_WATCH_CARDS})</span><button type="button" id="wc-toggle" title="Collapse or expand watch cards">▾</button><button type="button" id="wc-clear" title="Clear all watch cards">Clear</button></div><div class="watch-cards-list" id="wc-list"></div>`;

    this.countEl = tray.querySelector('#wc-count')!;
    this.listEl = tray.querySelector('#wc-list')!;
    this.toggleBtn = tray.querySelector('#wc-toggle')!;

    this.toggleBtn.addEventListener('click', () => {
      this.collapsed = !this.collapsed;
      tray.classList.toggle('collapsed', this.collapsed);
      this.toggleBtn.textContent = this.collapsed ? '▸' : '▾';
    });

    tray.querySelector('#wc-clear')?.addEventListener('click', () => this.clear());

    this.listEl.addEventListener('click', (e) => {
      const closeBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-wc-unpin]');
      if (closeBtn) {
        e.stopPropagation();
        this.unpin(closeBtn.dataset.wcUnpin!);
        return;
      }
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-wc-jump]');
      if (card) {
        const [x, y] = card.dataset.wcJump!.split(',').map(Number);
        if (Number.isFinite(x) && Number.isFinite(y)) this.deps.onJump(x, y);
      }
    });

    host.appendChild(tray);
    this.el = tray;
  }

  public bindWorld(worldSeed: number): void {
    this.storageKey = `isometropolis_watch_cards_v1_${worldSeed}`;
    this.history.clear();
    this.lastHtml = '';
    try {
      this.pins = parseWatchPins(typeof localStorage !== 'undefined' ? localStorage.getItem(this.storageKey) : null);
    } catch {
      this.pins = [];
    }
    this.refresh(Date.now(), true);
  }

  public resetForNewWorld(worldSeed: number): void {
    this.storageKey = `isometropolis_watch_cards_v1_${worldSeed}`;
    this.pins = [];
    this.history.clear();
    this.lastHtml = '';
    this.save();
    this.refresh(Date.now(), true);
  }

  private save(): void {
    if (!this.storageKey) return;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.storageKey, serializeWatchPins(this.pins));
      }
    } catch {
      /* ignore private mode errors */
    }
  }

  public getPins(): readonly WatchCardPin[] {
    return this.pins;
  }

  public isPinned(x: number, y: number): boolean {
    const id = `tile:${x},${y}`;
    return this.pins.some((p) => p.id === id);
  }

  public togglePin(x: number, y: number): boolean {
    const state = this.deps.getState();
    const target = classifyWatchTarget(state, x, y);
    if (!target) return false;
    if (this.pins.some((p) => p.id === target.id)) {
      this.unpin(target.id);
      return false;
    }
    this.pin(x, y);
    return true;
  }

  public pin(x: number, y: number): WatchCardPin | null {
    const state = this.deps.getState();
    const target = classifyWatchTarget(state, x, y);
    if (!target) return null;
    const res = addWatchPin(this.pins, target);
    this.pins = res.pins;
    this.save();
    this.lastHtml = '';
    this.refresh(Date.now(), true);
    this.deps.onChange?.(this.pins);
    this.deps.announce?.(
      res.replaced
        ? `Pinned ${target.label} (replaced ${res.replaced})`
        : `Pinned ${target.label} to Watch Cards`
    );
    return target;
  }

  public unpin(id: string): void {
    this.pins = removeWatchPin(this.pins, id);
    this.history.delete(id);
    this.save();
    this.lastHtml = '';
    this.refresh(Date.now(), true);
    this.deps.onChange?.(this.pins);
  }

  public clear(): void {
    this.pins = [];
    this.history.clear();
    this.save();
    this.lastHtml = '';
    this.refresh(Date.now(), true);
    this.deps.onChange?.(this.pins);
    this.deps.announce?.('Cleared all Watch Cards');
  }

  public refresh(nowMs: number, force = false): void {
    const hasPins = this.pins.length > 0;
    this.el.hidden = !hasPins;
    this.countEl.textContent = String(this.pins.length);
    if (!hasPins) return;
    if (!force && nowMs - this.lastRefreshMs < 1000) return;
    this.lastRefreshMs = nowMs;

    const state = this.deps.getState();
    const html = this.pins
      .map((pin) => {
        const snap = evaluateWatchCard(state, pin);
        pushSparkSample(this.history, pin.id, snap.primaryValue);
        const mHtml = snap.metrics
          .map((m) => `<span class="wc-m ${m.tone ?? ''}">${esc(m.label)} <strong>${esc(m.value)}</strong></span>`)
          .join('');
        const spark = sparklineSvg(this.history.get(pin.id), snap.severity);
        const alertHtml = snap.alertText ? `<span class="wc-alert">⚠ ${esc(snap.alertText)}</span>` : '<span class="wc-alert"></span>';
        return `<div class="watch-card sev-${snap.severity}" data-wc-jump="${snap.x},${snap.y}" title="Click to jump to ${esc(snap.title)} (${snap.x}, ${snap.y})">
          <div class="wc-top"><span class="wc-dot ${snap.severity}" aria-hidden="true"></span><span class="wc-title">${snap.icon} ${esc(snap.title)}</span><button type="button" class="wc-close" data-wc-unpin="${esc(snap.id)}" aria-label="Unpin ${esc(snap.title)}">✕</button></div>
          <div class="wc-metrics">${mHtml}</div>
          ${snap.alertText || spark ? `<div class="wc-foot">${alertHtml}${spark}</div>` : ''}
        </div>`;
      })
      .join('');

    if (html !== this.lastHtml) {
      this.lastHtml = html;
      this.listEl.innerHTML = html;
    }
  }
}
