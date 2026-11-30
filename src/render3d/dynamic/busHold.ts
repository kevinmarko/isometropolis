/**
 * Buses run the line timetable (transitService.ts) but hold for red signals and for the car in front of them. Each
 * bus keeps its own clock: it advances at `rate` × real time, so a held bus brakes smoothly and stops, and its
 * `lag` behind the timetable grows. Once clear it runs a little fast until it is back on time.
 */

/** Braking the bus plans with when it sees something ahead (tiles/s²). */
export const BUS_PLAN_DECEL = 2.2;
/** Hardest braking for a signal; a bus that would need more runs the amber instead of stopping in the junction. */
export const BUS_MAX_SIGNAL_DECEL = 4.5;
/** How far ahead (tiles) the bus looks for a signal or a car. */
export const BUS_LOOKAHEAD = 0.8;
/** How much faster than the timetable a late bus runs while catching up. */
export const BUS_CATCHUP_RATE = 1.25;
/** A bus held by cars this long (seconds) stops waiting on cars for BUS_SQUEEZE_SEC (never deadlocks in a jam). */
export const BUS_CAR_PATIENCE_SEC = 12;
export const BUS_SQUEEZE_SEC = 3;

export interface BusHold {
  /** Seconds behind the timetable. */
  lag: number;
  /** Clock rate this frame (0 = stopped, 1 = on the timetable). */
  rate: number;
  /** Seconds held by a car (see BUS_CAR_PATIENCE_SEC). */
  carHeld: number;
  /** > 0 while ignoring cars after a long hold. */
  squeeze: number;
  /** Braking for a red signal: keeps stopping until it turns green (never changes its mind into an amber run). */
  sigHold: boolean;
  /** Lights (vehicleLights.ts): brake-light hold timer, blinker phase, and last frame's speed. */
  brakeHold: number;
  signalPhase: number;
  prevSpeed: number;
}

export function makeBusHold(signalPhase = 0): BusHold {
  return { lag: 0, rate: 1, carHeld: 0, squeeze: 0, sigHold: false, brakeHold: 0, signalPhase, prevSpeed: 0 };
}

/**
 * Clock rate the bus wants: the speed it may still have `obstacleDist` tiles before an obstacle (braking at
 * BUS_PLAN_DECEL), as a fraction of the timetable speed. With nothing ahead it runs at 1, or catches up when late.
 */
export function busRateTarget(obstacleDist: number, profileSpeed: number, lag: number): number {
  const free = lag > 1e-3 ? BUS_CATCHUP_RATE : 1;
  if (!(obstacleDist < Infinity)) return free;
  if (obstacleDist <= 0.02) return 0;
  const vAllowed = Math.sqrt(2 * BUS_PLAN_DECEL * obstacleDist);
  if (profileSpeed <= 0.05) return obstacleDist < 0.12 ? 0 : free;
  return Math.min(free, vAllowed / profileSpeed);
}

/** Advances the hold one step: rate eases up (brakes at once), and the lag grows while the bus runs slow. */
export function stepBusHold(h: BusHold, rateTarget: number, dt: number, heldByCar: boolean): void {
  if (rateTarget < h.rate) h.rate = rateTarget;
  else h.rate = Math.min(rateTarget, h.rate + dt * 1.2);
  h.lag = Math.max(0, h.lag + (1 - h.rate) * dt);
  if (h.squeeze > 0) {
    h.squeeze = Math.max(0, h.squeeze - dt);
  } else if (heldByCar && h.rate < 0.05) {
    h.carHeld += dt;
    if (h.carHeld >= BUS_CAR_PATIENCE_SEC) {
      h.carHeld = 0;
      h.squeeze = BUS_SQUEEZE_SEC;
    }
  } else if (!heldByCar) {
    h.carHeld = 0;
  }
}

/** Should a bus `dist` tiles before a red stop line, at `speed`, stop for it (false: too close, it runs the amber)? */
export function busStopsForSignal(dist: number, speed: number): boolean {
  // Already crawling (stopped at the line, or pulling away from it): it waits
  if (speed <= 0.3) return true;
  if (dist <= 0) return false;
  return (speed * speed) / (2 * dist) <= BUS_MAX_SIGNAL_DECEL;
}
