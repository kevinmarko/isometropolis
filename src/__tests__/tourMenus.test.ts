/**
 * The tour opens the top-bar menu (City / World / View) that hides a step's anchor, and closes only the menus it opened
 * itself: a menu the player had open stays open. Pure, with fake popovers (no DOM).
 */
import { describe, expect, it } from 'vitest';
import { TOP_MENU_SELECTOR, isMenuOpen, menuOfAnchor, syncTourMenus, type TourMenuLike } from '../ui/tourMenus';
import { TOUR_STEPS } from '../ui/tour';

interface FakeMenu extends TourMenuLike {
  open: boolean;
  log: string[];
}

function nativeMenu(name: string, open = false, log: string[] = []): FakeMenu {
  const m: FakeMenu = {
    open,
    log,
    matches: (sel: string) => (sel === ':popover-open' ? m.open : false),
    showPopover: () => {
      m.open = true;
      log.push(`show:${name}`);
    },
    hidePopover: () => {
      m.open = false;
      log.push(`hide:${name}`);
    },
  };
  return m;
}

/** An anchor element: `closest('.top-menu[popover]')` finds its menu, or null outside one. */
const anchorIn = (menu: TourMenuLike | null) => ({
  closest: (sel: string) => (sel === TOP_MENU_SELECTOR ? menu : null),
});

describe('tour and the top-bar menus', () => {
  it('opens a closed menu around the anchor and holds it', () => {
    const view = nativeMenu('view');
    const held = syncTourMenus([], anchorIn(view));
    expect(view.log).toEqual(['show:view']);
    expect(held).toEqual([view]);
  });

  it('closes the menu it opened when the next step is elsewhere, and when the tour ends', () => {
    const log: string[] = [];
    const view = nativeMenu('view', false, log);
    let held = syncTourMenus([], anchorIn(view)); // "life": Follow, in the View menu
    held = syncTourMenus(held, anchorIn(null)); // "rotate": a compass button, no menu
    expect(log).toEqual(['show:view', 'hide:view']);
    expect(held).toEqual([]);

    held = syncTourMenus(held, anchorIn(view)); // "time": the slider, View menu again
    held = syncTourMenus(held, null); // tour ends
    expect(log).toEqual(['show:view', 'hide:view', 'show:view', 'hide:view']);
    expect(held).toEqual([]);
  });

  it('keeps one menu open across two steps in it, without flicker', () => {
    const view = nativeMenu('view');
    let held = syncTourMenus([], anchorIn(view));
    held = syncTourMenus(held, anchorIn(view));
    expect(view.log).toEqual(['show:view']);
    expect(held).toEqual([view]);
  });

  it('switches menus: closes the one it opened, opens the next', () => {
    const log: string[] = [];
    const city = nativeMenu('city', false, log);
    const view = nativeMenu('view', false, log);
    const held = syncTourMenus(syncTourMenus([], anchorIn(city)), anchorIn(view));
    expect(log).toEqual(['show:city', 'hide:city', 'show:view']);
    expect(held).toEqual([view]);
  });

  it('leaves alone a menu the player had already opened, during the step and after the tour', () => {
    const view = nativeMenu('view', true);
    let held = syncTourMenus([], anchorIn(view));
    expect(held).toEqual([]);
    held = syncTourMenus(held, null);
    expect(view.log).toEqual([]);
    expect(view.open).toBe(true);
  });

  it('reopens a menu the player closed (light dismiss) when a later step needs it again', () => {
    const view = nativeMenu('view');
    let held = syncTourMenus([], anchorIn(view));
    view.open = false; // the player clicked the map
    held = syncTourMenus(held, anchorIn(view));
    expect(view.log).toEqual(['show:view', 'show:view']);
    expect(held).toEqual([view]);
    // Closing what is already shut does nothing.
    view.open = false;
    expect(syncTourMenus(held, null)).toEqual([]);
    expect(view.log).toEqual(['show:view', 'show:view']);
  });

  it('does nothing without a menu, without closest, or without the popover API', () => {
    expect(syncTourMenus([], null)).toEqual([]);
    expect(syncTourMenus([], {})).toEqual([]); // a stub element with no closest()
    expect(menuOfAnchor({ closest: () => null })).toBeNull();
    const bare: TourMenuLike = { matches: () => false }; // no showPopover
    expect(syncTourMenus([], anchorIn(bare))).toEqual([]);
    const throwing: TourMenuLike = {
      matches: () => false,
      showPopover: () => {
        throw new Error('not supported');
      },
    };
    expect(syncTourMenus([], anchorIn(throwing))).toEqual([]);
  });

  it('reads the polyfill: an invalid :popover-open selector falls back to its class', () => {
    const classes = new Set<string>();
    const poly: TourMenuLike = {
      matches: () => {
        throw new SyntaxError("':popover-open' is not a valid selector");
      },
      classList: { contains: (t: string) => classes.has(t) },
      showPopover: () => void classes.add(':popover-open'),
      hidePopover: () => void classes.delete(':popover-open'),
    };
    expect(isMenuOpen(poly)).toBe(false);
    const held = syncTourMenus([], anchorIn(poly));
    expect(isMenuOpen(poly)).toBe(true);
    syncTourMenus(held, null);
    expect(isMenuOpen(poly)).toBe(false);
  });

  it('tells the player where the time slider and Follow are', () => {
    const time = TOUR_STEPS.find((s) => s.id === 'time')!;
    const life = TOUR_STEPS.find((s) => s.id === 'life')!;
    expect(time.anchor).toBe('#ux-time-slider');
    expect(time.body).toMatch(/^In the View menu, drag the time slider/);
    expect(life.anchor).toBe('#btn-follow-cam');
    expect(life.body).toContain('Follow in the View menu');
  });
});
