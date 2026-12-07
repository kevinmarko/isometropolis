/**
 * Miniature "Mini-Park Studio" Theme Park Builder Minigame simulation (`8x8` micro-park grid).
 *
 * Players lay out midway paths, rides (Carousel, Mini Ferris Wheel, Splash Flume), food/drink
 * stalls, scenery gardens, benches/bins, and draw custom Roller Coaster track circuits from a
 * Coaster Station (with lift peaks and 360° vertical loops). Tiny animated Peeps arrive at the
 * Entrance Gate, walk paths via BFS, ride working attractions, buy snacks, and react with mood
 * bursts (`🤩`, `🍔`, `❤️`). Saved park blueprints customize the main city's 3D rides (palette
 * & dispatch tuning) and boost `civ.themeParkSynergy` attendance, tourism gold & happiness.
 */
import type {
  EraId,
  ParkStyle,
  StructureType,
  ThemeParkDispatchMode,
  ThemeParkMiniGameData,
  ThemeParkPaletteId,
} from '../types.ts';
import { STRUCTURE_DEFS } from './constants.ts';

export const MINI_PARK_SIZE = 8;

export type MiniParkCellKind =
  | 'empty'
  | 'gate'
  | 'path'
  | 'coaster_station'
  | 'coaster_track'
  | 'coaster_lift'
  | 'coaster_loop'
  | 'ferris'
  | 'carousel'
  | 'flume'
  | 'burger'
  | 'ice_cream'
  | 'garden'
  | 'bench_bin';

export interface MiniParkPieceDef {
  kind: MiniParkCellKind;
  label: string;
  shortLabel: string;
  icon: string;
  cost: number;
  category: 'coaster' | 'ride' | 'path' | 'guest' | 'scenery';
  hint: string;
  /** Ticket price earned when a Peep uses this ride/stall. */
  ticketPrice: number;
  baseExcitement: number;
}

export const MINI_PARK_PIECES: Record<MiniParkCellKind, MiniParkPieceDef> = {
  empty: {
    kind: 'empty',
    label: 'Turf Lawn / Clear',
    shortLabel: 'Clear',
    icon: '🧹',
    cost: 0,
    category: 'path',
    hint: 'Clears tile back to green lawn (50% refund). Right-click also clears.',
    ticketPrice: 0,
    baseExcitement: 0,
  },
  gate: {
    kind: 'gate',
    label: 'Park Gate',
    shortLabel: 'Gate',
    icon: '🎟️',
    cost: 0,
    category: 'path',
    hint: 'Main entry plaza where park visitors arrive.',
    ticketPrice: 0,
    baseExcitement: 0,
  },
  path: {
    kind: 'path',
    label: 'Midway Path',
    shortLabel: 'Path',
    icon: '🛤️',
    cost: 10,
    category: 'path',
    hint: 'Connects Gate to rides, coaster station & food stalls.',
    ticketPrice: 0,
    baseExcitement: 0,
  },
  coaster_station: {
    kind: 'coaster_station',
    label: 'Coaster Station',
    shortLabel: 'Station',
    icon: '🚉',
    cost: 140,
    category: 'coaster',
    hint: 'Launch hub for your custom coaster track. Connect beside a Midway Path!',
    ticketPrice: 12,
    baseExcitement: 3.5,
  },
  coaster_track: {
    kind: 'coaster_track',
    label: 'Coaster Track',
    shortLabel: 'Track',
    icon: '🎢',
    cost: 25,
    category: 'coaster',
    hint: 'Drag-draw custom rails out from Coaster Station and loop back to close the circuit!',
    ticketPrice: 0,
    baseExcitement: 0.7,
  },
  coaster_lift: {
    kind: 'coaster_lift',
    label: 'Lift Hill Peak',
    shortLabel: 'Lift',
    icon: '⛰️',
    cost: 45,
    category: 'coaster',
    hint: 'Tall chain-lift climb (+1.6 Excitement, +speed burst on the following drop!).',
    ticketPrice: 0,
    baseExcitement: 1.6,
  },
  coaster_loop: {
    kind: 'coaster_loop',
    label: '360° Vertical Loop',
    shortLabel: 'Loop',
    icon: '🌀',
    cost: 75,
    category: 'coaster',
    hint: 'Showcase 360° vertical inversion (+2.4 Excitement!). Best flanked by track tiles.',
    ticketPrice: 0,
    baseExcitement: 2.4,
  },
  ferris: {
    kind: 'ferris',
    label: 'Ferris Wheel',
    shortLabel: 'Ferris',
    icon: '🎡',
    cost: 160,
    category: 'ride',
    hint: 'Rotating giant observation wheel — beloved panoramic ride for all ages.',
    ticketPrice: 9,
    baseExcitement: 5.8,
  },
  carousel: {
    kind: 'carousel',
    label: 'Venetian Carousel',
    shortLabel: 'Carousel',
    icon: '🎠',
    cost: 120,
    category: 'ride',
    hint: 'Double-decker prancing horse carousel — high capacity gentle family favorite.',
    ticketPrice: 7,
    baseExcitement: 4.5,
  },
  flume: {
    kind: 'flume',
    label: 'Splash Lagoon Flume',
    shortLabel: 'Splash',
    icon: '🌊',
    cost: 170,
    category: 'ride',
    hint: 'Refreshing log-flume splash ride — guests exit glowing in summer heat!',
    ticketPrice: 10,
    baseExcitement: 6.4,
  },
  burger: {
    kind: 'burger',
    label: 'Bistro Food Cart',
    shortLabel: 'Food',
    icon: '🍔',
    cost: 60,
    category: 'guest',
    hint: 'Refuels hungry Peeps (+energy, +ticket spend).',
    ticketPrice: 6,
    baseExcitement: 0,
  },
  ice_cream: {
    kind: 'ice_cream',
    label: 'Gelato & Gift Shop',
    shortLabel: 'Gelato',
    icon: '🍦',
    cost: 70,
    category: 'guest',
    hint: 'Delights guests after coasters & boosts park profit.',
    ticketPrice: 8,
    baseExcitement: 0,
  },
  garden: {
    kind: 'garden',
    label: 'Fountain & Trees',
    shortLabel: 'Garden',
    icon: '🌳',
    cost: 40,
    category: 'scenery',
    hint: 'Landscaped scenery: boosts adjacent coaster Excitement & path Beauty!',
    ticketPrice: 0,
    baseExcitement: 0,
  },
  bench_bin: {
    kind: 'bench_bin',
    label: 'Bench & Bin',
    shortLabel: 'Bench',
    icon: '🛋️',
    cost: 25,
    category: 'scenery',
    hint: 'Keeps tired Peeps happy & paths spotless.',
    ticketPrice: 0,
    baseExcitement: 0,
  },
};

export const MINI_PARK_TOOL_ORDER: readonly MiniParkCellKind[] = [
  'path',
  'coaster_station',
  'coaster_track',
  'coaster_lift',
  'coaster_loop',
  'ferris',
  'carousel',
  'flume',
  'burger',
  'ice_cream',
  'garden',
  'bench_bin',
  'gate',
  'empty',
];

export const INITIAL_MINI_BUDGET = 1400;

export function isCoasterTrackPiece(k: MiniParkCellKind): boolean {
  return k === 'coaster_track' || k === 'coaster_lift' || k === 'coaster_loop';
}

export function isCoasterPiece(k: MiniParkCellKind): boolean {
  return k === 'coaster_station' || isCoasterTrackPiece(k);
}

export function isGuestAttraction(k: MiniParkCellKind): boolean {
  return k === 'ferris' || k === 'carousel' || k === 'flume' || k === 'coaster_station';
}

export function isFoodStall(k: MiniParkCellKind): boolean {
  return k === 'burger' || k === 'ice_cream';
}

export interface CoasterCoord {
  x: number;
  y: number;
  kind: MiniParkCellKind;
}

export interface CoasterAnalysis {
  hasStation: boolean;
  station: { x: number; y: number } | null;
  path: CoasterCoord[];
  connectedIndices: number[];
  disconnectedCoords: Array<{ x: number; y: number }>;
  closedLoop: boolean;
  trackTiles: number;
  liftCount: number;
  loopCount: number;
  turns: number;
  sceneryNearby: number;
  excitement: number;
  intensity: number;
  nausea: number;
}

export interface MiniParkChallenge {
  id: string;
  label: string;
  done: boolean;
}

export interface MiniParkEvaluation {
  score: number;
  stars: 0 | 1 | 2 | 3 | 4 | 5;
  tierName: string;
  reachableRides: number;
  totalRides: number;
  reachableStalls: number;
  coaster: CoasterAnalysis;
  distinctRideKinds: number;
  sceneryCount: number;
  amenitiesCount: number;
  cleanlinessPct: number;
  budgetSpent: number;
  challenges: MiniParkChallenge[];
  tip: string;
}

export interface MiniPeep {
  id: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  targetRideTile?: { x: number; y: number };
  route: Array<{ x: number; y: number }>;
  state: 'walking' | 'queuing' | 'riding' | 'resting' | 'leaving';
  rideTimer: number;
  happiness: number; // 0..100
  hunger: number; // 0..100
  energy: number; // 0..100
  nausea: number; // 0..100
  ridesTaken: number;
  cashSpent: number;
  shirtHex: string;
  moodIcon: string;
  thought: string;
}

