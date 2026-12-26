/**
 * The learner behind "Rock paper scissors": it starts knowing nothing and
 * updates after every throw.
 *
 * Eight small Markov models each watch a different slice of the recent past
 * (your last 0–4 throws, or your last 1–3 throws together with how each round
 * went) and count what you did next. Their predictions are blended by weights
 * that grow for the models that have been right lately, so whichever habit you
 * have, the model that can see it takes over.
 */

/** 0 rock, 1 paper, 2 scissors. Throw t is beaten by (t + 1) % 3. */
export type Throw = 0 | 1 | 2;
export type Dist = [number, number, number];
export interface Round {
  you: Throw;
  bot: Throw;
}
export interface Prediction {
  /** How likely it thinks each of your throws is, summing to 1. */
  dist: Dist;
  /** Your likeliest throw. */
  top: Throw;
  /** What it plays in response. */
  move: Throw;
}

export const beats = (t: Throw) => ((t + 1) % 3) as Throw;
/** 1 if a beats b, -1 if it loses, 0 for a tie. */
export const outcome = (a: Throw, b: Throw) => (a === b ? 0 : beats(b) === a ? 1 : -1);

/** Older evidence fades, so it can follow you when you change your mind. */
const DECAY = 0.9;
/** Pseudo-count per throw: how much evidence it takes to leave 1/3 behind. */
const PRIOR = 0.35;
/** How sharply the blend favors the models that have been right. */
const LEARNING_RATE = 1.6;
/** How fast a model's past record is forgiven. */
const FORGIVE = 0.93;

/**
 * How far back each level can look: the last n throws, and the last n throws
 * with their results. Easy only counts how often you pick each throw, Medium
 * also sees what follows your last one, and Hard gets all eight models.
 */
export const MEMORY = {
  easy: { throws: [0], results: [] as number[] },
  medium: { throws: [0, 1], results: [] as number[] },
  hard: { throws: [0, 1, 2, 3, 4], results: [1, 2, 3] },
};

interface Expert {
  order: number;
  outcomes: boolean;
  counts: Map<string, Dist>;
  /** Decayed sum of log-likelihoods relative to chance. */
  score: number;
}

export class Learner {
  readonly rounds: Round[] = [];
  private experts: Expert[];

  constructor(memory: keyof typeof MEMORY = 'hard') {
    const { throws, results } = MEMORY[memory];
    this.experts = [
      ...throws.map((order) => ({ order, outcomes: false })),
      ...results.map((order) => ({ order, outcomes: true })),
    ].map((e) => ({ ...e, counts: new Map(), score: 0 }));
  }

  private context(e: Expert): string | null {
    if (this.rounds.length < e.order) return null;
    const recent = e.order ? this.rounds.slice(-e.order) : [];
    return recent.map((r) => (e.outcomes ? `${r.you}${outcome(r.you, r.bot)}` : r.you)).join('|');
  }

  private expertDist(e: Expert): Dist {
    const key = this.context(e);
    const c = (key !== null && e.counts.get(key)) || [0, 0, 0];
    const total = c[0] + c[1] + c[2] + 3 * PRIOR;
    return c.map((n) => (n + PRIOR) / total) as Dist;
  }

  /** What it expects next, and its answer. Uses only rounds already played. */
  predict(rand: () => number = Math.random): Prediction {
    const dist: Dist = [0, 0, 0];
    const best = Math.max(...this.experts.map((e) => e.score));
    let total = 0;
    for (const e of this.experts) {
      const w = Math.exp(LEARNING_RATE * (e.score - best));
      total += w;
      this.expertDist(e).forEach((p, t) => (dist[t] += w * p));
    }
    for (let t = 0; t < 3; t++) dist[t] /= total;
    const pick = (scores: number[]) => {
      const max = Math.max(...scores);
      const tied = scores.flatMap((s, t) => (s > max - 1e-9 ? [t] : []));
      return tied[Math.floor(rand() * tied.length)] as Throw;
    };
    // Chance of winning minus chance of losing, for each possible answer.
    const move = pick([0, 1, 2].map((m) => dist[(m + 2) % 3] - dist[(m + 1) % 3]));
    return { dist, top: pick(dist), move };
  }

  /** Learn from a finished round. */
  update(round: Round) {
    for (const e of this.experts) {
      e.score = e.score * FORGIVE + Math.log(3 * this.expertDist(e)[round.you]);
      const key = this.context(e);
      if (key === null) continue;
      const c = e.counts.get(key) ?? [0, 0, 0];
      for (let t = 0; t < 3; t++) c[t] *= DECAY;
      c[round.you] += 1;
      e.counts.set(key, c);
    }
    this.rounds.push(round);
  }
}
