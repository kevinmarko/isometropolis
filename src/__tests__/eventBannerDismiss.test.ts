/**
 * The city-event banner sits top-right and can be dismissed (x). Dismissing hides that event only; the set of
 * dismissed ids is cleared when the world is replaced (like the raid banner).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { eventBannerHtml } from '../ui/eventsView.ts';
import type { CityEvent } from '../types.ts';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
let hudSrc = '';
let cssSrc = '';
let modalsSrc = '';
beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
  hudSrc = fsMod.readFileSync(`${REPO_ROOT}src/ui/hud.ts`, 'utf8');
  cssSrc = fsMod.readFileSync(`${REPO_ROOT}src/style.css`, 'utf8');
  modalsSrc = fsMod.readFileSync(`${REPO_ROOT}src/ui/modals.ts`, 'utf8');
});

function ev(id: number, phase: CityEvent['phase'], title: string, x = 10, y = 12): CityEvent {
  return { id, civId: 1, kind: 'football_game', phase, title, x, y, issues: [] } as unknown as CityEvent;
}

describe('event banner dismiss', () => {
  it('banner contains a dismiss button with the event id', () => {
    const html = eventBannerHtml([ev(7, 'live', 'Derby day')], 1);
    expect(html).toContain('data-event-dismiss="7"');
    expect(html).toContain('aria-label="Dismiss"');
    expect(html).toContain('data-event-jump="10,12"');
  });

  it('does not nest the dismiss button inside the jump button', () => {
    const html = eventBannerHtml([ev(7, 'live', 'Derby day')], 1);
    const jumpOpen = html.indexOf('data-event-jump');
    const jumpClose = html.indexOf('</button>', jumpOpen);
    const dismissAt = html.indexOf('data-event-dismiss');
    expect(dismissAt).toBeGreaterThan(jumpClose);
  });

  it('a dismissed event is not shown but the next event is', () => {
    const events = [ev(7, 'live', 'Derby day'), ev(8, 'announced', 'Summer concert', 20, 22)];
    const html = eventBannerHtml(events, 1, new Set([7]));
    expect(html).not.toContain('Derby day');
    expect(html).toContain('Summer concert');
    expect(html).toContain('data-event-dismiss="8"');
    expect(html).not.toContain('more</span>');
  });

  it('+N more counts only undismissed events', () => {
    const events = [ev(1, 'live', 'A'), ev(2, 'egress', 'B'), ev(3, 'arriving', 'C'), ev(4, 'announced', 'D')];
    expect(eventBannerHtml(events, 1)).toContain('+3 more');
    expect(eventBannerHtml(events, 1, new Set([1, 4]))).toContain('+1 more');
  });

  it('is empty when every event is dismissed', () => {
    expect(eventBannerHtml([ev(1, 'live', 'A')], 1, new Set([1]))).toBe('');
  });

  it('host is anchored top-right', () => {
    const at = cssSrc.indexOf('.event-banner-host {');
    expect(at).toBeGreaterThanOrEqual(0);
    const block = cssSrc.slice(at, cssSrc.indexOf('}', at));
    expect(block).toMatch(/\bright:\s*\d+px/);
    expect(block).toContain('left: auto');
    expect(block).toContain('transform: none');
    expect(block).not.toContain('left: 50%');
  });

  it('dismissed ids clear when the world is replaced', () => {
    expect(hudSrc).toContain('dismissedEventIds');
    const at = hudSrc.indexOf('public resetInvasionDismissal(): void {');
    const body = hudSrc.slice(at, hudSrc.indexOf('\n  }\n', at));
    expect(body).toContain('this.dismissedEventIds.clear()');
    expect(body).toContain('this.eventBannerKey');
  });

  it('the HUD passes the dismissed set to the banner and a dismiss click never also centres the camera', () => {
    expect(hudSrc).toContain('eventBannerHtml(state.events, state.chosenCivId, this.dismissedEventIds)');
    expect(hudSrc).toContain('[data-event-dismiss]');
    expect(hudSrc).toContain('stopPropagation()');
    // modals.ts's document-level jump handler also steps aside for the dismiss control
    const at = modalsSrc.indexOf("'.event-banner-host [data-event-jump]'");
    expect(at).toBeGreaterThan(0);
    expect(modalsSrc.slice(at - 200, at + 500)).toContain('data-event-dismiss');
  });
});
