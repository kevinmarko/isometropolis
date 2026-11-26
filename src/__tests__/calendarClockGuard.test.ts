/**
 * Source guard for the two clocks (docs/features/calendar-pacing.md; docs/reviews/calendar-pacing-review.md #3, #6;
 * docs/reviews/calendar-r2-review.md #6).
 *
 * `year` / `month` are the slow visible calendar (one year per ~2 h by default). Rules written in elapsed years
 * must read the pace clock (`paceYear` / `paceMonth`, one year per 12 ticks). The rest of the suite cannot catch a
 * rule on the wrong clock: src/test/vitestSetup.ts gives tests a 12-tick year, where both clocks are equal. PR #29's
 * building age shipped that way and was only caught by hand.
 *
 * So this test scans src/sim (rules) and src/ui, src/render, src/render3d and src/main.ts (labels only) for every
 * read of `.year` / `.month` on ANY receiver (`ctx.year`, `ctx?.year`, `world!.year`, `(x as T).year`, `snap.year`,
 * `getState().year`, `ctx['year']`), every destructuring of them (also across several lines) and every
 * `Pick<WorldContext, 'year' | 'month'>`. Each site must be in an allowlist below, and every allowlist entry is
 * pinned to the number of lines it covers in its file, so a new copy of an allowed line fails too.
 * If it fails on your change:
 *   - an elapsed-time rule ("after N years", cooldowns, deadlines, ages, "years of war") -> read `paceYear` /
 *     `paceMonth` (or `ticksUntilPaceYear`, `describeCalendarSpan`);
 *   - a date label, a seasonal rule or calendar plumbing -> add the line to ALLOWED (sim) or LABELS (ui, render,
 *     main) with the reason, and set its `count`.
 * The scan is textual: a read through an alias (`const k = 'year'; ctx[k]`) or a spread is out of its reach.
 */
import { beforeAll, describe, expect, it } from 'vitest';

interface Allowed {
  /** Path relative to src/, for example `sim/engine.ts`. */
  file: string;
  /** A substring of the (trimmed) source line. */
  line: string;
  /** How many source lines in `file` this entry covers: an exact pin, so a new copy of the line fails. */
  count: number;
  why: string;
}

const ALLOWED: Allowed[] = [
  // Calendar plumbing: the clock itself, save and load, history labels.
  { file: 'sim/engine.ts', count: 1, line: 'monthForCalendarTick(ct, len) === this.month', why: 'calendar core (effectiveCalendarTick)' },
  { file: 'sim/engine.ts', count: 2, line: 'calendarTickForMonthStart(this.month, len)', why: 'calendar core' },
  { file: 'sim/engine.ts', count: 1, line: 'calendarTickForMonthStart(this.month, this.yearLengthTicks)', why: 'calendar core (setCalendarDate)' },
  { file: 'sim/engine.ts', count: 1, line: 'this.year = year;', why: 'calendar core (setCalendarDate)' },
  { file: 'sim/engine.ts', count: 1, line: 'this.month = Math.max(1, Math.min(12, Math.floor(month) || 1));', why: 'calendar core' },
  { file: 'sim/engine.ts', count: 1, line: 'this.month < 1', why: 'calendar core (syncCalendarTickFromMonth)' },
  { file: 'sim/engine.ts', count: 1, line: 'monthForCalendarTick(this.calendarTick, len) !== this.month', why: 'calendar core' },
  { file: 'sim/engine.ts', count: 1, line: 'this.month = monthForCalendarTick(', why: 'calendar core (applyCalendarTick)' },
  { file: 'sim/engine.ts', count: 1, line: 'seasonForMonth(this.month)', why: 'season from the calendar' },
  { file: 'sim/engine.ts', count: 1, line: 'isSnowyWinter(this.worldSeed, winterYearAt(this.year,', why: 'visual snowy/mild winter pick follows the visible seasons' },
  { file: 'sim/engine.ts', count: 1, line: 'this.year++;', why: 'calendar year roll (advanceCalendars)' },
  { file: 'sim/engine.ts', count: 4, line: 'year: this.year,', why: 'victory record, history sample label, toSnapshot, serialize' },
  { file: 'sim/engine.ts', count: 3, line: 'month: this.month,', why: 'history sample label, toSnapshot, serialize' },
  { file: 'sim/engine.ts', count: 1, line: 'this.year = snap.year', why: 'restoreFromSnapshot' },
  { file: 'sim/engine.ts', count: 1, line: 'this.month = typeof snap.month', why: 'restoreFromSnapshot' },
  { file: 'sim/engine.ts', count: 1, line: 'Math.floor(this.month) || 1', why: 'old-save migration: the old calendar was the pace clock' },
  { file: 'sim/engine.ts', count: 1, line: 'snap.paceYear : this.year;', why: 'old-save migration: the old calendar was the pace clock' },
  {
    file: 'sim/neighborhoods.ts',
    count: 1,
    line: 'Number.isFinite(ctx.paceYear) ? ctx.paceYear : Number.isFinite(ctx.year) ? ctx.year : 1',
    why: 'building age reads paceYear; `year` is only a fallback for fixtures without a pace clock',
  },
  // Date labels.
  { file: 'sim/engine.ts', count: 1, line: 'in Year ${this.year}!', why: 'victory chronicle text' },
  { file: 'sim/engine.ts', count: 1, line: '(Year ${world.year})', why: 'restore chronicle text' },
  { file: 'sim/regional.ts', count: 1, line: 'In Year ${ctx.year}', why: "World's Fair dilemma text" },
  { file: 'sim/regional.ts', count: 1, line: "Pick<WorldContext, 'year' | 'tiles'>", why: "evaluateMilestoneDilemma, for the text above" },
  { file: 'sim/warfare.ts', count: 1, line: 'slot.foundYear = ctx.year;', why: 'relic label' },
  { file: 'sim/warfare.ts', count: 1, line: 'startedYear: ctx.year,', why: 'war metadata, never read' },
  { file: 'sim/diplomacy.ts', count: 1, line: 'startedYear: ctx.year,', why: 'metadata, never read' },
];

