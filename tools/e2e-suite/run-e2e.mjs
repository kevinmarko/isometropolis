import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './lib/browser.mjs';
import { REPO_ROOT, startPreviewServer } from './lib/previewServer.mjs';
import {
  createRegistry,
  filterTests,
  parseCliArgs,
  printSummary,
  runSuite,
  summarizeResults,
  writeJsonReport,
} from './lib/runner.mjs';
import { registerTier4 } from './tiers/tier4.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function runViteNodeTiers1To3(opts, tmpJsonPath) {
  return new Promise((resolve, reject) => {
    const viteNodeBin = path.join(REPO_ROOT, 'node_modules', '.bin', 'vite-node');
    const scriptPath = path.join(__dirname, 'run-tiers-1to3.ts');
    const args = [scriptPath, `--tier=${opts.tier}`, `--json=${tmpJsonPath}`];
    if (opts.req) args.push(`--req=${opts.req}`);
    if (opts.baselineOnly) args.push('--baseline-only');
    if (opts.filter) args.push(`--filter=${opts.filter}`);

    const child = spawn(viteNodeBin, args, {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => { stdout += d.toString(); });
    child.stderr?.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('exit', () => {
      if (!fs.existsSync(tmpJsonPath)) {
        reject(new Error(`vite-node failed without emitting JSON report.\nstdout: ${stdout}\nstderr: ${stderr}`));
        return;
      }
      try {
        const parsed = JSON.parse(fs.readFileSync(tmpJsonPath, 'utf8'));
        resolve(parsed);
      } catch (err) {
        reject(new Error(`Failed to parse Tiers 1-3 JSON report: ${err}\nstderr: ${stderr}`));
      }
    });
  });
}

async function runTier4Suite(opts) {
  const outDir = opts.out
    ? path.resolve(opts.out)
    : path.join(os.tmpdir(), `isometropolis-e2e-${Date.now()}`);
  fs.mkdirSync(outDir, { recursive: true });

  const reg = createRegistry();
  let server = null;
  let browser = null;

  registerTier4(reg, {
    getBrowser: () => browser,
    getBaseUrl: () => server.baseUrl,
    getOutDir: () => outDir,
  });

  const selected = filterTests(reg.tests, { ...opts, tier: '4' });
  if (selected.length === 0) {
    return { results: [], outDir };
  }

  try {
    server = await startPreviewServer({ url: opts.url });
    browser = await launchBrowser({ headed: opts.headed });
    const results = await runSuite(selected, opts);
    return { results, outDir };
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) await server.stop().catch(() => {});
  }
}

function printUsage() {
  console.log(`Usage: node tools/e2e-suite/run-e2e.mjs [options]

Options:
  --tier=<1|2|3|4|all>                         Select tier to run (default: all)
  --req=<R2|R3|R4|R5|R6|R7|core|baseline>      Filter by requirement group
  --baseline-only                              Run only baseline tests (Tiers 1-2)
  --filter=<pattern>                           Case-insensitive substring match on id/feature/req/title
  --headed                                     Launch Chromium in headed mode for Tier 4
  --out=<dir>                                  Directory for Tier 4 screenshots
  --url=<url>                                  Reuse running preview/dev server URL for Tier 4
  --json=<path>                                Write structured JSON test report
  --verbose, -v                                Print passing tests in summary
  --help, -h                                   Show this help message and exit 0`);
}

async function main() {
  let opts;
  try {
    opts = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  if (opts.help) {
    printUsage();
    process.exit(0);
  }

  const wantTiers1To3 = opts.tier === 'all' || opts.tier === '1' || opts.tier === '2' || opts.tier === '3';
  const wantTier4 = opts.tier === 'all' || opts.tier === '4';

  if (!wantTiers1To3 && !wantTier4) {
    console.error(`Invalid --tier="${opts.tier}". Expected 1, 2, 3, 4, or all.`);
    process.exit(1);
  }

  const allResults = [];
  let tier4OutDir = null;

  if (wantTiers1To3) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iso-e2e-json-'));
    const tmpJson = path.join(tmpDir, 'tiers1to3.json');
    try {
      const report13 = await runViteNodeTiers1To3(opts, tmpJson);
      allResults.push(...report13.results);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  if (wantTier4) {
    const t4 = await runTier4Suite(opts);
    allResults.push(...t4.results);
    tier4OutDir = t4.outDir;
  }

  const summary = summarizeResults(allResults);
  const fullReport = {
    timestamp: new Date().toISOString(),
    options: {
      tier: opts.tier,
      req: opts.req,
      baselineOnly: opts.baselineOnly,
      filter: opts.filter,
      outDir: tier4OutDir,
    },
    summary,
    results: allResults,
  };

  if (opts.json) {
    writeJsonReport(opts.json, fullReport);
  }
  printSummary(fullReport, opts);
  if (tier4OutDir) {
    console.log(`Tier 4 screenshots saved under: ${tier4OutDir}`);
  }

  if (summary.total === 0) {
    if (opts.baselineOnly && !opts.filter && !opts.req) {
      console.log(`Notice: 0 baseline-only tests matched in Tier ${opts.tier} (baseline tests are in Tiers 1-2).`);
      process.exit(0);
    }
    console.error(
      `Error: 0 tests matched selection (tier=${opts.tier}, req=${opts.req ?? 'any'}, filter=${opts.filter ?? 'none'}).`
    );
    process.exit(1);
  }

  process.exit(summary.failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('[run-e2e fatal error]', err);
  process.exit(1);
});