export interface MiniParkBurst {
  x: number;
  y: number;
  text: string;
  color: string;
  ttl: number;
  maxTtl: number;
}

export interface MiniParkRuntime {
  grid: MiniParkCellKind[][];
  litter: number[];
  budgetLeft: number;
  palette: ThemeParkPaletteId;
  dispatchMode: ThemeParkDispatchMode;
  simTimeSec: number;
  paused: boolean;
  speed: 1 | 2;
  peeps: MiniPeep[];
  bursts: MiniParkBurst[];
  nextPeepId: number;
  spawnAccumSec: number;
  coasterProgress: number;
  ridersServed: number;
  snacksSold: number;
  parkRevenue: number;
  eval: MiniParkEvaluation;
}

const ORTHO_DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

const PEEP_SHIRTS = ['#f43f5e', '#38bdf8', '#fbbf24', '#34d399', '#c084fc', '#fb923c', '#f8fafc'];

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MINI_PARK_SIZE && y < MINI_PARK_SIZE;
}

export function createEmptyGrid(): MiniParkCellKind[][] {
  const g: MiniParkCellKind[][] = [];
  for (let y = 0; y < MINI_PARK_SIZE; y++) {
    g.push(new Array<MiniParkCellKind>(MINI_PARK_SIZE).fill('empty'));
  }
  g[MINI_PARK_SIZE - 1][3] = 'gate';
  return g;
}

/**
 * Traces the roller coaster circuit starting at the first `coaster_station`:
 * Finds the longest simple cycle returning to `coaster_station` (`closedLoop = true`), or if
 * unclosed, the longest simple rail path extending out from the station.
 */
export function traceMiniCoaster(grid: readonly (readonly MiniParkCellKind[])[]): CoasterAnalysis {
  let station: { x: number; y: number } | null = null;
  for (let y = 0; y < MINI_PARK_SIZE && !station; y++) {
    for (let x = 0; x < MINI_PARK_SIZE; x++) {
      if (grid[y][x] === 'coaster_station') {
        station = { x, y };
        break;
      }
    }
  }
  if (!station) {
    const orphaned: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < MINI_PARK_SIZE; y++) {
      for (let x = 0; x < MINI_PARK_SIZE; x++) {
        if (isCoasterTrackPiece(grid[y][x])) orphaned.push({ x, y });
      }
    }
    return {
      hasStation: false,
      station: null,
      path: [],
      connectedIndices: [],
      disconnectedCoords: orphaned,
      closedLoop: false,
      trackTiles: 0,
      liftCount: 0,
      loopCount: 0,
      turns: 0,
      sceneryNearby: 0,
      excitement: 0,
      intensity: 0,
      nausea: 0,
    };
  }

  let bestClosed: CoasterCoord[] = [];
  let bestOpen: CoasterCoord[] = [{ x: station.x, y: station.y, kind: 'coaster_station' }];
  const visited = new Uint8Array(MINI_PARK_SIZE * MINI_PARK_SIZE);
  const stack: CoasterCoord[] = [{ x: station.x, y: station.y, kind: 'coaster_station' }];
  visited[station.y * MINI_PARK_SIZE + station.x] = 1;
  let stepGuard = 0;

  const dfs = (cx: number, cy: number): void => {
    if (++stepGuard > 1400) return;
    if (stack.length > bestOpen.length) {
      bestOpen = stack.map((p) => ({ ...p }));
    }
    for (const [dx, dy] of ORTHO_DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(nx, ny)) continue;
      if (nx === station!.x && ny === station!.y && stack.length >= 4) {
        if (stack.length > bestClosed.length) {
          bestClosed = stack.map((p) => ({ ...p }));
        }
        continue;
      }
      const k = grid[ny][nx];
      if (!isCoasterTrackPiece(k)) continue;
      const idx = ny * MINI_PARK_SIZE + nx;
      if (visited[idx]) continue;
      visited[idx] = 1;
      stack.push({ x: nx, y: ny, kind: k });
      dfs(nx, ny);
      stack.pop();
      visited[idx] = 0;
    }
  };

  dfs(station.x, station.y);
  const closedLoop = bestClosed.length >= 4;
  const path = closedLoop ? bestClosed : bestOpen;

  let liftCount = 0;
  let loopCount = 0;
  let turns = 0;
  const scenSet = new Set<number>();

  for (let i = 0; i < path.length; i++) {
    const cur = path[i];
    if (cur.kind === 'coaster_lift') liftCount++;
    if (cur.kind === 'coaster_loop') loopCount++;

    // Count direction bends
    if (path.length >= 3 && (closedLoop || (i > 0 && i < path.length - 1))) {
      const prev = path[(i - 1 + path.length) % path.length];
      const next = path[(i + 1) % path.length];
      const d1x = cur.x - prev.x;
      const d1y = cur.y - prev.y;
      const d2x = next.x - cur.x;
      const d2y = next.y - cur.y;
      if (d1x !== d2x || d1y !== d2y) turns++;
    }

    // Scenery & water rides flanking coaster add visual thrills!
    for (const [dx, dy] of ORTHO_DIRS) {
      const ax = cur.x + dx;
      const ay = cur.y + dy;
      if (!inBounds(ax, ay)) continue;
      const ak = grid[ay][ax];
      if (ak === 'garden' || ak === 'flume') scenSet.add(ay * MINI_PARK_SIZE + ax);
    }
  }

  const trackTiles = Math.max(0, path.length - 1);
  const baseEx =
    trackTiles * 0.42 +
    Math.min(3, liftCount) * 1.15 +
    Math.min(3, loopCount) * 1.65 +
    Math.min(6, turns) * 0.28 +
    Math.min(5, scenSet.size) * 0.45 +
    (closedLoop ? 2.2 : 0);
  const excitement = trackTiles === 0 ? 1.5 : Number(Math.min(10, baseEx).toFixed(1));
  const intensity = Number(Math.min(10, trackTiles * 0.25 + liftCount * 1.1 + loopCount * 2.1 + turns * 0.22).toFixed(1));
  const nausea = Number(Math.min(10, loopCount * 1.65 + turns * 0.2 + (loopCount > 2 ? (loopCount - 2) * 1.4 : 0)).toFixed(1));

  const connectedSet = new Set<number>();
  const connectedIndices: number[] = [];
  for (const pt of path) {
    const idx = pt.y * MINI_PARK_SIZE + pt.x;
    connectedSet.add(idx);
    connectedIndices.push(idx);
  }
  const disconnectedCoords: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < MINI_PARK_SIZE; y++) {
    for (let x = 0; x < MINI_PARK_SIZE; x++) {
      if (isCoasterTrackPiece(grid[y][x]) && !connectedSet.has(y * MINI_PARK_SIZE + x)) {
        disconnectedCoords.push({ x, y });
      }
    }
  }

  return {
    hasStation: true,
    station,
    path,
    connectedIndices,
    disconnectedCoords,
    closedLoop,
    trackTiles,
    liftCount,
    loopCount,
    turns,
    sceneryNearby: scenSet.size,
    excitement,
    intensity,
    nausea,
  };
}

/** BFS distances over walkable tiles (`gate` and `path`) starting at `gate`. */
export function computeReachableMask(grid: readonly (readonly MiniParkCellKind[])[]): {
  gate: { x: number; y: number } | null;
  dist: Int16Array;
} {
  let gate: { x: number; y: number } | null = null;
  for (let y = 0; y < MINI_PARK_SIZE && !gate; y++) {
    for (let x = 0; x < MINI_PARK_SIZE; x++) {
      if (grid[y][x] === 'gate') {
        gate = { x, y };
        break;
      }
    }
  }
  const dist = new Int16Array(MINI_PARK_SIZE * MINI_PARK_SIZE).fill(-1);
  if (!gate) return { gate: null, dist };

  const qx: number[] = [gate.x];
  const qy: number[] = [gate.y];
  dist[gate.y * MINI_PARK_SIZE + gate.x] = 0;
  let head = 0;
  while (head < qx.length) {
    const cx = qx[head];
    const cy = qy[head++];
    const d0 = dist[cy * MINI_PARK_SIZE + cx];
    for (const [dx, dy] of ORTHO_DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(nx, ny)) continue;
      const idx = ny * MINI_PARK_SIZE + nx;
      if (dist[idx] !== -1) continue;
      const k = grid[ny][nx];
      if (k === 'path' || k === 'gate') {
        dist[idx] = d0 + 1;
        qx.push(nx);
        qy.push(ny);
      }
    }
  }
  return { gate, dist };
}

function isAdjacentWalkable(dist: Int16Array, x: number, y: number): boolean {
  for (const [dx, dy] of ORTHO_DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (inBounds(nx, ny) && dist[ny * MINI_PARK_SIZE + nx] >= 0) return true;
  }
  return false;
}

export function computeCleanlinessPct(
  grid: readonly (readonly MiniParkCellKind[])[],
  litter?: readonly number[]
): number {
  if (!litter || litter.length === 0) return 100;
  let dirtyScore = 0;
  for (let y = 0; y < MINI_PARK_SIZE; y++) {
    for (let x = 0; x < MINI_PARK_SIZE; x++) {
      if (grid[y][x] === 'path') {
        dirtyScore += Math.min(3, litter[y * MINI_PARK_SIZE + x] ?? 0);
      }
    }
  }
  return Math.max(25, Math.min(100, Math.round(100 - dirtyScore * 4)));
}

