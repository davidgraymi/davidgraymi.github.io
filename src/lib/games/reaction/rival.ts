// The two AIs that race when you watch the reaction test. A computer that simply read the
// panel's state would answer in a millisecond, so each of these has to look first: every
// few milliseconds it gets a noisy sample of the color, and it presses once the samples
// add up to amber. Blue looks a little like amber, so now and then one falls for it.

export type Seen = 'nothing' | 'blue' | 'amber';

/** How far one sample moves it toward pressing, on average. */
const DRIFT: Record<Seen, number> = { nothing: -0.05, blue: -0.012, amber: 0.05 };
const NOISE = 0.12;
const THRESHOLD = 1.25;
/** Milliseconds between samples. */
export const SAMPLE_MS = 8;

const gauss = (rand: () => number) => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

export class Rival {
  private sum = 0;
  private spare = 0;
  /** Forget what it has seen, before a new round. */
  reset() {
    this.sum = this.spare = 0;
  }
  /** Looks at the panel for `ms`. Returns how far into that time it pressed, or null. */
  watch(seen: Seen, ms: number, rand: () => number = Math.random): number | null {
    const early = this.spare;
    this.spare += ms;
    for (let t = SAMPLE_MS - early; this.spare >= SAMPLE_MS; t += SAMPLE_MS) {
      this.spare -= SAMPLE_MS;
      // Doubt never goes below zero, so it is as quick after a long wait as a short one.
      this.sum = Math.max(0, this.sum + DRIFT[seen] + NOISE * gauss(rand));
      if (this.sum >= THRESHOLD) return t;
    }
    return null;
  }
}
