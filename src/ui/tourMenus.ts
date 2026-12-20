/**
 * The guided tour and the top bar's City / World / View menus. A tour step can point at a control that lives inside a
 * closed menu (Follow, the time slider): the tour opens that menu so the highlight is on screen, and closes it again
 * when the step changes or the tour ends, but only a menu the tour opened itself. A menu the player had open stays.
 *
 * Duck-typed so it works with the native popover API, the popover polyfill (which marks open popovers with the class
 * `:popover-open`) and the stub documents of the tests (no `closest`, no popover methods: nothing happens).
 */

/** The selector of a top-bar menu (`<div class="top-menu" popover="auto">` in index.html). */
export const TOP_MENU_SELECTOR = '.top-menu[popover]';

export interface TourMenuLike {
  matches?(selector: string): boolean;
  classList?: { contains(token: string): boolean };
  showPopover?(): void;
  hidePopover?(): void;
}

export interface TourAnchorLike {
  closest?(selector: string): unknown;
}

/** Whether a popover is open: native `:popover-open`, else the polyfill's `:popover-open` class. */
export function isMenuOpen(menu: TourMenuLike): boolean {
  try {
    if (menu.matches) return menu.matches(':popover-open');
  } catch {
    // `:popover-open` is not a valid selector where the polyfill stands in for the native API.
  }
  return menu.classList?.contains(':popover-open') ?? false;
}

/** The closed-or-open top-bar menu that holds this anchor, or null when it sits anywhere else. */
export function menuOfAnchor(anchor: TourAnchorLike | null | undefined): TourMenuLike | null {
  try {
    const menu = anchor?.closest?.(TOP_MENU_SELECTOR);
    return menu && typeof menu === 'object' ? (menu as TourMenuLike) : null;
  } catch {
    return null;
  }
}

/**
 * Bring the menus in line with the current step. `openedByTour` is what the tour opened for earlier steps; `anchor` is
 * the new step's element (null when the step has none, or the tour is ending). Closes every tour-opened menu the new
 * step does not need, opens the new anchor's menu if it is closed, and returns the menus the tour now holds open.
 */
export function syncTourMenus(openedByTour: readonly TourMenuLike[], anchor: TourAnchorLike | null | undefined): TourMenuLike[] {
  const target = menuOfAnchor(anchor);
  for (const menu of openedByTour) {
    if (menu === target || !isMenuOpen(menu)) continue;
    try {
      menu.hidePopover?.();
    } catch {
      // Already closed by light dismiss in between: nothing to do.
    }
  }
  if (!target) return [];
  if (isMenuOpen(target)) {
    // Still open from the previous step (keep holding it), or the player opened it (leave it to them).
    return openedByTour.includes(target) ? [target] : [];
  }
  if (typeof target.showPopover !== 'function') return [];
  try {
    target.showPopover();
  } catch {
    return [];
  }
  return [target];
}
