// Screenshot the right-hand dock (Problems / Layers / Inspect tabs) for review.
//
// Usage:
//   node tools/hudShots.mjs --url http://localhost:5190 --out captures/hud/<label> \
//        [--tab problems|layers|inspect|all] [--overlay services] [--settle 3500]
//
// Writes, per tab: dock_<tab>.png (element shot of .right-dock) and full_<tab>.png (whole 1440x900 window).
// Start the dev server yourself first (agents use port 5190; 5189 is the player's). Exits non-zero if the page
// does not load, window.__isoDebug is missing, or a tab button is not found.
// Unlike tools/captureLib.mjs openCapture, this does not turn on shotMode (which hides HUD chrome): the HUD is the
// subject here. It reuses loadPlaywright() for the browser launch flags.
import fs from 'node:fs';
import path from 'node:path';
import { loadPlaywright, VIEWPORT } from './captureLib.mjs';

const TABS = ['problems', 'layers', 'inspect'];

const USAGE = `Usage: node tools/hudShots.mjs --url <game url> --out <dir> [--tab problems|layers|inspect|all] [--overlay <name>] [--settle <ms>]
  --url      game URL (default http://localhost:5190)
  --out      output directory (required)
  --tab      tab to capture, or "all" (default all)
  --overlay  overlay button to click first, e.g. services, traffic, none
  --settle   ms to wait after loading the showcase (default 3500)`;

function parseArgs(argv) {
  const o = { url: 'http://localhost:5190', out: null, tab: 'all', overlay: null, settle: 3500, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--url') o.url = next();
    else if (a === '--out') o.out = next();
    else if (a === '--tab') o.tab = next();
    else if (a === '--overlay') o.overlay = next();
    else if (a === '--settle') o.settle = Number(next());
    else {
      console.error(`Unknown argument: ${a}`);
      o.help = true;
      o.bad = true;
    }
  }
  return o;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help || !opts.out) {
  console.error(USAGE);
  const asked = process.argv.includes('--help') || process.argv.includes('-h');
  process.exit(asked && !opts.bad ? 0 : 1);
}
if (opts.tab !== 'all' && !TABS.includes(opts.tab)) {
  console.error(`Bad --tab "${opts.tab}"\n${USAGE}`);
  process.exit(1);
}
if (!Number.isFinite(opts.settle) || opts.settle < 0) {
  console.error(`Bad --settle\n${USAGE}`);
  process.exit(1);
}

const tabs = opts.tab === 'all' ? TABS : [opts.tab];
fs.mkdirSync(opts.out, { recursive: true });

const { chromium, launchOptions } = loadPlaywright();
const browser = await chromium.launch(launchOptions);
const errors = [];
let code = 0;
try {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto(opts.url, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => !!window.__isoDebug, null, { timeout: 60000 }).catch(() => {});
  const hasDebug = await page.evaluate(() => !!window.__isoDebug);
  if (!hasDebug) throw new Error('window.__isoDebug is missing (is this a localhost dev build?)');

  await page.evaluate(async () => {
    const d = window.__isoDebug;
    if (typeof d.setRenderer3D === 'function') d.setRenderer3D(true);
    await d.loadShowcase();
  });
  await page.waitForTimeout(opts.settle);
  await page
    .waitForFunction(() => (window.__isoDebug.stats3D?.()?.pendingChunks ?? 0) === 0, null, { timeout: 60000, polling: 250 })
    .catch(() => {});

  if (opts.overlay) {
    // Programmatic click: the Layers pane may not be visible, and Playwright refuses hidden elements.
    const clicked = await page.evaluate((name) => {
      const b = document.querySelector(`#overlay-toolbar button[data-overlay="${name}"]`);
      if (!b) return false;
      b.click();
      return true;
    }, opts.overlay);
    if (!clicked) throw new Error(`overlay button not found: #overlay-toolbar button[data-overlay="${opts.overlay}"]`);
    await page.waitForTimeout(600);
  }

  for (const tab of tabs) {
    const sel = `#dock-tab-${tab}`;
    const found = await page.evaluate((s) => {
      const b = document.querySelector(s);
      if (!b) return false;
      b.click();
      return true;
    }, sel);
    if (!found) throw new Error(`tab button not found: ${sel}`);
    await page.waitForTimeout(600);

    const dock = await page.$('.right-dock');
    if (!dock) throw new Error('.right-dock not found');
    const dockFile = path.join(opts.out, `dock_${tab}.png`);
    await dock.screenshot({ path: dockFile });
    console.log(dockFile);
    const fullFile = path.join(opts.out, `full_${tab}.png`);
    await page.screenshot({ path: fullFile });
    console.log(fullFile);
  }
} catch (e) {
  console.error(`hudShots failed: ${e && e.message ? e.message : e}`);
  code = 1;
} finally {
  await browser.close();
}

if (errors.length) {
  console.log(`\nPage console errors (${errors.length}):`);
  for (const e of errors) console.log(`  ${e}`);
}
process.exit(code);
