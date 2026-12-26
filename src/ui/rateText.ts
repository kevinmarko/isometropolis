/**
 * Short per-tick rate text for the top bar's resource chips, so seven chips fit one row: one decimal below 100
 * ("+12.3/t", "-0.4/t"), whole numbers from 100 up ("+1009/t", "-111/t"). Detailed tooltips keep their own precision.
 */
export function formatChipRate(v: number): string {
  const n = Number.isFinite(v) ? v : 0;
  const oneDecimal = n.toFixed(1);
  // Decide on the rounded value, so 99.96 reads "+100/t", not "+100.0/t".
  const text = Math.abs(Number(oneDecimal)) >= 100 ? Math.round(n).toFixed(0) : oneDecimal;
  // Rounding can turn -0.04 into "-0.0"; show it as "+0.0".
  const clean = /^-0(\.0)?$/.test(text) ? text.slice(1) : text;
  return `${clean.startsWith('-') ? '' : '+'}${clean}/t`;
}

/** The population chip's growth, e.g. " (+182/t)"; whole numbers stay as they are ("+3/t"). Empty for no change. */
export function formatPopGrowth(delta: number): string {
  if (!Number.isFinite(delta) || delta === 0) return '';
  const text = Math.abs(delta) >= 100 || Number.isInteger(delta) ? String(Math.round(delta)) : delta.toFixed(1);
  return ` (${delta > 0 ? '+' : ''}${text}/t)`;
}

/**
 * One side of the population chip ("12880", "123k", "1.4M"). A city of a hundred thousand would otherwise push the
 * chip out of its row; the tooltip on the chip keeps the exact figures.
 */
export function formatPopCount(n: number): string {
  const v = Math.max(0, Math.round(Number.isFinite(n) ? n : 0));
  if (v < 100_000) return String(v);
  if (v < 999_500) return `${Math.round(v / 1000)}k`;
  return `${(v / 1_000_000).toFixed(1)}M`;
}
