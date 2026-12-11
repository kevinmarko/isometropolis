/**
 * Before/after timings for the graph and scan rewrites (traffic diagnosis, Gaps scans, ferry water routes), against the
 * frozen copies in src/__tests__/support/*.legacy.ts. Medians of interleaved runs on the showcase city.
 *   node node_modules/vite-node/vite-node.mjs tools/perf/graphAlgoBench.ts
 * Compare runs made back to back and never with a test suite or browser running (shared-VM noise is about +-15%).
 */
import { createShowcaseMetropolis } from '/src/sim/showcaseCity.ts';
import { diagnoseTraffic } from '/src/sim/trafficDiagnosis.ts';
import { findNetworkGaps } from '/src/sim/networkDiagnostics.ts';
import { findWaterRoute } from '/src/render3d/dynamic/transit.ts';
import { isWaterTile } from '/src/render3d/coords3d.ts';
import { diagnoseTraffic as diagOld } from '/src/__tests__/support/trafficDiagnosis.legacy.ts';
import { findNetworkGaps as gapsOld } from '/src/__tests__/support/networkDiagnostics.legacy.ts';
import { findWaterRouteLegacy } from '/src/__tests__/support/waterRoute.legacy.ts';
import { MAP_SIZE } from '/src/types.ts';

const state = createShowcaseMetropolis();
for (let i = 0; i < 30; i++) {
  for (let f = 0; f < 80; f++) state.stepRealtime(1 / 60, 1 / 60);
  state.stepWorldTick();
}

function ab(name: string, n: number, a: () => void, b: () => void): void {
  for (let i = 0; i < 3; i++) {
    a();
    b();
  }
  const sa: number[] = [];
  const sb: number[] = [];
  for (let i = 0; i < n; i++) {
    let t = performance.now();
    a();
    sa.push(performance.now() - t);
    t = performance.now();
    b();
    sb.push(performance.now() - t);
  }
  const med = (s: number[]): number => s.sort((x, y) => x - y)[s.length >> 1];
  const ma = med(sa);
  const mb = med(sb);
  console.log(`${name.padEnd(30)} old ${ma.toFixed(3)} ms  new ${mb.toFixed(3)} ms  ${(ma / mb).toFixed(2)}x`);
}

const civ = state.getChosenCiv();
const stats = civ.commuteStats ?? state.commuteStatsByCiv.get(civ.id);
ab('diagnoseTraffic', 60, () => diagOld(state as never, civ.id, stats), () => diagnoseTraffic(state as never, civ.id, stats));
ab('findNetworkGaps', 60, () => gapsOld(state.tiles), () => findNetworkGaps(state.tiles));

const tiles = state.tiles;
const ws: Array<{ x: number; y: number }> = [];
for (let y = 0; y < MAP_SIZE; y++) for (let x = 0; x < MAP_SIZE; x++) if (isWaterTile(tiles[y][x])) ws.push({ x, y });
if (ws.length > 2) {
  const a = ws[0];
  const b = ws[ws.length - 1];
  ab('findWaterRoute (plain grid)', 9, () => findWaterRouteLegacy(tiles, a, b, true), () => findWaterRoute(tiles, a, b, true));
  // The spline build reads tiles through a recording proxy; every read costs more there.
  const proxied = tiles.map((row) => new Proxy(row, { get: (t, q, r) => Reflect.get(t, q, r) })) as typeof tiles;
  ab('findWaterRoute (proxied grid)', 9, () => findWaterRouteLegacy(proxied, a, b, true), () => findWaterRoute(proxied, a, b, true));
}