/**
 * UI, render and main: labels only. If a merge shifts these counts (for example the Calendar Pace UI in modals.ts),
 * adjust them here.
 */
const LABELS: Allowed[] = [
  { file: 'main.ts', count: 2, line: 'state.year', why: 'screenshot caption and file name' },
  { file: 'ui/hud.ts', count: 1, line: 'formatCalendarDate(state.year, state.month)', why: 'date label' },
  { file: 'ui/modals.ts', count: 1, line: 'formatCalendarDate(s.year, s.month)', why: 'history sample date label' },
  { file: 'ui/modals.ts', count: 1, line: 'year: state.year,', why: 'live history sample label' },
  { file: 'ui/modals.ts', count: 1, line: 'month: state.month,', why: 'live history sample label' },
  {
    file: 'ui/modals.ts',
    count: 1,
    line: 'lastRaw.year === state.paceYear',
    why: 'old samples without a tick stored the pace year in `year`; compares against the pace clock on purpose',
  },
  { file: 'ui/modals.ts', count: 1, line: 'Yr ${state.victory.year}', why: 'victory record label' },
  { file: 'ui/modals.ts', count: 1, line: 'formatCalendarDate(state.year, state.month)', why: 'Calendar Pace "Today" label' },
];

const LINE_PATTERNS: RegExp[] = [
  // ctx.year, ctx?.year, world!.year, (x as T).year, snap.year, getState().year: any receiver
  /\.(?:year|month)\b(?!\w)/,
  // ctx['year'], ctx?.["month"]
  /\[\s*['"`](?:year|month)['"`]\s*\]/,
];
/** These can span lines, so they run on the whole file. */
const TEXT_PATTERNS: Array<{ re: RegExp; focus: RegExp }> = [
  // const { year, … } = ctx;  const {\n tiles,\n year\n} = ctx;  for (const { month } of rows)
  { re: /\{[^{}]*\b(?:year|month)\b[^{}]*\}\s*(?:=(?![=>])|of\b)/g, focus: /\b(?:year|month)\b/ },
  // Pick<WorldContext, 'year' | 'month'> and friends
  { re: /Pick<[^<>]*['"](?:year|month)['"]/g, focus: /['"](?:year|month)['"]/ },
];

/** Blanks comments, keeping the line structure. */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** Every line (1-based) that reads the slow calendar, with its trimmed text. */
function clockReads(src: string): Array<{ lineNo: number; text: string }> {
  const code = stripComments(src);
  const lines = code.split('\n');
  const hit = new Set<number>();
  lines.forEach((l, i) => {
    if (LINE_PATTERNS.some((p) => p.test(l))) hit.add(i + 1);
  });
  for (const { re, focus } of TEXT_PATTERNS) {
    for (const m of code.matchAll(re)) {
      const at = m.index! + m[0].search(focus);
      hit.add(code.slice(0, at).split('\n').length);
    }
  }
  return [...hit]
    .sort((a, b) => a - b)
    .map((lineNo) => ({ lineNo, text: lines[lineNo - 1].trim() }));
}

/** Matches each hit to an allowlist entry and pins the counts. Returns the problems found. */
function checkAllowlist(files: Array<{ rel: string; src: string }>, allowed: Allowed[]): string[] {
  const problems: string[] = [];
  const tally = new Map<Allowed, number>();
  for (const { rel, src } of files) {
    for (const hit of clockReads(src)) {
      const entry = allowed.find((a) => a.file === rel && hit.text.includes(a.line));
      if (!entry) problems.push(`src/${rel}:${hit.lineNo}: ${hit.text}`);
      else tally.set(entry, (tally.get(entry) ?? 0) + 1);
    }
  }
  for (const a of allowed) {
    const n = tally.get(a) ?? 0;
    if (n !== a.count) problems.push(`allowlist entry [${a.file}] "${a.line}": expected ${a.count} line(s), found ${n}`);
  }
  return problems;
}

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
interface FsLike {
  readFileSync(p: string, enc: string): string;
  readdirSync(p: string, opts: { recursive: boolean }): string[];
}
let simFiles: Array<{ rel: string; src: string }> = [];
let labelFiles: Array<{ rel: string; src: string }> = [];

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as FsLike;
  const read = (dir: string): Array<{ rel: string; src: string }> =>
    fs
      .readdirSync(`${REPO_ROOT}src/${dir}`, { recursive: true })
      .map((f) => String(f))
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts'))
      .map((f) => ({ rel: `${dir}/${f}`, src: fs.readFileSync(`${REPO_ROOT}src/${dir}/${f}`, 'utf8') }));
  simFiles = read('sim');
  labelFiles = [...read('ui'), ...read('render'), ...read('render3d')];
  labelFiles.push({ rel: 'main.ts', src: fs.readFileSync(`${REPO_ROOT}src/main.ts`, 'utf8') });
});

describe('calendar clock guard', () => {
  it('the scanner flags every receiver form, destructuring (also multi-line) and Pick (self-check)', () => {
    const flagged = [
      'if (ctx.year >= 6) openRaids();',
      'const age = world.year - t.builtYear;',
      'const a = ctx?.year;',
      'const b = world!.month;',
      'const c = (ctx as WorldContext).year;',
      'const d = (this.state as S).month;',
      'const e = s.year;',
      'const e2 = snap.month;',
      'const e3 = game.year;',
      'const f = getState().year;',
      'const g = this.getWorld().month;',
      "const h = ctx['year'];",
      'const i = ctx?.["month"];',
      'const { month, tiles } = ctx;',
      'const { tiles: t, year: y } = getState();',
      'const {\n  tiles,\n  year\n} = ctx;',
      'for (const { month } of rows) use(month);',
      "ctx: Pick<WorldContext, 'tiles' | 'month'>,",
      "ctx: Pick<\n  WorldContext,\n  'tiles' | 'year'\n>,",
    ];
    for (const code of flagged) expect(clockReads(code), code).toHaveLength(1);
    expect(clockReads('const {\n  tiles,\n  year\n} = ctx;')[0].lineNo).toBe(3);
    const clean = [
      'if (ctx.paceYear >= 6) openRaids();',
      'const s = ctx.season; const y = t.builtYear; ctx.yearLengthTicks; ctx.monthsLeft; ctx.paceMonth;',
      'const { tiles, paceYear } = ctx;',
      'const o = { year: 3, month: 4 };',
      'foo({ year: 3 });',
      "ctx: Pick<WorldContext, 'tiles' | 'paceYear'>,",
      '// ctx.year in a comment',
      '/* ctx.year\n   state.month */',
    ];
    for (const code of clean) expect(clockReads(code), code).toHaveLength(0);
  });

  it('the allowlist pins each entry to an exact line count (self-check)', () => {
    const entry: Allowed = { file: 'sim/x.ts', line: 'year: this.year,', count: 1, why: 'test' };
    const one = [{ rel: 'sim/x.ts', src: 'const a = { year: this.year, tiles };' }];
    expect(checkAllowlist(one, [entry])).toEqual([]);
    // A second copy of an allowed line, another file, and an entry that matches nothing all fail.
    const two = [{ rel: 'sim/x.ts', src: 'a = { year: this.year, a };\nb = { year: this.year, b };' }];
    expect(checkAllowlist(two, [entry])).toHaveLength(1);
    expect(checkAllowlist([{ rel: 'sim/y.ts', src: one[0].src }], [entry])).toHaveLength(2);
    expect(checkAllowlist([{ rel: 'sim/x.ts', src: 'const a = 1;' }], [entry])).toHaveLength(1);
  });

  it('src/sim reads the slow calendar year/month only at known label, seasonal and plumbing sites', () => {
    expect(simFiles.length).toBeGreaterThan(20);
    expect(
      checkAllowlist(simFiles, ALLOWED),
      'These read the slow visible calendar (~2 h per year). Elapsed-time rules must use paceYear / paceMonth; ' +
        'for a label or seasonal rule, add the line to ALLOWED (with its count) in calendarClockGuard.test.ts.'
    ).toEqual([]);
  });

  it('src/ui, src/render, src/render3d and main.ts read it only for labels', () => {
    expect(labelFiles.length).toBeGreaterThan(20);
    expect(
      checkAllowlist(labelFiles, LABELS),
      'UI and render code may only show the slow calendar as a label. Anything that compares or computes with it ' +
        'must use paceYear / paceMonth; for a label, add the line to LABELS (with its count).'
    ).toEqual([]);
  });
});
