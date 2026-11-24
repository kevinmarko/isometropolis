import { CameraRotation } from '../types.ts';

export type ScratchCanvas = OffscreenCanvas | HTMLCanvasElement;

export function createScratchCanvas(w: number, h: number): ScratchCanvas | null {
  const cw = Math.max(1, Math.floor(w));
  const ch = Math.max(1, Math.floor(h));
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      return new OffscreenCanvas(cw, ch);
    } catch {
      // Fall through to DOM canvas
    }
  }
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    return c;
  }
  return null;
}

export function getScratch2D(canvas: ScratchCanvas | null): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
  if (!canvas) return null;
  try {
    return canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  } catch {
    return null;
  }
}

export type MicroTextureKey =
  | 'grass'
  | 'loam'
  | 'sand'
  | 'snow'
  | 'cliff'
  | 'asphalt'
  | 'cobble'
  | 'concreteDeck'
  | 'ballast'
  | 'brick'
  | 'limestone'
  | 'glassSheen';

export type GlowKind =
  | 'amber'
  | 'white'
  | 'cyan'
  | 'magenta'
  | 'emerald'
  | 'ember'
  | 'red'
  | 'violet';

export type VehicleSpriteKind =
  | 'sedan_red'
  | 'sedan_blue'
  | 'sedan_green'
  | 'sedan_cream'
  | 'sedan_slate'
  | 'taxi'
  | 'van'
  | 'bus'
  | 'tram'
  | 'loco'
  | 'coach'
  | 'freight_car'
  | 'fire_engine'
  | 'medic_cart'
  | 'sanitation'
  | 'ox_wagon'
  | 'mag_shuttle';

export interface TextureAtlas {
  patterns: Partial<Record<MicroTextureKey, CanvasPattern>>;
  patternCanvases: Partial<Record<MicroTextureKey, ScratchCanvas>>;
  causticCanvas: ScratchCanvas | null;
  causticPattern: CanvasPattern | null;
  glows: Record<GlowKind, ScratchCanvas | null>;
  vehicleSheet: ScratchCanvas | null;
  vehicleCols: number;
  vehicleCellW: number;
  vehicleCellH: number;
  vehicleRowMap: Record<VehicleSpriteKind, number>;
}

const GLOW_COLORS: Record<GlowKind, [number, number, number]> = {
  amber: [255, 198, 78],
  white: [248, 250, 255],
  cyan: [56, 224, 244],
  magenta: [244, 114, 182],
  emerald: [52, 211, 153],
  ember: [249, 115, 22],
  red: [239, 68, 68],
  violet: [192, 132, 252],
};

const VEHICLE_KINDS: readonly VehicleSpriteKind[] = [
  'sedan_red',
  'sedan_blue',
  'sedan_green',
  'sedan_cream',
  'sedan_slate',
  'taxi',
  'van',
  'bus',
  'tram',
  'loco',
  'coach',
  'freight_car',
  'fire_engine',
  'medic_cart',
  'sanitation',
  'ox_wagon',
  'mag_shuttle',
];

