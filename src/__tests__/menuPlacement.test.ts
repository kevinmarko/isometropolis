import { describe, expect, it } from 'vitest';
import { MENU_GAP, MENU_MARGIN, menuUnderButton, panelLeftOf } from '../ui/menuPlacement.ts';

describe('menuUnderButton', () => {
  it('lines the menu up with its own button: right edges match, just below it', () => {
    // A 1440-wide window, "World" button spanning x 1300..1360, bottom at 44.
    const p = menuUnderButton({ left: 1300, right: 1360, bottom: 44 }, 1440, 236);
    expect(p).toEqual({ top: 44 + MENU_GAP, right: 1440 - 1360 });
  });

  it('gives different spots to buttons in different places', () => {
    const city = menuUnderButton({ left: 1220, right: 1290, bottom: 44 }, 1440, 236);
    const view = menuUnderButton({ left: 1370, right: 1434, bottom: 44 }, 1440, 236);
    expect(city.right).toBeGreaterThan(view.right);
  });

  it('keeps the menu inside the right edge', () => {
    expect(menuUnderButton({ left: 1420, right: 1445, bottom: 44 }, 1440, 236).right).toBe(MENU_MARGIN);
  });

  it('keeps the menu inside the left edge when its button sits far left', () => {
    const p = menuUnderButton({ left: 10, right: 80, bottom: 44 }, 1440, 236);
    expect(1440 - p.right - 236).toBeGreaterThanOrEqual(MENU_MARGIN);
  });

  it('on a window narrower than the menu, pins it to the right margin', () => {
    expect(menuUnderButton({ left: 100, right: 150, bottom: 44 }, 200, 236).right).toBe(MENU_MARGIN);
  });
});

describe('panelLeftOf', () => {
  it('opens the Sky and Audio panel just left of the open View menu', () => {
    const p = panelLeftOf({ left: 1198, top: 50 }, 1440);
    expect(p).toEqual({ top: 50, right: 1440 - 1198 + MENU_GAP });
  });

  it('never puts the panel past the right margin', () => {
    expect(panelLeftOf({ left: 1500, top: 50 }, 1440).right).toBe(MENU_MARGIN);
  });
});
