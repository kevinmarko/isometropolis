// Self time (ms) by function, counting only samples taken under a named root function in a V8 .cpuprofile.
// cpuprofTop.mjs's plain "self time" mixes every phase of a run (the per-frame step and the macro tick, say); this
// answers "what is the macro tick itself made of?" without the frames diluting it.
//
//   node tools/perf/cpuprofSubtree.mjs <file.cpuprofile> <rootFunctionName> [topN=30]
//   node tools/perf/cpuprofSubtree.mjs captures/perf/x.cpuprofile stepWorldTick 25
//
// Line numbers are of the code V8 ran (vite-node's transformed module): find functions by name. Used by the
// /perf-profile skill.
import fs from 'node:fs';

const [file, root, topArg] = process.argv.slice(2);
if (!file || !root) {
  console.error('usage: node tools/perf/cpuprofSubtree.mjs <file.cpuprofile> <rootFunctionName> [topN]');
  process.exit(2);
}
const TOP = Number(topArg ?? 30);
const p = JSON.parse(fs.readFileSync(file, 'utf8'));
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const selfByNode = new Map();
for (let i = 0; i < p.samples.length; i++) {
  selfByNode.set(p.samples[i], (selfByNode.get(p.samples[i]) ?? 0) + p.timeDeltas[i] / 1000);
}
const agg = new Map();
let total = 0;
function walk(n, inside) {
  const now = inside || n.callFrame.functionName === root;
  if (now) {
    const cf = n.callFrame;
    const key = `${cf.functionName || '(anon)'}  ${cf.url.split('/').slice(-2).join('/')}:${cf.lineNumber + 1}`;
    const s = selfByNode.get(n.id) ?? 0;
    agg.set(key, (agg.get(key) ?? 0) + s);
    total += s;
  }
  for (const c of n.children ?? []) walk(byId.get(c), now);
}
walk(p.nodes[0], false);
console.log(`under ${root}: ${total.toFixed(0)} ms of self time`);
for (const [k, v] of [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP)) {
  console.log(`${v.toFixed(0).padStart(7)} ${((v / total) * 100).toFixed(1).padStart(5)}%  ${k}`);
}
