/**
 * Unified Opaque-Box E2E Runner (Tiers 1–4) for Isometropolis AD5 Variety & ToD/Night Lighting.
 *
 * Usage:
 *   node tools/e2e-ad5-lighting/run_e2e.mjs [--baseline-only] [--mode=all|headless|visual] [--out=<dir>]
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);

let baselineOnly = false;
let mode = 'all';
let outDir = '';

for (const a of args) {
  if (a === '--baseline-only') baselineOnly = true;
  else if (a.startsWith('--mode=')) mode = a.slice('--mode='.length);
  else if (a.startsWith('--out=')) outDir = a.slice('--out='.length);
}

function runStep(label, cmd, cmdArgs) {
  console.log(`\n>>> ${label}: ${cmd} ${cmdArgs.join(' ')}`);
  const res = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit' });
  const ok = res.status === 0;
  console.log(`<<< ${label}: ${ok ? 'PASS' : `FAIL (exit ${res.status})`}`);
  return ok;
}

const steps = [];

// 1. TypeScript check for E2E suite
steps.push({
  name: 'TypeScript E2E check',
  ok: runStep('tsc', 'npx', ['tsc', '-p', 'tools/e2e-ad5-lighting/tsconfig.json', '--noEmit']),
});

// 2. Vitest Tiers 1-3 headless suite
if (mode === 'all' || mode === 'headless') {
  const vitestArgs = ['run', '--config', 'tools/e2e-ad5-lighting/vitest.e2e.config.ts'];
  if (baselineOnly) {
    vitestArgs.push('-t', '\\[BASELINE\\]');
  }
  steps.push({
    name: baselineOnly ? 'Vitest Tiers 1-3 [BASELINE]' : 'Vitest Tiers 1-3 [ALL]',
    ok: runStep('vitest', './node_modules/.bin/vitest', vitestArgs),
  });
}

// 3. Tier 4 Playwright + Chrome Metal ANGLE visual & programmatic verification
if (mode === 'all' || mode === 'visual') {
  const visArgs = ['tools/e2e-ad5-lighting/visual_verify.mjs'];
  if (baselineOnly) visArgs.push('--baseline-only');
  if (outDir) visArgs.push('--out', outDir);
  steps.push({
    name: baselineOnly ? 'Tier 4 WebGL Visual [BASELINE]' : 'Tier 4 WebGL Visual [ALL]',
    ok: runStep('visual_verify', 'node', visArgs),
  });
}

console.log('\n=== E2E Run Summary ===');
let allOk = true;
for (const s of steps) {
  console.log(`- ${s.name}: ${s.ok ? 'PASS' : 'FAIL'}`);
  if (!s.ok) allOk = false;
}

process.exit(allOk ? 0 : 1);
