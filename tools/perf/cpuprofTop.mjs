// Summarise a V8 .cpuprofile (from `node --cpu-prof`): top functions by self time and the hottest source lines,
// or, with --incl <function>, the inclusive time of everything called under that function.
//
//   node tools/perf/cpuprofTop.mjs <file.cpuprofile> [--top 30] [--incl buildVegetationChunk]
//
// Line numbers are of the code V8 ran. Under vite-node that is the transformed module (types stripped), so they
// are close to, not equal to, the .ts lines: find the function by name. V8 also charges an inlined callee's time
// to the caller, so a small "self" time can hide inside a bigger function. Read --incl before trusting "self".
// Used by the /perf-profile skill.
import fs from 'node:fs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--') && a.endsWith('.cpuprofile'));
if (!file) {
  console.error('usage: node tools/perf/cpuprofTop.mjs <file.cpuprofile> [--top N] [--incl fnName]');
  process.exit(2);
}
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : d;
};
const TOP = Number(opt('top', 30));
const INCL = opt('incl', null);

const p = JSON.parse(fs.readFileSync(file, 'utf8'));
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const short = (url) => url.split('/').slice(-2).join('/');
const label = (cf) => `${cf.functionName || '(anon)'}  ${short(cf.url)}:${cf.lineNumber + 1}`;

if (INCL) {
  const parent = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const incl = new Map();
  let rootMs = 0;
  p.samples.forEach((id, i) => {
    const d = p.timeDeltas[i] / 1000;
    const path = [];
    for (let cur = id; cur !== undefined; cur = parent.get(cur)) path.push(byId.get(cur).callFrame.functionName);
    const ri = path.indexOf(INCL);
    if (ri < 0) return;
    rootMs += d;
    for (const fn of new Set(path.slice(0, ri))) incl.set(fn || '(anon)', (incl.get(fn || '(anon)') ?? 0) + d);
  });
  console.log(`${INCL}: ${rootMs.toFixed(0)} ms inclusive. Callees (inclusive, share of ${INCL}):`);
  [...incl].sort((a, b) => b[1] - a[1]).slice(0, TOP)
    .forEach(([k, v]) => console.log(v.toFixed(0).padStart(7), `${((100 * v) / rootMs).toFixed(1)}%`.padStart(6), k));
  process.exit(0);
}

const self = new Map();
let total = 0;
p.samples.forEach((id, i) => {
  const d = p.timeDeltas[i] / 1000;
  total += d;
  const k = label(byId.get(id).callFrame);
  self.set(k, (self.get(k) ?? 0) + d);
});
console.log(`total sampled ${total.toFixed(0)} ms. Self time:`);
[...self].sort((a, b) => b[1] - a[1]).slice(0, TOP)
  .forEach(([k, v]) => console.log(v.toFixed(0).padStart(7), `${((100 * v) / total).toFixed(1)}%`.padStart(6), k));

const lines = new Map();
for (const n of p.nodes) {
  for (const pt of n.positionTicks ?? []) {
    const k = `${n.callFrame.functionName || '(anon)'} ${short(n.callFrame.url)}:${pt.line}`;
    lines.set(k, (lines.get(k) ?? 0) + pt.ticks);
  }
}
console.log('\nHottest lines (sample ticks):');
[...lines].sort((a, b) => b[1] - a[1]).slice(0, Math.min(TOP, 20)).forEach(([k, v]) => console.log(String(v).padStart(7), k));
