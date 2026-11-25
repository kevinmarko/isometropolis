// Headless capture of the live game for art review.
// Usage: node tools/capture.mjs <outDir> [label]   (dev server must be on http://127.0.0.1:5189/)
// Env: SHOTS="name:x,y,zoom,dayTime,rot;..." to override bookmarks.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const PW = process.env.PLAYWRIGHT_PATH || '/Users/kevinlee/.npm/_npx/e41f203b7505f1fb/node_modules/playwright';
const { chromium } = require(PW);

const outDir = process.argv[2] || 'captures';
const label = process.argv[3] || 'shot';
fs.mkdirSync(outDir, { recursive: true });

const DEFAULT = 'coast:116,126,1.2,0.38,0;downtown:120,120,1.65,0.38,0;bridges:132,120,1.15,0.38,0;closeup:118,125,2.6,0.40,0;people:116,126,2.75,0.40,0;wide:128,124,0.55,0.38,0;night:116,124,1.5,0.92,0';
const shots = (process.env.SHOTS || DEFAULT).split(';').filter(Boolean).map((s) => {
  const [name, rest] = s.split(':');
  const [x, y, zoom, day, rot] = rest.split(',').map(Number);
  return { name, x, y, zoom, day, rot: rot || 0 };
});

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://127.0.0.1:5189/', { waitUntil: 'domcontentloaded', timeout: 180000 });

// Concurrent edits trigger Vite full reloads that reset the camera; re-init and retry when that happens.
async function ensureInit() {
  await page.waitForFunction(() => !!window.__isoDebug, null, { timeout: 180000 });
  const ok = await page.evaluate(() => window.__capInit === true).catch(() => false);
  if (ok) return;
  await page.evaluate(() => { const d = window.__isoDebug; d.setRenderer3D(true); d.loadShowcase(); d.shotMode(true); window.__capInit = true; });
}
for (const s of shots) {
  const file = path.join(outDir, `${label}_${s.name}.png`);
  let done = false;
  for (let attempt = 0; attempt < 4 && !done; attempt++) {
    try {
      await ensureInit();
      await page.evaluate((s) => {
        const d = window.__isoDebug;
        d.cam.rotation = s.rot;
        d.focusTile(s.x, s.y, s.zoom);
        d.setDayTime(s.day);
        d.shotMode(true);
        window.__capShot = s.name;
      }, s);
      await page.waitForTimeout(3500); // let time-sliced chunk rebuilds finish
      const still = await page.evaluate((n) => window.__capInit === true && window.__capShot === n, s.name);
      if (!still) continue; // page reloaded while settling
      await page.screenshot({ path: file });
      const after = await page.evaluate((n) => window.__capInit === true && window.__capShot === n, s.name);
      if (after) done = true;
    } catch {
      await page.waitForTimeout(1500); // navigation in progress
    }
  }
  console.log(done ? file : `FAILED ${file}`);
}
const stats = await page.evaluate(() => window.__isoDebug.stats3D());
console.log('stats3D', JSON.stringify(stats));
if (errors.length) console.log('ERRORS:\n' + errors.slice(0, 20).join('\n'));
await browser.close();
