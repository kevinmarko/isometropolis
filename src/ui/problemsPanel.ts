/**
 * The Problems tab's DOM writer. Everything it shows is built by `problemsView.ts`; this only diffs the strings, writes
 * them when they changed, and remembers which "Why" explanations the player has open so a refresh does not close them.
 * The list and the minimap pins are not rewritten while the pointer or keyboard focus is inside them (a rewrite would
 * swallow a click and drop focus); the newest HTML waits and is written when the pointer or focus leaves.
 * Every element is optional and may be a bare stub (tests build the HUD against one), so each use is guarded.
 */
import type { ProblemGroups } from './problemsModel.ts';
import { renderPinsHtml, renderProblemsBadge, renderProblemsHtml } from './problemsView.ts';

export interface ProblemsPanelEls {
  list: HTMLElement | null;
  badge: HTMLElement | null;
  empty: HTMLElement | null;
  pins: HTMLElement | null;
}

/** One container whose innerHTML is held back while the player is using it. */
class DeferredHtml {
  /** What is actually in the DOM. */
  private shown: string | null = null;
  private pending: string | null = null;
  private hovered = false;
  private focused = false;
  private readonly canDefer: boolean;

  constructor(private readonly el: HTMLElement | null) {
    this.canDefer = typeof el?.addEventListener === 'function';
    if (!el || !this.canDefer) return;
    el.addEventListener('pointerenter', (e: Event) => {
      if ((e as PointerEvent | undefined)?.pointerType !== 'touch') this.hovered = true;
    });
    el.addEventListener('pointerleave', () => {
      this.hovered = false;
      this.flush();
    });
    el.addEventListener('pointercancel', () => {
      this.hovered = false;
      this.flush();
    });
    el.addEventListener('focusin', () => {
      this.focused = true;
    });
    el.addEventListener('focusout', (e: Event) => {
      const next = (e as FocusEvent).relatedTarget as Node | null;
      if (next && el.contains?.(next)) return; // focus moved to another control in the same container
      this.focused = false;
      this.flush();
    });
  }

  write(html: string): void {
    if (!this.el) return;
    if (html === this.shown) {
      this.pending = null; // what the player sees is already current
      return;
    }
    if (this.canDefer && (this.hovered || this.focused)) {
      this.pending = html;
      return;
    }
    this.commit(html);
  }

  flushNow(): void {
    this.hovered = false;
    this.flush();
  }

  private flush(): void {
    if (this.pending !== null && !this.hovered && !this.focused) this.commit(this.pending);
  }

  private commit(html: string): void {
    this.pending = null;
    this.shown = html;
    if (this.el) this.el.innerHTML = html;
  }
}

export class ProblemsPanel {
  private readonly openWhy = new Set<string>();
  private readonly list: DeferredHtml;
  private readonly pins: DeferredHtml;
  private lastBadge: string | null = null;
  private lastEmpty: boolean | null = null;

  constructor(private readonly els: ProblemsPanelEls) {
    this.list = new DeferredHtml(els.list);
    this.pins = new DeferredHtml(els.pins);
    // `toggle` does not bubble, so listen in the capture phase on the list.
    els.list?.addEventListener?.(
      'toggle',
      (e: Event) => {
        const details = e.target as HTMLDetailsElement | null;
        const id = details?.dataset?.whyId;
        if (!id) return;
        if (details.open) this.openWhy.add(id);
        else this.openWhy.delete(id);
      },
      true
    );
  }

  flushNow(): void {
    this.list.flushNow();
    this.pins.flushNow();
  }

  render(g: ProblemGroups, mapSize: number): void {
    const { badge, empty } = this.els;
    const rows = [...g.urgent, ...g.soon, ...g.grow, ...(g.explore ?? []), ...g.rebuild];
    const live = new Set(rows.map((r) => r.id));
    for (const id of [...this.openWhy]) if (!live.has(id)) this.openWhy.delete(id);
    if (this.els.list) this.list.write(renderProblemsHtml(g, this.openWhy));
    if (this.els.pins) this.pins.write(renderPinsHtml([...g.urgent, ...g.soon, ...g.rebuild], mapSize));
    if (badge) {
      const { text, tone } = renderProblemsBadge(g);
      const key = `${text}|${tone}`;
      if (key !== this.lastBadge) {
        this.lastBadge = key;
        badge.textContent = text;
        if (badge.dataset) badge.dataset.tone = tone;
        badge.hidden = false; // the markup starts hidden until there is a count to show
      }
    }
    if (empty && g.isEmpty !== this.lastEmpty) {
      this.lastEmpty = g.isEmpty;
      empty.hidden = !g.isEmpty;
    }
  }
}
