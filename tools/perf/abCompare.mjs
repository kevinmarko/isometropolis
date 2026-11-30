// A/B the whole-map chunk build: the working tree against a base ref (default origin/main), interleaved runs,
// median per step, and whether the output hash matches.
//
//   node tools/perf/abCompare.mjs [--base origin/main] [--runs 2] [--passes 3]
//
// Each run builds the map `passes` times in one process; pass 0 (JIT warm-up) is dropped. Runs alternate
// base, head, base, head... so a busy machine hurts both sides alike. Differences under ~5% are noise on a
// shared VM: rerun with more --runs before believing them. The base is a temporary `git worktree` (removed at
// the end) with node_modules symlinked and this repo's tools/perf/chunkBuildBench.ts copied into its git-ignored
// captures/ dir, so bases older than the bench work too. Used by the /perf-profile skill.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : d;
};
const BASE = opt('base', 'origin/main');
const RUNS = Number(opt('runs', 2));
const PASSES = Number(opt('passes', 3));

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const baseSha = git('rev-parse', '--verify', `${BASE}^{commit}`);
const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'iso-ab-base-'));
console.log(`base ${BASE} = ${baseSha.slice(0, 10)}  (worktree ${wt})`);
git('worktree', 'add', '--detach', '-q', wt, baseSha);

function runBench(cwd, benchRel) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vite-node/vite-node.mjs'), benchRel], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, PASSES: String(PASSES) },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`bench failed in ${cwd}:\n${r.stderr || r.stdout}`);
  return r.stdout
    .split('\n')
    .filter((l) => l.startsWith('BENCH '))
    .map((l) => JSON.parse(l.slice(6)))
    .filter((rec) => rec.pass > 0);
}

const results = { base: [], head: [] };
try {
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(wt, 'node_modules'));
  fs.mkdirSync(path.join(wt, 'captures/perf-ab'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'tools/perf/chunkBuildBench.ts'), path.join(wt, 'captures/perf-ab/chunkBuildBench.ts'));
  for (let r = 0; r < RUNS; r++) {
    process.stdout.write(`run ${r + 1}/${RUNS}: base... `);
    results.base.push(...runBench(wt, 'captures/perf-ab/chunkBuildBench.ts'));
    process.stdout.write('head... ');
    results.head.push(...runBench(ROOT, 'tools/perf/chunkBuildBench.ts'));
    console.log('done');
  }
} finally {
  try {
    git('worktree', 'remove', '--force', wt);
  } catch (e) {
    console.error(`could not remove worktree ${wt}: ${e.message}`);
  }
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const keys = Object.keys(results.head[0]).filter((k) => k.endsWith('Ms'));
console.log(`\n${'step'.padEnd(14)}${'base ms'.padStart(10)}${'head ms'.padStart(10)}${'change'.padStart(9)}   (median of ${results.head.length} passes each)`);
for (const k of keys) {
  const b = median(results.base.map((r) => r[k]));
  const h = median(results.head.map((r) => r[k]));
  const ch = b > 0 ? `${(((h - b) / b) * 100).toFixed(1)}%` : 'n/a';
  console.log(`${k.replace(/Ms$/, '').padEnd(14)}${b.toFixed(0).padStart(10)}${h.toFixed(0).padStart(10)}${ch.padStart(9)}`);
}
const hb = [...new Set(results.base.map((r) => r.hash))];
const hh = [...new Set(results.head.map((r) => r.hash))];
const vb = results.base[0].verts, vh = results.head[0].verts;
console.log(`\nvertices      base ${vb.toLocaleString()}  head ${vh.toLocaleString()}  (${(((vh - vb) / vb) * 100).toFixed(2)}%)`);
console.log(`output hash   base ${hb.join(',')}  head ${hh.join(',')}  -> ${hb.join() === hh.join() ? 'IDENTICAL' : 'DIFFERENT'}`);
if (hb.length > 1 || hh.length > 1) console.log('WARNING: hash differs between passes of one side: the build is not deterministic.');
