/**
 * The Route Query rows: one button per route, chips that switch a kind of route off, and an Inspect button per row.
 *
 * It lives beside the Living Inspector, not inside it, because the inspector is rewritten every sim tick. This panel is
 * rebuilt only when the list itself changes; a new trip count only swaps the words, so hover, focus and a click that is
 * half-way down all survive. Rows keep their places while you look at one lot.
 */
import {
  ROUTE_CATEGORIES,
  canInspectRoutesOnTile,
  filterRouteLinks,
  routeLinkKey,
  type RouteQueryCategory,
  type RouteQueryLink,
} from '../render/routeQuery.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import { MAP_SIZE, type Coord, type Tile } from '../types.ts';

export { filterRouteLinks, routeLinkKey };

const CHIP_LABEL: Record<RouteQueryCategory, readonly [icon: string, word: string]> = {
  commute: ['🚶', 'Commute'],
  retail: ['🛍️', 'Shops'],
  freight: ['📦', 'Freight'],
  transit: ['🚌', 'Transit'],
  civic: ['🏛️', 'Civic'],
};

export interface RouteQueryPanelDeps {
  /** The route to draw alone, or null for all of them. */
  onHover(key: string | null): void;
  /** A row was pressed: look at the far end. `origin` is the lot the routes start from. */
  onFly(to: Coord, origin: Coord): void;
  onInspect(c: Coord): void;
  onFilter(cats: ReadonlySet<RouteQueryCategory>): void;
  /** What stands at a tile, for the words after a route. */
  placeName?(c: Coord): string;
}

/** What to call the thing at a tile. */
export function routePlaceName(tiles: readonly (readonly Tile[])[], c: Coord): string {
  const t = tiles[c.y]?.[c.x];
  if (t && t.structure !== 'none') return STRUCTURE_DEFS[t.structure].label;
  if (c.x === 0 || c.y === 0 || c.x === MAP_SIZE - 1 || c.y === MAP_SIZE - 1) return 'Edge of the map';
  return isNavigableWater(t) ? 'Open water' : 'Open ground';
}

/** A pressed row: fly to the far end with the starting lot still selected, so its arcs stay up. */
export function flyAlongRoute(
  to: Coord,
  origin: Coord,
  view: { selected(): Coord | null; select(c: Coord): void; flyTo(c: Coord): void }
): void {
  if (!view.selected()) view.select(origin); // only hovered so far: pin it before the camera leaves
  view.flyTo(to);
}

/** How long the pointer stays on a lot for it to be the one being read, not one crossed on the way somewhere. */
export const ROUTE_HOVER_REST_MS = 200;
/** A hand holding the pointer still shakes by about this much (screen px). */
const ROUTE_HOVER_STILL_PX = 4;

/**
 * The Inspect tab follows the pointer, and the pointer has to leave the map to reach the rows of a lot that is only
 * hovered. This keeps the lot being read up while it is away: the last one the pointer rested on (crossing other lots
 * to get to the dock does not count), or the last one passed if it never stopped.
 */
export class RouteHover {
  private kept: Coord | null = null;
  private under: { lot: Coord; since: number; at?: { x: number; y: number } } | null = null;
  private rested: Coord | null = null;
  private passed: Coord | null = null;

  /** The lot that stays up while the pointer is off the map. */
  public get keptLot(): Coord | null {
    return this.kept;
  }

  /** The pointer is on `tile`, at time `now` (ms) and screen position `at`. */
  public over(tile: Tile, now: number, at?: { x: number; y: number }): void {
    this.kept = null;
    const lot = canInspectRoutesOnTile(tile) ? (tile.multiTileOrigin ?? { x: tile.x, y: tile.y }) : null;
    const under = this.under;
    if (lot && under && lot.x === under.lot.x && lot.y === under.lot.y) {
      // Still on the lot. Moving on restarts the rest: crossing it slowly is not reading it
      if (at && under.at && Math.hypot(at.x - under.at.x, at.y - under.at.y) > ROUTE_HOVER_STILL_PX) {
        this.settle(now);
        under.since = now;
        under.at = at;
      }
      return;
    }
    this.settle(now);
    this.under = lot ? { lot, since: now, at } : null;
    if (lot) this.passed = lot;
  }

  /** The pointer left the map. `keep`: Route Query is on and nothing is selected. */
  public leave(keep: boolean, now: number): void {
    this.settle(now);
    this.under = null;
    this.kept = keep ? (this.rested ?? this.passed) : null;
  }

  /** The lot the inspector shows: the selected one, else the hovered one, else the kept one. */
  public focus(selected: Coord | null, hover: Coord | null, routesOn: boolean, hasRoutes?: (lot: Coord) => boolean): Coord | null {
    if (this.kept && hasRoutes && !hasRoutes(this.kept)) this.clear(); // demolished while the pointer was away
    return selected ?? hover ?? (routesOn ? this.kept : null);
  }

  /** A new world, Escape, or Route Query switched off. */
  public clear(): void {
    this.kept = this.rested = this.passed = null;
    this.under = null;
  }