function hasBenchBinNear(grid: readonly (readonly MiniParkCellKind[])[], cx: number, cy: number, radius = 2): boolean {
  for (let y = Math.max(0, cy - radius); y <= Math.min(MINI_PARK_SIZE - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(MINI_PARK_SIZE - 1, cx + radius); x++) {
      if (grid[y][x] === 'bench_bin') return true;
    }
  }
  return false;
}

/** Evaluates a miniature theme park layout into a 0-100 Score, 1-5 Stars, Challenges, and next tip. */
export function evaluateMiniPark(
  grid: readonly (readonly MiniParkCellKind[])[],
  guestBonus = 0,
  litter?: readonly number[]
): MiniParkEvaluation {
  const { gate, dist } = computeReachableMask(grid);
  const coaster = traceMiniCoaster(grid);

  let totalRides = 0;
  let reachableRides = 0;
  let reachableStalls = 0;
  let pathCount = 0;
  let sceneryCount = 0;
  let benchCount = 0;
  let budgetSpent = 0;
  const rideKinds = new Set<MiniParkCellKind>();
  const stallKinds = new Set<MiniParkCellKind>();

  for (let y = 0; y < MINI_PARK_SIZE; y++) {
    for (let x = 0; x < MINI_PARK_SIZE; x++) {
      const k = grid[y][x];
      budgetSpent += MINI_PARK_PIECES[k]?.cost ?? 0;
      if (k === 'path') pathCount++;
      else if (k === 'garden') sceneryCount++;
      else if (k === 'bench_bin') benchCount++;
      else if (isGuestAttraction(k)) {
        totalRides++;
        rideKinds.add(k);
        if (isAdjacentWalkable(dist, x, y)) reachableRides++;
      } else if (isFoodStall(k)) {
        if (isAdjacentWalkable(dist, x, y)) {
          reachableStalls++;
          stallKinds.add(k);
        }
      }
    }
  }

  const cleanlinessPct = computeCleanlinessPct(grid, litter);
  const cleanBonus = cleanlinessPct >= 92 ? 2 : cleanlinessPct >= 80 ? 1 : -Math.min(4, Math.floor((80 - cleanlinessPct) / 10));

  // Score breakdown (0..100):
  // 1) Connectivity & flow (0..22)
  const connScore =
    !gate || totalRides === 0
      ? 0
      : Math.round((reachableRides / totalRides) * 16 + Math.min(6, pathCount * 0.65));

  // 2) Coaster engineering (0..32)
  const coasterPts = !coaster.hasStation
    ? 0
    : Math.min(
        32,
        Math.round(
          (isAdjacentWalkable(dist, coaster.station!.x, coaster.station!.y) ? 6 : 2) +
            Math.min(10, coaster.trackTiles * 1.1) +
            (coaster.closedLoop ? 8 : 0) +
            Math.min(4, coaster.liftCount * 2 + coaster.loopCount * 2.5) +
            Math.min(4, coaster.sceneryNearby * 1.5)
        )
      );

  // 3) Ride variety (0..22)
  const varietyPts = Math.min(22, rideKinds.size * 5 + Math.min(2, totalRides - rideKinds.size));

  // 4) Guest amenities, scenery, cleanliness & happy guests (0..24)
  const amenitiesPts = Math.max(
    0,
    Math.min(
      24,
      Math.min(8, stallKinds.size * 4 + (reachableStalls > 2 ? 1 : 0)) +
        Math.min(5, Math.round(sceneryCount * 1.4)) +
        Math.min(4, benchCount * 2) +
        cleanBonus +
        Math.min(5, Math.round(guestBonus))
    )
  );

  const score = Math.max(0, Math.min(100, connScore + coasterPts + varietyPts + amenitiesPts));
  const stars: 0 | 1 | 2 | 3 | 4 | 5 =
    score >= 90 ? 5 : score >= 74 ? 4 : score >= 54 ? 3 : score >= 34 ? 2 : score >= 14 ? 1 : 0;

  const tierNames = [
    'Empty Plot',
    'Local Fairground',
    'Carnival Midway',
    'Adventure Park',
    'Resort Kingdom',
    '5★ Mega Theme Park',
  ];

  const challenges: MiniParkChallenge[] = [
    {
      id: 'links',
      label: 'Midway Circuit (4+ connected rides, 3+ types)',
      done: reachableRides >= 4 && rideKinds.size >= 3,
    },
    {
      id: 'coaster',
      label: '360° Coaster Loop (Lift + Loop, Ex ≥ 8.0)',
      done: coaster.closedLoop && coaster.loopCount >= 1 && coaster.liftCount >= 1 && coaster.excitement >= 8,
    },
    {
      id: 'hospitality',
      label: 'Dining, Benches & Clean Paths (≥85%)',
      done: stallKinds.size >= 2 && benchCount >= 1 && cleanlinessPct >= 85,
    },
    {
      id: 'kingdom',
      label: '5★ Mega Kingdom (90+ rating)',
      done: score >= 90,
    },
  ];

  let tip = 'Apply your blueprint to empower 3D city Theme Parks!';
  if (!gate) tip = 'Place a 🎟️ Park Gate so guests can enter your park.';
  else if (reachableRides === 0) tip = 'Place a ride (Ferris Wheel, Carousel, Coaster Station) and link it with 🛤️ Midway Path.';
  else if (reachableRides < totalRides) tip = 'Some rides are cut off! Connect every ride entrance with 🛤️ Midway Path.';
  else if (!coaster.hasStation && coaster.disconnectedCoords.length > 0) tip = 'Place a 🚉 Coaster Station on your tracks to power the coaster.';
  else if (!coaster.hasStation) tip = 'Build a 🚉 Coaster Station + custom 🎢 track loop for massive Thrill points!';
  else if (!coaster.closedLoop) {
    tip =
      coaster.disconnectedCoords.length > 0
        ? `Loop your 🎢 Coaster Track back into 🚉 Station — ${coaster.disconnectedCoords.length} loose rail(s) unlinked!`
        : 'Loop your 🎢 Coaster Track back into the 🚉 Station to close the circuit (+8 pts)!';
  } else if (coaster.disconnectedCoords.length > 0) tip = `${coaster.disconnectedCoords.length} spare coaster rail(s) are outside your closed loop (clear or connect them).`;
  else if (coaster.loopCount === 0 || coaster.liftCount === 0) tip = 'Upgrade a coaster cell with ⛰️ Lift Hill and 🌀 360° Loop!';
  else if (reachableStalls === 0) tip = 'Connect a 🍔 Food Cart or 🍦 Gelato Shop along a Midway Path for hungry Peeps.';
  else if (cleanlinessPct < 85) tip = 'Path litter spotted! Place a 🛋️ Bench & Bin near food carts to keep paths spotless.';
  else if (sceneryCount < 2 || benchCount === 0) tip = 'Tuck 🌳 Gardens beside your coaster & add a 🛋️ Bench & Bin on the path.';

  return {
    score,
    stars,
    tierName: tierNames[stars],
    reachableRides,
    totalRides,
    reachableStalls,
    coaster,
    distinctRideKinds: rideKinds.size,
    sceneryCount,
    amenitiesCount: reachableStalls + benchCount,
    cleanlinessPct,
    budgetSpent,
    challenges,
    tip,
  };
}

export function createPresetGrid(preset: 'starter' | 'pro_loop' | 'empty'): MiniParkCellKind[][] {
  if (preset === 'empty') return createEmptyGrid();
  if (preset === 'starter') {
    return decodePresetRows([
      '.CCCCCC.', // y=0 Top Coaster Run
      '.Lgg..O.', // y=1 Lift Hill (1,1) & 360° Loop (6,1) beside Gardens
      '.CCSCCC.', // y=2 Return Track linking Station (3,2) -> CLOSED 14-tile Loop!
      '.gppppg.', // y=3 Cobble Midway touching Station (3,2)
      '.FpBpKp.', // y=4 Ferris (1,4), Burger (3,4), Carousel (5,4)
      '..ppIp..', // y=5 Paths + Gelato (4,5)
      '..bpg...', // y=6 Bench (2,6), Path (3,6), Garden (4,6)
      '...G....', // y=7 Gate (3,7)
    ]);
  }
  // 'pro_loop': 4★–5★ showcase theme park with closed 360° coaster wrapping Fountain Gardens, Ferris, Carousel & Splash Flume!
  return decodePresetRows([
    '.LCOCOC.', // y=0 Lift (1,0) - Track - Loop (3,0) - Track - Loop (5,0) - Track
    '.C.gg.C.', // y=1 Gardens (3,1)&(4,1) inside loop
    '.CCSCCC.', // y=2 Closed 14-cell coaster loop back into Station (3,2)!
    '.FppppW.', // y=3 Ferris (1,3), Midway (2..5,3) touching Station, Splash Flume (6,3)
    '.KpBpIp.', // y=4 Carousel (1,4), Burger (3,4), Gelato (5,4), Paths (2,4),(4,4),(6,4)
    '..pppb..', // y=5 Paths + Bench & Bin (5,5)
    '..gppg..', // y=6 Gardens flanking entrance walk (3,6),(4,6)
    '...G....', // y=7 Entrance Gate (3,7)
  ]);
}

