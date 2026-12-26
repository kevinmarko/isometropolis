/**
 * The `?` shortcuts sheet and the key rules behind it: one list of shortcuts, and camera keys that go by where they sit
 * on the keyboard (on French AZERTY the W key types Z, which used to pan and pick House at once).
 */
import { describe, expect, it } from 'vitest';
import { OVERLAY_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import { isCameraKey, keyLetter, mapKeyAction, shortcutRows, slashKeyAction } from '../ui/shortcuts.ts';
import { shortcutKeyName, type ShortcutKeyEvent } from '../ui/toolSelection.ts';
import { mountShortcutsSheet, renderShortcutsHtml } from '../ui/shortcutsSheet.ts';
// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import indexHtml from '../../index.html?raw';
// @ts-ignore vite ?raw import
import mainSrc from '../main.ts?raw';
// @ts-ignore vite ?raw import
import stampSessionsSrc from '../app/stampSessions.ts?raw';

const press = (key: string, code: string, mods: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent => ({
  key,
  code,
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  ...mods,
});

describe('shortcutRows', () => {
  it('every tool and overlay key appears once', () => {
    const rows = shortcutRows();
    const inGroup = (group: string) => rows.filter((r) => r.group === group).flatMap((r) => r.keys);
    const toolKeys = Object.values(TOOL_DEFS).flatMap((d) => (d.shortcut ? [d.shortcut] : []));
    const overlayKeys = OVERLAY_DEFS.flatMap((o) => (o.shortcut ? [o.shortcut] : []));
    expect(inGroup('Tools').sort()).toEqual(toolKeys.sort());
    expect(inGroup('Overlays').sort()).toEqual(overlayKeys.sort());
  });

  it('no key is listed twice in one context', () => {
    const seen = new Map<string, string>();
    for (const row of shortcutRows()) {
      // Stamp and mouse keys are their own places; a `when` is one more
      const place = row.group === 'Blueprint' || row.group === 'Mouse' ? row.group : 'map';
      const context = `${place} ${row.when ?? ''}`.trim();
      for (const key of row.keys) {
        const at = `${context}: ${key}`;
        expect(seen.get(at), `${at} is listed for "${seen.get(at)}" and "${row.label}"`).toBeUndefined();
        seen.set(at, row.label);
      }
    }
  });

  it('lists the keys the game reads outside the tool and overlay tables', () => {
    const all = shortcutRows().flatMap((r) => r.keys);
    for (const key of ['W', 'A', 'S', 'D', 'Q', 'E', 'G', '\\', 'Shift+F', 'Shift+C', 'Shift+P', 'Esc', 'Space', '/', '?', '[', ']']) {
      expect(all, key).toContain(key);
    }
    expect(all.some((k) => k.includes('K'))).toBe(true);
  });

  it('the camera note says what AZERTY and the other layouts do', () => {
    const out = renderShortcutsHtml(shortcutRows());
    expect(out).toContain('French AZERTY');
    expect(out).toMatch(/Colemak[^<]*picks that tool/);
  });

  it('every row is drawn in the sheet', () => {
    const out = renderShortcutsHtml(shortcutRows());
    for (const group of ['Tools', 'Overlays', 'Camera', 'Edit', 'View', 'Blueprint', 'Mouse']) expect(out).toContain(group);
    for (const row of shortcutRows()) expect(out).toContain(row.label.replace(/&/g, '&amp;'));
    expect(out).toContain('<kbd>Shift+6</kbd>');
  });

  it('opens once, and ? inside it closes it without the map seeing the key', () => {
    let onKey: (e: unknown) => void = () => {};
    let opened = 0;
    const dialog = {
      open: false,
      showModal: () => {
        opened++;
        dialog.open = true;
      },
      close: () => {
        dialog.open = false;
      },
      addEventListener: (_type: string, fn: (e: unknown) => void) => {
        onKey = fn;
      },
    };
    const body = { innerHTML: '' };
    const open = mountShortcutsSheet({
      getElementById: (id: string) => (id === 'shortcuts-dialog' ? dialog : id === 'shortcuts-dialog-body' ? body : null),
    } as unknown as Document);
    expect(body.innerHTML).toContain('<kbd>Shift+6</kbd>');
    open();
    open();
    expect(opened).toBe(1);
    let stopped = false;
    onKey({ key: '?', repeat: false, preventDefault: () => {}, stopPropagation: () => (stopped = true) });
    expect(dialog.open).toBe(false);
    expect(stopped).toBe(true);
  });

  it('the page has the sheet and a footer button for it', () => {
    const html = indexHtml as string;
    expect(html).toMatch(/<dialog id="shortcuts-dialog"[^>]*closedby="any"/);
    expect(html).toContain('id="shortcuts-dialog-body"');
    expect(html).toMatch(/id="btn-shortcuts"[^>]*commandfor="shortcuts-dialog"/);
    // The Pan and Rally tooltips name their keys, as every keyed button does
    expect(html).toMatch(/data-tool="pan"[^>]*title="[^"]*[(,]\s*H\)/);
    expect(html).toMatch(/data-tool="rally_banner"[^>]*title="[^"]*[(,]\s*B\)/);
  });
});

