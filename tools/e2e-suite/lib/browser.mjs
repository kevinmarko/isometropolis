import { createRequire } from 'node:module';
import fs from 'node:fs';
import { attachErrorListeners } from './pageHelpers.mjs';

const require = createRequire(import.meta.url);
const FALLBACK_PW_PATH = '/Users/kevinlee/Booking Flash/node_modules/playwright';

export function loadPlaywright() {
  const explicit = process.env.PLAYWRIGHT_PATH;
  const candidates = [
    explicit,
    'playwright',
    fs.existsSync(FALLBACK_PW_PATH) ? FALLBACK_PW_PATH : null,
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      const pw = require(candidate);
      if (pw && pw.chromium) {
        return pw;
      }
    } catch {
      // try next candidate
    }
  }
  throw new Error(
    'Playwright not found. Set PLAYWRIGHT_PATH or ensure /Users/kevinlee/Booking Flash/node_modules/playwright exists.'
  );
}

export async function launchBrowser(opts = {}) {
  const pw = loadPlaywright();
  const headed = Boolean(opts.headed);
  const isMac = process.platform === 'darwin';

  if (isMac) {
    try {
      return await pw.chromium.launch({
        channel: 'chrome',
        headless: !headed,
        args: ['--use-gl=angle', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
      });
    } catch {
      // Fall back to bundled Chromium with SwiftShader
    }
  }

  return await pw.chromium.launch({
    headless: !headed,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
}

export async function createIsolatedContext(browser) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const errors = attachErrorListeners(page);
  return { context, page, errors };
}
