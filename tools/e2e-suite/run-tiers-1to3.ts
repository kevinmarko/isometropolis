import { createRegistry, filterTests, parseCliArgs, runSuite, summarizeResults, writeJsonReport } from './lib/runner.mjs';
import { registerTier1 } from './tiers/tier1.ts';
import { registerTier2 } from './tiers/tier2.ts';
import { registerTier3 } from './tiers/tier3.ts';

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const reg = createRegistry();
  registerTier1(reg);
  registerTier2(reg);
  registerTier3(reg);

  const selected = filterTests(reg.tests, opts);
  const results = await runSuite(selected, opts);
  const summary = summarizeResults(results);
  const report = { summary, results };

  if (opts.json) {
    writeJsonReport(opts.json, report);
  } else {
    process.stdout.write(JSON.stringify(report));
  }
  process.exit(summary.failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
