import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

const ALLOWED_REQS = new Set(['R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'CORE', 'BASELINE']);

export function parseCliArgs(argv = process.argv.slice(2)) {
  const opts = {
    tier: 'all',
    req: null,
    baselineOnly: false,
    headed: false,
    out: null,
    url: null,
    json: null,
    filter: null,
    verbose: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--baseline-only') {
      opts.baselineOnly = true;
    } else if (arg === '--headed') {
      opts.headed = true;
    } else if (arg === '--verbose' || arg === '-v') {
      opts.verbose = true;
    } else if (arg.startsWith('--tier=')) {
      opts.tier = arg.slice('--tier='.length).trim().toLowerCase();
    } else if (arg === '--tier' && argv[i + 1]) {
      opts.tier = argv[++i].trim().toLowerCase();
    } else if (arg.startsWith('--req=')) {
      opts.req = arg.slice('--req='.length).trim();
    } else if (arg === '--req' && argv[i + 1]) {
      opts.req = argv[++i].trim();
    } else if (arg.startsWith('--out=')) {
      opts.out = arg.slice('--out='.length).trim();
    } else if (arg === '--out' && argv[i + 1]) {
      opts.out = argv[++i].trim();
    } else if (arg.startsWith('--url=')) {
      opts.url = arg.slice('--url='.length).trim();
    } else if (arg === '--url' && argv[i + 1]) {
      opts.url = argv[++i].trim();
    } else if (arg.startsWith('--json=')) {
      opts.json = arg.slice('--json='.length).trim();
    } else if (arg === '--json' && argv[i + 1]) {
      opts.json = argv[++i].trim();
    } else if (arg.startsWith('--filter=')) {
      opts.filter = arg.slice('--filter='.length).trim();
    } else if (arg === '--filter' && argv[i + 1]) {
      opts.filter = argv[++i].trim();
    }
  }

  if (opts.req !== null) {
    const reqUpper = opts.req.toUpperCase();
    if (!ALLOWED_REQS.has(reqUpper)) {
      throw new Error(`Invalid --req="${opts.req}". Expected R2, R3, R4, R5, R6, R7, core, or baseline.`);
    }
    if (reqUpper === 'BASELINE') {
      opts.baselineOnly = true;
      opts.req = null;
    }
  }
  return opts;
}

export function createRegistry() {
  const tests = [];
  const ids = new Set();

  function add(spec) {
    if (!spec || !spec.id || !spec.tier || !spec.feature || !spec.req || !spec.title || typeof spec.fn !== 'function') {
      throw new Error(`Invalid test spec: ${JSON.stringify(spec)}`);
    }
    if (ids.has(spec.id)) {
      throw new Error(`Duplicate test ID registered: ${spec.id}`);
    }
    ids.add(spec.id);
    tests.push({
      id: spec.id,
      tier: Number(spec.tier),
      feature: spec.feature,
      req: spec.req,
      baseline: Boolean(spec.baseline),
      title: spec.title,
      fn: spec.fn,
    });
  }

  return { add, tests };
}

export function filterTests(tests, opts = {}) {
  const tierNum = opts.tier && opts.tier !== 'all' ? Number(opts.tier) : null;
  const reqNorm = opts.req ? opts.req.toUpperCase() : null;
  const filterNorm = opts.filter ? opts.filter.toLowerCase() : null;

  return tests.filter((t) => {
    if (tierNum !== null && t.tier !== tierNum) return false;
    if (opts.baselineOnly && !t.baseline) return false;
    if (reqNorm) {
      if (reqNorm === 'CORE') {
        if (t.req.toUpperCase() !== 'CORE') return false;
      } else if (t.req.toUpperCase() !== reqNorm) {
        return false;
      }
    }
    if (filterNorm) {
      const hay = `${t.id} ${t.feature} ${t.req} ${t.title}`.toLowerCase();
      if (!hay.includes(filterNorm)) return false;
    }
    return true;
  });
}

export async function runSuite(tests, opts = {}) {
  const results = [];
  for (const t of tests) {
    const t0 = performance.now();
    let status = 'PASS';
    let diagnostic = null;
    let meta = null;
    try {
      const ret = await t.fn(opts);
      if (ret && typeof ret === 'object') meta = ret;
    } catch (err) {
      status = 'FAIL';
      diagnostic = err instanceof Error ? err.message : String(err);
    }
    const durationMs = Math.round((performance.now() - t0) * 100) / 100;
    results.push({
      id: t.id,
      tier: t.tier,
      feature: t.feature,
      req: t.req,
      baseline: t.baseline,
      title: t.title,
      status,
      durationMs,
      diagnostic,
      meta,
    });
    if (opts.onResult) {
      opts.onResult(results[results.length - 1]);
    }
  }
  return results;
}

export function summarizeResults(results) {
  const byTier = {};
  const byReq = {};
  let passed = 0;
  let failed = 0;
  let totalMs = 0;

  for (const r of results) {
    totalMs += r.durationMs;
    if (r.status === 'PASS') passed++;
    else failed++;

    const tk = `Tier ${r.tier}`;
    if (!byTier[tk]) byTier[tk] = { total: 0, passed: 0, failed: 0 };
    byTier[tk].total++;
    if (r.status === 'PASS') byTier[tk].passed++;
    else byTier[tk].failed++;

    const rk = r.req;
    if (!byReq[rk]) byReq[rk] = { total: 0, passed: 0, failed: 0 };
    byReq[rk].total++;
    if (r.status === 'PASS') byReq[rk].passed++;
    else byReq[rk].failed++;
  }

  return {
    total: results.length,
    passed,
    failed,
    durationMs: Math.round(totalMs * 100) / 100,
    byTier,
    byReq,
  };
}

export function printSummary(report, opts = {}) {
  const { summary, results } = report;
  console.log('\n============================================================');
  console.log(`Isometropolis E2E Suite — Total: ${summary.total} | PASS: ${summary.passed} | FAIL: ${summary.failed} (${summary.durationMs.toFixed(1)} ms)`);
  console.log('------------------------------------------------------------');
  console.log('By Tier:');
  for (const [k, v] of Object.entries(summary.byTier)) {
    console.log(`  ${k.padEnd(10)} ${String(v.passed).padStart(3)}/${String(v.total).padEnd(3)} PASS  (${v.failed} FAIL)`);
  }
  console.log('By Requirement:');
  for (const [k, v] of Object.entries(summary.byReq)) {
    console.log(`  ${k.padEnd(10)} ${String(v.passed).padStart(3)}/${String(v.total).padEnd(3)} PASS  (${v.failed} FAIL)`);
  }

  const failures = results.filter((r) => r.status === 'FAIL');
  if (failures.length > 0) {
    console.log('------------------------------------------------------------');
    console.log(`Failures (${failures.length}):`);
    for (const f of failures) {
      const msg = (f.diagnostic || 'Unknown error').split('\n')[0];
      console.log(`  [FAIL] ${f.id} (${f.feature} / ${f.req}): ${f.title}`);
      console.log(`         -> ${msg}`);
    }
  }
  if (opts.verbose) {
    const passes = results.filter((r) => r.status === 'PASS');
    console.log('------------------------------------------------------------');
    console.log(`Passes (${passes.length}):`);
    for (const p of passes) {
      console.log(`  [PASS] ${p.id} (${p.durationMs}ms): ${p.title}`);
    }
  }
  console.log('============================================================\n');
}

export function writeJsonReport(reportPath, report) {
  if (!reportPath) return;
  const resolved = path.resolve(reportPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(report, null, 2), 'utf8');
}
