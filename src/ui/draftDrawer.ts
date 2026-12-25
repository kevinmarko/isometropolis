/**
 * The list of staged pieces in the Master Plan bar: what each one would build, a click to see it on the map, ✕ to
 * take it out. Rows are redrawn only when something in them changes, so keyboard focus and scrolling survive the
 * game's ticks. Names can come from the player (blueprints), so everything goes in as text, never as markup.
 */
import type { DraftPlanItemReport } from '../sim/draftPlan.ts';

export interface DraftDrawerDeps {
  /** The player picked a piece: show it on the map. */
  onShow: (id: string) => void;
  /** The player pressed ✕ on a piece. */
  onRemove: (id: string) => void;
}

/** What one piece would do, in a few words. */
export function draftItemStatus(item: DraftPlanItemReport): string {
  const tiles = (n: number): string => `${n} tile${n === 1 ? '' : 's'}`;
  const { okTiles, blockedTiles, reason, cost } = item;
  if (okTiles === 0) return blockedTiles > 0 ? `⛔ ${reason ?? 'This cannot be built here.'}` : (reason ?? 'Nothing to build.');
  const price = [
    cost.gold > 0 ? `${cost.gold}🪙` : '',
    cost.wood > 0 ? `${cost.wood}🪵` : '',
    cost.stone > 0 ? `${cost.stone}🪨` : '',
    cost.faith > 0 ? `${cost.faith}⚡` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const head = blockedTiles > 0 ? `⚠️ ${tiles(okTiles)}, ${blockedTiles} blocked` : `✅ ${tiles(okTiles)}`;
  return `${head} · ${price || 'Free'}${blockedTiles > 0 && reason ? ` · ${reason}` : ''}`;
}

export class DraftDrawer {
  private open = false;
  private shownKey = '';
  private items: readonly DraftPlanItemReport[] = [];

  private readonly deps: DraftDrawerDeps;

  constructor(deps: DraftDrawerDeps) {
    this.deps = deps;
    this.toggle()?.addEventListener('click', () => {
      this.open = !this.open;
      this.sync(this.items);
    });
    this.list()?.addEventListener('click', (e) => this.onClick(e));
  }

  private toggle(): HTMLButtonElement | null {
    return document.getElementById('btn-draft-items') as HTMLButtonElement | null;
  }

  private list(): HTMLElement | null {
    return document.getElementById('draft-plan-items');
  }

  public sync(items: readonly DraftPlanItemReport[]): void {
    this.items = items;
    const toggle = this.toggle();
    const drawer = document.getElementById('draft-plan-drawer');
    const list = this.list();
    if (!toggle || !drawer || !list) return;
    if (items.length === 0) this.open = false;
    const shown = this.open && items.length > 0;
    toggle.disabled = items.length === 0;
    toggle.textContent = `${shown ? '▾' : '▸'} List (${items.length})`;
    toggle.setAttribute('aria-expanded', String(shown));
    drawer.hidden = !shown;
    if (!shown) return;

    const key = JSON.stringify(items);
    if (key === this.shownKey) return;
    this.shownKey = key;
    const held = document.activeElement as HTMLElement | null;
    const heldAt = held && list.contains(held) ? { id: held.dataset.id, act: held.dataset.act } : null;
    const scrolled = list.scrollTop;
    list.replaceChildren(...items.map((item) => this.row(item)));
    list.scrollTop = scrolled;
    if (heldAt) this.buttons().find((b) => b.dataset.id === heldAt.id && b.dataset.act === heldAt.act)?.focus();
  }

  private buttons(): HTMLButtonElement[] {
    return [...(this.list()?.querySelectorAll<HTMLButtonElement>('button[data-act]') ?? [])];
  }

  private row(item: DraftPlanItemReport): HTMLLIElement {
    const li = document.createElement('li');
    const show = document.createElement('button');
    show.type = 'button';
    show.className = 'draft-item-show';
    show.dataset.act = 'show';
    show.dataset.id = item.id;
    show.title = 'Show this piece on the map';
    const name = document.createElement('strong');
    name.textContent = item.label;
    const status = document.createElement('span');
    status.textContent = draftItemStatus(item);
    show.append(name, status);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'mini-btn';
    remove.dataset.act = 'remove';
    remove.dataset.id = item.id;
    remove.textContent = '✕';
    remove.title = 'Remove this piece from the plan';
    remove.setAttribute('aria-label', `Remove ${item.label} from the plan`);
    li.append(show, remove);
    return li;
  }

  private onClick(e: Event): void {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]');
    const id = btn?.dataset.id;
    if (!btn || id === undefined) return;
    if (btn.dataset.act === 'show') {
      this.deps.onShow(id);
      return;
    }
    const at = this.items.findIndex((item) => item.id === id);
    this.deps.onRemove(id);
    // The pressed button is gone: move on to the piece that took its place.
    const left = this.buttons().filter((b) => b.dataset.act === 'remove');
    (left[Math.min(at, left.length - 1)] ?? this.toggle())?.focus();
  }
}