const CHAR_TO_KIND: Record<string, MiniParkCellKind> = {
  '.': 'empty',
  G: 'gate',
  p: 'path',
  S: 'coaster_station',
  C: 'coaster_track',
  L: 'coaster_lift',
  O: 'coaster_loop',
  F: 'ferris',
  K: 'carousel',
  W: 'flume',
  B: 'burger',
  I: 'ice_cream',
  g: 'garden',
  b: 'bench_bin',
};

const KIND_TO_CHAR: Record<MiniParkCellKind, string> = Object.fromEntries(
  Object.entries(CHAR_TO_KIND).map(([ch, k]) => [k, ch])
) as Record<MiniParkCellKind, string>;

function decodePresetRows(rows: readonly string[]): MiniParkCellKind[][] {
  const g: MiniParkCellKind[][] = [];
  for (let y = 0; y < MINI_PARK_SIZE; y++) {
    const line = rows[y] ?? '........';
    const row: MiniParkCellKind[] = [];
    for (let x = 0; x < MINI_PARK_SIZE; x++) {
      row.push(CHAR_TO_KIND[line[x]] ?? 'empty');
    }
    g.push(row);
  }
  return g;
}

export function encodeMiniParkGrid(grid: readonly (readonly MiniParkCellKind[])[]): string {
  return grid.map((r) => r.map((k) => KIND_TO_CHAR[k] ?? '.').join('')).join('/');
}

export function decodeMiniParkGrid(code: string | undefined): MiniParkCellKind[][] {
  if (!code) return createPresetGrid('starter');
  const rows = code.split('/');
  if (rows.length !== MINI_PARK_SIZE) return createPresetGrid('starter');
  return decodePresetRows(rows);
}

/** Creates a live runtime from saved `ThemeParkMiniGameData` (or Starter Park by default). */
export function createMiniParkRuntime(saved?: ThemeParkMiniGameData): MiniParkRuntime {
  const grid = saved?.gridCode ? decodeMiniParkGrid(saved.gridCode) : createPresetGrid('starter');
  const palette: ThemeParkPaletteId = saved?.palette ?? 'classic_crimson';
  const dispatchMode: ThemeParkDispatchMode = saved?.dispatchMode ?? 'balanced';
  const litter = new Array<number>(MINI_PARK_SIZE * MINI_PARK_SIZE).fill(0);
  const evalRes = evaluateMiniPark(grid, Math.min(6, (saved?.ridersServed ?? 0) * 0.25), litter);
  return {
    grid,
    litter,
    budgetLeft: Math.max(0, INITIAL_MINI_BUDGET - evalRes.budgetSpent),
    palette,
    dispatchMode,
    simTimeSec: 0,
    paused: false,
    speed: 1,
    peeps: [],
    bursts: [],
    nextPeepId: 1,
    spawnAccumSec: 0.75,
    coasterProgress: 0,
    ridersServed: saved?.ridersServed ?? 0,
    snacksSold: 0,
    parkRevenue: 0,
    eval: evalRes,
  };
}

/** Runs brief UI warmup steps so an opened preset park immediately shows active Peeps strolling & riding. */
export function warmupMiniParkRuntime(rt: MiniParkRuntime, totalSec = 3.2): void {
  const steps = Math.max(1, Math.round(totalSec / 0.1));
  for (let i = 0; i < steps; i++) {
    stepMiniParkRuntime(rt, 0.1);
  }
}

/** Applies a single grid tool edit cleanly respecting mini-park budget & single-Gate invariant. */
export function applyMiniParkEdit(
  rt: MiniParkRuntime,
  gx: number,
  gy: number,
  tool: MiniParkCellKind
): { ok: boolean; reason?: string } {
  if (!inBounds(gx, gy)) return { ok: false, reason: 'Out of bounds' };
  const prev = rt.grid[gy][gx];
  if (prev === tool) return { ok: false };
  if (!rt.litter || rt.litter.length !== MINI_PARK_SIZE * MINI_PARK_SIZE) {
    rt.litter = new Array<number>(MINI_PARK_SIZE * MINI_PARK_SIZE).fill(0);
  }

  if (prev === 'gate' && tool !== 'gate') {
    return { ok: false, reason: 'Move the Park Gate by placing 🎟️ Gate on another edge tile first.' };
  }
  const piece = MINI_PARK_PIECES[tool];
  if (tool === 'gate') {
    // Move existing gate rather than duplicating
    for (let y = 0; y < MINI_PARK_SIZE; y++) {
      for (let x = 0; x < MINI_PARK_SIZE; x++) {
        if (rt.grid[y][x] === 'gate') rt.grid[y][x] = 'path';
      }
    }
    rt.grid[gy][gx] = 'gate';
    rt.litter[gy * MINI_PARK_SIZE + gx] = 0;
    rt.eval = evaluateMiniPark(rt.grid, Math.min(6, rt.ridersServed * 0.25), rt.litter);
    return { ok: true };
  }

  const refund = Math.floor((MINI_PARK_PIECES[prev]?.cost ?? 0) * 0.5);
  const netCost = piece.cost - refund;
  if (netCost > rt.budgetLeft) {
    return { ok: false, reason: `Need ${piece.cost}🪙 (have ${rt.budgetLeft}🪙 left)` };
  }

  // Max 1 Coaster Station cleanly keeps track tracer unambiguous
  if (tool === 'coaster_station') {
    for (let y = 0; y < MINI_PARK_SIZE; y++) {
      for (let x = 0; x < MINI_PARK_SIZE; x++) {
        if ((x !== gx || y !== gy) && rt.grid[y][x] === 'coaster_station') {
          rt.grid[y][x] = 'coaster_track';
        }
      }
    }
  }

  rt.budgetLeft = Math.max(0, rt.budgetLeft - netCost);
  rt.grid[gy][gx] = tool;
  rt.litter[gy * MINI_PARK_SIZE + gx] = 0;

  // Placing a Bench & Bin sweeps clean litter within 2 tiles!
  if (tool === 'bench_bin') {
    let swept = 0;
    for (let y = Math.max(0, gy - 2); y <= Math.min(MINI_PARK_SIZE - 1, gy + 2); y++) {
      for (let x = Math.max(0, gx - 2); x <= Math.min(MINI_PARK_SIZE - 1, gx + 2); x++) {
        const idx = y * MINI_PARK_SIZE + x;
        if (rt.litter[idx] > 0) {
          swept += rt.litter[idx];
          rt.litter[idx] = 0;
        }
      }
    }
    if (swept > 0) {
      rt.bursts.push({ x: gx, y: gy, text: '♻️ Clean!', color: '#4ade80', ttl: 1.2, maxTtl: 1.2 });
    }
  }

  rt.eval = evaluateMiniPark(rt.grid, Math.min(6, rt.ridersServed * 0.25), rt.litter);
  return { ok: true };
}

function findWalkPath(
  grid: readonly (readonly MiniParkCellKind[])[],
  sx: number,
  sy: number,
  goals: Array<{ x: number; y: number }>
): Array<{ x: number; y: number }> {
  if (goals.length === 0) return [];
  const goalSet = new Set(goals.map((g) => g.y * MINI_PARK_SIZE + g.x));
  const parent = new Int16Array(MINI_PARK_SIZE * MINI_PARK_SIZE).fill(-1);
  const visited = new Uint8Array(MINI_PARK_SIZE * MINI_PARK_SIZE);
  const startIdx = sy * MINI_PARK_SIZE + sx;
  visited[startIdx] = 1;
  const q: number[] = [startIdx];
  let found = -1;
  let head = 0;
  while (head < q.length) {
    const cur = q[head++];
    if (goalSet.has(cur) && cur !== startIdx) {
      found = cur;
      break;
    }
    const cx = cur % MINI_PARK_SIZE;
    const cy = (cur / MINI_PARK_SIZE) | 0;
    for (const [dx, dy] of ORTHO_DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(nx, ny)) continue;
      const nIdx = ny * MINI_PARK_SIZE + nx;
      if (visited[nIdx]) continue;
      const k = grid[ny][nx];
      if (k === 'path' || k === 'gate') {
        visited[nIdx] = 1;
        parent[nIdx] = cur;
        q.push(nIdx);
      }
    }
  }
  if (found < 0) return [];
  const out: Array<{ x: number; y: number }> = [];
  let cur = found;
  while (cur !== -1 && cur !== startIdx) {
    out.push({ x: cur % MINI_PARK_SIZE, y: (cur / MINI_PARK_SIZE) | 0 });
    cur = parent[cur];
  }
  out.reverse();
  return out;
}

function adjacentStandTiles(
  grid: readonly (readonly MiniParkCellKind[])[],
  dist: Int16Array,
  pred: (k: MiniParkCellKind) => boolean
): Array<{ x: number; y: number; tileX: number; tileY: number; targetKind: MiniParkCellKind }> {
  const res: Array<{ x: number; y: number; tileX: number; tileY: number; targetKind: MiniParkCellKind }> = [];
  for (let y = 0; y < MINI_PARK_SIZE; y++) {
    for (let x = 0; x < MINI_PARK_SIZE; x++) {
      const k = grid[y][x];
      if (!pred(k)) continue;
      for (const [dx, dy] of ORTHO_DIRS) {
        const ax = x + dx;
        const ay = y + dy;
        if (inBounds(ax, ay) && dist[ay * MINI_PARK_SIZE + ax] >= 0) {
          res.push({ x: ax, y: ay, tileX: x, tileY: y, targetKind: k });
          break;
        }
      }
    }
  }
  return res;
}

