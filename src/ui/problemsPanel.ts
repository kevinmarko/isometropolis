/**
 * The Problems tab's DOM writer. Everything it shows is built by `problemsView.ts`; this only diffs the strings, writes
 * them when they changed, and remembers which "Why" explanations the player has open so a refresh does not close them.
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

export class ProblemsPanel {
  private readonly openWhy = new Set<string>();
  private lastList: string | null = null;
  private lastPins: string | null = null;
  private lastBadge: string | null = null;
  private lastEmpty: boolean | null = null;

  constructor(private readonly els: ProblemsPanelEls) {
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

  render(g: ProblemGroups, mapSize: number): void {
    const { list, badge, empty, pins } = this.els;
    if (list) {
      const html = renderProblemsHtml(g, this.openWhy);
      if (html !== this.lastList) {
        this.lastList = html;
        list.innerHTML = html;
      }
    }
    if (pins) {
      const html = renderPinsHtml([...g.urgent, ...g.soon, ...g.rebuild], mapSize);
      if (html !== this.lastPins) {
        this.lastPins = html;
        pins.innerHTML = html;
      }
    }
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
