// Reaction-time sampling. A cast registers a telegraph when its
// indicator appears; the player's first new move/Flash input after
// that records a sample. Inputs landing faster than REACTION_MIN_MS
// after the telegraph are pre-inputs — decided before the telegraph
// could be seen — so they neither record a sample nor resolve the
// telegraph; a later input still can. The floor sits at the
// physiological minimum for a visual stimulus to become a motor
// response (~80ms); anything faster is click density or
// anticipation, not reaction. All times are game-clock
// milliseconds supplied by the caller.

export const REACTION_MIN_MS = 80;

export class ReactionSampler {
  private pending = new Map<number, number>();
  private seq = 0;
  private samples: number[] = [];

  constructor(private readonly minMs: number = REACTION_MIN_MS) {}

  /** A telegraph appeared at time t. Returns its id. */
  onTelegraphStart(t: number): number {
    const id = ++this.seq;
    this.pending.set(id, t);
    return id;
  }

  /** A fresh move/Flash input happened at time t. */
  onInput(t: number): void {
    for (const [id, start] of [...this.pending]) {
      const sample = t - start;
      if (sample >= this.minMs) {
        this.samples.push(sample);
        this.pending.delete(id);
      }
    }
  }

  /** The cast resolved without a reaction (hit, dodge, caster left). */
  drop(id: number): void {
    this.pending.delete(id);
  }

  reset(): void {
    this.pending.clear();
    this.samples = [];
  }

  /** Number of valid samples recorded. */
  count(): number {
    return this.samples.length;
  }

  /** Rounded average of valid samples, or null when there are none. */
  average(): number | null {
    if (this.samples.length === 0) return null;
    const sum = this.samples.reduce((a, b) => a + b, 0);
    return Math.round(sum / this.samples.length);
  }

  /** Fastest valid sample, or null when there are none. */
  best(): number | null {
    if (this.samples.length === 0) return null;
    return Math.round(Math.min(...this.samples));
  }
}
