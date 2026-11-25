// Headless capture of the live game for art review.
// Usage: node tools/capture.mjs <outDir> [label]   (dev server must be on http://127.0.0.1:5189/)
// Env: SHOTS="name:x,y,zoom,dayTime,rot;..." to override bookmarks; PLAYWRIGHT_PATH to pick a Playwright install.
import fs from 'node:fs';
import path from 'node:path';
import { openCapture, parseShots } from './captureLib.mjs';

const outDir = process.argv[2] || 'captures';
const label = process.argv[3] || 'shot';
fs.mkdirSync(outDir, { recursive: true });

const shots = parseShots();
const cap = await openCapture();
for (const s of shots) {
  const file = path.join(outDir, `${label}_${s.name}.png`);
  const done = await cap.shoot(s, file);
  console.log(done ? file : `FAILED ${file}`);
}
console.log('stats3D', JSON.stringify(await cap.stats()));
if (cap.errors.length) console.log('ERRORS:\n' + cap.errors.slice(0, 20).join('\n'));
await cap.close();