describe('keys', () => {
  it('/ toggles routes and ? opens the sheet', () => {
    expect(slashKeyAction('/')).toBe('route');
    expect(slashKeyAction('?')).toBe('sheet');
    expect(slashKeyAction('k')).toBeNull();
    expect(mapKeyAction(press('/', 'Slash'))).toEqual({ kind: 'route' });
    expect(mapKeyAction(press('?', 'Slash', { shiftKey: true }))).toEqual({ kind: 'sheet' });
    // German layout: Shift+7 types '/', and is still the lightning miracle
    expect(mapKeyAction(press('/', 'Digit7', { shiftKey: true }))).toEqual({ kind: 'tool', tool: 'lightning_bolt' });
  });

  it('camera keys are W A S D Q E by physical position', () => {
    for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE']) expect(isCameraKey(code)).toBe(true);
    for (const code of ['KeyZ', 'KeyR', 'Digit1', 'ArrowUp', '']) expect(isCameraKey(code)).toBe(false);
  });

  it('on AZERTY the physical W pans and picks no tool', () => {
    // AZERTY types z, q, a on the physical W, A, Q keys
    expect(mapKeyAction(press('z', 'KeyW'))).toEqual({ kind: 'camera', turn: 0 });
    expect(mapKeyAction(press('q', 'KeyA'))).toEqual({ kind: 'camera', turn: 0 });
    expect(mapKeyAction(press('s', 'KeyS'))).toEqual({ kind: 'camera', turn: 0 });
    expect(mapKeyAction(press('a', 'KeyQ'))).toEqual({ kind: 'camera', turn: -1 });
    expect(mapKeyAction(press('e', 'KeyE'))).toEqual({ kind: 'camera', turn: 1 });
    // ...so House (Z) moves to the key where QWERTY has Z, which types w there
    expect(mapKeyAction(press('w', 'KeyZ'))).toEqual({ kind: 'tool', tool: 'civ_house' });
    // Other letters still follow the print on the key
    expect(mapKeyAction(press('r', 'KeyR'))).toEqual({ kind: 'tool', tool: 'civ_road' });
    expect(mapKeyAction(press('m', 'Semicolon'))).toEqual({ kind: 'tool', tool: 'civ_market' });
  });

  it('on layouts that put a tool letter on a camera key, the letter still picks its tool', () => {
    const tool = (t: string) => ({ kind: 'tool', tool: t });
    // Colemak: R and F sit where QWERTY has S and E
    expect(mapKeyAction(press('r', 'KeyS'))).toEqual(tool('civ_road'));
    expect(mapKeyAction(press('f', 'KeyE'))).toEqual(tool('civ_farm'));
    // Workman: R and H sit where QWERTY has E and D
    expect(mapKeyAction(press('r', 'KeyE'))).toEqual(tool('civ_road'));
    expect(mapKeyAction(press('h', 'KeyD'))).toEqual(tool('pan'));
    // Dvorak: O sits where QWERTY has S
    expect(mapKeyAction(press('o', 'KeyS'))).toEqual(tool('spawn_ore'));
    // Camera positions that type no tool letter move the view as before
    expect(mapKeyAction(press('s', 'KeyD'))).toEqual({ kind: 'camera', turn: 0 }); // Colemak S
    expect(mapKeyAction(press('q', 'KeyQ'))).toEqual({ kind: 'camera', turn: -1 });
    expect(mapKeyAction(press('.', 'KeyE'))).toEqual({ kind: 'camera', turn: 1 }); // Dvorak
    // Blueprint stamps turn by the same rule
    expect(keyLetter(press('f', 'KeyE'))).toBe('F');
    expect(keyLetter(press('.', 'KeyE'))).toBe('E');
    // Held with a modifier it is no tool letter, so the key is still the camera's
    expect(mapKeyAction(press('R', 'KeyS', { shiftKey: true }))).toEqual({ kind: 'camera', turn: 0 });
  });

  it('the key that types Q or E turns the view too, so a tool letter on a Q E place leaves a turn key', () => {
    expect(mapKeyAction(press('e', 'KeyK'))).toEqual({ kind: 'camera', turn: 1 }); // Colemak, Workman
    expect(mapKeyAction(press('q', 'KeyX'))).toEqual({ kind: 'camera', turn: -1 }); // Dvorak
    expect(mapKeyAction(press('E', 'KeyK', { shiftKey: true }))).toBeNull();
  });

  it('a camera key pans whatever it also does: the game notes it as held before asking what it means', () => {
    expect(mainSrc as string).toMatch(/keysPressed\.add\(e\.code\);\s*(\/\/[^\n]*\s*)?const action = mapKeyAction\(e\);/);
  });

  it('QWERTY behaviour is unchanged', () => {
    /** What the key handler did before: Q/E turn, G grid, then tool, route, overlay. */
    const before = (e: ShortcutKeyEvent): unknown => {
      const upper = e.key.toUpperCase();
      if (upper === 'Q') return { kind: 'camera', turn: -1 };
      if (upper === 'E') return { kind: 'camera', turn: 1 };
      if (upper === 'G') return { kind: 'grid' };
      const name = shortcutKeyName(e);
      const tool = Object.values(TOOL_DEFS).find((d) => d.shortcut && d.shortcut === name);
      if (tool) return { kind: 'tool', tool: tool.id };
      if (e.key === '/') return { kind: 'route' };
      const ov = OVERLAY_DEFS.find((o) => o.shortcut === e.key);
      if (ov) return { kind: 'overlay', overlay: ov.id };
      // W A S D only pan
      if ('WASD'.includes(upper) && upper.length === 1) return { kind: 'camera', turn: 0 };
      return null;
    };
    const events: ShortcutKeyEvent[] = [];
    for (const l of 'abcdefghijklmnopqrstuvwxyz') {
      events.push(press(l, `Key${l.toUpperCase()}`));
      events.push(press(l.toUpperCase(), `Key${l.toUpperCase()}`, { shiftKey: true }));
    }
    for (let d = 0; d <= 9; d++) {
      events.push(press(String(d), `Digit${d}`));
      events.push(press('!@#$%^&*()'[(d + 9) % 10], `Digit${d}`, { shiftKey: true }));
    }
    events.push(press('/', 'Slash'), press('[', 'BracketLeft'), press('ArrowUp', 'ArrowUp'), press('+', 'Equal'));
    for (const e of events) expect(mapKeyAction(e), `${e.shiftKey ? 'Shift+' : ''}${e.key}`).toEqual(before(e));
  });

  it('keyLetter is the print on the key, except on the camera keys', () => {
    expect(keyLetter(press('q', 'KeyA'))).toBe('A');
    expect(keyLetter(press('a', 'KeyQ'))).toBe('Q');
    expect(keyLetter(press('x', 'KeyX'))).toBe('X');
    expect(keyLetter(press('Tab', 'Tab'))).toBe('TAB');
  });

  it('the game’s key handler uses these rules, for blueprint stamps too', () => {
    const src = `${mainSrc as string}\n${stampSessionsSrc as string}`;
    expect(src).toContain('mapKeyAction(e)');
    expect(src).toMatch(/function handleBlueprintKey[\s\S]{0,600}keyLetter\(e\)/);
  });
});
