/**
 * Input state machine regressions from the UI/input review (docs/reviews/ui-input-review.md).
 *
 * main.ts runs at import time against the real DOM, so these check the pure rules it calls and, where a fix is only
 * wiring, the wiring itself in the source.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { SpacePanGesture } from '../ui/spacePan.ts';
import { keyRepeatAllowed } from '../ui/toolSelection.ts';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
let mainSrc = '';
let canvasPointerSrc = '';
let saveStorageSrc = '';
let debugBridgeSrc = '';
beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
  mainSrc = fsMod.readFileSync(`${REPO_ROOT}src/main.ts`, 'utf8');
  canvasPointerSrc = fsMod.readFileSync(`${REPO_ROOT}src/app/canvasPointerController.ts`, 'utf8').replace(/\bdeps\./g, '');
  saveStorageSrc = fsMod.readFileSync(`${REPO_ROOT}src/app/saveStorage.ts`, 'utf8');
  debugBridgeSrc = fsMod.readFileSync(`${REPO_ROOT}src/app/debugBridge.ts`, 'utf8');
});

/** The body of `function name(...) { ... }` (up to the next top-level closing brace). */
function fnBody(name: string): string {
  const start = mainSrc.indexOf(`function ${name}(`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  return mainSrc.slice(start, mainSrc.indexOf('\n}\n', start));
}

describe('input state: nothing stays stuck', () => {
  it('window blur forgets held keys and drops any drag, box-select or pan', () => {
    const at = mainSrc.indexOf("window.addEventListener('blur'");
    expect(at).toBeGreaterThan(0);
    const body = mainSrc.slice(at, mainSrc.indexOf('});', at));
    expect(body).toContain('keysPressed.clear()');
    expect(body).toContain('cancelPointerGestures(true)');
    const cancel = canvasPointerSrc.slice(
      canvasPointerSrc.indexOf('function cancelPointerGestures('),
      canvasPointerSrc.indexOf('\n}\n', canvasPointerSrc.indexOf('function cancelPointerGestures('))
    );
    for (const flag of ['isPlacingDrag = false', 'isBoxSelecting = false', 'currentCorridorPlan = null', 'isPanning = false']) {
      expect(cancel).toContain(flag);
    }
    expect(cancel).toContain('updatePreview()');
  });

  it('a cancelled or blurred minimap drag stops panning', () => {
    expect(canvasPointerSrc).toContain("minimapCanvas.addEventListener('pointercancel', endMinimapDrag);");
    const at = mainSrc.indexOf("window.addEventListener('blur'");
    expect(mainSrc.slice(at, mainSrc.indexOf('});', at))).toContain('canvasPointer.clearMinimapDrag()');
  });
});

describe('input state: held keys', () => {
  it('only camera / zoom / road-style keys act on auto-repeat; toggles fire once per press', () => {
    for (const k of ['w', 'A', 'ArrowUp', 'ArrowRight', 'q', 'E', '+', '-', '[', ']']) {
      expect(keyRepeatAllowed(k), k).toBe(true);
    }
    for (const k of [' ', 'Escape', 'Tab', 'r', 'x', '\\', '/', 'g', '0', '6', 'F', 'C']) {
      expect(keyRepeatAllowed(k), k).toBe(false);
    }
    const ctrlAt = mainSrc.indexOf('if ((e.metaKey || e.ctrlKey) && !e.altKey) {');
    const repeatAt = mainSrc.indexOf('if (e.repeat && !keyRepeatAllowed(e.key)) {');
    const spaceAt = mainSrc.indexOf("if (e.code === 'Space') {\n    e.preventDefault();\n    pressSpace();");
    const escAt = mainSrc.indexOf("if (e.key === 'Escape') {\n    const escAction");
    expect(ctrlAt).toBeGreaterThan(0);
    // after Ctrl/⌘ (undo/redo still repeat), before every toggle
    expect(repeatAt).toBeGreaterThan(ctrlAt);
    expect(spaceAt).toBeGreaterThan(repeatAt);
    expect(escAt).toBeGreaterThan(repeatAt);
  });

  it('a filtered repeat still marks its key held, so a key held across blur keeps panning on return', () => {
    const repeatAt = mainSrc.indexOf('if (e.repeat && !keyRepeatAllowed(e.key)) {');
    const branch = mainSrc.slice(repeatAt, mainSrc.indexOf('\n  }\n', repeatAt));
    expect(branch).toContain("if (e.code !== 'Space' && !focusOnControl) keysPressed.add(e.code);");
    // ...and still returns before any one-shot action
    expect(branch.trimEnd().endsWith('return;')).toBe(true);
  });
});

describe('input state: loading a world', () => {
  it('every world swap (dialog load, browser-save load, showcase) goes through one reset helper', () => {
    const reset = fnBody('resetUiForNewWorld');
    for (const line of [
      'selectedTile = null',
      'hoverTile = null',
      'previewTiles = []',
      'currentCorridorPlan = null',
      'selectedUnitIds.clear()',
      'followCam.stop()',
      // A dismissed raid banner from the old world must not hide the loaded world's raid.
      'hud.resetInvasionDismissal()',
      'hud.setSelectedSquadCount(0, state)',
    ]) {
      expect(reset, line).toContain(line);
    }
    const swaps: [string, string, string, string][] = [
      [mainSrc, 'replaceState: (nextState, presetUsed, mapLabel) => {', 'state = nextState;', 'resetUiForNewWorld();'],
      [saveStorageSrc, 'function loadWorldFromSlot(id: string): boolean {', 'deps.setState(next);', 'deps.resetUiForNewWorld();'],
      [debugBridgeSrc, 'loadShowcase: () => {', 'deps.setState(next);', 'deps.resetUiForNewWorld();'],
    ];
    for (const [src, entry, assign, resetCall] of swaps) {
      const at = src.indexOf(entry);
      expect(at, entry).toBeGreaterThan(0);
      const assignAt = src.indexOf(assign, at);
      expect(assignAt, assign).toBeGreaterThan(at);
      const next = src.slice(assignAt + assign.length).trimStart();
      expect(next.startsWith(resetCall), entry).toBe(true);
    }
  });
});

describe('input state: Photo Mode', () => {
  it('a left drag in Photo Mode pans instead of using the armed (and hidden) tool', () => {
    const at = canvasPointerSrc.indexOf("canvas.addEventListener('pointerdown'");
    const body = canvasPointerSrc.slice(at, canvasPointerSrc.indexOf('isPanning = true;', at));
    expect(body).toContain("(e.button === 0 && (activeTool === 'pan' || photoModeCtrl.isActive() || spacePan.held))");
  });
});

describe('input state: Space taps pause, Space held pans', () => {
  it('a tap (down then up, no drag) toggles pause on release', () => {
    const g = new SpacePanGesture();
    expect(g.held).toBe(false);
    g.down();
    expect(g.held).toBe(true);
    expect(g.up()).toBe(true);
    expect(g.held).toBe(false);
  });

  it('a hold that panned does not pause, and the next tap does again', () => {
    const g = new SpacePanGesture();
    g.down();
    g.notePan();
    expect(g.up()).toBe(false);
    g.down();
    expect(g.up()).toBe(true);
  });

  it('a pan without Space (right drag, Pan tool) is not remembered for a later tap', () => {
    const g = new SpacePanGesture();
    g.notePan();
    g.down();
    expect(g.up()).toBe(true);
  });

  it('a release with no press (Space went to a focused button) and a blur while held do nothing', () => {
    const g = new SpacePanGesture();
    expect(g.up()).toBe(false);
    g.down();
    g.cancel();
    expect(g.held).toBe(false);
    expect(g.up()).toBe(false);
  });

  it('main.ts pauses only from the keyup tap, notes Space drags, and forgets the press on blur', () => {
    const up = mainSrc.slice(mainSrc.indexOf("window.addEventListener('keyup'"));
    expect(up.slice(0, up.indexOf('\n});'))).toContain('if (spacePan.up()) setSpeed(simSpeed === 0 ? 1 : 0);');
    const down = canvasPointerSrc.slice(canvasPointerSrc.indexOf("canvas.addEventListener('pointerdown'"));
    const panAt = down.indexOf('isPanning = true;');
    expect(down.slice(panAt, down.indexOf('return;', panAt))).toContain('spacePan.notePan()');
    const blur = mainSrc.slice(mainSrc.indexOf("window.addEventListener('blur'"));
    expect(blur.slice(0, blur.indexOf('});'))).toContain('spacePan.cancel()');
    // The keydown never toggles pause itself any more.
    expect(mainSrc).not.toContain("if (e.code === 'Space') {\n    e.preventDefault();\n    setSpeed(");
  });
});

describe('input state: road-only modes stay on roads', () => {
  it('the Block Ring toggle only shapes Smart Road drags, so rail / highway keep end-snapping', () => {
    expect(fnBody('updatePreview')).toContain(
      "const effectiveBlockRing = dragBlockGrid || (forceBlockRing && activeTool === 'civ_road');"
    );
  });
});

describe('input state: tool changes during a drag', () => {
  it('switching tools mid-drag cancels the drag instead of committing it with the new tool', () => {
    const body = fnBody('selectTool');
    const cancelAt = body.indexOf('if (isPlacingDrag && tool !== activeTool) cancelPointerGestures(false);');
    expect(cancelAt).toBeGreaterThan(0);
    expect(cancelAt).toBeLessThan(body.indexOf('activeTool = tool;'));
  });
});
