/**
 * Input state machine regressions from the UI/input review (docs/reviews/ui-input-review.md).
 *
 * main.ts runs at import time against the real DOM, so these check the pure rules it calls and, where a fix is only
 * wiring, the wiring itself in the source.
 */
import { beforeAll, describe, expect, it } from 'vitest';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
let mainSrc = '';
beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
  mainSrc = fsMod.readFileSync(`${REPO_ROOT}src/main.ts`, 'utf8');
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
    const cancel = fnBody('cancelPointerGestures');
    for (const flag of ['isPlacingDrag = false', 'isBoxSelecting = false', 'currentCorridorPlan = null', 'isPanning = false']) {
      expect(cancel).toContain(flag);
    }
    expect(cancel).toContain('updatePreview()');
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