/** Returns queuing & active rider counts keyed by `tileY * 8 + tileX` for live UI overlays. */
export function getAttractionActivity(rt: MiniParkRuntime): {
  queueByCell: Int16Array;
  ridingByCell: Int16Array;
} {
  const queueByCell = new Int16Array(MINI_PARK_SIZE * MINI_PARK_SIZE);
  const ridingByCell = new Int16Array(MINI_PARK_SIZE * MINI_PARK_SIZE);
  for (const p of rt.peeps) {
    if (!p.targetRideTile) continue;
    const idx = p.targetRideTile.y * MINI_PARK_SIZE + p.targetRideTile.x;
    if (idx < 0 || idx >= queueByCell.length) continue;
    if (p.state === 'queuing') queueByCell[idx]++;
    else if (p.state === 'riding') ridingByCell[idx]++;
  }
  return { queueByCell, ridingByCell };
}

/** Human-readable live inspection note for hovered or keyboard-selected cells. */
export function describeMiniParkCell(rt: MiniParkRuntime, gx: number, gy: number): string {
  if (!inBounds(gx, gy)) return '';
  const k = rt.grid[gy][gx];
  const piece = MINI_PARK_PIECES[k];
  const { dist } = computeReachableMask(rt.grid);
  const { queueByCell, ridingByCell } = getAttractionActivity(rt);
  const idx = gy * MINI_PARK_SIZE + gx;
  const connSet = new Set(rt.eval.coaster.connectedIndices);

  if (k === 'empty') return `Turf (${gx},${gy}) — Click to build ${MINI_PARK_PIECES.path.label} / selected piece`;
  if (k === 'gate') return `🎟️ Entrance Gate (${gx},${gy}) — ${rt.peeps.length} guests active · ${rt.eval.reachableRides}/${rt.eval.totalRides} rides linked`;
  if (k === 'path') {
    const lit = rt.litter?.[idx] ?? 0;
    const reachable = dist[idx] >= 0;
    const litNote = lit > 0 ? ` · 🍬 ${lit} wrapper(s) — add 🛋️ Bench & Bin nearby` : ' · ✨ Spotless';
    return `🛤️ Midway Path (${gx},${gy})${reachable ? ' · Linked to Gate' : ' · ⚠️ Disconnected from Gate'}${litNote}`;
  }
  if (isCoasterTrackPiece(k)) {
    const linked = connSet.has(idx);
    const boost = k === 'coaster_loop' ? '+2.4 Excitement · 360° Inversion' : k === 'coaster_lift' ? '+1.6 Excitement · Gravity Drop Peak' : '+0.7 Excitement';
    return `${piece.icon} ${piece.label} (${gx},${gy}) · ${linked ? (rt.eval.coaster.closedLoop ? '✅ In Closed Loop' : '🔗 Linked to Station (close loop!)') : '⚠️ Loose Rail — connect to Station'} · ${boost}`;
  }
  if (k === 'coaster_station') {
    const reachable = isAdjacentWalkable(dist, gx, gy);
    const c = rt.eval.coaster;
    const status = !reachable ? '⚠️ Connect Path beside Station' : c.trackTiles < 2 ? '⚠️ Add 2+ Coaster Rails!' : c.closedLoop ? `✅ Closed ${c.trackTiles}-rail Loop (Ex ${c.excitement}/10)` : `🔗 Open Shuttle (${c.trackTiles} rails)`;
    return `🚉 Coaster Station (${gx},${gy}) · ${status} · Queue ${queueByCell[idx]} / On Ride ${ridingByCell[idx]}`;
  }
  if (isGuestAttraction(k)) {
    const reachable = isAdjacentWalkable(dist, gx, gy);
    return `${piece.icon} ${piece.label} (${gx},${gy}) · ${reachable ? '✅ Linked' : '⚠️ Needs Path beside it'} · ${piece.ticketPrice}🪙/ride · Queue ${queueByCell[idx]} / Riding ${ridingByCell[idx]}`;
  }
  if (isFoodStall(k)) {
    const reachable = isAdjacentWalkable(dist, gx, gy);
    const protectedBin = hasBenchBinNear(rt.grid, gx, gy, 2);
    return `${piece.icon} ${piece.label} (${gx},${gy}) · ${reachable ? '✅ Linked' : '⚠️ Needs Path'} · ${piece.ticketPrice}🪙/snack · ${protectedBin ? '♻️ Covered by Bin' : '⚠️ Add Bench & Bin nearby for litter'}`;
  }
  if (k === 'garden') {
    let nearCoaster = false;
    for (const [dx, dy] of ORTHO_DIRS) {
      if (inBounds(gx + dx, gy + dy) && isCoasterPiece(rt.grid[gy + dy][gx + dx])) nearCoaster = true;
    }
    return `🌳 Fountain & Trees (${gx},${gy}) · ${nearCoaster ? '✨ Boosting adjacent Coaster Thrill!' : 'Place beside Coaster Track for Scenery Thrill'}`;
  }
  return `🛋️ Bench & Bin (${gx},${gy}) · Sweeps litter within 2 tiles & rests dizzy Peeps`;
}

