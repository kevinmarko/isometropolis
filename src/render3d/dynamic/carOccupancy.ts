/**
 * Where this frame's road cars are, bucketed by tile, so other movers (buses) can find the car in front of them.
 * TrafficManager fills it while it emits cars; TransitManager reads it the same frame. Zero per-frame allocations.
 */
import { MAP_SIZE } from '../../types.ts';

const DEFAULT_CAP = 1024;

export class CarOccupancy {
  private readonly head = new Int32Array(MAP_SIZE * MAP_SIZE).fill(-1);
  private readonly next: Int32Array;
  private readonly xs: Float32Array;
  private readonly zs: Float32Array;
  private readonly hx: Float32Array;
  private readonly hz: Float32Array;
  private readonly sp: Float32Array;
  private readonly touched: Int32Array;
  private touchedCount = 0;
  private count = 0;
  /** Speed (tiles/s) of the mover the last aheadDistance() call found (0 if none). */
  public lastSpeed = 0;

  constructor(cap = DEFAULT_CAP) {
    this.next = new Int32Array(cap);
    this.xs = new Float32Array(cap);
    this.zs = new Float32Array(cap);
    this.hx = new Float32Array(cap);
    this.hz = new Float32Array(cap);
    this.sp = new Float32Array(cap);
    this.touched = new Int32Array(cap);
  }

  public get size(): number {
    return this.count;
  }

  public reset(): void {
    for (let i = 0; i < this.touchedCount; i++) this.head[this.touched[i]] = -1;
    this.touchedCount = 0;
    this.count = 0;
  }

  /** Records a mover at (x, z) heading (dx, dz) at `speed`. Ignored once the buffer is full or off the map. */
  public add(x: number, z: number, dx: number, dz: number, speed = 0): void {
    if (this.count >= this.xs.length) return;
    const tx = Math.floor(x);
    const tz = Math.floor(z);
    if (tx < 0 || tz < 0 || tx >= MAP_SIZE || tz >= MAP_SIZE) return;
    const h = Math.hypot(dx, dz);
    if (h < 1e-6) return;
    const i = this.count++;
    this.xs[i] = x;
    this.zs[i] = z;
    this.hx[i] = dx / h;
    this.hz[i] = dz / h;
    this.sp[i] = speed;
    const cell = tz * MAP_SIZE + tx;
    if (this.head[cell] < 0) this.touched[this.touchedCount++] = cell;
    this.next[i] = this.head[cell];
    this.head[cell] = i;
  }

  /**
   * Distance along the heading (hx, hz) from (x, z) to the centre of the nearest car ahead that travels the same way
   * (headings within ~60 degrees) in the same lane (within `latTol` sideways), up to `maxAhead`; Infinity if none.
   */
  public aheadDistance(x: number, z: number, hx: number, hz: number, maxAhead: number, latTol: number): number {
    this.lastSpeed = 0;
    const h = Math.hypot(hx, hz);
    if (h < 1e-6 || this.count === 0) return Infinity;
    const ux = hx / h;
    const uz = hz / h;
    const r = Math.ceil(maxAhead);
    const cx = Math.floor(x);
    const cz = Math.floor(z);
    let best = Infinity;
    for (let tz = cz - r; tz <= cz + r; tz++) {
      if (tz < 0 || tz >= MAP_SIZE) continue;
      for (let tx = cx - r; tx <= cx + r; tx++) {
        if (tx < 0 || tx >= MAP_SIZE) continue;
        for (let i = this.head[tz * MAP_SIZE + tx]; i >= 0; i = this.next[i]) {
          if (this.hx[i] * ux + this.hz[i] * uz < 0.5) continue;
          const ox = this.xs[i] - x;
          const oz = this.zs[i] - z;
          const along = ox * ux + oz * uz;
          if (along <= 0 || along > maxAhead || along >= best) continue;
          const lat = -ox * uz + oz * ux;
          if (lat > latTol || lat < -latTol) continue;
          best = along;
          this.lastSpeed = this.sp[i];
        }
      }
    }
    return best;
  }
}
