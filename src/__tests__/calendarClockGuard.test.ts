/**
 * Source guard for the two clocks (docs/features/calendar-pacing.md; docs/reviews/calendar-pacing-review.md #3, #6).
 *
 * `year` / `month` are the slow visible calendar (one year per ~2 h by default). Rules written in elapsed years
 * must read the pace clock (`paceYear` / `paceMonth`, one year per 12 ticks). The rest of the suite cannot catch a
 * rule on the wrong clock: src/test/vitestSetup.ts gives tests a 12-tick year, where both clocks are equal. PR #29's
 * building age shipped that way and was only caught by hand.
 *
 * So this test scans src/sim for every read of `.year` / `.month` on a world (`ctx`, `this`, `state`, `world`, `w`),
 * every destructuring of them and every `Pick<WorldContext, 'year' | 'month'>`, and fails on any site not listed
 * below. If it fails on your change:
 *   - an elapsed-time rule ("after N years", cooldowns, deadlines, ages, "years of war") → read `paceYear` /
 *     `paceMonth` (or `ticksUntilPaceYear`, `describeCalendarSpan`);
 *   - a date label, a seasonal rule or calendar plumbing → add the line to ALLOWED with the reason.
 */
import { beforeAll, describe, expect, it } from 'vitest';

interface Allowed {
  file: string;
  /** A substring of the (trimmed) source line. */
  line: string;
  why: string;
}

const ALLOWED: Allowed[] = [
  // Calendar plumbing: the clock itself, save and load, history labels.
  { file: 'engine.ts', line: 'monthForCalendarTick(ct, len) === this.month', why: 'calendar core (effectiveCalendarTick)' },
  { file: 'engine.ts', line: 'calendarTickForMonthStart(this.month, len)', why: 'calendar core' },
  { file: 'engine.ts', line: 'calendarTickForMonthStart(this.month, this.yearLengthTicks)', why: 'calendar core (setCalendarDate)' },
  { file: 'engine.ts', line: 'this.year = year;', why: 'calendar core (setCalendarDate)' },
  { file: 'engine.ts', line: 'this.month = Math.max(1, Math.min(12, Math.floor(month) || 1));', why: 'calendar core' },
  { file: 'engine.ts', line: 'this.month < 1', why: 'calendar core (syncCalendarTickFromMonth)' },
  { file: 'engine.ts', line: 'monthForCalendarTick(this.calendarTick, len) !== this.month', why: 'calendar core' },
  { file: 'engine.ts', line: 'this.month = monthForCalendarTick(', why: 'calendar core (applyCalendarTick)' },
  { file: 'engine.ts', line: 'seasonForMonth(this.month)', why: 'season from the calendar' },
  { file: 'engine.ts', line: 'this.year++;', why: 'calendar year roll (advanceCalendars)' },
  { file: 'engine.ts', line: 'year: this.year,', why: 'victory record, history sample label, toSnapshot, serialize' },
  { file: 'engine.ts', line: 'month: this.month,', why: 'history sample label, toSnapshot, serialize' },
  { file: 'engine.ts', line: 'this.year = snap.year', why: 'restoreFromSnapshot' },
  { file: 'engine.ts', line: 'this.month = typeof snap.month', why: 'restoreFromSnapshot' },
  { file: 'engine.ts', line: 'Math.floor(this.month) || 1', why: 'old-save migration: the old calendar was the pace clock' },
  { file: 'engine.ts', line: 'snap.paceYear : this.year;', why: 'old-save migration: the old calendar was the pace clock' },
  {
    file: 'neighborhoods.ts',
    line: 'Number.isFinite(ctx.paceYear) ? ctx.paceYear : Number.isFinite(ctx.year) ? ctx.year : 1',
    why: 'building age reads paceYear; `year` is only a fallback for fixtures without a pace clock',
  },
  // Date labels.
  { file: 'engine.ts', line: 'in Year ${this.year}!', why: 'victory chronicle text' },
  { file: 'engine.ts', line: '(Year ${world.year})', why: 'restore chronicle text' },
  { file: 'regional.ts', line: 'In Year ${ctx.year}', why: "World's Fair dilemma text" },
  { file: 'regional.ts', line: "Pick<WorldContext, 'year' | 'tiles'>", why: "evaluateMilestoneDilemma, for the text above" },
  { file: 'warfare.ts', line: 'slot.foundYear = ctx.year;', why: 'relic label' },
  { file: 'warfare.ts', line: 'startedYear: ctx.year,', why: 'war metadata, never read' },
  { file: 'diplomacy.ts', line: 'startedYear: ctx.year,', why: 'metadata, never read' },
];

