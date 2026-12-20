/**
 * HUD refreshes must not run a full city-systems evaluation (~100 ms on a grown city) every time.
 *
 * 1. `WorldState.getOracles()` (the advisor panel, polled about every 0.5 s) reuses the latest report from this tick
 *    or the previous one (`getLatestCitySystemsReport`) and evaluates only when there is none (fresh load, no tick yet).
 * 2. Source guard: in src/ui/hud.ts and src/ui/modals.ts every `computeEconomyBreakdown(` call passes a report, and not
 *    one from `getCachedCitySystems` (that cache is invalidated by every tile change and rush-hour phase, so most HUD
 *    refreshes missed it and evaluated again). Pass `getLatestCitySystemsReport(state, civ.id)` instead.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { getLatestCitySystemsReport } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';

const SRC = decodeURIComponent(new URL('../', import.meta.url).pathname);

function expectSensibleOracles(world: WorldState): void {
  const oracles = world.getOracles();
  expect(Array.isArray(oracles)).toBe(true);
  expect(oracles.length).toBeGreaterThan(0);
  for (const o of oracles) {
    expect(typeof o.id).toBe('string');
    expect(typeof o.summary).toBe('string');
    expect(['good', 'warn', 'urgent']).toContain(o.status);
  }
}

describe('getOracles reuses the latest city-systems report', () => {
  it('does not evaluate the city again when this tick already has a report', () => {
    const world = new WorldState();
    world.stepWorldTick();
    const civId = world.chosenCivId;
    const before = getLatestCitySystemsReport(world, civId);
    expect(before, 'a world tick should leave a city-systems report behind').toBeDefined();

    for (let i = 0; i < 4; i++) {
      expectSensibleOracles(world);
      // A fresh evaluation would store a new report object for this civ.
      expect(getLatestCitySystemsReport(world, civId), `getOracles() call ${i + 1} re-evaluated the city`).toBe(before);
    }
  });

  it('falls back to one evaluation when the latest report is too old, then reuses it', () => {
    const world = new WorldState();
    world.stepWorldTick();
    const civId = world.chosenCivId;
    const stale = getLatestCitySystemsReport(world, civId);
    expect(stale).toBeDefined();
    // Two ticks on, the last report no longer counts: getOracles has to evaluate.
    world.totalTicks += 2;
    expect(getLatestCitySystemsReport(world, civId)).toBeUndefined();

    expectSensibleOracles(world);
    const first = getLatestCitySystemsReport(world, civId);
    expect(first, 'the fallback evaluation should leave a report behind').toBeDefined();
    expect(first).not.toBe(stale);
    expectSensibleOracles(world);
    expect(getLatestCitySystemsReport(world, civId)).toBe(first);
  });

  it('still works on a freshly loaded world', () => {
    const src = new WorldState();
    src.stepWorldTick();
    const loaded = WorldState.deserialize(src.serialize());
    expectSensibleOracles(loaded);
    const after = getLatestCitySystemsReport(loaded, loaded.chosenCivId);
    expect(after).toBeDefined();
    expectSensibleOracles(loaded);
    expect(getLatestCitySystemsReport(loaded, loaded.chosenCivId)).toBe(after);
  });
});

/** Index of the `)` that closes the `(` at `open`, skipping strings, template literals and comments. */
function matchParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      const q = c;
      for (i++; i < text.length && text[i] !== q; i++) if (text[i] === '\\') i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2);
      if (i < 0) return -1;
      i++;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      depth--;
      if (depth === 0) return c === ')' ? i : -1;
    }
  }
  return -1;
}

/** Splits call arguments at top-level commas (nested brackets, strings and comments kept intact). */
function splitArgs(argText: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < argText.length; i++) {
    const c = argText[i];
    if (c === '"' || c === "'" || c === '`') {
      const q = c;
      for (i++; i < argText.length && argText[i] !== q; i++) if (argText[i] === '\\') i++;
      continue;
    }
    if (c === '/' && argText[i + 1] === '/') {
      while (i < argText.length && argText[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && argText[i + 1] === '*') {
      const end = argText.indexOf('*/', i + 2);
      i = end < 0 ? argText.length : end + 1;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) {
      args.push(argText.slice(start, i));
      start = i + 1;
    }
  }
  args.push(argText.slice(start));
  return args.map((a) => a.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').trim()).filter((a) => a.length > 0);
}

interface EconCall {
  line: number;
  args: string[];
}

function findEconomyCalls(text: string): EconCall[] {
  const calls: EconCall[] = [];
  const re = /\bcomputeEconomyBreakdown\s*\(/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    // Skip the import line and any declaration (`function computeEconomyBreakdown(`).
    const lineStart = text.lastIndexOf('\n', m.index) + 1;
    const before = text.slice(lineStart, m.index);
    if (/\bfunction\s*$/.test(before)) continue;
    const open = m.index + m[0].length - 1;
    const close = matchParen(text, open);
    const line = text.slice(0, m.index).split('\n').length;
    calls.push({ line, args: close < 0 ? [] : splitArgs(text.slice(open + 1, close)) });
  }
  return calls;
}

describe('HUD and dialogs pass the latest city-systems report to computeEconomyBreakdown', () => {
  const files = ['ui/hud.ts', 'ui/modals.ts'];
  const sources = new Map<string, string>();

  beforeAll(async () => {
    // Imported as a string so tsc (no node types in this project) does not need node:fs declarations.
    const fs = (await import('node:fs' as string)) as { readFileSync(p: string, enc: string): string };
    for (const file of files) sources.set(file, fs.readFileSync(`${SRC}${file}`, 'utf8'));
  });

  it('the parser handles multi-line calls, nested calls and comments', () => {
    const sample = [
      'const a = computeEconomyBreakdown(state, civ);',
      'const b = computeEconomyBreakdown(',
      '  state,',
      '  pick(civ, [1, 2]), // the civ, see note (a)',
      '  getLatestCitySystemsReport(state, civ.id),',
      ');',
    ].join('\n');
    const calls = findEconomyCalls(sample);
    expect(calls).toEqual([
      { line: 1, args: ['state', 'civ'] },
      { line: 2, args: ['state', 'pick(civ, [1, 2])', 'getLatestCitySystemsReport(state, civ.id)'] },
    ]);
  });

  for (const file of files) {
    it(`${file}: no call omits the report or takes it from getCachedCitySystems`, () => {
      const text = sources.get(file) ?? '';
      expect(text.length, `could not read src/${file}`).toBeGreaterThan(0);
      const calls = findEconomyCalls(text);
      const problems: string[] = [];
      for (const call of calls) {
        const where = `src/${file}:${call.line}`;
        if (call.args.length < 3) {
          problems.push(
            `${where}: computeEconomyBreakdown(...) is called without a city-systems report, so it evaluates the whole ` +
              'city on every refresh. Pass getLatestCitySystemsReport(state, civ.id) as the third argument.'
          );
        } else if (/\bgetCachedCitySystems\b/.test(call.args[2])) {
          problems.push(
            `${where}: computeEconomyBreakdown(...) takes its report from getCachedCitySystems, which misses after ` +
              'any tile change and makes most refreshes evaluate again. Pass getLatestCitySystemsReport(state, civ.id).'
          );
        }
      }
      expect(problems, problems.join('\n')).toEqual([]);
    });
  }
});
