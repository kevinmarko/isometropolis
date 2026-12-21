/**
 * Browser test for the top bar's City / World / View menus and the guided tour that opens them.
 * Clicks the real buttons with the mouse (not element.click()), so light-dismiss, focus and the switch control behave
 * as they do for a player.
 *
 * Usage (dev server already running; agents use port 5190):
 *   node tools/hudMenusE2E.mjs                       # 1440x900 and 1280x800
 *   BASE_URL=http://127.0.0.1:5190/ node tools/hudMenusE2E.mjs
 * Screenshots go to captures/hud-menus/ (git-ignored). Exit code 1 if any check fails.
 *
 * Fallback coverage: Chromium has no native <input switch>, so the switch checks here run the switch polyfill. Native
 * popovers cannot be switched off in Chromium, so the popover polyfill path is NOT exercised here; its beforetoggle
 * event (which menuPlacement.ts uses) is checked against the polyfill source only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadPlaywright } from './captureLib.mjs';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:5190/';
const OUT = path.join('captures', 'hud-menus');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const { chromium } = await loadPlaywright();
const browser = await chromium.launch();

async function runAt(width, height) {
  const tag = `${width}x${height}`;
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE_URL, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__isoDebug, null, { timeout: 90000 });
  await page.evaluate(async () => {
    await window.__isoDebug.loadShowcase?.();
    window.__isoDebug.freezeTime?.(600);
  });
  // Close anything that opened on load (welcome dialog, tour) so the bar is clickable.
  await page.evaluate(() => {
    document.querySelector('[data-tour="skip"]')?.click();
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
  });
  await page.waitForTimeout(1500);

  const isOpen = (id) =>
    page.evaluate((id) => {
      const el = document.getElementById(id);
      return !!el && (el.matches(':popover-open') || el.classList.contains(':popover-open'));
    }, id);
  const rect = (sel) =>
    page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    }, sel);
  const inside = (r) => r && r.left >= 0 && r.top >= 0 && r.right <= width + 0.5 && r.bottom <= height + 0.5;

  // 1. Each menu opens under its own button, inside the window; opening the next closes the last.
  const spots = [];
  let previous = null;
  for (const name of ['city', 'world', 'view']) {
    await page.click(`#btn-menu-${name}`);
    await page.waitForTimeout(250);
    const open = await isOpen(`menu-${name}`);
    const b = await rect(`#btn-menu-${name}`);
    const m = await rect(`#menu-${name}`);
    check(`[${tag}] ${name} menu opens on click`, open);
    const aligned = b && m && (Math.abs(m.right - b.right) <= 2 || Math.abs(width - m.right - 8) <= 2);
    check(
      `[${tag}] ${name} menu sits under its own button`,
      !!aligned && Math.abs(m.top - (b.bottom + 6)) <= 2,
      b && m ? `button right ${b.right.toFixed(0)}, menu right ${m.right.toFixed(0)}, top ${m.top.toFixed(0)}` : 'missing'
    );
    check(`[${tag}] ${name} menu stays inside the window`, inside(m));
    spots.push(m?.right ?? 0);
    if (previous) check(`[${tag}] opening ${name} closes ${previous}`, !(await isOpen(`menu-${previous}`)));
    if (width === 1440) await page.screenshot({ path: path.join(OUT, `${tag}_${name}.png`) });
    previous = name;
  }
  check(`[${tag}] the three menus open at different spots`, new Set(spots.map((r) => Math.round(r))).size === 3);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(`[${tag}] Escape closes the open menu`, !(await isOpen('menu-view')));

  // 2. A switch inside the View menu (switch polyfill in Chromium) toggles and the menu stays open.
  await page.click('#btn-menu-view');
  await page.waitForTimeout(250);
  const switchNative = await page.evaluate(() => 'switch' in HTMLInputElement.prototype);
  const before = await page.evaluate(() => document.getElementById('cycle-switch')?.checked);
  await page.click('label[for="cycle-switch"]');
  await page.waitForTimeout(250);
  const after = await page.evaluate(() => document.getElementById('cycle-switch')?.checked);
  check(`[${tag}] Day Cycle switch toggles inside the View menu`, before !== after, switchNative ? 'native switch' : 'switch polyfill');
  check(`[${tag}] the View menu stays open after using a switch`, await isOpen('menu-view'));
  await page.click('label[for="cycle-switch"]'); // put it back
  await page.waitForTimeout(150);

  // 3. Sky and Audio opens beside the View menu without covering it.
  await page.click('#btn-atmosphere');
  await page.waitForTimeout(300);
  const atmoOpen = await isOpen('atmosphere-popover');
  const atmo = await rect('#atmosphere-popover');
  const view = await rect('#menu-view');
  check(`[${tag}] Sky and Audio opens from the View menu`, atmoOpen);
  check(
    `[${tag}] Sky and Audio sits left of the View menu`,
    !!atmo && !!view && atmo.right <= view.left + 1 && inside(atmo),
    atmo && view ? `panel right ${atmo.right.toFixed(0)}, menu left ${view.left.toFixed(0)}` : 'missing'
  );
  if (width === 1440) await page.screenshot({ path: path.join(OUT, `${tag}_sky_audio.png`) });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // 4. A real menu item: City > City Hall opens its dialog.
  await page.click('#btn-menu-city');
  await page.waitForTimeout(250);
  await page.click('#btn-city-hall');
  await page.waitForTimeout(600);
  const dialogOpen = await page.evaluate(() => !!document.querySelector('dialog[open]'));
  check(`[${tag}] City > City Hall opens the City Hall window`, dialogOpen);
  await page.evaluate(() => {
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
  });
  await page.waitForTimeout(200);

  // 5. The tour opens the View menu for the steps whose buttons live there, then closes it again.
  await page.evaluate(() => window.__isoDebug.ux.startTour());
  await page.waitForTimeout(600);
  const seen = {};
  for (let i = 0; i < 12; i++) {
    const s = await page.evaluate(() => {
      const a = document.querySelector('.ux-tour-anchor');
      const r = a?.getBoundingClientRect();
      const vis = !!r && r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      const open = [...document.querySelectorAll('.top-menu[popover]')]
        .filter((m) => m.matches(':popover-open') || m.classList.contains(':popover-open'))
        .map((m) => m.id);
      return { anchor: a ? `#${a.id}` : null, vis, open, last: document.querySelector('[data-tour="next"]')?.textContent === 'Finish' };
    });
    if (s.anchor) seen[s.anchor] = s;
    if (s.last) break;
    await page.click('[data-tour="next"]');
    await page.waitForTimeout(500);
  }
  for (const id of ['#btn-follow-cam', '#ux-time-slider']) {
    const s = seen[id];
    check(`[${tag}] tour step for ${id} shows it, with the View menu open`, !!s && s.vis && s.open.includes('menu-view'), s ? JSON.stringify(s.open) : 'step not reached');
  }
  const overlays = seen['#overlay-toolbar'];
  check(`[${tag}] the tour closes the View menu it opened once the step moves on`, !!overlays && !overlays.open.includes('menu-view'));
  await page.click('[data-tour="next"]'); // Finish
  await page.waitForTimeout(400);
  const anyOpen = await page.evaluate(() => [...document.querySelectorAll('.top-menu[popover]')].some((m) => m.matches(':popover-open')));
  check(`[${tag}] no menu is left open after the tour`, !anyOpen);

  check(`[${tag}] no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();
}

try {
  await runAt(1440, 900);
  await runAt(1280, 800);
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
