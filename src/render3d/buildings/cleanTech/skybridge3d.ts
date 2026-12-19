/**
 * Skybridge span geometry (docs/plans/2026-12-19-clean-tech-megaprojects.md). Owned by agent A3.
 * The span is emitted by the owner (lower-index) endpoint's builder, so it may cross a chunk border.
 * Wave 0 stub: draws nothing.
 */
import type { Frame } from '../kit.ts';

export function buildSkybridgeSpan(_f: Frame, _span: number, _axis: 'NS' | 'EW', _lit: number): void {}