function hash2d(x: number, y: number, seed: number): number {
  let n = Math.imul(x + 374761393, 668265263) + Math.imul(y + 1274126177, 2246822519) + Math.imul(seed, 3266489917);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function buildMicroTextureCanvas(key: MicroTextureKey): ScratchCanvas | null {
  const size = 64;
  const c = createScratchCanvas(size, size);
  const g = getScratch2D(c);
  if (!c || !g) return null;

  const seedMap: Record<MicroTextureKey, number> = {
    grass: 11,
    loam: 23,
    sand: 37,
    snow: 53,
    cliff: 71,
    asphalt: 89,
    cobble: 103,
    concreteDeck: 131,
    ballast: 149,
    brick: 173,
    limestone: 197,
    glassSheen: 223,
  };
  const seed = seedMap[key];

  if (key === 'glassSheen') {
    const grad = g.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, 'rgba(255,255,255,0.22)');
    grad.addColorStop(0.28, 'rgba(186,230,253,0.06)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.26)');
    grad.addColorStop(0.76, 'rgba(14,165,233,0.04)');
    grad.addColorStop(1, 'rgba(255,255,255,0.18)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const n = hash2d(x >> 1, y >> 1, seed);
      if (key === 'grass') {
        if (n > 0.72) {
          g.fillStyle = 'rgba(235, 255, 200, 0.08)';
          g.fillRect(x, y, 2, 1);
        } else if (n < 0.22) {
          g.fillStyle = 'rgba(18, 42, 16, 0.09)';
          g.fillRect(x, y, 2, 2);
        }
      } else if (key === 'loam') {
        g.fillStyle = (y & 4) === 0 ? 'rgba(60, 32, 12, 0.11)' : 'rgba(245, 215, 160, 0.07)';
        if (n > 0.35) g.fillRect(x, y, 2, 1);
      } else if (key === 'sand') {
        g.fillStyle = n > 0.65 ? 'rgba(255, 248, 224, 0.14)' : n < 0.25 ? 'rgba(148, 108, 52, 0.11)' : 'transparent';
        if (g.fillStyle !== 'transparent') g.fillRect(x, y, 3, 1);
      } else if (key === 'snow') {
        if (n > 0.84) {
          g.fillStyle = 'rgba(255, 255, 255, 0.28)';
          g.fillRect(x, y, 1.5, 1.5);
        } else if (n < 0.15) {
          g.fillStyle = 'rgba(120, 155, 195, 0.12)';
          g.fillRect(x, y, 2, 1);
        }
      } else if (key === 'cliff') {
        if ((y % 8) < 2) {
          g.fillStyle = 'rgba(30, 22, 16, 0.16)';
          g.fillRect(x, y, 2, 1);
        } else if (n > 0.75) {
          g.fillStyle = 'rgba(245, 226, 200, 0.10)';
          g.fillRect(x, y, 2, 2);
        }
      } else if (key === 'asphalt' || key === 'ballast') {
        if (n > 0.68) {
          g.fillStyle = key === 'ballast' ? 'rgba(240, 236, 228, 0.18)' : 'rgba(210, 220, 235, 0.09)';
          g.fillRect(x, y, 1.5, 1.5);
        } else if (n < 0.28) {
          g.fillStyle = 'rgba(12, 16, 24, 0.14)';
          g.fillRect(x, y, 1.5, 1.5);
        }
      } else if (key === 'cobble') {
        const row = y >> 2;
        const off = (row & 1) * 3;
        if (((x + off) % 6) === 0 || (y % 4) === 0) {
          g.fillStyle = 'rgba(36, 28, 22, 0.16)';
          g.fillRect(x, y, 1.5, 1.5);
        } else if (n > 0.7) {
          g.fillStyle = 'rgba(255, 245, 230, 0.09)';
          g.fillRect(x, y, 2, 2);
        }
      } else if (key === 'concreteDeck') {
        if (n > 0.74) {
          g.fillStyle = 'rgba(255, 250, 242, 0.08)';
          g.fillRect(x, y, 2, 1);
        } else if (n < 0.18) {
          g.fillStyle = 'rgba(32, 38, 48, 0.09)';
          g.fillRect(x, y, 2, 1);
        }
      } else if (key === 'brick') {
        const bRow = y >> 2;
        const offset = (bRow & 1) * 4;
        if ((y % 4) === 0 || ((x + offset) % 8) === 0) {
          g.fillStyle = 'rgba(42, 24, 18, 0.14)';
          g.fillRect(x, y, 1.5, 1);
        } else if (n > 0.72) {
          g.fillStyle = 'rgba(255, 228, 204, 0.08)';
          g.fillRect(x, y, 2, 2);
        }
      } else if (key === 'limestone') {
        if ((y % 8) === 0) {
          g.fillStyle = 'rgba(72, 64, 54, 0.10)';
          g.fillRect(x, y, 2, 1);
        } else if (n > 0.76) {
          g.fillStyle = 'rgba(255, 250, 238, 0.11)';
          g.fillRect(x, y, 2, 1);
        }
      }
    }
  }
  return c;
}