  private settle(now: number): void {
    if (this.under && now - this.under.since >= ROUTE_HOVER_REST_MS) this.rested = this.under.lot;
  }
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The controls that can hold focus, by the `data-` attribute that names each one. */
const FOCUS_ATTRS = [
  ['rqKey', 'data-rq-key'],
  ['rqInspect', 'data-rq-inspect'],
  ['rqChip', 'data-rq-chip'],
] as const;

export class RouteQueryPanel {
  private readonly root: HTMLElement;
  private readonly deps: RouteQueryPanelDeps;
  private readonly cats = new Set<RouteQueryCategory>(ROUTE_CATEGORIES);
  private origin: Coord | null = null;
  private links = new Map<string, RouteQueryLink>();
  /** Keys in the order their rows are listed. */
  private order: string[] = [];
  private rowKeys: string[] = [];
  private labels = new Map<string, string>();
  /** Everything about the panel but the route labels; '' while it is empty. */
  private shape = '';
  /** The lot the built rows start from, as "x,y". */
  private builtFrom = '';
  private hoverKey: string | null = null;
  private focusKey: string | null = null;
  private sentKey: string | null = null;
  private underground = false;

  constructor(root: HTMLElement, deps: RouteQueryPanelDeps) {
    this.root = root;
    this.deps = deps;
    root.addEventListener('click', (e) => this.onClick(e as MouseEvent));
    root.addEventListener('pointerover', (e) => this.setHover(this.rowKeyAt(e.target)));
    root.addEventListener('pointerleave', () => this.setHover(null));
    root.addEventListener('focusin', (e) => this.setFocus(this.rowKeyAt(e.target)));
    root.addEventListener('focusout', () => this.setFocus(null));
  }

  /** Show the routes from `origin`; null hides the panel (Route Query off, or nothing with routes is inspected). */
  update(origin: Coord | null, links: RouteQueryLink[]): void {
    const moved = origin?.x !== this.origin?.x || origin?.y !== this.origin?.y;
    this.origin = origin ? { x: origin.x, y: origin.y } : null;
    this.links = new Map(origin ? links.map((l) => [routeLinkKey(l), l]) : []);
    this.order = moved ? [] : this.order.filter((k) => this.links.has(k));
    for (const key of this.links.keys()) if (!this.order.includes(key)) this.order.push(key);
    this.render();
  }

  /** The arcs are not drawn in the X-Ray view; the panel says why. */
  setUnderground(on: boolean): void {
    this.underground = on;
    this.render();
  }

  private render(): void {
    const origin = this.origin;
    if (!origin) {
      this.root.hidden = true;
      if (this.shape) {
        this.shape = '';
        this.rowKeys = [];
        this.root.innerHTML = '';
      }
      this.hoverKey = null;
      this.focusKey = null;
      this.send();
      return;
    }
    this.root.hidden = false;

    const all = this.order.map((k) => this.links.get(k)!);
    const shown = filterRouteLinks(all, this.cats);
    const originName = this.deps.placeName?.(origin) ?? '';
    const chips = ROUTE_CATEGORIES.map((cat) => ({
      cat,
      count: all.filter((l) => l.category === cat).length,
      on: this.cats.has(cat),
    })).filter((c) => c.count > 0);
    const rows = shown.map((l) => ({
      key: routeLinkKey(l),
      color: l.color,
      label: l.label,
      place: this.placeText(l),
      name: `${this.deps.placeName?.(l.to) ?? ''} (${l.to.x}, ${l.to.y})`.trim(),
    }));

    const shape = JSON.stringify([
      origin,
      originName,
      this.underground,
      chips,
      rows.map((r) => [r.key, r.color, r.place, r.name]),
    ]);
    if (shape === this.shape) {
      this.patchLabels(rows);
      return;
    }

    const held = this.heldFocus();
    const originChanged = this.builtFrom !== `${origin.x},${origin.y}`;
    this.builtFrom = `${origin.x},${origin.y}`;
    this.shape = shape;
    this.rowKeys = rows.map((r) => r.key);
    this.labels = new Map(rows.map((r) => [r.key, r.label]));
    if (this.hoverKey && !this.labels.has(this.hoverKey)) this.hoverKey = null;
    this.focusKey = null; // set again by `focusin` if focus is put back

    const from = `${originName} (${origin.x}, ${origin.y})`.trim();
    const note = this.underground
      ? '<p class="rq-note">Route lines only show above ground. Leave the X-Ray view (press \\) to see them.</p>'
      : '';
    const chipsHtml = chips.length
      ? `<div class="rq-chips" role="group" aria-label="Kinds of route to show">${chips
          .map(
            (c) =>
              `<button type="button" class="mini-btn rq-chip" data-rq-chip="${c.cat}" aria-pressed="${c.on}"><span aria-hidden="true">${CHIP_LABEL[c.cat][0]}</span> ${CHIP_LABEL[c.cat][1]} ${c.count}</button>`
          )
          .join('')}</div>`
      : '';
    const rowsHtml = rows
      .map((r) => {
        const key = esc(r.key);
        return `<li class="rq-row" data-rq-row="${key}"><button type="button" class="rq-go" data-rq-key="${key}" title="Fly to the other end of this route"><span class="rq-dot" style="background:${esc(r.color)}" aria-hidden="true"></span><span class="rq-text"><span data-rq-label="${key}">${esc(r.label)}</span> <span class="rq-place">${esc(r.place)}</span></span></button><button type="button" class="mini-btn rq-inspect" data-rq-inspect="${key}" aria-label="Inspect ${esc(r.name)}" title="Select the other end: its details and its own routes">Inspect</button></li>`;
      })
      .join('');
    const list = rows.length
      ? `<ul class="rq-list" aria-label="Routes. Choose one to fly to its other end.">${rowsHtml}</ul>`
      : `<p class="rq-empty">${
          all.length
            ? 'Every kind is switched off. Press one above to show its routes.'
            : 'No routes from here yet. Build homes, workplaces or shops nearby and join them by road.'
        }</p>`;
    this.root.innerHTML = `<div class="rq-head"><strong>🧭 Routes</strong> <span class="rq-from">from ${esc(from)}</span></div>${note}${chipsHtml}${list}`;

    if (held) this.restoreFocus(held, originChanged);
    this.send();
  }

