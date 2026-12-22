/**
 * Where the top bar's City, World and View menus open: under their own button, right edges lined up, kept inside the
 * window. The panel.css rule (`inset: 52px 8px auto auto`) stays as the fallback if this never runs.
 *
 * Placement runs on `beforetoggle`, which both Chrome and the popover polyfill fire before a popover shows, so the
 * menu never paints in the old spot first. It writes `top` and `right` in pixels; no CSS anchor positioning, which
 * the polyfill path does not have.
 */
import { TOP_MENU_SELECTOR } from './tourMenus.ts';

/** Gap between a button's bottom edge and its menu, and between the View menu and the Sky and Audio panel. */
export const MENU_GAP = 6;
/** Closest a menu may come to the window's edge. */
export const MENU_MARGIN = 8;
/** The menus' CSS width (panel.css); used when the computed width cannot be read. */
const DEFAULT_MENU_WIDTH = 236;

export interface Spot {
  top: number;
  right: number;
}

/** The menu's top and right offsets (px, viewport) for a button with this bounding box. */
export function menuUnderButton(
  btn: { left: number; right: number; bottom: number },
  viewportWidth: number,
  menuWidth: number
): Spot {
  const want = viewportWidth - btn.right;
  // Largest `right` that still leaves the menu's left edge at the margin.
  const maxRight = viewportWidth - menuWidth - MENU_MARGIN;
  const right = Math.max(MENU_MARGIN, Math.min(want, maxRight));
  return { top: btn.bottom + MENU_GAP, right };
}

/** The Sky and Audio panel's spot: level with the View menu, just left of it, or clear of `.right-dock`. */
export function panelLeftOf(menu: { left: number; top: number }, viewportWidth: number): Spot {
  return { top: menu.top, right: Math.max(MENU_MARGIN, viewportWidth - menu.left + MENU_GAP) };
}

/** Shifts a popover spot left so it sits clear of a visible right dock without leaving the viewport. */
export function clearRightDock(
  spot: Spot,
  dockRect: { width: number; height: number; left: number } | null | undefined,
  viewportWidth: number,
  popoverWidth: number
): Spot {
  if (!dockRect || (dockRect.width <= 0 && dockRect.height <= 0)) return spot;
  const dockClearRight = viewportWidth - dockRect.left + MENU_GAP;
  const maxRight = Math.max(MENU_MARGIN, viewportWidth - popoverWidth - MENU_MARGIN);
  return {
    top: spot.top,
    right: Math.max(MENU_MARGIN, Math.min(Math.max(spot.right, dockClearRight), maxRight)),
  };
}

function place(el: HTMLElement, spot: Spot): void {
  el.style.top = `${Math.round(spot.top)}px`;
  el.style.right = `${Math.round(spot.right)}px`;
  el.style.left = 'auto';
  el.style.bottom = 'auto';
}

function isOpen(el: Element): boolean {
  try {
    return el.matches(':popover-open, .\\:popover-open');
  } catch {
    return el.matches('.\\:popover-open');
  }
}

function widthOf(el: HTMLElement): number {
  const w = parseFloat(getComputedStyle(el).width);
  return Number.isFinite(w) && w > 0 ? w : DEFAULT_MENU_WIDTH;
}

/** Wire the City, World and View menus (and the Sky and Audio panel) to open under their own buttons. */
export function bindTopMenuPlacement(doc: Document = document, win: Window = window): void {
  const menus = [...doc.querySelectorAll<HTMLElement>(TOP_MENU_SELECTOR)];
  const buttonFor = (menu: HTMLElement): HTMLElement | null =>
    menu.id ? doc.querySelector<HTMLElement>(`[popovertarget="${CSS.escape(menu.id)}"]`) : null;

  const placeMenu = (menu: HTMLElement): void => {
    const btn = buttonFor(menu);
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return; // button hidden (photo mode): keep the CSS spot
    place(menu, menuUnderButton(r, win.innerWidth, widthOf(menu)));
  };

  const atmosphere = doc.getElementById('atmosphere-popover');
  const viewMenu = doc.getElementById('menu-view');
  const placeAtmosphere = (): void => {
    if (!atmosphere) return;
    const dockRect = doc.querySelector<HTMLElement>('.right-dock')?.getBoundingClientRect();
    const atmoW = widthOf(atmosphere);
    const viewBtn = viewMenu ? buttonFor(viewMenu) : null;
    const r = viewBtn?.getBoundingClientRect();
    if (r && (r.width > 0 || r.height > 0)) {
      const spot = clearRightDock(menuUnderButton(r, win.innerWidth, atmoW), dockRect, win.innerWidth, atmoW);
      place(atmosphere, spot);
      return;
    }
    if (!viewMenu || !isOpen(viewMenu)) return; // CSS spot when the View menu is closed
    place(atmosphere, clearRightDock(panelLeftOf(viewMenu.getBoundingClientRect(), win.innerWidth), dockRect, win.innerWidth, atmoW));
  };

  for (const menu of menus) {
    menu.addEventListener('beforetoggle', (e) => {
      if ((e as Event & { newState?: string }).newState !== 'closed') placeMenu(menu);
    });
  }
  atmosphere?.addEventListener('beforetoggle', (e) => {
    if ((e as Event & { newState?: string }).newState !== 'closed') placeAtmosphere();
  });
  win.addEventListener('resize', () => {
    for (const menu of menus) if (isOpen(menu)) placeMenu(menu);
    if (atmosphere && isOpen(atmosphere)) placeAtmosphere();
  });
}