function buildCausticCanvas(): ScratchCanvas | null {
  const size = 128;
  const c = createScratchCanvas(size, size);
  const g = getScratch2D(c);
  if (!c || !g) return null;

  g.strokeStyle = 'rgba(224, 248, 255, 0.48)';
  g.lineWidth = 1.25;
  for (let row = 0; row < 6; row++) {
    const baseY = (row / 6) * size;
    g.beginPath();
    for (let x = 0; x <= size; x += 4) {
      const ang = (x / size) * Math.PI * 2;
      const y = baseY + Math.sin(ang * 2 + row * 1.1) * 4.5 + Math.cos(ang * 3 - row) * 2.2;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  return c;
}

function buildGlowSprite(rgb: [number, number, number]): ScratchCanvas | null {
  const size = 64;
  const c = createScratchCanvas(size, size);
  const g = getScratch2D(c);
  if (!c || !g) return null;
  const half = size * 0.5;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 1)`);
  grad.addColorStop(0.32, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.52)`);
  grad.addColorStop(0.7, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.14)`);
  grad.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function drawIsoVehicleCell(
  g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  ox: number,
  oy: number,
  cw: number,
  ch: number,
  kind: VehicleSpriteKind,
  heading: CameraRotation // 0: +u (SE), 1: +v (SW), 2: -u (NW), 3: -v (NE)
): void {
  const cx = ox + cw * 0.5;
  const cy = oy + ch * 0.64;

  // Axis vectors in 2:1 isometric projection
  // alongU = (+1, +0.5), alongV = (-1, +0.5)
  const dirSign = heading < 2 ? 1 : -1;
  const useU = heading === 0 || heading === 2;
  const fx = (useU ? 1 : -1) * dirSign;
  const fy = 0.5 * dirSign;
  const sx = useU ? -1 : 1;
  const sy = 0.5;

  const pt = (f: number, s: number, hLift = 0): [number, number] => [
    cx + f * fx + s * sx,
    cy + f * fy + s * sy - hLift,
  ];
  const poly = (pts: [number, number][], fill: string, stroke?: string, lw = 0.6) => {
    g.beginPath();
    pts.forEach((p, i) => (i === 0 ? g.moveTo(p[0], p[1]) : g.lineTo(p[0], p[1])));
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = lw;
      g.stroke();
    }
  };

  let bodyTop = '#ef4444';
  let bodyL = '#dc2626';
  let bodyR = '#991b1b';
  let roofCol = '#bae6fd';
  let len = 4.2;
  let wid = 1.9;
  let hBody = 2.0;
  let hCabin = 1.5;
  let cabFrac = 0.58;

  switch (kind) {
    case 'sedan_red':
      break;
    case 'sedan_blue':
      bodyTop = '#38bdf8'; bodyL = '#0284c7'; bodyR = '#0369a1';
      break;
    case 'sedan_green':
      bodyTop = '#4ade80'; bodyL = '#16a34a'; bodyR = '#166534';
      break;
    case 'sedan_cream':
      bodyTop = '#fef3c7'; bodyL = '#e7d7b1'; bodyR = '#b09e79';
      break;
    case 'sedan_slate':
      bodyTop = '#cbd5e1'; bodyL = '#64748b'; bodyR = '#334155';
      break;
    case 'taxi':
      bodyTop = '#facc15'; bodyL = '#eab308'; bodyR = '#a16207';
      break;
    case 'van':
      bodyTop = '#f8fafc'; bodyL = '#cbd5e1'; bodyR = '#94a3b8';
      len = 5.0; wid = 2.1; hBody = 3.2; hCabin = 0.7; cabFrac = 0.85;
      break;
    case 'bus':
      bodyTop = '#f8fafc'; bodyL = '#0284c7'; bodyR = '#075985'; roofCol = '#f8fafc';
      len = 6.6; wid = 2.25; hBody = 3.9; hCabin = 0.4; cabFrac = 0.92;
      break;
    case 'tram':
      bodyTop = '#fde047'; bodyL = '#dc2626'; bodyR = '#991b1b'; roofCol = '#f8fafc';
      len = 6.8; wid = 2.1; hBody = 4.1; hCabin = 0.6; cabFrac = 0.9;
      break;
    case 'loco':
      bodyTop = '#ef4444'; bodyL = '#b91c1c'; bodyR = '#7f1d1d'; roofCol = '#facc15';
      len = 7.2; wid = 2.4; hBody = 4.6; hCabin = 0.8; cabFrac = 0.85;
      break;
    case 'coach':
      bodyTop = '#f8fafc'; bodyL = '#e2e8f0'; bodyR = '#94a3b8'; roofCol = '#38bdf8';
      len = 6.8; wid = 2.3; hBody = 4.2; hCabin = 0.5; cabFrac = 0.92;
      break;
    case 'freight_car':
      bodyTop = '#d97706'; bodyL = '#b45309'; bodyR = '#78350f'; roofCol = '#f59e0b';
      len = 6.8; wid = 2.3; hBody = 4.0; hCabin = 0.2; cabFrac = 0.94;
      break;
    case 'fire_engine':
      bodyTop = '#f8fafc'; bodyL = '#dc2626'; bodyR = '#991b1b'; roofCol = '#cbd5e1';
      len = 5.8; wid = 2.2; hBody = 3.4; hCabin = 0.6; cabFrac = 0.88;
      break;
    case 'medic_cart':
      bodyTop = '#ffffff'; bodyL = '#e2e8f0'; bodyR = '#94a3b8'; roofCol = '#ef4444';
      len = 5.2; wid = 2.1; hBody = 3.2; hCabin = 0.6; cabFrac = 0.84;
      break;
    case 'sanitation':
      bodyTop = '#4ade80'; bodyL = '#16a34a'; bodyR = '#14532d'; roofCol = '#e2e8f0';
      len = 5.4; wid = 2.15; hBody = 3.4; hCabin = 0.5; cabFrac = 0.84;
      break;
    case 'ox_wagon':
      bodyTop = '#fef3c7'; bodyL = '#b45309'; bodyR = '#78350f'; roofCol = '#f5f0e1';
      len = 4.6; wid = 1.9; hBody = 2.6; hCabin = 1.4; cabFrac = 0.72;
      break;
    case 'mag_shuttle':
      bodyTop = '#e0f2fe'; bodyL = '#38bdf8'; bodyR = '#0369a1'; roofCol = '#22d3ee';
      len = 5.4; wid = 2.1; hBody = 2.2; hCabin = 1.2; cabFrac = 0.68;
      break;
  }

  // Contact shadow on road
  const sh0 = pt(-len * 0.95, -wid * 0.95, -0.4);
  const sh1 = pt(len * 1.05, -wid * 0.95, -0.4);
  const sh2 = pt(len * 1.05, wid * 1.05, -0.4);
  const sh3 = pt(-len * 0.95, wid * 1.05, -0.4);
  poly([sh0, sh1, sh2, sh3], 'rgba(10, 16, 28, 0.36)');

  // Lower body prism
  const bFL = pt(len, -wid);
  const bFR = pt(len, wid);
  const bBR = pt(-len, wid);
  const bBL = pt(-len, -wid);
  const tFL = pt(len, -wid, hBody);
  const tFR = pt(len, wid, hBody);
  const tBR = pt(-len, wid, hBody);
  const tBL = pt(-len, -wid, hBody);

  // Visible side faces depend on heading
  poly([bFL, bFR, tFR, tFL], useU ? bodyR : bodyL, 'rgba(15,23,42,0.38)');
  poly([bFR, bBR, tBR, tFR], useU ? bodyL : bodyR, 'rgba(15,23,42,0.38)');
  poly([bBL, bFL, tFL, tBL], useU ? bodyL : bodyR, 'rgba(15,23,42,0.32)');
  poly([bBL, bBR, tBR, tBL], useU ? bodyR : bodyL, 'rgba(15,23,42,0.32)');
  poly([tFL, tFR, tBR, tBL], bodyTop, 'rgba(15,23,42,0.4)');

  // Upper Cabin / Greenhouse prism
  if (hCabin > 0.25) {
    const cl = len * cabFrac;
    const cw2 = wid * 0.82;
    const cBase = hBody;
    const cTop = hBody + hCabin;
    const cbFL = pt(cl * 0.85, -cw2, cBase);
    const cbFR = pt(cl * 0.85, cw2, cBase);
    const cbBR = pt(-cl, cw2, cBase);
    const cbBL = pt(-cl, -cw2, cBase);
    const ctFL = pt(cl * 0.72, -cw2 * 0.9, cTop);
    const ctFR = pt(cl * 0.72, cw2 * 0.9, cTop);
    const ctBR = pt(-cl * 0.88, cw2 * 0.9, cTop);
    const ctBL = pt(-cl * 0.88, -cw2 * 0.9, cTop);

    const glassColL = '#7dd3fc';
    const glassColR = '#0284c7';
    poly([cbFL, cbFR, ctFR, ctFL], useU ? glassColR : glassColL, 'rgba(15,23,42,0.35)');
    poly([cbFR, cbBR, ctBR, ctFR], useU ? glassColL : glassColR, 'rgba(15,23,42,0.35)');
    poly([cbBL, cbFL, ctFL, ctBL], useU ? glassColL : glassColR, 'rgba(15,23,42,0.35)');
    poly([ctFL, ctFR, ctBR, ctBL], roofCol, 'rgba(15,23,42,0.35)');
  }

  // Detail accents: bus/coach window stripe, fire ladder, taxi beacon, maglev cyan glow
  if (kind === 'bus' || kind === 'tram' || kind === 'coach') {
    const w0 = pt(len * 0.75, wid * 1.02, hBody * 0.56);
    const w1 = pt(-len * 0.75, wid * 1.02, hBody * 0.56);
    g.strokeStyle = '#bae6fd';
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(w0[0], w0[1]);
    g.lineTo(w1[0], w1[1]);
    g.stroke();
  }
  if (kind === 'tram') {
    const pBot = pt(0, 0, hBody + hCabin);
    g.strokeStyle = '#cbd5e1';
    g.lineWidth = 0.9;
    g.beginPath();
    g.moveTo(pBot[0], pBot[1]);
    g.lineTo(pBot[0] - 1.5, pBot[1] - 3);
    g.lineTo(pBot[0] + 1.5, pBot[1] - 3);
    g.closePath();
    g.stroke();
  }
  if (kind === 'fire_engine') {
    const l0 = pt(-len * 0.7, 0, hBody + 0.6);
    const l1 = pt(len * 0.5, 0, hBody + 0.6);
    g.strokeStyle = '#f8fafc';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(l0[0], l0[1]);
    g.lineTo(l1[0], l1[1]);
    g.stroke();
  }
  if (kind === 'taxi') {
    const tp = pt(0, 0, hBody + hCabin + 0.7);
    g.fillStyle = '#fef9c3';
    g.fillRect(tp[0] - 1, tp[1] - 0.8, 2, 1.4);
  }
  if (kind === 'mag_shuttle') {
    const gp = pt(0, 0, -0.3);
    g.strokeStyle = 'rgba(34, 211, 238, 0.75)';
    g.lineWidth = 1;
    g.beginPath();
    g.ellipse(gp[0], gp[1], 4.5, 2.2, 0, 0, Math.PI * 2);
    g.stroke();
  }
}

function buildVehicleSheet(): {
  sheet: ScratchCanvas | null;
  cols: number;
  cellW: number;
  cellH: number;
  rowMap: Record<VehicleSpriteKind, number>;
} {
  const cols = 4;
  const cellW = 28;
  const cellH = 22;
  const rows = VEHICLE_KINDS.length;
  const sheet = createScratchCanvas(cols * cellW, rows * cellH);
  const g = getScratch2D(sheet);
  const rowMap = {} as Record<VehicleSpriteKind, number>;

  VEHICLE_KINDS.forEach((k, rIdx) => {
    rowMap[k] = rIdx;
    if (!g) return;
    for (let h = 0; h < 4; h++) {
      drawIsoVehicleCell(g, h * cellW, rIdx * cellH, cellW, cellH, k, h as CameraRotation);
    }
  });
  return { sheet, cols, cellW, cellH, rowMap };
}

let cachedAtlas: TextureAtlas | null = null;

export function getTextureAtlas(ctx?: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D): TextureAtlas {
  if (cachedAtlas) {
    if (ctx) {
      for (const [k, c] of Object.entries(cachedAtlas.patternCanvases) as Array<[MicroTextureKey, ScratchCanvas | undefined]>) {
        if (c && !cachedAtlas.patterns[k]) {
          try {
            const p = ctx.createPattern(c, 'repeat');
            if (p) cachedAtlas.patterns[k] = p;
          } catch {
            // Ignore in headless mock contexts
          }
        }
      }
      if (cachedAtlas.causticCanvas && !cachedAtlas.causticPattern) {
        try {
          cachedAtlas.causticPattern = ctx.createPattern(cachedAtlas.causticCanvas, 'repeat');
        } catch {
          // Ignore
        }
      }
    }
    return cachedAtlas;
  }

  const patternCanvases: Partial<Record<MicroTextureKey, ScratchCanvas>> = {};
  const patterns: Partial<Record<MicroTextureKey, CanvasPattern>> = {};
  const keys: MicroTextureKey[] = [
    'grass',
    'loam',
    'sand',
    'snow',
    'cliff',
    'asphalt',
    'cobble',
    'concreteDeck',
    'ballast',
    'brick',
    'limestone',
    'glassSheen',
  ];
  for (const k of keys) {
    const c = buildMicroTextureCanvas(k);
    if (c) {
      patternCanvases[k] = c;
      if (ctx) {
        try {
          const p = ctx.createPattern(c, 'repeat');
          if (p) patterns[k] = p;
        } catch {
          // Ignore
        }
      }
    }
  }

  const causticCanvas = buildCausticCanvas();
  let causticPattern: CanvasPattern | null = null;
  if (causticCanvas && ctx) {
    try {
      causticPattern = ctx.createPattern(causticCanvas, 'repeat');
    } catch {
      causticPattern = null;
    }
  }

  const glows = {} as Record<GlowKind, ScratchCanvas | null>;
  (Object.keys(GLOW_COLORS) as GlowKind[]).forEach((gk) => {
    glows[gk] = buildGlowSprite(GLOW_COLORS[gk]);
  });

  const vs = buildVehicleSheet();
  cachedAtlas = {
    patterns,
    patternCanvases,
    causticCanvas,
    causticPattern,
    glows,
    vehicleSheet: vs.sheet,
    vehicleCols: vs.cols,
    vehicleCellW: vs.cellW,
    vehicleCellH: vs.cellH,
    vehicleRowMap: vs.rowMap,
  };
  return cachedAtlas;
}

export function drawAtlasGlow(
  ctx: CanvasRenderingContext2D,
  kind: GlowKind,
  cx: number,
  cy: number,
  radius: number,
  alpha = 1
): void {
  if (alpha <= 0.01 || radius <= 0.5) return;
  const atlas = getTextureAtlas(ctx);
  const sprite = atlas.glows[kind];
  if (!sprite) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.drawImage(sprite, cx - radius, cy - radius, radius * 2, radius * 2);
  ctx.restore();
}

export function drawAtlasVehicle(
  ctx: CanvasRenderingContext2D,
  kind: VehicleSpriteKind,
  heading: CameraRotation,
  cx: number,
  cy: number,
  z: number,
  scale = 1
): boolean {
  const atlas = getTextureAtlas(ctx);
  if (!atlas.vehicleSheet) return false;
  const row = atlas.vehicleRowMap[kind] ?? 0;
  const sx = (heading & 3) * atlas.vehicleCellW;
  const sy = row * atlas.vehicleCellH;
  const dw = atlas.vehicleCellW * z * scale;
  const dh = atlas.vehicleCellH * z * scale;
  ctx.drawImage(
    atlas.vehicleSheet,
    sx,
    sy,
    atlas.vehicleCellW,
    atlas.vehicleCellH,
    cx - dw * 0.5,
    cy - dh * 0.64,
    dw,
    dh
  );
  return true;
}