/** Advances coaster train motion, Peep walking/queuing/riding/resting, litter & bursts by `dtSec`. */
export function stepMiniParkRuntime(rt: MiniParkRuntime, rawDtSec: number): void {
  const dt = Math.min(0.1, Math.max(0, rawDtSec)) * (rt.paused ? 0 : rt.speed);
  rt.simTimeSec += dt;
  if (!rt.litter || rt.litter.length !== MINI_PARK_SIZE * MINI_PARK_SIZE) {
    rt.litter = new Array<number>(MINI_PARK_SIZE * MINI_PARK_SIZE).fill(0);
  }

  // Fade popups smoothly even if paused slowly or running
  for (let i = rt.bursts.length - 1; i >= 0; i--) {
    rt.bursts[i].ttl -= Math.max(0.016, dt);
    if (rt.bursts[i].ttl <= 0) rt.bursts.splice(i, 1);
  }
  if (dt <= 0) return;

  // Advance miniature coaster train along custom circuit with realistic hill/drop speed modulation
  const coaster = rt.eval.coaster;
  const prevProg = rt.coasterProgress;
  if (coaster.hasStation && coaster.path.length >= 2) {
    const len = coaster.path.length;
    const curNode = coaster.path[Math.floor(prevProg) % len];
    const slopeMult = curNode?.kind === 'coaster_lift' ? 0.72 : curNode?.kind === 'coaster_loop' ? 1.35 : 1.05;
    const modeMult = rt.dispatchMode === 'turbo' ? 1.45 : rt.dispatchMode === 'relaxed' ? 0.72 : 1.0;
    const stepLen = dt * (1.85 + coaster.excitement * 0.14) * modeMult * slopeMult;
    rt.coasterProgress += stepLen;
    const maxP = coaster.closedLoop ? len : Math.max(1, (len - 1) * 2);
    if (rt.coasterProgress >= maxP) rt.coasterProgress -= maxP;
  }

  const { gate, dist } = computeReachableMask(rt.grid);
  if (!gate) return;

  const coasterOperational = coaster.hasStation && coaster.trackTiles >= 2;
  const rideEntries = adjacentStandTiles(
    rt.grid,
    dist,
    (k) => isGuestAttraction(k) && (k !== 'coaster_station' || coasterOperational)
  );
  const stallEntries = adjacentStandTiles(rt.grid, dist, isFoodStall);
  const benchEntries = adjacentStandTiles(rt.grid, dist, (k) => k === 'bench_bin');

  // Spawn eager mini-guests at Entrance Gate proportional to reachable rides
  const targetPeeps = Math.min(28, 4 + rt.eval.reachableRides * 5 + Math.floor(rt.eval.score / 12));
  rt.spawnAccumSec += dt;
  const spawnInterval = Math.max(0.32, 1.25 - rt.eval.reachableRides * 0.16);
  if (rt.spawnAccumSec >= spawnInterval && rt.peeps.length < targetPeeps && rideEntries.length > 0) {
    rt.spawnAccumSec = 0;
    const pick = rideEntries[rt.nextPeepId % rideEntries.length];
    const route = findWalkPath(rt.grid, gate.x, gate.y, [pick]);
    if (route.length > 0 || (pick.x === gate.x && pick.y === gate.y)) {
      rt.peeps.push({
        id: rt.nextPeepId++,
        x: gate.x,
        y: gate.y,
        targetX: pick.x,
        targetY: pick.y,
        targetRideTile: { x: pick.tileX, y: pick.tileY },
        route,
        state: 'walking',
        rideTimer: 0,
        happiness: 78,
        hunger: 15,
        energy: 100,
        nausea: 0,
        ridesTaken: 0,
        cashSpent: 0,
        shirtHex: PEEP_SHIRTS[rt.nextPeepId % PEEP_SHIRTS.length],
        moodIcon: '🎟️',
        thought: `Off to ${MINI_PARK_PIECES[pick.targetKind].shortLabel}!`,
      });
    }
  }

  // Update every Peep
  for (let i = rt.peeps.length - 1; i >= 0; i--) {
    const p = rt.peeps[i];

    if (p.state === 'queuing') {
      p.rideTimer -= dt;
      if (p.rideTimer <= 0) {
        const gx = Math.round(p.x);
        const gy = Math.round(p.y);
        const adjRide = rideEntries.find((e) => e.x === gx && e.y === gy);
        if (!adjRide) {
          p.state = 'leaving';
          p.route = findWalkPath(rt.grid, gx, gy, [gate]);
          continue;
        }
        p.state = 'riding';
        p.rideTimer = adjRide.targetKind === 'coaster_station' ? 1.75 : 1.45;
        p.targetRideTile = { x: adjRide.tileX, y: adjRide.tileY };
        rt.ridersServed++;
        const rawPrice = MINI_PARK_PIECES[adjRide.targetKind].ticketPrice;
        const rev = adjRide.targetKind === 'coaster_station' && !coaster.closedLoop ? Math.max(6, rawPrice - 4) : rawPrice;
        rt.parkRevenue += rev;
        p.cashSpent += rev;
        p.moodIcon = '🤩';
        p.thought = `Riding ${MINI_PARK_PIECES[adjRide.targetKind].shortLabel}!`;
        const burstTxt = adjRide.targetKind === 'coaster_station' ? (coaster.closedLoop ? '🎢 🤩!' : `+${rev}🪙`) : `+${rev}🪙`;
        rt.bursts.push({ x: gx, y: gy, text: burstTxt, color: '#38bdf8', ttl: 1.25, maxTtl: 1.25 });
      }
      continue;
    }

    if (p.state === 'resting') {
      p.rideTimer -= dt;
      if (p.rideTimer <= 0) {
        p.energy = 100;
        p.nausea = 0;
        p.happiness = Math.min(100, p.happiness + 8);
        p.moodIcon = '😌';
        p.thought = 'Refreshed & ready!';
        const gx = Math.round(p.x);
        const gy = Math.round(p.y);
        rt.bursts.push({ x: gx, y: gy, text: '😌 +Energy', color: '#86efac', ttl: 1.0, maxTtl: 1.0 });
        if (p.ridesTaken < 3 && rideEntries.length > 0) {
          const next = rideEntries[(p.id + p.ridesTaken * 2) % rideEntries.length];
          p.state = 'walking';
          p.targetX = next.x;
          p.targetY = next.y;
          p.targetRideTile = { x: next.tileX, y: next.tileY };
          p.route = findWalkPath(rt.grid, gx, gy, [next]);
        } else {
          p.state = 'leaving';
          p.targetX = gate.x;
          p.targetY = gate.y;
          p.targetRideTile = undefined;
          p.route = findWalkPath(rt.grid, gx, gy, [gate]);
        }
      }
      continue;
    }

    if (p.state === 'riding') {
      p.rideTimer -= dt;
      if (p.rideTimer <= 0) {
        p.ridesTaken++;
        const cleanPenalty = rt.eval.cleanlinessPct < 80 ? -4 : 0;
        p.happiness = Math.max(20, Math.min(100, p.happiness + 14 + cleanPenalty));
        p.hunger = Math.min(100, p.hunger + 34);
        p.energy = Math.max(10, p.energy - 28);
        if (p.targetRideTile) {
          const tk = rt.grid[p.targetRideTile.y]?.[p.targetRideTile.x];
          if (tk === 'coaster_station') p.nausea = Math.min(100, p.nausea + Math.round(coaster.nausea * 5));
        }
        p.moodIcon = p.nausea >= 45 || p.energy <= 38 ? '😵‍💫' : p.hunger >= 52 ? '🍔' : '🤩';
        p.targetRideTile = undefined;

        let nextDest: { x: number; y: number; tileX?: number; tileY?: number } | null = null;
        if ((p.nausea >= 45 || p.energy <= 38) && benchEntries.length > 0) {
          const b = benchEntries[(p.id + p.ridesTaken) % benchEntries.length];
          nextDest = b;
          p.state = 'walking';
          p.thought = 'Need a Bench break';
        } else if (p.hunger >= 52 && stallEntries.length > 0) {
          const s = stallEntries[(p.id + p.ridesTaken) % stallEntries.length];
          nextDest = s;
          p.state = 'walking';
          p.thought = `Craving ${MINI_PARK_PIECES[s.targetKind].shortLabel}`;
        } else if (p.ridesTaken < 3 && rideEntries.length > 0) {
          const r = rideEntries[(p.id + p.ridesTaken * 3) % rideEntries.length];
          nextDest = r;
          p.state = 'walking';
          p.targetRideTile = { x: r.tileX, y: r.tileY };
          p.thought = `Heading to ${MINI_PARK_PIECES[r.targetKind].shortLabel}`;
        } else {
          nextDest = { x: gate.x, y: gate.y };
          p.state = 'leaving';
          p.thought = 'Great day at the park!';
        }
        p.targetX = nextDest.x;
        p.targetY = nextDest.y;
        p.route = findWalkPath(rt.grid, Math.round(p.x), Math.round(p.y), [nextDest]);
      }
      continue;
    }

    // Walking along grid waypoints
    const nextStep = p.route[0];
    if (!nextStep) {
      const gx = Math.round(p.x);
      const gy = Math.round(p.y);
      if (p.state === 'leaving') {
        rt.bursts.push({ x: gx, y: gy, text: p.happiness >= 85 ? '❤️' : '👋', color: '#f472b6', ttl: 1.0, maxTtl: 1.0 });
        rt.peeps.splice(i, 1);
        continue;
      }
      const adjBench = benchEntries.find((e) => e.x === gx && e.y === gy);
      const adjRide = rideEntries.find((e) => e.x === gx && e.y === gy);
      const adjStall = stallEntries.find((e) => e.x === gx && e.y === gy);
      if ((p.nausea >= 45 || p.energy <= 38) && adjBench) {
        p.state = 'resting';
        p.rideTimer = 1.25;
        p.moodIcon = '🛋️';
        p.thought = 'Resting on bench';
      } else if (p.hunger >= 52 && adjStall) {
        p.hunger = 0;
        p.happiness = Math.min(100, p.happiness + 10);
        rt.snacksSold++;
        const rev = MINI_PARK_PIECES[adjStall.targetKind].ticketPrice;
        rt.parkRevenue += rev;
        p.cashSpent += rev;
        p.moodIcon = '😋';
        p.thought = `Yum! ${MINI_PARK_PIECES[adjStall.targetKind].shortLabel}`;
        if (!hasBenchBinNear(rt.grid, gx, gy, 2) && rt.grid[gy][gx] === 'path') {
          const pIdx = gy * MINI_PARK_SIZE + gx;
          rt.litter[pIdx] = Math.min(3, (rt.litter[pIdx] ?? 0) + 1);
        }
        rt.bursts.push({ x: gx, y: gy, text: `+${rev}🪙`, color: '#fde047', ttl: 1.2, maxTtl: 1.2 });
        if (p.ridesTaken < 3 && rideEntries.length > 0) {
          const next = rideEntries[(p.id + p.ridesTaken + 1) % rideEntries.length];
          p.targetX = next.x;
          p.targetY = next.y;
          p.targetRideTile = { x: next.tileX, y: next.tileY };
          p.route = findWalkPath(rt.grid, gx, gy, [next]);
        } else {
          p.state = 'leaving';
          p.targetX = gate.x;
          p.targetY = gate.y;
          p.targetRideTile = undefined;
          p.route = findWalkPath(rt.grid, gx, gy, [gate]);
        }
      } else if (adjRide) {
        p.targetRideTile = { x: adjRide.tileX, y: adjRide.tileY };
        const busyCount = rt.peeps.filter(
          (o) => o !== p && o.state === 'riding' && o.targetRideTile?.x === adjRide.tileX && o.targetRideTile?.y === adjRide.tileY
        ).length;
        if (busyCount > 0) {
          p.state = 'queuing';
          p.rideTimer = 0.42;
          p.moodIcon = '⏳';
          p.thought = `In queue for ${MINI_PARK_PIECES[adjRide.targetKind].shortLabel}`;
        } else {
          p.state = 'riding';
          p.rideTimer = adjRide.targetKind === 'coaster_station' ? 1.7 : 1.4;
          rt.ridersServed++;
          const rawPrice = MINI_PARK_PIECES[adjRide.targetKind].ticketPrice;
          const rev = adjRide.targetKind === 'coaster_station' && !coaster.closedLoop ? Math.max(6, rawPrice - 4) : rawPrice;
          rt.parkRevenue += rev;
          p.cashSpent += rev;
          p.moodIcon = '🤩';
          p.thought = `Riding ${MINI_PARK_PIECES[adjRide.targetKind].shortLabel}!`;
          const burstTxt = adjRide.targetKind === 'coaster_station' ? (coaster.closedLoop ? '🎢 🤩!' : `+${rev}🪙`) : `+${rev}🪙`;
          rt.bursts.push({ x: gx, y: gy, text: burstTxt, color: '#38bdf8', ttl: 1.3, maxTtl: 1.3 });
        }
      } else {
        p.state = 'leaving';
        p.targetRideTile = undefined;
        p.route = findWalkPath(rt.grid, gx, gy, [gate]);
        if (p.route.length === 0) rt.peeps.splice(i, 1);
      }
      continue;
    }

    const dx = nextStep.x - p.x;
    const dy = nextStep.y - p.y;
    const d = Math.hypot(dx, dy);
    const step = 2.0 * dt;
    if (d <= step) {
      p.x = nextStep.x;
      p.y = nextStep.y;
      p.route.shift();
      // Litter slows walking mood slightly
      if (rt.grid[nextStep.y]?.[nextStep.x] === 'path' && (rt.litter[nextStep.y * MINI_PARK_SIZE + nextStep.x] ?? 0) >= 2) {
        p.happiness = Math.max(25, p.happiness - 2);
        p.thought = 'Path needs a trash bin!';
      }
    } else {
      p.x += (dx / d) * step;
      p.y += (dy / d) * step;
    }
  }

  rt.eval = evaluateMiniPark(rt.grid, Math.min(6, rt.ridersServed * 0.25), rt.litter);
}

