/**
 * Keyboard shortcuts: tools and overlays share one key handler (src/main.ts), and tool shortcuts are checked first.
 * Overlays 6 (Civic) and 7 (Trade) were unreachable because the Volcano and Chain Lightning miracles also used 6 and
 * 7 (docs/reviews/ui-input-review.md, L1). The four wrath miracles now use Shift+6 to Shift+9.
 */
import { describe, expect, it } from 'vitest';
import { OVERLAY_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import { shortcutKeyName, type ShortcutKeyEvent } from '../ui/toolSelection.ts';
// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import indexHtml from '../../index.html?raw';

const press = (key: string, code: string, mods: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent => ({
  key,
  code,
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  ...mods,
});

/** What the key handler does with a press: the tool it selects, else the overlay, else nothing. */
function resolve(e: ShortcutKeyEvent): string | null {
  const name = shortcutKeyName(e);
  if (name) {
    const tool = Object.values(TOOL_DEFS).find((d) => d.shortcut && d.shortcut === name);
    if (tool) return `tool:${tool.id}`;
  }
  const ov = OVERLAY_DEFS.find((o) => o.shortcut === e.key);
  return ov ? `overlay:${ov.id}` : null;
}

describe('keyboard shortcuts', () => {
  it('no tool shortcut shadows an overlay shortcut, and tool shortcuts are unique', () => {
    const toolKeys = Object.values(TOOL_DEFS)
      .map((d) => d.shortcut)
      .filter(Boolean);
    expect(new Set(toolKeys).size).toBe(toolKeys.length);
    for (const ov of OVERLAY_DEFS) {
      if (!ov.shortcut) continue;
      expect(toolKeys, `overlay ${ov.id} key ${ov.shortcut} is also a tool shortcut`).not.toContain(
        ov.shortcut.toUpperCase()
      );
    }
  });

  it('every overlay with a key is reachable by pressing it (Civic 6 and Trade 7 included)', () => {
    for (const ov of OVERLAY_DEFS) {
      if (!ov.shortcut) continue;
      expect(resolve(press(ov.shortcut, `Digit${ov.shortcut}`))).toBe(`overlay:${ov.id}`);
    }
  });

  it('Shift+6..9 select the wrath miracles, whatever character the layout types', () => {
    expect(resolve(press('^', 'Digit6', { shiftKey: true }))).toBe('tool:volcano');
    expect(resolve(press('&', 'Digit7', { shiftKey: true }))).toBe('tool:lightning_bolt');
    expect(resolve(press('/', 'Digit7', { shiftKey: true }))).toBe('tool:lightning_bolt'); // German layout
    expect(resolve(press('*', 'Digit8', { shiftKey: true }))).toBe('tool:meteor_strike');
    expect(resolve(press('(', 'Digit9', { shiftKey: true }))).toBe('tool:tornado');
  });

  it('shortcutKeyName: plain keys upper-cased, Shift only with digits, other modifiers ignored', () => {
    expect(shortcutKeyName(press('r', 'KeyR'))).toBe('R');
    expect(shortcutKeyName(press('6', 'Digit6'))).toBe('6');
    expect(shortcutKeyName(press('F', 'KeyF', { shiftKey: true }))).toBeNull(); // Shift+F is its own command
    expect(shortcutKeyName(press('?', 'Slash', { shiftKey: true }))).toBeNull(); // Route Query
    expect(shortcutKeyName(press('6', 'Digit6', { ctrlKey: true }))).toBeNull();
    expect(shortcutKeyName(press('6', 'Digit6', { altKey: true }))).toBeNull();
    expect(shortcutKeyName(press('6', 'Digit6', { metaKey: true }))).toBeNull();
  });

  it("each keyed toolbar button's tooltip names its current key", () => {
    const keyOf = new Map<string, string>();
    for (const d of Object.values(TOOL_DEFS)) if (d.shortcut) keyOf.set(`tool:${d.id}`, d.shortcut);
    for (const o of OVERLAY_DEFS) if (o.shortcut) keyOf.set(`overlay:${o.id}`, o.shortcut);
    const re = /data-(tool|overlay)="([a-z_]+)"[^>]*title="([^"]*)"/g;
    let checked = 0;
    for (let m = re.exec(indexHtml as string); m; m = re.exec(indexHtml as string)) {
      const key = keyOf.get(`${m[1]}:${m[2]}`);
      if (!key) continue;
      const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      expect(m[3], `${m[1]} ${m[2]} tooltip should name ${key}`).toMatch(new RegExp(`[(,]\\s*${esc}\\)`));
      checked++;
    }
    expect(checked).toBeGreaterThan(25);
  });
});
