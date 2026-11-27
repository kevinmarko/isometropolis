/**
 * Space bar: tap to pause, hold and drag to pan (the convention of Figma, Photoshop and most map editors).
 *
 * The two meanings share one key, so the pause can't fire on keydown: by then we don't know yet whether a drag is
 * coming. It fires on keyup instead, and only if no pan started while the key was down. A blur (alt-tab) while held
 * forgets the press without pausing, because the keyup never arrives.
 *
 * Pure state, no DOM: main.ts calls down() / up() from its key handlers and notePan() when a pointer pan begins.
 */
export class SpacePanGesture {
  private isHeld = false;
  private panned = false;

  /** Space is down: left drags pan until it is released. */
  public get held(): boolean {
    return this.isHeld;
  }

  /** Space pressed (first keydown only, not auto-repeats). */
  public down(): void {
    this.isHeld = true;
    this.panned = false;
  }

  /** A pan started while Space was held: its release must not pause. */
  public notePan(): void {
    if (this.isHeld) this.panned = true;
  }

  /** Space released. True when it was a tap (held with no pan), meaning toggle pause. */
  public up(): boolean {
    const tap = this.isHeld && !this.panned;
    this.isHeld = false;
    this.panned = false;
    return tap;
  }

  /** Forget the press without acting on it (window blur, world reset). */
  public cancel(): void {
    this.isHeld = false;
    this.panned = false;
  }
}