/** Exports runtime into compact serializable `ThemeParkMiniGameData` stored on Civilization. */
export function exportMiniParkData(rt: MiniParkRuntime): ThemeParkMiniGameData {
  rt.eval = evaluateMiniPark(rt.grid, Math.min(6, rt.ridersServed * 0.25), rt.litter);
  return {
    gridCode: encodeMiniParkGrid(rt.grid),
    rating: rt.eval.score,
    stars: rt.eval.stars,
    tierName: rt.eval.tierName,
    palette: rt.palette,
    dispatchMode: rt.dispatchMode,
    coasterClosed: rt.eval.coaster.closedLoop,
    coasterExcitement: rt.eval.coaster.excitement,
    ridersServed: rt.ridersServed,
  };
}

export interface CompiledParkPiece {
  dx: number;
  dy: number;
  w: number;
  h: number;
  structure: StructureType;
  parkStyle?: ParkStyle;
  rot: 0 | 1 | 2 | 3;
  sourceKind: MiniParkCellKind;
}

export interface CompiledParkBlueprint {
  width: number;
  height: number;
  rot: 0 | 1 | 2 | 3;
  pieces: CompiledParkPiece[];
  /** Outer perimeter tile adjacent to the Gate entrance for road hookup. */
  entranceLocal: { dx: number; dy: number };
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  minEra: EraId;
  attractionsLabel: string;
}

/**
 * Compiles an `8×8` Mini-Park Studio grid into a non-overlapping, walkable, utility-conducting
 * 3D city Theme Park complex (`roller_coaster`, `ferris_wheel`, `water_park`, `theme_plaza`,
 * `theme_park_gate`, `bistro`, `market`, `park`, and `pedestrian_street` walkways).
 */