const RECEIVER = String.raw`\b(?:ctx|this|state|world|w)`;
const PATTERNS: RegExp[] = [
  new RegExp(String.raw`${RECEIVER}\.(?:year|month)\b(?!\w)`),
  // const { year, … } = ctx
  new RegExp(String.raw`\{[^}]*\b(?:year|month)\b[^}]*\}\s*=\s*${RECEIVER}\b`),
  // Pick<WorldContext, 'year'> and friends
  /Pick<\s*(?:WorldContext|WorldState)\s*,[^>]*'(?:year|month)'/,
];

function clockReads(src: string): Array<{ lineNo: number; text: string }> {
  const out: Array<{ lineNo: number; text: string }> = [];
  src.split('\n').forEach((raw, i) => {
    const text = raw.trim();
    if (text.startsWith('//') || text.startsWith('*') || text.startsWith('/*')) return;
    const code = text.replace(/\s\/\/.*$/, '');
    if (PATTERNS.some((p) => p.test(code))) out.push({ lineNo: i + 1, text });
  });
  return out;
}

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
interface FsLike {
  readFileSync(p: string, enc: string): string;
  readdirSync(p: string, opts: { recursive: boolean }): string[];
}
let files: Array<{ rel: string; src: string }> = [];

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as FsLike;
  const dir = `${REPO_ROOT}src/sim/`;
  files = fs
    .readdirSync(dir, { recursive: true })
    .map((f) => String(f))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map((rel) => ({ rel, src: fs.readFileSync(dir + rel, 'utf8') }));
});

describe('calendar clock guard', () => {
  it('the scanner flags a year-gated rule and a destructured month (self-check)', () => {
    expect(clockReads('if (ctx.year >= 6) openRaids();')).toHaveLength(1);
    expect(clockReads('const age = world.year - t.builtYear;')).toHaveLength(1);
    expect(clockReads('const { month, tiles } = ctx;')).toHaveLength(1);
    expect(clockReads("ctx: Pick<WorldContext, 'tiles' | 'month'>,")).toHaveLength(1);
    expect(clockReads('if (ctx.paceYear >= 6) openRaids();')).toHaveLength(0);
    expect(clockReads('const s = ctx.season; const y = t.builtYear; ctx.yearLengthTicks;')).toHaveLength(0);
    expect(clockReads('// ctx.year in a comment')).toHaveLength(0);
  });

  it('src/sim reads the slow calendar year/month only at known label, seasonal and plumbing sites', () => {
    expect(files.length).toBeGreaterThan(20);
    const unexpected: string[] = [];
    for (const { rel, src } of files) {
      const base = rel.split('/').pop()!;
      for (const hit of clockReads(src)) {
        if (ALLOWED.some((a) => a.file === base && hit.text.includes(a.line))) continue;
        unexpected.push(`src/sim/${rel}:${hit.lineNo}: ${hit.text}`);
      }
    }
    expect(
      unexpected,
      'These read the slow visible calendar (~2 h per year). Elapsed-time rules must use paceYear / paceMonth; ' +
        'for a label or seasonal rule, add the line to ALLOWED in calendarClockGuard.test.ts.'
    ).toEqual([]);
  });
});