  /** "Office Tower (10, 20)", or the coordinates alone when the label already names the place. */
  private placeText(l: RouteQueryLink): string {
    const at = `(${l.to.x}, ${l.to.y})`;
    const name = this.deps.placeName?.(l.to) ?? '';
    return name && !l.label.includes(name) ? `${name} ${at}` : at;
  }

  /** Same list, new numbers: change the words in place. */
  private patchLabels(rows: ReadonlyArray<{ key: string; label: string }>): void {
    const changed = new Map(rows.filter((r) => this.labels.get(r.key) !== r.label).map((r) => [r.key, r.label]));
    if (changed.size === 0) return;
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-rq-label]')) {
      const label = changed.get(el.dataset.rqLabel!);
      if (label !== undefined) el.textContent = label;
    }
    for (const [key, label] of changed) this.labels.set(key, label);
  }

  /** The panel control that has focus now, if any. */
  private heldFocus(): { attr: (typeof FOCUS_ATTRS)[number]; value: string; row: number } | null {
    const active = this.root.ownerDocument?.activeElement as HTMLElement | null | undefined;
    if (!active || !this.root.contains(active)) return null;
    for (const attr of FOCUS_ATTRS) {
      const value = active.dataset[attr[0]];
      if (value !== undefined) return { attr, value, row: this.rowKeys.indexOf(value) };
    }
    return null;
  }

  /** Put focus back on the same control; when its route is gone, on the row now in its place. */
  private restoreFocus(held: NonNullable<ReturnType<RouteQueryPanel['heldFocus']>>, originChanged: boolean): void {
    const all = (sel: string) => [...this.root.querySelectorAll<HTMLElement>(`[${sel}]`)];
    const [name, attr] = held.attr;
    let target = all(attr).find((el) => el.dataset[name] === held.value);
    if (!target && name !== 'rqChip') {
      const rows = all('data-rq-key');
      target = rows[originChanged ? 0 : Math.max(0, Math.min(held.row, rows.length - 1))];
    }
    (target ?? all('data-rq-chip')[0])?.focus({ preventScroll: true });
  }

  private rowKeyAt(target: EventTarget | null): string | null {
    return (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-rq-row]')?.dataset.rqRow ?? null;
  }

  private setHover(key: string | null): void {
    this.hoverKey = key;
    this.send();
  }

  private setFocus(key: string | null): void {
    this.focusKey = key;
    this.send();
  }

  private send(): void {
    const key = this.hoverKey ?? this.focusKey;
    if (key === this.sentKey) return;
    this.sentKey = key;
    this.deps.onHover(key);
  }

  private onClick(e: MouseEvent): void {
    const target = e.target as HTMLElement | null;
    const at = (sel: string) => target?.closest?.<HTMLElement>(sel) ?? null;
    const chip = at('[data-rq-chip]');
    const go = at('[data-rq-key]');
    const look = at('[data-rq-inspect]');
    const button = chip ?? go ?? look;
    if (!button) return;
    // After a mouse click the keys go back to the map (WASD and tool keys ignore a focused button); a keyboard press
    // (detail 0) stays where it is.
    if (e.detail > 0) button.blur();

    if (chip) {
      const cat = chip.dataset.rqChip as RouteQueryCategory;
      if (!this.cats.delete(cat)) this.cats.add(cat);
      this.deps.onFilter(new Set(this.cats));
      this.render();
      return;
    }
    const link = this.links.get((go ? go.dataset.rqKey : look!.dataset.rqInspect)!);
    if (!link || !this.origin) return;
    if (go) this.deps.onFly(link.to, this.origin);
    else this.deps.onInspect(link.to);
  }
}