export function compileMiniParkBlueprint(
  grid: readonly (readonly MiniParkCellKind[])[],
  rot: 0 | 1 | 2 | 3 = 0
): CompiledParkBlueprint {
  const SCRATCH = 18;
  const occ = new Int16Array(SCRATCH * SCRATCH).fill(-1);
  const placed: CompiledParkPiece[] = [];

  const canFit = (x0: number, y0: number, w: number, h: number, pad: number): boolean => {
    if (x0 < 1 || y0 < 1 || x0 + w > SCRATCH - 1 || y0 + h > SCRATCH - 1) return false;
    const px0 = Math.max(0, x0 - pad);
    const py0 = Math.max(0, y0 - pad);
    const px1 = Math.min(SCRATCH - 1, x0 + w - 1 + pad);
    const py1 = Math.min(SCRATCH - 1, y0 + h - 1 + pad);
    for (let y = py0; y <= py1; y++) {
      for (let x = px0; x <= px1; x++) {
        if (occ[y * SCRATCH + x] !== -1) return false;
      }
    }
    return true;
  };

  const placePiece = (
    w: number,
    h: number,
    targetCx: number,
    targetCy: number,
    structure: StructureType,
    sourceKind: MiniParkCellKind,
    pieceRot: 0 | 1 | 2 | 3,
    parkStyle?: ParkStyle,
    preferGap = 0
  ): CompiledParkPiece | null => {
    const idealX = Math.round(targetCx - w * 0.5);
    const idealY = Math.round(targetCy - h * 0.5);
    for (const pad of preferGap > 0 ? [preferGap, 0] : [0]) {
      let bestX = -1;
      let bestY = -1;
      let bestDist = Infinity;
      for (let y = 1; y <= SCRATCH - 1 - h; y++) {
        for (let x = 1; x <= SCRATCH - 1 - w; x++) {
          if (!canFit(x, y, w, h, pad)) continue;
          const d = (x - idealX) ** 2 + (y - idealY) ** 2;
          if (d < bestDist) {
            bestDist = d;
            bestX = x;
            bestY = y;
          }
        }
      }
      if (bestX >= 0) {
        const idx = placed.length;
        const item: CompiledParkPiece = {
          dx: bestX,
          dy: bestY,
          w,
          h,
          structure,
          ...(parkStyle ? { parkStyle } : {}),
          rot: pieceRot,
          sourceKind,
        };
        placed.push(item);
        for (let dy = 0; dy < h; dy++) {
          for (let dx = 0; dx < w; dx++) {
            occ[(bestY + dy) * SCRATCH + (bestX + dx)] = idx;
          }
        }
        return item;
      }
    }
    return null;
  };

  const scalePos = (gx: number, gy: number): [number, number] => [
    2 + gx * 1.6,
    2 + gy * 1.6,
  ];

  // Collect source pieces by role
  const coaster = traceMiniCoaster(grid);
  let gateCell: { x: number; y: number } | null = null;
  const ferrisCells: Array<{ x: number; y: number }> = [];
  const flumeCells: Array<{ x: number; y: number }> = [];
  const carouselCells: Array<{ x: number; y: number }> = [];
  const shopCells: Array<{ x: number; y: number; kind: 'burger' | 'ice_cream' }> = [];
  const sceneryCells: Array<{ x: number; y: number; kind: 'garden' | 'bench_bin' }> = [];
  const pathCells: Array<{ x: number; y: number }> = [];
  const coasterAllCells: Array<{ x: number; y: number }> = [];

  for (let y = 0; y < MINI_PARK_SIZE; y++) {
    for (let x = 0; x < MINI_PARK_SIZE; x++) {
      const k = grid[y][x];
      if (k === 'gate') gateCell = { x, y };
      else if (isCoasterPiece(k)) coasterAllCells.push({ x, y });
      else if (k === 'ferris') ferrisCells.push({ x, y });
      else if (k === 'flume') flumeCells.push({ x, y });
      else if (k === 'carousel') carouselCells.push({ x, y });
      else if (k === 'burger' || k === 'ice_cream') shopCells.push({ x, y, kind: k });
      else if (k === 'garden' || k === 'bench_bin') sceneryCells.push({ x, y, kind: k });
      else if (k === 'path') pathCells.push({ x, y });
    }
  }

  const attractionsPlacedNames: string[] = [];

  // 1) Hero Roller Coaster Complex
  if (coaster.hasStation || coasterAllCells.length >= 3) {
    const pts = coaster.path.length > 0 ? coaster.path : coasterAllCells;
    let sumX = 0;
    let sumY = 0;
    for (const p of pts) {
      sumX += p.x;
      sumY += p.y;
    }
    const [cx, cy] = scalePos(sumX / Math.max(1, pts.length), sumY / Math.max(1, pts.length));
    const dim = coaster.closedLoop || coaster.trackTiles >= 8 ? 4 : 3;
    if (placePiece(dim, dim, cx, cy, 'roller_coaster', 'coaster_station', 0, undefined, 1)) {
      attractionsPlacedNames.push('Roller Coaster');
    }
  }

  // 2) Park Kingdom Gate anchored along its relative perimeter edge
  let gatePlaced: CompiledParkPiece | null = null;
  let gateOutDir: [number, number] = [0, 1];
  if (gateCell) {
    let gateRot: 0 | 1 | 2 | 3 = 0;
    if (gateCell.y <= 1) {
      gateRot = 2;
      gateOutDir = [0, -1];
    } else if (gateCell.x <= 1) {
      gateRot = 3;
      gateOutDir = [-1, 0];
    } else if (gateCell.x >= MINI_PARK_SIZE - 2) {
      gateRot = 1;
      gateOutDir = [1, 0];
    }
    const [gx, gy] = scalePos(gateCell.x, gateCell.y);
    gatePlaced = placePiece(3, 3, gx, gy, 'theme_park_gate', 'gate', gateRot, undefined, 1);
    if (gatePlaced) attractionsPlacedNames.push('Kingdom Gate');
  }

  // 3) Major Rides (Ferris Wheel, Water Park, Carousel Plaza)
  let placedFerris = 0;
  for (const f of ferrisCells.slice(0, 3)) {
    const [cx, cy] = scalePos(f.x, f.y);
    const dim = placedFerris === 0 ? 3 : 2;
    if (placePiece(dim, dim, cx, cy, 'ferris_wheel', 'ferris', 0, undefined, 1)) {
      if (placedFerris === 0) attractionsPlacedNames.push('Ferris Wheel');
      placedFerris++;
    }
  }
  let placedFlume = 0;
  for (const w of flumeCells.slice(0, 3)) {
    const [cx, cy] = scalePos(w.x, w.y);
    const dim = placedFlume === 0 ? 3 : 2;
    if (placePiece(dim, dim, cx, cy, 'water_park', 'flume', 0, undefined, 1)) {
      if (placedFlume === 0) attractionsPlacedNames.push('Water Park');
      placedFlume++;
    }
  }
  let placedCarousel = 0;
  for (const c of carouselCells.slice(0, 3)) {
    const [cx, cy] = scalePos(c.x, c.y);
    const dim = placedCarousel === 0 ? 3 : 2;
    if (placePiece(dim, dim, cx, cy, 'theme_plaza', 'carousel', 0, undefined, 1)) {
      if (placedCarousel === 0) attractionsPlacedNames.push('Carousel');
      placedCarousel++;
    }
  }

  // 4) Dining & Scenery (1×1 shops, fountains/gardens, benches/town squares)
  for (const s of shopCells.slice(0, 6)) {
    const [cx, cy] = scalePos(s.x, s.y);
    placePiece(1, 1, cx, cy, s.kind === 'burger' ? 'bistro' : 'market', s.kind, 0);
  }
  for (const sc of sceneryCells.slice(0, 8)) {
    const [cx, cy] = scalePos(sc.x, sc.y);
    placePiece(
      1,
      1,
      cx,
      cy,
      'park',
      sc.kind,
      0,
      sc.kind === 'garden' ? 'garden' : 'town_square'
    );
  }

  // Fallback: if nothing placed at all, ensure a Gate sits in center
  if (placed.length === 0) {
    gatePlaced = placePiece(3, 3, 8, 8, 'theme_park_gate', 'gate', 0);
    if (gatePlaced) attractionsPlacedNames.push('Kingdom Gate');
  }

  // 5) Route continuous Pedestrian Plaza walkways (`pedestrian_street`) linking Gate & attractions!
  const isWalkTile = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= SCRATCH || y >= SCRATCH) return false;
    const id = occ[y * SCRATCH + x];
    return id >= 0 && placed[id].structure === 'pedestrian_street';
  };
  const tryStampWalk = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= SCRATCH || y >= SCRATCH) return false;
    if (occ[y * SCRATCH + x] !== -1) return isWalkTile(x, y);
    const idx = placed.length;
    placed.push({ dx: x, dy: y, w: 1, h: 1, structure: 'pedestrian_street', rot: 0, sourceKind: 'path' });
    occ[y * SCRATCH + x] = idx;
    return true;
  };

  // Pick a walkway anchor right beside the Gate's inward side AND an entrance apron on its outward side
  const anchorPiece = gatePlaced ?? placed[0];
  let entranceApron = {
    x: Math.max(0, Math.min(SCRATCH - 1, anchorPiece.dx + Math.floor(anchorPiece.w / 2) + gateOutDir[0] * (gateOutDir[0] > 0 ? anchorPiece.w - Math.floor(anchorPiece.w / 2) : gateOutDir[0] < 0 ? Math.floor(anchorPiece.w / 2) + 1 : 0))),
    y: Math.max(0, Math.min(SCRATCH - 1, anchorPiece.dy + Math.floor(anchorPiece.h / 2) + gateOutDir[1] * (gateOutDir[1] > 0 ? anchorPiece.h - Math.floor(anchorPiece.h / 2) : gateOutDir[1] < 0 ? Math.floor(anchorPiece.h / 2) + 1 : 0))),
  };
  if (occ[entranceApron.y * SCRATCH + entranceApron.x] !== -1) {
    // Search immediate perimeter around Gate for an open apron tile
    for (let y = Math.max(0, anchorPiece.dy - 1); y <= Math.min(SCRATCH - 1, anchorPiece.dy + anchorPiece.h); y++) {
      for (let x = Math.max(0, anchorPiece.dx - 1); x <= Math.min(SCRATCH - 1, anchorPiece.dx + anchorPiece.w); x++) {
        if (occ[y * SCRATCH + x] === -1) {
          entranceApron = { x, y };
          break;
        }
      }
    }
  }
  tryStampWalk(entranceApron.x, entranceApron.y);

  // Stamp scaled user paths where empty
  for (const p of pathCells) {
    const [cx, cy] = scalePos(p.x, p.y);
    tryStampWalk(Math.round(cx), Math.round(cy));
  }

  // Connect every placed structure (attractions, shops, parks) to `entranceApron` via shortest-path pedestrian_street
  const connectTargetToNetwork = (targetPiece: CompiledParkPiece): void => {
    const goals = new Set<number>();
    for (let y = Math.max(0, targetPiece.dy - 1); y <= Math.min(SCRATCH - 1, targetPiece.dy + targetPiece.h); y++) {
      for (let x = Math.max(0, targetPiece.dx - 1); x <= Math.min(SCRATCH - 1, targetPiece.dx + targetPiece.w); x++) {
        const inside =
          x >= targetPiece.dx &&
          x < targetPiece.dx + targetPiece.w &&
          y >= targetPiece.dy &&
          y < targetPiece.dy + targetPiece.h;
        if (inside) continue;
        // Orthogonal adjacency only
        const touchesOrtho =
          (x >= targetPiece.dx && x < targetPiece.dx + targetPiece.w && (y === targetPiece.dy - 1 || y === targetPiece.dy + targetPiece.h)) ||
          (y >= targetPiece.dy && y < targetPiece.dy + targetPiece.h && (x === targetPiece.dx - 1 || x === targetPiece.dx + targetPiece.w));
        if (!touchesOrtho) continue;
        const idx = y * SCRATCH + x;
        if (occ[idx] === -1 || isWalkTile(x, y)) goals.add(idx);
      }
    }
    if (goals.size === 0) return;

    // BFS from entranceApron through existing walks & open cells (preferring existing walks at cost 0 -> 0-1 BFS!)
    const dist = new Int16Array(SCRATCH * SCRATCH).fill(9999);
    const parent = new Int16Array(SCRATCH * SCRATCH).fill(-1);
    const startIdx = entranceApron.y * SCRATCH + entranceApron.x;
    dist[startIdx] = 0;
    const deque: number[] = [startIdx];
    let hit = -1;
    while (deque.length > 0) {
      const cur = deque.shift()!;
      if (goals.has(cur)) {
        hit = cur;
        break;
      }
      const cx = cur % SCRATCH;
      const cy = (cur / SCRATCH) | 0;
      for (const [dx, dy] of ORTHO_DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= SCRATCH || ny >= SCRATCH) continue;
        const nIdx = ny * SCRATCH + nx;
        const isOpen = occ[nIdx] === -1;
        const isW = isWalkTile(nx, ny);
        if (!isOpen && !isW) continue;
        const nd = dist[cur] + (isW ? 0 : 1);
        if (nd < dist[nIdx]) {
          dist[nIdx] = nd;
          parent[nIdx] = cur;
          if (isW) deque.unshift(nIdx);
          else deque.push(nIdx);
        }
      }
    }
    if (hit < 0) return;
    let cur = hit;
    while (cur !== -1) {
      tryStampWalk(cur % SCRATCH, (cur / SCRATCH) | 0);
      cur = parent[cur];
    }
  };

  const snapBuildings = placed.filter((p) => p.structure !== 'pedestrian_street' && p !== gatePlaced);
  for (const b of snapBuildings) {
    connectTargetToNetwork(b);
  }

  // 6) Trim tight bounding box
  let minX = SCRATCH;
  let minY = SCRATCH;
  let maxX = -1;
  let maxY = -1;
  for (const p of placed) {
    if (p.dx < minX) minX = p.dx;
    if (p.dy < minY) minY = p.dy;
    if (p.dx + p.w - 1 > maxX) maxX = p.dx + p.w - 1;
    if (p.dy + p.h - 1 > maxY) maxY = p.dy + p.h - 1;
  }

  let W = Math.max(1, maxX - minX + 1);
  let H = Math.max(1, maxY - minY + 1);
  let pieces: CompiledParkPiece[] = placed.map((p) => ({
    ...p,
    dx: p.dx - minX,
    dy: p.dy - minY,
  }));
  let entranceLocal = {
    dx: entranceApron.x - minX,
    dy: entranceApron.y - minY,
  };

  // 7) Exact clockwise 90° rotation repeated `rot` times
  for (let r = 0; r < rot; r++) {
    const prevH = H;
    pieces = pieces.map((p) => ({
      ...p,
      dx: prevH - (p.dy + p.h),
      dy: p.dx,
      w: p.h,
      h: p.w,
      rot: (((p.rot + 1) % 4) as 0 | 1 | 2 | 3),
    }));
    entranceLocal = {
      dx: prevH - 1 - entranceLocal.dy,
      dy: entranceLocal.dx,
    };
    const oldW = W;
    W = prevH;
    H = oldW;
  }

  // 8) Aggregate exact resource costs & highest required era
  let woodCost = 0;
  let stoneCost = 0;
  let goldCost = 0;
  let minEra: EraId = 1;
  for (const p of pieces) {
    const def = STRUCTURE_DEFS[p.structure];
    if (!def) continue;
    woodCost += def.woodCost;
    stoneCost += def.stoneCost;
    goldCost += def.goldCost;
    if (def.minEra > minEra) minEra = def.minEra;
  }

  return {
    width: W,
    height: H,
    rot,
    pieces,
    entranceLocal,
    woodCost,
    stoneCost,
    goldCost,
    minEra,
    attractionsLabel: attractionsPlacedNames.length > 0 ? attractionsPlacedNames.join(', ') : 'Mini Theme Park',
  };
}
